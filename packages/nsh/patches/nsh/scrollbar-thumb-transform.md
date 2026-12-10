# web: Move the custom scrollbar thumb without reflow

The custom thumb changes `left` or `top` on every scroll event. Move it along the track with a transform so scrolling alone doesn't invalidate the scroll view's layout. Keep the cross-axis inset, thumb size, fade, hit testing and drag math as before.

In headed Chrome on an M5, I ran three alternating pairs against the same packaged NSH transcript, covering 30,000 CSS pixels over 15 seconds after a warm pass. Median renderer CPU went from 13.8% to 10.1% of a core. A separate trace went from 923 to 34 layout passes and 1,055 ms to 135 ms of inclusive Blink paint time. The candidate changes only the packaged web runtime's thumb positioning.

I also dragged the vertical thumb 30 CSS pixels in both builds. The thumb started in the same place, and both Lists reached the same scroll offset.
