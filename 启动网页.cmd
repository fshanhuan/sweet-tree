@echo off
cd /d "%~dp0"
start "Daily Curator" /b powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0scripts\run.ps1"
start "" "http://127.0.0.1:4783"
