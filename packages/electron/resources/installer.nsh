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

  # electron-builder includes this only when customCheckAppRunning, below, is
  # not defined. Its process check needs both lines.
  !include "getProcessInfo.nsh"
  Var pid

  !ifndef BUILD_UNINSTALLER
    !include "${INSTALLER_INCLUDE_DIR}\installer-swap.nsh"
  !endif
!macroend

!define INSTALLER_INCLUDE_DIR "${__FILEDIR__}"

# The check itself stays electron-builder's. This hook is the first one that
# runs after electron-builder has defined the macros that remove the old
# version and unpack the new one, and before it uses them, so the replacements
# go in here.
!macro customCheckAppRunning
  !ifndef BUILD_UNINSTALLER
    !include "${INSTALLER_INCLUDE_DIR}\installer-swap-templates.nsh"
  !endif
  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING
!macroend

# Task Manager names a process after its executable file. The app's long-lived
# processes start from hard links to OpenChamber.exe that carry their names
# (PROCESS_TITLES in packages/web/server/lib/process-title.ts), so each shows
# as itself instead of another OpenChamber. A hard link is the same signed
# file, so it costs no disk space and keeps the signature. They are linked in
# the unpacked new version, before it replaces the old one.
!macro linkProcessName DIR NAME
  System::Call 'kernel32::CreateHardLinkW(w "${DIR}\${NAME}.exe", w "${DIR}\${APP_EXECUTABLE_FILENAME}", p 0) i .r0'
!macroend

!macro linkProcessNames DIR
  !insertmacro linkProcessName "${DIR}" "OpenChamber Server"
  !insertmacro linkProcessName "${DIR}" "OpenCode"
  !insertmacro linkProcessName "${DIR}" "OpenChamber Git"
  !insertmacro linkProcessName "${DIR}" "OpenChamber Files"
  !insertmacro linkProcessName "${DIR}" "OpenChamber Extension"
!macroend

!macro customInstall
  RMDir /r "${RETIRED_DIR}"
!macroend

# The entry that finishes an interrupted swap (installer-swap.nsh). Left after
# an uninstall it would install the app again.
!define RUN_ONCE_KEY "Software\Microsoft\Windows\CurrentVersion\RunOnce"
# "!" keeps the entry until its command has finished, so a second interruption
# does not lose it.
!define RUN_ONCE_NAME "!${APP_GUID}"

!macro customUnInstall
  DeleteRegValue HKCU "${RUN_ONCE_KEY}" "${RUN_ONCE_NAME}"
  Delete "$INSTDIR\OpenChamber Server.exe"
  Delete "$INSTDIR\OpenCode.exe"
  Delete "$INSTDIR\OpenChamber Git.exe"
  Delete "$INSTDIR\OpenChamber Files.exe"
  Delete "$INSTDIR\OpenChamber Extension.exe"
!macroend
