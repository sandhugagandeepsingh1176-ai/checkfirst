package app.checkfirst

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.google.firebase.ai.OnDeviceModelStatus

class MainActivity : ComponentActivity() {
    private val vm: CheckViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleShare(intent)
        setContent { MaterialTheme(colorScheme = BlueWhite) { Surface(Modifier.fillMaxSize()) { CheckScreen(vm) } } }
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); handleShare(intent) }

    /** "Share to CheckFirst" from WhatsApp / SMS / Gallery. */
    private fun handleShare(i: Intent?) {
        if (i?.action != Intent.ACTION_SEND) return
        i.getStringExtra(Intent.EXTRA_TEXT)?.let { vm.text = it.take(8000) }
        val uri = if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else @Suppress("DEPRECATION") i.getParcelableExtra(Intent.EXTRA_STREAM)
        uri?.let { vm.image = loadBitmap(this, it) }
    }
}

/** Decodes and downsizes to <= 1024 px: one small Bitmap per request keeps on-device input under the token limit. */
fun loadBitmap(ctx: Context, uri: Uri): Bitmap? = runCatching {
    val src = if (Build.VERSION.SDK_INT >= 28) ImageDecoder.decodeBitmap(ImageDecoder.createSource(ctx.contentResolver, uri)) { d, info, _ ->
        val s = 1024f / maxOf(info.size.width, info.size.height)
        if (s < 1f) d.setTargetSize((info.size.width * s).toInt(), (info.size.height * s).toInt())
        d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    } else @Suppress("DEPRECATION") MediaStore.Images.Media.getBitmap(ctx.contentResolver, uri)
    val s = 1024f / maxOf(src.width, src.height)
    if (s < 1f) Bitmap.createScaledBitmap(src, (src.width * s).toInt(), (src.height * s).toInt(), true) else src
}.getOrNull()

private val Danger = Color(0xFFB42318); private val Warn = Color(0xFF9A4A00); private val Safe = Color(0xFF067647)

// Blue / white theme, matching the web app.
private val BlueWhite = lightColorScheme(
    primary = Color(0xFF1D4ED8), onPrimary = Color.White, primaryContainer = Color(0xFFDBE7FD), onPrimaryContainer = Color(0xFF0B2A5B),
    secondary = Color(0xFF2F4A76), background = Color(0xFFF3F7FE), onBackground = Color(0xFF0B2A5B),
    surface = Color.White, onSurface = Color(0xFF0B2A5B), surfaceVariant = Color(0xFFEAF1FD), outline = Color(0xFFD6E2F5),
)

@Composable
fun CheckScreen(vm: CheckViewModel) {
    val ctx = LocalContext.current
    val hindi = LocalContext.current.resources.configuration.locales[0].language == "hi"
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri -> uri?.let { vm.image = loadBitmap(ctx, it) } }
    var confirmCloud by remember { mutableStateOf(false) }
    LaunchedEffect(vm.message) { vm.message?.let { Toast.makeText(ctx, it, Toast.LENGTH_LONG).show(); vm.message = null } }

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp).systemBarsPadding(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(stringResource(R.string.tagline), style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Black, modifier = Modifier.semantics { heading() })
        Text(stringResource(R.string.hero_sub), style = MaterialTheme.typography.bodyLarge)

        // On-device model status + download (from a user tap)
        when (vm.deviceStatus) {
            OnDeviceModelStatus.AVAILABLE -> AssistChip(onClick = {}, label = { Text(stringResource(R.string.ai_ready)) })
            OnDeviceModelStatus.DOWNLOADABLE, OnDeviceModelStatus.DOWNLOADING -> {
                OutlinedButton(onClick = { vm.prepareDevice() }, enabled = vm.downloadProgress == null) { Text(stringResource(R.string.prepare)) }
                vm.downloadProgress?.let { LinearProgressIndicator(progress = { it }, Modifier.fillMaxWidth().semantics { contentDescription = "Download ${(it * 100).toInt()}%" }) }
            }
            else -> AssistChip(onClick = {}, label = { Text(stringResource(R.string.ai_unsupported)) })
        }

        OutlinedButton(onClick = { picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }, Modifier.fillMaxWidth()) { Text(stringResource(R.string.add_screenshot)) }
        vm.image?.let { Image(it.asImageBitmap(), contentDescription = stringResource(R.string.preview), Modifier.fillMaxWidth().heightIn(max = 280.dp)) }
        OutlinedTextField(vm.text, { vm.text = it.take(8000) }, Modifier.fillMaxWidth().heightIn(min = 120.dp), label = { Text(stringResource(R.string.paste_label)) })
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { vm.check() }, enabled = !vm.running, modifier = Modifier.weight(1f)) { Text(if (vm.running) stringResource(R.string.checking) else stringResource(R.string.check)) }
            TextButton(onClick = { vm.clear() }) { Text(stringResource(R.string.clear)) }
        }

        vm.result?.let { r -> ResultView(r, vm, hindi, onCloud = { confirmCloud = true }) }
        Text(stringResource(R.string.disclaimer), style = MaterialTheme.typography.bodySmall, color = Color.Gray)
    }

    if (confirmCloud) AlertDialog(
        onDismissRequest = { confirmCloud = false },
        title = { Text(stringResource(R.string.cloud_title)) },
        text = { Text(stringResource(R.string.cloud_body)) },
        confirmButton = { TextButton(onClick = { confirmCloud = false; vm.check(useCloud = true) }) { Text(stringResource(R.string.cloud_btn)) } },
        dismissButton = { TextButton(onClick = { confirmCloud = false }) { Text(stringResource(android.R.string.cancel)) } },
    )
}

