import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const portArgIdx = process.argv.indexOf('--port');
const portFromArg = portArgIdx !== -1 ? Number(process.argv[portArgIdx + 1]) : NaN;
const PORT = (Number.isFinite(portFromArg) && portFromArg > 0 ? portFromArg : Number(process.env.PORT)) || 3000;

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
    norm.includes('cledisonoutlook') ||
    norm.includes('cledsonoutlook') ||
    norm.includes('1791633952871') ||
    norm === 'x9ltaz0ramtyopmzehvoytdavx2' ||
    norm === 'x9ltaz0ramtyopmzelhvoytdavx2' ||
    norm === 'usradmcledison' ||
    norm === 'tenantadmcledisongmailcom' ||
    norm === 'tenantadmcledisonoutlookcom'
  ) {
    return 'tenant_adm_cledison_outlook_com';
  }
  if (
    norm === 'tenantdrift01' ||
    norm === 'drift01' ||
    norm.includes('michellima') ||
    norm.includes('michelsilvallima') ||
    norm === '8vmouomtiqbzegeq9dkt8bppha2'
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
// CONTROLE MASTER (MICHEL LIMA) - ASSINATURAS, PIX & AVISOS (30d / 5d)
// ============================================================================
const SUPER_ADMIN_EMAIL = 'michel.lima20000@gmail.com';
const SUPER_ADMIN_EMAILS = new Set([
  'michel.lima20000@gmail.com',
  'michel.lima2000@gmail.com',
]);
const LEGACY_ALIAS_EMAILS = new Set([
  'admcledison@gmail.com',
  'adm.cledson@gmail.com',
  'adm_cledison@gmail.com',
  'michellimasilva979@gmail.com',
  'michelsilvallima123@gmail.com',
  'michel.lima2000@gmail.com',
]);
const MASTER_CONFIG_FILE = path.join(DATA_DIR, 'master_config.json');
const DELETED_ACCOUNTS_FILE = path.join(DATA_DIR, 'deleted_accounts.json');

function isSuperAdminEmail(email?: string): boolean {
  return Boolean(email && SUPER_ADMIN_EMAILS.has(email.toLowerCase().trim()));
}

function isLegacyAliasEmail(email?: string): boolean {
  return Boolean(email && LEGACY_ALIAS_EMAILS.has(email.toLowerCase().trim()));
}

function isDeactivatedAccount(email?: string): boolean {
  if (!email) return false;
  return email.toLowerCase().trim() === 'adm.cledson@gmail.com';
}

function isMockEmail(email?: string): boolean {
  if (!email) return false;
  const lower = email.toLowerCase().trim();
  return (
    lower === 'test-internal-dummy@speedarena.test' ||
    lower === 'fake-sample-bot@driftpark.test' ||
    lower === 'operador.pista@driftpark.com' ||
    isDeactivatedAccount(lower)
  );
}

interface DeletedAccountsStore {
  tenantIds: string[];
  emails: string[];
}

let deletedAccountsCache: DeletedAccountsStore | null = null;

function loadDeletedAccounts(): DeletedAccountsStore {
  if (deletedAccountsCache) return deletedAccountsCache;
  if (fs.existsSync(DELETED_ACCOUNTS_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(DELETED_ACCOUNTS_FILE, 'utf-8'));
      deletedAccountsCache = {
        tenantIds: Array.isArray(parsed?.tenantIds) ? parsed.tenantIds : [],
        emails: Array.isArray(parsed?.emails) ? parsed.emails : [],
      };
      return deletedAccountsCache;
    } catch {}
  }
  deletedAccountsCache = { tenantIds: [], emails: [] };
  return deletedAccountsCache;
}

function saveDeletedAccounts(store: DeletedAccountsStore) {
  deletedAccountsCache = {
    tenantIds: Array.from(new Set(store.tenantIds.filter(Boolean))),
    emails: Array.from(new Set(store.emails.map((e) => e.toLowerCase().trim()).filter(Boolean))),
  };
  try {
    fs.writeFileSync(DELETED_ACCOUNTS_FILE, JSON.stringify(deletedAccountsCache, null, 2), 'utf-8');
  } catch (err) {
    console.error('Erro ao salvar contas excluídas:', err);
  }
}

function recordDeletedAccount(tenantIds: string[], emails: string[]) {
  const store = loadDeletedAccounts();
  for (const id of tenantIds) {
    if (id && id !== 'tenant_drift_01') {
      store.tenantIds.push(id);
    }
  }
  for (const em of emails) {
    const clean = (em || '').toLowerCase().trim();
    if (clean && !isSuperAdminEmail(clean)) {
      store.emails.push(clean);
    }
  }
  saveDeletedAccounts(store);
}

function clearDeletedAccount(tenantId?: string, email?: string) {
  const store = loadDeletedAccounts();
  const cleanEmail = (email || '').toLowerCase().trim();
  const nextIds = store.tenantIds.filter((id) => id !== tenantId && normalizeTenantId(id) !== normalizeTenantId(tenantId || ''));
  const nextEmails = store.emails.filter((e) => e !== cleanEmail);
  if (nextIds.length !== store.tenantIds.length || nextEmails.length !== store.emails.length) {
    saveDeletedAccounts({ tenantIds: nextIds, emails: nextEmails });
  }
}

