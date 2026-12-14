### packages/nsh/harness/Harness.tsx

```tsx
import { CommandOutputFixture } from "./fixtures/command-output";

  ["command-output", CommandOutputFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { CommandOutputFixture } from "./command-output";

  ["command-output", CommandOutputFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/toolRow/CommandOutput.tsx": {
      "module": "src/ui/command-output.tsx",
      "exports": {
        "CommandOutput": "CommandOutput"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```markdown
| Command output | `packages/ui/src/components/chat/message/parts/toolRow/CommandOutput.tsx` | `src/ui/command-output.tsx`: wrapped output with the copy button over its logical end | Syntax highlighting, copy feedback and errors belong to the imported units. The React module has no tests of its own. |
```

### Lifted props

Both props take style results from `packages/ui/src/components/chat/message/parts/toolRow/toolRowStyles.ts`, which is outside the shared module registry.

- `TOOL_COLLAPSED_CUSTOM_STYLE` and `CODE_TAG_PROPS.style` are constants in the unit with React's resolved values: the block is transparent and unpadded, the code text 12px on a 22px line.

### Needs from other units

- `highlighted-code` (W5) supplies the plain and highlighted rendering, wraps the code, and accepts `style` and `codeStyle` overrides that keep the block transparent and unpadded. The RTL fixture exercises the inherited direction of React's `pre` in this tool row.
- `copy-tool-output-button` (W4) supplies the button and clipboard feedback. The fixtures need `testID` on the actionable button and `${testID}-tooltip` on its visible hint. React's button is enabled even for empty output, stops the row's pointer-down and click, and copies on Enter and Space when focused. The tooltip opens on mouse hover or keyboard-visible focus.
