@echo off
title Inspired Test Runner
cd /d "%~dp0"
where node >nul 2>nul
if not errorlevel 1 goto start

echo Node.js is needed and is not installed on this PC.
where winget >nul 2>nul
if errorlevel 1 goto manual
choice /c YN /m "Install Node.js now"
if errorlevel 2 goto manual
winget install --id OpenJS.NodeJS.LTS --exact --source winget
if errorlevel 1 goto manual
set "PATH=%PATH%;%ProgramFiles%\nodejs"
where node >nul 2>nul
if not errorlevel 1 goto start

:manual
echo Install Node.js 26 or later from https://nodejs.org, then open this file again.
pause
exit /b 1

:start
node "%~dp0setup.mjs" %*
if errorlevel 1 pause
