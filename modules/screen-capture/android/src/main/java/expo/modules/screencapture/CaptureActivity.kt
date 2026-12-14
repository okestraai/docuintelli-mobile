package expo.modules.screencapture

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle

// Invisible step for every capture action: it asks for consent, and launching it is what closes the notification shade.
class CaptureActivity : Activity() {
  companion object {
    const val ACTION_TILE = "expo.modules.screencapture.TILE"
    const val ACTION_SHORTCUT = "expo.modules.screencapture.SHORTCUT"
    const val ACTION_START = "expo.modules.screencapture.START"
    const val ACTION_CAPTURE = "expo.modules.screencapture.CAPTURE"
    const val ACTION_DONE = "expo.modules.screencapture.DONE"
    const val EXTRA_AUTO = "auto"
    private const val REQUEST_CONSENT = 4201
    private const val STATE_FROM_APP = "fromApp"
    // The app's own screen that explains capture and asks for notifications on first use.
    private const val INTRO_URL = "docuintelli://explain/capture"

    fun intent(context: Context, action: String) = Intent(context, CaptureActivity::class.java).setAction(action)
  }

  private var auto = false
  private var fromApp = false

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    overridePendingTransition(0, 0)
    // Recreated while the consent prompt is open: wait for its answer instead of asking again.
    if (savedInstanceState != null) {
      auto = savedInstanceState.getBoolean(EXTRA_AUTO)
      fromApp = savedInstanceState.getBoolean(STATE_FROM_APP)
      return
    }
    when (intent?.action) {
      ACTION_CAPTURE -> {
        CaptureService.instance?.captureSoon()
        close()
      }
      ACTION_DONE -> {
        CaptureService.instance?.finish()
        packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it) }
        close()
      }
      ACTION_TILE, ACTION_SHORTCUT -> {
        auto = intent.action == ACTION_TILE
        when {
          // A tap on the tile during a capture takes the next screen.
          CaptureService.instance != null -> {
            CaptureService.instance?.captureSoon()
            close()
          }
          !CaptureStore.ready(this) -> {
            val url = "$INTRO_URL?auto=${if (auto) 1 else 0}"
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            close()
          }
          else -> askConsent()
        }
      }
      ACTION_START -> {
        auto = intent.getBooleanExtra(EXTRA_AUTO, false)
        fromApp = true
        askConsent()
      }
      else -> close()
    }
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.putBoolean(EXTRA_AUTO, auto)
    outState.putBoolean(STATE_FROM_APP, fromApp)
  }

  private fun askConsent() {
    val manager = getSystemService(MediaProjectionManager::class.java)
    @Suppress("DEPRECATION")
    startActivityForResult(manager.createScreenCaptureIntent(), REQUEST_CONSENT)
  }

  @Deprecated("Activity result API is not available to a plain Activity")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    @Suppress("DEPRECATION")
    super.onActivityResult(requestCode, resultCode, data)
    if (requestCode == REQUEST_CONSENT && resultCode == RESULT_OK && data != null) {
      val start = Intent(this, CaptureService::class.java)
        .setAction(CaptureService.ACTION_START)
        .putExtra(CaptureService.EXTRA_RESULT_CODE, resultCode)
        .putExtra(CaptureService.EXTRA_DATA, data)
        .putExtra(EXTRA_AUTO, auto)
      if (Build.VERSION.SDK_INT >= 26) startForegroundService(start) else startService(start)
      // Started from inside DocuIntelli: step aside so the app to be read is on screen.
      if (fromApp) moveTaskToBack(true)
    }
    close()
  }

  private fun close() {
    finish()
    overridePendingTransition(0, 0)
  }
}
