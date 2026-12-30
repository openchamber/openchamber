# The desktop's window blur helper (packages/electron/native/window-blur): the
# app connects to the Wayland compositor through it while window transparency
# is on. It speaks the protocol itself, so it needs no system libraries.
{
  lib,
  rustPlatform,
  self,
  version,
}:

rustPlatform.buildRustPackage {
  pname = "openchamber-window-blur";
  inherit version;
  src = "${self}/packages/electron/native/window-blur";
  cargoLock.lockFile = "${self}/packages/electron/native/window-blur/Cargo.lock";

  meta = {
    description = "Window blur helper of the OpenChamber desktop app";
    homepage = "https://github.com/openchamber/openchamber";
    license = lib.licenses.mit;
    mainProgram = "openchamber-window-blur";
    platforms = lib.platforms.linux;
  };
}
