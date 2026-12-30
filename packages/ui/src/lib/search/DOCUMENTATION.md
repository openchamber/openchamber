# Search matching

## Ownership

This module owns local query matching, ranking and match ranges. The server owns full-text message indexing; callers own grouping and presentation.

## Invariants

- Subsequence matches prefer word starts and unbroken runs; scattered matches start on a word boundary so incidental interior letters do not dominate. Lowercasing preserves per-position offsets, and highlight ranges identify exactly the chosen letters.
- File-name matches rank before folder-only matches, except that a slash explicitly asks about the full path. Conversation search prefers complete query words in recent titles and uses scattered matches only as fallback; an excluded title cannot return through project matching. A list already grouped by project matches branches instead of duplicating every project conversation.
- Dropdown matching requires every query token across ordered fields, with punctuation-insensitive matching and a single-token typo fallback. Punctuation-only compact tokens cannot match everything. The punctuation-insensitive comparison keeps letters and digits of every script, and combining marks that belong to one script, such as Devanagari vowel signs. It drops marks shared between scripts: emoji variation selectors, Arabic short vowels and accents that stay separate after NFC. So `❤️` does not match other emoji through the selector, and `istanbul` finds `İstanbul`. For word starts, combining marks such as vowel signs and separate accents count as part of the word; variation selectors and enclosing marks such as the keycap do not, so text right after an emoji starts a word. Sidebar title conditions require word starts, while dropdowns retain interior matches.
- Match ranges are half-open offsets; highlighting tolerates overlapping or out-of-bounds ranges from other processes. Equal-ranked results preserve original order, and equal or missing conversation dates preserve match order.
- Title-only searches need just the session ID, title and optional timestamp. Apply the result limit after choosing whole words or scattered matches and sorting by recency. When titles fill the page, no project, worktree or directory match can displace them.
