import React, { useMemo, useState } from 'react';
import { isSuperAdminEmail, isLegacyAliasEmail } from '../context/DriftParkContext';
import { MonitoredAccountSummary, UserProfile } from '../types';
import {
  Users,
  Search,
  X,
  Crown,
  ShieldCheck,
  UserCheck,
  Calendar,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Ban,
  RefreshCw,
  Loader2,
  Play,
  Sparkles,
  Trash2,
} from 'lucide-react';

type UserFilter = 'todos' | 'admins' | 'operadores' | 'alerta';

interface RegisteredUserEntry {
  key: string;
  user: UserProfile;
  account: MonitoredAccountSummary;
  isMaster: boolean;
}

interface RegisteredUsersPanelProps {
  accounts: MonitoredAccountSummary[];
  loading: boolean;
  lastActivatedSignal?: { tenantId: string; ts: number } | null;
  onQuickRenew: (account: MonitoredAccountSummary, months?: number) => Promise<void>;
  onOpenValidateModal: (
    account: MonitoredAccountSummary,
    mode?: 'months' | 'custom_date',
    months?: number
  ) => void;
  onToggleSuspend: (account: MonitoredAccountSummary) => Promise<void>;
  onDeleteAccount: (account: MonitoredAccountSummary) => Promise<void>;
  onDeleteUser: (account: MonitoredAccountSummary, user: UserProfile) => Promise<void>;
}

