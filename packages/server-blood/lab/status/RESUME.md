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

Then follow "Compare the two backends" in `../DOCUMENTATION.md`. On an empty container with 8 cores under load the setup took 5 minutes and the server build 6.

## What is known

A first run over 1146 routes, on a tree from the evening of 31 December before the last server changes: 608 gave the same status and JSON shape, 359 another status, 179 another shape. Repeat it before planning, it takes a few minutes.

An answer that differs is a place to look, not always a defect: the probe sends an empty body and made-up IDs. Start with the rows where one side answers 403 or 404. `compare.mjs` writes the full table when you give it a third argument.

`packages/web` stays in the branch as the specification until every group is done.

## Known red checks

`bun run check:changed -- --base ee5b826bb2` fails on code quality only, types and lint pass. Six anti-slop counts grew, mostly comments and names in `distribution/npm`, and eight client files grew past the limit of 800 lines. Two client findings were fixed after that run and it was not repeated.

Two UI test files, `HeaderSessionActionsMenuItems.test.tsx` and `UseProjectOnMachineDialog.test.tsx`, fail the same way on public `main` with Bun 1.5.0.
