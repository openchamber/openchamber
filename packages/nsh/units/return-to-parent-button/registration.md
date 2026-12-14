# Return to parent button registration

## Lifted props

- `parentSession` replaces `useParentSession(sessionId, directory)` from `@/sync/sync-context`. Supply the resolved parent for the current child and directory, including the parent's own directory when known. Omit it or pass `null` when the parent is unresolved; the control is absent and the registered back handler is cleared.
- `registerParentSessionBack` keeps its React contract. NSH registers and clears the callback with an effect, replacing `@/hooks/useParentSessionBack`.

## Needs from other units

- `Button` does not accept a tooltip or touch handlers on its host view. This unit attaches them to a wrapping view and keeps the button as the single focusable control.

The fixture uses the French catalog and displays left-to-right and right-to-left frames. Tooltip states open through the real trigger in `interactions.json`; the reference fixture tags Base UI's open popup without moving its portal.

The `return-to-parent-button-lifecycle` case mirrors host registration on both sides. The real React hook and its native equivalent drop the callback when the child is hidden and restore it when shown. F2 is a fixture-only stand-in for host back; it invokes the registered callback rather than clicking the button. The native test asserts the exact parent ID and directory and verifies that the hidden control cannot navigate. No React test mounts the unit or tests `useParentSessionBack` directly. The native touch test exercises hold/release separately because the paired interaction format has no touch events.

Theme blocks contain the registration values calculated from the checked-in theme colors. The verification batch can regenerate them from `theme/derived.json` with the Chromium theme codegen.

## `packages/nsh/DOCUMENTATION.md`

```
| Return to parent button | `components/chat/column/ReturnToParentButton.tsx` | `src/ui/return-to-parent-button.tsx`: opens the parent session, registers the host back action and shows the parent title in a tooltip | The caller supplies the resolved parent session because the React sync context is not shared. The DOM `type` and `asChild` are replaced by native press handling and a tooltip anchor around the button. |
```

## `packages/nsh/harness/Harness.tsx`

```
import { ReturnToParentButtonFixture } from "./fixtures/return-to-parent-button";
  ["return-to-parent-button", ReturnToParentButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```
import { ReturnToParentButtonFixture } from "./return-to-parent-button";
  ["return-to-parent-button", ReturnToParentButtonFixture],
```

## `packages/nsh/src/ui/icons/index.ts`

```
import icon_arrow_left from "./arrow-left.svg";
  "arrow-left": icon_arrow_left,
```

## `packages/nsh/src/ui/icons/names.json`

```
  "arrow-left",
```

## `packages/nsh/theme/derived.json`

```
    "return-to-parent-hover": {
      "light": { "over": ["var(--interactive-hover)", "color-mix(in oklab, var(--surface-background) 95%, transparent)"] },
      "dark": { "over": ["var(--interactive-hover)", "var(--surface-elevated)"] }
    },
    "return-to-parent-active": {
      "light": { "over": ["var(--interactive-active)", "color-mix(in oklab, var(--surface-background) 95%, transparent)"] },
      "dark": { "over": ["var(--interactive-active)", "var(--surface-elevated)"] }
    },
```

## `packages/nsh/theme/themes/aura.theme.json`

```
      "return-to-parent-hover": "#ece9f4f3",
      "return-to-parent-active": "#e2dfe9f3",
      "return-to-parent-hover": "#29282eff",
      "return-to-parent-active": "#2d2c32ff",
```

## `packages/nsh/theme/themes/aurora.theme.json`

```
      "return-to-parent-hover": "#f5f4f2f3",
      "return-to-parent-active": "#ecebe9f3",
      "return-to-parent-hover": "#1f2222ff",
      "return-to-parent-active": "#212727ff",
```

## `packages/nsh/theme/themes/ayu.theme.json`

```
      "return-to-parent-hover": "#f3f1ecf3",
      "return-to-parent-active": "#e8e6e2f3",
      "return-to-parent-hover": "#23272cff",
      "return-to-parent-active": "#272c31ff",
```

## `packages/nsh/theme/themes/carbonfox.theme.json`

```
      "return-to-parent-hover": "#e4e4e4f3",
      "return-to-parent-active": "#dadadaf3",
      "return-to-parent-hover": "#3a3a3aff",
      "return-to-parent-active": "#3e3e3eff",
```

## `packages/nsh/theme/themes/catppuccin.theme.json`

```
      "return-to-parent-hover": "#e5e7ecf3",
      "return-to-parent-active": "#dbdde2f3",
      "return-to-parent-hover": "#242533ff",
      "return-to-parent-active": "#2e2f3fff",
