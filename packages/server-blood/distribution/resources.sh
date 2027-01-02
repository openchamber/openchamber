#!/usr/bin/env bash
set -euo pipefail
umask 077
stage=$(realpath "$1")
shift
mkdir -p "$stage/include"
export OC_PRIVATE_WORKFLOW=${OC_PRIVATE_WORKFLOW:-paired}
compiler=$(command -v "${BLOOD:-blood}")
if (( ! $# )) && [[ $(uname -s) == Linux ]]; then
  runtime=$(command -v bun)
  if ! cmp -s "$runtime" "$stage/bun"; then
    install -m 700 "$runtime" "$stage/bun.new"
    mv -f "$stage/bun.new" "$stage/bun"
  fi
fi
versions=(psychoscript@0.20.0 acorn@8.16.0)
sources=()
if [[ $OC_PRIVATE_WORKFLOW == paired ]]; then
  for spec in "${versions[@]}"; do
    # Bun adds a hash to the name of a package with peers.
    for source in "../../node_modules/.bun/$spec"{,+*}"/node_modules/${spec%@*}"; do [[ ! -d $source ]] || break; done
    if [[ ! -d $source ]]; then source="${BUN_INSTALL_CACHE_DIR:-$HOME/.bun/install/cache}/$spec@@@1"; fi
    sources+=("$(realpath -e "$source")")
  done
fi
bash isolated.sh bun --no-install distribution/guest-page.mjs "$stage"
if [[ ${OC_DEV:-} == 1 ]]; then
  # Keep the two independent tools warm across edits to server.main.
  npm=$(sha256sum integration/linux-floor.h integration/native-npm-owner/{build.sh,owner/*.{blood,c}} "$compiler" "${BLOOD_CC:-$(command -v clang)}")
  workflow=$(sha256sum integration/linux-floor.h integration/native-workflow-host/{build.sh,engine.mjs,probe.c} \
    integration/workflow-native-engine/compiler.mjs distribution/{resources.sh,workflow-vm.mjs} \
    "$compiler" "$(command -v clang)" "$(command -v bun)")
  workflow+=$(find integration/native-workflow-host/src "${sources[@]}" -type f \
    ! -name '*_tests.blood' ! -path '*/.blood/*' -print0 | sort -z | xargs -0 sha256sum | sha256sum)
  workflow+="$OC_PRIVATE_WORKFLOW"
  if [[ ! -x $stage/npm-owner || ! -f $stage/npm.key || $(<"$stage/npm.key") != "$npm" ]]; then
    bash integration/native-npm-owner/build.sh "$stage"
    printf '%s\n' "$npm" > "$stage/npm.key"
  fi
  if grep -Eq '"extensions":[[:space:]]*\[[[:space:]]*\]' ../extensions/registry.json; then
    rm -f "$stage/include/oc_builtin.inc"
  else
    bash isolated.sh bun --no-install distribution/builtins.mjs "$stage" 0
  fi
  if [[ -x $stage/oc-workflow-vm && -s $stage/include/automation_digest.h &&
        ( $OC_PRIVATE_WORKFLOW == native || -x $stage/oc-workflow-engine ) &&
        -f $stage/workflow.key && $(<"$stage/workflow.key") == "$workflow" ]]; then exit 0; fi
  rm -f "$stage/workflow.key" "$stage/oc-workflow-engine"
else
  bash integration/native-npm-owner/build.sh "$stage"
  bash isolated.sh bun --no-install distribution/builtins.mjs "$stage" "$#"
fi
work=$(mktemp -d "$stage/vm.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
case ${OC_PRIVATE_WORKFLOW:-paired} in
native)
  [[ ! -L $stage/oc-workflow-vm && ! -e $stage/oc-workflow-engine && ! -L $stage/oc-workflow-engine ]]
  bash integration/native-workflow-host/build.sh "$stage"
  digest=$(sha256sum < "$stage/oc-workflow-vm" | cut -d' ' -f1)
  bytes=$(printf '%s' "$digest" | xxd -r -p | od -An -tu1 -v | xargs | tr ' ' ',')
  printf '#define OCWF_NATIVE_ONLY 1\nstatic const unsigned char automation_digest[32] = {%s};\n' "$bytes" > "$stage/include/automation_digest.h" ;;
paired)
mkdir "$work/node_modules"
for i in "${!versions[@]}"; do
  spec=${versions[$i]}
  name=${spec%@*}
  cp -R "${sources[$i]}" "$work/node_modules/$name"
done
cp integration/workflow-native-engine/compiler.mjs "$work/"
cp integration/native-workflow-host/engine.mjs "$work/"
bash integration/native-workflow-host/build.sh "$stage"
bash isolated.sh bun --no-install distribution/workflow-vm.mjs "$work" "$stage" "${versions[@]}"
;;
*) exit 2 ;;
esac
clang -I"$stage/include" -Iintegration -I"${OC_OPENSSL_INCLUDE:-/usr/include/node}" server/automation_vm.c \
  integration/native-workflow-host/probe.c -l:libcrypto.so.3 -o "$stage/wf-probe"
printf '%s' '{"op":"check","script":"export const meta={name:\"probe\",description:\"Probe\"};return 1"}' |
  "$stage/wf-probe" | grep -q '"kind":"compiled"'
rm "$stage/wf-probe"
if [[ ${OC_DEV:-} == 1 ]]; then printf '%s\n' "$workflow" > "$stage/workflow.key"; fi
if (( $# )); then
  go run integration/guest-launch/package.go "$stage" "$@"
fi
