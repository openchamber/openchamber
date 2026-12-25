# macOS: A small tinted image is drawn in its color

An image with a `tintColor` was a layer of that color behind a mask of the image. The window server composites every masked layer on its own first, for each frame it draws. An app whose icons are all tinted pays for each icon on the screen while anything near it moves.

The patch draws an image of at most 96 pixels on its longest side in its color once, and shows that bitmap in the picture layer. Views share the bitmaps by image and color. At most 256 are kept for the next view; a full store is emptied, and a view keeps the one it shows. The store is emptied too when the app goes to the background and under memory pressure.

A larger image keeps the mask, as one bitmap per color would cost more memory than its mask costs time.

Measured in OpenChamber on Mac2 (macOS 27, 60 Hz, 2x): with all icons hidden, the window server took 41.5 and 40.7% of a core while the chat scrolled, against a mean of 44.8% (42.8 to 46.1%) in the 14 scrolls with them. That is the most the patch can save.

`a_small_tinted_image_is_drawn_without_a_mask` in `image.rs` compares the bitmap with the masked layer, pixel by pixel, for an opaque, a translucent and a transparent color.

Drop this patch when the engine shows tinted images without a mask.
