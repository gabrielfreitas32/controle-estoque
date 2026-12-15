@echo off
chcp 65001 >nul
title Controle de Estoque - servidor (nao feche esta janela)
cd /d "%~dp0backend"

where node >nul 2>nul
if errorlevel 1 (
  echo O Node.js nao foi encontrado. Instale a versao LTS em https://nodejs.org e tente de novo.
  pause
  exit /b 1
)

:inicio
echo.
echo [%date% %time%] Iniciando o servidor...
node --disable-warning=ExperimentalWarning src/server.js
set CODIGO=%errorlevel%
echo.
echo [%date% %time%] O servidor parou (codigo %CODIGO%). Religando em 5 segundos.
echo Para desligar de vez, feche esta janela.
>> "%~dp0servidor-log.txt" echo [%date% %time%] servidor parou, codigo %CODIGO%
timeout /t 5 /nobreak >nul
goto inicio
