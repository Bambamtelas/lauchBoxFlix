package com.lauchboxflix.app.ui

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import com.lauchboxflix.app.data.ApiClient
import com.lauchboxflix.app.data.LicenseManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

class MessageSyncService : Service() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var syncJob: Job? = null
    private val shownOnceIds = mutableSetOf<String>()

    companion object {
        private const val CHANNEL_ID = "lauch_boxflix_sync"
        private const val NOTIFICATION_ID = 1001

        fun start(context: Context) {
            val intent = Intent(context, MessageSyncService::class.java)
            runCatching {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        startForegroundNotification()
        startSyncLoop()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (syncJob?.isActive != true) {
            startSyncLoop()
        }
        return START_STICKY
    }

    private fun startForegroundNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            val channel = NotificationChannel(
                CHANNEL_ID,
                "LAUCH BOX FLIX Sync",
                NotificationManager.IMPORTANCE_LOW
            )
            nm?.createNotificationChannel(channel)
        }

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        val notification = builder
            .setContentTitle("LAUCH BOX FLIX • Conectado")
            .setSmallIcon(android.R.drawable.stat_notify_sync)
            .setOngoing(true)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun startSyncLoop() {
        syncJob?.cancel()
        val licenseManager = LicenseManager(this)
        val apiClient = ApiClient()

        syncJob = serviceScope.launch {
            while (isActive) {
                val token = licenseManager.getDeviceToken()
                if (token != null && Settings.canDrawOverlays(this@MessageSyncService)) {
                    apiClient.fetchMessages(token).onSuccess { msgs ->
                        val nextMsg = msgs.firstOrNull {
                            it.displayMode == "CONTINUOUS" || it.id !in shownOnceIds
                        }
                        if (nextMsg != null) {
                            if (nextMsg.displayMode == "ONCE") shownOnceIds.add(nextMsg.id)
                            val svc = Intent(this@MessageSyncService, MessageOverlayService::class.java).apply {
                                putExtra("title", nextMsg.title)
                                putExtra("body", nextMsg.body)
                                putExtra("duration_seconds", nextMsg.durationSeconds)
                            }
                            runCatching { startService(svc) }.onSuccess {
                                apiClient.ackMessage(token, nextMsg.id)
                            }
                        }
                    }
                }
                delay(30_000L)
            }
        }
    }

    override fun onDestroy() {
        syncJob?.cancel()
        serviceScope.cancel()
        super.onDestroy()
    }
}
