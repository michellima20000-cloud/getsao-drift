import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '10mb' }));

// Habilita CORS completo para conexões vindas do getsao-drift.vercel.app, PWA e outros domínios
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Diretório de persistência em nuvem
const DATA_DIR = path.join(__dirname, '.data');
const TENANTS_DIR = path.join(DATA_DIR, 'tenants');
const USERS_FILE = path.join(DATA_DIR, 'users_index.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(TENANTS_DIR)) fs.mkdirSync(TENANTS_DIR, { recursive: true });

function initSeedData() {
  const seedFile = path.join(__dirname, 'data', 'cloud-store.json');
  if (fs.existsSync(seedFile)) {
    try {
      const seedContent = JSON.parse(fs.readFileSync(seedFile, 'utf-8'));
      if (seedContent.tenants) {
        for (const [tId, tData] of Object.entries(seedContent.tenants)) {
          const tFile = getTenantFilePath(tId);
          const raw = tData as any;
          if (!fs.existsSync(tFile)) {
            const normalized = {
              id: raw.tenant?.id || tId,
              name: raw.tenant?.name || 'Drift Park',
              city: raw.tenant?.city || 'Pista Principal',
              pricing: raw.tenant?.pricing || { 5: 15.0, 10: 25.0, 15: 35.0, 20: 45.0, 30: 60.0 },
              vehicles: raw.vehicles || [],
              rentals: raw.rentals || [],
              queue: raw.queue || [],
              users: raw.users || [],
              updatedAt: raw.updatedAt || Date.now(),
            };
            fs.writeFileSync(tFile, JSON.stringify(normalized, null, 2), 'utf-8');
          }
        }
      }
      if (seedContent.users && !fs.existsSync(USERS_FILE)) {
        fs.writeFileSync(USERS_FILE, JSON.stringify(seedContent.users, null, 2), 'utf-8');
      }

      // Remove resquício de conta Gmail antiga se existir
      const oldGmailFile = path.join(TENANTS_DIR, 'tenant_admcledison_gmail_com.json');
      if (fs.existsSync(oldGmailFile)) {
        try { fs.unlinkSync(oldGmailFile); } catch {}
      }
    } catch (err) {
      console.warn('Erro ao ler seed inicial:', err);
    }
  }
}

initSeedData();

function normalizeTenantId(tenantId: string): string {
  if (!tenantId) return 'tenant_adm_cledison_outlook_com';
  const norm = tenantId.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (
    norm.includes('admcledison') ||
    norm.includes('admcledson') ||
    norm.includes('clecio') ||
    norm.includes('outlook') ||
    norm.includes('1791633952871') ||
    norm === 'tenantadmcledisongmailcom' ||
    norm === 'tenantadmcledisonoutlookcom'
  ) {
    return 'tenant_adm_cledison_outlook_com';
  }
  if (
    norm === 'tenantdrift01' ||
    norm === 'drift01' ||
    norm.includes('michellima')
  ) {
    return 'tenant_drift_01';
  }
  return tenantId.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function getTenantFilePath(tenantId: string) {
  const safeId = normalizeTenantId(tenantId);
  return path.join(TENANTS_DIR, `${safeId}.json`);
}

// Cache em memória de alta performance para resposta instantânea (< 2ms)
const tenantCache = new Map<string, any>();

function loadTenantData(tenantId: string) {
  const safeId = normalizeTenantId(tenantId);
  if (tenantCache.has(safeId)) {
    return tenantCache.get(safeId);
  }

  const filePath = getTenantFilePath(tenantId);
  if (fs.existsSync(filePath)) {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(content);
      tenantCache.set(safeId, parsed);
      return parsed;
    } catch {}
  }
  // Se ainda não existir no arquivo individual, tenta recuperar do seed
  const seedFile = path.join(__dirname, 'data', 'cloud-store.json');
  if (fs.existsSync(seedFile)) {
    try {
      const seed = JSON.parse(fs.readFileSync(seedFile, 'utf-8'));
      const seedTenant = seed.tenants?.[tenantId] || seed.tenants?.[safeId];
      if (seedTenant) {
        const raw = seedTenant;
        const normalized = {
          id: raw.tenant?.id || tenantId,
          name: raw.tenant?.name || 'Drift Park',
          city: raw.tenant?.city || 'Pista Principal',
          pricing: raw.tenant?.pricing || { 5: 15.0, 10: 25.0, 15: 35.0, 20: 45.0, 30: 60.0 },
          vehicles: raw.vehicles || [],
          rentals: raw.rentals || [],
          queue: raw.queue || [],
          users: raw.users || [],
          updatedAt: raw.updatedAt || Date.now(),
        };
        fs.writeFileSync(filePath, JSON.stringify(normalized, null, 2), 'utf-8');
        tenantCache.set(safeId, normalized);
        return normalized;
      }
    } catch {}
  }
  const fallback = {
    id: tenantId,
    name: 'Drift Park',
    city: 'Pista Principal',
    pricing: { 5: 15.0, 10: 25.0, 15: 35.0, 20: 45.0, 30: 60.0 },
    vehicles: [],
    rentals: [],
    queue: [],
    users: [],
    updatedAt: Date.now(),
  };
  tenantCache.set(safeId, fallback);
  return fallback;
}

function reconcileTenantVehicles(tenantData: any) {
  if (!tenantData || !Array.isArray(tenantData.vehicles)) return;
  const rentals = Array.isArray(tenantData.rentals) ? tenantData.rentals : [];
  const activeRentals = rentals.filter((r: any) => r && (r.status === 'ativa' || r.status === 'pausada'));
  const activeVehicleIds = new Map<string, string>(); // vehicleId -> rentalId
  for (const r of activeRentals) {
    if (r.vehicleId) {
      activeVehicleIds.set(r.vehicleId, r.id);
    }
  }

  for (const v of tenantData.vehicles) {
    if (!v) continue;
    if (activeVehicleIds.has(v.id)) {
      v.status = 'em_uso';
      v.activeRentalId = activeVehicleIds.get(v.id);
    } else if (v.status === 'em_uso') {
      v.status = 'disponivel';
      v.activeRentalId = undefined;
    }
  }
}

function saveTenantData(tenantId: string, data: any) {
  reconcileTenantVehicles(data);
  const safeId = normalizeTenantId(tenantId);
  tenantCache.set(safeId, data);

  const filePath = getTenantFilePath(safeId);
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('Erro ao salvar dados do tenant:', err);
  }
}

