@echo off
rem Commands for the online database: check it, make a control panel account, change a password.
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
call "%~dp0scripts\find-python.bat"
if not defined PY (
  echo Run setup.bat first.
  pause
  exit /b 1
)
"%PY%" scripts\cloud.py
echo.
pause
