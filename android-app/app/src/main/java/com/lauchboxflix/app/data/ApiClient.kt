package com.lauchboxflix.app.data

import com.lauchboxflix.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class AppConfig(
    val platformName: String = "LAUCH BOX FLIX",
    val logoUrl: String? = null,
    val backgroundUrl: String? = null,
    val primaryColor: String = "#E50914",
    val welcomeMessage: String = "Bem-vindo ao LAUCH BOX FLIX.",
    val blockedMessage: String = "ACESSO TEMPORARIAMENTE BLOQUEADO. Sua licença precisa ser renovada. Entre em contato com o administrador.",
    val bannerUrls: List<String> = emptyList(),
    val bannerIntervalSeconds: Int = 8,
    val devicePaymentLink: String? = null,
    val devicePixKey: String? = null
)

data class RemoteMessage(
    val id: String,
    val title: String,
    val body: String,
    val durationSeconds: Int = 20,
    val displayMode: String = "ONCE"
)

data class RemoteAppPolicy(
    val packageName: String,
    val isFavorite: Boolean,
    val isAllowed: Boolean
)

data class StoreApp(
    val id: String,
    val name: String,
    val apkUrl: String,
    val description: String? = null
)

class ApiClient {
    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .build()

    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val baseUrl = BuildConfig.API_BASE_URL.trimEnd('/')

    suspend fun activate(activationCode: String, hardwareId: String): Result<JSONObject> =
        withContext(Dispatchers.IO) {
            runCatching {
                val body = JSONObject().apply {
                    put("activation_code", activationCode)
                    put("hardware_id", hardwareId)
                    put("app_version", BuildConfig.VERSION_NAME)
                }
                val req = Request.Builder()
                    .url("$baseUrl/device/activate")
                    .post(body.toString().toRequestBody(jsonType))
                    .build()
                client.newCall(req).execute().use { resp ->
                    val text = resp.body?.string() ?: "{}"
                    val json = JSONObject(text)
                    if (!resp.isSuccessful) throw Exception(json.optString("error", "Erro na ativação"))
                    json
                }
            }
        }

