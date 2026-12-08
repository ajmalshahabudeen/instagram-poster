@echo off
setlocal
pushd "%~dp0" || exit /b 1
where node.exe >nul 2>&1
if errorlevel 1 goto :missing_node
node.exe scripts\run.mjs %*
set "result=%errorlevel%"
goto :finish

:missing_node
echo [ERROR] Install Node.js and reopen this launcher. 1>&2
set "result=1"

:finish
popd
if "%~1"=="" if not defined CI pause
exit /b %result%
