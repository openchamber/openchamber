# Unified Git panel hook registration

Native module: `packages/nsh/src/ported/components/views/git/useUnifiedGitPanel.ts`.

- `git-view` hosts this hook under `useHook`. Scope selection, expanded working files, selected entries, and single-use focus requests use the admitted UI store and the same caller arguments.
- Wire `setRootRef` to the native root ref and `onLayout` to the root layout event. The ref supplies an initial measurement when needed; a later layout event supersedes it. The hook picks wide layout at 720 points, except on mobile.
- `zoneLayout` supplies the current zone axis, committed target size, and whether the native zone is animating. A horizontal animation pins the inner width at target size minus the last settled inset; `pinnedWidth` should be applied as both `width` and `minWidth` during that motion. Ignore frame-by-frame width samples while animating. At settle the host drops the pin and the next layout event confirms the resting width. A vertical animation does not pick a new width.
- The port does not traverse the DOM or observe attributes. The zone host owns the inputs the DOM observers used to read. Without a zone layout the hook responds directly to the measured root width.

The tests port both React checks: the horizontal target controls wide mode before the intermediate layout settles, and a height animation does not switch it; manual scopes persist across mounts while temporary scope changes and pending file jumps leave the preference alone. They also check staged focus and the mobile narrow override.
