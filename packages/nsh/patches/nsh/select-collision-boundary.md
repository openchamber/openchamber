# base: A select's and a submenu's collision boundary and padding

React puts a select's list inside the dialog its trigger is in. Dialogs clip what they hold, so Base UI ends the list 8 points before the dialog's edge. NSH's `Select` knew only the window's safe area, and the font list in Settings reached 20 points past the bottom of the Settings window.

`Select` takes `collisionBoundary` and `collisionPadding`, which it passes to its overlay as `Menu` does since [the overlay patch](overlay-align-offset-collision-boundary.md). Both apply to the desktop popup; a touch screen's sheet ignores them. `Submenu` takes them too: a submenu in a dialog flips at the dialog's edge. `Combobox` and `DatePicker` share the popup and keep the window as their only limit.

In the app `DialogContent` and the Settings window provide the boundary (`DialogCollisionBoundary`). `portalToBody` on a list or menu opts out of it where React's does, and `clipsPopups={false}` on a dialog opts out all of its lists: React's `overflow-visible` dialogs do not clip.
