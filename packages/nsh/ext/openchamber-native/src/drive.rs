//! The packaged test build driven from outside, for the click-through of
//! `tools/desktop/smoke.mjs`: over SSH macOS gives neither synthetic system
//! input nor screen pictures, so the app makes its own events, reads its own
//! accessibility tree and pictures its own windows.
//!
//! On only in a build compiled with `OPENCHAMBER_NSH_TEST_BUILD=1` and
//! started with `OPENCHAMBER_NSH_DRIVE=<private folder>`. Requests are files
//! `1.json`, `2.json`, ... renamed into the folder; each is answered with
//! `<n>.out.json` in turn. Points are AppKit screen points, as `tree` gives
//! them.

use std::path::{Path, PathBuf};

use serde_json::{Value, json};

/// Starts answering requests, once, when this run was asked to.
pub(crate) fn start() {
    if option_env!("OPENCHAMBER_NSH_TEST_BUILD") != Some("1") {
        return;
    }
    let Some(folder) = std::env::var_os("OPENCHAMBER_NSH_DRIVE").map(PathBuf::from) else {
        return;
    };
    static STARTED: std::sync::Once = std::sync::Once::new();
    STARTED.call_once(|| {
        std::thread::spawn(move || serve(&folder));
    });
}

fn serve(folder: &Path) {
    for number in 1u64.. {
        let request = folder.join(format!("{number}.json"));
        let text = loop {
            match std::fs::read_to_string(&request) {
                Ok(text) => break text,
                Err(_) => std::thread::sleep(std::time::Duration::from_millis(25)),
            }
        };
        let answer = match serde_json::from_str::<Value>(&text) {
            Ok(request) => match platform::on_main(move || platform::run(&request)) {
                Ok(value) => json!({ "ok": true, "value": value }),
                Err(error) => json!({ "ok": false, "error": error }),
            },
            Err(error) => json!({ "ok": false, "error": error.to_string() }),
        };
        let partial = folder.join(format!("{number}.partial"));
        let written = std::fs::write(&partial, answer.to_string())
            .and_then(|()| std::fs::rename(&partial, folder.join(format!("{number}.out.json"))));
        if let Err(error) = written {
            eprintln!("[drive] could not answer request {number}: {error}");
            return;
        }
    }
}

mod platform {
    use std::ffi::c_void;

    use nsh_platform_macos::{
        objc2::{
            ClassType, Encoding, MainThreadMarker, RefEncode, msg_send,
            rc::Retained,
            runtime::{AnyObject, Sel},
            sel,
        },
        objc2_app_kit::{NSApplication, NSEvent, NSEventModifierFlags, NSEventType, NSMenu, NSScreen, NSWindow},
        objc2_foundation::{NSArray, NSPoint, NSProcessInfo, NSRect, NSString},
    };
    use serde_json::{Value, json};

    use crate::microphone::{Feed, feed};

    /// How many elements one `tree` lists at most.
    const MOST_ELEMENTS: usize = 6000;
    const DEEPEST: usize = 200;

    #[repr(C)]
    struct CGEvent {
        _private: [u8; 0],
    }

    // SAFETY: `CGEventRef` is `struct __CGEvent *`.
    unsafe impl RefEncode for CGEvent {
        const ENCODING_REF: Encoding = Encoding::Pointer(&Encoding::Struct("__CGEvent", &[]));
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventCreateScrollWheelEvent2(
            source: *const c_void,
            units: u32,
            wheels: u32,
            first: i32,
            second: i32,
            third: i32,
        ) -> *mut CGEvent;
        fn CGEventSetLocation(event: *mut CGEvent, at: NSPoint);
        fn CGEventSetIntegerValueField(event: *mut CGEvent, field: u32, value: i64);
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    unsafe extern "C" {
        fn CFRelease(object: *const c_void);
    }

    /// `kCGScrollWheelEventScrollPhase`.
    const SCROLL_PHASE: u32 = 99;

    unsafe extern "C" {
        static _dispatch_main_q: c_void;
        fn dispatch_sync_f(queue: *const c_void, context: *mut c_void, work: extern "C" fn(*mut c_void));
    }

