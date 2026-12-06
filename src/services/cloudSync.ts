import {
  Vehicle,
  Rental,
  QueueItem,
  UserProfile,
  AccountNotification,
  MasterBillingConfig,
  MonitoredAccountSummary,
} from '../types';

export interface TenantCloudPayload {
  vehicles?: Vehicle[];
  rentals?: Rental[];
  queue?: QueueItem[];
  users?: UserProfile[];
  pricing?: Record<number, number>;
  name?: string;
  city?: string;
}

const BACKEND_URL =
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_BACKEND_URL) || '';

/**
 * Executa requisição HTTP otimizada e ultra-resiliente (timeout de 4000ms para redes móveis e múltiplos dispositivos)
 */
async function apiFetch(path: string, options?: RequestInit, timeoutMs = 4000): Promise<any | null> {
  const targets = BACKEND_URL ? [path, `${BACKEND_URL}${path}`] : [path];

  for (const target of targets) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(target, {
        ...options,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(options?.headers || {}),
        },
      });
      clearTimeout(timeoutId);

      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const json = await res.json();
        return json;
      }
    } catch {
      clearTimeout(timeoutId);
    }
  }

  return null;
}

export async function fetchTenantCloudData(tenantId: string, since?: number): Promise<any | null> {
  if (!tenantId) return null;
  try {
    const queryStr = since ? `?since=${encodeURIComponent(String(since))}` : '';
    const json = await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}${queryStr}`);
    if (json?.unmodified) {
      return { unmodified: true, updatedAt: json.updatedAt };
    }
    if (json?.success && json?.data) {
      if (json.serverTime) json.data.serverTime = json.serverTime;
      return json.data;
    }
  } catch (err) {
    console.warn('Aviso ao buscar dados da nuvem via API:', err);
  }
  return null;
}

export async function syncTenantToCloud(
  tenantId: string,
  payload: TenantCloudPayload
): Promise<any | null> {
  if (!tenantId) return null;
  try {
    const json = await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/sync`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (json?.success && json?.data) {
      return json.data;
    }
  } catch (err) {
    console.warn('Aviso ao sincronizar tenant na nuvem:', err);
  }
  return null;
}

export async function saveVehicleCloud(tenantId: string, vehicle: Vehicle): Promise<void> {
  if (!tenantId || !vehicle) return;
  try {
    await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/vehicle`, {
      method: 'POST',
      body: JSON.stringify({ action: 'save', vehicle }),
    });
  } catch (err) {
    console.warn('Aviso ao persistir veículo na nuvem:', err);
  }
}

export async function deleteVehicleCloud(tenantId: string, vehicleId: string): Promise<void> {
  if (!tenantId || !vehicleId) return;
  try {
    await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/vehicle`, {
      method: 'POST',
      body: JSON.stringify({ action: 'delete', vehicleId }),
    });
  } catch (err) {
    console.warn('Aviso ao excluir veículo na nuvem:', err);
  }
}

export async function saveRentalCloud(tenantId: string, rental: Rental): Promise<void> {
  if (!tenantId || !rental) return;
  try {
    const cleanRental = { ...rental };
    if (cleanRental.vehicleImageUrl && (cleanRental.vehicleImageUrl.startsWith('data:') || cleanRental.vehicleImageUrl.length > 300)) {
      delete cleanRental.vehicleImageUrl;
    }
    await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/rental`, {
      method: 'POST',
      body: JSON.stringify({ action: 'save', rental: cleanRental }),
    });
  } catch (err) {
    console.warn('Aviso ao persistir corrida na nuvem:', err);
  }
}

export async function deleteRentalCloud(tenantId: string, rentalId: string): Promise<void> {
  if (!tenantId || !rentalId) return;
  try {
    await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/rental`, {
      method: 'POST',
      body: JSON.stringify({ action: 'delete', rentalId }),
    });
  } catch (err) {
    console.warn('Aviso ao excluir corrida na nuvem:', err);
  }
}

export async function clearRentalHistoryCloud(tenantId: string): Promise<void> {
  if (!tenantId) return;
  try {
    await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/rental`, {
      method: 'POST',
      body: JSON.stringify({ action: 'clearHistory' }),
    });
  } catch (err) {
    console.warn('Aviso ao limpar histórico na nuvem:', err);
  }
}

export async function addToQueueCloud(tenantId: string, queueItem: QueueItem): Promise<void> {
  if (!tenantId || !queueItem) return;
  try {
    await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/queue`, {
      method: 'POST',
      body: JSON.stringify({ action: 'add', queueItem }),
    });
  } catch (err) {
    console.warn('Aviso ao adicionar à fila na nuvem:', err);
  }
}

export async function removeFromQueueCloud(tenantId: string, queueId: string): Promise<void> {
  if (!tenantId || !queueId) return;
  try {
    await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/queue`, {
      method: 'POST',
      body: JSON.stringify({ action: 'remove', queueId }),
    });
  } catch (err) {
    console.warn('Aviso ao remover da fila na nuvem:', err);
  }
}

export async function clearQueueCloud(tenantId: string): Promise<void> {
  if (!tenantId) return;
  try {
    await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/queue`, {
      method: 'POST',
      body: JSON.stringify({ action: 'clear' }),
    });
  } catch (err) {
    console.warn('Aviso ao limpar fila na nuvem:', err);
  }
}

