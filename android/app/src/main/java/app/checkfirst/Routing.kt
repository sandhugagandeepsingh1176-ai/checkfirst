package app.checkfirst

import com.google.firebase.ai.InferenceMode

/** Same policy as web/src/routing.ts. */
enum class Task { EXTRACT, EXTRACT_CLOUD, EXPLAIN, UNKNOWN_OPINION }
data class RouteCtx(val sextortion: Boolean, val deviceAvailable: Boolean, val cloudFallbackEnabled: Boolean, val userConsentedCloud: Boolean = false, val inputIsRedacted: Boolean = false)
data class Route(val mode: InferenceMode?, val reason: String) { val allowed get() = mode != null }

fun route(task: Task, c: RouteCtx): Route = when (task) {
    Task.EXTRACT -> if (c.deviceAvailable) Route(InferenceMode.ONLY_ON_DEVICE, "Private chats stay on the phone.") else Route(null, "On-device model not ready; rules-only check.")
    Task.EXTRACT_CLOUD -> when {
        c.sextortion -> Route(null, "Sextortion content is never sent to the cloud.")
        !c.cloudFallbackEnabled -> Route(null, "Cloud reading is switched off.")
        !c.userConsentedCloud -> Route(null, "Cloud reading needs your permission first.")
        else -> Route(InferenceMode.ONLY_IN_CLOUD, "You chose Read with cloud.")
    }
    Task.EXPLAIN -> if (c.sextortion) { if (c.deviceAvailable) Route(InferenceMode.ONLY_ON_DEVICE, "Sensitive: on-device only.") else Route(null, "Sensitive: fixed guidance.") }
        else Route(InferenceMode.PREFER_ON_DEVICE, "Short and private; rule messages only.")
    Task.UNKNOWN_OPINION -> when {
        c.sextortion -> Route(null, "Sextortion content is never sent to the cloud.")
        !c.inputIsRedacted -> Route(null, "Text must be redacted first.")
        else -> Route(InferenceMode.PREFER_IN_CLOUD, "AI opinion on redacted text, not an official check.")
    }
}
