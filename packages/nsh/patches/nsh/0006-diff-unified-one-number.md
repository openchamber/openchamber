# base: One line-number column in a unified diff

A unified `DiffView` always draws two number columns, the old line's and the new line's. Code review tools and the web diff libraries apps port from draw one: a deleted line shows its old number, every other line its new one, and the gutter is half as wide. An app that matches such a view can't, because the gutter's width, its numbers and the side a press picks all assume two columns.

This adds `unifiedNumbers` (Rust `unified_numbers`): `"both"`, the default and today's behavior, or `"one"`. With `"one"` the unified gutter is one number wide, shows the line's own number (old for a deleted line, new otherwise), and a press in it selects that line's side. Split layouts are unchanged.