@Composable
fun ResultView(r: Result, vm: CheckViewModel, hindi: Boolean, onCloud: () -> Unit) {
    val ctx = LocalContext.current
    val color = when (r.verdict.level) { "danger" -> Danger; "check" -> Warn; else -> Safe }
    val title = when (r.verdict.level) { "danger" -> R.string.verdict_danger; "check" -> R.string.verdict_check; else -> R.string.verdict_safe }
    fun open(url: String) = runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
    fun copyOpen(v: String, url: String) {
        (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("id", v))
        Toast.makeText(ctx, R.string.copied, Toast.LENGTH_LONG).show(); open(url)
    }

    Card(colors = CardDefaults.cardColors(containerColor = color.copy(alpha = 0.10f)), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(title), color = color, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, modifier = Modifier.semantics { heading() })
            // Hybrid badge: shows response.inferenceSource live.
            val src = when (r.source) { "on_device" -> R.string.on_device; "in_cloud" -> R.string.in_cloud; else -> R.string.rules_only }
            AssistChip(onClick = {}, label = { Text("${stringResource(R.string.read_by)}: ${stringResource(src)}") })
            if (r.sextortion) Text(stringResource(R.string.sextortion_note), color = Safe, fontWeight = FontWeight.SemiBold)
        }
    }
    r.verdict.flags.forEach { f ->
        Card(Modifier.fillMaxWidth()) { Column(Modifier.padding(12.dp)) {
            Text(if (f.severity == "danger") "DANGER" else "CHECK", color = if (f.severity == "danger") Danger else Warn, fontWeight = FontWeight.Black, style = MaterialTheme.typography.labelSmall)
            Text(if (hindi && f.messageHi != null) f.messageHi else f.message)
            TextButton(onClick = { open(f.sourceUrl) }) { Text("${stringResource(R.string.source)}: ${f.source}") }
        } }
    }
    if (r.offerCloud) OutlinedButton(onClick = onCloud, Modifier.fillMaxWidth()) { Text(stringResource(if (r.busy) R.string.busy_cloud else R.string.cloud_btn)) }
    if (r.verdict.flags.isNotEmpty()) {
        TextButton(onClick = { vm.explain() }) { Text(stringResource(R.string.explain)) }
        vm.explanation?.let { Text(it) }
    }
    Text(stringResource(R.string.ids_title), style = MaterialTheme.typography.titleMedium, modifier = Modifier.semantics { heading() })
    if (r.ids.isEmpty() && r.extraction.ids.values.all { it.isEmpty() }) Text(stringResource(R.string.ids_none))
    r.ids.forEach { id ->
        Column {
            Text("${id.type.uppercase()}  ${id.display}${r.hits[id.display]?.let { "  ·  ${it}× reported" } ?: ""}", fontWeight = FontWeight.SemiBold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { copyOpen(id.display, "https://cybercrime.gov.in/") }) { Text(stringResource(R.string.check_i4c)) }
                if (id.type == "upi" || id.type == "account") OutlinedButton(onClick = { copyOpen(id.display, "https://siportal.sebi.gov.in/intermediary/sebi-check") }) { Text(stringResource(R.string.check_sebi)) }
            }
        }
    }
    r.extraction.ids["agentLicenceNumbers"]!!.forEach { l -> OutlinedButton(onClick = { copyOpen(l, "https://emigrate.gov.in/") }) { Text("eMigrate: $l") } }

    Text(stringResource(R.string.act_title), style = MaterialTheme.typography.titleMedium, modifier = Modifier.semantics { heading() })
    Button(onClick = { ctx.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:1930"))) }, colors = ButtonDefaults.buttonColors(containerColor = Danger), modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.call_1930)) }
    OutlinedButton(onClick = { open("https://cybercrime.gov.in/") }, Modifier.fillMaxWidth()) { Text(stringResource(R.string.report_portal)) }
    OutlinedButton(onClick = {
        val share = ctx.getString(R.string.warn_share, r.extraction.scamTypeGuess.replace('_', ' '))
        ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, share).setPackage(null), null))
    }, Modifier.fillMaxWidth()) { Text(stringResource(R.string.warn_family)) }
    if (r.ids.isNotEmpty() && !r.sextortion) TextButton(onClick = { vm.report() }) { Text(stringResource(R.string.crowd_report)) }
}
