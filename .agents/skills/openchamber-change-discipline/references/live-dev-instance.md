# A live run in an isolated dev instance

For a scenario that needs real OpenCode turns, sessions and extensions: the plain user path end to end, in a dev web instance that touches none of the user's own data.

Sections: *Isolate*, *Seed it*, *Drive the page*, *Stop*.

## Isolate

`bun run dev` alone reads and writes the user's real OpenChamber settings and OpenCode sessions. Start an isolated one from the checkout:

```sh
node scripts/dev-instance.mjs start
```

It returns when the page, the server and OpenCode answer, so nothing after it needs a `sleep`, and fails with the end of the log when one of them does not start. It prints the UI and API addresses, the log, the command that stops it, and an empty Git project that is already open in the app. Its folder is `D` below. `--first-run` starts without a project or settings. `--env NAME=value` adds a variable: `--env OPENCODE_BINARY=<a CLI>` runs a CLI you name instead of the OpenCode this checkout pins.

By hand, for a desktop window or another command, use an isolated profile in a fresh temp folder `D` (macOS: under `/private/tmp`, because the server stores real paths and `/tmp/x` becomes `/private/tmp/x`), with every `OPENCODE_*`, `OPENCHAMBER_*` and `GIT_*` variable removed and:

```
HOME=$D/home XDG_CONFIG_HOME=$D/xdg XDG_DATA_HOME=$D/data XDG_CACHE_HOME=$D/cache XDG_STATE_HOME=$D/state
BUN_INSTALL_CACHE_DIR=$D/cache OPENCHAMBER_DATA_DIR=$D/oc
OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR=<checkout>/packages/electron/resources/opencode-server
OPENCHAMBER_HMR_UI_PORT=<ui> OPENCHAMBER_HMR_API_PORT=<api> bun run dev
```

That folder is the OpenCode the desktop app bundles, at the version this checkout pins: stage it once with `bun run --cwd packages/electron prepare:opencode-server`. `OPENCODE_BINARY=<a CLI>` instead runs a CLI you name.

