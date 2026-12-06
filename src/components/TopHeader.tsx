import React, { useState } from 'react';
import { useDriftPark } from '../context/DriftParkContext';
import { SpeedometerLogo } from './SpeedometerLogo';
import { PWAInstallButton } from './PWAInstallButton';
import {
  ChevronDown,
  LogOut,
  RefreshCw,
  AlertTriangle,
  ExternalLink,
  X,
  Bell,
} from 'lucide-react';

interface TopHeaderProps {
  onOpenNotifications?: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({ onOpenNotifications }) => {
  const {
    currentUser,
    isSuperAdmin,
    currentTenant,
    unreadNotificationsCount,
    logout,
    isSyncing,
    isFirestoreOnline,
    isQuotaExceeded,
    firestoreUpgradeUrl,
    dismissQuotaWarning,
    syncWithCloudNow,
  } = useDriftPark();

  const [userDropdownOpen, setUserDropdownOpen] = useState(false);

  const daysRemaining = React.useMemo(() => {
    if (!currentTenant?.planExpiresAt) return null;
    return Math.ceil((Number(currentTenant.planExpiresAt) - Date.now()) / (24 * 60 * 60 * 1000));
  }, [currentTenant?.planExpiresAt]);

  return (
    <>
      {isQuotaExceeded && (
        <div className="bg-cyan-950/90 border-b border-cyan-500/30 px-3 py-1.5 text-[11px] text-cyan-200 flex items-center justify-between gap-2 z-40 backdrop-blur-md">
          <div className="flex items-center gap-1.5 flex-1 min-w-0">
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-pulse shrink-0"></span>
            <span className="truncate">
              <strong className="text-white">Modo Nuvem Otimizada:</strong> Operando 100% via servidor em nuvem e armazenamento local resiliente.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <a
              href={firestoreUpgradeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-2 py-0.5 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-[10px] flex items-center gap-1 transition-colors"
            >
              Cota Spark
              <ExternalLink size={9} />
            </a>
            <button
              onClick={dismissQuotaWarning}
              className="text-cyan-400 hover:text-white p-0.5 rounded cursor-pointer"
              title="Dispensar aviso"
            >
              <X size={12} />
            </button>
          </div>
        </div>
      )}

      <header className="relative z-30 bg-[#0B132B]/95 backdrop-blur-md border-b border-[#1C2541] px-4 py-2.5">
        <div className="flex items-center justify-between gap-2 max-w-lg mx-auto">
          {/* Left: Brand Logo & Title (Fixed, no dropdown selector) */}
          <div className="flex items-center gap-2.5 px-2 py-1 select-none">
            <SpeedometerLogo size={30} />
            <div className="leading-tight">
              <div className="text-xs font-black tracking-wider text-white font-display">
                DRIFT PARK
              </div>
              <div className="text-[9px] text-cyan-400 font-semibold tracking-wide">
                Gestão de Pista
              </div>
            </div>
          </div>

          {/* Right Tools: PWA Install, Notifications, Cloud Sync & User Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* PWA Install Button */}
            <PWAInstallButton variant="header" />

            {/* Billing & Expiration Notification Bell (for client accounts) */}
            {!isSuperAdmin && onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                title="Avisos de vencimento e pagamento Pix"
                className={`relative p-1.5 rounded-lg border transition-all cursor-pointer ${
                  unreadNotificationsCount > 0 || (daysRemaining !== null && daysRemaining <= 5)
                    ? 'bg-orange-500/15 border-orange-500/45 text-orange-300 hover:bg-orange-500/25'
                    : daysRemaining !== null && daysRemaining <= 30
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-300 hover:bg-amber-500/25'
                    : 'bg-[#141E38] border-slate-700/80 text-slate-300 hover:text-cyan-300'
                }`}
              >
                <Bell
                  size={14}
                  className={
                    unreadNotificationsCount > 0 || (daysRemaining !== null && daysRemaining <= 5)
                      ? 'animate-pulse'
                      : ''
                  }
                />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-orange-500 text-slate-950 text-[9px] font-black flex items-center justify-center shadow-[0_0_6px_rgba(249,115,22,0.8)]">
                    {unreadNotificationsCount}
                  </span>
                )}
              </button>
            )}

            {/* Cloud Sync Status & Instant Refresh */}
            <button
              type="button"
              onClick={syncWithCloudNow}
              title={
                isSyncing
                  ? 'Sincronizando dados com o Firebase na Nuvem...'
                  : isQuotaExceeded
                  ? 'Cota gratuita do Firestore atingida. Salvamento local e servidor ativos. Clique para sincronizar.'
                  : 'Firebase Conectado na Nuvem. Clique para sincronizar agora.'
              }
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer ${
                isSyncing
                  ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40 animate-pulse'
                  : isQuotaExceeded
                  ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/30'
                  : isFirestoreOnline
                  ? 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
              }`}
            >
              <RefreshCw
                size={11}
                className={`shrink-0 ${isSyncing ? 'animate-spin text-cyan-400' : isQuotaExceeded ? 'text-amber-400' : 'text-emerald-400'}`}
              />
              <span className="hidden xs:inline text-[10px]">
                {isSyncing ? 'Sincronizando...' : isQuotaExceeded ? 'Local + Servidor' : 'Nuvem 100%'}
              </span>
            </button>

          {/* User Profile / Role menu */}
          <div className="relative">
            <button
              onClick={() => setUserDropdownOpen(!userDropdownOpen)}
              className="flex items-center gap-1.5 pl-2 pr-2 py-1 rounded-lg bg-[#141E38] hover:bg-[#1C284C] border border-slate-700/80 transition-all text-xs"
            >
              <div
                className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${
                  currentUser?.role === 'admin'
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-cyan-500 text-slate-950'
                }`}
              >
                {currentUser?.role === 'admin' ? 'A' : 'O'}
              </div>
              <span className="text-[11px] font-medium text-slate-200 hidden sm:inline max-w-[80px] truncate">
                {currentUser?.name || 'Conta'}
              </span>
              <ChevronDown size={11} className="text-slate-400" />
            </button>

            {userDropdownOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-[#0F172A] border border-cyan-500/30 rounded-xl shadow-2xl p-2 z-50 animate-in fade-in zoom-in-95">
                <div className="px-2 py-1.5 border-b border-slate-800">
                  <div className="text-xs font-semibold text-slate-200">{currentUser?.name}</div>
                  <div className="text-[10px] text-slate-400 truncate">{currentUser?.email}</div>
                  <div className="mt-1 flex items-center gap-1 text-[10px]">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                        isSuperAdmin
                          ? 'bg-amber-500/25 text-amber-300 border border-amber-400/50'
                          : currentUser?.role === 'admin'
                          ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                          : 'bg-slate-700/60 text-slate-300 border border-slate-600/50'
                      }`}
                    >
                      {isSuperAdmin
                        ? '👑 Administrador Supremo'
                        : currentUser?.role === 'admin'
                        ? '🏁 Cliente (Admin da Pista)'
                        : '🏎️ Operador'}
                    </span>
                  </div>
                </div>



                <div className="pt-1 border-t border-slate-800">
                  <button
                    onClick={() => {
                      logout();
                      setUserDropdownOpen(false);
                    }}
                    className="w-full text-left px-2 py-1.5 rounded text-xs text-rose-300 hover:bg-rose-950/40 flex items-center gap-2"
                  >
                    <LogOut size={13} />
                    <span>Sair da Conta</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  </>
);
};
