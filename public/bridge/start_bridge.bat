@echo off
title Novaa Antenna Bridge - keep this window open
cd /d "%~dp0"

rem --- download the bridge script itself if it is missing ---
if not exist "aneean_bridge.py" (
  echo Bridge file not found - downloading it from the Novaa Antenna website...
  powershell -NoProfile -Command "Invoke-WebRequest -Uri 'https://jackreacher007316.github.io/aneean-antenna-ai/bridge/aneean_bridge.py' -OutFile 'aneean_bridge.py'"
)

rem --- find Python: python first, then the py launcher ---
set "PY="
python --version >nul 2>nul && set "PY=python"
if not defined PY py --version >nul 2>nul && set "PY=py"
if not defined PY (
  echo.
  echo Python was not found on this PC.
  echo Install Python 3 from https://www.python.org/downloads/
  echo During setup tick the option "Add python.exe to PATH".
  echo Then double-click this launcher again.
  pause
  exit /b 1
)

echo Checking MATLAB / CST on this PC...
%PY% aneean_bridge.py --selftest
echo.
echo ============================================================
echo  Starting Novaa bridge on http://127.0.0.1:8765
echo  Keep this window OPEN while using the website.
echo  Now open the website and its Main Studio tab - MATLAB/CST
echo  on THIS PC will connect automatically within seconds.
echo  Press Ctrl+C in this window to stop the bridge.
echo ============================================================
%PY% aneean_bridge.py
pause
