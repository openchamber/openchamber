# A macOS app window has a layout engine from the start

The mounter places every view by its frame, so a window often has no Auto
Layout engine. In every layout pass AppKit then looks through all views of the
window for one that needs it. While a reply streamed into a long chat, that
search took about 300 of 3345 samples of the main thread.

A window now holds one hidden, empty view with one constraint. That gives it an
engine, and AppKit stops searching. The mounted views and the containers inside
them have no constraints. Backdrops, input pads and the scroll overlay get
AppKit's four each.

Overlay panels (`popup.rs`) have few views and stay as they are, as does the
main window of an app that declares no window.

Drop this patch when NSH gives its windows an engine itself.
