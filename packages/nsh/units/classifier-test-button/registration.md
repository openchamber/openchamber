## `packages/nsh/harness/Harness.tsx`

```tsx
import { ClassifierTestButtonFixture } from "./fixtures/classifier-test-button";
  ["classifier-test-button", ClassifierTestButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ClassifierTestButtonFixture } from "./fixtures/classifier-test-button";
  ["classifier-test-button", ClassifierTestButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/classification/ClassifierTestButton.tsx": {
      "module": "src/ui/classifier-test-button.tsx",
      "exports": {
        "ClassifierTestButton": "ClassifierTestButton"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| ClassifierTestButton | `packages/ui/src/components/sections/classification/ClassifierTestButton.tsx` | `src/ui/classifier-test-button.tsx`: tests the current, draft, or saved endpoint and announces the translated outcome | The host supplies the test operation, target directory, and translated classifier source names. NSH has no `status` role; the report uses a polite live region. The provider page's Save and API format controls belong to that page. |
```

## Lifted props

- `testClassifier` supplies the asynchronous `@/lib/routing/routingApi` result. The host receives the draft, directory, saved-endpoint flag, and an abort signal. Without an adapter, a test reports the unavailable result.
- `directory` supplies `ClassificationTarget.directory` from `classification-target.ts`. It defaults to `undefined`, as the React context does.
- `classifierSourceNames` supplies the localized names returned by `useClassifierSourceName` in `classifierSources.ts`, keyed by source. An absent name displays as an empty provider string, as when the React hook returns `null`.

## Needs from other units

- `./settings-section` exports `SETTINGS_HELPER_CLASS` for the status paragraph. The shared `./button` supplies the outline button's hover and press colors and native activation. Keyboard-visible focus uses its hover fill.

## Fixtures

The fixture uses the French catalog, with narrow and RTL frames. `initialTestState` restores a running test or a prior result in the NSH fixture. The React fixture starts the real button and stubs its test API response by directory. The interaction plans exercise the NSH unit from idle without a seeded result.

The adjacent provider-page test covers both custom formats and checks the corresponding Save requests. The NSH button test checks the draft values forwarded for both formats and the saved endpoint flag. Model and format controls, saving, Gemini availability, and administrator pins are covered by the provider page.