// ============================================================================
// SERVER-SENT EVENTS (SSE) - SINCRONIZAÇÃO EM TEMPO REAL ENTRE DISPOSITIVOS
// ============================================================================
const sseClients = new Map<string, Set<express.Response>>();

function broadcastTenantUpdate(tenantId: string, eventData: any) {
  const safeId = normalizeTenantId(tenantId);
  const targets = new Set<string>([safeId, tenantId]);
  const enrichedEvent = { ...eventData, serverTime: Date.now() };
  for (const tid of targets) {
    const clients = sseClients.get(tid);
    if (clients) {
      const payload = `data: ${JSON.stringify(enrichedEvent)}\n\n`;
      clients.forEach((client) => {
        try {
          client.write(payload);
        } catch {
          clients.delete(client);
        }
      });
    }
  }
}

let usersIndexCache: Record<string, any> | null = null;

function loadUsersIndex(): Record<string, any> {
  if (usersIndexCache) return usersIndexCache;
  if (fs.existsSync(USERS_FILE)) {
    try {
      usersIndexCache = JSON.parse(fs.readFileSync(USERS_FILE, 'utf-8'));
      return usersIndexCache!;
    } catch {}
  }
  usersIndexCache = {};
  return usersIndexCache;
}

function saveUsersIndex(index: Record<string, any>) {
  usersIndexCache = index;
  try {
    fs.writeFileSync(USERS_FILE, JSON.stringify(index, null, 2), 'utf-8');
  } catch (err) {
    console.error('Erro ao salvar índice de usuários:', err);
  }
}

// ============================================================================
// ROTAS DE API DA NUVEM (CLOUD SYNC MULTI-TENANT)
// ============================================================================

app.get('/api/cloud/health', (_req, res) => {
  res.json({ status: 'ok', service: 'DriftPark Cloud Sync', timestamp: Date.now() });
});

