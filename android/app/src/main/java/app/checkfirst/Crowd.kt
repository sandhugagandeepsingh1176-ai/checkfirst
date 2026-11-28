package app.checkfirst

import com.google.firebase.Firebase
import com.google.firebase.firestore.firestore
import com.google.firebase.functions.HttpsCallableOptions
import com.google.firebase.functions.functions
import kotlinx.coroutines.tasks.await

data class Ident(val type: String, val value: String, val display: String)

/** Same normalisation as functions/src/normalize.ts. */
fun normalize(type: String, raw: String): String? {
    val v = java.text.Normalizer.normalize(raw, java.text.Normalizer.Form.NFKC).trim().lowercase()
    return when (type) {
        "phone" -> {
            var d = v.filter(Char::isDigit)
            if (d.length == 12 && d.startsWith("91")) d = d.drop(2) else if (d.length == 11 && d.startsWith("0")) d = d.drop(1)
            if (Regex("^\\d{10}$").matches(d)) "+91$d" else null
        }
        "upi" -> v.takeIf { Regex("^[a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9]{2,63}$").matches(it) }
        "account" -> v.replace(Regex("[\\s-]"), "").takeIf { Regex("^\\d{9,18}$").matches(it) }
        "email" -> v.takeIf { Regex("^[a-z0-9._%+-]+@[a-z0-9-]+(\\.[a-z0-9-]+)*\\.[a-z]{2,}$").matches(it) }
        "handle" -> v.replace(Regex("^https?://(www\\.)?"), "").replace(Regex("^(t\\.me|telegram\\.me|instagram\\.com|facebook\\.com|x\\.com|twitter\\.com)/"), "")
            .removePrefix("@").removeSuffix("/").takeIf { Regex("^[a-z0-9_.]{3,40}$").matches(it) }
        else -> null
    }
}

fun identifiersOf(e: Extraction): List<Ident> {
    val out = mutableListOf<Ident>()
    fun add(t: String, d: String) { normalize(t, d)?.let { v -> if (out.none { it.type == t && it.value == v }) out += Ident(t, v, d) } }
    e.ids["phoneNumbers"]!!.forEach { add("phone", it) }
    e.ids["upiIds"]!!.forEach { add("upi", it) }
    e.bankAccounts.forEach { if (it.account.isNotEmpty()) add("account", it.account) }
    e.ids["emails"]!!.forEach { add("email", it) }
    e.ids["socialHandles"]!!.forEach { add("handle", it) }
    return out.take(20)
}

object Crowd {
    private val fns get() = Firebase.functions("asia-south1")

    /** Only normalised IDs go to the App Check-protected function; it returns HMACs; we read reports/{hmac}. */
    suspend fun lookup(ids: List<Ident>, minReports: Int): Map<String, Int> = runCatching {
        if (ids.isEmpty()) return emptyMap()
        val res = fns.getHttpsCallable("hmacIdentifier").call(mapOf("items" to ids.map { mapOf("type" to it.type, "value" to it.value) })).await()
        @Suppress("UNCHECKED_CAST") val hmacs = ((res.getData() as Map<String, Any?>)["hmacs"] as List<String?>)
        val hits = HashMap<String, Int>()
        hmacs.forEachIndexed { i, h ->
            if (h != null) {
                val count = (Firebase.firestore.collection("reports").document(h).get().await().getLong("count") ?: 0L).toInt()
                if (count >= minReports) hits[ids[i].display] = count
            }
        }
        hits
    }.getOrDefault(emptyMap())

    suspend fun report(ids: List<Ident>, scamType: String): Boolean = runCatching {
        // Limited-use App Check token: consumed server-side (replay protection).
        fns.getHttpsCallable("submitReport", HttpsCallableOptions.Builder().setLimitedUseAppCheckTokens(true).build())
            .call(mapOf("items" to ids.map { mapOf("type" to it.type, "value" to it.value) }, "scamType" to scamType)).await()
        true
    }.getOrDefault(false)
}
