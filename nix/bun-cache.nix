{
  lib,
  runCommand,
  bun2nix,
  bun,
}:
src:
let
  bunNix = runCommand "bun-dependencies.nix" { nativeBuildInputs = [ bun2nix bun ]; } ''
    # Bun ignores removed workspaces. bun2nix still attempts to import
    # every workspace path from the lock, including stale entries.
    bun -e '
      const lock = Bun.JSONC.parse(await Bun.file("${src}/bun.lock").text());
      for (const [path, pkg] of Object.entries(lock.workspaces)) {
        if (!path || await Bun.file("${src}/" + path + "/package.json").exists()) continue;
        delete lock.workspaces[path];
        delete lock.packages[pkg.name];
      }
      await Bun.write("bun.lock", JSON.stringify(lock));
    '
    bun2nix -l bun.lock -c ${src}/ -o "$out"
  '';
in
bun2nix.fetchBunDeps {
  inherit bunNix;
  overrides = bun2nix.patchedDependenciesToOverrides {
    # Read patch keys from the manifest so each override uses the version
    # resolved in bun.lock without maintaining a separate Nix pin.
    patchedDependencies = lib.mapAttrs (_: path: src + "/${path}") (
      (builtins.fromJSON (builtins.readFile (src + /package.json))).patchedDependencies or { }
    );
  };
}
