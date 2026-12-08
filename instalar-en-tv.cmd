@echo off
rem Instala Stremio Enhanced TV (unofficial) en una TV LG con Developer Mode activo.
rem Antes: en la TV abre la app Developer Mode, confirma "Dev Mode Status: ON" y activa "Key Server".
rem Necesita "npm install" una vez en esta carpeta (trae el CLI ares).
setlocal
cd /d "%~dp0"
set "BIN=%~dp0node_modules\.bin"
if not exist "%BIN%\ares-install.cmd" (echo Falta el CLI ares: primero ejecuta "npm install" en esta carpeta. & pause & exit /b 1)
set "IPK=%~dp0dist\ipk\io.github.jonathanmercutio2013.stremioenhancedtv_1.3.0_all.ipk"
if not "%~1"=="" set "IPK=%~f1"
if not exist "%IPK%" (echo No encuentro el paquete: %IPK% & echo Pon el IPK de Releases en dist\ipk, o pasa su ruta: instalar-en-tv.cmd ruta\al\archivo.ipk & pause & exit /b 1)

set /p TVIP=Escribe la IP de la TV (la muestra la app Developer Mode):
if "%TVIP%"=="" (echo Falta la IP. & pause & exit /b 1)

call "%BIN%\ares-setup-device.cmd" -a lgtv -i "username=prisoner" -i "host=%TVIP%" -i "port=9922" >nul 2>&1
if errorlevel 1 call "%BIN%\ares-setup-device.cmd" -m lgtv -i "username=prisoner" -i "host=%TVIP%" -i "port=9922"

echo.
echo Ahora escribe la Passphrase de 6 caracteres que muestra Developer Mode en la TV.
call "%BIN%\ares-novacom.cmd" --device lgtv --getkey
if errorlevel 1 (echo No se pudo obtener la llave. Revisa que Key Server este activo y la IP. & pause & exit /b 1)

echo.
echo Instalando...
call "%BIN%\ares-install.cmd" --device lgtv "%IPK%"
if errorlevel 1 (echo La instalacion fallo. & pause & exit /b 1)

call "%BIN%\ares-launch.cmd" --device lgtv io.github.jonathanmercutio2013.stremioenhancedtv
echo.
echo Listo: Stremio Enhanced TV quedo instalada y abierta en la TV.
pause
