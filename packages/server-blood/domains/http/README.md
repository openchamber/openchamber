# http

> [!WARNING]
> **The Blood TLS and cryptography used by `pkg/http` are early pre-alpha and unaudited. Do not use them in production. Their APIs will change.**

WebSocket handshakes use `std.crypto` even without TLS.

`pkg/http` provides HTTP/1.1 and HTTP/2 clients and servers, HPACK, TLS 1.3 over `pkg/tls`, routing, forms, cookies, HTML and SSE, all in Blood over `std`, `pkg/html`, `pkg/tls`, `pkg/tls/io` and `pkg/schedule`; `Conn`, `Reader`, `H2Conn` and `Hpack` operate on bytes without sockets, clocks or randomness.

## HTTP/1.1 client

Run `blood pkg add http`, paste the lines it prints into the `deps` and `grants` lists in `package.blood` (in a workspace, `grants` go in `workspace.blood`), then run `blood pkg lock`. [Packages](../../docs/guide/packages.md) explains them.

This program prints a GitHub repository's star count, and its test runs the same code without the network:

```blood
namespace app

@derive(std.Json)
struct Repo { full_name: str, stargazers_count: u64 }

fn fetch_repo(name: str) -> Repo needs { http.Client } fails { http.ClientError } {
    let req = http.ClientRequest.get("https://api.github.com/repos/$name")
    http.Client.execute(req)?.filter_status_ok()?.json<Repo>()?
}

pub fn main() fails { http.ClientError, std.sys.IoError } {
    provide { tls.awslc.Sys, tls.awslc.Live, http.Client.Host } {
        let repo = fetch_repo("anomalyco/blood")?
        std.sys.Stdio.write_out("${repo.full_name} has ${repo.stargazers_count} stars\n")?
    }
}

test "a repository is read from the response" {
    provide { http.Client.Stub(.empty()) } {
        http.ClientStubCtrl.on_get("/repos/ada/engine", 200, r#"{"full_name": "ada/engine", "stargazers_count": 5}"#)
        assert fetch_repo("ada/engine")?.stargazers_count == 5
    }
}
```

`http.Client.Host` is for `main`: it brings `std.sys.Host`, `std.tasks.PoolTasks`, uncached `http.DnsLookup` and `http.Client.Live`. `tls.Tls` has no default layer, so also provide a backend: `tls.awslc.Sys, tls.awslc.Live` (from `tls.awslc` with `allow_ffi: true`, trusted native code; it does not need `crypto.awslc`) for real apps, `tls.Unaudited` (pure Blood, unaudited) for tests, or `tls.Disabled` to reject TLS connections. Other functions only declare `needs { http.Client }`. In a test, `http.Client.Stub(.empty())` needs no host services. It answers with the replies you add through `http.ClientStubCtrl`, or list in its `ClientStubConfig`. A request that matches none of them gets the stub's default reply, or fails if you didn't set one. `filter_status_ok` turns any status outside 200 to 299 into an error.

To customize transport policy (such as `allow_http` and `allow_private_ips` for a local endpoint, or `max_idle_per_host`) while keeping keep-alive connection pooling and streaming responses, provide `http.Client.Reactor` instead of `http.Client.Host`. Place `http.HostLookup.Cached(ttl_ns)` to the right of `http.DnsLookup` to cache DNS answers for `ttl_ns` nanoseconds (it seeds its map from `std.sys.Random` and can fail with `std.sys.IoError`):

```blood
namespace app

pub fn main() fails { http.ClientError, std.sys.IoError } {
    let cfg = http.ClientReactorConfig {
        allow_http: true,
        allow_private_ips: true,
        max_idle_per_host: 16,
    }
    provide {
        std.sys.Host,
        std.tasks.PoolTasks,
        tls.awslc.Sys,
        tls.awslc.Live,
        http.DnsLookup,
        http.HostLookup.Cached(60_000_000_000),
        http.Client.Reactor(cfg),
    } {
        let req = http.ClientRequest.get("http://localhost:8080/health")
        let resp = http.Client.execute(req)?
        std.sys.Stdio.write_out("${resp.status}\n")?
    }
}
```

Timeouts and size limits belong to the request. `ClientFetch` is one-shot: it opens a fresh connection per request (no pooling or keep-alive reuse) and buffers the full response body (no streaming). Use it only for single requests without a task pool; if you need custom `allow_http` or `allow_private_ips` with connection reuse or streaming, use `http.Client.Reactor` above:

