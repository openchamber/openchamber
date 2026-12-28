# core: a text made as a scroll comes near takes its place on the baseline

A text far from a scroll view's viewport is not typeset. Its size is estimated, or taken from an equal text measured before, and it has no baseline. A row with `items-baseline` then aligns it by its bottom edge.

Once such a text came near, only an estimated size was measured again. A text of a known size kept the missing baseline. Beside a text that had been estimated, the two stood on different lines: in OpenChamber's Work status panel a subagent's model stood 4 points below its name and its duration.

A text asked for a baseline that it cannot give yet is now measured again when its view is made, as an estimated one is. If its baseline is the only thing that changed, its row is laid out again. Texts aligned another way are not asked, so a scroll through them still lays nothing out again.

The web and the headless tests cull nothing, so only the native windows showed it. The new test in `core/tests.rs` covers it.

Upstream NSH 0.9.0 has the same fault. Drop this patch when it is fixed there.
