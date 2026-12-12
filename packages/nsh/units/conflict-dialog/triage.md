## conflict-dialog: closed light

Comparer output (exit 1):

```
text "Close": missing in NSH (reference at 839.5,212, 40.609375×22)
#conflict-dialog-ready-file-0: not in the reference (NSH at 448,311)
text "src/app.ts": w +305.75 px
text "src/settings.ts": w +269.63 px
text "HEAD information:": w +298.36 px
text "97ac1ee Update repository settings Auth…": w +132.36 px
6 hints; matched 15 of 15 controls and 12 of 13 texts
```

| State and theme | Comparer hint or output line | React → NSH measurement | Class and reason | Evidence or crop |
|---|---|---|---|---|
| closed light | text "Close": missing in NSH (reference at 839.5,212, 40.609375×22) | [839.5, 212, 40.61, 22] → none | fixed, needs recapture: React's dialog close label is an sr-only span that the unit dump measured as visible text on the popup; the reference fixture now moves it to aria-label and hides the span (9248a87005). This capture predates the fix. | reference/react/fixtures, commit 9248a87005 |
| closed light | #conflict-dialog-ready-file-0: not in the reference (NSH at 448,311) | none → [448, 311, 378, 17] | held: unavailable. The host still holds a second files list (views 98 → 100 → 108) from the first render with the fixture's conflictFiles ["src/initial.ts"]; it has no layout (view 108 is in unavailable.json, "layout returned null") and the dump's id: selector returned the live row's box for it. Not measurable. | b1-gtk/gtk/conflict-dialog/{light,dark}/unavailable.json; dump.log GTK warning "Can't set new parent NshView" |
| closed light | text "src/app.ts": w +305.75 px | [448, 311.5, 72.25, 14] → [448, 311, 378, 17] | held: modal window not captured. The dialog is a separate Modal window: the GTK capture has no glyph extent (textBounds, textLines) for any text inside it and its gtk.png is an empty window (5.9 KB, light and dark), so the comparer measured this NSH text by its view box. Font metrics, box convention and rounding cannot be separated until the modal window is captured (recapture-request.json). | gtk.{light,dark}.layout.json (no textBounds in the dialog); b1-gtk/gtk/conflict-dialog/*/gtk.png |
| closed light | text "src/settings.ts": w +269.63 px | [448, 332.5, 108.38, 14] → [448, 332, 378, 17] | held: modal window not captured. The dialog is a separate Modal window: the GTK capture has no glyph extent (textBounds, textLines) for any text inside it and its gtk.png is an empty window (5.9 KB, light and dark), so the comparer measured this NSH text by its view box. Font metrics, box convention and rounding cannot be separated until the modal window is captured (recapture-request.json). | gtk.{light,dark}.layout.json (no textBounds in the dialog); b1-gtk/gtk/conflict-dialog/*/gtk.png |
| closed light | text "HEAD information:": w +298.36 px | [436, 376.5, 109.64, 17] → [436, 377, 408, 18] | held: modal window not captured. The dialog is a separate Modal window: the GTK capture has no glyph extent (textBounds, textLines) for any text inside it and its gtk.png is an empty window (5.9 KB, light and dark), so the comparer measured this NSH text by its view box. Font metrics, box convention and rounding cannot be separated until the modal window is captured (recapture-request.json). | gtk.{light,dark}.layout.json (no textBounds in the dialog); b1-gtk/gtk/conflict-dialog/*/gtk.png |
| closed light | text "97ac1ee Update repository settings Auth…": w +132.36 px | [448, 411.5, 245.64, 31] → [448, 411, 378, 34] | held: modal window not captured. The dialog is a separate Modal window: the GTK capture has no glyph extent (textBounds, textLines) for any text inside it and its gtk.png is an empty window (5.9 KB, light and dark), so the comparer measured this NSH text by its view box. Font metrics, box convention and rounding cannot be separated until the modal window is captured (recapture-request.json). | gtk.{light,dark}.layout.json (no textBounds in the dialog); b1-gtk/gtk/conflict-dialog/*/gtk.png |

## conflict-dialog: closed dark

Comparer output (exit 1):

```
text "Close": missing in NSH (reference at 839.5,212, 40.609375×22)
#conflict-dialog-ready-file-0: not in the reference (NSH at 448,311)
text "src/app.ts": w +305.75 px
text "src/settings.ts": w +269.63 px
text "HEAD information:": w +298.36 px
text "97ac1ee Update repository settings Auth…": w +132.36 px
6 hints; matched 15 of 15 controls and 12 of 13 texts
```

