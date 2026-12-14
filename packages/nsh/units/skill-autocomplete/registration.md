# Skill autocomplete registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SkillAutocompleteFixture, SkillAutocompleteMobileFixture } from "./fixtures/skill-autocomplete";

  ["skill-autocomplete", SkillAutocompleteFixture],
  ["skill-autocomplete-mobile", SkillAutocompleteMobileFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SkillAutocompleteFixture, SkillAutocompleteMobileFixture } from "./skill-autocomplete";

  ["skill-autocomplete", SkillAutocompleteFixture],
  ["skill-autocomplete-mobile", SkillAutocompleteMobileFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/SkillAutocomplete.tsx": {
      "module": "src/ui/skill-autocomplete.tsx",
      "exports": {
        "SkillAutocomplete": "SkillAutocomplete"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Skill autocomplete | `packages/ui/src/components/chat/SkillAutocomplete.tsx` | `src/ui/skill-autocomplete.tsx`: ranked rows, loading and empty states, pointer selection, keyboard navigation and dismissal | The composer supplies directory-scoped results and mobile geometry. Native outside-press handling requires an anchor. The shared scroller lacks `preventOverscroll`, and the popup uses native layout animation. |
```

## Lifted props

- `filteredSkills` is the available list for the composer's resolved config directory, in `searchQuery` order. It replaces the output of `stores/useSkillsStore.ts`, `hooks/useEffectiveDirectory.ts`, `hooks/useComposerConfigDirectory.ts`, and `components/chat/skillAutocompleteItems.ts`. It defaults to an empty list. The composer owns the directory load, policy filtering and ranking. The ranking module uses `localeCompare` and has no shared-module registration.
- `skillsLoading` is the pending-directory or not-yet-loaded result from the same directory hooks and `stores/useSkillsStore.ts`. It defaults to `false` and only shows the loading row when no matches are available.
- `mobileMaxHeight` is the measured space returned by `components/chat/useMobileAutocompleteMaxHeight.ts`. It defaults to the popup's 256-point cap. An explicit `style.maxHeight` takes precedence.

The optional native `anchor` enables an overlay and outside-press dismissal. Use a zero-sized position marker so presses on the composer input count as outside. For explicit below-caret placement, omit `anchor`, pass `style`, and have the composer dismiss the inline popup on a press outside it. The composer forwards keys from its focused input to `ref.current.handleKeyDown`, including Ctrl+N/P normalized to arrow keys.

The mobile fixture is registered separately because React's `isMobile` and both translation catalogs are app-wide. It renders in German to cover translated scope badges. The picker has no separate error row or disabled row in React. A denied skill is filtered out by the store.

Both fixtures cover the directory changing from loading to rows and to an empty list, plus mobile layout above and below the caret. The below-caret test checks the explicit height even when the host reports less room above the caret. `AutocompleteRows.test.tsx` maps to exact selection and inline description/scope assertions, explicit-height assertions, and loading/empty assertions.

## Needs from other units

- `ScrollableOverlay` has no `preventOverscroll` prop. Its native scrolling defaults are used.
- `ScrollableOverlay` does not expose `keyboardShouldPersistTaps`. On platforms where the native scroll view dismisses the software keyboard on the first tap, the shared unit needs to expose this option so that tap can also pick a skill.
