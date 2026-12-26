# page-styles registration

Every style key that page DOM (`src/web/page/style.ts`) translates, beside the CSS that React uses for it.

## packages/nsh/harness/Harness.tsx

```
import { PageStylesFixture } from "./fixtures/page-styles";
  ["page-styles", PageStylesFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { PageStylesFixture } from "./page-styles";
  ["page-styles", PageStylesFixture],
```
