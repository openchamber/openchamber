# Connection notice host registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { ConnectionNoticeHostFixture } from "./fixtures/connection-notice-host";
  ["connection-notice-host", ConnectionNoticeHostFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ConnectionNoticeHostFixture } from "./connection-notice-host";
  ["connection-notice-host", ConnectionNoticeHostFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/connection/ConnectionNoticeHost.tsx": {
      "module": "src/ui/connection-notice-host.tsx",
      "exports": {
        "ConnectionNoticeHost": "ConnectionNoticeHost"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Connection notice host | `packages/ui/src/components/connection/ConnectionNoticeHost.tsx` | `src/ui/connection-notice-host.tsx`: fits caller-supplied notice content to the composer column and takes no space while empty | The DOM ref and global portal target are replaced by the `notice` prop. The recovery screen owns notice text, actions, and announcements. |
```

## Lifted props

- `notice?: JSX.Element` replaces `registerConnectionNoticeHost` from `components/connection/connectionRecovery.ts`. The recovery owner passes the content at the active composer. An absent notice or array of nonrendering children leaves no layout or focus target. The recovery owner still decides when to use the window chrome instead.
- `chatWidth?: "default" | "wider"` and `paddingScale?: number` supply the inherited `data-chat-width` and `--padding-scale` inputs of `styles/typography.css`. Defaults are a 768-point column cap and unscaled padding.

## Verification scope

The fixture supplies notice content to the real React host through portals. The editor case uses the registered target, matching the composer placement in `ServerUnavailableScreen.test.tsx`. Static frames use separate local targets so they can display together despite React's single registered host. The RTL frame uses a fixed Arabic sample as caller content. The interaction checks that the notice appears, changes and disappears while the same editor keeps receiving keystrokes. Cold recovery, disclosure actions, health checks, live announcements and leaving for the server list belong to `ServerUnavailableScreen`; the host itself has no controls.
