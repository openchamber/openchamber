{ lib, rustPlatform, self, version }:

let
  src = builtins.path {
    path = self.outPath + "/packages/electron/native/window-blur";
    name = "window-blur";
  };
in
rustPlatform.buildRustPackage {
  pname = "openchamber-window-blur";
  inherit version src;
  cargoLock.lockFile = "${src}/Cargo.lock";

  meta = {
    description = "Wayland window blur helper for OpenChamber";
    homepage = "https://github.com/openchamber/openchamber";
    license = lib.licenses.mit;
    mainProgram = "openchamber-window-blur";
    platforms = lib.platforms.linux;
  };
}
