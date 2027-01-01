# Source this. Every compiler works on one job, whatever the host has.
export BLOOD_THREADS=1 BLOOD_JOBS=1 BLOOD_WORKERS=1
export GOMAXPROCS=1 GOFLAGS="${GOFLAGS:+$GOFLAGS }-p=1"
export MAKEFLAGS=-j1 CMAKE_BUILD_PARALLEL_LEVEL=1

oc_blood() {
  [[ $("${1:-blood}" --version 2>/dev/null) == 'blood 0.0.29 '* ]]
}
