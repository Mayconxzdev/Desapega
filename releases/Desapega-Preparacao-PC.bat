@echo off
title Desapega Hybrid - Pacote 1: Preparacao do PC
echo Iniciando preparacao completa do ambiente para o Desapega Hybrid...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Desapega-Preparacao-PC.ps1"
echo.
pause
