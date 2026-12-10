use nsh_core::access::{Access, WebOrigin};
use nsh_core::prelude::*;
use nsh_core::runtime::{WebSocketConnection, open_paired_socket};
use serde::Deserialize;

const REDEEM: &str = "/api/client-auth/pairing/redeem";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Redemption {
    ok: bool,
    server: ServerIdentity,
    client_token: String,
}

#[derive(Deserialize)]
struct ServerIdentity {
    url: String,
}

/// A paired client of a single, host-approved OpenChamber origin.
#[class]
pub struct PairedHub {
    origin: WebOrigin,
    bearer: Option<String>,
    sockets: Vec<Instance<WebSocketConnection>>,
}

impl Drop for PairedHub {
    fn drop(&mut self) {
        self.disconnect();
    }
}

#[class]
impl PairedHub {
    /// Drops this handle's credential. Server-side revocation still applies
    /// independently to every request.
    pub fn disconnect(&mut self) {
        self.bearer = None;
        for socket in self.sockets.drain(..) {
            socket.dispose();
        }
    }

    /// A fresh connection and replay cursor for the hub's global event stream.
    pub async fn events(
        this: Instance<Self>,
        last_event_id: Option<String>,
        sys: System,
    ) -> Result<Instance<WebSocketConnection>, String> {
        let mut query = super::Query::default();
        query.push("heartbeat", "30000");
        query.push("scopedGaps", "1");
        if let Some(cursor) = last_event_id {
            query.push("lastEventId", cursor);
        }
        open_socket(this, "/api/global/event/ws", query, sys).await
    }

    /// A terminal on the hub, or on a machine reached through the hub.
    pub async fn terminal(
        this: Instance<Self>,
        node: Option<String>,
        sys: System,
    ) -> Result<Instance<WebSocketConnection>, String> {
        let query = match node {
            Some(node) => super::Query::machine(&node, None).map_err(|error| error.to_string())?,
            None => super::Query::default(),
        };
        open_socket(this, "/api/terminal/ws", query, sys).await
    }

    /// Uploads raw file bytes to this hub, with the directory selecting the machine.
    pub async fn upload(
        this: Instance<Self>,
        directory: String,
        target: String,
        bytes: Vec<u8>,
        overwrite: bool,
    ) -> Result<String, String> {
        let (path, node) = super::upload::upload_path(&directory, &target, overwrite)
            .map_err(|error| error.to_string())?;
        let request = this.with(|hub| {
            let bearer = hub.bearer.as_ref().ok_or("Paired device disconnected")?;
            let mut request = HttpRequest::post(format!("{}{path}", hub.origin), bytes)
                .header("Content-Type", "application/octet-stream")
                .header("Authorization", format!("Bearer {bearer}"));
            request.follow_redirects = false;
            Ok::<_, String>(request)
        })?;
        let response = fetch(request)
            .await
            .map_err(|_| "Upload transport failed")?;
        if this.is_disposed() {
            return Err("Paired device disconnected".into());
        }
        if response.status() == 401 {
            this.with_mut(|hub| hub.disconnect());
        }
        if !this.with(|hub| hub.bearer.is_some()) {
            return Err("Paired device disconnected".into());
        }
        let receipt =
            super::upload::receipt(response, node, &target).map_err(|error| error.to_string())?;
        if !receipt.success {
            return Err("Upload refused".into());
        }
        receipt.path.ok_or_else(|| "Missing upload path".into())
    }
}

/// Redeems an existing pairing. The host must explicitly name the origin
/// in its HTTP policy; a wildcard grant cannot approve a paired device.
#[module]
pub struct Pairing;

