# Styles and motion

`style.ts` turns the app's `style` into CSS (`cssOf`). The keys that are not plain CSS:

| Key | On the page |
|---|---|
| numbers | pixels, except for keys without a unit such as `opacity`, `flex`, `zIndex`, `gridColumn` |
| `start`, `paddingStart`, `borderBottomStartRadius` and the like | CSS's logical properties |
| `paddingHorizontal`, `margin` and the like | their sides, and the narrower key wins |
| `direction`, `writingDirection` | the attribute `dir`, so that `rtl:` classes follow. If they differ, `dir` is the layout's and `unicode-bidi` keeps the text's |
| `numberOfLines` | one line: no wrapping and an ellipsis. More: `-webkit-line-clamp` |
| `textOverflow: "ellipsis-start"` | `direction: rtl`, as React does it. `unicode-bidi: plaintext` beside it would cut the end instead |
| `pointerEvents: "box-none"`, `"box-only"` | the attribute `data-touch` |
| `pointerEvents: "none"` on a whole page (`absolute inset-0`) | `z-index: -1`, because `pointer-events` is inherited and would restyle everything on the page. JSX may set `style` before `class`, so this is settled when the class arrives |
| `tintColor` | `color`: a tinted SVG is inline in `currentColor`, and any other image is a mask. So is an SVG with a gradient, mask, pattern or filter, which would lose its transparency in one color |
| `spring(...)` as a timing function | the engine's spring as `linear()`, with its own duration |
| `hoverStyle`, `activeStyle`, `focusVisibleStyle` and the like | a rule per state and style in a sheet of its own (`look-styles.ts`) |

`classList` adds its names after those of `class`, so they win over them. A `View` inside a `Text` is `inline-flex`, as an inline part of the sentence.

The prop `disabled` sets `data-off`, which `disabled:` classes and `disabledStyle` go by. `aria-disabled` alone does not switch them on.

**Animated values** (`createMotion`, `createAnimatedValue`) stay in Rust. `animated.ts` keeps one empty view of the engine beside the page root for each element that has one, and the player writes what it animates there to the element too (`patches/nsh/web-page-animated-values.md`). A transform beside an animated one goes along, because both end up in `transform`.

**`animateLayout`** (`motion.ts`) starts from the size that the element showed last, which a `ResizeObserver` keeps for each `View` with a ref, so it may be called before or after the change in the same turn. The size itself is animated and the neighbours follow by layout. A move without a change of size is animated only when the call comes before the change.

**The font** of text that names none is the theme's token `font-sans` with the engine's system fonts after it, and it follows the token while the page is open. The class `font-mono` ends in the system's monospaced fonts instead. The engine gives names without quotes and nothing for a system font, so `fontList` (`font.ts`) quotes them: `Source Sans 3` is not valid CSS without quotes.

**Scroll views** pass the wheel on at their end, as in React. The engine contains it instead, so a list that must not scroll what is behind it says so with the class `overscroll-contain`.

**Reduced motion** is React's: classes with `motion-reduce:` and the app's own checks decide, and nothing is switched off for all. `animateLayout` does not run.

## Rules that reach outside the page

The page's rules and the engine's elements share one document scope, so the browser tries each rule on the engine's elements too. It reads the last part of a selector before what stands around it: `.pg div:has(...)` makes every `div` of the app depend on what it holds, and `.list>*+*` makes any insert anywhere restyle everything below it. Give the last part a class or tag of the page's own, put `:not(.nsh-v,.nsh-root,#app)` before `:has()`, and write `:not(:first-child)` for `*+*`. Write `:where(.a) :where(.b)`, not `:where(.a .b)`, and a list as separate selectors: they mean the same, but only an ancestor outside the last `:where()` lets the browser skip an element at once. The trace category `disabled-by-default-devtools.timeline.invalidationTracking` names the rule behind each restyle.
