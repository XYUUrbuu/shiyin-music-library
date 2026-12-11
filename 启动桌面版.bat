@echo off
chcp 65001 >nul
title 拾音 · 私人音乐库
cd /d "%~dp0"
if not exist "dist\拾音音乐库.exe" (
  echo 正在打包, 请稍候...
  python build_exe.py
)
start "" "%~dp0dist\拾音音乐库.exe"
