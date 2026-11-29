@echo off
title GRUPO GPS - Sincronizacao Nuvem Supabase
chcp 65001 > nul
cls

echo ========================================================
echo   GRUPO GPS - SINCRONIZACAO COM NUVEM SUPABASE
echo   Integracao: NOVO PROJETO <-> SUPERVISAO360
echo ========================================================
echo.
cd /d "%~dp0"

echo Conectando ao Supabase (https://jblcfpilxerbhujjeoyi.supabase.co)...
echo.

node -e "
const sync = require('./supabase_service.js');
async function executar() {
  console.log('[1/2] Verificando conexao com Supabase...');
  const status = await sync.getStatusIntegracao();
  if (!status.online) {
    console.error('ERRO: Nao foi possivel conectar ao Supabase:', status.erro);
    return;
  }
  console.log('CONECTADO COM SUCESSO A NUVEM SUPABASE!');
  console.log('');
  console.log('[2/2] Sincronizando fiscalizacoes e visitas dos supervisores...');
  const res = await sync.syncVisitasFromSupabase();
  console.log('Inspecoes sincronizadas:', res.total || 0);
  console.log('');
  console.log('========================================================');
  console.log('   SINCRONIZACAO CONCLUIDA COM SUCESSO!');
  console.log('   Os dados ja estao disponiveis na TV de 55 e no Mapa.');
  console.log('========================================================');
}
executar();
"

echo.
pause
