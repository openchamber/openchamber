import UIKit
import Capacitor
import CryptoKit
import GameController
import UserNotifications
import WebKit
import WidgetKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

    // Forward APNs registration to Capacitor so @capacitor/push-notifications can
    // deliver the device token / error to the JS `registration` / `registrationError`
    // listeners. Required because this app uses a custom AppDelegate (not the stock
    // Capacitor template, which already posts these notifications).
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    // A background push from the server that removes notifications whose cause was handled
    // elsewhere (PushClearing), and sets the icon badge to the count that remains. iOS wakes
    // the app for it unless the user swiped the app away; those notifications then go with
    // the next visible push.
    func application(
        _ application: UIApplication,
        didReceiveRemoteNotification userInfo: [AnyHashable: Any],
        fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
    ) {
        let entries = PushClearing.entries(in: userInfo)
        guard !entries.isEmpty else {
            completionHandler(.noData)
            return
        }
        let badge = userInfo["badge"] as? Int
        PushClearing.removeDelivered(entries) {
            DispatchQueue.main.async {
                // While the app is in front its badge stays cleared (sceneDidBecomeActive).
                if let badge, application.applicationState != .active {
                    if #available(iOS 17.0, *) {
                        UNUserNotificationCenter.current().setBadgeCount(badge)
                    } else {
                        UIApplication.shared.applicationIconBadgeNumber = badge
                    }
                }
                completionHandler(.newData)
            }
        }
    }

}

/// APNs environment of this build: "development" for Xcode/dev-signed installs,
/// "production" for TestFlight/App Store. Read from the embedded provisioning profile's
/// aps-environment entitlement; App Store builds carry no embedded profile and are
/// production. Exposed to the web layer so the server can deliver each device token to
/// the APNs endpoint that actually knows it (sandbox vs production).
let apnsEnvironment: String = {
    #if targetEnvironment(simulator)
    return "development"
    #else
    guard let path = Bundle.main.path(forResource: "embedded", ofType: "mobileprovision"),
          let data = FileManager.default.contents(atPath: path),
          // isoLatin1, not ascii/utf8: the profile is a binary CMS envelope around the XML
          // plist, and only Latin-1 decodes arbitrary bytes without returning nil.
          let profile = String(data: data, encoding: .isoLatin1) else {
        return "production"
    }
    let pattern = "<key>aps-environment</key>\\s*<string>development</string>"
    return profile.range(of: pattern, options: .regularExpression) != nil ? "development" : "production"
    #endif
}()

/// The key this phone opens end-to-end sealed push text with (base64, 32 bytes).
/// Made once and kept in the App Group, where the notification service
/// extension reads it; the web layer hands it to the server with the push
/// token (`__OPENCHAMBER_PUSH_KEY__`, useNativePushRegistration). The relay,
/// Apple and Google then carry only sealed text. See the server's push-seal.js.
let pushSealKey: String = {
    let storageKey = "pushSealKey"
    let defaults = UserDefaults(suiteName: "group.com.openchamber.app")
    if let stored = defaults?.string(forKey: storageKey),
       Data(base64Encoded: stored)?.count == 32 {
        return stored
    }
    var bytes = [UInt8](repeating: 0, count: 32)
    guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
        return ""
    }
    let key = Data(bytes).base64EncodedString()
    defaults?.set(key, forKey: storageKey)
    return key
}()

/// The P-256 key this phone opens `v2.` sealed pushes with, which a server seals to an
/// OpenChamber account device without ever holding a shared secret. Made once and kept in the
/// App Group next to the v1 key, where the notification service extension reads it. Nil when
/// the App Group is unavailable, since the extension could not open anything sealed to it.
let pushSealPrivateKeyV2: P256.KeyAgreement.PrivateKey? = {
    let storageKey = "pushSealKeyV2"
    guard let defaults = UserDefaults(suiteName: "group.com.openchamber.app") else { return nil }
    if let stored = defaults.string(forKey: storageKey),
       let raw = Data(base64Encoded: stored),
       let key = try? P256.KeyAgreement.PrivateKey(rawRepresentation: raw) {
        return key
    }
    let key = P256.KeyAgreement.PrivateKey()
    defaults.set(key.rawRepresentation.base64EncodedString(), forKey: storageKey)
    return key
}()

