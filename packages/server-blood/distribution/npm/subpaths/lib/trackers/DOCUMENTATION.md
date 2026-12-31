# Trackers

`native/trackers_*.blood` decides. These modules keep files, promises, timers and requests.

- Disconnecting also removes the tracker from `tracker-accounts.json.v1.json`. The first write after an upgrade keeps that copy because an older release cannot read the new format, and it holds the same credentials.
- An unreadable health file stops an account change before anything is saved.
- A server is probed before it is shown a pasted token.
- Only a 401 the tracker's own server gave ends an account. An extension that claims one gets a malformed answer error.
- An account chosen for one server is ignored when a link points to another, so the link still opens.
- Batches of one live-summary read stay on the server that answered the first batch, even if the current account changes meanwhile.
- The read limit covers every timeout inside one read, so a person sees the inner reason when there is one.

Run `check-trackers.mjs SERVER REFERENCE_SERVER CONSUMER` with two directories that contain `lib/` and a directory that can import express. It sends the same journey through both in separate processes with a real extension service and a local tracker, and fails on the first difference. Use a network namespace with only loopback.
