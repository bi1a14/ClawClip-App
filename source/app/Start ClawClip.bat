@echo off
setlocal
cd /d "%~dp0"
title ClawClip

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  ClawClip needs Node.js 20 or newer.
  echo  Install it from https://nodejs.org, then double-click this file again.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\express\" (
  echo Installing ClawClip's server packages ^(first run only^)...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo  Could not install the server packages. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

if not exist "client\node_modules\vite\" (
  echo Installing the interface builder ^(first run only^)...
  call npm --prefix client install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo  Could not install the interface packages. Check your internet connection and try again.
    pause
    exit /b 1
  )
)

if not exist "client\dist\index.html" (
  echo Building the ClawClip interface...
  call npm run build
  if errorlevel 1 (
    echo.
    echo  Could not build the interface.
    pause
    exit /b 1
  )
)

echo.
echo  Starting ClawClip... your browser will open in a moment.
echo  Keep this window open while you work. Press Ctrl+C to stop.
echo.
node server\index.js --open %*
if errorlevel 1 pause
endlocal
