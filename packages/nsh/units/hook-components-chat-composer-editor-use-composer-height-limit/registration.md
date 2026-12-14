# hook: components/chat/composer/editor/useComposerHeightLimit

Port: `src/ported/components/chat/composer/editor/useComposerHeightLimit.ts`. The export keeps its name and result (`number | null`); its options keep `active`, `disabled`, `maxLines` and `boundGapPx` and trade `hostRef` and `boundSelector` for `layout`. The arithmetic is packages/ui's `heightLimit.ts` (`getComposerHostHeightLimit`), imported unchanged as a shared module.

## Replaced

| packages/ui | NSH (`layout: ComposerHeightLayout \| null`) |
|---|---|
| `hostRef` + `querySelector('.cm-content')`, `'[data-chat-input="true"]'`, `'.cm-scroller'`; a missing part leaves the limit as it was | `layout: null` until the unit has laid out its parts; the limit stays as it was |
| `getComputedStyle(content).lineHeight` | `layout.lineHeight`: the input's typography (the native composer's `COMPOSER_LINE_HEIGHT`, 21) |
| `editor.offsetHeight`, `scroller.offsetHeight` | `layout.editorHeight`, `layout.renderedScrollHeight`: the chat input box's and its text view's `onLayout` heights |
| `boundSelector` + `closest()`, the bound's child holding the composer, `bound.clientHeight`, `branch.offsetHeight`, `host.offsetHeight` | `layout.bound` (`boundHeight`, `branchHeight`, `hostHeight`) from those views' `onLayout`, present only where the composer sits under a bound (React: a selector that found one) |
| `ResizeObserver` on content, editor, scroller, branch and bound | a new `layout` (a layout event of any of those views) measures again |

Kept from React: no limit while inactive or disabled, nothing changes while a part is unmeasured or the line height is not a positive number, an unchanged limit does not re-render, the measure runs in a layout effect.

## Not ported, and what a user sees

Nothing, once the unit hands in its layout. The mobile composer's bound (`[data-composer-bound]`, `MOBILE_COMPOSER_BOUND_GAP_PX`) needs the ported mobile shell to report the bound view and the composer's branch in it; a unit that leaves `bound` out caps dictation at the lines' limit only, so on a short phone screen the dictating composer can grow past the space above the keyboard where React stops it.

## Tests

`tests/ported/components/chat/composer/editor/useComposerHeightLimit.test.tsx` with its `-app.tsx`, written from the source (packages/ui's `composerHeightLimit.test.ts` covers `heightLimit.ts`, which the shared-module sweep runs): inactive, the lines' limit with the chrome, a roomy, tight and crowded bound with the gap, the last limit kept while unmeasured or without a line height, and disabling or deactivating.

## Importers in packages/ui

- `components/chat/composer/input/useComposerEditorActions.ts` (dictation's height; ported by the other composer writer to `src/ported/components/chat/composer/input/useComposerEditorActions.ts`, which passes `layout` instead of `hostRef` and `boundSelector`)
