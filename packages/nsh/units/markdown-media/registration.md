## packages/nsh/harness/Harness.tsx

```tsx
import { MarkdownImageFixture } from "./fixtures/markdown-media";
  ["markdown-media", MarkdownImageFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { MarkdownImageFixture } from "./markdown-media";
  ["markdown-media", MarkdownImageFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/markdown/MarkdownMedia.tsx": {
      "module": "src/ui/markdown-media.tsx",
      "exports": {
        "MarkdownImage": "MarkdownImage",
        "MarkdownPicture": "MarkdownPicture",
        "MarkdownSource": "MarkdownSource",
        "MarkdownVideo": "MarkdownVideo",
        "MarkdownParagraph": "MarkdownParagraph"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "file-image",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_file_image from "./file-image.svg";
  "file-image": icon_file_image,
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Markdown media | `packages/ui/src/components/chat/markdown/MarkdownMedia.tsx` | `src/ui/markdown-media.tsx` | The host supplies viewport proximity, media ownership and authenticated transport. Native playback uses platform controls and a play gate for remote chat video. Browser DOM metadata, full CSS source selection, and browser clipboard/export plumbing have no direct native equivalent. |
```

## Lifted props

| Prop | Source and native contract |
|---|---|
| `media`, or `environment` on `MarkdownSource` | `chat/markdown/markdown-media-context.ts`: mode, settlement, document color scheme, connection signal, source resolution and gallery callbacks. `undefined` means no owner. Picture and paragraph pass the environment to their descendants. The host resolves only sources the runtime authorizes and retains responsibility for validating inline image bytes, batching grants, supplying platform-readable URLs, and revoking them when the connection ends. Replace the owner when its connection is renewed. |
| `linked` | `MarkdownMediaLinkContext` in `chat/markdown/markdown-media-context.ts`. Defaults to false. |
| `presentation`, `openChatLink` | `chat/markdown/MarkdownPresentationContext.tsx` and `chat/useOpenChatLink.ts`. Copy/image presentation, disabled link safety and modifier clicks use the system link opener. A plain click uses the given chat link handler; without one it uses the system opener. Supply a handler bound to the owning directory. |
| `near` | React's `useNearMedia` uses `IntersectionObserver`; set this prop when the transcript or document scroller owns the visible range. The default counts a mounted item as near. A picture uses one shared range for its sources and fallback image. |
| `matchesMedia` | React's `matchMedia`. Supply a reactive predicate for queries beyond width, height, orientation and color scheme. NSH selects a resolved picture candidate using the requested size and native pixel ratio. Its `sizes` support covers viewport, pixel and em/rem widths. |
| `runtimeRawVideoUrl`, `runtimeVideoSignal`, `refreshVideoUrl` | `lib/runtime-url.ts` and `lib/runtime-auth.ts`. The canonical raw endpoint, the active runtime's cancellation signal when there is no media owner, and a callback that refreshes and rebuilds its short-lived URL. Recovery only considers URLs with that origin/path and an `oc_url_token`. Without a callback and a connection signal, a remote load failure uses the original safe label. Abort the signal during endpoint changes and same-endpoint credential renewals. |
| `onCopySource` | React identifies rendered media via `data-oc-media-source`. The native caller can register the original sanitized source, receive the empty string for a credential-bearing source, and return a cleanup function for stale registrations. |

## Needs from other units

The landed `Button` has no native ref or press event exposing the control. `onShowPopup` receives the gallery button's surrounding view ref. Focus restoration to the actual button needs a ref forwarded by `Button`.

## Browser-only parts

`data-oc-media-label`, `data-oc-media-state`, `data-oc-media-gallery` and `data-streamdown` are DOM discovery markers. Native labels, failure text, gallery buttons and paragraph views carry the corresponding presentation without DOM attributes. `data-oc-media-srcset` and the source query marker support browser export; native source selection consumes `srcSet` and the query without serializing them for clipboard/export. Native image decoding, media errors and size callbacks replace DOM events and `<img>` attributes. The native image API does not expose a `referrerPolicy` override. The native video API does not report whether its platform controls paused the player, so resuming after recovery preserves the last reported time and playback initiated by the unit's play button. Browser inline line boxes, URL protocols and CSS media query evaluation are platform facilities; the native unit has no browser instance.

The current app grants no native network capability for arbitrary video URLs or `/api/fs/raw`. A denied remote video retains its link when credential-free. A caller of the owner adapter can provide a permitted URL for resolved media.

## React tests and native coverage

| React coverage | Native behavior test or owning boundary |
|---|---|
| No remote chat image reads, linked badges, missing sources and incomplete syntax | Remote, linked, signed and empty cases check request counts, role, name and absence of an image. |
| Settlement, lazy scroller and transcript proximity, settlement after reconnect | Fixture makes settlement and proximity true separately. No resolution starts until both permit it. The scroller margin and intersection root belong to the caller of `near`. |
| Original source metadata, sanitized sources and credentials | Native tests check the source supplied to resolve and copy, the failure label, and the empty copy source and absent link for credential-bearing input. The Streamdown sanitizer itself belongs to the Markdown renderer. |
| Document resolution, source sets, color-scheme gating, fallback while a candidate loads, alt-only fallback, relative sources | Picture cases assert the selected and fallback sources requested. The reference heights cover the empty and pending image boxes. Canonicalizing a project path, the project upload route and object URL revocation belong to the resolver. |
| Reconnect and unmount cleanup, stale async body reads and stale gallery completion | The behavior test cancels an active owner request. Owner and source identity, the connection signal and the mounted view lifetime guard publication and gallery opening in the unit. Browser `Activity` and endpoint subscriptions belong to the owner. |
| Failed document/image load, independent labels, retry after a document upload is reopened | Failure cases show the filename and failure tooltip. Upload retry and transport caching are owner behavior. |
| Gallery across parts, correct index and original copy sources, grant renewal and relay download behavior | Native tests check press, Return and Space, selection index, gallery count, original filename, and resolve arguments on gallery refresh. The host owns shared galleries across parts and relay reads. |
| Group only fully decoded image-only paragraphs | Ready and waiting paragraphs check the mounted row and the labels before decoding. |
| Remote video preload, bare clip recognition, local video metadata gating, signed URL recovery, foreign URL rejection and same-runtime renewal | Fixtures render remote, local, linked, pending, unavailable and bare clip cases. Native tests check the pending and unavailable labels and bare chat prose. There is no headless video-error driver for retry and playback position. |
| Server path grants and limits, VSC workspace bridge, runtime renewal, relay transfer, and real Markdown document or assistant renderer integration | Those assertions depend on the React owner, renderer or runtime bridge. The native unit's test inputs stop at the owner and parser boundary. |
