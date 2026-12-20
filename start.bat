@echo off
rem Start Venoxal Flow on Windows (after setup.bat has run once): double-click this file.
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup.ps1" -Start
