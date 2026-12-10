# base: Let apps give the scrollbar thumb a test id

`Scrollbar`'s `testID` lands on its track, and the thumb, a view the component builds itself, can't be named. A test or a layout dump that looks for the thumb has to walk down from the track and guess the depth, and one that names it the way the web app it was ported from does gets the track instead: taller, without the thumb's fill and radius.

This adds `thumbTestID` (Rust `thumb_test_id`), set on the thumb view the way `Combobox`'s `inputTestID` names its input. The track keeps `testID`; nothing changes when the prop is unset, and built-in scrollbars pass none.

I gave an overlay scrollbar's thumb its id in an app and dumped its layout on GTK: the node with the id now has the thumb's box, fill, radius and opacity.