function isDeletedAccountRecord(tenantId?: string, email?: string): boolean {
  const store = loadDeletedAccounts();
  if (tenantId && tenantId !== 'tenant_drift_01') {
    if (store.tenantIds.includes(tenantId)) return true;
    const norm = normalizeTenantId(tenantId);
    if (norm !== 'tenant_drift_01' && norm !== 'tenant_adm_cledison_outlook_com' && store.tenantIds.includes(norm)) {
      return true;
    }
  }
  const cleanEmail = (email || '').toLowerCase().trim();
  if (cleanEmail && !isSuperAdminEmail(cleanEmail) && store.emails.includes(cleanEmail)) {
    return true;
  }
  return false;
}

function addMonthsToTimestamp(baseTs: number, months: number): number {
  const d = new Date(baseTs);
  d.setMonth(d.getMonth() + months);
  return d.getTime();
}

function computeDaysRemaining(planExpiresAt?: number): number | null {
  if (!planExpiresAt || !Number.isFinite(Number(planExpiresAt))) return null;
  return Math.ceil((Number(planExpiresAt) - Date.now()) / (24 * 60 * 60 * 1000));
}

function computeSubscriptionStatus(data: any): 'ativa' | 'vencendo' | 'expirada' | 'bloqueada' | 'pendente' {
  if (data?.isSuspended || data?.active === false) return 'bloqueada';
  const days = computeDaysRemaining(data?.planExpiresAt);
  if (days === null) return 'pendente';
  if (days <= 0) return 'expirada';
  if (days <= 5) return 'vencendo';
  return 'ativa';
}

function loadMasterConfig() {
  const defaults = {
    pixKey: '',
    pixReceiverName: 'Michel Lima',
    defaultMonthlyPrice: 99.9,
    customReminderNote: '',
    updatedAt: Date.now(),
  };
  if (fs.existsSync(MASTER_CONFIG_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(MASTER_CONFIG_FILE, 'utf-8'));
      return { ...defaults, ...parsed };
    } catch {}
  }
  return defaults;
}

function saveMasterConfig(cfg: any) {
  const current = loadMasterConfig();
  const next = {
    ...current,
    ...cfg,
    updatedAt: Date.now(),
  };
  try {
    fs.writeFileSync(MASTER_CONFIG_FILE, JSON.stringify(next, null, 2), 'utf-8');
  } catch (err) {
    console.error('Erro ao salvar config master:', err);
  }
  return next;
}

function evaluateTenantBillingNotices(tenantData: any): { changed: boolean; created: number } {
  if (!tenantData) return { changed: false, created: 0 };
  const ownerEmail = (
    tenantData.ownerEmail ||
    (Array.isArray(tenantData.users) ? tenantData.users.find((u: any) => u?.role === 'admin')?.email : '') ||
    ''
  )
    .toLowerCase()
    .trim();

  if (isSuperAdminEmail(ownerEmail) || tenantData.id === 'tenant_drift_01') {
    return { changed: false, created: 0 };
  }

  let changed = false;
  let created = 0;

  const currentDaysRemaining = computeDaysRemaining(tenantData.planExpiresAt);

  // Remove qualquer notificação antiga de 30d/18d ou avisos de vencimento vencidos quando faltam > 5 dias
  if (Array.isArray(tenantData.notifications)) {
    const cleanNotifs = tenantData.notifications.filter((n: any) => {
      if (!n) return false;
      const idStr = String(n.id || '');
      if (n.type === 'warning_30d' || idStr.includes('_30d_')) return false;
      const isAutoExpiry =
        n.type === 'warning_5d' || n.type === 'expired' || n.createdBy === 'sistema';
      if (isAutoExpiry) {
        const dr = n.daysRemaining;
        if (dr !== undefined && dr !== null && Number.isFinite(Number(dr)) && Number(dr) > 5) {
          return false;
        }
        if (currentDaysRemaining !== null && currentDaysRemaining > 5) {
          return false;
        }
      }
      return true;
    });
    if (cleanNotifs.length !== tenantData.notifications.length) {
      tenantData.notifications = cleanNotifs;
      changed = true;
    }
  }

  const nextStatus = computeSubscriptionStatus(tenantData);
  if (tenantData.subscriptionStatus !== nextStatus) {
    tenantData.subscriptionStatus = nextStatus;
    changed = true;
  }

  if (!tenantData.planExpiresAt) {
    return { changed, created: 0 };
  }

  const expiresAt = Number(tenantData.planExpiresAt);
  const daysRemaining = computeDaysRemaining(expiresAt);

  if (daysRemaining === null || daysRemaining > 5) {
    return { changed, created };
  }

  tenantData.notifications = Array.isArray(tenantData.notifications) ? tenantData.notifications : [];
  const masterCfg = loadMasterConfig();
  const pixHint = masterCfg.pixKey
    ? ` Chave Pix: ${masterCfg.pixKey} (${masterCfg.pixReceiverName || 'Michel Lima'}).`
    : ' Realize o pagamento via Pix e envie ao administrador para ativar.';
  const dateStr = new Date(expiresAt).toLocaleDateString('pt-BR');

  const pushDeterministic = (
    suffix: string,
    type: 'warning_5d' | 'expired',
    title: string,
    message: string
  ) => {
    const id = `notif_${tenantData.id}_${suffix}_${expiresAt}`;
    if (!tenantData.notifications.some((n: any) => n.id === id)) {
      tenantData.notifications.unshift({
        id,
        tenantId: tenantData.id,
        recipientEmail: ownerEmail || undefined,
        title,
        message,
        type,
        daysRemaining,
        expiresAt,
        read: false,
        createdAt: Date.now(),
        createdBy: 'sistema',
      });
      changed = true;
      created += 1;
    }
  };

  if (daysRemaining <= 0) {
    pushDeterministic(
      'expired',
      'expired',
      'Assinatura Vencida — Renovação Necessária',
      `Sua assinatura do Drift Park venceu em ${dateStr}.${pixHint} Faça o pagamento via Pix para ativar por +1 mês.`
    );
  } else {
    pushDeterministic(
      '5d',
      'warning_5d',
      `URGENTE: Faltam ${daysRemaining} dia${daysRemaining === 1 ? '' : 's'} para vencer!`,
      `Sua conta do Drift Park vence em ${dateStr} (faltam apenas ${daysRemaining} dia${daysRemaining === 1 ? '' : 's'}). Lembre-se de fazer o pagamento via Pix para ativar mais 1 mês.${pixHint}`
    );
  }

  return { changed, created };
}

