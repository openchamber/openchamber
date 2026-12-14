# PR: Set a web view's color scheme on macOS

An app can ask an individual web view to follow its appearance, without changing the appearance of other web views or the host window. Add `WebViewRef.setColorScheme("light" | "dark" | "system")`. On macOS an explicit scheme sets the view's AppKit appearance; `"system"` removes the override so the view inherits its host's appearance. The engine only dispatches the command when web views are allowed. It adds no page script or new permission.

The OpenChamber adapter supplies `setColorScheme` when it registers a supported view. Until then, the desktop command reports that it cannot change the page's appearance.

Before opening this PR, apply the patch to a private NSH 0.9.0 source tree and compile the desktop targets. On macOS, show two local fixture pages reporting `matchMedia("(prefers-color-scheme: dark)")`. Set the first page to light, then dark, then system while leaving the second page alone. Check the first page's result after each change, after navigation, and when resetting to the host appearance. On Windows and Linux, check that there is no native appearance change.