```

## `packages/nsh/theme/themes/cursor.theme.json`

```
      "return-to-parent-hover": "#f2f2f2f3",
      "return-to-parent-active": "#e7e7e7f3",
      "return-to-parent-hover": "#303030ff",
      "return-to-parent-active": "#393939ff",
```

## `packages/nsh/theme/themes/dracula.theme.json`

```
      "return-to-parent-hover": "#efefeaf3",
      "return-to-parent-active": "#e5e5e0f3",
      "return-to-parent-hover": "#282c35ff",
      "return-to-parent-active": "#2d3139ff",
```

## `packages/nsh/theme/themes/everforest.theme.json`

```
      "return-to-parent-hover": "#f3eedef3",
      "return-to-parent-active": "#e8e4d5f3",
      "return-to-parent-hover": "#2d373cff",
      "return-to-parent-active": "#323b40ff",
```

## `packages/nsh/theme/themes/fields-of-the-shire.theme.json`

```
      "return-to-parent-hover": "#efece1f3",
      "return-to-parent-active": "#e5e2d8f3",
      "return-to-parent-hover": "#312e2bff",
      "return-to-parent-active": "#3a3835ff",
```

## `packages/nsh/theme/themes/flexoki.theme.json`

```
      "return-to-parent-hover": "#f4f3eaf3",
      "return-to-parent-active": "#eae8e0f3",
      "return-to-parent-hover": "#2d2b2bff",
      "return-to-parent-active": "#373535ff",
```

## `packages/nsh/theme/themes/github.theme.json`

```
      "return-to-parent-hover": "#f4f4f4f3",
      "return-to-parent-active": "#eaeaeaf3",
      "return-to-parent-hover": "#21252bff",
      "return-to-parent-active": "#262a31ff",
```

## `packages/nsh/theme/themes/gruvbox.theme.json`

```
      "return-to-parent-hover": "#f2eccef3",
      "return-to-parent-active": "#e7e2c5f3",
      "return-to-parent-hover": "#33322fff",
      "return-to-parent-active": "#363533ff",
```

## `packages/nsh/theme/themes/jetbrains.theme.json`

```
      "return-to-parent-hover": "#f4f4f4f3",
      "return-to-parent-active": "#eaeaeaf3",
      "return-to-parent-hover": "#343537ff",
      "return-to-parent-active": "#3d3e41ff",
```

## `packages/nsh/theme/themes/kanagawa.theme.json`

```
      "return-to-parent-hover": "#eae3daf3",
      "return-to-parent-active": "#e0d9d0f3",
      "return-to-parent-hover": "#2e2a34ff",
      "return-to-parent-active": "#322f38ff",
```

## `packages/nsh/theme/themes/linear.theme.json`

```
      "return-to-parent-hover": "#f9f9f9f2",
      "return-to-parent-active": "#f4f4f4f3",
      "return-to-parent-hover": "#232324ff",
      "return-to-parent-active": "#2a2a2bff",
```

## `packages/nsh/theme/themes/material.theme.json`

```
      "return-to-parent-hover": "#f0f0f0f3",
      "return-to-parent-active": "#e5e5e5f3",
      "return-to-parent-hover": "#2c373cff",
      "return-to-parent-active": "#313b40ff",
```

## `packages/nsh/theme/themes/mono-plus.theme.json`

```
      "return-to-parent-hover": "#f4f4f4f3",
      "return-to-parent-active": "#eaeaeaf3",
      "return-to-parent-hover": "#222222ff",
      "return-to-parent-active": "#2c2c2cff",
```

## `packages/nsh/theme/themes/mono.theme.json`

```
      "return-to-parent-hover": "#f4f4f4f3",
      "return-to-parent-active": "#eaeaeaf3",
      "return-to-parent-hover": "#222222ff",
      "return-to-parent-active": "#2c2c2cff",
```

## `packages/nsh/theme/themes/monokai.theme.json`

```
      "return-to-parent-hover": "#f3efe5f3",
      "return-to-parent-active": "#e8e5dbf3",
      "return-to-parent-hover": "#31322cff",
      "return-to-parent-active": "#343530ff",
```

## `packages/nsh/theme/themes/nightowl.theme.json`

```
      "return-to-parent-hover": "#e7e7e7f3",
      "return-to-parent-active": "#ddddddf3",
      "return-to-parent-hover": "#1b2733ff",
      "return-to-parent-active": "#202c37ff",
