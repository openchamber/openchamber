# Lead avatar icon registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { LeadAvatarIconFixture } from "./fixtures/lead-avatar-icon";
  ["lead-avatar-icon", LeadAvatarIconFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { LeadAvatarIconFixture } from "./lead-avatar-icon";
  ["lead-avatar-icon", LeadAvatarIconFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/session/LeadAvatarIcon.tsx": {
      "module": "src/ui/lead-avatar-icon.tsx",
      "exports": {
        "LeadAvatarIcon": "LeadAvatarIcon"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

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
```

## `packages/nsh/src/ui/icons/index.ts`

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
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Lead avatar icon | `packages/ui/src/components/session/LeadAvatarIcon.tsx` | `src/ui/lead-avatar-icon.tsx`: every lead face, muted, theme and custom colors, with optional accessible naming | The current optimistic avatar comes from the caller until `sync/lead-avatar-picks` is admitted. The native image does not take DOM-only SVG attributes or events. |
```

## Lifted props

`shownLeadAvatar?: LeadAvatar` carries the current optimistic result of `useShownLeadAvatar` from `@/sync/lead-avatar-picks` for `sessionId`. Omit it when there is no current pick. The icon then uses the stored `avatar`.

## Needs from other units

None. The glyph is a native image. Any interactive behavior belongs to its caller.