    suspend fun fetchLicense(token: String): Result<JSONObject> =
        withContext(Dispatchers.IO) {
            runCatching {
                val req = Request.Builder()
                    .url("$baseUrl/device/license")
                    .header("Authorization", "Bearer $token")
                    .get()
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    if (!resp.isSuccessful) throw Exception(json.optString("error", "Erro de licença"))
                    json
                }
            }
        }

    suspend fun fetchConfig(token: String): Result<AppConfig> =
        withContext(Dispatchers.IO) {
            runCatching {
                val req = Request.Builder()
                    .url("$baseUrl/device/config")
                    .header("Authorization", "Bearer $token")
                    .get()
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    if (!resp.isSuccessful) throw Exception("Erro ao carregar config")
                    val bannersJson = json.optJSONArray("banner_urls")
                    val banners = buildList {
                        if (bannersJson != null) {
                            for (i in 0 until minOf(bannersJson.length(), 3)) {
                                val u = bannersJson.optString(i)
                                if (u.isNotBlank() && u != "null") add(u)
                            }
                        }
                    }
                    AppConfig(
                        platformName = json.optString("platform_name", "LAUCH BOX FLIX"),
                        logoUrl = json.optString("logo_url").takeIf { it.isNotBlank() && it != "null" },
                        backgroundUrl = json.optString("background_url").takeIf { it.isNotBlank() && it != "null" },
                        primaryColor = json.optString("primary_color", "#E50914"),
                        welcomeMessage = json.optString("welcome_message", "Bem-vindo ao LAUCH BOX FLIX."),
                        blockedMessage = json.optString("blocked_message", "ACESSO TEMPORARIAMENTE BLOQUEADO."),
                        bannerUrls = banners,
                        bannerIntervalSeconds = json.optInt("banner_interval_seconds", 8).coerceIn(3, 60),
                        devicePaymentLink = json.optString("device_payment_link").takeIf { it.isNotBlank() && it != "null" },
                        devicePixKey = json.optString("device_pix_key").takeIf { it.isNotBlank() && it != "null" }
                    )
                }
            }
        }

    suspend fun sendHeartbeat(token: String): Result<JSONObject> =
        withContext(Dispatchers.IO) {
            runCatching {
                val body = JSONObject().apply {
                    put("app_version", BuildConfig.VERSION_NAME)
                }
                val req = Request.Builder()
                    .url("$baseUrl/device/heartbeat")
                    .header("Authorization", "Bearer $token")
                    .post(body.toString().toRequestBody(jsonType))
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    if (!resp.isSuccessful) throw Exception("Heartbeat falhou")
                    json
                }
            }
        }

    suspend fun fetchMessages(token: String): Result<List<RemoteMessage>> =
        withContext(Dispatchers.IO) {
            runCatching {
                val req = Request.Builder()
                    .url("$baseUrl/device/messages")
                    .header("Authorization", "Bearer $token")
                    .get()
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    if (!resp.isSuccessful) throw Exception("Erro ao buscar mensagens")
                    val arr = json.optJSONArray("messages") ?: return@use emptyList()
                    buildList {
                        for (i in 0 until arr.length()) {
                            val item = arr.getJSONObject(i)
                            add(
                                RemoteMessage(
                                    id = item.getString("id"),
                                    title = item.getString("title"),
                                    body = item.getString("body"),
                                    durationSeconds = item.optInt("duration_seconds", 20),
                                    displayMode = item.optString("display_mode", "ONCE")
                                )
                            )
                        }
                    }
                }
            }
        }

    suspend fun ackMessage(token: String, messageId: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val body = JSONObject().apply { put("message_id", messageId) }
                val req = Request.Builder()
                    .url("$baseUrl/device/messages/ack")
                    .header("Authorization", "Bearer $token")
                    .post(body.toString().toRequestBody(jsonType))
                    .build()
                client.newCall(req).execute().use { }
            }
        }

    suspend fun fetchAppPolicies(token: String): Result<List<RemoteAppPolicy>> =
        withContext(Dispatchers.IO) {
            runCatching {
                val req = Request.Builder()
                    .url("$baseUrl/device/apps")
                    .header("Authorization", "Bearer $token")
                    .get()
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    if (!resp.isSuccessful) throw Exception("Erro ao buscar políticas de apps")
                    val arr = json.optJSONArray("policies") ?: return@use emptyList()
                    buildList {
                        for (i in 0 until arr.length()) {
                            val item = arr.getJSONObject(i)
                            add(
                                RemoteAppPolicy(
                                    packageName = item.getString("package_name"),
                                    isFavorite = item.optBoolean("is_favorite", false),
                                    isAllowed = item.optBoolean("is_allowed", true)
                                )
                            )
                        }
                    }
                }
            }
        }

    suspend fun checkUpdate(token: String): Result<JSONObject> =
        withContext(Dispatchers.IO) {
            runCatching {
                val req = Request.Builder()
                    .url("$baseUrl/device/update?version_code=${BuildConfig.VERSION_CODE}")
                    .header("Authorization", "Bearer $token")
                    .get()
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    if (!resp.isSuccessful) throw Exception("Erro ao verificar atualização")
                    json
                }
            }
        }

    suspend fun syncInstalledApps(token: String, apps: List<Pair<String, String>>): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                val arr = org.json.JSONArray()
                apps.forEach { (pkg, label) ->
                    arr.put(JSONObject().apply {
                        put("package_name", pkg)
                        put("app_label", label)
                    })
                }
                val body = JSONObject().apply { put("apps", arr) }
                val req = Request.Builder()
                    .url("$baseUrl/device/apps/sync")
                    .header("Authorization", "Bearer $token")
                    .post(body.toString().toRequestBody(jsonType))
                    .build()
                client.newCall(req).execute().use { }
            }
        }

    suspend fun fetchStoreApps(token: String): Result<List<StoreApp>> =
        withContext(Dispatchers.IO) {
            runCatching {
                val req = Request.Builder()
                    .url("$baseUrl/device/store-apps")
                    .header("Authorization", "Bearer $token")
                    .get()
                    .build()
                client.newCall(req).execute().use { resp ->
                    val json = JSONObject(resp.body?.string() ?: "{}")
                    if (!resp.isSuccessful) throw Exception("Erro ao buscar loja")
                    val arr = json.optJSONArray("apps") ?: return@use emptyList()
                    buildList {
                        for (i in 0 until arr.length()) {
                            val item = arr.getJSONObject(i)
                            add(
                                StoreApp(
                                    id = item.getString("id"),
                                    name = item.getString("name"),
                                    apkUrl = item.getString("apk_url"),
                                    description = item.optString("description").takeIf { it.isNotBlank() && it != "null" }
                                )
                            )
                        }
                    }
                }
            }
        }
}
