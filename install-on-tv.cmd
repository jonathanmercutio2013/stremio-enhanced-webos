@echo off
rem Installs Stremio Enhanced TV (unofficial) on an LG TV with Developer Mode on.
rem Before: on the TV open the Developer Mode app, check "Dev Mode Status: ON" and turn on "Key Server".
rem Needs "npm install" once in this folder (it provides the ares CLI).
setlocal
cd /d "%~dp0"
set "BIN=%~dp0node_modules\.bin"
if not exist "%BIN%\ares-install.cmd" (echo The ares CLI is missing: run "npm install" in this folder first. & pause & exit /b 1)
set "IPK=%~dp0dist\ipk\io.github.jonathanmercutio2013.stremioenhancedtv_1.3.0_all.ipk"
if not "%~1"=="" set "IPK=%~f1"
if not exist "%IPK%" (echo Package not found: %IPK% & echo Put the IPK from Releases in dist\ipk, or pass its path: install-on-tv.cmd path\to\file.ipk & pause & exit /b 1)

set /p TVIP=Type the TV's IP address (the Developer Mode app shows it):
if "%TVIP%"=="" (echo The IP is missing. & pause & exit /b 1)

call "%BIN%\ares-setup-device.cmd" -a lgtv -i "username=prisoner" -i "host=%TVIP%" -i "port=9922" >nul 2>&1
if errorlevel 1 call "%BIN%\ares-setup-device.cmd" -m lgtv -i "username=prisoner" -i "host=%TVIP%" -i "port=9922"

echo.
echo Now type the 6-character passphrase that Developer Mode shows on the TV.
call "%BIN%\ares-novacom.cmd" --device lgtv --getkey
if errorlevel 1 (echo Could not get the key. Check that Key Server is on and the IP is right. & pause & exit /b 1)

echo.
echo Installing...
call "%BIN%\ares-install.cmd" --device lgtv "%IPK%"
if errorlevel 1 (echo The install failed. & pause & exit /b 1)

call "%BIN%\ares-launch.cmd" --device lgtv io.github.jonathanmercutio2013.stremioenhancedtv
echo.
echo Done: Stremio Enhanced TV is installed and open on the TV.
pause
