@echo off
setlocal
cd /d "%~dp0"
echo ABYSS WAR ROOM - LOCAL SHOWCASE (SYNTHETIC DATA)
echo.
if not exist "dist\index.html" (
  echo ERROR: dist\index.html is missing. Extract the full ZIP first.
  pause
  exit /b 1
)
where py >nul 2>nul
if not errorlevel 1 (
  start "" "http://localhost:8090/#logs"
  py -m http.server 8090 --bind 127.0.0.1 --directory dist
  goto :done
)
where python >nul 2>nul
if not errorlevel 1 (
  start "" "http://localhost:8090/#logs"
  python -m http.server 8090 --bind 127.0.0.1 --directory dist
  goto :done
)
echo Python not found. Install Python (python.org) and run this launcher again.
echo Or serve the dist folder using any local static server.
pause
:done
