# hook: components/chat/composer/ui/usePlaceholderFitsOneLine

Port: `src/ported/components/chat/composer/ui/usePlaceholderFitsOneLine.ts`. The export keeps its name, its second argument and its result; its first argument changes, since what it pointed at does not exist in NSH.

## Replaced

| packages/ui | NSH |
|---|---|
| `hostRef: RefObject<HTMLElement \| null>`, from which it finds `.cm-content` | `measure: PlaceholderMeasure \| null` (`{ text, textWidth, availableWidth }`), handed in by the unit |
| the placeholder's width: a canvas `measureText` in the content's computed `font` and `letterSpacing` | `textWidth`: a probe `<Text>` of the placeholder in the input's typography that does not wrap, its `onTextLayout` lines through the new `placeholderLineWidth(lines)` |
| the room: `content.clientWidth` less computed `paddingLeft` and `paddingRight` | `availableWidth`: the input's `onLayout` width less its horizontal padding |
| `ResizeObserver` on the content (or `window` `resize`), `document.fonts.ready` | the probe's `onTextLayout` and the input's `onLayout` fire again when the width, the font or the text changes; the unit hands in a new measure |

Kept from React: `true` until a measure arrives, no change while the room is zero or less, the result kept when it is unchanged, the measure taken in a layout effect. New: a measure whose `text` is not the current text decides nothing, since React measured the current text synchronously and the probe reports a frame later.

## Not ported, and what a user sees

Nothing is lost once the unit renders the probe. Until then (a unit that passes `null`), the composer always shows the full placeholder, React's answer before its first measure; the short placeholder never appears in a narrow composer.

## Tests

`tests/ported/components/chat/composer/ui/usePlaceholderFitsOneLine.test.tsx` with its `-app.tsx`: packages/ui's four cases (wide enough, one point short, text change at the same width, no width) with the same 7-point characters, the hook hosted by `useHook` and the measure handed in instead of happy-dom's canvas, plus a case for a measure of an earlier text.

## Importers in packages/ui

- `components/chat/composer/input/useComposerEditorActions.ts` (ported by the other composer writer to `src/ported/components/chat/composer/input/useComposerEditorActions.ts`; it passes the measure instead of the editor host ref)
