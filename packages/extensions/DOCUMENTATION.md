# Built-in extension ownership

## Source and build

- `registry.json` is the app-owned allowlist. IDs use the reserved `openchamber-builtin-` prefix and remain stable across releases.
- Each package uses the ordinary SDK manifest and public SDK APIs. Built-in status does not expose private stores, credentials, or native bridges to its iframe.
- `scripts/build-builtin-extensions.mjs` copies only declared files, bundles declared entries, stamps the app version, and validates the staged output before replacing the previous complete bundle. Browser output is a self-contained IIFE. Node service output is ESM.
- Panel translations live with the package and use `HostReadyContext.locale`. They cannot consume the host React i18n context across the iframe boundary. Keep all 12 host locales covered.
- That all-locales rule binds the built-ins here only. An external extension keeps its own dictionaries, reads the app language from `HostReadyContext.locale` in frames and `query.locale` on a status source, and may ship any subset: untranslated text falls back to English, so a contribution of one language is accepted. The SDK has no translation mechanism and needs none. Either way, `zh-TW` never gets simplified strings, keys are semantic, and names, file names and log text stay verbatim.
- Web builds, web prepack and root postinstall prepare `packages/web/server/built-in-extensions/`. Packaged web-based Electron keeps it in `app.asar.unpacked/node_modules/@openchamber/web/build/server/built-in-extensions` and supplies that physical root to the backend.
- Without `packages/web/package.json`, postinstall and local builds use `packages/extensions/dist/built-in-extensions/`. Blood packaging passes explicit output directories to build the release registry under `server/built-in-extensions` and pin active resources under `libexec/built-in-extensions`. It never loads a local build into a running distribution.

## Runtime authority

- `server/lib/guests/builtins.js` parses the registry; `catalog.js` binds it to an instance's persistence path during server startup. HTTP requests and extension manifests cannot change that binding.
- Only packages reached through that registry, with a matching ID and a canonical directory inside its root, become `source: 'bundled'`. An invalid individual package is skipped without blocking valid packages; a missing or invalid registry is a startup/build failure.
- The server derives grants from the built-in's current declarations. Keep normal capability, path, credential-target and enabled-state checks. Automatic approval is not unrestricted authority.
- User installs cannot use the reserved namespace, even with `replace`. Built-ins cannot be removed, Git-updated or have their grants edited through the public API.
- `disabledGuests` persists the user's decision independently of code paths and versions. Provider credentials and extension storage stay in the instance data directory. Disable stops services and API access while retaining data and credentials.
- A built-in may take a service role (`provides: ["browser"]` or `["source-control"]`) under the same rules as a user install: the same manifest contribution, the same host-derived provider id (`ext-<id>`, so the id must be at most 28 characters, which leaves eight after the `openchamber-builtin-` prefix), the same outbound proxy and host-owned accounts, and Disable withdraws the provider while keeping its accounts. Built-in status grants nothing beyond what the role grants any extension. A Git host the app should own outright (device flow, uploads, review threads, creating changes by push) belongs in core as a provider module instead (`packages/web/server/lib/source-control/DOCUMENTATION.md`).
- Settings puts enabled built-in token/OAuth cards inside Built-in integrations. Other extension accounts stay in their existing section.
- Built-ins render wherever user extensions do: web, Electron and the mobile shell, direct or relay, with the phone's per-surface rules (`packages/sdk/DOCUMENTATION.md`, *On the phone*). VS Code keeps the existing explicit unsupported behavior. Migrate an existing core feature only after deciding its behavior on every surface where it already exists.

## Adding a package

1. Add its SDK manifest and source under this directory.
2. Add an ID/directory entry to `registry.json`, with explicit files and build entries.
3. Add source type-check/lint coverage to the root checks when introducing executable package source. Run the build command in the README and the focused build/catalog/route tests.
4. Check Enable/Disable, retained data, automatic grants, and account placement. A newly requested capability should appear in the server's granted set without an approval dialog.
5. Verify the web tarball includes the registry and built files. Native services also need the unpacked Electron resource path.
