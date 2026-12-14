# Mobile walkthrough screen registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MobileWalkthroughScreenFixture } from "./fixtures/mobile-walkthrough-screen";
```

```tsx
  ["mobile-walkthrough-screen", MobileWalkthroughScreenFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MobileWalkthroughScreenFixture } from "./mobile-walkthrough-screen";
```

```tsx
  ["mobile-walkthrough-screen", MobileWalkthroughScreenFixture],
```

## `packages/nsh/ui-units.json`

```json
    "apps/MobileWalkthroughScreen.tsx": {
      "module": "src/ui/mobile-walkthrough-screen.tsx",
      "exports": {
        "MobileWalkthroughScreen": "MobileWalkthroughScreen"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "arrow-left",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_arrow_left from "./arrow-left.svg";
```

```ts
  "arrow-left": icon_arrow_left,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| `MobileWalkthroughScreen` | `packages/ui/src/apps/MobileWalkthroughScreen.tsx` | `src/ui/mobile-walkthrough-screen.tsx` | Preserves the mobile contents, reading, generation and blocker flow with results from the review owner. The native options trigger reports expansion and opens a dialog. |
```

## Lifted props

- `review` is the scoped controller from `useWalkthroughReview`. The host owns reads, generation, revisions, model capability, active stops and scroll requests. Without it the screen renders the settled model-unavailable empty state.
- `walkthroughState` is the result of `useWalkthroughReviewedFiles`. The host owns persisted marks and scope gating. Without it there are no reviewed files or collapsed stops.
- `commentOrigin` is the result of `diffCommentOriginFromTarget`; the stream uses it to scope inline comments.
- `blockedText` and `regenerateBlockedText` come from `useWalkthroughBlockedText`; the blocker receives the controller's callable provider list alongside its reason.
- `onExport` and `onOpenGuide` reach the host's file export and approved guide opener through `walkthrough-controls`.

## Needs from other units

- The five walkthrough child units own their respective controls, progress display, stop rows and diff rendering. The page itself has no adjacent React test.
- Native Shell has no `aria-haspopup` field. The More control reports expansion and its overlay supplies the dialog role and title.
- Header dimensions come from the native `mobile-header` constants. This screen is shared by hosted mobile and Capacitor; web desktop and Electron use the context panel, and VS Code does not mount this full-screen mobile view.
