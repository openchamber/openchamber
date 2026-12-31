#!/bin/bash
# Compile every ported C file against the real SDK and run the tunnel child.
# Needs only a C compiler. git_fetch.c and ocrepo need libgit2 and follow in
# build.sh.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
work=$(mktemp -d "${TMPDIR:-/tmp}/oc-shims.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
cc=(clang -std=gnu11 -O2 -Wall -Wextra -Werror -DOC_TUNNEL_CONTROL)
sources=(server/{control_pin,model_files,preview_io,tunnel_io}.c)
if [[ $(uname -s) == Darwin ]]; then sources+=(integration/profile-handoff/guard/environment.c); fi
for file in "${sources[@]}"; do
  "${cc[@]}" -c "$file" -o "$work/$(basename "$file" .c).o"
  echo "compiled $file"
done
"${cc[@]}" -UNDEBUG integration/mac-package/tunnel.c "$work/tunnel_io.o" -lpthread -o "$work/tunnel"
mkdir "$work/bin"
cat > "$work/bin/cloudflared" <<'FAKE'
#!/bin/bash
case $1 in
  token) secret=$(cat /dev/fd/3); echo "token=${#secret}:${secret:0:4}" ;;
  fail) exit 3 ;;
  hold) sleep 60 & echo "held $$ $!"; wait ;;
  stubborn) trap '' TERM; sleep 60 & echo "held $$ $!"; wait ;;
  escape) setsid sleep 60 & echo "held $$ $!"; wait ;;
  leave) sleep 60 & echo "held $$ $!" ;;
esac
FAKE
chmod 700 "$work/bin/cloudflared"
HOME=$work PATH="$work/bin:/usr/bin:/bin" "$work/tunnel"
echo "$(uname -sm): shims passed"
