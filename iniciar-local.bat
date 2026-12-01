@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PORT=8080
title Traductor EyC (local)

where py >nul 2>nul
if %errorlevel%==0 goto usepy
where python >nul 2>nul
if %errorlevel%==0 goto usepython
where npx >nul 2>nul
if %errorlevel%==0 goto usenpx

echo No se encontro Python ni Node.js.
echo Instala uno de estos y vuelve a abrir este archivo:
echo   Python: https://www.python.org/downloads/
echo   Node.js: https://nodejs.org/
pause
exit /b 1

:usepy
echo Traductor EyC en http://localhost:%PORT%  (cierra esta ventana para detenerlo)
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:%PORT%"
py -m http.server %PORT%
goto end

:usepython
echo Traductor EyC en http://localhost:%PORT%  (cierra esta ventana para detenerlo)
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:%PORT%"
python -m http.server %PORT%
goto end

:usenpx
echo Traductor EyC en http://localhost:%PORT%  (cierra esta ventana para detenerlo)
start "" cmd /c "timeout /t 4 /nobreak >nul & start http://localhost:%PORT%"
npx --yes serve -l %PORT% .
goto end

:end
pause
