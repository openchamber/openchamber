# Offline upgrade and rollback on Linux x86-64

Pass two trusted installation directories with different `libexec/server`
executables. Each needs its own `bin/openchamber`, UI, libraries and
checksums. Use unpacked direct packages or the package directories from
offline npm installs. Run from the checkout root with Node 24 in `/usr/bin`,
Bun, Bubblewrap and Linux user namespaces.

```sh
bash packages/server-blood/distribution/integration/check.sh /path/to/previous /path/to/candidate
```

The check verifies both releases and mounts them read-only in a private
network and PID namespace. It uses each release's CLI to start the server,
check status and projects, and stop it. Both versions use one disposable
profile. The first sets session warming to 120 minutes. The second reads
120 and writes 180. After rollback the first must read 180. Each rejects
45 without changing the saved value. A separate mount hides the candidate's
libraries to check that startup fails before changing the profile.

## Installed desktop and extension

Provide `OC_VSIX` for offline and connected activation with a synthetic
extension host. Use the [source package check](../../integration/vscode-package/DOCUMENTATION.md)
to verify the build itself. Set `OC_PACK_GUI=1` to exercise a packaged
Electron app under Xvfb. `OC_DESKTOP_DIR` defaults to the `linux-unpacked`
output in `packages/electron/dist`. Set `OC_CODE_DIR` as well to install
the supplied VSIX in VS Code. Use absolute paths.

```sh
OC_PACK_GUI=1 OC_DESKTOP_DIR=/path/to/linux-unpacked \
  OC_CODE_DIR=/path/to/VSCode-linux-x64 OC_VSIX=/path/to/openchamber.vsix \
  bash packages/server-blood/distribution/integration/check.sh /path/to/previous /path/to/candidate
```

The GUI checks require `xvfb-run`, `xauth` and the desktop runtime libraries.
Only loopback is available. Electron opens the packaged UI with an embedded
server, then twice with a separate service. Each run checks rendering,
Blood health, refusal of unauthenticated API requests and shutdown. VS Code
opens the installed extension and checks that a font size change survives a
restart. Its external API points at a closed loopback port.
