# nsh-core: a tooltip on an element with many children no longer panics

Patch: `overlay-adopted-tooltip-detach.patch`.

## Why

A `tooltip` whose element is a hint overlay itself (a `TooltipContent`) takes the place of the overlay the core made for it. `sync_overlays` does this inside a commit round, after the round compacted the deferred detaches. With more than 32 children, the element's child list is compacted later (`DETACH_DEFER_MIN`), so it still named the released overlay while the same round built its text. The core panicked with `invalid key`, and on the web the page stopped answering.

In the app this was a chat's Shell row: its command is a `Text` with a tooltip and one span for each differently coloured piece. A command of 31 pieces was enough, live and from history.

## PR text

**Compact the children of an element whose tooltip was adopted**

`adopt_hint_tooltips` releases the core's own overlay after `flush_detached_all` ran for the round. It now compacts again after each release, before anything reads the tree.

## Tests

`packages/nsh/tests/chat/shell-row-long-command.test.tsx` opens such a row on the native test host and panics without the patch. `tools/nsh-lab/loop/scenarios/shell-long-command.mjs` does the same in Chrome, live and from history.
