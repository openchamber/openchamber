# mobile-connection-headers registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileConnectionHeadersFixture } from "./fixtures/mobile-connection-headers";
  ["mobile-connection-headers", MobileConnectionHeadersFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileConnectionHeadersFixture } from "./mobile-connection-headers";
  ["mobile-connection-headers", MobileConnectionHeadersFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileConnectionHeaders.tsx": {
      "module": "src/ui/mobile-connection-headers.tsx",
      "exports": {
        "MobileConnectionHeaders": "MobileConnectionHeaders"
      }
    },
```

## packages/nsh/src/ui/icons/names.json, packages/nsh/src/ui/icons/index.ts

No new icons: `add` and `close` are registered already.

## packages/nsh/DOCUMENTATION.md

```md
| Phone connection headers | `apps/MobileConnectionHeaders.tsx` | `src/ui/mobile-connection-headers.tsx`: the custom request headers of a phone connection, a name and a masked value per header, remove and add | The browser's form validation (`required` on a half-filled header, the `pattern` of a header name and a header value) has no native counterpart: the importer's submit already refuses a header list it cannot build. `spellCheck` off has no NSH prop. The fields are wrapped in `FieldEdges` for React's `oc-raised oc-field` edge, with `bg-field-bg` for its fill. |
```

## Lifted props

None. `@/apps/mobileConnectionUi` is admitted (only `mobileInputKeyboardProps` is read; the input class is drawn with NSH classes). `@/apps/mobileRequestHeaders` is imported only as a type (`MobileHeaderDraft`), which is no runtime edge.

## Keyboard and accessibility

- The list is a `group` named by its legend (React's `<fieldset>` with `<legend>`), and reports disabled when `disabled` is set; every field and button inside is disabled with it, as a disabled `<fieldset>` disables its controls.
- Each header has a name field and a masked value field, named by their placeholders as React's `aria-label`s are. Both stay left to right in a right-to-left layout (React's `dir="ltr"`), with no capitalization and no corrections.
- Remove header is a button named "Remove header"; Enter or Space on it, or a press, removes only its own header. Add header is a button that appends one empty header with a new id.
- Tab moves name, value, remove, through the rows, then to Add header, in React's DOM order.

## Needs from importers

None: `mobile-connections-view` already passes `value`, `onChange` and `disabled`. Enter in a header field submits React's enclosing `<form>`; the importer's NSH form has no form element, so it owns submit on Enter if it wants it.

## Needs from other units

None.

## Choices

- Rows are kept by `MobileHeaderDraft.id` (React's `key`) with `Each`, so typing in one field never remakes the row and its focus; repeated parts get index-based test ids (`<testID>-header-<n>`, `-name-<n>`, `-value-<n>`, `-remove-<n>`) because an added header's id is random.
- The translated states (`-uk`, `-ar`) are rendered alone when the fixture is opened with `state=<id>` (NSH `host.params.state`, React `?state=` or `#<id>`), since one fixture has one language.
