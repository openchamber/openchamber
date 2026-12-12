# Fade overlay scrollbars during mode changes

`Scrollbar` used to snap to its target whenever its mode was `always`, even if the app supplied a duration. Mode now controls visibility, and `motion` controls how the bar gets there. A `fade` changes opacity with CSS `ease` in both directions and keeps the thumb in place. `slideAndFade` retains its own curves. Reduced motion still snaps. A bar hides immediately when the content fits so a full-height thumb never flashes.

OpenChamber supplies 200 ms for both directions and holds `always` for 1000 ms after pointer leave. The overlay starts fading as soon as that hold ends. `motion.idle` still controls the hold after scrolling and dragging, without adding a second delay to a mode change.

The shared overlay uses the platform animation graph on web, macOS, Linux, Windows, iOS and Android. It is distinct from the default scroll-view indicator: the browser draws that indicator on web; UIKit and Android's scrolling widgets draw it on iOS and Android; NSH draws it on macOS, Linux and Windows. `Scrollbar` is absent in the terminal, which draws its own indicators.

The headless test switches into and out of `always` with a scrollable target and checks both 200 ms opacity transitions and their easing. It also checks that the bar holds while its mode stays `always`.