// Stream Server-Sent Events (SSE) para atualização instantânea entre celulares/computadores
app.get('/api/cloud/stream/:tenantId', (req, res) => {
  const { tenantId } = req.params;
  const safeId = normalizeTenantId(tenantId);

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });

  const current = loadTenantData(safeId);
  reconcileTenantVehicles(current);
  res.write(`data: ${JSON.stringify({ type: 'init', tenantId: safeId, data: current, serverTime: Date.now() })}\n\n`);

  if (!sseClients.has(safeId)) {
    sseClients.set(safeId, new Set());
  }
  sseClients.get(safeId)!.add(res);

  // Heartbeat a cada 15 segundos para sincronizar relógio e evitar timeout
  const keepAlive = setInterval(() => {
    try {
      res.write(`data: ${JSON.stringify({ type: 'ping', serverTime: Date.now() })}\n\n`);
    } catch {
      clearInterval(keepAlive);
    }
  }, 15000);

  req.on('close', () => {
    clearInterval(keepAlive);
    const clients = sseClients.get(safeId);
    if (clients) {
      clients.delete(res);
      if (clients.size === 0) sseClients.delete(safeId);
    }
  });
});

// Busca dados completos do tenant (veículos, corridas, fila, operadores, tabela de preços)
app.get('/api/cloud/tenants/:tenantId', (req, res) => {
  const { tenantId } = req.params;
  if (!tenantId) return res.status(400).json({ error: 'tenantId obrigatório' });
  const data = loadTenantData(tenantId);
  reconcileTenantVehicles(data);
  const since = Number(req.query.since);
  if (since && data && data.updatedAt && data.updatedAt <= since) {
    return res.json({ success: true, unmodified: true, updatedAt: data.updatedAt, serverTime: Date.now() });
  }
  res.json({ success: true, data, serverTime: Date.now() });
});

// Sincronização e migração dos dados locais do cliente para a nuvem
app.post('/api/cloud/tenants/:tenantId/sync', (req, res) => {
  const { tenantId } = req.params;
  const { vehicles, rentals, queue, users, pricing, name, city } = req.body;
  if (!tenantId) return res.status(400).json({ error: 'tenantId obrigatório' });

  const current = loadTenantData(tenantId);

  const safeTenant = normalizeTenantId(tenantId);

  // Atualiza frota autoritativa enviada pelo cliente (preserva frota se vier array vazio)
  if (Array.isArray(vehicles) && vehicles.length > 0) {
    const vMap = new Map();
    (current.vehicles || []).forEach((v: any) => {
      if (v && v.id) vMap.set(v.id, v);
    });
    vehicles
      .filter((v: any) => v && v.id)
      .forEach((v: any) => {
        const existing = vMap.get(v.id);
        vMap.set(v.id, {
          ...existing,
          ...v,
          name: v.name || existing?.name,
          code: v.code || existing?.code,
          category: v.category || existing?.category,
          imageUrl: v.imageUrl || existing?.imageUrl,
          tenantId: safeTenant,
        });
      });
    current.vehicles = Array.from(vMap.values());
  }

  // Mescla corridas de forma não-destrutiva (respeitando deletedRentalIds)
  if (Array.isArray(rentals) && rentals.length > 0) {
    const deletedSet = new Set<string>(Array.isArray(current.deletedRentalIds) ? current.deletedRentalIds : []);
    const rMap = new Map<string, any>();
    (current.rentals || []).forEach((r: any) => {
      if (r && r.id && !deletedSet.has(r.id)) {
        rMap.set(r.id, r);
      }
    });
    rentals
      .filter((r: any) => r && r.id && !deletedSet.has(r.id) && !r.isDeleted)
      .forEach((r: any) => {
        const existing = rMap.get(r.id);
        const item = { ...existing, ...r, tenantId: safeTenant };
        const rAmt = Number(r.amount) || 0;
        const eAmt = Number(existing?.amount) || 0;
        item.amount = rAmt > 0 ? rAmt : eAmt;
        if (item.vehicleImageUrl && (item.vehicleImageUrl.startsWith('data:') || item.vehicleImageUrl.length > 300)) {
          delete item.vehicleImageUrl;
        }
        rMap.set(r.id, item);
      });
    current.rentals = Array.from(rMap.values()).sort(
      (a: any, b: any) => (b.createdAt || b.startTime || 0) - (a.createdAt || a.startTime || 0)
    );
  }

  // Mescla fila de espera de forma não-destrutiva
  if (Array.isArray(queue) && queue.length > 0) {
    const qMap = new Map<string, any>();
    (current.queue || []).forEach((q: any) => {
      if (q && q.id) qMap.set(q.id, q);
    });
    queue
      .filter((q: any) => q && q.id)
      .forEach((q: any) => {
        qMap.set(q.id, { ...qMap.get(q.id), ...q, tenantId: safeTenant });
      });
    current.queue = Array.from(qMap.values()).sort((a: any, b: any) => (a.addedAt || 0) - (b.addedAt || 0));
  }

  // Mescla usuários / operadores da equipe de forma não-destrutiva
  if (Array.isArray(users) && users.length > 0) {
    const uMap = new Map();
    (current.users || []).forEach((u: any) => {
      if (u && u.email) uMap.set(u.email.toLowerCase().trim(), u);
    });

    const usersIdx = loadUsersIndex();
    users.forEach((u: any) => {
      if (u && u.email) {
        const cleanEmail = u.email.toLowerCase().trim();
        const existing = uMap.get(cleanEmail);
        const userObj = { ...existing, ...u, tenantId: safeTenant };
        uMap.set(cleanEmail, userObj);
        usersIdx[cleanEmail] = userObj;
        if (u.id) usersIdx[u.id] = userObj;
      }
    });
    current.users = Array.from(uMap.values());
    saveUsersIndex(usersIdx);
  }

  // Só inicializa pricing/name/city via /sync se ainda não estiverem definidos no servidor
  if (pricing && (!current.pricing || Object.keys(current.pricing).length === 0)) {
    current.pricing = pricing;
  }
  if (name && !current.name) current.name = name;
  if (city && !current.city) current.city = city;
  current.updatedAt = Date.now();

  saveTenantData(tenantId, current);
  broadcastTenantUpdate(tenantId, { type: 'state_updated', tenantId, data: current });
  res.json({ success: true, data: current, serverTime: Date.now() });
});

