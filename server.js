/**
 * SERVIDOR LOCAL COM API REST + BANCO DE DADOS SQLite
 * Grupo GPS - Quadro Operacional de Postos de Trabalho
 */

// Desabilita bloqueios de certificado SSL em redes corporativas com proxy/inspeção (Grupo GPS)
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

// Load Database
const database = require('./database.js');
const iaService = require('./ia_service.js');
const whatsappBot = require('./whatsapp_bot.js');
const supabaseService = require('./supabase_service.js');

const PORT = process.env.PORT || 3333;
const BASE_DIR = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=UTF-8',
  '.css': 'text/css; charset=UTF-8',
  '.js': 'application/javascript; charset=UTF-8',
  '.json': 'application/json; charset=UTF-8',
  '.webmanifest': 'application/manifest+json; charset=UTF-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

// ========================================================
// HELPERS
// ========================================================
function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-cache'
  });
  res.end(body);
}

function sendError(res, statusCode, message) {
  sendJson(res, statusCode, { error: message });
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function generateId(prefix = 'id') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
}

// ========================================================
// API ROUTER
// ========================================================
async function handleApi(req, res, pathname, method) {
  // OPTIONS pre-flight
  if (method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE', 'Access-Control-Allow-Headers': 'Content-Type' });
    res.end();
    return;
  }

    // ======================================================
    // ROTAS SUPABASE - INTEGRAÇÃO NUVEM COM SUPERVISAO360
    // ======================================================
    if (pathname === '/api/supabase/status' && method === 'GET') {
      const status = await supabaseService.getStatusIntegracao();
      sendJson(res, 200, status);
      return;
    }

    if (pathname === '/api/supabase/sync' && (method === 'GET' || method === 'POST')) {
      const resultado = await supabaseService.syncVisitasFromSupabase();
      sendJson(res, 200, resultado);
      return;
    }

    // ======================================================
    // ROTAS IA - ATENDIMENTO & PAINEL DE CONTROLE
    // ======================================================

    // GET /api/whatsapp/status
    if (pathname === '/api/whatsapp/status' && method === 'GET') {
      sendJson(res, 200, whatsappBot.getStatusWhatsApp());
      return;
    }

    // POST /api/whatsapp/desconectar
    if (pathname === '/api/whatsapp/desconectar' && method === 'POST') {
      await whatsappBot.desconectarWhatsApp();
      whatsappBot.iniciarBotWhatsApp();
      sendJson(res, 200, { success: true, message: 'WhatsApp desconectado com sucesso' });
      return;
    }

    // POST /api/whatsapp/conectar
    if (pathname === '/api/whatsapp/conectar' && method === 'POST') {
      whatsappBot.iniciarBotWhatsApp();
      sendJson(res, 200, { success: true, message: 'Iniciando conexão...' });
      return;
    }

    // GET /api/ia/stats
    if (pathname === '/api/ia/stats' && method === 'GET') {
      sendJson(res, 200, database.getIaStats());
      return;
    }

    // GET /api/ia/colaboradores/pesquisa
    if (pathname === '/api/ia/colaboradores/pesquisa' && method === 'GET') {
      const urlObj = new URL(req.url, 'http://localhost');
      const q = urlObj.searchParams.get('q') || '';
      sendJson(res, 200, iaService.pesquisarColaboradores(q));
      return;
    }

    // POST /api/ia/chat
    if (pathname === '/api/ia/chat' && method === 'POST') {
      const body = await parseBody(req);
      const resultado = iaService.processarChatIA(body);
      sendJson(res, 200, resultado);
      return;
    }

    // GET /api/ia/atendimentos
    if (pathname === '/api/ia/atendimentos' && method === 'GET') {
      const urlObj = new URL(req.url, 'http://localhost');
      const filtros = {
        search: urlObj.searchParams.get('search') || '',
        gestao: urlObj.searchParams.get('gestao') || 'Todas',
        assunto: urlObj.searchParams.get('assunto') || 'Todos',
        status: urlObj.searchParams.get('status') || 'Todos'
      };
      sendJson(res, 200, database.getAllIaAtendimentos(filtros));
      return;
    }

    // /api/ia/atendimentos/:id
    const iaAtendMatch = pathname.match(/^\/api\/ia\/atendimentos\/([^/]+)$/);
    if (iaAtendMatch) {
      const atendId = decodeURIComponent(iaAtendMatch[1]);
      if (method === 'GET') {
        const a = database.getIaAtendimentoById(atendId);
        if (!a) return sendError(res, 404, 'Atendimento nao encontrado');
        sendJson(res, 200, a); return;
      }
      if (method === 'PUT') {
        const body = await parseBody(req);
        const updated = database.atualizarIaAtendimento(atendId, body);
        if (!updated) return sendError(res, 404, 'Atendimento nao encontrado');
        sendJson(res, 200, updated); return;
      }
      if (method === 'DELETE') {
        database.deleteIaAtendimento(atendId);
        sendJson(res, 200, { success: true }); return;
      }
    }

    // GET/POST /api/ia/contatos
    if (pathname === '/api/ia/contatos' && method === 'GET') {
      sendJson(res, 200, database.getAllIaContatos()); return;
    }
    if (pathname === '/api/ia/contatos' && method === 'POST') {
      const body = await parseBody(req);
      if (!body.responsavel || !body.whatsapp) return sendError(res, 400, 'Dados obrigatorios');
      sendJson(res, 201, database.createIaContato(body)); return;
    }
    const iaContMatch = pathname.match(/^\/api\/ia\/contatos\/(\d+)$/);
    if (iaContMatch) {
      const cid = parseInt(iaContMatch[1], 10);
      if (method === 'PUT') {
        const body = await parseBody(req);
        const updated = database.updateIaContato(cid, body);
        if (!updated) return sendError(res, 404, 'Contato nao encontrado');
        sendJson(res, 200, updated); return;
      }
      if (method === 'DELETE') { database.deleteIaContato(cid); sendJson(res, 200, { success: true }); return; }
    }

    // GET/POST /api/ia/conhecimento
    if (pathname === '/api/ia/conhecimento' && method === 'GET') {
      sendJson(res, 200, database.getAllIaConhecimento()); return;
    }
    if (pathname === '/api/ia/conhecimento' && method === 'POST') {
      const body = await parseBody(req);
      if (!body.assunto || !body.resposta_oficial) return sendError(res, 400, 'Dados obrigatorios');
      sendJson(res, 201, database.createIaConhecimento(body)); return;
    }
    const iaConhMatch = pathname.match(/^\/api\/ia\/conhecimento\/(\d+)$/);
    if (iaConhMatch) {
      const kid = parseInt(iaConhMatch[1], 10);
      if (method === 'PUT') {
        const body = await parseBody(req);
        const updated = database.updateIaConhecimento(kid, body);
        if (!updated) return sendError(res, 404, 'Conhecimento nao encontrado');
        sendJson(res, 200, updated); return;
      }
      if (method === 'DELETE') { database.deleteIaConhecimento(kid); sendJson(res, 200, { success: true }); return; }
    }
  try {
    // -------------------------------------------------------
    // GET /api/state - full board state (used by frontend)
    // -------------------------------------------------------
    if (pathname === '/api/state' && method === 'GET') {
      const state = database.getFullState();
      sendJson(res, 200, state);
      return;
    }

    // -------------------------------------------------------
    // GET /api/stats
    // -------------------------------------------------------
    if (pathname === '/api/stats' && method === 'GET') {
      sendJson(res, 200, database.getStats());
      return;
    }

    // -------------------------------------------------------
    // GET /api/historico
    // -------------------------------------------------------
    if (pathname === '/api/historico' && method === 'GET') {
      sendJson(res, 200, database.getHistorico(200));
      return;
    }

    // -------------------------------------------------------
    // VISITAS & MAPEAMENTO OPERACIONAL
    // -------------------------------------------------------
    if (pathname === '/api/visitas/stats' && method === 'GET') {
      sendJson(res, 200, database.getVisitasStats());
      return;
    }

    if (pathname === '/api/visitas/postos' && method === 'GET') {
      const urlObj = new URL(req.url, 'http://localhost');
      const cidade = urlObj.searchParams.get('cidade');
      const status = urlObj.searchParams.get('status');
      sendJson(res, 200, database.getPostosComStatusVisita(cidade, status));
      return;
    }

    if (pathname === '/api/visitas' && method === 'GET') {
      const urlObj = new URL(req.url, 'http://localhost');
      const postoId = urlObj.searchParams.get('postoId');
      if (postoId) {
        sendJson(res, 200, database.getVisitasPorPosto(postoId));
      } else {
        const limit = parseInt(urlObj.searchParams.get('limit') || '100', 10);
        sendJson(res, 200, database.getAllVisitas(limit));
      }
      return;
    }

    if (pathname === '/api/visitas' && method === 'POST') {
      const body = await parseBody(req);
      if (!body.posto_id) return sendError(res, 400, 'Campo "posto_id" obrigatório');
      if (!body.fiscal_nome) return sendError(res, 400, 'Campo "fiscal_nome" obrigatório');

      const visita = database.registrarVisita(body);
      sendJson(res, 201, visita);
      return;
    }

    const visitaMatch = pathname.match(/^\/api\/visitas\/(\d+)$/);
    if (visitaMatch && method === 'DELETE') {
      const visitaId = parseInt(visitaMatch[1], 10);
      database.excluirVisita(visitaId);
      sendJson(res, 200, { success: true });
      return;
    }

    const postoGeoMatch = pathname.match(/^\/api\/postos\/([^/]+)\/geo$/);
    if (postoGeoMatch && method === 'PUT') {
      const postoId = decodeURIComponent(postoGeoMatch[1]);
      const body = await parseBody(req);
      database.updatePostoGeo(postoId, body.cidade, body.latitude, body.longitude);
      sendJson(res, 200, { success: true });
      return;
    }

    // -------------------------------------------------------
    // SOLICITAÇÕES OPERACIONAIS (INTEGRAÇÃO QUADRO + EFETIVO)
    // -------------------------------------------------------
    if (pathname === '/api/solicitacoes' && method === 'GET') {
      sendJson(res, 200, database.getAllSolicitacoes());
      return;
    }

    if (pathname === '/api/server-info' && method === 'GET') {
      const os = require('os');
      const nets = os.networkInterfaces();
      let localIp = 'localhost';
      for (const name of Object.keys(nets)) {
        for (const net of nets[name]) {
          if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254')) {
            localIp = net.address;
            break;
          }
        }
        if (localIp !== 'localhost') break;
      }
      // Verifica se existe URL de tunel ativo (gerado pelo INICIAR_COM_INTERNET_4G5G.bat)
      let tunnelUrl = null;
      try {
        const tunnelFile = path.join(BASE_DIR, 'tunnel-url.txt');
        if (fs.existsSync(tunnelFile)) {
          const content = fs.readFileSync(tunnelFile, 'utf8').trim();
          if (content && content.startsWith('http')) tunnelUrl = content;
        }
      } catch (e) {}
      sendJson(res, 200, { localIp, port: PORT, tunnelUrl });
      return;
    }

    if (pathname === '/api/solicitacoes' && method === 'POST') {
      const body = await parseBody(req);
      if (!body.tipo || !body.titulo || !body.solicitante || !body.prazo) {
        return sendError(res, 400, 'Campos obrigatórios: tipo, titulo, solicitante, prazo');
      }
      const nova = database.criarSolicitacao(body);
      sendJson(res, 201, nova);
      return;
    }

    const solicAprovarMatch = pathname.match(/^\/api\/solicitacoes\/([^/]+)\/aprovar$/);
    if (solicAprovarMatch && method === 'PUT') {
      const id = decodeURIComponent(solicAprovarMatch[1]);
      const body = await parseBody(req);
      const updated = database.aprovarSolicitacao(id, body.decidido_por || 'ADMIN');
      sendJson(res, 200, updated);
      return;
    }

    const solicReprovarMatch = pathname.match(/^\/api\/solicitacoes\/([^/]+)\/reprovar$/);
    if (solicReprovarMatch && method === 'PUT') {
      const id = decodeURIComponent(solicReprovarMatch[1]);
      const body = await parseBody(req);
      if (!body.motivo || !body.motivo.trim()) {
        return sendError(res, 400, 'Informe o motivo da reprovação.');
      }
      const updated = database.reprovarSolicitacao(id, body.motivo.trim(), body.decidido_por || 'ADMIN');
      sendJson(res, 200, updated);
      return;
    }

    const solicConcluirMatch = pathname.match(/^\/api\/solicitacoes\/([^/]+)\/concluir$/);
    if (solicConcluirMatch && method === 'PUT') {
      const id = decodeURIComponent(solicConcluirMatch[1]);
      const updated = database.concluirSolicitacao(id, 'ADMIN');
      sendJson(res, 200, updated);
      return;
    }

    const solicReabrirMatch = pathname.match(/^\/api\/solicitacoes\/([^/]+)\/reabrir$/);
    if (solicReabrirMatch && method === 'PUT') {
      const id = decodeURIComponent(solicReabrirMatch[1]);
      const updated = database.reabrirSolicitacao(id, 'ADMIN');
      sendJson(res, 200, updated);
      return;
    }

    if (pathname === '/api/solicitacoes/consulta' && method === 'GET') {
      const urlObj = new URL(req.url, 'http://localhost');
      const q = urlObj.searchParams.get('q') || '';
      if (!q.trim()) return sendJson(res, 200, []);
      const resultados = database.consultarSolicitacoesEfetivo(q);
      sendJson(res, 200, resultados);
      return;
    }

    const solicHistMatch = pathname.match(/^\/api\/solicitacoes\/([^/]+)\/historico$/);
    if (solicHistMatch && method === 'GET') {
      const id = decodeURIComponent(solicHistMatch[1]);
      const hist = database.getHistoricoSolicitacao(id);
      sendJson(res, 200, hist);
      return;
    }

    const solicColMatch = pathname.match(/^\/api\/solicitacoes\/([^/]+)\/coluna$/);
    if (solicColMatch && method === 'PUT') {
      const id = decodeURIComponent(solicColMatch[1]);
      const body = await parseBody(req);
      if (!body.coluna) return sendError(res, 400, 'Campo "coluna" obrigatório');
      const updated = database.moverSolicitacaoColuna(id, body.coluna);
      sendJson(res, 200, updated);
      return;
    }

    const solicMatch = pathname.match(/^\/api\/solicitacoes\/([^/]+)$/);
    if (solicMatch && method === 'GET') {
      const id = decodeURIComponent(solicMatch[1]);
      const sol = database.getSolicitacaoById(id);
      if (!sol) return sendError(res, 404, 'Solicitação não encontrada');
      const historico = database.getHistoricoSolicitacao(id);
      sendJson(res, 200, { ...sol, historico });
      return;
    }

    if (solicMatch && method === 'PUT') {
      const id = decodeURIComponent(solicMatch[1]);
      const body = await parseBody(req);
      const updated = database.atualizarSolicitacao(id, body);
      sendJson(res, 200, updated);
      return;
    }

    if (solicMatch && method === 'DELETE') {
      const id = decodeURIComponent(solicMatch[1]);
      database.excluirSolicitacao(id);
      sendJson(res, 200, { success: true });
      return;
    }

    // -------------------------------------------------------
    // CATEGORIAS DE SOLICITAÇÃO
    // -------------------------------------------------------
    if (pathname === '/api/categorias' && method === 'GET') {
      sendJson(res, 200, database.getAllCategorias());
      return;
    }

    if (pathname === '/api/categorias' && method === 'POST') {
      const body = await parseBody(req);
      if (!body.nome) return sendError(res, 400, 'Campo "nome" obrigatório');
      const result = database.createCategoria(body);
      sendJson(res, 201, result);
      return;
    }

    const catMatch = pathname.match(/^\/api\/categorias\/([^/]+)$/);
    if (catMatch) {
      const catId = decodeURIComponent(catMatch[1]);
      if (method === 'PUT') {
        const body = await parseBody(req);
        const result = database.updateCategoria(catId, body);
        if (!result) return sendError(res, 404, 'Categoria não encontrada');
        sendJson(res, 200, result);
        return;
      }
      if (method === 'DELETE') {
        database.deleteCategoria(catId);
        sendJson(res, 200, { success: true });
        return;
      }
    }

    // -------------------------------------------------------
    // FUNÇÕES / CARGOS
    // -------------------------------------------------------
    if (pathname === '/api/funcoes' && method === 'GET') {
      sendJson(res, 200, database.getAllFuncoes());
      return;
    }

    if (pathname === '/api/funcoes' && method === 'POST') {
      const body = await parseBody(req);
      if (!body.nome) return sendError(res, 400, 'Campo "nome" obrigatório');
      const result = database.createFuncao(body);
      sendJson(res, 201, result);
      return;
    }

    const funcMatch = pathname.match(/^\/api\/funcoes\/(\d+)$/);
    if (funcMatch) {
      const funcId = parseInt(funcMatch[1], 10);
      if (method === 'PUT') {
        const body = await parseBody(req);
        const result = database.updateFuncao(funcId, body);
        if (!result) return sendError(res, 404, 'Função não encontrada');
        sendJson(res, 200, result);
        return;
      }
      if (method === 'DELETE') {
        database.deleteFuncao(funcId);
        sendJson(res, 200, { success: true });
        return;
      }
    }

    // -------------------------------------------------------
    // POSTOS
    // -------------------------------------------------------
    if (pathname === '/api/postos' && method === 'GET') {
      sendJson(res, 200, database.getAllPostos());
      return;
    }

    if (pathname === '/api/postos' && method === 'POST') {
      const body = await parseBody(req);
      if (!body.name) return sendError(res, 400, 'Campo "name" obrigatório');
      const id = body.id || generateId('posto');
      const result = database.createPosto({
        id,
        code: body.code || '',
        name: body.name,
        short_name: body.shortName || body.name.replace(/^\d+\s*-\s*PR\s*-\s*(SEG|POR)\s*-\s*/i, '').trim(),
        category: body.category || 'Segurança / Vigilância',
        address: body.address || ''
      });
      sendJson(res, 201, result);
      return;
    }

    const postoMatch = pathname.match(/^\/api\/postos\/([^/]+)$/);
    if (postoMatch) {
      const postoId = decodeURIComponent(postoMatch[1]);

      if (method === 'GET') {
        const posto = database.getPostoById(postoId);
        if (!posto) return sendError(res, 404, 'Posto não encontrado');
        const employees = database.getColabsByPosto(postoId);
        sendJson(res, 200, { ...posto, employees });
        return;
      }

      if (method === 'PUT') {
        const body = await parseBody(req);
        const posto = database.getPostoById(postoId);
        if (!posto) return sendError(res, 404, 'Posto não encontrado');
        const result = database.updatePosto({
          id: postoId,
          code: body.code !== undefined ? body.code : posto.code,
          name: body.name || posto.name,
          short_name: body.shortName || posto.short_name,
          category: body.category || posto.category,
          address: body.address !== undefined ? body.address : posto.address
        });
        sendJson(res, 200, result);
        return;
      }

      if (method === 'DELETE') {
        database.deletePosto(postoId);
        sendJson(res, 200, { success: true });
        return;
      }
    }

    // -------------------------------------------------------
    // COLABORADORES
    // -------------------------------------------------------
    if (pathname === '/api/colaboradores' && method === 'GET') {
      sendJson(res, 200, database.getAllColabs());
      return;
    }

    if (pathname === '/api/colaboradores/reserva' && method === 'GET') {
      sendJson(res, 200, database.getColabsReserva());
      return;
    }

    if (pathname === '/api/colaboradores' && method === 'POST') {
      const body = await parseBody(req);
      if (!body.nome) return sendError(res, 400, 'Campo "nome" obrigatório');
      const id = body.id || generateId('emp');
      const result = database.createColab({
        id,
        matricula: body.matricula || '',
        nome: body.nome.toUpperCase().trim(),
        funcao: (body.funcao || 'VIGILANTE').toUpperCase(),
        escala: body.escala || 'ESCALA 12X36 - 19:00 ÀS 07:00',
        equipe: body.equipe || 'Equipe 1 (Ímpares)',
        equipe_origem: body.equipeOrigem || null,
        data_admissao: body.dataAdmissao || '',
        status: body.status || 'Ativo',
        observacoes: body.observacoes || '',
        foto: body.foto || '',
        posto_id: body.postoId === 'reserva' ? null : (body.postoId || null)
      });
      sendJson(res, 201, result);
      return;
    }

    const colabMatch = pathname.match(/^\/api\/colaboradores\/([^/]+)$/);
    if (colabMatch) {
      const colabId = decodeURIComponent(colabMatch[1]);

      if (method === 'GET') {
        const colab = database.getColabById(colabId);
        if (!colab) return sendError(res, 404, 'Colaborador não encontrado');
        sendJson(res, 200, colab);
        return;
      }

      if (method === 'PUT') {
        const body = await parseBody(req);
        const colab = database.getColabById(colabId);
        if (!colab) return sendError(res, 404, 'Colaborador não encontrado');
        const result = database.updateColab({
          id: colabId,
          matricula: body.matricula !== undefined ? body.matricula : colab.matricula,
          nome: (body.nome || colab.nome).toUpperCase().trim(),
          funcao: (body.funcao || colab.funcao).toUpperCase(),
          escala: body.escala || colab.escala,
          equipe: body.equipe || colab.equipe,
          equipe_origem: body.equipeOrigem !== undefined ? body.equipeOrigem : colab.equipe_origem,
          data_admissao: body.dataAdmissao || colab.data_admissao,
          status: body.status || colab.status,
          observacoes: body.observacoes !== undefined ? body.observacoes : colab.observacoes,
          foto: body.foto !== undefined ? body.foto : colab.foto,
          posto_id: body.postoId === 'reserva' ? null : (body.postoId !== undefined ? body.postoId : colab.posto_id)
        });
        sendJson(res, 200, result);
        return;
      }

      if (method === 'DELETE') {
        database.deleteColab(colabId);
        sendJson(res, 200, { success: true });
        return;
      }
    }

    // -------------------------------------------------------
    // POST /api/colaboradores/:id/mover - Move (Drag & Drop)
    // -------------------------------------------------------
    const moverMatch = pathname.match(/^\/api\/colaboradores\/([^/]+)\/mover$/);
    if (moverMatch && method === 'POST') {
      const colabId = decodeURIComponent(moverMatch[1]);
      const body = await parseBody(req);

      const targetPostoId = body.postoId === 'reserva' ? null : body.postoId;
      let equipe = body.equipe;
      let status = body.status;
      let equipeOrigem = body.equipeOrigem;

      const colab = database.getColabById(colabId);
      if (!colab) return sendError(res, 404, 'Colaborador não encontrado');

      if (equipe === 'Férias') {
        status = 'Férias';
        equipeOrigem = colab.equipe_origem || colab.equipe;
      } else if (!targetPostoId) {
        status = colab.status === 'Férias' ? 'Férias' : 'Disponível';
        equipe = 'Reserva';
      } else {
        if (colab.status === 'Disponível') status = 'Ativo';
        equipeOrigem = null;
      }

      const result = database.moveColab(colabId, targetPostoId || 'reserva', equipe, status, equipeOrigem);
      sendJson(res, 200, result);
      return;
    }

    // -------------------------------------------------------
    // POST /api/colaboradores/:id/foto - Update photo
    // -------------------------------------------------------
    const fotoMatch = pathname.match(/^\/api\/colaboradores\/([^/]+)\/foto$/);
    if (fotoMatch && method === 'POST') {
      const colabId = decodeURIComponent(fotoMatch[1]);
      const body = await parseBody(req);
      if (!body.foto) return sendError(res, 400, 'Campo "foto" obrigatório');
      database.updateColabFoto(colabId, body.foto);
      sendJson(res, 200, { success: true });
      return;
    }

    // -------------------------------------------------------
    // GET /api/historico/colaborador/:id
    // -------------------------------------------------------
    const histColabMatch = pathname.match(/^\/api\/historico\/colaborador\/([^/]+)$/);
    if (histColabMatch && method === 'GET') {
      const colabId = decodeURIComponent(histColabMatch[1]);
      sendJson(res, 200, database.getHistoricoByColab(colabId));
      return;
    }

    sendError(res, 404, 'Rota não encontrada');

  } catch (err) {
    console.error('API Error:', err);
    sendError(res, 500, 'Erro interno do servidor: ' + err.message);
  }
}

