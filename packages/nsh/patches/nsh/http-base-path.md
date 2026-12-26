# core: Let an HTTP grant cover a route below any base path

A `network.http` rule covers exact `paths` or `pathPrefixes`. An app that connects to a server its user names knows the server's routes, but not the base path a proxy puts before them: `http://box/health` or `http://box/chamber/health`. Without paths the rule would cover every path of every host.

A path that starts with `/.../` now stands below any base path and matches whole segments. `/.../health` covers `/health` and `/chamber/health`, not `/unhealth`, `/health/more` or a query that ends that way. A runtime without this patch matches it as written, which covers nothing, so an app keeps its exact rules beside it.

It is a form of `paths`, not a key of its own: the compiler reads the rules before the runtime does and drops a rule with a key it does not know, so a new key would also need a rebuilt compiler.

OpenChamber uses it for `/health`, `/api/version`, `/auth/session`, the pairing route and the update route of a server under a base path.