// Operações de Veículo na Nuvem
app.post('/api/cloud/tenants/:tenantId/vehicle', (req, res) => {
  const { tenantId } = req.params;
  const { action, vehicle, vehicleId } = req.body;
  const current = loadTenantData(tenantId);
  current.vehicles = current.vehicles || [];

  if (action === 'delete') {
    current.vehicles = current.vehicles.filter((v: any) => v.id !== vehicleId);
  } else if (action === 'save' && vehicle) {
    const idx = current.vehicles.findIndex((v: any) => v.id === vehicle.id);
    const item = { ...vehicle, tenantId: normalizeTenantId(tenantId) };
    if (idx >= 0) {
      current.vehicles[idx] = {
        ...current.vehicles[idx],
        ...item,
        name: item.name || current.vehicles[idx].name,
        code: item.code || current.vehicles[idx].code,
        category: item.category || current.vehicles[idx].category,
        imageUrl: item.imageUrl || current.vehicles[idx].imageUrl,
      };
    } else {
      current.vehicles.push(item);
    }
  }

  current.updatedAt = Date.now();
  saveTenantData(tenantId, current);
  broadcastTenantUpdate(tenantId, { type: 'state_updated', tenantId, data: current });
  res.json({ success: true, vehicles: current.vehicles, serverTime: Date.now() });
});

