//! OpenChamber on the other machine of an SSH connection: find it, install it, reuse or start its
//! server, stop it. The scripts and the messages are those of the Electron app
//! (`packages/web/server/lib/ssh/remote-openchamber.ts` and `ssh-manager.mjs`). `run` sends one
//! script to the machine's `sh` and answers with what it wrote.

use serde_json::{Value, json};

pub(super) type Run<'a> = &'a dyn Fn(&str) -> Result<String, String>;

const USER_PREFIX: &str = "$HOME/.openchamber/npm-global";
const NVM_BIN: &str = r#"${NVM_DIR:-$HOME/.nvm}/versions/node/v$(ls -1 "${NVM_DIR:-$HOME/.nvm}/versions/node" 2>/dev/null | sed "s/^v//" | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1)/bin"#;
const BUN_CANDIDATES: &[&str] = &[r#""${BUN_INSTALL:-$HOME/.bun}/bin/bun""#, r#""${XDG_CACHE_HOME:-$HOME/.cache}/.bun/bin/bun""#];
const OPENCHAMBER_CANDIDATES: &str = r#""$HOME/.openchamber/npm-global/bin/openchamber" "${BUN_INSTALL:-$HOME/.bun}/bin/openchamber" "${XDG_CACHE_HOME:-$HOME/.cache}/.bun/bin/openchamber""#;

fn path_prefix() -> String {
    format!("$HOME/.opencode/bin:${{BUN_INSTALL:-$HOME/.bun}}/bin:${{XDG_CACHE_HOME:-$HOME/.cache}}/.bun/bin:$HOME/.local/bin:{USER_PREFIX}/bin:{NVM_BIN}")
}

pub(super) fn quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', r"'\''"))
}

/// The version in what `--version` or a server says.
pub(super) fn version_in(text: &str) -> Option<String> {
    text.split_whitespace().find_map(|token| {
        let token = token.strip_prefix('v').unwrap_or(token).trim_end_matches([',', ')']);
        let (numbers, pre) = token.split_once('-').map_or((token, None), |(numbers, pre)| (numbers, Some(pre)));
        let parts: Vec<&str> = numbers.split('.').collect();
        let counted = parts.len() > 1 && parts.iter().all(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()));
        let named = pre.is_none_or(|pre| !pre.is_empty() && pre.bytes().all(|byte| byte.is_ascii_alphanumeric() || byte == b'.'));
        (counted && named).then(|| token.to_owned())
    })
}

fn tool(run: Run, name: &str, candidates: &[&str]) -> Option<String> {
    let found = run(&format!(
        r#"for candidate in {} "$(command -v {name} 2>/dev/null)"; do [ -f "$candidate" ] && [ -x "$candidate" ] || continue; printf '%s' "$candidate"; exit 0; done"#,
        candidates.join(" "),
    )).ok()?;
    Some(found.trim().to_owned()).filter(|path| !path.is_empty())
}

#[derive(Clone, Debug, PartialEq)]
pub(super) struct Installed {
    pub path: String,
    pub version: Option<String>,
}

pub(super) fn installed(run: Run) -> Vec<Installed> {
    let script = format!(
        r#"for candidate in {OPENCHAMBER_CANDIDATES} "$(command -v openchamber 2>/dev/null)"; do [ -n "$candidate" ] || continue; [ -x "$candidate" ] || continue; printf '%s\t%s\n' "$candidate" "$("$candidate" --version 2>/dev/null | head -n 1)"; done"#
    );
    let mut list: Vec<Installed> = Vec::new();
    for line in run(&script).unwrap_or_default().lines() {
        let (path, version) = line.split_once('\t').unwrap_or((line, ""));
        let path = path.trim();
        if !path.is_empty() && list.iter().all(|known| known.path != path) {
            list.push(Installed { path: path.to_owned(), version: version_in(version) });
        }
    }
    list
}

pub(super) fn install(run: Run, version: &str, method: &str) -> Result<(), String> {
    let spec = format!("@openchamber/web@{version}");
    if !spec.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"@/._:+=~-".contains(&byte)) {
        return Err("The package to install has characters a shell would read".into());
    }
    let bun = tool(run, "bun", BUN_CANDIDATES).map(|bun| format!("{} add -g {spec}", quote(&bun)));
    let npm = tool(run, "npm", &[&format!("\"{NVM_BIN}/npm\"")]).map(|npm| {
        let npm = quote(&npm);
        format!(r#"mkdir -p "{USER_PREFIX}" && PATH="$(dirname {npm}):$PATH" {npm} install -g --prefix "{USER_PREFIX}" {spec}"#)
    });
    let commands = if method == "npm" { [npm, bun] } else { [bun, npm] };
    let mut failure = "Remote host has neither bun nor npm available".to_owned();
    for command in commands.into_iter().flatten() {
        match run(&command) {
            Ok(_) => return Ok(()),
            Err(error) => failure = error,
        }
    }
    Err(failure)
}