/// The public half of `pushSealPrivateKeyV2` as JWK JSON (`__OPENCHAMBER_PUSH_SEAL_JWK__`,
/// mobilePushSealKey.ts), or "" when there is no key.
let pushSealPublicJwkV2: String = {
    guard let point = pushSealPrivateKeyV2?.publicKey.x963Representation, point.count == 65 else { return "" }
    let base64url = { (bytes: Data) -> String in
        bytes.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
    let jwk = [
        "kty": "EC",
        "crv": "P-256",
        "x": base64url(point.subdata(in: 1..<33)),
        "y": base64url(point.subdata(in: 33..<65)),
    ]
    guard let data = try? JSONSerialization.data(withJSONObject: jwk, options: [.sortedKeys]),
          let text = String(data: data, encoding: .utf8) else { return "" }
    return text
}()

/// Bridge subclass (referenced from Main.storyboard) whose job is to expose native-only
/// facts to the web layer as document-start user scripts. These run before any page JS,
/// so consumers always see them — injecting later from the scene lifecycle raced the
/// consumer (push registration) and lost on first launch.
///
/// The scripts must be added in capacitorDidLoad(), NOT webViewConfiguration(for:): Capacitor's
/// prepareWebView replaces the configuration's userContentController with its own right after
/// calling webViewConfiguration(for:), which silently discards any user script added there.
/// capacitorDidLoad() runs after that swap but before loadWebView() starts the initial page load.
class BridgeViewController: CAPBridgeViewController {
    private var keyboardObservers: [NSObjectProtocol] = []
    private var pageLoadObserver: NSKeyValueObservation?
    private var windowControlsInsets = UIEdgeInsets.zero

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        // GCKeyboard is the only authoritative answer to "is a hardware keyboard
        // attached?". The web layer can otherwise only INFER it from a keyboard
        // that never appears, which costs the user one focus before the layout
        // settles — so the state is stamped at document start and kept live.
        //
        // At this point GameController has usually NOT finished discovery yet, so
        // an already-attached keyboard still reads as nil here. The stamp is only
        // the optimistic first answer; refreshHardwareKeyboardState() below is
        // what actually settles it once the page exists.
        let attached = GCKeyboard.coalesced != nil
        let source = """
        window.__OPENCHAMBER_APNS_ENV__ = '\(apnsEnvironment)';
        window.__OPENCHAMBER_PUSH_KEY__ = '\(pushSealKey)';
        window.__OPENCHAMBER_PUSH_SEAL_JWK__ = '\(pushSealPublicJwkV2)';
        window.__OPENCHAMBER_HARDWARE_KEYBOARD__ = \(attached ? "true" : "false");
        """
        webView?.configuration.userContentController.addUserScript(
            WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true)
        )
        observeHardwareKeyboard()
        observeWindowControls()
        // App-local plugin: iOS Shortcuts / Siri new-session requests (ShortcutRequests.swift).
        bridge?.registerPluginInstance(ShortcutRequestsPlugin())
        bridge?.registerPluginInstance(RuntimeWebSocketPlugin())
        bridge?.registerPluginInstance(MobileDevTunnelPlugin())
        bridge?.registerPluginInstance(KeepAwakePlugin())
        bridge?.registerPluginInstance(SharedFilesPlugin())
        bridge?.registerPluginInstance(PushBannersPlugin())
        bridge?.registerPluginInstance(PushSealDevicesPlugin())
        bridge?.registerPluginInstance(AccountKeyPlugin())
        bridge?.registerPluginInstance(PictureSavePlugin())
        bridge?.registerPluginInstance(VoiceConversationPlugin())
        restrictBridgeToMainFrame()
    }

    /// Capacitor answers its `bridge` message handler from every frame, and
    /// WebKit exposes the handler to cross-origin frames too. Extension panels
    /// and the dev-server preview are such frames, running pages the app does
    /// not control, so only the app's own document may call native plugins.
    private func restrictBridgeToMainFrame() {
        guard let handler = (bridge as? CapacitorBridge)?.webViewDelegationHandler else { return }
        let controller = handler.contentController
        controller.removeScriptMessageHandler(forName: "bridge")
        controller.add(MainFrameBridgeHandler(target: handler), name: "bridge")
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        // Two races make a single early publish unreliable for a keyboard that was
        // ALREADY attached at launch, which is why it only ever worked when the
        // user plugged one in afterwards:
        //  - GCKeyboardDidConnect for a pre-attached keyboard fires during launch,
        //    before the web page exists, so its evaluateJavaScript lands in a
        //    context the page load then throws away;
        //  - GameController can populate `coalesced` a beat after launch anyway.
        // Re-publishing across the first seconds covers both; the web side adopts
        // idempotently, so repeats are free.
        refreshHardwareKeyboardState()
        for delay in [0.3, 1.0, 2.5] {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                self?.refreshHardwareKeyboardState()
            }
        }
    }

    /// The status bar plugin lowers the web view by the status bar's height minus its own top
    /// inset after every resize. A windowed iPad app lies below the status bar, so that left
    /// an empty strip above the page.
    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        guard traitCollection.userInterfaceIdiom == .pad, let bounds = view.superview?.bounds, view.frame != bounds else { return }
        view.frame = bounds
    }

    /// Re-read GameController and push the current answer to the web layer.
    /// Also called when the app returns to the foreground — a keyboard can be
    /// attached or detached while backgrounded, with no notification delivered.
    func refreshHardwareKeyboardState() {
        publishHardwareKeyboardState(GCKeyboard.coalesced != nil)
    }

    private func observeHardwareKeyboard() {
        let center = NotificationCenter.default
        keyboardObservers = [
            center.addObserver(forName: .GCKeyboardDidConnect, object: nil, queue: .main) { [weak self] _ in
                self?.publishHardwareKeyboardState(true)
            },
            center.addObserver(forName: .GCKeyboardDidDisconnect, object: nil, queue: .main) { [weak self] _ in
                // A second keyboard may still be attached (Stage Manager, dock swaps).
                self?.publishHardwareKeyboardState(GCKeyboard.coalesced != nil)
            },
        ]
    }

    private func publishHardwareKeyboardState(_ attached: Bool) {
        let value = attached ? "true" : "false"
        webView?.evaluateJavaScript("""
        window.__OPENCHAMBER_HARDWARE_KEYBOARD__ = \(value);
        window.dispatchEvent(new CustomEvent('oc:hardware-keyboard', { detail: { attached: \(value) } }));
        """)
    }

    /// iPadOS draws the window buttons of a windowed app over its top corner and reports them
    /// only through the corner-adapted safe area, which CSS cannot read. The page gets the
    /// room they take on each side as `--oc-window-controls-left/right`; its top rows step
    /// aside by it. Both are 0 in full screen and on iPhone.
    private func observeWindowControls() {
        guard #available(iOS 26.0, *), traitCollection.userInterfaceIdiom == .pad, let webView else { return }
        let probe = WindowControlsProbe { [weak self] in self?.updateWindowControlsInsets() }
        probe.isHidden = true
        probe.translatesAutoresizingMaskIntoConstraints = false
        webView.addSubview(probe)
        let region = webView.layoutGuide(for: .safeArea(cornerAdaptation: .horizontal))
        NSLayoutConstraint.activate([
            probe.leadingAnchor.constraint(equalTo: region.leadingAnchor),
            probe.trailingAnchor.constraint(equalTo: region.trailingAnchor),
            probe.topAnchor.constraint(equalTo: region.topAnchor),
            probe.bottomAnchor.constraint(equalTo: region.bottomAnchor),
        ])
        // A loaded or reloaded page starts without the values.
        pageLoadObserver = webView.observe(\.isLoading) { [weak self] webView, _ in
            if !webView.isLoading { self?.publishWindowControlsInsets() }
        }
    }

    @available(iOS 26.0, *)
    private func updateWindowControlsInsets() {
        guard let webView else { return }
        let adapted = webView.edgeInsets(for: .safeArea(cornerAdaptation: .horizontal))
        let plain = webView.safeAreaInsets
        // The horizontal region also avoids the rounded corners of the window and the screen.
        // Only the buttons lower the top of the vertical one, and they take the wider side.
        let vertical = webView.edgeInsets(for: .safeArea(cornerAdaptation: .vertical))
        let left = adapted.left - plain.left
        let right = adapted.right - plain.right
        var insets = UIEdgeInsets.zero
        if vertical.top > plain.top {
            if left >= right { insets.left = left } else { insets.right = right }
        }
        guard insets != windowControlsInsets else { return }
        windowControlsInsets = insets
        publishWindowControlsInsets()
    }

    private func publishWindowControlsInsets() {
        webView?.evaluateJavaScript("""
        document.documentElement.style.setProperty('--oc-window-controls-left', '\(windowControlsInsets.left)px');
        document.documentElement.style.setProperty('--oc-window-controls-right', '\(windowControlsInsets.right)px');
        """)
    }

    deinit {
        for observer in keyboardObservers {
            NotificationCenter.default.removeObserver(observer)
        }
    }
}

