# hook: components/chat/composer/ui/useAutocompleteSelectionScroll

Port: `src/ported/components/chat/composer/ui/useAutocompleteSelectionScroll.ts`. The export keeps its name, arguments and return shape; the ref types are NSH's.

## Replaced

| packages/ui | NSH |
|---|---|
| `itemRefs: RefObject<(HTMLDivElement \| null)[]>` | `itemRefs: RefObject<(AutocompleteItemTarget \| null)[]>`, `AutocompleteItemTarget = Pick<ViewRef, 'reveal'>`: the rows' NSH view refs |
| `itemRefs.current[i].scrollIntoView({ block: 'nearest' })` | `reveal({ vertical: 'nearest', horizontal: 'nearest', animated: false })`: `scrollIntoView`'s `inline` defaults to `nearest` and it jumps, `reveal` animates by default |
| `listRef: RefObject<HTMLElement \| null>` for `ScrollableOverlay` | `listRef: RefObject<ScrollRef \| null>` for the list's `<Scroll>` |

The keyboard request counter (`onKeyboardNavigate` reveals the same row again after the user scrolled away) and the layout-effect timing are React's.

## Not ported

Nothing. `reveal` moves `<Scroll>`s: a ported autocomplete that renders its rows in an NSH `List` needs the list's `scrollToIndex` instead, since a `List` keeps its own scrolling. The native composer's own suggestion list (`src/ui/composer/Composer.tsx`) is a `<Scroll>`, so its rows fit.

## Tests

packages/ui has none. `tests/ported/components/chat/composer/ui/useAutocompleteSelectionScroll.test.tsx` with its `-app.tsx`, written from the source: the selected row is revealed on mount, on each move and on a keyboard step at the same index; a row without a ref reveals nothing.

## Importers in packages/ui

- `components/chat/FileMentionAutocomplete.tsx`
- `components/chat/CommandAutocomplete.tsx`
- `components/chat/SkillAutocomplete.tsx`
