@echo off
setlocal
set "native=%~dp0..\..\..\chromium\windows"
pushd "%native%\..\src" || exit /b 1
git.exe apply --reverse --check "%native%\native-frames.patch" 2>nul
if errorlevel 1 (
    git.exe apply --check "%native%\native-frames.patch" || exit /b 1
    git.exe apply "%native%\native-frames.patch" || exit /b 1
)
set "header=content\browser\devtools\protocol\toasti_frame_stream.h"
fc.exe /b "%native%\toasti_frame_stream.h" "%header%" >nul 2>&1
if errorlevel 1 copy /y "%native%\toasti_frame_stream.h" "%header%" >nul || exit /b 1
popd
exit /b 0