The variables go because a shell opened inside the desktop app (an agent's, the integrated terminal) inherits the app's server env: the LAN UI password, `OPENCHAMBER_RUNTIME=desktop`, `OPENCHAMBER_DIST_DIR`, the managed OpenCode's `OPENCODE_*`, with their names recorded in `OPENCHAMBER_INJECTED_ENV`. `bun run dev` drops every recorded name, an inline override included, so while that record survives, `OPENCODE_CONFIG=/tmp/x.json bun run dev` silently writes the user's real `opencode.json`. Never print the password variable.

Spawn a server you start by hand detached and keep its process group. Check the scratch paths and API port. On a fresh profile `GET /api/session?directory=<the real checkout>` returns an empty list. Unexpected sessions are a warning to fix isolation before writing. An empty response alone cannot establish which settings file is active.

## Seed it

All on the API port, `localhost`:

- **Project:** `start` opens one. For another, `git init` a folder in `D`, then `PUT /api/config/settings {projects:[{id,path,label}],activeProjectId}`.
- **Session:** Use the model or service Bohdan asks to test. When choosing one yourself, use the defaults in the global guide. A local fixture can isolate a client issue but cannot verify a provider. Set both IDs explicitly: `POST /api/session` (header `x-opencode-directory`, body `{title, location:{directory}, model:{providerID, id}}`), `POST /api/session-knowledge/sync {sessionId, directory}`, then `POST /api/session/:id/prompt {text}`. Sending a prompt puts the session in In work.
- **Credentials:** Shell keys and `auth.json` can be stale. If credentials are uncertain, a short test turn can catch a stale key early. To use an approved API key, attach the original database read-only from the original shell (`sqlite3 <D>/data/opencode/opencode.db`, then `ATTACH 'file:<original-home>/.local/share/opencode/opencode.db?mode=ro' AS src;`). Check `.schema src.credential` and copy only the authorized provider’s verified API-key row by ID into the scratch database, then restart the instance. Never copy OAuth rows: refreshing a copy can rotate the user’s token.
- **Seeded content a model reads** (a lead's digest, a brief, a prompt): made-up items only, never real paths, branches or issue numbers. The isolation covers OpenChamber's data, not the machine: a lead that gets "accepted: clean up /tmp/x" goes and works on the real `/tmp/x` with its shell.
- **Extension:** `POST /api/guests {path}` installs from a folder, `PUT /api/guests/<id>/capabilities {granted:[...]}` grants capabilities. Use a trusted test fixture and keep grants within the approved boundary. The dev build reports the released version, so a package whose `openchamber.engines` asks for the next one fails with `host-too-old`: install a copy with the range lowered.
- **Fixture session** (exact tool rows without running a model): use a synthetic session or a local export (`opencode session export <id> > s.json`) in private scratch storage. Keep real history out of model prompts and shared artifacts. For a synthetic export, append an assistant message whose parts copy an existing completed tool part (`state.content`, `state.metadata`), give it an id that sorts after the last message, set `info.location.directory` to the isolated project, then `opencode session import s.json --directory <project> --standalone` with the instance's `HOME`/`XDG_*` env. Message ids are global, so importing the same session again fails with Internal Server Error: use fresh IDs or `DELETE /api/session/<id>` on your disposable fixture only. History pages arrive with shell tool results, so a collapsed row shows only what its metadata carries until it opens.
- **Image model** (OpenCode's image jobs without a paid provider): a local Node server answering `POST /v1/images/generations` after a delay with `{data:[{b64_json:<1x1 PNG>}]}`, declared in `$XDG_CONFIG_HOME/opencode/opencode.json`:

  ```json
  {"providers":{"fakeimg":{"package":"@opencode/ai/providers/openai-compatible",
    "settings":{"baseURL":"http://127.0.0.1:<port>/v1","apiKey":"test"},
    "models":{"pic":{"type":"image","package":"@opencode/ai/providers/openai-compatible/images",
      "capabilities":{"input":["text"],"output":["image"]}}}}}}
  ```

  The key is `providers`: the legacy `provider` is converted without `type` and `package`, so the model lands as a chat model and the image tool never registers. `GET /api/model?types=image` lists it when it took. Then ask a test chat model that supports tool calls for a picture. If none is available, distinguish image registration from an unverified chat turn.

## Drive the page

Headless Chrome from `scripts/perf/cdp.mjs`, at `http://localhost:<ui>/`; wait for the intended control to become usable. A long error page can pass a text-length check.

- `/?session=<id>` opens a session only when its directory is a registered project, compared by real path: use the same canonical path throughout, e.g. `/private/tmp/...` on macOS.
- A locale: set `localStorage['openchamber.i18n.v1'] = '{"locale":"ar"}'` on the origin, then navigate.
- Typing: focus the field, then `Input.insertText`.
- The image read tool can serve a cached picture for a path written twice: give each screenshot a new filename.
- For a Gecko check where Playwright's Firefox does not launch, Zen (a Firefox build) runs headless: `/Applications/Zen.app/Contents/MacOS/zen --headless --profile <empty dir> --no-remote --window-size=1507,1000 --screenshot <out.png> <url>`. It shoots after the page load, so a page that keeps a request open never gets one.

Vite serves the app's source modules, and a dynamic import of a module's URL returns the instance the app runs. So `Runtime.evaluate` can read, subscribe to and set any store without clicking:

```js
import('http://localhost:<ui>/@fs/<checkout>/packages/ui/src/stores/useUIStore.ts')
  .then((m) => m.useUIStore.getState().setOpenGuestPage('<extension id>'))
```

Build such URLs from the checkout path; `performance` resource entries stop at 250 and miss modules. Subscribing inside the page records every store change, which sampling from outside misses when a change lasts one batch.

An extension's frame is a separate `iframe` target: take it from `http://127.0.0.1:<debug port>/json` and evaluate there. Clicks go through the page target at the frame's rect plus the element's offset.

Take click coordinates from the page (`getBoundingClientRect`), never from a screenshot: the image read tool downscales captures (a 2880-pixel DPR-2 shot reads as 2000 wide), so neither its pixels nor pixels divided by the DPR are CSS pixels. To check hit-testing in a frame, dispatch `mouseMoved` over a grid and record where the page reacts.

## Stop

`node scripts/dev-instance.mjs stop <D>` stops the instance and deletes `D`. Kill Chrome by its own handle. A server started by hand is killed by its process group; then delete `D`.
