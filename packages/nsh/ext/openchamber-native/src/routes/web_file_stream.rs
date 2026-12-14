use std::{cell::{Cell, RefCell}, collections::HashMap, rc::Rc};

use opencode_kit::client::Server;
use tokio::sync::Mutex;

use super::RouteStreamEvent;
use crate::sync::page_fetch::{PageStream, PageStreamAbort, stream_with_abort};

struct Request {
    server: Server,
    path: String,
    headers: Vec<(String, String)>,
}

enum DownloadState {
    Pending(Request),
    Reading(PageStream),
    Closed,
}

struct Download {
    abort: PageStreamAbort,
    state: Mutex<DownloadState>,
}

thread_local! {
    static NEXT: Cell<u32> = const { Cell::new(1) };
    static DOWNLOADS: RefCell<HashMap<u32, Rc<Download>>> = RefCell::new(HashMap::new());
}

pub(super) fn open(server: Server, path: String, headers: Vec<(String, String)>) -> Result<u32, String> {
    if !path.split_once('?').is_some_and(|(route, query)| {
        route == "/api/fs/raw" && query.split('&').any(|value| value == "download=true")
    }) {
        return Err("On the web only file downloads use this stream bridge".into());
    }
    let download = Download {
        abort: PageStreamAbort::new()?,
        state: Mutex::new(DownloadState::Pending(Request { server, path, headers })),
    };
    let id = NEXT.with(|next| {
        let id = next.get();
        next.set(id.wrapping_add(1));
        id
    });
    DOWNLOADS.with(|downloads| downloads.borrow_mut().insert(id, Rc::new(download)));
    Ok(id)
}

pub(super) async fn read(id: u32) -> Vec<RouteStreamEvent> {
    let Some(download) = DOWNLOADS.with(|downloads| downloads.borrow().get(&id).cloned()) else {
        return Vec::new();
    };
    let mut state = download.state.lock().await;
    let step = match std::mem::replace(&mut *state, DownloadState::Closed) {
        DownloadState::Pending(request) => {
            match stream_with_abort(&request.server, &request.path, &request.headers, download.abort.clone()).await {
                Ok(stream) => {
                    let head = RouteStreamEvent::open(stream.status, stream.content_type.clone(), stream.content_length);
                    if stream.status == 200 {
                        *state = DownloadState::Reading(stream);
                    }
                    head
                }
                Err(_) => RouteStreamEvent::error("Could not read the file from the OpenChamber server"),
            }
        }
        DownloadState::Reading(mut stream) => match stream.next().await {
            Ok(Some(bytes)) => {
                let step = RouteStreamEvent::bytes(&bytes);
                *state = DownloadState::Reading(stream);
                step
            }
            Ok(None) => RouteStreamEvent::new("end"),
            Err(_) => RouteStreamEvent::error("The OpenChamber server's file transfer broke off"),
        },
        DownloadState::Closed => return Vec::new(),
    };
    if matches!(*state, DownloadState::Closed) {
        close(id);
    }
    vec![step]
}

pub(super) fn close(id: u32) {
    if let Some(download) = DOWNLOADS.with(|downloads| downloads.borrow_mut().remove(&id)) {
        download.abort.cancel();
    }
}
