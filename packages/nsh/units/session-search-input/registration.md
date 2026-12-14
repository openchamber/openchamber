# session-search-input registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SessionSearchInputFixture } from "./fixtures/session-search-input";
  ["session-search-input", SessionSearchInputFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SessionSearchInputFixture } from "./session-search-input";
  ["session-search-input", SessionSearchInputFixture],
```

### packages/nsh/ui-units.json

```json
    "components/session/SessionSearchInput.tsx": {
      "module": "src/ui/session-search-input.tsx",
      "exports": {
        "SessionSearchInput": "SessionSearchInput"
      }
    },
```

### packages/nsh/theme/derived.json

The field's own fill: transparent in light, and in dark `.dark .oc-raised.oc-field`'s background image, the surface washed halfway to transparent. Run `node theme/codegen.mjs` after adding it.

```json
    "session-search-field-bg": {
      "light": "transparent",
      "dark": "color-mix(in srgb, var(--surface-background) 50%, transparent)"
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Session search input | `session/SessionSearchInput.tsx` | `src/ui/session-search-input.tsx`: debounced trimmed search, immediate Return and clear actions, conditional Escape handling, quiet chrome, mobile layout | The shared native input does not expose a focus handle, composition events or submit behavior. |
```

## Lifted props

None.

## Needs from other units

- `input` (`src/ui/input/input.tsx`): a way to focus the input from outside (a `ref` with `focus()`, as React's `inputRef`), so a press on the field's padding and the clear button put the caret in the input as React does.
- `input`: composition start/end events so starting composition cancels the timer and a committed composition schedules search without another keystroke. Escape uses the native keymap's input priority, but the unit cannot guard a key the host delivers during composition.
- `input`: `submitBehavior="submit"` and `returnKeyType="search"` so Return keeps focus and the software keyboard labels it Search. React ignores repeated Enter and lets inactive Enter propagate; the current native input handles Return itself.
- `input`: the control's `testID` currently lands on its wrapper. The native input is a textbox; the headless accessibility tree omits its role.
- `mobile-sheet-list`: export `PICKER_SEARCH_INPUT_CLASS` as React's module does; the mobile variant here writes its classes inline (`h-7`, no padding, 12.5 px text).

## Interaction expectations

- The textbox takes its name from `label`, falling back to the placeholder. The clear button takes its name from `clearLabel`. Both remain enabled while inactive. Edits still change the local draft; search, close and clear callbacks stay idle.
- Tab moves from the textbox to the clear button when present. Enter and Space activate the focused button. Return in the textbox commits once; Escape clears a draft before it can request close and reaches the parent when there is no action.
- Quiet chrome returns on input focus or a nonempty draft. Hover paints the unfocused field or clear button. React's padding press and clear activation both put the caret in the input; the focus handle above is needed to match those transitions.
- The narrow and RTL fixtures use long submitted text and the real catalog keys. The same fixture can render another language with the `locale` host parameter in NSH and the `locale` query parameter in React.
