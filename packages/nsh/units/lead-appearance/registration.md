# lead-appearance registration

### packages/nsh/src/ui/icons/names.json

```json
  "lead-bot-antenna",
  "lead-bot-antlers",
  "lead-bot-bear",
  "lead-bot-bolt",
  "lead-bot-bowler",
  "lead-bot-bunny",
  "lead-bot-cat",
  "lead-bot-chef",
  "lead-bot-cowboy",
  "lead-bot-crown",
  "lead-bot-cyclops",
  "lead-bot-flag",
  "lead-bot-glasses",
  "lead-bot-graduate",
  "lead-bot-halo",
  "lead-bot-headphones",
  "lead-bot-heart",
  "lead-bot-horns",
  "lead-bot-shades",
  "lead-bot-signal",
  "lead-bot-sprout",
  "lead-bot-tophat",
  "lead-bot-visor",
  "lead-bot-wizard",
  "shuffle",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_lead_bot_antenna from "./lead-bot-antenna.svg";
import icon_lead_bot_antlers from "./lead-bot-antlers.svg";
import icon_lead_bot_bear from "./lead-bot-bear.svg";
import icon_lead_bot_bolt from "./lead-bot-bolt.svg";
import icon_lead_bot_bowler from "./lead-bot-bowler.svg";
import icon_lead_bot_bunny from "./lead-bot-bunny.svg";
import icon_lead_bot_cat from "./lead-bot-cat.svg";
import icon_lead_bot_chef from "./lead-bot-chef.svg";
import icon_lead_bot_cowboy from "./lead-bot-cowboy.svg";
import icon_lead_bot_crown from "./lead-bot-crown.svg";
import icon_lead_bot_cyclops from "./lead-bot-cyclops.svg";
import icon_lead_bot_flag from "./lead-bot-flag.svg";
import icon_lead_bot_glasses from "./lead-bot-glasses.svg";
import icon_lead_bot_graduate from "./lead-bot-graduate.svg";
import icon_lead_bot_halo from "./lead-bot-halo.svg";
import icon_lead_bot_headphones from "./lead-bot-headphones.svg";
import icon_lead_bot_heart from "./lead-bot-heart.svg";
import icon_lead_bot_horns from "./lead-bot-horns.svg";
import icon_lead_bot_shades from "./lead-bot-shades.svg";
import icon_lead_bot_signal from "./lead-bot-signal.svg";
import icon_lead_bot_sprout from "./lead-bot-sprout.svg";
import icon_lead_bot_tophat from "./lead-bot-tophat.svg";
import icon_lead_bot_visor from "./lead-bot-visor.svg";
import icon_lead_bot_wizard from "./lead-bot-wizard.svg";
import icon_shuffle from "./shuffle.svg";
  "lead-bot-antenna": icon_lead_bot_antenna,
  "lead-bot-antlers": icon_lead_bot_antlers,
  "lead-bot-bear": icon_lead_bot_bear,
  "lead-bot-bolt": icon_lead_bot_bolt,
  "lead-bot-bowler": icon_lead_bot_bowler,
  "lead-bot-bunny": icon_lead_bot_bunny,
  "lead-bot-cat": icon_lead_bot_cat,
  "lead-bot-chef": icon_lead_bot_chef,
  "lead-bot-cowboy": icon_lead_bot_cowboy,
  "lead-bot-crown": icon_lead_bot_crown,
  "lead-bot-cyclops": icon_lead_bot_cyclops,
  "lead-bot-flag": icon_lead_bot_flag,
  "lead-bot-glasses": icon_lead_bot_glasses,
  "lead-bot-graduate": icon_lead_bot_graduate,
  "lead-bot-halo": icon_lead_bot_halo,
  "lead-bot-headphones": icon_lead_bot_headphones,
  "lead-bot-heart": icon_lead_bot_heart,
  "lead-bot-horns": icon_lead_bot_horns,
  "lead-bot-shades": icon_lead_bot_shades,
  "lead-bot-signal": icon_lead_bot_signal,
  "lead-bot-sprout": icon_lead_bot_sprout,
  "lead-bot-tophat": icon_lead_bot_tophat,
  "lead-bot-visor": icon_lead_bot_visor,
  "lead-bot-wizard": icon_lead_bot_wizard,
  "shuffle": icon_shuffle,
```

### packages/nsh/harness/Harness.tsx

