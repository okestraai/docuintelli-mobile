package expo.modules.screencapture

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ComponentName
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.service.quicksettings.TileService
import android.util.DisplayMetrics
import android.view.WindowManager
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions

// Holds one capture session: the screen is mirrored into memory and read only when the person taps Capture.
class CaptureService : Service() {
  companion object {
    const val ACTION_START = "expo.modules.screencapture.service.START"
    const val ACTION_CANCEL = "expo.modules.screencapture.service.CANCEL"
    const val EXTRA_RESULT_CODE = "resultCode"
    const val EXTRA_DATA = "data"
    // Default importance so the notification opens expanded with its buttons; the channel itself is silent.
    private const val CHANNEL_ID = "explain-capture"
    private const val NOTIFICATION_ID = 4202
    // Long enough for the notification shade or the consent dialog to leave the screen.
    private const val SETTLE_MS = 700L
    // One frame kept for the next tap, plus room for acquireLatestImage to skip ahead to the newest.
    private const val FRAME_BUFFERS = 3
    private const val FRAME_RETRIES = 3
    private const val IDLE_TIMEOUT_MS = 10L * 60 * 1000
    private const val MAX_PAGES = 20

    @Volatile
    var instance: CaptureService? = null
      private set
  }

  private val main = Handler(Looper.getMainLooper())
  private val worker = HandlerThread("screen-capture").apply { start() }
  private val frames = Handler(worker.looper)
  private val recognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

