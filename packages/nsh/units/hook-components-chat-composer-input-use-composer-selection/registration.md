# hook: components/chat/composer/input/useComposerSelection

Port: `src/ported/components/chat/composer/input/useComposerSelection.ts`. The export keeps its name, its `Dependencies` and its result. Everything but the btw shortcut column check is packages/ui's code: the hook runs under `useHook` with the hooks layer, and its stores and hooks are packages/ui's, imported through `@/`.

## Replaced

| packages/ui | NSH |
|---|---|
| relative imports | `@/components/chat/...` for packages/ui modules; `./useComposerEditorState` (type only) from the other composer writer's port |
| `isBtwKey(event)`: the key's DOM target `closest('[data-chat-column="pinned"]')`; a pinned column's composer takes only keys from inside its column (`contains(composerFormRef.current)`), the main composer only keys from outside every pinned column | `isBtwKey()`: NSH delivers keys to its views, not to a DOM target, so no key names a column. The port gives React's answer for a key without a target: the main composer takes it, a pinned column's composer does not. `editorState.composerFormRef` stays in `Dependencies` and is not read |

## Not ported, and what a user sees

- In a pinned chat column with a btw panel open, the btw shortcuts (open model selector, cycle thinking variant, cycle favorite model) do nothing; in the main composer they work. Closing it needs the key's column: NSH's keymap tells which view has the focus only through `focusedField()` (`src/host/focus.ts`), which names no column.
- The btw shortcuts register in packages/ui's `shortcutRegistry` through `useKeybinds`, which a window `keydown` dispatcher drives in React. NSH fires no `keydown` on `window` (*Window seam*), and nothing in this stack drives that registry from `keymap` yet, so until a dispatcher does, none of these shortcuts fire in NSH.
- Imports not yet admitted by `shared-modules.json` (`tools/shared-ts/check-imports.ts` rejects them until the sweep proves them): `stores/useAgentsStore`, `stores/contextStore`, `sync/selection-store`, `sync/sync-context`, `components/chat/pinnedComposerSelection`, `stores/useRoutingStore`, `lib/spaces/space-model-offer`, `lib/spaces/useComposerFollowsSpace`, `hooks/useKeybind`.

## Tests

None ported: packages/ui has no test of this hook. A hosted test would need the config, selection, routing, context and sync stores filled and the sync bridge provided; it belongs to the ported `ChatInput` screen's tests, where these are real.

## Importers in packages/ui

- `components/chat/ChatInput.tsx`, `components/chat/composer/input/renderComposerForm.tsx`, `useComposerRows.tsx`
- input hooks (type imports of its result): `useComposerSessionLifecycle`, `useComposerQueueActions`, `useComposerSubmission` (ported here), `useComposerEditorActions`, `runComposerActionCommand` (ported by the other composer writer), `useComposerFileDrop`, `useComposerAttachmentCompatibility`, `useComposerLanguage`, `useComposerFileIntake`, `useComposerExternalSubmits`, `useComposerSending`, `useComposerMentionAttachments`

## Lifted for check-imports

These packages/ui reads reach the sync layer's per-event modules (`tools/shared-ts/check-imports.ts`), so the hook takes them from its host instead of importing them; the types stay `import type`. The NSH app passes native counterparts, a test may pass packages/ui's own functions.

- `live.sessionAgent(sessionId, directory)` stands for `useSessionSelector(..., session => session.agent)` (`sync/sync-context.tsx`).
- `pinnedComposerSelection` stands for `usePinnedComposerSelection(...)` (`components/chat/pinnedComposerSelection.ts`); used only while the column is pinned.
