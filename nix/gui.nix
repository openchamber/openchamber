# Both desktops consume the same verified direct installation as the CLI.
{
  lib, stdenv, makeWrapper, makeDesktopItem, bun, nodejs, python3, electron,
  git, openssh, cloudflared, less, bash, coreutils, gnutar, bzip2,
  swift, apple-sdk_27, self, version, src, openchamberCore, opencodeCli,
  notifier ? null, windowBlur ? null, ozonePlatformHint ? "auto", extraCommandLineFlags ? [ ],
}:
let
  mac = stdenv.hostPlatform.isDarwin;
  runtimePath = lib.makeBinPath [
    opencodeCli git openssh nodejs python3 cloudflared less bash coreutils gnutar bzip2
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
  nativeBuildInputs = [ bun nodejs makeWrapper ] ++ lib.optionals mac [ swift apple-sdk_27 ];
  OC_NIX_SHA256SUM = "${coreutils}/bin/sha256sum";
  configurePhase = ":";
  buildPhase = ''
    export HOME="$TMPDIR"
    cp -R "${openchamberCore.bunDeps}"/. .
    cp -R "${openchamberCore.ui}/sdk" packages/sdk/dist
    chmod -R u+w .
  '' + (if mac then ''
    # Use the release builder for app.asar, LaunchAgents, the notifier and
    # signIgnore. Deep signing would invalidate the embedded workflow pins.
    export PATH="$PATH:/usr/bin:/bin"
    # electron-builder preserves file modes before editing the plist and
    # executable UUID, so give it a writable distribution.
    export ELECTRON_OVERRIDE_DIST_PATH="$TMPDIR/electron"
    cp -R "${electron.dist}" "$ELECTRON_OVERRIDE_DIST_PATH"
    chmod -R u+w "$ELECTRON_OVERRIDE_DIST_PATH"
    cd packages/electron
    export OC_NIX_ELECTRON_VERSION=${electron.version} OC_NIX_OPENCODE=${opencodeCli}/bin/opencode
    export OC_NIX_SWIFTC=${swift}/bin/swiftc OC_NIX_CLANGXX=${stdenv.cc}/bin/clang++
    node scripts/package-blood.mjs --blood-ui ${openchamberCore} --dir
    cd ../..
  '' else ''
    OPENCHAMBER_DESKTOP_BLOOD_ROOT=${openchamberCore} bun packages/electron/scripts/bundle-main.mjs
  '');
  installPhase = (if mac then ''
    mkdir -p "$out/Applications"
    mv packages/electron/dist/mac-arm64/OpenChamber.app "$out/Applications/"
    tree="$out/Applications/OpenChamber.app/Contents"
    executable="$tree/MacOS/OpenChamber"
    test -x "$executable"
    test -s "$tree/Resources/app.asar"
    (cd "$tree/Resources/openchamber-native" && sha256sum --strict --quiet -c SHA256SUMS)
    /usr/bin/codesign --verify --strict "$out/Applications/OpenChamber.app"
    platformFlags=()
  '' else ''
    tree="$out/share/openchamber"
    mkdir -p "$tree"
    cp -a "${electron.dist}"/. "$tree/"
    chmod -R u+w "$tree"
    mv "$tree/electron" "$tree/openchamber"
    resources="$tree/resources"
    executable="$tree/openchamber"
    app="$resources/app"
    mkdir -p "$app"
    cp "${self}/packages/electron/package.json" "$app/package.json"
    cp -a packages/electron/dist-bundle "$app/dist-bundle"
    cp packages/electron/{preload,browser-panel-preload}.cjs "$app/"
    node --input-type=module - "$resources" <<'JS'
    import { chmodSync, readFileSync } from 'node:fs';
    import { installBloodResources, installBloodBundle } from './packages/electron/scripts/blood-resources.mjs';
    const root = '${openchamberCore}';
    const manifest = JSON.parse(readFileSync('packages/electron/package.json'));
    await installBloodResources(root, process.argv[2], manifest);
    const bundle = process.argv[2] + '/openchamber-native/libexec/opencode-server';
    chmodSync(bundle, 0o755);
    await installBloodBundle(bundle, process.argv[2], manifest);
    JS
    mkdir -p "$resources/icons"
    ${lib.optionalString (notifier != null) ''
    install -Dm755 "${notifier}/bin/openchamber-notifier" "$resources/notifier/openchamber-notifier"
    ''}
    install -Dm755 "${windowBlur}/bin/openchamber-window-blur" "$resources/window-blur/openchamber-window-blur"
    cp -a "${self}/packages/electron/resources/icons/icon.png" \
      "${self}/packages/electron/resources/icons/app-icon.png" \
      "${self}/packages/electron/resources/icons/tray" "$resources/icons/"
    install -Dm644 "${desktopItem}/share/applications/openchamber.desktop" \
      "$out/share/applications/openchamber.desktop"
    install -Dm644 "${self}/packages/electron/resources/icons/app-icon.png" \
      "$out/share/icons/hicolor/512x512/apps/openchamber.png"
    install -Dm644 "${self}/packages/electron/resources/icons/app-icon.png" \
      "$out/share/pixmaps/openchamber.png"
    platformFlags=(
      --set CHROME_DEVEL_SANDBOX "$tree/chrome-sandbox"
      --set-default ELECTRON_OZONE_PLATFORM_HINT "${ozonePlatformHint}"
    )
  '') + ''
    mkdir -p "$out/bin"
    makeWrapper "$executable" "$out/bin/openchamber-desktop" \
      --prefix PATH : "${runtimePath}" \
      --set NODE_ENV production \
      "''${platformFlags[@]}" \
      ${lib.strings.concatStringsSep " " (
        map (flag: "--add-flags ${lib.strings.escapeShellArg flag}") extraCommandLineFlags
      )}
  '';
  dontFixup = true;
  passthru = { inherit opencodeCli openchamberCore; };
  meta = {
    description = "OpenChamber desktop GUI (Electron) for OpenCode";
    homepage = "https://github.com/openchamber/openchamber";
    license = lib.licenses.mit;
    mainProgram = "openchamber-desktop";
    platforms = [ "x86_64-linux" "aarch64-linux" "aarch64-darwin" ];
  };
}
