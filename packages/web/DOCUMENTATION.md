# Web package configuration

## Ownership

This package owns the browser build, Vite plugins, development launchers and web test configuration. Browser bootstrap belongs to `src/DOCUMENTATION.md`, server contracts to `server/DOCUMENTATION.md`, and CLI contracts to `bin/lib/DOCUMENTATION.md`.

## Invariants

- `type-check:server` checks all converted server and CLI implementations under
  the separate no-emit strict configuration. JavaScript dependencies supply
  inferred shapes without being checked. A paired handwritten declaration
  must be removed when its implementation becomes TypeScript.
- `lint:server` enforces TypeScript and OpenChamber rules on every converted
  implementation without accepting the JavaScript backlog. Conversion workers
  follow [the server conversion brief](server/DOCUMENTATION.md#converting-a-folder-to-typescript).

- `build:server` emits JavaScript, declarations and inline-source maps into
  `build/{server,bin}`. The UI build owns `dist` and cannot erase server output.
  `build` and `prepack` run the server build; development and tests read sources.
- The shared release artifact contains only `build/{server,bin}` and `dist`.
  The producer uses the SDK built by `bun install` and skips the separate web
  OpenCode bundle. Consumers keep their own installed dependencies and SDK.
  Restoration checks the source commit, web version and archive checksum;
  consumers that request the artifact fail if verification or extraction fails.
- The server compiler program is checked before type-checking or deleting the
  previous build. Only implementation sources physically inside this package
  may participate; dependency declarations can remain external.
- A runtime dependency patched in `bun-patches/` is listed in
  `bundleDependencies`, so the npm tarball carries the patched copy. Bun's
  isolated install makes those copies symlinks; bun 1.4.4 and later pack them,
  bun 1.4.2 leaves them out without an error. Release and canary pack with the
  bun `packageManager` pins.
  Patches of UI dependencies need no entry: Vite bundles them into `dist`.
- Release and canary publish the archive produced by `bun run check:packed-install --keep-tarball`.
  Plain `bun pm pack` produces the intermediate local build. The release step
  derives a temporary npm shrinkwrap from `bun.lock`, installs the shared runtime
  tree with `npm ci` and scripts disabled, and bundles it with the local SDK and
  patched dependencies. Publishing the shrinkwrap itself causes npm 11 to
  download binaries for other platforms. The archive declares platform binaries
  as exact optional dependencies only at its root so global npm installs fetch
  the matching binaries. Keep these packages free of further dependencies.
  The check installs the archive outside the repository with Bun and global npm,
  checks bundled versions and native binary selection, and exercises both patches
  from the installed server's working directory.
- Local `oc-dev` deployment resolves the installed executable from the
  package's `bin.openchamber`. Remote deployment uses the package manager's
  existing global `openchamber` command and restarts the host's service.
- Runtime JSON, text and CJS siblings are copied beside their emitted importers,
  including built-in extensions. Tests and test-support files are excluded.
  Paired handwritten declarations remain source-side; the 2 declaration-only
  tracker and source-control contracts are copied for emitted type references.

- Theme hot updates publish through the runtime listener and return no Vite modules, which prevents a full-page reload. Invalid or incomplete JSON preserves the last valid theme until a valid save.
- Each development server uses its own dependency cache. Module matching uses the checkout's real path because Vite module ids resolve symlinks.
- The React transform cache key covers module identity, source, Babel setup, relevant resolved Vite settings and compiler dependency versions. Unreadable dependency versions disable caching because an upgrade must invalidate its output.
- Cached source maps name the module by its full path. Babel's own map holds only the file name, and a linked worktree needs the path to check a stored entry against its source.
- The web, share-document and VS Code builds set the same explicit browser targets. Vite raises its default with each major version, which would drop Safari 16.0 from the bundle the mobile app ships.
- Shared cache entries replace only generated checkout-root paths. Modules whose own source names the checkout root bypass caching, and root replacement includes a trailing separator to preserve sibling paths.
- Chunk-module comparisons normalize path separators because Rollup ids use forward slashes on Windows too.
- ASCII rewriting preserves regular-expression semantics, including surrogate pairs and already escaped characters. Tagged-template raw text stays unchanged because a tag can observe the escape itself. Source-map builds bypass rewriting because their maps would also need replacement.
- The custom manifest in `index.html` remains authoritative. The service worker uses a classic bundle for iOS Safari/PWA reliability. The share renderer needs no offline precache because it is read only when a page is shared.
- Test aliases match the application's shared-UI aliases so mock factories can resolve real exports. The `@/` alias is anchored so scoped dependencies remain resolvable.
- Test workers leave capacity for loopback handshakes and Git subprocesses. Git operations need a timeout above Vitest's default because subprocess round trips vary with machine load.
- UI fixtures that import Vite assets execute through Vitest because Bun's raw TypeScript loader cannot load those assets.
- Tests use isolated configuration and loopback binds. Inherited enterprise policy, pinned endpoints and OpenCode skill-discovery switches cannot determine a test's result; cases that need those settings provide them explicitly.
- Vitest starts each file with empty global and system Git configuration and clears inherited `GIT_CONFIG*` overrides. Tests that exercise Git configuration supply their own.
- The development launcher removes names recorded in `OPENCHAMBER_INJECTED_ENV`, including inline replacements, so an app-owned password, desktop runtime or asset path cannot leak into the dev instance. Removing that record from the launch environment preserves inherited values. With the inherited bind removed, the server defaults to loopback; the Vite UI has a separate allowed loopback origin.

## Decisions

### Why the web suite clears Git overrides before loading tests

Disabling the user's Git config files leaves environment overrides active. They
reach both fixture commands and Git subprocesses that the server starts during
the test. Clearing them in Vitest setup covers both paths before modules load.

### Why declarations are generated separately from the source contracts

The handwritten `.d.ts` files still type source consumers such as VS Code.
They stay in place and never overwrite inferred declarations in `build`.
`preserveSymlinks` keeps inferred dependency names portable with Bun's isolated
install layout. JavaScript checking stays disabled during the build-only step.

### Why the server type check maps `chai` and `@clack/core`

Vitest builds `expect(...).not` from Chai's global types. With
`preserveSymlinks`, TypeScript looks for them beside the `packages/web` link and
misses the copy Bun installs next to Vitest, so `.not` disappears from the type.
`tsconfig.server-check.json` points `chai` at Bun's unversioned link to
`@types/chai`. Turning `preserveSymlinks` off there also restores `.not`, but it
changes how other dependencies' types resolve and fails in the GitHub modules.
The same lookup affects the `Validate` type and cancellation symbol imported by
`@clack/prompts`. The `@clack/core` mapping keeps prompt callbacks typed.

### Why patched server dependencies are bundled and not left to the installer

bun applies `patchedDependencies` only to installs of this repository. A user's
install resolved zod and bun-pty from npm without the patches, so the server
rejected absent object keys and lost early terminal output there while desktop,
Docker and development worked. Rewriting the server to work without each patch
was the alternative: for zod that is 19 schemas, and nothing would stop the
next schema from relying on the patch again. bun-pty's fix landed upstream in
0.6.2, so it needs no patch now; it stays bundled, which costs nothing.

### Why locale imports are sliced and not bundled whole

The startup English dictionary imports feature dictionaries that contain every locale. Resolving each dictionary import to its own locale avoids retaining all translations at startup; an unrecognized export shape stays whole so optimization cannot discard required strings.

The slice is cut from the source as the module loads. A feature file is parsed once and each locale is a small module. Cutting the finished module put the whole file through every transform once per locale.

### Why chunks use selective ASCII rewriting and not universal escaping

Wide characters can double V8's retained source-text storage for a mostly Latin chunk. ASCII rewriting applies only when its escaped output costs less than the two-byte representation; mostly non-Latin dictionaries keep their smaller original representation.

### Why the emitted server is rewritten to one byte per character

The server runs from the emitted files as they are, and V8 keeps each module's source for the life of the process, at two bytes per character when one character is above U+00FF (an arrow in a log line, a translated string). `build:server` runs `scripts/one-byte-source.mjs` over `build/server`, which rewrites such characters as `\uXXXX` escapes where an escape means the same thing: string literals, comments, regular expressions, identifiers and untagged template text. Tagged template text stays, because the tag sees it raw. Bun's printer decodes escapes in strings and untagged templates and prints regular expressions and tagged template text verbatim, so a file is kept rewritten only when Bun prints it the same before and after; a character inside a regular expression therefore keeps that file as it was (4 files, 0.03 MB). As with the chunks above, a file that would grow past twice its length stays two-byte, and so does one with a wide character the rewrite cannot reach (tagged template text, whitespace, a U+2028 or U+2029 inside a literal, which V8 counts as a line break). Escapes do not move lines, and the script shifts the columns in each rewritten file's adjacent `.map` to match. Source map directives (`//# sourceMappingURL=`, `//# sourceURL=`) stay verbatim. A parse failure of the rewritten text keeps the original too. The desktop main bundle uses the same rewrite. Measured in the desktop app in November 2026: 53 server files and the main bundle, about 2.8 MB of source text held at one byte instead of two.

### Why the server runtime is bundled beside its modules

`scripts/bundle-server-runtime.mjs` joins the emitted modules into `bundle*.js` and points the built `index.js` at them; see [the server document](server/DOCUMENTATION.md#start-and-idle-cost) for what stays separate. `build:server` bundles for the web server and CLI, where the server has its process to itself. The CLI's foreground mode loads its own copies of a few server modules, which share nothing with the runtime but the environment. Electron calls the same function again with its main bundle's code as `hostSources`: a server module that code imports stays a separate file, so the main process and the server share one copy of its state. Bun's bundler reads the emitted JavaScript and its map ends there, so the script chains it with each module's own map and a stack trace still names the TypeScript line. It passes file URLs, because the chaining resolves sources as URLs and reads a Windows path as a relative one. The chaining is Babel's `@jridgewell/remapping`, resolved through `@babel/core`, which this package already declares.

### Why the desktop graph is preloaded and not left to dynamic imports

The packaged entry waits for the local server's runtime configuration before its dynamic app import can run. Protocol-gated preloads fetch that graph during the wait while keeping network clients, including phones, from downloading the desktop app.

### Why React transforms persist on disk and not only in Vite memory

The React Compiler dominates cold development startup, and its output depends on source and compiler configuration. Repository-relative keys and a root placeholder let worktrees reuse that output across restarts without retaining another checkout's paths.

The local verification stand can schedule a cache miss through the plugin's `api.transformMiss`. The original hook handles all other callers and bypasses. The cache still owns the key, lookup, serialization and write. The stand must preserve the plugin's emitted code, source map and diagnostics.

Builds read and write the same cache. A first build compiles about 3,000 modules in the plugin's worker pool. A worker takes close to 1 GB, so memory limits their number: one per 8 GB of RAM, at most four and at most half the cores. `OPENCHAMBER_BABEL_WORKERS` sets the number for a build or a dev server; a dev server otherwise compiles on its own thread. `OPENCHAMBER_BABEL_CACHE_DIR` moves the cache; the isolated dev instance uses it to share compiled modules although its home folder is its own.

The compiler changes a function only when it creates JSX, calls a `useName` hook or carries a `use memo` or `use forget` directive. A `.ts` module without a hook name or directive therefore skips Babel. The plugin's own filter admits every module with a capitalized word, which includes all the translations, and parsing those was most of a build.

### Why `bun run test` goes through a script

`vitest run && node --test ...` handed a file name to the last command and ran all of Vitest first. `scripts/run-tests.mjs` gives each name to the runner that owns it. It fails when a name before the first option is in no test file's path, because Vitest passes when any one of several names matches. Without names it runs both suites, and `scripts/pr-checks-workflow.test.mjs` checks that CI runs the same ones.

### Why shared pages use a separate bundle and not the app's chunks

The relay viewer executes shared pages without network access. A separate build replaces app-only modules and inlines all chunks and styles into a self-contained renderer; React's mode matches the JSX transform because production React has no `jsxDEV` export.

### Why runtime helpers have their own chunk and not an arbitrary vendor

Every dynamic import needs Vite's preload helper. Co-locating it with a large lazy vendor makes that vendor part of eager bootstrap.

### Why styles stay with their importers and not vendor groups

An eager stylesheet grouped with a lazy engine makes that whole vendor eager. Keeping styles with their importers preserves lazy loading of the KaTeX engine.

### Why vendor identity uses the last package segment and not the first

Bun's isolated install nests the real package below `.bun/.../node_modules/`. Reading the first segment groups all dependencies together and pulls lazy dependencies into one eager chunk.

### Why language and diff modules split by usage and not package

Shiki languages and themes, CodeMirror legacy modes and highlight themes load individually, so package-wide chunks download unused registries. The eager diff parser also stays separate from the lazy highlighting renderer to preserve its small import graph.

### Why diagnostic output lives outside the package and not beside production assets

Electron copies this package into its ASAR, so diagnostic assets inside it enlarge the shipped app. Diagnostic builds identify work through maps and probes; production builds supply timing measurements, and an unmatched store transform fails the diagnostic build so notification counts cannot silently read zero.
