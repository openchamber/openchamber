# hook: components/chat/composer/ui/useRevealOnOpen

Port: `src/ported/components/chat/composer/ui/useRevealOnOpen.ts`. The export keeps its name and React's hook signature; the ref's type is NSH's.

## Replaced

| packages/ui | NSH |
|---|---|
| `ref: RefObject<HTMLElement \| null>` | `ref: RefObject<RevealTarget \| null>`, `RevealTarget = Pick<ViewRef, 'reveal'>`: any NSH view ref (`ViewRef`, `InputRef`, `ScrollRef`) fits |
| `ref.current.scrollIntoView({ block: 'nearest' })` | `ref.current.reveal({ vertical: 'nearest', horizontal: 'nearest', animated: false })`: `scrollIntoView`'s `inline` defaults to `nearest` and it jumps (`behavior: 'auto'`), while `reveal` animates by default |

The once-per-mount guard (`revealedRef`) and the effect timing (a passive effect after the render that opened it) are React's.

## Not ported

Nothing. `reveal` moves `<Scroll>`s; a field inside an NSH `List` is not moved by it (a `List` keeps its own scrolling, `scrollToIndex`), so a ported `ComposerContextRows` that puts its rows in a `List` needs that instead.

## Tests

`tests/ported/components/chat/composer/ui/useRevealOnOpen.test.tsx` with `useRevealOnOpen-app.tsx`: packages/ui's case (closed, open, re-render, close, open again reveals once) with the hook hosted by `useHook` and a counting reveal target instead of happy-dom's `scrollIntoView`; it also checks the options reveal gets.

## Importers in packages/ui

- `components/chat/composer/ui/ComposerContextRows.tsx` (the composing comment field, `fieldRef`)