// ========================================================
// HTTP SERVER
// ========================================================
const server = http.createServer(async (req, res) => {
  const method = req.method.toUpperCase();
  let pathname = req.url.split('?')[0];
  try { pathname = decodeURI(pathname); } catch (e) { }

  // API routes
  if (pathname.startsWith('/api/')) {
    return handleApi(req, res, pathname, method);
  }

  // Static files
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  if (pathname === '/mapa') pathname = '/mapa.html';
  if (pathname === '/monitor' || pathname === '/painel') pathname = '/monitor.html';
  if (pathname === '/solicitacoes') pathname = '/solicitacoes.html';
  if (pathname === '/atendimento' || pathname === '/ia' || pathname === '/chat') pathname = '/atendimento.html';
  if (pathname === '/painel-ia' || pathname === '/painel-atendimento' || pathname === '/admin-ia') pathname = '/painel-atendimento.html';

  const filePath = path.join(BASE_DIR, pathname);
  if (!filePath.startsWith(BASE_DIR)) {
    res.writeHead(403); res.end('403 Proibido'); return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Arquivo Não Encontrado');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-cache' });
    fs.createReadStream(filePath).pipe(res);
  });
});

// ========================================================
// SINCRONIZAÇÃO EM NUVEM 24/7 (RECEBE PEDIDOS MESMO COM PC DESLIGADO)
// ========================================================
const NUVEM_TOPICO = 'gps_demanda_operacional_andre_miranda_2026';
let ultimoTimestampNuvem = 0;

