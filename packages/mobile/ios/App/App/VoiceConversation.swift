import ActivityKit
import AVFoundation
import Capacitor
import MediaPlayer
import WebKit

@objc(VoiceConversationPlugin)
public final class VoiceConversationPlugin: CAPPlugin, CAPBridgedPlugin, AVAudioPlayerDelegate {
    public let identifier = "VoiceConversationPlugin"
    public let jsName = "VoiceConversation"
    public let pluginMethods: [CAPPluginMethod] = ["start", "stop", "play", "stopPlayback"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }

    // All session transitions, including remote commands, run on the main queue.
    private let session = AVAudioSession.sharedInstance()
    private var pending: CAPPluginCall?
    private var id: String?
    private var engine: AVAudioEngine?
    private var player: AVAudioPlayer?
    private var playbackID: String?
    private var observers: [NSObjectProtocol] = []
    private var commands: [(MPRemoteCommand, Any, Bool)] = []
    private var restore: (() -> Void)?
    private var watchdog: Timer?
    private var receivedAudio = false
    private var waitingForPage = false
    private var navigation: NSKeyValueObservation?
    private var dismissActivity: (() -> Void)?

    public override func load() {
        if #available(iOS 17, *) {
            for activity in Activity<VoiceActivity>.activities {
                Task { await activity.end(nil, dismissalPolicy: .immediate) }
            }
        }
    }

    @objc func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let id = call.getString("id"), !id.isEmpty else { return call.reject("Missing id") }
            if self.id == id { return call.resolve() }
            guard self.pending == nil, self.id == nil else { return call.reject("busy") }
            guard UIApplication.shared.applicationState == .active else { return call.reject("inactive") }
            self.pending = call
            self.observeNavigation()
            self.session.requestRecordPermission { allowed in
                DispatchQueue.main.async {
                    guard self.pending === call else { return }
                    self.pending = nil
                    guard allowed, UIApplication.shared.applicationState != .background else {
                        self.navigation = nil
                        return call.reject(allowed ? "inactive" : "denied")
                    }
                    do {
                        try self.begin(id)
                        call.resolve()
                    } catch {
                        self.releaseAudio()
                        call.reject("audio-unavailable")
                    }
                }
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let id = call.getString("id") else { return call.reject("Missing id") }
            if self.pending?.getString("id") == id { self.cancelStart() }
            if self.id == id { self.finish("ended", "stopped") }
            call.resolve()
        }
    }

    private func observeNavigation() {
        navigation = webView?.observe(\.isLoading) { [weak self] view, _ in
            guard view.isLoading else { return }
            self?.cancelStart()
            self?.finish("ended", "disconnected")
        }
    }

    private func cancelStart() {
        navigation = nil
        pending?.reject("cancelled")
        pending = nil
    }

    private func begin(_ id: String) throws {
        let engine = AVAudioEngine()
        observeAudio(engine)
        let category = session.category, mode = session.mode, options = session.categoryOptions
        let logging = bridge?.config.loggingEnabled ?? false
        let preferences = webView?.configuration.preferences
        var restoreScheduling: (() -> Void)?
        if #available(iOS 17, *), let preferences {
            let previous = preferences.inactiveSchedulingPolicy
            preferences.inactiveSchedulingPolicy = .none
            restoreScheduling = { preferences.inactiveSchedulingPolicy = previous }
        }
        // Debug Capacitor prints the first 256 bytes of every result, including PCM.
        (bridge as? CapacitorBridge)?.dispatchQueue.async { CAPLog.enableLogging = false }
        webView?.evaluateJavaScript("window.Capacitor.isLoggingEnabled = false")
        restore = { [weak self, session] in
            restoreScheduling?()
            (self?.bridge as? CapacitorBridge)?.dispatchQueue.async { CAPLog.enableLogging = logging }
            self?.webView?.evaluateJavaScript("window.Capacitor.isLoggingEnabled = \(logging)")
            try? session.setActive(false, options: .notifyOthersOnDeactivation)
            try? session.setCategory(category, mode: mode, options: options)
        }
        try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try session.setActive(true)
        let input = engine.inputNode
        try input.setVoiceProcessingEnabled(true)
        let format = input.outputFormat(forBus: 0)
        guard let capture = VoiceCapture(format) else { throw VoiceCapture.Failure.unavailable }
        self.engine = engine
        input.installTap(onBus: 0, bufferSize: AVAudioFrameCount(format.sampleRate * 0.08), format: format) {
            [weak self, weak engine] buffer, _ in
            let blocks = try? capture.convert(buffer)
            DispatchQueue.main.async {
                guard let self, let engine, self.engine === engine else { return }
                guard let blocks else { return self.finish("paused", "audio-error") }
                for block in blocks {
                    self.receivedAudio = true
                    self.sendPCM(block, id: id, engine: engine)
                }
            }
        }
        try engine.start()
        self.id = id
        installControls(engine)
        receivedAudio = false
        waitingForPage = false
        watchdog = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self, weak engine] _ in
            guard let self, let engine, self.engine === engine else { return }
            guard self.receivedAudio, !self.waitingForPage else {
                return self.finish("paused", self.waitingForPage ? "disconnected" : "audio-error")
            }
            self.receivedAudio = false
            self.waitingForPage = true
            self.webView?.evaluateJavaScript("!!window.Capacitor") { [weak self, weak engine] result, _ in
                guard let self, let engine, self.engine === engine else { return }
                self.waitingForPage = result as? Bool != true
            }
        }
    }

    private func sendPCM(_ block: String, id: String, engine: AVAudioEngine) {
        (bridge as? CapacitorBridge)?.dispatchQueue.async { [weak engine] in
            guard let engine else { return }
            guard self.hasListeners("pcm") else {
                DispatchQueue.main.async {
                    if self.engine === engine { self.finish("ended", "disconnected") }
                }
                return
            }
            self.notifyListeners("pcm", data: ["id": id, "pcm": block])
        }
    }

    private func emit(_ event: String, _ data: [String: String]) {
        (bridge as? CapacitorBridge)?.dispatchQueue.async {
            self.notifyListeners(event, data: data)
        }
    }

    private func observeAudio(_ engine: AVAudioEngine) {
        func observe(_ name: Notification.Name, reason: @escaping (Notification) -> String?) {
            observers.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) {
                [weak self, weak engine] notification in
                guard let reason = reason(notification) else { return }
                DispatchQueue.main.async {
                    guard let self, let engine, self.engine === engine else { return }
                    self.finish("paused", reason)
                }
            })
        }
        observe(AVAudioSession.interruptionNotification) {
            $0.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue
                ? "interruption" : nil
        }
        observe(AVAudioSession.routeChangeNotification) {
            $0.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue
                ? "route-lost" : nil
        }
        observe(AVAudioSession.mediaServicesWereLostNotification) { _ in "audio-error" }
        observe(AVAudioSession.mediaServicesWereResetNotification) { _ in "audio-error" }
    }

    private func installControls(_ engine: AVAudioEngine) {
        if #available(iOS 17, *), ActivityAuthorizationInfo().areActivitiesEnabled {
            let token = UUID().uuidString
            if let activity = try? Activity.request(
                attributes: VoiceActivity(token: token),
                content: ActivityContent(state: VoiceActivity.ContentState(), staleDate: nil)
            ) {
                EndVoiceConversation.end = { [weak self] value in
                    if value == token { self?.finish("ended", "remote") }
                }
                dismissActivity = {
                    EndVoiceConversation.end = nil
                    Task { await activity.end(nil, dismissalPolicy: .immediate) }
                }
            }
        }
        let center = MPRemoteCommandCenter.shared()
        for command in [center.stopCommand, center.pauseCommand, center.togglePlayPauseCommand] {
            let enabled = command.isEnabled
            command.isEnabled = true
            let token = command.addTarget { [weak self, weak engine] _ in
                DispatchQueue.main.async {
                    guard let self, let engine, self.engine === engine else { return }
                    self.finish("ended", "remote")
                }
                return .success
            }
            commands.append((command, token, enabled))
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = [
            MPMediaItemPropertyTitle: "OpenChamber",
            MPNowPlayingInfoPropertyIsLiveStream: true,
            MPNowPlayingInfoPropertyPlaybackRate: 1.0
        ]
    }

    private func finish(_ state: String, _ reason: String) {
        guard let id else { return }
        self.id = nil
        releaseAudio()
        emit("state", ["id": id, "state": state, "reason": reason])
    }

    private func releaseAudio() {
        dismissActivity?()
        dismissActivity = nil
        navigation = nil
        watchdog?.invalidate()
        watchdog = nil
        observers.forEach { NotificationCenter.default.removeObserver($0) }
        observers.removeAll()
        cancelPlayback()
        engine?.stop()
        engine?.inputNode.removeTap(onBus: 0)
        engine = nil
        if !commands.isEmpty { MPNowPlayingInfoCenter.default().nowPlayingInfo = nil }
        for (command, token, enabled) in commands {
            command.removeTarget(token)
            command.isEnabled = enabled
        }
        commands.removeAll()
        restore?()
        restore = nil
    }

    @objc func play(_ call: CAPPluginCall) {
        guard let id = call.getString("id"), let playbackID = call.getString("playbackId"),
              !playbackID.isEmpty, let audio = call.getString("audio") else { return call.reject("invalid-playback") }
        DispatchQueue.main.async {
            guard self.id == id else { return call.reject("inactive") }
            self.cancelPlayback()
            self.playbackID = playbackID
            guard let data = Data(base64Encoded: audio), let player = try? AVAudioPlayer(data: data) else {
                self.completePlayback(false)
                return call.reject("invalid-audio")
            }
            self.player = player
            player.delegate = self
            player.volume = min(1, max(0, call.getFloat("volume", 1)))
            guard player.play() else {
                self.completePlayback(false)
                return call.reject("playback-failed")
            }
            call.resolve()
        }
    }

    @objc func stopPlayback(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let id = call.getString("id") else { return call.reject("Missing id") }
            if self.id == id { self.cancelPlayback() }
            call.resolve()
        }
    }

    private func cancelPlayback() {
        player?.delegate = nil
        player?.stop()
        player = nil
        playbackID = nil
    }

    private func completePlayback(_ success: Bool) {
        guard let id, let playbackID else { return }
        cancelPlayback()
        emit("playback", ["id": id, "playbackId": playbackID, "status": success ? "ended" : "error"])
    }

    public func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        if player === self.player { completePlayback(flag) }
    }

    public func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        if player === self.player { completePlayback(false) }
    }
}

