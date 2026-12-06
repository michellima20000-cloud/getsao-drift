import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import {
  UserProfile,
  Tenant,
  Vehicle,
  Rental,
  QueueItem,
  VehicleCategory,
  VehicleStatus,
  PaymentMethod,
  PaymentStatus,
  RentalMode,
  UserRole,
  AccountNotification,
  MasterBillingConfig,
  MonitoredAccountSummary,
  SubscriptionStatus,
} from '../types';
import {
  INITIAL_TENANTS,
  INITIAL_USERS,
  INITIAL_VEHICLES,
  INITIAL_RENTALS,
  INITIAL_QUEUE,
  getDefaultFleet,
  isMockVehicle,
  isMockRental,
  isMockQueue,
  isMockEmail,
} from '../data/initialData';
import {
  auth,
  db,
  setPersistence,
  browserLocalPersistence,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
  doc,
  setDoc,
  getDoc,
  getDocs,
  collection,
  query,
  where,
  onSnapshot,
  updateDoc,
  deleteDoc,
  checkEmailAlreadyExists,
  createSubAccountInAuth,
  getFirestoreUserProfile,
  getIsFirestoreAvailable,
  markFirestoreUnavailable,
  markFirestoreAvailable,
  saveDocToCloud,
  replaceDocInCloud,
  deleteDocToCloud,
  sanitizeForFirestore,
  rtdb,
  testAndVerifyFirestore,
  getIsFirestoreQuotaExceeded,
  subscribeFirestoreQuota,
  flushPendingWrites,
  reconcilePendingWrites,
  cancelPendingWritesFor,
  limit,
  FIRESTORE_UPGRADE_URL,
  OperationType,
  handleFirestoreError,
  type FirebaseUser,
} from '../services/firebase';
import {
  fetchTenantCloudData,
  syncTenantToCloud,
  saveVehicleCloud,
  deleteVehicleCloud,
  saveRentalCloud,
  deleteRentalCloud,
  clearRentalHistoryCloud,
  addToQueueCloud,
  removeFromQueueCloud,
  clearQueueCloud,
  updatePricingCloud,
  findUserInCloudByEmail,
  registerUserInCloud,
  deleteOperatorCloud,
  fetchMasterAccountsCloud,
  validateTenantAccountCloud,
  sendTenantNotificationCloud,
  checkAllExpirationsCloud,
  fetchMasterBillingConfigCloud,
  saveMasterBillingConfigCloud,
  fetchTenantNotificationsCloud,
  markNotificationReadCloud,
  deleteTenantAccountCloud,
  deleteMasterUserCloud,
} from '../services/cloudSync';
import { safeSetItem, safeGetItem, safeRemoveItem } from '../utils/safeStorage';

export const SUPER_ADMIN_EMAIL = 'michel.lima20000@gmail.com';
const SUPER_ADMIN_EMAILS = new Set([
  'michel.lima20000@gmail.com',
  'michel.lima2000@gmail.com',
]);

export function isSuperAdminEmail(email?: string | null): boolean {
  return Boolean(email && SUPER_ADMIN_EMAILS.has(email.toLowerCase().trim()));
}

const LEGACY_ALIAS_EMAILS = new Set([
  'admcledison@gmail.com',
  'adm.cledson@gmail.com',
  'adm_cledison@gmail.com',
  'michellimasilva979@gmail.com',
  'michelsilvallima123@gmail.com',
  'michel.lima2000@gmail.com',
]);

export function isLegacyAliasEmail(email?: string | null): boolean {
  return Boolean(email && LEGACY_ALIAS_EMAILS.has(email.toLowerCase().trim()));
}

function isMichelAliasToken(str?: string | null): boolean {
  if (!str) return false;
  const clean = str.toLowerCase().replace(/[^a-z0-9]/g, '');
  return (
    clean === 'tenantdrift01' ||
    clean === 'drift01' ||
    clean.includes('michellima') ||
    clean.includes('michelsilvallima') ||
    clean === '8vmouomtiqbzegeq9dkt8bppha2'
  );
}

function addMonthsToTimestamp(baseTs: number, months: number): number {
  const d = new Date(baseTs);
  d.setMonth(d.getMonth() + months);
  return d.getTime();
}

function computeDaysRemaining(planExpiresAt?: number): number | null {
  if (!planExpiresAt || !Number.isFinite(Number(planExpiresAt))) return null;
  const diff = Number(planExpiresAt) - Date.now();
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

function computeSubscriptionStatus(t: Partial<Tenant> | null | undefined): SubscriptionStatus {
  if (t?.isSuspended || t?.active === false) return 'bloqueada';
  const days = computeDaysRemaining(t?.planExpiresAt);
  if (days === null) return 'pendente';
  if (days <= 0) return 'expirada';
  if (days <= 5) return 'vencendo';
  return 'ativa';
}

function isObsoleteBillingNotice(
  n: Partial<AccountNotification> | null | undefined,
  currentPlanExpiresAt?: number
): boolean {
  if (!n) return true;
  const idStr = String(n.id || '');
  // Qualquer aviso antigo de 30 dias / > 5 dias é obsoleto
  if (n.type === 'warning_30d' || idStr.includes('_30d_')) return true;

  const isAutoExpiryNotice =
    n.type === 'warning_5d' || n.type === 'expired' || n.createdBy === 'sistema';

  if (isAutoExpiryNotice) {
    if (n.daysRemaining !== undefined && n.daysRemaining !== null && Number.isFinite(Number(n.daysRemaining))) {
      if (Number(n.daysRemaining) > 5) return true;
    }
    if (currentPlanExpiresAt) {
      const currentDays = computeDaysRemaining(currentPlanExpiresAt);
      if (currentDays !== null && currentDays > 5) return true;
      if (
        n.expiresAt &&
        Number(n.expiresAt) !== Number(currentPlanExpiresAt) &&
        currentDays !== null &&
        currentDays > 0
      ) {
        return true;
      }
    }
  }
  return false;
}

interface DriftParkContextType {
  currentUser: UserProfile | null;
  isSuperAdmin: boolean;
  currentTenant: Tenant;
  allTenants: Tenant[];
  vehicles: Vehicle[];
  allVehicles: Vehicle[];
  rentals: Rental[];
  queue: QueueItem[];
  users: UserProfile[];
  activeTab: 'inicio' | 'novo' | 'historico' | 'fila' | 'gestao' | 'master';
  setActiveTab: (tab: 'inicio' | 'novo' | 'historico' | 'fila' | 'gestao' | 'master') => void;
  prefilledQueueItem: QueueItem | null;
  setPrefilledQueueItem: (item: QueueItem | null) => void;
  isFirestoreOnline: boolean;
  verifyFirestoreConnection: () => Promise<{ success: boolean; message: string }>;
  isQuotaExceeded: boolean;
  firestoreUpgradeUrl: string;
  dismissQuotaWarning: () => void;
  isAlarmMuted: boolean;
  toggleAlarmMute: () => void;
  isSyncing: boolean;
  syncWithCloudNow: () => Promise<void>;
  loadHistoryFromCloud: (force?: boolean) => Promise<void>;
  getSynchronizedNow: () => number;

  // Super Admin & Billing Notifications
  accountNotifications: AccountNotification[];
  unreadNotificationsCount: number;
  masterBillingConfig: MasterBillingConfig;
  monitoredAccounts: MonitoredAccountSummary[];
  loadingMonitoredAccounts: boolean;
  loadMonitoredAccounts: () => Promise<void>;
  validateAccountSubscription: (
    tenantId: string,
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
  ) => Promise<boolean>;
  sendBillingNotification: (
    tenantId: string,
    payload: {
      type: AccountNotification['type'];
      title: string;
      message: string;
      recipientEmail?: string;
      daysRemaining?: number;
      expiresAt?: number;
    }
  ) => Promise<boolean>;
  runExpirationWarningsSweep: () => Promise<number>;
  saveMasterBillingConfig: (config: Partial<MasterBillingConfig>) => Promise<boolean>;
  deleteAccountAsSuperAdmin: (tenantId: string) => Promise<boolean>;
  deleteUserAsSuperAdmin: (tenantId: string, userId: string, userEmail: string) => Promise<boolean>;
  cleanupDuplicateAccountsAsSuperAdmin: () => Promise<{ removedTenants: number; removedUsers: number }>;
  markAccountNotificationRead: (notificationId?: string) => Promise<void>;

  // Auth & Multi-tenant actions
  login: (email: string, password?: string) => Promise<{ success: boolean; message?: string }>;
  register: (name: string, email: string, password: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  quickLoginAs: (role: UserRole) => void;
  switchTenant: (tenantId: string) => void;
  createSubAccount: (name: string, email: string, password: string, role: UserRole) => Promise<{ success: boolean; message?: string }>;
  deleteOperator: (operatorId: string) => Promise<boolean>;

  // Rental operations
  startRental: (data: {
    vehicleId: string;
    customerName?: string;
    customerPhone?: string;
    durationMinutes: number;
    amount: number;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    mode: RentalMode;
  }) => string | null;
  finishRental: (rentalId: string, updatedPaymentMethod?: PaymentMethod, updatedPaymentStatus?: PaymentStatus) => void;
  cancelRental: (rentalId: string) => void;
  pauseRental: (rentalId: string) => void;
  resumeRental: (rentalId: string) => void;
  extendRental: (rentalId: string, additionalMinutes: number, additionalAmount: number) => void;
  updateRentalPayment: (rentalId: string, paymentMethod: PaymentMethod, paymentStatus: PaymentStatus) => void;
  deleteRental: (rentalId: string) => void;
  clearRentalHistory: () => void;
  addPastRental: (data: {
    date: string;
    time?: string;
    vehicleId: string;
    durationMinutes: number;
    amount: number;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    customerName?: string;
    notes?: string;
  }) => string | null;
  addPastDaySummary: (data: {
    date: string;
    shiftName?: string;
    totalAmount: number;
    pixAmount: number;
    cardAmount: number;
    cashAmount: number;
    totalRuns: number;
    notes?: string;
  }) => boolean;

  // Fleet operations
  addVehicle: (name: string, code: string, category: VehicleCategory, imageUrl?: string) => boolean;
  updateVehicle: (vehicleId: string, data: Partial<Omit<Vehicle, 'id' | 'tenantId'>>) => void;
  updateVehicleStatus: (vehicleId: string, status: VehicleStatus) => void;
  deleteVehicle: (vehicleId: string) => void;

  // Queue operations
  addToQueue: (customerName: string, customerPhone: string, categoryDesired: VehicleCategory, durationMinutes: number) => void;
  removeFromQueue: (queueId: string) => void;
  clearQueue: () => void;
  callQueueItemToTrack: (queueItem: QueueItem) => void;

  // Settings & Reports
  exportDailyReport: () => void;
  updatePriceTier: (durationMinutes: number, price: number, previousDurationMinutes?: number) => void;
  removePriceTier: (durationMinutes: number) => void;
  playSound: (type: 'start' | 'finish' | 'click' | 'alert' | 'countdown_beep' | 'countdown_go') => void;
}

const DriftParkContext = createContext<DriftParkContextType | undefined>(undefined);

const STORAGE_KEYS = {
  TENANTS: 'driftpark_tenants_v1',
  CURRENT_TENANT: 'driftpark_current_tenant_v1',
  USERS: 'driftpark_users_v1',
  CURRENT_USER: 'driftpark_current_user_v1',
  VEHICLES: 'driftpark_vehicles_v1',
  RENTALS: 'driftpark_rentals_v1',
  QUEUE: 'driftpark_queue_v1',
  DELETED_RENTALS: 'driftpark_deleted_rentals_v1',
};

export function getDeletedRentalIds(): Set<string> {
  try {
    const raw = safeGetItem(STORAGE_KEYS.DELETED_RENTALS);
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

export function markRentalAsDeleted(rentalId: string) {
  try {
    if (!rentalId) return;
    const current = getDeletedRentalIds();
    current.add(rentalId);
    safeSetItem(STORAGE_KEYS.DELETED_RENTALS, JSON.stringify(Array.from(current)));
  } catch {}
}

// Web Audio API sound synthesizer otimizado (singleton para evitar travamento de memória e CPU)
let sharedAudioCtx: AudioContext | null = null;
const getSharedAudioContext = (): AudioContext | null => {
  try {
    if (typeof window === 'undefined') return null;
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioContextClass();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
};

const playTone = (type: 'start' | 'finish' | 'click' | 'alert' | 'countdown_beep' | 'countdown_go') => {
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;

    if (type === 'start') {
      // 3 racing beeps: low, mid, high
      [0, 0.15, 0.3].forEach((offset, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.value = idx === 2 ? 880 : 520;
        gain.gain.setValueAtTime(0.18, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.12);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.13);
      });
    } else if (type === 'finish') {
      // Alarme sonoro potente de fim de corrida estilo sirene (2 pulsos rápidos e leves)
      const pulses = [0, 0.3];
      pulses.forEach((offset, idx) => {
        const osc1 = ctx.createOscillator();
        const gain = ctx.createGain();
        osc1.type = 'sawtooth';

        const baseFreq = idx % 2 === 0 ? 1046.5 : 880;
        osc1.frequency.setValueAtTime(baseFreq, ctx.currentTime + offset);
        osc1.frequency.exponentialRampToValueAtTime(baseFreq * 0.9, ctx.currentTime + offset + 0.22);

        osc1.connect(gain);
        gain.connect(ctx.destination);

        gain.gain.setValueAtTime(0.6, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + offset + 0.24);

        osc1.start(ctx.currentTime + offset);
        osc1.stop(ctx.currentTime + offset + 0.25);
      });
    } else if (type === 'countdown_beep') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.4, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.18);
      osc.start();
      osc.stop(ctx.currentTime + 0.19);
    } else if (type === 'countdown_go') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1400, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.65, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
      osc.start();
      osc.stop(ctx.currentTime + 0.5);
    } else if (type === 'click') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = 1200;
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04);
      osc.start();
      osc.stop(ctx.currentTime + 0.04);
    } else if (type === 'alert') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = 350;
      gain.gain.setValueAtTime(0.25, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
    }
  } catch {
    // Audio context may be restricted before user gesture
  }
};

const ADM_TENANT_ALIASES = [
  'tenant_adm_cledison_outlook_com',
  'tenant_admcledison_gmail_com',
  'tenant_adm_cledison_gmail_com',
  'x9LtAZ0RAMTyOPmZelhVoyTDAVx2',
  'usr_admcledison',
];

const DEFAULT_PRICING: Record<number, number> = { 5: 15, 10: 25, 15: 35, 20: 45, 30: 60 };

function normalizePricingMap(raw: any): Record<number, number> {
  const result: Record<number, number> = {};
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw)) {
      const mins = Math.round(Number(k));
      const val = Number(v);
      if (Number.isFinite(mins) && mins > 0 && Number.isFinite(val) && val > 0) {
        result[mins] = val;
      }
    }
  }
  return Object.keys(result).length > 0 ? result : { ...DEFAULT_PRICING };
}

function isSameTenantId(t1?: string, t2?: string): boolean {
  if (!t1 || !t2) return false;
  if (t1 === t2) return true;
  const clean1 = t1.toLowerCase().replace(/[^a-z0-9]/g, '');
  const clean2 = t2.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (clean1 === clean2) return true;
  const isAdm1 =
    clean1.includes('admcledison') ||
    clean1.includes('admcledson') ||
    clean1.includes('clecio') ||
    clean1.includes('cledisonoutlook') ||
    clean1.includes('cledsonoutlook') ||
    clean1.includes('1791633952871') ||
    clean1 === 'x9ltaz0ramtyopmzehvoytdavx2' ||
    clean1 === 'x9ltaz0ramtyopmzelhvoytdavx2' ||
    clean1 === 'usradmcledison';
  const isAdm2 =
    clean2.includes('admcledison') ||
    clean2.includes('admcledson') ||
    clean2.includes('clecio') ||
    clean2.includes('cledisonoutlook') ||
    clean2.includes('cledsonoutlook') ||
    clean2.includes('1791633952871') ||
    clean2 === 'x9ltaz0ramtyopmzehvoytdavx2' ||
    clean2 === 'x9ltaz0ramtyopmzelhvoytdavx2' ||
    clean2 === 'usradmcledison';
  if (isAdm1 && isAdm2) return true;
  const isMichel1 = isMichelAliasToken(t1);
  const isMichel2 = isMichelAliasToken(t2);
  if (isMichel1 && isMichel2) return true;
  return false;
}

/**
 * Mescla de veículos não-destrutiva: nunca apaga veículos que já estejam no aparelho/sistema.
 * Identifica também veículos que estão apenas locais para subi-los ao Firebase Firestore.
 */
function mergeVehicles(
  existingVehicles: Vehicle[],
  incomingVehicles: Vehicle[],
  targetTenantId?: string
): { merged: Vehicle[]; unsyncedLocal: Vehicle[] } {
  const map = new Map<string, Vehicle>();
  for (const v of existingVehicles) {
    if (v && v.id && !isMockVehicle(v) && (!targetTenantId || isSameTenantId(v.tenantId, targetTenantId))) {
      const initialFallback = INITIAL_VEHICLES.find(
        (iv) => iv.id === v.id || (v.code && iv.code === v.code) || (v.name && iv.name.toLowerCase() === v.name.toLowerCase())
      );
      map.set(v.id, {
        ...v,
        name: v.name || initialFallback?.name || 'Veículo',
        code: v.code || initialFallback?.code || '#01',
        category: v.category || initialFallback?.category || 'DRIFT',
        imageUrl: v.imageUrl || initialFallback?.imageUrl,
        tenantId: targetTenantId || v.tenantId,
      });
    }
  }

  const incomingIds = new Set(incomingVehicles.map((v) => v.id));
  const unsyncedLocal: Vehicle[] = [];

  for (const v of existingVehicles) {
    if (!incomingIds.has(v.id) && !isMockVehicle(v) && (!targetTenantId || isSameTenantId(v.tenantId, targetTenantId))) {
      unsyncedLocal.push(v);
    }
  }

  for (const inc of incomingVehicles) {
    if (!inc || !inc.id || isMockVehicle(inc)) continue;
    if (targetTenantId && inc.tenantId && !isSameTenantId(inc.tenantId, targetTenantId)) continue;
    const existing = map.get(inc.id);
    const resolvedTenant = targetTenantId || inc.tenantId;
    const initialFallback = INITIAL_VEHICLES.find(
      (iv) => iv.id === inc.id || (inc.code && iv.code === inc.code) || (inc.name && iv.name.toLowerCase() === inc.name.toLowerCase())
    );
    const resolvedName = inc.name || existing?.name || initialFallback?.name || 'Veículo';
    const resolvedCode = inc.code || existing?.code || initialFallback?.code || `#${map.size + 1}`;
    const resolvedCat = inc.category || existing?.category || initialFallback?.category || 'DRIFT';
    const resolvedImg = inc.imageUrl || existing?.imageUrl || initialFallback?.imageUrl;

    if (!existing) {
      map.set(inc.id, {
        ...inc,
        name: resolvedName,
        code: resolvedCode,
        category: resolvedCat,
        imageUrl: resolvedImg,
        tenantId: resolvedTenant,
      });
    } else {
      const nextStatus = inc.status || existing.status;
      map.set(inc.id, {
        ...existing,
        ...inc,
        name: resolvedName,
        code: resolvedCode,
        category: resolvedCat,
        imageUrl: resolvedImg,
        tenantId: resolvedTenant,
        status: nextStatus,
        batteryLevel: typeof inc.batteryLevel === 'number' ? inc.batteryLevel : existing.batteryLevel,
        totalRuns: Math.max(existing.totalRuns || 0, inc.totalRuns || 0),
        activeRentalId: nextStatus === 'disponivel' ? undefined : (inc.activeRentalId !== undefined ? inc.activeRentalId : existing.activeRentalId),
      });
    }
  }

  return { merged: Array.from(map.values()), unsyncedLocal };
}

/**
 * Mescla de corridas resiliente com suporte a deleção e cancelamento em tempo real:
 * - Se uma corrida foi deletada em qualquer dispositivo, ela é descartada de vez.
 * - Se uma corrida foi anulada ou concluída na nuvem, o status remoto tem prioridade.
 * - Preserva corridas locais recém-criadas enquanto estiver offline.
 */
function mergeRentals(
  existingRentals: Rental[],
  incomingRentals: Rental[],
  targetTenantId?: string,
  incomingDeletedIds?: string[]
): { merged: Rental[]; unsyncedLocal: Rental[] } {
  const deletedSet = getDeletedRentalIds();
  if (Array.isArray(incomingDeletedIds)) {
    incomingDeletedIds.forEach((id) => {
      deletedSet.add(id);
      markRentalAsDeleted(id);
    });
  }

  const map = new Map<string, Rental>();

  // 1. Processa TODAS as corridas existentes em memória e cache (NUNCA descarta histórico a menos que esteja no deletedSet)
  for (const ex of existingRentals) {
    if (!ex || !ex.id || isMockRental(ex) || (ex as any).isDeleted) continue;
    if (deletedSet.has(ex.id)) continue;
    if (targetTenantId && ex.tenantId && !isSameTenantId(ex.tenantId, targetTenantId)) continue;
    map.set(ex.id, {
      ...ex,
      amount: Number(ex.amount) || 0,
    });
  }

  // 2. Mescla e atualiza com as corridas recebidas da Nuvem / Servidor
  const incomingIds = new Set(incomingRentals.map((r) => r.id));
  const unsyncedLocal: Rental[] = [];

  for (const inc of incomingRentals) {
    if (!inc || !inc.id || isMockRental(inc) || (inc as any).isDeleted) continue;
    if (deletedSet.has(inc.id)) continue;
    if (targetTenantId && inc.tenantId && !isSameTenantId(inc.tenantId, targetTenantId)) continue;

    const existing = map.get(inc.id);
    const resolvedTenant = targetTenantId || inc.tenantId;
    const incAmount = inc.amount !== undefined && inc.amount !== null ? Number(inc.amount) : 0;
    const existingAmount = existing ? (Number(existing.amount) || 0) : 0;
    const finalAmount = incAmount > 0 ? incAmount : existingAmount;

    if (!existing) {
      map.set(inc.id, {
        ...inc,
        amount: finalAmount,
        tenantId: resolvedTenant,
      });
    } else {
      const finalStatus = inc.status || existing.status;
      const isNowPaused = finalStatus === 'pausada';
      map.set(inc.id, {
        ...existing,
        ...inc,
        amount: finalAmount,
        tenantId: resolvedTenant,
        status: finalStatus,
        remainingTimeMs: isNowPaused
          ? (inc.remainingTimeMs !== undefined ? inc.remainingTimeMs : existing.remainingTimeMs)
          : undefined,
        pausedAt: isNowPaused
          ? (inc.pausedAt !== undefined ? inc.pausedAt : existing.pausedAt)
          : undefined,
        pauseReason: isNowPaused
          ? (inc.pauseReason !== undefined ? inc.pauseReason : existing.pauseReason)
          : undefined,
      });
    }
  }

  // Identifica corridas locais que ainda não estão no servidor para sincronização em background
  for (const [id, r] of map.entries()) {
    if (!incomingIds.has(id)) {
      unsyncedLocal.push(r);
    }
  }

  const merged = Array.from(map.values())
    .filter((r) => !deletedSet.has(r.id) && !(r as any).isDeleted)
    .sort((a, b) => (b.createdAt || b.startTime || 0) - (a.createdAt || a.startTime || 0));

  return { merged, unsyncedLocal };
}

/**
 * Mescla de fila não-destrutiva: preserva clientes na fila em todos os aparelhos.
 */
function mergeQueue(
  existingQueue: QueueItem[],
  incomingQueue: QueueItem[],
  targetTenantId?: string
): { merged: QueueItem[]; unsyncedLocal: QueueItem[] } {
  const map = new Map<string, QueueItem>();
  for (const q of existingQueue) {
    if (q && q.id && !isMockQueue(q) && (!targetTenantId || isSameTenantId(q.tenantId, targetTenantId))) {
      map.set(q.id, {
        ...q,
        tenantId: targetTenantId || q.tenantId,
      });
    }
  }

  const incomingIds = new Set(incomingQueue.map((q) => q.id));
  const unsyncedLocal: QueueItem[] = [];

  for (const q of existingQueue) {
    if (!incomingIds.has(q.id) && !isMockQueue(q) && (!targetTenantId || isSameTenantId(q.tenantId, targetTenantId))) {
      unsyncedLocal.push(q);
    }
  }

  for (const inc of incomingQueue) {
    if (!inc || !inc.id || isMockQueue(inc)) continue;
    if (targetTenantId && inc.tenantId && !isSameTenantId(inc.tenantId, targetTenantId)) continue;
    const resolvedTenant = targetTenantId || inc.tenantId;
    map.set(inc.id, {
      ...map.get(inc.id),
      ...inc,
      tenantId: resolvedTenant,
    });
  }

  const merged = Array.from(map.values()).sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
  return { merged, unsyncedLocal };
}

const DELETED_OPERATORS_STORAGE_KEY = 'driftpark_deleted_operators_v1';