try {
  const tsFile = path.join(BASE_DIR, 'database', 'last_sync_nuvem.txt');
  if (fs.existsSync(tsFile)) {
    ultimoTimestampNuvem = parseInt(fs.readFileSync(tsFile, 'utf8').trim() || '0', 10);
  }
} catch(e) {}

function sincronizarFilaNuvem() {
  try {
    const https = require('https');
    const agent = new https.Agent({ rejectUnauthorized: false });
    const sinceParam = ultimoTimestampNuvem ? Math.max(0, ultimoTimestampNuvem - 300) : '48h';
    const url = `https://ntfy.sh/${NUVEM_TOPICO}/json?poll=1&since=${sinceParam}`;
    
    https.get(url, { agent }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode !== 200 || !data.trim()) return;
        
        const lines = data.trim().split('\n');
        let novosCount = 0;
        let maiorTime = ultimoTimestampNuvem;
        
        lines.forEach(line => {
          try {
            const ev = JSON.parse(line);
            if (ev.time && ev.time > maiorTime) maiorTime = ev.time;
            if (ev.event === 'message' && ev.message) {
              const payload = JSON.parse(ev.message);
              if (payload && payload.id && payload.titulo) {
                const existe = database.getSolicitacaoById(payload.id);
                if (!existe) {
                  database.criarSolicitacao(payload);
                  novosCount++;
                  console.log(`[NUVEM 24H] ✅ Nova solicitação sincronizada da nuvem: ${payload.id} - ${payload.titulo} (${payload.solicitante})`);
                }
              }
            }
          } catch(err) {}
        });

        if (maiorTime > ultimoTimestampNuvem) {
          ultimoTimestampNuvem = maiorTime;
          try {
            fs.writeFileSync(path.join(BASE_DIR, 'database', 'last_sync_nuvem.txt'), String(maiorTime), 'utf8');
          } catch(e) {}
        }

        if (novosCount > 0) {
          console.log(`[NUVEM 24H] 📥 Sincronização concluída: ${novosCount} pedido(s) recebido(s) enquanto o computador estava desligado!`);
        }
      });
    }).on('error', (err) => {
      console.warn('[NUVEM 24H Aviso Conexão]:', err.message);
    });
  } catch(e) {
    console.error('[NUVEM 24H Erro]:', e.message);
  }
}

