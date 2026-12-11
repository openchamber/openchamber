use std::{ffi::c_int, ptr};

use nsh_base::TerminalKey;

use crate::ffi::*;

use super::Handle;

pub(super) struct Keys {
    event: Handle,
    encoder: Handle,
}

impl Keys {
    pub(super) fn new() -> Option<Self> {
        let mut event = ptr::null_mut();
        let mut encoder = ptr::null_mut();
        // SAFETY: each output slot is valid and paired with the matching free.
        unsafe {
            let status = ghostty_key_event_new(ptr::null(), &mut event);
            let event = Handle::from_result(status, event, ghostty_key_event_free)?;
            let status = ghostty_key_encoder_new(ptr::null(), &mut encoder);
            let encoder = Handle::from_result(status, encoder, ghostty_key_encoder_free)?;
            Some(Self { event, encoder })
        }
    }

    pub(super) fn encode(
        &mut self,
        terminal: GhosttyTerminal,
        key: &TerminalKey,
    ) -> Option<Vec<u8>> {
        let (code, unshifted) = key_code(&key.key)?;
        let mut mods = 0;
        if key.shift {
            mods |= GHOSTTY_MODS_SHIFT;
        }
        if key.ctrl {
            mods |= GHOSTTY_MODS_CTRL;
        }
        if key.alt {
            mods |= GHOSTTY_MODS_ALT;
        }
        let mut output = [0u8; 128];
        let mut len = 0;
        let enc = self.encoder.as_ptr();
        let ev = self.event.as_ptr();
        // SAFETY: handles are live, key and modifier bits are validated, and
        // the byte buffer and length slot are writable. No text pointer is
        // stored on the event; typed text goes straight through NSH.
        let status = unsafe {
            ghostty_key_encoder_setopt_from_terminal(enc, terminal);
            ghostty_key_encoder_setopt(
                enc,
                GHOSTTY_KEY_ENCODER_OPT_MACOS_OPTION_AS_ALT,
                ptr::from_ref(&GHOSTTY_OPTION_AS_ALT_TRUE).cast(),
            );
            ghostty_key_event_set_action(ev, GHOSTTY_KEY_ACTION_PRESS);
            ghostty_key_event_set_key(ev, code);
            ghostty_key_event_set_mods(ev, mods);
            ghostty_key_event_set_unshifted_codepoint(ev, unshifted);
            ghostty_key_encoder_encode(enc, ev, output.as_mut_ptr().cast(), output.len(), &mut len)
        };
        if status != GHOSTTY_SUCCESS {
            return None;
        }
        output.get(..len).map(<[u8]>::to_vec)
    }
}

fn key_code(name: &str) -> Option<(GhosttyKey, u32)> {
    use GhosttyKey::*;
    const LETTERS: [GhosttyKey; 26] = [
        A, B, C, D, E, F, G, H, I, J, K, L, M, N, O, P, Q, R, S, T, U, V, W, X, Y, Z,
    ];
    let (key, unshifted) = match name {
        "enter" => (Enter, '\r'),
        "backspace" => (Backspace, '\x08'),
        "tab" => (Tab, '\t'),
        "escape" => (Escape, '\x1b'),
        "space" => (Space, ' '),
        "[" => (BracketLeft, '['),
        "\\" => (Backslash, '\\'),
        "]" => (BracketRight, ']'),
        "up" => (ArrowUp, '\0'),
        "down" => (ArrowDown, '\0'),
        "left" => (ArrowLeft, '\0'),
        "right" => (ArrowRight, '\0'),
        "home" => (Home, '\0'),
        "end" => (End, '\0'),
        "pageup" => (PageUp, '\0'),
        "pagedown" => (PageDown, '\0'),
        "insert" => (Insert, '\0'),
        "delete" => (Delete, '\0'),
        "f1" => (F1, '\0'),
        "f2" => (F2, '\0'),
        "f3" => (F3, '\0'),
        "f4" => (F4, '\0'),
        "f5" => (F5, '\0'),
        "f6" => (F6, '\0'),
        "f7" => (F7, '\0'),
        "f8" => (F8, '\0'),
        "f9" => (F9, '\0'),
        "f10" => (F10, '\0'),
        "f11" => (F11, '\0'),
        "f12" => (F12, '\0'),
        _ => match name.as_bytes() {
            &[letter @ b'a'..=b'z'] => (LETTERS[usize::from(letter - b'a')], char::from(letter)),
            _ => return None,
        },
    };
    Some((key, u32::from(unshifted)))
}

pub(super) fn paste(text: &str, bracketed: bool) -> String {
    // Ghostty mutates the input to remove unsafe control characters. Its
    // output fits the input plus two six-byte bracketed paste markers.
    let Some(capacity) = text.len().checked_add(12) else {
        return String::new();
    };
    let mut input = Vec::new();
    let mut output = Vec::new();
    if input.try_reserve_exact(text.len()).is_err() || output.try_reserve_exact(capacity).is_err() {
        return String::new();
    }
    input.extend_from_slice(text.as_bytes());
    output.resize(capacity, 0);
    let mut len = 0;
    // SAFETY: disjoint Rust buffers have the advertised lengths. The
    // allocator remains with Rust, including on C error.
    let status = unsafe {
        ghostty_paste_encode(
            input.as_mut_ptr().cast(),
            input.len(),
            bracketed,
            output.as_mut_ptr().cast(),
            output.len(),
            &mut len,
        )
    };
    if status != GHOSTTY_SUCCESS || len > output.len() {
        return String::new();
    }
    output.truncate(len);
    String::from_utf8(output).unwrap_or_default()
}