    /// Runs `work` on the main thread and waits for it.
    pub(super) fn on_main<F>(work: F) -> Result<Value, String>
    where
        F: FnOnce() -> Result<Value, String> + Send,
    {
        struct Job<F> {
            work: Option<F>,
            answer: Result<Value, String>,
        }
        extern "C" fn call<F: FnOnce() -> Result<Value, String>>(context: *mut c_void) {
            // SAFETY: `context` is the `Job<F>` below, which the waiting
            // thread keeps alive and does not touch until this returns.
            let job = unsafe { &mut *context.cast::<Job<F>>() };
            if let Some(work) = job.work.take() {
                job.answer = std::panic::catch_unwind(std::panic::AssertUnwindSafe(work))
                    .unwrap_or_else(|_| Err("The request panicked".into()));
            }
        }
        let mut job = Job { work: Some(work), answer: Err("The main thread did not run it".into()) };
        // SAFETY: called off the main thread (`serve` has its own), with the
        // main queue and a job that outlives the call.
        unsafe { dispatch_sync_f(&raw const _dispatch_main_q, (&raw mut job).cast(), call::<F>) };
        job.answer
    }

    pub(super) fn run(request: &Value) -> Result<Value, String> {
        let mtm = MainThreadMarker::new().ok_or("Not on the main thread")?;
        let app = NSApplication::sharedApplication(mtm);
        match text(request, "do")? {
            "state" => Ok(state(&app)),
            "tree" => Ok(tree(&app)),
            "activate" => {
                #[allow(deprecated)]
                app.activateIgnoringOtherApps(true);
                Ok(Value::Null)
            }
            "click" => click(&app, request),
            "wheel" => wheel(&app, request),
            "type" => {
                for letter in text(request, "text")?.chars() {
                    key(&app, &letter.to_string(), 0, NSEventModifierFlags::empty())?;
                }
                Ok(Value::Null)
            }
            "key" => {
                let code = request["code"].as_u64().and_then(|code| u16::try_from(code).ok()).unwrap_or(0);
                key(&app, text(request, "characters")?, code, modifiers(request))
            }
            "menu" => menu(&app, request),
            "microphone" => microphone(request),
            "picture" => {
                let window = window(&app, request)?;
                let picture = crate::browser_native::window_picture(&window)?;
                serde_json::from_str(&picture).map_err(|error| error.to_string())
            }
            other => Err(format!("Unknown request: {other}")),
        }
    }

    fn microphone(request: &Value) -> Result<Value, String> {
        let next = match (request["samples"].as_str(), request["refuse"].as_bool()) {
            (Some(file), _) => {
                let bytes = std::fs::read(file).map_err(|error| format!("{file}: {error}"))?;
                let samples = bytes
                    .chunks_exact(2)
                    .map(|sample| f32::from(i16::from_le_bytes([sample[0], sample[1]])) / 32768.0)
                    .collect();
                Some(Feed::Samples(std::sync::Arc::new(samples)))
            }
            (None, Some(true)) => Some(Feed::Refuse),
            _ => None,
        };
        feed(next);
        Ok(Value::Null)
    }

