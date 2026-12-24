@echo off
rem Opens the backend and the app, each in its own window. Close a window to stop it.
rem   start.bat           both
rem   start.bat backend   only the backend, in this window
rem   start.bat app       only the app, in this window
rem   start.bat admin     makes an account for the control panel at /admin/
rem   start.bat drive     moves a demo vehicle on the map
setlocal
cd /d "%~dp0"
set "DEBUG=1"
set "PYTHONUTF8=1"
call "%~dp0scripts\find-python.bat"
if not defined PY goto not_ready
if not exist "%~dp0mobile\node_modules" goto not_ready

if "%~1"=="backend" goto backend
if "%~1"=="app" goto app
if "%~1"=="drive" goto drive
if "%~1"=="admin" goto admin

start "Chalak backend" cmd /k call "%~f0" backend
start "Chalak app" cmd /k call "%~f0" app
exit /b 0

:backend
cd backend
rem After an update there may be a new package.
"%PY%" -c "import celery" 2>nul || "%PY%" -m pip install --disable-pip-version-check -q -r requirements.txt
"%PY%" manage.py migrate --noinput -v 0
echo.
echo   Test on your phone (same Wi-Fi): http://YOUR-IP:8000/healthz   Your IP:
ipconfig | findstr /c:"IPv4"
echo.
"%PY%" manage.py runserver 0.0.0.0:8000 --nostatic
exit /b

:app
cd mobile
npx expo start --web
exit /b

:drive
cd backend
"%PY%" manage.py simulate
exit /b

:admin
cd backend
"%PY%" manage.py createsuperuser
exit /b

:not_ready
echo.
echo   Run setup.bat first.
echo.
if not defined CI pause
exit /b 1
