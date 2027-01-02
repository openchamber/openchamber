#!/usr/bin/env bash
# Refuse a Windows package whose programs need a newer processor than the old
# server did: any x86-64 CPU without AVX2. Mirrors the Linux floor check.
#
#   floor.sh UNPACKED-PACKAGE
set -euo pipefail
export LC_ALL=C
cd "${1:?unpacked package}"
newer='%[yz]mm|\t(v[a-z0-9]+|andn|bzhi|mulx|rorx|sarx|shlx|shrx|movbe|vfm[a-z0-9]+) '
failed=0
for file in bin/openchamber-server.exe bin/openchamber.exe \
    libexec/server.exe libexec/oc-cli-commands.exe libexec/oc-workflow-vm.exe; do
  [[ -f $file ]] || continue
  read -r all new < <(objdump -d --no-show-raw-insn "$file" |
    awk -v new="$newer" '/^ +[0-9a-f]+:/{all++; if ($0 ~ new) hits++} END{print all+0, hits+0}')
  echo "$file: $new of $all instructions are for newer processors"
  if ((all == 0 || new * 100 > all * ${OC_FLOOR_SHARE:-2})); then
    echo "$file is compiled for a newer processor. Build with BLOOD_CPU=generic" >&2
    failed=1
  fi
done
((failed == 0)) && echo 'Windows processor floor: programs start without AVX2'
exit "$failed"