  private var projection: MediaProjection? = null
  private var display: VirtualDisplay? = null
  private var reader: ImageReader? = null
  private var latest: Image? = null
  private val pages = mutableListOf<String>()
  private var blocked = 0
  private var lastWasBlocked = false
  private var reading = false
  private val idle = Runnable { finish() }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_START -> start(intent)
      ACTION_CANCEL -> cancel()
      else -> if (projection == null) stopSelf()
    }
    return START_NOT_STICKY
  }

  private fun start(intent: Intent) {
    // Android 14 requires the foreground service to be running before the projection is created.
    showNotification(foreground = true)
    if (projection != null) return
    val data = intentData(intent) ?: return stop()
    val manager = getSystemService(MediaProjectionManager::class.java)
    val projection = runCatching { manager.getMediaProjection(intent.getIntExtra(EXTRA_RESULT_CODE, 0), data) }.getOrNull() ?: return stop()
    this.projection = projection
    instance = this
    CaptureStore.discardSession(this)
    projection.registerCallback(object : MediaProjection.Callback() {
      // The person stopped sharing from the system's own controls: keep what was captured.
      override fun onStop() {
        main.post { finish() }
      }
    }, main)

    val metrics = screenMetrics()
    val reader = ImageReader.newInstance(metrics.widthPixels, metrics.heightPixels, PixelFormat.RGBA_8888, FRAME_BUFFERS)
    reader.setOnImageAvailableListener({ r ->
      val image = runCatching { r.acquireLatestImage() }.getOrNull() ?: return@setOnImageAvailableListener
      synchronized(this) {
        latest?.close()
        latest = image
      }
    }, frames)
    this.reader = reader
    display = projection.createVirtualDisplay(
      "DocuIntelliCapture", metrics.widthPixels, metrics.heightPixels, metrics.densityDpi,
      DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader.surface, null, frames,
    )
    refreshTile()
    touch()
    if (intent.getBooleanExtra(CaptureActivity.EXTRA_AUTO, false)) captureSoon()
  }

  @Suppress("DEPRECATION")
  private fun intentData(intent: Intent): Intent? =
    if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(EXTRA_DATA, Intent::class.java) else intent.getParcelableExtra(EXTRA_DATA)

  @Suppress("DEPRECATION")
  private fun screenMetrics(): DisplayMetrics {
    val metrics = DisplayMetrics()
    getSystemService(WindowManager::class.java).defaultDisplay.getRealMetrics(metrics)
    return metrics
  }

  /** Captures the screen once the shade or dialog that started it has gone. */
  fun captureSoon() {
    touch()
    main.postDelayed({ capture(FRAME_RETRIES) }, SETTLE_MS)
  }

  private fun capture(retries: Int) {
    if (reading || projection == null) return
    if (pages.size >= MAX_PAGES) return finish()
    val bitmap = synchronized(this) { latest?.let { runCatching { toBitmap(it) }.getOrNull() } }
    if (bitmap == null) {
      // No frame has arrived yet; a screen that never sends one is treated as blocked.
      if (retries > 0) {
        main.postDelayed({ capture(retries - 1) }, SETTLE_MS)
        return
      }
      blocked++
      lastWasBlocked = true
      CaptureStore.writeSession(this, pages, blocked)
      showNotification(foreground = false)
      return
    }
    reading = true
    val cropped = withoutSystemBars(bitmap)
    val dark = mostlyBlack(cropped)
    recognizer.process(InputImage.fromBitmap(cropped, 0))
      .addOnSuccessListener { text ->
        val lines = text.textBlocks.flatMap { block -> block.lines.map { it.text } }
        // Counts only, never the text.
        android.util.Log.d("ScreenCapture", "capture: ${lines.size} lines, dark=$dark")
        when {
          lines.isNotEmpty() -> {
            pages.add(lines.joinToString("\n"))
            lastWasBlocked = false
          }
          // Apps that forbid screen capture come through as plain black frames.
          dark -> {
            blocked++
            lastWasBlocked = true
          }
        }
        CaptureStore.writeSession(this, pages, blocked)
      }
      .addOnCompleteListener {
        reading = false
        cropped.recycle()
        if (projection != null) showNotification(foreground = false)
      }
  }

  private fun toBitmap(image: Image): Bitmap {
    val plane = image.planes[0]
    val rowPixels = plane.rowStride / plane.pixelStride
    val padded = Bitmap.createBitmap(rowPixels, image.height, Bitmap.Config.ARGB_8888)
    plane.buffer.rewind()
    padded.copyPixelsFromBuffer(plane.buffer)
    if (rowPixels == image.width) return padded
    return Bitmap.createBitmap(padded, 0, 0, image.width, image.height).also { padded.recycle() }
  }

  // The clock and battery change between captures and would hide the overlap between pages.
  private fun withoutSystemBars(bitmap: Bitmap): Bitmap {
    val top = dimen("status_bar_height")
    val bottom = dimen("navigation_bar_height")
    val height = bitmap.height - top - bottom
    if (height <= bitmap.height / 2) return bitmap
    return Bitmap.createBitmap(bitmap, 0, top, bitmap.width, height).also { if (it != bitmap) bitmap.recycle() }
  }

  private fun dimen(name: String): Int {
    val id = resources.getIdentifier(name, "dimen", "android")
    return if (id > 0) resources.getDimensionPixelSize(id) else 0
  }

  private fun mostlyBlack(bitmap: Bitmap): Boolean {
    var black = 0
    var total = 0
    for (y in 0 until bitmap.height step maxOf(1, bitmap.height / 60)) {
      for (x in 0 until bitmap.width step maxOf(1, bitmap.width / 30)) {
        val c = bitmap.getPixel(x, y)
        if (Color.red(c) < 8 && Color.green(c) < 8 && Color.blue(c) < 8) black++
        total++
      }
    }
    return total > 0 && black * 100 >= total * 98
  }

  /** Ends the session and leaves what was captured for the app to read. */
  fun finish() {
    if (projection == null) return stop()
    CaptureStore.writeSession(this, pages, blocked)
    CaptureStore.finishSession(this)
    stop()
  }

  private fun cancel() {
    CaptureStore.discardSession(this)
    stop()
  }

  private fun stop() {
    main.removeCallbacks(idle)
    display?.release()
    display = null
    reader?.setOnImageAvailableListener(null, null)
    synchronized(this) {
      latest?.close()
      latest = null
    }
    reader?.close()
    reader = null
    val ending = projection
    projection = null
    ending?.stop()
    instance = null
    stopForegroundCompat()
    stopSelf()
    refreshTile()
  }

  private fun touch() {
    main.removeCallbacks(idle)
    main.postDelayed(idle, IDLE_TIMEOUT_MS)
  }

  private fun refreshTile() {
    runCatching { TileService.requestListeningState(this, ComponentName(this, CaptureTileService::class.java)) }
  }

  private fun showNotification(foreground: Boolean) {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      val channel = NotificationChannel(CHANNEL_ID, CaptureStore.text(this, "channel"), NotificationManager.IMPORTANCE_DEFAULT).apply {
        setSound(null, null)
        enableVibration(false)
        setShowBadge(false)
      }
      manager.createNotificationChannel(channel)
    }
    val notification = buildNotification()
    if (!foreground) return manager.notify(NOTIFICATION_ID, notification)
    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun buildNotification(): Notification {
    val t = { key: String -> CaptureStore.text(this, key) }
    val started = pages.isNotEmpty()
    val title = when {
      !started -> t("ready_title")
      pages.size == 1 -> t("progress_title_one")
      else -> t("progress_title").replace("{n}", pages.size.toString())
    }
    val body = when {
      lastWasBlocked -> t("blocked_text")
      started -> t("progress_text")
      else -> t("ready_text")
    }
    @Suppress("DEPRECATION")
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL_ID) else Notification.Builder(this)
    builder
      .setSmallIcon(R.drawable.screen_capture_icon)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(Notification.BigTextStyle().bigText(body))
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(Notification.CATEGORY_SERVICE)
      .addAction(action(if (started) t("capture_next") else t("capture"), activityIntent(CaptureActivity.ACTION_CAPTURE, 1)))
    if (started || blocked > 0) builder.addAction(action(t("done"), activityIntent(CaptureActivity.ACTION_DONE, 2)))
    val cancel = PendingIntent.getService(this, 3, Intent(this, CaptureService::class.java).setAction(ACTION_CANCEL), PendingIntent.FLAG_IMMUTABLE)
    builder.addAction(action(t("cancel"), cancel))
    if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    return builder.build()
  }

  private fun activityIntent(action: String, code: Int): PendingIntent =
    PendingIntent.getActivity(
      this, code,
      CaptureActivity.intent(this, action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

  private fun action(label: String, intent: PendingIntent) =
    Notification.Action.Builder(null as android.graphics.drawable.Icon?, label, intent).build()

  @Suppress("DEPRECATION")
  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE) else stopForeground(true)
  }

  override fun onDestroy() {
    if (projection != null) finish()
    worker.quitSafely()
    super.onDestroy()
  }
}
