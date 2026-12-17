import type {
  LedgerEntry,
  MetalPurityBalance,
  MetalType,
  ModuleKey,
  ModulePermissions,
  MonthlySubsidySummary,
  OrderRecord,
  Party,
  PartyBalance,
  PartyType,
  PurityGrade,
  RepairRecord,
  StockItem,
  StoreSettings,
} from '../types';

export const DEFAULT_GOLD_22K_MULTIPLIER_PERCENT = 91.6;

export const DEALER_SUPPLY_TYPES = [
  'Gold Ornaments',
  'Silver Ornaments',
  'Stones & Gems',
  'Gold & Silver Bullion',
  'Chains & Bangles',
  'Tools & Findings',
] as const;

export function formatPartyTypeLabel(type: PartyType): string {
  switch (type) {
    case 'customer':
      return 'Customer';
    case 'worker':
      return 'Worker';
    case 'dealer':
      return 'Dealer';
    case 'wholesale':
      return 'Manufacturer';
  }
}

export const DEFAULT_GOLD_PURITIES: PurityGrade[] = [
  { id: 'gold-24k', label: '24K (999)', percent: 99.9 },
  { id: 'gold-22k', label: '22K (916)', percent: 91.6 },
  { id: 'gold-18k', label: '18K (750)', percent: 75.0 },
  { id: 'gold-14k', label: '14K (585)', percent: 58.5 },
];

export const DEFAULT_SILVER_PURITIES: PurityGrade[] = [
  { id: 'silver-999', label: 'Fine 999', percent: 99.9 },
  { id: 'silver-925', label: 'Sterling 925', percent: 92.5 },
  { id: 'silver-80', label: 'Shop 80%', percent: 80.0 },
  { id: 'silver-70', label: 'Shop 70%', percent: 70.0 },
];

export const OWNER_PERMISSIONS: ModulePermissions = {
  cash: 'write',
  customers: 'write',
  workers: 'write',
  dealers: 'write',
  orders: 'write',
  repairs: 'write',
  stock: 'write',
};

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function currentMonthKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export function formatMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return monthKey;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return monthKey;
  return `${MONTH_NAMES[monthIdx]} ${year}`;
}

