# iOS: a `backdropFilter` blur is a plain blur with or without a mask

Patch: `ios-backdrop-blur-plain.patch` (nsh-platform-ios 0.9.0). The iOS half of [`macos-backdrop-blur-plain.patch`](macos-backdrop-blur-plain.md), which has the reason the app's popups carry no mask.

## Why

NSH 0.9.0 draws a blur as a `PlainBlur` (the CSS radius, no tint) only when the view has a `maskImage`. Without one it is a `UIVisualEffectView` of a system material, held at a fraction of its strength by `blur_animator`, which tints. Without this patch, taking the solid masks off the popups would tint every one of them on iOS.

The patch makes a blur plain unless the view picks a material with `ios={{ backdropMaterial }}`. The app picks none. The default, `ultraThin`, cannot be told from no choice, so an explicit `ultraThin` is plain too; the other materials keep the system blur, and keep turning plain under a mask. Glass still takes the blur's place where UIKit has it.

## Test

`a_blur_is_plain_unless_the_view_picks_a_material` checks the choice.

## Unverified

Written without a compile or a run: the crate, its test and the look on a simulator or device are still to be checked.
