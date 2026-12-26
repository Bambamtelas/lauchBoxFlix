package com.lauchboxflix.app.ui

import android.app.role.RoleManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.core.graphics.drawable.toBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.lauchboxflix.app.BuildConfig
import com.lauchboxflix.app.admin.LauchDeviceAdminReceiver
import com.lauchboxflix.app.data.ApiClient
import com.lauchboxflix.app.data.AppConfig
import com.lauchboxflix.app.data.LicenseManager
import com.lauchboxflix.app.data.RemoteAppPolicy
import com.lauchboxflix.app.data.RemoteMessage
import com.lauchboxflix.app.data.StoreApp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.time.OffsetDateTime
import java.time.temporal.ChronoUnit
import java.util.Date
import java.util.Locale
import java.util.TimeZone

data class InstalledApp(val label: String, val packageName: String, val icon: Drawable? = null)

fun isDefaultLauncher(context: Context): Boolean {
    val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    val resolveInfo = context.packageManager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)
    return resolveInfo?.activityInfo?.packageName == context.packageName
}

@Suppress("DEPRECATION")
fun requestDefaultLauncher(activity: ComponentActivity) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val roleManager = activity.getSystemService(RoleManager::class.java)
        if (roleManager != null && roleManager.isRoleAvailable(RoleManager.ROLE_HOME) && !roleManager.isRoleHeld(RoleManager.ROLE_HOME)) {
            activity.startActivityForResult(roleManager.createRequestRoleIntent(RoleManager.ROLE_HOME), 1001)
            return
        }
    }
    val homeSettings = Intent(Settings.ACTION_HOME_SETTINGS)
    if (homeSettings.resolveActivity(activity.packageManager) != null) {
        activity.startActivity(homeSettings)
    } else {
        activity.startActivity(Intent(Settings.ACTION_SETTINGS))
    }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        LauchDeviceAdminReceiver.enableLockTaskIfManaged(this)
        MessageSyncService.start(this)

        val licenseManager = LicenseManager(this)
        val apiClient = ApiClient()

        setContent {
            LauchBoxFlixApp(licenseManager = licenseManager, apiClient = apiClient)
        }
    }
}

