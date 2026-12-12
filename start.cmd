@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 20 or newer first.
  pause
  exit /b 1
)
if defined EDA_CODEX_EXE goto start
where codex.exe >nul 2>nul
if not errorlevel 1 goto start
for /d %%D in ("%LOCALAPPDATA%\OpenAI\Codex\bin\*") do if exist "%%~fD\codex.exe" set "EDA_CODEX_EXE=%%~fD\codex.exe"
if defined EDA_CODEX_EXE goto start
for /f "usebackq delims=" %%D in (`powershell.exe -NoProfile -Command "(Get-AppxPackage -Name OpenAI.Codex).InstallLocation"`) do if exist "%%D\app\resources\codex.exe" set "EDA_CODEX_EXE=%%D\app\resources\codex.exe"
if not defined EDA_CODEX_EXE (
  echo Set EDA_CODEX_EXE to the full path to codex.exe and try again.
  pause
  exit /b 1
)
:start
node connector\relay.mjs
pause