export function roundGrams(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function roundRupees(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes the 22K gold rate per 10 g from the pure (24K) rate using the owner's configured multiplier %.
 */
export function calculate22kGoldRate(
  pureGoldRatePer10g: number,
  multiplierPercent: number = DEFAULT_GOLD_22K_MULTIPLIER_PERCENT
): number {
  if (!Number.isFinite(pureGoldRatePer10g) || pureGoldRatePer10g <= 0) return 0;
  const pct =
    Number.isFinite(multiplierPercent) && multiplierPercent > 0
      ? multiplierPercent
      : DEFAULT_GOLD_22K_MULTIPLIER_PERCENT;
  return roundRupees(pureGoldRatePer10g * (pct / 100));
}

export function getPurityPercent(
  metal: MetalType,
  purityLabel: string,
  settings: Pick<StoreSettings, 'goldPurities' | 'silverPurities'>
): number {
  const list = metal === 'gold' ? settings.goldPurities : settings.silverPurities;
  const found = list.find((p) => p.label.toLowerCase() === purityLabel.toLowerCase());
  if (found) return found.percent;
  const match = purityLabel.match(/(\d+(?:\.\d+)?)\s*%/);
  if (match) return Number(match[1]);
  if (purityLabel.includes('999') || purityLabel.includes('24K')) return 99.9;
  if (purityLabel.includes('916') || purityLabel.includes('22K')) return 91.6;
  if (purityLabel.includes('925')) return 92.5;
  if (purityLabel.includes('750') || purityLabel.includes('18K')) return 75.0;
  if (purityLabel.includes('585') || purityLabel.includes('14K')) return 58.5;
  return 100;
}

/**
 * Pure metal content formula from MVP Spec Section 1:
 * fine weight = net weight * (purity % / 100)
 */
export function calculateFineWeight(netWeightGrams: number, purityPercent: number): number {
  if (!Number.isFinite(netWeightGrams) || !Number.isFinite(purityPercent)) return 0;
  return roundGrams(netWeightGrams * (purityPercent / 100));
}

/**
 * Estimated value formula from MVP Spec Section 1:
 * estimated value = fine weight * (rate per 10 g (gold) or per kg (silver) / 10 or 1000)
 * Display-only; never changes a ledger entry.
 */
export function calculateEstimatedMetalValue(
  metal: MetalType,
  fineWeightGrams: number,
  settings: Pick<StoreSettings, 'goldRatePer10g' | 'silverRatePerKg'>
): number {
  if (!Number.isFinite(fineWeightGrams) || fineWeightGrams === 0) return 0;
  const ratePerGram =
    metal === 'gold'
      ? (settings.goldRatePer10g || 0) / 10
      : (settings.silverRatePerKg || 0) / 1000;
  return roundRupees(fineWeightGrams * ratePerGram);
}

/**
 * Compute a single party's exact cash, gold-by-purity, and silver-by-purity balances
 * strictly from non-voided ledger entries. Gold grams are never added to silver grams.
 */
export function computePartyBalance(
  partyId: string,
  entries: LedgerEntry[],
  settings: Pick<StoreSettings, 'goldRatePer10g' | 'silverRatePerKg' | 'goldPurities' | 'silverPurities'>,
  archivedSubsidyAdjustment: number = 0
): PartyBalance {
  let cashNet = -(archivedSubsidyAdjustment || 0);
  const goldMap = new Map<string, number>();
  const silverMap = new Map<string, number>();

  const chargedRepairIds = new Set<string>();
  for (const entry of entries) {
    if (
      !entry.voided &&
      entry.partyId === partyId &&
      entry.kind === 'charge' &&
      entry.linkedType === 'repair' &&
      entry.linkedId
    ) {
      chargedRepairIds.add(entry.linkedId);
    }
  }

  for (const entry of entries) {
    if (entry.partyId !== partyId || entry.voided) continue;
    const sign = entry.direction === 'gave' ? 1 : -1;

    if (entry.kind === 'cash' || entry.kind === 'charge' || entry.kind === 'wage') {
      cashNet += sign * (entry.amount || 0);
    } else if (entry.kind === 'subsidy') {
      if (
        entry.linkedType === 'repair' &&
        entry.linkedId &&
        !chargedRepairIds.has(entry.linkedId)
      ) {
        continue;
      }
      cashNet += sign * (entry.amount || 0);
    } else if (entry.kind === 'metal' && (entry.metal === 'gold' || entry.metal === 'silver')) {
      const effectiveGrams =
        (entry.weight || 0) + (entry.direction === 'received' ? entry.wastage || 0 : 0);
      const purity = entry.purity || (entry.metal === 'gold' ? '22K (916)' : 'Sterling 925');
      const targetMap = entry.metal === 'gold' ? goldMap : silverMap;
      targetMap.set(purity, roundGrams((targetMap.get(purity) || 0) + sign * effectiveGrams));
    }
  }

  cashNet = roundRupees(cashNet);
  const theyOweCash = cashNet > 0 ? cashNet : 0;
  const weOweCash = cashNet < 0 ? Math.abs(cashNet) : 0;

  const buildMetalList = (metal: MetalType, map: Map<string, number>): MetalPurityBalance[] => {
    const out: MetalPurityBalance[] = [];
    for (const [purity, grams] of map.entries()) {
      const rounded = roundGrams(grams);
      if (Math.abs(rounded) < 0.001) continue;
      const pct = getPurityPercent(metal, purity, settings);
      const fineGrams = calculateFineWeight(rounded, pct);
      const estimatedRupees = calculateEstimatedMetalValue(metal, fineGrams, settings);
      out.push({ metal, purity, grams: rounded, fineGrams, estimatedRupees });
    }
    return out.sort((a, b) => Math.abs(b.grams) - Math.abs(a.grams));
  };

  const goldByPurity = buildMetalList('gold', goldMap);
  const silverByPurity = buildMetalList('silver', silverMap);

  let theyOweGoldGrams = 0;
  let weOweGoldGrams = 0;
  let theyOweGoldFineGrams = 0;
  let weOweGoldFineGrams = 0;
  let theyOweMetalRupees = 0;
  let weOweMetalRupees = 0;

  for (const g of goldByPurity) {
    if (g.grams > 0) {
      theyOweGoldGrams += g.grams;
      theyOweGoldFineGrams += g.fineGrams;
      theyOweMetalRupees += g.estimatedRupees;
    } else {
      weOweGoldGrams += Math.abs(g.grams);
      weOweGoldFineGrams += Math.abs(g.fineGrams);
      weOweMetalRupees += Math.abs(g.estimatedRupees);
    }
  }

  let theyOweSilverGrams = 0;
  let weOweSilverGrams = 0;
  let theyOweSilverFineGrams = 0;
  let weOweSilverFineGrams = 0;

  for (const s of silverByPurity) {
    if (s.grams > 0) {
      theyOweSilverGrams += s.grams;
      theyOweSilverFineGrams += s.fineGrams;
      theyOweMetalRupees += s.estimatedRupees;
    } else {
      weOweSilverGrams += Math.abs(s.grams);
      weOweSilverFineGrams += Math.abs(s.fineGrams);
      weOweMetalRupees += Math.abs(s.estimatedRupees);
    }
  }

  theyOweGoldGrams = roundGrams(theyOweGoldGrams);
  weOweGoldGrams = roundGrams(weOweGoldGrams);
  theyOweSilverGrams = roundGrams(theyOweSilverGrams);
  weOweSilverGrams = roundGrams(weOweSilverGrams);
  theyOweGoldFineGrams = roundGrams(theyOweGoldFineGrams);
  weOweGoldFineGrams = roundGrams(weOweGoldFineGrams);
  theyOweSilverFineGrams = roundGrams(theyOweSilverFineGrams);
  weOweSilverFineGrams = roundGrams(weOweSilverFineGrams);

  const theyOweEstimatedTotalRupees = roundRupees(theyOweCash + theyOweMetalRupees);
  const weOweEstimatedTotalRupees = roundRupees(weOweCash + weOweMetalRupees);

  const hasTheyOwe = theyOweCash > 0 || theyOweGoldGrams > 0 || theyOweSilverGrams > 0;
  const hasWeOwe = weOweCash > 0 || weOweGoldGrams > 0 || weOweSilverGrams > 0;

  let status: PartyBalance['status'] = 'settled';
  if (hasTheyOwe && hasWeOwe) status = 'both';
  else if (hasTheyOwe) status = 'they_owe';
  else if (hasWeOwe) status = 'we_owe';

  // Magnitude for sorting largest outstanding balance first
  const outstandingMagnitude =
    theyOweEstimatedTotalRupees +
    weOweEstimatedTotalRupees +
    (theyOweGoldGrams + weOweGoldGrams) * 100 +
    (theyOweSilverGrams + weOweSilverGrams);

  return {
    partyId,
    cashNet,
    theyOweCash,
    weOweCash,
    goldByPurity,
    silverByPurity,
    theyOweGoldGrams,
    weOweGoldGrams,
    theyOweSilverGrams,
    weOweSilverGrams,
    theyOweGoldFineGrams,
    weOweGoldFineGrams,
    theyOweSilverFineGrams,
    weOweSilverFineGrams,
    theyOweEstimatedTotalRupees,
    weOweEstimatedTotalRupees,
    outstandingMagnitude,
    status,
  };
}

export interface GroupSummary {
  theyOweCash: number;
  weOweCash: number;
  theyOweGoldGrams: number;
  weOweGoldGrams: number;
  theyOweSilverGrams: number;
  weOweSilverGrams: number;
}

export function computeGroupSummary(
  parties: Party[],
  balancesByPartyId: Map<string, PartyBalance>
): GroupSummary {
  const summary: GroupSummary = {
    theyOweCash: 0,
    weOweCash: 0,
    theyOweGoldGrams: 0,
    weOweGoldGrams: 0,
    theyOweSilverGrams: 0,
    weOweSilverGrams: 0,
  };

  for (const p of parties) {
    if (p.hidden) continue;
    const b = balancesByPartyId.get(p.id);
    if (!b) continue;
    summary.theyOweCash = roundRupees(summary.theyOweCash + b.theyOweCash);
    summary.weOweCash = roundRupees(summary.weOweCash + b.weOweCash);
    summary.theyOweGoldGrams = roundGrams(summary.theyOweGoldGrams + b.theyOweGoldGrams);
    summary.weOweGoldGrams = roundGrams(summary.weOweGoldGrams + b.weOweGoldGrams);
    summary.theyOweSilverGrams = roundGrams(summary.theyOweSilverGrams + b.theyOweSilverGrams);
    summary.weOweSilverGrams = roundGrams(summary.weOweSilverGrams + b.weOweSilverGrams);
  }
  return summary;
}

export interface StockTotals {
  goldInHandGrams: number;
  silverInHandGrams: number;
  goldRawByPurity: Record<string, number>;
  silverRawByPurity: Record<string, number>;
  goldFinishedByPurity: Record<string, number>;
  silverFinishedByPurity: Record<string, number>;
  goldInHandEstimatedRupees: number;
  silverInHandEstimatedRupees: number;
}

export function computeStockTotals(
  items: StockItem[],
  settings: Pick<StoreSettings, 'goldRatePer10g' | 'silverRatePerKg' | 'goldPurities' | 'silverPurities'>
): StockTotals {
  const result: StockTotals = {
    goldInHandGrams: 0,
    silverInHandGrams: 0,
    goldRawByPurity: {},
    silverRawByPurity: {},
    goldFinishedByPurity: {},
    silverFinishedByPurity: {},
    goldInHandEstimatedRupees: 0,
    silverInHandEstimatedRupees: 0,
  };

  for (const item of items) {
    if (item.status !== 'in_stock') continue;
    const totalNet = roundGrams((item.netWeight || 0) * Math.max(1, item.qty || 1));
    const pct = getPurityPercent(item.metal, item.purity, settings);
    const fine = calculateFineWeight(totalNet, pct);
    const est = calculateEstimatedMetalValue(item.metal, fine, settings);

    if (item.metal === 'gold') {
      result.goldInHandGrams = roundGrams(result.goldInHandGrams + totalNet);
      result.goldInHandEstimatedRupees = roundRupees(result.goldInHandEstimatedRupees + est);
      const bucket = item.itemKind === 'raw' ? result.goldRawByPurity : result.goldFinishedByPurity;
      bucket[item.purity] = roundGrams((bucket[item.purity] || 0) + totalNet);
    } else {
      result.silverInHandGrams = roundGrams(result.silverInHandGrams + totalNet);
      result.silverInHandEstimatedRupees = roundRupees(result.silverInHandEstimatedRupees + est);
      const bucket = item.itemKind === 'raw' ? result.silverRawByPurity : result.silverFinishedByPurity;
      bucket[item.purity] = roundGrams((bucket[item.purity] || 0) + totalNet);
    }
  }

  return result;
}

export interface HomeMetrics {
  todayCashIn: number;
  todayCashOut: number;
  todayCashNet: number;
  customersReceivableCash: number;
  workersGoldHeldGrams: number;
  workersSilverHeldGrams: number;
  dealersNetPayableCash: number;
  dealersWeOweGoldGrams: number;
  openOrdersCount: number;
  pendingRepairsCount: number;
  stockGoldInHandGrams: number;
  stockSilverInHandGrams: number;
}

export function computeHomeMetrics(
  parties: Party[],
  entries: LedgerEntry[],
  orders: OrderRecord[],
  repairs: RepairRecord[],
  stock: StockItem[],
  settings: StoreSettings,
  today: string = todayIsoDate()
): HomeMetrics {
  let todayCashIn = 0;
  let todayCashOut = 0;

  for (const e of entries) {
    if (e.voided || e.kind !== 'cash' || e.entryDate !== today) continue;
    if (e.direction === 'received') todayCashIn += e.amount;
    else todayCashOut += e.amount;
  }

  const balances = new Map<string, PartyBalance>();
  for (const p of parties) {
    balances.set(p.id, computePartyBalance(p.id, entries, settings, p.archivedSubsidyAdjustment || 0));
  }

  const customers = parties.filter((p) => p.type === 'customer' && !p.hidden);
  const workers = parties.filter((p) => p.type === 'worker' && !p.hidden);
  const dealers = parties.filter((p) => (p.type === 'dealer' || p.type === 'wholesale') && !p.hidden);

  const custSum = computeGroupSummary(customers, balances);
  const workerSum = computeGroupSummary(workers, balances);
  const dealerSum = computeGroupSummary(dealers, balances);
  const stockTotals = computeStockTotals(stock, settings);

  const openOrdersCount = orders.filter(
    (o) => o.status === 'placed' || o.status === 'in_making' || o.status === 'ready'
  ).length;

  const pendingRepairsCount = repairs.filter(
    (r) => r.status === 'received' || r.status === 'in_repair' || r.status === 'ready'
  ).length;

  return {
    todayCashIn: roundRupees(todayCashIn),
    todayCashOut: roundRupees(todayCashOut),
    todayCashNet: roundRupees(todayCashIn - todayCashOut),
    customersReceivableCash: custSum.theyOweCash,
    workersGoldHeldGrams: workerSum.theyOweGoldGrams,
    workersSilverHeldGrams: workerSum.theyOweSilverGrams,
    dealersNetPayableCash: dealerSum.weOweCash,
    dealersWeOweGoldGrams: dealerSum.weOweGoldGrams,
    openOrdersCount,
    pendingRepairsCount,
    stockGoldInHandGrams: stockTotals.goldInHandGrams,
    stockSilverInHandGrams: stockTotals.silverInHandGrams,
  };
}

export const ALL_MODULES: ModuleKey[] = [
  'cash',
  'customers',
  'workers',
  'dealers',
  'orders',
  'repairs',
  'stock',
];

export function permissionsForAccessLevel(level: 'read' | 'write'): ModulePermissions {
  return {
    cash: level,
    customers: level,
    workers: level,
    dealers: level,
    orders: level,
    repairs: level,
    stock: level,
  };
}

export function getPersonAccessLevel(permissions: ModulePermissions): 'read' | 'write' {
  return ALL_MODULES.some((m) => permissions[m] === 'write') ? 'write' : 'read';
}

export function canReadModule(permissions: ModulePermissions, module: ModuleKey): boolean {
  return permissions[module] === 'read' || permissions[module] === 'write';
}

export function canWriteModule(permissions: ModulePermissions, module: ModuleKey): boolean {
  return permissions[module] === 'write';
}

export function formatINR(amount: number): string {
  const abs = Math.abs(amount);
  const formatted = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: abs % 1 === 0 ? 0 : 2,
  }).format(abs);
  return `${amount < 0 ? '-' : ''}₹${formatted}`;
}

