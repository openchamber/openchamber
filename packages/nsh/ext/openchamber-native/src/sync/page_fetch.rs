//! The hub's requests in a page, through the browser's own `fetch`, as
//! opencode-kit's event stream makes them.
//!
//! - NSH's `fetch` answers only what the app's network grants name, and the
//!   hub's routes are the connection's, not the app's.
//! - opencode-kit's blocking client is a synchronous XHR outside rune-core
//!   task work, which NSH never runs: it holds the page while the request is
//!   out, and refuses message pages and file reads outright.
//!
//! The connection's credential goes with every request, and only to the hub.

use std::future::{Future, poll_fn};
use std::task::Poll;
use std::time::Duration;

use js_sys::futures::JsFuture;
use js_sys::wasm_bindgen::{JsCast, JsValue};
use js_sys::{Array, Function, Object, Promise, Reflect, Uint8Array};
use nsh_core::prelude::*;
use opencode_kit::client::Server;

/// What the hub answered.
pub(crate) struct PageAnswer {
    pub status: u16,
    /// The answer's headers as the browser exposes them, names lower case.
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl PageAnswer {
    pub fn ok(&self) -> bool {
        (200..300).contains(&self.status)
    }
}

/// Sends `method` to `url` on the hub `server` connects to, with `headers`
/// (an `Authorization` among them is dropped: the connection's goes) and
/// `body`. Redirects are not followed: one is an error, as is a body over
/// `limit` bytes, a transport failure, and no answer within `timeout`.
pub(crate) async fn send(
    server: &Server,
    method: &str,
    url: &str,
    headers: &[(String, String)],
    body: Option<&[u8]>,
    timeout: Duration,
    limit: u64,
) -> Result<PageAnswer, String> {
    let base = server.base.trim_end_matches('/');
    if url.strip_prefix(base).is_none_or(|rest| !rest.starts_with('/')) {
        return Err("a request leaves the connected server".into());
    }
    let failed = |what: &str| format!("{method} {}: {what}", &url[base.len()..]);
    let global = js_sys::global();
    let get = |target: &JsValue, key: &str| Reflect::get(target, &key.into()).map_err(|_| failed(key));
    let call = |target: &JsValue, key: &str, args: &Array| -> Result<Promise, String> {
        let method: Function = get(target, key)?.unchecked_into();
        Ok(method.apply(target, args).map_err(|_| failed(key))?.unchecked_into())
    };
    let set = |target: &Object, key: &str, value: &JsValue| Reflect::set(target, &key.into(), value).map(|_| ()).map_err(|_| failed(key));
    let abort = Reflect::construct(&get(&global, "AbortController")?.unchecked_into::<Function>(), &Array::new()).map_err(|_| failed("AbortController"))?;
    let sent = Object::new();
    for (name, value) in server.request_headers().iter().chain(headers).filter(|(name, _)| !name.eq_ignore_ascii_case("authorization")) {
        set(&sent, name, &value.as_str().into())?;
    }
    if let Some(auth) = server.auth_header() {
        set(&sent, "Authorization", &auth.into())?;
    }
    let init = Object::new();
    set(&init, "method", &method.into())?;
    set(&init, "headers", &sent)?;
    set(&init, "redirect", &"manual".into())?;
    set(&init, "signal", &get(&abort, "signal")?)?;
    if let Some(body) = body {
        set(&init, "body", &Uint8Array::from(body))?;
    }
    let exchange = async {
        let response = JsFuture::from(call(&global, "fetch", &Array::of2(&url.into(), &init))?)
            .await
            .map_err(|_| failed("the browser couldn't reach the server"))?;
        if get(&response, "type")?.as_string().as_deref() == Some("opaqueredirect") {
            return Err(failed("the server answered with a redirect"));
        }
        let status = get(&response, "status")?.as_f64().unwrap_or(0.0) as u16;
        let mut answered = Vec::new();
        if let Ok(Some(entries)) = js_sys::try_iter(&get(&response, "headers")?) {
            for entry in entries.flatten() {
                let pair: Array = entry.unchecked_into();
                if let (Some(name), Some(value)) = (pair.get(0).as_string(), pair.get(1).as_string()) {
                    answered.push((name.to_ascii_lowercase(), value));
                }
            }
        }
        let length = answered.iter().find(|(name, _)| name == "content-length").and_then(|(_, value)| value.parse::<u64>().ok());
        if length.is_some_and(|length| length > limit) {
            return Err(failed("the answer is too large"));
        }
        let body = if method == "HEAD" {
            Vec::new()
        } else {
            let bytes = JsFuture::from(call(&response, "arrayBuffer", &Array::new())?).await.map_err(|_| failed("the answer broke off"))?;
            Uint8Array::new(&bytes).to_vec()
        };
        if body.len() as u64 > limit {
            return Err(failed("the answer is too large"));
        }
        Ok(PageAnswer { status, headers: answered, body })
    };
    let mut exchange = std::pin::pin!(exchange);
    let mut deadline = std::pin::pin!(timer(timeout));
    poll_fn(|cx| {
        if deadline.as_mut().poll(cx).is_ready() {
            let _ = call(&abort, "abort", &Array::new());
            Poll::Ready(Err(failed("timed out")))
        } else {
            exchange.as_mut().poll(cx)
        }
    })
    .await
}

/// A JSON call to the hub, as opencode-kit's `Server::write` makes it: the
/// answer's JSON, `Value::Null` for an empty one; an error status, or an
/// answer that is not JSON, is an error in opencode-kit's words.
pub(crate) async fn json(server: &Server, method: &'static str, path: &str, body: Option<Vec<u8>>, timeout: Duration) -> Result<serde_json::Value, String> {
    let typed = [("Content-Type".to_owned(), "application/json".to_owned())];
    let headers = if body.is_some() { &typed[..] } else { &[] };
    json_with_headers(server, method, path, body, timeout, headers).await
}

pub(crate) async fn json_with_headers(server: &Server, method: &'static str, path: &str, body: Option<Vec<u8>>, timeout: Duration, headers: &[(String, String)]) -> Result<serde_json::Value, String> {
    use opencode_kit::wire_error::{WireError, WireKind};
    let answer = send(server, method, &format!("{}{path}", server.base), headers, body.as_deref(), timeout, 64 << 20).await?;
    let value = if answer.body.iter().all(u8::is_ascii_whitespace) {
        Ok(serde_json::Value::Null)
    } else {
        serde_json::from_slice::<serde_json::Value>(&answer.body)
    };
    if !answer.ok() {
        let message = value.as_ref().ok().and_then(|value| {
            [value.pointer("/error/message"), value.pointer("/data/message"), value.get("message"), value.get("error")]
                .into_iter()
                .flatten()
                .find_map(|message| message.as_str().map(str::to_owned))
        });
        return Err(WireError::new(method, path, WireKind::Status { status: answer.status, tag: None, message }).to_string());
    }
    let json_type = answer.headers.iter().any(|(name, value)| name == "content-type" && value.to_ascii_lowercase().contains("json"));
    let not_opencode = || WireError::new(method, path, WireKind::NotOpenCode { status: answer.status, what: "an answer that is not JSON".into() }).to_string();
    if answer.status != 204 && !json_type {
        return Err(not_opencode());
    }
    value.map_err(|_| not_opencode())
}

/// A streamed answer from the hub, as the control stream is read in a page:
/// its status and content type, and its body chunk by chunk as the browser
/// hands it over. Dropping it aborts the request.
pub(crate) struct PageStream {
    pub status: u16,
    pub content_type: String,
    pub content_length: Option<u64>,
    reader: Option<JsValue>,
    abort: PageStreamAbort,
}

fn js_get(target: &JsValue, key: &str, failed: &impl Fn(&str) -> String) -> Result<JsValue, String> {
    Reflect::get(target, &key.into()).map_err(|_| failed(key))
}

fn js_call(target: &JsValue, key: &str, args: &Array, failed: &impl Fn(&str) -> String) -> Result<JsValue, String> {
    let method: Function = js_get(target, key, failed)?.unchecked_into();
    method.apply(target, args).map_err(|_| failed(key))
}

/// Opens a GET of `path` on the hub `server` connects to, with `headers` (an
/// `Authorization` among them is dropped: the connection's goes). Redirects
/// are not followed; one is an error, as is a transport failure.
pub(crate) async fn stream(server: &Server, path: &str, headers: &[(String, String)]) -> Result<PageStream, String> {
    stream_with_abort(server, path, headers, PageStreamAbort::new()?).await
}

#[derive(Clone)]
pub(crate) struct PageStreamAbort(JsValue);

impl PageStreamAbort {
    pub(crate) fn new() -> Result<Self, String> {
        let failed = |_: &str| "The browser cannot cancel file reads".to_owned();
        let constructor = js_get(&js_sys::global(), "AbortController", &failed)?.unchecked_into::<Function>();
        let abort = Reflect::construct(&constructor, &Array::new()).map_err(|_| failed("AbortController"))?;
        Ok(Self(abort))
    }

