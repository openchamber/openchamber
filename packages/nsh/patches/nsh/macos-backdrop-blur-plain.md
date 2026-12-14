# macOS: a `backdropFilter` blur is a plain blur with or without a mask

Patch: `macos-backdrop-blur-plain.patch` (nsh-platform-macos 0.9.0).

## Why

NSH 0.9.0 draws a `backdropFilter` blur two ways (`backdrop_kind` in `visual.rs`). With a `maskImage` on the view it is a `PlainBlur`: an `NSVisualEffectView` whose layers `strip_material` reduces to the backdrop layer's `gaussianBlur` filter at the CSS radius, with the material's fill and tint layers hidden. Without a mask it is a `MaterialBackdrop`: the popover material, which blurs by a radius of AppKit's choosing and tints. Both get the view's frame and corner radius the same way (`set_backdrop`: `decor::set_corners` and `masksToBounds` on the backdrop view's layer).

So a blur looked like CSS only under a mask, and the app put a solid `maskImage: "linear-gradient(#000, #000)"` on every blurred popup to get it. A mask covers the whole view's layer (`set_masks`), shadows included, and a gradient mask is a plain rectangle: the outer shadow was cut to the box and showed only between the rounded corner and the box's square corner, as dark squares at the bottom corners of every dropdown. The same mask hid the half-point edge ring drawn outside the box and the tooltip's arrow.

The patch makes every `backdropFilter` blur a `PlainBlur`, so the app needs no mask for it. `masked` had no other use and is gone from `backdrop_kind`. An explicit `macos={{ backdrop }}` material stays an `NSVisualEffectView` of that material, and glass is unchanged. The material blur is reachable only through `macos={{ backdrop }}` now.

`strip_material` keeps the blur: it keeps the backdrop sublayer's filters named `gaussianBlur`, sets `filters.gaussianBlur.inputRadius` to the CSS radius and hides only leaf sublayers that are not the backdrop. Where AppKit's layers are not what it expects (no `gaussianBlur` filter on a backdrop layer), it leaves them alone and the view stays the plain material.

## Test

`an_explicit_backdrop_wins_then_glass_then_the_blur` expected an unmasked rounded blur to be `Material`; it now expects `Plain` for every blur without an explicit material or glass.

## Verified

A reviewer ran `cargo check` and the crate's visual tests (12 of 12 passed) on macOS, against a v0.9.0 source archive with this patch applied. The test command needs a source archive: the published crates lack `examples/gallery`, whose font a test in `text.rs` includes, so the test build does not compile from them alone.

Still to be looked at on a Mac: a dropdown over busy content blurs at its radius with rounded corners, and its shadow goes all the way around the rounded outline.

iOS makes the same choice in its own crate: [`ios-backdrop-blur-plain.patch`](ios-backdrop-blur-plain.md).
