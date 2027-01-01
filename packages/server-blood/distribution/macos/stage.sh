# Select complete source modules for both Darwin targets. Also used for
# cross-compiling the release IR on Linux, without an Apple linker or SDK.
mac_sources() {
  local work=$1 kit=$2 account= server=$PWD
  mkdir -p "$work"/{include,.blood/pkgs,workflow,owner,commands}
  bash distribution/sources.sh "$work" standalone darwin
  cp workspace.blood package.lock "$work/"
  cp integration/git-live-sdk/server-signals.h "$work/include/"
  cp integration/native-npm-owner/owner/{*.blood,*.c} "$work/owner/"
  cp integration/cli-native-package/darwin-control.h "$work/owner/"
  cp integration/cli-native-package/darwin-control.h "$work/server/"
  cp integration/{darwin-process/process.h,darwin-channel/local.h} "$work/owner/"
  cp integration/native-workflow-host/src/*.blood "$work/workflow/"
  # The commands of the CLI are a checkout of their own, see its build.sh.
  cp integration/cli-commands/{*.blood,package.lock} "$work/commands/"
  cp -R domains/http "$work/commands/"
  printf 'namespace occli\n\npub fn version() -> str {\n    "%s".clone()\n}\n' "$(node -p 'require("../../package.json").version')" > "$work/commands/version.blood"
  cp distribution/macos/overlay/integration/native-workflow-host/src/transport.c "$work/workflow/"
  OC_GO_SOURCES_ONLY=1 source distribution/go.sh
  cp integration/darwin-process/process.h "$work/git/plat/"
  cp integration/darwin-channel/local.h "$work/git/"
  mkdir "$work/git/sys"
  cp -R "$(go env GOROOT)/src/cmd/vendor/golang.org/x/sys/unix" "$work/git/sys/"
  printf 'module golang.org/x/sys\n\ngo 1.27\n' > "$work/git/sys/go.mod"
  while read -r hash; do
    cp -R "$kit/blood/pkgs/$hash" "$work/.blood/pkgs/"
  done < <(sed -n 's/.*hash: "blake3:\([0-9a-f]*\)".*/\1/p' package.lock | sort -u)
  bun --no-env-file --no-install distribution/route-ids.mjs "$work/server"
}
