@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHONPATH=src"
set "PYTHONIOENCODING=utf-8"

echo ========================================
echo   明日方舟干员资料库 - 更新数据与头像
echo ========================================
echo.

python -m arknights_db all --force-prts
if errorlevel 1 (
    echo.
    echo [失败] 更新过程中出现错误，请检查上方输出。
) else (
    echo.
    echo [完成] 数据底座、AVIF 头像与质检报告已全部更新。
)

echo.
pause
