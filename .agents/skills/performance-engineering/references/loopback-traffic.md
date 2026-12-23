# Measuring the installed app's network traffic

For reports like "the app moves gigabytes a day". The desktop app's server talks to its own OpenCode over loopback, and the renderer's requests reach OpenCode through the server's proxy. macOS monitors count loopback, each byte both as sent and as received, so a report with equal upload and download points at loopback before anything leaves the machine.

Measure the user's running app as it is. Relaunching it with an inspector or a debugging port ends every agent session running inside it, your own included.

## Which process moves the bytes

Per-process deltas over one minute, no sudo:

```sh
nettop -P -d -L 2 -s 60 -n -x -t loopback -J bytes_in,bytes_out
```

The second block of output is the delta. Repeat with `-t external` for real network traffic. Match process IDs by executable and parent. Include the separate server service when active. Command lines can contain sensitive values.

The server compresses responses to the window, so bytes from OpenCode to the server run about 12 times the bytes the window receives when the renderer is the one asking. Bytes the server takes from OpenCode without a matching share going to the window come from the server itself.

## Which requests

Short connections can disappear between samples. For local capture, identify the OpenCode listener with `lsof -nP -a -p <opencode pid> -iTCP -sTCP:LISTEN`. Its port changes with each launch.

Raw loopback packets carry credentials and conversation text. Aggregate in memory and emit only counts by method and known route template. Discard query strings, identifiers and unmatched paths. Distinguish Chromium and Node by user-agent family. On one keep-alive connection the difference between consecutive request acknowledgements estimates the intervening response size. For a reproducible trace use the isolated preload below.

## Sizing a response

Compare downloaded byte counts for the original request and a narrower supported query on the same data. Use the instance's authenticated client and discard response bodies. OpenCode uses Basic auth with username `opencode`. Keep passwords out of command arguments and captured output.

## Which code wakes an OpenCode location

To find which OpenChamber code sends directory-scoped requests (a location booting again and again, MCP servers reconnecting), run a web server from source with a Bun preload that wraps `globalThis.fetch` and `node:http.request` and logs the method, route template, scratch directory (query `directory` or `location[directory]`, or header `x-opencode-directory`) and the caller's stack. No repository change is needed:

```sh
cd packages/web && OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR=$PWD/../electron/resources/opencode-server bun --preload <trace.js> server/index.js --port 3901
```

Supply a scratch password privately and start with a clean env and a scratch data dir (`scripts/perf/DOCUMENTATION.md`, *Running An Isolated Copy*).

OpenCode's side, through the same basic auth:

- `GET /api/debug/location` lists loaded locations without booting any; use `DELETE /api/debug/location?location[directory]=<dir>` on a scratch location to exercise eviction without interrupting live work. Routes read `location[directory]`; a plain `directory` is ignored.
- Eviction emits `location.shutdown`, then `mcp.status` and resource-change events; `curl` `/api/event` to watch them. The UI revalidates the directory on `location.shutdown`, so an evicted location the UI has selected boots again at once.

For an OpenCode of your own, point `XDG_DATA_HOME`, `XDG_CONFIG_HOME`, `XDG_STATE_HOME` and `XDG_CACHE_HOME` at scratch directories and unset every inherited `OPENCODE_*` first: inside an OpenCode session `OPENCODE_PASSWORD` overrides `OPENCODE_SERVER_PASSWORD`, so auth fails, and `OPENCODE_CONFIG` pulls in the user's real MCP servers.
