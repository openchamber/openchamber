# Tab indicator settles without overshoot

The indicator of `Tabs` followed the selected tab on a spring with a damping ratio of 0.85, so it ran past the tab and came back. The app's React tabs travel 280 ms on `cubic-bezier(0.22, 1, 0.36, 1)` and stop at the tab. The indicator now uses that curve.
