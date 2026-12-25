package com.lauchboxflix.app.data

import android.content.Context
import android.os.SystemClock
import android.provider.Settings
import java.time.OffsetDateTime

class LicenseManager(private val context: Context) {
    private val prefs = context.getSharedPreferences("lauch_boxflix_secure", Context.MODE_PRIVATE)

    fun getHardwareId(): String {
        return Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
            ?: "UNKNOWN_HW"
    }

    fun getDeviceToken(): String? = prefs.getString("device_token", null)

    fun getDeviceCode(): String? = prefs.getString("device_code", null)

    fun saveActivation(deviceCode: String, token: String, status: String, expirationIso: String?) {
        prefs.edit()
            .putString("device_code", deviceCode)
            .putString("device_token", token)
            .putString("license_status", status)
            .putString("expiration_date", expirationIso)
            .putLong("last_sync_elapsed_ms", SystemClock.elapsedRealtime())
            .apply()
    }

    fun updateLicenseState(
        status: String,
        expirationIso: String?,
        serverTimeIso: String,
        graceHours: Int
    ) {
        val serverMillis = runCatching { OffsetDateTime.parse(serverTimeIso).toInstant().toEpochMilli() }
            .getOrDefault(System.currentTimeMillis())

        prefs.edit()
            .putString("license_status", status)
            .putString("expiration_date", expirationIso)
            .putLong("last_server_time_ms", serverMillis)
            .putLong("last_sync_elapsed_ms", SystemClock.elapsedRealtime())
            .putInt("offline_grace_hours", graceHours)
            .apply()
    }

    /**
     * Evaluates license locally using monotonic SystemClock.elapsedRealtime()
     * to prevent bypassing expiration by changing the device wall-clock.
     */
    fun getEffectiveStatus(): String {
        val token = getDeviceToken() ?: return "UNACTIVATED"
        if (token.isBlank()) return "UNACTIVATED"

        val status = prefs.getString("license_status", "PENDING") ?: "PENDING"
        if (status == "BLOCKED" || status == "EXPIRED" || status == "PENDING") {
            return status
        }

        val expIso = prefs.getString("expiration_date", null) ?: return "EXPIRED"
        val expMillis = runCatching { OffsetDateTime.parse(expIso).toInstant().toEpochMilli() }.getOrDefault(0L)

        val lastServerMs = prefs.getLong("last_server_time_ms", 0L)
        val lastElapsedMs = prefs.getLong("last_sync_elapsed_ms", 0L)
        val graceHours = prefs.getInt("offline_grace_hours", 24)

        val currentElapsed = SystemClock.elapsedRealtime()
        val elapsedSinceSync = if (currentElapsed >= lastElapsedMs) {
            currentElapsed - lastElapsedMs
        } else {
            // Device rebooted: fall back to persisted server timestamp vs wall clock
            if (lastServerMs > 0L) maxOf(0L, System.currentTimeMillis() - lastServerMs) else 0L
        }

        val estimatedServerNow = lastServerMs + elapsedSinceSync
        if (estimatedServerNow >= expMillis) {
            return "EXPIRED"
        }

        if (elapsedSinceSync > graceHours * 3600_000L) {
            return "BLOCKED"
        }

        return status
    }
}
