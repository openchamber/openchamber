@echo off
setlocal
set "VS=%~3"
set "target=x64"
if "%1"=="arm64" set "target=x64_arm64"
call "%VS%\VC\Auxiliary\Build\vcvarsall.bat" %target% 10.0.26100.0 -vcvars_ver=14.44.35207 || exit /b 1
cl /nologo /I"%~2" /Inode-v24.20.0\include\node /std:c++20 /O2 /MT /EHsc /LD /Brepro /DHOST_BINARY=\"node.exe\" src\win\conpty.cc src\win\path_util.cc hook.cc node.lib shlwapi.lib delayimp.lib /link /Brepro /delayload:node.exe /out:%1.node