@Composable
fun LauchBoxFlixApp(licenseManager: LicenseManager, apiClient: ApiClient) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var status by remember { mutableStateOf(licenseManager.getEffectiveStatus()) }
    var config by remember { mutableStateOf(AppConfig()) }
    var isOnline by remember { mutableStateOf(true) }
    var appPolicies by remember { mutableStateOf<List<RemoteAppPolicy>>(emptyList()) }
    var activeMessage by remember { mutableStateOf<RemoteMessage?>(null) }
    val shownMessageIds = remember { mutableSetOf<String>() }
    var updateUrl by remember { mutableStateOf<String?>(null) }
    var updateVersion by remember { mutableStateOf<String?>(null) }
    var updateNotes by remember { mutableStateOf<String?>(null) }
    var daysRemaining by remember { mutableStateOf<Long?>(null) }
    var storeApps by remember { mutableStateOf<List<StoreApp>>(emptyList()) }
    var showStoreModal by remember { mutableStateOf(false) }

    suspend fun syncWithServer() {
        val token = licenseManager.getDeviceToken() ?: return
        apiClient.fetchLicense(token).onSuccess { json ->
            isOnline = true
            val expIso = json.optString("expiration_date").takeIf { it.isNotBlank() && it != "null" }
            licenseManager.updateLicenseState(
                status = json.optString("license_status", "PENDING"),
                expirationIso = expIso,
                serverTimeIso = json.optString("server_time", ""),
                graceHours = json.optInt("offline_grace_hours", 24)
            )
            status = licenseManager.getEffectiveStatus()
            daysRemaining = expIso?.let { iso ->
                runCatching {
                    val exp = OffsetDateTime.parse(iso).toLocalDate()
                    val today = OffsetDateTime.now().toLocalDate()
                    ChronoUnit.DAYS.between(today, exp)
                }.getOrNull()
            }
        }.onFailure {
            isOnline = false
            status = licenseManager.getEffectiveStatus()
        }

        apiClient.fetchConfig(token).onSuccess { cfg -> config = cfg }
        val pm = context.packageManager
        val launcherIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val installedList = pm.queryIntentActivities(launcherIntent, PackageManager.MATCH_ALL)
            .map { it.activityInfo.packageName to it.loadLabel(pm).toString() }
            .filter { it.first != context.packageName }
            .distinctBy { it.first }
        apiClient.syncInstalledApps(token, installedList)
        apiClient.fetchAppPolicies(token).onSuccess { policies -> appPolicies = policies }
        apiClient.fetchStoreApps(token).onSuccess { apps -> storeApps = apps }
        if (!Settings.canDrawOverlays(context)) {
            apiClient.fetchMessages(token).onSuccess { msgs ->
                val nextMsg = msgs.firstOrNull { it.id !in shownMessageIds }
                if (nextMsg != null && activeMessage == null) {
                    shownMessageIds.add(nextMsg.id)
                    activeMessage = nextMsg
                    apiClient.ackMessage(token, nextMsg.id)
                }
            }
        }
        apiClient.checkUpdate(token).onSuccess { upd ->
            if (upd.optBoolean("update_available", false)) {
                updateUrl = upd.optString("apk_url").takeIf { it.isNotBlank() }
                updateVersion = upd.optString("version_name").takeIf { it.isNotBlank() }
                updateNotes = upd.optString("release_notes").takeIf { it.isNotBlank() && it != "null" }
            } else {
                updateUrl = null
                updateVersion = null
                updateNotes = null
            }
        }
        apiClient.sendHeartbeat(token)
    }

    LaunchedEffect(activeMessage) {
        val msg = activeMessage ?: return@LaunchedEffect
        delay(msg.durationSeconds * 1000L)
        activeMessage = null
    }

    LaunchedEffect(Unit) {
        if (!isDefaultLauncher(context)) {
            (context as? ComponentActivity)?.let { requestDefaultLauncher(it) }
        }
    }

    LaunchedEffect(Unit) {
        while (true) {
            syncWithServer()
            delay(30_000L)
        }
    }

    DisposableEffect(Unit) {
        val screenOnReceiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                if (intent?.action == Intent.ACTION_SCREEN_ON) {
                    shownMessageIds.clear()
                    scope.launch { syncWithServer() }
                }
            }
        }
        context.registerReceiver(screenOnReceiver, IntentFilter(Intent.ACTION_SCREEN_ON))
        onDispose {
            runCatching { context.unregisterReceiver(screenOnReceiver) }
        }
    }

    val accentColor = remember(config.primaryColor) {
        runCatching { Color(android.graphics.Color.parseColor(config.primaryColor)) }
            .getOrDefault(Color(0xFFE50914))
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0A0A0C))
    ) {
        if (config.backgroundUrl != null && status == "ACTIVE") {
            AsyncImage(
                model = config.backgroundUrl,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            listOf(Color(0xCC0A0A0C), Color(0xEE0A0A0C))
                        )
                    )
            )
        }

        when (status) {
            "UNACTIVATED" -> ActivationScreen(
                accentColor = accentColor,
                hardwareId = licenseManager.getHardwareId(),
                onActivate = { code, onResult ->
                    scope.launch {
                        apiClient.activate(code, licenseManager.getHardwareId())
                            .onSuccess { json ->
                                licenseManager.saveActivation(
                                    deviceCode = json.getString("device_code"),
                                    token = json.getString("device_token"),
                                    status = json.optString("license_status", "PENDING"),
                                    expirationIso = json.optString("expiration_date").takeIf { it != "null" }
                                )
                                syncWithServer()
                                onResult(null)
                            }
                            .onFailure { err ->
                                onResult(err.message ?: "Falha na ativação")
                            }
                    }
                }
            )
            "ACTIVE" -> LoungeHomeScreen(
                config = config,
                accentColor = accentColor,
                deviceCode = licenseManager.getDeviceCode() ?: "—",
                isOnline = isOnline,
                appPolicies = appPolicies,
                daysRemaining = daysRemaining,
                updateUrl = updateUrl,
                updateVersion = updateVersion,
                onOpenApp = { pkg ->
                    val launch = context.packageManager.getLaunchIntentForPackage(pkg)
                    if (launch != null) context.startActivity(launch)
                },
                onUpdateClick = { url ->
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                    context.startActivity(intent)
                },
                onOpenStore = { showStoreModal = true }
            )
            else -> BlockedScreen(
                config = config,
                accentColor = accentColor,
                deviceCode = licenseManager.getDeviceCode() ?: "—",
                status = status,
                onRetry = { scope.launch { syncWithServer() } }
            )
        }

        // Centered OTA Update Card
        if (status == "ACTIVE" && updateUrl != null) {
            val focusRequester = remember { FocusRequester() }
            LaunchedEffect(updateUrl) {
                runCatching { focusRequester.requestFocus() }
            }
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xCC000000)),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    modifier = Modifier
                        .widthIn(min = 360.dp, max = 460.dp)
                        .background(Color(0xFF141418), RoundedCornerShape(20.dp))
                        .border(2.dp, accentColor, RoundedCornerShape(20.dp))
                        .padding(32.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Box(
                        modifier = Modifier
                            .size(56.dp)
                            .background(accentColor.copy(alpha = 0.15f), RoundedCornerShape(14.dp))
                            .border(1.dp, accentColor, RoundedCornerShape(14.dp)),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(text = "⬇", color = accentColor, fontSize = 26.sp, fontWeight = FontWeight.Bold)
                    }
                    Spacer(modifier = Modifier.height(16.dp))
                    Text(
                        text = "ATUALIZAÇÃO DISPONÍVEL",
                        color = Color.White,
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Black,
                        textAlign = TextAlign.Center
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    Text(
                        text = "Uma nova versão do LAUCH BOX FLIX está disponível.",
                        color = Color(0xFFD4D4D8),
                        fontSize = 14.sp,
                        textAlign = TextAlign.Center
                    )
                    if (updateVersion != null) {
                        Spacer(modifier = Modifier.height(6.dp))
                        Text(
                            text = "Nova versão: v$updateVersion",
                            color = accentColor,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    if (updateNotes != null) {
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text = updateNotes!!,
                            color = Color(0xFFA1A1AA),
                            fontSize = 13.sp,
                            textAlign = TextAlign.Center
                        )
                    }
                    Spacer(modifier = Modifier.height(24.dp))
                    Button(
                        onClick = {
                            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(updateUrl))
                            context.startActivity(intent)
                        },
                        colors = ButtonDefaults.buttonColors(containerColor = accentColor),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp)
                            .focusRequester(focusRequester)
                    ) {
                        Text(
                            text = "ATUALIZAR AGORA",
                            color = Color.White,
                            fontSize = 15.sp,
                            fontWeight = FontWeight.Black
                        )
                    }
                }
            }
        }

        // Internal APK Store Modal ("Aplicativos Box Flix")
        if (showStoreModal) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xCC000000)),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    modifier = Modifier
                        .widthIn(min = 440.dp, max = 640.dp)
                        .background(Color(0xFF141418), RoundedCornerShape(20.dp))
                        .border(2.dp, accentColor, RoundedCornerShape(20.dp))
                        .padding(28.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "APLICATIVOS BOX FLIX",
                            color = Color.White,
                            fontSize = 20.sp,
                            fontWeight = FontWeight.Black
                        )
                        Button(
                            onClick = { showStoreModal = false },
                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF27272A))
                        ) {
                            Text("Fechar", color = Color.White)
                        }
                    }
                    Spacer(modifier = Modifier.height(16.dp))
                    if (storeApps.isEmpty()) {
                        Text(
                            text = "Nenhum aplicativo disponível no momento.",
                            color = Color(0xFFA1A1AA),
                            fontSize = 14.sp
                        )
                    } else {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            storeApps.forEach { app ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(Color(0xFF0A0A0C), RoundedCornerShape(12.dp))
                                        .border(1.dp, Color(0xFF27272A), RoundedCornerShape(12.dp))
                                        .padding(14.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(app.name, color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold)
                                        if (app.description != null) {
                                            Text(app.description, color = Color(0xFFA1A1AA), fontSize = 12.sp)
                                        }
                                    }
                                    Button(
                                        onClick = {
                                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(app.apkUrl)))
                                        },
                                        colors = ButtonDefaults.buttonColors(containerColor = accentColor)
                                    ) {
                                        Text("Instalar", color = Color.White, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Centered Message Overlay
        activeMessage?.let { msg ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xBB000000)),
                contentAlignment = Alignment.Center
            ) {
                Column(
                    modifier = Modifier
                        .widthIn(max = 560.dp)
                        .background(Color(0xFF141418), RoundedCornerShape(18.dp))
                        .border(2.dp, accentColor, RoundedCornerShape(18.dp))
                        .padding(28.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    Text(
                        text = msg.title,
                        color = accentColor,
                        fontSize = 20.sp,
                        fontWeight = FontWeight.Black,
                        textAlign = TextAlign.Center
                    )
                    Spacer(modifier = Modifier.height(12.dp))
                    Text(
                        text = msg.body,
                        color = Color.White,
                        fontSize = 16.sp,
                        textAlign = TextAlign.Center
                    )
                }
            }
        }
    }
}

