# tailwind: Give text inside a group its own sizes

React's Chat font size sets the `--text-*` variables on the chat's root, so everything drawn in the chat that takes its size from them follows, a shared button too, while the same button elsewhere does not. NSH's classes carry the computed sizes (`text-[13.5px]`), and a theme reaches the whole app.

A Tailwind theme can now name sizes per group: `"groupText": { "reader": { "text": { "13": 17 }, "leading": { "18": 23 } } }`. Inside a view with the class `group/reader`, `text-[13px]` is 17 points and `leading-[18px]` is 23. The keys are the numbers as the classes write them. A number that is not named, and sizes in `rem`, stay as they are elsewhere.

- Parsing such a class gives a second rule for the group, of the same rank as the first, so a later class still wins.
- What an overlay draws is not inside the group it was opened in, as a portal in CSS. `group-*:` variants keep reading through overlays.
- A class with a `group-*:` variant keeps the size it has elsewhere, because a rule has one group.
- Without `groupText` nothing is parsed or resolved differently.

It needs `tailwind-theme-at-runtime.patch`. The core's tests cover the order of classes, joining and leaving the group, an overlay and a replaced theme.
