## packages/nsh/harness/Harness.tsx

```tsx
import { OpenSubtaskButtonFixture } from "./fixtures/open-subtask-button";
  ["open-subtask-button", OpenSubtaskButtonFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { OpenSubtaskButtonFixture } from "./open-subtask-button";
  ["open-subtask-button", OpenSubtaskButtonFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/toolRow/OpenSubtaskButton.tsx": {
      "module": "src/ui/open-subtask-button.tsx",
      "exports": {
        "OpenSubtaskButton": "OpenSubtaskButton"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Open subtask button | `packages/ui/src/components/chat/message/parts/toolRow/OpenSubtaskButton.tsx` | `src/ui/open-subtask-button.tsx`: opens the child session on press, Return or Space, and shows its translated label on mouse hover or keyboard focus | The caller supplies the session opener and formatted agent label from `useOpenSubtask.ts`. Native press routing replaces DOM pointer and click propagation. |
```

## Lifted props

- `agentLabel` is the result of `subtaskAgentLabel(agent)` from `components/chat/message/parts/toolRow/useOpenSubtask.ts`. If omitted, the button uses that helper's default label, `Subagent`. An explicit empty string stays empty.
- `openSubtask` is the action returned by `useOpenSubtask()` from the same module. It receives the child session ID, formatted agent label and `isMobile`. Omitting it leaves the control focusable and labelled; it opens nothing, as in React without an effective directory.
- `touchTarget` can supply the touch sizing decision from `lib/device.ts` and `styles/mobile.css`. The native default gives mobile windows up to 1024 points a 36-point lane and extends the hit area vertically without changing the 16-point height.

## Verification notes

This React module has no adjacent tests. The behavior test covers the translated Explore label and exact child-session dispatch from `engine/native/tools/toolRows.parity.test.tsx` at the native callback boundary. The React fixture checks that the real hook calls the panel, mobile or pinned action with `/repo`. The touch sizing case preserves the row icon target from `styles/mobileRowIconTargets.test.ts`.

The button has no disabled, loading, error or selection branch. Without a directory it still takes focus and presses while leaving the session where it is. The tooltip states are reached by hovering or pressing Tab in `interactions.json`.