@Composable
fun ActivationScreen(
    accentColor: Color,
    hardwareId: String,
    onActivate: (String, (String?) -> Unit) -> Unit
) {
    var code by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(48.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            text = "LAUCH BOX FLIX",
            color = Color.White,
            fontSize = 36.sp,
            fontWeight = FontWeight.Black,
            letterSpacing = 2.sp
        )
        Spacer(modifier = Modifier.height(12.dp))
        Text(
            text = "Ativação do Dispositivo • ID: $hardwareId",
            color = Color(0xFFA1A1AA),
            fontSize = 14.sp
        )
        Spacer(modifier = Modifier.height(32.dp))

        OutlinedTextField(
            value = code,
            onValueChange = { code = it.uppercase() },
            label = { Text("Código de Ativação (ex: ACT-XXXXXX)") },
            singleLine = true,
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = accentColor,
                unfocusedBorderColor = Color(0xFF27272A),
                focusedTextColor = Color.White,
                unfocusedTextColor = Color.White
            ),
            modifier = Modifier.width(380.dp)
        )

        if (error != null) {
            Spacer(modifier = Modifier.height(12.dp))
            Text(text = error!!, color = accentColor, fontSize = 14.sp)
        }

        Spacer(modifier = Modifier.height(24.dp))
        Button(
            onClick = {
                loading = true
                error = null
                onActivate(code.trim()) { err ->
                    loading = false
                    error = err
                }
            },
            enabled = !loading && code.isNotBlank(),
            colors = ButtonDefaults.buttonColors(containerColor = accentColor),
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier
                .width(240.dp)
                .height(48.dp)
        ) {
            Text(
                text = if (loading) "Ativando..." else "Ativar Dispositivo",
                fontWeight = FontWeight.Bold,
                color = Color.White
            )
        }
    }
}

