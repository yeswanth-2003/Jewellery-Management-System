export type ModuleKey =
  | 'cash'
  | 'customers'
  | 'workers'
  | 'dealers'
  | 'orders'
  | 'repairs'
  | 'stock';

export type PermissionLevel = 'none' | 'read' | 'write';

export type PersonAccessLevel = 'read' | 'write';

export type ModulePermissions = Record<ModuleKey, PermissionLevel>;

export type MetalType = 'gold' | 'silver';

export type PartyType = 'customer' | 'worker' | 'dealer' | 'wholesale';

export type SyncStatus = 'synced' | 'pending' | 'error';

export type PaymentMode = 'cash' | 'upi' | 'bank' | 'metal';

export type LedgerKind = 'cash' | 'metal' | 'charge' | 'wage' | 'subsidy';

export type LedgerDirection = 'gave' | 'received';

export type OrderStatus = 'placed' | 'in_making' | 'ready' | 'delivered' | 'cancelled';

export type RepairStatus = 'received' | 'in_repair' | 'ready' | 'returned';

export type StockStatus = 'in_stock' | 'sold' | 'with_dealer' | 'with_worker';

export type MakingChargeType = 'per_gram' | 'per_piece' | 'percent';

export type SettingsSubView =
  | 'menu'
  | 'account'
  | 'rates'
  | 'coowners'
  | 'subsidised'
  | 'activity'
  | 'appearance';

export interface MonthlySubsidySummary {
  id: string; // deterministic: 'sub-YYYY-MM'
  month: string; // 'YYYY-MM'
  totalAmount: number;
  billCount: number;
  archivedAt: string;
  updatedAt: string;
  syncStatus: SyncStatus;
  version: number;
}

export interface PurityGrade {
  id: string;
  label: string;
  percent: number;
}

export interface StoreSettings {
  id: string;
  name: string;
  ownerName?: string;
  ownerEmail: string;
  ownerPasswordHash?: string;
  ownerSetupComplete?: boolean;
  activeSessionTokenHash?: string;
  activeSessionExpiresAt?: string;
  biometricCredentialId?: string;
  goldRatePer10g: number;
  gold22kMultiplierPercent?: number;
  silverRatePerKg: number;
  goldPurities: PurityGrade[];
  silverPurities: PurityGrade[];
  updatedAt: string;
  syncStatus: SyncStatus;
  version: number;
}

export interface CoOwnerAccount {
  id: string;
  name: string;
  identifier: string; // email or phone
  role: 'co-owner';
  permissions: ModulePermissions;
  active: boolean;
  localPasscodeHash?: string; // used only in local-first offline mode when server isn't attached
  activeSessionTokenHash?: string;
  activeSessionExpiresAt?: string;
  biometricCredentialId?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  syncStatus: SyncStatus;
  version: number;
}

export interface ActiveSession {
  userId: string;
  name: string;
  identifier: string;
  role: 'owner' | 'co-owner';
  permissions: ModulePermissions;
  authMode: 'local' | 'coowner';
  sessionExpiresAt?: string;
}

export interface DeviceSessionRecord {
  id: 'current';
  userId: string;
  name: string;
  identifier: string;
  role: 'owner' | 'co-owner';
  permissions: ModulePermissions;
  authMode: 'local' | 'coowner';
  sessionToken: string;
  issuedAt: string;
  expiresAt: string;
  biometricCredentialId?: string;
}

export interface BaseRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  syncStatus: SyncStatus;
  version: number;
}

export interface Party extends BaseRecord {
  type: PartyType;
  name: string;
  phone: string;
  firmName?: string;
  dealerSupplyType?: string;
  workerRole?: string;
  address?: string;
  notes?: string;
  hidden: boolean;
  /** Silent numeric offset preserving party balance after past-month subsidy rows are purged */
  archivedSubsidyAdjustment?: number;
}

export interface LedgerEntry extends BaseRecord {
  partyId: string;
  kind: LedgerKind;
  direction: LedgerDirection;
  amount: number; // in rupees (for cash/charge/wage)
  weight: number; // in grams (for metal)
  wastage: number; // in grams (for worker metal returns)
  metal: MetalType | 'none';
  purity: string; // purity label e.g. '22K (916)'
  rate?: number; // optional rate recorded when settling metal in cash
  mode: PaymentMode;
  linkedType: 'none' | 'order' | 'repair' | 'entry';
  linkedId?: string;
  note?: string;
  entryDate: string; // YYYY-MM-DD
  voided: boolean;
  voidedBy?: string;
  voidedAt?: string;
}

export interface OrderRecord extends BaseRecord {
  partyId: string;
  description: string;
  metal: MetalType;
  purity: string;
  estWeight: number;
  advance: number;
  price?: number;
  status: OrderStatus;
  dueDate: string; // YYYY-MM-DD
  workerId?: string;
  notes?: string;
  photoDataUrl?: string;
  /** Silent numeric offset preserving settled order balance after past-month subsidy rows are purged */
  archivedSubsidy?: number;
}

export interface RepairRecord extends BaseRecord {
  partyId: string;
  description: string;
  issue: string;
  metal: MetalType;
  purity: string;
  receivedDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  workerId?: string;
  charge: number;
  chargeCollected: boolean;
  status: RepairStatus;
  notes?: string;
  photoDataUrl?: string;
  /** Silent numeric offset preserving settled repair balance after past-month subsidy rows are purged */
  archivedSubsidy?: number;
}

export interface StockItem extends BaseRecord {
  itemKind: 'finished' | 'raw';
  tag: string;
  name: string;
  category: string;
  metal: MetalType;
  purity: string;
  grossWeight: number;
  netWeight: number;
  makingCharge: number;
  makingChargeType: MakingChargeType;
  qty: number;
  status: StockStatus;
  partyId?: string;
  notes?: string;
  photoDataUrl?: string;
}

export interface AuditLogEntry {
  id: string;
  userId: string;
  userName: string;
  action: 'create' | 'update' | 'void' | 'status_change' | 'settings_update';
  entityType: 'store' | 'coowner' | 'party' | 'ledger' | 'order' | 'repair' | 'stock';
  entityId: string;
  summary: string;
  timestamp: string;
  syncStatus: SyncStatus;
}

export interface MetalPurityBalance {
  metal: MetalType;
  purity: string;
  grams: number; // positive = they owe us, negative = we owe them
  fineGrams: number;
  estimatedRupees: number;
}

export interface PartyBalance {
  partyId: string;
  cashNet: number; // positive = they owe us, negative = we owe them
  theyOweCash: number;
  weOweCash: number;
  goldByPurity: MetalPurityBalance[];
  silverByPurity: MetalPurityBalance[];
  theyOweGoldGrams: number;
  weOweGoldGrams: number;
  theyOweSilverGrams: number;
  weOweSilverGrams: number;
  theyOweGoldFineGrams: number;
  weOweGoldFineGrams: number;
  theyOweSilverFineGrams: number;
  weOweSilverFineGrams: number;
  theyOweEstimatedTotalRupees: number;
  weOweEstimatedTotalRupees: number;
  outstandingMagnitude: number; // for sorting largest outstanding first
  status: 'they_owe' | 'we_owe' | 'both' | 'settled';
}
