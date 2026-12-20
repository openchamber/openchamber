# MCP Apps host

## Ownership

This module is OpenChamber's host side of MCP Apps (the `io.modelcontextprotocol/ui`
extension, protocol `2026-01-26`): the JSON-RPC bridge a view talks to over
`postMessage`, the document and CSP a view loads with, the theme variables it
reads, and whether OpenCode reports the feature on for a folder
(`useMcpAppsEnabled`). OpenCode owns everything that touches the MCP server:
which tools carry a view, hiding app-only tools from the model, reading the
`ui://` document and calling tools for the view (`experimental.mcp.app.*`,
wrapped in `lib/opencode/mcp-app-calls.ts`). Which tool parts carry a view is read in
`lib/opencode/mcp-apps.ts`; where a view draws is
`components/chat/message/parts/McpAppViews.tsx`, with its effects in
`hooks/useMcpAppDocument.ts` and `hooks/useMcpAppBridge.ts`.

What each runtime does:

- Web, desktop and hosted mobile: the view draws under its call, with a larger
  window (`fullscreen` display mode) on a pointer device.
- Phones (the mobile layout, Capacitor included): the view draws inline only;
  `availableDisplayModes` offers `inline` alone, as the rendered-page frame does.
- VS Code: the webview's own CSP applies on top of the view's, since a `srcdoc`
  frame inherits it. It allows inline and eval scripts but not `data:` or
  `blob:` ones, so a view that loads code that way does not run there.

## Invariants

- A server-declared CSP origin enters the policy only when it matches the
  origin pattern in `host.ts` (scheme, host with an optional `*.` and port,
  path); a quote, semicolon, keyword or bare `*` would widen or break out of
  its directive.

- The view runs in a `srcdoc` frame sandboxed to `allow-scripts allow-forms`,
  never `allow-same-origin`, `allow-popups` or top navigation: its origin is
  opaque, so it reaches neither the app, its storage nor its credentials.
- The view's CSP is written before any of its markup. Server-declared origins
  enter it only when they match the origin pattern in `host.ts`; anything else
  is dropped, so a declared value cannot add a keyword or a directive.
- Every tool call and resource read goes through OpenCode's MCP Apps routes
  with the session's ID. OpenCode refuses tools the server keeps from its app
  and asks the user as it would for the model's call; the host adds no
  permission of its own and none of its own shortcuts.
- Messages from the frame are accepted only from that frame's window
  (`event.source`), and only as JSON-RPC requests or notifications.
- Nothing is posted to the view before `ui/notifications/initialized`; then it
  gets the call's input and result once.
- `ui/open-link`, `ui/message` and a display-mode switch need a click in that
  view: the page's user activation is live and focus sits in that very frame
  (`document.activeElement`). Activation alone is the whole page's, so a click
  in the composer would otherwise let every mounted view act. One gap stays:
  a view the user clicked can take focus back by script while that click's
  activation lasts (a few seconds in Chrome) and act after a click elsewhere.
  The parent cannot tell a scripted refocus from a click inside a
  cross-origin frame, and what it lets through is visible and harmless: a
  link opens, text lands in the composer unsent, the view opens larger.
- A failed flag read is not "off": the views stay hidden and the next mount or
  config change of the folder reads again. Cached flags are dropped once no
  view is mounted, since config changes are watched only while one is.

## Decisions

### Why one opaque-origin frame and not the spec's sandbox proxy

The spec asks a web host for an outer proxy frame on a second origin, so the
view can be given `allow-same-origin` there. OpenChamber runs on one origin in
every runtime (and inside a VS Code webview it has no second one), and the
view needs no same-origin access: an opaque origin already isolates it from the
app. A stand-in for `localStorage` (`sandboxStorage.ts`) keeps views that touch
storage from throwing. OpenCode's own app made the same choice.

### Why `ui/message` fills the composer and does not send

The extension lets a host add the view's message to the conversation and allows
it to ask the user first. The text lands in the session's composer, where the
user reads it and sends it with their own model and agent, so an untrusted view
never starts a turn on its own.

### Why `ui/update-model-context` is refused

The view would add context to the model's next turn that the user never sees.
Until the composer can show such context and let the user remove it, the host
answers with an error, which the extension allows, rather than pass it on
unseen.

### Why the larger window is a native `<dialog>` in the top layer

Moving an iframe in the DOM reloads it, and a fresh copy would rebuild from the
call's original result and lose what the user did in the view. The frame lives
in a native `<dialog>` that stays in place: inline it is shown non-modally and
laid out as normal content; "Open larger" calls `showModal()`, which lifts the
same element into the browser's top layer above every transform, clip and
stacking context of the chat, and closing calls `show()` again
(`hooks/useTopLayerDialog.ts`). The iframe never leaves its parent, so one
instance keeps its state and its bridge, which only tells the view its new
`displayMode` and container size. A portal-based dialog was rejected because it
moves the frame.