// Operações de Corrida na Nuvem
app.post('/api/cloud/tenants/:tenantId/rental', (req, res) => {
  const { tenantId } = req.params;
  const { action, rental, rentalId } = req.body;
  const current = loadTenantData(tenantId);
  current.rentals = current.rentals || [];
  current.deletedRentalIds = Array.isArray(current.deletedRentalIds) ? current.deletedRentalIds : [];

  if (action === 'delete') {
    if (rentalId) {
      if (!current.deletedRentalIds.includes(rentalId)) {
        current.deletedRentalIds.push(rentalId);
      }
      current.rentals = current.rentals.filter((r: any) => r.id !== rentalId);
    }
  } else if (action === 'clearHistory') {
    // Remove apenas corridas concluídas, preserva ativas e pausadas
    current.rentals = current.rentals.filter((r: any) => r.status === 'ativa' || r.status === 'pausada');
  } else if (action === 'save' && rental) {
    if (rental.id && current.deletedRentalIds.includes(rental.id)) {
      current.deletedRentalIds = current.deletedRentalIds.filter((id: string) => id !== rental.id);
    }
    const idx = current.rentals.findIndex((r: any) => r.id === rental.id);
    const rawAmt = rental.amount !== undefined && rental.amount !== null ? Number(rental.amount) : 0;
    const existingAmt = idx >= 0 ? Number(current.rentals[idx]?.amount || 0) : 0;
    const finalAmt = rawAmt > 0 ? rawAmt : (existingAmt > 0 ? existingAmt : rawAmt);
    const item = { ...rental, tenantId, amount: finalAmt };
    if (item.vehicleImageUrl && (item.vehicleImageUrl.startsWith('data:') || item.vehicleImageUrl.length > 300)) {
      delete item.vehicleImageUrl;
    }
    if (idx >= 0) {
      current.rentals[idx] = { ...current.rentals[idx], ...item };
    } else {
      current.rentals.unshift(item);
    }
  }

  current.updatedAt = Date.now();
  reconcileTenantVehicles(current);
  saveTenantData(tenantId, current);
  broadcastTenantUpdate(tenantId, {
    type: action === 'delete' ? 'rental_deleted' : 'state_updated',
    deletedRentalId: action === 'delete' ? rentalId : undefined,
    tenantId,
    data: current
  });
  res.json({ success: true, rentals: current.rentals, serverTime: Date.now() });
});

// Operações de Fila na Nuvem
app.post('/api/cloud/tenants/:tenantId/queue', (req, res) => {
  const { tenantId } = req.params;
  const { action, queueItem, queueId } = req.body;
  const current = loadTenantData(tenantId);
  current.queue = current.queue || [];

  if (action === 'remove') {
    current.queue = current.queue.filter((q: any) => q.id !== queueId);
  } else if (action === 'clear') {
    current.queue = [];
  } else if (action === 'add' && queueItem) {
    current.queue.push({ ...queueItem, tenantId });
  }

  current.updatedAt = Date.now();
  saveTenantData(tenantId, current);
  broadcastTenantUpdate(tenantId, { type: 'state_updated', tenantId, data: current });
  res.json({ success: true, queue: current.queue, serverTime: Date.now() });
});

// Operações de Configuração / Tabela de Preços na Nuvem
app.post('/api/cloud/tenants/:tenantId/pricing', (req, res) => {
  const { tenantId } = req.params;
  const { pricing, replace } = req.body || {};
  const current = loadTenantData(tenantId);
  const normalizedPricing: Record<number, number> = {};
  if (pricing && typeof pricing === 'object') {
    for (const [k, v] of Object.entries(pricing)) {
      const mins = Math.round(Number(k));
      const val = Number(v);
      if (Number.isFinite(mins) && mins > 0 && Number.isFinite(val) && val > 0) {
        normalizedPricing[mins] = val;
      }
    }
  }
  if (Object.keys(normalizedPricing).length > 0) {
    current.pricing = replace ? normalizedPricing : { ...current.pricing, ...normalizedPricing };
  }
  current.updatedAt = Date.now();
  saveTenantData(tenantId, current);
  broadcastTenantUpdate(tenantId, { type: 'state_updated', tenantId, data: current });
  res.json({ success: true, pricing: current.pricing, serverTime: Date.now() });
});

// Operações de Usuários / Operadores no Tenant (Exclusão e Atualização)
app.post('/api/cloud/tenants/:tenantId/user', (req, res) => {
  const { tenantId } = req.params;
  const { action, user, userId, email } = req.body;
  if (!tenantId) return res.status(400).json({ error: 'tenantId obrigatório' });

  const current = loadTenantData(tenantId);
  current.users = current.users || [];
  const cleanEmail = (email || user?.email || '').toLowerCase().trim();
  const cleanId = userId || user?.id;

  if (action === 'delete') {
    current.users = current.users.filter((u: any) => {
      const uEmail = (u.email || '').toLowerCase().trim();
      const uId = u.id || '';
      if (cleanId && uId === cleanId) return false;
      if (cleanEmail && uEmail === cleanEmail) return false;
      return true;
    });

    const usersIdx = loadUsersIndex();
    if (cleanEmail && usersIdx[cleanEmail]) delete usersIdx[cleanEmail];
    if (cleanId && usersIdx[cleanId]) delete usersIdx[cleanId];
    saveUsersIndex(usersIdx);
  } else if (action === 'save' && user) {
    const idx = current.users.findIndex((u: any) => {
      const uEmail = (u.email || '').toLowerCase().trim();
      const uId = u.id || '';
      return (cleanId && uId === cleanId) || (cleanEmail && uEmail === cleanEmail);
    });
    const item = { ...user, tenantId };
    if (idx >= 0) {
      current.users[idx] = { ...current.users[idx], ...item };
    } else {
      current.users.push(item);
    }

    const usersIdx = loadUsersIndex();
    if (cleanEmail) usersIdx[cleanEmail] = item;
    if (cleanId) usersIdx[cleanId] = item;
    saveUsersIndex(usersIdx);
  }

  current.updatedAt = Date.now();
  saveTenantData(tenantId, current);
  res.json({ success: true, users: current.users });
});

