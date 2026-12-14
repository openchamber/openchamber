# wait-tool-output registration

## packages/nsh/harness/Harness.tsx

```
import { WaitToolOutputFixture } from "./fixtures/wait-tool-output";
  ["wait-tool-output", WaitToolOutputFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { WaitToolOutputFixture } from "./wait-tool-output";
  ["wait-tool-output", WaitToolOutputFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "timer",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_timer from "./timer.svg";
  "timer": icon_timer,
```

## packages/nsh/ui-units.json

```json
    "components/chat/message/parts/WaitToolOutput.tsx": {
      "module": "src/ui/wait-tool-output.tsx",
      "exports": {
        "PrWatchedBody": "PrWatchedBody",
        "WaitStartedBody": "WaitStartedBody",
        "WaitListedBody": "WaitListedBody"
      }
    },
```

(`node tools/icons.mjs` writes `timer.svg`, which is committed.)

## packages/nsh/DOCUMENTATION.md

```md
| PrWatchedBody, WaitStartedBody, WaitListedBody | `components/chat/message/parts/WaitToolOutput.tsx` | `src/ui/wait-tool-output.tsx` | The schemas and wait presentation are packages/ui's (`openChamberToolEnvelope`, `waitPresentation`); `waitSubject` takes `translate` of `src/lib/i18n`. The `<ul>`/`<li>` lists are columns of rows. The script's `<pre>` is one monospaced text with its newlines. Like React each body returns several siblings; the caller supplies the column. |
```

## Lifted props

None.

## Needs from other units

- `tool-result-parts` (not written yet): `WebLinkRow` (`url`, `icon`, `primary`, `secondary`), `Actions` (`open`), `List` (`count`, `more`, children), `ListRow` (`primary`, `secondary`, `title`, `icon`), `Section` (`label`, children), with React's props.