#[module]
impl Pairing {
    /// Redeems a one-time mobile pairing on its approved origin. Only the
    /// returned handle can use the device credential.
    pub async fn redeem(
        origin: String,
        pairing_id: String,
        secret: String,
        sys: System,
    ) -> Result<PairedHub, String> {
        let origin = exact_origin(&origin).ok_or("Invalid pairing origin")?;
        if !approved_origin(&sys.access, &origin) {
            return Err("Pairing origin not approved".into());
        }
        let body = serde_json::json!({
            "pairingId": pairing_id, "secret": secret, "clientLabel": "OpenChamber Mobile",
            "clientKind": "mobile", "deviceName": "OpenChamber NSH", "devicePlatform": sys.os.name(),
        });
        let mut request =
            HttpRequest::post(format!("{origin}{REDEEM}"), body.to_string().into_bytes())
                .header("Content-Type", "application/json");
        request.follow_redirects = false;
        let response = fetch(request)
            .await
            .map_err(|_| "Pairing transport failed")?;
        if !response.ok() || response.head.redirected {
            return Err(format!("Pairing refused (HTTP {})", response.status()));
        }
        let result: Redemption =
            serde_json::from_slice(&response.body).map_err(|_| "Invalid pairing response")?;
        if !result.ok
            || exact_origin(&result.server.url).as_ref() != Some(&origin)
            || !result
                .client_token
                .strip_prefix("oc_client_")
                .is_some_and(|value| {
                    !value.is_empty()
                        && value
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
                })
        {
            return Err("Invalid pairing response".into());
        }
        Ok(PairedHub {
            origin,
            bearer: Some(result.client_token),
            sockets: Vec::new(),
        })
    }
}

#[derive(Deserialize)]
struct UrlToken {
    token: String,
}

async fn open_socket(
    hub: Instance<PairedHub>,
    route: &'static str,
    mut query: super::Query,
    sys: System,
) -> Result<Instance<WebSocketConnection>, String> {
    let (origin, request) = hub.with(|hub| {
        let bearer = hub.bearer.as_ref().ok_or("Paired device disconnected")?;
        let origin = hub.origin.to_string();
        let mut request = HttpRequest::post(format!("{origin}/auth/url-token"), Vec::new())
            .header("Authorization", format!("Bearer {bearer}"));
        request.follow_redirects = false;
        Ok::<_, String>((origin, request))
    })?;
    let response = fetch(request)
        .await
        .map_err(|_| "Socket authorization failed")?;
    if hub.is_disposed() {
        return Err("Paired device disconnected".into());
    }
    if response.status() == 401 {
        hub.with_mut(|hub| hub.disconnect());
    }
    if !hub.with(|hub| hub.bearer.is_some()) {
        return Err("Paired device disconnected".into());
    }
    if !response.ok() || response.head.redirected {
        return Err(format!(
            "Socket authorization refused (HTTP {})",
            response.status()
        ));
    }
    let mint: UrlToken =
        serde_json::from_slice(&response.body).map_err(|_| "Invalid socket authorization")?;
    if !mint.token.strip_prefix("oc_url_").is_some_and(|value| {
        !value.is_empty()
            && value
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    }) {
        return Err("Invalid socket authorization".into());
    }
    query.push("oc_url_token", mint.token);
    let path = super::route_path(route, &[], &query).map_err(|error| error.to_string())?;
    let url = format!("ws{}{path}", &origin["http".len()..]);
    let socket = open_paired_socket(url, origin, sys)
        .await
        .map_err(|_| "Paired socket connection refused")?;
    if hub.is_disposed() || !hub.with(|hub| hub.bearer.is_some()) {
        return Err("Paired device disconnected".into());
    }
    let socket = Instance::new(socket);
    hub.with_mut(|hub| {
        hub.sockets
            .retain(|socket| !socket.is_disposed() && !socket.with(|socket| socket.has_closed()));
        hub.sockets.push(socket.clone());
    });
    Ok(socket)
}

fn exact_origin(value: &str) -> Option<WebOrigin> {
    let origin = WebOrigin::parse(value).ok()?;
    let input = value.strip_suffix('/').unwrap_or(value);
    input
        .eq_ignore_ascii_case(&origin.to_string())
        .then_some(origin)
}

fn approved_origin(access: &Access, origin: &WebOrigin) -> bool {
    let url = format!("{origin}{REDEEM}");
    let Some(parts) = nsh_core::access::parse_url(&url) else {
        return false;
    };
    let port = parts
        .port
        .unwrap_or(if parts.scheme == "https" { 443 } else { 80 });
    access.allows_http("POST", &url)
        && std::iter::once(&access.declared)
            .chain(access.granted.iter())
            .any(|caps| {
                caps.network.http.iter().any(|grant| {
                    grant.host.as_str() == parts.host
                        && grant.port == Some(port)
                        && grant.schemes.as_slice() == [parts.scheme.as_str()]
                        && grant.methods.iter().any(|method| method == "POST")
                        && grant.paths.iter().any(|path| path == REDEEM)
                })
            })
}
