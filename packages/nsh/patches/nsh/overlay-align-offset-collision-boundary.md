# core, base: Overlay align offset, side collision, collision boundary and padding; a submenu's own classes; a menu's focus back after a pointer opened it

OpenChamber's React app places its menus with Base UI's positioner (floating-ui). The composer's model, agent and thinking menus open above their trigger, lined up with its end and moved 40 points past it (`align="end" alignOffset={-40}`). The model and agent menus are also kept inside the chat column (`constrainToMain`: `collisionBoundary` is the trigger's `<main>`), 5 points from its edges (Base UI's default `collisionPadding`). NSH's overlays had one `margin` for every edge of the window's safe area, and no offset along the side. The ported menus therefore sat 40 points left of React's, and the model picker reached over the header to the window's top instead of stopping 5 points below the column's top, 46 points taller.

## Overlay options

- `alignOffset` (`OverlayConfig::align_offset`): floating-ui's `alignmentAxis` offset, as Base UI and Radix pass it. With `start` and `center` it moves the overlay toward the anchor's end; with `end` toward its start, so `-40` with `end` puts it 40 past the anchor's end. Above and below the anchor the direction mirrors in right-to-left layouts, as `start` and `end` do. The overlay is still kept inside its area afterwards (floating-ui's `shift`).
- `collisionBoundary` (`OverlayConfig::boundary`, `OverlayBoundary`): a view (followed as it moves) or a box in the root view. The area the overlay keeps to is the part of the usual one (the safe area, or the platform's area on the web and macOS) that the boundary covers, as floating-ui intersects a boundary with the viewport. `available` (`onPosition`) is measured in it, so a menu that sizes itself to the room stops at the boundary.
- `collisionPadding` (`OverlayConfig::padding`): the distance from each edge of that area, one number or the edges named, instead of `margin`.

- `collisionSide` (`OverlayConfig::side_collision`, `SideCollision`): Base UI's `collisionAvoidance.side`. `"flip"` (the default, as before) goes on the other side when the side asked for has no room. `"shift"` stays on its side and moves back over the anchor until it is inside its area, and its room (`available`) is the whole area. `"none"` stays on its side, unmoved across it, its room what that side has.

`nsh-base`'s `Menu` and `Popover` take the three placement props and `collisionSide` (`Menu`), and pass them to their popup's overlay. `ContextMenu` takes `alignOffset` and `collisionSide`.

Base UI's context menus open 5 points above the pointer's point and 2 past it (`sideOffset` -5, `alignOffset` 2) and never flip above it: with no room below, they move up until their bottom is 5 points above the window's (React's session row menu: the pointer at y 488, 552 or 718 of an 813-point window, the menu at y 388, 420 high). OpenChamber's `ContextMenu` now asks for that (`offset` -5, `alignOffset` 2, `margin` 5, `collisionSide="shift"`) instead of moving its popup 2 points with a transform, and for a popover on phones too (`presentation="popover"`), at the press point as Base UI's, where `"auto"` made it a bottom sheet. A submenu goes beside its row where the row is, since the popup itself moved (React's and NSH's Pin to submenu: its top on its row, 180 by 69, the menu shifted up to end 5 above the window's bottom).

A platform that places the overlay itself (`set_root_overlay_room`: GTK's popovers on Wayland and composited X11) is given an overlay placed inside the boundary when one is set, and laid out no larger than it. Without a boundary it is placed as before, as if nothing were in the way. `alignOffset` reaches it through the origin the core computes.

## Submenus

Base UI's `SubContent` takes classes of its own, and its popup's top edge is level with its trigger row (`side="inline-end" align="start"`, no offsets). NSH's `Submenu` took its menu's `popupClass`, so a submenu was as wide as its menu (OpenChamber's Display mode submenu: 200 points instead of 160), and its first item was level with the row, its popup's padding and border above it (4 points higher than React's).

`Submenu` now takes `popupClass` (its own classes instead of its menu's; the states' looks stay its menu's) and `alignOffset` (down from where its first item is level with the row: the popup's top padding and border put its edge level with the row).

## The focus back to the trigger after a pointer opened the menu

React's menus run in a browser, where a click on the trigger focuses it. Base UI's focus manager (floating-ui's `FloatingFocusManager`) then gives the focus back to the trigger as the menu closes on Escape or a choice, when the focus is in the popup or on the page's body. After a press outside it does the same: a press on another field leaves the focus in that field, a press on nothing gives it to the trigger (measured on React's Display mode menu: a click on the composer or the search field keeps the focus there, a click on the empty chat gives it to the trigger).

NSH's web player keeps the focus where it is on a click (`mouseDown`), so a menu a click opened never had the focus in it. `Menu` gave the focus back only from inside the popup, so after Escape or a choice the focus stayed on no view (`document.body`) instead of the trigger.

`ElementRef::focus_back_if_free` (`Action::FocusBack`'s `free`) gives the focus back as `focus_back` does, only while the focus is in the popup or on no view. `Menu` and `ContextMenu` use it when the focus was never in the popup and after a press outside, and give none as the pointer moves to another menu of a bar (`Hover`). On macOS and iOS the pointer's opening still gives the focus back where it was (`focus_back_origin`), as before. Elsewhere the trigger takes it as a pointer's focus (`pointer_focus_back`, no focus ring), as Windows' and GTK's buttons take it on a click. A `Submenu` the pointer opened gives its row the focus on Escape the same way.

## Tests

`cargo test -p nsh-core --lib the_align_offset_moves_it_along_its_side_as_floating_ui_does a_shifting_overlay_stays_on_its_side_and_moves_into_its_area clip_keeps_the_part_of_the_area_inside_the_boundary anchored_overlays_keep_inside_their_collision_boundary_and_padding`, and `cargo test -p nsh-base --test base a_desktop_submenu_takes_its_own_classes_and_align_offset on_the_web_a_menu_a_click_opened_gives_its_trigger_the_focus_on_escape on_the_web_a_choice_gives_the_trigger_of_a_menu_a_click_opened_the_focus a_menu_closing_leaves_the_focus_in_the_field_that_has_it on_a_mac_a_menu_a_press_opened_leaves_the_focus_where_it_was_on_escape escape_in_a_submenu_the_pointer_opened_gives_its_row_the_focus`, then the menus' other tests (`menu:: submenu:: popups:: dropdown_presence:: menu_bar::`).
