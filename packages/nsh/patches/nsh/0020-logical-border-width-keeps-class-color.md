# core: An inline logical border width keeps the class's border color

A style that sets `borderStartWidth` or `borderEndWidth` recorded `currentColor` as the default of that logical side's color (`borderStartColor`, `borderEndColor`). Logical colors resolve over the physical ones in `apply_direction`, so the default hid a `border-*` color class on the same node: `class="border-red-500"` with `style={{ borderEndWidth: 1 }}` drew the end side in the text color. CSS keeps the color `border-color` gave the side; `border-inline-end-width` does not touch it.

The default now goes to `borderColor`, as it already does for a class's `border-e` and for an element's inline width (`Declaration::lower`). Defaults apply before the classes, so a class's color wins and a side without one is still the text color. A logical color set in the style itself still resolves over the physical sides.

In OpenChamber the sidebar's half-point end edge (`border-oc-edge-strong` with `borderEndWidth: 0.5`) drew in the foreground color, `#262521` light and `#ebe7dc` dark, where React draws `#eae7e3` and `#1f1d1d`.

`a_logical_border_width_in_a_style_keeps_the_class_border_color` in `core/tests.rs` covers both cases.
