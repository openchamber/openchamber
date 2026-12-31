# Shared host libraries

VS Code, Electron and the web server use the same implementations here.
Keep relative imports within this package and declare runtime dependencies
in its manifest. The VSIX and native Electron builds run without `packages/web`.

`packages/web/server/lib` re-exports these modules for existing source consumers.
The web build places the compiled implementations at the same paths under
`build/server/lib` so Electron can hash and ship `build/server` alone. Keep
the relative layout identical and reserve each matching server path for
its re-export. A TypeScript project reference keeps the server compiler
inside its own source boundary. The separate host compilation writes the
implementations and source maps directly to their final locations.

When adding an extension dependency, update the measured input list in
`packages/server-blood/integration/vscode-package/host-modules.tsv` and
run `check-source.sh` there. A partial source export of the web server
needs `packages/web/server` and `packages/host-shared/lib`. Export the
shared manifest and build config too when compiling the server. A fixture
that stages a flat library tree can place each shared implementation at
its matching path in the temporary `server/lib`.
