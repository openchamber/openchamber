# macOS: A plain box draws itself instead of a path

A background under a shadow or a border behind its children, an equal border, and a ring (`ring-*`, `inset-ring-*`) were shape layers with a path. Core Animation draws a path into a picture as large as its box, and the window server blends all of it on each frame that anything under or in the box moves. OpenChamber's chat panel had such a ring over the whole chat.

A box whose corners are circular and equal is now a layer without a path: its background, corner radius and border width draw the same. An inset ring that hugs its box is the layer's border and stays inside it, so its holder no longer clips.

Paths remain for rings and borders as wide as half their box, corners that differ, continuous corners, dashed and dotted borders, sides that differ, moved inset rings and shadows with blur.

Measured in OpenChamber on Mac2 (macOS 27, 60 Hz, 2x), window server while the chat scrolls, each part hidden twice in one launch, against 44.8% of a core with all of them (42.8 to 46.1%): the panel's ring 43.7, the shapes of the composer 44.0, those of the rows 43.9. Each alone is within the spread.

`a_plain_box_looks_like_its_path` in `decor.rs` compares both ways of drawing pixel by pixel. `a_ring_without_blur_is_a_sharp_shape` in `visual.rs` checks which rings are borders.

Drop this patch when the engine draws such boxes without a path.
