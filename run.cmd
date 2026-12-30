@echo off
setlocal
cd /d "%~dp0"
set "NEXUS_PORT=4177"
set "NEXUS_DATA=%LOCALAPPDATA%\NexusFriends"
set "NODE="
for /f "delims=" %%i in ('where node.exe 2^>nul') do if not defined NODE set "NODE=%%i"
if not defined NODE set "NODE=C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1221-1159-0_26.1221.1159.0_x64__3k8sg7r9htsxt\dependencies\node\bin\node.exe"
if not exist "%NODE%" goto missing
"%NODE%" -e "if(!require('node:crypto').argon2Sync)process.exit(1);require('node:sqlite')"
if errorlevel 1 goto missing
if "%1"=="stop" goto stop
"%NODE%" -e "fetch('http://127.0.0.1:4177/health').then(r=>r.text()).then(s=>process.exit(s==='NexusLocal1'?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 goto open
start "Nexus" /min "%NODE%" server.cjs
timeout /t 2 /nobreak >nul
:open
start "" "http://127.0.0.1:4177/"
exit /b
:stop
"%NODE%" -e "fetch('http://127.0.0.1:4177/stop',{method:'POST',headers:{'X-Nexus-Local':'stop'}}).then(r=>r.text()).then(console.log).catch(()=>console.log('Nexus is offline'))"
exit /b
:missing
echo Please install Node.js 24.12 or newer from nodejs.org
pause