```tsx
import { LeadAppearanceFixture } from "./fixtures/lead-appearance";
import { leadAppearanceStates } from "../src/ui/lead-appearance.states";
  ["lead-appearance", LeadAppearanceFixture],
  ...leadAppearanceStates.map(({ id }) => [id, LeadAppearanceFixture] as const),
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { LeadAppearanceFixture } from "./lead-appearance";
import { leadAppearanceStates } from "../../../src/ui/lead-appearance.states";
  ["lead-appearance", LeadAppearanceFixture],
  ...leadAppearanceStates.map(({ id }) => [id, LeadAppearanceFixture] as const),
```

### packages/nsh/ui-units.json

```json
    "components/session/LeadAppearance.tsx": {
      "module": "src/ui/lead-appearance.tsx",
      "exports": {
        "LeadAppearanceHost": "LeadAppearanceHost"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Lead appearance | `session/LeadAppearance.tsx` | `src/ui/lead-appearance.tsx`: `LeadAppearanceHost`, color and symbol picker in an anchored popover or a sheet. The first uninteracted focus exit is ignored; Escape returns focus to the supplied launcher view. | The launcher supplies an NSH anchor view and focus return target. `GlassRedrawGuard` is specific to Chromium. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `request?: { session, markAt, anchor: { at: ViewRef, side } \| null, isCurrent, returnFocus? }` | `useLeadAppearanceRequest((state) => state.request)` (`components/session/leadAppearanceRequest.ts`) and the `finalFocus` target captured by React's popup. NSH focus events do not expose a related target; the launcher can supply the outside-menu `ViewRef`. | Closed; without `returnFocus` the host leaves restoration to the native popup. |
| `onClose?: () => void` | `closeLeadAppearance()` (`components/session/leadAppearanceRequest.ts`) | Nothing |
| `shownAvatar?: LeadAvatar` | The result of `useShownLeadAvatar(sessionId, stored)` (`sync/lead-avatar-picks`) for the active request | The held session's avatar, or the request session's avatar if the held session is absent |
| `pickAvatar?: (sessionId, { at, avatar }, onFailure) => void` | `pickLeadAvatar` (`sync/session-lead`) | Nothing is saved |
| `isMobile?: boolean` | `useDeviceInfo().isMobile` (`lib/device`) | `false` |

## Needs from other units

- `settings-color-field`: `SettingsColorField` with React's props (`value`, `onChange`, `presets`, `hexAlways`, `labels`). Its `testID` names the wrapper; use suffixes `-empty`, `-preset-${value}`, `-custom`, and `-hex` on the swatches and hex input. The OS color dialog opened by Custom is owned by this dependency and cannot be driven by `interactions.json`.
- Initial focus: Base UI focuses the first swatch when the desktop popover opens. The current native popover exposes manual focus in `onOpen`; the shared color field needs to expose that swatch as a `ViewRef` before the host can move focus to it.
- `settings-section`: `SETTINGS_FIELD_LABEL_CLASS` with React's field-label typography.
- `tooltip`: the shared wrapper handles touch long press by platform idiom. React also supports touch or pen long press on a device with a mouse; the shared wrapper needs pointer-based long press for that case.

## Fixture and behavior contract

Both fixtures select the same named state by `state` or by the registered unit alias. The React fixture also accepts the state as a URL fragment. Use a 320 px viewport for `lead-appearance-narrow` and 560 px for `lead-appearance-rtl`. Each capture uses one request because the React host reads a single global request. An outer portal container keeps the real React popup within the fixture without reparenting it after mount.

- Color swatches and symbol cells are enabled, named toggle buttons. Click, Enter and Space activate them; Tab follows source order and does not select. A selected swatch or symbol stays enabled and pressing it again saves nothing. Symbols show their translated tooltip on hover and keyboard focus.
- Shuffle and the sheet's Close are enabled buttons with translated names. Shuffle saves one changed pair and leaves the picker open. The fixture fixes the random sample so both captures show the same pair. Close, Escape and a backdrop press dismiss the sheet. For the anchored dialog, Escape returns to the launcher and a press outside dismisses without stealing the pointer's focus.
- The enabled hex textbox uses the translated accessible name. Enter or blur commits valid six-digit hex in lowercase. An invalid draft remains visible without saving. Collapsing a named state never mounts a disabled stand-in.
- The original component has no `.test.tsx` or suffixed variant. The adjacent `leadAppearanceRequest.test.ts` covers choosing an anchor from DOM rows, tabs, the menu item and the pointer. The host tests assert placement for supplied bottom and inline-end anchors, and no opening after a mark change. Choosing the nearest visible mark or pointer fallback stays with the launcher; `LeadAppearanceHost` consumes that choice.
