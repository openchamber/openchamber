# Scenes of usage, limits and updates

`daily.sh quota` plays these files against recorded answers.

## keys.ts

- The launch environment belongs to a whole server run, so each set of variables in `STANDS` gets a stand of its own. `KEYS=folder|token|files|plain` picks the scenes that fit it.
- The Cursor token has the shape of a real JWT, because the server reads the name inside it.
- A Claude folder saved in Settings is a case of `opencode/life.ts` instead: the old server keeps that file in memory.

## logins.ts

- The scenes ask whom the server takes a login from before any provider answers well: none, two, an inactive one, an expired one, a broken list.
- The daily check takes every 11th scene.

## names.ts

- The server connects to addresses, so every request that goes out has to look its name up itself. These scenes cover the named requests that have no group of their own.
- After a sign-in in the browser of a hub, the server passes the callback to a program waiting on a port. The scene makes the server itself that program, and `<port>` is its own port.
- The callback scenes skip `remote-clients`: the player pairs its hub and phone on first use, so that list depends on the scenes played before.

## resets.ts

- `<account>` stands for the account mark the preceding list returned.
- Each trouble comes after the list and is followed by a second request, which shows whether a failed reset may be tried again.
- The daily check takes every 23rd scene and every one whose name ends in ` good`.

## roles.ts

- Every usage, limit and notice address is asked by every caller, also with two sign-ins at once.
- `ENTERPRISE=1` needs a stand started with `--env=OPENCHAMBER_ENTERPRISE_MODE=true`.

## updates.ts

- The scenes only look for updates and never install one.
- One proxy is dead on purpose: nobody listens there.
- The daily check takes every fifth scene.
