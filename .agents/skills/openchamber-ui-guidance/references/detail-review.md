# Reviewing the details

Choose checks by what could break. A copy icon needs a real click and a look at the text beside it. A change to all buttons also needs callers with different constraints. Keep the evidence with the work.

## Read the screen at normal size

Start with the pointer outside the view. Read the most prominent text first. If five buttons compete with the answer, decide which action advances the current task. If the first thing you see is a warning repeated on every row, find out whether one condition explains them all. Keep individual warnings where the affected rows differ.

Look down repeated rows. Compare the first letter, icon centre, text baseline, trailing values and space above each group. A short title and a two-line title should still belong to the same list. Check the actual strokes of an icon next to text. Equal SVG boxes can hide a visibly smaller mark. Correct the shared icon or its optical size before nudging one caller.

Try realistic extremes together: a long branch name, a running timer, a status badge and a narrow pane. Move across several rows quickly. The title should stay readable, actions should appear under a predictable pointer position and the active row should remain distinct from the hovered row. Check where the first scrollbar appears.

## Follow one action to its outcome

Use a real caller with a neighbouring control. Inspect rest, hover, press, pending, completion and a failed attempt followed by retry where those states exist. Include the moment feedback clears. Look for a single frame of old content, two indicators for one action, a blank button or an enabled destructive action sliding under the pointer.

| Try this | What to watch |
|---|---|
| Send a note from a chat card. Reopen the answered card. | The implicit Send label gives its space to progress and confirmation. A named choice still identifies the answer after reload. On failure the draft and retry path remain available. |
| Change an immediate setting beside an edited path, then restart the service separately. | Only the initiating control indicates progress. The path's Save action still describes the unsaved edit. A failed restart must not imply the path failed to save. |
| Copy a long path twice. | The check replaces the copy icon. The visible part of the path and its neighbour stay still. The check clears at the right time after the second click. |
| Filter an upward-opening picker down to one result, then clear it. | The search field stays under the caret. The active result stays visible. Keyboard highlight, checked value and hover are distinguishable. Escape returns focus to the trigger. |
| Move between tabs with a close icon and a changing count. | The indicator follows selection. Labels keep their baselines. Revealing Close leaves the tab and its neighbour in place. |

Repeat the risky path with Tab and the control's normal activation key. Check visible focus, the accessible name and busy or selected state. Verify who receives focus on dismissal, removal and error. Check that pointer-only actions have a reachable equivalent on touch.

## Prove a suspected shift

Record `getBoundingClientRect()` for the control, its label and its nearest neighbour before activating it. Hold pending, resolve, then let feedback clear. For a transient jump, sample on animation frames through the transition. Compare the same content with fonts loaded at the same viewport and zoom. A fixed outer width can hide a moving label. A before and after screenshot can miss the entire defect.

For feedback alone, the control and neighbour should keep the same position and size. A disclosure may move the rows below it. A picker can resize to a newly selected value. Identify the edge or text that must stay fixed and test that instead of freezing the whole layout.

Use [React Lab](../../../../tools/react-lab/README.md) for controlled states and [the full app fixture](../../../../tools/react-lab/app/README.md) for a real transcript, composer and neighbouring panels. Use synthetic data. Keep fixture work separate from the user's running app. For native window materials, inspect the packaged desktop window on an isolated stand.

## Check where the design travels

- For a shared control, inspect the default, the tightest real caller and a caller with local overrides. Search for native markup, inline styles, forced utilities, mobile rules and independent renderers listed in the [UI kit](surfaces.md). Record which paths inherit the fix and which need their own change.
- Test glass over white, dark and saturated content in the same view. Check muted descriptions and shortcuts at the brightest spot, then check the opaque fallback. For theme-wide colour changes, measure affected pairs across bundled palettes and inspect the weakest cases in context.
- Narrow the actual panel until its layout changes. Try a long translation, larger user text and RTL where geometry depends on direction. Verify the last action, full error, scroll end and focus outline remain reachable. Check motion and transparency preferences when their styles change.
- Add a behavior check for the defect where practical. A class name alone cannot prove that a button stayed still. For review findings, give the screen, reproduction, observed effect and evidence. Keep design alternatives separate from verified defects.
