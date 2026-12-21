use crate::{read_notices, Notice};
use std::collections::HashMap;
use std::io::Write;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc};
use std::time::Duration;
use zbus::blocking::{connection::Builder, Connection, Proxy};
use zbus::zvariant::Value;

const IDLE_LIMIT: Duration = Duration::from_secs(60 * 60);
const CALL_LIMIT: Duration = Duration::from_secs(10);
const MAX_PENDING: usize = 16;

enum Event {
    Notice(Notice),
    InputClosed,
    Invoked(u32),
    Closed(u32),
}

fn connect() -> Result<Connection, String> {
    let (sender, result) = mpsc::channel();
    std::thread::spawn(move || {
        let _ = sender.send(Builder::session().and_then(|builder| builder.method_timeout(CALL_LIMIT).build()));
    });
    result
        .recv_timeout(CALL_LIMIT)
        .map_err(|_| "the session bus did not answer".to_string())?
        .map_err(|error| error.to_string())
}

fn proxy(connection: &Connection) -> zbus::Result<Proxy<'static>> {
    Proxy::new(
        connection,
        "org.freedesktop.Notifications",
        "/org/freedesktop/Notifications",
        "org.freedesktop.Notifications",
    )
}

fn notify(proxy: &Proxy<'_>, app_name: &str, notice: &Notice, replaces: u32) -> zbus::Result<u32> {
    let actions: Vec<&str> = if notice.url.is_some() { vec!["default", "Open"] } else { vec![] };
    let mut hints: HashMap<&str, Value<'_>> = HashMap::new();
    hints.insert("desktop-entry", Value::from("openchamber"));
    proxy.call(
        "Notify",
        &(app_name, replaces, "openchamber", notice.title.as_str(), notice.body.as_str(), actions, hints, -1i32),
    )
}

fn open_url(url: String) {
    std::thread::spawn(move || {
        if let Ok(mut opener) = std::process::Command::new("xdg-open").arg(url).spawn() {
            let _ = opener.wait();
        }
    });
}

pub fn run(app_name: &str, report_clicks: bool) -> Result<(), String> {
    let connection = connect()?;
    let notifications = proxy(&connection).map_err(|error| error.to_string())?;
    let (sender, events) = mpsc::channel::<Event>();

    let signals = proxy(&connection).map_err(|error| error.to_string())?;
    let stream = signals.receive_all_signals().map_err(|error| error.to_string())?;
    let signal_sender = sender.clone();
    std::thread::spawn(move || {
        for message in stream {
            let header = message.header();
            let member = header.member().map(|name| name.to_string()).unwrap_or_default();
            let event = match member.as_str() {
                "ActionInvoked" => message.body().deserialize::<(u32, String)>().ok().map(|(id, _)| Event::Invoked(id)),
                "NotificationClosed" => message.body().deserialize::<(u32, u32)>().ok().map(|(id, _)| Event::Closed(id)),
                _ => None,
            };
            if let Some(event) = event {
                if signal_sender.send(event).is_err() {
                    return;
                }
            }
        }
    });

    let pending = Arc::new(AtomicUsize::new(0));
    let queued = Arc::clone(&pending);
    let input_sender = sender;
    std::thread::spawn(move || {
        for notice in read_notices() {
            if queued.load(Ordering::Relaxed) >= MAX_PENDING {
                eprintln!("openchamber-notifier: dropped a notification: the notification daemon is not answering");
                continue;
            }
            queued.fetch_add(1, Ordering::Relaxed);
            if input_sender.send(Event::Notice(notice)).is_err() {
                return;
            }
        }
        let _ = input_sender.send(Event::InputClosed);
    });

    let mut open: HashMap<u32, Option<String>> = HashMap::new();
    let mut by_tag: HashMap<String, u32> = HashMap::new();
    let mut input_open = true;
    loop {
        let event = if report_clicks {
            events.recv().map_err(|_| mpsc::RecvTimeoutError::Disconnected)
        } else {
            events.recv_timeout(IDLE_LIMIT)
        };
        match event {
            Ok(Event::Notice(notice)) => {
                pending.fetch_sub(1, Ordering::Relaxed);
                let replaces = notice.tag.as_ref().and_then(|tag| by_tag.get(tag).copied()).unwrap_or(0);
                match notify(&notifications, app_name, &notice, replaces) {
                    Ok(id) => {
                        if let Some(tag) = notice.tag.clone() {
                            by_tag.insert(tag, id);
                        }
                        open.insert(id, notice.url.clone());
                    }
                    Err(error) => eprintln!("openchamber-notifier: could not notify: {error}"),
                }
            }
            Ok(Event::InputClosed) => input_open = false,
            Ok(Event::Invoked(id)) => {
                if let Some(Some(url)) = open.get(&id) {
                    if report_clicks {
                        let _ = writeln!(std::io::stdout(), "{url}");
                    } else {
                        open_url(url.clone());
                    }
                }
            }
            Ok(Event::Closed(id)) => {
                open.remove(&id);
                by_tag.retain(|_, value| *value != id);
            }
            Err(_) => return Ok(()),
        }
        if !input_open && (report_clicks || open.is_empty()) {
            return Ok(());
        }
    }
}