function formatDatePtBr(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return 'Sem prazo definido';
  return new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export const RegisteredUsersPanel: React.FC<RegisteredUsersPanelProps> = ({
  accounts,
  loading,
  lastActivatedSignal,
  onQuickRenew,
  onOpenValidateModal,
  onToggleSuspend,
  onDeleteAccount,
  onDeleteUser,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<UserFilter>('todos');
  const [confirmRenewKey, setConfirmRenewKey] = useState<string | null>(null);
  const [confirmSuspendKey, setConfirmSuspendKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  React.useEffect(() => {
    if (lastActivatedSignal && filter === 'alerta') {
      setFilter('todos');
    }
  }, [lastActivatedSignal, filter]);

  const allEntries = useMemo<RegisteredUserEntry[]>(() => {
    const dedup = new Map<string, RegisteredUserEntry>();

    accounts.forEach((acc) => {
      const ownerEmail = (acc.ownerEmail || '').toLowerCase().trim();
      if (!ownerEmail || isLegacyAliasEmail(ownerEmail)) return;

      if (isSuperAdminEmail(ownerEmail)) return;

      const canonicalTenantId = acc.tenantId || 'tenant_client';
      const tenantKey = canonicalTenantId;

      const adminUser = (Array.isArray(acc.users) ? acc.users.find((u: any) => u?.role === 'admin' && !isLegacyAliasEmail(u?.email)) : null) || {
        id: `usr_${canonicalTenantId}`,
        email: ownerEmail,
        name: acc.ownerName || acc.parkName || 'Administrador',
        role: 'admin',
        tenantId: canonicalTenantId,
        createdAt: acc.lastActivityAt || Date.now(),
      };

      const cleanAdminEmail = (adminUser.email || ownerEmail).toLowerCase().trim();
      if (isLegacyAliasEmail(cleanAdminEmail)) return;

      const candidate: RegisteredUserEntry = {
        key: tenantKey,
        user: { ...adminUser, email: cleanAdminEmail },
        account: acc,
        isMaster: false,
      };

      const existing = dedup.get(tenantKey);
      if (!existing) {
        dedup.set(tenantKey, candidate);
      } else {
        const exScore = (existing.account.vehiclesCount || 0) + (existing.account.rentalsCount || 0);
        const candScore = (acc.vehiclesCount || 0) + (acc.rentalsCount || 0);
        if (candScore >= exScore) {
          dedup.set(tenantKey, candidate);
        }
      }
    });

    return Array.from(dedup.values()).sort((a, b) => {
      const aExp = a.account.planExpiresAt || Number.MAX_SAFE_INTEGER;
      const bExp = b.account.planExpiresAt || Number.MAX_SAFE_INTEGER;
      return aExp - bExp;
    });
  }, [accounts]);

  const counts = useMemo(() => {
    let admins = 0;
    let operadores = 0;
    let alerta = 0;

    allEntries.forEach((e) => {
      if (e.user.role === 'admin') admins += 1;
      else operadores += 1;

      if (!e.isMaster) {
        const acc = e.account;
        const hasAlert =
          acc.isSuspended ||
          !acc.active ||
          acc.subscriptionStatus === 'bloqueada' ||
          acc.subscriptionStatus === 'expirada' ||
          acc.subscriptionStatus === 'pendente' ||
          !acc.planExpiresAt ||
          acc.daysRemaining === null ||
          acc.daysRemaining <= 30;
        if (hasAlert) alerta += 1;
      }
    });

    return {
      total: allEntries.length,
      admins,
      operadores,
      alerta,
    };
  }, [allEntries]);

  const filteredEntries = useMemo(() => {
    const q = search.toLowerCase().trim();
    return allEntries.filter((entry) => {
      const { user, account, isMaster } = entry;
      if (filter === 'admins' && user.role !== 'admin') return false;
      if (filter === 'operadores' && user.role !== 'operador') return false;
      if (filter === 'alerta') {
        if (isMaster) return false;
        const isAlert =
          account.isSuspended ||
          !account.active ||
          account.subscriptionStatus === 'bloqueada' ||
          account.subscriptionStatus === 'expirada' ||
          account.subscriptionStatus === 'pendente' ||
          !account.planExpiresAt ||
          account.daysRemaining === null ||
          account.daysRemaining <= 30;
        if (!isAlert) return false;
      }

      if (!q) return true;
      return (
        (user.name || '').toLowerCase().includes(q) ||
        (user.email || '').toLowerCase().includes(q) ||
        (account.parkName || '').toLowerCase().includes(q) ||
        (account.city || '').toLowerCase().includes(q)
      );
    });
  }, [allEntries, search, filter]);

  const handleDirectRenew = async (entry: RegisteredUserEntry) => {
    setBusyKey(entry.key);
    try {
      await onQuickRenew(entry.account, 1);
      if (filter === 'alerta') setFilter('todos');
      setConfirmRenewKey(null);
    } finally {
      setBusyKey(null);
    }
  };

  const handleDirectToggleSuspend = async (entry: RegisteredUserEntry) => {
    setBusyKey(entry.key);
    try {
      await onToggleSuspend(entry.account);
      setConfirmSuspendKey(null);
    } finally {
      setBusyKey(null);
    }
  };

  const isStandaloneOwnerEntry = (entry: RegisteredUserEntry): boolean => {
    const ownerEm = (entry.account.ownerEmail || '').toLowerCase().trim();
    return entry.user.role === 'admin' && (!ownerEm || ownerEm === entry.user.email);
  };

  const handleDirectDelete = async (entry: RegisteredUserEntry) => {
    setBusyKey(entry.key);
    try {
      if (isStandaloneOwnerEntry(entry)) {
        await onDeleteAccount(entry.account);
      } else {
        await onDeleteUser(entry.account, entry.user);
      }
      setConfirmDeleteKey(null);
    } finally {
      setBusyKey(null);
    }
  };

  const renderSubscriptionBadge = (acc: MonitoredAccountSummary, isMaster: boolean) => {
    if (isMaster) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold">
          <Sparkles size={10} />
          Vitalícia
        </span>
      );
    }
    if (acc.isSuspended || !acc.active || acc.subscriptionStatus === 'bloqueada') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold">
          <Ban size={10} />
          Bloqueada
        </span>
      );
    }
    if (!acc.planExpiresAt || acc.daysRemaining === null) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800/90 text-amber-200 border border-amber-500/35 text-[10px] font-bold">
          <Clock size={10} />
          Aguardando Ativação
        </span>
      );
    }
    if (acc.daysRemaining <= 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold">
          <AlertTriangle size={10} />
          Vencida
        </span>
      );
    }
    if (acc.daysRemaining <= 5) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-500/20 text-orange-300 border border-orange-500/50 text-[10px] font-bold">
          <Clock size={10} />
          Ativa • {acc.daysRemaining}d
        </span>
      );
    }
    if (acc.daysRemaining <= 30) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold">
          <CheckCircle2 size={10} />
          Ativa ({acc.daysRemaining}d)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold">
        <CheckCircle2 size={10} />
        Ativa
      </span>
    );
  };

  return (
    <section className="bg-[#111936] border border-cyan-500/25 rounded-2xl p-4 space-y-3.5 shadow-[0_0_24px_rgba(0,240,255,0.06)]">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/35 flex items-center justify-center text-cyan-300 shrink-0">
            <Users size={18} />
          </div>
          <div>
            <h2 className="text-xs sm:text-sm font-black uppercase tracking-wide text-white">
              Usuários Cadastrados &amp; Assinaturas
            </h2>
            <p className="text-[11px] text-slate-400">
              Lista completa de usuários, datas de vencimento e ativação/renovação manual de contas.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[10px] font-bold">
          <span className="px-2 py-1 rounded-lg bg-[#0B132B] border border-slate-800 text-cyan-300">
            {counts.total} usuário{counts.total === 1 ? '' : 's'}
          </span>
          <span className="px-2 py-1 rounded-lg bg-[#0B132B] border border-slate-800 text-emerald-300">
            {counts.admins} admin{counts.admins === 1 ? '' : 's'}
          </span>
          {counts.alerta > 0 && (
            <span className="px-2 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-300">
              {counts.alerta} em alerta
            </span>
          )}
        </div>
      </div>

      {/* Search & Filters */}
      <div className="space-y-2">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar usuário por nome, e-mail ou pista vinculada..."
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-[#0B132B] border border-slate-700/80 focus:border-cyan-400 text-xs text-white outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              { id: 'todos', label: `Todos (${counts.total})` },
              { id: 'admins', label: `Administradores (${counts.admins})` },
              { id: 'operadores', label: `Operadores (${counts.operadores})` },
              { id: 'alerta', label: `Vencendo / Vencidos (${counts.alerta})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                filter === tab.id
                  ? 'bg-cyan-500 text-slate-950 shadow-[0_0_10px_rgba(0,240,255,0.3)]'
                  : 'bg-[#0B132B] text-slate-300 border border-slate-800 hover:border-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Desktop Column Header */}
      {filteredEntries.length > 0 && (
        <div className="hidden md:grid md:grid-cols-12 gap-3 px-3 py-2 rounded-xl bg-[#0B132B]/90 border border-slate-800/80 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
          <div className="col-span-4">Usuário &amp; Cargo</div>
          <div className="col-span-3">Pista / Conta</div>
          <div className="col-span-2">Vencimento</div>
          <div className="col-span-3 text-right">Ações Manuais</div>
        </div>
      )}

      {/* List */}
      {loading && allEntries.length === 0 ? (
        <div className="py-8 text-center">
          <Loader2 size={24} className="animate-spin text-cyan-400 mx-auto mb-2" />
          <p className="text-xs text-slate-400">Carregando usuários cadastrados...</p>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="py-8 text-center bg-[#0B132B]/60 border border-slate-800 rounded-xl">
          <Users size={24} className="text-slate-500 mx-auto mb-1.5" />
          <p className="text-xs font-semibold text-slate-300">Nenhum usuário encontrado neste filtro.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filteredEntries.map((entry) => {
            const { key, user, account, isMaster } = entry;
            const isExpiredOrSuspended =
              account.isSuspended ||
              !account.active ||
              account.subscriptionStatus === 'bloqueada' ||
              account.subscriptionStatus === 'expirada' ||
              !account.planExpiresAt ||
              (account.daysRemaining !== null && account.daysRemaining <= 0);
            const isConfirmingRenew = confirmRenewKey === key;
            const isConfirmingSuspend = confirmSuspendKey === key;
            const isConfirmingDelete = confirmDeleteKey === key;
            const isBusy = busyKey === key;

            const isRecentlyActivated = lastActivatedSignal?.tenantId === account.tenantId;

            return (
              <div
                key={key}
                className={`rounded-xl border p-3 transition-all md:grid md:grid-cols-12 md:items-center md:gap-3 space-y-2.5 md:space-y-0 ${
                  isMaster
                    ? 'bg-[#0E1733] border-amber-500/35'
                    : isRecentlyActivated && account.active && !account.isSuspended && (account.daysRemaining ?? 0) > 0
                    ? 'bg-[#0B132B] border-emerald-400/80 shadow-[0_0_14px_rgba(16,185,129,0.2)]'
                    : account.isSuspended || (account.daysRemaining !== null && account.daysRemaining <= 0)
                    ? 'bg-[#0B132B] border-rose-500/35'
                    : account.daysRemaining !== null && account.daysRemaining <= 5
                    ? 'bg-[#0B132B] border-orange-500/40'
                    : 'bg-[#0B132B] border-slate-800 hover:border-slate-700'
                }`}
              >
                {/* Column 1: User Identity & Role */}
                <div className="md:col-span-4 min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-extrabold text-white truncate">{user.name || 'Usuário'}</span>
                    {isMaster ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 text-[9px] font-bold">
                        <Crown size={9} />
                        Admin Supremo
                      </span>
                    ) : user.role === 'admin' ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[9px] font-bold">
                        <ShieldCheck size={9} />
                        Cliente
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 text-[9px] font-bold">
                        <UserCheck size={9} />
                        Operador
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 break-all mt-0.5">{user.email}</div>
                </div>

                {/* Column 2: Linked Park */}
                <div className="md:col-span-3 min-w-0">
                  <div className="text-[10px] uppercase font-bold text-slate-500 md:hidden">Pista / Conta</div>
                  <div className="text-xs font-bold text-slate-200 truncate">{account.parkName || 'Drift Park'}</div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {account.city || 'Pista Principal'}
                    {account.ownerEmail && account.ownerEmail !== user.email
                      ? ` • Dono: ${account.ownerEmail}`
                      : ''}
                  </div>
                </div>

                {/* Column 3: Subscription Expiration Date */}
                <div className="md:col-span-2">
                  <div className="text-[10px] uppercase font-bold text-slate-500 md:hidden mb-0.5">
                    Vencimento da Assinatura
                  </div>
                  <div className="flex md:flex-col items-center md:items-start justify-between gap-1.5">
                    <div className="flex items-center gap-1 text-[11px] font-bold text-white">
                      <Calendar size={12} className="text-cyan-400 shrink-0" />
                      <span>{isMaster ? 'Sem vencimento' : formatDatePtBr(account.planExpiresAt)}</span>
                    </div>
                    {renderSubscriptionBadge(account, isMaster)}
                  </div>
                </div>

                {/* Column 4: Manual Action Buttons */}
                <div className="md:col-span-3 flex flex-wrap md:justify-end items-center gap-1.5 pt-1 md:pt-0 border-t border-slate-800/70 md:border-t-0">
                  {isMaster ? (
                    <span className="text-[10px] font-bold text-amber-300/90 px-2 py-1 rounded-lg bg-amber-500/10 border border-amber-500/20">
                      Conta Mestre Protegida
                    </span>
                  ) : (
                    <>
                      {!isConfirmingRenew ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmSuspendKey(null);
                            setConfirmRenewKey(key);
                          }}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[11px] font-black shadow-[0_0_10px_rgba(16,185,129,0.25)] transition-all cursor-pointer disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <RefreshCw size={12} />
                          )}
                          <span>{isExpiredOrSuspended ? 'Ativar +1 Mês' : 'Renovar +1 Mês'}</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1 bg-emerald-950/80 border border-emerald-500/50 rounded-lg px-2 py-1">
                          <span className="text-[10px] font-bold text-emerald-200">+1 mês?</span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDirectRenew(entry)}
                            className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 text-[10px] font-black cursor-pointer"
                          >
                            {isBusy ? '...' : 'Sim'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRenewKey(null)}
                            className="px-1.5 py-0.5 rounded bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => onOpenValidateModal(account, 'months', 1)}
                        title="Abrir calendário para informar o dia do pagamento e gerar o próximo vencimento"
                        className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#1C2541] hover:bg-[#253257] border border-cyan-500/40 text-[11px] font-bold text-cyan-300 transition-all cursor-pointer"
                      >
                        <Calendar size={12} />
                        <span>Calendário / Pix</span>
                      </button>

                      {!isConfirmingSuspend ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmRenewKey(null);
                            setConfirmDeleteKey(null);
                            if (account.isSuspended) {
                              handleDirectToggleSuspend(entry);
                            } else {
                              setConfirmSuspendKey(key);
                            }
                          }}
                          className={`flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-bold transition-all cursor-pointer ${
                            account.isSuspended
                              ? 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/40 text-cyan-300'
                              : 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/35 text-amber-300'
                          }`}
                        >
                          {account.isSuspended ? <Play size={11} /> : <Ban size={11} />}
                          <span>{account.isSuspended ? 'Reativar' : 'Bloquear'}</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1 bg-amber-950/70 border border-amber-500/50 rounded-lg px-2 py-1">
                          <span className="text-[10px] font-bold text-amber-200">Bloquear?</span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDirectToggleSuspend(entry)}
                            className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold cursor-pointer"
                          >
                            Sim
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmSuspendKey(null)}
                            className="px-1.5 py-0.5 rounded bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      )}

                      {!isConfirmingDelete ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmRenewKey(null);
                            setConfirmSuspendKey(null);
                            setConfirmDeleteKey(key);
                          }}
                          title="Excluir conta"
                          className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/25 border border-rose-500/35 text-[11px] font-bold text-rose-300 transition-all cursor-pointer"
                        >
                          <Trash2 size={11} />
                          <span>Excluir</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1 bg-rose-950/80 border border-rose-500/60 rounded-lg px-2 py-1">
                          <span className="text-[10px] font-bold text-rose-200">
                            {isStandaloneOwnerEntry(entry) ? 'Excluir conta?' : 'Excluir usuário?'}
                          </span>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDirectDelete(entry)}
                            className="px-2 py-0.5 rounded bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                          >
                            Sim
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(null)}
                            className="px-1.5 py-0.5 rounded bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer"
                          >
                            Não
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
