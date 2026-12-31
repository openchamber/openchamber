# Where to continue

State of 31 December 2026, branch `bohdan/blood`. Reports by area are next to this file, in Ukrainian: `server-a.md` (chat, leads, automations, models, Git), `server-b.md` (account, machines, relay, phone), `clients.md`, `npm.md`.

## The task

Parity with the server in `packages/web` at `ee5b826bb2` and nothing else. The measure is `../routes/old-server.tsv`: 1161 routes and sockets in 14 groups, 1087 of them read from the running old server. What the interface happens to call is not a measure.

1. Take one group per team.
2. Rewrite its routes in Blood.
3. Send the same requests to both servers. Same answer and same behavior means done.
4. Everything the old server does not handle itself goes to OpenCode through one common proxy.

## First hour

```sh
sudo bash packages/server-blood/lab/setup.sh --system   # empty Ubuntu 24.04 x64
bash packages/server-blood/lab/setup.sh
bun run test:blood domains/ocsettings
bun run build:blood
```

Then follow "Compare the two backends" in `../DOCUMENTATION.md`. In an empty Ubuntu 24.04 container a clone of this branch took 2 minutes to set up and 3 minutes to build.

## What is known

A run over 1146 routes with the server built from commit `018436c1ea` on an empty machine: 646 gave the same status and JSON shape, 322 another status, 178 another shape. The rows are in `../routes/compared.tsv`.

An answer that differs is a place to look, not always a defect: the probe sends an empty body and made-up IDs. Start with the rows where one side answers 403 or 404. In 81 rows the old server answers 400 to the empty body while Blood answers 401 or 403, although the request was signed in. Those say that Blood refuses the caller earlier, so check whether the same caller can use the route at all.

`packages/web` stays in the branch as the specification until every group is done.

Seen broken on running servers, causes not looked for (details in `server-b.md`):

- A machine that is reachable only through Relay cannot be added, the answer is 400.
- A chat on another machine with a Blood host does not stream its answer, and Stop does not end it. The terminal, raw files and renaming answer 403.
- A paired phone gets 400 `Invalid query` for models, providers and agents in the stand. Whether the real app sends the same request was not checked.
- The card for a secret that an agent asks for does not appear on the phone.
- Isolated spaces work only when `OPENCHAMBER_LOCAL_SPACES` is set by hand.

## Known red checks

`bun run check:changed -- --base ee5b826bb2` fails on code quality only, types and lint pass. Six anti-slop counts grew, mostly comments and names in `distribution/npm`, and eight client files grew past the limit of 800 lines. Two client findings were fixed after that run and it was not repeated.

Two UI test files, `HeaderSessionActionsMenuItems.test.tsx` and `UseProjectOnMachineDialog.test.tsx`, fail the same way on public `main` with Bun 1.5.0.