function buildAccountSummary(tenantData: any) {
  const users = (Array.isArray(tenantData.users) ? tenantData.users : []).filter((u: any) => {
    const em = (u?.email || '').toLowerCase().trim();
    return Boolean(em && !isMockEmail(em) && !isDeactivatedAccount(em) && !isLegacyAliasEmail(em));
  });
  const adminUser = users.find((u: any) => u?.role === 'admin') || users[0];
  const operatorsMap = new Map<string, any>();
  users.forEach((u: any) => {
    const em = (u?.email || '').toLowerCase().trim();
    if (u?.role === 'operador' && em && !operatorsMap.has(em)) {
      operatorsMap.set(em, { ...u, email: em, tenantId: tenantData.id });
    }
  });
  const operators = Array.from(operatorsMap.values());
  const vehicles = Array.isArray(tenantData.vehicles) ? tenantData.vehicles : [];
  const rentals = Array.isArray(tenantData.rentals) ? tenantData.rentals : [];
  const activeRentalsCount = rentals.filter((r: any) => r?.status === 'ativa' || r?.status === 'pausada').length;
  const lastRentalTs = rentals.reduce((max: number, r: any) => Math.max(max, Number(r?.createdAt || r?.startTime || 0)), 0);

  let ownerEmail = (tenantData.ownerEmail || adminUser?.email || '').toLowerCase().trim();
  if (isLegacyAliasEmail(ownerEmail)) {
    if (tenantData.id === 'tenant_drift_01') ownerEmail = SUPER_ADMIN_EMAIL;
    else if (tenantData.id === 'tenant_adm_cledison_outlook_com') ownerEmail = 'adm_cledison@outlook.com';
  }
  const ownerName = tenantData.ownerName || adminUser?.name || 'Administrador';
  const daysRemaining = isSuperAdminEmail(ownerEmail) ? null : computeDaysRemaining(tenantData.planExpiresAt);

  const uniqueUsersMap = new Map<string, any>();
  users.forEach((u: any) => {
    const em = (u?.email || '').toLowerCase().trim();
    if (!em || isMockEmail(em) || isDeactivatedAccount(em) || isLegacyAliasEmail(em)) return;
    if (!uniqueUsersMap.has(em)) {
      uniqueUsersMap.set(em, { ...u, email: em, tenantId: tenantData.id });
    }
  });
  if (ownerEmail && !uniqueUsersMap.has(ownerEmail) && !isMockEmail(ownerEmail) && !isDeactivatedAccount(ownerEmail) && !isLegacyAliasEmail(ownerEmail)) {
    uniqueUsersMap.set(ownerEmail, {
      id: `usr_${tenantData.id}`,
      email: ownerEmail,
      name: ownerName,
      role: 'admin',
      tenantId: tenantData.id,
      createdAt: tenantData.updatedAt || Date.now(),
    });
  }

  return {
    tenantId: tenantData.id,
    parkName: tenantData.name || 'Drift Park',
    city: tenantData.city || 'Pista Principal',
    ownerName,
    ownerEmail,
    active: tenantData.active !== false && !tenantData.isSuspended,
    isSuspended: Boolean(tenantData.isSuspended || tenantData.active === false),
    subscriptionStatus: isSuperAdminEmail(ownerEmail) ? 'ativa' : computeSubscriptionStatus(tenantData),
    planExpiresAt: isSuperAdminEmail(ownerEmail) ? undefined : tenantData.planExpiresAt,
    daysRemaining,
    lastPaymentAt: tenantData.lastPaymentAt,
    lastPaymentAmount: tenantData.lastPaymentAmount,
    lastPaymentMethod: tenantData.lastPaymentMethod,
    lastValidatedBy: tenantData.lastValidatedBy,
    monthlyPrice: tenantData.monthlyPrice,
    vehiclesCount: vehicles.length,
    operatorsCount: operators.length,
    rentalsCount: rentals.length,
    activeRentalsCount,
    lastActivityAt: Math.max(Number(tenantData.updatedAt || 0), lastRentalTs) || undefined,
    operators,
    users: Array.from(uniqueUsersMap.values()),
    notifications: Array.isArray(tenantData.notifications) ? tenantData.notifications : [],
  };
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
  const { changed } = evaluateTenantBillingNotices(data);
  if (changed) {
    saveTenantData(tenantId, data);
  }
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
    cleanEmail === 'michel.lima2000@gmail.com' ||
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
  const tenantId = normalizeTenantId(user.tenantId || user.id);

  // Atualiza no índice global
  const usersIdx = loadUsersIndex();
  usersIdx[cleanEmail] = { ...user, tenantId };
  if (user.id) usersIdx[user.id] = { ...user, tenantId };
  saveUsersIndex(usersIdx);

  clearDeletedAccount(tenantId, cleanEmail);

  // Atualiza no tenant correspondente
  const tenantData = loadTenantData(tenantId);
  tenantData.id = tenantId;
  tenantData.users = tenantData.users || [];
  const idx = tenantData.users.findIndex((u: any) => (u.email || '').toLowerCase() === cleanEmail);
  if (idx >= 0) {
    tenantData.users[idx] = { ...tenantData.users[idx], ...user, tenantId };
  } else {
    tenantData.users.push({ ...user, tenantId });
  }
  if (user.role === 'admin') {
    if (!tenantData.ownerEmail || isSuperAdminEmail(cleanEmail)) tenantData.ownerEmail = cleanEmail;
    if (!tenantData.ownerName || isSuperAdminEmail(cleanEmail)) tenantData.ownerName = user.name || tenantData.ownerName;
    if (!isSuperAdminEmail(cleanEmail) && !tenantData.planExpiresAt && !tenantData.subscriptionStatus) {
      tenantData.subscriptionStatus = 'pendente';
    }
  }
  evaluateTenantBillingNotices(tenantData);
  saveTenantData(tenantId, tenantData);

  res.json({ success: true, user: usersIdx[cleanEmail] });
});

