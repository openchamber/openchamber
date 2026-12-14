# projectMeta

Import `src/ported/lib/projectMeta.ts` for the preset list, icon map, legacy color tokens, and native `ProjectIconImage`. The catalogue and color helpers come from the original module, so colors and presets saved by React still resolve to the same values.

The native image loader keeps the version, theme and tint query, uses authenticated `runtimeFetch`, and hands the returned image bytes to `Image` as a data URL. It scopes cached responses to the active runtime and image query and ignores responses for a replaced request. Missing images, failed fetches and decode failures render the supplied fallback. A descriptive `alt` becomes the native accessibility label; an empty label keeps the icon decorative. Browser dragging has no native counterpart. `onError` receives the native image error.

Consumers with a lifted image URL should call `useHook(() => useProjectIconImageSource(project, options))`. This applies to `mobile-project-icon` and the other project icon consumers: `mobile-project-edit-surface`, `scheduled-tasks-dialog`, `session-timeline-row-body`, `sortable-items`, `session-project-icon`, `draft-project-label`, `project-settings-header`, and `projects-sidebar`. The original module has no colocated tests.

## `packages/nsh/shared-modules.json` (`known`)

```json
    "lib/projectMeta.ts": "The native project metadata port reuses only the preset catalogue and color helpers. The browser image component is never called.",
    "lib/runtime-fetch.ts": "Native project images use the same authenticated request path as the web RuntimeAPIs hosted by NSH.",
    "lib/relay/inline-document.ts": "Native project images use the environment-independent blob to data URL encoder.",
```
