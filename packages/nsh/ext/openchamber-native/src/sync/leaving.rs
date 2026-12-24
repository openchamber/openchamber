//! Whether the browser is discarding this page. It cuts the page's streams then, and taken for a
//! lost server that redraws the whole app as offline while the next page waits for this one.
use std::cell::{Cell, RefCell};

use js_sys::{
    Array, Function, Reflect,
    wasm_bindgen::{JsCast, JsValue, closure::Closure},
};

type Listener = Closure<dyn FnMut(JsValue)>;

thread_local! {
    static LEAVING: Cell<bool> = const { Cell::new(false) };
    static LISTENERS: RefCell<Vec<Listener>> = const { RefCell::new(Vec::new()) };
}

pub(super) fn leaving() -> bool {
    LEAVING.get()
}

/// A page kept for the back button (`persisted`) goes on when it returns, so its loss still counts.
pub(super) fn watch() {
    LISTENERS.with_borrow_mut(|held| {
        if !held.is_empty() {
            return;
        }
        let hide = Closure::new(|event: JsValue| LEAVING.set(!is_persisted(&event)));
        let show = Closure::new(|_: JsValue| LEAVING.set(false));
        // Capture runs before the engine's own `pagehide`, which already handles pending messages.
        listen("pagehide", &hide);
        listen("pageshow", &show);
        held.extend([hide, show]);
    });
}

fn is_persisted(event: &JsValue) -> bool {
    Reflect::get(event, &JsValue::from_str("persisted")).is_ok_and(|value| value.is_truthy())
}

fn listen(name: &str, listener: &Listener) {
    let page = js_sys::global();
    let Some(add) = Reflect::get(&page, &JsValue::from_str("addEventListener")).ok().and_then(|value| value.dyn_into::<Function>().ok()) else {
        return;
    };
    let _ = add.apply(&page, &Array::of3(&JsValue::from_str(name), listener.as_ref(), &JsValue::TRUE));
}