export function formatWeight(grams: number, metal: MetalType): string {
  const abs = Math.abs(grams);
  const sign = grams < 0 ? '-' : '';
  const gText = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: abs >= 100 ? 1 : 2,
  }).format(abs);
  if (metal === 'silver' && abs >= 1000) {
    const kg = (abs / 1000).toFixed(2);
    return `${sign}${gText} g (${kg} kg)`;
  }
  return `${sign}${gText} g`;
}

export function normalizePhone(phone: string): string {
  return phone.replace(/[^\d+]/g, '').trim();
}

export function findDuplicatePartyByPhone(
  parties: Party[],
  phone: string,
  excludePartyId?: string
): Party | undefined {
  const cleaned = normalizePhone(phone);
  if (cleaned.length < 6) return undefined;
  const last10 = cleaned.slice(-10);
  return parties.find((p) => {
    if (excludePartyId && p.id === excludePartyId) return false;
    const pClean = normalizePhone(p.phone);
    return pClean.length >= 6 && pClean.slice(-10) === last10;
  });
}

export interface PendingOrderStatus {
  totalBilled: number;
  totalPaid: number;
  totalSubsidised: number;
  pendingAmount: number;
  hasPendingBalance: boolean;
}

/**
 * Computes how much balance is still pending on an Order from non-voided ledger entries
 * (including any subsidised/waived amounts). Fully paid, settled, or cancelled orders
 * return hasPendingBalance = false.
 */
