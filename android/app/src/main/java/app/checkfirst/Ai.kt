package app.checkfirst

import android.graphics.Bitmap
import com.google.firebase.Firebase
import com.google.firebase.ai.DownloadStatus
import com.google.firebase.ai.GenerativeModel
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.InferenceSource
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.OnDeviceModelStatus
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.FirebaseAIException
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.ai.type.QuotaExceededException
import com.google.firebase.ai.type.ThinkingLevel
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.generationConfig
import com.google.firebase.ai.type.thinkingConfig
import kotlinx.coroutines.flow.Flow

data class GenResult(val text: String, val onDevice: Boolean)
class DeviceBusyException(cause: Throwable) : Exception("On-device AI is busy", cause)

/** Hybrid inference through Firebase AI Logic. Every call goes through a routed InferenceMode. */
@OptIn(PublicPreviewAPI::class)
object Ai {
    var cloudModel = "gemini-flash-lite-latest"
    private val models = HashMap<String, GenerativeModel>()

    private fun model(mode: InferenceMode, json: Boolean, maxTokens: Int): GenerativeModel = models.getOrPut("$mode|$json|$maxTokens|$cloudModel") {
        Firebase.ai(backend = GenerativeBackend.googleAI(), useLimitedUseAppCheckTokens = true).generativeModel(
            modelName = cloudModel,
            generationConfig = generationConfig {
                temperature = 0f
                if (json) responseMimeType = "application/json"
                // Gemini 3 thinks first and thinking tokens count against the limit: keep it LOW and add headroom.
                if (cloudModel.startsWith("gemini-3")) {
                    maxOutputTokens = maxTokens + 1024
                    thinkingConfig = thinkingConfig { thinkingLevel = ThinkingLevel.LOW }
                } else {
                    maxOutputTokens = maxTokens
                }
            },
            // On-device: keep output short (validated <= 256 tokens) and requests under ~4,000 tokens.
            onDeviceConfig = OnDeviceConfig(mode = mode, maxOutputTokens = minOf(maxTokens, 256), temperature = 0f),
        )
    }

    private val probe get() = model(InferenceMode.PREFER_ON_DEVICE, false, 256)

    suspend fun status(): OnDeviceModelStatus? = runCatching { probe.onDeviceExtension?.checkStatus() }.getOrNull()
    fun download(): Flow<DownloadStatus>? = probe.onDeviceExtension?.download()
    suspend fun warmUp() { runCatching { probe.onDeviceExtension?.warmUp() } }

    suspend fun generate(mode: InferenceMode, prompt: String, image: Bitmap? = null, json: Boolean = false, maxTokens: Int = 256): GenResult {
        try {
            val res = model(mode, json, maxTokens).generateContent(content {
                image?.let { image(it) } // one Bitmap per request (on-device limit)
                text(prompt)
            })
            val onDevice = res.inferenceSource == InferenceSource.ON_DEVICE
            if (mode == InferenceMode.ONLY_ON_DEVICE && !onDevice) error("Expected on-device inference")
            return GenResult(res.text ?: "", onDevice)
        } catch (e: QuotaExceededException) {
            throw DeviceBusyException(e)
        } catch (e: FirebaseAIException) {
            if (e.message?.contains("BUSY", ignoreCase = true) == true || e.message?.contains("quota", ignoreCase = true) == true) throw DeviceBusyException(e)
            throw e
        }
    }

    /** Compact prompt: Android on-device output is capped at 256 tokens, so only non-empty fields are requested. */
    val EXTRACT_PROMPT = """
        You check messages for scams targeting people in India. Return compact JSON only:
        {"scamTypeGuess": one of ${SCAM_TYPES.joinToString("|")}, "language": "en"|"hi"|"other",
         "identifiers": {only non-empty lists of: ${LIST_IDS.joinToString(", ")}, bankAccounts:[{account,ifsc}]},
         "signals": {only the true ones of: ${BOOL_SIGNALS.joinToString(", ")}; plus visaType, feeAmountInr (rupees), landingCity if stated}}
        Copy identifiers exactly. Do not guess.
    """.trimIndent()
}
