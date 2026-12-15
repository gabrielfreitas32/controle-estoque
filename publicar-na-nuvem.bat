@echo off
rem Publica o Controle de Estoque na nuvem (Cloudflare). Pode abrir de novo quantas vezes precisar.
chcp 65001 >nul
title Publicar o Controle de Estoque na nuvem
cd /d "%~dp0nuvem"

where node >nul 2>nul
if errorlevel 1 goto semnode

if exist "node_modules\.bin\wrangler.cmd" goto publicar
echo Instalando a ferramenta da Cloudflare. So na primeira vez: leva de 1 a 3 minutos...
call npm install --no-fund --no-audit
if errorlevel 1 goto erroinstalar

:publicar
node --no-deprecation --disable-warning=ExperimentalWarning scripts\publicar.js
echo.
echo Registro salvo em nuvem\publicar-log.txt
pause
exit /b

:semnode
echo O Node.js nao foi encontrado. Instale a versao LTS em https://nodejs.org e abra este arquivo de novo.
pause
exit /b 1

:erroinstalar
echo.
echo Erro ao instalar a ferramenta da Cloudflare. Tire um print desta janela e mande para o Claude.
pause
exit /b 1