export function computeOrderPendingBalance(
  order: OrderRecord,
  entries: LedgerEntry[]
): PendingOrderStatus {
  if (order.status === 'cancelled') {
    return {
      totalBilled: 0,
      totalPaid: 0,
      totalSubsidised: 0,
      pendingAmount: 0,
      hasPendingBalance: false,
    };
  }

  let cashReceived = 0;
  let chargeBilled = 0;
  let subsidised = 0;
  for (const e of entries) {
    if (e.voided || e.linkedType !== 'order' || e.linkedId !== order.id) continue;
    if (e.kind === 'cash' && e.direction === 'received') {
      cashReceived += e.amount;
    } else if (e.kind === 'charge' && e.direction === 'gave') {
      chargeBilled += e.amount;
    } else if (e.kind === 'subsidy') {
      subsidised += e.amount;
    }
  }

  const totalBilled = roundRupees(Math.max(order.price || 0, chargeBilled));
  const totalPaid = roundRupees(Math.max(cashReceived, order.advance || 0));
  const totalSubsidised = roundRupees(subsidised + (order.archivedSubsidy || 0));
  const pendingAmount =
    totalBilled > 0 ? roundRupees(Math.max(0, totalBilled - totalPaid - totalSubsidised)) : 0;
  const hasPendingBalance =
    totalBilled > 0 ? pendingAmount > 0 : order.status !== 'delivered';

  return { totalBilled, totalPaid, totalSubsidised, pendingAmount, hasPendingBalance };
}

