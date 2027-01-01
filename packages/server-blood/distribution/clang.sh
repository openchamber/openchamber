# -isystem comes after the -I of a package, so occrypt gets the headers of AWS-LC
# and not the OpenSSL ones of a kit.
flags=(-ffp-contract=off -isystem "$work/include" "-I$PWD/integration" "-L$work/lib")
if [[ ${install_store:-false} == true ]]; then
  read -ra store_flags <<< "${OC_NIX_FLAGS:?}"
  flags+=(-isystem "$OC_SYSROOT/include" "${store_flags[@]}")
fi
if [[ $(uname -s) == Darwin ]]; then
  flags+=(-D_DARWIN_C_SOURCE '-Wl,-rpath,@executable_path/../lib' -framework CoreFoundation -framework Security -lresolv)
else
  flags+=("-Wl,-rpath-link,$work/lib")
fi
if [[ ${OC_DEV:-} == 1 ]]; then
  flags+=("-Wl,--disable-new-dtags,-rpath,$work/lib")
  if [[ $(uname -s) == Linux ]] && command -v ld.lld >/dev/null; then flags+=(-fuse-ld=lld); fi
elif [[ -n $account ]]; then
  flags+=('-Wl,--disable-new-dtags,-rpath,$ORIGIN/../lib')
fi
multiarch=$(uname -m)-linux-gnu
if [[ -n ${OC_NATIVE_PREFIX:-} ]]; then
  export OC_NATIVE_LIB="$OC_NATIVE_PREFIX/lib/$multiarch"
  # Blood runs clang with a clean environment, so CPATH is not inherited.
  flags+=(-isystem "$OC_NATIVE_PREFIX/include" "-L$OC_NATIVE_LIB" "-Wl,-rpath-link,$OC_NATIVE_LIB")
  if [[ ${OC_DEV:-} == 1 ]]; then flags+=("-Wl,-rpath,$OC_NATIVE_LIB"); fi
fi
if [[ -n ${OC_OPENSSL_INCLUDE:-} ]]; then flags+=(-isystem "$OC_OPENSSL_INCLUDE"); fi
if [[ -n ${OC_OPENSSL_LIB:-} ]]; then
  flags+=("-L$OC_OPENSSL_LIB")
elif [[ -n ${OC_OPENSSL_INCLUDE:-} && -f /usr/lib/$multiarch/libcrypto.so.3 ]]; then
  # A runtime-only OpenSSL installation lacks the unversioned linker name.
  ln -sfn "/usr/lib/$multiarch/libcrypto.so.3" "$work/lib/libcrypto.so"
fi
export BLOOD_CC="$work/clang"
if [[ -n ${oc_native_key:-} ]]; then
  flags+=("-DOC_INPUTS_$oc_native_key")
  BLOOD_CC="$work/server-cc"
  if [[ ${install_store:-false} == true ]]; then BLOOD_CC="$OC_SYSROOT/bin/server-cc"; fi
  if [[ ${scope:-} == domains ]]; then
    BLOOD_CC="$work/domain-cc"
    flags=("-L$callbacks" "${flags[@]}")
  fi
fi
{
  printf '#!%s\nexec %q ' "${OC_NIX_SHELL:-/bin/bash}" "$(command -v clang)"
  printf '%q ' "${flags[@]}"
  echo '-Qunused-arguments "$@"'
} > "$BLOOD_CC.new"
if cmp -s "$BLOOD_CC.new" "$BLOOD_CC"; then
  rm "$BLOOD_CC.new"
else
  chmod 700 "$BLOOD_CC.new"
  mv -f "$BLOOD_CC.new" "$BLOOD_CC"
fi
