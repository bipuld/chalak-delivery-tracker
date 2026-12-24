@echo off
rem Opens the ordering website of the restaurant. The first start asks for the key from Chalak.
setlocal
cd /d "%~dp0"
set "PYTHONUTF8=1"
call "%~dp0..\..\scripts\find-python.bat"
if not defined PY set "PY=python"
"%PY%" server.py --open
pause