export interface PendingRepairStatus {
  totalCharge: number;
  totalPaid: number;
  totalSubsidised: number;
  pendingAmount: number;
  hasPendingBalance: boolean;
}

/**
 * Computes how much charge is still pending on a Repair (including any subsidised amounts).
 * Already-collected or fully settled repairs return hasPendingBalance = false.
 */
export function computeRepairPendingBalance(
  repair: RepairRecord,
  entries: LedgerEntry[]
): PendingRepairStatus {
  const totalCharge = roundRupees(repair.charge || 0);
  let cashReceived = 0;
  let subsidised = 0;
  for (const e of entries) {
    if (e.voided || e.linkedType !== 'repair' || e.linkedId !== repair.id) continue;
    if (e.kind === 'cash' && e.direction === 'received') {
      cashReceived += e.amount;
    } else if (e.kind === 'subsidy') {
      subsidised += e.amount;
    }
  }

  const totalPaid = roundRupees(cashReceived);
  const totalSubsidised = roundRupees(subsidised + (repair.archivedSubsidy || 0));

  if (repair.chargeCollected) {
    return {
      totalCharge,
      totalPaid: totalPaid > 0 ? totalPaid : roundRupees(Math.max(0, totalCharge - totalSubsidised)),
      totalSubsidised,
      pendingAmount: 0,
      hasPendingBalance: false,
    };
  }

  const pendingAmount =
    totalCharge > 0 ? roundRupees(Math.max(0, totalCharge - totalPaid - totalSubsidised)) : 0;
  const hasPendingBalance =
    totalCharge > 0 ? pendingAmount > 0 : repair.status !== 'returned';

  return { totalCharge, totalPaid, totalSubsidised, pendingAmount, hasPendingBalance };
}

