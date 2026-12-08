@echo off
rem Opens Edash Provision from this folder. Arguments are passed to the command line.
setlocal
set "APP=%~dp0."
set "PY="
if exist "%~dp0.venv\Scripts\python.exe" set "PY=%~dp0.venv\Scripts\python.exe"
if not defined PY if defined CONDA_PREFIX if exist "%CONDA_PREFIX%\python.exe" if /i "%CONDA_DEFAULT_ENV%"=="provisionenv" set "PY=%CONDA_PREFIX%\python.exe"
for %%D in (miniconda3 anaconda3 miniforge3) do if not defined PY if exist "%USERPROFILE%\%%D\envs\provisionenv\python.exe" set "PY=%USERPROFILE%\%%D\envs\provisionenv\python.exe"
if not defined PY where python >nul 2>nul && set "PY=python"
if not defined PY (
  echo Python 3.10 or newer was not found. See SETUP_GUIDE.md.
  pause
  exit /b 1
)
if not "%~1"=="" (
  "%PY%" "%APP%" %*
  exit /b %ERRORLEVEL%
)
set "PYW=%PY:python.exe=pythonw.exe%"
if exist "%PYW%" (
  start "" "%PYW%" "%APP%"
) else (
  "%PY%" "%APP%"
)
