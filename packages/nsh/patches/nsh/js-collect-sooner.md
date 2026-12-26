# js: Let less garbage gather before a large heap is collected

QuickJS collects cycles once the heap is half as large again as the last collection left it. A heap of 36 MB may grow to 54 MB first. What was full of garbage for a moment is not all given back: pages of small blocks stay partly used, and tables stay as large as they became.

At the start of OpenChamber the size of the first window therefore hung on where the last collection happened to fall. `instances-share-functions.patch` moved it from 46.8 MB, just before the peak, to 36.7 MB, and the window kept 1 to 4 MB more, though the same 42 MB were in use.

The step between two collections is now half of the heap, but at most 11 MB, or a quarter of a heap larger than 44 MB. A collection walks the whole heap, so a fixed step would cost a large heap too much.

Cost: one more collection at the start of OpenChamber than with `instances-share-functions.patch` alone, as many as before it. Afterwards a heap over 22 MB that grows or makes cyclic garbage is collected up to twice as often: at 42 MB after 11 MB instead of 21.

`nsh-js/tests/collect_sooner.rs` checks the step in a small, a middle and a large heap.

Drop this patch when the engine or QuickJS bounds the step itself.
