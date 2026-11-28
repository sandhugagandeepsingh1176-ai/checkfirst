package app.checkfirst

import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.util.regex.Pattern

/** Kotlin port of web/src/rules.ts. Packs are the same JSON files (bundled + Remote Config). */
data class Flag(val packId: String, val ruleId: String, val severity: String, val message: String, val messageHi: String?, val source: String, val sourceUrl: String)
data class PackAction(val type: String, val label: String, val labelHi: String?, val url: String?, val number: String?, val copyField: String?)
data class Verdict(val level: String, val flags: List<Flag>, val packsApplied: List<String>, val actions: List<PackAction>, val noPackMatched: Boolean)

class NamedList(val kind: String, val items: Set<String>)
class EngineCtx(val config: Map<String, Any>, val lists: Map<String, NamedList>)

object Rules {
    private val OPS = setOf("truthy", "falsy", "nonEmpty", "empty", "eq", "neq", "in", "gt", "gte", "lt", "lte", "anyMatch", "anyNotMatch", "anyInList", "anyNotInList", "textMatches")
    private val ROOTS = setOf("scamTypeGuess", "language", "signals", "identifiers", "text")
    private const val MAX_DEPTH = 8
    private val cache = HashMap<String, Pattern>()
    private fun rx(s: String) = cache.getOrPut(s) { Pattern.compile(s, Pattern.CASE_INSENSITIVE or Pattern.UNICODE_CASE) }

    fun normName(s: String) = s.lowercase().replace(Regex("\\b(?:app|apk|application|loan app)\\b"), "").replace(Regex("[^a-z0-9\\u0900-\\u097f]"), "")
    fun normLicence(s: String) = s.uppercase().replace(Regex("\\s+"), "")
    private fun host(u: String) = runCatching { URI(if (u.startsWith("http", true)) u else "https://$u").host.lowercase().removePrefix("www.") }.getOrDefault(u.lowercase())

    private fun resolve(path: String, e: Extraction, text: String): Any? {
        val p = path.split(".")
        if (p[0] !in ROOTS) return null
        return when (p[0]) {
            "text" -> text
            "scamTypeGuess" -> e.scamTypeGuess
            "language" -> e.language
            "signals" -> when (p.getOrNull(1)) {
                "visaType" -> e.visaType; "landingCity" -> e.landingCity; "feeAmountInr" -> e.feeAmountInr
                else -> e.signals[p.getOrNull(1)]
            }
            "identifiers" -> if (p.getOrNull(1) == "bankAccounts") e.bankAccounts.map { it.account.ifEmpty { it.ifsc } } else e.ids[p.getOrNull(1)]
            else -> null
        }
    }

    private fun asList(v: Any?): List<String> = when (v) { is List<*> -> v.map { it.toString() }; null, "" -> emptyList(); else -> listOf(v.toString()) }
    private fun inList(v: String, l: NamedList?): Boolean = when {
        l == null -> false
        l.kind == "domain" -> host(v).let { h -> l.items.any { h == it || h.endsWith(".$it") } }
        l.kind == "licence" -> normLicence(v) in l.items
        else -> normName(v) in l.items
    }
    private fun value(v: Any?, ctx: EngineCtx): Any? = if (v is JSONObject && v.has("config")) ctx.config[v.getString("config")] else v

    fun evalCond(c: JSONObject, e: Extraction, text: String, ctx: EngineCtx, d: Int = 0): Boolean {
        if (d > MAX_DEPTH) return false
        c.optJSONArray("all")?.let { a -> return a.length() > 0 && (0 until a.length()).all { evalCond(a.getJSONObject(it), e, text, ctx, d + 1) } }
        c.optJSONArray("any")?.let { a -> return (0 until a.length()).any { evalCond(a.getJSONObject(it), e, text, ctx, d + 1) } }
        c.optJSONObject("not")?.let { return !evalCond(it, e, text, ctx, d + 1) }
        c.optJSONArray("count")?.let { a -> return (0 until a.length()).count { evalCond(a.getJSONObject(it), e, text, ctx, d + 1) } >= c.getInt("min") }
        if (c.has("signal")) return e.signals[c.getString("signal")] == true
        val got = resolve(c.getString("field"), e, text)
        val want = value(c.opt("value"), ctx)
        val arr = asList(got)
        return when (c.getString("op")) {
            "truthy" -> when (got) { is Boolean -> got; is List<*> -> got.isNotEmpty(); null -> false; is String -> got.isNotEmpty(); else -> true }
            "falsy" -> when (got) { is Boolean -> !got; is List<*> -> got.isEmpty(); null -> true; is String -> got.isEmpty(); else -> false }
            "nonEmpty" -> arr.isNotEmpty()
            "empty" -> arr.isEmpty()
            "eq" -> (got?.toString() ?: "").equals(want?.toString() ?: "", true)
            "neq" -> !(got?.toString() ?: "").equals(want?.toString() ?: "", true)
            "in" -> { val s = (got?.toString() ?: "").trim().lowercase(); s.isNotEmpty() && toStrings(want).any { it.lowercase() == s } }
            "gt", "gte", "lt", "lte" -> {
                val g = (got as? Number)?.toDouble(); val w = (want as? Number)?.toDouble()
                if (g == null || w == null) false else when (c.getString("op")) { "gt" -> g > w; "gte" -> g >= w; "lt" -> g < w; else -> g <= w }
            }
            "anyMatch" -> want is String && arr.any { rx(want).matcher(it).find() }
            "anyNotMatch" -> want is String && arr.any { !rx(want).matcher(it).find() }
            "anyInList" -> want is String && arr.any { inList(it, ctx.lists[want]) }
            "anyNotInList" -> (want as? String)?.let { ctx.lists[it] }?.let { l -> l.items.isNotEmpty() && arr.any { !inList(it, l) } } ?: false
            "textMatches" -> want is String && rx(want).matcher(got?.toString() ?: "").find()
            else -> false
        }
    }

