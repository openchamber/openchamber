#!/usr/bin/env bash
# Refuse a Windows package whose core programs use AVX2 or newer instructions
# outside functions that select those instructions after checking the CPU.
# Mirrors distribution/floor.sh, but allows exact functions instead of a share.
#
#   floor.sh UNPACKED-PACKAGE [PDB-DIRECTORY]
set -euo pipefail
export LC_ALL=C
pkg=$(realpath -e "${1:?unpacked package}")
pdbdir=${2:+$(realpath -e "$2")}
here=$(cd "$(dirname "$0")" && pwd -P)
allow=$here/floor.allow
[[ -f $allow ]] || { echo "Missing $allow" >&2; exit 1; }
newer='%[yz]mm|\t(v[a-z0-9]+|andn|bzhi|mulx|rorx|sarx|shlx|shrx|movbe|vfm[a-z0-9]+) '
declare -A allowed=()
while IFS=$'\t' read -r binary function; do
  [[ -n ${binary:-} && $binary != \#* ]] || continue
  allowed["$binary|$function"]=1
done < "$allow"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
symbolizer=
failed=0
for file in bin/openchamber-server.exe bin/openchamber.exe bin/openchamber.node \
    libexec/server.exe libexec/oc-cli-commands.exe libexec/oc-workflow-vm.exe; do
  [[ -f $pkg/$file ]] || continue
  base=${file##*/}
  if objdump -t "$pkg/$file" 2>/dev/null | grep 'runtime\.text' >/dev/null; then
    mapfile -t funcs < <(objdump -d --no-show-raw-insn "$pkg/$file" |
      awk -v new="$newer" '
        /^[0-9a-f]+ <.*>:/ { fn=$0; sub(/^[0-9a-f]+ </,"",fn); sub(/>:$/,"",fn); next }
        /^ +[0-9a-f]+:/ && $0 ~ new { c[fn]++ }
        END { for (k in c) print c[k], k }')
  else
    mapfile -t addrs < <(objdump -d --no-show-raw-insn "$pkg/$file" |
      awk -v new="$newer" '/^ +[0-9a-f]+:/ && $0 ~ new { sub(/:$/,"",$1); print $1 }')
    (( ${#addrs[@]} )) || { echo "$base: no newer processor instructions"; continue; }
    pdb=
    if [[ -n ${pdbdir:-} && -s $pdbdir/${base%.exe}.pdb ]]; then pdb=$pdbdir/${base%.exe}.pdb; fi
    [[ -n $pdb ]] || { echo "$base: cannot resolve functions without ${base%.exe}.pdb" >&2; failed=1; continue; }
    if [[ -z $symbolizer ]]; then
      symbolizer=$(command -v llvm-symbolizer-18 || command -v llvm-symbolizer || true)
    fi
    [[ -n $symbolizer ]] || { echo 'Missing llvm-symbolizer to resolve Windows functions' >&2; exit 1; }
    mkdir -p "$tmp/$base"
    ln -s "$(realpath -e "$pkg/$file")" "$tmp/$base/$base"
    ln -s "$(realpath -e "$pdb")" "$tmp/$base/${base%.exe}.pdb"
    mapfile -t funcs < <(printf '0x%s\n' "${addrs[@]}" |
      "$symbolizer" --obj="$tmp/$base/$base" --no-inlines --output-style=GNU |
      awk 'NR % 2 == 1 { c[$0]++ } END { for (k in c) print c[k], k }')
  fi
  total=0
  while read -r count name; do
    [[ -n ${name:-} ]] || continue
    total=$((total + count))
    if [[ -n ${allowed["$base|$name"]:-} ]]; then
      echo "$base: allowed $count $name"
    else
      echo "$base: refused $count $name: not in floor.allow" >&2
      failed=1
    fi
  done <<< "$(printf '%s\n' "${funcs[@]}")"
  echo "$base: $total newer instructions"
done
((failed == 0)) && echo 'Windows processor floor: only allowlisted CPU-dispatched functions use newer instructions'
exit "$failed"
