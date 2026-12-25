# A turn of the engine lays the page out once, and wrapped links keep their elements

A click that changes the width of a chat reaches the page as several batches
in one turn of the engine. Each batch moved the lists (`ScrollBy`,
`ScrollTo`) and read the caret of the input it placed as it came, and each of
those needs the page laid out: the browser laid out again what the batch had
changed so far, four or five times in a turn. A chat that follows its end got
the same `ScrollTo` three times.

The player now keeps the place a list goes to and the inputs it placed until
the turn ends (`settleLayout`), then sets each scroll once and tells the
carets, so the browser lays the page out once, for the frame that shows it.
Events of the page already waited for the end of the turn, so the app hears
nothing earlier or later than before. A focus, another command, an animated
scroll, all of which read or move a scroll by another way, first set what
waits. A list moved by the core starts from where it was before the batch
changed its content, which is where the core believes it is; the browser may
already have clamped the offset it reports afterwards.

A paragraph that wraps elsewhere also made the elements of its links again,
and moved the pieces after a line gained or lost to other spans. A run now
takes the span that had its characters, and a run with links keeps its
elements while its text, its links, their places in it and their addresses are the
same.

Drop this patch when NSH's `web/nsh.js` does the same.
