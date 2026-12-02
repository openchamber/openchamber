# The desktop's native notification helper (packages/electron/native/notifier):
# the server service runs it to show notifications while no window is open.
# On Linux it speaks D-Bus through zbus, which is pure Rust, so it needs no
# system libraries. macOS gets its own helper, not this crate.
{
  lib,
  rustPlatform,
  self,
  version,
}:

rustPlatform.buildRustPackage {
  pname = "openchamber-notifier";
  inherit version;
  src = "${self}/packages/electron/native/notifier";
  cargoLock.lockFile = "${self}/packages/electron/native/notifier/Cargo.lock";

  meta = {
    description = "Native notification helper of the OpenChamber desktop app";
    homepage = "https://github.com/openchamber/openchamber";
    license = lib.licenses.mit;
    mainProgram = "openchamber-notifier";
    platforms = lib.platforms.linux;
  };
}
