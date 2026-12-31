# OpenChamber Desktop: the Electron GUI, packaged the way the Linux AppImage
# is assembled (see packages/electron/README.md "Packaging" and the Linux job
# in .github/workflows/release.yml), but using nixpkgs' Electron instead of
# electron-builder's runtime download.
#
# Recipe parity with the AppImage build:
#   1. build:web-assets    -> done by openchamberCore (packages/web build)
#   2. prepare:opencode-server -> replaced by opencodeCli on the launcher's
#                             PATH: the OpenCode CLI built from upstream's
#                             flake at the pinned tag (see runtimePath)
#   3. bundle:main         -> bun ./scripts/bundle-main.mjs
#   4. rebuild:native      -> node-pty rebuilt against the Electron headers
#   5. electron-builder    -> replaced by a plain Electron tree at
#                             $out/share/openchamber (resources/app instead
#                             of app.asar); the renamed executable is what
#                             makes Electron treat it as a packaged app.
#
# Wayland / hardware acceleration: electron's ozone platform hint defaults
# to "auto", which picks native Wayland (GPU-accelerated) on Wayland
# sessions and falls back to X11 elsewhere. `ozonePlatformHint` overrides
# the default for the baked-in launcher, `extraCommandLineFlags` appends
# chromium/electron flags (e.g. [ "--ozone-platform=wayland" ] to force
# Wayland, or [ "--disable-gpu" ] for software rendering). Both are also
# reachable at runtime without rebuilding: the env var
# ELECTRON_OZONE_PLATFORM_HINT and trailing command-line arguments are
# passed straight through.
{
  lib,
  stdenv,
  makeWrapper,
  makeDesktopItem,
  bun,
  nodejs,
  python3,
  electron,
  git,
  openssh,
  cloudflared,
  less,
  bash,
  coreutils,
  gnutar,
  bzip2,
  self,
  version,
  src,
  openchamberCore,
  opencodeCli,
  notifier ? null,
  windowBlur ? null,
  ozonePlatformHint ? "auto",
  extraCommandLineFlags ? [ ],
}:

let
  # The release desktop bundles OpenCode's server (packages/electron/opencode-server);
  # this build ships none, so the backend runs the CLI built from the pinned
  # upstream tag: from PATH through the launcher, and on macOS also through
  # LSEnvironment in Info.plist for Finder launches (see installPhase).
  # nixpkgs' own opencode is a different major and stays out.
  runtimePath = lib.makeBinPath [
    opencodeCli
    git
    openssh
    nodejs
    python3
    cloudflared
    less
    bash
    coreutils
    # tar + bzip2: the Docker recipe installs them for local dictation
    # model extraction (a .tar.bz2 unpacked via tar, #2887).
    gnutar
    bzip2
  ];

  desktopItem = makeDesktopItem {
    name = "openchamber";
    desktopName = "OpenChamber";
    comment = "Desktop runtime for OpenChamber";
    exec = "openchamber-desktop %U";
    icon = "openchamber";
    categories = [ "Development" ];
    startupWMClass = "openchamber";
    mimeTypes = [ "x-scheme-handler/openchamber" ];
    terminal = false;
  };
