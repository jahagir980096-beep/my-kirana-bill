@echo off
setlocal EnableExtensions

title MY KIRANA BILL - Uninstaller

echo ============================================================
echo   MY KIRANA BILL - Uninstaller (Preserves All Saved Bills)
echo ============================================================
echo.

set "INSTALL_DIR=%LOCALAPPDATA%\MyKiranaBill"
set "TARGET_EXE=%INSTALL_DIR%\MyKiranaBill.exe"
set "PROFILE_DIR=%INSTALL_DIR%\Profile"

echo [1/3] Stopping My Kirana Bill (if running)...
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Invoke-WebRequest -Uri 'http://127.0.0.1:48921/api/shutdown' -Method Post -TimeoutSec 2 -UseBasicParsing | Out-Null } catch {}" >nul 2>&1
timeout /t 1 /nobreak >nul
taskkill /IM MyKiranaBill.exe /F >nul 2>&1

echo [2/3] Removing Desktop and Start Menu shortcuts...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$DesktopLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'My Kirana Bill.lnk'; if (Test-Path $DesktopLnk) { Remove-Item -Force $DesktopLnk }; $StartMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) 'My Kirana Bill'; if (Test-Path $StartMenuDir) { Remove-Item -Recurse -Force $StartMenuDir }; $FlatStartLnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'My Kirana Bill.lnk'; if (Test-Path $FlatStartLnk) { Remove-Item -Force $FlatStartLnk }"

echo [3/3] Removing MyKiranaBill.exe...
if exist "%TARGET_EXE%" (
    del /F /Q "%TARGET_EXE%" >nul 2>&1
)

echo.
echo ============================================================
echo   Uninstall Complete!
echo.
echo   IMPORTANT: Your saved bills, items, and shop settings were
echo   PRESERVED safely and NOT deleted:
echo     %PROFILE_DIR%
echo.
echo   If you reinstall later, all your old bills will still be
echo   there automatically.
echo ============================================================
echo.
pause
endlocal
exit /b 0
