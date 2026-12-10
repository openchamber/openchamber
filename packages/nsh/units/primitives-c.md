# P–Z primitives

The native fixtures and headless behavior tests cover Radio, Switch, Skeleton,
Spinner, PauseClock, Tooltip, RowTooltip, Select, ScrollableOverlay, ScrollShadow,
ResizableSidebarColumn, ProviderLogo, StatusImage, Text, Textarea, Toaster,
SortableTabsStrip and UpdateDialog.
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
- SortableTabsStrip uses NSH's native tab list and indicator. The fixture
  exercises selection, close, keyboard navigation, the desktop context menu,
  single-drop reorder in both directions and drag-out handoff in a fitted row.
- UpdateDialog takes runtime actions and updater state from its caller. The
  headless tests exercise download, restart, progress, accepting or rejecting
  an idle install, cancellation, web reconnect dismissal, permissions,
  OpenCode version blocking, the mobile download URL, stable release-note
  expansion and same-night Canary builds.

## Layout comparisons

Eleven fixtures have no layout hints in either theme. The others have the same
hint count in both themes: ProviderLogo (1), Toaster (2), StatusImage (7),
Switch (10), SortableTabsStrip (41) and UpdateDialog (27). The layouts match all
35 tagged tab-strip controls and all four tagged dialog controls. The unit dump
also collects concatenated React text on tagged wrappers, while NSH reports
its separately laid-out text nodes. The gallery has the comparison logs and
paired detail crops.

## Verification gaps

- The AppKit gallery uses a per-worktree host binary in `.nsh/target`. The
  capture validated both live process paths for each fixture and their SHA-256
  against the finished binary, and checked that the depfile names the worktree's
  generated macOS host and app crate. The original shared-target captures were
  superseded. The batch used executable SHA-256
  `13d914e88b21729a8b0f7112e02575650fffbf172920617c9b371b2d252cb798`;
  the targeted recapture of PauseClock, SortableTabsStrip and UpdateDialog used
  `5e39701dfd7420dca4d53679442caa083de7497e095a174a1aae48612cbcdb8a`.
- The headless dump does not apply thumb transforms to bounds, so Switch
  reports offsets at 12 or 16 points even when the transform is configured.
- The provider logo uses a tinted image. The native tree has no comparable
  background fill for the React CSS mask. In both AppKit themes, StatusImage
  loads the blue thumbnail and draws both error fallbacks. The Retry button
  border is softer than in React.
- Sonner's measured text and cancel-button positions differ by 1.11 points in
  the static layout comparison. The visual comparison is in the gallery when
  both captures are available.
- The Text fixture compares static and settled states. The glitch and
  per-letter hover animations have separate headless cases and lack paired
  captures.
- Textarea uses NSH's multiline input. Inline emoji selection is not ported.
- PauseClock's paired snapshots pin the first spinner frame. Its headless
  test advances the clock separately and checks that nested pauses stay paused.
- SortableTabsStrip uses a native spring for indicator travel. React's
  press nudge, moving sibling previews, drag edge autoscroll and distinct
  non-composited indicator are not ported. Touch drag and physical wheel,
  middle button and double-click behavior are not proven on a device.
- The tab strip's native selected pill has a softer edge and its folder
  prefix shares the label's color. UpdateDialog uses a cloud icon for its
  heading and omits the download glyph from the primary action; its native
  rich text uses different heading, bullet and spacing styles.
- UpdateDialog uses native rich text for release notes. The fixture does not
  connect to a packaged updater, install a server package or reload it.
- Full variant, interaction, accessibility and RTL parity is unverified across
  the group. The AppKit window's rounded outer corners are capture chrome.
