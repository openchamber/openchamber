# web-first-look-without-transition

A view takes its first look at once in the browser, and its transitions run from its next change on.

A view is put in the page before it has a style and can be measured in between. Its transitions then brought it to its first look from no look at all. A menu with `popupStartingClass="opacity-0 scale-95"` started to fade from fully shown to that look, its open look called the fade back a frame later, and the menu appeared at once.

The first look now applies with `transition: none`, which goes in the next frame, or right before the view's style changes again if that comes first. The page's styles are computed once for all such views, before that frame draws them anyway.

This holds for every view with a transition, not only popups: none fades in from nothing as it is mounted. A view's first look is the one it gets in the batch that made it. A view that stood without a class and gets its first one later goes there with its transition, as in CSS. Dialog layers keep their own entrance.

Tested: `web/nsh.test.mjs` (a first look applies without its transition, a change before the frame and a late first class run with it).
