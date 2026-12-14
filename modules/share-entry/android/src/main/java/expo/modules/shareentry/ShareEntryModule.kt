package expo.modules.shareentry

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Shows or hides DocuIntelli in the share and text-selection menus, and returns to the app that shared.
class ShareEntryModule : Module() {
  private val entries = listOf(".ShareEntry", ".ProcessTextActivity")

  override fun definition() = ModuleDefinition {
    Name("ShareEntry")

    Function("setEnabled") { enabled: Boolean, label: String ->
      val context = appContext.reactContext ?: return@Function false
      val state = if (enabled) PackageManager.COMPONENT_ENABLED_STATE_DEFAULT else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
      for (name in entries) {
        val component = ComponentName(context.packageName, context.packageName + name)
        if (context.packageManager.getComponentEnabledSetting(component) != state) {
          context.packageManager.setComponentEnabledSetting(component, state, PackageManager.DONT_KILL_APP)
        }
      }
      updateShareShortcut(context, enabled && label.isNotBlank(), label)
      true
    }

    Function("moveToBack") {
      appContext.currentActivity?.moveTaskToBack(true) ?: false
    }
  }

  // Pins DocuIntelli at the top of the share menu (G-A5); the share itself still arrives through the alias.
  private fun updateShareShortcut(context: Context, enabled: Boolean, label: String) {
    if (Build.VERSION.SDK_INT < 29) return
    val manager = context.getSystemService(ShortcutManager::class.java) ?: return
    runCatching {
      if (!enabled) {
        manager.removeDynamicShortcuts(listOf(SHORTCUT_ID))
        if (Build.VERSION.SDK_INT >= 30) manager.removeLongLivedShortcuts(listOf(SHORTCUT_ID))
        return
      }
      val open = Intent(Intent.ACTION_VIEW, Uri.parse("docuintelli://explain/new")).setPackage(context.packageName)
      val shortcut = ShortcutInfo.Builder(context, SHORTCUT_ID)
        .setShortLabel(label)
        .setLongLabel(label)
        .setIcon(Icon.createWithResource(context, context.applicationInfo.icon))
        .setCategories(setOf(context.packageName + SHARE_CATEGORY))
        .setIntent(open)
        .apply { if (Build.VERSION.SDK_INT >= 30) setLongLived(true) }
        .build()
      if (Build.VERSION.SDK_INT >= 30) manager.pushDynamicShortcut(shortcut) else manager.addDynamicShortcuts(listOf(shortcut))
    }
  }

  companion object {
    private const val SHORTCUT_ID = "explain-share"
    // Must match the category in res/xml/share_targets.xml, which plugins/withProcessText.js writes.
    private const val SHARE_CATEGORY = ".category.EXPLAIN_SHARE"
  }
}
