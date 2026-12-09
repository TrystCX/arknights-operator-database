@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHONPATH=src"
set "PYTHONIOENCODING=utf-8"

echo ========================================
echo   明日方舟干员资料库 - 启动本地网站
echo   访问地址: http://127.0.0.1:8000
echo   按 Ctrl+C 可停止服务
echo ========================================
echo.

python -m arknights_web

echo.
pause
