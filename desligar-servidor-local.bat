@echo off
rem Desliga de vez o servidor do Controle de Estoque NO COMPUTADOR (o sistema agora roda na nuvem).
rem Os dados do computador (C:\estoque-dados) NAO sao apagados: ficam guardados como copia.
chcp 65001 >nul
title Desligar o servidor do computador

echo 1. Removendo o inicio automatico do Windows...
schtasks /End /TN "Controle de Estoque" >nul 2>&1
schtasks /Delete /TN "Controle de Estoque" /F >nul 2>&1
schtasks /Query /TN "Controle de Estoque" >nul 2>&1
if errorlevel 1 (echo    OK: nao liga mais sozinho.) else (echo    ATENCAO: nao consegui remover. Clique com o botao direito neste arquivo e escolha Executar como administrador.)

echo 2. Encerrando o servidor do estoque e o laco que o religava...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'cmd.exe' -and $_.CommandLine -match 'iniciar(-estoque)?\.bat') -or ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'src[\\/]server\.js') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; Write-Host ('   encerrado: ' + $_.Name + ' ' + $_.ProcessId) }"

echo 3. Conferindo...
timeout /t 12 /nobreak >nul
powershell -NoProfile -Command "try { Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 http://localhost:3000/api/saude | Out-Null; Write-Host '   ATENCAO: o servidor ainda responde. Reinicie o computador e rode este arquivo de novo.' } catch { Write-Host '   OK: o servidor do computador esta desligado.' }"

echo.
echo Pronto. Use so o endereco da nuvem: https://controle-estoque.estoque-gabriel.workers.dev
echo Para voltar a usar o servidor do computador algum dia: instalar-inicio-automatico.ps1
echo.
pause
