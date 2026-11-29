/**
 * SUPABASE SERVICE - GRUPO GPS
 * Integração Unificada com o Supabase (Nuvem)
 * Conecta com o banco de dados do Supervisao360
 */

const https = require('https');
const fs = require('fs');
const path = require('path');
const database = require('./database.js');

// Carregar credenciais de variáveis de ambiente ou do .env.local do supervisao360
function loadCredentials() {
  let url = process.env.SUPABASE_URL || 'https://jblcfpilxerbhujjeoyi.supabase.co';
  let key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

  // Procura no .env local do projeto
  const envLocalPath = path.join(__dirname, '.env.local');
  const envPath = path.join(__dirname, '.env');
  const supervisaoEnv = 'C:\\Users\\andre.miranda\\Desktop\\Aplicativos\\supervisao360\\.env.local';

  const paths = [envLocalPath, envPath, supervisaoEnv];
  for (const p of paths) {
    if (fs.existsSync(p)) {
      try {
        const content = fs.readFileSync(p, 'utf8');
        content.split('\n').forEach(line => {
          const matchUrl = line.match(/^NEXT_PUBLIC_SUPABASE_URL=(.+)/);
          const matchKey = line.match(/^SUPABASE_SERVICE_ROLE_KEY=(.+)/);
          if (matchUrl && !url) url = matchUrl[1].trim();
          if (matchKey && !key) key = matchKey[1].trim();
        });
        if (url && key) break;
      } catch (e) {}
    }
  }

  return { url, serviceKey: key };
}

const SUPABASE_CONFIG = loadCredentials();

// Helper de requisição HTTPS com a API REST do Supabase
function supabaseRequest(endpoint, method = 'GET', body = null) {
  return new Promise((resolve, reject) => {
    if (!SUPABASE_CONFIG.serviceKey) {
      return reject(new Error('Chave do Supabase não encontrada'));
    }

    const fullUrl = new URL(`/rest/v1/${endpoint}`, SUPABASE_CONFIG.url);
    const headers = {
      'apikey': SUPABASE_CONFIG.serviceKey,
      'Authorization': `Bearer ${SUPABASE_CONFIG.serviceKey}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    };

    if (method === 'POST') {
      headers['Prefer'] = 'return=representation';
    }

    const req = https.request(fullUrl, { method, headers }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(data ? JSON.parse(data) : []);
          } catch (e) {
            resolve(data);
          }
        } else {
          reject(new Error(`Supabase API erro [${res.statusCode}]: ${data}`));
        }
      });
    });

    req.on('error', reject);
    if (body) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

/**
 * 1. Puxar Inspeções / Visitas da Liderança do Supabase
 * Atualiza o semáforo de visitas dos postos na TV de 55" e no Mapa
 */
async function syncVisitasFromSupabase() {
  try {
    const inspections = await supabaseRequest('supervision_inspections?select=*&order=completed_at.desc&limit=50');
    if (!inspections || !Array.isArray(inspections)) return { total: 0 };

    let count = 0;
    const todosPostos = database.getFullState()?.posts || [];

    for (const insp of inspections) {
      if (!insp.completed_at) continue;

      const pNome = (insp.post_name || insp.client_name || '').toUpperCase().trim();
      const fiscalNome = (insp.vigilante_leader_name || 'SUPERVISOR EM CAMPO').toUpperCase().trim();
      const dataFormatada = insp.completed_at.replace('T', ' ').substring(0, 19);

      let targetPosto = todosPostos.find(p => 
        p.name.toUpperCase().includes(pNome) || 
        (p.shortName && p.shortName.toUpperCase().includes(pNome))
      );

      const postoId = targetPosto ? targetPosto.id : (todosPostos[0]?.id || 'posto-gestao-operacional');

      try {
        database.registrarVisita({
          posto_id: postoId,
          data_visita: dataFormatada,
          fiscal_nome: fiscalNome,
          tipo_visita: 'Fiscalização Campo (Supervisão 360)',
          status: insp.status === 'conforme' ? 'Conforme' : 'Atenção',
          checklist_json: insp.checklist_responses || {},
          observacoes: `Inspeção via Supervisão 360. Cliente: ${insp.client_name || ''}. ${insp.observations || ''}`
        });
        count++;
      } catch (err) {
        // Ignora duplicados
      }
    }

    console.log(`[SUPABASE] 🔄 ${count} inspeções sincronizadas com sucesso do Supabase!`);
    return { success: true, total: count };
  } catch (err) {
    console.error('[SUPABASE] ⚠️ Falha ao sincronizar visitas do Supabase:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * 2. Puxar Alertas e Faltas (Ausências) do Supabase
 */
async function syncFaltasFromSupabase() {
  try {
    const absences = await supabaseRequest('absence_records?select=*&order=created_at.desc&limit=20');
    if (!absences || !Array.isArray(absences)) return { total: 0 };

    return { success: true, absences };
  } catch (err) {
    console.error('[SUPABASE] ⚠️ Falha ao verificar ausências no Supabase:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * 3. Status Geral da Integração
 */
async function getStatusIntegracao() {
  try {
    const [postosCount, profilesCount, inspectionsCount] = await Promise.all([
      supabaseRequest('work_posts?select=count', 'GET'),
      supabaseRequest('profiles?select=count', 'GET'),
      supabaseRequest('supervision_inspections?select=count', 'GET')
    ]);

    return {
      online: true,
      url: SUPABASE_CONFIG.url,
      supervisao360Conectado: true
    };
  } catch (err) {
    return {
      online: false,
      erro: err.message
    };
  }
}

module.exports = {
  supabaseRequest,
  syncVisitasFromSupabase,
  syncFaltasFromSupabase,
  getStatusIntegracao,
  CONFIG: SUPABASE_CONFIG
};
