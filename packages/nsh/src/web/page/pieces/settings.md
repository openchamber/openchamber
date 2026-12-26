# Settings

The surface `settings` has four roots: the window (`settings-window.tsx`), the phone's page (`SettingsApp.tsx` with `mobile`, `mobile-app.tsx`) and VS Code (`vs-code-app.tsx`). The window's frame, its shadow and what closes it stay outside the root.

`settings.ts` adds two props that Settings uses:

- `web={{ element }}` names the HTML tag that the engine would use. The page has made its `div` by then, so it gives the tag's role instead, unless the app gave a role.
- `browserScrollbar` shows the browser's own scrollbar where there is a mouse, and the page's thin one never. The browser takes its width from the content, so the app must not keep room for it.

`loop pair tools/nsh-lab/loop/scenarios/page-settings-walk.mjs` opens every section on the desktop and on the phone beside React, and prints what the page could not draw.
