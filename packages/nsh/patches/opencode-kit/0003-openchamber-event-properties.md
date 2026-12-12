# kit: read OpenChamber's events from `properties`

Not for upstream as is: OpenCode's own events carry their payload in `data`, and opencode-kit reads only that. An OpenChamber server adds its own events to the same `/api/event` stream (`openchamber:node-stream` and others), and those carry theirs in `properties`, so the kit handed them over with `data: null` and the machine they name was lost.

The patch takes `properties` for events whose type starts with `openchamber:` and leaves every other event as it was. Tests in `sse.rs` (`openchamber_envelope`) pin both: an OpenCode event keeps `data` even when it also has `properties`, an OpenChamber event takes `properties`, and heartbeats and untyped payloads are still dropped.

Run them in the patched checkout: `cargo test -p opencode-kit openchamber_envelope` in `$OPENCHAMBER_NSH_HOME/opencode-rune-patched/<revision>`.
