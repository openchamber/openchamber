# Space places settings registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SpacePlacesSettingsFixture, spacePlacesSettingsFixtures } from "./fixtures/space-places-settings";
  ["space-places-settings", SpacePlacesSettingsFixture],
  ...spacePlacesSettingsFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SpacePlacesSettingsFixture, spacePlacesSettingsFixtures } from "./space-places-settings";
  ["space-places-settings", SpacePlacesSettingsFixture],
  ...spacePlacesSettingsFixtures,
```

The additional entries isolate the real React journey store, runtime responses and device mode in each state. Their IDs and matching native counterparts are in `src/ui/space-places-settings.states.ts`.

## packages/nsh/ui-units.json

```json
    "components/sections/openchamber/SpacePlacesSettings.tsx": {
      "module": "src/ui/space-places-settings.tsx",
      "exports": {
        "SpacePlacesSettings": "SpacePlacesSettings"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "download",
  "circle",
  "instance",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_download from "./download.svg";
import icon_circle from "./circle.svg";
import icon_instance from "./instance.svg";
  "download": icon_download,
  "circle": icon_circle,
  "instance": icon_instance,
```

## packages/nsh/DOCUMENTATION.md

```md
| Space places settings | `sections/openchamber/SpacePlacesSettings.tsx` | `src/ui/space-places-settings.tsx`: place and disk reads, retry, image download and settling, cleanup confirmation and outcomes, machine settings, last-known spaces | Runtime calls and resolved journey, disk formatting, and failure text are supplied by the caller. |
```

## Lifted props

- `host` supplies places and disk requests, image pull, cleanup and machine updates from `spaces-api`, journey refresh from `spaces-store`, and an optional override of the save-state notification (`reportSaveState`); without it the unit calls the admitted `@/lib/persistence` `reportSettingsSaveState`, as React does. Without it, the settings stays in its initial reading state.
- `spaces` and `journeyError` are the resolved entries and error from `useSpacesJourneyRead`; absent values show no counts or journey error.
- `host.dockerSetup` supplies the Docker setup notice's requests. Rows are `SpaceRowHost`, which reads the spaces store itself.
- `failureText(failure, params?)` supplies `spaceFailureText` with `failureOfError` applied to exceptions; the generic unexpected-failure text includes the original reason by default.
- `diskSize` supplies the formatted label from `formatDiskSize`; without it the label reports the byte count.

## Dependencies and controls

- `docker-setup-notice` owns the setup action and recheck controls; `space-row` owns each row's available actions and focus. The settings gives each row its status from the entry and the spaces store, so a space whose container is gone shows the warning and Delete, which opens the store's delete dialog. `settings-section` supplies `SettingsControlGroup` and `SettingsFieldRow`.
- Retry and Download now are buttons. Press, Enter or Space initiates the operation once. Download becomes a live progress line while the image is downloading.
- Free up opens a desktop dialog or mobile sheet. Cancel, close or Escape dismisses without calling cleanup; Clean up sends the selected place and replaces the action with progress. The dialog or sheet owns focus and its return.
- Machine is a textbox named by its label. Enter submits a changed value; Check is the equivalent button. The unchanged value disables Check. While saving, the field, Check and Remove are disabled. Remove submits the empty value; any error keeps the current draft and editing clears it.
