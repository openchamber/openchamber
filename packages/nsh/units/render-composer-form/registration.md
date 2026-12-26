# render-composer-form registration

### packages/nsh/harness/Harness.tsx

```ts
import { RenderComposerFormFixture } from "./fixtures/render-composer-form";
  ["render-composer-form", RenderComposerFormFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { RenderComposerFormFixture } from "./render-composer-form";
  ["render-composer-form", RenderComposerFormFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/composer/input/renderComposerForm.tsx": {
      "module": "src/ui/render-composer-form.tsx",
      "exports": {
        "renderComposerForm": "renderComposerForm"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "attachment-2",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_attachment_2 from "./attachment-2.svg";
  "attachment-2": icon_attachment_2,
```

### packages/nsh/DOCUMENTATION.md

```md
| render-composer-form | `components/chat/composer/input/renderComposerForm.tsx` | `src/ui/render-composer-form.tsx` | Composes the draft heading, target selectors, selection, editor, mobile pill and comment composer, docks and side chat. The owner provides platform, session, attachment and catalog state. Native focus, file drops and submit events replace the browser form hooks. |
```

## Lifted props

- `editor`, `autocomplete`, `historySearch`, `largeTextPasteOffer`, `footer` and `pill`: the native editor and control owner results. Missing autocomplete, history or paste data draws a closed overlay. `editorAutoCorrect` is the runtime policy; its default enables correction on phones and Windows. A send key reaches the owner as Enter through the editor's `onKeyDown` (the native editor turns its submit into that key), as React's key handler sends; the browser form's own submit has no NSH source and is not ported.
- `draftTargets`, `draftPresentation`, `presetChips`, `parallel`, `mobileComment`, `mobileDictation`, `mobileModelControls`, `activeEditorFile`, `selectionBar`, `permissionDock`, `formDock` and `btwPanel`: their runtime owners' inputs. Missing data leaves the optional panel closed and gives the docks their empty defaults. The owner sets `unavailableDraftMachine` for a selected target that cannot accept a send.
- `isDragging`, `isInternalDrag`, `onFileDragEnter`, `onFileDragLeave`, `onReading`, `onFiles`, `dropZoneRef`, `claimAttachmentSlot` and `invalidateLargePasteGesture`: native drag and attachment owner hooks. The form owns the drop overlay and the Attach Files button; the host owns file admission and cancellation of insertion.
- `desktopDictating`, `mobileDictationVisible`, `dictationContentHeight`, `dictationHeightLimit`, `columnPadding`, `columnMaxWidth`, `keyboardOpen` and `inputBarOffset`: owner measurement, viewport and overlay results. Width defaults to the normal chat column. Missing dictation size leaves the editor at its usual height.
- `mobileShell` and `mobileHolders`: the phone composer shell (`createMobileComposerShell`, React `useMobileComposerShell`) and the holders whose panels the owner draws (controls panel, attach menu, draft and reference pickers, and `promptHistorySearchOpen` when it also covers a pending history focus). On phones the form registers those with `mobileShell.hold` together with its own history search, file drag and paste choice, so any of them keeps the composer expanded; it reports editor focus to the shell, reads `expanded` (unless `mobileComposerExpanded` is passed) and `dictationActive` from it, and hands it to the pill, which expands through it when `onExpandMobile` is absent. Dictation reaches the shell through the owner's `mobileDictation.onActiveChange` / `onSendStart`, as React's `useComposerMobileActions` wires them to `onDictationActiveChange` / `holdDictationSend`; the form does not wrap them, since only the owner knows when a dictated send lands.
- `onExpandMobile`: absent, the pill expands through `mobileShell`, as React wires `onExpand={mobileShell.expand}`.
- `hasOpenDropdown` and `isEditorComposing` are the native popup and input results. Escape from a focused side-chat footer exits only when both are false.

## Needs from other units

- The native composer editor and child units supply their own controls and focus. The pill forwards the Expand action; the drop hint has a named Attach Files button accessible by keyboard. Message selection hides the main editor and keeps an active recording mounted. The permission and form docks are hidden during draft, side-chat, and history-search states, with permission taking precedence.
- Nested pointer presses reach the form: React claims the attachment slot from `onPointerDownCapture`; the form does it from `onTouchStartCapture`, which NSH fires on the way in for mouse, pen and touch, so a press on a nested chip or button still claims the slot. Keyboard focus claims it through `onFocusIn`, and a file drag through the surface's `onFileDragEnter` (React captures drag enter on the whole form; NSH accepts a file drag only on a destination, and the surface, a `FileDropZone`, is the form's one destination; no view inside it may hear a file drag, or it takes the drop).
- Still open, and why:
  - Context menus inside the form do not reach it. React invalidates the large-paste gesture from `onContextMenuCapture`; NSH 0.9 delivers `onContextMenu` only to the nearest listener and has no capture phase for it, and a text input shows its own menu without reporting one. The form's `onContextMenu` covers presses outside nested listeners only. Closing this needs an NSH capture hook for context menus or the native editor reporting its own menu.
  - `ComposerEditor` does not port `boundGapPx`, `boundSelector`, `preserveDeferredEnterShift` or `scriptAwareWords` (CodeMirror-only), so the form passes them no longer.
- `FocusRelease`: NSH sends no `onFocusOut` when a focused view is removed (comment mode and message selection take the editor away), so the editor's wrapper reports the blur when it unmounts.
  - The complete mobile and desktop dictation overlay layout. React positions the overlay by the DOM markers `data-dictation-host` and `data-dictation-chain`; NSH has no such lookup, so `ComposerDictation` (branch `screens/write/composer-dictation`) and `ComposerFooter` (desktop dictation) must take the host size from the owner. The form passes `dictationContentHeight`, `dictationHeightLimit` and `dictationHeightHostRef`; the overlay's own layout belongs to those units, neither of which is in this tree.
  - Fixtures for provider-supplied parallel launch, model panels, autocomplete and blocking dock requests. Each needs its child unit's NSH props (`ParallelComposerStrip`, `ModelControls`, `ComposerAutocompletePopups`, `PermissionDock`, `FormDock`), and none of those units is in this tree, so a fixture written here would guess their shapes. The checked fixtures mount the original React render function and its controls; they have not run against the native runtime.
