@echo off
title Apex Roads
cd /d "%~dp0"
where node >nul 2>nul || (echo Please install Node.js from https://nodejs.org and run this again. & pause & exit /b)
if not exist node_modules call npm install
node server.js --open
pause