pub(super) struct Probe {
    pub info: Value,
    pub password_accepted: bool,
    pub auth_status: u16,
}

/// Asks the server on the machine's own `port`. With `environment_password` the machine's
/// `OPENCHAMBER_UI_PASSWORD` signs in, which never comes here.
pub(super) fn probe(run: Run, port: u64, password: Option<&str>, environment_password: bool) -> Result<Probe, String> {
    let request = r#"curl -sS --max-time 3 -o /dev/null --write-out '%{http_code}' -c "$COOKIE_FILE""#;
    let sign_in = match password {
        Some(password) => Some(format!(
            "printf '%s' {} | {request} -H 'content-type: application/json' --data @- http://127.0.0.1:{port}/auth/session",
            quote(&json!({ "password": password }).to_string()),
        )),
        None if environment_password => Some(format!(
            r#"[ -n "$OPENCHAMBER_UI_PASSWORD" ] && printf '%s' "$OPENCHAMBER_UI_PASSWORD" | {request} --data-urlencode password@- http://127.0.0.1:{port}/auth/session"#
        )),
        None => None,
    };
    let info = |cookie: &str| format!(
        r#"INFO_STATUS="$(curl -sS --max-time 3 {cookie}-o "$BODY_FILE" --write-out '%{{http_code}}' http://127.0.0.1:{port}/api/system/info || true)""#
    );
    let ask = match sign_in {
        Some(sign_in) => format!(
            r#"AUTH_STATUS="$({sign_in} || true)"; if [ "$AUTH_STATUS" = "200" ]; then {}; else {}; fi"#,
            info(r#"-b "$COOKIE_FILE" "#), info(""),
        ),
        None => info(""),
    };
    let script = format!(
        r#"AUTH_STATUS=0; INFO_STATUS=0; HEALTH_STATUS=0; BODY_FILE="$(mktemp)"; COOKIE_FILE="$(mktemp)"; cleanup(){{ rm -f "$BODY_FILE" "$COOKIE_FILE"; }}; trap cleanup EXIT; if command -v curl >/dev/null 2>&1; then {ask}; HEALTH_STATUS="$(curl -sS --max-time 3 -o /dev/null --write-out '%{{http_code}}' http://127.0.0.1:{port}/health || true)"; elif command -v wget >/dev/null 2>&1; then wget -qO "$BODY_FILE" http://127.0.0.1:{port}/api/system/info >/dev/null 2>&1; if [ $? -eq 0 ]; then INFO_STATUS=200; fi; wget -qO- http://127.0.0.1:{port}/health >/dev/null 2>&1; if [ $? -eq 0 ]; then HEALTH_STATUS=200; fi; else exit 127; fi; printf 'INFO_STATUS=%s\nAUTH_STATUS=%s\nHEALTH_STATUS=%s\n' "$INFO_STATUS" "$AUTH_STATUS" "$HEALTH_STATUS"; cat "$BODY_FILE" 2>/dev/null || true"#
    );
    let output = run(&script)?;
    let mut lines = output.lines();
    let mut status = |name: &str| -> u16 {
        lines.next().and_then(|line| line.strip_prefix(name)?.trim().parse().ok()).unwrap_or(0)
    };
    let (info_status, auth_status, health_status) = (status("INFO_STATUS="), status("AUTH_STATUS="), status("HEALTH_STATUS="));
    let body = lines.collect::<Vec<_>>().join("\n");
    let refused = |status: u16| status == 401 || status == 403;
    let alive = |status: u16| (200..300).contains(&status) || refused(status);
    let answer = |info: Value| Ok(Probe { info, password_accepted: auth_status == 200, auth_status });
    if refused(info_status) {
        if password.is_some() && auth_status != 200 {
            return Err(format!("Remote OpenChamber requires UI authentication and configured password was rejected (auth status {auth_status})"));
        }
        if alive(health_status) {
            return answer(json!({}));
        }
        return Err("Remote OpenChamber requires UI authentication on /api/system/info; configure OpenChamber UI password".into());
    }
    if !alive(info_status) {
        if alive(health_status) {
            return answer(json!({}));
        }
        return Err(format!("Remote OpenChamber probe failed (info status {info_status}, health status {health_status})"));
    }
    answer(serde_json::from_str(&body).unwrap_or(json!({})))
}

/// What the machine is set to.
pub(super) struct Wanted<'a> {
    pub version: &'a str,
    pub port: Option<u64>,
    pub method: &'a str,
    pub network: bool,
    pub password: Option<&'a str>,
}

