use nsh_core::prelude::*;

#[module]
pub struct WebContextWindow;

#[module]
impl WebContextWindow {
    pub fn available() -> bool {
        #[cfg(target_arch = "wasm32")]
        return browser::available();
        #[cfg(not(target_arch = "wasm32"))]
        false
    }

    pub fn open(owner: String) -> bool {
        #[cfg(target_arch = "wasm32")]
        return browser::open(&owner);
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = owner;
            false
        }
    }

    pub fn show() {
        #[cfg(target_arch = "wasm32")]
        browser::popup_call("focus");
    }

    pub fn popup_alive() -> bool {
        #[cfg(target_arch = "wasm32")]
        return browser::popup_alive();
        #[cfg(not(target_arch = "wasm32"))]
        false
    }

    pub fn close_popup() {
        #[cfg(target_arch = "wasm32")]
        browser::popup_call("close");
    }

    pub fn close_self() {
        #[cfg(target_arch = "wasm32")]
        browser::close_self();
    }

    pub fn focus_owner() {
        #[cfg(target_arch = "wasm32")]
        browser::focus_owner();
    }

    pub fn listen(owner: String, _cx: &mut ModuleCx) -> Signal<u32> {
        let revision = signal(0);
        #[cfg(target_arch = "wasm32")]
        browser::listen(&owner, revision);
        #[cfg(not(target_arch = "wasm32"))]
        let _ = owner;
        revision
    }

    pub fn stop() {
        #[cfg(target_arch = "wasm32")]
        browser::stop();
    }

    pub fn post(message: String) {
        #[cfg(target_arch = "wasm32")]
        browser::post(&message);
        #[cfg(not(target_arch = "wasm32"))]
        let _ = message;
    }

    pub fn drain() -> Vec<String> {
        #[cfg(target_arch = "wasm32")]
        return browser::drain();
        #[cfg(not(target_arch = "wasm32"))]
        Vec::new()
    }
}

#[cfg(target_arch = "wasm32")]
mod browser {
    use super::*;
    use js_sys::{
        Array, Function, Reflect,
        wasm_bindgen::{JsCast, JsValue, closure::Closure},
    };
    use std::{cell::RefCell, rc::Rc};
    use tokio::sync::Notify;

    struct Channel {
        target: JsValue,
        _message: Closure<dyn FnMut(JsValue)>,
        _leaving: Closure<dyn FnMut()>,
        receiver: Spawned<()>,
    }

    thread_local! {
        static POPUP: RefCell<Option<JsValue>> = const { RefCell::new(None) };
        static CHANNEL: RefCell<Option<Channel>> = const { RefCell::new(None) };
        static INBOX: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
    }

    fn get(target: &JsValue, name: &str) -> Option<JsValue> {
        Reflect::get(target, &JsValue::from_str(name)).ok()
    }

    fn call(target: &JsValue, name: &str, args: &Array) -> Option<JsValue> {
        get(target, name)?.dyn_into::<Function>().ok()?.apply(target, args).ok()
    }

    fn valid_owner(owner: &str) -> bool {
        (8..=64).contains(&owner.len()) && owner.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    }

    pub fn available() -> bool {
        get(&js_sys::global(), "BroadcastChannel").is_some_and(|value| value.is_function())
    }

    pub fn open(owner: &str) -> bool {
        if !valid_owner(owner) {
            return false;
        }
        let page = js_sys::global();
        let Some(href) = get(&page, "location").and_then(|location| get(&location, "href")).and_then(|value| value.as_string()) else {
            return false;
        };
        let path = href.split(['?', '#']).next().unwrap_or_default();
        let popup = call(&page, "open", &Array::of3(
            &JsValue::from_str(&format!("{path}?contextWindow={owner}")),
            &JsValue::from_str(&format!("openchamber-context-{owner}")),
            &JsValue::from_str("popup=yes,width=1280,height=860"),
        )).filter(|value| !value.is_null() && !value.is_undefined());
        let opened = popup.is_some();
        POPUP.with(|target| target.replace(popup));
        opened
    }

    pub fn popup_call(method: &str) {
        let target = POPUP.with(|popup| {
            if method == "close" { popup.take() } else { popup.borrow().clone() }
        });
        if let Some(target) = target {
            call(&target, method, &Array::new());
        }
    }

    pub fn popup_alive() -> bool {
        POPUP.with(|popup| popup.borrow().as_ref().is_some_and(|target| {
            get(target, "closed").and_then(|closed| closed.as_bool()) == Some(false)
        }))
    }

    pub fn close_self() {
        call(&js_sys::global(), "close", &Array::new());
    }

    pub fn focus_owner() {
        let page = js_sys::global();
        let has_focus = get(&page, "document")
            .and_then(|document| call(&document, "hasFocus", &Array::new()))
            .and_then(|value| value.as_bool());
        if has_focus == Some(true)
            && let Some(owner) = get(&page, "opener").filter(|value| !value.is_null())
        {
            call(&owner, "focus", &Array::new());
        }
    }

    pub fn listen(owner: &str, revision: Signal<u32>) {
        stop();
        if !valid_owner(owner) {
            return;
        }
        let page = js_sys::global();
        let Some(constructor) = get(&page, "BroadcastChannel").and_then(|value| value.dyn_into::<Function>().ok()) else {
            return;
        };
        let Ok(target) = Reflect::construct(&constructor, &Array::of1(&JsValue::from_str(&format!("openchamber-nsh-context-{owner}")))) else {
            return;
        };
        // Browser callbacks run outside the engine's reactive graph. Only
        // the engine-owned task may update the revision observed by the app.
        let notify = Rc::new(Notify::new());
        let wake = Rc::clone(&notify);
        let receiver = spawn(async move {
            loop {
                notify.notified().await;
                revision.update(|value| *value = value.wrapping_add(1));
            }
        });
        let message = Closure::<dyn FnMut(JsValue)>::new(move |event| {
            if let Some(text) = get(&event, "data").and_then(|value| value.as_string()) {
                INBOX.with(|inbox| inbox.borrow_mut().push(text));
                wake.notify_one();
            }
        });
        Reflect::set(&target, &JsValue::from_str("onmessage"), message.as_ref()).ok();
        let leaving = Closure::<dyn FnMut()>::new(|| {
            popup_call("close");
            post(r#"{"kind":"gone"}"#);
        });
        call(&page, "addEventListener", &Array::of2(&JsValue::from_str("pagehide"), leaving.as_ref()));
        CHANNEL.with(|channel| *channel.borrow_mut() = Some(Channel { target, _message: message, _leaving: leaving, receiver }));
    }

    pub fn post(message: &str) {
        if let Some(target) = CHANNEL.with(|channel| channel.borrow().as_ref().map(|channel| channel.target.clone())) {
            call(&target, "postMessage", &Array::of1(&JsValue::from_str(message)));
        }
    }

    pub fn drain() -> Vec<String> {
        INBOX.with(|inbox| inbox.take())
    }

    pub fn stop() {
        if let Some(channel) = CHANNEL.with(RefCell::take) {
            call(&js_sys::global(), "removeEventListener", &Array::of2(&JsValue::from_str("pagehide"), channel._leaving.as_ref()));
            call(&channel.target, "close", &Array::new());
            channel.receiver.cancel();
        }
        INBOX.with(|inbox| inbox.borrow_mut().clear());
    }
}
