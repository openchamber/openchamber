# snippets-page registration

### packages/nsh/harness/Harness.tsx

```tsx
import { SnippetsPageFixture } from "./fixtures/snippets-page";
import { snippetsPageStates } from "../src/ui/snippets-page.states";
  ["snippets-page", SnippetsPageFixture],
  ...snippetsPageStates.map(({ id }) => [id, SnippetsPageFixture] as const),
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { SnippetsPageFixture } from "./snippets-page";
import { snippetsPageStates } from "../../../src/ui/snippets-page.states";
  ["snippets-page", SnippetsPageFixture],
  ...snippetsPageStates.map(({ id }) => [id, SnippetsPageFixture] as const),
```

### packages/nsh/ui-units.json

```json
    "components/sections/snippets/SnippetsPage.tsx": {
      "module": "src/ui/snippets-page.tsx",
      "exports": {
        "SnippetsPage": "SnippetsPage"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Snippets page | `sections/snippets/SnippetsPage.tsx` | `src/ui/snippets-page.tsx`: empty state and keyed editor, draft restore, scope, alias chips, expansion preview, validation and saving | A native disabled subtree replaces the HTML fieldset. Resizing, organized keyboard movement in the scope list and alias chip interaction belong to the shared controls. See `units/snippets-page/registration.md`. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `store?: SnippetsPageStore` | The result of `useSettingsSnippetsStore()` (`stores/useSnippetsStore.ts`, unadmitted). Only `getState` and `subscribe` are needed; read and write actions come from the snapshot, with the same data and results as the React store. | No selection, the same empty page React draws for a fresh store |
| `projectScopeAvailable?: boolean` | `isVSCodeRuntime() \|\| useSettingsTarget('library').directory` (`lib/desktop`, `lib/settings/machine-target`) | `false`: global only |

## Needs from other units

- `settings-page-layout`: React props, including `fillHeight`, and `testID` on the outer scroller frame.
- `settings-section`: React props for `SettingsSection`, `SettingsStackedField` and `SettingsChipGroup`. `infoTestID` tags the `SettingsInfoHint` button; the group's `testID` and each option's `testID` tag the group and its buttons. The hint owns pointer and keyboard opening; chips own the pressed state and activation.
- `snippet-aliases-field`: React props and a `testID` prefix on the field, with `-input`, `-chip-${alias}` and `-remove-${alias}` on its controls. The alias field owns Enter, separators, Backspace, blur, and focusing its input from the field surface.
- `select`: the landed trigger and options are used directly. Ctrl+N/P and returned focus are contracts of the shared popup; its keyboard scenarios are listed here so the shared control can be checked against React.
- `textarea`: the landed control exposes an adjustable native resize handle where React has a pointer-only separator. The page supplies React's translated name. The textarea owns resize and emoji input; parity for those belongs in that unit.

## Fixture and behavior contract

Use the same state ID as the fixture unit on both sides. The plain `snippets-page` entry is `snippets-page-edit`. The browser can also take `state=<id>`; the harness accepts `host.params.state`. One page is mounted per fixture because the React Settings store owns one selected snippet. Pending expansion and saving are reached by pressing the real controls with the store request held open; the fixtures never paint substitute UI.

| Control | Behavior |
|---|---|
| Name, description and content | Textboxes, in tab order around scope and aliases. The name is labeled `snippets.field.name`; the other two take their names from their placeholders. Editing writes the editor draft. The new-name preview is a live region and its full text appears on pointer hover. |
| Scope | Combobox named `snippets.field.scopeAria`; opens by press or ArrowDown, arrows and Ctrl+N/P move through choices, Enter selects, Escape leaves the value alone and returns focus to the trigger. |
| Aliases | Textbox named `settings.snippets.page.field.aliases`; Enter commits, Tab commits on blur, Backspace in an empty field removes the last alias. The named remove buttons remove only their alias. |
| Content help and mode | The info button takes the settings info name and opens on hover or activation. Edit and Preview are pressed/unpressed buttons in the named content-mode group. Switching mode keeps the source and the focus stays on the mode button. |
| Save | Button labeled `settings.common.actions.saveChanges`, disabled for an unchanged existing snippet. A pending write changes the label to `settings.common.actions.saving` and disables and hides the editor controls from accessibility until the response. |

There is no React test that renders `SnippetsPage`. `SettingsView.test.tsx` and `mobileNativeChrome.backButton.test.tsx` replace it with an empty component; they test the parent surfaces. Store tests cover persistence and request routing outside this port. The page test checks its boundary instead: normalized names, exact create/update arguments, selection after create, unsaved draft values, and expansion input and output.
