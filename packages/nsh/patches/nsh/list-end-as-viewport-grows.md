# core: Keep a list at its end when its viewport grows before its rows are measured

A list that follows its end (`maintainVisibleContentPosition`) lost it when its viewport grew. Platforms clamp the scroll offset to the shorter range as the frame grows and report the new offset later. The core sent nothing for this and kept its old offset. Rows measured before the report were then followed with a `ScrollBy` counted from the old offset, on top of an offset the platform had already moved back. The list stopped short of its end by as much as the viewport had grown, and stayed there.

In OpenChamber a chat opened while its window grew from 800 to 1600 points stood 800 points above its end, with the last answer below the message field. It depended on whether the report or the measurements came first.

`anchor_end` now sends that clamp itself, as a counted scroll before the grown frame. Reports still on their way are replayed over it. A native bounce past the end and an animated scroll to the end are left alone.

Test: `rows_measured_after_the_viewport_grew_keep_the_list_at_its_end` grows the viewport and measures taller rows without a report in between.
