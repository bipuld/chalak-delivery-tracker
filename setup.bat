@echo off
rem Installs everything and prepares the demo data. Safe to run again at any time.
setlocal
cd /d "%~dp0"
title Chalak setup
set "LOG=%~dp0setup.log"
set "DEBUG=1"
set "PYTHONUTF8=1"
echo Chalak setup > "%LOG%"
echo.
echo   Chalak setup. The first run takes a few minutes.
echo.

set "WHY=Node.js is missing. Install the LTS version from https://nodejs.org and run setup.bat again."
where node >> "%LOG%" 2>&1 || goto stop
set "NODE_MAJOR=0"
for /f "tokens=1 delims=v." %%a in ('node -v') do set "NODE_MAJOR=%%a"
set "WHY=Node.js is too old. Install version 22 or newer from https://nodejs.org and run setup.bat again."
if %NODE_MAJOR% LSS 22 goto stop

echo   [1/5] Python environment
call "%~dp0scripts\find-python.bat"
if defined PY goto have_python
set "WHY=Python is missing. Install it from https://www.python.org and tick Add Python to PATH."
python --version >> "%LOG%" 2>&1 || goto stop
set "WHY=Could not create the Python environment."
python -m venv "%~dp0backend\venv" >> "%LOG%" 2>&1 || goto stop
call "%~dp0scripts\find-python.bat"

:have_python
echo Using %PY% >> "%LOG%"
set "WHY=Python is too old. Install version 3.12 or newer, delete the old environment and run setup.bat again."
"%PY%" -c "import sys; sys.exit(sys.version_info < (3, 12))" >> "%LOG%" 2>&1 || goto stop

echo   [2/5] Backend packages
set "WHY=Could not install the backend packages. Check your internet connection."
"%PY%" -m pip install --disable-pip-version-check -r backend\requirements.txt >> "%LOG%" 2>&1 || goto stop

cd backend
echo   [3/5] Database and demo data
set "WHY=Could not prepare the database."
"%PY%" manage.py migrate >> "%LOG%" 2>&1 || goto stop
"%PY%" manage.py seed >> "%LOG%" 2>&1 || goto stop

echo   [4/5] Predictions
set "WHY=Could not train the predictions."
"%PY%" manage.py train_models >> "%LOG%" 2>&1 || goto stop

cd ..\mobile
echo   [5/5] App packages
set "WHY=Could not install the app packages. Check your internet connection."
call npm install --no-fund --no-audit >> "%LOG%" 2>&1 || goto stop

echo SETUP OK >> "%LOG%"
echo.
echo   Done. Now run start.bat
echo.
if not defined CI pause
exit /b 0

:stop
echo SETUP FAILED: %WHY% >> "%LOG%"
echo.
echo   %WHY%
echo   Details are in setup.log
echo.
if not defined CI pause
exit /b 1