    private fun toStrings(v: Any?): List<String> = when (v) { is JSONArray -> (0 until v.length()).map { v.getString(it) }; is List<*> -> v.map { it.toString() }; null -> emptyList(); else -> listOf(v.toString()) }

    private fun applies(p: JSONObject, e: Extraction, text: String): Boolean {
        val t = p.getJSONObject("triggers")
        if (t.optBoolean("always")) return true
        if (toStrings(t.optJSONArray("scamTypes")).contains(e.scamTypeGuess)) return true
        val hay = "$text\n${e.visibleText}"
        return toStrings(t.optJSONArray("keywords")).any { rx(it).matcher(hay).find() }
    }

    fun evaluate(packs: List<JSONObject>, e: Extraction, text: String, ctx: EngineCtx, extra: List<Flag> = emptyList()): Verdict {
        val flags = mutableListOf<Flag>(); val applied = mutableListOf<String>(); val actions = mutableListOf<PackAction>(); val seen = HashSet<String>()
        for (p in packs) {
            if (!applies(p, e, text)) continue
            val id = p.getString("id"); applied += id
            p.optJSONArray("actions")?.let { a -> for (i in 0 until a.length()) a.getJSONObject(i).let { x ->
                actions += PackAction(x.getString("type"), x.getString("label"), x.optString("labelHi").ifEmpty { null }, x.optString("url").ifEmpty { null }, x.optString("number").ifEmpty { null }, x.optString("copyField").ifEmpty { null })
            } }
            val rules = p.getJSONArray("rules")
            for (i in 0 until rules.length()) {
                val r = rules.getJSONObject(i)
                val hit = runCatching { evalCond(r.getJSONObject("when"), e, text, ctx) }.getOrDefault(false)
                if (hit && seen.add(r.getString("message"))) {
                    flags += Flag(id, r.getString("id"), r.getString("severity"), r.getString("message"), r.optString("messageHi").ifEmpty { null }, r.getString("source"), r.getString("sourceUrl"))
                }
            }
        }
        flags += extra
        val specific = applied.filter { it != "universal" }
        val level = when {
            flags.any { it.severity == "danger" } -> "danger"
            flags.isNotEmpty() || (e.scamTypeGuess != "unknown" && specific.isNotEmpty()) -> "check"
            else -> "safe"
        }
        return Verdict(level, flags.sortedBy { if (it.severity == "danger") 0 else 1 }, applied, actions, specific.isEmpty())
    }

    // ----- validation of Remote Config packs (mirror of web validatePack) -----
    private fun validCond(c: Any?, d: Int = 0): Boolean {
        if (d > MAX_DEPTH || c !is JSONObject) return false
        c.optJSONArray("all")?.let { a -> return a.length() > 0 && (0 until a.length()).all { validCond(a.opt(it), d + 1) } }
        c.optJSONArray("any")?.let { a -> return a.length() > 0 && (0 until a.length()).all { validCond(a.opt(it), d + 1) } }
        if (c.has("not")) return validCond(c.opt("not"), d + 1)
        c.optJSONArray("count")?.let { a -> return c.has("min") && (0 until a.length()).all { validCond(a.opt(it), d + 1) } }
        if (c.has("signal")) return c.optString("signal").matches(Regex("[a-zA-Z]{2,40}"))
        val op = c.optString("op"); val field = c.optString("field")
        if (op !in OPS || field.split(".")[0] !in ROOTS) return false
        if (op in setOf("anyMatch", "anyNotMatch", "textMatches")) {
            val v = c.opt("value") as? String ?: return false
            if (v.length > 200 || runCatching { Pattern.compile(v) }.isFailure) return false
        }
        return true
    }
    private fun https(u: String?) = u != null && Regex("^https://[a-z0-9.-]+\\.[a-z]{2,}(/\\S*)?$", RegexOption.IGNORE_CASE).matches(u)

    fun validatePack(p: Any?): Boolean = runCatching {
        p as JSONObject
        if (!p.getString("id").matches(Regex("[a-z_]{2,40}"))) return false
        p.getInt("version"); p.getString("title")
        toStrings(p.getJSONObject("triggers").optJSONArray("keywords")).forEach { if (it.length > 200) return false; Pattern.compile(it) }
        val rules = p.getJSONArray("rules")
        (0 until rules.length()).all { i -> rules.getJSONObject(i).let { r -> r.getString("severity") in setOf("danger", "warn") && https(r.getString("sourceUrl")) && r.getString("source").isNotEmpty() && validCond(r.get("when")) } } &&
            p.getJSONArray("actions").let { a -> (0 until a.length()).all { i -> a.getJSONObject(i).let { x -> if (x.getString("type") == "call") x.optString("number").matches(Regex("\\d{3,12}")) else https(x.optString("url")) } } }
    }.getOrDefault(false)

    /** Valid Remote Config packs override bundled ones of the same id when their version is >=. */
    fun mergePacks(bundled: List<JSONObject>, remote: String?): List<JSONObject> {
        val byId = LinkedHashMap<String, JSONObject>().apply { bundled.forEach { put(it.getString("id"), it) } }
        runCatching { JSONArray(remote ?: "[]") }.getOrNull()?.let { arr ->
            for (i in 0 until arr.length()) {
                val p = arr.opt(i)
                if (validatePack(p)) { p as JSONObject; val cur = byId[p.getString("id")]; if (cur == null || p.getInt("version") >= cur.getInt("version")) byId[p.getString("id")] = p }
            }
        }
        return byId.values.sortedBy { if (it.getString("id") == "universal") 1 else 0 }
    }
}