in
stdenv.mkDerivation {
  pname = "openchamber-desktop";
  inherit version src;

  nativeBuildInputs = [
    bun
    nodejs
    python3
    makeWrapper
  ];

  configurePhase = ":";

  buildPhase = ''
    # Runtime tree: the same layout the server CLI ships...
    cp -a "${openchamberCore}/lib/openchamber" ./app
    chmod -R u+w ./app

    # Add the electron sources so bundle:main resolves its inlined deps
    # (electron-context-menu, electron-log, electron-updater) from the
    # hoisted node_modules, as in the workspace. Bun keeps those deps in the
    # per-package node_modules (relative symlinks into the root .bun store),
    # so overlay them from the pinned deps tree.
    cp -a packages/electron ./app/packages/electron
    cp -a "${openchamberCore.passthru.bunDeps}/packages/electron/node_modules" \
      ./app/packages/electron/node_modules

    # The main process inlines translations shared with the UI through relative
    # imports (../ui/src). Only the bundle step reads them; installPhase leaves
    # packages/ui out of the app.
    mkdir -p ./app/packages/ui
    ln -s "$PWD/packages/ui/src" ./app/packages/ui/src
    # bundle:main also rewrites its output with the server build's
    # one-byte-source helper and reads bundle-server-runtime.mjs, which
    # imports vite. A copy, not a link: module resolution follows a symlink
    # to its real path, and the source tree has no node_modules to find vite
    # in. Removed again before installPhase copies packages/web into the app.
    cp -r packages/web/scripts ./app/packages/web/scripts

    # bundle:main — small electron-* deps get inlined; @openchamber/web and
    # the native modules stay external and resolve from node_modules at
    # runtime, exactly as in the packaged AppImage.
    (
      cd ./app/packages/electron
      bun ./scripts/bundle-main.mjs
    )
    rm -r ./app/packages/web/scripts

    # ...plus rebuild:native. Under Electron the server runs on Node, so
    # node-pty must exist as a compiled addon. bun-pty stays untouched: its
    # import is guarded by isBunRuntime and never reached under Electron.
    nodePtyDir=$(readlink -f ./app/node_modules/node-pty)
    (
      cd "$nodePtyDir"
      node "${nodejs}/lib/node_modules/npm/node_modules/node-gyp/bin/node-gyp.js" rebuild \
        --nodedir="${electron.headers}" --release
    )
  '';

  installPhase = ''
    ${if stdenv.hostPlatform.isDarwin then ''
      mkdir -p "$out/Applications"
      cp -a "${electron.dist}/Electron.app" "$out/Applications/OpenChamber.app"
      chmod -R u+w "$out/Applications/OpenChamber.app"
      tree="$out/Applications/OpenChamber.app/Contents"
      resources="$tree/Resources"
      mv "$tree/MacOS/Electron" "$tree/MacOS/OpenChamber"
      executable="$tree/MacOS/OpenChamber"
      cp "${self}/packages/electron/resources/icons/icon.icns" "$resources/openchamber.icns"
      python3 - "$tree/Info.plist" "${self}/packages/electron/package.json" <<'PY'
    import json
    import plistlib
    import sys
    path = sys.argv[1]
    with open(sys.argv[2]) as handle:
        package = json.load(handle)
    with open(path, "rb") as handle:
        info = plistlib.load(handle)
    info.update(
        CFBundleName="OpenChamber",
        CFBundleDisplayName="OpenChamber",
        CFBundleExecutable="OpenChamber",
        CFBundleIdentifier=package["build"]["appId"],
        CFBundleIconFile="openchamber.icns",
        CFBundleShortVersionString="${version}",
        CFBundleVersion="${version}",
        CFBundleURLTypes=[dict(CFBundleURLName="OpenChamber", CFBundleURLSchemes=["openchamber"])],
        NSLocalNetworkUsageDescription=package["build"]["mac"]["extendInfo"]["NSLocalNetworkUsageDescription"],
        NSAppleEventsUsageDescription=package["build"]["mac"]["extendInfo"]["NSAppleEventsUsageDescription"],
        NSCalendarsUsageDescription=package["build"]["mac"]["extendInfo"]["NSCalendarsUsageDescription"],
        NSCalendarsFullAccessUsageDescription=package["build"]["mac"]["extendInfo"]["NSCalendarsFullAccessUsageDescription"],
        NSCalendarsWriteOnlyAccessUsageDescription=package["build"]["mac"]["extendInfo"]["NSCalendarsWriteOnlyAccessUsageDescription"],
        NSRemindersUsageDescription=package["build"]["mac"]["extendInfo"]["NSRemindersUsageDescription"],
        NSRemindersFullAccessUsageDescription=package["build"]["mac"]["extendInfo"]["NSRemindersFullAccessUsageDescription"],
        NSCameraUsageDescription=package["build"]["mac"]["extendInfo"]["NSCameraUsageDescription"],
        # Finder and openchamber:// links start this executable directly, past the
        # wrapper's PATH, so name the pinned CLI here too. Settings still win.
        LSEnvironment=dict(OPENCODE_BINARY="${opencodeCli}/bin/opencode"),
    )
    with open(path, "wb") as handle:
        plistlib.dump(info, handle)
    PY
    '' else ''
      tree="$out/share/openchamber"
      mkdir -p "$tree"
      cp -a "${electron.dist}"/. "$tree/"
      chmod -R u+w "$tree"
      mv "$tree/electron" "$tree/openchamber"
      resources="$tree/resources"
      executable="$tree/openchamber"
    ''}
    mkdir -p "$resources"
    ${lib.optionalString stdenv.hostPlatform.isDarwin ''
      mkdir -p "$resources/opencode-server"
      $CC -O2 packages/electron/scripts/opencode-process-probe.c \
        -o "$resources/opencode-server/opencode-process-probe"
    ''}

    # resources/app = the unpacked equivalent of app.asar: the electron
    # package.json (main: dist-bundle/entry.mjs), the bundled main process,
    # preload, and the production node_modules.
    app="$resources/app"
    mkdir -p "$app"
    cp "${self}/packages/electron/package.json" "$app/package.json"
    cp -a ./app/packages/electron/dist-bundle "$app/dist-bundle"
    cp "${self}/packages/electron/preload.cjs" "$app/preload.cjs"
    cp -a ./app/node_modules "$app/node_modules"

    # Keep the workspace geometry (root package.json + node_modules +
    # packages/* side by side) so bun's relative links — e.g.
    # packages/web/node_modules/reflect-metadata -> ../../../node_modules/.bun
    # — keep resolving, and expose the workspace packages the way bun does.
    mkdir -p "$app/packages" "$app/node_modules/@openchamber"
    cp -a ./app/packages/web "$app/packages/web"
    cp -a ./app/packages/sdk "$app/packages/sdk"
    ln -s ../../packages/web "$app/node_modules/@openchamber/web"
    ln -s ../../packages/sdk "$app/node_modules/@openchamber/sdk"

    # extraResources (same set as the electron-builder config).
    cp -a ./app/packages/web/dist "$resources/web-dist"
    mkdir -p "$resources/icons"
    ${lib.optionalString (notifier != null) ''
    # The notification helper the server service runs while no window is
    # open (resources/notifier, like build:notifier stages it).
    install -Dm755 "${notifier}/bin/openchamber-notifier" "$resources/notifier/openchamber-notifier"
    ''}
    ${lib.optionalString (windowBlur != null) ''
    # The helper behind window transparency (resources/window-blur, like
    # build:notifier stages it).
    install -Dm755 "${windowBlur}/bin/openchamber-window-blur" "$resources/window-blur/openchamber-window-blur"
    ''}
    cp -a "${self}/packages/electron/resources/icons/icon.png" \
      "${self}/packages/electron/resources/icons/app-icon.png" \
      "${self}/packages/electron/resources/icons/tray" "$resources/icons/"
    mkdir -p "$out/bin"
    platformFlags=()
    ${lib.optionalString stdenv.hostPlatform.isLinux ''
    platformFlags=(
      --set CHROME_DEVEL_SANDBOX "$tree/chrome-sandbox"
      --set-default ELECTRON_OZONE_PLATFORM_HINT "${ozonePlatformHint}"
    )
    ''}
    makeWrapper "$executable" "$out/bin/openchamber-desktop" \
      --prefix PATH : "${runtimePath}" \
      --set NODE_ENV production \
      "''${platformFlags[@]}" \
      ${lib.strings.concatStringsSep " " (
        map (flag: "--add-flags ${lib.strings.escapeShellArg flag}") extraCommandLineFlags
      )}

    ${lib.optionalString stdenv.hostPlatform.isLinux ''
    # Desktop identity, same as the AppImage: executable openchamber, desktop
    # entry openchamber.desktop, StartupWMClass=openchamber.
    install -Dm644 "${desktopItem}/share/applications/openchamber.desktop" \
      "$out/share/applications/openchamber.desktop"
    install -Dm644 "${self}/packages/electron/resources/icons/app-icon.png" \
      "$out/share/icons/hicolor/512x512/apps/openchamber.png"
    install -Dm644 "${self}/packages/electron/resources/icons/app-icon.png" \
      "$out/share/pixmaps/openchamber.png"
    ''}
    ${lib.optionalString stdenv.hostPlatform.isDarwin ''
    # Changing the app bundle invalidates Electron's resource seal.
    /usr/bin/codesign --force --deep --sign - \
      --entitlements "${self}/packages/electron/resources/entitlements.mac.plist" \
      "$out/Applications/OpenChamber.app"
    ''}
  '';

  # Prebuilt Electron tree plus plain JS: keep everything pristine.
  dontFixup = true;

  passthru = {
    inherit opencodeCli openchamberCore;
  };

  meta = {
    description = "OpenChamber desktop GUI (Electron) for OpenCode";
    homepage = "https://github.com/openchamber/openchamber";
    license = lib.licenses.mit;
    mainProgram = "openchamber-desktop";
    platforms = [
      "x86_64-linux"
      "aarch64-linux"
      "aarch64-darwin"
    ];
  };
}
