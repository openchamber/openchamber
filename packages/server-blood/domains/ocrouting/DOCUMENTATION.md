# Auto routing

One `Router.new()` belongs to one OpenCode runtime. The two bounded maps match
`web/server/lib/routing/runtime.ts`. A restart drops Auto and the previous
agent. OpenCode keeps the actual model and agent on the session. Replaying a
sentinel from disk after restart would change where the next prompt goes.

The proxy authenticates and authorizes the session and directory first. Use
only JSON POSTs, with the same 50 MB body limit and JSON validation as
`routing/routes.ts`. For creation, forward `ocrouting.create(body)?` without
marking a session. For `/model`, `router.note(id, body)?` means respond 204
when true. Otherwise forward the original request once. This clears Auto
before the manual switch even if OpenCode later refuses it.

Serialize operations on a session through the final upstream response.
For prompt, command and form reply, test `router.auto(id)` before reading the
body. Forward unmarked sends unchanged. For marked sends:

1. Read `routing.json` from the trusted private profile on each send. Pass
   an empty string for a missing file. Propagate read failures. Pass the
   decoded directory of this request to all adapters. `Context.available`
   requires a usable classifier under the caller's provider and enterprise
   policy. The local stand must use only a deterministic local adapter.
2. `router.begin(id, body, stored, context)?` takes settled `Turn` text
   oldest first, the last answer's `Model`, its age in ms, and the session
   warmer's verdict including the 5 minute grace period. `warming_ms(entries)`
   accepts OpenCode's config list and returns only the additional interval.
   On a history read error or 2500 ms timeout omit both turns and last.
   Pass `current_agent: .Some("")` for a known session without an agent,
   `.None` on read failure. An empty catalog keeps unknown variants.
3. If `attempt.question()` returns a question, ask the adapter once. The
   adapter owns provider format, credentials and timeout. Return normalized
   `{"answers":{"category":{"choice":"hard","confidence":0.9}}}` or `.None`
   after a failure or 4000 ms. Ignore late replies. `router.finish(move
   attempt, reply)?` consumes that result. `router.route(move attempt, ask)?`
   combines these steps for a synchronous adapter.
4. Publish the decision and create one `selection.send()`. Call `next(true)`
   to start, then `next(ok)` with each switch result. POST `ModelSwitch` to
   `/model` and `AgentSwitch` to `/agent` directly upstream. Run the existing
   after-agent-switch hook before forwarding. On `Stop` return the error.
   Only `Forward` releases the original body once. A transport retry or a
   new request needs its own delivery checks by stable message ID.

`NoFallback` returns 400 with "Auto routing is selected but no fallback model
is configured". `InvalidBody` returns 400 and `InvalidConfig` returns 500.
Stop a stale or unmarked attempt. Classifier failures select the fallback.
No classifier hint, image data or synthetic context is added to the prompt.
