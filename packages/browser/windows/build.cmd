@echo off
setlocal
cd /d "%~dp0"
if /i "%~1"=="perf" goto perf
rustc --edition 2024 -O chrome-pipe.rs -o chrome-pipe.exe || exit /b 1
cd /d "%~dp0..\..\..\..\mirin-browser\crates\mirin-metal" || exit /b 1
set "CARGO_PROFILE_DEV_DEBUG=0"
set "CARGO_PROFILE_DEV_INCREMENTAL=false"
cargo build --locked --bin mirin-metal-host -j 4
exit /b %ERRORLEVEL%

:perf
bun build-perf.ts
exit /b %ERRORLEVEL%
