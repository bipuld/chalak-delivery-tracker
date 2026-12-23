@echo off
rem Installs PostgreSQL if needed and moves Chalak to it. Your SQLite file stays where it is.
setlocal
cd /d "%~dp0"
title Chalak PostgreSQL
set "DEBUG=1"
set "PYTHONUTF8=1"
set "LOG=%~dp0setup.log"
echo.
call "%~dp0scripts\find-python.bat"
set "WHY=Run setup.bat first."
if not defined PY goto stop
echo Chalak PostgreSQL > "%LOG%"
set "WHY=PostgreSQL is not ready. Read the message above."
"%PY%" scripts\setup_postgres.py || goto stop
cd backend
echo   Preparing tables and demo data
set "WHY=Could not prepare the tables."
"%PY%" manage.py migrate >> "%LOG%" 2>&1 || goto stop
"%PY%" manage.py seed >> "%LOG%" 2>&1 || goto stop
"%PY%" manage.py train_models >> "%LOG%" 2>&1 || goto stop
"%PY%" -c "import django,os;os.environ['DJANGO_SETTINGS_MODULE']='config.settings';django.setup();from django.db import connection as c;c.ensure_connection();print('Database:',c.vendor)" >> "%LOG%" 2>&1 || goto stop
echo POSTGRES OK >> "%LOG%"
echo.
echo   Done. Chalak now uses PostgreSQL. Restart the backend.
echo.
if not defined CI pause
exit /b 0

:stop
echo POSTGRES FAILED: %WHY% >> "%LOG%"
echo.
echo   %WHY%
echo   Details are in setup.log
echo.
if not defined CI pause
exit /b 1
