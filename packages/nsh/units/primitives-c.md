# P–Z primitives

The native fixtures and headless behavior tests cover Radio, Switch, Skeleton,
Spinner, PauseClock, Tooltip, RowTooltip, Select, ScrollableOverlay, ScrollShadow,
ResizableSidebarColumn, ProviderLogo, StatusImage, Text, Textarea and Toaster.
The toast helpers use the same stack. Slot has tests for prop and press
composition; callers pass a render function because NSH cannot clone an element.
The popup-side, calendar preferences and update progress helpers have their own
headless tests.

## Native implementations

- Select uses the native listbox for focus, typeahead, navigation and disabled
  options. The candidate NSH patch adds Control+N/P. It has not been applied or
  tested in the pinned runtime.
- Tooltip and RowTooltip use NSH hints. Their touch behavior uses an explicit
  long-press handler.
- ScrollShadow tracks native layout and scroll events. ScrollableOverlay uses a
  native scrollbar and shares the shadow geometry.
- ScrollableOverlay is vertical. The React DOM-specific scrollbar behavior and
  the React hook's detach and reconnect cases have no direct test counterpart.
- ResizableSidebarColumn uses PanResponder and focus-scoped key bindings.
- Toaster uses NSH's stacking and swipe behavior with a timer that wakes during
  transitions or when an item expires. ProviderLogo takes upload and extension
  image data from its caller. StatusImage listens for native image events.

## Verification gaps

- The headless dump does not apply thumb transforms to bounds, so Switch
  reports offsets at 12 or 16 points even when the transform is configured.
- The provider logo uses a tinted image. The native tree has no comparable
  background fill for the React CSS mask. StatusImage's ready and failed image
  events need a real window or a headless failure injection.
- Sonner's measured text and cancel-button positions differ by 1.11 points in
  the static layout comparison. The visual comparison is in the gallery when
  both captures are available.
- The Text fixture compares static and settled states. The glitch and
  per-letter hover animations have separate headless cases and lack paired
  captures.
- Textarea uses NSH's multiline input. Inline emoji selection is not ported.
- PauseClock has native behavior tests. The shared reference stand refused its
  new capture because the stand's code changed after startup.
- SortableTabsStrip and UpdateDialog are not ported. Full variant, interaction,
  accessibility and RTL parity is unverified across the group.
