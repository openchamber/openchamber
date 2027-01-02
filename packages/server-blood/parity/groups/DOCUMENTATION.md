# Groups of random requests

A group names the addresses the search and the daily check ask, and the files they may change.

## settings.ts

- `sources` lists the old server files that know the setting keys and their values. The search takes its values from them.
- `state` lists the files restored before every sequence, so each one starts from the same settings.

## signin.ts

- `state` holds invented accounts only. `stand.ts` writes them before the server starts.
- The last routes are not part of the API: static pages and an address nobody has. The frame around the API answers them, and it is compared too.
- `signinOpen` asks the same addresses of a server without a password, where the host guard and the open session decide. Host frames come first there, because that is what the mode changes for every address.
- `view` masks only values that are random or follow the clock. It does not fill in missing fields: a passkey just added has no `customLabel`, and the next save gives it `null`, on both servers.
