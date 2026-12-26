# Animated values reach elements of the page

`createMotion` and `createAnimatedValue` are evaluated in Rust, once per frame,
and the browser player writes them to views of the engine only (`op_a`). A value
derived from others cannot be read from JavaScript at all, so a part of the app
drawn as page DOM (`web-page-seam.md`) had no way to show one.

`follow(node, element)` on the seam makes the player write what it animates on
the engine's view `node` to `element` as well, until it is given `null`.
`packages/nsh/src/web/page/animated.ts` keeps one empty view of the engine for
each element with an animated style.

Without a page layer nothing calls it and nothing changes.

Drop this patch together with `web-page-seam.patch`.