// Alias para compatibilidade
app.post('/api/cloud-sync/user', (req, res) => {
  const user = req.body.user || req.body;
  if (!user || !user.email) return res.status(400).json({ error: 'Usuário inválido' });

  const cleanEmail = user.email.toLowerCase().trim();
  const tenantId = normalizeTenantId(user.tenantId || user.id);

  const usersIdx = loadUsersIndex();
  usersIdx[cleanEmail] = { ...user, tenantId };
  if (user.id) usersIdx[user.id] = { ...user, tenantId };
  saveUsersIndex(usersIdx);

  clearDeletedAccount(tenantId, cleanEmail);

  const tenantData = loadTenantData(tenantId);
  tenantData.id = tenantId;
  tenantData.users = tenantData.users || [];
  const idx = tenantData.users.findIndex((u: any) => (u.email || '').toLowerCase() === cleanEmail);
  if (idx >= 0) {
    tenantData.users[idx] = { ...tenantData.users[idx], ...user, tenantId };
  } else {
    tenantData.users.push({ ...user, tenantId });
  }
  if (user.role === 'admin') {
    if (!tenantData.ownerEmail || isSuperAdminEmail(cleanEmail)) tenantData.ownerEmail = cleanEmail;
    if (!tenantData.ownerName || isSuperAdminEmail(cleanEmail)) tenantData.ownerName = user.name || tenantData.ownerName;
    if (!isSuperAdminEmail(cleanEmail) && !tenantData.planExpiresAt && !tenantData.subscriptionStatus) {
      tenantData.subscriptionStatus = 'pendente';
    }
  }
  evaluateTenantBillingNotices(tenantData);
  saveTenantData(tenantId, tenantData);

  res.json({ success: true, user: usersIdx[cleanEmail] });
});

// ============================================================================
// ROTAS EXCLUSIVAS DO ADMINISTRADOR SUPREMO & AVISOS DE VENCIMENTO
// ============================================================================

app.get('/api/cloud/master/config', (_req, res) => {
  res.json({ success: true, config: loadMasterConfig() });
});

app.post('/api/cloud/master/config', (req, res) => {
  const { pixKey, pixReceiverName, defaultMonthlyPrice, customReminderNote, adminEmail } = req.body || {};
  if (!isSuperAdminEmail(adminEmail)) {
    return res.status(403).json({ error: 'Acesso restrito ao Administrador Supremo.' });
  }
  const next = saveMasterConfig({
    ...(pixKey !== undefined ? { pixKey: String(pixKey).trim() } : {}),
    ...(pixReceiverName !== undefined ? { pixReceiverName: String(pixReceiverName).trim() || 'Michel Lima' } : {}),
    ...(defaultMonthlyPrice !== undefined ? { defaultMonthlyPrice: Number(defaultMonthlyPrice) || 99.9 } : {}),
    ...(customReminderNote !== undefined ? { customReminderNote: String(customReminderNote).trim() } : {}),
  });
  res.json({ success: true, config: next });
});

