# Static routes

`resolve` makes the final GET or HEAD routing decision after admission and
dynamic routes, including robots, auth and health. Supply the original
origin-form path with optional query, the parsed If-Modified-Since time in
Unix seconds, request Cache-Control `no-cache` and whether Accept includes
`text/event-stream`. Select `.Missing` at startup if dist does not exist.
`.Dist` requires a trusted canonical POSIX directory containing public files
and directories. `ocfiles` confines reads and symlinks to that directory.
The byte limit applies to each file read. Propagate read errors and never
retry them as SPA requests.

`.Next` falls through. `.Rejected` ends routing without a file. `.Redirect`
asks the adapter for a same-origin directory redirect with a trailing slash.
`.Manifest` delegates to the dynamic PWA route, `.ApiOnly` to the headless
HTML/JSON/text formatter and `.MissingDist` to the missing-build 404.
For `.Serve`, `last_modified` is Unix seconds. Omit empty headers and
Content-Length on 304. Merge `Accept-Encoding` into Vary when `vary_encoding`
is true. HEAD keeps the uncompressed length and has an empty body.
The adapter owns HTTP dates, range requests and write preconditions.

`static-routes-runtime.ts` matches the original path for SPA exclusions,
including `.js` inside `.json`. Root HTML and SPA documents use the bytes
for their weak ETag on every lookup because rebuilds can retain both size
and mtime. Other files use size and mtime. A trusted build must publish
matching `.br` and `.gz` siblings together with their source. Older or empty
siblings are ignored. The native policy uses those siblings for compressible
resources of at least 1024 bytes in place of Express's runtime compression.
It prefers Brotli then gzip at equal quality and uses identity when preferred
or when neither compressed representation is usable.
MIME covers the shipped dist types plus common media. Unknown extensions
use `application/octet-stream`.

The native boundary rejects malformed escapes, dotfiles, parent segments,
NUL, backslashes and colons before opening files. API and Linear prefixes
are reserved even after decoding and even if dist contains matching files.
The Express fallback alone does not provide these protections.

An external consumer declares `ffi: Ffi { symbols: [] }` and
`Dep { name: "ocstatic", caps: [.Clock], allow_ffi: true }`. Include
`Grant { via: ["ocstatic", "ocfiles"], caps: [.Clock], allow_ffi: true }`
in the consumer workspace and provide `std.os.Libc`.

The native scenarios create a private dist, exercise the same encoded names,
cache policies and equal-size replacement, then test conditional precedence,
sidecar negotiation, missing builds and path confinement.
