import React, { useEffect, useMemo, useState } from 'react';
import { useDriftPark } from '../context/DriftParkContext';
import {
  BellRing,
  AlertTriangle,
  QrCode,
  Copy,
  Check,
  X,
  Clock,
  CheckCircle2,
  Ban,
  RefreshCw,
  LogOut,
  CheckCheck,
  Sparkles,
} from 'lucide-react';

interface BillingNoticeBarProps {
  isInboxOpen: boolean;
  onOpenInbox: () => void;
  onCloseInbox: () => void;
}

function formatDatePtBr(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return 'Sem prazo definido';
  return new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatDateTimePtBr(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '';
  return new Date(ts).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCurrency(val?: number): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return 'R$ 99,90';
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export const BillingNoticeBar: React.FC<BillingNoticeBarProps> = ({
  isInboxOpen,
  onOpenInbox,
  onCloseInbox,
}) => {
  const {
    currentUser,
    isSuperAdmin,
    currentTenant,
    accountNotifications,
    unreadNotificationsCount,
    masterBillingConfig,
    markAccountNotificationRead,
    syncWithCloudNow,
    isSyncing,
    logout,
  } = useDriftPark();

  const [copiedPix, setCopiedPix] = useState(false);
  const [urgentModalOpen, setUrgentModalOpen] = useState(false);

  const daysRemaining = useMemo(() => {
    if (!currentTenant?.planExpiresAt) return null;
    const diff = Number(currentTenant.planExpiresAt) - Date.now();
    return Math.ceil(diff / (24 * 60 * 60 * 1000));
  }, [currentTenant?.planExpiresAt]);

  const unreadNotices = useMemo(
    () => accountNotifications.filter((n) => n && !n.read),
    [accountNotifications]
  );

  const isSuspended = Boolean(currentTenant?.isSuspended || currentTenant?.active === false);

  // Urgent reminder modal (once per session when <=5 days remaining or urgent unread notice)
  useEffect(() => {
    if (!currentUser || isSuperAdmin || isSuspended) return;

    const hasUrgentUnread = unreadNotices.some(
      (n) => n.type === 'warning_5d' || n.type === 'expired' || n.type === 'manual_billing'
    );
    const isUrgentWindow = daysRemaining !== null && daysRemaining <= 5;
    if (!isUrgentWindow && !hasUrgentUnread) return;

    const sessionKey = `driftpark_urgent_popup_${currentTenant?.id || 'default'}_${currentTenant?.planExpiresAt || 'none'}`;
    try {
      if (sessionStorage.getItem(sessionKey) === 'shown') return;
      sessionStorage.setItem(sessionKey, 'shown');
      setUrgentModalOpen(true);
    } catch {
      setUrgentModalOpen(true);
    }
  }, [currentUser?.id, isSuperAdmin, isSuspended, daysRemaining, unreadNotices.length, currentTenant?.id, currentTenant?.planExpiresAt]);

  if (!currentUser || isSuperAdmin) {
    return null;
  }

  const handleCopyPix = () => {
    if (!masterBillingConfig.pixKey) return;
    navigator.clipboard?.writeText(masterBillingConfig.pixKey);
    setCopiedPix(true);
    setTimeout(() => setCopiedPix(false), 2500);
  };

  const shouldShowBanner =
    (daysRemaining !== null && daysRemaining <= 30) || unreadNotificationsCount > 0;

  const latestUnread = unreadNotices[0];

  const getBannerStyle = () => {
    if (daysRemaining !== null && daysRemaining <= 0) {
      return {
        wrapper: 'bg-rose-950/90 border-b border-rose-500/40 text-rose-100',
        icon: <AlertTriangle size={14} className="text-rose-400 shrink-0" />,
        text: `Assinatura vencida em ${formatDatePtBr(currentTenant.planExpiresAt)}. Faça o pagamento via Pix para renovar.`,
        btn: 'bg-rose-500 hover:bg-rose-400 text-white',
      };
    }
    if (daysRemaining !== null && daysRemaining <= 5) {
      return {
        wrapper: 'bg-orange-950/90 border-b border-orange-500/45 text-orange-100',
        icon: <BellRing size={14} className="text-orange-400 animate-pulse shrink-0" />,
        text: `URGENTE: Faltam ${daysRemaining} dia${daysRemaining === 1 ? '' : 's'} para vencer (${formatDatePtBr(currentTenant.planExpiresAt)}). Pague via Pix para ativar!`,
        btn: 'bg-orange-500 hover:bg-orange-400 text-slate-950',
      };
    }
    if (daysRemaining !== null && daysRemaining <= 30) {
      return {
        wrapper: 'bg-amber-950/85 border-b border-amber-500/35 text-amber-100',
        icon: <Clock size={14} className="text-amber-400 shrink-0" />,
        text: `Lembrete: Sua conta vence em ${daysRemaining} dias (${formatDatePtBr(currentTenant.planExpiresAt)}).`,
        btn: 'bg-amber-400 hover:bg-amber-300 text-slate-950',
      };
    }
    if (latestUnread?.type === 'payment_confirmed') {
      return {
        wrapper: 'bg-emerald-950/85 border-b border-emerald-500/35 text-emerald-100',
        icon: <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />,
        text: latestUnread.title,
        btn: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
      };
    }
    return {
      wrapper: 'bg-cyan-950/85 border-b border-cyan-500/35 text-cyan-100',
      icon: <BellRing size={14} className="text-cyan-400 shrink-0" />,
      text: latestUnread?.title || `Você tem ${unreadNotificationsCount} aviso(s) do sistema.`,
      btn: 'bg-cyan-400 hover:bg-cyan-300 text-slate-950',
    };
  };

  const banner = getBannerStyle();

  return (
    <>
      {/* Top Warning Banner */}
      {shouldShowBanner && (
        <div className={`px-3 py-2 text-[11px] flex items-center justify-between gap-2 z-30 ${banner.wrapper}`}>
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {banner.icon}
            <span className="font-semibold truncate">{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={onOpenInbox}
            className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wide shrink-0 cursor-pointer transition-colors ${banner.btn}`}
          >
            Pagar Pix / Avisos
          </button>
        </div>
      )}

      {/* Suspended Account Fullscreen Lock Overlay */}
      {isSuspended && (
        <div className="fixed inset-0 z-50 bg-[#070D1E]/95 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0F172A] border border-rose-500/45 rounded-2xl p-5 shadow-2xl space-y-4 text-center">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/20 border border-rose-500/40 text-rose-400 flex items-center justify-center mx-auto">
              <Ban size={28} />
            </div>
            <div>
              <h2 className="text-base font-black text-white">Conta Temporariamente Suspensa</h2>
              <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">
                O acesso da pista <strong className="text-white">{currentTenant?.name}</strong> está aguardando validação de pagamento pelo Administrador Supremo.
              </p>
              {currentTenant?.planExpiresAt && (
                <p className="text-[11px] text-rose-300 font-semibold mt-1">
                  Vencimento registrado: {formatDatePtBr(currentTenant.planExpiresAt)}
                </p>
              )}
            </div>

            {masterBillingConfig.pixKey && (
              <div className="bg-[#0B132B] border border-emerald-500/35 rounded-xl p-3 text-left space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase text-emerald-400 flex items-center gap-1">
                    <QrCode size={12} /> Pagamento via Pix (+1 Mês)
                  </span>
                  <span className="text-xs font-black text-white">
                    {formatCurrency(masterBillingConfig.defaultMonthlyPrice)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-300">
                  Favorecido: <strong className="text-white">{masterBillingConfig.pixReceiverName || 'Michel Lima'}</strong>
                </div>
                <div className="flex items-center justify-between gap-2 bg-[#141E38] border border-slate-700 rounded-lg px-2.5 py-2">
                  <span className="text-xs font-mono text-emerald-300 truncate">{masterBillingConfig.pixKey}</span>
                  <button
                    type="button"
                    onClick={handleCopyPix}
                    className="px-2 py-1 rounded bg-emerald-500 text-slate-950 text-[10px] font-black flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {copiedPix ? <Check size={11} /> : <Copy size={11} />}
                    <span>{copiedPix ? 'Copiada!' : 'Copiar'}</span>
                  </button>
                </div>
                {masterBillingConfig.customReminderNote && (
                  <p className="text-[10px] text-slate-400">{masterBillingConfig.customReminderNote}</p>
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={syncWithCloudNow}
                disabled={isSyncing}
                className="flex-1 py-2.5 px-4 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw size={14} className={isSyncing ? 'animate-spin' : ''} />
                <span>Verificar Ativação</span>
              </button>
              <button
                type="button"
                onClick={logout}
                className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut size={14} />
                <span>Sair</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Urgent 5-day Reminder Modal (on login/open once per session) */}
      {urgentModalOpen && !isSuspended && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0F172A] border border-orange-500/50 rounded-2xl p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-orange-500/20 border border-orange-500/40 text-orange-400 flex items-center justify-center shrink-0">
                  <BellRing size={20} className="animate-pulse" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">
                    {daysRemaining !== null && daysRemaining <= 0
                      ? 'Assinatura Vencida'
                      : `Atenção: Faltam ${daysRemaining ?? 5} dia(s) para vencer!`}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Vencimento: {formatDatePtBr(currentTenant?.planExpiresAt)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUrgentModalOpen(false)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-slate-200 leading-relaxed">
              {latestUnread?.message ||
                'Sua conta do Drift Park está perto do vencimento. Lembre-se de fazer o pagamento via Pix para que o administrador ative mais 1 mês sem interrupção.'}
            </p>

            {masterBillingConfig.pixKey && (
              <div className="bg-[#0B132B] border border-emerald-500/35 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-emerald-400 flex items-center gap-1">
                    <QrCode size={13} /> Chave Pix para Renovação
                  </span>
                  <span className="font-black text-white">
                    {formatCurrency(masterBillingConfig.defaultMonthlyPrice)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 bg-[#141E38] border border-slate-700 rounded-lg px-2.5 py-2">
                  <span className="text-xs font-mono text-emerald-300 truncate">{masterBillingConfig.pixKey}</span>
                  <button
                    type="button"
                    onClick={handleCopyPix}
                    className="px-2.5 py-1 rounded bg-emerald-500 text-slate-950 text-[10px] font-black flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {copiedPix ? <Check size={11} /> : <Copy size={11} />}
                    <span>{copiedPix ? 'Copiada!' : 'Copiar'}</span>
                  </button>
                </div>
                <div className="text-[10px] text-slate-400">
                  Favorecido: {masterBillingConfig.pixReceiverName || 'Michel Lima'}
                  {masterBillingConfig.customReminderNote ? ` • ${masterBillingConfig.customReminderNote}` : ''}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setUrgentModalOpen(false);
                  onOpenInbox();
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Ver Todos os Avisos
              </button>
              <button
                type="button"
                onClick={() => setUrgentModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-black cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Billing Inbox & Pix Payment Modal */}
      {isInboxOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[88vh] flex flex-col bg-[#0F172A] border border-cyan-500/35 rounded-2xl shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between bg-[#0B132B]">
              <div className="flex items-center gap-2">
                <BellRing size={17} className="text-cyan-400" />
                <div>
                  <h3 className="text-sm font-black text-white">Assinatura & Avisos</h3>
                  <p className="text-[10px] text-slate-400">{currentTenant?.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseInbox}
                className="text-slate-400 hover:text-white p-1"
              >
                <X size={17} />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="p-4 overflow-y-auto space-y-3.5">
              {/* Plan Status Card */}
              <div className="bg-[#0B132B] border border-slate-800 rounded-xl p-3 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-400">Validade da Conta</div>
                  <div className="text-sm font-black text-white mt-0.5">
                    {formatDatePtBr(currentTenant?.planExpiresAt)}
                  </div>
                  {daysRemaining !== null && (
                    <div
                      className={`text-[11px] font-bold mt-0.5 ${
                        daysRemaining <= 0
                          ? 'text-rose-400'
                          : daysRemaining <= 5
                          ? 'text-orange-400'
                          : daysRemaining <= 30
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                      }`}
                    >
                      {daysRemaining <= 0
                        ? 'Plano vencido — pague via Pix para renovar'
                        : `Faltam ${daysRemaining} dia${daysRemaining === 1 ? '' : 's'} para o vencimento`}
                    </div>
                  )}
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase ${
                    daysRemaining !== null && daysRemaining <= 0
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      : daysRemaining !== null && daysRemaining <= 5
                      ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40'
                      : daysRemaining !== null && daysRemaining <= 30
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                  }`}
                >
                  {daysRemaining !== null && daysRemaining <= 0
                    ? 'Vencida'
                    : daysRemaining !== null && daysRemaining <= 30
                    ? 'Renovar em breve'
                    : 'Ativa'}
                </span>
              </div>

              {/* Pix Payment Info Card */}
              <div className="bg-[#0B132B] border border-emerald-500/35 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-extrabold text-emerald-400 flex items-center gap-1.5">
                    <QrCode size={14} /> Pagamento Pix (Mensalidade +1 mês)
                  </span>
                  <span className="text-xs font-black text-white">
                    {formatCurrency(masterBillingConfig.defaultMonthlyPrice)}
                  </span>
                </div>

                {masterBillingConfig.pixKey ? (
                  <>
                    <div className="text-[11px] text-slate-300">
                      Recebedor: <strong className="text-white">{masterBillingConfig.pixReceiverName || 'Michel Lima'}</strong>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-[#141E38] border border-slate-700 rounded-lg px-2.5 py-2">
                      <span className="text-xs font-mono text-emerald-300 truncate">{masterBillingConfig.pixKey}</span>
                      <button
                        type="button"
                        onClick={handleCopyPix}
                        className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10px] font-black flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedPix ? <Check size={11} /> : <Copy size={11} />}
                        <span>{copiedPix ? 'Copiada!' : 'Copiar Pix'}</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] text-slate-400">
                    Após realizar o pagamento via Pix com o administrador Michel Lima, sua conta será validada e renovada por +1 mês automaticamente.
                  </p>
                )}

                {masterBillingConfig.customReminderNote && (
                  <p className="text-[10px] text-slate-400">{masterBillingConfig.customReminderNote}</p>
                )}
              </div>

              {/* Notifications List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Notificações ({accountNotifications.length})
                  </span>
                  {unreadNotificationsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => markAccountNotificationRead()}
                      className="text-[10px] font-bold text-cyan-400 hover:text-cyan-300 flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCheck size={12} />
                      <span>Marcar todas como lidas</span>
                    </button>
                  )}
                </div>

                {accountNotifications.length === 0 ? (
                  <div className="bg-[#0B132B] border border-slate-800 rounded-xl p-5 text-center">
                    <Sparkles size={20} className="text-emerald-400 mx-auto mb-1.5" />
                    <p className="text-xs font-semibold text-slate-300">Tudo em dia!</p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Você receberá avisos aqui quando faltarem 30 dias e 5 dias para o vencimento.
                    </p>
                  </div>
                ) : (
                  accountNotifications.map((n) => (
                    <div
                      key={n.id}
                      className={`rounded-xl p-3 border text-xs transition-all ${
                        n.read
                          ? 'bg-[#0B132B]/70 border-slate-800/80 opacity-80'
                          : n.type === 'warning_5d' || n.type === 'expired'
                          ? 'bg-orange-950/35 border-orange-500/45'
                          : n.type === 'payment_confirmed'
                          ? 'bg-emerald-950/35 border-emerald-500/40'
                          : 'bg-amber-950/30 border-amber-500/35'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-bold text-white">{n.title}</div>
                        <span className="text-[9px] text-slate-400 shrink-0">
                          {formatDateTimePtBr(n.createdAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">{n.message}</p>
                      {!n.read && (
                        <div className="mt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={() => markAccountNotificationRead(n.id)}
                            className="text-[10px] font-bold text-cyan-400 hover:text-cyan-300 cursor-pointer"
                          >
                            Marcar como lida
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