@Composable
fun LoungeHomeScreen(
    config: AppConfig,
    accentColor: Color,
    deviceCode: String,
    isOnline: Boolean,
    appPolicies: List<RemoteAppPolicy>,
    daysRemaining: Long?,
    updateUrl: String?,
    updateVersion: String?,
    onOpenApp: (String) -> Unit,
    onUpdateClick: (String) -> Unit,
    onOpenStore: () -> Unit
) {
    val context = LocalContext.current
    var currentTime by remember { mutableStateOf("") }
    var bannerIndex by remember { mutableStateOf(0) }

    LaunchedEffect(Unit) {
        if (!isDefaultLauncher(context)) {
            (context as? ComponentActivity)?.let { requestDefaultLauncher(it) }
        }
    }

    LaunchedEffect(Unit) {
        val fmt = SimpleDateFormat("dd/MM/yyyy  •  HH:mm", Locale("pt", "BR")).apply {
            timeZone = TimeZone.getTimeZone("America/Fortaleza")
        }
        while (true) {
            currentTime = fmt.format(Date())
            delay(15_000L)
        }
    }

    LaunchedEffect(config.bannerUrls, config.bannerIntervalSeconds) {
        if (config.bannerUrls.size > 1) {
            while (true) {
                delay(config.bannerIntervalSeconds * 1000L)
                bannerIndex = (bannerIndex + 1) % config.bannerUrls.size
            }
        }
    }

    val policyMap = remember(appPolicies) { appPolicies.associateBy { it.packageName } }

    val installedApps = remember(policyMap) {
        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        pm.queryIntentActivities(intent, PackageManager.MATCH_ALL)
            .map {
                InstalledApp(
                    label = it.loadLabel(pm).toString(),
                    packageName = it.activityInfo.packageName,
                    icon = runCatching { it.loadIcon(pm) }.getOrNull()
                )
            }
            .filter { it.packageName != context.packageName }
            .distinctBy { it.packageName }
            .filter {
                val policy = policyMap[it.packageName]
                if (policyMap.any { (_, p) -> p.isFavorite }) {
                    policy?.isFavorite == true && policy.isAllowed
                } else {
                    policy?.isAllowed != false
                }
            }
            .sortedBy { it.label }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 40.dp, vertical = 24.dp)
    ) {
        // Top Bar: Logo on top-left, Clock/Date on top-right
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (config.logoUrl != null) {
                    AsyncImage(
                        model = config.logoUrl,
                        contentDescription = "Logo",
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .height(64.dp)
                            .widthIn(max = 240.dp)
                    )
                } else {
                    Text(
                        text = config.platformName,
                        color = Color.White,
                        fontSize = 24.sp,
                        fontWeight = FontWeight.Black
                    )
                }
            }

            Column(horizontalAlignment = Alignment.End) {
                Text(text = currentTime, color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
                Text(
                    text = "${if (isOnline) "Online" else "Offline"} • $deviceCode • v${BuildConfig.VERSION_NAME}",
                    color = Color(0xFFA1A1AA),
                    fontSize = 11.sp
                )
            }
        }

        // Expiration Warning (0..3 days)
        if (daysRemaining != null && daysRemaining in 0L..3L) {
            Spacer(modifier = Modifier.height(10.dp))
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(accentColor.copy(alpha = 0.18f), RoundedCornerShape(10.dp))
                    .border(1.dp, accentColor, RoundedCornerShape(10.dp))
                    .padding(horizontal = 16.dp, vertical = 8.dp)
            ) {
                val warnText = if (daysRemaining == 0L) {
                    "Atenção: Sua licença vence hoje! Entre em contato para renovar."
                } else {
                    "Atenção: Sua licença vence em $daysRemaining dia(s)."
                }
                Text(text = warnText, color = Color.White, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
        }

        // Rotating Banners (up to 3) with dot indicators
        if (config.bannerUrls.isNotEmpty()) {
            Spacer(modifier = Modifier.height(14.dp))
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                AsyncImage(
                    model = config.bannerUrls[bannerIndex % config.bannerUrls.size],
                    contentDescription = "Banner",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .fillMaxWidth(0.76f)
                        .height(265.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(Color(0xFF141418), RoundedCornerShape(16.dp))
                        .border(1.dp, accentColor.copy(alpha = 0.7f), RoundedCornerShape(16.dp))
                )
                if (config.bannerUrls.size > 1) {
                    Spacer(modifier = Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        config.bannerUrls.forEachIndexed { idx, _ ->
                            val selected = idx == (bannerIndex % config.bannerUrls.size)
                            Box(
                                modifier = Modifier
                                    .size(if (selected) 10.dp else 8.dp)
                                    .background(
                                        if (selected) accentColor else Color.White.copy(alpha = 0.5f),
                                        RoundedCornerShape(50)
                                    )
                            )
                        }
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(20.dp))

        // Welcome Banner
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF141418), RoundedCornerShape(16.dp))
                .border(1.dp, Color(0xFF27272A), RoundedCornerShape(16.dp))
                .padding(20.dp)
        ) {
            Text(
                text = config.welcomeMessage,
                color = Color.White,
                fontSize = 16.sp,
                fontWeight = FontWeight.Medium
            )
        }

        if (!isDefaultLauncher(context)) {
            Spacer(modifier = Modifier.height(14.dp))
            var launcherFocused by remember { mutableStateOf(false) }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(
                        if (launcherFocused) accentColor.copy(alpha = 0.2f) else Color(0xFF141418),
                        RoundedCornerShape(14.dp)
                    )
                    .border(
                        width = if (launcherFocused) 2.dp else 1.dp,
                        color = if (launcherFocused) accentColor else Color(0xFF27272A),
                        shape = RoundedCornerShape(14.dp)
                    )
                    .onFocusChanged { launcherFocused = it.isFocused }
                    .focusable()
                    .clickable {
                        (context as? ComponentActivity)?.let { requestDefaultLauncher(it) }
                    }
                    .padding(horizontal = 20.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Definir LAUCH BOX FLIX como tela inicial (Launcher padrão)",
                    color = Color.White,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    text = "Selecionar →",
                    color = accentColor,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }

        if (!Settings.canDrawOverlays(context)) {
            Spacer(modifier = Modifier.height(10.dp))
            var overlayFocused by remember { mutableStateOf(false) }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(
                        if (overlayFocused) accentColor.copy(alpha = 0.2f) else Color(0xFF141418),
                        RoundedCornerShape(14.dp)
                    )
                    .border(
                        width = if (overlayFocused) 2.dp else 1.dp,
                        color = if (overlayFocused) accentColor else Color(0xFF27272A),
                        shape = RoundedCornerShape(14.dp)
                    )
                    .onFocusChanged { overlayFocused = it.isFocused }
                    .focusable()
                    .clickable {
                        val overlayIntent = Intent(
                            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:${context.packageName}")
                        )
                        val fallbackIntent = Intent(
                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:${context.packageName}")
                        )
                        runCatching { context.startActivity(overlayIntent) }
                            .onFailure { runCatching { context.startActivity(fallbackIntent) } }
                    }
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Permitir exibir comunicados sobre outros apps",
                    color = Color.White,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold
                )
                Text(
                    text = "Ativar →",
                    color = accentColor,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold
                )
            }
        }

        Spacer(modifier = Modifier.height(24.dp))

        Text(
            text = "APLICATIVOS DISPONÍVEIS",
            color = Color(0xFFA1A1AA),
            fontSize = 13.sp,
            fontWeight = FontWeight.Bold,
            letterSpacing = 1.5.sp
        )
        Spacer(modifier = Modifier.height(12.dp))

        LazyVerticalGrid(
            columns = GridCells.Adaptive(minSize = 180.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            item {
                var storeFocused by remember { mutableStateOf(false) }
                Box(
                    modifier = Modifier
                        .height(100.dp)
                        .background(
                            if (storeFocused) accentColor.copy(alpha = 0.25f) else Color(0xFF1C1C22),
                            RoundedCornerShape(14.dp)
                        )
                        .border(
                            width = if (storeFocused) 2.dp else 1.dp,
                            color = if (storeFocused) accentColor else accentColor.copy(alpha = 0.5f),
                            shape = RoundedCornerShape(14.dp)
                        )
                        .onFocusChanged { storeFocused = it.isFocused }
                        .focusable()
                        .clickable { onOpenStore() }
                        .padding(16.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("⬇", color = accentColor, fontSize = 24.sp, fontWeight = FontWeight.Black)
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "Aplicativos Box Flix",
                            color = Color.White,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            textAlign = TextAlign.Center,
                            maxLines = 1
                        )
                    }
                }
            }
            items(installedApps) { app ->
                var focused by remember { mutableStateOf(false) }
                Box(
                    modifier = Modifier
                        .height(100.dp)
                        .background(
                            if (focused) accentColor.copy(alpha = 0.2f) else Color(0xFF141418),
                            RoundedCornerShape(14.dp)
                        )
                        .border(
                            width = if (focused) 2.dp else 1.dp,
                            color = if (focused) accentColor else Color(0xFF27272A),
                            shape = RoundedCornerShape(14.dp)
                        )
                        .onFocusChanged { focused = it.isFocused }
                        .focusable()
                        .clickable { onOpenApp(app.packageName) }
                        .padding(16.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        if (app.icon != null) {
                            val bmp = remember(app.packageName) {
                                app.icon.toBitmap(width = 96, height = 96).asImageBitmap()
                            }
                            Image(
                                bitmap = bmp,
                                contentDescription = app.label,
                                modifier = Modifier.size(44.dp)
                            )
                            Spacer(modifier = Modifier.height(6.dp))
                        }
                        Text(
                            text = app.label,
                            color = Color.White,
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            textAlign = TextAlign.Center,
                            maxLines = 1
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun BlockedScreen(
    config: AppConfig,
    accentColor: Color,
    deviceCode: String,
    status: String,
    onRetry: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0A0A0C))
            .padding(48.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            text = config.platformName,
            color = Color.White,
            fontSize = 28.sp,
            fontWeight = FontWeight.Black
        )
        Spacer(modifier = Modifier.height(24.dp))
        Box(
            modifier = Modifier
                .background(accentColor.copy(alpha = 0.15f), RoundedCornerShape(12.dp))
                .border(1.dp, accentColor, RoundedCornerShape(12.dp))
                .padding(horizontal = 24.dp, vertical = 12.dp)
        ) {
            Text(
                text = "ACESSO TEMPORARIAMENTE BLOQUEADO",
                color = accentColor,
                fontSize = 20.sp,
                fontWeight = FontWeight.Bold
            )
        }
        Spacer(modifier = Modifier.height(20.dp))
        Text(
            text = config.blockedMessage,
            color = Color(0xFFD4D4D8),
            fontSize = 16.sp,
            textAlign = TextAlign.Center,
            modifier = Modifier.widthIn(max = 620.dp)
        )
        Spacer(modifier = Modifier.height(16.dp))
        Text(
            text = "Identificação do Dispositivo: $deviceCode  •  Status: $status",
            color = Color(0xFF71717A),
            fontSize = 13.sp
        )
        Spacer(modifier = Modifier.height(28.dp))
        Button(
            onClick = onRetry,
            colors = ButtonDefaults.buttonColors(containerColor = accentColor),
            shape = RoundedCornerShape(12.dp)
        ) {
            Text("Verificar Novamente", color = Color.White, fontWeight = FontWeight.Bold)
        }
    }
}
