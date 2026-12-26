# macOS: Layers far from sight are hidden while a list scrolls

The window server goes through every layer of a window on each frame that something in it moves, also through layers that a scroll view clips away. A chat row can be several screens tall. In OpenChamber's test chat the row on screen had 721 layers, 552 of them out of sight.

A vertical scroll view now hides the layers of its descendants that lie more than one viewport (at least 400 points) above or below its visible part (`cull.rs`). It looks only into rows that reach over that border. A pass runs before the offset has moved half that far and after views were placed.

- Only layers are hidden. To AppKit and to `sight.rs` the views stay: focus, accessibility, selection and drawing go on as before.
- What a view's descendants cover outside its frame counts (`MountItem::Overflow`).
- These stay shown, with the views around them: running layout animations and transforms that move something more than 100 points out of its frame. Pinned sticky cells, shaders, GPU views and hosted native views are hidden only with a view around them. A transform that starts to do so in a hidden view shows it.
- A scroll view with an input in it or with a zoom hides nothing.

`cull::tests` check what is far. `tests/native/far_layers.rs` checks the layers in a window (`NSH_FAR_LAYERS_CHECK_ONLY=1`).

Drop this patch when the engine keeps far layers out of the window server's work itself.
