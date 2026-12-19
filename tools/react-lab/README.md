# React lab

Use Node 24 on macOS or Linux with Chrome and the checkout's installed dependencies.
Run automated checks from the repository root. Both modes default to headless Chrome.
Each agent owns one foreground process and a new private
output directory. Start it as a background **shell job** in the agent harness, or in a
separate terminal. The first JSON line means the scene has run its steps and `before.png`
is ready.

```sh
node tools/react-lab/lab.mjs start switch /tmp/labels-01
```

Edit the component in your checkout. From the same checkout in another terminal:

```sh
node tools/react-lab/lab.mjs after /tmp/labels-01
node tools/react-lab/lab.mjs close /tmp/labels-01
```

Use `--headed` only for a person to interact with the visible tab. For example,
start this scene, wait for `before.png`, then click the switch in Chrome:

```sh
node tools/react-lab/lab.mjs start switch /tmp/manual-01 --headed
```

`focus` brings a visible tab forward. `snap` captures the current state, including
manual changes. `replay` reloads and repeats the steps without clearing browser storage.

`after` waits for an update since the last settled frame. `hmr` means Vite updated
the same document. A component can still remount, so check the recorded controls
and final assertions. `reload+replay` means the document changed and the lab ran
the steps again. `same-document` means no update was observed. If you want two fresh
mounts for comparison, use `replay` after the edit.

Every successful capture produces a numbered PNG and JSON with timing, document ID,
revision, visible text, control values, bounds and focus. Each `after-N.diff.png`
marks exact changed pixels in pink against the original `before.png`. A nonzero count
is a measurement. A failed assertion, compilation or browser error returns a nonzero
exit code, with details in JSON and a diagnostic screenshot when possible. Fix the
scene and use `replay`. Start a new directory if the viewport changes.

## Your own scene

Pass `tree` for the expandable JSON viewer, or pass the path of a trusted local
JSX or TSX module in place of `switch`. See [switch.jsx](scenes/switch.jsx) for a
controlled component and [tree.jsx](scenes/tree.jsx) for props and a provider.
The `@/` alias points at `packages/ui/src`. Use synthetic data only.

```jsx
import { Switch } from '@/components/ui/switch'

export default {
  Component: Switch,
  props: { 'aria-label': 'Enable hints' },
  theme: 'dark',
  viewport: [360, 120],
  steps: [{ click: '[role=switch]' }, { expect: '[aria-checked=true]' }],
}
```

`Provider` wraps `Component` and receives `children`. Themes are `light` and `dark`.
Steps accept `click` with a unique CSS selector, `type` with text for the focused
field, `key` with a key name, `expect` with a visible selector, or `text` with a
substring of the rendered text. Keep assertions about the final state at the end:
`after` checks the trailing assertions after the new frame settles without replaying
clicks. For a negative control, use a local copy of the Switch scene with the
`Labels` function in a separate module. Change `checked={checked}` to
`checked={false}` in that module. `after` must fail with `Frame assertion failed`,
and the numbered JSON must show the unchecked switch. Restore the original
expression and run `after` again. The controlled state should still be on.

This serves only the selected module graph through Vite on loopback. It uses a
temporary home, a fresh Chrome profile and the project's PostCSS configuration.
Use reviewed local code. The lab is not a sandbox for untrusted modules.
There is no app server or model connection in component mode.

## Full app

For a [full app](app/README.md) screenshot, use a new output directory:

```sh
node tools/react-lab/lab.mjs app --view split --out /tmp/split-01
```

The app exits after capture. `--keep` holds the tab for CDP without showing a window.
Stop a kept run with Ctrl-C or send SIGTERM to its printed `pid`.

## Cleanup

A failed `after` leaves the component scene running for another try. Finish with
`close` or Ctrl-C even after a failure. This stops Chrome and Vite and removes
the temporary profile, cache and control socket. After inspecting the results,
remove the temporary output directories you passed to `start` or `--out`.

After a forced kill, the app's guardian can reclaim the stand and browser profile.
App logs or a component's Chrome and scratch directory can survive. Stop only
processes you started by their recorded PIDs. Once they exit, remove only known
directories from your run. Leave the app's reusable Babel snapshot in place
unless [clearing that cache](app/README.md).
