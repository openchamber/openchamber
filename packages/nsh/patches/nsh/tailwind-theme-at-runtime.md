# tailwind: Let an app change its Tailwind theme while it runs

`nsh.json`'s `"tailwind"` reaches the core once, at startup. An app with a setting for the size of its interface has no way to apply it: `fontScale()` is the system's, read-only and only for text, while the web scales everything given in `rem` by the root element's font size.

This adds `set_tailwind_theme` to `nsh-core` (and to `ModuleCx`, for an app's module that exports it to JS). The object has the shape of `nsh.json`'s `"tailwind"` and lies over it; a later one replaces it, and `None` gives the app's own theme back. Every class on screen is resolved again, on views, their parts and components. No view is made again, so focus, selection and scroll positions stay.

`rem` now scales what Tailwind's default theme gives in `rem`: the spacing step, text sizes, radii and containers. It used to reach only arbitrary values such as `p-[2rem]`, so `text-sm` stayed at 14 points at any `rem`. Breakpoints keep 16 points, as media queries do in CSS. An app that already sets `rem` in `nsh.json` gets this too; values it gives itself, such as its own `radius`, stay in points.

`pxText` scales text sizes and line heights written in `px` (`text-[13px]`, `leading-[18px]`), and `pxLeading` gives single line heights their own value. An app that copied computed sizes from a web page needs this: there they came from `rem`. Other lengths in `px` stay as they are.

Replacing the theme also resolved only views' classes before: components' classes were missed, which nobody saw while the theme came before the first component.

The core's tests cover the scaled scales, the layers and a view resized by a new theme.
