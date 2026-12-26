# core: Keep a list's sticky row above rows that are made later

A list in its parent's viewport puts its sticky rows above its other rows by the order of their native views. Only a row inserted at once kept to that. Once a turn has made 64 views, further rows wait (`pace.rs`) and are made after the layout, each on top of the ones before. The sticky row could also wait itself, and the request to raise it then named a view that did not exist yet.

In OpenChamber's macOS app the sidebar's rows come in such a turn. Scrolled, the pinned heading "Pages" lay under the row "Archive", and both were readable. A browser did not show it: there a sticky cell has a `z-index`.

`native_before_at_hint` now decides the place for rows inserted at once and for rows made later: a sticky row on top, any other row below a sticky one. With several sticky rows at once, a late row can still land above one of them, as before. The sidebar has one at a time.

Test: `page_lists_sticky_row_stays_above_rows_made_after_a_full_turn` lets the rows and their sticky row wait, and expects the sticky row on top once they are made, in that turn and in later ones.
