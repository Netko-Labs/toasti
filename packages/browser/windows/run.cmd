@echo off
setlocal
cd /d "%~dp0.." || exit /b 1
if not defined MIRIN_METAL_HOST set "MIRIN_METAL_HOST=%~dp0..\..\..\..\mirin-browser\crates\mirin-metal\target\debug\mirin-metal-host.exe"
bun src\main.tsx --chrome %*
exit /b %ERRORLEVEL%