```blood
namespace app

pub fn main() fails { http.ClientError, std.sys.IoError } {
    provide { std.sys.Host, tls.awslc.Sys, tls.awslc.Live, http.DnsLookup, http.ClientFetch(http.ClientFetchConfig.default()) } {
        let req = http.ClientRequest.get("https://example.com/")
            .with_timeout(http.ClientTimeout { total_ms: 5_000 })
            .with_max_response_bytes(64 * 1024)
        let resp = http.Client.execute(req)?
        std.sys.Stdio.write_out("${resp.status}\n")?
    }
}
```

`http.Client` is `shareable`. `ClientRequest` has `get`/`post`/`put`/`patch`/`delete`/`head`/`new` and `with_*` builders. `Client.execute(req)?` buffers a `ClientResponse` up to `req.max_response_bytes` (default `CLIENT_DEFAULT_MAX_RESPONSE_BYTES`, 8 MiB). `Client.execute_all(reqs, max_in_flight)` returns one result per request in input order: `0` uses the reactor's default upper bound of 256 in flight (`ClientFetch` and `Client.Stub` ignore `max_in_flight` and execute one request at a time), `Client.Reactor` caps per-host connections at 64 (or `cfg.max_conns_per_host`), and 256 MiB bounds bodies kept or in flight. `Client.open(req)?` returns a linear `OpenedResponse`. `status` is the code the server sent, from 100 to 999; treat one above 599 as a server error. For a header value that is not UTF-8, `headers.get` returns `None` and `headers.get_bytes` returns the bytes.

- **ClientFetch:** each `open` runs one single-hop HTTP/1.1 exchange on a fresh connection (no pooling or keep-alive reuse) and buffers the body. `ClientTimeout` (10 s connect, 30 s headers, 60 s total, 30 s idle; `0` disables a phase) enforces `connect_ms` (DNS, dial, and TLS), `headers_ms` (request send and response head), and `idle_ms` (each body read) independently, each capped by `total_ms` (falling back to `CLIENT_FETCH_NO_TIMEOUT_MS` when both the active phase and `total_ms` are `0`), reporting the expiring `TimeoutPhase`. Task-scope cancellation fails `RequestError.Cancelled`.
- **Reactor and policy:** `http.Client.Reactor(config)` (`ClientReactorConfig.default()`) adds streaming, keep-alive pooling and per-phase timeouts over one `std.sys.Poller`; `max_idle_per_host: 0` or `idle_pool_timeout_ms: 0` disables pooling and emits `Connection: close`. Defaults refuse cleartext `http://` with `RequestError.Insecure` unless `allow_http: true`, and private addresses with `RequestError.PrivateAddress` unless `allow_private_ips: true`; resolved addresses must pass strict `http.parse_ip` and be global RFC 6890 (`http.is_private`). The dialer tries IPv4 addresses first, then IPv6.
- **Redirects and retries:** `ClientFetch` is single-hop. `execute_with_redirects` (`RedirectConfig`: `301`/`302`/`303`/`307`/`308`, default `max_redirects` 10, `strip_sensitive_cross_origin: true`, `allow_https_downgrade: false` failing `RequestError.Downgrade`, rewriting `303` and `301`/`302` `POST` to `GET` without body or representation headers), `execute_with_retry` (`RetryConfig` over `pkg/schedule`: idempotent methods on `408`/`425`/`429`/`500`/`502`/`503`/`504`, `retry_non_idempotent: true` to widen, `Retry-After`) and `execute_with_retry_and_redirects`.
- **Streaming:** `http.HttpStream` streams HTTP/1.1 bodies and WHATWG §9.2.6 SSE over `http.Tls` or plain TCP `std.os.Fd`, with per-phase deadlines, task-scope cancellation and optional `std.tasks.CancelToken` abort. `StreamConfig.max_body_bytes` defaults to `None`; close linear streams with `defer http.HttpStream.close(move s)`.

## HTTP/1.1 server

Write the API as a `service`. `@derive(http.Api)` generates its router and a typed client, and a layer answers the calls. This program keeps notes in memory:

