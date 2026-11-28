package app.checkfirst

import android.app.Application
import com.google.firebase.Firebase
import com.google.firebase.appcheck.appCheck
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import com.google.firebase.auth.auth
import com.google.firebase.initialize
import com.google.firebase.remoteconfig.remoteConfig
import com.google.firebase.remoteconfig.remoteConfigSettings
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import org.json.JSONObject

class CheckFirstApp : Application() {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    lateinit var heuristics: Heuristics
    lateinit var bundledPacks: List<org.json.JSONObject>
    lateinit var defaults: JSONObject

    override fun onCreate() {
        super.onCreate()
        Firebase.initialize(this) // reads google-services.json (git-ignored)
        // App Check first: Play Integrity in release, debug provider (token in Logcat) in debug builds only.
        Firebase.appCheck.installAppCheckProviderFactory(
            if (BuildConfig.DEBUG) DebugAppCheckProviderFactory.getInstance() else PlayIntegrityAppCheckProviderFactory.getInstance()
        )
        Firebase.remoteConfig.setConfigSettingsAsync(remoteConfigSettings { minimumFetchIntervalInSeconds = if (BuildConfig.DEBUG) 60 else 3600 })

        heuristics = Heuristics(JSONObject(asset("config/heuristics.json")))
        defaults = JSONObject(asset("config/defaults.json"))
        bundledPacks = assets.list("rulepacks").orEmpty().filter { it.endsWith(".json") }.map { JSONObject(asset("rulepacks/$it")) }

        scope.launch {
            runCatching { if (Firebase.auth.currentUser == null) Firebase.auth.signInAnonymously().await() }
            runCatching { Firebase.remoteConfig.fetchAndActivate().await() }
            Firebase.remoteConfig.getString("cloudModel").takeIf { it.matches(Regex("[a-z0-9.-]{3,60}")) }?.let { Ai.cloudModel = it }
            Ai.warmUp() // loads the on-device model into memory if it is already downloaded
        }
    }

    fun asset(path: String) = assets.open(path).bufferedReader().use { it.readText() }
}