app.get('/api/cloud/master/accounts', (_req, res) => {
  const accountsMap = new Map<string, any>();

  // Garante que a conta do Cledson esteja sempre presente no painel master
  clearDeletedAccount('tenant_adm_cledison_outlook_com', 'adm_cledison@outlook.com');
  const cledsonId = 'tenant_adm_cledison_outlook_com';
  if (!accountsMap.has(cledsonId)) {
    const cledsonData = loadTenantData(cledsonId);
    cledsonData.id = cledsonId;
    if (!cledsonData.ownerEmail) cledsonData.ownerEmail = 'adm_cledison@outlook.com';
    if (!cledsonData.ownerName) cledsonData.ownerName = 'Admcledison';
    evaluateTenantBillingNotices(cledsonData);
    accountsMap.set(cledsonId, buildAccountSummary(cledsonData));
  }

  if (fs.existsSync(TENANTS_DIR)) {
    const files = fs.readdirSync(TENANTS_DIR);
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const rawId = file.replace(/\.json$/, '');
      const tData = loadTenantData(rawId);
      const tId = normalizeTenantId(tData.id || rawId);
      if (isDeletedAccountRecord(tId, tData.ownerEmail) || isDeactivatedAccount(tData.ownerEmail)) {
        continue;
      }
      tData.id = tId;
      const { changed } = evaluateTenantBillingNotices(tData);
      if (changed) saveTenantData(tId, tData);
      const summary = buildAccountSummary(tData);
      if (!accountsMap.has(tId)) {
        accountsMap.set(tId, summary);
      }
    }
  }

  const usersIdx = loadUsersIndex();
  Object.values(usersIdx).forEach((u: any) => {
    if (!u || !u.email) return;
    const em = String(u.email).toLowerCase().trim();
    if (isMockEmail(em) || isDeactivatedAccount(em) || isLegacyAliasEmail(em)) return;
    const tId = normalizeTenantId(u.tenantId || `tenant_${em.replace(/[^a-zA-Z0-9]/g, '_')}`);
    if (isDeletedAccountRecord(tId, em)) return;

    // Nunca cria arquivos .json de tenant em disco durante GET para usuários órfãos
    if (!accountsMap.has(tId)) {
      if (u.role !== 'admin') return;
      accountsMap.set(tId, {
        tenantId: tId,
        parkName: 'Drift Park',
        city: 'Pista Principal',
        ownerName: u.name || 'Administrador',
        ownerEmail: em,
        active: true,
        isSuspended: false,
        subscriptionStatus: isSuperAdminEmail(em) ? 'ativa' : 'pendente',
        planExpiresAt: undefined,
        daysRemaining: null,
        vehiclesCount: 0,
        operatorsCount: 0,
        rentalsCount: 0,
        activeRentalsCount: 0,
        lastActivityAt: u.createdAt || undefined,
        operators: [],
        users: [{ ...u, email: em, tenantId: tId }],
        notifications: [],
      });
    }
    const summary = accountsMap.get(tId);
    if (summary) {
      summary.users = Array.isArray(summary.users) ? summary.users : [];
      if (!summary.users.some((existing: any) => (existing.email || '').toLowerCase() === em)) {
        summary.users.push({ ...u, email: em, tenantId: tId });
      }
      if (u.role !== 'admin' && !summary.operators.some((op: any) => (op.email || '').toLowerCase() === em)) {
        summary.operators.push({ ...u, email: em, tenantId: tId });
        summary.operatorsCount = summary.operators.length;
      }
    }
  });

  // Deduplica contas que possuam o mesmo ownerEmail normalizado
  const byEmail = new Map<string, any>();
  const finalAccounts: any[] = [];
  for (const acc of accountsMap.values()) {
    const ownerEm = (acc.ownerEmail || '').toLowerCase().trim();
    if (!ownerEm) {
      finalAccounts.push(acc);
      continue;
    }
    const existing = byEmail.get(ownerEm);
    if (!existing) {
      byEmail.set(ownerEm, acc);
      finalAccounts.push(acc);
    } else {
      // Prefere tenant canônico ou com mais dados
      const accScore = (acc.tenantId === 'tenant_drift_01' || acc.tenantId === 'tenant_adm_cledison_outlook_com' ? 1000 : 0) + (acc.vehiclesCount || 0) + (acc.rentalsCount || 0);
      const exScore = (existing.tenantId === 'tenant_drift_01' || existing.tenantId === 'tenant_adm_cledison_outlook_com' ? 1000 : 0) + (existing.vehiclesCount || 0) + (existing.rentalsCount || 0);
      if (accScore > exScore) {
        const idx = finalAccounts.indexOf(existing);
        if (idx >= 0) finalAccounts[idx] = acc;
        byEmail.set(ownerEm, acc);
      }
    }
  }

  const accounts = finalAccounts.sort((a, b) => {
    const aMaster = isSuperAdminEmail(a.ownerEmail);
    const bMaster = isSuperAdminEmail(b.ownerEmail);
    if (aMaster && !bMaster) return 1;
    if (!aMaster && bMaster) return -1;
    return (b.lastActivityAt || 0) - (a.lastActivityAt || 0);
  });

  res.json({ success: true, accounts, config: loadMasterConfig() });
});

