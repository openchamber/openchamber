@echo off
setlocal DisableDelayedExpansion
if not defined NSH_PYTHON_BIN exit /b 2
if not defined NSH_JOB exit /b 2
if not defined NSH_VSDEV exit /b 2
set "JOB=%NSH_JOB%"
set "TEMP=%JOB%\tmp"
set "TMP=%TEMP%"
set "TMPDIR=%TEMP%"
set "OPENCHAMBER_NSH_HOME=%JOB:\=/%/nsh-home"
set "NSH_HOME=%OPENCHAMBER_NSH_HOME%/home"
set "OPENCHAMBER_NSH_PATCH_WORK="
set "CARGO_HOME=%JOB:\=/%/cargo"
set "RUSTUP_HOME=%NSH_RUSTUP%"
set "RUSTUP_TOOLCHAIN=1.100.1-x86_64-pc-windows-msvc"
set "RUSTUP_AUTO_INSTALL=0"
set "CARGO_TARGET_DIR=%JOB:\=/%/runner-target"
set "CARGO_BUILD_BUILD_DIR=%JOB:\=/%/runner-target"
set "CARGO_BUILD_JOBS=1"
set "CARGO_INCREMENTAL=0"
set "CARGO_NET_OFFLINE=true"
set "CARGO_PROFILE_DEV_DEBUG=0"
set "BUN_INSTALL_CACHE_DIR=%JOB:\=/%/bun-cache"
set "GIT_TERMINAL_PROMPT=0"
set "GCM_INTERACTIVE=Never"
set "CHERE_INVOKING=1"
set "OPENCHAMBER_NSH_TEST_BUILD=1"
set "PATH=%NSH_PYTHON_BIN%;%NSH_BIN%;%RUSTUP_HOME%\toolchains\%RUSTUP_TOOLCHAIN%\bin;%NSH_GIT_BIN%;%SystemRoot%\System32;%SystemRoot%;%SystemRoot%\System32\WindowsPowerShell\v1.0;%SystemRoot%\System32\Wbem"
if not exist "%NSH_VSDEV%" exit /b 2
call "%NSH_VSDEV%" -arch=amd64 -host_arch=amd64
if errorlevel 1 exit /b %ERRORLEVEL%
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -File "%~dp0build.ps1"
exit /b %ERRORLEVEL%
