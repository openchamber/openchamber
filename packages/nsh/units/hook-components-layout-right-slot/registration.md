# Work status right slot

`src/ported/components/layout/rightSlot.ts` exports the React store and setters with a native render slot in place of `HTMLElement`. The host-owning `context-panel` and `vs-code-layout` units create one `createWorkStatusHost()` and render `host.content()?.()` reactively at the work status position. Use `registerWorkStatusHost(host)` for lifetime-scoped registration. The returned cleanup clears only that host.

- `chat-container` (via placement), registers its status renderer with the active host's `mount`. Clean it up when the host, active column, or layout mode changes. An old renderer's disposer cannot erase a newer renderer. `work-status-panel` reports `setWorkStatusColumn`.
- `main-layout` and `vs-code-layout` update `setChatCovered`; `context-surface-panes` and a port of `openGuestFrameSurface` read the same state. The two column flags still update together and identical writes do not publish.
- No React test is adjacent to the store. Native tests cover slot replacement and stale cleanup, and assert the exact state notifications.