// One streaming converter per tap. Hardware buffers need not end on an 80 ms boundary.
private final class VoiceCapture {
    enum Failure: Error { case unavailable }
    private let converter: AVAudioConverter
    private let output: AVAudioPCMBuffer
    private var pending = Data()

    init?(_ format: AVAudioFormat) {
        guard format.sampleRate > 0, format.channelCount > 0,
              let mono = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: false),
              let converter = AVAudioConverter(from: format, to: mono),
              let output = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: 1280) else { return nil }
        self.converter = converter
        self.output = output
    }

    func convert(_ buffer: AVAudioPCMBuffer) throws -> [String] {
        var supplied = false
        var blocks: [String] = []
        while true {
            let status = converter.convert(to: output, error: nil) { _, status in
                if supplied { status.pointee = .noDataNow; return nil }
                supplied = true
                status.pointee = .haveData
                return buffer
            }
            guard status != .error, let samples = output.int16ChannelData else { throw Failure.unavailable }
            pending.append(Data(bytes: samples[0], count: Int(output.frameLength) * 2))
            while pending.count >= 2560 {
                blocks.append(pending.prefix(2560).base64EncodedString())
                pending.removeFirst(2560)
            }
            if status != .haveData || output.frameLength == 0 { return blocks }
        }
    }
}
