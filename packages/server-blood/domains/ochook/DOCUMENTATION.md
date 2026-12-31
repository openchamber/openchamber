# Saved workflows and direct webhooks

Use `Dep { name: "ochook", caps: [.Fs] }` and `Dep { name: "ocflow", caps: [.Fs] }`.
`ochook.apply(scope: ochook.Scope, action: str, input: std.json.Value, frame: ocflow.Frame) -> ochook.Reply needs { std.sys.Fs }`
is a private server call. The host
maps `GET saved`, `POST saved/{triggers,webhook/{rotate,secret,github}}` and
the session tool to `control(caller, directory, action, input)` with actions
`saved`, `triggers`, `rotate`, `secret`, `github`, `workflow.save`.
Preserve the 4 KiB management body limit and validate the session and
canonical project directory before passing `session` or `ui`. Bind the session
directory from the authenticated caller. Keep the saved list with its secret
private to the authorized panel. The only public operation is
`direct(id, headers, rawBuffer)` for `POST /api/hooks/:id`, with the 1 MiB
streaming limit enforced before buffering. No request sets a scope, compiler
frame, native delivery evidence, time, verification result or trigger metadata.

Supply a
private `native({scope,action,input,frame})` binding, `interpret` from the
FLOW isolated VM contract, `authorize`, `isEnabled`, `isBlocked`, `isReady`,
`isOwnReply`, and the same `saved`, `store` (webhooks), `triggerStore`,
`triggers` and `webhooks` instances as the workflow service. Return only
the final status/body. Never expose or log `effect`, `vm`, raw evidence,
provider headers, management responses or store contents. `vm` requests
the FLOW compiler, and the second call rechecks access and script identity.
The host must prevent concurrent project path replacement, confine reads
and writes under the approved project and keep the data directory private.
The native save refuses symlink parents and non-file targets.

The managed server verifies original bytes in `server/automation_provider.blood`.
It reads the single webhook at its original index among the approved cron and
event rules. GitHub and GitLab get a generated secret. Linear, Sentry, Stripe
and Standard Webhooks wait for a service secret and reset it on rotation.
Generic hooks use the private address and optionally a named delivery header.
Only a verified event that was filtered, queued or started adds a provider ID to `seen`.
Header redaction happens after verification. A relay timestamp comes from the
opened envelope, never a request header or collection time.

Blood handles save, management request validation and dispatch, direct
admission, fingerprint checking, duplicate/filter decisions and delivery
outcomes. The JS adapter uses the existing provider verifiers on the original
bytes and the existing trigger runtime for durable approval, arming, queueing,
policy checks and launch. The web management methods own secret generation,
address replacement, relay synchronization and GitHub registration. Use the
same writer and serialization boundary for all deliveries and mutations,
including relay collection. Independent relay polling and multiple writers
are outside this adapter's lock. Rate counters reset on process restart.

Start triggers, drain and start webhooks only after startup and OpenCode
readiness. Set both policy callbacks on **both** runtimes. `startRun` must
durably accept an ownerless `TriggeredStart` with `readOnly`, `trigger`,
`argsLimit`, `args`, `script` and `savedName` before acknowledging. The
current native FLOW manual start lacks this contract. Keep the web triggered
executor until the native path can enforce these fields through dispatch,
restart and rerun. Do not convert an admission to panel approval.