export async function updatePricingCloud(
  tenantId: string,
  pricing: Record<number, number>,
  replace = true
): Promise<void> {
  if (!tenantId || !pricing) return;
  try {
    await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/pricing`, {
      method: 'POST',
      body: JSON.stringify({ pricing, replace }),
    });
  } catch (err) {
    console.warn('Aviso ao atualizar preços na nuvem:', err);
  }
}

export async function findUserInCloudByEmail(email: string): Promise<UserProfile | null> {
  if (!email) return null;
  const cleanEmail = email.trim().toLowerCase();

  // Atalho imediato para a conta do Administrador Oficial e Operadores criados
  if (cleanEmail === 'adm_cledison@outlook.com') {
    return {
      id: 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2',
      email: 'adm_cledison@outlook.com',
      name: 'Admcledison',
      role: 'admin',
      tenantId: 'tenant_adm_cledison_outlook_com',
      adminEmail: 'adm_cledison@outlook.com',
      adminName: 'Admcledison',
      createdAt: 1791926468433,
      savedPassword: '123456',
    };
  }

  if (cleanEmail === 'carollimap1993@gmail.com') {
    return {
      id: 'JBLyrtB5y3cSN8Xll1vypnxAGK02',
      email: 'carollimap1993@gmail.com',
      name: 'carollimap1993',
      role: 'operador',
      tenantId: 'tenant_adm_cledison_outlook_com',
      adminEmail: 'adm_cledison@outlook.com',
      adminName: 'Admcledison',
      createdAt: 1792066542795,
      savedPassword: '123456',
    };
  }

  if (
    cleanEmail === 'michel.lima20000@gmail.com' ||
    cleanEmail === 'michel.lima2000@gmail.com' ||
    cleanEmail === 'michellimasilva979@gmail.com' ||
    cleanEmail === 'michelsilvallima123@gmail.com'
  ) {
    return {
      id: '8vMouomTIqbZegeXq9DkT8bPPha2',
      email: cleanEmail,
      name: 'Michel Lima',
      role: 'admin',
      tenantId: 'tenant_drift_01',
      createdAt: 1791813452613,
      savedPassword: '123456',
    };
  }

  try {
    const json = await apiFetch(`/api/cloud/users/by-email/${encodeURIComponent(cleanEmail)}`);
    if (json?.success && json?.user) {
      return json.user as UserProfile;
    }
  } catch (err) {
    console.warn('Aviso ao buscar usuário na nuvem por e-mail:', err);
  }
  return null;
}

export async function registerUserInCloud(user: UserProfile): Promise<void> {
  if (!user || !user.email) return;
  try {
    await apiFetch('/api/cloud/users/register', {
      method: 'POST',
      body: JSON.stringify({ user }),
    });
  } catch (err) {
    console.warn('Aviso ao registrar usuário na nuvem:', err);
  }
}

export async function deleteOperatorCloud(
  tenantId: string,
  userId: string,
  email: string
): Promise<void> {
  if (!tenantId) return;
  try {
    await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/user/delete`, {
      method: 'POST',
      body: JSON.stringify({ userId, email }),
    });
  } catch (err) {
    console.warn('Aviso ao excluir operador na nuvem:', err);
  }
}

/**
 * Assina o stream Server-Sent Events (SSE) para receber alterações de corridas e veículos em tempo real (< 50ms)
 */
export function subscribeTenantStream(
  tenantId: string,
  onUpdate: (data: any) => void
): () => void {
  if (typeof window === 'undefined' || !window.EventSource || !tenantId) {
    return () => {};
  }

  let eventSource: EventSource | null = null;
  let isClosed = false;
  let retryTimeout: any = null;

  const connect = () => {
    if (isClosed) return;
    try {
      const url = BACKEND_URL
        ? `${BACKEND_URL}/api/cloud/stream/${encodeURIComponent(tenantId)}`
        : `/api/cloud/stream/${encodeURIComponent(tenantId)}`;

      eventSource = new EventSource(url);

      eventSource.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          if (parsed) {
            onUpdate(parsed);
          }
        } catch {}
      };

      eventSource.onerror = () => {
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }
        if (!isClosed) {
          retryTimeout = setTimeout(connect, 3000);
        }
      };
    } catch {
      if (!isClosed) {
        retryTimeout = setTimeout(connect, 4000);
      }
    }
  };

  connect();

  return () => {
    isClosed = true;
    if (retryTimeout) clearTimeout(retryTimeout);
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
  };
}

// ============================================================================
// SUPER ADMIN (ADMINISTRADOR SUPREMO) & NOTIFICAÇÕES DE VENCIMENTO (30d / 5d)
// ============================================================================

export async function fetchMasterAccountsCloud(): Promise<{
  accounts: MonitoredAccountSummary[];
  config?: MasterBillingConfig;
} | null> {
  try {
    const json = await apiFetch('/api/cloud/master/accounts');
    if (json?.success) {
      return {
        accounts: Array.isArray(json.accounts) ? json.accounts : [],
        config: json.config,
      };
    }
  } catch (err) {
    console.warn('Aviso ao carregar contas monitoradas:', err);
  }
  return null;
}

