# Plan view

## packages/nsh/harness/Harness.tsx

```tsx
import { PlanViewFixture, planViewVariants } from "./fixtures/plan-view";
  ["plan-view", PlanViewFixture],
  ...planViewVariants,
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { PlanViewFixture, planViewVariants } from "./plan-view";
  ["plan-view", PlanViewFixture],
  ...planViewVariants,
```

## packages/nsh/ui-units.json

```json
    "components/views/PlanView.tsx": {
      "module": "src/ui/plan-view.tsx",
      "exports": {
        "PlanView": "PlanView"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "loop-right-ai",
  "volume-up",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_loop_right_ai from "./loop-right-ai.svg";
import icon_volume_up from "./volume-up.svg";
  "loop-right-ai": icon_loop_right_ai,
  "volume-up": icon_volume_up,
```

## packages/nsh/DOCUMENTATION.md

```md
| Plan view | `components/views/PlanView.tsx` | `src/ui/plan-view.tsx`: rendered and editable plans, their toolbar, save queue, and send dialogs | The owner supplies project plan data and runtime actions. The native editor does not expose CodeMirror's gutter interaction contract. See `units/plan-view/registration.md`. |
```

## Lifted props

| Prop | React owner |
|---|---|
| `document` | `fetchProjectPlan`, `observeProjectContext`, `createFileContentPoller`, and `watchFileOnScreen` report loading, failure, and ready snapshots. The ready key identifies the runtime and plan, so an old save cannot alter the current editor. A clean editor adopts fresh text; edits and their save revisions are local. |
| `parsePlanMarkdown` | The existing title and body parser in `projectContextApi`. |
| `savePlan` | `useProjectContextStore.savePlan`; reject on a failed save. The view debounces checks and serializes saves by plan. |
| `onRegisterOpenPlan` | `registerOpenPlan` connects the project plan move operation to the editor hold and flush contract. |
| `defaultMode`, `onModeChange` | The persisted preview/edit preference. The view opens a heading-only document in edit independently of this preference. |
| `projectDirectory` | `useEffectiveDirectory`, the current session, and project selection provide the fallback project root. The saved plan's own project takes precedence. |
| `canCreateWorktree`, `isManagedChatPlan` | `useGitStore` answers whether the target is Git-backed; `CHAT_DRAFT_PROJECT_ID` identifies the managed chats project that cannot send a plan. |
| `parallelRunOff`, `inPanelHeader` | Phone run availability and the context panel header slot. |
| `progress`, `entryActions` | Project plan link, `usePlanActions` and `useSessionKnowledgePins`. The owner supplies actions except Move, with their disabled states and matching pin label and icon. |
| `showMessageTTSButtons`, `isTTSPlaying`, `playTTS`, `stopTTS` | Configuration and `useMessageTTS` playback. |
| `confirmPlanSend` | `loadMagicPrompts`, `planSendPrompt`, session creation, `createWorktreeSessionForNewBranch`, `resolveExecutionForDirectory`, selection restoration and `sendMessage`. The owner invokes `routeToChat` at the navigation step, links the saved plan, and arms the goal only for Implement. Return true when the send completed; false leaves the dialog open. |
| `runOnSeveralModels` | `loadMagicPrompts` and `openPlanInParallelComposer`, with the saved plan's project, full document, and isolation flag. |
| `documentAssets`, `previewError` | `useMarkdownLocalAssets` supplies local image and link resolution. The native error boundary also handles actual markdown render exceptions. |
| `editorFontSize`, `editorLabels`, `editorBlockWidgets`, `lineSelection`, `onEditorSelection` | Configured editor font, search labels, and comment controller state. Native comment blocks and line highlights can be passed; CodeMirror extensions, DOM gutter elements and pointer-drag callbacks have no equivalent in this editor API. |

## Needs from other units

- `SimpleMarkdownRenderer` forwards the document asset resolver, properties frontmatter mode, file-reference option and diagram preview option. `ContextPanelHeaderToolbar` owns transferring its content to the registered slot.
- `FilePreviewCommentMenu` needs a native anchor and selection contract for comment gestures in the preview. The React `containerRef` points to a DOM element, which cannot be passed to NSH.
- `PlanTodos` owns plan checklist state and interactions. `TodoSendDialog` owns selected model, variant and agent, goal checkbox, popup focus, and send availability.

## React test coverage

`PlanView.vitest.tsx` checks clean adoption of agent/file changes and keeping dirty text, preview title removal and editing empty plans, the target and data given to parallel runs, the absent phone action, and the goal option on Implement only. The native tests assert editor values and exact saved text, visible content, the parallel request data, the actual menu and the goal checkbox.

The native fixture drives document snapshots through the lifted loader. The React fixture mounts `PlanView` against a fixture project and returns matching file and project data through its API. A renderer exception is handled by the boundary; the reference fixture has no deterministic way to force the real markdown renderer to throw.