server.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log('');
  console.log('╔══════════════════════════════════════════════════════╗');
  console.log('║   GRUPO GPS - QUADRO OPERACIONAL DE CRACHÁS          ║');
  console.log('║   Servidor + Banco de Dados SQLite                   ║');
  console.log('╠══════════════════════════════════════════════════════╣');
  console.log(`║   Acesse: ${url}                       ║`);
  console.log('║   Banco de Dados: database/quadro_operacional.db     ║');
  console.log('║   Nuvem 24/7: Sincronização Ativa Automática         ║');
  console.log('║   Pressione Ctrl+C para encerrar                     ║');
  console.log('╚══════════════════════════════════════════════════════╝');
  console.log('');

  // Sincroniza imediatamente na inicialização e a cada 20 segundos
  sincronizarFilaNuvem();
  setInterval(sincronizarFilaNuvem, 20000);

  // Sincronização em tempo real com o Supabase (Supervisao360)
  supabaseService.syncVisitasFromSupabase().catch(() => {});
  setInterval(() => {
    supabaseService.syncVisitasFromSupabase().catch(() => {});
  }, 60000);

  // Inicializa o Robô WhatsApp Bartolomeu automaticamente
  try {
    whatsappBot.iniciarBotWhatsApp();
  } catch (errBot) {
    console.error('⚠️ [WhatsApp Bot] Erro ao iniciar automaticamente:', errBot.message);
  }

  if (process.platform === 'win32' && !process.env.RAILWAY_ENVIRONMENT && !process.env.RENDER) {
    try { exec(`start ${url}`); } catch (e) {}
  }
});