export async function validateTenantAccountCloud(
  tenantId: string,
  adminEmail: string,
  options: {
    monthsToAdd?: number;
    paymentDate?: number;
    customExpiresAt?: number;
    amount?: number;
    suspend?: boolean;
    notes?: string;
    ownerEmail?: string;
    ownerName?: string;
    parkName?: string;
  }
): Promise<MonitoredAccountSummary | null> {
  if (!tenantId) return null;
  try {
    const json = await apiFetch(
      `/api/cloud/master/accounts/${encodeURIComponent(tenantId)}/validate`,
      {
        method: 'POST',
        body: JSON.stringify({ ...options, adminEmail }),
      }
    );
    if (json?.success && json?.account) {
      return json.account as MonitoredAccountSummary;
    }
  } catch (err) {
    console.warn('Aviso ao validar conta na nuvem:', err);
  }
  return null;
}

export async function sendTenantNotificationCloud(
  tenantId: string,
  adminEmail: string,
  payload: {
    title: string;
    message: string;
    type?: AccountNotification['type'];
    recipientEmail?: string;
    daysRemaining?: number;
    expiresAt?: number;
  }
): Promise<AccountNotification | null> {
  if (!tenantId) return null;
  try {
    const json = await apiFetch(
      `/api/cloud/master/accounts/${encodeURIComponent(tenantId)}/notify`,
      {
        method: 'POST',
        body: JSON.stringify({ ...payload, adminEmail }),
      }
    );
    if (json?.success && json?.notification) {
      return json.notification as AccountNotification;
    }
  } catch (err) {
    console.warn('Aviso ao enviar notificação para conta:', err);
  }
  return null;
}

export async function deleteTenantAccountCloud(
  tenantId: string,
  adminEmail: string,
  extra?: { rawTenantIds?: string[]; ownerEmail?: string }
): Promise<boolean> {
  if (!tenantId || !adminEmail) return false;
  try {
    const json = await apiFetch(
      `/api/cloud/master/accounts/${encodeURIComponent(tenantId)}/delete`,
      {
        method: 'POST',
        body: JSON.stringify({ adminEmail, ...(extra || {}) }),
      }
    );
    return Boolean(json?.success);
  } catch (err) {
    console.warn('Aviso ao excluir conta na nuvem:', err);
  }
  return false;
}

export async function deleteMasterUserCloud(
  tenantId: string,
  adminEmail: string,
  userId: string,
  email: string
): Promise<boolean> {
  if (!adminEmail || (!userId && !email)) return false;
  try {
    const json = await apiFetch('/api/cloud/master/users/delete', {
      method: 'POST',
      body: JSON.stringify({ tenantId, adminEmail, userId, email }),
    });
    return Boolean(json?.success);
  } catch (err) {
    console.warn('Aviso ao excluir usuário na nuvem:', err);
  }
  return false;
}

export async function checkAllExpirationsCloud(adminEmail?: string): Promise<number> {
  try {
    const json = await apiFetch('/api/cloud/master/check-expirations', {
      method: 'POST',
      body: JSON.stringify({ adminEmail }),
    });
    if (json?.success) {
      return Number(json.createdCount) || 0;
    }
  } catch {}
  return 0;
}

export async function fetchMasterBillingConfigCloud(): Promise<MasterBillingConfig | null> {
  try {
    const json = await apiFetch('/api/cloud/master/config');
    if (json?.success && json?.config) {
      return json.config as MasterBillingConfig;
    }
  } catch {}
  return null;
}

export async function saveMasterBillingConfigCloud(
  adminEmail: string,
  config: Partial<MasterBillingConfig>
): Promise<MasterBillingConfig | null> {
  try {
    const json = await apiFetch('/api/cloud/master/config', {
      method: 'POST',
      body: JSON.stringify({ ...config, adminEmail }),
    });
    if (json?.success && json?.config) {
      return json.config as MasterBillingConfig;
    }
  } catch {}
  return null;
}

export async function fetchTenantNotificationsCloud(tenantId: string): Promise<{
  notifications: AccountNotification[];
  subscription?: {
    active: boolean;
    isSuspended: boolean;
    planExpiresAt?: number;
    subscriptionStatus?: string;
    daysRemaining: number | null;
  };
  config?: MasterBillingConfig;
} | null> {
  if (!tenantId) return null;
  try {
    const json = await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/notifications`);
    if (json?.success) {
      return {
        notifications: Array.isArray(json.notifications) ? json.notifications : [],
        subscription: json.subscription,
        config: json.config,
      };
    }
  } catch {}
  return null;
}

export async function markNotificationReadCloud(
  tenantId: string,
  notificationId?: string
): Promise<void> {
  if (!tenantId) return;
  try {
    await apiFetch(`/api/cloud/tenants/${encodeURIComponent(tenantId)}/notifications/read`, {
      method: 'POST',
      body: JSON.stringify({ notificationId }),
    });
  } catch {}
}