```blood
namespace app

@derive(std.Json, Eq, Show)
struct Note { id: u64, text: str }

@derive(std.Json)
struct Note.Draft { text: str }

@derive(http.Api)
service Notes {
    @http.get(path: "/notes")
    fn list() -> Vec<Note>

    @http.get(path: "/notes/{id}")
    fn get(id: u64) -> Note fails { std.NotFound }

    @http.post(path: "/notes", status: 201)
    @http.body(note)
    fn add(note: Note.Draft) -> Note
}

layer Notes.Memory: Notes {
    let notes: std.sync.Shared<std.sync.Mutex<Vec<Note>>> = std.sync.Shared.new_mutex<Vec<Note>>([])

    fn list() -> Vec<Note> { std.sync.Shared.with_mutex(notes, { ns => ns.clone() }) }

    fn get(id: u64) -> Note fails { std.NotFound } {
        let found = std.sync.Shared.with_mutex(notes, { ns => ns.find({ n => n.id == id }) })
        found ?? fail std.NotFound {}
    }

    fn add(note: Note.Draft) -> Note {
        std.sync.Shared.with_mutex(notes, { mut ns =>
            let made = Note { id: ns.len() + 1, text: note.text.clone() }
            ns.push(made.clone())
            made
        })
    }
}

pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    provide { std.sys.Host, Notes.Memory, Notes.Http.App } {
        std.sys.Stdio.eprintln("http://localhost:8080/notes")
        http.serve(8080)?
    }
}

test "a new note can be read back" {
    provide { Notes.Memory, Notes.Http.App, http.Call.Loopback } {
        let api = Notes.Http.Client { base: "http://local" }
        let made = api.add(Note.Draft { text: "milk" })?
        assert api.get(made.id)? == made
        assert api.list()?.len() == 1
    }
}
```

- **Errors:** For derived handlers, typed `fails` errors stay scoped to the request: `std.NotFound` answers 404, `std.Malformed` and `std.Overflow` answer 400, `std.sys.IoError` answers 500, and a body that isn't the expected JSON answers 422. For your own error type, write an `impl http.Status`. Runtime traps are not caught; see [Traps and recoverable failures](#traps-and-recoverable-failures).
- **Tests:** `http.Call.Loopback` hands the client's requests straight to the app, without a socket. `http.call(.Get, "/notes")` does the same for a raw request.
- **Address:** `http.serve` listens on `127.0.0.1` only. To listen on every IPv4 address of the machine, call `http.serve_with(8080, http.ServeOptions { addr: http.ANY_ADDR }, { _ => .Continue })?`. The server calls the last argument while it runs, and stops once it returns `.Stop`. `blood show http.ServeOptions` says how often.

To stop cleanly on Ctrl-C or when a container is stopped, let `main` watch for the signals. Open requests then get up to 5 seconds to finish (`drain_ms` in `ServeOptions`). When the task scope around a server is cancelled, for example by `with_timeout`, the server ends at once. `http.listen` takes connections from this machine only, so in a container write `http.listen_on(http.ANY_ADDR, 8080)?`:

```blood
pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    provide { std.sys.Host, Notes.Memory, Notes.Http.App } {
        let listener = http.listen(8080)?
        defer { std.sys.Net.close(move listener) ?? () }
        let signals = std.sys.Signals.open([.Int, .Term])?
        defer signals.close() ?? ()
        http.serve_on_signals(listener, signals, http.ServeOptions {}, { _ => .Continue })?
    }
}
```

To read requests and build responses yourself, write an `http.App` layer. `routes` gives each path a number, and `handle` answers it:

```blood
layer App.Hello: http.App {
    fn routes(mut b: http.RouterBuilder) fails { http.RouteConflict } {
        b.add(.Get, "/", 0)?
        b.add(.Get, "/hello/{name}", 1)?
    }

    fn handle(mut req: http.Request) -> http.Response {
        if http.unmatched_response(req) is .Some(answer) { return answer }
        match req.route_id {
            1 => http.Response.text(200, "hello ${req.param(0) ?? "you"}\n")
            _ => http.Response.text(200, "try /hello/ada\n")
        }
    }
}
```

`main` provides it the same way: `provide { std.sys.Host, App.Hello } { http.serve(8080)? }`.

### Traps and recoverable failures

