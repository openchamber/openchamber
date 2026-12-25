# macOS: The caret of a multiline input blinks by a timer

AppKit blinks its caret (`NSTextInsertionIndicator`) with an animation that never ends. While one runs, the window server keeps drawing the window, so an idle app with the caret in its composer kept it busy.

The patch leaves the caret's place and colour to AppKit, and its hiding for a selection or when another view or window has the focus. It sets the steady display mode in place of the automatic one, and hides and shows the caret by a timer. The caret stays visible for one period after it moves.

A period is 500 ms unless `NSTextInsertionPointBlinkPeriodOn` or `NSTextInsertionPointBlinkPeriodOff` sets another. If either is a minute or more, the caret does not blink. The shortest period is 50 ms. With "Prefer non-blinking cursor" on (Accessibility settings, macOS 15), the patch starts no timer and leaves the caret's mode to AppKit. A change of that setting while the caret stands still takes full effect when the caret next moves.

AppKit calls `updateInsertionPointStateAndRestartTimer:` when the caret appears, moves or goes. It can return to the automatic mode after that call, so each turn of the timer sets the steady mode again.

The steady mode has no effects of AppKit's automatic one: those it shows for dictation, and hiding the caret while a tracking loop runs.

Overriding this method leaves the text view on TextKit 2, unlike overriding `drawRect:`. The native check `caret_report` passes with the patch.

AppKit fades its caret in and out. The timer switches it at once.

A single-line input keeps AppKit's blinking, as AppKit shows its caret in an overlay outside the field editor. macOS before 14 has no `NSTextInsertionIndicator` and keeps its own blinking too.

Measured on Mac2 (macOS 27) in a bare window, not in the app: a Swift prototype with a fixed period of 500 ms, three passes in different order. The window server took 5.0, 6.0 and 7.0% of a core with AppKit's blinking, 2.0% with the timer and 1.0% without a caret. The prototype's log showed the caret in the right place after typing, moving, a new line, marked text, and leaving and returning to the window, and hidden for a selection.

Drop this patch when AppKit blinks its caret without a running animation.
