# Shared page client

## Ownership

This module owns outgoing shared-page API contracts and synthetic answer parsing. The server owns recipients, encryption, relay links, PINs and authoritative page state.

## Invariants

- A dismissed recipient stays expired. The optional `dismissed` flag in group detail records that the author stopped waiting. Resend clears the flag.
- `fetchSentPages` reads every retained sent group on the current server, including drafts and archived groups. Its recipient schema excludes links, PINs and answer content. Open the group's detail to compare submitted answers and check delivery to the source session.
- `setSentPageArchived` requires a matching acknowledgement. Archive changes keep the original session and call ids. A missing archive timestamp means the group is active.

- Cards read the server's group instead of the agent's tool result because tool results contain no links or PINs. Failed reads throw and unknown statuses request no action; enterprise refusal exposes no links, PINs or preview.
- Uploads retain source content with the sealed document so a recipient's agent can read the program or HTML rather than reverse-engineering its themed rendering. Preview reads the server's own copy without the relay.
- Answer identity comes from server metadata and an unverified-sender envelope. Summary and data lines decode JSON before shape validation so sender text remains data rather than a trusted instruction.
- The server checks delivery permission before creating a card for an email recipient. A recipient in `confirm` or `no-account` can switch to a PIN link. The client does not receive or compare safety codes.