app.post('/api/cloud/master/accounts/:tenantId/validate', (req, res) => {
  const { tenantId } = req.params;
  const {
    monthsToAdd,
    paymentDate,
    customExpiresAt,
    amount,
    suspend,
    notes,
    adminEmail,
    ownerEmail,
    ownerName,
    parkName,
  } = req.body || {};

  if (!tenantId) return res.status(400).json({ error: 'tenantId obrigatório' });
  if (!isSuperAdminEmail(adminEmail)) {
    return res.status(403).json({ error: 'Apenas o Administrador Supremo pode validar ou alterar contas.' });
  }

  const safeValidateId = normalizeTenantId(tenantId);
  const current = loadTenantData(safeValidateId);
  current.id = safeValidateId;
  if (safeValidateId === 'tenant_drift_01' || isSuperAdminEmail(current.ownerEmail)) {
    return res.status(403).json({ error: 'Conta do Administrador Supremo é protegida.' });
  }

  const resolvedEmail = (ownerEmail || current.ownerEmail || (safeValidateId === 'tenant_adm_cledison_outlook_com' ? 'adm_cledison@outlook.com' : ''))
    .toLowerCase()
    .trim();
  clearDeletedAccount(tenantId, resolvedEmail);
  clearDeletedAccount(safeValidateId, resolvedEmail);

  const now = Date.now();
  const hasValidPaymentDate = paymentDate !== undefined && Number.isFinite(Number(paymentDate)) && Number(paymentDate) > 0;
  const effectivePaymentAt = hasValidPaymentDate ? Number(paymentDate) : now;

  if (ownerEmail) {
    current.ownerEmail = String(ownerEmail).toLowerCase().trim();
  } else if (safeValidateId === 'tenant_adm_cledison_outlook_com' && !current.ownerEmail) {
    current.ownerEmail = 'adm_cledison@outlook.com';
  }
  if (ownerName) {
    current.ownerName = String(ownerName).trim();
  } else if (safeValidateId === 'tenant_adm_cledison_outlook_com' && !current.ownerName) {
    current.ownerName = 'Admcledison';
  }
  if (parkName) current.name = String(parkName).trim();

  // Garante que o dono apareça na lista de usuários retornada no resumo da conta
  current.users = Array.isArray(current.users) ? current.users : [];
  if (current.ownerEmail) {
    const cleanOwner = String(current.ownerEmail).toLowerCase().trim();
    const hasOwnerInUsers = current.users.some(
      (u: any) => (u?.email || '').toLowerCase().trim() === cleanOwner
    );
    if (!hasOwnerInUsers) {
      current.users.unshift({
        id: `usr_${safeValidateId}`,
        email: cleanOwner,
        name: current.ownerName || current.name || 'Administrador',
        role: 'admin',
        tenantId: safeValidateId,
        createdAt: current.createdAt || now,
      });
    }
  }

  if (typeof suspend === 'boolean') {
    current.isSuspended = suspend;
    current.active = !suspend;
  } else {
    current.isSuspended = false;
    current.active = true;
  }

  if (customExpiresAt && Number.isFinite(Number(customExpiresAt))) {
    current.planExpiresAt = Number(customExpiresAt);
  } else if (hasValidPaymentDate && Number(monthsToAdd || 1) > 0) {
    current.planExpiresAt = addMonthsToTimestamp(effectivePaymentAt, Number(monthsToAdd || 1));
  } else if (monthsToAdd && Number(monthsToAdd) > 0) {
    const base = current.planExpiresAt && Number(current.planExpiresAt) > now ? Number(current.planExpiresAt) : now;
    current.planExpiresAt = addMonthsToTimestamp(base, Number(monthsToAdd));
  }

  if ((monthsToAdd && Number(monthsToAdd) > 0) || hasValidPaymentDate || (customExpiresAt && !current.isSuspended)) {
    current.lastPaymentAt = effectivePaymentAt;
    current.lastPaymentMethod = 'PIX';
    current.lastValidatedBy = adminEmail || SUPER_ADMIN_EMAIL;
    if (amount !== undefined && Number(amount) > 0) {
      current.lastPaymentAmount = Number(amount);
    }

    const expStr = current.planExpiresAt ? new Date(current.planExpiresAt).toLocaleDateString('pt-BR') : '';
    const nextDays = computeDaysRemaining(current.planExpiresAt);
    current.notifications = Array.isArray(current.notifications) ? current.notifications : [];
    if (nextDays !== null && nextDays > 5) {
      current.notifications = current.notifications.filter(
        (n: any) =>
          n &&
          n.type !== 'warning_30d' &&
          n.type !== 'warning_5d' &&
          n.type !== 'expired' &&
          !String(n.id || '').includes('_30d_')
      );
    }
    current.notifications.unshift({
      id: `notif_pix_${current.id}_${now}`,
      tenantId: current.id,
      recipientEmail: current.ownerEmail,
      title: monthsToAdd
        ? `Pagamento Pix Validado (+${monthsToAdd} mês${Number(monthsToAdd) > 1 ? 'es' : ''})`
        : 'Assinatura Atualizada',
      message: notes
        ? `${notes}${expStr ? ` Nova validade: ${expStr}.` : ''}`
        : `Seu acesso ao Drift Park foi validado via Pix pelo Administrador Supremo.${expStr ? ` Nova validade: ${expStr}.` : ''}`,
      type: 'payment_confirmed',
      daysRemaining: nextDays ?? undefined,
      expiresAt: current.planExpiresAt,
      read: false,
      createdAt: now,
      createdBy: adminEmail || SUPER_ADMIN_EMAIL,
    });
  }

  current.subscriptionStatus = computeSubscriptionStatus(current);
  current.updatedAt = now;
  saveTenantData(safeValidateId, current);
  broadcastTenantUpdate(safeValidateId, { type: 'subscription_update', data: current });

  res.json({ success: true, account: buildAccountSummary(current) });
});

