# Automatic review

Blood decides each step of a review and how it ends. Node keeps the timers,
the file and the OpenCode requests.

`auto-review.json` is interchangeable with 2.12.1, down to the order of its
fields. Message ids are saved before anything is sent. After a restart the
same ids go out again and OpenCode admits nothing twice. A conflicting id is
replaced once per message. A second conflict counts as a failed send.

Committing a staged revert deletes everything admitted after it, so the commit
comes before the context messages. The idle event can arrive before its record.
The runtime looks again 3 times, then waits for the next event.

`check-auto-review.mjs <server> <2.12.1 server>` runs the same reviews against
a local OpenCode. It also kills one process mid-send and finishes the review
from the saved file, with either version on both sides. Its clock counts reads
so times and ids can be compared exactly. Parallel reviews need the real clock,
because two of them could otherwise mint the same id.
