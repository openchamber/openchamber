import Foundation
import Vision

let root = URL(fileURLWithPath: CommandLine.arguments[1])
let result = try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("result.json"))) as! [String: Any]
let frames = result["frames"] as! [[String: Any]]
guard (result["errors"] as! [String]).isEmpty, frames.count == 100 else {
    fatalError("Expected a completed run with 100 marked frames")
}
var verified: [[String: String]] = []
for frame in frames {
    let label = frame["label"] as! String
    let file = frame["file"] as! String
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.regionOfInterest = CGRect(x: 0.72, y: 0.78, width: 0.27, height: 0.17)
    let image = root.appendingPathComponent("frames").appendingPathComponent(file)
    try VNImageRequestHandler(url: image).perform([request])
    let text = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
    guard text.contains(label) else {
        fatalError("Wrong visible label in \(file): expected \(label), got \(text)")
    }
    verified.append(["file": file, "label": label])
}
try JSONSerialization.data(withJSONObject: verified, options: [.prettyPrinted, .sortedKeys])
    .write(to: root.appendingPathComponent("visible-labels.json"), options: .atomic)
print("Verified \(verified.count) visible labels")
