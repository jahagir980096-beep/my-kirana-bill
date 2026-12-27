@echo off
setlocal EnableExtensions

title MY KIRANA BILL - Windows Desktop Installer

echo ============================================================
echo   MY KIRANA BILL - Nepal Grocery Shop POS (Windows Setup)
echo ============================================================
echo.

set "SOURCE_DIR=%~dp0"
set "SOURCE_EXE=%SOURCE_DIR%MyKiranaBill.exe"
set "SOURCE_UNINSTALL=%SOURCE_DIR%Uninstall-MyKiranaBill.bat"
set "INSTALL_DIR=%LOCALAPPDATA%\MyKiranaBill"
set "TARGET_EXE=%INSTALL_DIR%\MyKiranaBill.exe"
set "PROFILE_DIR=%INSTALL_DIR%\Profile"

if not exist "%SOURCE_EXE%" (
    echo [ERROR] MyKiranaBill.exe was not found next to this installer!
    echo Expected: %SOURCE_EXE%
    echo.
    pause
    exit /b 1
)

echo [1/4] Stopping any running My Kirana Bill instance (if open)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Invoke-WebRequest -Uri 'http://127.0.0.1:48921/api/shutdown' -Method Post -TimeoutSec 2 -UseBasicParsing | Out-Null } catch {}" >nul 2>&1
timeout /t 1 /nobreak >nul
taskkill /IM MyKiranaBill.exe /F >nul 2>&1

echo [2/4] Installing MyKiranaBill.exe to %INSTALL_DIR% ...
if not exist "%INSTALL_DIR%" mkdir "%INSTALL_DIR%"
if not exist "%PROFILE_DIR%" mkdir "%PROFILE_DIR%"

copy /Y "%SOURCE_EXE%" "%TARGET_EXE%" >nul
if errorlevel 1 (
    echo [ERROR] Could not copy MyKiranaBill.exe to %INSTALL_DIR%.
    echo Please close My Kirana Bill and try again.
    pause
    exit /b 1
)

if exist "%SOURCE_UNINSTALL%" (
    copy /Y "%SOURCE_UNINSTALL%" "%INSTALL_DIR%\Uninstall-MyKiranaBill.bat" >nul
)

echo [3/4] Creating Desktop and Start Menu shortcuts...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$WshShell = New-Object -ComObject WScript.Shell; $DesktopLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'My Kirana Bill.lnk'; $s1 = $WshShell.CreateShortcut($DesktopLnk); $s1.TargetPath = $env:TARGET_EXE; $s1.WorkingDirectory = $env:INSTALL_DIR; $s1.Description = 'MY KIRANA BILL - Offline Nepal Grocery POS'; $s1.IconLocation = $env:TARGET_EXE + ',0'; $s1.Save(); $StartMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) 'My Kirana Bill'; if (-not (Test-Path $StartMenuDir)) { New-Item -ItemType Directory -Path $StartMenuDir -Force | Out-Null }; $StartMenuLnk = Join-Path $StartMenuDir 'My Kirana Bill.lnk'; $s2 = $WshShell.CreateShortcut($StartMenuLnk); $s2.TargetPath = $env:TARGET_EXE; $s2.WorkingDirectory = $env:INSTALL_DIR; $s2.Description = 'MY KIRANA BILL - Offline Nepal Grocery POS'; $s2.IconLocation = $env:TARGET_EXE + ',0'; $s2.Save();"

if errorlevel 1 (
    echo [WARNING] Could not create shortcuts automatically, but MyKiranaBill.exe was installed.
)

echo [4/4] Launching MY KIRANA BILL Desktop App...
start "" "%TARGET_EXE%"

echo.
echo ============================================================
echo   Installation Complete!
echo   App Location : %TARGET_EXE%
echo   Shop Data Dir: %PROFILE_DIR%
echo   Shortcuts    : Desktop + Start Menu ("My Kirana Bill")
echo ============================================================
echo.
timeout /t 3 /nobreak >nul
endlocal
exit /b 0
