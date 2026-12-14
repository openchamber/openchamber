# Enrolment request registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { EnrolmentRequestFixture } from "./fixtures/enrolment-request";
  ["enrolment-request", EnrolmentRequestFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { EnrolmentRequestFixture } from "./enrolment-request";
  ["enrolment-request", EnrolmentRequestFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/sections/account/storage/EnrolmentRequest.tsx": {
      "module": "src/ui/enrolment-request.tsx",
      "exports": {
        "EnrolmentRequest": "EnrolmentRequest"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Enrolment request | `sections/account/storage/EnrolmentRequest.tsx` | `src/ui/enrolment-request.tsx`: typed approval, optional QR action, comparison choices and decline | The native field takes the printed label as its accessible name. The shared Input does not expose label-click focus, native length enforcement, or a keep-focus submit option. |
```

## Lifted props

None. The request and its actions already come from the caller in React. The import from `@/lib/account/storage` carries only the request type.

## Needs from other units

`src/ui/input/input.tsx` needs to expose `maxLength`, `submitBehavior`, and a focus ref. The card caps a pasted or appended draft at 16 UTF-16 code units and rejects overflow edits that would change an existing suffix. Native length enforcement still needs the editor to handle the caret and selection. A focus ref lets a click on the printed label focus the field. `submitBehavior="submit"` keeps keyboard focus on the input after Return. Browser `id`, `htmlFor`, and `spellCheck` are not used; the shared Input provides the accessible name and disables native autocorrection and autofill.

## Fixture coverage

The fixture uses the real Ukrainian catalog in both lanes. Requests and match results come from props. Code entry and approval errors are local state in React; `interactions.json` reaches them by editing and submitting. The fixture supplies a successful or failed approval and a set of match choices through the action callbacks. The scanner belongs to the caller, so its fixture checks one callback without opening a scanner. There are no adjacent React tests for this module.

The pending-approval case drives the caller's real `busy` prop while the fixture approval promise is open. Its native assertions capture the exact submitted code, disabled actions during the request, and cleared code after a successful result. Both fixtures use only fake codes.