export function getDeletedOperators(): string[] {
  try {
    const raw = safeGetItem(DELETED_OPERATORS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function markOperatorDeleted(emailOrId: string) {
  try {
    const clean = (emailOrId || '').toLowerCase().trim();
    if (!clean) return;
    const list = getDeletedOperators();
    if (!list.includes(clean)) {
      list.push(clean);
      safeSetItem(DELETED_OPERATORS_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {}
}

export function unmarkOperatorDeleted(emailOrId: string) {
  try {
    const clean = (emailOrId || '').toLowerCase().trim();
    if (!clean) return;
    const list = getDeletedOperators();
    const filtered = list.filter((item) => item !== clean);
    safeSetItem(DELETED_OPERATORS_STORAGE_KEY, JSON.stringify(filtered));
  } catch {}
}

export function isOperatorDeleted(email?: string, id?: string): boolean {
  const list = getDeletedOperators();
  if (email && list.includes(email.toLowerCase().trim())) return true;
  if (id && list.includes(id.toLowerCase().trim())) return true;
  return false;
}

const DELETED_ACCOUNTS_STORAGE_KEY = 'driftpark_deleted_accounts_v1';

function getLocalDeletedAccountKeys(): Set<string> {
  try {
    const raw = safeGetItem(DELETED_ACCOUNTS_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map((v) => String(v).toLowerCase().trim()).filter(Boolean) : []);
  } catch {
    return new Set();
  }
}

function addLocalDeletedAccountKeys(keys: string[]) {
  try {
    const cur = getLocalDeletedAccountKeys();
    for (const k of keys) {
      const clean = String(k || '').toLowerCase().trim();
      if (clean && clean !== 'tenant_drift_01' && clean !== SUPER_ADMIN_EMAIL) {
        cur.add(clean);
      }
    }
    safeSetItem(DELETED_ACCOUNTS_STORAGE_KEY, JSON.stringify(Array.from(cur)));
  } catch {}
}

function removeLocalDeletedAccountKeys(keys: string[]) {
  try {
    const cur = getLocalDeletedAccountKeys();
    for (const k of keys) {
      const clean = String(k || '').toLowerCase().trim();
      if (clean) cur.delete(clean);
    }
    safeSetItem(DELETED_ACCOUNTS_STORAGE_KEY, JSON.stringify(Array.from(cur)));
  } catch {}
}

/**
 * Mescla de operadores da equipe não-destrutiva, respeitando operadores excluídos.
 */
function mergeUsers(
  existingUsers: UserProfile[],
  incomingUsers: UserProfile[]
): { merged: UserProfile[]; unsyncedLocal: UserProfile[] } {
  const map = new Map<string, UserProfile>();
  for (const u of existingUsers) {
    if (u && u.email && !isMockEmail(u.email) && !isOperatorDeleted(u.email, u.id)) {
      map.set(u.email.toLowerCase().trim(), u);
    }
  }

  const incomingEmails = new Set(incomingUsers.map((u) => (u.email || '').toLowerCase().trim()));
  const unsyncedLocal: UserProfile[] = [];

  for (const u of existingUsers) {
    const em = (u.email || '').toLowerCase().trim();
    if (!incomingEmails.has(em) && !isMockEmail(em) && !isOperatorDeleted(u.email, u.id)) {
      unsyncedLocal.push(u);
    }
  }

  for (const inc of incomingUsers) {
    if (!inc || !inc.email || isMockEmail(inc.email) || isOperatorDeleted(inc.email, inc.id)) continue;
    const em = inc.email.toLowerCase().trim();
    const existing = map.get(em);
    map.set(em, {
      ...existing,
      ...inc,
      savedPassword: existing?.savedPassword || inc.savedPassword,
    });
  }

  return { merged: Array.from(map.values()), unsyncedLocal };
}


export const DriftParkProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // 1. Tenants State
  const [allTenants, setAllTenants] = useState<Tenant[]>(() => {
    const saved = safeGetItem(STORAGE_KEYS.TENANTS);
    if (!saved) return INITIAL_TENANTS;
    try {
      const parsed = JSON.parse(saved);
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : INITIAL_TENANTS;
    } catch {
      return INITIAL_TENANTS;
    }
  });

  const [currentTenantId, setCurrentTenantId] = useState<string>(() => {
    const saved = safeGetItem(STORAGE_KEYS.CURRENT_TENANT);
    if (saved && (saved.includes('admcledison') || saved.includes('cledison_outlook') || saved.includes('cledson'))) {
      return 'tenant_adm_cledison_outlook_com';
    }
    return saved || 'tenant_adm_cledison_outlook_com';
  });

  const rawTenant =
    (Array.isArray(allTenants) && allTenants.find((t) => t && t.id === currentTenantId)) ||
    (Array.isArray(allTenants) && allTenants[0]) ||
    INITIAL_TENANTS[0];

  const currentTenant: Tenant = {
    ...rawTenant,
    id: rawTenant?.id || 'tenant_adm_cledison_outlook_com',
    name: rawTenant?.name || 'DRIFT PARK',
    city: rawTenant?.city || 'Pista Principal',
    pricing: normalizePricingMap(rawTenant?.pricing),
  };

  // Conta desativada a pedido do usuário: nunca utilizar ou aceitar adm.cledson@gmail.com
  const isDeactivatedAccount = (email?: string): boolean => {
    if (!email) return false;
    const lower = email.toLowerCase().trim();
    return lower === 'adm.cledson@gmail.com';
  };

  // Helper para identificar apenas dados dummy de teste internos ou contas desativadas
  const isMockEmail = (email?: string): boolean => {
    if (!email) return false;
    const lower = email.toLowerCase().trim();
    return (
      lower === 'test-internal-dummy@speedarena.test' ||
      lower === 'fake-sample-bot@driftpark.test' ||
      lower === 'operador.pista@driftpark.com' ||
      isDeactivatedAccount(lower)
    );
  };

  // Helper para reconhecer a conta e o tenant do administrador oficial adm_cledison@outlook.com
  const isAdmcledisonAccount = (str?: string): boolean => {
    if (!str) return false;
    if (isDeactivatedAccount(str)) return false;
    const clean = str.toLowerCase().replace(/[^a-z0-9]/g, '');
    return (
      clean.includes('admcledison') ||
      clean.includes('admcledson') ||
      clean.includes('clecio') ||
      clean.includes('cledisonoutlook') ||
      clean.includes('cledsonoutlook') ||
      clean.includes('1791633952871') ||
      clean === 'x9ltaz0ramtyopmzehvoytdavx2' ||
      clean === 'x9ltaz0ramtyopmzelhvoytdavx2' ||
      clean === 'usradmcledison' ||
      clean === 'tenantadmcledisongmailcom' ||
      clean === 'tenantadmcledisonoutlookcom'
    );
  };

  // Limpeza de cache local caso adm.cledson@gmail.com estivesse gravado
  try {
    const savedEmail = safeGetItem('driftpark_saved_email');
    if (savedEmail && isDeactivatedAccount(savedEmail)) {
      safeRemoveItem('driftpark_saved_email');
      safeRemoveItem('driftpark_saved_password');
    }
    const curUser = safeGetItem(STORAGE_KEYS.CURRENT_USER);
    if (curUser && curUser.includes('adm.cledson')) {
      safeRemoveItem(STORAGE_KEYS.CURRENT_USER);
    }
  } catch {}

  // 2. Users State: Carregado de forma resiliente preservando apenas os operadores reais cadastrados pelo cliente
  const [users, setUsers] = useState<UserProfile[]>(() => {
    let list: UserProfile[] = [];
    const saved = safeGetItem(STORAGE_KEYS.USERS);
    if (saved) {
      try {
        const parsed: UserProfile[] = JSON.parse(saved);
        list = parsed.filter((u) => !isMockEmail(u.email) && !isOperatorDeleted(u.email, u.id));
      } catch {}
    }

    // Carrega também de backups de operadores salvos por tenant/admin
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        for (let i = 0; i < window.localStorage.length; i++) {
          const key = window.localStorage.key(i);
          if (key && (key.startsWith('driftpark_operators_') || key.startsWith('driftpark_admin_operators_'))) {
            const ops: UserProfile[] = JSON.parse(safeGetItem(key) || '[]');
            for (const op of ops) {
              if (
                op &&
                op.email &&
                !isMockEmail(op.email) &&
                !isOperatorDeleted(op.email, op.id) &&
                !list.some((u) => u.email.toLowerCase() === op.email.toLowerCase())
              ) {
                list.push(op);
              }
            }
          }
        }
      }
    } catch {}

    // Inclui sempre os usuários e operadores iniciais caso não estejam deletados
    const initialNonDeleted = INITIAL_USERS.filter(
      (u) => !isMockEmail(u.email) && !isOperatorDeleted(u.email, u.id)
    );
    for (const initU of initialNonDeleted) {
      if (!list.some((u) => u.email.toLowerCase() === initU.email.toLowerCase())) {
        list.push(initU);
      }
    }

    return list;
  });

  // Usuário Autenticado Oficial adm_cledison@outlook.com
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    const saved = safeGetItem(STORAGE_KEYS.CURRENT_USER);
    if (saved) {
      try {
        const parsed: UserProfile = JSON.parse(saved);
        if (parsed && !isMockEmail(parsed.email)) {
          if (isAdmcledisonAccount(parsed.email)) {
            return {
              ...parsed,
              id: parsed.id || 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2',
              email: 'adm_cledison@outlook.com',
              name: parsed.name || 'Admcledison',
              role: 'admin',
              tenantId: 'tenant_adm_cledison_outlook_com',
              adminEmail: 'adm_cledison@outlook.com',
              adminName: 'Admcledison',
            };
          }
          return parsed;
        }
      } catch {
        // Ignora
      }
    }
    // Administrador oficial padrão reconhecido imediatamente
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
  });

  // 3. Vehicles State: Frota real carregada de forma resiliente do cache local e por tenant
  const [vehiclesState, setVehiclesState] = useState<Vehicle[]>(() => {
    try {
      const curTenant = safeGetItem(STORAGE_KEYS.CURRENT_TENANT) || 'tenant_adm_cledison_outlook_com';
      const tenantSaved = safeGetItem(`driftpark_vehicles_${curTenant}`);
      if (tenantSaved) {
        const parsed = JSON.parse(tenantSaved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const filtered = parsed.filter((v) => !isMockVehicle(v));
          if (filtered.length > 0) return filtered;
        }
      }
    } catch {}

    const saved = safeGetItem(STORAGE_KEYS.VEHICLES);
    if (!saved) return INITIAL_VEHICLES;
    try {
      const parsed: Vehicle[] = JSON.parse(saved);
      const filtered = Array.isArray(parsed) ? parsed.filter((v) => !isMockVehicle(v)) : [];
      return filtered.length > 0 ? filtered : INITIAL_VEHICLES;
    } catch {
      return INITIAL_VEHICLES;
    }
  });

  // 4. Rentals State: Corridas 100% reais, com histórico autoritativo inicial
  const [rentalsState, setRentalsState] = useState<Rental[]>(() => {
    const saved = safeGetItem(STORAGE_KEYS.RENTALS);
    if (!saved) return INITIAL_RENTALS;
    try {
      const parsed: Rental[] = JSON.parse(saved);
      const filtered = Array.isArray(parsed) ? parsed.filter((r) => !isMockRental(r)) : [];
      return filtered.length > 0 ? filtered : INITIAL_RENTALS;
    } catch {
      return INITIAL_RENTALS;
    }
  });

  // 5. Queue State: Fila 100% real
  const [queueState, setQueueState] = useState<QueueItem[]>(() => {
    const saved = safeGetItem(STORAGE_KEYS.QUEUE);
    if (!saved) return [];
    try {
      const parsed: QueueItem[] = JSON.parse(saved);
      return Array.isArray(parsed) ? parsed.filter((q) => !isMockQueue(q)) : [];
    } catch {
      return [];
    }
  });

  // UI state
  const [activeTab, setActiveTab] = useState<'inicio' | 'novo' | 'historico' | 'fila' | 'gestao' | 'master'>('inicio');
  const [prefilledQueueItem, setPrefilledQueueItem] = useState<QueueItem | null>(null);
  const isSuperAdmin = isSuperAdminEmail(currentUser?.email);

  useEffect(() => {
    if (!isSuperAdmin && activeTab === 'master') {
      setActiveTab('inicio');
    }
  }, [isSuperAdmin, activeTab]);

  // Super Admin & Billing Notifications state
  const [accountNotifications, setAccountNotifications] = useState<AccountNotification[]>([]);
  const [masterBillingConfig, setMasterBillingConfig] = useState<MasterBillingConfig>({
    pixKey: '',
    pixReceiverName: 'Michel Lima',
    defaultMonthlyPrice: 99.9,
    customReminderNote: '',
  });
  const [monitoredAccounts, setMonitoredAccounts] = useState<MonitoredAccountSummary[]>([]);
  const [loadingMonitoredAccounts, setLoadingMonitoredAccounts] = useState<boolean>(false);

  // Status de disponibilidade do Firestore na nuvem
  const [isFirestoreOnline, setIsFirestoreOnline] = useState<boolean>(() => getIsFirestoreAvailable());
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isAlarmMuted, setIsAlarmMuted] = useState(false);
  const toggleAlarmMute = () => setIsAlarmMuted((prev) => !prev);

  // Sincronização de horário de servidor para garantir consistência entre PC e Celular
  const serverTimeOffsetRef = React.useRef<number>(0);
  const getSynchronizedNow = React.useCallback(() => {
    return Date.now() + serverTimeOffsetRef.current;
  }, []);

  const [isQuotaExceeded, setIsQuotaExceeded] = useState<boolean>(() => getIsFirestoreQuotaExceeded());

  useEffect(() => {
    return subscribeFirestoreQuota((exceeded) => {
      setIsQuotaExceeded(exceeded);
    });
  }, []);

  const dismissQuotaWarning = () => {
    setIsQuotaExceeded(false);
  };

  const verifyFirestoreConnection = async () => {
    const res = await testAndVerifyFirestore();
    setIsFirestoreOnline(res.success);
    return res;
  };

  // Sync to LocalStorage com proteção total contra cota e falhas de disco
  useEffect(() => {
    safeSetItem(STORAGE_KEYS.TENANTS, JSON.stringify(allTenants));
  }, [allTenants]);

  useEffect(() => {
    safeSetItem(STORAGE_KEYS.CURRENT_TENANT, currentTenantId);
  }, [currentTenantId]);

  useEffect(() => {
    safeSetItem(STORAGE_KEYS.USERS, JSON.stringify(users));
    try {
      const ops = users.filter((u) => u.role === 'operador');
      if (ops.length > 0) {
        if (currentTenant?.id) {
          const tenantOps = ops.filter((u) => u.tenantId === currentTenant.id);
          safeSetItem(`driftpark_operators_${currentTenant.id}`, JSON.stringify(tenantOps));
        }
        if (currentUser?.email) {
          const adminOps = ops.filter(
            (u) => u.adminEmail === currentUser.email || u.tenantId === currentUser.tenantId
          );
          safeSetItem(`driftpark_admin_operators_${currentUser.email}`, JSON.stringify(adminOps));
        }
      }
    } catch {}
  }, [users, currentTenant?.id, currentUser?.email, currentUser?.tenantId]);

  // CHAVE PRIMÁRIA MULTI-TENANT BASEADA NO UID DO USUÁRIO AUTENTICADO
  const rawTenantKey = currentUser?.tenantId || currentTenantId || currentTenant?.id || 'tenant_drift_01';
  const activeTenantKey = isAdmcledisonAccount(rawTenantKey) || isAdmcledisonAccount(currentUser?.email) || isAdmcledisonAccount(currentUser?.adminEmail)
    ? 'tenant_adm_cledison_outlook_com'
    : rawTenantKey;

  useEffect(() => {
    if (currentUser) {
      safeSetItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(currentUser));
    } else {
      safeRemoveItem(STORAGE_KEYS.CURRENT_USER);
    }
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    if (Array.isArray(vehiclesState) && vehiclesState.length > 0) {
      const t = setTimeout(() => {
        safeSetItem(STORAGE_KEYS.VEHICLES, JSON.stringify(vehiclesState));
        if (activeTenantKey) {
          safeSetItem(`driftpark_vehicles_${activeTenantKey}`, JSON.stringify(vehiclesState));
        }
      }, 300);
      return () => clearTimeout(t);
    }
  }, [vehiclesState, activeTenantKey, currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    const t = setTimeout(() => {
      safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(rentalsState));
      if (activeTenantKey) {
        safeSetItem(`driftpark_rentals_${activeTenantKey}`, JSON.stringify(rentalsState));
      }
    }, 300);
    return () => clearTimeout(t);
  }, [rentalsState, activeTenantKey, currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    const t = setTimeout(() => {
      safeSetItem(STORAGE_KEYS.QUEUE, JSON.stringify(queueState));
    }, 300);
    return () => clearTimeout(t);
  }, [queueState, currentUser]);

  // Alarme sonoro contínuo e repetitivo de fim de corrida
  // Fica tocando periodicamente avisando o administrador ou operador que terminou
  // e só para quando a corrida for finalizada ou se o usuário silenciar temporariamente.
  const alertedRentalIdsRef = React.useRef<Set<string>>(new Set());
  const isAlarmMutedRef = React.useRef(isAlarmMuted);
  useEffect(() => {
    isAlarmMutedRef.current = isAlarmMuted;
  }, [isAlarmMuted]);

  useEffect(() => {
    const hasActiveRentals = rentalsState.some((r) => r.status === 'ativa');
    if (!hasActiveRentals) {
      return;
    }
    let tickCount = 0;
    const timer = setInterval(() => {
      const now = Date.now();
      const expiredActiveRentals = rentalsState.filter(
        (r) => r.status === 'ativa' && r.endTime <= now
      );

      if (expiredActiveRentals.length > 0) {
        let hasNewExpired = false;
        expiredActiveRentals.forEach((r) => {
          if (!alertedRentalIdsRef.current.has(r.id)) {
            alertedRentalIdsRef.current.add(r.id);
            hasNewExpired = true;
          }
        });

        tickCount++;
        // Toca imediatamente no 0:00 e repete a cada 5 segundos enquanto não finalizada
        if ((hasNewExpired || tickCount % 5 === 0) && !isAlarmMutedRef.current) {
          playTone('finish');
        }
      } else {
        tickCount = 0;
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [rentalsState]);

  const isItemInActiveTenant = (itemTenantId?: string, itemAdminEmail?: string, itemCreatedBy?: string, itemUid?: string): boolean => {
    if (!itemTenantId && !itemAdminEmail && !itemCreatedBy && !itemUid) return false;
    if (itemTenantId && isSameTenantId(itemTenantId, activeTenantKey)) return true;

    const cleanAdmin = (itemAdminEmail || '').toLowerCase().trim();
    const cleanCreatedBy = (itemCreatedBy || '').toLowerCase().trim();
    const cleanUid = (itemUid || '').trim();
    const cleanUser = (currentUser?.email || '').toLowerCase().trim();
    const cleanAdminOfUser = (currentUser?.adminEmail || '').toLowerCase().trim();

    // Correspondência universal: se o e-mail do admin ou criador coincidir, pertence ao mesmo estabelecimento
    if (cleanUser && (cleanAdmin === cleanUser || cleanCreatedBy === cleanUser)) return true;
    if (cleanAdminOfUser && (cleanAdmin === cleanAdminOfUser || cleanCreatedBy === cleanAdminOfUser)) return true;
    if (currentUser?.id && cleanUid && cleanUid === currentUser.id) return true;

    if (
      activeTenantKey === 'tenant_adm_cledison_outlook_com' ||
      activeTenantKey === 'tenant_admcledison_gmail_com' ||
      isAdmcledisonAccount(activeTenantKey) ||
      isAdmcledisonAccount(currentUser?.email) ||
      isAdmcledisonAccount(currentUser?.tenantId) ||
      cleanUser === 'carollimap1993@gmail.com'
    ) {
      if (itemTenantId && (isAdmcledisonAccount(itemTenantId) || itemTenantId === 'tenant_adm_cledison_outlook_com' || itemTenantId === 'tenant_admcledison_gmail_com')) return true;
      if (isAdmcledisonAccount(cleanAdmin) || isAdmcledisonAccount(cleanCreatedBy)) return true;
      if (cleanUid === 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2' || cleanUid === 'usr_admcledison') return true;
      if (cleanAdmin && (cleanAdmin === cleanUser || cleanAdmin === cleanAdminOfUser || cleanAdmin === 'carollimap1993@gmail.com' || cleanAdmin === 'adm_cledison@outlook.com' || cleanAdmin === 'admcledison@gmail.com')) return true;
      if (cleanCreatedBy && (cleanCreatedBy === cleanUser || cleanCreatedBy === cleanAdminOfUser || cleanCreatedBy === 'carollimap1993@gmail.com' || cleanCreatedBy === 'adm_cledison@outlook.com' || cleanCreatedBy === 'admcledison@gmail.com')) return true;
      return true;
    }
    return isSameTenantId(itemTenantId, activeTenantKey);
  };

  // STRICT MULTI-TENANT FILTERING COM PROTEÇÃO TOTAL CONTRA NULOS E DADOS FICTÍCIOS
  const vehicles = React.useMemo(() => {
    return (Array.isArray(vehiclesState) ? vehiclesState : []).filter(
      (v) => v && v.id && !isMockVehicle(v) && isItemInActiveTenant(v.tenantId, (v as any).adminEmail, (v as any).createdBy, (v as any).adminUid)
    );
  }, [vehiclesState, activeTenantKey, currentUser?.email, currentUser?.adminEmail, currentUser?.id]);

  const rentals = React.useMemo(() => {
    return (Array.isArray(rentalsState) ? rentalsState : []).filter(
      (r) => r && r.id && !isMockRental(r) && !(r as any).isDeleted && !(r as any).isMock && isItemInActiveTenant(r.tenantId, r.adminEmail, (r as any).createdBy, (r as any).adminUid)
    );
  }, [rentalsState, activeTenantKey, currentUser?.email, currentUser?.adminEmail, currentUser?.id]);

  const queue = React.useMemo(() => {
    return (Array.isArray(queueState) ? queueState : []).filter(
      (q) => q && q.id && !isMockQueue(q) && isItemInActiveTenant(q.tenantId, (q as any).adminEmail, (q as any).createdBy, (q as any).adminUid)
    );
  }, [queueState, activeTenantKey, currentUser?.email, currentUser?.adminEmail, currentUser?.id]);

  // =========================================================================
  // 1. SINCRONIZAÇÃO DIRETA COM O FIREBASE CLOUD DATABASE (FIRESTORE + API NUVEM)
  // Puxa veículos, corridas, fila, equipe e preços diretamente da nuvem
  // =========================================================================
  const cloudPullCompletedForTenantRef = React.useRef<string | null>(null);
  const tenantExistsInCloudRef = React.useRef<Set<string>>(new Set());

  const pullFromFirestoreDirectly = async (targetTenantKey?: string, userOverride?: UserProfile | null) => {
    const tenantKey = targetTenantKey || activeTenantKey;
    if (!tenantKey) return;
    setIsSyncing(true);

    const effectiveUser = userOverride !== undefined ? userOverride : currentUser;

    try {
      const cleanUserEmail = (effectiveUser?.email || '').toLowerCase().trim();
      const userAdminEmail = (effectiveUser?.adminEmail || '').toLowerCase().trim();
      const isMichel =
        cleanUserEmail === 'michel.lima20000@gmail.com' ||
        cleanUserEmail === 'michel.lima2000@gmail.com' ||
        cleanUserEmail === 'michellimasilva979@gmail.com' ||
        cleanUserEmail === 'michelsilvallima123@gmail.com' ||
        tenantKey === 'tenant_drift_01';
      const isCurrentAdmcledison =
        isAdmcledisonAccount(cleanUserEmail) ||
        isAdmcledisonAccount(userAdminEmail) ||
        isAdmcledisonAccount(tenantKey);

      // 1. CARREGA DA NUVEM (API REST DO SERVIDOR EM NUVEM)
      const cloudApiData = await fetchTenantCloudData(tenantKey).catch(() => null);
      const apiDeletedIds: string[] = Array.isArray(cloudApiData?.deletedRentalIds)
        ? cloudApiData.deletedRentalIds
        : [];
      const localDeletedSet = getDeletedRentalIds();
      apiDeletedIds.forEach((id) => {
        localDeletedSet.add(id);
        markRentalAsDeleted(id);
      });

      if (cloudApiData) {
        if (cloudApiData.pricing) {
          tenantExistsInCloudRef.current.add(tenantKey);
        }
        if (Array.isArray(cloudApiData.vehicles) && cloudApiData.vehicles.length > 0) {
          setVehiclesState((prev) => {
            const { merged } = mergeVehicles(prev, cloudApiData.vehicles, tenantKey);
            safeSetItem(STORAGE_KEYS.VEHICLES, JSON.stringify(merged));
            safeSetItem(`driftpark_vehicles_${tenantKey}`, JSON.stringify(merged));
            return merged;
          });
        }
        if (Array.isArray(cloudApiData.rentals) && cloudApiData.rentals.length > 0) {
          setRentalsState((prev) => {
            const { merged } = mergeRentals(prev, cloudApiData.rentals, tenantKey, apiDeletedIds);
            safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(merged));
            safeSetItem(`driftpark_rentals_${tenantKey}`, JSON.stringify(merged));
            return merged;
          });
        }
      }

      // 2. CONSULTAS AO FIRESTORE: busca completa (incluindo aliases e adminEmail/adminUid do adm_cledison)
      const snapVeiculosList: any[] = [];
      const snapCorridasList: any[] = [];
      const snapFilaList: any[] = [];
      const snapUsersList: any[] = [];
      const tenantDocList: any[] = [];

      try {
        const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 10000));
        const withTimeout = (p: Promise<any>) => Promise.race([p, timeoutPromise]).catch(() => null);

        if (isCurrentAdmcledison) {
          const [
            vAlias,
            vAdminEmail,
            vAdminUid,
            rAlias,
            rAdminEmail,
            rAdminUid,
            qAlias,
            qAdminEmail,
            uAlias,
            uAdminEmail,
            uaAlias,
            uaAdminEmail,
            tPrimary,
            tGmail1,
            tGmail2,
            tUid,
          ] = await Promise.all([
            withTimeout(getDocs(query(collection(db, 'veiculos'), where('tenantId', 'in', ADM_TENANT_ALIASES)))),
            withTimeout(getDocs(query(collection(db, 'veiculos'), where('adminEmail', '==', 'adm_cledison@outlook.com')))),
            withTimeout(getDocs(query(collection(db, 'veiculos'), where('adminUid', '==', 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2')))),
            withTimeout(getDocs(query(collection(db, 'corridas'), where('tenantId', 'in', ADM_TENANT_ALIASES), limit(1000)))),
            withTimeout(getDocs(query(collection(db, 'corridas'), where('adminEmail', '==', 'adm_cledison@outlook.com'), limit(1000)))),
            withTimeout(getDocs(query(collection(db, 'corridas'), where('adminUid', '==', 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2'), limit(1000)))),
            withTimeout(getDocs(query(collection(db, 'fila'), where('tenantId', 'in', ADM_TENANT_ALIASES)))),
            withTimeout(getDocs(query(collection(db, 'fila'), where('adminEmail', '==', 'adm_cledison@outlook.com')))),
            withTimeout(getDocs(query(collection(db, 'users'), where('tenantId', 'in', ADM_TENANT_ALIASES)))),
            withTimeout(getDocs(query(collection(db, 'users'), where('adminEmail', '==', 'adm_cledison@outlook.com')))),
            withTimeout(getDocs(query(collection(db, 'usuarios'), where('tenantId', 'in', ADM_TENANT_ALIASES)))),
            withTimeout(getDocs(query(collection(db, 'usuarios'), where('adminEmail', '==', 'adm_cledison@outlook.com')))),
            withTimeout(getDoc(doc(db, 'tenants', tenantKey))),
            withTimeout(getDoc(doc(db, 'tenants', 'tenant_admcledison_gmail_com'))),
            withTimeout(getDoc(doc(db, 'tenants', 'tenant_adm_cledison_gmail_com'))),
            withTimeout(getDoc(doc(db, 'tenants', 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2'))),
          ]);
          [vAlias, vAdminEmail, vAdminUid].forEach((s) => s && snapVeiculosList.push(s));
          [rAlias, rAdminEmail, rAdminUid].forEach((s) => s && snapCorridasList.push(s));
          [qAlias, qAdminEmail].forEach((s) => s && snapFilaList.push(s));
          [uAlias, uAdminEmail, uaAlias, uaAdminEmail].forEach((s) => s && snapUsersList.push(s));
          [tPrimary, tGmail1, tGmail2, tUid].forEach((d) => d && tenantDocList.push(d));
        } else {
          const [snapVeiculos, snapCorridas, snapFila, tenantDoc, snapUsers, snapUsuarios] = await Promise.all([
            withTimeout(getDocs(query(collection(db, 'veiculos'), where('tenantId', '==', tenantKey)))),
            withTimeout(getDocs(query(collection(db, 'corridas'), where('tenantId', '==', tenantKey), limit(1000)))),
            withTimeout(getDocs(query(collection(db, 'fila'), where('tenantId', '==', tenantKey)))),
            withTimeout(getDoc(doc(db, 'tenants', tenantKey))),
            withTimeout(getDocs(query(collection(db, 'users'), where('tenantId', '==', tenantKey)))),
            withTimeout(getDocs(query(collection(db, 'usuarios'), where('tenantId', '==', tenantKey)))),
          ]);
          if (snapVeiculos) snapVeiculosList.push(snapVeiculos);
          if (snapCorridas) snapCorridasList.push(snapCorridas);
          if (snapFila) snapFilaList.push(snapFila);
          if (snapUsers) snapUsersList.push(snapUsers);
          if (snapUsuarios) snapUsersList.push(snapUsuarios);
          if (tenantDoc) tenantDocList.push(tenantDoc);
        }
      } catch (err) {
        console.warn('[Firestore] Aviso na consulta inicial de dados:', err);
      }

      // 3. VEÍCULOS / FROTA
      const foundVehiclesMap = new Map<string, Vehicle>();
      const isVehicleMatch = (d: any): boolean => {
        if (!d) return false;
        const vTenant = d.tenantId || '';
        const adminEmail = (d.adminEmail || d.createdBy || '').toLowerCase().trim();

        if (isSameTenantId(vTenant, tenantKey)) return true;
        if (cleanUserEmail && (adminEmail === cleanUserEmail || d.createdBy?.toLowerCase() === cleanUserEmail || (isCurrentAdmcledison && isAdmcledisonAccount(adminEmail)))) return true;
        if (userAdminEmail && (adminEmail === userAdminEmail || d.createdBy?.toLowerCase() === userAdminEmail || (isCurrentAdmcledison && isAdmcledisonAccount(adminEmail)))) return true;
        if (isCurrentAdmcledison && (isAdmcledisonAccount(vTenant) || isAdmcledisonAccount(adminEmail) || d.adminUid === 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2')) return true;
        if (isMichel) return true;
        return false;
      };

      const processVehDoc = (docSnap: any) => {
        const d = docSnap?.data ? docSnap.data() : docSnap;
        if (!d || !isVehicleMatch(d)) return;

        const vehId = docSnap.id || d.id;
        if (!vehId) return;
        const prevFound = foundVehiclesMap.get(vehId);
        const veh: Vehicle = {
          id: vehId,
          tenantId: tenantKey,
          name: d.name || prevFound?.name || 'Veículo',
          code: d.code || prevFound?.code || '#01',
          category: d.category || prevFound?.category || 'DRIFT',
          status: d.status || prevFound?.status || 'disponivel',
          batteryLevel: typeof d.batteryLevel === 'number' ? d.batteryLevel : (prevFound?.batteryLevel ?? 100),
          totalRuns: Math.max(typeof d.totalRuns === 'number' ? d.totalRuns : 0, prevFound?.totalRuns ?? 0),
          activeRentalId: d.activeRentalId || prevFound?.activeRentalId || undefined,
          imageUrl: d.imageUrl || prevFound?.imageUrl || undefined,
        };
        if (!isMockVehicle(veh)) {
          foundVehiclesMap.set(veh.id, veh);
        }
      };

      snapVeiculosList.forEach((snap) => snap?.forEach?.(processVehDoc));
      if (cloudApiData && Array.isArray(cloudApiData.vehicles)) {
        cloudApiData.vehicles.forEach(processVehDoc);
      }

      const cloudVehicles = Array.from(foundVehiclesMap.values());
      const finalVehicles = cloudVehicles.length > 0
        ? cloudVehicles
        : (vehiclesState.length > 0 ? vehiclesState : getDefaultFleet(tenantKey));

      // 4. CORRIDAS / HISTÓRICO COM ISOLAMENTO MULTI-TENANT ESTRITO
      const foundRentalsMap = new Map<string, Rental>();
      const isRentalMatch = (d: any): boolean => {
        if (!d || d.isDeleted || d.isMock) return false;
        if (isMockRental(d)) return false;

        const rTenant = (d.tenantId || '').trim();
        const rAdminEmail = (d.adminEmail || d.ownerEmail || '').toLowerCase().trim();
        const rCreatedBy = (d.createdBy || '').toLowerCase().trim();
        const rUid = (d.adminUid || d.ownerUid || '').trim();

        if (isCurrentAdmcledison) {
          return (
            rAdminEmail === 'adm_cledison@outlook.com' ||
            rCreatedBy === 'adm_cledison@outlook.com' ||
            rUid === 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2' ||
            isAdmcledisonAccount(rTenant) ||
            isAdmcledisonAccount(rAdminEmail) ||
            isSameTenantId(rTenant, tenantKey)
          );
        }

        if (isSameTenantId(rTenant, tenantKey)) return true;
        if (cleanUserEmail && (rAdminEmail === cleanUserEmail || rCreatedBy === cleanUserEmail)) return true;
        if (userAdminEmail && (rAdminEmail === userAdminEmail || rCreatedBy === userAdminEmail)) return true;
        if (isMichel) return true;
        return false;
      };

      const processRentalDoc = (docSnap: any) => {
        const d = docSnap?.data ? docSnap.data() : docSnap;
        if (!d || !isRentalMatch(d)) return;

        const rId = docSnap.id || d.id;
        if (!rId || localDeletedSet.has(rId)) return;

        const rent: Rental = {
          id: rId,
          tenantId: tenantKey,
          vehicleId: d.vehicleId,
          vehicleName: d.vehicleName,
          vehicleCode: d.vehicleCode,
          vehicleCategory: d.vehicleCategory,
          vehicleImageUrl: d.vehicleImageUrl,
          customerName: d.customerName || 'Piloto',
          customerPhone: d.customerPhone || '-',
          durationMinutes: d.durationMinutes || 10,
          amount: Number(d.amount) || 0,
          paymentMethod: d.paymentMethod || 'PIX',
          paymentStatus: d.paymentStatus || 'PAGO',
          mode: d.mode || 'LIVRE',
          startTime: d.startTime || d.createdAt || Date.now(),
          endTime: d.endTime || Date.now(),
          status: d.status || 'concluida',
          remainingTimeMs: d.remainingTimeMs,
          pausedAt: d.pausedAt,
          pauseReason: d.pauseReason,
          operatorId: d.operatorId,
          operatorName: d.operatorName,
          createdAt: d.createdAt || d.startTime || Date.now(),
          notes: d.notes,
          isManualPastEntry: d.isManualPastEntry,
          isNightClosure: d.isNightClosure,
          closureDetails: d.closureDetails,
          adminEmail: d.adminEmail || (isCurrentAdmcledison ? 'adm_cledison@outlook.com' : cleanUserEmail),
          adminUid: d.adminUid || (isCurrentAdmcledison ? 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2' : undefined),
        };
        if (!isMockRental(rent) && !(d as any).isDeleted && !(d as any).isMock) {
          foundRentalsMap.set(rent.id, rent);
        }
      };

      snapCorridasList.forEach((snap) => snap?.forEach?.(processRentalDoc));
      if (cloudApiData && Array.isArray(cloudApiData.rentals)) {
        cloudApiData.rentals.forEach(processRentalDoc);
      }

      const cloudRentals = Array.from(foundRentalsMap.values()).sort(
        (a, b) => (b.createdAt || b.startTime || 0) - (a.createdAt || a.startTime || 0)
      );

      let mergedRentalsForReconcile: Rental[] = cloudRentals;
      setRentalsState((prev) => {
        const { merged } = mergeRentals(prev, cloudRentals, tenantKey, apiDeletedIds);
        mergedRentalsForReconcile = merged;
        safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(merged));
        safeSetItem(`driftpark_rentals_${tenantKey}`, JSON.stringify(merged));
        return merged;
      });

      // Atualiza veículos e reconcilia status (em_uso / disponivel) com corridas ativas/pausadas
      const activeVehicleRentalMap = new Map<string, string>();
      mergedRentalsForReconcile.forEach((r) => {
        if ((r.status === 'ativa' || r.status === 'pausada') && r.vehicleId) {
          activeVehicleRentalMap.set(r.vehicleId, r.id);
        }
      });

      setVehiclesState((prev) => {
        const basePrev = cloudVehicles.length > 0 ? prev.filter((v) => !isMockVehicle(v)) : prev;
        const { merged } = mergeVehicles(basePrev, finalVehicles, tenantKey);
        const reconciled = merged.map((v) => {
          const activeRentId = activeVehicleRentalMap.get(v.id);
          if (activeRentId) {
            return { ...v, status: 'em_uso' as VehicleStatus, activeRentalId: activeRentId };
          }
          if (v.status === 'em_uso') {
            return { ...v, status: 'disponivel' as VehicleStatus, activeRentalId: undefined };
          }
          return v;
        });
        safeSetItem(STORAGE_KEYS.VEHICLES, JSON.stringify(reconciled));
        safeSetItem(`driftpark_vehicles_${tenantKey}`, JSON.stringify(reconciled));
        return reconciled;
      });

      // 5. FILA DE ESPERA
      const foundQueueMap = new Map<string, QueueItem>();
      const isQueueMatch = (d: any): boolean => {
        if (!d) return false;
        const qTenant = d.tenantId || '';
        const qAdminEmail = (d.adminEmail || d.createdBy || '').toLowerCase().trim();

        if (isSameTenantId(qTenant, tenantKey)) return true;
        if (cleanUserEmail && (qAdminEmail === cleanUserEmail || d.createdBy?.toLowerCase() === cleanUserEmail || (isCurrentAdmcledison && isAdmcledisonAccount(qAdminEmail)))) return true;
        if (userAdminEmail && (qAdminEmail === userAdminEmail || d.createdBy?.toLowerCase() === userAdminEmail || (isCurrentAdmcledison && isAdmcledisonAccount(qAdminEmail)))) return true;
        if (isCurrentAdmcledison && (isAdmcledisonAccount(qTenant) || isAdmcledisonAccount(qAdminEmail))) return true;
        if (isMichel) return true;
        return false;
      };

      const processQueueDoc = (docSnap: any) => {
        const d = docSnap?.data ? docSnap.data() : docSnap;
        if (!d || !isQueueMatch(d)) return;

        const qId = docSnap.id || d.id;
        if (!qId) return;
        const item: QueueItem = {
          id: qId,
          tenantId: tenantKey,
          customerName: d.customerName || 'Cliente',
          customerPhone: d.customerPhone || '',
          categoryDesired: d.categoryDesired || d.category || 'DRIFT',
          durationMinutes: d.durationMinutes || 10,
          addedAt: d.addedAt || d.createdAt || Date.now(),
          notes: d.notes,
          status: d.status || 'aguardando',
        };
        if (!isMockQueue(item)) {
          foundQueueMap.set(item.id, item);
        }
      };

      snapFilaList.forEach((snap) => snap?.forEach?.(processQueueDoc));
      if (cloudApiData && Array.isArray(cloudApiData.queue)) {
        cloudApiData.queue.forEach(processQueueDoc);
      }

      const cloudQueue = Array.from(foundQueueMap.values()).sort(
        (a, b) => (a.addedAt || 0) - (b.addedAt || 0)
      );
      setQueueState((prev) => {
        const { merged } = mergeQueue(prev, cloudQueue, tenantKey);
        safeSetItem(STORAGE_KEYS.QUEUE, JSON.stringify(merged));
        return merged;
      });

      // 6. CONFIGURAÇÃO / PREÇOS DO TENANT
      const existingTenantDocs = tenantDocList.filter((d) => d && d.exists && d.exists());
      const primaryFsDoc = existingTenantDocs.find((d) => d.id === tenantKey && d.data()?.pricing) ||
        existingTenantDocs.find((d) => d.data()?.pricing) ||
        existingTenantDocs[0];
      const fsTenantData = primaryFsDoc?.data ? primaryFsDoc.data() : null;
      const fsUpdatedAt = Number(fsTenantData?.updatedAt || 0);
      const apiUpdatedAt = Number(cloudApiData?.updatedAt || 0);

      const resolvedCloudPricing =
        fsTenantData?.pricing && (!cloudApiData?.pricing || fsUpdatedAt >= apiUpdatedAt)
          ? fsTenantData.pricing
          : (cloudApiData?.pricing || fsTenantData?.pricing);

      if (fsTenantData || cloudApiData?.pricing || cloudApiData?.planExpiresAt) {
        tenantExistsInCloudRef.current.add(tenantKey);
        const normalizedPricing = resolvedCloudPricing ? normalizePricingMap(resolvedCloudPricing) : undefined;
        const resolvedOwnerEmail = fsTenantData?.ownerEmail || cloudApiData?.ownerEmail;
        const resolvedOwnerName = fsTenantData?.ownerName || cloudApiData?.ownerName;
        const resolvedExpiresAt = fsUpdatedAt >= apiUpdatedAt
          ? (fsTenantData?.planExpiresAt || cloudApiData?.planExpiresAt)
          : (cloudApiData?.planExpiresAt || fsTenantData?.planExpiresAt);
        const resolvedSuspended = fsUpdatedAt >= apiUpdatedAt
          ? (fsTenantData?.isSuspended ?? cloudApiData?.isSuspended ?? false)
          : (cloudApiData?.isSuspended ?? fsTenantData?.isSuspended ?? false);
        const resolvedActive = !resolvedSuspended && (fsTenantData?.active !== false && cloudApiData?.active !== false);

        setAllTenants((prev) => {
          const exists = prev.some((t) => t.id === tenantKey);
          if (exists) {
            return prev.map((t) =>
              t.id === tenantKey
                ? {
                    ...t,
                    name: fsTenantData?.name || cloudApiData?.name || t.name,
                    city: fsTenantData?.city || cloudApiData?.city || t.city,
                    pricing: normalizedPricing || t.pricing,
                    ownerEmail: resolvedOwnerEmail || t.ownerEmail,
                    ownerName: resolvedOwnerName || t.ownerName,
                    active: resolvedActive,
                    isSuspended: resolvedSuspended,
                    planExpiresAt: resolvedExpiresAt || t.planExpiresAt,
                    subscriptionStatus: fsTenantData?.subscriptionStatus || cloudApiData?.subscriptionStatus || t.subscriptionStatus,
                    lastPaymentAt: fsTenantData?.lastPaymentAt || cloudApiData?.lastPaymentAt || t.lastPaymentAt,
                    lastPaymentAmount: fsTenantData?.lastPaymentAmount || cloudApiData?.lastPaymentAmount || t.lastPaymentAmount,
                  }
                : t
            );
          }
          return [
            ...prev,
            {
              id: tenantKey,
              name: fsTenantData?.name || cloudApiData?.name || 'DRIFT PARK',
              city: fsTenantData?.city || cloudApiData?.city || 'Pista Principal',
              document: fsTenantData?.document || '00.000.000/0001-00',
              active: resolvedActive,
              isSuspended: resolvedSuspended,
              ownerEmail: resolvedOwnerEmail,
              ownerName: resolvedOwnerName,
              planExpiresAt: resolvedExpiresAt,
              subscriptionStatus: fsTenantData?.subscriptionStatus || cloudApiData?.subscriptionStatus,
              lastPaymentAt: fsTenantData?.lastPaymentAt || cloudApiData?.lastPaymentAt,
              lastPaymentAmount: fsTenantData?.lastPaymentAmount || cloudApiData?.lastPaymentAmount,
              pricing: normalizedPricing || { ...DEFAULT_PRICING },
            },
          ];
        });
      } else if (isCurrentAdmcledison) {
        const defaultTenantObj: Tenant = {
          id: 'tenant_adm_cledison_outlook_com',
          name: 'DRIFT PARK',
          city: 'Pista Principal',
          document: '00.000.000/0001-00',
          active: true,
          pricing: { ...DEFAULT_PRICING },
        };
        setAllTenants((prev) => {
          if (prev.some((t) => t.id === defaultTenantObj.id)) return prev;
          return [...prev, defaultTenantObj];
        });
      }

      // 7. OPERADORES / EQUIPE VINCULADA AO ADMINISTRADOR
      const foundUsersMap = new Map<string, UserProfile>();
      const isUserMatch = (d: any): boolean => {
        if (!d) return false;
        const uTenant = d.tenantId || '';
        const email = (d.email || '').toLowerCase().trim();
        const dAdminEmail = (d.adminEmail || d.createdBy || '').toLowerCase().trim();
        if (!email || isMockEmail(email)) return false;
        if (isOperatorDeleted(email, d.id)) return false;

        if (isSameTenantId(uTenant, tenantKey)) return true;
        if (cleanUserEmail && (dAdminEmail === cleanUserEmail || email === cleanUserEmail || (isCurrentAdmcledison && isAdmcledisonAccount(dAdminEmail)))) return true;
        if (userAdminEmail && (dAdminEmail === userAdminEmail || email === userAdminEmail || (isCurrentAdmcledison && isAdmcledisonAccount(dAdminEmail)))) return true;
        if (isCurrentAdmcledison && (isAdmcledisonAccount(uTenant) || isAdmcledisonAccount(dAdminEmail) || isAdmcledisonAccount(email))) return true;
        if (isMichel) return true;
        return false;
      };

      const processUserDoc = (docSnap: any) => {
        const d = docSnap?.data ? docSnap.data() : docSnap;
        if (!d || !isUserMatch(d)) return;

        const email = (d.email || '').toLowerCase().trim();
        const existing = foundUsersMap.get(email);
        foundUsersMap.set(email, {
          id: docSnap.id || d.id || existing?.id || `usr_${email.replace(/[^a-zA-Z0-9]/g, '_')}`,
          name: d.name || existing?.name || email.split('@')[0],
          email,
          role: d.role === 'admin' ? 'admin' : 'operador',
          tenantId: tenantKey,
          phone: d.phone || existing?.phone,
          createdAt: d.createdAt || existing?.createdAt || Date.now(),
          adminEmail: d.adminEmail || d.createdBy || existing?.adminEmail,
          adminName: d.adminName || existing?.adminName,
          createdBy: d.createdBy || existing?.createdBy,
          savedPassword: d.savedPassword || existing?.savedPassword,
        });
      };

      snapUsersList.forEach((snap) => snap?.forEach?.(processUserDoc));
      if (cloudApiData && Array.isArray(cloudApiData.users)) {
        cloudApiData.users.forEach(processUserDoc);
      }

      if (isCurrentAdmcledison) {
        if (!foundUsersMap.has('adm_cledison@outlook.com')) {
          foundUsersMap.set('adm_cledison@outlook.com', {
            id: 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2',
            name: 'Admcledison',
            email: 'adm_cledison@outlook.com',
            role: 'admin',
            tenantId: 'tenant_adm_cledison_outlook_com',
            adminEmail: 'adm_cledison@outlook.com',
            adminName: 'Admcledison',
            createdAt: 1791926468433,
            savedPassword: '123456',
          });
        }

        if (!foundUsersMap.has('carollimap1993@gmail.com') && !isOperatorDeleted('carollimap1993@gmail.com')) {
          foundUsersMap.set('carollimap1993@gmail.com', {
            id: 'JBLyrtB5y3cSN8Xll1vypnxAGK02',
            name: 'carollimap1993',
            email: 'carollimap1993@gmail.com',
            role: 'operador',
            tenantId: 'tenant_adm_cledison_outlook_com',
            adminEmail: 'adm_cledison@outlook.com',
            adminName: 'Admcledison',
            createdAt: 1792066542795,
            savedPassword: '123456',
          });
        }
      }

      if (foundUsersMap.size > 0 || users.length > 0) {
        const cloudUsers = Array.from(foundUsersMap.values());
        setUsers((prev) => {
          const { merged } = mergeUsers(prev, cloudUsers);
          return merged;
        });
      }

      markFirestoreAvailable();
      setIsFirestoreOnline(true);
    } catch (err) {
      console.warn('Aviso ao sincronizar do Firestore:', err);
    } finally {
      cloudPullCompletedForTenantRef.current = tenantKey;
      setIsSyncing(false);
    }
  };

  // Carregamento sob demanda do Histórico / Relatórios com cache inteligente (evita consumo desnecessário)
  const lastHistorySyncRef = React.useRef<number>(0);
  const loadHistoryFromCloud = async (force = false) => {
    const now = Date.now();
    if (!force && now - lastHistorySyncRef.current < 60000) {
      return; // Já consultado recentemente (menos de 60s)
    }
    lastHistorySyncRef.current = now;

    try {
      // 1. Busca primeiro no servidor em nuvem
      const cData = await fetchTenantCloudData(activeTenantKey);
      if (cData && Array.isArray(cData.rentals) && cData.rentals.length > 0) {
        setRentalsState((prev) => {
          const { merged } = mergeRentals(prev, cData.rentals, activeTenantKey);
          safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(merged));
          return merged;
        });
      }

      // 2. Se o Firestore estiver operacional, busca todas as corridas recentes (limit 1000)
      if (!getIsFirestoreQuotaExceeded()) {
        const q = query(
          collection(db, 'corridas'),
          where('tenantId', '==', activeTenantKey),
          limit(1000)
        );
        const snap = await getDocs(q);
        const cloudItems: Rental[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && !isMockRental(d) && !d.isDeleted && !d.isMock) {
            cloudItems.push({
              id: docSnap.id || d.id,
              tenantId: activeTenantKey,
              vehicleId: d.vehicleId,
              vehicleName: d.vehicleName,
              vehicleCode: d.vehicleCode,
              vehicleCategory: d.vehicleCategory,
              vehicleImageUrl: d.vehicleImageUrl,
              customerName: d.customerName || 'Piloto',
              customerPhone: d.customerPhone || '-',
              durationMinutes: d.durationMinutes || 10,
              amount: d.amount || 0,
              paymentMethod: d.paymentMethod || 'PIX',
              paymentStatus: d.paymentStatus || 'PAGO',
              mode: d.mode || 'LIVRE',
              startTime: d.startTime || d.createdAt || Date.now(),
              endTime: d.endTime || Date.now(),
              status: d.status || 'concluida',
              remainingTimeMs: d.remainingTimeMs,
              pausedAt: d.pausedAt,
              pauseReason: d.pauseReason,
              operatorId: d.operatorId,
              operatorName: d.operatorName,
              createdAt: d.createdAt || d.startTime || Date.now(),
              notes: d.notes,
              isManualPastEntry: d.isManualPastEntry,
              isNightClosure: d.isNightClosure,
              closureDetails: d.closureDetails,
            });
          }
        });
        if (cloudItems.length > 0) {
          setRentalsState((prev) => {
            const { merged } = mergeRentals(prev, cloudItems, activeTenantKey);
            safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(merged));
            return merged;
          });
        }
      }
    } catch (err) {
      console.warn('Aviso ao carregar histórico sob demanda:', err);
    }
  };

  // Carrega histórico sob demanda quando o usuário acessa as abas de Histórico ou Gestão
  useEffect(() => {
    if (activeTab === 'historico' || activeTab === 'gestao') {
      loadHistoryFromCloud();
    }
  }, [activeTab]);

  // Sincronização manual imediata disparada pelo usuário
  const syncWithCloudNow = async () => {
    setIsSyncing(true);
    try {
      await reconcilePendingWrites();
      await flushPendingWrites();
      await pullFromFirestoreDirectly(activeTenantKey, currentUser);
      await loadHistoryFromCloud(true);
      const cData = await fetchTenantCloudData(activeTenantKey);
      if (cData) {
        if (Array.isArray(cData.vehicles) && cData.vehicles.length > 0) {
          setVehiclesState((prev) => {
            const { merged } = mergeVehicles(prev, cData.vehicles, activeTenantKey);
            return merged;
          });
        }
        if (Array.isArray(cData.rentals) && cData.rentals.length > 0) {
          setRentalsState((prev) => {
            const { merged } = mergeRentals(prev, cData.rentals, activeTenantKey);
            return merged;
          });
        }
        if (Array.isArray(cData.queue) && cData.queue.length > 0) {
          setQueueState((prev) => {
            const { merged } = mergeQueue(prev, cData.queue, activeTenantKey);
            return merged;
          });
        }
      }
    } finally {
      setIsSyncing(false);
      playTone('click');
    }
  };

  // Reconciliação imediata de operações pendentes ao abrir o sistema
  useEffect(() => {
    reconcilePendingWrites().catch(() => {});
  }, []);

  // Carga inicial e re-fetch automático sempre que o usuário logar ou mudar de sessão/tenant
  useEffect(() => {
    if (currentUser && activeTenantKey) {
      pullFromFirestoreDirectly(activeTenantKey, currentUser);
    }
  }, [currentUser?.id, currentUser?.tenantId, activeTenantKey]);

  // =========================================================================
  // 2. SINCRONIZAÇÃO EM TEMPO REAL: AUTH STATE DO FIREBASE COM PERSISTÊNCIA LOCAL
  // =========================================================================
  useEffect(() => {
    // Força o Firebase a lembrar do usuário e do histórico localmente
    const rememberMe = safeGetItem('driftpark_remember_me');
    const savedEmail = safeGetItem('driftpark_saved_email');
    const savedPassword = safeGetItem('driftpark_saved_password');

    setPersistence(auth, browserLocalPersistence)
      .then(() => {
        if (rememberMe !== 'false' && savedEmail && savedPassword && !auth.currentUser) {
          return signInWithEmailAndPassword(auth, savedEmail, savedPassword).catch((err) => {
            if (err?.code === 'auth/user-not-found' || err?.code === 'auth/invalid-credential') {
              return createUserWithEmailAndPassword(auth, savedEmail, savedPassword).catch(() => null);
            }
          });
        }
      })
      .catch((error) => {
        console.error("Erro na persistência do Firebase Auth:", error?.message);
      });

    const unsubscribeAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        const uid = firebaseUser.uid;
        const email = (firebaseUser.email || '').toLowerCase().trim();
        const isMichel =
          email === 'michel.lima20000@gmail.com' ||
          email === 'michel.lima2000@gmail.com' ||
          email === 'michellimasilva979@gmail.com' ||
          email === 'michelsilvallima123@gmail.com';
        const isAdmcledison = isAdmcledisonAccount(email);
        const canonicalTenant = isMichel
          ? 'tenant_drift_01'
          : isAdmcledison
          ? 'tenant_adm_cledison_outlook_com'
          : `tenant_${email.replace(/[^a-zA-Z0-9]/g, '_')}`;

        // 1. Resolução paralela rápida da conta no Firebase e Servidor (máx 800ms)
        const [cloudApiUser, cloudProfile] = await Promise.all([
          email ? findUserInCloudByEmail(email).catch(() => null) : Promise.resolve(null),
          getFirestoreUserProfile(email || uid).catch(() => null),
        ]);

        // 2. Fallback de metadados embutidos no Firebase Auth
        let authMeta: any = null;
        if (firebaseUser.photoURL) {
          try {
            authMeta = JSON.parse(firebaseUser.photoURL);
          } catch {}
        }

        const resolved = cloudApiUser || cloudProfile || authMeta;

        if (resolved) {
          const resolvedRole: UserRole = resolved.role === 'admin' ? 'admin' : 'operador';
          const resolvedTenantId =
            resolved.tenantId || (resolvedRole === 'admin' ? canonicalTenant : 'tenant_drift_01');

          const userObj: UserProfile = {
            id: uid,
            name: resolved.name || firebaseUser.displayName || (isAdmcledison ? 'Admcledison' : email.split('@')[0]),
            email: isAdmcledison ? 'adm_cledison@outlook.com' : (email || resolved.email),
            role: resolvedRole,
            tenantId: isAdmcledison ? 'tenant_adm_cledison_outlook_com' : resolvedTenantId,
            phone: resolved.phone,
            adminEmail: isAdmcledison ? 'adm_cledison@outlook.com' : (resolved.adminEmail || resolved.createdBy),
            adminName: isAdmcledison ? 'Admcledison' : resolved.adminName,
            createdBy: resolved.createdBy,
            createdAt: resolved.createdAt || Date.now(),
          };

          setCurrentUser(userObj);
          setCurrentTenantId(userObj.tenantId);
          safeSetItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(userObj));
          safeSetItem(STORAGE_KEYS.CURRENT_TENANT, userObj.tenantId);

          // Puxa imediatamente todos os dados da conta diretamente do Firebase Firestore em alta velocidade!
          pullFromFirestoreDirectly(userObj.tenantId, userObj);
        } else if (email) {
          const defaultTenant = canonicalTenant;

          const defaultAdmin: UserProfile = {
            id: uid,
            name: isMichel ? 'Michel Lima' : (isAdmcledison ? 'Admcledison' : (firebaseUser.displayName || email.split('@')[0])),
            email: isAdmcledison ? 'adm_cledison@outlook.com' : email,
            role: 'admin',
            tenantId: defaultTenant,
            adminEmail: isAdmcledison ? 'adm_cledison@outlook.com' : undefined,
            adminName: isAdmcledison ? 'Admcledison' : undefined,
            createdAt: Date.now(),
          };
          setCurrentUser(defaultAdmin);
          setCurrentTenantId(defaultAdmin.tenantId);
          safeSetItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(defaultAdmin));
          safeSetItem(STORAGE_KEYS.CURRENT_TENANT, defaultAdmin.tenantId);
          registerUserInCloud(defaultAdmin);

          pullFromFirestoreDirectly(defaultAdmin.tenantId, defaultAdmin);
        }
      } else {
        const saved = safeGetItem(STORAGE_KEYS.CURRENT_USER);
        if (!saved) {
          setCurrentUser(null);
        }
      }
    });
    return () => unsubscribeAuth();
  }, []);

  // Sincronização periódica em nuvem automatizada e ultra-leve via servidor
  const lastServerSyncTimeRef = React.useRef<number>(0);
  useEffect(() => {
    if (!currentUser || !activeTenantKey) return;
    let isMounted = true;
    let isExecuting = false;

    const syncTick = async () => {
      if (!isMounted || isExecuting) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      isExecuting = true;
      try {
        const lastSync = lastServerSyncTimeRef.current;
        const cData = await fetchTenantCloudData(activeTenantKey, lastSync);
        if (!isMounted || !cData) return;
        if (cData.unmodified) return;

        lastServerSyncTimeRef.current = cData.updatedAt || Date.now();

        if (Array.isArray(cData.vehicles) && cData.vehicles.length > 0) {
          setVehiclesState((prev) => {
            const { merged } = mergeVehicles(prev, cData.vehicles, activeTenantKey);
            return merged;
          });
        }
        if (Array.isArray(cData.rentals) && cData.rentals.length > 0) {
          const deletedIds = Array.isArray(cData.deletedRentalIds) ? cData.deletedRentalIds : undefined;
          setRentalsState((prev) => {
            const { merged } = mergeRentals(prev, cData.rentals, activeTenantKey, deletedIds);
            return merged;
          });
        }
        if (Array.isArray(cData.queue) && cData.queue.length > 0) {
          setQueueState((prev) => {
            const { merged } = mergeQueue(prev, cData.queue, activeTenantKey);
            return merged;
          });
        }
        if (cData.pricing) {
          const normalizedPricing = normalizePricingMap(cData.pricing);
          setAllTenants((prev) =>
            prev.map((t) =>
              t.id === activeTenantKey || t.id === currentTenant.id
                ? { ...t, pricing: normalizedPricing }
                : t
            )
          );
        }
      } catch {
        // Silencioso em background
      } finally {
        isExecuting = false;
      }
    };

    const interval = setInterval(syncTick, 90000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [activeTenantKey, currentUser, currentTenant.id]);

  // =========================================================================
  // 3. SINCRONIZAÇÃO EM TEMPO REAL: FROTA DE VEÍCULOS (veiculos)
  // =========================================================================
  useEffect(() => {
    if (!currentUser || !activeTenantKey) return;

    const unsubs: (() => void)[] = [];
    const handleSnapshot = (snapshot: any) => {
      const cloudVehicles: Vehicle[] = [];
      const cleanUserEmail = (currentUser?.email || '').toLowerCase().trim();

      snapshot.forEach((docSnap: any) => {
        const d = docSnap?.data ? docSnap.data() : docSnap;
        if (!d) return;
        const vTenant = d.tenantId || '';
        const adminEmail = (d.adminEmail || d.createdBy || '').toLowerCase().trim();

        const match =
          isSameTenantId(vTenant, activeTenantKey) ||
          (cleanUserEmail && (adminEmail === cleanUserEmail || (isAdmcledisonAccount(activeTenantKey) && isAdmcledisonAccount(adminEmail)))) ||
          (isAdmcledisonAccount(activeTenantKey) && (isAdmcledisonAccount(vTenant) || isAdmcledisonAccount(adminEmail)));

        if (match) {
          const veh: Vehicle = {
            id: docSnap.id || d.id,
            tenantId: activeTenantKey,
            name: d.name,
            code: d.code,
            category: d.category,
            status: d.status || 'disponivel',
            batteryLevel: typeof d.batteryLevel === 'number' ? d.batteryLevel : 100,
            totalRuns: typeof d.totalRuns === 'number' ? d.totalRuns : 0,
            activeRentalId: d.status === 'disponivel' ? undefined : (d.activeRentalId || undefined),
            imageUrl: d.imageUrl || undefined,
            adminEmail: d.adminEmail || (isAdmcledisonAccount(activeTenantKey) ? 'adm_cledison@outlook.com' : cleanUserEmail),
            createdBy: d.createdBy || cleanUserEmail,
            adminUid: d.adminUid,
          } as any;
          if (!isMockVehicle(veh)) {
            cloudVehicles.push(veh);
          }
        }
      });

      setVehiclesState((prev) => {
        if (typeof snapshot.docChanges === 'function') {
          const removedIds = new Set<string>();
          snapshot.docChanges().forEach((change: any) => {
            if (change.type === 'removed') {
              removedIds.add(change.doc.id);
            }
          });
          if (removedIds.size > 0) {
            prev = prev.filter((v) => !removedIds.has(v.id));
          }
        }

        const { merged } = mergeVehicles(prev, cloudVehicles, activeTenantKey);
        safeSetItem(STORAGE_KEYS.VEHICLES, JSON.stringify(merged));
        safeSetItem(`driftpark_vehicles_${activeTenantKey}`, JSON.stringify(merged));
        return merged;
      });
    };

    try {
      const q = isAdmcledisonAccount(activeTenantKey)
        ? query(collection(db, 'veiculos'), where('tenantId', 'in', ADM_TENANT_ALIASES))
        : query(collection(db, 'veiculos'), where('tenantId', '==', activeTenantKey));
      unsubs.push(
        onSnapshot(
          q,
          handleSnapshot,
          (err) => {
            console.warn('[Firestore] Erro no listener de veículos:', err);
            handleFirestoreError(err, OperationType.LIST, 'veiculos');
          }
        )
      );
    } catch (err) {
      console.warn('[Firestore] Falha ao registrar listener de veículos:', err);
    }

    return () => unsubs.forEach((u) => u());
  }, [activeTenantKey, currentUser?.email, currentUser?.id]);

  // =========================================================================
  // 4. SINCRONIZAÇÃO EM TEMPO REAL: CORRIDAS / TELEMETRIA (corridas)
  // =========================================================================
  useEffect(() => {
    if (!currentUser || !activeTenantKey) return;

    const unsubs: (() => void)[] = [];
    const handleRentalSnapshot = (snapshot: any) => {
      const cloudRentals: Rental[] = [];
      const cleanUserEmail = (currentUser?.email || '').toLowerCase().trim();
      const deletedSet = getDeletedRentalIds();

      snapshot.forEach((docSnap: any) => {
        const d = docSnap?.data ? docSnap.data() : docSnap;
        if (!d) return;
        const rId = docSnap.id || d.id;
        if (!rId || deletedSet.has(rId)) return;

        const rTenant = d.tenantId || '';
        const rAdminEmail = (d.adminEmail || d.createdBy || '').toLowerCase().trim();

        const match =
          isSameTenantId(rTenant, activeTenantKey) ||
          (cleanUserEmail && (rAdminEmail === cleanUserEmail || (isAdmcledisonAccount(activeTenantKey) && isAdmcledisonAccount(rAdminEmail)))) ||
          (isAdmcledisonAccount(activeTenantKey) && (isAdmcledisonAccount(rTenant) || isAdmcledisonAccount(rAdminEmail)));

        if (match) {
          const isPaused = d.status === 'pausada';
          const rent: Rental = {
            id: rId,
            tenantId: activeTenantKey,
            vehicleId: d.vehicleId,
            vehicleName: d.vehicleName,
            vehicleCode: d.vehicleCode,
            vehicleCategory: d.vehicleCategory,
            vehicleImageUrl: d.vehicleImageUrl,
            customerName: d.customerName || 'Piloto',
            customerPhone: d.customerPhone || '-',
            durationMinutes: d.durationMinutes || 10,
            amount: typeof d.amount === 'number' ? d.amount : 0,
            paymentMethod: d.paymentMethod || 'PIX',
            paymentStatus: d.paymentStatus || 'PAGO',
            mode: d.mode || 'LIVRE',
            startTime: d.startTime || d.createdAt || Date.now(),
            endTime: d.endTime || Date.now(),
            status: d.status || 'concluida',
            remainingTimeMs: isPaused ? d.remainingTimeMs : undefined,
            pausedAt: isPaused ? d.pausedAt : undefined,
            pauseReason: isPaused ? d.pauseReason : undefined,
            operatorId: d.operatorId,
            operatorName: d.operatorName,
            createdAt: d.createdAt || d.startTime || Date.now(),
            notes: d.notes,
            isManualPastEntry: d.isManualPastEntry,
            isNightClosure: d.isNightClosure,
            closureDetails: d.closureDetails,
            adminEmail: d.adminEmail || (isAdmcledisonAccount(activeTenantKey) ? 'adm_cledison@outlook.com' : cleanUserEmail),
            adminUid: d.adminUid || (isAdmcledisonAccount(activeTenantKey) ? 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2' : undefined),
            createdBy: d.createdBy || d.adminEmail || cleanUserEmail,
          };
          if (!isMockRental(rent) && !d.isDeleted && !d.isMock) {
            cloudRentals.push(rent);
          }
        }
      });

      let finalMergedRentals: Rental[] = [];
      setRentalsState((prev) => {
        const map = new Map<string, Rental>();
        prev.forEach((r) => {
          if (r && r.id && !deletedSet.has(r.id)) {
            map.set(r.id, r);
          }
        });

        if (typeof snapshot.docChanges === 'function') {
          snapshot.docChanges().forEach((change: any) => {
            if (change.type === 'removed') {
              map.delete(change.doc.id);
            }
          });
        }

        cloudRentals.forEach((inc) => {
          if (!deletedSet.has(inc.id)) {
            map.set(inc.id, inc);
          }
        });

        const merged = Array.from(map.values()).sort(
          (a, b) => (b.createdAt || b.startTime || 0) - (a.createdAt || a.startTime || 0)
        );
        finalMergedRentals = merged;
        safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(merged));
        safeSetItem(`driftpark_rentals_${activeTenantKey}`, JSON.stringify(merged));
        return merged;
      });

      const activeOrPausedVehicles = new Map<string, string>();
      (finalMergedRentals.length > 0 ? finalMergedRentals : cloudRentals).forEach((r) => {
        if ((r.status === 'ativa' || r.status === 'pausada') && r.vehicleId) {
          activeOrPausedVehicles.set(r.vehicleId, r.id);
        }
      });

      setVehiclesState((prevVehs) => {
        let hasDiff = false;
        const updated = prevVehs.map((v) => {
          const activeRentId = activeOrPausedVehicles.get(v.id);
          if (activeRentId) {
            if (v.status !== 'em_uso' || v.activeRentalId !== activeRentId) {
              hasDiff = true;
              return { ...v, status: 'em_uso' as VehicleStatus, activeRentalId: activeRentId };
            }
          } else if (v.status === 'em_uso') {
            hasDiff = true;
            return { ...v, status: 'disponivel' as VehicleStatus, activeRentalId: undefined };
          }
          return v;
        });
        if (hasDiff) {
          safeSetItem(STORAGE_KEYS.VEHICLES, JSON.stringify(updated));
          safeSetItem(`driftpark_vehicles_${activeTenantKey}`, JSON.stringify(updated));
          return updated;
        }
        return prevVehs;
      });
    };

    try {
      const q = isAdmcledisonAccount(activeTenantKey)
        ? query(collection(db, 'corridas'), where('tenantId', 'in', ADM_TENANT_ALIASES))
        : query(collection(db, 'corridas'), where('tenantId', '==', activeTenantKey));
      unsubs.push(
        onSnapshot(
          q,
          handleRentalSnapshot,
          (err) => {
            console.warn('[Firestore] Erro no listener de corridas:', err);
            handleFirestoreError(err, OperationType.LIST, 'corridas');
          }
        )
      );
    } catch (err) {
      console.warn('[Firestore] Falha ao registrar listener de corridas:', err);
    }

    return () => unsubs.forEach((u) => u());
  }, [activeTenantKey, currentUser?.email, currentUser?.id]);

  // =========================================================================
  // 5. SINCRONIZAÇÃO EM TEMPO REAL: FILA DE ESPERA (fila)
  // =========================================================================
  useEffect(() => {
    if (!currentUser || !activeTenantKey) return;

    const unsubs: (() => void)[] = [];
    const handleQueueSnapshot = (snapshot: any) => {
      const cloudQueue: QueueItem[] = [];
      const cleanUserEmail = (currentUser?.email || '').toLowerCase().trim();

      snapshot.forEach((docSnap: any) => {
        const d = docSnap?.data ? docSnap.data() : docSnap;
        if (!d) return;
        const qTenant = d.tenantId || '';
        const qAdminEmail = (d.adminEmail || d.createdBy || '').toLowerCase().trim();

        const match =
          isSameTenantId(qTenant, activeTenantKey) ||
          (cleanUserEmail && (qAdminEmail === cleanUserEmail || (isAdmcledisonAccount(activeTenantKey) && isAdmcledisonAccount(qAdminEmail)))) ||
          (isAdmcledisonAccount(activeTenantKey) && (isAdmcledisonAccount(qTenant) || isAdmcledisonAccount(qAdminEmail)));

        if (match) {
          const item: QueueItem = {
            id: docSnap.id || d.id,
            tenantId: activeTenantKey,
            customerName: d.customerName || 'Cliente',
            customerPhone: d.customerPhone || '',
            categoryDesired: d.categoryDesired || d.category || 'DRIFT',
            durationMinutes: d.durationMinutes || 10,
            addedAt: d.addedAt || d.createdAt || Date.now(),
            notes: d.notes,
            status: d.status || 'aguardando',
            adminEmail: d.adminEmail || (isAdmcledisonAccount(activeTenantKey) ? 'adm_cledison@outlook.com' : cleanUserEmail),
            createdBy: d.createdBy || cleanUserEmail,
            adminUid: d.adminUid,
          } as any;
          if (!isMockQueue(item)) {
            cloudQueue.push(item);
          }
        }
      });

      cloudQueue.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
      setQueueState(cloudQueue);
      safeSetItem(STORAGE_KEYS.QUEUE, JSON.stringify(cloudQueue));
    };

    try {
      const q = isAdmcledisonAccount(activeTenantKey)
        ? query(collection(db, 'fila'), where('tenantId', 'in', ADM_TENANT_ALIASES))
        : query(collection(db, 'fila'), where('tenantId', '==', activeTenantKey));
      unsubs.push(
        onSnapshot(
          q,
          handleQueueSnapshot,
          (err) => {
            console.warn('[Firestore] Erro no listener de fila:', err);
            handleFirestoreError(err, OperationType.LIST, 'fila');
          }
        )
      );
    } catch (err) {
      console.warn('[Firestore] Falha ao registrar listener de fila:', err);
    }

    return () => unsubs.forEach((u) => u());
  }, [activeTenantKey, currentUser?.email, currentUser?.id]);

  // =========================================================================
  // 6. SINCRONIZAÇÃO EM TEMPO REAL: CONFIGURAÇÃO / PREÇOS DA PISTA (tenants)
  // =========================================================================
  useEffect(() => {
    if (!currentUser || !activeTenantKey) return;

    let unsubscribe = () => {};
    try {
      unsubscribe = onSnapshot(
        doc(db, 'tenants', activeTenantKey),
        (docSnap) => {
          if (docSnap.exists()) {
            const d = docSnap.data();
            if (d) {
              tenantExistsInCloudRef.current.add(activeTenantKey);
              const normalizedPricing = d.pricing ? normalizePricingMap(d.pricing) : undefined;
              setAllTenants((prev) =>
                prev.map((t) =>
                  t.id === activeTenantKey || t.id === currentTenant.id
                    ? {
                        ...t,
                        name: d.name || t.name,
                        city: d.city || t.city,
                        pricing: normalizedPricing || t.pricing,
                        ownerEmail: d.ownerEmail || t.ownerEmail,
                        ownerName: d.ownerName || t.ownerName,
                        active: d.active !== undefined ? Boolean(d.active) && !d.isSuspended : t.active,
                        isSuspended: d.isSuspended !== undefined ? Boolean(d.isSuspended) : t.isSuspended,
                        planExpiresAt: d.planExpiresAt !== undefined ? Number(d.planExpiresAt) : t.planExpiresAt,
                        subscriptionStatus: d.subscriptionStatus || t.subscriptionStatus,
                        lastPaymentAt: d.lastPaymentAt || t.lastPaymentAt,
                        lastPaymentAmount: d.lastPaymentAmount || t.lastPaymentAmount,
                      }
                    : t
                )
              );
            }
          }
        },
        (err) => {
          console.warn('[Firebase] Aviso no listener de tenant config:', err);
        }
      );
    } catch {}
    return () => unsubscribe();
  }, [activeTenantKey, currentTenant.id, currentUser?.id]);

  // =========================================================================
  // 7. SINCRONIZAÇÃO EM TEMPO REAL: EQUIPE E OPERADORES (users)
  // =========================================================================
  useEffect(() => {
    if (!currentUser || !activeTenantKey) return;

    let unsubscribe = () => {};
    try {
      const q = isAdmcledisonAccount(activeTenantKey)
        ? query(collection(db, 'users'), where('tenantId', 'in', ADM_TENANT_ALIASES))
        : query(collection(db, 'users'), where('tenantId', '==', activeTenantKey));
      unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const cloudUsers: UserProfile[] = [];
          snapshot.forEach((docSnap) => {
            const d = docSnap.data();
            if (!d || !d.email || isMockEmail(d.email)) return;
            if (isOperatorDeleted(d.email, docSnap.id || d.id)) return;

            cloudUsers.push({
              id: docSnap.id || d.id,
              name: d.name || d.email.split('@')[0],
              email: d.email.toLowerCase().trim(),
              role: d.role === 'admin' ? 'admin' : 'operador',
              tenantId: activeTenantKey,
              phone: d.phone,
              createdAt: d.createdAt || Date.now(),
              adminEmail: d.adminEmail || d.createdBy,
              adminName: d.adminName,
              createdBy: d.createdBy,
              savedPassword: d.savedPassword,
            });
          });

          if (cloudUsers.length > 0) {
            setUsers((prev) => {
              const { merged } = mergeUsers(prev, cloudUsers);
              return merged;
            });
          }
        },
        (err) => {
          console.warn('[Firebase] Aviso no listener de users:', err);
        }
      );
    } catch {}

    return () => unsubscribe();
  }, [activeTenantKey, currentUser?.id]);

  // =========================================================================
  // SINCRONIZAÇÃO INTELIGENTE: MIGRAÇÃO SEGURA DOS DADOS LOCAIS PARA A NUVEM
  // Só executa após a nuvem ser consultada primeiro, para nunca sobrescrever dados do servidor/Firestore
  // =========================================================================
  const migrationRanRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (!currentUser || !activeTenantKey || migrationRanRef.current === activeTenantKey) return;
    if (isSyncing || cloudPullCompletedForTenantRef.current !== activeTenantKey) return;
    migrationRanRef.current = activeTenantKey;

    const migrateLocalDataToCloud = async () => {
      try {
        const lastMigrationKey = `driftpark_migrated_${activeTenantKey}`;
        const lastMigrated = safeGetItem(lastMigrationKey);
        if (lastMigrated && Date.now() - Number(lastMigrated) < 30 * 60 * 1000) {
          return;
        }

        let clientVehicles: Vehicle[] = [];
        const rawVeh = safeGetItem(STORAGE_KEYS.VEHICLES);
        if (rawVeh) {
          try {
            const parsed = JSON.parse(rawVeh);
            if (Array.isArray(parsed) && parsed.length > 0) {
              clientVehicles = parsed.filter(
                (v) =>
                  !isMockVehicle(v) &&
                  (v.tenantId === activeTenantKey || v.tenantId === 'tenant_drift_01')
              );
            }
          } catch {}
        }

        let clientRentals: Rental[] = [];
        const rawRent = safeGetItem(STORAGE_KEYS.RENTALS);
        if (rawRent) {
          try {
            const parsed = JSON.parse(rawRent);
            if (Array.isArray(parsed) && parsed.length > 0) {
              clientRentals = parsed.filter(
                (r) =>
                  !isMockRental(r) &&
                  (r.tenantId === activeTenantKey || r.tenantId === 'tenant_drift_01')
              );
            }
          } catch {}
        }

        let clientOps: UserProfile[] = [];
        const rawUsers = safeGetItem(STORAGE_KEYS.USERS);
        if (rawUsers) {
          try {
            const parsed = JSON.parse(rawUsers);
            if (Array.isArray(parsed) && parsed.length > 0) {
              clientOps = parsed.filter(
                (u) =>
                  (u.tenantId === activeTenantKey || u.adminEmail === currentUser?.email) &&
                  u.role === 'operador' &&
                  !isMockEmail(u.email)
              );
            }
          } catch {}
        }

        let clientQueue: QueueItem[] = [];
        const rawQueue = safeGetItem(STORAGE_KEYS.QUEUE);
        if (rawQueue) {
          try {
            const parsed = JSON.parse(rawQueue);
            if (Array.isArray(parsed) && parsed.length > 0) {
              clientQueue = parsed.filter(
                (q) =>
                  !isMockQueue(q) &&
                  (q.tenantId === activeTenantKey || q.tenantId === 'tenant_drift_01')
              );
            }
          } catch {}
        }

        const tenantAlreadyInCloud = tenantExistsInCloudRef.current.has(activeTenantKey);

        if (clientVehicles.length > 0 || clientRentals.length > 0 || clientQueue.length > 0 || clientOps.length > 0) {
          syncTenantToCloud(activeTenantKey, {
            ...(clientVehicles.length > 0 ? { vehicles: clientVehicles } : {}),
            ...(clientRentals.length > 0 ? { rentals: clientRentals } : {}),
            ...(clientQueue.length > 0 ? { queue: clientQueue } : {}),
            ...(clientOps.length > 0 ? { users: clientOps } : {}),
            ...(!tenantAlreadyInCloud && currentTenant?.pricing ? { pricing: currentTenant.pricing } : {}),
          }).catch(() => {});
        }

        if (!tenantAlreadyInCloud && !getIsFirestoreQuotaExceeded() && currentTenant && currentTenant.pricing) {
          saveDocToCloud('tenants', activeTenantKey, {
            id: activeTenantKey,
            name: currentTenant.name || 'DRIFT PARK',
            city: currentTenant.city || 'Pista Principal',
            pricing: currentTenant.pricing,
            updatedAt: Date.now(),
          }).catch(() => {});
        }

        safeSetItem('driftpark_last_cloud_sync', String(Date.now()));
        safeSetItem(lastMigrationKey, String(Date.now()));
      } catch (err) {
        console.warn('Aviso durante migração segura dos dados locais para a nuvem:', err);
      }
    };

    const timer = setTimeout(() => {
      migrateLocalDataToCloud();
    }, 1000);

    return () => clearTimeout(timer);
  }, [activeTenantKey, currentUser, isSyncing]);

  // Auth functions with Firebase project gympulse-personal & Cloud Server
  const register = async (name: string, email: string, password: string) => {
    const trimmedEmail = email.trim().toLowerCase();
    const trimmedName = name.trim() || trimmedEmail.split('@')[0];
    const effectivePassword = password.trim();

    if (!trimmedEmail) return { success: false, message: 'Informe seu e-mail de acesso.' };
    if (isDeactivatedAccount(trimmedEmail)) {
      return {
        success: false,
        message: 'A conta adm.cledson@gmail.com foi desativada e não pode ser utilizada. Utilize adm_cledison@outlook.com.',
      };
    }
    if (!effectivePassword || effectivePassword.length < 6) {
      return { success: false, message: 'A senha deve conter no mínimo 6 caracteres.' };
    }

    let firebaseUid: string | null = null;

    // Tenta registrar no Firebase Auth
    try {
      const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, effectivePassword);
      if (cred && cred.user) {
        firebaseUid = cred.user.uid;
      }
    } catch (err: any) {
      if (err?.code === 'auth/email-already-in-use') {
        try {
          const cred = await signInWithEmailAndPassword(auth, trimmedEmail, effectivePassword);
          if (cred && cred.user) {
            firebaseUid = cred.user.uid;
          }
        } catch {
          // Prossegue
        }
      }
    }

    const generatedTenantId =
      (trimmedEmail === 'michel.lima20000@gmail.com' ||
        trimmedEmail === 'michel.lima2000@gmail.com' ||
        trimmedEmail === 'michelsilvallima123@gmail.com' ||
        trimmedEmail === 'michellimasilva979@gmail.com')
        ? 'tenant_drift_01'
        : (trimmedEmail.includes('admcledison') || trimmedEmail.includes('cledison@outlook') || trimmedEmail.includes('cledson'))
        ? 'tenant_adm_cledison_outlook_com'
        : `tenant_${trimmedEmail.replace(/[^a-zA-Z0-9]/g, '_')}`;

    const userId = firebaseUid || `usr_${trimmedEmail.replace(/[^a-zA-Z0-9]/g, '_')}`;

    const newUser: UserProfile = {
      id: userId,
      email: trimmedEmail,
      name: trimmedName,
      role: 'admin', // Novos donos de pista cadastrados recebem perfil Admin
      tenantId: generatedTenantId,
      createdAt: Date.now(),
      savedPassword: effectivePassword,
    };

    const isSuper = isSuperAdminEmail(trimmedEmail);
    const newTenantObj: Tenant = {
      id: generatedTenantId,
      name: 'DRIFT PARK',
      city: 'Pista Principal',
      document: '00.000.000/0001-00',
      active: true,
      isSuspended: false,
      ownerEmail: trimmedEmail,
      ownerName: trimmedName,
      planExpiresAt: undefined,
      subscriptionStatus: isSuper ? 'ativa' : 'pendente',
      pricing: { 5: 15, 10: 25, 15: 35, 20: 45, 30: 60 },
    };

    // Garante que o tenant exista
    setAllTenants((prev) => {
      if (prev.some((t) => t.id === generatedTenantId)) return prev;
      return [...prev, newTenantObj];
    });
    setCurrentTenantId(generatedTenantId);

    // Inicia a frota 100% limpa (apenas veículos reais cadastrados pelo cliente)
    setVehiclesState([]);
    setRentalsState([]);
    setQueueState([]);

    registerUserInCloud(newUser);
    saveDocToCloud('users', userId, newUser, true);
    saveDocToCloud('tenants', generatedTenantId, newTenantObj, true);
    flushPendingWrites().catch(() => {});

    // Grava metadados no Firebase Auth caso o usuário tenha sido criado
    if (auth.currentUser) {
      updateProfile(auth.currentUser, {
        displayName: trimmedName,
        photoURL: JSON.stringify({
          role: 'admin',
          tenantId: generatedTenantId,
          name: trimmedName,
        }),
      }).catch(() => {});
    }

    // Persiste no estado e localStorage
    setUsers((prev) => {
      const filtered = prev.filter((u) => u.email.toLowerCase() !== trimmedEmail);
      return [...filtered, newUser];
    });
    setCurrentUser(newUser);
    playTone('start');
    return { success: true };
  };

  const login = async (email: string, password?: string) => {
    const trimmedEmail = email.trim().toLowerCase();
    const effectivePassword = password?.trim() || '123456';

    if (!trimmedEmail) return { success: false, message: 'Informe seu e-mail de acesso.' };
    if (isDeactivatedAccount(trimmedEmail)) {
      return {
        success: false,
        message: 'A conta adm.cledson@gmail.com foi desativada e não está mais em uso. Utilize a conta oficial adm_cledison@outlook.com.',
      };
    }

    const isMichel =
      trimmedEmail === 'michel.lima20000@gmail.com' ||
      trimmedEmail === 'michel.lima2000@gmail.com' ||
      trimmedEmail === 'michellimasilva979@gmail.com' ||
      trimmedEmail === 'michelsilvallima123@gmail.com';
    const isAdmcledison = isAdmcledisonAccount(trimmedEmail);

    const canonicalTenantId = isMichel
      ? 'tenant_drift_01'
      : isAdmcledison
      ? 'tenant_adm_cledison_outlook_com'
      : `tenant_${trimmedEmail.replace(/[^a-zA-Z0-9]/g, '_')}`;

    const localMatch = users.find((u) => u.email.toLowerCase() === trimmedEmail);

    // Autenticação no Firebase Auth primeiro (garante sessão válida e valida senha real)
    let firebaseAuthenticated = false;
    try {
      await setPersistence(auth, browserLocalPersistence).catch(() => {});
      await signInWithEmailAndPassword(auth, trimmedEmail, effectivePassword);
      firebaseAuthenticated = true;
    } catch (authErr: any) {
      if (authErr?.code === 'auth/user-not-found' || authErr?.code === 'auth/invalid-credential') {
        if (!localMatch?.savedPassword || localMatch.savedPassword === effectivePassword) {
          try {
            await createUserWithEmailAndPassword(auth, trimmedEmail, effectivePassword);
            firebaseAuthenticated = true;
          } catch {}
        }
      }
    }

    if (!firebaseAuthenticated && localMatch?.savedPassword && localMatch.savedPassword !== effectivePassword) {
      return { success: false, message: 'Senha incorreta. Verifique e tente novamente.' };
    }

    // 1. RESOLUÇÃO RÁPIDA E PARALELA DO PERFIL NO FIREBASE E NA NUVEM
    let cloudProfile: any = null;
    let cloudApiUser: any = null;
    try {
      [cloudProfile, cloudApiUser] = await Promise.all([
        getFirestoreUserProfile(trimmedEmail).catch(() => null),
        findUserInCloudByEmail(trimmedEmail).catch(() => null),
      ]);
    } catch {}

    const resolved = cloudProfile || cloudApiUser || localMatch;

    let profile: UserProfile;

    if (resolved) {
      const resolvedRole: UserRole = resolved.role === 'admin' ? 'admin' : 'operador';
      const resolvedTenant =
        isAdmcledisonAccount(trimmedEmail) || isAdmcledisonAccount(resolved.adminEmail) || isAdmcledisonAccount(resolved.tenantId)
          ? 'tenant_adm_cledison_outlook_com'
          : (resolved.tenantId || canonicalTenantId);
      profile = {
        id: resolved.id || resolved.uid || (isAdmcledison ? 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2' : `usr_${trimmedEmail.replace(/[^a-zA-Z0-9]/g, '_')}`),
        name: resolved.name || (isMichel ? 'Michel Lima' : (isAdmcledison ? 'Admcledison' : trimmedEmail.split('@')[0])),
        email: isAdmcledison ? 'adm_cledison@outlook.com' : trimmedEmail,
        role: resolvedRole,
        tenantId: resolvedTenant,
        createdAt: resolved.createdAt || Date.now(),
        adminEmail: isAdmcledison ? 'adm_cledison@outlook.com' : (resolved.adminEmail || resolved.createdBy),
        adminName: isAdmcledison ? 'Admcledison' : resolved.adminName,
        savedPassword: effectivePassword,
      };
    } else if (trimmedEmail === 'carollimap1993@gmail.com') {
      profile = {
        id: 'JBLyrtB5y3cSN8Xll1vypnxAGK02',
        name: 'carollimap1993',
        email: 'carollimap1993@gmail.com',
        role: 'operador',
        tenantId: 'tenant_adm_cledison_outlook_com',
        adminEmail: 'adm_cledison@outlook.com',
        adminName: 'Admcledison',
        createdAt: 1792066542795,
        savedPassword: effectivePassword,
      };
    } else if (isAdmcledison) {
      profile = {
        id: 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2',
        name: 'Admcledison',
        email: 'adm_cledison@outlook.com',
        role: 'admin',
        tenantId: 'tenant_adm_cledison_outlook_com',
        adminEmail: 'adm_cledison@outlook.com',
        adminName: 'Admcledison',
        createdAt: 1791926468433,
        savedPassword: effectivePassword,
      };
    } else {
      profile = {
        id: `usr_${trimmedEmail.replace(/[^a-zA-Z0-9]/g, '_')}`,
        name: isMichel ? 'Michel Lima' : trimmedEmail.split('@')[0],
        email: trimmedEmail,
        role: 'admin',
        tenantId: canonicalTenantId,
        createdAt: Date.now(),
        savedPassword: effectivePassword,
      };
    }

    // 2. ISOLAMENTO MULTI-TENANT: Limpa memória se estiver trocando de tenant ou vindo da tela de login
    if (!currentUser || (activeTenantKey && !isSameTenantId(activeTenantKey, profile.tenantId))) {
      setVehiclesState([]);
      setRentalsState([]);
      setQueueState([]);
    }

    cloudPullCompletedForTenantRef.current = null;
    migrationRanRef.current = null;

    setCurrentUser(profile);
    setCurrentTenantId(profile.tenantId);

    // Restaura cache específico deste tenant enquanto puxa da nuvem
    try {
      const cachedVehiclesStr = safeGetItem(`driftpark_vehicles_${profile.tenantId}`);
      if (cachedVehiclesStr) {
        const parsed = JSON.parse(cachedVehiclesStr);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setVehiclesState(parsed.filter((v: any) => !isMockVehicle(v)));
        }
      }
      const cachedRentals = safeGetItem(`driftpark_rentals_${profile.tenantId}`);
      if (cachedRentals) {
        const parsedR = JSON.parse(cachedRentals);
        if (Array.isArray(parsedR) && parsedR.length > 0) {
          setRentalsState(parsedR.filter((r: any) => !isMockRental(r)));
        }
      }
    } catch {}

    setUsers((prev) => {
      const filtered = prev.filter((u) => u.email.toLowerCase() !== trimmedEmail && u.id !== profile.id);
      return [...filtered, profile];
    });

    safeSetItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(profile));
    safeSetItem(STORAGE_KEYS.CURRENT_TENANT, profile.tenantId);

    // 3. PUXA TODOS OS DADOS DA NUVEM (FIRESTORE + SERVIDOR) ANTES DE CONCLUIR O LOGIN
    try {
      await Promise.race([
        pullFromFirestoreDirectly(profile.tenantId, profile),
        new Promise((resolve) => setTimeout(resolve, 4500)),
      ]);
    } catch (syncErr) {
      console.warn('[Sync] Aviso ao puxar dados na entrada:', syncErr);
    }

    playTone('start');
    return { success: true };
  };

  const logout = async () => {
    try {
      await signOut(auth);
    } catch {}
    safeRemoveItem(STORAGE_KEYS.CURRENT_USER);
    setCurrentUser(null);
    setActiveTab('inicio');
    setAccountNotifications([]);
    setMonitoredAccounts([]);
    setVehiclesState([]);
    setRentalsState([]);
    setQueueState([]);
    playTone('alert');
  };

  const quickLoginAs = (role: UserRole) => {
    if (role === 'admin') {
      const admProfile: UserProfile = {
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
      setCurrentUser(admProfile);
      setCurrentTenantId(admProfile.tenantId);
      safeSetItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(admProfile));
      safeSetItem(STORAGE_KEYS.CURRENT_TENANT, admProfile.tenantId);

      try {
        const cachedVehiclesStr =
          safeGetItem(`driftpark_vehicles_${admProfile.tenantId}`) || safeGetItem(STORAGE_KEYS.VEHICLES);
        if (cachedVehiclesStr) {
          const parsed = JSON.parse(cachedVehiclesStr);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setVehiclesState(parsed.filter((v: any) => !isMockVehicle(v)));
          }
        }
        const cachedRentals = safeGetItem(STORAGE_KEYS.RENTALS);
        if (cachedRentals) {
          const parsedR = JSON.parse(cachedRentals);
          if (Array.isArray(parsedR) && parsedR.length > 0) {
            setRentalsState(parsedR.filter((r: any) => !isMockRental(r)));
          }
        }
        const cachedQueue = safeGetItem(STORAGE_KEYS.QUEUE);
        if (cachedQueue) {
          const parsedQ = JSON.parse(cachedQueue);
          if (Array.isArray(parsedQ) && parsedQ.length > 0) {
            setQueueState(parsedQ.filter((q: any) => !isMockQueue(q)));
          }
        }
      } catch {}

      fetchTenantCloudData(admProfile.tenantId).then((cData) => {
        if (cData) {
          if (Array.isArray(cData.vehicles) && cData.vehicles.length > 0) {
            setVehiclesState((prev) => {
              const { merged } = mergeVehicles(prev, cData.vehicles, admProfile.tenantId);
              safeSetItem(STORAGE_KEYS.VEHICLES, JSON.stringify(merged));
              safeSetItem(`driftpark_vehicles_${admProfile.tenantId}`, JSON.stringify(merged));
              return merged;
            });
          }
          if (Array.isArray(cData.rentals) && cData.rentals.length > 0) {
            setRentalsState((prev) => {
              const { merged } = mergeRentals(prev, cData.rentals, admProfile.tenantId);
              safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(merged));
              return merged;
            });
          }
          if (Array.isArray(cData.queue)) {
            setQueueState(cData.queue);
            safeSetItem(STORAGE_KEYS.QUEUE, JSON.stringify(cData.queue));
          }
        }
      }).catch(() => {});

      pullFromFirestoreDirectly(admProfile.tenantId, admProfile);
    } else {
      const opProfile: UserProfile = {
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
      setCurrentUser(opProfile);
      setCurrentTenantId(opProfile.tenantId);
      safeSetItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(opProfile));
      safeSetItem(STORAGE_KEYS.CURRENT_TENANT, opProfile.tenantId);

      try {
        const cachedVehiclesStr =
          safeGetItem(`driftpark_vehicles_${opProfile.tenantId}`) || safeGetItem(STORAGE_KEYS.VEHICLES);
        if (cachedVehiclesStr) {
          const parsed = JSON.parse(cachedVehiclesStr);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setVehiclesState(parsed.filter((v: any) => !isMockVehicle(v)));
          }
        }
        const cachedRentals = safeGetItem(STORAGE_KEYS.RENTALS);
        if (cachedRentals) {
          const parsedR = JSON.parse(cachedRentals);
          if (Array.isArray(parsedR) && parsedR.length > 0) {
            setRentalsState(parsedR.filter((r: any) => !isMockRental(r)));
          }
        }
        const cachedQueue = safeGetItem(STORAGE_KEYS.QUEUE);
        if (cachedQueue) {
          const parsedQ = JSON.parse(cachedQueue);
          if (Array.isArray(parsedQ) && parsedQ.length > 0) {
            setQueueState(parsedQ.filter((q: any) => !isMockQueue(q)));
          }
        }
      } catch {}

      fetchTenantCloudData(opProfile.tenantId).then((cData) => {
        if (cData) {
          if (Array.isArray(cData.vehicles) && cData.vehicles.length > 0) {
            setVehiclesState((prev) => {
              const { merged } = mergeVehicles(prev, cData.vehicles, opProfile.tenantId);
              safeSetItem(STORAGE_KEYS.VEHICLES, JSON.stringify(merged));
              safeSetItem(`driftpark_vehicles_${opProfile.tenantId}`, JSON.stringify(merged));
              return merged;
            });
          }
          if (Array.isArray(cData.rentals) && cData.rentals.length > 0) {
            setRentalsState((prev) => {
              const { merged } = mergeRentals(prev, cData.rentals, opProfile.tenantId);
              safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(merged));
              return merged;
            });
          }
          if (Array.isArray(cData.queue)) {
            setQueueState(cData.queue);
            safeSetItem(STORAGE_KEYS.QUEUE, JSON.stringify(cData.queue));
          }
        }
      }).catch(() => {});

      pullFromFirestoreDirectly(opProfile.tenantId, opProfile);
    }
    playTone('click');
  };

  const switchTenant = (tenantId: string) => {
    setCurrentTenantId(tenantId);
    const userInTenant = users.find((u) => u.tenantId === tenantId);
    if (userInTenant) {
      setCurrentUser(userInTenant);
    } else if (currentUser) {
      setCurrentUser({ ...currentUser, tenantId });
    }
    playTone('click');
  };

  // =========================================================================
  // CRIAÇÃO DE SUB-CONTA COM EVITAÇÃO DE DUPLICAÇÃO E UID DO FIREBASE AUTH
  // =========================================================================
  const createSubAccount = async (
    name: string,
    email: string,
    password: string,
    role: UserRole
  ): Promise<{ success: boolean; message?: string }> => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { success: false, message: 'Apenas administradores podem criar sub-contas.' };
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = name.trim();
    const cleanPassword = password.trim() || '123456';

    if (!cleanEmail || !cleanEmail.includes('@')) {
      return { success: false, message: 'Informe um e-mail válido para o funcionário.' };
    }

    if (cleanPassword.length < 6) {
      return { success: false, message: 'A senha provisória deve conter no mínimo 6 caracteres.' };
    }

    // 1. CRIAÇÃO / VINCULAÇÃO NO FIREBASE AUTH (gera UID real e vincula ao tenant e e-mail do Admin)
    let uid: string;
    try {
      uid = await createSubAccountInAuth(cleanEmail, cleanPassword, {
        name: cleanName,
        role,
        tenantId: currentUser.tenantId,
        adminEmail: currentUser.email,
        adminName: currentUser.name,
      });
    } catch (authErr: any) {
      console.warn('Aviso ao registrar no Firebase Auth:', authErr);
      uid = `op_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    }

    // 2. GRAVAÇÃO NO FIRESTORE (users e usuarios) COM O E-MAIL DO ADMINISTRADOR SALVO
    const userPayload = {
      id: uid,
      name: cleanName,
      email: cleanEmail,
      role,
      tenantId: currentUser.tenantId,
      adminEmail: currentUser.email,
      adminName: currentUser.name,
      createdBy: currentUser.email,
      createdAt: Date.now(),
    };

    saveDocToCloud('users', uid, userPayload, true);
    flushPendingWrites().catch(() => {});

    // 3. ATUALIZA ESTADO LOCAL E BACKUPS DE FORMA RESILIENTE
    const newMember: UserProfile = {
      ...userPayload,
      savedPassword: cleanPassword,
    };

    // Registra o operador na API em Nuvem do servidor
    registerUserInCloud(newMember);

    setUsers((prev) => {
      const filtered = prev.filter(
        (u) => u.id !== uid && u.email.toLowerCase() !== cleanEmail
      );
      return [...filtered, newMember];
    });

    try {
      const curTenantOps = JSON.parse(
        safeGetItem(`driftpark_operators_${currentUser.tenantId}`) || '[]'
      );
      const updated = [
        ...curTenantOps.filter((o: any) => o.email?.toLowerCase() !== cleanEmail),
        newMember,
      ];
      safeSetItem(
        `driftpark_operators_${currentUser.tenantId}`,
        JSON.stringify(updated)
      );
      safeSetItem(
        `driftpark_admin_operators_${currentUser.email}`,
        JSON.stringify(updated)
      );
    } catch {}

    unmarkOperatorDeleted(cleanEmail);
    if (uid) unmarkOperatorDeleted(uid);

    playTone('start');
    return { success: true, message: 'Operador cadastrado e vinculado ao administrador com sucesso!' };
  };

  const deleteOperator = async (operatorId: string): Promise<boolean> => {
    if (!currentUser || currentUser.role !== 'admin') return false;
    try {
      // Identifica o operador por ID ou por e-mail
      const targetOp = users.find(
        (u) => u.id === operatorId || (u.email && u.email.toLowerCase() === operatorId.toLowerCase())
      );
      const opId = targetOp?.id || operatorId;
      const opEmail = (targetOp?.email || '').toLowerCase().trim();

      // Marca na lista de exclusão permanente para não ressuscitar em nenhuma sincronização
      if (opEmail) markOperatorDeleted(opEmail);
      if (opId) markOperatorDeleted(opId);

      // Remove de imediato do estado local do React
      setUsers((prev) =>
        prev.filter((u) => u.id !== opId && (u.email || '').toLowerCase().trim() !== opEmail)
      );

      // Atualiza o cache geral de usuários no LocalStorage
      try {
        const curGeneral = JSON.parse(safeGetItem(STORAGE_KEYS.USERS) || '[]');
        if (Array.isArray(curGeneral)) {
          const updatedGeneral = curGeneral.filter(
            (u: any) => u.id !== opId && (u.email || '').toLowerCase().trim() !== opEmail
          );
          safeSetItem(STORAGE_KEYS.USERS, JSON.stringify(updatedGeneral));
        }
      } catch {}

      // Atualiza os caches específicos de operadores do tenant e do admin
      if (currentUser?.tenantId) {
        try {
          const curOps = JSON.parse(
            safeGetItem(`driftpark_operators_${currentUser.tenantId}`) || '[]'
          );
          const filtered = curOps.filter(
            (u: any) => u.id !== opId && (u.email || '').toLowerCase().trim() !== opEmail
          );
          safeSetItem(`driftpark_operators_${currentUser.tenantId}`, JSON.stringify(filtered));
        } catch {}
      }
      if (currentUser?.email) {
        try {
          const adminOps = JSON.parse(
            safeGetItem(`driftpark_admin_operators_${currentUser.email}`) || '[]'
          );
          const filtered = adminOps.filter(
            (u: any) => u.id !== opId && (u.email || '').toLowerCase().trim() !== opEmail
          );
          safeSetItem(`driftpark_admin_operators_${currentUser.email}`, JSON.stringify(filtered));
        } catch {}
      }

      // Remove de todas as coleções no Cloud Firestore (users e usuarios, por id e por e-mail)
      deleteDocToCloud('users', opId, true, currentUser.tenantId);
      deleteDocToCloud('usuarios', opId, true, currentUser.tenantId);
      if (opEmail && opEmail !== opId) {
        deleteDocToCloud('users', opEmail, true, currentUser.tenantId);
        deleteDocToCloud('usuarios', opEmail, true, currentUser.tenantId);
      }
      flushPendingWrites().catch(() => {});

      // Remove do banco de dados na API em nuvem do servidor (server.ts)
      if (currentUser?.tenantId) {
        deleteOperatorCloud(currentUser.tenantId, opId, opEmail).catch(() => {});
      }

      playTone('alert');
      return true;
    } catch (err) {
      console.warn('Erro ao excluir operador:', err);
      return false;
    }
  };

  // Fleet Operations com persistência e isolamento na Nuvem (API + Firestore + RTDB)
  const addVehicle = (name: string, code: string, category: VehicleCategory, imageUrl?: string) => {
    const newVehicle: Vehicle = {
      id: `veh_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      tenantId: activeTenantKey,
      name: name.trim(),
      code: code.startsWith('#') ? code : `#${code}`,
      category,
      status: 'disponivel',
      batteryLevel: 100,
      totalRuns: 0,
      imageUrl: imageUrl?.trim() || undefined,
    };
    setVehiclesState((prev) => {
      const next = [...prev, newVehicle];
      safeSetItem(STORAGE_KEYS.VEHICLES, JSON.stringify(next));
      if (activeTenantKey) {
        safeSetItem(`driftpark_vehicles_${activeTenantKey}`, JSON.stringify(next));
      }
      return next;
    });

    const targetAdminEmail =
      activeTenantKey === 'tenant_adm_cledison_outlook_com' || isAdmcledisonAccount(activeTenantKey)
        ? 'adm_cledison@outlook.com'
        : (currentUser?.role === 'admin' ? currentUser.email : (currentUser?.adminEmail || currentUser?.email));

    // Grava no Firebase (Firestore + RTDB) e na nuvem do servidor
    saveDocToCloud('veiculos', newVehicle.id, {
      ...newVehicle,
      adminEmail: targetAdminEmail,
      createdBy: currentUser?.email,
    }, true);
    saveVehicleCloud(activeTenantKey, newVehicle);

    playTone('click');
    return true;
  };

  const updateVehicle = (vehicleId: string, data: Partial<Omit<Vehicle, 'id' | 'tenantId'>>) => {
    let updatedItem: Vehicle | null = null;
    setVehiclesState((prev) => {
      const next = prev.map((v) => {
        if (v.id === vehicleId) {
          const finalImg = data.imageUrl !== undefined ? data.imageUrl : v.imageUrl;
          updatedItem = { ...v, ...data, imageUrl: finalImg };
          return updatedItem;
        }
        return v;
      });
      safeSetItem(STORAGE_KEYS.VEHICLES, JSON.stringify(next));
      if (activeTenantKey) {
        safeSetItem(`driftpark_vehicles_${activeTenantKey}`, JSON.stringify(next));
      }
      return next;
    });

    if (updatedItem) {
      saveDocToCloud('veiculos', vehicleId, updatedItem, true);
      saveVehicleCloud(activeTenantKey, updatedItem);
    }
    playTone('click');
  };

  const updateVehicleStatus = (vehicleId: string, status: VehicleStatus) => {
    let updatedItem: Vehicle | null = null;
    setVehiclesState((prev) => {
      const next = prev.map((v) => {
        if (v.id === vehicleId) {
          updatedItem = { ...v, status };
          return updatedItem;
        }
        return v;
      });
      safeSetItem(STORAGE_KEYS.VEHICLES, JSON.stringify(next));
      if (activeTenantKey) {
        safeSetItem(`driftpark_vehicles_${activeTenantKey}`, JSON.stringify(next));
      }
      return next;
    });

    if (updatedItem) {
      saveDocToCloud('veiculos', vehicleId, updatedItem, true);
      saveVehicleCloud(activeTenantKey, updatedItem);
    }
    playTone('click');
  };

  const deleteVehicle = (vehicleId: string) => {
    setVehiclesState((prev) => {
      const next = prev.filter((v) => v.id !== vehicleId);
      safeSetItem(STORAGE_KEYS.VEHICLES, JSON.stringify(next));
      if (activeTenantKey) {
        safeSetItem(`driftpark_vehicles_${activeTenantKey}`, JSON.stringify(next));
      }
      return next;
    });

    deleteDocToCloud('veiculos', vehicleId, true);
    deleteVehicleCloud(activeTenantKey, vehicleId);
    playTone('alert');
  };

  // Rental Operations com persistência na Nuvem (API + Firestore)
  const startRental = (data: {
    vehicleId: string;
    customerName?: string;
    customerPhone?: string;
    durationMinutes: number;
    amount: number;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    mode: RentalMode;
  }) => {
    const vehicle = vehiclesState.find((v) => v.id === data.vehicleId);
    if (!vehicle) return null;

    const rentalId = `rent_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`;
    const startTime = Date.now();
    const endTime = startTime + data.durationMinutes * 60 * 1000;

    const newRental: Rental = {
      id: rentalId,
      tenantId: activeTenantKey,
      vehicleId: vehicle.id,
      vehicleName: vehicle.name,
      vehicleCode: vehicle.code,
      vehicleCategory: vehicle.category,
      vehicleImageUrl: vehicle.imageUrl && !vehicle.imageUrl.startsWith('data:') && vehicle.imageUrl.length < 300 ? vehicle.imageUrl : undefined,
      customerName: (data.customerName && data.customerName.trim()) || `Piloto ${vehicle.code}`,
      customerPhone: (data.customerPhone && data.customerPhone.trim()) || '-',
      durationMinutes: data.durationMinutes,
      amount: data.amount,
      paymentMethod: data.paymentMethod,
      paymentStatus: data.paymentStatus,
      mode: data.mode,
      startTime,
      endTime,
      status: 'ativa',
      operatorId: currentUser?.id || 'op_anon',
      operatorName: currentUser?.name || 'Operador',
      createdAt: startTime,
      adminEmail: currentUser?.email || (isAdmcledisonAccount(activeTenantKey) ? 'adm_cledison@outlook.com' : undefined),
      adminUid: currentUser?.id || (isAdmcledisonAccount(activeTenantKey) ? 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2' : undefined),
      createdBy: currentUser?.email,
    };

    setRentalsState((prev) => {
      const next = [newRental, ...prev];
      safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(next));
      if (activeTenantKey) {
        safeSetItem(`driftpark_rentals_${activeTenantKey}`, JSON.stringify(next));
      }
      return next;
    });

    // Atualiza veículo em uso
    const updatedRuns = (vehicle.totalRuns || 0) + 1;
    const updatedBattery = Math.max(10, (vehicle.batteryLevel || 100) - 5);
    const updatedVeh: Vehicle = {
      ...vehicle,
      status: 'em_uso',
      activeRentalId: rentalId,
      totalRuns: updatedRuns,
      batteryLevel: updatedBattery,
    };

    setVehiclesState((prev) =>
      prev.map((v) => (v.id === vehicle.id ? updatedVeh : v))
    );

    // Se cliente estava na fila, remove
    if (prefilledQueueItem) {
      const qId = prefilledQueueItem.id;
      setQueueState((prev) => prev.filter((q) => q.id !== qId));
      removeFromQueueCloud(activeTenantKey, qId);
      deleteDocToCloud('fila', qId, true);
      setPrefilledQueueItem(null);
    }

    // Grava atomicamente em lote no Firebase Firestore e na API Cloud
    saveDocToCloud('corridas', rentalId, {
      ...newRental,
      adminEmail: currentUser?.email || undefined,
    }, true);
    saveDocToCloud('veiculos', vehicle.id, {
      status: 'em_uso',
      activeRentalId: rentalId,
      totalRuns: updatedRuns,
      batteryLevel: updatedBattery,
    }, true);

    saveRentalCloud(activeTenantKey, newRental);
    saveVehicleCloud(activeTenantKey, updatedVeh);

    playTone('start');
    return rentalId;
  };

  const finishRental = (
    rentalId: string,
    updatedPaymentMethod?: PaymentMethod,
    updatedPaymentStatus?: PaymentStatus
  ) => {
    const rental = rentalsState.find((r) => r.id === rentalId);
    if (!rental) return;

    const finalPaymentMethod = updatedPaymentMethod || rental.paymentMethod;
    const finalPaymentStatus = updatedPaymentStatus || rental.paymentStatus;
    const now = Date.now();

    const finishedRental: Rental = {
      ...rental,
      status: 'concluida',
      endTime: now,
      remainingTimeMs: undefined,
      pausedAt: undefined,
      pauseReason: undefined,
      paymentMethod: finalPaymentMethod,
      paymentStatus: finalPaymentStatus,
      amount: Number(rental.amount) || 0,
    };

    setRentalsState((prev) => {
      const next = prev.map((r) => (r.id === rentalId ? finishedRental : r));
      safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(next));
      if (activeTenantKey) {
        safeSetItem(`driftpark_rentals_${activeTenantKey}`, JSON.stringify(next));
      }
      return next;
    });

    // Libera o veículo
    let releasedVeh: Vehicle | null = null;
    setVehiclesState((prev) =>
      prev.map((v) => {
        if (v.id === rental.vehicleId) {
          releasedVeh = { ...v, status: 'disponivel', activeRentalId: undefined };
          return releasedVeh;
        }
        return v;
      })
    );

    // Grava atomicamente em lote no Firebase Firestore e na API Cloud com todos os campos preservados
    saveDocToCloud('corridas', rentalId, finishedRental, true);
    if (rental.vehicleId) {
      saveDocToCloud('veiculos', rental.vehicleId, { status: 'disponivel', activeRentalId: null }, true);
    }

    saveRentalCloud(activeTenantKey, finishedRental);
    if (releasedVeh) {
      saveVehicleCloud(activeTenantKey, releasedVeh);
    }

    playTone('finish');
  };

  const cancelRental = (rentalId: string) => {
    const rental = rentalsState.find((r) => r.id === rentalId);
    if (!rental) return;
    const now = Date.now();

    const canceledRental: Rental = {
      ...rental,
      status: 'anulada',
      endTime: now,
      remainingTimeMs: undefined,
      pausedAt: undefined,
      pauseReason: undefined,
      amount: Number(rental.amount) || 0,
    };

    setRentalsState((prev) => {
      const next = prev.map((r) => (r.id === rentalId ? canceledRental : r));
      safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(next));
      if (activeTenantKey) {
        safeSetItem(`driftpark_rentals_${activeTenantKey}`, JSON.stringify(next));
      }
      return next;
    });

    // Libera o veículo
    let releasedVeh: Vehicle | null = null;
    setVehiclesState((prev) =>
      prev.map((v) => {
        if (v.id === rental.vehicleId) {
          releasedVeh = { ...v, status: 'disponivel', activeRentalId: undefined };
          return releasedVeh;
        }
        return v;
      })
    );

    // Grava atomicamente no Firebase Firestore e na API Cloud
    saveDocToCloud('corridas', rentalId, canceledRental, true);
    if (rental.vehicleId) {
      saveDocToCloud('veiculos', rental.vehicleId, { status: 'disponivel', activeRentalId: null }, true);
    }

    saveRentalCloud(activeTenantKey, canceledRental);
    if (releasedVeh) {
      saveVehicleCloud(activeTenantKey, releasedVeh);
    }

    playTone('alert');
  };

  const pauseRental = (rentalId: string) => {
    const rental = rentalsState.find((r) => r.id === rentalId);
    if (!rental || rental.status !== 'ativa') return;

    const now = Date.now();
    const remainingTimeMs = Math.max(0, rental.endTime - now);

    const pausedRental: Rental = {
      ...rental,
      status: 'pausada',
      remainingTimeMs,
      pausedAt: now,
    };

    setRentalsState((prev) =>
      prev.map((r) => (r.id === rentalId ? pausedRental : r))
    );

    saveDocToCloud(
      'corridas',
      rentalId,
      {
        status: 'pausada',
        remainingTimeMs,
        pausedAt: now,
      },
      true
    );
    saveRentalCloud(activeTenantKey, pausedRental);

    playTone('alert');
  };

  const resumeRental = (rentalId: string) => {
    const rental = rentalsState.find((r) => r.id === rentalId);
    if (!rental || rental.status !== 'pausada') return;

    const now = Date.now();
    const remainingMs =
      rental.remainingTimeMs !== undefined
        ? rental.remainingTimeMs
        : Math.max(0, rental.endTime - (rental.pausedAt || now));
    const newEndTime = now + remainingMs;

    const resumedRental: Rental = {
      ...rental,
      status: 'ativa',
      endTime: newEndTime,
      remainingTimeMs: undefined,
      pausedAt: undefined,
      pauseReason: undefined,
    };

    setRentalsState((prev) =>
      prev.map((r) => (r.id === rentalId ? resumedRental : r))
    );

    saveDocToCloud(
      'corridas',
      rentalId,
      {
        status: 'ativa',
        endTime: newEndTime,
        remainingTimeMs: null,
        pausedAt: null,
        pauseReason: null,
      },
      true
    );
    saveRentalCloud(activeTenantKey, resumedRental);

    playTone('start');
  };

  // Inserção Manual de Corrida Passada no Histórico (Data retroativa pelo administrador)
  const addPastRental = (data: {
    date: string; // YYYY-MM-DD
    time?: string; // HH:mm
    vehicleId: string;
    durationMinutes: number;
    amount: number;
    paymentMethod: PaymentMethod;
    paymentStatus: PaymentStatus;
    customerName?: string;
    notes?: string;
  }): string | null => {
    const vehicle = vehiclesState.find((v) => v.id === data.vehicleId) || vehiclesState[0];
    const rentalId = `rent_past_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    const [year, month, day] = data.date.split('-').map(Number);
    let hours = 20;
    let minutes = 0;
    if (data.time && data.time.includes(':')) {
      const [h, m] = data.time.split(':').map(Number);
      hours = isNaN(h) ? 20 : h;
      minutes = isNaN(m) ? 0 : m;
    }

    const eventDate = new Date(year, (month || 1) - 1, day || 1, hours, minutes);
    const startTime = eventDate.getTime();
    const endTime = startTime + data.durationMinutes * 60 * 1000;

    const newRental: Rental = {
      id: rentalId,
      tenantId: activeTenantKey,
      vehicleId: vehicle ? vehicle.id : 'veh_manual',
      vehicleName: vehicle ? vehicle.name : 'Corrida Manual',
      vehicleCode: vehicle ? vehicle.code : '#PAST',
      vehicleCategory: vehicle ? vehicle.category : 'DRIFT',
      customerName: (data.customerName && data.customerName.trim()) || (vehicle ? `Piloto ${vehicle.code}` : 'Piloto Retroativo'),
      customerPhone: '-',
      durationMinutes: data.durationMinutes,
      amount: Number(data.amount) || 0,
      paymentMethod: data.paymentMethod,
      paymentStatus: data.paymentStatus,
      mode: 'manual',
      startTime,
      endTime,
      status: 'concluida',
      operatorId: currentUser?.id || 'admin',
      operatorName: currentUser?.name || 'Administrador',
      createdAt: startTime,
      notes: data.notes?.trim() || undefined,
      isManualPastEntry: true,
    };

    setRentalsState((prev) => {
      const next = [newRental, ...prev];
      safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(next));
      if (activeTenantKey) {
        safeSetItem(`driftpark_rentals_${activeTenantKey}`, JSON.stringify(next));
      }
      return next;
    });

    saveDocToCloud('corridas', rentalId, {
      ...newRental,
      adminEmail: currentUser?.email || undefined,
    }, 'rentals');
    saveRentalCloud(activeTenantKey, newRental);

    playTone('click');
    return rentalId;
  };

  // Inserção de Fechamento / Faturamento Total da Noite / Dia Retroativo
  const addPastDaySummary = (data: {
    date: string;
    shiftName?: string;
    totalAmount: number;
    pixAmount: number;
    cardAmount: number;
    cashAmount: number;
    totalRuns: number;
    notes?: string;
  }): boolean => {
    const rentalId = `close_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const [year, month, day] = data.date.split('-').map(Number);
    const eventDate = new Date(year, (month || 1) - 1, day || 1, 22, 0); // 22:00
    const timestamp = eventDate.getTime();

    const closureEntry: Rental = {
      id: rentalId,
      tenantId: activeTenantKey,
      vehicleId: 'veh_closure',
      vehicleName: data.shiftName?.trim() || 'Fechamento da Noite',
      vehicleCode: '#NOITE',
      vehicleCategory: 'DRIFT',
      customerName: `Fechamento ${data.date}`,
      customerPhone: '-',
      durationMinutes: data.totalRuns || 1,
      amount: Number(data.totalAmount) || 0,
      paymentMethod: data.pixAmount > 0 ? 'PIX' : data.cardAmount > 0 ? 'CARTAO' : 'DINHEIRO',
      paymentStatus: 'PAGO',
      mode: 'manual',
      startTime: timestamp,
      endTime: timestamp + 3600000,
      status: 'concluida',
      operatorId: currentUser?.id || 'admin',
      operatorName: currentUser?.name || 'Administrador',
      createdAt: timestamp,
      notes: data.notes?.trim() || undefined,
      isNightClosure: true,
      closureDetails: {
        totalRuns: data.totalRuns,
        pixAmount: data.pixAmount,
        cardAmount: data.cardAmount,
        cashAmount: data.cashAmount,
        shiftName: data.shiftName,
      },
    };

    setRentalsState((prev) => {
      const next = [closureEntry, ...prev];
      safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(next));
      if (activeTenantKey) {
        safeSetItem(`driftpark_rentals_${activeTenantKey}`, JSON.stringify(next));
      }
      return next;
    });

    saveDocToCloud('corridas', rentalId, {
      ...closureEntry,
      adminEmail: currentUser?.email || undefined,
    }, true);
    saveRentalCloud(activeTenantKey, closureEntry);

    // Conferência e envio imediato de todas as alterações pendentes no encerramento da noite
    reconcilePendingWrites().catch(() => {});
    flushPendingWrites().catch(() => {});

    playTone('click');
    return true;
  };

  const extendRental = (rentalId: string, additionalMinutes: number, additionalAmount: number) => {
    let updatedR: Rental | null = null;
    setRentalsState((prev) =>
      prev.map((r) => {
        if (r.id === rentalId) {
          const isPaused = r.status === 'pausada';
          const additionalMs = additionalMinutes * 60 * 1000;
          const newEndTime = r.endTime + additionalMs;
          const newRemaining =
            (r.remainingTimeMs ?? Math.max(0, r.endTime - Date.now())) + additionalMs;

          updatedR = {
            ...r,
            durationMinutes: r.durationMinutes + additionalMinutes,
            amount: r.amount + additionalAmount,
            endTime: newEndTime,
            remainingTimeMs: isPaused ? newRemaining : undefined,
          };
          return updatedR;
        }
        return r;
      })
    );

    if (updatedR) {
      const payload: Record<string, any> = {
        durationMinutes: (updatedR as Rental).durationMinutes,
        amount: (updatedR as Rental).amount,
        endTime: (updatedR as Rental).endTime,
      };
      if ((updatedR as Rental).remainingTimeMs !== undefined) {
        payload.remainingTimeMs = (updatedR as Rental).remainingTimeMs;
      }
      saveDocToCloud('corridas', rentalId, payload, true);
      saveRentalCloud(activeTenantKey, updatedR);
    }
    playTone('start');
  };

  const updateRentalPayment = (
    rentalId: string,
    paymentMethod: PaymentMethod,
    paymentStatus: PaymentStatus
  ) => {
    let updatedR: Rental | null = null;
    setRentalsState((prev) => {
      const next = prev.map((r) => {
        if (r.id === rentalId) {
          updatedR = { ...r, paymentMethod, paymentStatus, amount: Number(r.amount) || 0 };
          return updatedR;
        }
        return r;
      });
      safeSetItem(STORAGE_KEYS.RENTALS, JSON.stringify(next));
      if (activeTenantKey) {
        safeSetItem(`driftpark_rentals_${activeTenantKey}`, JSON.stringify(next));
      }
      return next;
    });

    if (updatedR) {
      saveDocToCloud('corridas', rentalId, updatedR, true);
      saveRentalCloud(activeTenantKey, updatedR);
    }
    playTone('click');
  };

  const deleteRental = (rentalId: string) => {
    const rental = rentalsState.find((r) => r.id === rentalId);
    if (rental && (rental.status === 'ativa' || rental.status === 'pausada') && rental.vehicleId) {
      // Libera o carrinho caso a corrida ainda estivesse ativa ou pausada
      let freedVeh: Vehicle | null = null;
      setVehiclesState((prev) =>
        prev.map((v) => {
          if (v.id === rental.vehicleId) {
            freedVeh = { ...v, status: 'disponivel', activeRentalId: undefined };
            return freedVeh;
          }
          return v;
        })
      );
      if (freedVeh) {
        saveDocToCloud('veiculos', rental.vehicleId, { status: 'disponivel', activeRentalId: null }, true);
        saveVehicleCloud(activeTenantKey, freedVeh);
      }
    }
    setRentalsState((prev) => prev.filter((r) => r.id !== rentalId));

    deleteDocToCloud('corridas', rentalId, true, activeTenantKey);
    deleteRentalCloud(activeTenantKey, rentalId);
    playTone('alert');
  };

  const clearRentalHistory = () => {
    const toDelete = rentalsState.filter(
      (r) =>
        (r.tenantId === activeTenantKey || r.tenantId === currentTenant.id) &&
        r.status !== 'ativa' &&
        r.status !== 'pausada'
    );
    // Apaga todas as corridas concluídas/anuladas do tenant atual (mantém as ativas e pausadas)
    setRentalsState((prev) =>
      prev.filter(
        (r) =>
          (r.tenantId !== activeTenantKey && r.tenantId !== currentTenant.id) ||
          r.status === 'ativa' ||
          r.status === 'pausada'
      )
    );

    toDelete.forEach((r) => {
      deleteDocToCloud('corridas', r.id, true, activeTenantKey);
    });
    clearRentalHistoryCloud(activeTenantKey);
    playTone('alert');
  };

  // Queue Operations com persistência na Nuvem (API + Firestore)
  const addToQueue = (
    customerName: string,
    customerPhone: string,
    categoryDesired: VehicleCategory,
    durationMinutes: number
  ) => {
    const newItem: QueueItem = {
      id: `queue_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      tenantId: activeTenantKey,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      categoryDesired,
      durationMinutes,
      status: 'aguardando',
      addedAt: Date.now(),
    };
    setQueueState((prev) => [...prev, newItem]);

    saveDocToCloud('fila', newItem.id, {
      ...newItem,
      adminEmail: currentUser?.email || undefined,
    }, true);
    addToQueueCloud(activeTenantKey, newItem);

    playTone('click');
  };

  const removeFromQueue = (queueId: string) => {
    setQueueState((prev) => prev.filter((q) => q.id !== queueId));

    deleteDocToCloud('fila', queueId, true, activeTenantKey);
    removeFromQueueCloud(activeTenantKey, queueId);
    playTone('alert');
  };

  const clearQueue = () => {
    const toDelete = queueState.filter((q) => q.tenantId === activeTenantKey || q.tenantId === currentTenant.id);
    setQueueState((prev) => prev.filter((q) => q.tenantId !== activeTenantKey && q.tenantId !== currentTenant.id));

    toDelete.forEach((q) => {
      deleteDocToCloud('fila', q.id, true, activeTenantKey);
    });
    clearQueueCloud(activeTenantKey);
    playTone('alert');
  };

  const callQueueItemToTrack = (queueItem: QueueItem) => {
    setPrefilledQueueItem(queueItem);
    setActiveTab('novo');
    playTone('start');
  };

  // Export CSV Daily Report
  const exportDailyReport = () => {
    const tenantRentals = rentals.filter((r) => {
      if (!r) return false;
      const today = new Date().toDateString();
      const ts = r.createdAt || r.startTime;
      return ts ? new Date(ts).toDateString() === today : false;
    });

    const headers = [
      'Data/Hora',
      'Veículo',
      'Categoria',
      'Cliente',
      'Telefone',
      'Duração (Min)',
      'Valor (R$)',
      'Forma Pagamento',
      'Status Pagamento',
      'Status Corrida',
      'Operador Responsável',
      'Tenant/Parque',
    ];

    const rows = tenantRentals.map((r) => [
      new Date(r.startTime || r.createdAt || Date.now()).toLocaleString('pt-BR'),
      `"${r.vehicleCode} - ${r.vehicleName}"`,
      r.vehicleCategory,
      `"${r.customerName}"`,
      `"${r.customerPhone}"`,
      r.durationMinutes,
      (Number(r.amount) || 0).toFixed(2).replace('.', ','),
      r.paymentMethod,
      r.paymentStatus === 'PAGO' ? 'PAGO' : 'NÃO PAGO',
      r.status.toUpperCase(),
      `"${r.operatorName}"`,
      `"${currentTenant.name}"`,
    ]);

    const csvContent =
      '\uFEFF' + [headers.join(';'), ...rows.map((row) => row.join(';'))].join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const dateStr = new Date().toISOString().split('T')[0];
    link.setAttribute('download', `DriftPark_Relatorio_Diario_${dateStr}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    playTone('finish');
  };

  const persistPricingToCloud = (normalizedPricing: Record<number, number>) => {
    tenantExistsInCloudRef.current.add(activeTenantKey);
    setAllTenants((prev) => {
      const updated = prev.map((t) =>
        t.id === currentTenant.id || t.id === activeTenantKey
          ? { ...t, pricing: normalizedPricing }
          : t
      );
      safeSetItem(STORAGE_KEYS.TENANTS, JSON.stringify(updated));
      return updated;
    });

    updateDoc(doc(db, 'tenants', activeTenantKey), {
      pricing: normalizedPricing,
      updatedAt: Date.now(),
    }).catch(() =>
      saveDocToCloud(
        'tenants',
        activeTenantKey,
        {
          id: activeTenantKey,
          name: currentTenant.name || 'DRIFT PARK',
          city: currentTenant.city || 'Pista Principal',
          document: currentTenant.document || '00.000.000/0001-00',
          pricing: normalizedPricing,
          updatedAt: Date.now(),
        },
        true
      ).catch(() => false)
    );
    updatePricingCloud(activeTenantKey, normalizedPricing, true);
  };

  const updatePriceTier = (durationMinutes: number, price: number, previousDurationMinutes?: number) => {
    const mins = Math.round(Number(durationMinutes));
    const val = Number(price);
    if (!Number.isFinite(mins) || mins <= 0 || !Number.isFinite(val) || val <= 0) return;

    const nextPricing: Record<number, number> = { ...(currentTenant.pricing || {}) };
    if (previousDurationMinutes !== undefined && previousDurationMinutes !== mins) {
      delete nextPricing[previousDurationMinutes];
    }
    nextPricing[mins] = val;

    const normalizedPricing = normalizePricingMap(nextPricing);
    persistPricingToCloud(normalizedPricing);
    playTone('click');
  };

  const removePriceTier = (durationMinutes: number) => {
    const nextPricing: Record<number, number> = { ...(currentTenant.pricing || {}) };
    const keys = Object.keys(nextPricing);
    if (keys.length <= 1) return;
    delete nextPricing[durationMinutes];
    const normalizedPricing = normalizePricingMap(nextPricing);
    persistPricingToCloud(normalizedPricing);
    playTone('alert');
  };

  // =========================================================================
  // 8. ADMINISTRADOR SUPREMO & SISTEMA DE NOTIFICAÇÕES DE VENCIMENTO (5 DIAS)
  // =========================================================================
  const unreadNotificationsCount = React.useMemo(
    () =>
      accountNotifications.filter(
        (n) => n && !n.read && !isObsoleteBillingNotice(n, currentTenant?.planExpiresAt)
      ).length,
    [accountNotifications, currentTenant?.planExpiresAt]
  );

  // Remove imediatamente qualquer aviso obsoleto (ex: 30d/18d) quando a validade muda
  useEffect(() => {
    setAccountNotifications((prev) => {
      const cleaned = prev.filter((n) => !isObsoleteBillingNotice(n, currentTenant?.planExpiresAt));
      return cleaned.length === prev.length ? prev : cleaned;
    });
  }, [currentTenant?.planExpiresAt, activeTenantKey]);

  // Carrega configurações de cobrança Pix e avisos do tenant atual + listener em tempo real
  useEffect(() => {
    if (!currentUser || !activeTenantKey) return;

    let cancelled = false;

    const loadBillingAndNotices = async () => {
      try {
        const [apiNoticesRes, fsMasterCfgDoc] = await Promise.all([
          fetchTenantNotificationsCloud(activeTenantKey),
          getDoc(doc(db, 'master_config', 'billing')).catch((err) => {
            handleFirestoreError(err, OperationType.GET, 'master_config/billing');
            return null;
          }),
        ]);

        if (cancelled) return;

        if (fsMasterCfgDoc && fsMasterCfgDoc.exists && fsMasterCfgDoc.exists()) {
          const cfg = fsMasterCfgDoc.data() as MasterBillingConfig;
          setMasterBillingConfig((prev) => ({
            ...prev,
            ...cfg,
            pixReceiverName: cfg.pixReceiverName || prev.pixReceiverName || 'Michel Lima',
            defaultMonthlyPrice: Number(cfg.defaultMonthlyPrice) || prev.defaultMonthlyPrice || 99.9,
          }));
        } else if (apiNoticesRes?.config) {
          setMasterBillingConfig((prev) => ({ ...prev, ...apiNoticesRes.config }));
        }

        const effectiveExpiresAt =
          apiNoticesRes?.subscription?.planExpiresAt || currentTenant?.planExpiresAt;

        if (apiNoticesRes?.subscription && !isSuperAdmin) {
          const sub = apiNoticesRes.subscription;
          setAllTenants((prev) =>
            prev.map((t) =>
              t.id === activeTenantKey
                ? {
                    ...t,
                    active: sub.active,
                    isSuspended: sub.isSuspended,
                    planExpiresAt: sub.planExpiresAt || t.planExpiresAt,
                    subscriptionStatus: (sub.subscriptionStatus as SubscriptionStatus) || t.subscriptionStatus,
                  }
                : t
            )
          );
        }

        if (apiNoticesRes?.notifications && apiNoticesRes.notifications.length > 0 && !isSuperAdmin) {
          setAccountNotifications((prev) => {
            const map = new Map<string, AccountNotification>();
            prev.forEach((n) => {
              if (n && n.id && !isObsoleteBillingNotice(n, effectiveExpiresAt)) {
                map.set(n.id, n);
              }
            });
            apiNoticesRes.notifications.forEach((n) => {
              if (n && n.id && !isObsoleteBillingNotice(n, effectiveExpiresAt)) {
                const existing = map.get(n.id);
                map.set(n.id, existing ? { ...n, read: existing.read || n.read } : n);
              }
            });
            return Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
          });
        }
      } catch {}
    };

    loadBillingAndNotices();

    // Listener em tempo real na coleção notifications filtrada por tenantId
    let unsubNotif = () => {};
    if (!isSuperAdmin) {
      try {
        const qNotif = query(
          collection(db, 'notifications'),
          where('tenantId', '==', activeTenantKey),
          limit(25)
        );
        unsubNotif = onSnapshot(
          qNotif,
          (snap) => {
            const fsList: AccountNotification[] = [];
            snap.forEach((dSnap) => {
              const d = dSnap.data();
              if (!d) return;
              const notifObj: AccountNotification = {
                id: dSnap.id || d.id,
                tenantId: d.tenantId || activeTenantKey,
                recipientEmail: d.recipientEmail,
                title: d.title || 'Aviso do Sistema',
                message: d.message || '',
                type: d.type || 'manual_billing',
                daysRemaining: d.daysRemaining,
                expiresAt: d.expiresAt,
                read: Boolean(d.read),
                createdAt: d.createdAt || Date.now(),
                createdBy: d.createdBy || 'sistema',
              };
              if (isObsoleteBillingNotice(notifObj, currentTenant?.planExpiresAt)) {
                // Limpa avisos antigos (ex: 30d/18d) gravados anteriormente no Firestore
                deleteDocToCloud('notifications', dSnap.id).catch(() => {});
                return;
              }
              fsList.push(notifObj);
            });
            setAccountNotifications((prev) => {
              const map = new Map<string, AccountNotification>();
              prev.forEach((n) => {
                if (n && n.id && !isObsoleteBillingNotice(n, currentTenant?.planExpiresAt)) {
                  map.set(n.id, n);
                }
              });
              fsList.forEach((n) => {
                const existing = map.get(n.id);
                map.set(n.id, existing ? { ...n, read: existing.read || n.read } : n);
              });
              return Array.from(map.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
            });
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'notifications');
          }
        );
      } catch {}
    }

    return () => {
      cancelled = true;
      unsubNotif();
    };
  }, [activeTenantKey, currentUser?.id, isSuperAdmin, currentTenant?.planExpiresAt]);

  // Verificação automática exclusivamente quando faltarem 5 dias (ou vencida) para a conta atual
  useEffect(() => {
    if (!currentUser || isSuperAdmin || !currentTenant?.planExpiresAt) return;
    const expiresAt = Number(currentTenant.planExpiresAt);
    if (!expiresAt) return;
    const daysRemaining = computeDaysRemaining(expiresAt);
    if (daysRemaining === null || daysRemaining > 5) return;

    const dateStr = new Date(expiresAt).toLocaleDateString('pt-BR');
    const pixHint = masterBillingConfig.pixKey
      ? ` Chave Pix: ${masterBillingConfig.pixKey} (${masterBillingConfig.pixReceiverName || 'Michel Lima'}).`
      : ' Faça o pagamento via Pix e envie ao administrador para renovar por +1 mês.';

    let notifId = '';
    let type: AccountNotification['type'] = 'warning_5d';
    let title = '';
    let message = '';

    if (daysRemaining <= 0) {
      notifId = `notif_${activeTenantKey}_expired_${expiresAt}`;
      type = 'expired';
      title = 'Assinatura Vencida — Renovação Necessária';
      message = `Sua assinatura do Drift Park venceu em ${dateStr}.${pixHint}`;
    } else {
      notifId = `notif_${activeTenantKey}_5d_${expiresAt}`;
      type = 'warning_5d';
      title = `Faltam ${daysRemaining} dia${daysRemaining === 1 ? '' : 's'} para o vencimento`;
      message = `Sua assinatura do Drift Park vence em ${dateStr}. Faça o pagamento via Pix para manter sua conta ativa.${pixHint}`;
    }

    const dispatchKey = `driftpark_notified_${notifId}`;
    setAccountNotifications((prev) => {
      if (prev.some((n) => n.id === notifId)) return prev;
      const autoNotice: AccountNotification = {
        id: notifId,
        tenantId: activeTenantKey,
        recipientEmail: currentUser.email,
        title,
        message,
        type,
        daysRemaining,
        expiresAt,
        read: false,
        createdAt: Date.now(),
        createdBy: 'sistema',
      };
      saveDocToCloud('notifications', notifId, autoNotice, false).catch(() => {});

      // Disparo único de notificação ao atingir a janela de 5 dias
      try {
        if (!safeGetItem(dispatchKey)) {
          safeSetItem(dispatchKey, String(Date.now()));
          playTone('alert');
          if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
            new Notification(title, { body: message });
          }
        }
      } catch {}

      return [autoNotice, ...prev];
    });
  }, [currentTenant?.planExpiresAt, activeTenantKey, currentUser?.email, isSuperAdmin, masterBillingConfig.pixKey]);

  const markAccountNotificationRead = async (notificationId?: string) => {
    const targets = notificationId
      ? accountNotifications.filter((n) => n.id === notificationId)
      : accountNotifications.filter((n) => !n.read);

    setAccountNotifications((prev) =>
      prev.map((n) => (!notificationId || n.id === notificationId ? { ...n, read: true } : n))
    );

    if (activeTenantKey) {
      markNotificationReadCloud(activeTenantKey, notificationId).catch(() => {});
    }
    for (const target of targets) {
      saveDocToCloud('notifications', target.id, { ...target, read: true }, false).catch(() => {});
    }
  };

  const loadMonitoredAccounts = async () => {
    if (!isSuperAdmin) return;
    setLoadingMonitoredAccounts(true);
    try {
      const [apiRes, snapTenants, snapUsers, snapUsuarios, snapNotifs, snapVehs, snapRentals, snapDeleted, cfgDoc] = await Promise.all([
        fetchMasterAccountsCloud().catch(() => null),
        getDocs(query(collection(db, 'tenants'), limit(200))).catch((err) => {
          handleFirestoreError(err, OperationType.LIST, 'tenants');
          return null;
        }),
        getDocs(query(collection(db, 'users'), limit(300))).catch((err) => {
          handleFirestoreError(err, OperationType.LIST, 'users');
          return null;
        }),
        getDocs(query(collection(db, 'usuarios'), limit(200))).catch(() => null),
        getDocs(query(collection(db, 'notifications'), limit(150))).catch((err) => {
          handleFirestoreError(err, OperationType.LIST, 'notifications');
          return null;
        }),
        getDocs(query(collection(db, 'veiculos'), limit(250))).catch(() => null),
        getDocs(query(collection(db, 'corridas'), limit(300))).catch(() => null),
        getDocs(query(collection(db, 'deleted_accounts'), limit(200))).catch(() => null),
        getDoc(doc(db, 'master_config', 'billing')).catch(() => null),
      ]);

      if (cfgDoc && cfgDoc.exists && cfgDoc.exists()) {
        const cfg = cfgDoc.data() as MasterBillingConfig;
        setMasterBillingConfig((prev) => ({ ...prev, ...cfg }));
      } else if (apiRes?.config) {
        setMasterBillingConfig((prev) => ({ ...prev, ...apiRes.config }));
      }

      // Build deleted tombstones set (local + Firestore)
      const deletedKeys = getLocalDeletedAccountKeys();
      snapDeleted?.forEach((dSnap) => {
        const d = dSnap.data();
        if (!d) return;
        const tid = String(d.tenantId || '').toLowerCase().trim();
        const em = String(d.email || '').toLowerCase().trim();
        if (tid && tid !== 'tenant_drift_01') deletedKeys.add(tid);
        if (em && !isSuperAdminEmail(em)) deletedKeys.add(em);
      });

      const normTenantKey = (rawId: string): string => {
        if (!rawId) return 'tenant_adm_cledison_outlook_com';
        if (isAdmcledisonAccount(rawId)) return 'tenant_adm_cledison_outlook_com';
        if (isMichelAliasToken(rawId)) return 'tenant_drift_01';
        return rawId;
      };

      const isTombstoned = (rawId?: string, canonicalId?: string, email?: string): boolean => {
        const cleanRaw = (rawId || '').toLowerCase().trim();
        const cleanCanon = (canonicalId || '').toLowerCase().trim();
        const cleanEmail = (email || '').toLowerCase().trim();
        if (cleanRaw && cleanRaw !== 'tenant_drift_01' && deletedKeys.has(cleanRaw)) return true;
        if (
          cleanCanon &&
          cleanCanon !== 'tenant_drift_01' &&
          cleanCanon !== 'tenant_adm_cledison_outlook_com' &&
          deletedKeys.has(cleanCanon)
        ) {
          return true;
        }
        if (cleanEmail && !isSuperAdminEmail(cleanEmail) && deletedKeys.has(cleanEmail)) return true;
        return false;
      };

      const accountsMap = new Map<string, MonitoredAccountSummary>();
      const updatedAtMap = new Map<string, number>();

      const addRawTenantId = (acc: MonitoredAccountSummary, rawId?: string) => {
        if (!rawId) return;
        const set = new Set(acc.rawTenantIds || []);
        set.add(rawId);
        acc.rawTenantIds = Array.from(set);
      };

      const ensureAccount = (rawTenantId: string): MonitoredAccountSummary => {
        const key = normTenantKey(rawTenantId);
        let acc = accountsMap.get(key);
        if (!acc) {
          acc = {
            tenantId: key,
            parkName: key === 'tenant_adm_cledison_outlook_com' ? 'DRIFT PARK' : key === 'tenant_drift_01' ? 'Drift Park Michel' : 'Drift Park',
            city: 'Pista Principal',
            ownerName: key === 'tenant_adm_cledison_outlook_com' ? 'Admcledison' : key === 'tenant_drift_01' ? 'Michel Lima' : '',
            ownerEmail: key === 'tenant_adm_cledison_outlook_com' ? 'adm_cledison@outlook.com' : key === 'tenant_drift_01' ? SUPER_ADMIN_EMAIL : '',
            active: true,
            isSuspended: false,
            subscriptionStatus: key === 'tenant_drift_01' ? 'ativa' : 'pendente',
            daysRemaining: null,
            vehiclesCount: 0,
            operatorsCount: 0,
            rentalsCount: 0,
            activeRentalsCount: 0,
            operators: [],
            users: [],
            notifications: [],
            rawTenantIds: [rawTenantId],
          };
          accountsMap.set(key, acc);
        }
        addRawTenantId(acc, rawTenantId);
        return acc;
      };

      // 1. Seed from server API accounts
      if (apiRes?.accounts) {
        apiRes.accounts.forEach((srvAcc) => {
          const canon = normTenantKey(srvAcc.tenantId);
          if (isTombstoned(srvAcc.tenantId, canon, srvAcc.ownerEmail)) return;
          if (isMockEmail(srvAcc.ownerEmail) || isDeactivatedAccount(srvAcc.ownerEmail)) return;

          const acc = ensureAccount(srvAcc.tenantId);
          const cleanUsers = (Array.isArray(srvAcc.users) ? srvAcc.users : []).filter((u) => {
            const em = (u.email || '').toLowerCase().trim();
            return em && !isMockEmail(em) && !isDeactivatedAccount(em) && !isLegacyAliasEmail(em) && !deletedKeys.has(em) && !isOperatorDeleted(em, u.id);
          });
          const cleanOps = (Array.isArray(srvAcc.operators) ? srvAcc.operators : []).filter((u) => {
            const em = (u.email || '').toLowerCase().trim();
            return em && !isMockEmail(em) && !isDeactivatedAccount(em) && !isLegacyAliasEmail(em) && !deletedKeys.has(em) && !isOperatorDeleted(em, u.id);
          });

          Object.assign(acc, {
            ...acc,
            ...srvAcc,
            tenantId: canon,
            ownerEmail: isLegacyAliasEmail(srvAcc.ownerEmail) ? acc.ownerEmail : (srvAcc.ownerEmail || acc.ownerEmail),
            operators: cleanOps,
            operatorsCount: cleanOps.length,
            users: cleanUsers,
            notifications: Array.isArray(srvAcc.notifications)
              ? srvAcc.notifications.filter((n) => !isObsoleteBillingNotice(n, srvAcc.planExpiresAt))
              : [],
          });
          addRawTenantId(acc, srvAcc.tenantId);
          if (srvAcc.lastActivityAt) {
            updatedAtMap.set(canon, Math.max(updatedAtMap.get(canon) || 0, Number(srvAcc.lastActivityAt)));
          }
        });
      }

      // 2. Merge Firestore tenants
      if (snapTenants) {
        snapTenants.forEach((dSnap) => {
          const d = dSnap.data();
          if (!d) return;
          const rawId = dSnap.id || d.id;
          const rawOwnerEmail = String(d.ownerEmail || '').toLowerCase().trim();
          const canonKey = isMichelAliasToken(rawOwnerEmail) || isSuperAdminEmail(rawOwnerEmail)
            ? 'tenant_drift_01'
            : isAdmcledisonAccount(rawOwnerEmail)
            ? 'tenant_adm_cledison_outlook_com'
            : normTenantKey(rawId);

          if (isMockEmail(rawOwnerEmail) || isDeactivatedAccount(rawOwnerEmail)) return;
          if (isTombstoned(rawId, canonKey, rawOwnerEmail)) return;

          const acc = ensureAccount(canonKey);
          addRawTenantId(acc, rawId);
          if (d.id) addRawTenantId(acc, String(d.id));

          const prevTs = updatedAtMap.get(canonKey) || 0;
          const docTs = Number(d.updatedAt || d.lastPaymentAt || 0);
          const docLastPay = Number(d.lastPaymentAt || 0);
          const prevLastPay = Number(acc.lastPaymentAt || 0);
          const docIsNewerOrFirst =
            !acc.planExpiresAt ||
            docLastPay > prevLastPay ||
            (docLastPay === prevLastPay && docTs >= prevTs);

          if (d.name && (canonKey !== 'tenant_drift_01' || rawId === 'tenant_drift_01')) acc.parkName = d.name;
          if (d.city) acc.city = d.city;
          if (rawOwnerEmail && !isLegacyAliasEmail(rawOwnerEmail)) {
            if (canonKey === 'tenant_drift_01') {
              acc.ownerEmail = SUPER_ADMIN_EMAIL;
            } else {
              acc.ownerEmail = rawOwnerEmail;
            }
          }
          if (d.ownerName && (!isLegacyAliasEmail(rawOwnerEmail) || !acc.ownerName)) {
            acc.ownerName = d.ownerName;
          }
          if (d.planExpiresAt && docIsNewerOrFirst) {
            acc.planExpiresAt = Number(d.planExpiresAt);
          }
          if (docIsNewerOrFirst && (d.planExpiresAt || d.lastValidatedBy || d.isSuspended !== undefined || !acc.lastPaymentAt)) {
            if (d.isSuspended !== undefined) {
              acc.isSuspended = Boolean(d.isSuspended);
              acc.active = !acc.isSuspended;
            } else if (d.active !== undefined) {
              acc.active = Boolean(d.active);
              acc.isSuspended = !acc.active;
            }
          }
          if (d.lastPaymentAt) acc.lastPaymentAt = Math.max(acc.lastPaymentAt || 0, Number(d.lastPaymentAt));
          if (d.lastPaymentAmount) acc.lastPaymentAmount = Number(d.lastPaymentAmount);
          if (d.lastPaymentMethod) acc.lastPaymentMethod = d.lastPaymentMethod;
          if (d.lastValidatedBy) acc.lastValidatedBy = d.lastValidatedBy;
          if (d.monthlyPrice) acc.monthlyPrice = Number(d.monthlyPrice);
          if (docTs) {
            acc.lastActivityAt = Math.max(acc.lastActivityAt || 0, docTs);
            updatedAtMap.set(canonKey, Math.max(prevTs, docTs));
          }
        });
      }

      // 3. Merge Firestore users / admins / operators (only create account card if user is admin or account already exists)
      const processUser = (dSnap: any) => {
        const d = dSnap.data ? dSnap.data() : dSnap;
        if (!d || !d.email) return;
        const em = String(d.email).toLowerCase().trim();
        const docId = String(dSnap.id || d.id || em);
        if (
          isMockEmail(em) ||
          isDeactivatedAccount(em) ||
          isLegacyAliasEmail(em) ||
          deletedKeys.has(em) ||
          isOperatorDeleted(em, docId)
        ) {
          return;
        }

        const rawUserTenant = String(d.tenantId || `tenant_${em.replace(/[^a-zA-Z0-9]/g, '_')}`);
        const targetTenant =
          isMichelAliasToken(em) || isSuperAdminEmail(em) || isMichelAliasToken(rawUserTenant)
            ? 'tenant_drift_01'
            : isAdmcledisonAccount(em) || isAdmcledisonAccount(d.adminEmail) || isAdmcledisonAccount(rawUserTenant)
            ? 'tenant_adm_cledison_outlook_com'
            : normTenantKey(rawUserTenant);

        if (isTombstoned(rawUserTenant, targetTenant, em)) return;

        // Nunca cria conta fantasma a partir de operador órfão sem tenant
        if (!accountsMap.has(targetTenant) && d.role !== 'admin') {
          return;
        }

        const acc = ensureAccount(targetTenant);
        const userObj: UserProfile = {
          id: docId,
          email: em,
          name: d.name || em.split('@')[0],
          role: d.role === 'admin' ? 'admin' : 'operador',
          tenantId: targetTenant,
          phone: d.phone,
          createdAt: d.createdAt || Date.now(),
          adminEmail: d.adminEmail,
          adminName: d.adminName,
          createdBy: d.createdBy,
        };

        acc.users = Array.isArray(acc.users) ? acc.users : [];
        if (!acc.users.some((u) => u.email.toLowerCase() === em)) {
          acc.users.push(userObj);
        }

        if (userObj.role === 'admin') {
          if (!acc.ownerEmail || isSuperAdminEmail(em)) acc.ownerEmail = em;
          if (!acc.ownerName) acc.ownerName = userObj.name;
        } else {
          if (!acc.operators.some((o) => o.email.toLowerCase() === em)) {
            acc.operators.push(userObj);
          }
        }
        acc.operatorsCount = acc.operators.length;
      };

      snapUsers?.forEach(processUser);
      snapUsuarios?.forEach(processUser);

      // 4. Merge vehicle telemetry counts
      const vehByTenant = new Map<string, Set<string>>();
      snapVehs?.forEach((dSnap) => {
        const d = dSnap.data();
        if (!d || isMockVehicle(d)) return;
        const tKey = normTenantKey(d.tenantId || (isAdmcledisonAccount(d.adminEmail) ? 'tenant_adm_cledison_outlook_com' : ''));
        if (!tKey || !accountsMap.has(tKey)) return;
        if (!vehByTenant.has(tKey)) vehByTenant.set(tKey, new Set());
        vehByTenant.get(tKey)!.add(dSnap.id || d.id);
      });
      vehByTenant.forEach((set, tKey) => {
        const acc = accountsMap.get(tKey);
        if (acc) {
          acc.vehiclesCount = Math.max(acc.vehiclesCount, set.size);
        }
      });

      // 5. Merge rental counts & last activity
      const rentStats = new Map<string, { total: number; active: number; lastTs: number }>();
      snapRentals?.forEach((dSnap) => {
        const d = dSnap.data();
        if (!d || d.isDeleted || d.isMock || isMockRental(d)) return;
        const tKey = normTenantKey(d.tenantId || (isAdmcledisonAccount(d.adminEmail) ? 'tenant_adm_cledison_outlook_com' : ''));
        if (!tKey || !accountsMap.has(tKey)) return;
        const cur = rentStats.get(tKey) || { total: 0, active: 0, lastTs: 0 };
        cur.total += 1;
        if (d.status === 'ativa' || d.status === 'pausada') cur.active += 1;
        cur.lastTs = Math.max(cur.lastTs, Number(d.createdAt || d.startTime || 0));
        rentStats.set(tKey, cur);
      });
      rentStats.forEach((st, tKey) => {
        const acc = accountsMap.get(tKey);
        if (acc) {
          acc.rentalsCount = Math.max(acc.rentalsCount, st.total);
          acc.activeRentalsCount = Math.max(acc.activeRentalsCount, st.active);
          acc.lastActivityAt = Math.max(acc.lastActivityAt || 0, st.lastTs);
        }
      });

      // 6. Merge notifications (ignora avisos antigos de 30d/18d e limpa do Firestore)
      snapNotifs?.forEach((dSnap) => {
        const d = dSnap.data();
        if (!d || !d.tenantId) return;
        const tKey = normTenantKey(d.tenantId);
        const acc = accountsMap.get(tKey);
        const notif: AccountNotification = {
          id: dSnap.id || d.id,
          tenantId: tKey,
          recipientEmail: d.recipientEmail,
          title: d.title || 'Aviso',
          message: d.message || '',
          type: d.type || 'manual_billing',
          daysRemaining: d.daysRemaining,
          expiresAt: d.expiresAt,
          read: Boolean(d.read),
          createdAt: d.createdAt || Date.now(),
          createdBy: d.createdBy || 'sistema',
        };
        if (isObsoleteBillingNotice(notif, acc?.planExpiresAt)) {
          deleteDocToCloud('notifications', dSnap.id).catch(() => {});
          return;
        }
        if (acc && !acc.notifications.some((n) => n.id === notif.id)) {
          acc.notifications.push(notif);
        }
      });

      // 7. Deduplicate accounts sharing the exact same ownerEmail & filter empty phantoms
      const dedupByEmail = new Map<string, MonitoredAccountSummary>();
      const consolidatedAccounts: MonitoredAccountSummary[] = [];

      const mergeTwoAccounts = (target: MonitoredAccountSummary, source: MonitoredAccountSummary) => {
        const rawSet = new Set([...(target.rawTenantIds || [target.tenantId]), ...(source.rawTenantIds || [source.tenantId])]);
        target.rawTenantIds = Array.from(rawSet);
        target.vehiclesCount = Math.max(target.vehiclesCount || 0, source.vehiclesCount || 0);
        target.rentalsCount = Math.max(target.rentalsCount || 0, source.rentalsCount || 0);
        target.activeRentalsCount = Math.max(target.activeRentalsCount || 0, source.activeRentalsCount || 0);
        target.lastActivityAt = Math.max(target.lastActivityAt || 0, source.lastActivityAt || 0) || undefined;
        if ((source.lastPaymentAt || 0) > (target.lastPaymentAt || 0)) {
          target.lastPaymentAt = source.lastPaymentAt;
          target.lastPaymentAmount = source.lastPaymentAmount;
          target.planExpiresAt = source.planExpiresAt || target.planExpiresAt;
        } else if (!target.planExpiresAt && source.planExpiresAt) {
          target.planExpiresAt = source.planExpiresAt;
        }
        const opMap = new Map<string, UserProfile>();
        [...(target.operators || []), ...(source.operators || [])].forEach((op) => {
          const em = (op.email || '').toLowerCase().trim();
          if (em && !isLegacyAliasEmail(em) && !opMap.has(em)) {
            opMap.set(em, { ...op, tenantId: target.tenantId });
          }
        });
        target.operators = Array.from(opMap.values());
        target.operatorsCount = target.operators.length;

        const usrMap = new Map<string, UserProfile>();
        [...(target.users || []), ...(source.users || [])].forEach((u) => {
          const em = (u.email || '').toLowerCase().trim();
          if (em && !isLegacyAliasEmail(em) && !usrMap.has(em)) {
            usrMap.set(em, { ...u, tenantId: target.tenantId });
          }
        });
        target.users = Array.from(usrMap.values());

        const notifMap = new Map<string, AccountNotification>();
        [...(target.notifications || []), ...(source.notifications || [])].forEach((n) => {
          if (n.id && !notifMap.has(n.id)) notifMap.set(n.id, n);
        });
        target.notifications = Array.from(notifMap.values());
      };

      const scoreAccount = (a: MonitoredAccountSummary): number => {
        let score = 0;
        if (a.tenantId === 'tenant_drift_01' || a.tenantId === 'tenant_adm_cledison_outlook_com') score += 10000;
        if (a.ownerEmail && a.tenantId === `tenant_${a.ownerEmail.replace(/[^a-zA-Z0-9]/g, '_')}`) score += 500;
        score += (a.vehiclesCount || 0) * 10 + (a.rentalsCount || 0) + (a.planExpiresAt ? 50 : 0);
        return score;
      };

      for (const acc of accountsMap.values()) {
        const cleanOwner = (acc.ownerEmail || '').toLowerCase().trim();
        const isProtectedCanonical =
          acc.tenantId === 'tenant_drift_01' || acc.tenantId === 'tenant_adm_cledison_outlook_com';
        // Remove phantoms sem dono, sem veículos e sem corridas
        if (
          !isProtectedCanonical &&
          (!cleanOwner || isLegacyAliasEmail(cleanOwner) || isMockEmail(cleanOwner)) &&
          (acc.vehiclesCount || 0) === 0 &&
          (acc.rentalsCount || 0) === 0 &&
          (acc.users?.length || 0) === 0
        ) {
          continue;
        }
        if (!cleanOwner) {
          consolidatedAccounts.push(acc);
          continue;
        }
        const existing = dedupByEmail.get(cleanOwner);
        if (!existing) {
          dedupByEmail.set(cleanOwner, acc);
          consolidatedAccounts.push(acc);
        } else {
          if (scoreAccount(acc) > scoreAccount(existing)) {
            mergeTwoAccounts(acc, existing);
            const idx = consolidatedAccounts.indexOf(existing);
            if (idx >= 0) consolidatedAccounts[idx] = acc;
            dedupByEmail.set(cleanOwner, acc);
          } else {
            mergeTwoAccounts(existing, acc);
          }
        }
      }

      // 8. Recalculate daysRemaining & status cleanly
      const finalList = consolidatedAccounts
        .map((acc) => {
          const accIsMaster = isSuperAdminEmail(acc.ownerEmail) || acc.tenantId === 'tenant_drift_01';
          const daysRemaining = accIsMaster ? null : computeDaysRemaining(acc.planExpiresAt);
          const subscriptionStatus: SubscriptionStatus = accIsMaster
            ? 'ativa'
            : computeSubscriptionStatus({
                active: acc.active,
                isSuspended: acc.isSuspended,
                planExpiresAt: acc.planExpiresAt,
              });
          acc.notifications.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

          const userDedup = new Map<string, UserProfile>();
          (Array.isArray(acc.users) ? acc.users : []).forEach((u) => {
            const em = (u.email || '').toLowerCase().trim();
            if (!em || isMockEmail(em) || isDeactivatedAccount(em) || isLegacyAliasEmail(em) || deletedKeys.has(em) || isOperatorDeleted(em, u.id)) {
              return;
            }
            const cur = userDedup.get(em);
            if (!cur || (u.role === 'admin' && cur.role !== 'admin')) {
              userDedup.set(em, { ...u, email: em, tenantId: acc.tenantId });
            }
          });
          if (acc.ownerEmail && !isLegacyAliasEmail(acc.ownerEmail) && !deletedKeys.has(acc.ownerEmail.toLowerCase())) {
            const ownerEm = acc.ownerEmail.toLowerCase().trim();
            if (!userDedup.has(ownerEm)) {
              userDedup.set(ownerEm, {
                id: `usr_${acc.tenantId}`,
                email: ownerEm,
                name: acc.ownerName || acc.parkName || 'Administrador',
                role: 'admin',
                tenantId: acc.tenantId,
                createdAt: acc.lastActivityAt || Date.now(),
              });
            }
          }
          acc.operators.forEach((op) => {
            const em = (op.email || '').toLowerCase().trim();
            if (em && !isLegacyAliasEmail(em) && !deletedKeys.has(em) && !isOperatorDeleted(em, op.id) && !userDedup.has(em)) {
              userDedup.set(em, { ...op, email: em, tenantId: acc.tenantId });
            }
          });

          const finalOperators = Array.from(userDedup.values()).filter((u) => u.role !== 'admin');

          return {
            ...acc,
            operators: finalOperators,
            operatorsCount: finalOperators.length,
            users: Array.from(userDedup.values()),
            daysRemaining,
            subscriptionStatus,
          };
        })
        .sort((a, b) => {
          const aIsMaster = isSuperAdminEmail(a.ownerEmail);
          const bIsMaster = isSuperAdminEmail(b.ownerEmail);
          if (aIsMaster && !bIsMaster) return 1;
          if (!aIsMaster && bIsMaster) return -1;
          return (b.lastActivityAt || 0) - (a.lastActivityAt || 0);
        });

      setMonitoredAccounts(finalList);
    } catch (err) {
      console.warn('Aviso ao carregar contas monitoradas:', err);
    } finally {
      setLoadingMonitoredAccounts(false);
    }
  };

  // Preload monitored accounts when Super Admin logs in
  useEffect(() => {
    if (isSuperAdmin && currentUser) {
      loadMonitoredAccounts();
    }
  }, [isSuperAdmin, currentUser?.id]);

  const validateAccountSubscription = async (
    tenantId: string,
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
  ): Promise<boolean> => {
    if (!isSuperAdmin || !currentUser?.email) return false;
    const now = Date.now();
    const existingAcc = monitoredAccounts.find(
      (a) =>
        a.tenantId === tenantId ||
        isSameTenantId(a.tenantId, tenantId) ||
        Boolean(a.rawTenantIds && a.rawTenantIds.includes(tenantId))
    );
    const canonicalTenantId =
      isAdmcledisonAccount(tenantId) || isAdmcledisonAccount(options.ownerEmail || existingAcc?.ownerEmail)
        ? 'tenant_adm_cledison_outlook_com'
        : existingAcc?.tenantId || tenantId;

    const hasValidPaymentDate =
      options.paymentDate !== undefined && Number.isFinite(options.paymentDate) && options.paymentDate > 0;
    const effectivePaymentAt = hasValidPaymentDate ? Number(options.paymentDate) : now;

    let nextExpiresAt = existingAcc?.planExpiresAt;
    if (options.customExpiresAt && Number.isFinite(options.customExpiresAt)) {
      nextExpiresAt = options.customExpiresAt;
    } else if (hasValidPaymentDate && (options.monthsToAdd || 1) > 0) {
      nextExpiresAt = addMonthsToTimestamp(effectivePaymentAt, options.monthsToAdd || 1);
    } else if (options.monthsToAdd && options.monthsToAdd > 0) {
      const base = existingAcc?.planExpiresAt && existingAcc.planExpiresAt > now
        ? existingAcc.planExpiresAt
        : now;
      nextExpiresAt = addMonthsToTimestamp(base, options.monthsToAdd);
    }

    const nextSuspended = typeof options.suspend === 'boolean' ? options.suspend : false;
    const nextActive = !nextSuspended;
    const nextStatus = computeSubscriptionStatus({
      active: nextActive,
      isSuspended: nextSuspended,
      planExpiresAt: nextExpiresAt,
    });

    const resolvedOwnerEmail = (options.ownerEmail || existingAcc?.ownerEmail || '').toLowerCase().trim();
    const resolvedOwnerName = options.ownerName || existingAcc?.ownerName || 'Administrador';
    const resolvedParkName = options.parkName || existingAcc?.parkName || 'DRIFT PARK';
    const tenantUpdate: Record<string, any> = {
      id: canonicalTenantId,
      name: resolvedParkName,
      city: existingAcc?.city || 'Pista Principal',
      active: nextActive,
      isSuspended: nextSuspended,
      subscriptionStatus: nextStatus,
      updatedAt: now,
    };
    if (resolvedOwnerEmail) tenantUpdate.ownerEmail = resolvedOwnerEmail;
    if (resolvedOwnerName) tenantUpdate.ownerName = resolvedOwnerName;
    if (nextExpiresAt) tenantUpdate.planExpiresAt = nextExpiresAt;
    if ((options.monthsToAdd && options.monthsToAdd > 0) || hasValidPaymentDate || (options.customExpiresAt && !nextSuspended)) {
      tenantUpdate.lastPaymentAt = effectivePaymentAt;
      tenantUpdate.lastPaymentMethod = 'PIX';
      tenantUpdate.lastValidatedBy = currentUser.email;
      if (options.amount !== undefined && options.amount > 0) {
        tenantUpdate.lastPaymentAmount = options.amount;
      }
    }

    // Clear any tombstone if reactivating/validating this account
    const relatedIds = Array.from(
      new Set([tenantId, canonicalTenantId, ...(existingAcc?.rawTenantIds || [])].filter(Boolean))
    );
    removeLocalDeletedAccountKeys([...relatedIds, resolvedOwnerEmail]);
    if (resolvedOwnerEmail) {
      unmarkOperatorDeleted(resolvedOwnerEmail);
    }
    for (const rid of relatedIds) {
      if (rid === 'tenant_drift_01') continue;
      const sanId = rid.replace(/[^a-zA-Z0-9_-]/g, '_');
      deleteDocToCloud('deleted_accounts', `del_${rid}`).catch(() => {});
      if (sanId !== rid) {
        deleteDocToCloud('deleted_accounts', `del_${sanId}`).catch(() => {});
      }
    }
    if (resolvedOwnerEmail) {
      const sanEm = resolvedOwnerEmail.replace(/[^a-zA-Z0-9_-]/g, '_');
      deleteDocToCloud('deleted_accounts', `del_${sanEm}`).catch(() => {});
      deleteDocToCloud('deleted_accounts', `del_usr_${sanEm}`).catch(() => {});
    }
    getDocs(query(collection(db, 'deleted_accounts'), limit(150)))
      .then((snap) => {
        snap.forEach((dSnap) => {
          const d = dSnap.data();
          const dTid = String(d?.tenantId || '').toLowerCase().trim();
          const dEm = String(d?.email || '').toLowerCase().trim();
          if (
            (dTid && relatedIds.some((r) => r.toLowerCase() === dTid)) ||
            (resolvedOwnerEmail && dEm === resolvedOwnerEmail)
          ) {
            deleteDocToCloud('deleted_accounts', dSnap.id).catch(() => {});
          }
        });
      })
      .catch(() => {});

    // 1. Grava no Firestore no tenant canônico e sincroniza aliases antigos para não haver sobrescrita
    await saveDocToCloud('tenants', canonicalTenantId, tenantUpdate, true).catch(() => false);
    for (const rid of relatedIds) {
      if (rid && rid !== canonicalTenantId && rid !== 'tenant_drift_01') {
        await saveDocToCloud('tenants', rid, { ...tenantUpdate, id: rid }, true).catch(() => false);
      }
    }

    // Se houve ativação / renovação, limpa avisos antigos de vencimento e grava confirmação no Firestore
    if ((options.monthsToAdd && options.monthsToAdd > 0) || (options.customExpiresAt && !nextSuspended)) {
      const nextDays = computeDaysRemaining(nextExpiresAt);
      if (nextDays !== null && nextDays > 5) {
        getDocs(query(collection(db, 'notifications'), where('tenantId', '==', canonicalTenantId)))
          .then((snap) => {
            snap.forEach((dSnap) => {
              const d = dSnap.data();
              if (
                d?.type === 'warning_30d' ||
                d?.type === 'warning_5d' ||
                d?.type === 'expired' ||
                dSnap.id.includes('_30d_') ||
                dSnap.id.includes('_5d_') ||
                dSnap.id.includes('_expired_')
              ) {
                deleteDocToCloud('notifications', dSnap.id).catch(() => {});
              }
            });
          })
          .catch(() => {});
      }

      const expStr = nextExpiresAt ? new Date(nextExpiresAt).toLocaleDateString('pt-BR') : '';
      const notifId = `notif_pix_${canonicalTenantId}_${now}`;
      const confirmNotice: AccountNotification = {
        id: notifId,
        tenantId: canonicalTenantId,
        recipientEmail: tenantUpdate.ownerEmail,
        title: options.monthsToAdd
          ? `Pagamento Pix Validado (+${options.monthsToAdd} mês${options.monthsToAdd > 1 ? 'es' : ''})`
          : 'Assinatura Atualizada',
        message: options.notes
          ? `${options.notes}${expStr ? ` Nova validade: ${expStr}.` : ''}`
          : `Seu acesso ao Drift Park foi validado via Pix pelo Administrador Supremo.${expStr ? ` Nova data de vencimento: ${expStr}.` : ''}`,
        type: 'payment_confirmed',
        daysRemaining: computeDaysRemaining(nextExpiresAt) ?? undefined,
        expiresAt: nextExpiresAt,
        read: false,
        createdAt: now,
        createdBy: currentUser.email,
      };
      await saveDocToCloud('notifications', notifId, confirmNotice, true).catch(() => false);
    }

    // 2. Grava na API Cloud do servidor
    const srvAcc = await validateTenantAccountCloud(canonicalTenantId, currentUser.email, {
      ...options,
      ownerEmail: resolvedOwnerEmail || options.ownerEmail,
      ownerName: resolvedOwnerName,
      parkName: resolvedParkName,
    }).catch(() => null);

    // 3. Atualiza lista local imediatamente preservando contagens e usuários existentes
    setMonitoredAccounts((prev) =>
      prev.map((acc) => {
        const matches =
          acc.tenantId === canonicalTenantId ||
          acc.tenantId === tenantId ||
          isSameTenantId(acc.tenantId, canonicalTenantId) ||
          Boolean(acc.rawTenantIds && acc.rawTenantIds.includes(tenantId));
        if (!matches) return acc;
        if (srvAcc) {
          return {
            ...acc,
            ...srvAcc,
            tenantId: acc.tenantId,
            parkName: resolvedParkName || srvAcc.parkName || acc.parkName,
            ownerName: resolvedOwnerName || srvAcc.ownerName || acc.ownerName,
            ownerEmail: resolvedOwnerEmail || srvAcc.ownerEmail || acc.ownerEmail,
            active: nextActive,
            isSuspended: nextSuspended,
            planExpiresAt: nextExpiresAt || srvAcc.planExpiresAt,
            daysRemaining: computeDaysRemaining(nextExpiresAt || srvAcc.planExpiresAt),
            subscriptionStatus: nextStatus,
            lastPaymentAt: tenantUpdate.lastPaymentAt || srvAcc.lastPaymentAt || acc.lastPaymentAt,
            lastPaymentAmount: tenantUpdate.lastPaymentAmount || srvAcc.lastPaymentAmount || acc.lastPaymentAmount,
            lastPaymentMethod: tenantUpdate.lastPaymentMethod || srvAcc.lastPaymentMethod || acc.lastPaymentMethod,
            lastValidatedBy: tenantUpdate.lastValidatedBy || srvAcc.lastValidatedBy || acc.lastValidatedBy,
            vehiclesCount: Math.max(acc.vehiclesCount || 0, srvAcc.vehiclesCount || 0),
            rentalsCount: Math.max(acc.rentalsCount || 0, srvAcc.rentalsCount || 0),
            activeRentalsCount: Math.max(acc.activeRentalsCount || 0, srvAcc.activeRentalsCount || 0),
            operators: acc.operators.length >= (srvAcc.operators?.length || 0) ? acc.operators : srvAcc.operators,
            operatorsCount: Math.max(acc.operatorsCount || 0, srvAcc.operatorsCount || 0),
            users: (acc.users?.length || 0) >= (srvAcc.users?.length || 0) ? acc.users : srvAcc.users,
          };
        }
        return {
          ...acc,
          parkName: resolvedParkName || acc.parkName,
          ownerName: resolvedOwnerName || acc.ownerName,
          ownerEmail: resolvedOwnerEmail || acc.ownerEmail,
          active: nextActive,
          isSuspended: nextSuspended,
          planExpiresAt: nextExpiresAt,
          daysRemaining: computeDaysRemaining(nextExpiresAt),
          subscriptionStatus: nextStatus,
          lastPaymentAt: tenantUpdate.lastPaymentAt || acc.lastPaymentAt,
          lastPaymentAmount: tenantUpdate.lastPaymentAmount || acc.lastPaymentAmount,
          lastPaymentMethod: tenantUpdate.lastPaymentMethod || acc.lastPaymentMethod,
          lastValidatedBy: tenantUpdate.lastValidatedBy || acc.lastValidatedBy,
          lastActivityAt: now,
        };
      })
    );

    flushPendingWrites().catch(() => {});
    playTone('start');
    return true;
  };

  const sendBillingNotification = async (
    tenantId: string,
    payload: {
      type: AccountNotification['type'];
      title: string;
      message: string;
      recipientEmail?: string;
      daysRemaining?: number;
      expiresAt?: number;
    }
  ): Promise<boolean> => {
    if (!isSuperAdmin || !currentUser?.email) return false;
    const now = Date.now();
    const notifId = `notif_${tenantId}_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const notif: AccountNotification = {
      id: notifId,
      tenantId,
      recipientEmail: payload.recipientEmail,
      title: payload.title.trim(),
      message: payload.message.trim(),
      type: payload.type,
      daysRemaining: payload.daysRemaining,
      expiresAt: payload.expiresAt,
      read: false,
      createdAt: now,
      createdBy: currentUser.email,
    };

    await saveDocToCloud('notifications', notifId, notif, true).catch(() => false);
    await sendTenantNotificationCloud(tenantId, currentUser.email, payload).catch(() => null);

    setMonitoredAccounts((prev) =>
      prev.map((acc) =>
        acc.tenantId === tenantId || isSameTenantId(acc.tenantId, tenantId)
          ? { ...acc, notifications: [notif, ...acc.notifications] }
          : acc
      )
    );

    playTone('click');
    return true;
  };

  const runExpirationWarningsSweep = async (): Promise<number> => {
    if (!isSuperAdmin) return 0;
    let count = await checkAllExpirationsCloud(currentUser?.email).catch(() => 0);
    const pixHint = masterBillingConfig.pixKey
      ? ` Chave Pix: ${masterBillingConfig.pixKey} (${masterBillingConfig.pixReceiverName || 'Michel Lima'}).`
      : ' Realize o pagamento via Pix e envie ao administrador para ativar.';

    for (const acc of monitoredAccounts) {
      if (isSuperAdminEmail(acc.ownerEmail) || !acc.planExpiresAt) continue;
      const days = computeDaysRemaining(acc.planExpiresAt);
      if (days === null || days > 5) continue;
      const dateStr = new Date(acc.planExpiresAt).toLocaleDateString('pt-BR');

      let type: AccountNotification['type'] = 'warning_5d';
      let idSuffix = '5d';
      let title = `Faltam ${days} dia${days === 1 ? '' : 's'} para o vencimento`;
      let message = `Sua conta vence em ${dateStr} (faltam apenas ${days} dia${days === 1 ? '' : 's'}). Lembre-se de fazer o pagamento via Pix para ativar mais 1 mês.${pixHint}`;

      if (days <= 0) {
        type = 'expired';
        idSuffix = 'expired';
        title = 'Assinatura Vencida — Renovação Necessária';
        message = `Sua assinatura venceu em ${dateStr}.${pixHint} Após o Pix, sua conta será reativada por +1 mês.`;
      }

      const deterministicId = `notif_${acc.tenantId}_${idSuffix}_${acc.planExpiresAt}`;
      if (!acc.notifications.some((n) => n.id === deterministicId)) {
        const notif: AccountNotification = {
          id: deterministicId,
          tenantId: acc.tenantId,
          recipientEmail: acc.ownerEmail,
          title,
          message,
          type,
          daysRemaining: days,
          expiresAt: acc.planExpiresAt,
          read: false,
          createdAt: Date.now(),
          createdBy: currentUser?.email || 'sistema',
        };
        await saveDocToCloud('notifications', deterministicId, notif, true).catch(() => false);
        await sendTenantNotificationCloud(acc.tenantId, currentUser?.email || SUPER_ADMIN_EMAIL, {
          title,
          message,
          type,
          recipientEmail: acc.ownerEmail,
          daysRemaining: days,
          expiresAt: acc.planExpiresAt,
        }).catch(() => null);
        count += 1;
      }
    }

    await loadMonitoredAccounts();
    playTone('start');
    return count;
  };

  const saveMasterBillingConfig = async (config: Partial<MasterBillingConfig>): Promise<boolean> => {
    if (!isSuperAdmin || !currentUser?.email) return false;
    const next: MasterBillingConfig = {
      pixKey: config.pixKey !== undefined ? config.pixKey.trim() : masterBillingConfig.pixKey,
      pixReceiverName: config.pixReceiverName !== undefined ? (config.pixReceiverName.trim() || 'Michel Lima') : masterBillingConfig.pixReceiverName,
      defaultMonthlyPrice: config.defaultMonthlyPrice !== undefined && Number(config.defaultMonthlyPrice) > 0
        ? Number(config.defaultMonthlyPrice)
        : masterBillingConfig.defaultMonthlyPrice,
      customReminderNote: config.customReminderNote !== undefined ? config.customReminderNote.trim() : masterBillingConfig.customReminderNote,
      updatedAt: Date.now(),
    };
    setMasterBillingConfig(next);
    await saveDocToCloud('master_config', 'billing', next, true).catch(() => false);
    await saveMasterBillingConfigCloud(currentUser.email, next).catch(() => null);
    playTone('click');
    return true;
  };

  const deleteAccountAsSuperAdmin = async (tenantId: string): Promise<boolean> => {
    if (!isSuperAdmin || !currentUser?.email || !tenantId) return false;
    // Somente a conta canônica tenant_drift_01 é protegida — duplicatas podem ser excluídas livremente
    if (tenantId === 'tenant_drift_01') {
      return false;
    }

    const targetAcc = monitoredAccounts.find(
      (a) => a.tenantId === tenantId || (a.rawTenantIds && a.rawTenantIds.includes(tenantId))
    );

    const candidateTenantIds = new Set<string>([tenantId, ...(targetAcc?.rawTenantIds || [])]);
    candidateTenantIds.delete('tenant_drift_01');

    const candidateEmails = new Set<string>();
    const rawOwner = (targetAcc?.ownerEmail || '').toLowerCase().trim();
    if (rawOwner && !isSuperAdminEmail(rawOwner)) {
      candidateEmails.add(rawOwner);
    }
    if (targetAcc && targetAcc.tenantId !== 'tenant_drift_01') {
      (targetAcc.users || []).forEach((u) => {
        const em = (u.email || '').toLowerCase().trim();
        if (em && !isSuperAdminEmail(em)) candidateEmails.add(em);
      });
    }

    try {
      // 1. Cancel pending batch writes and record permanent tombstones
      const tombstoneKeys = [
        ...Array.from(candidateTenantIds),
        ...Array.from(candidateEmails),
      ];
      addLocalDeletedAccountKeys(tombstoneKeys);
      for (const cid of candidateTenantIds) {
        cancelPendingWritesFor('tenants', cid);
        await saveDocToCloud(
          'deleted_accounts',
          `del_${cid.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          {
            id: `del_${cid.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
            tenantId: cid,
            email: rawOwner || undefined,
            deletedBy: currentUser.email,
            deletedAt: Date.now(),
          },
          true
        ).catch(() => false);
      }
      for (const em of candidateEmails) {
        cancelPendingWritesFor('users', em);
        cancelPendingWritesFor('usuarios', em);
        await saveDocToCloud(
          'deleted_accounts',
          `del_${em.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
          {
            id: `del_${em.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
            email: em,
            deletedBy: currentUser.email,
            deletedAt: Date.now(),
          },
          true
        ).catch(() => false);
      }

      // 2. Delete direct docs + scan collections in Firestore to remove aliases/mismatched tenantIds
      const deletePromises: Promise<any>[] = [];
      for (const cid of candidateTenantIds) {
        deletePromises.push(
          deleteDoc(doc(db, 'tenants', cid)).catch((err) => {
            handleFirestoreError(err, OperationType.DELETE, `tenants/${cid}`);
          })
        );
      }
      for (const em of candidateEmails) {
        const sanitized = em.replace(/[^a-zA-Z0-9]/g, '_');
        deletePromises.push(deleteDoc(doc(db, 'users', em)).catch(() => {}));
        deletePromises.push(deleteDoc(doc(db, 'usuarios', em)).catch(() => {}));
        deletePromises.push(deleteDoc(doc(db, 'users', sanitized)).catch(() => {}));
        deletePromises.push(deleteDoc(doc(db, 'usuarios', sanitized)).catch(() => {}));
      }

      const [tenantsSnap, usersSnap, usuariosSnap, notifsSnap, vehsSnap, rentalsSnap, filaSnap] = await Promise.all([
        getDocs(query(collection(db, 'tenants'), limit(200))).catch(() => null),
        getDocs(query(collection(db, 'users'), limit(300))).catch(() => null),
        getDocs(query(collection(db, 'usuarios'), limit(200))).catch(() => null),
        getDocs(query(collection(db, 'notifications'), limit(200))).catch(() => null),
        getDocs(query(collection(db, 'veiculos'), limit(250))).catch(() => null),
        getDocs(query(collection(db, 'corridas'), limit(300))).catch(() => null),
        getDocs(query(collection(db, 'fila'), limit(150))).catch(() => null),
      ]);

      tenantsSnap?.forEach((dSnap) => {
        if (dSnap.id === 'tenant_drift_01') return;
        const d = dSnap.data();
        const dOwner = String(d?.ownerEmail || '').toLowerCase().trim();
        const dId = String(d?.id || '');
        if (
          candidateTenantIds.has(dSnap.id) ||
          (dId && candidateTenantIds.has(dId)) ||
          (dOwner && candidateEmails.has(dOwner))
        ) {
          cancelPendingWritesFor('tenants', dSnap.id);
          deletePromises.push(deleteDoc(doc(db, 'tenants', dSnap.id)).catch(() => {}));
        }
      });

      const scanAndDeleteUserColl = (snap: any, collName: 'users' | 'usuarios') => {
        snap?.forEach((dSnap: any) => {
          const d = dSnap.data();
          const uEmail = String(d?.email || '').toLowerCase().trim();
          const uTenant = String(d?.tenantId || '');
          const uAdmin = String(d?.adminEmail || '').toLowerCase().trim();
          if (isSuperAdminEmail(uEmail)) return;
          if (
            candidateTenantIds.has(uTenant) ||
            (uEmail && candidateEmails.has(uEmail)) ||
            (uAdmin && candidateEmails.has(uAdmin)) ||
            candidateEmails.has(dSnap.id.toLowerCase())
          ) {
            cancelPendingWritesFor(collName, dSnap.id);
            if (uEmail) markOperatorDeleted(uEmail);
            deletePromises.push(deleteDoc(doc(db, collName, dSnap.id)).catch(() => {}));
          }
        });
      };
      scanAndDeleteUserColl(usersSnap, 'users');
      scanAndDeleteUserColl(usuariosSnap, 'usuarios');

      const scanAndDeleteTenantScoped = (snap: any, collName: string) => {
        snap?.forEach((dSnap: any) => {
          const d = dSnap.data();
          const itemTid = String(d?.tenantId || '');
          const itemAdmin = String(d?.adminEmail || d?.recipientEmail || '').toLowerCase().trim();
          if (
            (itemTid && candidateTenantIds.has(itemTid)) ||
            (itemAdmin && candidateEmails.has(itemAdmin))
          ) {
            cancelPendingWritesFor(collName, dSnap.id);
            deletePromises.push(deleteDoc(doc(db, collName, dSnap.id)).catch(() => {}));
          }
        });
      };
      scanAndDeleteTenantScoped(notifsSnap, 'notifications');
      scanAndDeleteTenantScoped(vehsSnap, 'veiculos');
      scanAndDeleteTenantScoped(rentalsSnap, 'corridas');
      scanAndDeleteTenantScoped(filaSnap, 'fila');

      await Promise.all(deletePromises);

      // 3. Remove from server cloud store
      await deleteTenantAccountCloud(tenantId, currentUser.email, {
        rawTenantIds: Array.from(candidateTenantIds),
        ownerEmail: rawOwner || undefined,
      }).catch(() => false);

      // 4. Update local state & localStorage immediately
      setMonitoredAccounts((prev) =>
        prev.filter((a) => a.tenantId !== tenantId && !candidateTenantIds.has(a.tenantId))
      );
      setAllTenants((prev) => {
        const next = prev.filter((t) => !candidateTenantIds.has(t.id));
        safeSetItem(STORAGE_KEYS.TENANTS, JSON.stringify(next));
        return next;
      });
      setUsers((prev) =>
        prev.filter((u) => {
          const em = (u.email || '').toLowerCase().trim();
          return !candidateTenantIds.has(u.tenantId) && !candidateEmails.has(em);
        })
      );
      flushPendingWrites().catch(() => {});
      playTone('click');
      return true;
    } catch (err) {
      console.warn('Erro ao excluir conta pelo Administrador Supremo:', err);
      return false;
    }
  };

  const deleteUserAsSuperAdmin = async (
    tenantId: string,
    userId: string,
    userEmail: string
  ): Promise<boolean> => {
    if (!isSuperAdmin || !currentUser?.email) return false;
    const cleanEmail = (userEmail || '').toLowerCase().trim();
    const cleanId = (userId || '').trim();
    if (!cleanEmail && !cleanId) return false;
    if (cleanEmail === SUPER_ADMIN_EMAIL) return false;

    try {
      if (cleanEmail) {
        markOperatorDeleted(cleanEmail);
        if (!isSuperAdminEmail(cleanEmail)) {
          addLocalDeletedAccountKeys([cleanEmail]);
          await saveDocToCloud(
            'deleted_accounts',
            `del_usr_${cleanEmail.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
            {
              id: `del_usr_${cleanEmail.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
              email: cleanEmail,
              deletedBy: currentUser.email,
              deletedAt: Date.now(),
            },
            true
          ).catch(() => false);
        }
      }
      if (cleanId) markOperatorDeleted(cleanId);

      const deleteOps: Promise<any>[] = [];
      const docIds = new Set<string>(
        [cleanId, cleanEmail, cleanEmail.replace(/[^a-zA-Z0-9]/g, '_')].filter(Boolean)
      );
      for (const did of docIds) {
        cancelPendingWritesFor('users', did);
        cancelPendingWritesFor('usuarios', did);
        deleteOps.push(deleteDoc(doc(db, 'users', did)).catch(() => {}));
        deleteOps.push(deleteDoc(doc(db, 'usuarios', did)).catch(() => {}));
      }

      const [usersSnap, usuariosSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(300))).catch(() => null),
        getDocs(query(collection(db, 'usuarios'), limit(200))).catch(() => null),
      ]);
      const removeMatches = (snap: any, collName: 'users' | 'usuarios') => {
        snap?.forEach((dSnap: any) => {
          const d = dSnap.data();
          const uEmail = String(d?.email || '').toLowerCase().trim();
          const uId = String(d?.id || dSnap.id || '').trim();
          if (
            (cleanEmail && uEmail === cleanEmail) ||
            (cleanId && uId === cleanId) ||
            (cleanEmail && dSnap.id.toLowerCase().trim() === cleanEmail)
          ) {
            cancelPendingWritesFor(collName, dSnap.id);
            deleteOps.push(deleteDoc(doc(db, collName, dSnap.id)).catch(() => {}));
          }
        });
      };
      removeMatches(usersSnap, 'users');
      removeMatches(usuariosSnap, 'usuarios');

      await Promise.all(deleteOps);

      await deleteMasterUserCloud(tenantId, currentUser.email, cleanId, cleanEmail).catch(() => false);

      setMonitoredAccounts((prev) =>
        prev.map((acc) => {
          if (acc.tenantId !== tenantId && !acc.rawTenantIds?.includes(tenantId)) return acc;
          const nextUsers = (acc.users || []).filter(
            (u) => (u.email || '').toLowerCase().trim() !== cleanEmail && u.id !== cleanId
          );
          const nextOps = acc.operators.filter(
            (o) => (o.email || '').toLowerCase().trim() !== cleanEmail && o.id !== cleanId
          );
          return {
            ...acc,
            users: nextUsers,
            operators: nextOps,
            operatorsCount: nextOps.length,
          };
        })
      );

      setUsers((prev) =>
        prev.filter((u) => (u.email || '').toLowerCase().trim() !== cleanEmail && u.id !== cleanId)
      );

      flushPendingWrites().catch(() => {});
      playTone('click');
      return true;
    } catch (err) {
      console.warn('Erro ao excluir usuário pelo Administrador Supremo:', err);
      return false;
    }
  };

  const cleanupDuplicateAccountsAsSuperAdmin = async (): Promise<{
    removedTenants: number;
    removedUsers: number;
  }> => {
    if (!isSuperAdmin || !currentUser?.email) {
      return { removedTenants: 0, removedUsers: 0 };
    }

    let removedTenants = 0;
    let removedUsers = 0;

    try {
      const [tenantsSnap, usersSnap, usuariosSnap, deletedSnap] = await Promise.all([
        getDocs(query(collection(db, 'tenants'), limit(250))).catch(() => null),
        getDocs(query(collection(db, 'users'), limit(350))).catch(() => null),
        getDocs(query(collection(db, 'usuarios'), limit(250))).catch(() => null),
        getDocs(query(collection(db, 'deleted_accounts'), limit(200))).catch(() => null),
      ]);

      const deletedKeys = getLocalDeletedAccountKeys();
      deletedSnap?.forEach((dSnap) => {
        const d = dSnap.data();
        if (d?.tenantId && d.tenantId !== 'tenant_drift_01') deletedKeys.add(String(d.tenantId).toLowerCase());
        if (d?.email && !isSuperAdminEmail(d.email)) deletedKeys.add(String(d.email).toLowerCase().trim());
      });

      const deleteOps: Promise<any>[] = [];
      const removedTenantIds: string[] = [];

      // 1. Clean duplicate / alias / phantom tenant documents
      const keptByEmail = new Map<string, { id: string; score: number }>();
      const tenantDocs: Array<{ id: string; data: any }> = [];
      tenantsSnap?.forEach((dSnap) => {
        tenantDocs.push({ id: dSnap.id, data: dSnap.data() || {} });
      });

      for (const td of tenantDocs) {
        const id = td.id;
        const d = td.data;
        const ownerEm = String(d.ownerEmail || '').toLowerCase().trim();

        const isCanonical =
          id === 'tenant_drift_01' || id === 'tenant_adm_cledison_outlook_com';

        if (isCanonical) {
          if (ownerEm) keptByEmail.set(ownerEm, { id, score: 10000 });
          continue;
        }

        const isDuplicateMichel =
          isMichelAliasToken(id) || isMichelAliasToken(ownerEm) || isSuperAdminEmail(ownerEm);
        const isDuplicateCledson = isAdmcledisonAccount(id) || isAdmcledisonAccount(ownerEm);
        const isTombstoneMatch =
          deletedKeys.has(id.toLowerCase()) ||
          (ownerEm && !isSuperAdminEmail(ownerEm) && deletedKeys.has(ownerEm));
        const isAliasOrMock =
          isLegacyAliasEmail(ownerEm) || isDeactivatedAccount(ownerEm) || isMockEmail(ownerEm);

        if (isDuplicateMichel || isDuplicateCledson || isTombstoneMatch || isAliasOrMock) {
          cancelPendingWritesFor('tenants', id);
          deleteOps.push(deleteDoc(doc(db, 'tenants', id)).catch(() => {}));
          removedTenantIds.push(id);
          removedTenants += 1;
          continue;
        }

        if (ownerEm) {
          const score =
            (id === `tenant_${ownerEm.replace(/[^a-zA-Z0-9]/g, '_')}` ? 500 : 0) +
            (d.planExpiresAt ? 100 : 0) +
            (d.lastPaymentAt ? 50 : 0);
          const existing = keptByEmail.get(ownerEm);
          if (!existing) {
            keptByEmail.set(ownerEm, { id, score });
          } else if (score > existing.score) {
            cancelPendingWritesFor('tenants', existing.id);
            deleteOps.push(deleteDoc(doc(db, 'tenants', existing.id)).catch(() => {}));
            removedTenantIds.push(existing.id);
            removedTenants += 1;
            keptByEmail.set(ownerEm, { id, score });
          } else {
            cancelPendingWritesFor('tenants', id);
            deleteOps.push(deleteDoc(doc(db, 'tenants', id)).catch(() => {}));
            removedTenantIds.push(id);
            removedTenants += 1;
          }
        }
      }

      // 2. Clean duplicate / alias users in 'users' and 'usuarios'
      const canonicalUidByEmail: Record<string, string> = {
        'adm_cledison@outlook.com': 'x9LtAZ0RAMTyOPmZelhVoyTDAVx2',
        'michel.lima20000@gmail.com': '8vMouomTIqbZegeXq9DkT8bPPha2',
        'carollimap1993@gmail.com': 'JBLyrtB5y3cSN8Xll1vypnxAGK02',
      };

      const cleanUserCollection = async (snap: any, collName: 'users' | 'usuarios') => {
        const seenByEmail = new Map<string, { docId: string; score: number }>();
        const list: Array<{ docId: string; data: any }> = [];
        snap?.forEach((dSnap: any) => {
          list.push({ docId: dSnap.id, data: dSnap.data() || {} });
        });

        for (const item of list) {
          const em = String(item.data.email || '').toLowerCase().trim();
          const isBad =
            !em ||
            isLegacyAliasEmail(em) ||
            isDeactivatedAccount(em) ||
            isMockEmail(em) ||
            deletedKeys.has(em) ||
            isOperatorDeleted(em, item.docId);

          if (isBad) {
            cancelPendingWritesFor(collName, item.docId);
            deleteOps.push(deleteDoc(doc(db, collName, item.docId)).catch(() => {}));
            if (em && !isSuperAdminEmail(em)) {
              await deleteMasterUserCloud(item.data.tenantId || '', currentUser.email!, item.docId, em).catch(() => false);
            }
            removedUsers += 1;
            continue;
          }

          const canonicalUid = canonicalUidByEmail[em];
          const score =
            (canonicalUid && item.docId === canonicalUid ? 1000 : 0) +
            (item.docId === em ? 100 : 0) +
            (item.data.role === 'admin' ? 50 : 0);

          const existing = seenByEmail.get(em);
          if (!existing) {
            seenByEmail.set(em, { docId: item.docId, score });
          } else if (score > existing.score) {
            cancelPendingWritesFor(collName, existing.docId);
            deleteOps.push(deleteDoc(doc(db, collName, existing.docId)).catch(() => {}));
            removedUsers += 1;
            seenByEmail.set(em, { docId: item.docId, score });
          } else {
            cancelPendingWritesFor(collName, item.docId);
            deleteOps.push(deleteDoc(doc(db, collName, item.docId)).catch(() => {}));
            removedUsers += 1;
          }
        }
      };

      await cleanUserCollection(usersSnap, 'users');
      await cleanUserCollection(usuariosSnap, 'usuarios');

      await Promise.all(deleteOps);

      for (const tid of removedTenantIds) {
        addLocalDeletedAccountKeys([tid]);
        await deleteTenantAccountCloud(tid, currentUser.email).catch(() => false);
      }
      for (const legacyEm of Array.from(LEGACY_ALIAS_EMAILS)) {
        await deleteMasterUserCloud('', currentUser.email, '', legacyEm).catch(() => false);
      }

      await loadMonitoredAccounts();
      playTone('start');
      return { removedTenants, removedUsers };
    } catch (err) {
      console.warn('Erro ao limpar contas duplicadas:', err);
      return { removedTenants, removedUsers };
    }
  };

  return (
    <DriftParkContext.Provider
      value={{
        currentUser,
        isSuperAdmin,
        currentTenant,
        allTenants,
        vehicles,
        allVehicles: vehiclesState,
        rentals,
        queue,
        users,
        activeTab,
        setActiveTab,
        prefilledQueueItem,
        setPrefilledQueueItem,
        isFirestoreOnline,
        verifyFirestoreConnection,
        isQuotaExceeded,
        firestoreUpgradeUrl: FIRESTORE_UPGRADE_URL,
        dismissQuotaWarning,
        isSyncing,
        syncWithCloudNow,
        loadHistoryFromCloud,
        getSynchronizedNow,
        isAlarmMuted,
        toggleAlarmMute,
        accountNotifications,
        unreadNotificationsCount,
        masterBillingConfig,
        monitoredAccounts,
        loadingMonitoredAccounts,
        loadMonitoredAccounts,
        validateAccountSubscription,
        sendBillingNotification,
        runExpirationWarningsSweep,
        saveMasterBillingConfig,
        deleteAccountAsSuperAdmin,
        deleteUserAsSuperAdmin,
        cleanupDuplicateAccountsAsSuperAdmin,
        markAccountNotificationRead,
        login,
        register,
        logout,
        quickLoginAs,
        switchTenant,
        createSubAccount,
        deleteOperator,
        startRental,
        finishRental,
        cancelRental,
        pauseRental,
        resumeRental,
        extendRental,
        updateRentalPayment,
        deleteRental,
        clearRentalHistory,
        addPastRental,
        addPastDaySummary,
        addVehicle,
        updateVehicle,
        updateVehicleStatus,
        deleteVehicle,
        addToQueue,
        removeFromQueue,
        clearQueue,
        callQueueItemToTrack,
        exportDailyReport,
        updatePriceTier,
        removePriceTier,
        playSound: playTone,
      }}
    >
      {children}
    </DriftParkContext.Provider>
  );
};

export const useDriftPark = () => {
  const context = useContext(DriftParkContext);
  if (!context) {
    throw new Error('useDriftPark must be used within a DriftParkProvider');
  }
  return context;
};
