@echo off
chcp 65001 >nul
title 拾音 · 私人音乐库
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo.
  echo   没有检测到 Python, 请先安装 Python 3.8 以上版本并勾选 "Add to PATH"。
  echo.
  pause
  exit /b 1
)

echo.
echo   正在启动拾音音乐库, 浏览器会自动打开...
echo   (关掉这个黑色窗口即停止服务)
echo.
python server.py
pause
