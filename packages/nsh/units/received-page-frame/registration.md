# received-page-frame registration

### packages/nsh/harness/Harness.tsx

```ts
import { ReceivedPageFrameFixture } from "./fixtures/received-page-frame";
  ["received-page-frame", ReceivedPageFrameFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReceivedPageFrameFixture } from "./received-page-frame";
  ["received-page-frame", ReceivedPageFrameFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/sharePages/received/ReceivedPageFrame.tsx": {
      "module": "src/ui/received-page-frame.tsx",
      "exports": {
        "ReceivedPageFrame": "ReceivedPageFrame"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| received-page-frame | `components/chat/sharePages/received/ReceivedPageFrame.tsx` | `src/ui/received-page-frame.tsx` | The host supplies the isolated WebView shell, its locked-down document, and the answer API. The frame handles initialization, confirmation, review and sending. The WebView has no native iframe accessibility role; it keeps the page title as its name. `ReceivedPageFrame.test.tsx` has a native counterpart for every case. |
```

## Lifted props

- `shell`: the outputs of `buildReceivedPageShell` and `lockDownReceivedDocument`, plus `SHARE_HOST_SOURCE`, from `receivedPageDocument.ts`. The caller prepares the trusted shell for the current theme and passes the latest locked-down document, including the saved answer. The React `html` prop stays in the contract as the source for preparing that document. The frame sends it once on load, then only sends `init` on changes to answer, answerability or locale. Without these outputs there is no document to display and no incoming message is accepted. Raw shared HTML is never loaded as the WebView shell.
- `surface`: optional shell transport. The default is an incognito WebView with JSON `postMessage` in both directions. The headless fixture supplies the same load and message callbacks without needing a WebView process. The React fixture sends messages from the real iframe and redirects only its fixture answer requests.
- `answerReceivedPage`: `answerReceivedPage` from `lib/received-pages/api`. When absent, sending fails through React's localized send-failure result.

## Interactions

- Confirmation opens on an unverified link submission. It is named "Send this answer?", with "Cancel" focused and "Send" next in Tab order. Enter activates the focused button; Escape closes without sending. The shared dialog owns its close button and focus restoration.
- The review's "Send answer" and "Edit" are buttons in that Tab order. Enter or Space activates the focused button. An invalid draft disables Send only; posting shows the spinner and disables both. Confirmation and posting are reached by the scripts in `interactions.json` so a modal or pending request does not block the other starting states.
- The Arabic RTL case can also run with translated controls using `frameLocale=ar` in the corresponding fixture.

## Needs from other units

- `answer-review-view`: `AnswerReviewView` owns the review prose, individual form rows, validation alert and Technical details disclosure. Its fixture needs shared per-row IDs, including an ID for the disclosure, before the layout comparer can pair those texts individually inside the frame. The frame test drives the disclosure by its visible text.
- The host still needs an NSH variant of `receivedPageDocument.ts`. It must keep React's network, navigation and user-activation protections, and forward only validated shell messages via `window.nsh.postMessage`. Incognito alone does not provide that isolation. The NSH app will also need an HTML WebView capability before mounting the live page.
