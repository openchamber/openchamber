## contributor-destination-dialog: closed light

Comparer output (exit 1):

```
text "Close": missing in NSH (reference at 807.5,286.5, 40.609375×22)
1 hints; matched 17 of 17 controls and 11 of 12 texts
```

| State and theme | Comparer hint or output line | React → NSH measurement | Class and reason | Evidence or crop |
|---|---|---|---|---|
| closed light | text "Close": missing in NSH (reference at 807.5,286.5, 40.609375×22) | [807.5, 286.5, 40.61, 22] → none | fixed, needs recapture: React's dialog close label is an sr-only span that the unit dump measured as visible text on the popup; the reference fixture now moves it to aria-label and hides the span (c01325ea40). This capture predates the fix. | reference/react/fixtures, commit c01325ea40 |

## contributor-destination-dialog: closed dark

Comparer output (exit 1):

```
text "Close": missing in NSH (reference at 807.5,286.5, 40.609375×22)
1 hints; matched 17 of 17 controls and 11 of 12 texts
```

| State and theme | Comparer hint or output line | React → NSH measurement | Class and reason | Evidence or crop |
|---|---|---|---|---|
| closed dark | text "Close": missing in NSH (reference at 807.5,286.5, 40.609375×22) | [807.5, 286.5, 40.61, 22] → none | fixed, needs recapture: React's dialog close label is an sr-only span that the unit dump measured as visible text on the popup; the reference fixture now moves it to aria-label and hides the span (c01325ea40). This capture predates the fix. | reference/react/fixtures, commit c01325ea40 |

2 hints are class A or unclassified: the unit is held.

## Notes

Capture: `~/.openchamber-nsh/evidence/capture-stand-b1/b1-gtk/gtk/contributor-destination-dialog/{light,dark}` (B1 staging; the unit's source, fixtures and states are unchanged from it to dbfd0fa889). React PNGs: none exist for this unit in the evidence or the B1 bundles. The dialog is a separate `Modal` window: this capture has no glyph extents inside it and an empty `gtk.png`, so every text row inside it is held ("modal window not captured"); `recapture-request.json` asks for the React state with the corrected fixture and for the GTK state with the modal window captured.

- **Fixed, needs recapture:** `text "Close"` (light, dark), the only hint, c01325ea40.
- **Unclassified:** none.
