# Notification channel accounts

`ocnotify` owns the local account file and the decisions behind GET `/api/notifications/channels` and PUT and DELETE `/api/notifications/channels/:providerId/account`. It has no transport or notification delivery capability.

Use one serialized `Store` per private, precreated, canonical profile. The web file is profile-wide. Never share that directory across isolated projects, writers or processes. Bind the store to its authorized root. Build `Access` from fresh authenticated owner authority on every call, never from request data. Apply normal API admission and a 16 KiB JSON limit. Return only `Reply.status` and `Reply.body`, with no caching.

Call `reconcile` on startup and catalog changes with the full trusted catalog of SDK-parsed notification contributions. Supply effective grants, requested capabilities, and whether the service provides notifications. Preserve the previous catalog on discovery failure. `deactivate` cancels pending work immediately and forgets the account only on uninstall. Abort live service calls and revoke guest handles at the same time. Retry failed reconciliation before serving that catalog.

For PUT use a fresh host UUID v4 as `revision`. For typed servers normalize using `normalizeChannelInstance` semantics before `begin`, especially for IDNs and IP literals. The native guard accepts ASCII origins and enforces the scheme and loopback policy. The host must also validate the outbound destination. Never accept `Guest`, `Ticket`, `Probe` or `Verification` from HTTP.

Run `auth.probe` without credentials at `Ticket.instance`. Only a supported result releases `Credential` to the host handle minter. Bind the handle to that origin, guest, provider, allowed methods and deadline. `Scheme.None` means `private-token`, the others mean `authorization`. Send only the handle to `auth.verify`. Use SDK-validated responses and set `outbound_401` only on a matching proxy observation. Revoke the handle in all cases. Serialize service calls outside the store lock with the shared 200-call limit. Report `.Error(.Unavailable)` if there is no service. Call `cancel` for abandoned tickets. Never log inputs, credentials, the store or provider replies. Provider failures use fixed safe text because arbitrary messages can contain credentials.

For an SDK error envelope from either auth call, pass `.Error(.Provider { status, code })` with the optional status and code. Omitted values default to 400 and `CONNECT_FAILED`. Pass a 401 through `.Refused { outbound_401 }` only. An unconfirmed 401, an invalid status or code, or a code reflecting the credential yields 502. Never pass the provider's message through to the client.

`finish` checks the current ticket before replacing the account. Disconnect and catalog changes invalidate pending work. The v1 file accepts legacy records without revisions. The entire document must validate before mutation. Reads refuse symlinks and files over 16 MiB. A private pending file and same-directory rename keep failed writes from replacing the last good version. The pending filename belongs exclusively to this store.

## In the server

`server/notifications.blood` serves the channel account routes, `/api/notifications/stream` and `/api/notifications/emit`. No extension notification service runs in this server, so the catalog is empty and every channel is unknown. If a channel is registered without a service, PUT answers 503 `CHANNEL_UNAVAILABLE` and stores nothing. DELETE works in full.

Emit and the agent's `notify.send` share one window of 10 notices per 10 seconds. Both reach open windows at once and phones and browsers through `server/push_notice.blood`. A push names a session only after OpenCode returns it. The plugin token opens emit and nothing else here.

Notices about the agent's own turns, questions and permissions start in `server/session_notice.blood`, with texts in `notice_text.blood`. The event feed records what happened, `notice_loop` decides and writes the text, the push worker sends. A slow push service therefore never delays an open window. Everything about one chat is ordered by a sequence number: a view, a sent message or a new turn drops every notice that began before it. `notice_texts.blood` repeats web's `template-locales.ts`, so change both together.

Windows show notices from `/api/global/event/ws`. These frames carry no event id and are not replayed, since a notice read after a reconnect is out of date.
