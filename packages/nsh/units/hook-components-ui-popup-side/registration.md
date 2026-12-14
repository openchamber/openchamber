# Popup side on open

The port reuses the native `choosePopupSide` algorithm. `usePopupSideOnOpen` reads the trigger, optional main content, and viewport bounds from a stable ref supplied by the caller. Populate the ref from NSH layout measurements in the same surface coordinate system before opening the popup. It is read at the same open transition as React, without following layout changes while the popup is open.

Use this port for `DraftMachinePicker`, `DraftBranchPicker`, `DraftTargetSelectors`, and `ModelControls`. The shared class still reverses the command layout. When the search input is at the bottom, move its separator to the top on the native input wrapper; the React descendant selector has no native counterpart.

`tests/ported/components/ui/popup-side.test.ts` covers the original four side-selection cases.