export interface UpdatedRepairChargeState {
  charge: number;
  chargeCollected: boolean;
  settledTotal: number;
  pendingAmount: number;
}

/**
 * Computes the new persisted repair charge and settled flag when the store owner
 * updates a repair's final price (for example after getting the exact cost from the worker).
 */
export function computeUpdatedRepairChargeState(
  repair: RepairRecord,
  newCharge: number,
  entries: LedgerEntry[]
): UpdatedRepairChargeState {
  const charge = roundRupees(Math.max(0, Number.isFinite(newCharge) ? newCharge : 0));
  let settledTotal = repair.archivedSubsidy || 0;
  for (const e of entries) {
    if (e.voided || e.linkedType !== 'repair' || e.linkedId !== repair.id) continue;
    if ((e.kind === 'cash' && e.direction === 'received') || e.kind === 'subsidy') {
      settledTotal += e.amount;
    }
  }
  settledTotal = roundRupees(settledTotal);
  const chargeCollected = charge > 0 && settledTotal >= charge;
  const pendingAmount = charge > 0 ? roundRupees(Math.max(0, charge - settledTotal)) : 0;
  return { charge, chargeCollected, settledTotal, pendingAmount };
}

export interface SubsidySummary {
  totalSubsidised: number;
  entries: LedgerEntry[];
}

/**
 * Aggregates subsidised/waived amounts for owner-only display in Settings.
 */
export function computeSubsidySummary(entries: LedgerEntry[]): SubsidySummary {
  const subsidyEntries = entries
    .filter((e) => e.kind === 'subsidy')
    .sort((a, b) => (b.entryDate + b.createdAt).localeCompare(a.entryDate + a.createdAt));

  let total = 0;
  for (const e of subsidyEntries) {
    if (!e.voided) total += e.amount || 0;
  }

  return {
    totalSubsidised: roundRupees(total),
    entries: subsidyEntries,
  };
}

export interface MonthlySubsidyDashboardData {
  currentMonth: {
    month: string;
    label: string;
    totalAmount: number;
    billCount: number;
    entries: LedgerEntry[];
  };
  pastMonths: Array<{
    id: string;
    month: string;
    label: string;
    totalAmount: number;
    billCount: number;
  }>;
  allTimeTotal: number;
}

