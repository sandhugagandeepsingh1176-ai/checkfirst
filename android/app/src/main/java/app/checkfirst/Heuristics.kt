package app.checkfirst

import org.json.JSONObject
import java.util.regex.Pattern

/** Deterministic extractor + redaction, driven by config/heuristics.json (shared with the web app). */
class Heuristics(json: JSONObject) {
    private val caseSensitive = json.getJSONArray("caseSensitive").let { a -> (0 until a.length()).map { a.getString(it) }.toSet() }
    val ids: Map<String, Pattern> = json.getJSONObject("identifiers").let { o ->
        o.keys().asSequence().associateWith { k -> Pattern.compile(o.getString(k), if (k in caseSensitive) 0 else Pattern.CASE_INSENSITIVE or Pattern.UNICODE_CASE) }
    }
    private val signals: Map<String, Pattern> = json.getJSONObject("signals").let { o ->
        o.keys().asSequence().associateWith { k -> Pattern.compile(o.getString(k), Pattern.CASE_INSENSITIVE or Pattern.UNICODE_CASE) }
    }
    private val orgs = json.getJSONArray("organisations").let { a -> (0 until a.length()).map { a.getString(it) } }
    private val hubs = json.getJSONArray("hubCities").let { a -> (0 until a.length()).map { a.getString(it) } }

    private fun all(key: String, text: String, group: Int = 0): List<String> {
        val m = ids.getValue(key).matcher(text)
        val out = mutableListOf<String>()
        while (m.find()) {
            val v = if (group > 0) m.group(group) else m.group()
            if (!v.isNullOrBlank()) out += v.trim()
        }
        return out.distinctBy { it.lowercase().replace(Regex("\\s+"), "") }.take(20)
    }

    fun extract(raw: String): Extraction {
        val e = Extraction()
        if (raw.isBlank()) return e
        val t = java.text.Normalizer.normalize(raw, java.text.Normalizer.Form.NFKC)
        val emails = all("email", t)
        e.ids["emails"] = emails.toMutableList()
        e.ids["upiIds"] = all("upi", t).filter { u -> emails.none { it.contains(u) } }.toMutableList()
        e.ids["phoneNumbers"] = all("phone", t).toMutableList()
        val ifscs = all("ifsc", t)
        val accounts = all("account", t, 1).map { it.replace(Regex("[\\s-]"), "") }
        accounts.forEachIndexed { i, a -> e.bankAccounts += BankAccount(a, ifscs.getOrElse(i) { ifscs.firstOrNull() ?: "" }) }
        if (accounts.isEmpty()) ifscs.forEach { e.bankAccounts += BankAccount("", it) }
        e.ids["urls"] = all("url", t).map { it.trimEnd('.', ',', ';', ':', '!', '?') }.filter { u -> emails.none { it.contains(u) } && e.ids["upiIds"]!!.none { it.contains(u) } }.toMutableList()
        e.ids["socialHandles"] = all("handle", t).map { it.trimStart(' ', '(', '\n', '\t') }
            .filter { h -> e.ids["upiIds"]!!.none { it.contains(h.removePrefix("@")) } }.toMutableList()
        e.ids["agentLicenceNumbers"] = all("licence", t).map { it.replace(Regex("(?i)^(?:RC|RA|licen[cs]e|registration)\\s*(?:no\\.?|number|#)\\s*[:-]?\\s*"), "") }.toMutableList()
        e.ids["appNames"] = (all("app", t, 1) + all("appNamed", t, 1)).filterNot { it.matches(Regex("(?i)The|This|Our|Your|Play|App|Google|Link")) }.distinct().toMutableList()
        e.ids["claimedOrganisations"] = orgs.filter { o -> Pattern.compile("\\b${Pattern.quote(o)}\\b", if (o.length <= 3) 0 else Pattern.CASE_INSENSITIVE).matcher(t).find() }.toMutableList()
        signals.forEach { (k, p) -> e.signals[k] = p.matcher(t).find() }
        Regex("(?i)\\b(tourist|visit|visitor|employment|work|business|student)\\s+visa\\b|visa on arrival").find(t)?.let { e.visaType = (it.groups[1]?.value ?: "on arrival").lowercase() }
        e.landingCity = hubs.firstOrNull { t.lowercase().contains(it) } ?: ""
        var maxFee = 0.0
        val am = ids.getValue("amount").matcher(t)
        while (am.find()) {
            var n = (am.group(1) ?: am.group(3) ?: "").replace(",", "").toDoubleOrNull() ?: continue
            val unit = (am.group(2) ?: "").lowercase()
            if (unit.startsWith("lakh") || unit.startsWith("lac")) n *= 100_000 else if (unit == "k") n *= 1000
            if (n > maxFee) maxFee = n
        }
        if (maxFee > 0) e.feeAmountInr = maxFee.toLong()
        e.language = if (Regex("[\\u0900-\\u097F]").containsMatchIn(t)) "hi" else "en"
        e.visibleText = t.take(2000)
        e.scamTypeGuess = guessType(t.lowercase(), e)
        return e
    }

