package app.checkfirst

import android.app.Application
import android.graphics.Bitmap
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.google.firebase.Firebase
import com.google.firebase.ai.DownloadStatus
import com.google.firebase.ai.OnDeviceModelStatus
import com.google.firebase.remoteconfig.remoteConfig
import kotlinx.coroutines.launch
import org.json.JSONObject

data class Result(
    val extraction: Extraction, val verdict: Verdict, val ids: List<Ident>, val hits: Map<String, Int>,
    val source: String, val sextortion: Boolean, val offerCloud: Boolean, val busy: Boolean,
)

class CheckViewModel(app: Application) : AndroidViewModel(app) {
    private val cf = app as CheckFirstApp
    var text by mutableStateOf("")
    var image by mutableStateOf<Bitmap?>(null)
    var deviceStatus by mutableStateOf<OnDeviceModelStatus?>(null)
    var downloadProgress by mutableStateOf<Float?>(null)
    var running by mutableStateOf(false)
    var result by mutableStateOf<Result?>(null)
    var explanation by mutableStateOf<String?>(null)
    var message by mutableStateOf<String?>(null)

    init { refreshStatus() }
    fun refreshStatus() = viewModelScope.launch { deviceStatus = Ai.status() }
    private val deviceReady get() = deviceStatus == OnDeviceModelStatus.AVAILABLE

    private val rc get() = Firebase.remoteConfig
    private fun cfgBool(k: String) = rc.getString(k).ifEmpty { cf.defaults.get(k).toString() } == "true"
    private fun cfgInt(k: String) = rc.getString(k).toIntOrNull() ?: cf.defaults.getInt(k)
    private fun jsonList(k: String): List<String> = runCatching { org.json.JSONArray(rc.getString(k).ifEmpty { cf.defaults.getJSONArray(k).toString() }) }
        .getOrDefault(cf.defaults.getJSONArray(k)).let { a -> (0 until a.length()).map { a.getString(it) } }

    /** Must be started from a button tap. Downloads the shared on-device model managed by AICore. */
    fun prepareDevice() = viewModelScope.launch {
        val flow = Ai.download() ?: return@launch
        downloadProgress = 0f
        var total = 1L
        runCatching {
            flow.collect { s ->
                when (s) {
                    is DownloadStatus.DownloadStarted -> total = s.bytesToDownload.coerceAtLeast(1)
                    is DownloadStatus.DownloadInProgress -> downloadProgress = s.totalBytesDownloaded.toFloat() / total
                    is DownloadStatus.DownloadCompleted -> downloadProgress = 1f
                    is DownloadStatus.DownloadFailed -> message = "Download failed. Try again on Wi-Fi."
                    else -> {}
                }
            }
        }.onFailure { message = it.message }
        downloadProgress = null
        refreshStatus(); Ai.warmUp()
    }