/// Follows a layout region through constraints, so it lays out whenever the region changes,
/// also when the window buttons come or go without the window changing size.
private final class WindowControlsProbe: UIView {
    private let onLayout: () -> Void

    init(onLayout: @escaping () -> Void) {
        self.onLayout = onLayout
        super.init(frame: .zero)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func layoutSubviews() {
        super.layoutSubviews()
        onLayout()
    }
}

// iOS 26 (TN3187) requires apps built with the latest SDK to adopt the UIScene
// lifecycle. Capacitor 7's template still uses the legacy window setup, so we host a
// minimal scene delegate here that loads the Main storyboard (CAPBridgeViewController)
// and forwards deep links / universal links into Capacitor's delegate proxy.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {

    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        let storyboard = UIStoryboard(name: "Main", bundle: nil)
        window.rootViewController = storyboard.instantiateInitialViewController()
        self.window = window
        window.makeKeyAndVisible()

        configureWebViewChrome()

        if let urlContext = connectionOptions.urlContexts.first {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: urlContext.url, options: [:])
        }
        // A quick action that launched the app arrives here rather than in performActionFor.
        if let shortcutItem = connectionOptions.shortcutItem {
            _ = openShortcut(shortcutItem)
        }
        if let userActivity = connectionOptions.userActivities.first {
            _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity) { _ in }
        }
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        // Re-assert in case the WebView wasn't ready at scene-connect time, or the
        // effect was re-enabled while backgrounded.
        configureWebViewChrome()

        // Clear the app-icon badge whenever the app becomes active. The server sends
        // an absolute badge count (sessions needing attention) on each push; once the
        // user is looking at the app, the in-app indicators take over, so reset to 0.
        if #available(iOS 17.0, *) {
            UNUserNotificationCenter.current().setBadgeCount(0)
        } else {
            UIApplication.shared.applicationIconBadgeNumber = 0
        }

        // A keyboard can be attached or detached while the app is backgrounded,
        // with no GameController notification delivered to it.
        (window?.rootViewController as? BridgeViewController)?.refreshHardwareKeyboardState()

        // Refresh the widgets' session overview now that the WebView is loaded and state is fresh.
        writeWidgetSnapshot()
    }

    func sceneWillResignActive(_ scene: UIScene) {
        // Capture the latest session overview before the app leaves the foreground, so the
        // home/lock-screen/Control Center widgets reflect what the user just saw.
        writeWidgetSnapshot()
    }

    private static let dictateShortcutType = "com.openchamber.app.shortcut.dictate"
    private static let widgetAppGroup = "group.com.openchamber.app"
    private static let widgetSnapshotKey = "widgetSnapshot"

    /// Pulls the session overview JSON from the web layer (window.__OPENCHAMBER_WIDGET_SNAPSHOT__),
    /// stores it in the shared App Group, and reloads the widget timelines. localStorage/stores
    /// aren't reachable from the widget process, so this is how the bundled UI feeds the widgets —
    /// no server involved. Failures are ignored so a transient read never clobbers a good snapshot.
    private func writeWidgetSnapshot() {
        guard let bridge = window?.rootViewController as? CAPBridgeViewController,
              let webView = bridge.webView else { return }
        let js = "(typeof window.__OPENCHAMBER_WIDGET_SNAPSHOT__ === 'function') ? window.__OPENCHAMBER_WIDGET_SNAPSHOT__() : null"
        webView.evaluateJavaScript(js) { result, _ in
            guard let json = result as? String, !json.isEmpty,
                  let defaults = UserDefaults(suiteName: SceneDelegate.widgetAppGroup) else { return }
            // Only write + reload when the overview actually changed. We write this on every
            // scene activate/resign; reloading WidgetCenter every time burns the WidgetKit
            // reload budget and leaves some widgets stale (the snapshot no longer contains a
            // per-call timestamp, so identical overviews compare equal).
            if defaults.string(forKey: SceneDelegate.widgetSnapshotKey) == json { return }
            defaults.set(json, forKey: SceneDelegate.widgetSnapshotKey)
            WidgetCenter.shared.reloadAllTimelines()
        }
    }

    /// iOS 26 (Liquid Glass) automatically applies a "scroll edge effect" — a blur +
    /// appearance-coloured dim — to the top/bottom of a scroll view beneath the system
    /// bars. On the full-screen WKWebView that renders as a dark band behind the status
    /// bar in Dark Mode (independent of the in-app theme). Hide it so the web content
    /// (which paints its own themed background) is what shows under the status bar.
    private func configureWebViewChrome() {
        guard let bridge = window?.rootViewController as? CAPBridgeViewController,
              let webView = bridge.webView else { return }
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        if #available(iOS 26.0, *) {
            // KVC keeps this compiling with pre-26 SDKs, but the effect object is a
            // UIScrollEdgeEffect — NOT a UIView — so it must be handled as a plain
            // NSObject ("hidden" is the ObjC key behind isHidden). The previous
            // `as? UIView` cast silently returned nil and left the system's dark
            // edge band visible behind the status bar.
            for key in ["topEdgeEffect", "bottomEdgeEffect"] {
                guard webView.scrollView.responds(to: NSSelectorFromString(key)) else { continue }
                (webView.scrollView.value(forKey: key) as? NSObject)?.setValue(true, forKey: "hidden")
            }
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        guard let urlContext = URLContexts.first else { return }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: urlContext.url, options: [:])
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, continue: userActivity) { _ in }
    }

    func windowScene(
        _ windowScene: UIWindowScene,
        performActionFor shortcutItem: UIApplicationShortcutItem,
        completionHandler: @escaping (Bool) -> Void
    ) {
        completionHandler(openShortcut(shortcutItem))
    }

    /// The quick actions are declared in Info.plist. A navigation action carries the deep link it
    /// opens in its user info, so the routes stay in the web layer's vocabulary (`deepLinks.ts`).
    /// Dictate starts the microphone, which no link may do since any app or web page can open
    /// one, so it goes to the page through the shortcut inbox (ShortcutRequests.swift) instead;
    /// only the system delivers a quick action.
    @discardableResult
    private func openShortcut(_ item: UIApplicationShortcutItem) -> Bool {
        if item.type == SceneDelegate.dictateShortcutType {
            ShortcutRequestInbox.deliverDictation()
            return true
        }
        guard let text = item.userInfo?["url"] as? String, let url = URL(string: text) else {
            return false
        }
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: [:])
        return true
    }
}

/// Forwards bridge messages of the main frame to Capacitor and drops the rest.
private final class MainFrameBridgeHandler: NSObject, WKScriptMessageHandler {
    private weak var target: WKScriptMessageHandler?

    init(target: WKScriptMessageHandler) {
        self.target = target
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        target?.userContentController(userContentController, didReceive: message)
    }
}
