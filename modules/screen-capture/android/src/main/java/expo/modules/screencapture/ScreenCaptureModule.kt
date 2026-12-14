package expo.modules.screencapture

import android.app.StatusBarManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.os.Build
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// The app's side of screen capture: wording, the on/off switch, starting a session and taking its result.
class ScreenCaptureModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext) { "The app is not ready." }

  override fun definition() = ModuleDefinition {
    Name("ScreenCapture")

    Function("status") {
      mapOf(
        "ready" to CaptureStore.ready(context),
        "explainerSeen" to CaptureStore.explainerSeen(context),
        "notificationsAllowed" to CaptureStore.notificationsAllowed(context),
        "capturing" to (CaptureService.instance != null),
        "canAddTile" to (Build.VERSION.SDK_INT >= 33),
      )
    }

    Function("saveCopy") { json: String ->
      CaptureStore.saveCopy(context, json)
    }

    Function("setExplainerSeen") {
      CaptureStore.setExplainerSeen(context)
    }

    Function("start") { auto: Boolean ->
      val activity = appContext.currentActivity ?: return@Function false
      activity.startActivity(CaptureActivity.intent(activity, CaptureActivity.ACTION_START).putExtra(CaptureActivity.EXTRA_AUTO, auto))
      true
    }

    Function("takeResult") {
      CaptureStore.takeResult(context)
    }

    // Shows or hides the tile and shortcut with the server's switch, like the share entries (A-13).
    Function("setEnabled") { enabled: Boolean, label: String ->
      val state = if (enabled) PackageManager.COMPONENT_ENABLED_STATE_DEFAULT else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
      for (cls in listOf(CaptureTileService::class.java, CaptureActivity::class.java)) {
        val component = ComponentName(context, cls)
        if (context.packageManager.getComponentEnabledSetting(component) != state) {
          context.packageManager.setComponentEnabledSetting(component, state, PackageManager.DONT_KILL_APP)
        }
      }
      if (!enabled) CaptureService.instance?.finish()
      updateShortcut(enabled, label)
      true
    }

    AsyncFunction("requestAddTile") { label: String, promise: Promise ->
      if (Build.VERSION.SDK_INT < 33) return@AsyncFunction promise.resolve(false)
      val manager = context.getSystemService(StatusBarManager::class.java)
      manager.requestAddTileService(
        ComponentName(context, CaptureTileService::class.java),
        label,
        Icon.createWithResource(context, R.drawable.screen_capture_icon),
        context.mainExecutor,
      ) { result ->
        promise.resolve(
          result == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED ||
            result == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED,
        )
      }
    }
  }

  // A long-press shortcut on the app icon, which can also be dragged to the home screen.
  private fun updateShortcut(enabled: Boolean, label: String) {
    if (Build.VERSION.SDK_INT < 25) return
    val manager = context.getSystemService(ShortcutManager::class.java) ?: return
    val id = "explain-screen"
    runCatching {
      if (!enabled) {
        manager.removeDynamicShortcuts(listOf(id))
        manager.disableShortcuts(listOf(id))
        return
      }
      val intent = CaptureActivity.intent(context, CaptureActivity.ACTION_SHORTCUT).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      val shortcut = ShortcutInfo.Builder(context, id)
        .setShortLabel(label)
        .setLongLabel(label)
        // The launcher draws shortcuts on a light badge, so the white tile icon would vanish there.
        .setIcon(Icon.createWithResource(context, context.applicationInfo.icon))
        .setIntent(intent)
        .build()
      manager.enableShortcuts(listOf(id))
      manager.addDynamicShortcuts(listOf(shortcut))
    }
  }
}
