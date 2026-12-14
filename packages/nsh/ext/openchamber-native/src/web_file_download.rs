use nsh_core::prelude::*;

/// Delivers downloads from an NSH web app's QuickJS realm to the browser.
#[module]
pub struct WebFileDownload;

#[module]
impl WebFileDownload {
    /// Whether this realm can hand an authenticated response to a browser.
    pub fn available() -> bool {
        #[cfg(target_arch = "wasm32")]
        return browser::available();
        #[cfg(not(target_arch = "wasm32"))]
        false
    }

    /// Saves bytes read through the runtime when a URL cannot carry its auth.
    pub fn download_bytes(bytes: Vec<u8>, content_type: String, filename: String) -> Result<(), String> {
        #[cfg(target_arch = "wasm32")]
        return browser::download_bytes(&bytes, &content_type, &filename);
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (bytes, content_type, filename);
            Err("Browser download is unavailable".into())
        }
    }
}

#[cfg(target_arch = "wasm32")]
mod browser {
    use js_sys::{Array, Function, Object, Reflect, Uint8Array, wasm_bindgen::{JsCast, JsValue}};

    type DeliveryResult<T> = Result<T, &'static str>;

    fn get(target: &JsValue, key: &str) -> DeliveryResult<JsValue> {
        Reflect::get(target, &key.into()).map_err(|_| "Browser download is unavailable")
    }

    fn set(target: &JsValue, key: &str, value: &JsValue) -> DeliveryResult<()> {
        match Reflect::set(target, &key.into(), value) {
            Ok(true) => Ok(()),
            _ => Err("The browser refused to prepare the download"),
        }
    }

    fn call(target: &JsValue, key: &str, args: &Array) -> DeliveryResult<JsValue> {
        get(target, key)?
            .dyn_into::<Function>()
            .map_err(|_| "Browser download is unavailable")?
            .apply(target, args)
            .map_err(|_| "The browser refused to start the download")
    }

    pub fn available() -> bool {
        let page = js_sys::global();
        get(&page, "document").is_ok_and(|document| document.is_object())
            && get(&page, "Blob").is_ok_and(|blob| blob.is_function())
            && get(&page, "URL")
                .and_then(|urls| get(&urls, "createObjectURL"))
                .is_ok_and(|create| create.is_function())
    }

    fn anchor(href: &JsValue, filename: &str) -> DeliveryResult<()> {
        let document = get(&js_sys::global(), "document")?;
        let body = get(&document, "body")?;
        let link = call(&document, "createElement", &Array::of1(&"a".into()))?;
        set(&link, "href", href)?;
        set(&link, "download", &filename.into())?;
        set(&link, "rel", &"noopener".into())?;
        call(&body, "appendChild", &Array::of1(&link))?;
        let clicked = call(&link, "click", &Array::new());
        let _ = call(&link, "remove", &Array::new());
        clicked.map(|_| ())
    }

    pub fn download_bytes(bytes: &[u8], content_type: &str, filename: &str) -> Result<(), String> {
        let page = js_sys::global();
        let options = Object::new();
        set(&options, "type", &content_type.into())?;
        let chunks = Array::of1(&Uint8Array::from(bytes));
        let constructor = get(&page, "Blob")?.dyn_into::<Function>().map_err(|_| "Browser Blob is unavailable")?;
        let blob = Reflect::construct(&constructor, &Array::of2(&chunks, &options)).map_err(|_| "Could not create the download file")?;
        let urls = get(&page, "URL")?;
        let href = call(&urls, "createObjectURL", &Array::of1(&blob))?;
        let result = anchor(&href, filename);
        let schedule_revoke = || -> DeliveryResult<()> {
            let revoke = get(&urls, "revokeObjectURL")?;
            let bound = call(&revoke, "bind", &Array::of2(&urls, &href))?;
            call(&page, "setTimeout", &Array::of2(&bound, &1000.into()))?;
            Ok(())
        };
        if result.is_err() || schedule_revoke().is_err() {
            let _ = call(&urls, "revokeObjectURL", &Array::of1(&href));
        }
        result.map_err(str::to_owned)
    }
}