app.post('/api/cloud/master/accounts/:tenantId/notify', (req, res) => {
  const { tenantId } = req.params;
  const { title, message, type, recipientEmail, daysRemaining, expiresAt, adminEmail } = req.body || {};
  if (!isSuperAdminEmail(adminEmail)) {
    return res.status(403).json({ error: 'Acesso restrito ao Administrador Supremo.' });
  }
  if (!tenantId || !title || !message) {
    return res.status(400).json({ error: 'tenantId, title e message são obrigatórios' });
  }

  const current = loadTenantData(tenantId);
  const now = Date.now();
  const notif = {
    id: `notif_${current.id}_${now}_${Math.random().toString(36).slice(2, 6)}`,
    tenantId: current.id,
    recipientEmail: recipientEmail || current.ownerEmail,
    title: String(title).trim(),
    message: String(message).trim(),
    type: type || 'manual_billing',
    daysRemaining: daysRemaining !== undefined ? Number(daysRemaining) : computeDaysRemaining(current.planExpiresAt) ?? undefined,
    expiresAt: expiresAt || current.planExpiresAt,
    read: false,
    createdAt: now,
    createdBy: adminEmail || SUPER_ADMIN_EMAIL,
  };

  current.notifications = Array.isArray(current.notifications) ? current.notifications : [];
  current.notifications.unshift(notif);
  current.updatedAt = now;
  saveTenantData(tenantId, current);
  broadcastTenantUpdate(tenantId, { type: 'notification', notification: notif });

  res.json({ success: true, notification: notif });
});

