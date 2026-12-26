# Let a resting window leave a large text sheet

The macOS engine paints the texts of one update onto a shared surface, 2048
pixels wide and up to as many high. A text that shows its place there keeps
all of it. Texts that stayed on a mostly unused surface moved to a new one
only after 40 later updates, and a text counted as there even when it was out
of sight. So a window that painted a long page and then rested kept up to
16 MiB for the few texts it showed.

One second after the last update the engine now asks the main thread which
texts show such a surface. If they are at most half of what was painted
there, and at least 1 MiB would be free, it paints them again off the main
thread onto a surface they fill, and the large one goes back to the pool. A
surface painted this way is not painted again while its texts show.

All windows of an app share one engine surface and its updates. Opening a
third window put the texts of two windows onto one surface of 2048 x 1152,
and 22 texts of the first window kept it after the third had closed.
Measured in OpenChamber on Mac2 with three windows open, two starts each in
two sittings half an hour apart: window images 27.8 and 29.3 MB, against 41.4
and 44.8 before. After closing two of them: 10.7 and 11.7 MB, against 19.7
and 20.2.

Two tests in `text/raster.rs` check that the shown texts leave a large
surface and look the same, and that a page showing its texts stays where it
is.
