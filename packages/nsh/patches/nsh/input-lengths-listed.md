# nsh-core: The numbers of our input patches are in the lists of bare floats

`geometry::unit_types::public_api_is_typed` fails for a bare float in the public API of `nsh-core` that neither `unitless.txt` nor `untyped.txt` names. Two of our patches added 22 without a line there: 19 lengths of `0001-input-decorations.patch` and `0005-input-decorations-core.patch`, and the caret's scale of `macos-caret-size.patch`, which shows up in 3 places.

The scale has no unit, so it goes to `unitless.txt`. The 19 are lengths in points and go to `untyped.txt`, the list of what is still to be typed. Upstream that list only shrinks, so a pull request with the decorations types them as `Points` instead. That edit reaches the macOS and Windows hosts too.

Only the two lists change. No engine code reads them, only the test does.

Test: `loop engine-test nsh-core --lib --features shader,declarations`.
