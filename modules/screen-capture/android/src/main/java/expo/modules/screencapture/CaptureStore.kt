package expo.modules.screencapture

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

// What the capture pieces share: the server's wording, first-use state and the captured pages on disk.
object CaptureStore {
  private const val PREFS = "docuintelli.screencapture"
  private const val KEY_COPY = "copy"
  private const val KEY_EXPLAINER = "explainerSeen"
  private const val RESULT_TTL_MS = 24L * 60 * 60 * 1000

  // Only used if a capture starts before the app has ever fetched the server's wording.
  private val FALLBACK = mapOf(
    "shortcut_label" to "Explain screen",
    "channel" to "Screen capture",
    "ready_title" to "Ready to capture",
    "ready_text" to "Open what you want to read, then tap Capture.",
    "progress_title" to "{n} screens captured",
    "progress_title_one" to "1 screen captured",
    "progress_text" to "Scroll to the next part, then tap Capture next.",
    "blocked_text" to "That app blocks screen reading. Try another part, or tap Done.",
    "capture" to "Capture",
    "capture_next" to "Capture next",
    "done" to "Done",
    "cancel" to "Cancel",
  )

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun saveCopy(context: Context, json: String) {
    prefs(context).edit().putString(KEY_COPY, json).apply()
  }

  fun text(context: Context, key: String): String {
    val saved = prefs(context).getString(KEY_COPY, null)?.let { runCatching { JSONObject(it) }.getOrNull() }
    return saved?.optString(key)?.takeIf { it.isNotEmpty() } ?: FALLBACK[key] ?: ""
  }

  fun explainerSeen(context: Context) = prefs(context).getBoolean(KEY_EXPLAINER, false)

  fun setExplainerSeen(context: Context) {
    prefs(context).edit().putBoolean(KEY_EXPLAINER, true).apply()
  }

  fun notificationsAllowed(context: Context): Boolean {
    if (Build.VERSION.SDK_INT >= 33 &&
      context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
    ) return false
    return context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
  }

  /** Ready to capture without the app: the explainer was seen and the capture notification can show. */
  fun ready(context: Context) = explainerSeen(context) && notificationsAllowed(context)

  private fun dir(context: Context) = File(context.filesDir, "screen-capture").apply { mkdirs() }
  private fun sessionFile(context: Context) = File(dir(context), "session.json")
  private fun resultFile(context: Context) = File(dir(context), "result.json")

  fun writeSession(context: Context, pages: List<String>, blocked: Int) {
    val json = JSONObject().put("pages", JSONArray(pages)).put("blocked", blocked).put("at", System.currentTimeMillis())
    val tmp = File(dir(context), "session.tmp")
    tmp.writeText(json.toString())
    tmp.renameTo(sessionFile(context))
  }

  /** Turns the session into the result the app picks up; a session with nothing in it is dropped. */
  fun finishSession(context: Context) {
    val session = sessionFile(context)
    if (!session.exists()) return
    val json = runCatching { JSONObject(session.readText()) }.getOrNull()
    val empty = json == null || (json.optJSONArray("pages")?.length() ?: 0) == 0 && json.optInt("blocked") == 0
    if (empty) session.delete() else session.renameTo(resultFile(context))
  }

  fun discardSession(context: Context) {
    sessionFile(context).delete()
  }

  /** The finished capture as JSON, removed once taken; null when there is none or it is over a day old. */
  fun takeResult(context: Context): String? {
    // A session the system ended without Done (process death) is finished here so nothing is lost.
    if (CaptureService.instance == null) finishSession(context)
    val file = resultFile(context)
    if (!file.exists()) return null
    val text = runCatching { file.readText() }.getOrNull()
    file.delete()
    val at = text?.let { runCatching { JSONObject(it).optLong("at") }.getOrNull() } ?: return null
    return if (System.currentTimeMillis() - at < RESULT_TTL_MS) text else null
  }
}