```

## `packages/nsh/theme/themes/nord.theme.json`

```
      "return-to-parent-hover": "#e4e7ecf3",
      "return-to-parent-active": "#dadde2f3",
      "return-to-parent-hover": "#313741ff",
      "return-to-parent-active": "#353b45ff",
```

## `packages/nsh/theme/themes/onedarkpro.theme.json`

```
      "return-to-parent-hover": "#ececeef3",
      "return-to-parent-active": "#e2e2e4f3",
      "return-to-parent-hover": "#34373fff",
      "return-to-parent-active": "#3d4148ff",
```

## `packages/nsh/theme/themes/openchamber-low-contrast.theme.json`

```
      "return-to-parent-hover": "#e4e3e1f3",
      "return-to-parent-active": "#dad9d8f3",
      "return-to-parent-hover": "#373635ff",
      "return-to-parent-active": "#413f3eff",
```

## `packages/nsh/theme/themes/openchamber.theme.json`

```
      "return-to-parent-hover": "#f3f2f0f3",
      "return-to-parent-active": "#e8e7e5f3",
      "return-to-parent-hover": "#282726ff",
      "return-to-parent-active": "#323030ff",
```

## `packages/nsh/theme/themes/opencode.theme.json`

```
      "return-to-parent-hover": "#f4f4f4f3",
      "return-to-parent-active": "#eaeaeaf3",
      "return-to-parent-hover": "#2b2b2bff",
      "return-to-parent-active": "#303030ff",
```

## `packages/nsh/theme/themes/osaka-jade-refined.theme.json`

```
      "return-to-parent-hover": "#e7e4def3",
      "return-to-parent-active": "#dddad5f3",
      "return-to-parent-hover": "#202c26ff",
      "return-to-parent-active": "#25312aff",
```

## `packages/nsh/theme/themes/patina.theme.json`

```
      "return-to-parent-hover": "#f2f1eef2",
      "return-to-parent-active": "#ebeae7f3",
      "return-to-parent-hover": "#202020ff",
      "return-to-parent-active": "#292929ff",
```

## `packages/nsh/theme/themes/rosepine.theme.json`

```
      "return-to-parent-hover": "#f1ece5f3",
      "return-to-parent-active": "#e6e2dbf3",
      "return-to-parent-hover": "#292735ff",
      "return-to-parent-active": "#2e2c39ff",
```

## `packages/nsh/theme/themes/solarized.theme.json`

```
      "return-to-parent-hover": "#f3eedef3",
      "return-to-parent-active": "#e8e4d5f3",
      "return-to-parent-hover": "#193037ff",
      "return-to-parent-active": "#1e343bff",
```

## `packages/nsh/theme/themes/tokyonight.theme.json`

```
      "return-to-parent-hover": "#dcdde0f3",
      "return-to-parent-active": "#d2d3d7f3",
      "return-to-parent-hover": "#282a35ff",
      "return-to-parent-active": "#2c2e38ff",
```

## `packages/nsh/theme/themes/vercel.theme.json`

```
      "return-to-parent-hover": "#f4f4f4f3",
      "return-to-parent-active": "#eaeaeaf3",
      "return-to-parent-hover": "#161616ff",
      "return-to-parent-active": "#202020ff",
```

## `packages/nsh/theme/themes/vesper.theme.json`

```
      "return-to-parent-hover": "#e7e7e7f3",
      "return-to-parent-active": "#ddddddf3",
      "return-to-parent-hover": "#272727ff",
      "return-to-parent-active": "#2b2b2bff",
```

## `packages/nsh/theme/themes/vitesse-dark.theme.json`

```
      "return-to-parent-hover": "#282828ff",
      "return-to-parent-active": "#323232ff",
      "return-to-parent-hover": "#282828ff",
      "return-to-parent-active": "#323232ff",
```

## `packages/nsh/theme/themes/vitesse-light.theme.json`

```
      "return-to-parent-hover": "#f4f4f4f3",
      "return-to-parent-active": "#eaeaeaf3",
      "return-to-parent-hover": "#f4f4f4f3",
      "return-to-parent-active": "#eaeaeaf3",
```

## `packages/nsh/ui-units.json`

```
    "components/chat/column/ReturnToParentButton.tsx": {
      "module": "src/ui/return-to-parent-button.tsx",
      "exports": {
        "ReturnToParentButton": "ReturnToParentButton"
      }
    },
```
