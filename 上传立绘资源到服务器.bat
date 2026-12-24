@echo off
chcp 65001 >nul
title 明日方舟资料库 - 立绘资源同步上传云服务器
setlocal
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0sync_assets.ps1"
echo.
pause
endlocal
