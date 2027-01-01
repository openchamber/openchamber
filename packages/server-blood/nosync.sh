# Sourced by dev.sh and parity/daily.sh: preload a library whose flushes do nothing.
# A test run asks for thousands of flushes, and they queue behind every other
# run on the machine. Stores and test folders here can all be rebuilt.
oc_nosync() {
  local lib=${XDG_CACHE_HOME:-$HOME/.cache}/openchamber/nosync-1.so new
  if [[ ! -s $lib ]]; then
    mkdir -p "${lib%/*}"
    new=$(mktemp "${lib%.so}.XXXXXXXX")
    clang -shared -fPIC -O1 -x c -o "$new" - <<'C' || { rm -f "$new"; return 0; }
int fsync(int fd) { (void)fd; return 0; }
int fdatasync(int fd) { (void)fd; return 0; }
C
    mv -f "$new" "$lib"
  fi
  export LD_PRELOAD=$lib
}
