# electron-builder inserts this file at the top of the NSIS installer and
# uninstaller scripts. The build.nsis.include option in package.json points
# here.
#
# An executable that declares no DPI awareness is scaled by Windows as a
# bitmap, so the installer and the uninstaller look blurred at a display scale
# factor above 100 percent. NSIS scales its own dialogs when the manifest
# declares DPI awareness.
!define USER_FOLDER_INCLUDE "${__FILEDIR__}\installer-user-folder.nsh"

!macro customHeader
  !include "${USER_FOLDER_INCLUDE}"
  ManifestDPIAware true
!macroend

# Task Manager names a process after its executable file. The app's long-lived
# processes start from hard links to OpenChamber.exe that carry their names
# (PROCESS_TITLES in packages/web/server/lib/process-title.ts), so each shows
# as itself instead of another OpenChamber. A hard link is the same signed
# file, so it costs no disk space and keeps the signature. Each install links
# them again, since the files it replaced are new ones.
!macro linkProcessName NAME
  Delete "$INSTDIR\${NAME}.exe"
  System::Call 'kernel32::CreateHardLinkW(w "$INSTDIR\${NAME}.exe", w "$INSTDIR\${APP_EXECUTABLE_FILENAME}", p 0) i .r0'
!macroend

!macro customInstall
  !insertmacro linkProcessName "OpenChamber Server"
  !insertmacro linkProcessName "OpenCode"
  !insertmacro linkProcessName "OpenChamber Git"
  !insertmacro linkProcessName "OpenChamber Files"
  !insertmacro linkProcessName "OpenChamber Extension"
!macroend

!macro customUnInstall
  Delete "$INSTDIR\OpenChamber Server.exe"
  Delete "$INSTDIR\OpenCode.exe"
  Delete "$INSTDIR\OpenChamber Git.exe"
  Delete "$INSTDIR\OpenChamber Files.exe"
  Delete "$INSTDIR\OpenChamber Extension.exe"
!macroend