A [runtime trap](../../docs/guide/traps.md) in a handler or server callback exits the entire server process with status `101`, even on a `WorkerPool`. The runtime prints the trap to stderr and skips `defer` and graceful drain. All open connections close. A process supervisor can restart the server, but in-flight requests are lost.

For request data that might be invalid, use operations that return recoverable errors. For example, `checked_add` reports `std.Overflow` where `+` would trap on overflow in both dev and release builds. For a `Vec`, `v.get(i)?` reports `std.NotFound` and clones the element on success. Use `v.get_view(i)` to borrow it as an `Option` instead.

Handlers derived with `@derive(http.Api)` or `@derive(http.Route)` map declared failures to responses through `http.Status`. In a manual handler, catch the failure with `try`/`catch` or `??` and send an error response.

### Handlers and limits

`serve_handler` drives a `Handler` through the poll reactor. `check_head` runs once per request; a refusal closes the connection before the body is buffered. An accepted incomplete request with `Expect: 100-continue` gets one interim response after framing and size checks; its original read deadline holds across partial writes. `handle` receives a contiguous body, including for chunked input; use `header_in(rx, req.trailers, name)` for trailers and `req.wire_len()` for the pipeline boundary.

Head limits default to 8 KiB (`Config.max_head`) and 32 fields (`Config.max_headers`); `Config` also controls decoded bytes (1 MiB default), chunked wire bytes, timeouts and request count. The parser validates origin-form, HTTP(S) absolute-form and `OPTIONS *`; only one chunked transfer coding is decoded. `write_bytes_response` writes binary replies; `PreparedReply.new(status, content_type, move bytes)` implements `Handler`, reuses its serialized head only while Date and persistence agree, and omits HEAD bodies. `begin_chunks`/`write_chunk`/`finish_chunks` stream chunks; only the final call emits the zero chunk.

- **Routing, forms, cookies, SSE:** `Endpoint` tables match via `resolve` and generate OpenAPI via `openapi`; `serve`/`serve_with`/`serve_on`/`serve_on_signals` serve an `App` layer; `@derive(http.Route)`/`@derive(http.Api)` generate typed handlers and clients. Forms decode `application/x-www-form-urlencoded` and read `Cookie`; RFC 6265 `Set-Cookie` defaults to `HttpOnly; Secure; SameSite=Lax; Path=/` and rejects CR/LF/`;`; signed cookies use keyed BLAKE3 with constant-time `std.crypto.ct_eq`. `CookieJar` keeps cookies in memory with caller-supplied epoch seconds and RFC 6265 scope, path and `Secure`/`__Secure-`/`__Host-` checks. `sse_writer` writes `text/event-stream` and Datastar frames, sanitizing line breaks.
- **Exchange and lifecycle:** `http.Exchange` is non-`shareable` (middleware hooks delegate via trailing `..`); for optional offload, `Outcome.Pipe` returns `501 Not Implemented` under `PipeLane.None`; `BodyPlan.Worker` runs inline on `Exchange.handle` under `WorkerLane.None` and returns `501` under `WorkerHandler.None` (or when a worker returns `Outcome.Upgrade`); `SseHub.None` returns `false` from `subscribe`; overload sheds `503 Service Unavailable` with optional `Retry-After`; `WorkerPool.new` requires `std.tasks.Tasks` (`WorkerLimitExceeded` above `max_workers()`). Each in-memory `SseHub` and `WorkerPool` attaches to one reactor at a time, and `ServerHandle` / `WorkerPool` handles are non-`Discard` and require explicit `share`/`release`. `BoundServer.bind`/`bind_unix`/`from_listener` return `(BoundServer, ServerHandle)`, where linear `BoundServer` runs via `run`/`run_tls` variants or `close`; `run_tls*` serve HTTP/1.1 over TLS 1.3 (absent or `http/1.1` ALPN only, `IoKind.Invalid` for Unix sockets); `ServerHandle` is `shareable`/`Portable` with immediate `addr`/`port` including the resolved ephemeral port when bound to `0`.

## HTTP/2

For HTTPS the client verifies the certificate and requires ALPN `h2`; cleartext prior knowledge requires `H2Policy { allow_http: true }`; private addresses opt in separately. The dialer connects to IPv4 and IPv6; synchronous `HostLookup` is outside the deadline.

