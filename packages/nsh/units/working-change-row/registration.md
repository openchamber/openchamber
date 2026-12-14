# working-change-row registration

## packages/nsh/harness/Harness.tsx

```tsx
import { WorkingChangeRowFixture } from "./fixtures/working-change-row";
  ["working-change-row", WorkingChangeRowFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { WorkingChangeRowFixture } from "./working-change-row";
  ["working-change-row", WorkingChangeRowFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/git/WorkingChangeRow.tsx": {
      "module": "src/ui/working-change-row.tsx",
      "exports": {
        "StageActionButton": "StageActionButton",
        "WorkingChangeRow": "WorkingChangeRow"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-go-back",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_go_back from "./arrow-go-back.svg";
  "arrow-go-back": icon_arrow_go_back,
```

## packages/nsh/DOCUMENTATION.md

```md
| Working change row | `views/git/WorkingChangeRow.tsx` | `src/ui/working-change-row.tsx`: near-viewport placeholder, focus handoff, stage and revert actions | The parent supplies viewport proximity and section registration using native view refs. The parent's scroll-to-row logic owns React's scroll margin. |
```

## Lifted props

`observeRow` replaces the DOM-based `useIntersectionRows` observer with a subscription on a `ViewRef`; when absent, the row uses `initiallyNear`. `registerSectionRef` receives the native row ref rather than a DOM node; a parent that scrolls to it should apply the React row's 36px top inset. All action arguments, navigation callbacks and comment origins are retained.

## Keyboard and accessibility

The placeholder speaks the path as a collapsed button. Tab mounts and focuses the live header, where Enter or Space toggles the row. Pointer activation uses a completed native press and moves focus to the mounted header. Stage, Unstage and Revert use their translated file-specific button names. Their presses do not toggle the diff. Revert is unavailable on staged rows and disabled with a spinner while reverting. Action tooltip and focus interactions are in `interactions.json`.

## Needs from other units

`multi-file-diff-entry` supplies the React entry props and uses `ViewRef` for `headerRef`. It must expose the native header through `headerTestID`, report retention changes to `retentionRef`, and keep entry action slots independent of the header's activation. The viewer navigation props use the shared find contract; wire them to the native viewer handle when that port is available.

## Observer in the fixtures

Both fixtures give every row a real subscription in `observeRow`'s shape (React: `useIntersectionRows`' `(element, onNear) => cleanup`): it reports the row's initial proximity once, keeps the row's `onNear`, and the "nearby" control reports later changes for `working-far` through that kept listener, so the row is never re-subscribed or re-mounted to move. The NSH fixture probes `observe:<row>` and `unobserve:<row>`; the behavior test holds one subscription across repeated reports. What stays for integration: a scroll-driven observer and live diff and find wiring in the owner (`unified-working-changes-body`).
