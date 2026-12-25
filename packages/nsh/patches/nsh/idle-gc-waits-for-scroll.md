# Garbage collection waits for a scroll to stop

The engine walks the whole JavaScript heap to free removed views. It runs that walk in a quiet moment, and at the latest 5 seconds after the last one, or 30 seconds while something animates. A scroll did not count as motion, so with rows coming and going the walk ran in the middle of it. In a full app one walk takes about a tenth of a second, and no new rows can appear during it.

A scrolling view now counts as motion like an animation. The walk runs once the scroll stops.

The wait counts from the first change after the last walk, so the first scroll after a long rest does not start with one. A slow row does not end the motion either.

Tests: `a_collection_waits_for_a_scroll_to_stop` and `a_scroll_after_a_long_rest_is_not_met_by_a_collection` in `crates/nsh-engine/tests/engine/idle_gc.rs`.

Drop this patch when NSH counts scrolling as motion in `Driver::gc_longest`.
