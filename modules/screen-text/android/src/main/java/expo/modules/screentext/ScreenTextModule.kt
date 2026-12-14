package expo.modules.screentext

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Reads a screenshot's text on the device so only text ever leaves the phone.
class ScreenTextModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ScreenText")

    AsyncFunction("recognize") { uri: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject(CodedException("ERR_NO_CONTEXT", "The app is not ready to read images.", null))
        return@AsyncFunction
      }
      val image = try {
        InputImage.fromFilePath(context, Uri.parse(uri))
      } catch (e: Exception) {
        promise.reject(CodedException("ERR_IMAGE_UNREADABLE", "This image could not be opened.", e))
        return@AsyncFunction
      }
      TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).process(image)
        .addOnSuccessListener { text ->
          val lines = text.textBlocks.flatMap { block -> block.lines.map { it.text } }
          promise.resolve(mapOf("lines" to lines))
        }
        .addOnFailureListener { e -> promise.reject(CodedException("ERR_OCR_FAILED", e.message ?: "Text recognition failed.", e)) }
    }
  }
}
