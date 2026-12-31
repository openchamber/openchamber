# Supervisor policy registry

Follow the [live authorization contract](../ocauthority/DOCUMENTATION.md).
`principal` reads the private web client store. `Clients` must authenticate
the current account window, verify its current usability including expiry,
client restrictions and live membership, and supply the confirmed runtime.
The store record can refuse access independently of that check. It cannot
prove that a credential was presented. No client ID from the policy socket
or action request is an authenticated ID.

`issue` and `revoke` belong to the trusted issuer exclusively. A grant is
specific to the whole scope. Every change, including reissuing identical
rights, requires an advancing generation. Keep one instance under the
supervisor writer lock. Close admission on any failed change.
