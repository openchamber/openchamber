# CODE compatibility check

From the checkout root on Linux, pass the Electron executable inside an unpacked VS Code installation:

```sh
bun --no-env-file packages/server-blood-checks/vscode/scenario.mjs /path/to/VSCode-linux-x64/code
```

Requires the workspace's esbuild, Git, Xvfb with xauth, iproute2 and permission to create user, mount and network namespaces. The runner mounts the installation read-only, enables loopback and starts a fresh development host with two disposable Git roots. Its test entry checks the home and data directories before activating the bundled bridge. The host runs without the Chromium sandbox inside the namespace, so use trusted binaries and sources only.

VS Code owns these calls independently of the web and Blood servers. The fixture supplies the OpenCode address, responses and a webview message sink. It drops the first SSE connection after delivery and observes the second close on stop. Both repositories contain a different file under the same name to catch accidental staging in the first root.

This exercises the checkout's bridge and `ChatViewProvider` stream handlers in the VS Code extension host. Full webview interaction, OpenCode discovery, real upstream support and VSIX installation have separate tests.
