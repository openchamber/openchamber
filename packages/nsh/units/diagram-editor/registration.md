## `packages/nsh/harness/Harness.tsx`

```tsx
import { DiagramEditorFixture } from "./fixtures/diagram-editor";
  ["diagram-editor", DiagramEditorFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { DiagramEditorFixture } from "./diagram-editor";
  ["diagram-editor", DiagramEditorFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/diagram/DiagramEditor.tsx": {
      "module": "src/ui/diagram-editor.tsx",
      "exports": {
        "DiagramEditor": "DiagramEditor"
      },
      "hand": true
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Diagram editor | `packages/ui/src/components/diagram/DiagramEditor.tsx` | `src/ui/diagram-editor.tsx`: diagrams.net in a WebView, with autosave, XML ref, appearance changes and the blank template picker | The editor's controls and error messages live in the remote page. The unit harness cannot inspect or drive them headlessly. On macOS, keyboard shortcuts need a click into the WebView. The editor requires the host to confirm enterprise mode is off; as in React, the file viewer must show XML when editing is blocked. |
```

## Lifted props

- `enterpriseMode?: boolean` is the policy the React Files view reads before allowing diagrams.net (`components/views/files/view/useFileKinds.tsx`). The native host must pass the effective policy. Until it explicitly passes `false`, the editor does not create a WebView or send XML.

## Verification

- `packages/nsh/nsh.json` grants WebView navigation to `embed.diagrams.net`, which WebKitGTK also checks on the editor's iframe. The local wrapper grants that frame clipboard access and forwards XML only to `https://embed.diagrams.net`. The HTML never contains file data. The title `Diagrams.net` is the third-party product name from the React iframe.
- The same remote editor draws the toolbar, canvas, loading spinner, template chooser and XML errors in both fixtures. The layout dump requires each frame and editor but cannot see inside the cross-origin page. Fixture controls exercise a file switch, the XML ref, and policy revocation. The blocked fixture uses React's actual enterprise store gate; the unknown state waits for confirmation to pair with the native fail-closed contract. Native keyboard focus and clipboard behavior need a live WebView.
- Disposed sessions discard late focus and template callbacks and do not consume the next session's template opportunity.
- The mount timer focuses the native view and requests focus for the frame inside it. On macOS NSH's `focus()` focuses the AppKit wrapper, so the web page does not receive keys until the user clicks into it. The unit does not request permission to synthesize a click.
- NSH's browser target sandboxes inline WebView HTML with an opaque origin. The bridge rejects any child frame without the exact diagrams.net origin. The native WebView is the target for this port.
- The React component has no adjacent tests. `readOnly` selects React's simple toolbar and leaves its autosave behavior unchanged.
