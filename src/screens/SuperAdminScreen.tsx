import React, { useMemo, useState } from 'react';
import { useDriftPark, isSuperAdminEmail } from '../context/DriftParkContext';
import { AccountNotification, MonitoredAccountSummary, UserProfile } from '../types';
import {
  Crown,
  RefreshCw,
  BellRing,
  QrCode,
  Search,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Ban,
  Car,
  Users,
  Flag,
  Activity,
  Calendar,
  Send,
  ShieldAlert,
  Copy,
  Check,
  X,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Loader2,
  Play,
  Mail,
  Trash2,
} from 'lucide-react';
import { RegisteredUsersPanel } from '../components/RegisteredUsersPanel';

type AccountFilter = 'todas' | 'ativas' | 'vencendo' | 'vencidas';
type SuperAdminView = 'usuarios' | 'pistas';

function formatDatePtBr(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return 'Sem prazo definido';
  return new Date(ts).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatDateTimePtBr(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return 'Sem registro';
  return new Date(ts).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCurrency(val?: number): string {
  const num = Number(val);
  if (!Number.isFinite(num)) return 'R$ 0,00';
  return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function toLocalDateInputValue(dateOrTs: Date | number = new Date()): string {
  const d = typeof dateOrTs === 'number' ? new Date(dateOrTs) : dateOrTs;
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateInputToLocalNoon(dateStr: string): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [yr, mo, dy] = dateStr.split('-').map(Number);
  if (!yr || !mo || !dy) return null;
  return new Date(yr, mo - 1, dy, 12, 0, 0, 0).getTime();
}

function addMonthsFromDateInput(dateStr: string, months: number): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [yr, mo, dy] = dateStr.split('-').map(Number);
  if (!yr || !mo || !dy) return null;
  const targetMonthZeroBased = mo - 1 + months;
  const targetYear = yr + Math.floor(targetMonthZeroBased / 12);
  const normalizedMonth = ((targetMonthZeroBased % 12) + 12) % 12;
  const lastDayOfTargetMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.min(dy, lastDayOfTargetMonth);
  return new Date(targetYear, normalizedMonth, clampedDay, 23, 59, 59, 999).getTime();
}

export const SuperAdminScreen: React.FC = () => {
  const {
    currentUser,
    isSuperAdmin,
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
  } = useDriftPark();

  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState<AccountFilter>('todas');
  const [viewSection, setViewSection] = useState<SuperAdminView>('usuarios');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; msg: string } | null>(null);

  // Pix & Billing Config Drawer
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [pixKeyInput, setPixKeyInput] = useState(masterBillingConfig.pixKey || '');
  const [pixReceiverInput, setPixReceiverInput] = useState(masterBillingConfig.pixReceiverName || 'Michel Lima');
  const [monthlyPriceInput, setMonthlyPriceInput] = useState(String(masterBillingConfig.defaultMonthlyPrice || 99.9));
  const [reminderNoteInput, setReminderNoteInput] = useState(masterBillingConfig.customReminderNote || '');
  const [savingConfig, setSavingConfig] = useState(false);
  const [sweeping, setSweeping] = useState(false);
  const [cleaningDuplicates, setCleaningDuplicates] = useState(false);
  const [copiedPix, setCopiedPix] = useState(false);

  // Validate / Renew Pix Modal
  const [validateTarget, setValidateTarget] = useState<MonitoredAccountSummary | null>(null);
  const [validateMonths, setValidateMonths] = useState<number>(1);
  const [paymentDateInput, setPaymentDateInput] = useState<string>(() => toLocalDateInputValue(new Date()));
  const [validateAmount, setValidateAmount] = useState<string>(String(masterBillingConfig.defaultMonthlyPrice || 99.9));
  const [validateNotes, setValidateNotes] = useState<string>('Pagamento Pix confirmado pelo Administrador Supremo');
  const [validateMode, setValidateMode] = useState<'months' | 'custom_date'>('months');
  const [customDateInput, setCustomDateInput] = useState<string>('');
  const [validatingAction, setValidatingAction] = useState(false);

  // Send Notification Modal
  const [notifyTarget, setNotifyTarget] = useState<MonitoredAccountSummary | null>(null);
  const [notifyType, setNotifyType] = useState<AccountNotification['type']>('manual_billing');
  const [notifyTitle, setNotifyTitle] = useState('');
  const [notifyMessage, setNotifyMessage] = useState('');
  const [sendingNotice, setSendingNotice] = useState(false);

  // Expandable Details (Operators & Notices) & Suspend Confirmation
  const [expandedOperatorsTenant, setExpandedOperatorsTenant] = useState<string | null>(null);
  const [expandedNoticesTenant, setExpandedNoticesTenant] = useState<string | null>(null);
  const [confirmSuspendTarget, setConfirmSuspendTarget] = useState<MonitoredAccountSummary | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<MonitoredAccountSummary | null>(null);
  const [lastActivatedSignal, setLastActivatedSignal] = useState<{ tenantId: string; ts: number } | null>(null);

  const paymentDateTs = useMemo(() => parseDateInputToLocalNoon(paymentDateInput), [paymentDateInput]);
  const { rawGeneratedNextDueTs, activeGeneratedNextDueTs, wasAutoAdvancedDue } = useMemo(() => {
    const raw = addMonthsFromDateInput(paymentDateInput, validateMonths);
    if (!raw) {
      return { rawGeneratedNextDueTs: null, activeGeneratedNextDueTs: null, wasAutoAdvancedDue: false };
    }
    const now = Date.now();
    if (raw > now) {
      return { rawGeneratedNextDueTs: raw, activeGeneratedNextDueTs: raw, wasAutoAdvancedDue: false };
    }
    let step = 2;
    let candidate = addMonthsFromDateInput(paymentDateInput, validateMonths * step);
    while (candidate && candidate <= now && step < 24) {
      step += 1;
      candidate = addMonthsFromDateInput(paymentDateInput, validateMonths * step);
    }
    const fallbackToday = addMonthsFromDateInput(toLocalDateInputValue(new Date()), validateMonths);
    return {
      rawGeneratedNextDueTs: raw,
      activeGeneratedNextDueTs: candidate && candidate > now ? candidate : fallbackToday,
      wasAutoAdvancedDue: true,
    };
  }, [paymentDateInput, validateMonths]);

  React.useEffect(() => {
    setPixKeyInput(masterBillingConfig.pixKey || '');
    setPixReceiverInput(masterBillingConfig.pixReceiverName || 'Michel Lima');
    setMonthlyPriceInput(String(masterBillingConfig.defaultMonthlyPrice || 99.9));
    setReminderNoteInput(masterBillingConfig.customReminderNote || '');
  }, [masterBillingConfig]);

  const showToast = (type: 'success' | 'error' | 'info', msg: string) => {
    setFeedback({ type, msg });
    setTimeout(() => {
      setFeedback((cur) => (cur?.msg === msg ? null : cur));
    }, 5000);
  };

  // KPIs excluding master account when counting client subscriptions
  const clientAccounts = useMemo(
    () => monitoredAccounts.filter((a) => !isSuperAdminEmail(a.ownerEmail)),
    [monitoredAccounts]
  );

  const kpis = useMemo(() => {
    let activeCount = 0;
    let expiringCount = 0;
    let expiredOrBlockedCount = 0;
    let totalVehicles = 0;
    let totalRentals = 0;
    let liveRuns = 0;

    for (const acc of monitoredAccounts) {
      totalVehicles += acc.vehiclesCount || 0;
      totalRentals += acc.rentalsCount || 0;
      liveRuns += acc.activeRentalsCount || 0;
    }

    for (const acc of clientAccounts) {
      if (
        acc.isSuspended ||
        !acc.active ||
        acc.subscriptionStatus === 'bloqueada' ||
        acc.subscriptionStatus === 'expirada' ||
        acc.subscriptionStatus === 'pendente' ||
        !acc.planExpiresAt ||
        acc.daysRemaining === null
      ) {
        expiredOrBlockedCount += 1;
      } else if (acc.daysRemaining <= 30) {
        expiringCount += 1;
        activeCount += 1;
      } else {
        activeCount += 1;
      }
    }

    return {
      totalClients: clientAccounts.length,
      activeCount,
      expiringCount,
      expiredOrBlockedCount,
      totalVehicles,
      totalRentals,
      liveRuns,
    };
  }, [monitoredAccounts, clientAccounts]);

  const filteredAccounts = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return monitoredAccounts.filter((acc) => {
      const isMaster = isSuperAdminEmail(acc.ownerEmail);
      if (filter === 'ativas') {
        if (
          acc.isSuspended ||
          !acc.active ||
          acc.subscriptionStatus === 'expirada' ||
          acc.subscriptionStatus === 'bloqueada' ||
          (!isMaster &&
            (!acc.planExpiresAt || acc.daysRemaining === null || acc.subscriptionStatus === 'pendente'))
        ) {
          return false;
        }
      } else if (filter === 'vencendo') {
        if (isMaster || acc.isSuspended || acc.daysRemaining === null || acc.daysRemaining <= 0 || acc.daysRemaining > 30) {
          return false;
        }
      } else if (filter === 'vencidas') {
        if (isMaster) return false;
        const isBad =
          acc.isSuspended ||
          !acc.active ||
          acc.subscriptionStatus === 'expirada' ||
          acc.subscriptionStatus === 'bloqueada' ||
          acc.subscriptionStatus === 'pendente' ||
          !acc.planExpiresAt ||
          acc.daysRemaining === null ||
          acc.daysRemaining <= 0;
        if (!isBad) return false;
      }

      if (!q) return true;
      return (
        (acc.parkName || '').toLowerCase().includes(q) ||
        (acc.ownerEmail || '').toLowerCase().includes(q) ||
        (acc.ownerName || '').toLowerCase().includes(q) ||
        (acc.city || '').toLowerCase().includes(q) ||
        (acc.tenantId || '').toLowerCase().includes(q)
      );
    });
  }, [monitoredAccounts, searchTerm, filter]);

  if (!isSuperAdmin) {
    return (
      <div className="p-6 text-center bg-[#111936] border border-rose-500/30 rounded-2xl">
        <ShieldAlert className="mx-auto text-rose-400 mb-2" size={32} />
        <h2 className="text-sm font-bold text-white">Acesso Restrito</h2>
        <p className="text-xs text-slate-400 mt-1">
          Este painel é exclusivo do Administrador Supremo do sistema.
        </p>
      </div>
    );
  }

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const parsedPrice = Number(monthlyPriceInput.replace(',', '.'));
      const ok = await saveMasterBillingConfig({
        pixKey: pixKeyInput.trim(),
        pixReceiverName: pixReceiverInput.trim() || 'Michel Lima',
        defaultMonthlyPrice: Number.isFinite(parsedPrice) && parsedPrice > 0 ? parsedPrice : 99.9,
        customReminderNote: reminderNoteInput.trim(),
      });
      if (ok) {
        showToast('success', 'Configuração Pix e mensalidade salva na nuvem!');
        setIsConfigOpen(false);
      } else {
        showToast('error', 'Não foi possível salvar a configuração.');
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleRunSweep = async () => {
    setSweeping(true);
    try {
      const sent = await runExpirationWarningsSweep();
      if (sent > 0) {
        showToast('success', `${sent} aviso(s) de vencimento (30d / 5d) enviado(s) com sucesso!`);
      } else {
        showToast('info', 'Verificação concluída. Nenhuma conta nova precisava de alerta neste momento.');
      }
    } catch {
      showToast('error', 'Erro ao executar verificação de vencimentos.');
    } finally {
      setSweeping(false);
    }
  };

  const markAccountActivatedOnScreen = (tenantId: string) => {
    setLastActivatedSignal({ tenantId, ts: Date.now() });
    if (filter === 'vencidas' || filter === 'vencendo') {
      setFilter('todas');
    }
  };

  const openValidateModal = (acc: MonitoredAccountSummary, mode: 'months' | 'custom_date' = 'months', months = 1) => {
    setValidateTarget(acc);
    setValidateMode(mode);
    setValidateMonths(months);
    setPaymentDateInput(toLocalDateInputValue(new Date()));
    const defaultAmt = acc.lastPaymentAmount || acc.monthlyPrice || masterBillingConfig.defaultMonthlyPrice || 99.9;
    setValidateAmount(String(defaultAmt));
    setValidateNotes(
      mode === 'months'
        ? `Pagamento Pix confirmado (+${months} mês${months > 1 ? 'es' : ''})`
        : 'Prazo ajustado pelo Administrador Supremo'
    );
    const baseDate = acc.planExpiresAt ? new Date(acc.planExpiresAt) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    setCustomDateInput(toLocalDateInputValue(baseDate));
  };

  const handleQuickDaysPreset = (days: number) => {
    const target = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    setValidateMode('custom_date');
    setCustomDateInput(toLocalDateInputValue(target));
    setValidateNotes(`Prazo ajustado para ${days} dia${days === 1 ? '' : 's'} a partir de hoje`);
  };

  const handleConfirmValidation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateTarget) return;
    setValidatingAction(true);
    try {
      const parsedAmount = Number(validateAmount.replace(',', '.'));
      if (validateMode === 'months') {
        if (!paymentDateTs || !activeGeneratedNextDueTs) {
          showToast('error', 'Selecione no calendário o dia em que o cliente pagou.');
          setValidatingAction(false);
          return;
        }
        const ok = await validateAccountSubscription(validateTarget.tenantId, {
          paymentDate: paymentDateTs,
          monthsToAdd: validateMonths,
          customExpiresAt: activeGeneratedNextDueTs,
          amount: Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : undefined,
          suspend: false,
          notes: validateNotes,
          ownerEmail: validateTarget.ownerEmail,
          ownerName: validateTarget.ownerName,
          parkName: validateTarget.parkName,
        });
        if (ok) {
          markAccountActivatedOnScreen(validateTarget.tenantId);
          showToast(
            'success',
            `Conta ${validateTarget.parkName} ativada! Pago em ${formatDatePtBr(paymentDateTs)} • Próximo vencimento: ${formatDatePtBr(activeGeneratedNextDueTs)}.`
          );
          setValidateTarget(null);
        } else {
          showToast('error', 'Falha ao validar pagamento.');
        }
      } else {
        if (!customDateInput) {
          showToast('error', 'Selecione uma data de vencimento válida.');
          setValidatingAction(false);
          return;
        }
        const [yr, mo, dy] = customDateInput.split('-').map(Number);
        const customTs = new Date(yr, (mo || 1) - 1, dy || 1, 23, 59, 59, 999).getTime();
        const ok = await validateAccountSubscription(validateTarget.tenantId, {
          customExpiresAt: customTs,
          suspend: false,
          notes: validateNotes,
          ownerEmail: validateTarget.ownerEmail,
          ownerName: validateTarget.ownerName,
          parkName: validateTarget.parkName,
        });
        if (ok) {
          markAccountActivatedOnScreen(validateTarget.tenantId);
          showToast('success', `Vencimento da conta ${validateTarget.parkName} atualizado para ${formatDatePtBr(customTs)}.`);
          setValidateTarget(null);
        } else {
          showToast('error', 'Falha ao atualizar data.');
        }
      }
    } finally {
      setValidatingAction(false);
    }
  };

  const openNotifyModal = (acc: MonitoredAccountSummary) => {
    setNotifyTarget(acc);
    const days = acc.daysRemaining;
    const pixInfo = masterBillingConfig.pixKey
      ? ` Chave Pix: ${masterBillingConfig.pixKey} (${masterBillingConfig.pixReceiverName || 'Michel Lima'}).`
      : '';
    if (days !== null && days <= 0) {
      applyNoticePreset(acc, 'expired', pixInfo);
    } else if (days !== null && days <= 5) {
      applyNoticePreset(acc, 'warning_5d', pixInfo);
    } else {
      applyNoticePreset(acc, 'warning_30d', pixInfo);
    }
  };

  const applyNoticePreset = (
    acc: MonitoredAccountSummary,
    presetType: AccountNotification['type'],
    pixInfoOverride?: string
  ) => {
    const pixInfo =
      pixInfoOverride ??
      (masterBillingConfig.pixKey
        ? ` Chave Pix: ${masterBillingConfig.pixKey} (${masterBillingConfig.pixReceiverName || 'Michel Lima'}).`
        : ' Realize o pagamento via Pix para ativar.');
    const expStr = formatDatePtBr(acc.planExpiresAt);
    const days = acc.daysRemaining;

    setNotifyType(presetType);
    if (presetType === 'warning_30d') {
      setNotifyTitle(`Aviso de Vencimento (${days !== null && days > 0 ? `faltam ${days} dias` : '30 dias'})`);
      setNotifyMessage(
        `Olá ${acc.ownerName || acc.parkName}! Sua assinatura do Drift Park vence em ${expStr}. Já estamos avisando com antecedência para você programar o pagamento via Pix e manter sua pista ativa.${pixInfo}`
      );
    } else if (presetType === 'warning_5d') {
      setNotifyTitle(`URGENTE: Faltam ${days !== null && days > 0 ? days : 5} dias para vencer!`);
      setNotifyMessage(
        `Atenção ${acc.ownerName || acc.parkName}! Sua conta está muito perto do vencimento (${expStr}). Lembre-se de fazer o pagamento via Pix agora para que o administrador ative sua conta por mais 1 mês.${pixInfo}`
      );
    } else if (presetType === 'expired') {
      setNotifyTitle('Assinatura Vencida — Faça o Pix para Ativar');
      setNotifyMessage(
        `Sua assinatura do Drift Park venceu em ${expStr}. Faça o pagamento via Pix e envie o comprovante para liberar mais 1 mês de acesso.${pixInfo}`
      );
    } else {
      setNotifyTitle('Comunicado do Administrador Supremo');
      setNotifyMessage(
        `Olá ${acc.ownerName || acc.parkName}, lembrete referente à sua assinatura Drift Park (validade: ${expStr}).${pixInfo}`
      );
    }
  };

  const handleConfirmSendNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notifyTarget || !notifyTitle.trim() || !notifyMessage.trim()) return;
    setSendingNotice(true);
    try {
      const ok = await sendBillingNotification(notifyTarget.tenantId, {
        type: notifyType,
        title: notifyTitle.trim(),
        message: notifyMessage.trim(),
        recipientEmail: notifyTarget.ownerEmail,
        daysRemaining: notifyTarget.daysRemaining ?? undefined,
        expiresAt: notifyTarget.planExpiresAt,
      });
      if (ok) {
        showToast('success', `Aviso enviado para ${notifyTarget.parkName} (${notifyTarget.ownerEmail || notifyTarget.tenantId})!`);
        setNotifyTarget(null);
      } else {
        showToast('error', 'Não foi possível enviar o aviso.');
      }
    } finally {
      setSendingNotice(false);
    }
  };

  const handleQuickRenew = async (acc: MonitoredAccountSummary, months = 1) => {
    const amount = acc.monthlyPrice || masterBillingConfig.defaultMonthlyPrice || 99.9;
    const ok = await validateAccountSubscription(acc.tenantId, {
      monthsToAdd: months,
      amount,
      suspend: false,
      notes: `Ativação/renovação manual (+${months} mês${months > 1 ? 'es' : ''}) pelo Administrador Supremo`,
      ownerEmail: acc.ownerEmail,
      ownerName: acc.ownerName,
      parkName: acc.parkName,
    });
    if (ok) {
      markAccountActivatedOnScreen(acc.tenantId);
      showToast(
        'success',
        `Conta ${acc.parkName} ativada/renovada manualmente por +${months} mês${months > 1 ? 'es' : ''}!`
      );
    } else {
      showToast('error', 'Falha ao ativar/renovar a conta.');
    }
  };

  const handleToggleSuspend = async (acc: MonitoredAccountSummary) => {
    const nextSuspend = !acc.isSuspended;
    const ok = await validateAccountSubscription(acc.tenantId, {
      suspend: nextSuspend,
      ownerEmail: acc.ownerEmail,
      ownerName: acc.ownerName,
      parkName: acc.parkName,
      notes: nextSuspend ? 'Conta suspensa pelo Administrador Supremo' : 'Conta reativada pelo Administrador Supremo',
    });
    setConfirmSuspendTarget(null);
    if (ok) {
      if (!nextSuspend) {
        markAccountActivatedOnScreen(acc.tenantId);
      }
      showToast(
        nextSuspend ? 'info' : 'success',
        nextSuspend ? `Conta ${acc.parkName} bloqueada.` : `Conta ${acc.parkName} reativada com sucesso!`
      );
    } else {
      showToast('error', 'Erro ao atualizar status da conta.');
    }
  };

  const handleDeleteAccount = async (acc: MonitoredAccountSummary) => {
    const ok = await deleteAccountAsSuperAdmin(acc.tenantId);
    setConfirmDeleteTarget(null);
    if (ok) {
      showToast('info', `Conta ${acc.parkName} (${acc.ownerEmail || acc.tenantId}) excluída do sistema.`);
    } else {
      showToast('error', 'Não foi possível excluir esta conta.');
    }
  };

  const handleDeleteUser = async (acc: MonitoredAccountSummary, user: UserProfile) => {
    const ok = await deleteUserAsSuperAdmin(acc.tenantId, user.id, user.email);
    if (ok) {
      showToast('info', `Usuário ${user.email} excluído do sistema.`);
    } else {
      showToast('error', 'Não foi possível excluir este usuário.');
    }
  };

  const handleCleanupDuplicates = async () => {
    setCleaningDuplicates(true);
    try {
      const { removedTenants, removedUsers } = await cleanupDuplicateAccountsAsSuperAdmin();
      if (removedTenants > 0 || removedUsers > 0) {
        showToast(
          'success',
          `Limpeza concluída! ${removedTenants} conta(s) repetida(s) e ${removedUsers} usuário(s) duplicado(s) removido(s).`
        );
      } else {
        showToast('info', 'Nenhuma conta repetida encontrada. Apenas contas ativas estão listadas.');
      }
    } catch {
      showToast('error', 'Erro ao limpar contas repetidas.');
    } finally {
      setCleaningDuplicates(false);
    }
  };

  const getStatusBadge = (acc: MonitoredAccountSummary, isMaster: boolean) => {
    if (isMaster) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-bold">
          <Crown size={11} />
          Admin Supremo
        </span>
      );
    }
    if (acc.isSuspended || !acc.active || acc.subscriptionStatus === 'bloqueada') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold">
          <Ban size={11} />
          Bloqueada
        </span>
      );
    }
    if (!acc.planExpiresAt || acc.daysRemaining === null || acc.subscriptionStatus === 'pendente') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800/90 text-amber-200 border border-amber-500/35 text-[10px] font-bold">
          <Clock size={11} />
          Sem Prazo (Validar)
        </span>
      );
    }
    if (acc.daysRemaining !== null && acc.daysRemaining <= 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold">
          <AlertTriangle size={11} />
          Vencida
        </span>
      );
    }
    if (acc.daysRemaining !== null && acc.daysRemaining <= 5) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-500/20 text-orange-300 border border-orange-500/50 text-[10px] font-bold">
          <BellRing size={11} />
          Ativa • {acc.daysRemaining}d
        </span>
      );
    }
    if (acc.daysRemaining !== null && acc.daysRemaining <= 30) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold">
          <CheckCircle2 size={11} />
          Ativa ({acc.daysRemaining}d)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[10px] font-bold">
        <CheckCircle2 size={11} />
        Ativa
      </span>
    );
  };

  return (
    <div className="space-y-4 pb-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-br from-[#141E38] via-[#101830] to-[#0B132B] border border-amber-500/35 rounded-2xl p-4 shadow-[0_0_25px_rgba(245,158,11,0.12)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-slate-950 shadow-[0_0_16px_rgba(245,158,11,0.45)] shrink-0">
              <Crown size={22} className="stroke-[2.5]" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="text-sm font-black text-white tracking-wide uppercase">
                  Painel Administrador Supremo
                </h1>
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[9px] font-bold">
                  CRIADOR
                </span>
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5">
                {currentUser?.name || 'Michel Lima'} • <span className="text-amber-300 font-medium">{currentUser?.email}</span>
              </p>
              <p className="text-[10px] text-slate-400 mt-0.5">
                Monitoramento global de contas ativas, validação Pix (+1 mês) e avisos automáticos de 30 e 5 dias.
              </p>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="mt-3.5 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={loadMonitoredAccounts}
            disabled={loadingMonitoredAccounts}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1C2541] hover:bg-[#253257] border border-slate-700 text-xs font-bold text-cyan-300 transition-all cursor-pointer disabled:opacity-60"
          >
            <RefreshCw size={13} className={loadingMonitoredAccounts ? 'animate-spin' : ''} />
            <span>{loadingMonitoredAccounts ? 'Atualizando...' : 'Atualizar Contas'}</span>
          </button>

          <button
            type="button"
            onClick={handleCleanupDuplicates}
            disabled={cleaningDuplicates || loadingMonitoredAccounts}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-xs font-bold text-rose-300 transition-all cursor-pointer disabled:opacity-60"
          >
            {cleaningDuplicates ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            <span>{cleaningDuplicates ? 'Limpando...' : 'Limpar Repetidas'}</span>
          </button>

          <button
            type="button"
            onClick={handleRunSweep}
            disabled={sweeping}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-bold text-amber-300 transition-all cursor-pointer disabled:opacity-60"
          >
            {sweeping ? <Loader2 size={13} className="animate-spin" /> : <BellRing size={13} />}
            <span>Verificar Vencimentos (30d / 5d)</span>
          </button>

          <button
            type="button"
            onClick={() => setIsConfigOpen(!isConfigOpen)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-bold text-emerald-300 transition-all cursor-pointer"
          >
            <QrCode size={13} />
            <span>Configurar Pix</span>
            {isConfigOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        </div>

        {/* Toast Feedback */}
        {feedback && (
          <div
            className={`mt-3 px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                : feedback.type === 'error'
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                : 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
            }`}
          >
            <span>{feedback.msg}</span>
            <button onClick={() => setFeedback(null)} className="text-slate-400 hover:text-white">
              <X size={13} />
            </button>
          </div>
        )}
      </div>

      {/* Collapsible Pix & Billing Configuration */}
      {isConfigOpen && (
        <form
          onSubmit={handleSaveConfig}
          className="bg-[#111936] border border-emerald-500/35 rounded-2xl p-4 space-y-3 animate-in fade-in"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <QrCode size={16} className="text-emerald-400" />
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-white">
                Dados de Recebimento Pix & Mensalidade
              </h2>
            </div>
            {masterBillingConfig.pixKey && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(masterBillingConfig.pixKey);
                  setCopiedPix(true);
                  setTimeout(() => setCopiedPix(false), 2000);
                }}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-emerald-300"
              >
                {copiedPix ? <Check size={11} /> : <Copy size={11} />}
                <span>{copiedPix ? 'Copiada' : 'Copiar Pix'}</span>
              </button>
            )}
          </div>

          <p className="text-[11px] text-slate-400">
            Esta chave Pix aparece nos avisos de 30 dias e 5 dias antes do vencimento para que os donos de pista paguem e você valide a conta.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Chave Pix (CPF, CNPJ, E-mail, Telefone ou Aleatória)
              </label>
              <input
                type="text"
                value={pixKeyInput}
                onChange={(e) => setPixKeyInput(e.target.value)}
                placeholder="Ex: michel.lima20000@gmail.com ou CPF"
                className="w-full px-3 py-2 rounded-xl bg-[#0B132B] border border-slate-700 focus:border-emerald-400 text-xs text-white outline-none"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Nome do Recebedor Pix
              </label>
              <input
                type="text"
                value={pixReceiverInput}
                onChange={(e) => setPixReceiverInput(e.target.value)}
                placeholder="Michel Lima"
                className="w-full px-3 py-2 rounded-xl bg-[#0B132B] border border-slate-700 focus:border-emerald-400 text-xs text-white outline-none"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Valor Padrão Mensal (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                value={monthlyPriceInput}
                onChange={(e) => setMonthlyPriceInput(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B132B] border border-slate-700 focus:border-emerald-400 text-xs text-white outline-none"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Observação / Contato WhatsApp (Opcional)
              </label>
              <input
                type="text"
                value={reminderNoteInput}
                onChange={(e) => setReminderNoteInput(e.target.value)}
                placeholder="Ex: Envie o comprovante no WhatsApp..."
                className="w-full px-3 py-2 rounded-xl bg-[#0B132B] border border-slate-700 focus:border-emerald-400 text-xs text-white outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsConfigOpen(false)}
              className="px-3 py-1.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700"
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={savingConfig}
              className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
            >
              {savingConfig ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              <span>Salvar Configuração Pix</span>
            </button>
          </div>
        </form>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-[#111936] border border-emerald-500/25 rounded-xl p-3">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-400">
            <span>Contas Ativas</span>
            <CheckCircle2 size={14} className="text-emerald-400" />
          </div>
          <div className="text-xl font-black text-white mt-1">
            {kpis.activeCount}
            <span className="text-[11px] font-medium text-slate-400 ml-1">/ {kpis.totalClients}</span>
          </div>
          <div className="text-[10px] text-emerald-400/90 mt-0.5">Clientes monitorados</div>
        </div>

        <div className="bg-[#111936] border border-amber-500/25 rounded-xl p-3">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-400">
            <span>Vencendo (30d/5d)</span>
            <BellRing size={14} className="text-amber-400" />
          </div>
          <div className="text-xl font-black text-amber-300 mt-1">{kpis.expiringCount}</div>
          <div className="text-[10px] text-amber-400/80 mt-0.5">Alertas programados</div>
        </div>

        <div className="bg-[#111936] border border-rose-500/25 rounded-xl p-3">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-400">
            <span>Vencidas / Bloq.</span>
            <Ban size={14} className="text-rose-400" />
          </div>
          <div className="text-xl font-black text-rose-300 mt-1">{kpis.expiredOrBlockedCount}</div>
          <div className="text-[10px] text-rose-400/80 mt-0.5">Aguardando Pix</div>
        </div>

        <div className="bg-[#111936] border border-cyan-500/25 rounded-xl p-3">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase text-slate-400">
            <span>Rede Global</span>
            <Activity size={14} className="text-cyan-400" />
          </div>
          <div className="text-xl font-black text-cyan-300 mt-1">{kpis.totalRentals}</div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            {kpis.totalVehicles} veículos • {kpis.liveRuns} na pista
          </div>
        </div>
      </div>

      {/* View Mode Switcher */}
      <div className="flex items-center gap-1.5 bg-[#111936] border border-[#1C2541] rounded-xl p-1.5">
        {(
          [
            { id: 'usuarios', label: `Painel de Usuários & Assinaturas (${monitoredAccounts.filter(a => !isSuperAdminEmail(a.ownerEmail)).length})` },
            { id: 'pistas', label: `Pistas Detalhadas (${monitoredAccounts.length})` },
          ] as const
        ).map((mode) => (
          <button
            key={mode.id}
            type="button"
            onClick={() => setViewSection(mode.id)}
            className={`flex-1 py-1.5 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
              viewSection === mode.id
                ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 shadow-[0_0_12px_rgba(245,158,11,0.3)]'
                : 'text-slate-300 hover:text-white hover:bg-[#0B132B]/70'
            }`}
          >
            {mode.label}
          </button>
        ))}
      </div>

      {/* Registered Users & Subscription Expiration Panel */}
      {viewSection !== 'pistas' && (
        <RegisteredUsersPanel
          accounts={monitoredAccounts}
          loading={loadingMonitoredAccounts}
          lastActivatedSignal={lastActivatedSignal}
          onQuickRenew={handleQuickRenew}
          onOpenValidateModal={openValidateModal}
          onToggleSuspend={handleToggleSuspend}
          onDeleteAccount={handleDeleteAccount}
          onDeleteUser={handleDeleteUser}
        />
      )}

      {/* Search & Filter Controls for Parks */}
      {viewSection !== 'usuarios' && (
        <>
          <div className="bg-[#111936] border border-[#1C2541] rounded-2xl p-3 space-y-2.5">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por nome da pista, e-mail do dono ou cidade..."
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-[#0B132B] border border-slate-700/80 focus:border-cyan-400 text-xs text-white outline-none"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(
            [
              { id: 'todas', label: `Todas (${monitoredAccounts.length})` },
              { id: 'ativas', label: 'Ativas' },
              { id: 'vencendo', label: `Vencendo 30d/5d (${kpis.expiringCount})` },
              { id: 'vencidas', label: `Vencidas / Bloq. (${kpis.expiredOrBlockedCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                filter === tab.id
                  ? 'bg-cyan-500 text-slate-950 shadow-[0_0_10px_rgba(0,240,255,0.35)]'
                  : 'bg-[#0B132B] text-slate-300 border border-slate-800 hover:border-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Monitored Accounts List */}
      <div className="space-y-3">
        {loadingMonitoredAccounts && monitoredAccounts.length === 0 ? (
          <div className="bg-[#111936] border border-[#1C2541] rounded-2xl p-8 text-center">
            <Loader2 size={28} className="animate-spin text-cyan-400 mx-auto mb-2" />
            <p className="text-xs text-slate-300 font-medium">Carregando todas as contas na nuvem...</p>
          </div>
        ) : filteredAccounts.length === 0 ? (
          <div className="bg-[#111936] border border-[#1C2541] rounded-2xl p-8 text-center">
            <Users size={28} className="text-slate-500 mx-auto mb-2" />
            <p className="text-xs text-slate-300 font-semibold">Nenhuma conta encontrada neste filtro.</p>
            <p className="text-[11px] text-slate-500 mt-1">Tente limpar a busca ou atualizar as contas.</p>
          </div>
        ) : (
          filteredAccounts.map((acc) => {
            const isMaster = isSuperAdminEmail(acc.ownerEmail);
            const showOperators = expandedOperatorsTenant === acc.tenantId;
            const showNotices = expandedNoticesTenant === acc.tenantId;
            const isConfirmingSuspend = confirmSuspendTarget?.tenantId === acc.tenantId;
            const isConfirmingDelete = confirmDeleteTarget?.tenantId === acc.tenantId;

            const isRecentlyActivated = lastActivatedSignal?.tenantId === acc.tenantId;

            return (
              <div
                key={acc.tenantId}
                className={`bg-[#111936] rounded-2xl p-4 border transition-all ${
                  isMaster
                    ? 'border-amber-500/45 shadow-[0_0_18px_rgba(245,158,11,0.08)]'
                    : isRecentlyActivated && acc.active && !acc.isSuspended && (acc.daysRemaining ?? 0) > 0
                    ? 'border-emerald-400/80 shadow-[0_0_20px_rgba(16,185,129,0.22)]'
                    : acc.isSuspended || (acc.daysRemaining !== null && acc.daysRemaining <= 0)
                    ? 'border-rose-500/40'
                    : acc.daysRemaining !== null && acc.daysRemaining <= 5
                    ? 'border-orange-500/50'
                    : acc.daysRemaining !== null && acc.daysRemaining <= 30
                    ? 'border-emerald-500/35'
                    : 'border-[#1C2541]'
                }`}
              >
                {/* Top Row: Park + Owner + Status */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-black text-white truncate">{acc.parkName || 'Drift Park'}</h3>
                      {acc.activeRentalsCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          {acc.activeRentalsCount} em pista
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-300 mt-0.5 flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-cyan-300">{acc.ownerName || 'Administrador'}</span>
                      <span className="text-slate-500">•</span>
                      <span className="text-slate-300 break-all">{acc.ownerEmail || acc.tenantId}</span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {acc.city || 'Pista Principal'} • ID: <span className="font-mono text-slate-500">{acc.tenantId}</span>
                    </div>
                  </div>
                  <div className="shrink-0">{getStatusBadge(acc, isMaster)}</div>
                </div>

                {/* Telemetry Grid */}
                <div className="mt-3 grid grid-cols-4 gap-2 bg-[#0B132B]/80 border border-slate-800/80 rounded-xl p-2.5 text-center">
                  <div>
                    <div className="text-[9px] font-bold uppercase text-slate-500 flex items-center justify-center gap-1">
                      <Car size={10} /> Frota
                    </div>
                    <div className="text-xs font-extrabold text-white mt-0.5">{acc.vehiclesCount}</div>
                  </div>
                  <div>
                    <div className="text-[9px] font-bold uppercase text-slate-500 flex items-center justify-center gap-1">
                      <Users size={10} /> Equipe
                    </div>
                    <div className="text-xs font-extrabold text-white mt-0.5">{acc.operatorsCount}</div>
                  </div>
                  <div>
                    <div className="text-[9px] font-bold uppercase text-slate-500 flex items-center justify-center gap-1">
                      <Flag size={10} /> Corridas
                    </div>
                    <div className="text-xs font-extrabold text-cyan-300 mt-0.5">{acc.rentalsCount}</div>
                  </div>
                  <div>
                    <div className="text-[9px] font-bold uppercase text-slate-500 flex items-center justify-center gap-1">
                      <Activity size={10} /> Atividade
                    </div>
                    <div className="text-[10px] font-bold text-slate-300 mt-0.5 truncate">
                      {acc.lastActivityAt ? formatDateTimePtBr(acc.lastActivityAt) : '—'}
                    </div>
                  </div>
                </div>

                {/* Subscription & Payment Row */}
                {!isMaster ? (
                  <div className="mt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[#0E1733] border border-slate-800 rounded-xl px-3 py-2 text-[11px]">
                    <div className="flex items-center gap-2">
                      <Calendar size={14} className="text-cyan-400 shrink-0" />
                      <div>
                        <span className="text-slate-400">Vencimento: </span>
                        <strong className="text-white">{formatDatePtBr(acc.planExpiresAt)}</strong>
                        {acc.daysRemaining !== null && (
                          <span
                            className={`ml-1.5 font-bold ${
                              acc.daysRemaining <= 0
                                ? 'text-rose-400'
                                : acc.daysRemaining <= 5
                                ? 'text-orange-400'
                                : acc.daysRemaining <= 30
                                ? 'text-amber-300'
                                : 'text-emerald-400'
                            }`}
                          >
                            ({acc.daysRemaining <= 0 ? 'Vencido' : `faltam ${acc.daysRemaining}d`})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-[10px] text-slate-400">
                      {acc.lastPaymentAt ? (
                        <span>
                          Último Pix: <strong className="text-emerald-300">{formatDatePtBr(acc.lastPaymentAt)}</strong>
                          {acc.lastPaymentAmount ? ` (${formatCurrency(acc.lastPaymentAmount)})` : ''}
                        </span>
                      ) : (
                        <span>Nenhuma validação Pix registrada ainda</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 bg-amber-500/10 border border-amber-500/25 rounded-xl px-3 py-2 text-[11px] text-amber-200 flex items-center gap-2">
                    <Sparkles size={14} className="text-amber-400 shrink-0" />
                    <span>Conta Mestre Vitalícia — Isenta de vencimento ou bloqueio.</span>
                  </div>
                )}

                {/* Action Buttons for Client Accounts */}
                {!isMaster && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => openValidateModal(acc, 'months', 1)}
                      className="flex-1 min-w-[165px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black shadow-[0_0_12px_rgba(16,185,129,0.3)] transition-all cursor-pointer"
                    >
                      <Calendar size={13} />
                      <span>Validar Pix (Calendário)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openValidateModal(acc, 'custom_date', 1)}
                      className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[#1C2541] hover:bg-[#27345A] border border-slate-700 text-[11px] font-bold text-slate-200 transition-all cursor-pointer"
                    >
                      <Calendar size={12} className="text-cyan-400" />
                      <span>Ajustar Prazo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openNotifyModal(acc)}
                      className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-[11px] font-bold text-amber-300 transition-all cursor-pointer"
                    >
                      <Send size={12} />
                      <span>Enviar Aviso</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedOperatorsTenant(showOperators ? null : acc.tenantId)
                      }
                      className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[#0B132B] hover:bg-slate-800 border border-slate-700/80 text-[11px] font-bold text-slate-300 transition-all cursor-pointer"
                    >
                      <Users size={12} />
                      <span>Equipe ({acc.operatorsCount})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedNoticesTenant(showNotices ? null : acc.tenantId)
                      }
                      className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[#0B132B] hover:bg-slate-800 border border-slate-700/80 text-[11px] font-bold text-slate-300 transition-all cursor-pointer"
                    >
                      <Mail size={12} />
                      <span>Avisos ({acc.notifications.length})</span>
                    </button>

                    {!isConfirmingSuspend ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteTarget(null);
                          if (acc.isSuspended) {
                            handleToggleSuspend(acc);
                          } else {
                            setConfirmSuspendTarget(acc);
                          }
                        }}
                        className={`flex items-center gap-1 px-2.5 py-2 rounded-xl border text-[11px] font-bold transition-all cursor-pointer ${
                          acc.isSuspended
                            ? 'bg-cyan-500/15 hover:bg-cyan-500/25 border-cyan-500/40 text-cyan-300'
                            : 'bg-amber-500/10 hover:bg-amber-500/20 border-amber-500/35 text-amber-300'
                        }`}
                      >
                        {acc.isSuspended ? <Play size={12} /> : <Ban size={12} />}
                        <span>{acc.isSuspended ? 'Reativar' : 'Bloquear'}</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1 bg-amber-950/60 border border-amber-500/50 rounded-xl px-2 py-1">
                        <span className="text-[10px] text-amber-200 font-bold">Confirmar bloqueio?</span>
                        <button
                          type="button"
                          onClick={() => handleToggleSuspend(acc)}
                          className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-bold cursor-pointer"
                        >
                          Sim
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmSuspendTarget(null)}
                          className="px-2 py-0.5 rounded bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer"
                        >
                          Não
                        </button>
                      </div>
                    )}

                    {!isConfirmingDelete ? (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmSuspendTarget(null);
                          setConfirmDeleteTarget(acc);
                        }}
                        className="flex items-center gap-1 px-2.5 py-2 rounded-xl border bg-rose-500/10 hover:bg-rose-500/25 border-rose-500/35 text-rose-300 text-[11px] font-bold transition-all cursor-pointer"
                      >
                        <Trash2 size={12} />
                        <span>Excluir</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1 bg-rose-950/80 border border-rose-500/60 rounded-xl px-2 py-1">
                        <span className="text-[10px] text-rose-200 font-bold">Excluir conta?</span>
                        <button
                          type="button"
                          onClick={() => handleDeleteAccount(acc)}
                          className="px-2 py-0.5 rounded bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Sim, Excluir
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTarget(null)}
                          className="px-2 py-0.5 rounded bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer"
                        >
                          Não
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Expandable Operators List */}
                {showOperators && (
                  <div className="mt-3 pt-3 border-t border-slate-800 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase text-slate-400">
                      Operadores vinculados ({acc.operators.length})
                    </div>
                    {acc.operators.length === 0 ? (
                      <div className="text-[11px] text-slate-500">Nenhum operador cadastrado nesta conta.</div>
                    ) : (
                      acc.operators.map((op) => (
                        <div
                          key={op.id || op.email}
                          className="flex items-center justify-between bg-[#0B132B] border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px]"
                        >
                          <div>
                            <span className="font-bold text-slate-200">{op.name}</span>
                            <span className="text-slate-400 ml-2">{op.email}</span>
                          </div>
                          <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 text-[9px] font-bold uppercase">
                            {op.role}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Expandable Sent Notices History */}
                {showNotices && (
                  <div className="mt-3 pt-3 border-t border-slate-800 space-y-1.5">
                    <div className="text-[10px] font-bold uppercase text-slate-400">
                      Histórico de Avisos ({acc.notifications.length})
                    </div>
                    {acc.notifications.length === 0 ? (
                      <div className="text-[11px] text-slate-500">Nenhum aviso enviado para esta conta ainda.</div>
                    ) : (
                      acc.notifications.slice(0, 6).map((n) => (
                        <div
                          key={n.id}
                          className="bg-[#0B132B] border border-slate-800 rounded-lg px-2.5 py-2 text-[11px]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-amber-300">{n.title}</span>
                            <span className="text-[9px] text-slate-500 shrink-0">
                              {formatDateTimePtBr(n.createdAt)} • {n.read ? 'Lido' : 'Não lido'}
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-300 mt-0.5 leading-relaxed">{n.message}</p>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
        </>
      )}

      {/* Modal: Validar Pagamento Pix / Ajustar Prazo */}
      {validateTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmValidation}
            className="w-full max-w-md bg-[#0F172A] border border-emerald-500/40 rounded-2xl p-4 shadow-2xl space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                  <QrCode size={17} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">Validação de Conta (Pix)</h3>
                  <p className="text-[11px] text-slate-400">
                    {validateTarget.parkName} • {validateTarget.ownerEmail || validateTarget.tenantId}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setValidateTarget(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X size={16} />
              </button>
            </div>

            <div className="bg-[#0B132B] border border-slate-800 rounded-xl p-2.5 text-[11px] flex items-center justify-between">
              <span className="text-slate-400">Vencimento atual:</span>
              <strong className="text-white">{formatDatePtBr(validateTarget.planExpiresAt)}</strong>
            </div>

            {/* Mode Switch */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setValidateMode('months')}
                className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  validateMode === 'months'
                    ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                    : 'bg-[#0B132B] border-slate-800 text-slate-400'
                }`}
              >
                <Calendar size={13} />
                <span>Calendário de Pagamento</span>
              </button>
              <button
                type="button"
                onClick={() => setValidateMode('custom_date')}
                className={`py-2 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  validateMode === 'custom_date'
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
                    : 'bg-[#0B132B] border-slate-800 text-slate-400'
                }`}
              >
                Vencimento Direto
              </button>
            </div>

            {validateMode === 'months' ? (
              <div className="space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label className="block text-[10px] font-bold uppercase text-slate-400">
                      Dia em que o cliente pagou (Calendário)
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPaymentDateInput(toLocalDateInputValue(new Date()))}
                        className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[10px] font-bold text-emerald-300 cursor-pointer"
                      >
                        Hoje
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentDateInput(toLocalDateInputValue(Date.now() - 24 * 60 * 60 * 1000))}
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-bold text-slate-300 cursor-pointer"
                      >
                        Ontem
                      </button>
                    </div>
                  </div>
                  <input
                    type="date"
                    required
                    value={paymentDateInput}
                    onChange={(e) => setPaymentDateInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B132B] border border-emerald-500/40 focus:border-emerald-400 text-xs font-bold text-white outline-none [color-scheme:dark]"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1.5">
                    Período da Assinatura
                  </label>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[1, 2, 3, 6, 12].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setValidateMonths(m);
                          setValidateNotes(`Pagamento Pix confirmado (+${m} mês${m > 1 ? 'es' : ''})`);
                        }}
                        className={`py-2 px-1 rounded-xl text-[11px] font-black border cursor-pointer ${
                          validateMonths === m
                            ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.25)]'
                            : 'bg-[#0B132B] text-slate-300 border-slate-800'
                        }`}
                      >
                        +{m} {m === 1 ? 'Mês' : 'Meses'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-emerald-500/10 border border-emerald-500/35 rounded-xl p-2.5 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-300">Data do Pagamento:</span>
                    <strong className="text-white">
                      {paymentDateTs ? formatDatePtBr(paymentDateTs) : 'Selecione no calendário'}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-emerald-300 font-semibold">Próximo Vencimento Gerado:</span>
                    <strong className="text-emerald-300 text-xs">
                      {activeGeneratedNextDueTs ? formatDatePtBr(activeGeneratedNextDueTs) : '—'}
                    </strong>
                  </div>
                  {wasAutoAdvancedDue && rawGeneratedNextDueTs && activeGeneratedNextDueTs && (
                    <div className="text-[10px] text-amber-200 pt-0.5 border-t border-emerald-500/20">
                      Como {formatDatePtBr(rawGeneratedNextDueTs)} já passou, o próximo ciclo ativo foi ajustado para {formatDatePtBr(activeGeneratedNextDueTs)} para a conta ficar <strong>Ativa</strong> imediatamente.
                    </div>
                  )}
                  <div className="text-[10px] text-slate-400 pt-0.5 border-t border-emerald-500/20">
                    Avisos automáticos serão disparados faltando 30 dias e 5 dias antes do vencimento.
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Valor Recebido no Pix (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={validateAmount}
                    onChange={(e) => setValidateAmount(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B132B] border border-slate-700 focus:border-emerald-400 text-xs text-white outline-none"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1.5">
                    Atalhos Rápidos (útil para testar alertas 30d e 5d)
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleQuickDaysPreset(5)}
                      className="py-1.5 rounded-lg bg-orange-500/15 border border-orange-500/40 text-orange-300 text-[11px] font-bold cursor-pointer"
                    >
                      +5 dias
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickDaysPreset(28)}
                      className="py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-bold cursor-pointer"
                    >
                      +28 dias
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickDaysPreset(60)}
                      className="py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold cursor-pointer"
                    >
                      +60 dias
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                    Nova Data de Vencimento
                  </label>
                  <input
                    type="date"
                    value={customDateInput}
                    onChange={(e) => setCustomDateInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#0B132B] border border-slate-700 focus:border-cyan-400 text-xs text-white outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Mensagem de Confirmação ao Cliente
              </label>
              <input
                type="text"
                value={validateNotes}
                onChange={(e) => setValidateNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B132B] border border-slate-700 focus:border-emerald-400 text-xs text-white outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setValidateTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={validatingAction}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                {validatingAction ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                <span>
                  {validateMode === 'months'
                    ? `Confirmar Pix (+${validateMonths} mês${validateMonths > 1 ? 'es' : ''})`
                    : 'Salvar Novo Prazo'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Enviar Aviso de Vencimento */}
      {notifyTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmSendNotice}
            className="w-full max-w-md bg-[#0F172A] border border-amber-500/40 rounded-2xl p-4 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center">
                  <BellRing size={17} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">Enviar Aviso de Pagamento</h3>
                  <p className="text-[11px] text-slate-400">
                    Para: {notifyTarget.parkName} ({notifyTarget.ownerEmail || notifyTarget.tenantId})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNotifyTarget(null)}
                className="text-slate-400 hover:text-white p-1"
              >
                <X size={16} />
              </button>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1.5">
                Modelos Prontos
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => applyNoticePreset(notifyTarget, 'warning_30d')}
                  className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    notifyType === 'warning_30d'
                      ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                      : 'bg-[#0B132B] border-slate-800 text-slate-300'
                  }`}
                >
                  Aviso 30 dias
                </button>
                <button
                  type="button"
                  onClick={() => applyNoticePreset(notifyTarget, 'warning_5d')}
                  className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    notifyType === 'warning_5d'
                      ? 'bg-orange-500/25 border-orange-400 text-orange-200'
                      : 'bg-[#0B132B] border-slate-800 text-slate-300'
                  }`}
                >
                  Urgente 5 dias
                </button>
                <button
                  type="button"
                  onClick={() => applyNoticePreset(notifyTarget, 'expired')}
                  className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    notifyType === 'expired'
                      ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                      : 'bg-[#0B132B] border-slate-800 text-slate-300'
                  }`}
                >
                  Pix Vencido
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Título do Aviso
              </label>
              <input
                type="text"
                required
                value={notifyTitle}
                onChange={(e) => setNotifyTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B132B] border border-slate-700 focus:border-amber-400 text-xs text-white outline-none"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">
                Mensagem para a Conta
              </label>
              <textarea
                rows={4}
                required
                value={notifyMessage}
                onChange={(e) => setNotifyMessage(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B132B] border border-slate-700 focus:border-amber-400 text-xs text-white outline-none resize-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setNotifyTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={sendingNotice}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                {sendingNotice ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                <span>Enviar Aviso Agora</span>
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Floating Toast Notification visible anywhere on scroll */}
      {feedback && (
        <div
          className={`fixed bottom-20 left-1/2 -translate-x-1/2 z-[60] w-[92%] max-w-md px-4 py-3 rounded-2xl border shadow-2xl backdrop-blur-md text-xs font-semibold flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-950/95 border-emerald-400/60 text-emerald-100'
              : feedback.type === 'error'
              ? 'bg-rose-950/95 border-rose-400/60 text-rose-100'
              : 'bg-slate-900/95 border-cyan-400/60 text-cyan-100'
          }`}
        >
          <span>{feedback.msg}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-white shrink-0"
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
};
