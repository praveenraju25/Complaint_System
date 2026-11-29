@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 20 or later is required. Install it from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)

if not exist "server\node_modules\express" (
  echo Installing the API packages. An internet connection is needed the first time.
  call npm install --prefix server
  if errorlevel 1 goto failed
)
if not exist "client\node_modules\vite" (
  echo Installing the web app packages.
  call npm install --prefix client
  if errorlevel 1 goto failed
)
if not exist "node_modules\concurrently" (
  call npm install
  if errorlevel 1 goto failed
)

echo Starting the demo. The first start may download a temporary MongoDB runtime.
call npm run demo
goto end

:failed
echo Setup failed. Check the messages above and confirm Node.js and internet access are available.
pause

:end