Call `socket.next(deadline)` until streams complete; match replies by stream ID. `Informational` is not final, `Reset` ends one exchange, `GoAway` reports the last stream the peer might have processed, and a nonzero `H2Error.stream` is local. Close after a connection/transport error or EOF; drain with `drain`, finish active streams, `flush`, then `close`.

`H2Socket.accept(move fd, config)` serves clear listeners. For TLS open a `tls.Server` via `tls.Tls.open_server` with `alpn: ["h2", "http/1.1"]` and call `http.accept_tls(move fd, server, config, deadline)`: `Negotiated.Http1` owns an `H1Server` whose `serve(mut handler, config)` runs HTTP/1.1 and closes the peer; `Negotiated.Http2` owns an `H2Socket` whose `respond(stream, move reply)` plus flush answers requests.

### Incremental full-duplex streaming is opt-in

`H2Config { mode: .Streaming }` (or `H2Config.streaming()`: 4 MiB + 64 KiB stream window, 16 MiB connection window) switches from the default `.Buffered` mode. `H2Conn.receive_stream`/`H2Socket.next_stream` emit `H2StreamEvent` values. Both expose `open_stream`, `send_headers`, `send_continue`, `expects_continue`, `send_data`, `send_trailers`, `release_stream_capacity` and `reset`. Streaming servers using `receive_stream`, `H2Socket.poll_stream` or `H2Socket.next_stream` defer `Expect: 100-continue` until the caller sends `100 Continue`; `receive_grpc` retains automatic `100 Continue`. Received request content bytes or `END_STREAM` cancel the pending expectation and make `send_continue` fail, so a final response does not reset that request stream; empty or padding-only nonterminal `DATA` frames leave it pending. While it remains pending, committing a final response's `END_STREAM` without `100 Continue` reserves a `max_resets` slot before emitting (refunded if request content, peer completion or `RST_STREAM` arrives before a stalled `END_STREAM` drains) and appends `RST_STREAM(NO_ERROR)` after `END_STREAM`; exhaustion queues `GOAWAY(ENHANCE_YOUR_CALM)` and aborts the connection. Connection credit returns on frame acceptance; stream credit waits for `release_stream_capacity` to emit WINDOW_UPDATE. `poll_stream(deadline)` returns `H2Poll.Event`, `.Progress`, `.Timeout` or `.Eof`; a read `.Timeout` is non-terminal, write failures are terminal.

### Bounds and protocol choices

- Buffered defaults: 256 active streams, 1 MiB per body, 8 MiB queued body bytes per direction; streaming uses explicit credit and caller-owned events/output.
- Frames are at most 16 KiB; field blocks permit 64 KiB compressed and decoded including HPACK overhead, 128 fields and 64 continuations; `Hpack` decoder: 4 KiB dynamic table and RFC 7541 Huffman; `Hpack` encoder: static indices and uncompressed never-indexed literals with a zero-sized dynamic table.
- An oversized field list normally resets only its stream while HPACK stays synchronized. To bound decoder work, copying dynamic names for incremental indexing spends a connection-wide allowance: 128 KiB of burst, 64 bytes per compressed byte decoded and 4 KiB per cleanly completed stream, with at most 128 KiB saved between blocks. Exhaustion closes the connection with `ENHANCE_YOUR_CALM`, including for ignored/reset streams; fully indexed fields do not spend this allowance.
- Push is disabled; no HTTP/1.1 Upgrade to h2c, CONNECT tunnel, priority tree or automatic fallback; gRPC framing/metadata/compression live outside `pkg/http`; no transparent content decompression.

## TLS 1.3, package shape and tests

TLS 1.3 comes from `pkg/tls` and `pkg/tls/io`, used by `ClientFetch`, `HttpStream` (via `http.Tls`/`http.tls.Live`), `H2Socket`, `http.accept_tls` and `BoundServer.run_tls`/`run_tls_on_signals`; `http.TlsNone` omits native TLS. `pkg/http` declares `caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler]` and depends on `html`, `schedule`, `tls` and `tls.io`. Explore with `blood map pkg/http` / `blood show <sym>`.

```sh
blood test pkg/http/
```

Caveats: TLS and cryptography are pre-alpha and unaudited; WebSocket handshakes use `std.crypto` even without TLS. `ClientFetch` is single-hop and dials IPv4 and IPv6. gRPC framing and compression live outside `pkg/http`.
