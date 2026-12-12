@echo off
setlocal
cd /d "%~dp0"
echo This optional step downloads 12 files from staystrongluo-eng/lceda-layout-skill.
echo The files stay in your local profile. Nothing from your PCB is uploaded.
choice /M "Continue"
if errorlevel 2 exit /b 0
node connector\enable-layout.mjs
pause
