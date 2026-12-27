## `packages/nsh/harness/Harness.tsx`

```tsx
import { CommandAutocompleteFixture } from "./fixtures/command-autocomplete";
  ["command-autocomplete", CommandAutocompleteFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { CommandAutocompleteFixture } from "./command-autocomplete";
  ["command-autocomplete", CommandAutocompleteFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/CommandAutocomplete.tsx": {
      "module": "src/ui/command-autocomplete.tsx",
      "exports": {
        "CommandAutocomplete": "CommandAutocomplete"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Command autocomplete | `packages/ui/src/components/chat/CommandAutocomplete.tsx` | `src/ui/command-autocomplete.tsx`: slash-command results, scopes, caret placement, and imperative keyboard navigation | The host supplies directory-scoped commands and viewport clearance. Native overlay placement keeps the popup in the window, and native presses cancel on drag. Browser-only CSS style expressions and the backdrop's saturation have no native equivalent. |
```

## Lifted props

| Prop | Source | When omitted |
|---|---|---|
| `currentSessionId` | `components/chat/chatColumnSession.ts` | Reads the main selection from the shared session UI store. |
| `commandsWithMetadata` | `stores/useCommandsStore.ts`, `hooks/useEffectiveDirectory.ts`, `hooks/useComposerConfigDirectory.ts` | No custom OpenCode commands. The host supplies the chosen directory's snapshot, or an empty list while a worktree target is pending. |
| `refreshCommands` | The same store and directory hooks | No refresh. Set the callback for the resolved target and leave it absent for a pending target. |
| `guestCommands` | `hooks/useGuestSurfaces.ts` | No extension commands. The host supplies entries in scope; reserved and duplicate names are excluded. |
| `isVSCodeRuntime` | `lib/desktop.ts` | Native behavior. |
| `mobileMaxHeight` | `components/chat/useMobileAutocompleteMaxHeight.ts` | A 256 pt cap. Explicit caret placement's `style.maxHeight` takes precedence. |
| `rankedCommands` | `components/chat/commandAutocompleteItems.ts` | Builds the native catalog and ranks it with the admitted fuzzy search primitives. A host with authoritative, already ranked results can supply them for `searchQuery`. |

The shared session UI store supplies draft state, and the shared UI store supplies mobile and Goal Mode settings. The command rows keep focus on the owning input. The owner binds autocomplete keys through `keymap.bind` while the input has focus and routes them to `ref.current.handleKeyDown`.

## Needs from other units

The list sets `preventOverscroll`, as React's does: on the web the wheel at its ends moves nothing around it. On native desktop the form behind still scrolls. The list does not bounce.

## Fixture states

The gallery loads desktop defaults. The React fixture's `?state=<id>` and the NSH fixture's `host.params.state` select an individual state. Mobile, Goal Mode off, scoped `/goal`, draft, and the Arabic translation use individual frames because the React settings, command catalog, draft and locale are global.