#[derive(Debug, PartialEq)]
pub(super) struct Server {
    pub port: u64,
    pub started: bool,
    /// Ours to stop: started now, or a background one started before.
    pub owned: bool,
    pub path: String,
}

pub(super) enum Progress {
    Phase(&'static str, String),
    Log(&'static str, String),
}

struct Listed {
    port: u64,
    daemon: bool,
    host: Option<String>,
    protected: bool,
}

fn listed(run: Run, path: &str) -> Result<Vec<Listed>, String> {
    let output = run(&format!("{} status --json", quote(path)))?;
    let payload: Value = serde_json::from_str(&output[output.find('{').unwrap_or(0)..]).map_err(|error| error.to_string())?;
    let entries = payload.get("instances").and_then(Value::as_array).ok_or("The answer has no list of servers")?;
    Ok(entries.iter().filter(|entry| entry.get("runtime").and_then(Value::as_str) == Some("cli")).filter_map(|entry| Some(Listed {
        port: entry.get("port")?.as_u64()?,
        daemon: entry.get("launchMode").and_then(Value::as_str) == Some("daemon"),
        host: entry.get("bindHost").and_then(Value::as_str).map(str::to_owned),
        protected: entry.get("passwordProtected").and_then(Value::as_bool) == Some(true),
    })).collect())
}

/// A server that runs there already and fits, as `(port, runs in the background)`. A background one
/// of another version or address is stopped to make room.
fn adopt(run: Run, wanted: &Wanted, path: &str, say: &dyn Fn(Progress)) -> Option<(u64, bool)> {
    let log = |level, line| say(Progress::Log(level, line));
    let mut servers = listed(run, path).unwrap_or_else(|error| {
        log("WARN", format!("Could not list OpenChamber servers on the remote host; an already running one will not be reused: {error}"));
        Vec::new()
    });
    if let Some(port) = wanted.port {
        servers.retain(|server| server.port == port);
        servers.truncate(1);
        if servers.is_empty() {
            servers.push(Listed { port, daemon: false, host: None, protected: false });
        }
    }
    for server in servers {
        let port = server.port;
        let checks = wanted.password.is_some() || server.protected;
        let probe = match probe(run, port, wanted.password, wanted.password.is_none() && checks) {
            Ok(probe) => probe,
            Err(error) => {
                log("INFO", format!("Not reusing the server on remote port {port}: {error}"));
                continue;
            }
        };
        if checks && !probe.password_accepted {
            log("INFO", format!("Not reusing the server on remote port {port}: it does not take this instance's UI password (auth status {})", probe.auth_status));
            continue;
        }
        let adopted = Some((port, server.daemon));
        let preferred = wanted.port == Some(port);
        let other = probe.info.get("openchamberVersion").and_then(Value::as_str).and_then(version_in).filter(|version| version != wanted.version);
        let fits = server.host.as_deref().is_none_or(|host| if wanted.network { host == "0.0.0.0" } else { ["127.0.0.1", "::1", "localhost"].contains(&host) });
        if other.is_none() && fits {
            return adopted;
        }
        if !server.daemon {
            if preferred {
                return adopted;
            }
            log("INFO", format!("Not reusing the server on remote port {port}: it runs in the foreground with another version or bind address and is left to its process manager"));
            continue;
        }
        let why = other.map_or_else(|| format!("it is bound to {}", server.host.unwrap_or_default()), |version| format!("it runs OpenChamber {version}"));
        log("INFO", format!("Replacing the managed server on remote port {port}: {why}"));
        stop(run, path, port);
        if self::probe(run, port, wanted.password, false).is_ok() {
            log("WARN", format!("The managed server on remote port {port} did not stop and keeps running"));
            if preferred {
                return adopted;
            }
        }
    }
    None
}

fn has_bundled_opencode(run: Run, path: &str) -> bool {
    let script = format!(
        r#"PATH="{}:$PATH" node -e 'const fs=require("node:fs"),path=require("node:path"); if(process.versions.bun)process.exit(1); const[maj,min]=(process.versions.node||"").split(".").map(Number); if(!(maj>=24||(maj===22&&min>=16)))process.exit(1); if(process.platform==="linux"&&!process.report?.getReport?.()?.header?.glibcVersionRuntime)process.exit(1); const real=fs.realpathSync(process.argv[1]); const dir=path.resolve(path.dirname(real),"..","opencode-server"); if(!fs.existsSync(path.join(dir,"serve.mjs"))||!fs.existsSync(path.join(dir,"assets","manifest.json")))process.exit(1); process.stdout.write("bundled\n");' {} 2>/dev/null || true"#,
        path_prefix(), quote(path),
    );
    run(&script).is_ok_and(|output| output.trim() == "bundled")
}

fn start(run: Run, wanted: &Wanted, path: &str, port: u64) -> Result<u64, String> {
    let opencode = if has_bundled_opencode(run, path) { None } else {
        let nvm = format!("\"{NVM_BIN}/opencode\"");
        Some(tool(run, "opencode", &[
            r#""${OPENCODE_BINARY:-}""#,
            r#""$HOME/.opencode/bin/opencode""#,
            r#""${BUN_INSTALL:-$HOME/.bun}/bin/opencode""#,
            r#""${XDG_CACHE_HOME:-$HOME/.cache}/.bun/bin/opencode""#,
            r#""$HOME/.local/bin/opencode""#,
            r#""$HOME/.openchamber/npm-global/bin/opencode""#,
            &nvm,
        ]).ok_or("The opencode CLI is not installed on the remote machine. Install it there, then connect again")?)
    };
    if wanted.network && wanted.password.is_none() {
        return Err("Exposing the remote server to its network requires a UI password".into());
    }
    let mut command = format!(r#"PATH="{}:$PATH" OPENCHAMBER_RUNTIME=ssh-remote"#, path_prefix());
    if let Some(opencode) = opencode {
        command += &format!(" OPENCODE_BINARY={}", quote(&opencode));
    }
    if let Some(password) = wanted.password {
        command += &format!(" OPENCHAMBER_UI_PASSWORD={}", quote(password));
    }
    let host = if wanted.network { "0.0.0.0" } else { "127.0.0.1" };
    let output = run(&format!("{command} {} serve --hostname {host} --port {port}", quote(path)))?;
    // As `parseInt` reads it: the first word that begins with digits.
    let said = output.split_whitespace().find_map(|word| {
        let digits = word.bytes().take_while(u8::is_ascii_digit).count();
        word[..digits].parse::<u64>().ok()
    });
    Ok(said.filter(|port| (1..=65535).contains(port)).unwrap_or(port))
}

/// Stops the server; one that does not answer is left as it is.
pub(super) fn stop(run: Run, path: &str, port: u64) {
    let _ = run(&format!("{} stop --port {port}", quote(path)));
}

/// The app's own version of OpenChamber, running on the machine. `fallback_port` is where a new
/// server starts when none is set.
pub(super) fn ensure(run: Run, wanted: &Wanted, fallback_port: u64, say: &dyn Fn(Progress)) -> Result<Server, String> {
    let phase = |name, detail: String| say(Progress::Phase(name, detail));
    phase("remote_probe", "Checking remote OpenChamber installation".into());
    let current = |list: &[Installed]| list.iter().find(|one| one.version.as_deref() == Some(wanted.version)).cloned();
    let before = installed(run);
    let path = match current(&before) {
        Some(found) => found.path,
        None => {
            match before.first() {
                Some(old) => phase("updating", format!("Updating remote OpenChamber from {} to {}", old.version.as_deref().unwrap_or("unknown"), wanted.version)),
                None => phase("installing", "Installing OpenChamber on remote host".into()),
            }
            install(run, wanted.version, wanted.method)?;
            let after = installed(run);
            current(&after).or_else(|| after.first().cloned()).or_else(|| before.first().cloned())
                .ok_or("OpenChamber was installed on the remote host but no openchamber binary could be found")?.path
        }
    };
    phase("server_detecting", "Detecting managed OpenChamber server".into());
    let adopted = adopt(run, wanted, &path, say);
    let (port, started, owned) = match adopted {
        Some((port, daemon)) => (port, false, daemon),
        None => {
            phase("server_starting", "Starting managed OpenChamber server".into());
            (start(run, wanted, &path, wanted.port.unwrap_or(fallback_port))?, true, true)
        }
    };
    if probe(run, port, wanted.password, false).is_err() {
        return Err("Managed OpenChamber server failed to become reachable".into());
    }
    Ok(Server { port, started, owned, path })
}