    pub(crate) fn cancel(&self) {
        let _ = js_call(&self.0, "abort", &Array::new(), &|what: &str| what.to_owned());
    }
}

pub(crate) async fn stream_with_abort(server: &Server, path: &str, headers: &[(String, String)], abort: PageStreamAbort) -> Result<PageStream, String> {
    let failed = |what: &str| format!("GET {path}: {what}");
    let global = js_sys::global();
    let set = |target: &Object, key: &str, value: &JsValue| Reflect::set(target, &key.into(), value).map(|_| ()).map_err(|_| failed(key));
    let sent = Object::new();
    for (name, value) in headers.iter().filter(|(name, _)| !name.eq_ignore_ascii_case("authorization")) {
        set(&sent, name, &value.as_str().into())?;
    }
    if let Some(auth) = server.auth_header() {
        set(&sent, "Authorization", &auth.into())?;
    }
    let init = Object::new();
    set(&init, "method", &"GET".into())?;
    set(&init, "headers", &sent)?;
    set(&init, "redirect", &"manual".into())?;
    set(&init, "cache", &"no-store".into())?;
    set(&init, "signal", &js_get(&abort.0, "signal", &failed)?)?;
    let url = format!("{}{path}", server.base.trim_end_matches('/'));
    let promise: Promise = js_call(&global, "fetch", &Array::of2(&url.into(), &init), &failed)?.unchecked_into();
    let response = JsFuture::from(promise).await.map_err(|_| failed("the browser couldn't reach the server"))?;
    if js_get(&response, "type", &failed)?.as_string().as_deref() == Some("opaqueredirect") {
        return Err(failed("the server answered with a redirect"));
    }
    let status = js_get(&response, "status", &failed)?.as_f64().unwrap_or(0.0) as u16;
    let answer_headers = js_get(&response, "headers", &failed)?;
    let header = |name: &str| js_call(&answer_headers, "get", &Array::of1(&name.into()), &failed).map(|value| value.as_string());
    let content_type = header("content-type")?.unwrap_or_default();
    let content_length = if header("content-encoding")?.is_none_or(|encoding| encoding.trim().eq_ignore_ascii_case("identity")) {
        header("content-length")?.and_then(|length| length.parse().ok())
    } else {
        None
    };
    let body = js_get(&response, "body", &failed)?;
    let reader = if body.is_null() || body.is_undefined() { None } else { Some(js_call(&body, "getReader", &Array::new(), &failed)?) };
    Ok(PageStream { status, content_type, content_length, reader, abort })
}

impl PageStream {
    /// The next chunk of the body; `None` once it ended.
    pub(crate) async fn next(&mut self) -> Result<Option<Vec<u8>>, String> {
        let failed = |what: &str| format!("the stream broke off ({what})");
        let Some(reader) = &self.reader else { return Ok(None) };
        let promise: Promise = js_call(reader, "read", &Array::new(), &failed)?.unchecked_into();
        let chunk = JsFuture::from(promise).await.map_err(|_| failed("read"))?;
        if js_get(&chunk, "done", &failed)?.as_bool().unwrap_or(true) {
            return Ok(None);
        }
        Ok(Some(Uint8Array::new(&js_get(&chunk, "value", &failed)?).to_vec()))
    }
}

impl Drop for PageStream {
    fn drop(&mut self) {
        self.abort.cancel();
    }
}
