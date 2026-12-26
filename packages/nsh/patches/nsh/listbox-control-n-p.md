# Move through an open list with Control+N and Control+P

React's select lists (`select.tsx`, `handleDropdownNavigationKey`) take
Control+N as Down and Control+P as Up. The engine binds an open list's keys
itself, so the app could not add them. They now move the highlight as the
arrows do, in Select and Combobox.

The Select drawn on page DOM (`src/web/page/components/select.ts`) has its own
key handler and takes the same two keys there.

React's select also stops at its first and last option, with the arrows too,
where the engine went round. A list without a search field now stops.
