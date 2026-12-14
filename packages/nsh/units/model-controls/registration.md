# model-controls registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ModelControlsFixture } from "./fixtures/model-controls";
  ["model-controls", ModelControlsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ModelControlsFixture } from "./model-controls";
  ["model-controls", ModelControlsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/ModelControls.tsx": {
      "module": "src/ui/model-controls.tsx",
      "exports": {
        "ModelControls": "ModelControls"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "file-image",
  "file-music",
  "file-pdf",
  "file-video",
  "openchamber",
  "pencil-ai",
  "star",
  "star-fill",
  "tools",
```

### packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; the nine `.svg` files are committed.

```ts
import icon_file_image from "./file-image.svg";
import icon_file_music from "./file-music.svg";
import icon_file_pdf from "./file-pdf.svg";
import icon_file_video from "./file-video.svg";
import icon_openchamber from "./openchamber.svg";
import icon_pencil_ai from "./pencil-ai.svg";
import icon_star from "./star.svg";
import icon_star_fill from "./star-fill.svg";
import icon_tools from "./tools.svg";
  "file-image": icon_file_image,
  "file-music": icon_file_music,
  "file-pdf": icon_file_pdf,
  "file-video": icon_file_video,
  "openchamber": icon_openchamber,
  "pencil-ai": icon_pencil_ai,
  "star": icon_star,
  "star-fill": icon_star_fill,
  "tools": icon_tools,
```

### packages/nsh/DOCUMENTATION.md

```md
| Model controls | `chat/ModelControls.tsx`, `modelControlsFormat.ts` | `src/ui/model-controls.tsx` (formatting in `model-controls.format.ts` on `src/lib/i18n/intl`): the model trigger (readiness, Auto, unavailable mark, provider logo, name) with its metadata tooltip and the `ModelPickerList` dropdown (search, favorites, recent, Auto, run in parallel, per-row effort slot cycling with arrows or a press, Tab / Shift+Tab cycling the agent while it is open), the effort trigger and `ThinkingLevelMenu`, the agent trigger with its details tooltip and dropdown (search, Return picks the top match, favorites with a star toggle, the check on the current agent), `agentOnly`, a `selection` (side question) that reads and writes its own model, effort and agent; on the phone the model, effort and agent sheets, the model details sheet and the long-press details sheets | The session restore and selection-store orchestration (`tryApplyModelSelection`, per-session agent and effort memory, the restore effects) is the host's: `onSelectModel`, `onSelectVariant`, `onSelectAgent`, `onRememberVariant`, `variantForModel`, `variantOrigin`; without them the unit writes the config store directly. Not ported: the marquee of a truncated model name, `useWidthMorph`, `usePopupSideOnOpen` (menus open above), `constrainToMain`/collision options, the startup trace; the agent search's arrow-down into the list (Return still picks) |
```

## Lifted props

- `catalogDirectory` stands for `useChatSessionSelection().directory` (`components/chat/chatColumnSession.ts`) for a selection's catalog.
- `isMobile` stands for `useDeviceInfo().isMobile` (`lib/device.ts`); the UI store's `isMobile` is still read.
- `isVSCodeRuntime` stands for `useIsVSCodeRuntime()` (`hooks/useRuntimeAPIs.ts`); `isDesktopShell` for `isDesktopShell()` (`lib/desktop.ts`).
- `modelsReadiness`, `agentsReadiness` stand for `useOpenCodeReadiness('models' | 'agents', directory)` (`hooks/useOpenCodeReadiness.ts`). Absent: ready.
- `agents` stands for `filterVisibleAgents(catalogAgents)` (`stores/useAgentsStore.ts`). Absent: the config store's agents for the directory.
- `currentAgentName` stands for the session's agent from `sync/selection-store.ts` (saved, sticky, then the config store's). Absent: the selection's or the config store's agent.
- `agentUnavailable` stands for `useAgentMissingFromCatalog` (`components/chat/agentAvailability.ts`); `modelUnavailable` (`"missing" | "refused"`) for `useModelMissingFromCatalog` and the space picker's refusal (`lib/spaces/useSpaceModelPicker.ts`).
- `favoriteModels`, `recentModels` stand for `useModelLists` (`hooks/useModelLists.ts`); `hiddenModels` for `useProviderModelVisibility` (`hooks/useProviderModelVisibility.ts`).
- `autoReady` stands for `selectAutoReady(useRoutingStore)` (`stores/useRoutingStore.ts`).
- `space` stands for `useSpaceModelPicker(...)`; `connectProvider` for `useConnectProviderAction(...)` (`components/chat/useConnectProviderAction.ts`); both are passed to `ModelPickerList` as React does.
- `agentColor`, `restingAgentColor` stand for `useAgentColors()` (`hooks/useAgentColors.ts`) and `restingAgentColor` (`lib/agentColors.ts`).
- `modelShortcut`, `agentShortcut`, `thinkingShortcut` (display strings) and `cycleAgentKeystroke` (default `tab`) stand for `lib/shortcuts`.
- `variantForModel`, `variantOrigin` (`chosen | inherited | remembered`) stand for `resolveModelVariantSelection` and the remembered/inherited checks (`lib/modelEfforts.ts`, `sync/selection-store.ts`).
- `onSelectModel`, `onSelectVariant`, `onRememberVariant`, `onSelectAgent` stand for the selection-store writes (`sync/selection-store.ts`, `components/chat/columnAgentLevel.ts`, `lib/modelEfforts.ts`); `onFocusInput` for `useChatColumnActions().focusInput`.

## Needs from other units

- `model-picker-list` (W5): `ModelPickerList` and `ModelPickerCardBody` with React's props; `onVariantKey` is called here as `(key: "left" | "right", entry)` since NSH has no keyboard event to hand over, and `onActiveKeyDown`/`onActiveEntryChange` are not passed.
- `thinking-level-menu`: `ThinkingLevelMenu` with React's props (`variants`, `value`, `onSelect`, `triggerIsButton`, `contentProps`, `tooltip`, `trigger`, `keyHints`).
- `mobile-model-button`: `MobileModelButton` with React's props (`model`, `onOpenModel`, `className`).
- `icon`: a color (`style`) prop, so the agent mark's resting color needs no `Image` of its own.

## Fixture

Both fixtures seed the config store the same way and mark the active folder's catalog as live (`directoryScoped[activeDirectoryKey]` with `providersLoaded` and `agentsLoaded`), so React's `useModelMissingFromCatalog` can report a model the catalog lacks. States and what drives them on each side:

- `model-missing`: a selection on `openai/gpt-4-retired`; React finds it missing in the live catalog, NSH gets `modelUnavailable="missing"`.
- `agent-missing`: a selection on the agent `ghost-agent`; React's `useAgentMissingFromCatalog` finds it missing, NSH gets `agentUnavailable`.
- `auto`: a selection on `openchamber/auto`; both sides read it from the selection.
- `loading`: React wraps the frame in `ChatColumnSessionContext` with a folder whose catalog never loaded; NSH gets that folder as `catalogDirectory` and not-ready `modelsReadiness` and `agentsReadiness`.

## React tests

Most of `ModelControls.variant.behavior.test.tsx` covers the session restore and selection-store orchestration (effort restore, remembered levels, following the session agent, pinned-column catalogs), which this unit leaves to its host through `onSelectModel`, `onSelectVariant`, `onRememberVariant`, `onSelectAgent`, `variantForModel` and `variantOrigin`; those tests belong to the host port. The unit's tests carry the parts drawn here: the loading label before a folder's catalog arrives, a controlled selection that shows its own model, effort and agent and reports agent picks to its owner, an unavailable model and agent, Auto. Not mapped yet: "enables the agent picker before providers" (needs a state with agents loaded and providers not, which the shared seed does not hold) and the knowledge month and release date tests (they read the model details tooltip and sheet, drawn through `model-picker-list`'s `ModelPickerCardBody`, not landed).
