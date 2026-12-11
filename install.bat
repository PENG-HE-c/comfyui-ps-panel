@echo off
setlocal
cd /d "%~dp0"
echo Installing ComfyUI - Photoshop CEP panel...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
echo.
pause
