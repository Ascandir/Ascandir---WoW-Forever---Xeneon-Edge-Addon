@echo off
rem Legt eine Verknuepfung im Windows-Autostart an, die die Begleit-App minimiert startet.
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command ^
  "$s = (New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup') + '\Ascandir Xeneon Edge.lnk');" ^
  "$s.TargetPath = '%~dp0Start.bat'; $s.WorkingDirectory = '%~dp0'; $s.WindowStyle = 7; $s.Save()"
echo.
echo Fertig. Die Begleit-App startet ab jetzt automatisch (minimiert) mit Windows.
echo Entfernen: Win+R, "shell:startup" eingeben und die Verknuepfung loeschen.
pause