app.post('/api/cloud/tenants/:tenantId/user/delete', (req, res) => {
  const { tenantId } = req.params;
  const { userId, email } = req.body;
  if (!tenantId) return res.status(400).json({ error: 'tenantId obrigatório' });

  const current = loadTenantData(tenantId);
  current.users = current.users || [];
  const cleanEmail = (email || '').toLowerCase().trim();
  const cleanId = userId || '';

  current.users = current.users.filter((u: any) => {
    const uEmail = (u.email || '').toLowerCase().trim();
    const uId = u.id || '';
    if (cleanId && uId === cleanId) return false;
    if (cleanEmail && uEmail === cleanEmail) return false;
    return true;
  });

  const usersIdx = loadUsersIndex();
  if (cleanEmail && usersIdx[cleanEmail]) delete usersIdx[cleanEmail];
  if (cleanId && usersIdx[cleanId]) delete usersIdx[cleanId];
  saveUsersIndex(usersIdx);

  current.updatedAt = Date.now();
  saveTenantData(tenantId, current);
  res.json({ success: true, users: current.users });
});

// Cadastro e Resolução de Usuários / Operadores na Nuvem
app.get('/api/cloud/users/by-email/:email', (req, res) => {
  const rawEmail = (req.params.email || '').toLowerCase().trim();

  // Bloqueio explícito da conta desativada
  if (rawEmail === 'adm.cledson@gmail.com') {
    return res.status(403).json({
      success: false,
      message: 'A conta adm.cledson@gmail.com foi desativada e não está mais em uso. Utilize a conta oficial adm_cledison@outlook.com.',
    });
  }

  const cleanEmail = rawEmail;

  if (
    cleanEmail === 'admcledison@gmail.com' ||
    cleanEmail === 'adm.cledson@gmail.com' ||
    cleanEmail === 'adm_cledison@gmail.com'
  ) {
    return res.status(404).json({ success: false, message: 'Esta conta Gmail foi desativada e excluída.' });
  }

  if (cleanEmail === 'adm_cledison@outlook.com') {
    const adminUser = {
      id: 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2',
      name: 'Admcledison',
      email: 'adm_cledison@outlook.com',
      role: 'admin',
      tenantId: 'tenant_adm_cledison_outlook_com',
      adminEmail: 'adm_cledison@outlook.com',
      adminName: 'Admcledison',
      createdAt: 1791926468433,
      savedPassword: '123456',
    };
    return res.json({ success: true, user: adminUser });
  }

  if (
    cleanEmail === 'michel.lima20000@gmail.com' ||
    cleanEmail === 'michellimasilva979@gmail.com' ||
    cleanEmail === 'michelsilvallima123@gmail.com'
  ) {
    const michelUser = {
      id: '8vMouomTIqbZegeXq9DkT8bPPha2',
      name: 'Michel Lima',
      email: cleanEmail,
      role: 'admin',
      tenantId: 'tenant_drift_01',
      adminEmail: cleanEmail,
      adminName: 'Michel Lima',
      createdAt: 1791813452613,
      savedPassword: '123456',
    };
    return res.json({ success: true, user: michelUser });
  }

  if (cleanEmail === 'carollimap1993@gmail.com') {
    const carolUser = {
      id: 'JBLyrtB5y3cSN8Xll1vypnxAGK02',
      name: 'carollimap1993',
      email: 'carollimap1993@gmail.com',
      role: 'operador',
      tenantId: 'tenant_adm_cledison_outlook_com',
      adminEmail: 'adm_cledison@outlook.com',
      adminName: 'Admcledison',
      createdAt: 1792066542795,
      savedPassword: '123456',
    };
    return res.json({ success: true, user: carolUser });
  }

  const usersIdx = loadUsersIndex();
  const user = usersIdx[cleanEmail] || usersIdx[rawEmail];
  if (user) {
    return res.json({ success: true, user });
  }

  // Busca em todos os tenants
  const files = fs.readdirSync(TENANTS_DIR);
  for (const file of files) {
    if (file.endsWith('.json')) {
      try {
        const tenantData = JSON.parse(fs.readFileSync(path.join(TENANTS_DIR, file), 'utf-8'));
        const found = (tenantData.users || []).find(
          (u: any) => (u.email || '').toLowerCase().trim() === cleanEmail
        );
        if (found) {
          usersIdx[cleanEmail] = found;
          saveUsersIndex(usersIdx);
          return res.json({ success: true, user: found });
        }
      } catch {}
    }
  }

  if (cleanEmail === 'carollimap1993@gmail.com') {
    const op = {
      id: 'JBLyrtB5y3cSN8Xll1vypnxAGK02',
      name: 'carollimap1993',
      email: 'carollimap1993@gmail.com',
      role: 'operador',
      tenantId: 'tenant_adm_cledison_outlook_com',
      adminEmail: 'adm_cledison@outlook.com',
      adminName: 'Admcledison',
      createdAt: 1792066542795,
      savedPassword: '123456'
    };
    usersIdx[cleanEmail] = op;
    saveUsersIndex(usersIdx);
    return res.json({ success: true, user: op });
  }

  res.json({ success: false, message: 'Usuário não localizado' });
});

