# Native phone connection

The phone connection model owns saved server addresses, password and pairing
requests, and handoff to the test build's native data connection. The server's
`/auth/session` response determines whether a saved address can open on launch
or needs sign-in again.

Native data accepts one connection per run. Check authorization before opening
it, including when reopening a saved address. A server can answer health
checks while rejecting the token; initializing native data at that point would
use the rejected credential for the rest of the run.

Keep client tokens out of the saved connection list and test build preferences.
Use the OS secret store on iOS. Android keeps a token in memory until it has a
secure storage backend, so a protected connection asks for sign-in again after
a cold launch. A failed preflight leaves the saved address available for retry.

The last-used address is only a startup hint. It must still be a direct
candidate in the saved list. Removing that address or replacing its URL
clears the hint and the credentials for the old address. Changing just the
display name keeps the hint. A replacement URL is selected only after the
user connects to it.
