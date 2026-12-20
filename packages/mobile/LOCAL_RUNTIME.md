# Android local Linux runtime

Status: implementation in progress. The Android APK still uses its existing remote-server connection flow until the native runtime manager, rootfs installer, and server launcher are integrated.

## Target architecture

The Android app will support two local Linux execution backends over one runtime contract:

- **Root Chroot**: on a device where the user explicitly grants Root and the kernel/SELinux policy permits the required operations, launch a Linux userland through a private mount namespace and the kernel `chroot(2)` syscall. This is the preferred performance path.
- **PRoot**: on devices without Root, run the same supported userland through PRoot. It is a compatibility path, not a kernel-isolated container.

The first supported root filesystem is Ubuntu 24.04 LTS on `arm64-v8a`. The bootstrap archive is pinned to Ubuntu Base 24.04.5:
- URL: `https://cdimages.ubuntu.com/ubuntu-base/releases/24.04/release/ubuntu-base-24.04.5-base-arm64.tar.gz`
- SHA-256: `a91d5a93010193712d346d761372b7c9db6dfcf093893161c64ca107f05914f2`
- Installed at `filesDir/local-linux/ubuntu-24.04.5/chroot/rootfs`

Ubuntu 26.04 LTS is a later compatibility target, not a floating `latest` dependency.

The OpenChamber web server, OpenCode engine, Node/Bun runtime, Agent shell tools, Git, ripgrep, and PTY processes must run inside the same Linux userland. Starting the HTTP server alone is not a successful runtime milestone: an Agent tool call must execute a real command and return its output.

## Android storage mount contract

The phone's shared internal storage is a first-class mount, not an optional convenience:

| Android host path | Ubuntu path | Purpose |
| --- | --- | --- |
| `/storage/emulated/0` | `/storage/emulated/0` | Main phone shared storage |
| `/storage/emulated/0` | `/sdcard` | Conventional Android/Linux compatibility path |
| App-owned `filesDir/openchamber-workspace` | `/workspace` | Current project/workspace, kept separate from the whole phone storage |

The Root Chroot launcher must fail with a distinct diagnostic if shared storage is not present or its bind mount fails. It must not silently start a session where the user expects phone files to be visible but they are not.

The initial mount does not expose Android's entire `/data`, credential stores, or the host root filesystem. Removable volumes can be added later as explicit, separately named mounts. Android's own storage/FUSE and SELinux policies still apply; mounting a path does not itself grant the app Android's all-files permission. The UI must make the access scope clear and use the appropriate Android permission or user-selected directory grant.

## Root Chroot launch contract

The Root launcher is responsible for:

1. Requesting Root only after an explicit user action and reporting unavailable, denied, timed-out, and granted states separately.
2. Locating a usable BusyBox and checking the exact applets used by the scripts: `unshare`, `mount`, `umount`, `chroot`, `mkdir`, `rm`, `mv`, `chmod`, `tar`, `gzip`, `sha256sum`, and `ash`. A visible `su` binary alone is not sufficient.
3. Verifying the installed rootfs marker and preparing the workspace before entering the namespace.
4. Creating a private mount namespace so per-session bind mounts do not leak into Android's global mount table.
5. Mounting `/proc`, `/dev`, and `/sys` only as required by the supported toolchain; keeping the phone-storage and workspace mounts explicit.
6. Entering the Ubuntu rootfs with `chroot`, setting a deterministic Linux environment, and starting the requested process.
7. Owning process groups, PTY resize/input/output, cancellation, logs, and cleanup for the complete process tree.

Chroot supplies a Linux userland; it is not a security sandbox. It does not by itself provide PID/network namespaces, cgroups, seccomp policy, or protection from a privileged process escaping its filesystem view. The implementation must not describe it as Docker/LXC-equivalent isolation.

## Storage and lifecycle rules