app.post('/api/cloud/users/register', (req, res) => {
  const { user } = req.body;
  if (!user || !user.email) return res.status(400).json({ error: 'Usuário inválido' });

  const cleanEmail = user.email.toLowerCase().trim();
  const tenantId = user.tenantId || user.id;

  // Atualiza no índice global
  const usersIdx = loadUsersIndex();
  usersIdx[cleanEmail] = { ...user, tenantId };
  if (user.id) usersIdx[user.id] = { ...user, tenantId };
  saveUsersIndex(usersIdx);

  // Atualiza no tenant correspondente
  const tenantData = loadTenantData(tenantId);
  tenantData.users = tenantData.users || [];
  const idx = tenantData.users.findIndex((u: any) => (u.email || '').toLowerCase() === cleanEmail);
  if (idx >= 0) {
    tenantData.users[idx] = { ...tenantData.users[idx], ...user, tenantId };
  } else {
    tenantData.users.push({ ...user, tenantId });
  }
  saveTenantData(tenantId, tenantData);

  res.json({ success: true, user: usersIdx[cleanEmail] });
});

// Alias para compatibilidade
app.post('/api/cloud-sync/user', (req, res) => {
  const user = req.body.user || req.body;
  if (!user || !user.email) return res.status(400).json({ error: 'Usuário inválido' });

  const cleanEmail = user.email.toLowerCase().trim();
  const tenantId = user.tenantId || user.id;

  const usersIdx = loadUsersIndex();
  usersIdx[cleanEmail] = { ...user, tenantId };
  if (user.id) usersIdx[user.id] = { ...user, tenantId };
  saveUsersIndex(usersIdx);

  const tenantData = loadTenantData(tenantId);
  tenantData.users = tenantData.users || [];
  const idx = tenantData.users.findIndex((u: any) => (u.email || '').toLowerCase() === cleanEmail);
  if (idx >= 0) {
    tenantData.users[idx] = { ...tenantData.users[idx], ...user, tenantId };
  } else {
    tenantData.users.push({ ...user, tenantId });
  }
  saveTenantData(tenantId, tenantData);

  res.json({ success: true, user: usersIdx[cleanEmail] });
});

// ============================================================================
// SERVIDOR WEB / VITE DEV MIDDLEWARE
// ============================================================================

async function startServer() {
  const isDev = process.env.NODE_ENV !== 'production';

  if (isDev) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 Drift Park Server rodando na porta ${PORT} (dev: ${isDev})`);
  });
}

startServer();
