//! A test probe for the composer's native text input: it plays an input
//! method's calls on the focused text view (marked text, then the commit,
//! as Kotoeri, Pinyin or a dead key send them through
//! `NSTextInputClient`), and types keys as the window server delivers them
//! while it times each one on the main thread. The harness reaches it
//! through host events in `nsh test --target macos`; elsewhere it reports
//! that it has nothing to drive.

use std::{sync::OnceLock, time::Instant};

use nsh_core::prelude::*;

/// One call an input method makes on the focused text view.
#[derive(Clone, Debug, JsObject)]
pub struct ImeStep {
    /// `"mark"` (the text being composed), `"commit"` (the chosen text
    /// replaces the composition), `"replace"` (the text replaces
    /// `sel_start..sel_start + sel_len` of the text, as the accent menu of a
    /// held key does) or `"unmark"` (the composition is kept as it is).
    pub kind: String,
    /// The text marked or committed.
    pub text: String,
    /// Where the input method's own selection starts inside a marked text
    /// (UTF-16 units); its end when `sel_len` is 0.
    pub sel_start: u32,
    /// How long the input method's selection inside a marked text is.
    pub sel_len: u32,
}

/// The main thread's time for one typed key.
#[derive(Clone, Debug, JsObject)]
pub struct KeyTiming {
    /// When the key went to the window, in milliseconds of `TextProbe.now()`.
    pub sent: f64,
    /// How long the window took to handle the key down and up (the text
    /// view edits, lays out what changed and tells its delegate).
    pub handle_ms: f64,
    /// How long the text view then took to draw what it shows (`display`,
    /// forced, so it is the whole visible text, not only the changed line).
    pub draw_ms: f64,
    /// UTF-16 length of the focused text after the key.
    pub length: u32,
}

static ORIGIN: OnceLock<Instant> = OnceLock::new();

fn now_ms() -> f64 {
    ORIGIN.get_or_init(Instant::now).elapsed().as_secs_f64() * 1000.0
}

/// Drives the focused text view as an input method and a keyboard do.
#[module]
pub struct TextProbe;

#[module]
impl TextProbe {
    /// Milliseconds on the probe's clock, the one `KeyTiming.sent` uses, so
    /// TSX can time what reaches it against when the key was sent.
    pub fn now() -> f64 {
        now_ms()
    }

    /// Plays `steps` on the focused text view, a turn of the main thread
    /// apart; resolves with the text view's text afterwards.
    pub async fn compose(steps: Vec<ImeStep>) -> Result<String, String> {
        let mut text = String::new();
        for step in steps {
            text = run_on_main_thread(move || platform::ime_step(&step))
                .await
                .map_err(|error| error.to_string())??;
            timer(std::time::Duration::from_millis(30)).await;
        }
        Ok(text)
    }

    /// Types `text` key by key into the focused text view, `gap_ms` apart,
    /// timing each key on the main thread.
    pub async fn type_timed(text: String, gap_ms: u32) -> Result<Vec<KeyTiming>, String> {
        let mut timings = Vec::new();
        for c in text.chars() {
            let timing = run_on_main_thread(move || platform::type_key(c))
                .await
                .map_err(|error| error.to_string())??;
            timings.push(timing);
            timer(std::time::Duration::from_millis(u64::from(gap_ms))).await;
        }
        Ok(timings)
    }
}

#[cfg(target_os = "macos")]
mod platform {
    use nsh_platform_macos::{
        objc2::{MainThreadMarker, msg_send, rc::Retained},
        objc2_app_kit::{
            NSApplication, NSEvent, NSEventModifierFlags, NSEventType, NSTextInputClient, NSTextView, NSWindow,
        },
        objc2_foundation::{NSPoint, NSRange, NSString},
    };

    use super::{ImeStep, KeyTiming, now_ms};

    /// The window whose first responder is a text view, and that view.
    fn focused() -> Result<(Retained<NSWindow>, Retained<NSTextView>), String> {
        let mtm = MainThreadMarker::new().ok_or("not on the main thread")?;
        let app = NSApplication::sharedApplication(mtm);
        for window in app.windows().iter() {
            if let Some(responder) = window.firstResponder()
                && let Ok(view) = responder.downcast::<NSTextView>()
            {
                return Ok((window.clone(), view));
            }
        }
        Err("no text view has the focus".into())
    }

    const NOT_FOUND: usize = usize::MAX >> 1;

    pub(super) fn ime_step(step: &ImeStep) -> Result<String, String> {
        let (_, view) = focused()?;
        let text = NSString::from_str(&step.text);
        let none = NSRange::new(NOT_FOUND, 0);
        match step.kind.as_str() {
            "mark" => {
                let selected = NSRange::new(step.sel_start as usize, step.sel_len as usize);
                // SAFETY: NSTextInputClient's own method, on the main thread.
                let _: () = unsafe {
                    msg_send![&*view, setMarkedText: &*text, selectedRange: selected, replacementRange: none]
                };
            }
            "commit" => {
                // SAFETY: NSTextInputClient's own method, on the main thread.
                let _: () = unsafe { msg_send![&*view, insertText: &*text, replacementRange: none] };
            }
            "replace" => {
                let range = NSRange::new(step.sel_start as usize, step.sel_len as usize);
                // SAFETY: NSTextInputClient's own method, on the main thread.
                let _: () = unsafe { msg_send![&*view, insertText: &*text, replacementRange: range] };
            }
            "unmark" => view.unmarkText(),
            other => return Err(format!("unknown step {other}")),
        }
        Ok(view.string().to_string())
    }

    /// The US layout's key code of `c`, as a keyboard sends it.
    fn key_code(c: char) -> u16 {
        const LETTERS: [u16; 26] = [
            0, 11, 8, 2, 14, 3, 5, 4, 34, 38, 40, 37, 46, 45, 31, 35, 12, 15, 1, 17, 32, 9, 13, 7, 16, 6,
        ];
        match c.to_ascii_lowercase() {
            l @ 'a'..='z' => LETTERS[(l as u8 - b'a') as usize],
            ' ' => 49,
            _ => 0xffff,
        }
    }

    pub(super) fn type_key(c: char) -> Result<KeyTiming, String> {
        let (window, view) = focused()?;
        let chars = NSString::from_str(&c.to_string());
        let sent = now_ms();
        let start = std::time::Instant::now();
        for kind in [NSEventType::KeyDown, NSEventType::KeyUp] {
            let event = NSEvent::keyEventWithType_location_modifierFlags_timestamp_windowNumber_context_characters_charactersIgnoringModifiers_isARepeat_keyCode(
                kind,
                NSPoint::new(0.0, 0.0),
                NSEventModifierFlags::empty(),
                0.0,
                window.windowNumber(),
                None,
                &chars,
                &chars,
                false,
                key_code(c),
            )
            .ok_or("no key event")?;
            window.sendEvent(&event);
        }
        let handled = start.elapsed();
        view.display();
        let drawn = start.elapsed();
        Ok(KeyTiming {
            sent,
            handle_ms: handled.as_secs_f64() * 1000.0,
            draw_ms: (drawn - handled).as_secs_f64() * 1000.0,
            length: view.string().length() as u32,
        })
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::{ImeStep, KeyTiming};

    pub(super) fn ime_step(_step: &ImeStep) -> Result<String, String> {
        Err("the text probe drives AppKit only".into())
    }

    pub(super) fn type_key(_c: char) -> Result<KeyTiming, String> {
        Err("the text probe drives AppKit only".into())
    }
}
