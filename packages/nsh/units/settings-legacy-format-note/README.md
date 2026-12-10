# Settings legacy format note evidence

`rtl-gtk/` is the native Linux evidence for `d682019bbd` plus the measured writing-direction correction. Each theme preserves the Chromium and GTK comparison inputs, the strict comparison output, the measured text fragments and positions, and the uncropped GTK screenshot. The normalized inputs group the measured native text by its React text owner; the fragment comparison also checks the measured runs separately. Both themes match all 21 controls and 5 texts with zero hints.

`compare.*` and `gtk.*.layout.json` at the unit root are the earlier baseline, before the writing-direction correction. The headless tests cover visibility, localization, tooltip placement, accessibility, styling and icon order. The real GTK snapshot test also checks wrapping heights, because headless font measurement wraps the wide note too early.
