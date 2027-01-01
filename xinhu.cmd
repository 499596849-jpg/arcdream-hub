@echo off
setlocal
chcp 65001 >nul
node "%~dp0app\cli.mjs" %*
exit /b %ERRORLEVEL%
