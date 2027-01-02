#!/usr/bin/env bash
# Refuse a Linux package that needs a newer system or processor than the app did
# when Node 24 ran its server: glibc 2.28 (Debian 10, RHEL 8) and no AVX2, or
# plain ARMv8.0 on arm64. Raising a limit here stops the app for people whose
# copy updates itself, so it is a product decision.
#
#   floor.sh UNPACKED-PACKAGE
#
# OC_THIS_MACHINE_ONLY=1 lets a package through that was built without a release
# kit, to try it on the machine that built it. Releases never set it.
set -euo pipefail
export LC_ALL=C
if [[ ${OC_THIS_MACHINE_ONLY:-} == 1 ]]; then
  echo 'System floor not checked: this package is for the machine that built it' >&2
  exit
fi
cd "${1:?unpacked package}"
failed=0
count=0
newest() { sort -V | tail -1; }
while IFS= read -r -d '' file; do
  [[ $(head -c4 "$file" | od -An -tx1 | tr -d ' ') == 7f454c46 ]] || continue
  count=$((count + 1))
  limit=2.28
  # Prebuilt modules of OpenCode, the same files the old package had. OpenCode
  # starts without the one that needs 2.30.
  if [[ $file == ./libexec/opencode-server/assets/* ]]; then limit=2.30; fi
  versions=$(readelf -VW "$file")
  needs=$(sed -n '/Version needs section/,$p' <<< "$versions" | { grep -oE 'GLIBC_[0-9.]+' || true; } | sed 's/GLIBC_//' | newest)
  if [[ -n $needs && $(printf '%s\n' "$needs" "$limit" | newest) != "$limit" ]]; then
    echo "$file needs glibc $needs, the limit is $limit" >&2
    failed=1
  fi
  if grep -q GLIBC_ABI_DT_RELR <<< "$versions"; then
    echo "$file needs glibc 2.36 for packed relocations" >&2
    failed=1
  fi
done < <(find . -type f -print0)
((count > 10)) || { echo 'No programs found in the package' >&2; exit 1; }
# Libraries pick faster code for the processor while running. Code compiled for
# a newer processor as a whole has such instructions all over.
case $(uname -m) in
  x86_64) newer='%[yz]mm|\t(v[a-z0-9]+|andn|bzhi|mulx|rorx|sarx|shlx|shrx|movbe|vfm[a-z0-9]+) ' ;;
  aarch64) newer='\t(cas|casa|casal|casl|swp|swpa|swpal|swpl|ldadd|ldadda|ldaddal|ldaddl|ldset|ldclr|ldapr|sdot|udot|fmlal)[bh]? ' ;;
esac
for file in libexec/{server,npm-owner,oc-cli-commands,oc-workflow-vm} bin/openchamber{,.node}; do
  [[ -f $file ]] || continue
  read -r all new < <(objdump -d --no-show-raw-insn "$file" | awk -v new="$newer" '/^ +[0-9a-f]+:/{all++; if ($0 ~ new) hits++} END{print all+0, hits+0}')
  echo "$file: $new of $all instructions are for newer processors"
  if ((all == 0 || new * 100 > all * ${OC_FLOOR_SHARE:-2})); then
    echo "$file is compiled for a newer processor. Build with BLOOD_CPU=generic" >&2
    failed=1
  fi
done
((failed == 0)) && echo "System floor: $count programs and libraries start on glibc 2.28"
exit "$failed"
