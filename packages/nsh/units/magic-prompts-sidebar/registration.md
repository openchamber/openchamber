# Magic prompts sidebar registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MagicPromptsSidebarFixture } from "./fixtures/magic-prompts-sidebar";
  ["magic-prompts-sidebar", MagicPromptsSidebarFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MagicPromptsSidebarFixture } from "./magic-prompts-sidebar";
  ["magic-prompts-sidebar", MagicPromptsSidebarFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/magic-prompts/MagicPromptsSidebar.tsx": {
      "module": "src/ui/magic-prompts-sidebar.tsx",
      "exports": {
        "MagicPromptsSidebar": "MagicPromptsSidebar"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Magic prompts sidebar | `sections/magic-prompts/MagicPromptsSidebar.tsx` | `src/ui/magic-prompts-sidebar.tsx`: translated prompt groups, selection, and scrolling | Native presses replace HTML `type="button"`. The settings host supplies store state and actions. The sibling editor's tests cover persistence and do not exercise this sidebar. |
```

## Lifted props

| Prop | React source | Default |
|---|---|---|
| `selectedPromptId` | `@/stores/useMagicPromptsStore` selection | Starts on `git.commit.generate` and follows local presses when uncontrolled. An explicit empty or unmatched id selects no row. |
| `setSelectedPromptId` | `@/stores/useMagicPromptsStore` action | Optional in uncontrolled mode. When supplied, receives the prompt id before `onItemSelect`, including when the same item is activated again. |
| `projectSelectorProps` | Inputs to the separate `SettingsProjectSelector` port for the routing and store results it owns | The selector takes its own defaults. The sidebar keeps the React `className="mt-3"` and forwards the selector's other inputs unchanged. |

When composing the native editor and sidebar together, pass the editor's selection and setter to the sidebar. `onItemSelect` is the notification that follows the selection update, such as dismissing the sidebar on mobile.

## Needs from other units

- `settings-project-selector` supplies `SettingsProjectSelector` and owns the desktop select, mobile sheet, and hidden states. This unit's standalone fixture uses an empty project store on the React side and the native selector's defaults. Capture the populated desktop and mobile selector in its owning unit and supply its inputs when composing the Settings screen.
- `settings-section` supplies `SETTINGS_SECTION_TITLE_CLASS` with the heading's native typography.
- `scrollable-overlay` supplies the existing vertical viewport and overlay gutter.

## Fixture and control contracts

- The wide, narrow and RTL frames use the Ukrainian catalog. The narrow frame wraps the description, clips long labels, and constrains the list vertically. All frames use the same selection, as instances of the React sidebar share one store. The unmatched entry state is available with `?state=magic-prompts-sidebar-unmatched` in the React fixture and with `state=magic-prompts-sidebar-unmatched` in the native harness params.
- Each prompt is an enabled button named by its full translated label. Tab and Shift+Tab move focus in document order without selecting. Enter and Space activate the focused button once; pointer presses activate the clicked button. Keyboard-visible focus overlays the hover fill. A selected row keeps its base fill on hover, and an unselected row uses the hover fill. The React sidebar adds no pressed tint, disabled prompt, loading or error branch.
- There is no `MagicPromptsSidebar*.test.tsx` in React. `MagicPromptsPage.test.tsx` mounts the prompt editor on its own; none of its seven tests mounts the sidebar.
