# Puts an unpacked version in place of the installed one in a single step, so
# an install interrupted at any moment leaves the old version or the new one.
# packages/electron/DOCUMENTATION.md, "Why the Windows installer swaps versions
# in a transaction", has the reasons.

# Both folders are inside the install folder: the same volume, the same
# permissions, and the uninstaller removes them with everything else.
!define STAGED_DIR "$INSTDIR\.update-new"
!define RETIRED_DIR "$INSTDIR\.update-old"

!define ERROR_SHARING_VIOLATION 32
!define ERROR_TRANSACTIONAL_CONFLICT 6800
!define LAST_TRANSACTION_ERROR 6860
!define FILE_SUPPORTS_TRANSACTIONS 0x00200000

# "1" when the install folder holds a registered OpenChamber, so everything in
# it belongs to the old version. Otherwise only the names that the new version
# brings are replaced.
Var ownsInstallDir
# Handle of the transaction, 0 when files move without one.
Var swapTransaction
# Windows error code of the last swap, 0 when it succeeded.
Var swapError
Var flushStatus

# The old version is still whole here. After a manual Restart to Update the
# person expects the app to come back, so it starts again.
Function abandonInstall
  SetOutPath $TEMP
  RMDir /r "${STAGED_DIR}"
  ${if} ${isForceRun}
  ${andIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    HideWindow
    ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" ""
  ${endIf}
  SetErrorLevel 2
  Quit
FunctionEnd

# $R9 is the file, from ${Locate}. NtFlushBuffersFileEx with flag 2 hands the
# file to the drive without making the drive empty its own cache every time.
Function flushStagedFile
  System::Call 'kernel32::CreateFileW(w R9, i 0x40000000, i 7, p 0, i 3, i 0, p 0) p .R0'
  ${if} $R0 != -1
    System::Call 'ntdll::NtFlushBuffersFileEx(p R0, i 2, p 0, i 0, p $flushStatus) i .R1'
    System::Call 'kernel32::CloseHandle(p R0)'
  ${endIf}
  Push $R0
FunctionEnd

# Without this a power loss right after the swap can leave new files whose
# contents never reached the drive.
Function flushStagedVersion
  System::Alloc 16
  Pop $flushStatus
  ${Locate} "${STAGED_DIR}" "/L=F /G=1" "flushStagedFile"
  System::Free $flushStatus
  # One full flush covers the drive's cache and the folder entries.
  System::Call 'kernel32::CreateFileW(w "${STAGED_DIR}\${UNINSTALL_FILENAME}", i 0x40000000, i 7, p 0, i 3, i 0, p 0) p .R0'
  System::Call 'kernel32::FlushFileBuffers(p R0)'
  System::Call 'kernel32::CloseHandle(p R0)'
FunctionEnd

# Moves what is directly in $R0 to $R1. A folder moves whole, so this is one
# rename per name. With $R2 set, only names that $R2 also has.
Function moveEntries
  StrCpy $swapError 0
  FindFirst $R3 $R4 "$R0\*.*"
  ${doWhile} $R4 != ""
    ${if} $R4 != "."
    ${andIf} $R4 != ".."
    ${andIf} "$R0\$R4" != "${STAGED_DIR}"
    ${andIf} "$R0\$R4" != "${RETIRED_DIR}"
      ${if} $R2 == ""
      ${orIf} ${FileExists} "$R2\$R4"
        ${if} $swapTransaction == 0
          System::Call 'kernel32::MoveFileW(w "$R0\$R4", w "$R1\$R4") i .R5 ?e'
        ${else}
          System::Call 'kernel32::MoveFileTransactedW(w "$R0\$R4", w "$R1\$R4", p 0, p 0, i 0, p $swapTransaction) i .R5 ?e'
        ${endIf}
        Pop $R6
        ${if} $R5 == 0
          StrCpy $swapError $R6
          ${exitDo}
        ${endIf}
      ${endIf}
    ${endIf}
    FindNext $R3 $R4
  ${loop}
  FindClose $R3
FunctionEnd

Function retireOldVersion
  StrCpy $R0 "$INSTDIR"
  StrCpy $R1 "${RETIRED_DIR}"
  ${if} $ownsInstallDir == "1"
    StrCpy $R2 ""
  ${else}
    StrCpy $R2 "${STAGED_DIR}"
  ${endIf}
  Call moveEntries
FunctionEnd

Function placeNewVersion
  StrCpy $R0 "${STAGED_DIR}"
  StrCpy $R1 "$INSTDIR"
  StrCpy $R2 ""
  Call moveEntries
FunctionEnd

# Windows keeps all the moves or none, whatever happens to this process or to
# the computer.
Function swapInTransaction
  System::Call 'ktmw32::CreateTransaction(p 0, p 0, i 0, i 0, i 0, i 0, w "${PRODUCT_NAME}") p .R7'
  ${if} $R7 == -1
    StrCpy $swapError ${LAST_TRANSACTION_ERROR}
    Return
  ${endIf}
  StrCpy $swapTransaction $R7
  Call retireOldVersion
  ${if} $swapError == 0
    Call placeNewVersion
  ${endIf}
  ${if} $swapError == 0
    System::Call 'ktmw32::CommitTransaction(p $swapTransaction) i .R5 ?e'
    Pop $R6
    ${if} $R5 == 0
      StrCpy $swapError $R6
    ${endIf}
  ${endIf}
  # Closing a transaction that was not committed undoes it.
  System::Call 'kernel32::CloseHandle(p $swapTransaction)'
  StrCpy $swapTransaction 0
FunctionEnd

# For volumes without transactions, such as ReFS and exFAT. An error is undone
# here. An interruption is finished by Windows: it starts this installer again
# at the next sign-in.
Function swapWithoutTransaction
  StrCpy $swapTransaction 0
  ${if} $ownsInstallDir == "1"
    WriteRegStr HKCU "${RUN_ONCE_KEY}" "${RUN_ONCE_NAME}" '"$EXEPATH" --updated /S'
  ${endIf}
  Call retireOldVersion
  ${if} $swapError == 0
    Call placeNewVersion
    StrCpy $R8 $swapError
    ${if} $swapError != 0
    ${andIf} $ownsInstallDir == "1"
      StrCpy $R0 "$INSTDIR"
      StrCpy $R1 "${STAGED_DIR}"
      StrCpy $R2 ""
      Call moveEntries
    ${endIf}
  ${else}
    StrCpy $R8 $swapError
  ${endIf}
  ${if} $R8 != 0
    StrCpy $R0 "${RETIRED_DIR}"
    StrCpy $R1 "$INSTDIR"
    StrCpy $R2 ""
    Call moveEntries
  ${endIf}
  StrCpy $swapError $R8
  DeleteRegValue HKCU "${RUN_ONCE_KEY}" "${RUN_ONCE_NAME}"
FunctionEnd

# A swap without a transaction that was interrupted has left its RunOnce entry.
# The old version comes back first, so a second interruption or a failed unpack
# still leaves an app. A name that is in both folders is the new version's.
Function undoInterruptedSwap
  ReadRegStr $R0 HKCU "${RUN_ONCE_KEY}" "${RUN_ONCE_NAME}"
  ${if} $R0 == ""
    Return
  ${endIf}
  StrCpy $swapTransaction 0
  # electron-builder has already written this one again, so it can be in all
  # three folders.
  ${if} ${FileExists} "${RETIRED_DIR}\uninstallerIcon.ico"
    Delete "$INSTDIR\uninstallerIcon.ico"
  ${endIf}
  CreateDirectory "${STAGED_DIR}"
  StrCpy $R0 "$INSTDIR"
  StrCpy $R1 "${STAGED_DIR}"
  StrCpy $R2 "${RETIRED_DIR}"
  Call moveEntries
  ${if} $swapError == 0
    StrCpy $R0 "${RETIRED_DIR}"
    StrCpy $R1 "$INSTDIR"
    StrCpy $R2 ""
    Call moveEntries
  ${endIf}
  ${if} $swapError != 0
    # Something holds a file. Nothing is deleted, and the entry is left alone,
    # so the next run can try again.
    SetErrorLevel 2
    Quit
  ${endIf}
  DeleteRegValue HKCU "${RUN_ONCE_KEY}" "${RUN_ONCE_NAME}"
FunctionEnd

Function swapVersions
  RMDir /r "${RETIRED_DIR}"
  ${if} ${FileExists} "${RETIRED_DIR}\*.*"
    StrCpy $swapError ${ERROR_SHARING_VIOLATION}
    Return
  ${endIf}
  CreateDirectory "${RETIRED_DIR}"

  StrCpy $R6 0
  System::Call 'kernel32::GetVolumePathNameW(w "$INSTDIR", w .R5, i ${NSIS_MAX_STRLEN})'
  System::Call 'kernel32::GetVolumeInformationW(w R5, p 0, i 0, p 0, p 0, *i .R6, p 0, i 0)'
  IntOp $R6 $R6 & ${FILE_SUPPORTS_TRANSACTIONS}
  ${if} $R6 != 0
    Call swapInTransaction
    # A broken transaction log or an encrypted folder refuses transactions on
    # a volume that has them.
    ${if} $swapError <= ${ERROR_TRANSACTIONAL_CONFLICT}
    ${orIf} $swapError > ${LAST_TRANSACTION_ERROR}
      Return
    ${endIf}
  ${endIf}
  Call swapWithoutTransaction
FunctionEnd
