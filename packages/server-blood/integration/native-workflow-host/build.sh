#!/bin/bash
set -euo pipefail
stage=$(realpath "$1")
cd "$(dirname "$0")/src"
export BLOOD_DB="$stage/wf-store" BLOOD_STD_SNAPSHOT=0
if [[ ${OC_PRIVATE_WORKFLOW:-paired} == native && $(uname -s) == Linux ]]; then
  # The native profile may never use the sibling engine channel.
  printf '#!/bin/sh\nexec "%s" -DOCWF_NATIVE_ONLY "$@"\n' "$(command -v clang)" > "$stage/wf-cc"
  chmod 700 "$stage/wf-cc"
  export BLOOD_CC="$stage/wf-cc"
elif [[ -n ${OC_NIX_WORKFLOW_CC:-} ]]; then
  export BLOOD_CC="$OC_NIX_WORKFLOW_CC"
else
  unset BLOOD_CC
fi
"${BLOOD:-blood}" build wfhost.main --release -o "$stage/oc-workflow-vm"
