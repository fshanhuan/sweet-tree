@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -File "%~dp0scripts\share.ps1"
if errorlevel 1 echo Share startup failed. Please read the error above.
pause