# Settings

The surface `settings` has four roots: the window (`settings-window.tsx`), the phone's page (`SettingsApp.tsx` with `mobile`, `mobile-app.tsx`) and VS Code (`vs-code-app.tsx`). The window's frame, its shadow and what closes it stay outside the root.

`settings.ts` adds two props that Settings uses:

- `web={{ element }}` names the HTML tag that the engine would use. The page has made its `div` by then, so it gives the tag's role instead, unless the app gave a role.
- `browserScrollbar` shows the browser's own scrollbar where there is a mouse, and the page's thin one never. The browser takes its width from the content, so the app must not keep room for it.

`loop pair tools/nsh-lab/loop/scenarios/page-settings-walk.mjs` opens every section on the desktop and on the phone beside React, and prints what the page could not draw.

Three more scenarios beside it in `tools/nsh-lab/loop/scenarios`:

- `page-settings-keys.mjs` walks every section with Tab. NSH names fields that React leaves unnamed, and a tab list is one stop with arrow keys where React stops at each tab.
- `page-settings-pointer.mjs` presses every switch, checkbox, radio and select of six sections and reads what each says then. One difference is expected in General: turning off "Sessions and worktrees" makes the server turn off "Schedules" too if nobody ever chose it. NSH shows that with the next save, and React keeps showing it on.
- `page-settings-parts.mjs` plays the model picker, the theme list, a number field, less motion, the screen over a restart of OpenCode and the editor in a skill's new-file dialog.

"Mobile keyboard behavior" is missing in Appearance on purpose: NSH has no viewport `meta` that it could change.
