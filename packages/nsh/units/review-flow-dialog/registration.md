# review-flow-dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ReviewFlowDialogFixture } from "./fixtures/review-flow-dialog";
import { reviewFlowDialogVariants } from "../src/ui/review-flow-dialog.states";
```

```tsx
  ["review-flow-dialog", ReviewFlowDialogFixture],
  ...reviewFlowDialogVariants.map((unit) => [unit, ReviewFlowDialogFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReviewFlowDialogFixture } from "./review-flow-dialog";
import { reviewFlowDialogVariants } from "../../../src/ui/review-flow-dialog.states";
```

```ts
  ["review-flow-dialog", ReviewFlowDialogFixture],
  ...reviewFlowDialogVariants.map((unit) => [unit, ReviewFlowDialogFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/session/ReviewFlowDialog.tsx": {
      "module": "src/ui/review-flow-dialog.tsx",
      "exports": {
        "ReviewFlowDialog": "ReviewFlowDialog"
      }
    },
```

## packages/nsh/theme/derived.json

The info box mixes the status color into a border and a surface. Keyboard focus replaces the primary button's sheen with the interactive hover overlay without changing its base fill. Add under `tokens`, then `node theme/codegen.mjs`:

```json
    "review-flow-info": "color-mix(in srgb, var(--status-info) 10%, var(--surface-background))",
    "review-flow-info-border": "color-mix(in srgb, var(--status-info) 35%, var(--interactive-border))",
    "review-flow-start-focus": {
      "light": { "over": ["var(--interactive-hover)", "color-mix(in srgb, var(--primary-base) 10%, var(--background))"] },
      "dark": { "over": ["var(--interactive-hover)", "color-mix(in srgb, var(--primary-base) 16%, transparent)"] }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Review flow dialog | `session/ReviewFlowDialog.tsx` | `src/ui/review-flow-dialog.tsx`: handoff and auto review, model, thinking and agent selection, confirmation by button, Cmd+Enter or Ctrl+Enter. Starts from the current selection on open and resolves missing models using the scoped catalog and space access. | Host values and picker dependencies are listed in `units/review-flow-dialog/registration.md`. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `catalogDirectory?: string` | `useRemoteCatalogDirectory(projectDirectory)` of `lib/locations/useRemoteCatalogDirectory`: the remote project's catalog once loaded, else `undefined` (the global providers). Absent: `undefined` |
| `loadAgentsStoreAgents?: () => void` | `useAgentsStore(state => state.loadAgents)` (not in shared-modules.json), called when the dialog opens |
| `autoReviewAvailable?: boolean` | `isAutoReviewAvailable()` of `stores/useAutoReviewStore` (`!isVSCodeRuntime()`). Absent: `true`, as NSH is not VS Code |
| `spaceModelOffer?: SpaceModelOffer \| null` | `useSpaceModelOffer({ requestId: null, directory })` (`held` indicates a known grant list, including an empty list), `spaceOfferAllows(offer, providerID)` as the provider predicate, and the resolved `modelForSpaceOffer(offer, providers)` as `fallbackModel` (`lib/spaces/space-model-offer`). Absent: no offer held |

`useConfigStore` (admitted) gives the providers (`selectProvidersForDirectory`), the current model, variant and agent, and `loadProviders` and `loadAgents`.

## Needs from other units

- `model-selector` (`./model-selector`): `ModelSelector` with `providerId`, `modelId`, `class`, `dropdownPortalToBody`, `spaceDirectory`, `onChange(providerID, modelID)`. The `testID` names the trigger; `${testID}-search` names the popup's focused combobox.
- `thinking-pill` (`./thinking-pill`): `ThinkingPill` with `value`, `options`, `disabled`, `onChange`. The `testID` names the trigger even when disabled and rendered as passive text.
- `commands-agent-selector` (`./commands-agent-selector`): `AgentSelector` with `agentName`, `filter`, `dropdownPortalToBody`, `onChange`. The `testID` names the trigger, including the passive loading and unavailable variants.
- `dialog`: `autoFocus={false}` leaves the first Tab stop untouched. NSH does not expose the equivalent of React's initial focus on the popup itself, or the shared dialog's touch/tablet decision from React's device hook.
- `checkbox`: the label toggles the checkbox once, but the NSH primitive does not expose a ref for the label to focus the checkbox on a pointer activation. Tab and Space still reach the checkbox itself.
- The info and keyboard focus tokens in `theme/derived.json` (above), resolved by the theme codegen.

## States and behavior

Each capture opens one modal so its backdrop and focus stay local to that state. `review-flow-dialog` is the base; the names in `reviewFlowDialogVariants` are separate fixture entries. The narrow entry uses a 390 × 800 desktop viewport and a long model name; the RTL entry uses the Arabic catalog. Fixture state can also be passed as `state` to the harness and React page.

| Control | Name, role and input |
|---|---|
| Handoff, auto review | Checkboxes named by their labels. Tab reaches each box; Space or a press on box or label toggles it. Enter does not. Both boxes are disabled during submission; auto review is absent in VS Code. |
| Model | Button named for the current model or the empty/readiness label. Opening moves focus to the model search. The catalog's readiness controls availability; submission alone does not disable it. |
| Thinking level | Button named for the current effort or Default. Keyboard opening reaches the first menu item. With no variants or while submitting, the pill is passive text. |
| Agent | Button named for the selected agent or the empty choice. Keyboard opening reaches the first menu item. Loading and unavailable states render passive text. The list includes primary and all-mode agents. |
| Cancel, Review, Close | Buttons with translated names; Cancel and Review are disabled during submission. Close remains a button, but activation is ignored while submitting, as are Escape and backdrop presses. Otherwise all dismissal paths request `onOpenChange(false)`. |

No React tests target `ReviewFlowDialog` directly. `ChatInput.keystroke.test.tsx` measures the React composer's render isolation, and `lib/reviewFlow.test.ts` targets the caller's runtime and feedback delivery. The native tests cover the dialog boundary: callback arguments, one confirmation, option changes, guard conditions, focus order, and reopening.
