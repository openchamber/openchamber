# macOS: The backdrop behind a hidden title bar is off

AppKit keeps a `CABackdropLayer` as wide as the window in the title bar's view, also when the app hides the title bar and draws there itself (`titleBar.style` `hidden`). It has no filter then and shows what is behind it unchanged. The window server still copies that part of the window for it.

While the app draws the title bar, this layer is now hidden (`hide_backdrop` in `chrome.rs`). It comes back with the system's title bar, with a host's toolbar and in full screen, where AppKit moves the bar into a window of its own. A backdrop with a filter is left alone.

Measured in OpenChamber on Mac2 (macOS 27, 60 Hz, 2x), window server while the chat scrolls, the layer hidden eight times in three launches: about 1 point of a core less, with a spread from 2.1 less to 1.8 more.

`tests/native/title_bar.rs` checks that the layer is hidden after resizes, a new title and becoming key, and that it comes back with the system's title bar.

Drop this patch when the engine or AppKit leaves this layer out itself.
