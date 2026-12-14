# guest-tool-card registration

### packages/nsh/harness/Harness.tsx

```tsx
import { GuestToolCardFixture } from "./fixtures/guest-tool-card";
  ["guest-tool-card", GuestToolCardFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { GuestToolCardFixture } from "./guest-tool-card";
  ["guest-tool-card", GuestToolCardFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/GuestToolCard.tsx": {
      "module": "src/ui/guest-tool-card.tsx",
      "exports": {
        "GuestToolCard": "GuestToolCard"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Guest tool card | `chat/message/parts/GuestToolCard.tsx` | `src/ui/guest-tool-card.tsx`: a guest tool's single card (label and status header, title, fields, link, open button) and its list (rows with label, title or leading field, status, open button; the hidden rows' count), on `bg-oc-tile` with the status tones' tokens | The fields' `grid-cols-[repeat(auto-fill,minmax(140px,1fr))]` is rows of equal columns from the measured width (as many 140 pt columns with a 16 pt gap as fit); `@[420px]:inline` (a container query) is the list's measured width; `pointer-coarse:` is a phone or tablet (`platform.idiom`). `title` attributes are tooltips; `onPointerDown` stopping propagation has no counterpart (an NSH press does not reach the tool row's own press). `HoverTooltip` is `rowTooltip` on a view around the open button, since the row-tooltip unit has no `HoverTooltip`. The opener's icon is a tagged value (`{ kind: "name" }` or `{ kind: "mask" }`) where React tells a string from an object |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `opener?: { icon, open(value) } \| null` | `useCardOpener(guestId, tool, wanted)`: the guests store, guest scope paths, `useChatColumnDirectory`, `useFrameSurfaceInView`, `guestPanelOpensHere`, `guestPanelHiddenHere`, `useGuestIconSource`, `openGuestWithItem`, `openGuestFrameSurface` and its failure toast (`lib/guests/*`, `components/layout/openGuestFrameSurface`, `hooks/useEffectiveDirectory`, `components/chat/markdown/guestLinkClick`) | No open button, as React without a reachable guest |

## Needs from other units

- row-tooltip: `HoverTooltip({ label, side, children })`.
- chat-external-link: `ChatExternalLink` with React's props plus `testID`, laying its children out in a row from `className`.
- guest-rail-icon: `GuestIconMask({ src, className })`.

Both fixtures render the reachable dialog opener and the absent-guest states. React installs a fixture guest and runs the real `GuestToolCard`, which sends the selected item to the guest dialog store. The native fixture records the equivalent item value through `opener`. The native assertions cover accessible labels, keyboard and pointer activation, and required layout entries. `lib/guests/tool-presentation.test.ts` tests the separate resolver that produces the input; it does not mount this renderer.