- Root Chroot and PRoot use separate rootfs directories and separate readiness markers.
- A running session is pinned to the backend and workspace selected at session creation. Root authorization changes must not silently migrate or replay an existing command.
- Mounts are session-scoped in a private mount namespace and are released when the owning process tree exits.
- Shared phone storage and `/workspace` are separate mounts. The workspace must not be used as a substitute for the whole phone storage.
- Rootfs archives must be version-pinned, SHA-256 verified, path/link validated during extraction, and installed atomically from a temporary directory.
- The APK should contain the small bootstrap/runtime manager, not the full Ubuntu rootfs. Rootfs installation happens into app-managed storage with visible progress and free-space checks.
- The host workspace is created by the Android app at `filesDir/openchamber-workspace` before Root is invoked, so it remains app-owned and writable by the app. The Chroot sees it at `/workspace`; it must not be created as a root-owned child of the rootfs directory.

## Current implementation slices

The first code slice adds a pure Java Chroot command builder and unit tests for:

- private mount namespace setup before chroot;
- required shared-storage bind mounts at both `/storage/emulated/0` and `/sdcard`;
- the separate `/workspace` bind mount;
- absolute-path validation and nested shell quoting.

The second slice adds an Android Root capability probe:

- `inspectRoot()` only checks for a discoverable `su` executable; it never invokes `su` and never opens a Root authorization prompt.
- `requestRootCapabilities()` is the explicit authorization path. The UI must invoke it only after a user action.
- The probe checks the effective UID, discovers known Magisk / KernelSU / APatch and PATH BusyBox locations, validates required applets, executes a private mount namespace probe, and tests an actual bind mount plus unmount in a temporary directory.
- Result states distinguish missing `su`, Root denial, timeout, missing/incomplete BusyBox, unavailable mount namespaces, and bind-mount failure.
- A Capacitor plugin exposes these operations to the UI, with TypeScript schema validation at the boundary.

The third slice adds the pinned Ubuntu Base installer:
- Downloads the official ARM64 archive over HTTPS to a temporary cache file and enforces a 64 MiB cap.
- Verifies the pinned SHA-256 before invoking Root; an unverified archive is never extracted.
- Uses BusyBox `unshare -m --propagation private` and `tar -xzpf` to extract into `rootfs.installing`.
- Checks that `/bin/sh` exists, prepares mountpoints for `/proc`, `/dev`, `/sys`, `/storage/emulated/0`, `/sdcard`, and `/workspace`, then writes the readiness marker.
- Swaps the new rootfs into place only after extraction/validation; an existing rootfs is restored if the rename fails.
- Returns distinct ABI, free-space, download, checksum, Root, BusyBox, timeout, and extraction states.


The fourth slice adds an initial Chroot smoke check:
- It invokes the BusyBox-backed launcher inside the private mount namespace.
- It checks that the Ubuntu shell starts, the guest reports `aarch64`, and the guest can see `/storage/emulated/0`, `/sdcard`, and `/workspace`.
- It returns bounded output and distinct mount/Root/RootFS failure states instead of treating a successful `su` invocation as proof that Linux is usable.

Focused Java and Bun tests cover command construction, probe/install result classification, and TypeScript result parsing. These are authored tests but have not yet been executed in a local Android/Gradle environment. The Root probe, installer, and smoke-check APIs are registered in Android and exposed to the UI layer, but no user-facing settings action has been added yet. The installer is not yet wired to a foreground service, PTY supervisor, PRoot rootfs path, or OpenChamber/OpenCode server launcher. The existing APK is not yet a self-contained local-server build.

## Reference and licensing

Eta is a useful architectural reference for its Root/PRoot capability split, private mount namespace, chroot userland, storage/workspace mounts, and native PTY design: https://github.com/Mangi-11/Eta

Eta is GPL-3.0 while OpenChamber is MIT-licensed. Use the architecture and public Linux interfaces as reference, but do not copy or port Eta source files into OpenChamber without a deliberate license review. This implementation is being written independently.
