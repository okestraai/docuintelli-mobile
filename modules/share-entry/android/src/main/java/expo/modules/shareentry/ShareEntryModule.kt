package expo.modules.shareentry

import android.content.ComponentName
import android.content.pm.PackageManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Shows or hides DocuIntelli in the share and text-selection menus, and returns to the app that shared.
class ShareEntryModule : Module() {
  private val entries = listOf(".ShareEntry", ".ProcessTextActivity")

  override fun definition() = ModuleDefinition {
    Name("ShareEntry")

    Function("setEnabled") { enabled: Boolean ->
      val context = appContext.reactContext ?: return@Function false
      val state = if (enabled) PackageManager.COMPONENT_ENABLED_STATE_DEFAULT else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
      for (name in entries) {
        val component = ComponentName(context.packageName, context.packageName + name)
        if (context.packageManager.getComponentEnabledSetting(component) != state) {
          context.packageManager.setComponentEnabledSetting(component, state, PackageManager.DONT_KILL_APP)
        }
      }
      true
    }

    Function("moveToBack") {
      appContext.currentActivity?.moveTaskToBack(true) ?: false
    }
  }
}
