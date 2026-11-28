package app.checkfirst

import org.json.JSONArray
import org.json.JSONObject

val SCAM_TYPES = listOf("investment", "digital_arrest", "bank_kyc_card", "sextortion", "ecommerce", "loan_app", "overseas_job", "task_job", "lottery_parcel", "unknown")
val LIST_IDS = listOf("upiIds", "phoneNumbers", "urls", "appNames", "emails", "socialHandles", "agentLicenceNumbers", "claimedOrganisations")
val BOOL_SIGNALS = listOf(
    "guaranteedReturns", "asksToPayToWithdraw", "videoCallByOfficial", "impersonatesOfficial", "threatOfArrest", "demandsMoney",
    "asksSecrecy", "asksOtpOrPin", "remoteAccessApp", "urgency", "prizeNotEntered", "feeToReleaseParcel", "intimateImageThreat",
    "vipGroup", "appInstallFromLink", "upiOnlyPayment", "priceTooLow", "lenderNamed", "onwardTravelByRoad", "paidForSimpleTasks",
)

data class BankAccount(val account: String, val ifsc: String)

/** Same shape as web/src/schema.ts. Mutable so the deterministic extractor can merge into it. */
data class Extraction(
    var scamTypeGuess: String = "unknown",
    var language: String = "en",
    var visibleText: String = "",
    val ids: MutableMap<String, MutableList<String>> = LIST_IDS.associateWith { mutableListOf<String>() }.toMutableMap(),
    val bankAccounts: MutableList<BankAccount> = mutableListOf(),
    val signals: MutableMap<String, Boolean> = BOOL_SIGNALS.associateWith { false }.toMutableMap(),
    var visaType: String = "",
    var feeAmountInr: Long? = null,
    var landingCity: String = "",
) {
    fun isEmpty() = ids.values.all { it.isEmpty() } && bankAccounts.isEmpty() && signals.values.none { it } && visaType.isEmpty() && feeAmountInr == null && scamTypeGuess == "unknown"

    fun merge(o: Extraction): Extraction {
        LIST_IDS.forEach { k -> o.ids[k]!!.forEach { v -> if (ids[k]!!.none { it.equals(v, true) } && ids[k]!!.size < 20) ids[k]!!.add(v) } }
        o.bankAccounts.forEach { b -> if (bankAccounts.none { it.account == b.account && it.ifsc == b.ifsc }) bankAccounts.add(b) }
        BOOL_SIGNALS.forEach { k -> signals[k] = signals[k] == true || o.signals[k] == true }
        if (visaType.isEmpty()) visaType = o.visaType
        if (landingCity.isEmpty()) landingCity = o.landingCity
        feeAmountInr = listOfNotNull(feeAmountInr, o.feeAmountInr).maxOrNull()
        if (scamTypeGuess == "unknown") scamTypeGuess = o.scamTypeGuess
        if (language == "en" && o.language != "en") language = o.language
        if (visibleText.isEmpty()) visibleText = o.visibleText
        return this
    }
}

/** Validates untrusted model JSON. Never throws; returns (value, errors). */
fun validateExtraction(text: String?): Pair<Extraction, List<String>> {
    val e = Extraction()
    val errors = mutableListOf<String>()
    val root = parseJsonObject(text) ?: return e to listOf("not json")
    root.optString("scamTypeGuess").let { if (it in SCAM_TYPES) e.scamTypeGuess = it else errors += "scamTypeGuess" }
    root.optString("language", "en").let { if (it in listOf("en", "hi", "other")) e.language = it else errors += "language" }
    e.visibleText = root.optString("visibleText").take(2000)
    root.optJSONObject("identifiers")?.let { ids ->
        LIST_IDS.forEach { k -> ids.optJSONArray(k)?.let { arr -> e.ids[k] = arr.strings().map { it.trim().take(200) }.filter { it.isNotEmpty() }.distinct().take(20).toMutableList() } }
        ids.optJSONArray("bankAccounts")?.let { arr ->
            for (i in 0 until minOf(arr.length(), 20)) arr.optJSONObject(i)?.let { b -> e.bankAccounts += BankAccount(b.optString("account").take(40), b.optString("ifsc").take(20)) }
        }
    }
    root.optJSONObject("signals")?.let { s ->
        BOOL_SIGNALS.forEach { k -> if (s.has(k)) { val v = s.opt(k); if (v is Boolean) e.signals[k] = v else errors += "signals.$k" } }
        e.visaType = s.optString("visaType").take(60)
        e.landingCity = s.optString("landingCity").take(60)
        val fee = s.optDouble("feeAmountInr", 0.0)
        if (!fee.isNaN() && fee > 0) e.feeAmountInr = fee.toLong()
    }
    return e to errors
}

private fun JSONArray.strings() = (0 until length()).mapNotNull { opt(it) as? String }

fun parseJsonObject(text: String?): JSONObject? {
    if (text == null) return null
    val t = text.trim().removePrefix("```json").removePrefix("```").removeSuffix("```").trim()
    runCatching { return JSONObject(t) }
    val a = t.indexOf('{'); val b = t.lastIndexOf('}')
    return if (a >= 0 && b > a) runCatching { JSONObject(t.substring(a, b + 1)) }.getOrNull() else null
}