/**
 * Builds the owner-only Monthly Subsidised view:
 * - Current month pinned at top with full customer-level details
 * - Completed past months below (newest first) showing month name, total money, and bill count only
 */
export function computeMonthlySubsidyDashboard(
  entries: LedgerEntry[],
  archivedMonths: MonthlySubsidySummary[],
  activeMonthKey: string = currentMonthKey()
): MonthlySubsidyDashboardData {
  const currentEntries: LedgerEntry[] = [];
  let currentTotal = 0;
  let currentBillCount = 0;

  const pastMap = new Map<string, { id: string; month: string; totalAmount: number; billCount: number }>();

  for (const summary of archivedMonths) {
    if (!summary.month || summary.month >= activeMonthKey) continue;
    pastMap.set(summary.month, {
      id: summary.id,
      month: summary.month,
      totalAmount: roundRupees(summary.totalAmount || 0),
      billCount: summary.billCount || 0,
    });
  }

  for (const entry of entries) {
    if (entry.kind !== 'subsidy') continue;
    const monthKey = (entry.entryDate || '').slice(0, 7);
    if (!monthKey || monthKey >= activeMonthKey) {
      currentEntries.push(entry);
      if (!entry.voided) {
        currentTotal += entry.amount || 0;
        currentBillCount += 1;
      }
    } else if (!entry.voided) {
      // Fallback display if a past-month row hasn't finished compacting yet
      const prev = pastMap.get(monthKey) || {
        id: `sub-${monthKey}`,
        month: monthKey,
        totalAmount: 0,
        billCount: 0,
      };
      prev.totalAmount = roundRupees(prev.totalAmount + (entry.amount || 0));
      prev.billCount += 1;
      pastMap.set(monthKey, prev);
    }
  }

  currentEntries.sort((a, b) => (b.entryDate + b.createdAt).localeCompare(a.entryDate + a.createdAt));

  const pastMonths = Array.from(pastMap.values())
    .sort((a, b) => b.month.localeCompare(a.month))
    .map((m) => ({
      ...m,
      label: formatMonthLabel(m.month),
    }));

  const pastTotal = pastMonths.reduce((sum, m) => sum + m.totalAmount, 0);

  return {
    currentMonth: {
      month: activeMonthKey,
      label: formatMonthLabel(activeMonthKey),
      totalAmount: roundRupees(currentTotal),
      billCount: currentBillCount,
      entries: currentEntries,
    },
    pastMonths,
    allTimeTotal: roundRupees(currentTotal + pastTotal),
  };
}

export interface MonthEndRollupPlan {
  hasWork: boolean;
  updatedMonthlySummaries: MonthlySubsidySummary[];
  orderSubsidyDeltas: Map<string, number>;
  repairSubsidyDeltas: Map<string, number>;
  partySubsidyDeltas: Map<string, number>;
  entryIdsToPurge: string[];
}

/**
 * Pure, idempotent planner for automatic month-end subsidy compaction:
 * - Selects all `kind === 'subsidy'` ledger entries from completed past months (`month < activeMonthKey`)
 * - Aggregates non-voided amounts and bill counts into compact `MonthlySubsidySummary` records (no customer details)
 * - Calculates silent balance offsets for orders, repairs, and parties so settled balances never change when rows are purged
 */
