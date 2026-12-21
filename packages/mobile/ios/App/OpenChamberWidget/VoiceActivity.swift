import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

@available(iOS 17, *)
struct VoiceActivity: ActivityAttributes {
    struct ContentState: Codable, Hashable {}
    let token: String
}

// LiveActivityIntent runs in the app process even while the phone is locked.
@available(iOS 17, *)
struct EndVoiceConversation: LiveActivityIntent {
    static let title: LocalizedStringResource = "End voice conversation"
    static let isDiscoverable = false
    static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed
    static var end: ((String) -> Void)?

    @Parameter(title: "Conversation") var token: String

    init() {}
    init(_ token: String) { self.token = token }

    @MainActor
    func perform() async throws -> some IntentResult {
        Self.end?(token)
        return .result()
    }
}

@available(iOS 17, *)
struct VoiceActivityWidget: Widget {
    private func controls(_ token: String) -> some View {
        HStack {
            Label("OpenChamber", systemImage: "mic.fill").font(.headline)
            Spacer()
            Button(role: .destructive, intent: EndVoiceConversation(token)) {
                Image(systemName: "phone.down.fill").frame(minWidth: 44, minHeight: 36)
            }
            .buttonStyle(.borderedProminent)
        }
    }

    var body: some WidgetConfiguration {
        ActivityConfiguration(for: VoiceActivity.self) { context in
            controls(context.attributes.token).padding()
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.bottom) { controls(context.attributes.token) }
            } compactLeading: {
                Image(systemName: "mic.fill")
            } compactTrailing: {
                Image(systemName: "waveform")
            } minimal: {
                Image(systemName: "mic.fill")
            }
        }
    }
}
