@echo off
title Star Typing Web — остановить
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop-web-nodocker.ps1"
