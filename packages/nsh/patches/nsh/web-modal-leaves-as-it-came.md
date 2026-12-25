# Web: a fading modal's box leaves the way it came in

The React app's dialogs grow from 98% as they open and shrink back to 98% as they close. Here a closing dialog faded at its full size.

The app cannot shrink it. As soon as `open` turns false, `Dialog` removes its views from the engine, and the bindings of their classes end with them. What fades out after that is only the page's elements, which hear nothing from the app any more. A class set in the same moment never reaches the page.

So the page does it. `op_s` keeps the transform of a view's first look. When a modal with `animation="fade"` goes, each box that the app put directly in its popup or backdrop returns to that transform, if its class has a transition. Views deeper inside keep their look: an arrow that turned as the dialog opened does not turn back. Reduced motion leaves the box alone, and a modal presented again on its way out gets its look back.

Tested: `web/nsh.test.mjs` ("the box of a fading modal goes back to the transform it came in from") and a `loop pair --held` that closes Add project and Settings.
