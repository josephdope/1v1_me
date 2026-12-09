@echo off
cd /d "%~dp0"
set PORT=8080

echo ==========================================
echo   ECHO 1v1 - Adaptive Arena Simulator
echo ==========================================
echo.

where py >nul 2>nul
if %errorlevel%==0 (
  echo Opening http://localhost:%PORT% in your browser...
  echo Keep this window open while playing. Close it when finished.
  start "" http://localhost:%PORT%
  py -3 -m http.server %PORT%
  goto :end
)

where python >nul 2>nul
if %errorlevel%==0 (
  echo Opening http://localhost:%PORT% in your browser...
  echo Keep this window open while playing. Close it when finished.
  start "" http://localhost:%PORT%
  python -m http.server %PORT%
  goto :end
)

echo Python 3 was not found on your PC.
echo Please install Python 3 from https://www.python.org/downloads/ (check "Add Python to PATH")
echo OR open this folder on https://app.netlify.com/drop to play with zero install!
echo.
pause

:end
