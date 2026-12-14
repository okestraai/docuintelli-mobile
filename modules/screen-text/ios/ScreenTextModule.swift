import ExpoModulesCore
import Vision

// Reads a screenshot's text on the device so only text ever leaves the phone.
public class ScreenTextModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ScreenText")

    AsyncFunction("recognize") { (uri: String) -> [String: Any] in
      guard let url = URL(string: uri), let data = try? Data(contentsOf: url),
            let image = UIImage(data: data), let cgImage = image.cgImage else {
        throw ImageUnreadableException()
      }
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.usesLanguageCorrection = true
      try VNImageRequestHandler(cgImage: cgImage, options: [:]).perform([request])
      let candidates = (request.results ?? []).compactMap { $0.topCandidates(1).first }
      let confidence = candidates.isEmpty ? 0 : candidates.reduce(0) { $0 + Double($1.confidence) } / Double(candidates.count)
      return ["lines": candidates.map { $0.string }, "confidence": confidence]
    }
  }
}

internal final class ImageUnreadableException: Exception {
  override var reason: String { "This image could not be opened." }
}