    fn text<'a>(request: &'a Value, name: &str) -> Result<&'a str, String> {
        request[name].as_str().ok_or_else(|| format!("{name} is missing"))
    }

    fn number(request: &Value, name: &str) -> Result<f64, String> {
        request[name].as_f64().ok_or_else(|| format!("{name} is missing"))
    }

    fn frame(rect: NSRect) -> Value {
        json!([rect.origin.x, rect.origin.y, rect.size.width, rect.size.height])
    }

    fn state(app: &NSApplication) -> Value {
        let windows: Vec<Value> = ordered(app)
            .into_iter()
            .map(|window| {
                json!({
                    "number": window.windowNumber(),
                    "title": window.title().to_string(),
                    "frame": frame(window.frame()),
                    "key": window.isKeyWindow(),
                    "minimized": window.isMiniaturized(),
                })
            })
            .collect();
        json!({ "pid": std::process::id(), "active": app.isActive(), "windows": windows, "focused": focused(app) })
    }

    /// What has the keyboard in the key window, from the first responder out
    /// to the window: a field's text is edited by a view inside the field.
    fn focused(app: &NSApplication) -> Value {
        const OUTWARDS: usize = 4;
        let mut found = Vec::new();
        let responder = app.keyWindow().and_then(|window| window.firstResponder());
        let mut next: Option<Retained<AnyObject>> = responder.map(|responder| responder.into_super().into_super());
        while let Some(element) = next.take().filter(|_| found.len() < OUTWARDS) {
            found.push(json!({
                "class": string(&element, sel!(className)),
                "role": string(&element, sel!(accessibilityRole)),
                "label": string(&element, sel!(accessibilityLabel)),
                "id": string(&element, sel!(accessibilityIdentifier)),
            }));
            if answers(&element, sel!(superview)) {
                // SAFETY: `-[NSView superview]` returns a view or nil.
                next = unsafe { msg_send![&*element, superview] };
            }
        }
        Value::Array(found)
    }

    /// The visible windows, the front one first.
    fn ordered(app: &NSApplication) -> Vec<Retained<NSWindow>> {
        // SAFETY: `-[NSApplication orderedWindows]` returns an array of windows.
        let windows: Retained<NSArray<NSWindow>> = unsafe { msg_send![app, orderedWindows] };
        windows.iter().filter(|window| window.isVisible()).collect()
    }

    /// The visible window `request` names by number, else the key one, else
    /// the front one.
    fn window(app: &NSApplication, request: &Value) -> Result<Retained<NSWindow>, String> {
        if let Some(number) = request["window"].as_i64() {
            return app
                .windows()
                .iter()
                .find(|window| window.isVisible() && window.windowNumber() as i64 == number)
                .ok_or_else(|| format!("No visible window {number}"));
        }
        app.keyWindow().or_else(|| ordered(app).into_iter().next()).ok_or_else(|| "No window is open".into())
    }

    fn tree(app: &NSApplication) -> Value {
        let mut found = Vec::new();
        for window in app.windows().iter().filter(|window| window.isVisible()) {
            if let Some(view) = window.contentView() {
                let view: &AnyObject = view.as_super().as_super().as_super();
                collect(view, window.windowNumber(), 0, &mut found);
            }
        }
        Value::Array(found)
    }

    fn answers(element: &AnyObject, selector: Sel) -> bool {
        // SAFETY: every element is an NSObject.
        unsafe { msg_send![element, respondsToSelector: selector] }
    }

    fn string(element: &AnyObject, selector: Sel) -> Option<String> {
        if !answers(element, selector) {
            return None;
        }
        // SAFETY: a getter without arguments that returns an object or nil.
        let value: Option<Retained<AnyObject>> = unsafe { msg_send![element, performSelector: selector] };
        let value = value?;
        // SAFETY: every NSObject describes itself; a string as its text.
        let described: Option<Retained<NSString>> = unsafe { msg_send![&*value, description] };
        described.map(|text| text.to_string()).filter(|text| !text.is_empty())
    }

    fn collect(element: &AnyObject, window: isize, depth: usize, found: &mut Vec<Value>) {
        if found.len() >= MOST_ELEMENTS || depth > DEEPEST {
            return;
        }
        let role = string(element, sel!(accessibilityRole));
        let label = string(element, sel!(accessibilityLabel));
        let identifier = string(element, sel!(accessibilityIdentifier));
        let value = string(element, sel!(accessibilityValue));
        if (label.is_some() || identifier.is_some() || value.is_some()) && answers(element, sel!(accessibilityFrame)) {
            // SAFETY: NSAccessibility's getters, answered as checked above.
            let (rect, enabled): (NSRect, bool) = unsafe {
                (
                    msg_send![element, accessibilityFrame],
                    !answers(element, sel!(isAccessibilityEnabled)) || msg_send![element, isAccessibilityEnabled],
                )
            };
            found.push(json!({
                "role": role,
                "label": label,
                "id": identifier,
                "value": value,
                "enabled": enabled,
                "frame": frame(rect),
                "window": window,
                "depth": depth,
            }));
        }
        if !answers(element, sel!(accessibilityChildren)) {
            return;
        }
        // SAFETY: an array of elements, or nil.
        let children: Option<Retained<NSArray<AnyObject>>> = unsafe { msg_send![element, accessibilityChildren] };
        for child in children.iter().flat_map(|children| children.iter()) {
            collect(&child, window, depth + 1, found);
        }
    }

    fn uptime() -> f64 {
        NSProcessInfo::processInfo().systemUptime()
    }

    fn click(app: &NSApplication, request: &Value) -> Result<Value, String> {
        let window = window(app, request)?;
        let at = window.convertPointFromScreen(NSPoint::new(number(request, "x")?, number(request, "y")?));
        let count = request["count"].as_i64().unwrap_or(1).clamp(1, 3) as isize;
        let (down, up) = if request["button"] == "right" {
            (NSEventType::RightMouseDown, NSEventType::RightMouseUp)
        } else {
            (NSEventType::LeftMouseDown, NSEventType::LeftMouseUp)
        };
        let post = |kind, clicks: isize| -> Result<(), String> {
            let event = NSEvent::mouseEventWithType_location_modifierFlags_timestamp_windowNumber_context_eventNumber_clickCount_pressure(
                kind,
                at,
                modifiers(request),
                uptime(),
                window.windowNumber(),
                None,
                0,
                clicks,
                if kind == down { 1.0 } else { 0.0 },
            )
            .ok_or("The click could not be made")?;
            app.postEvent_atStart(&event, false);
            Ok(())
        };
        post(NSEventType::MouseMoved, 0)?;
        for clicks in 1..=count {
            if request["phase"] != "up" {
                post(down, clicks)?;
            }
            if request["phase"] != "down" {
                post(up, clicks)?;
            }
        }
        Ok(Value::Null)
    }

    /// A trackpad scroll of `dy` points (down when positive) in small steps.
    fn wheel(app: &NSApplication, request: &Value) -> Result<Value, String> {
        const STEP: f64 = 40.0;
        let mtm = MainThreadMarker::from(app);
        let window = window(app, request)?;
        let at = window.convertPointFromScreen(NSPoint::new(number(request, "x")?, number(request, "y")?));
        let height = NSScreen::screens(mtm).firstObject().map_or(0.0, |screen| screen.frame().size.height);
        let distance = number(request, "dy")?.clamp(-20000.0, 20000.0);
        let steps = (distance.abs() / STEP).ceil().max(1.0) as i64;
        for step in 0..=steps {
            // kCGScrollPhaseBegan, Changed and Ended.
            let (phase, moved) = match step {
                0 => (1, distance / steps as f64),
                last if last == steps => (4, 0.0),
                _ => (2, distance / steps as f64),
            };
            // SAFETY: a pixel scroll with one wheel; released below. The
            // window reads a window-less event's screen point as its own.
            let event: Option<Retained<NSEvent>> = unsafe {
                let made = CGEventCreateScrollWheelEvent2(std::ptr::null(), 0, 1, -moved.round() as i32, 0, 0);
                if made.is_null() {
                    return Err("The scroll could not be made".into());
                }
                CGEventSetLocation(made, NSPoint::new(at.x, height - at.y));
                CGEventSetIntegerValueField(made, SCROLL_PHASE, phase);
                let event = msg_send![NSEvent::class(), eventWithCGEvent: made];
                CFRelease(made.cast_const().cast());
                event
            };
            window.sendEvent(&*event.ok_or("The scroll could not be read")?);
        }
        Ok(Value::Null)
    }

    fn modifiers(request: &Value) -> NSEventModifierFlags {
        let mut flags = NSEventModifierFlags::empty();
        for name in request["modifiers"].as_array().into_iter().flatten().filter_map(Value::as_str) {
            flags |= match name {
                "cmd" => NSEventModifierFlags::Command,
                "shift" => NSEventModifierFlags::Shift,
                "alt" => NSEventModifierFlags::Option,
                "ctrl" => NSEventModifierFlags::Control,
                _ => NSEventModifierFlags::empty(),
            };
        }
        flags
    }

    fn key(app: &NSApplication, characters: &str, code: u16, flags: NSEventModifierFlags) -> Result<Value, String> {
        let window = app.keyWindow().ok_or("No window has the keyboard")?;
        let characters = NSString::from_str(characters);
        for kind in [NSEventType::KeyDown, NSEventType::KeyUp] {
            let event = NSEvent::keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode(
                kind,
                NSPoint::new(0.0, 0.0),
                flags,
                uptime(),
                window.windowNumber(),
                None,
                &characters,
                &characters,
                false,
                code,
            )
            .ok_or("The key could not be made")?;
            app.postEvent_atStart(&event, false);
        }
        Ok(Value::Null)
    }

    /// Lists the main menu, or performs the item at `path` (titles).
    fn menu(app: &NSApplication, request: &Value) -> Result<Value, String> {
        let main = app.mainMenu().ok_or("The app has no menu")?;
        let Some(path) = request["path"].as_array() else {
            return Ok(listed(&main));
        };
        let mut menu = main;
        for (at, title) in path.iter().enumerate() {
            let title = title.as_str().ok_or("path takes titles")?;
            menu.update();
            let item = menu
                .itemArray()
                .iter()
                .find(|item| {
                    item.title().to_string() == title
                        || item.submenu().is_some_and(|submenu| submenu.title().to_string() == title)
                })
                .ok_or_else(|| format!("No menu item {title}"))?;
            if at + 1 == path.len() {
                if !item.isEnabled() {
                    return Err(format!("The menu item {title} is disabled"));
                }
                menu.performActionForItemAtIndex(menu.indexOfItem(&item));
                return Ok(Value::Null);
            }
            menu = item.submenu().ok_or_else(|| format!("{title} has no submenu"))?;
        }
        Err("path is empty".into())
    }

    fn listed(menu: &NSMenu) -> Value {
        menu.update();
        menu.itemArray()
            .iter()
            .filter(|item| !item.isSeparatorItem())
            .map(|item| {
                let mut entry = json!({
                    "title": item.title().to_string(),
                    "enabled": item.isEnabled(),
                    "key": item.keyEquivalent().to_string(),
                });
                if let Some(submenu) = item.submenu() {
                    entry["title"] = submenu.title().to_string().into();
                    entry["items"] = listed(&submenu);
                }
                entry
            })
            .collect()
    }
}
