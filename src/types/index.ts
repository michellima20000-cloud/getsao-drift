export type UserRole = 'admin' | 'operador';

export type VehicleCategory = 'DRIFT' | 'JEEP' | 'BATE_BATE';

export type VehicleStatus = 'disponivel' | 'em_uso' | 'manutencao';

export type PaymentMethod = 'PIX' | 'CARTAO' | 'DINHEIRO' | 'CARTAO_CREDITO' | 'CARTAO_DEBITO';

export type PaymentStatus = 'PAGO' | 'NAO_PAGO';

export type RentalMode = 'padrao' | 'agendado' | 'manual' | 'CRONOMETRADO' | 'LIVRE';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  tenantId: string;
  phone?: string;
  createdAt: number;
  adminEmail?: string;
  adminName?: string;
  createdBy?: string;
  savedPassword?: string;
}

export type SubscriptionStatus = 'ativa' | 'vencendo' | 'expirada' | 'bloqueada' | 'pendente';

export interface Tenant {
  id: string;
  name: string;
  city: string;
  document: string; // CNPJ / CPF
  active: boolean;
  colorTheme?: string;
  pricing: {
    [durationMinutes: number]: number;
  };
  ownerEmail?: string;
  ownerName?: string;
  subscriptionStatus?: SubscriptionStatus;
  planExpiresAt?: number;
  lastPaymentAt?: number;
  lastPaymentAmount?: number;
  lastPaymentMethod?: string;
  lastValidatedBy?: string;
  monthlyPrice?: number;
  isSuspended?: boolean;
  lastNotified30dCycle?: number;
  lastNotified5dCycle?: number;
  updatedAt?: number;
}

export type NotificationType =
  | 'warning_30d'
  | 'warning_5d'
  | 'expired'
  | 'payment_confirmed'
  | 'manual_billing';

export interface AccountNotification {
  id: string;
  tenantId: string;
  recipientEmail?: string;
  title: string;
  message: string;
  type: NotificationType;
  daysRemaining?: number;
  expiresAt?: number;
  read: boolean;
  createdAt: number;
  createdBy: string;
}

export interface MasterBillingConfig {
  pixKey: string;
  pixReceiverName: string;
  defaultMonthlyPrice: number;
  customReminderNote?: string;
  updatedAt?: number;
}

export interface MonitoredAccountSummary {
  tenantId: string;
  parkName: string;
  city: string;
  ownerName: string;
  ownerEmail: string;
  active: boolean;
  isSuspended: boolean;
  subscriptionStatus: SubscriptionStatus;
  planExpiresAt?: number;
  daysRemaining: number | null;
  lastPaymentAt?: number;
  lastPaymentAmount?: number;
  lastPaymentMethod?: string;
  lastValidatedBy?: string;
  monthlyPrice?: number;
  vehiclesCount: number;
  operatorsCount: number;
  rentalsCount: number;
  activeRentalsCount: number;
  lastActivityAt?: number;
  operators: UserProfile[];
  users?: UserProfile[];
  notifications: AccountNotification[];
  rawTenantIds?: string[];
}

export interface Vehicle {
  id: string;
  tenantId: string;
  name: string;
  code: string; // e.g. #01, #02
  category: VehicleCategory;
  status: VehicleStatus;
  batteryLevel?: number; // 0 - 100%
  totalRuns: number;
  activeRentalId?: string;
  imageUrl?: string;
  adminEmail?: string;
  adminUid?: string;
  createdBy?: string;
}

export interface Rental {
  id: string;
  tenantId: string;
  vehicleId: string;
  vehicleName: string;
  vehicleCode: string;
  vehicleCategory: VehicleCategory;
  vehicleImageUrl?: string;
  customerName: string;
  customerPhone: string;
  durationMinutes: number;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  mode: RentalMode;
  startTime: number; // timestamp ms
  endTime: number;   // timestamp ms
  status: 'ativa' | 'pausada' | 'concluida' | 'cancelada' | 'anulada';
  remainingTimeMs?: number; // Tempo restante congelado em ms quando pausada
  pausedAt?: number;        // Timestamp ms em que foi pausada
  pauseReason?: string;     // Motivo da pausa (ex: 'Troca de bateria')
  isPaused?: boolean;
  totalPausedDurationMs?: number;
  batterySwapped?: boolean;
  operatorId: string;
  operatorName: string;
  createdAt: number;
  notes?: string;
  isManualPastEntry?: boolean;
  isNightClosure?: boolean;
  closureDetails?: {
    totalRuns?: number;
    pixAmount?: number;
    cardAmount?: number;
    cashAmount?: number;
    shiftName?: string;
  };
  adminEmail?: string;
  adminUid?: string;
  createdBy?: string;
}

export interface QueueItem {
  id: string;
  tenantId: string;
  customerName: string;
  customerPhone: string;
  categoryDesired: VehicleCategory;
  durationMinutes: number;
  status: 'aguardando' | 'chamado' | 'cancelado';
  addedAt: number;
  notes?: string;
  adminEmail?: string;
  adminUid?: string;
  createdBy?: string;
}

export interface PriceTier {
  durationMinutes: number;
  price: number;
  popular?: boolean;
}