function handleMasterDeleteAccount(req: express.Request, res: express.Response) {
  const { tenantId } = req.params;
  const adminEmail = req.body?.adminEmail || (req.headers['x-admin-email'] as string | undefined);
  const rawTenantIds: string[] = Array.isArray(req.body?.rawTenantIds) ? req.body.rawTenantIds : [];
  const bodyOwnerEmail = (req.body?.ownerEmail || '').toLowerCase().trim();

  if (!isSuperAdminEmail(adminEmail)) {
    return res.status(403).json({ error: 'Apenas o Administrador Supremo pode excluir contas.' });
  }
  if (!tenantId) {
    return res.status(400).json({ error: 'tenantId obrigatório' });
  }

  const safeId = normalizeTenantId(tenantId);
  if (tenantId === 'tenant_drift_01' || (safeId === 'tenant_drift_01' && rawTenantIds.length === 0)) {
    return res.status(403).json({ error: 'Não é permitido excluir a conta principal do Administrador Supremo.' });
  }

  const allCandidateIds = new Set<string>([tenantId, ...rawTenantIds]);
  if (safeId !== 'tenant_drift_01') {
    allCandidateIds.add(safeId);
  }

  const currentFileExists = safeId !== 'tenant_drift_01' && fs.existsSync(getTenantFilePath(safeId));
  const current = currentFileExists ? loadTenantData(safeId) : null;

  // Remove tenant JSON files & cache
  for (const cid of allCandidateIds) {
    if (!cid || cid === 'tenant_drift_01') continue;
    tenantCache.delete(cid);
    const directPath = path.join(TENANTS_DIR, `${cid.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
    if (fs.existsSync(directPath)) {
      try { fs.unlinkSync(directPath); } catch {}
    }
    const normPath = getTenantFilePath(cid);
    if (normPath !== path.join(TENANTS_DIR, 'tenant_drift_01.json') && fs.existsSync(normPath)) {
      try { fs.unlinkSync(normPath); } catch {}
    }
  }

  // Remove linked users from users_index.json (never remove Michel's canonical login if removing a duplicate tenant)
  const usersIdx = loadUsersIndex();
  const targetOwnerEmail = (bodyOwnerEmail || current?.ownerEmail || '').toLowerCase().trim();
  const nextUsersIdx: Record<string, any> = {};
  for (const [key, val] of Object.entries(usersIdx)) {
    const uTenantRaw = String(val?.tenantId || '');
    const uTenantNorm = normalizeTenantId(uTenantRaw);
    const uEmail = (val?.email || '').toLowerCase().trim();
    const matchesRawTenant = allCandidateIds.has(uTenantRaw) || (uTenantNorm !== 'tenant_drift_01' && allCandidateIds.has(uTenantNorm));
    const matchesOwner = targetOwnerEmail && !isSuperAdminEmail(targetOwnerEmail) && uEmail === targetOwnerEmail;
    if (!matchesRawTenant && !matchesOwner) {
      nextUsersIdx[key] = val;
    }
  }
  saveUsersIndex(nextUsersIdx);

  recordDeletedAccount(
    Array.from(allCandidateIds),
    targetOwnerEmail && !isSuperAdminEmail(targetOwnerEmail) ? [targetOwnerEmail] : []
  );

  res.json({ success: true, deletedTenantId: tenantId });
}

app.post('/api/cloud/master/accounts/:tenantId/delete', handleMasterDeleteAccount);
app.delete('/api/cloud/master/accounts/:tenantId', handleMasterDeleteAccount);

app.post('/api/cloud/master/users/delete', (req, res) => {
  const { tenantId, adminEmail, userId, email } = req.body || {};
  if (!isSuperAdminEmail(adminEmail)) {
    return res.status(403).json({ error: 'Apenas o Administrador Supremo pode excluir usuários.' });
  }
  const cleanEmail = (email || '').toLowerCase().trim();
  const cleanId = String(userId || '').trim();
  if (!cleanEmail && !cleanId) {
    return res.status(400).json({ error: 'userId ou email obrigatório' });
  }
  if (cleanEmail === SUPER_ADMIN_EMAIL) {
    return res.status(403).json({ error: 'Não é permitido excluir o usuário principal do Administrador Supremo.' });
  }

  // Remove from users_index.json
  const usersIdx = loadUsersIndex();
  const nextUsersIdx: Record<string, any> = {};
  for (const [key, val] of Object.entries(usersIdx)) {
    const valEmail = (val?.email || '').toLowerCase().trim();
    const valId = String(val?.id || '').trim();
    const matchKey = (cleanEmail && key.toLowerCase().trim() === cleanEmail) || (cleanId && key === cleanId);
    const matchVal = (cleanEmail && valEmail === cleanEmail) || (cleanId && valId === cleanId);
    if (!matchKey && !matchVal) {
      nextUsersIdx[key] = val;
    }
  }
  saveUsersIndex(nextUsersIdx);

  // Remove from matching tenant JSON files on disk
  if (fs.existsSync(TENANTS_DIR)) {
    const targetNorm = tenantId ? normalizeTenantId(tenantId) : '';
    const files = fs.readdirSync(TENANTS_DIR);
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const tId = file.replace(/\.json$/, '');
      if (targetNorm && normalizeTenantId(tId) !== targetNorm && tId !== tenantId) continue;
      const tData = loadTenantData(tId);
      if (Array.isArray(tData.users)) {
        const beforeLen = tData.users.length;
        tData.users = tData.users.filter((u: any) => {
          const uEmail = (u?.email || '').toLowerCase().trim();
          const uId = String(u?.id || '').trim();
          if (cleanEmail && uEmail === cleanEmail) return false;
          if (cleanId && uId === cleanId) return false;
          return true;
        });
        if (tData.users.length !== beforeLen) {
          tData.updatedAt = Date.now();
          saveTenantData(tData.id || tId, tData);
        }
      }
    }
  }

  if (cleanEmail && !isSuperAdminEmail(cleanEmail)) {
    recordDeletedAccount([], [cleanEmail]);
  }

  res.json({ success: true, deletedEmail: cleanEmail, deletedUserId: cleanId });
});

app.post('/api/cloud/master/check-expirations', (req, res) => {
  const adminEmail = req.body?.adminEmail;
  if (adminEmail && !isSuperAdminEmail(adminEmail)) {
    return res.status(403).json({ error: 'Acesso restrito ao Administrador Supremo.' });
  }
  let createdCount = 0;
  if (fs.existsSync(TENANTS_DIR)) {
    const files = fs.readdirSync(TENANTS_DIR);
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const tId = file.replace(/\.json$/, '');
      const tData = loadTenantData(tId);
      const { changed, created } = evaluateTenantBillingNotices(tData);
      if (changed) {
        saveTenantData(tData.id, tData);
      }
      createdCount += created;
    }
  }
  res.json({ success: true, createdCount });
});

app.get('/api/cloud/tenants/:tenantId/notifications', (req, res) => {
  const { tenantId } = req.params;
  if (!tenantId) return res.status(400).json({ error: 'tenantId obrigatório' });

  const current = loadTenantData(tenantId);
  const { changed } = evaluateTenantBillingNotices(current);
  if (changed) saveTenantData(tenantId, current);

  res.json({
    success: true,
    notifications: Array.isArray(current.notifications) ? current.notifications : [],
    subscription: {
      active: current.active !== false && !current.isSuspended,
      isSuspended: Boolean(current.isSuspended || current.active === false),
      planExpiresAt: current.planExpiresAt,
      subscriptionStatus: computeSubscriptionStatus(current),
      daysRemaining: computeDaysRemaining(current.planExpiresAt),
    },
    config: loadMasterConfig(),
  });
});

app.post('/api/cloud/tenants/:tenantId/notifications/read', (req, res) => {
  const { tenantId } = req.params;
  const { notificationId } = req.body || {};
  if (!tenantId) return res.status(400).json({ error: 'tenantId obrigatório' });

  const current = loadTenantData(tenantId);
  if (Array.isArray(current.notifications)) {
    current.notifications = current.notifications.map((n: any) =>
      !notificationId || n.id === notificationId ? { ...n, read: true } : n
    );
    saveTenantData(tenantId, current);
  }
  res.json({ success: true, notifications: current.notifications || [] });
});

// ============================================================================
// SERVIDOR WEB / VITE DEV MIDDLEWARE
// ============================================================================

async function startServer() {
  const isDev = process.env.NODE_ENV !== 'production';

  if (isDev) {
    if (!process.env.DISABLE_HMR) {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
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
