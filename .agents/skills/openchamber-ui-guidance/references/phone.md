# Phone UI

- Keep top controls under the same thumb position across screens and drawers. Use `MOBILE_HEADER_CLASS`, `MOBILE_HEADER_BUTTON_CLASS` and `MOBILE_HEADER_TITLE_CLASS` from `components/ui/mobileHeader.ts`. Preserve the 44px bar, 36px round buttons centred 26px from the edge and title start at 56px (at 100% text size). A surface that opens with this bar pads its top with `--oc-mobile-header-top`, never with the plain safe area. A header with a second line under its title adds `MOBILE_HEADER_TWO_LINE_CLASS`. Use `arrow-left` for back and `close` for close.
- List rows take 44px minimum (`min-h-11`), other touch targets at least 36px. Measure with touch emulation via `scripts/perf/cdp.mjs`. Mouse mode misses touch styles. Use a device for changes that depend on keyboard timing, camera input or native gestures.
- Dialogs are bottom sheets. Picking values and searching use `MobileOverlayPanel` and `MobileSheetList` with flat rows and search, medium-weight captions and a reserved slot for the selection check. Keep 2 to 5 actions in a dropdown. Use horizontal `more`.
- No hover tooltips. Label actions unless their icons explain themselves. If 3 labels overflow, drop the most familiar icon's label. Use a long press only to duplicate an action or guard a dangerous one, because nothing on screen hints at it. Keep important actions visible through More.
- Preserve the compact phone editor and diff layouts. Keep editor find to one row without options or replace, and omit the diff whitespace toggle. Clear hidden options from wider layouts so they stop affecting results.
- Keep the full file name first. Truncate the muted folder line below it first.
- Label the scope of figures. A loaded session tail cannot give session totals. Compact token counts like `13.7M`.
