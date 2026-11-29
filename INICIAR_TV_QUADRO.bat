@echo off
title GRUPO GPS - Quadro Operacional na TV 55 Polegadas (100% Visualizacao)
chcp 65001 > nul
cls

echo ========================================================
echo   GRUPO GPS - QUADRO OPERACIONAL DE EFETIVO (TV 55")
echo   MODO VISUALIZACAO PURA - 100% LIMPO E SEM FILTROS
echo ========================================================
echo.
cd /d "%~dp0"

set PORTA=3333

echo [1/2] Verificando servidor central GPS na porta %PORTA%...

REM Verifica se ja esta rodando na porta 3333
netstat -ano | findstr :%PORTA% | findstr LISTENING >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo Servidor central ja esta ativo na porta %PORTA%.
) else (
    echo Iniciando servidor Node.js com banco de dados SQLite...
    start "GPS-Servidor" /min cmd /c "node server.js"
    timeout /t 3 >nul
)

echo.
echo [2/2] Abrindo Quadro Operacional da TV 55" em Modo Tela Cheia...
echo.

set URL=http://localhost:%PORTA%/quadro-tv.html

REM Tenta abrir no Google Chrome em Tela Cheia
where chrome >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    start chrome --start-fullscreen "%URL%"
    goto :finalizar
)

REM Tenta abrir no Microsoft Edge em Tela Cheia
where msedge >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    start msedge --start-fullscreen "%URL%"
    goto :finalizar
)

REM Fallback para o navegador padrao do Windows
start "" "%URL%"

:finalizar
echo ========================================================
echo   QUADRO OPERACIONAL INICIADO COM SUCESSO NA TV DE 55"!
echo   - Pressione ESPACO para pausar/retomar a rolagem suave.
echo   - Pressione F11 para alternar Tela Cheia.
echo ========================================================
timeout /t 5 >nul
exit
