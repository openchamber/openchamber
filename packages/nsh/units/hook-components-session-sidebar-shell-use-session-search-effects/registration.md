# Session search effects

`src/ported/components/session/sidebar/shell/useSessionSearchEffects.ts` replaces
the browser's search-request event with `subscribeSearchRequest`. The shortcut
owner supplies that subscription; it keeps the app's shortcut routing and
visibility decisions. The sidebar passes the native `InputRef` and a getter
for the current query. The handler uses the query's UTF-16 length to select the
whole value. Hiding or unmounting the sidebar removes its subscription.

Import the hook under `useHook` from `session-sidebar`. The tests port the React
cases for focusing and selecting the existing query, skipping a hidden sidebar,
and releasing the listener when visibility changes or the sidebar unmounts.
