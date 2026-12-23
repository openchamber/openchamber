# electron-builder's macro also asks Windows for the per-user Programs folder
# and copies far more text than the answer holds, which crashes some first
# installs. It then throws the copy away. This is the rest of that macro.
# packages/electron/DOCUMENTATION.md, "Why the installer has its own copy of
# setInstallModePerUser", says when to delete this file.
!macroundef setInstallModePerUser
!macro setInstallModePerUser
  StrCpy $installMode CurrentUser
  SetShellVarContext current
  ReadRegStr $perUserInstallationFolder HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${if} $perUserInstallationFolder != ""
    StrCpy $INSTDIR $perUserInstallationFolder
  ${else}
    StrCpy $INSTDIR "$LocalAppData\Programs\${APP_FILENAME}"
  ${endIf}
  !insertmacro GetDParameter $R0
  ${if} $R0 != ""
    StrCpy $INSTDIR $R0
  ${endIf}
!macroend
