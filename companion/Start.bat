@echo off
title Ascandir Xeneon Edge - Begleit-App
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0XeneonCompanion.ps1"
if errorlevel 1 pause
