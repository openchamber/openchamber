# opencode-tool-output registration

### packages/nsh/harness/Harness.tsx

```ts
import { OpencodeToolOutputFixture } from "./fixtures/opencode-tool-output";
  ["opencode-tool-output", OpencodeToolOutputFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { OpencodeToolOutputFixture } from "./opencode-tool-output";
  ["opencode-tool-output", OpencodeToolOutputFixture],
```

### packages/nsh/src/ui/icons/names.json

```json
  "folder-6",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_folder_6 from "./folder-6.svg";
  "folder-6": icon_folder_6,
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/OpencodeToolOutput.tsx": {
      "module": "src/ui/opencode-tool-output.tsx",
      "exports": {
        "OpencodeToolOutput": "OpencodeToolOutput"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| opencode-tool-output | `components/chat/message/parts/OpencodeToolOutput.tsx` | `src/ui/opencode-tool-output.tsx` | Renders the parsed body, including empty lists and action-only deletions. The raw button is a caller-owned slot and the artifact link is owned by `tool-result-parts`. The native output view carries the test ID; React returns a fragment. Code stays monospace. Dates use the native locale formatter unless the caller supplies formatted values. |
```

## Lifted props

- `formattedDateTimes.nextDueAt` and `.end`: the formatted strings from `lib/timeFormat` and `useUIStore.timeFormatPreference`. The end value formats `schedule.endsAt` or `automation.expires`. Omitted strings use the current locale's medium date and short time through NSH's formatter. React's `formatDateTimeForPreference` uses the locale's clock for these options even if the preference differs, because the options have a `timeStyle` but no `hour`. Missing or invalid timestamps in the default path draw no field.

## Needs from other units

- `tool-result-parts` is not in this base. This unit uses its `Actions`, `Field`, `List`, `ListRow`, `Section`, `WebLinkRow`, and the `RawToggleContext` its `Actions` reads. `Actions` must accept an empty slot. `WebLinkRow` owns the URL tooltip, `link` role and accessible title/provider name, enabled state, and opening the exact URL on pointer press or Enter. A native link that also opens on Space needs that activation suppressed there to match React's anchor. App-level routing through `ChatExternalLink` stays with that dependency and its host.

## Reference coverage

There are no React component tests, including suffixed test files. The shared admission covers `opencodeToolResult.test.ts` itself. The fixtures also exercise its rendering-relevant cases: quoted output, root worktrees, gated schedules, and automation lists that omit invalid entries while keeping code and shell actions. Loading, failures and unparseable results belong to the caller, which does not render `OpencodeToolOutput` for them.

The supplied fixture raw button is enabled, is named by its localized label, and stays focused when Enter or Space changes the fixture answer. It is absent when the caller supplies `null`. The reference intercepts `window.open` so artifact activation never opens a real page; the headless test checks the URL handed to the native opener.
