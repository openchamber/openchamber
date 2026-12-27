# Start and middle ellipses on the web

The web text engine cut every line at its end unless `textOverflow` was `clip`. A file path with `ellipsis-start` therefore lost its name: `src/components/Conv…` where the other platforms and CSS show `…s/ConversationList.tsx`.

`ellipsis-start` now keeps the end of the last line shown and `ellipsis-middle` keeps both ends, with half of the room for the start. Both cut between whole clusters and leave no space beside the ellipsis. The text after the ellipsis is a run of its own, so selecting, copying, links and presses use its real offsets.

The cut follows reading order. In a right-to-left paragraph the start is the right edge. An ellipsis inside text of one direction stays inside it. A path in a right-to-left interface needs `writingDirection: "ltr"`, or its ellipsis stands at the right.

When the last line shown ends at a hard break, the missing text comes after it, so the ellipsis stays at its end. A box too narrow for one character and the ellipsis keeps the last character with `ellipsis-start`, against the box's end edge.

The web text-engine tests cover paths, words, clusters, offsets, several lines, attachments and both reading directions.
