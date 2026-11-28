package app.checkfirst

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Runs the same fictional samples as web/test/rules.test.ts through the Kotlin engine: web and Android must agree. */
class ParityTest {
    private val root = generateSequence(File("").absoluteFile) { it.parentFile }.first { File(it, "rulepacks").isDirectory }
    private val h = Heuristics(JSONObject(File(root, "config/heuristics.json").readText()))
    private val packs = Rules.mergePacks(File(root, "rulepacks").listFiles()!!.filter { it.name.endsWith(".json") }.map { JSONObject(it.readText()) }, null)
    private val ctx = EngineCtx(
        mapOf("feeCapInr" to 35400.0, "hubCities" to listOf("bangkok", "phnom penh")),
        mapOf(
            "marketplaces" to NamedList("domain", setOf("amazon.in", "flipkart.com")),
            "rbiDla" to NamedList("name", setOf(Rules.normName("Demo Credit Line"))),
            "emigrateAgents" to NamedList("licence", setOf(Rules.normLicence("B-0000/DEMO/PER/1000+/5/0001/2024"))),
        ),
    )

    @Test fun allPacksValid() = packs.forEach { assertTrue(it.getString("id"), Rules.validatePack(it)) }

    @Test fun samplesMatchWeb() {
        val samples = JSONObject(File(root, "samples/samples.json").readText()).getJSONArray("samples")
        for (i in 0 until samples.length()) {
            val s = samples.getJSONObject(i)
            val e = h.extract(s.getString("text"))
            val v = Rules.evaluate(packs, e, s.getString("text"), ctx)
            assertEquals(s.getString("id"), s.getString("id"), e.scamTypeGuess)
            assertEquals(s.getString("id"), if (s.getString("id") == "ecommerce") "check" else "danger", v.level)
        }
    }

    @Test fun feeCapEdge() {
        fun flags(fee: Long) = Rules.evaluate(packs, Extraction(scamTypeGuess = "overseas_job", feeAmountInr = fee).apply { ids["agentLicenceNumbers"]!!.add("B-0000/DEMO/PER/1000+/5/0001/2024") }, "", ctx).flags.map { it.ruleId }
        assertFalse(flags(35400).contains("job-fee-over-cap"))
        assertTrue(flags(35401).contains("job-fee-over-cap"))
    }

    @Test fun sextortionNeverCloud() {
        for (t in Task.values()) for (dev in listOf(true, false)) {
            val m = route(t, RouteCtx(sextortion = true, deviceAvailable = dev, cloudFallbackEnabled = true, userConsentedCloud = true, inputIsRedacted = true)).mode
            assertTrue("$t", m == null || m == com.google.firebase.ai.InferenceMode.ONLY_ON_DEVICE)
        }
    }

    @Test fun redactionRemovesIds() {
        val s = "Call +91 00000 12345, pay x.y@exampleupi, A/c No: 000012345678 IFSC EXMP0001234"
        val out = h.redact(s, h.extract(s))
        listOf("00000", "exampleupi", "000012345678", "EXMP0001234").forEach { assertFalse(out, out.contains(it)) }
    }
}
