# web-search-results registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WebSearchResultsFixture } from "./fixtures/web-search-results";
```

```tsx
  ["web-search-results", WebSearchResultsFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WebSearchResultsFixture } from "./web-search-results";
```

```ts
  ["web-search-results", WebSearchResultsFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/message/parts/WebSearchResults.tsx": {
      "module": "src/ui/web-search-results.tsx",
      "exports": {
        "WebSearchResults": "WebSearchResults"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| Web search results | `chat/message/parts/WebSearchResults.tsx` | `src/ui/web-search-results.tsx`: a list of result links (`chat-external-link`): the site's favicon, or the globe when it fails or the URL has no origin; the title or the host, truncated; host and published date (`dateToLocaleDateString` of `src/lib/i18n/intl`, the user's locale); the snippet on two lines at most; "No results found."; the provider line | `loading="lazy"` and `referrerPolicy` of the favicon `<img>` (NSH images load when shown and send no referrer header of their own) |
```

## Lifted props

- `providerName?: string | null` ← `stores/useWebSearchStore.ts`: the provider's name from the ready snapshot; absent, the provider ID, as React shows while the store is not ready or does not list the provider.

## Needs from other units

- chat-external-link: `ChatExternalLink` with `href`, `class`, `testID` and children, a `link` role.
