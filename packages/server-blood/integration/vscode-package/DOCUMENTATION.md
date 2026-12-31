# VS Code on Linux without the web server

The extension host owns the bridge and starts the standalone OpenCode CLI.
Its webview talks to that bridge. The Linux Blood archive and the VSIX are
separate deliverables. The extension adds no Blood HTTP coverage.

VS Code imports `packages/host-shared` directly. `host-modules.tsv`
records 138 extension inputs, 15 additional TypeScript inputs and 4 files
used by JavaScript tests outside tsconfig. The second column holds the bytes a
module added to the minified extension when its row was written, or `-` when the
bundle leaves it out. The third is 1 when the VS Code tsconfig includes it.
The check compares both sets with the build and names each missing or stale row.
The host shares management of OpenCode, trust,
settings, Git, quotas and enterprise policy with web.

Run `bash packages/server-blood/integration/vscode-package/check-source.sh`
from the repository root on Linux with the Bun cache populated. Bubblewrap
mounts the sources read-only, limits the network to loopback and supplies
an empty home. The check excludes both the web and Electron workspaces
before the offline frozen install,
compiles the SDK and account-core, checks host types
and runs VSCE with the normal prepublish script. It compares the packaged
host with a separate esbuild invocation and checks the manifest, webview,
external imports and exact shared input list. It also fails when Tailwind did
not compile the webview CSS, which Vite allows silently without the root
`postcss.config.js`. Tailwind reads the root `.gitignore` to skip build output.
It removes the temporary VSIX
on exit. To keep the verified VSIX for the editor run, set `OC_VSIX_OUTPUT`
to a new file in a private directory. This checks packaging, not execution
in the editor.

For headless activation in a private loopback namespace with an empty home,
extract the VSIX and run this from `packages/server-blood` with `editor` set
to the Linux 1.85.0 directory and `extension` to the absolute extracted
`extension` directory:

```bash
ELECTRON_RUN_AS_NODE=1 "$editor/code" distribution/integration/activate.mjs "$extension" --ms-enable-electron-run-as-node
ELECTRON_RUN_AS_NODE=1 "$editor/code" distribution/integration/activate.mjs "$extension" --connected --ms-enable-electron-run-as-node
```

The adapter supplies a synthetic VS Code API. The first run tests an offline
endpoint. The second requires an activity subscription and cancellation at
shutdown. Both refuse sockets and subprocesses. The normal host bundle
redirects the SDK's `Promise.withResolvers` without changing the global
shared with other extensions.

