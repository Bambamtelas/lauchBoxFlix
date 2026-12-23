package com.lauchboxflix.app.admin

import android.app.Activity
import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import com.lauchboxflix.app.ui.MainActivity

class LauchDeviceAdminReceiver : DeviceAdminReceiver() {
    companion object {
        fun getComponentName(context: Context): ComponentName =
            ComponentName(context, LauchDeviceAdminReceiver::class.java)

        fun isDeviceOwner(context: Context): Boolean {
            val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
            return dpm.isDeviceOwnerApp(context.packageName)
        }

        fun setAsPersistentLauncherIfDeviceOwner(context: Context) {
            val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
            if (dpm.isDeviceOwnerApp(context.packageName)) {
                val admin = getComponentName(context)
                val filter = IntentFilter(Intent.ACTION_MAIN).apply {
                    addCategory(Intent.CATEGORY_HOME)
                    addCategory(Intent.CATEGORY_DEFAULT)
                }
                val activity = ComponentName(context, MainActivity::class.java)
                dpm.addPersistentPreferredActivity(admin, filter, activity)
            }
        }

        fun enableLockTaskIfManaged(activity: Activity) {
            val dpm = activity.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
            if (dpm.isDeviceOwnerApp(activity.packageName)) {
                setAsPersistentLauncherIfDeviceOwner(activity)
                val admin = getComponentName(activity)
                dpm.setLockTaskPackages(admin, arrayOf(activity.packageName))
                try {
                    activity.startLockTask()
                } catch (_: Exception) {
                }
            }
        }
    }

    override fun onEnabled(context: Context, intent: Intent) {
        super.onEnabled(context, intent)
    }
}
