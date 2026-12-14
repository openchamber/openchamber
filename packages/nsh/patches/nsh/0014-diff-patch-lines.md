# base: A patch's hunks as written

A `DiffView` given a patch rebuilt the two texts from its hunks, then diffed them again. Where the patch deletes a line and adds the same line back next to other added lines, the new diff kept that line unchanged and showed only the others as added. Its line numbers and its added and deleted counts then differed from the patch's own `+` and `-` lines, which a web view of the same patch shows as written.

The view now takes each run of `-` and `+` lines between context lines as one change, as the patch writes it. Runs that touch across hunks are merged. With `ignoreWhitespace` on, the texts are still diffed again, since that setting decides what counts as changed.
