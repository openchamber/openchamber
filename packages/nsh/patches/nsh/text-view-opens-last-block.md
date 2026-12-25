# The last block of a streaming reply opens alone

The chat grew a streaming reply by clipping and fading the whole text on every
frame, so macOS drew all of it aside first, however long it was. React clips
and fades the last block only.

`TextViewGrowth`, given with `provide_context`, names the block that opens,
its height and its fade, and hears the last block's own height. The blocks
after it wait at no height, so none flashes whole before the app hears of it.
A text view without it, and every settled one, is laid out as before.

Drop this patch when `TextView` can open its last block by itself.
