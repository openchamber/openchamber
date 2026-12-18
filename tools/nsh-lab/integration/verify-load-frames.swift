import Foundation
import Vision

let root = URL(fileURLWithPath: CommandLine.arguments[1])
let report = try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent("result.json"))) as! [String: Any]
let stages = report["stages"] as! [[String: Any]]
let stage = stages.first { $0["authors"] as? Int == 20 }!
var verified: [[String: String]] = []
for round in stage["rounds"] as! [[String: Any]] {
    for frame in round["frames"] as! [[String: Any]] {
        guard let label = frame["label"] as? String, let file = frame["file"] as? String else { continue }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.regionOfInterest = CGRect(x: 0.72, y: 0.78, width: 0.27, height: 0.17)
        let image = root.appendingPathComponent("frames").appendingPathComponent(file)
        try VNImageRequestHandler(url: image).perform([request])
        let text = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
        guard text.contains(label) else {
            throw NSError(domain: "Frame has no matching label: \(file), expected \(label), found \(text)", code: 1)
        }
        verified.append(["file": file, "label": label])
    }
}
let data = try JSONSerialization.data(withJSONObject: verified, options: [.prettyPrinted, .sortedKeys])
try data.write(to: root.appendingPathComponent("visible-labels.json"), options: .atomic)
print("Verified \(verified.count) visible labels")
