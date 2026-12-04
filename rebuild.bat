@echo off
cd /d "%~dp0"
docker compose up -d --build
echo.
docker compose ps
echo.
echo Fertig. Fenster schliesst in 60 s.
timeout /t 60
