# The edit loop

`loop` shows, tests and compares the edits of a landing copy within seconds, whatever they touch. It needs no build of your own and no place in a queue. Run it in the copy (`land copy NAME`); `~/.openchamber-nsh/loop` runs the version on the branch tip.

| Command | What it answers | Measured |
|---|---|---|
| `loop show` | your edits are on a page of your own, with a made-up project and chats behind it | 8 s; the first time 19 s |
| `loop test FILE...` | these test files pass | 5 s for logic, 38 s for a file that opens the whole chat |
| `loop types` | the app type-checks | 3 s |
| `loop pair SCENARIO` | React and NSH do the same, and move the same | 16 s for a look, 60 s for six recorded movements |
| `loop view` | opens your pages on this Mac until Ctrl+C | |
| `loop sh 'COMMAND'` | anything else in your checkout on the worker | |
| `loop close` | stops your pages and deletes your place | |

Every command first sends what changed since the last one: `.ts`, `.tsx`, `packages/ui`, new and deleted files. A change in `ext/` or `patches/` is compiled first, only what changed; `loop` says so.

The gate also counts lint findings per file, and comments in code are one. Run the same rules before you land: `loop sh 'bun x oxlint -c oxlint.anti-slop.config.ts FILE...'`.

## Scenarios

A scenario plays once in each app. Before each the server goes back to the same chats and files (4 s), so a scenario may change and delete things. Then `pair` prints `same` or `DIFF` for every fact it notes. Exit code 1 means something differs. `--sides react,nsh,tip` adds the branch tip without your edits, `--only NAME` picks one scenario. Pictures come to this Mac; the last line says where.

```js
export const scenarios = [{ name: "rename", run: async (side, { note, shot, motion, net, wait }) => {
  await net.fault({ match: "/rename", delay: 1500, times: 1 })   // a late answer; also status, body, drop
  await side.click({ label: "Rename" })
  await side.type("New name"); await side.press("Enter")
  note("title", (await side.texts()).find(({ box }) => box.y < 40)?.text)
  await net.cut(3)                                                // streams drop, the server is gone for 3 s
  await shot("after")
} }]
```

`side` has `click`, `hover`, `type`, `press`, `paste`, `wait`, `waitText`, `find`, `texts`, `controls` and `evaluate`. They find things by what a person sees, `{ text }`, `{ contains }`, `{ label }`, `{ role }` or `{ sel }`, through shadow roots, so one scenario fits both apps. `click` also takes `{ x, y }` and `{ modifiers: ["shift"] }`. `net.log()` lists the requests.

## Motion and hover

Check motion whenever you touch something that opens, closes, arrives, leaves or answers the pointer. Nobody else will look at it for you.

```js
await motion("open the row", () => side.click({ text: "Explored codebase" }))
```

This records every line of text and every icon of the chat in each frame: place, visible height, opacity, turn, color, background. It compares when each starts, how long it takes and the way there:

```
DIFF  motion group open
      line "Зміненіфайли" y, and 5 more the same way
        react 608 → 672 over 273 ms from 78 ms (on the way 638, 667, 671)
        nsh   631 → 663 at once at 92 ms
```

Here React opens the row smoothly and NSH jumps. Another area: `motion(label, action, { root: { sel: ... }, ms: 900 })`. `*.strip.png` beside the pictures shows both apps at 0, 40, 80 … 420 ms, and `*.json` has every frame. A frame takes about 35 ms here, so a difference of one or two frames is not one. [`scenarios/tool-row.mjs`](scenarios/tool-row.mjs) is a complete example.

## How it works

`worker.py seal COMMIT` prepares the branch tip once: installed, generated, compiled, with React built from the same commit and the chats seeded. Every landing starts it by itself after the preview is out, and a newer landing replaces a seal that still runs; its log is `nsh-loop/seal.log`. Until it ends, `loop` works on the tip before. That is safe: your files are compared with that tip and sent whole, so your page always shows exactly your copy.

About a thousand component tests import React's measured layouts, `units/*/react.*.layout.json`, which Git does not hold. `nsh-loop/layouts` on the worker has them, and every seal copies them in. `scripts/reference/ref.mjs` measures missing ones.

Your place is an overlay over the sealed tip, at the one path Cargo remembers. It starts in a second and holds only what differs. It closes itself after two idle hours; the next command opens it again. Pages, server and commands all run under the memory limit that builds share.

`live_bundle` bundles TypeScript into the sealed package; its source is `bootstrap/minute-loop/live_bundle.rs`.

## What it cannot show

- A new kind of asset or a change of the packager (`scripts/web-package.mjs`): the page keeps the sealed package around your bundle. `land/build ... package` makes the real one.
- macOS windows, the phone apps and the desktop shell.
- Real models: the server answers from a script.