| State and theme | Comparer hint or output line | React → NSH measurement | Class and reason | Evidence or crop |
|---|---|---|---|---|
| closed dark | text "Close": missing in NSH (reference at 839.5,212, 40.609375×22) | [839.5, 212, 40.61, 22] → none | fixed, needs recapture: React's dialog close label is an sr-only span that the unit dump measured as visible text on the popup; the reference fixture now moves it to aria-label and hides the span (9248a87005). This capture predates the fix. | reference/react/fixtures, commit 9248a87005 |
| closed dark | #conflict-dialog-ready-file-0: not in the reference (NSH at 448,311) | none → [448, 311, 378, 17] | held: unavailable. The host still holds a second files list (views 98 → 100 → 108) from the first render with the fixture's conflictFiles ["src/initial.ts"]; it has no layout (view 108 is in unavailable.json, "layout returned null") and the dump's id: selector returned the live row's box for it. Not measurable. | b1-gtk/gtk/conflict-dialog/{light,dark}/unavailable.json; dump.log GTK warning "Can't set new parent NshView" |
| closed dark | text "src/app.ts": w +305.75 px | [448, 311.5, 72.25, 14] → [448, 311, 378, 17] | held: modal window not captured. The dialog is a separate Modal window: the GTK capture has no glyph extent (textBounds, textLines) for any text inside it and its gtk.png is an empty window (5.9 KB, light and dark), so the comparer measured this NSH text by its view box. Font metrics, box convention and rounding cannot be separated until the modal window is captured (recapture-request.json). | gtk.{light,dark}.layout.json (no textBounds in the dialog); b1-gtk/gtk/conflict-dialog/*/gtk.png |
| closed dark | text "src/settings.ts": w +269.63 px | [448, 332.5, 108.38, 14] → [448, 332, 378, 17] | held: modal window not captured. The dialog is a separate Modal window: the GTK capture has no glyph extent (textBounds, textLines) for any text inside it and its gtk.png is an empty window (5.9 KB, light and dark), so the comparer measured this NSH text by its view box. Font metrics, box convention and rounding cannot be separated until the modal window is captured (recapture-request.json). | gtk.{light,dark}.layout.json (no textBounds in the dialog); b1-gtk/gtk/conflict-dialog/*/gtk.png |
| closed dark | text "HEAD information:": w +298.36 px | [436, 376.5, 109.64, 17] → [436, 377, 408, 18] | held: modal window not captured. The dialog is a separate Modal window: the GTK capture has no glyph extent (textBounds, textLines) for any text inside it and its gtk.png is an empty window (5.9 KB, light and dark), so the comparer measured this NSH text by its view box. Font metrics, box convention and rounding cannot be separated until the modal window is captured (recapture-request.json). | gtk.{light,dark}.layout.json (no textBounds in the dialog); b1-gtk/gtk/conflict-dialog/*/gtk.png |
| closed dark | text "97ac1ee Update repository settings Auth…": w +132.36 px | [448, 411.5, 245.64, 31] → [448, 411, 378, 34] | held: modal window not captured. The dialog is a separate Modal window: the GTK capture has no glyph extent (textBounds, textLines) for any text inside it and its gtk.png is an empty window (5.9 KB, light and dark), so the comparer measured this NSH text by its view box. Font metrics, box convention and rounding cannot be separated until the modal window is captured (recapture-request.json). | gtk.{light,dark}.layout.json (no textBounds in the dialog); b1-gtk/gtk/conflict-dialog/*/gtk.png |

12 hints are class A or unclassified: the unit is held.

## Notes

Capture: `~/.openchamber-nsh/evidence/capture-stand-b1/b1-gtk/gtk/conflict-dialog/{light,dark}` (B1 staging; the unit's source, fixtures and states are unchanged from it to dbfd0fa889). React PNGs: none exist for this unit in the evidence or the B1 bundles. The dialog is a separate `Modal` window: this capture has no glyph extents inside it and an empty `gtk.png`, so every text row inside it is held ("modal window not captured"); `recapture-request.json` asks for the React state with the corrected fixture and for the GTK state with the modal window captured.

- **Fixed, needs recapture:** `text "Close"` (light, dark), 9248a87005.
- **Held, unavailable:** `#conflict-dialog-ready-file-0` with view 108 "src/initial.ts" in `unavailable.json`.
- **Held, modal window not captured:** the four text width rows.
- **Unclassified:** none.