    fun check(useCloud: Boolean = false) = viewModelScope.launch {
        if (text.isBlank() && image == null) { message = "Add a screenshot or paste a message first."; return@launch }
        running = true; explanation = null
        val typed = text.take(8000)
        val local = cf.heuristics.extract(typed)
        var sextortion = local.signals["intimateImageThreat"] == true
        val ctx = RouteCtx(sextortion, deviceReady, cfgBool("cloudFallbackEnabled"), userConsentedCloud = useCloud)
        val r = route(if (useCloud) Task.EXTRACT_CLOUD else Task.EXTRACT, ctx)
        var extraction = local
        var source = "local"; var busy = false; var weak = false
        if (r.allowed) {
            try {
                val prompt = Ai.EXTRACT_PROMPT + if (typed.isNotBlank()) "\n\nMessage:\n\"\"\"${typed.take(3000)}\"\"\"" else ""
                var g = Ai.generate(r.mode!!, prompt, image, json = true, maxTokens = if (useCloud) 1024 else 256)
                var (ai, errors) = validateExtraction(g.text)
                if (errors.isNotEmpty()) { // re-ask once, then accept the repaired value
                    g = Ai.generate(r.mode!!, "$prompt\nYour last answer was invalid (${errors.take(3).joinToString()}). Return only JSON.", image, json = true, maxTokens = if (useCloud) 1024 else 256)
                    val v2 = validateExtraction(g.text); if (v2.second.size <= errors.size) { ai = v2.first; errors = v2.second }
                }
                extraction = ai.merge(local)
                source = if (g.onDevice) "on_device" else "in_cloud"
                weak = extraction.language != "en" || extraction.isEmpty() || errors.isNotEmpty()
            } catch (e: DeviceBusyException) { busy = true } catch (e: Exception) { message = "Model unavailable; showing rules-only result." }
        }
        sextortion = sextortion || extraction.scamTypeGuess == "sextortion" || extraction.signals["intimateImageThreat"] == true
        if (sextortion) extraction.scamTypeGuess = "sextortion"

        val packs = Rules.mergePacks(cf.bundledPacks, rc.getString("rulePacks").ifEmpty { null })
        val ids = identifiersOf(extraction)
        val hits = if (sextortion) emptyMap() else Crowd.lookup(ids, cfgInt("minReportsToFlag"))
        val crowdFlags = hits.map { (d, n) -> Flag("universal", "crowd-reported", "danger", "$d has been reported as a scam by $n CheckFirst users.", "$d की शिकायत $n उपयोगकर्ता कर चुके हैं।", "CheckFirst crowd reports (anonymous, HMAC-protected)", "https://cybercrime.gov.in/") }
        val verdict = Rules.evaluate(packs, extraction, "$typed\n${extraction.visibleText}", engineCtx(), crowdFlags)
        val canCloud = !sextortion && cfgBool("cloudFallbackEnabled") && !useCloud
        result = Result(extraction, verdict, ids, hits, source, sextortion,
            offerCloud = canCloud && (busy || image != null && source == "local" || (source == "on_device" && weak)), busy = busy)
        running = false
    }

    private fun engineCtx(): EngineCtx {
        fun names(items: List<String>) = NamedList("name", items.map(Rules::normName).filter(String::isNotEmpty).toSet())
        fun list(name: String): List<String> = runCatching { JSONObject(cf.asset("data/$name.json")).getJSONArray("items").let { a -> (0 until a.length()).map { a.getString(it) } } }.getOrDefault(emptyList())
        return EngineCtx(
            config = mapOf("feeCapInr" to (rc.getString("feeCapInr").toDoubleOrNull() ?: cf.defaults.getDouble("feeCapInr")), "hubCities" to jsonList("hubCities").map { it.lowercase() }),
            lists = mapOf(
                "marketplaces" to NamedList("domain", jsonList("marketplaces").map { it.lowercase() }.toSet()),
                "remoteAccessApps" to names(jsonList("remoteAccessApps")),
                "rbiDla" to names(list("rbi-dla")),
                "emigrateAgents" to NamedList("licence", list("emigrate-agents").map(Rules::normLicence).toSet()),
            ),
        )
    }

    fun explain() = viewModelScope.launch {
        val res = result ?: return@launch
        val r = route(Task.EXPLAIN, RouteCtx(res.sextortion, deviceReady, cfgBool("cloudFallbackEnabled")))
        if (!r.allowed) { explanation = r.reason; return@launch }
        explanation = "…"
        val prompt = "Explain to a worried person in India, in 3 short plain sentences, why this message got the verdict \"${res.verdict.level}\" and what to do next. Rules:\n" +
            res.verdict.flags.joinToString("\n") { "- ${it.message}" }
        explanation = runCatching { Ai.generate(r.mode!!, prompt, maxTokens = 200).let { "${it.text.trim()}\n\n(${if (it.onDevice) "on device" else "cloud"})" } }.getOrElse { "Could not explain right now." }
    }

    fun report() = viewModelScope.launch {
        val res = result ?: return@launch
        message = if (Crowd.report(res.ids, res.extraction.scamTypeGuess)) "Thank you. Reported (only keyed hashes are stored)." else "Could not send now. Try again when online."
    }

    fun clear() { text = ""; image = null; result = null; explanation = null }
}
