@echo off
rem Sets PY to the project's Python, wherever the environment was made.
set "PY="
for %%d in ("%~dp0..\backend\venv" "%~dp0..\venv" "%~dp0..\.venv" "%~dp0..\env" "%~dp0..\..\env" "%~dp0..\..\venv") do (
  if not defined PY if exist "%%~fd\Scripts\python.exe" set "PY=%%~fd\Scripts\python.exe"
)
exit /b 0
