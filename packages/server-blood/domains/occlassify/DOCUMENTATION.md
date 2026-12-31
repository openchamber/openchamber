# Classifier settings

Which provider answers Auto routing and the permission safety net, the keys and
the custom endpoint saved for it, and the Test button. Contract:
`packages/web/server/lib/routing/DOCUMENTATION.md`.

Only `resolve` touches the machine. `server/classification.blood` reads and writes the files,
reads OpenCode's keys and sends the request. `ocrouting` owns `routing.json`.

- `State`, `Target`, `Endpoint` and `Providers` hold keys. Only `State.json`,
  `State.machine` and `Target.verdict` may leave the server.
- An unreadable file counts as nothing saved, as on the web server. The provider
  choice is the exception: a `classification.json` that `agent_file` refuses,
  that is empty or that holds anything but a known choice counts as `off`. Web
  takes the default source there, which could send text after the user picked
  `off`. Only a missing file means nobody chose. Picking a source again repairs
  a damaged file. A write over an unsafe file (a link, another owner) fails with
  500 instead.
- A key change and the provider pick that comes with it are published together.
- A saved custom key belongs to its URL. It never follows the form to another.
- `address` serializes a URL the way `new URL` does. The stored file is valid
  only in that form, so both servers must agree on it. `origin` shares its parser
  and answers like `URL.origin`, which allows a name and password in the address.
  Its caller converts international names, because `std.url` does not map every
  character a URL does.
- Enterprise mode allows `off` and the administrator's endpoint. The pin comes
  from `PolicyEnv.classifier`, which has no JSON form.
- The Test request goes to the address the user chose, plain HTTP and private
  addresses included. It carries no conversation text. A redirect is reported
  as an HTTP answer, because following it would hand over the key.
- A paired hub is refused on every route, including the reads web allows it.
  Admitting one needs a decision about routes that carry keys.
- Auto asks through `classification_ask` in `routing.blood`, and only when
  `State.auto` holds: the picked source itself is usable, or the administrator
  pinned one. Web would ask the first other source with a key.
- Test without a form follows the same rule, so it succeeds only for the source
  Auto and Assist would ask. A typed form and `savedCustom` name their endpoint
  themselves and are tested whatever is picked. Web's Test asks the stand-in.
- `resolve` ends an address lookup at the request's own deadline. Neither
  `getaddrinfo` nor Blood can interrupt one, so `resolve.c` leaves it on its
  thread until the resolver answers. Eight stuck lookups are the most it keeps.
  Past that a request counts as timed out at once.