    private fun guessType(t: String, e: Extraction): String {
        fun s(k: String) = if (e.signals[k] == true) 1.0 else 0.0
        fun has(r: String) = if (Regex(r).containsMatchIn(t)) 1.0 else 0.0
        val score = mapOf(
            "sextortion" to s("intimateImageThreat") * 5,
            "digital_arrest" to (s("videoCallByOfficial") + s("impersonatesOfficial") + s("threatOfArrest") + s("asksSecrecy")) * 1.5 + has("digital arrest|money laundering") * 3,
            "investment" to (s("guaranteedReturns") + s("vipGroup") + s("asksToPayToWithdraw") * 0.5) * 2 + has("stock|trading|ipo|demat|crypto|share market|intraday") * 2,
            "task_job" to s("paidForSimpleTasks") * 4,
            "bank_kyc_card" to (s("asksOtpOrPin") + s("remoteAccessApp")) * 2 + has("\\bkyc\\b|card blocked|account (?:will be )?(?:blocked|suspended)|\\bpan\\b") * 2,
            "loan_app" to has("\\bloan\\b|cibil|emi") * 3,
            "overseas_job" to ((if (e.visaType.isNotEmpty()) 1.0 else 0.0) + (if (e.landingCity.isNotEmpty()) 1.0 else 0.0) + s("onwardTravelByRoad")) * 1.5 + has("abroad|overseas|work permit|offer letter|visa") * 2,
            "lottery_parcel" to (s("prizeNotEntered") + s("feeToReleaseParcel")) * 3,
            "ecommerce" to (s("upiOnlyPayment") + s("priceTooLow")) * 2 + has("order|delivery|sale\\b|% off"),
        )
        return score.filter { it.value > 1.9 }.maxByOrNull { it.value }?.key ?: "unknown"
    }

    /** Removes every identifier before any cloud call (mirror of web/src/redact.ts). */
    fun redact(text: String, e: Extraction?): String {
        var out = text
        e?.let {
            val items = LIST_IDS.flatMap { k -> it.ids[k]!!.map { v -> v to "[${k.uppercase()}]" } } +
                it.bankAccounts.flatMap { b -> listOfNotNull(b.account.takeIf(String::isNotEmpty)?.let { a -> a to "[ACCOUNT]" }, b.ifsc.takeIf(String::isNotEmpty)?.let { f -> f to "[IFSC]" }) }
            items.filter { p -> p.first.length >= 2 }.sortedByDescending { p -> p.first.length }.forEach { (v, label) ->
                out = Pattern.compile(Pattern.quote(v), Pattern.CASE_INSENSITIVE).matcher(out).replaceAll(label)
            }
        }
        listOf("email" to "[EMAIL]", "upi" to "[UPI_ID]", "url" to "[LINK]", "handle" to " [HANDLE]", "licence" to "[LICENCE]", "ifsc" to "[IFSC]", "phone" to "[PHONE]").forEach { (k, l) ->
            out = ids.getValue(k).matcher(out).replaceAll(l)
        }
        return out.replace(Regex("\\d[\\d\\s-]{7,}\\d"), "[NUMBER]")
    }
}