export function planMonthEndSubsidyRollup(
  entries: LedgerEntry[],
  existingArchived: MonthlySubsidySummary[],
  activeMonthKey: string = currentMonthKey(),
  nowIso: string = new Date().toISOString()
): MonthEndRollupPlan {
  const pastSubsidyEntries = entries.filter(
    (e) => e.kind === 'subsidy' && (e.entryDate || '').slice(0, 7) < activeMonthKey
  );

  if (pastSubsidyEntries.length === 0) {
    return {
      hasWork: false,
      updatedMonthlySummaries: [],
      orderSubsidyDeltas: new Map(),
      repairSubsidyDeltas: new Map(),
      partySubsidyDeltas: new Map(),
      entryIdsToPurge: [],
    };
  }

  // Track repairs that have an explicit charge entry so party balance offsets match computePartyBalance exactly
  const chargedRepairKeys = new Set<string>();
  for (const e of entries) {
    if (!e.voided && e.kind === 'charge' && e.linkedType === 'repair' && e.linkedId) {
      chargedRepairKeys.add(`${e.partyId}:${e.linkedId}`);
    }
  }

  const archivedByMonth = new Map<string, MonthlySubsidySummary>();
  for (const item of existingArchived) {
    archivedByMonth.set(item.month, { ...item });
  }

  const touchedMonths = new Set<string>();
  const orderSubsidyDeltas = new Map<string, number>();
  const repairSubsidyDeltas = new Map<string, number>();
  const partySubsidyDeltas = new Map<string, number>();
  const entryIdsToPurge: string[] = [];

  for (const entry of pastSubsidyEntries) {
    entryIdsToPurge.push(entry.id);
    if (entry.voided) continue;

    const amt = roundRupees(entry.amount || 0);
    if (amt <= 0) continue;

    const monthKey = entry.entryDate.slice(0, 7);
    const existing = archivedByMonth.get(monthKey);
    if (existing) {
      existing.totalAmount = roundRupees(existing.totalAmount + amt);
      existing.billCount += 1;
      existing.archivedAt = nowIso;
      existing.updatedAt = nowIso;
      existing.syncStatus = 'pending';
      existing.version += 1;
    } else {
      archivedByMonth.set(monthKey, {
        id: `sub-${monthKey}`,
        month: monthKey,
        totalAmount: amt,
        billCount: 1,
        archivedAt: nowIso,
        updatedAt: nowIso,
        syncStatus: 'pending',
        version: 1,
      });
    }
    touchedMonths.add(monthKey);

    if (entry.linkedType === 'order' && entry.linkedId) {
      orderSubsidyDeltas.set(
        entry.linkedId,
        roundRupees((orderSubsidyDeltas.get(entry.linkedId) || 0) + amt)
      );
    } else if (entry.linkedType === 'repair' && entry.linkedId) {
      repairSubsidyDeltas.set(
        entry.linkedId,
        roundRupees((repairSubsidyDeltas.get(entry.linkedId) || 0) + amt)
      );
    }

    const isUnbilledRepair =
      entry.linkedType === 'repair' &&
      entry.linkedId &&
      !chargedRepairKeys.has(`${entry.partyId}:${entry.linkedId}`);
    if (!isUnbilledRepair) {
      const sign = entry.direction === 'gave' ? -1 : 1;
      partySubsidyDeltas.set(
        entry.partyId,
        roundRupees((partySubsidyDeltas.get(entry.partyId) || 0) + sign * amt)
      );
    }
  }

  const updatedMonthlySummaries = Array.from(touchedMonths)
    .sort((a, b) => b.localeCompare(a))
    .map((m) => archivedByMonth.get(m)!);

  return {
    hasWork: true,
    updatedMonthlySummaries,
    orderSubsidyDeltas,
    repairSubsidyDeltas,
    partySubsidyDeltas,
    entryIdsToPurge,
  };
}

export interface PendingPartyItems {
  pendingOrders: Array<{ order: OrderRecord; status: PendingOrderStatus }>;
  pendingRepairs: Array<{ repair: RepairRecord; status: PendingRepairStatus }>;
}

/**
 * Returns ONLY the specified person's orders and repairs that still have a pending balance.
 * If no partyId is selected, returns empty lists so other people's records are never shown.
 */
export function getPendingItemsForParty(
  partyId: string | null | undefined,
  orders: OrderRecord[],
  repairs: RepairRecord[],
  entries: LedgerEntry[]
): PendingPartyItems {
  if (!partyId) {
    return { pendingOrders: [], pendingRepairs: [] };
  }

  const pendingOrders: Array<{ order: OrderRecord; status: PendingOrderStatus }> = [];
  for (const order of orders) {
    if (order.partyId !== partyId) continue;
    const status = computeOrderPendingBalance(order, entries);
    if (status.hasPendingBalance) {
      pendingOrders.push({ order, status });
    }
  }

  const pendingRepairs: Array<{ repair: RepairRecord; status: PendingRepairStatus }> = [];
  for (const repair of repairs) {
    if (repair.partyId !== partyId) continue;
    const status = computeRepairPendingBalance(repair, entries);
    if (status.hasPendingBalance) {
      pendingRepairs.push({ repair, status });
    }
  }

  return { pendingOrders, pendingRepairs };
}
