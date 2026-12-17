import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_MODULES,
  calculate22kGoldRate,
  calculateEstimatedMetalValue,
  calculateFineWeight,
  canReadModule,
  canWriteModule,
  computeHomeMetrics,
  computeMonthlySubsidyDashboard,
  computeOrderPendingBalance,
  computePartyBalance,
  computeRepairPendingBalance,
  computeStockTotals,
  computeSubsidySummary,
  computeUpdatedRepairChargeState,
  DEFAULT_GOLD_PURITIES,
  DEFAULT_SILVER_PURITIES,
  findDuplicatePartyByPhone,
  formatMonthLabel,
  formatPartyTypeLabel,
  formatWeight,
  getPendingItemsForParty,
  getPersonAccessLevel,
  permissionsForAccessLevel,
  planMonthEndSubsidyRollup,
} from './ledger';
import type {
  LedgerEntry,
  ModulePermissions,
  MonthlySubsidySummary,
  OrderRecord,
  Party,
  RepairRecord,
  StockItem,
  StoreSettings,
} from '../types';

const settings: StoreSettings = {
  id: 'store-1',
  name: 'Yeswanth Jewellery Works',
  ownerEmail: 'owner@example.com',
  goldRatePer10g: 76000,
  silverRatePerKg: 92000,
  goldPurities: DEFAULT_GOLD_PURITIES,
  silverPurities: DEFAULT_SILVER_PURITIES,
  updatedAt: '2026-12-08T00:00:00Z',
  syncStatus: 'synced',
  version: 1,
};

function makeEntry(overrides: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: 'e-' + Math.random().toString(36).slice(2, 8),
    partyId: 'p1',
    kind: 'cash',
    direction: 'received',
    amount: 0,
    weight: 0,
    wastage: 0,
    metal: 'none',
    purity: '',
    mode: 'cash',
    linkedType: 'none',
    entryDate: '2026-12-08',
    voided: false,
    createdBy: 'owner',
    updatedBy: 'owner',
    createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T10:00:00Z',
    syncStatus: 'pending',
    version: 1,
    ...overrides,
  };
}

test('fine weight and estimated value follow MVP formulas exactly', () => {
  // 10 g of 22K gold (91.6%) = 9.16 g pure gold
  const fineGold = calculateFineWeight(10, 91.6);
  assert.equal(fineGold, 9.16);

  // 9.16 g * (76000 / 10) = 69,616
  const estGold = calculateEstimatedMetalValue('gold', fineGold, settings);
  assert.equal(estGold, 69616);

  // 1000 g of Sterling 925 = 925 g fine silver -> 925 * (92000 / 1000) = 85,100
  const fineSilver = calculateFineWeight(1000, 925 / 10);
  assert.equal(fineSilver, 925);
  assert.equal(calculateEstimatedMetalValue('silver', fineSilver, settings), 85100);
});

test('gold and silver balances are never added together and voided entries are excluded', () => {
  const entries: LedgerEntry[] = [
    // Worker issued 25g 22K Gold and 500g Sterling 925 Silver
    makeEntry({ partyId: 'w1', kind: 'metal', direction: 'gave', metal: 'gold', purity: '22K (916)', weight: 25 }),
    makeEntry({ partyId: 'w1', kind: 'metal', direction: 'gave', metal: 'silver', purity: 'Sterling 925', weight: 500 }),
    // Worker returned 14g 22K Gold + 0.5g wastage -> remaining gold = 10.5g
    makeEntry({ partyId: 'w1', kind: 'metal', direction: 'received', metal: 'gold', purity: '22K (916)', weight: 14, wastage: 0.5 }),
    // Voided entry of 100g gold should NOT affect balance
    makeEntry({ partyId: 'w1', kind: 'metal', direction: 'gave', metal: 'gold', purity: '22K (916)', weight: 100, voided: true }),
    // Wages owed to worker ₹4,500 (we received labour -> we owe them)
    makeEntry({ partyId: 'w1', kind: 'wage', direction: 'received', amount: 4500 }),
    // Advance paid ₹1,500 (we gave cash -> reduces what we owe to ₹3,000)
    makeEntry({ partyId: 'w1', kind: 'cash', direction: 'gave', amount: 1500 }),
  ];

  const bal = computePartyBalance('w1', entries, settings);
  assert.equal(bal.theyOweGoldGrams, 10.5);
  assert.equal(bal.theyOweSilverGrams, 500);
  assert.equal(bal.weOweCash, 3000);
  assert.equal(bal.theyOweCash, 0);
  assert.equal(bal.status, 'both');
});

test('silver totals >= 1000g display both grams and kg', () => {
  assert.equal(formatWeight(12000, 'silver'), '12,000 g (12.00 kg)');
  assert.equal(formatWeight(480, 'gold'), '480 g');
});

test('stock totals separate gold and silver by purity and exclude sold items', () => {
  const base = {
    createdBy: 'owner',
    updatedBy: 'owner',
    createdAt: '2026-12-08T10:00:00Z',
    updatedAt: '2026-12-08T10:00:00Z',
    syncStatus: 'synced' as const,
    version: 1,
    makingCharge: 500,
    makingChargeType: 'per_gram' as const,
  };
  const items: StockItem[] = [
    { ...base, id: 's1', itemKind: 'raw', tag: 'RAW-G22', name: '22K Bar', category: 'Raw Metal', metal: 'gold', purity: '22K (916)', grossWeight: 480, netWeight: 480, qty: 1, status: 'in_stock' },
    { ...base, id: 's2', itemKind: 'raw', tag: 'RAW-S925', name: '925 Granules', category: 'Raw Metal', metal: 'silver', purity: 'Sterling 925', grossWeight: 12000, netWeight: 12000, qty: 1, status: 'in_stock' },
    { ...base, id: 's3', itemKind: 'finished', tag: 'RNG-01', name: 'Ring', category: 'Ring', metal: 'gold', purity: '22K (916)', grossWeight: 8, netWeight: 7.5, qty: 1, status: 'sold' },
  ];
  const totals = computeStockTotals(items, settings);
  assert.equal(totals.goldInHandGrams, 480);
  assert.equal(totals.silverInHandGrams, 12000);
});

test('duplicate phone detection and module permission checks', () => {
  const parties: Party[] = [
    {
      id: 'c1',
      type: 'customer',
      name: 'Ramesh Rao',
      phone: '+91 98480 12345',
      hidden: false,
      createdBy: 'owner',
      updatedBy: 'owner',
      createdAt: '2026-12-08T10:00:00Z',
      updatedAt: '2026-12-08T10:00:00Z',
      syncStatus: 'synced',
      version: 1,
    },
  ];
  assert.equal(findDuplicatePartyByPhone(parties, '9848012345')?.id, 'c1');
  assert.equal(findDuplicatePartyByPhone(parties, '9999988888'), undefined);

  const perms: ModulePermissions = {
    cash: 'read',
    customers: 'write',
    workers: 'none',
    dealers: 'read',
    orders: 'write',
    repairs: 'write',
    stock: 'read',
  };
  assert.equal(canReadModule(perms, 'cash'), true);
  assert.equal(canWriteModule(perms, 'cash'), false);
  assert.equal(canReadModule(perms, 'workers'), false);
  assert.equal(canWriteModule(perms, 'customers'), true);
});

test('home metrics compute today cash net and open order/repair counts', () => {
  const entries: LedgerEntry[] = [
    makeEntry({ partyId: 'c1', kind: 'cash', direction: 'received', amount: 35000, entryDate: '2026-12-08' }),
    makeEntry({ partyId: 'd1', kind: 'cash', direction: 'gave', amount: 12000, entryDate: '2026-12-08' }),
    makeEntry({ partyId: 'c1', kind: 'cash', direction: 'received', amount: 9000, entryDate: '2026-12-07' }),
  ];
  const orders: OrderRecord[] = [
    { id: 'o1', partyId: 'c1', description: 'Chain', metal: 'gold', purity: '22K (916)', estWeight: 15, advance: 10000, status: 'in_making', dueDate: '2026-12-20', createdBy: 'owner', updatedBy: 'owner', createdAt: '', updatedAt: '', syncStatus: 'synced', version: 1 },
    { id: 'o2', partyId: 'c1', description: 'Ring', metal: 'gold', purity: '22K (916)', estWeight: 6, advance: 5000, status: 'delivered', dueDate: '2026-12-05', createdBy: 'owner', updatedBy: 'owner', createdAt: '', updatedAt: '', syncStatus: 'synced', version: 1 },
  ];
  const repairs: RepairRecord[] = [
    { id: 'r1', partyId: 'c1', description: 'Bangle', issue: 'Solder', metal: 'gold', purity: '22K (916)', receivedDate: '2026-12-08', dueDate: '2026-12-10', charge: 450, chargeCollected: false, status: 'in_repair', createdBy: 'owner', updatedBy: 'owner', createdAt: '', updatedAt: '', syncStatus: 'synced', version: 1 },
  ];
  const metrics = computeHomeMetrics([], entries, orders, repairs, [], settings, '2026-12-08');
  assert.equal(metrics.todayCashIn, 35000);
  assert.equal(metrics.todayCashOut, 12000);
  assert.equal(metrics.todayCashNet, 23000);
  assert.equal(metrics.openOrdersCount, 1);
  assert.equal(metrics.pendingRepairsCount, 1);
});

test('22K gold price multiplier and Manufacturer label work accurately', () => {
  assert.equal(calculate22kGoldRate(76500, 91.6), 70074);
  assert.equal(calculate22kGoldRate(80000, 92), 73600);
  assert.equal(calculate22kGoldRate(0, 91.6), 0);
  assert.equal(formatPartyTypeLabel('wholesale'), 'Manufacturer');
  assert.equal(formatPartyTypeLabel('dealer'), 'Dealer');
});

test('pending balance helpers exclude fully paid, cancelled, or collected orders and repairs', () => {
  const orderOpen: OrderRecord = {
    id: 'o-open',
    partyId: 'c1',
    description: 'Bridal Necklace',
    metal: 'gold',
    purity: '22K (916)',
    estWeight: 30,
    advance: 50000,
    price: 145000,
    status: 'in_making',
    dueDate: '2026-12-20',
    createdBy: 'owner',
    updatedBy: 'owner',
    createdAt: '',
    updatedAt: '',
    syncStatus: 'synced',
    version: 1,
  };
  const orderPaid: OrderRecord = { ...orderOpen, id: 'o-paid', price: 50000, advance: 50000 };
  const orderCancelled: OrderRecord = { ...orderOpen, id: 'o-cancel', status: 'cancelled' };

  const entries: LedgerEntry[] = [
    makeEntry({ partyId: 'c1', kind: 'cash', direction: 'received', amount: 50000, linkedType: 'order', linkedId: 'o-open' }),
    makeEntry({ partyId: 'c1', kind: 'cash', direction: 'received', amount: 45000, linkedType: 'order', linkedId: 'o-open' }),
    makeEntry({ partyId: 'c1', kind: 'cash', direction: 'received', amount: 850, linkedType: 'repair', linkedId: 'r-paid' }),
  ];

  const openRes = computeOrderPendingBalance(orderOpen, entries);
  assert.equal(openRes.hasPendingBalance, true);
  assert.equal(openRes.pendingAmount, 50000);

  assert.equal(computeOrderPendingBalance(orderPaid, entries).hasPendingBalance, false);
  assert.equal(computeOrderPendingBalance(orderCancelled, entries).hasPendingBalance, false);

  const repairPending: RepairRecord = {
    id: 'r-open',
    partyId: 'c1',
    description: 'Bangle',
    issue: 'Hinge',
    metal: 'gold',
    purity: '22K (916)',
    receivedDate: '2026-12-08',
    dueDate: '2026-12-10',
    charge: 850,
    chargeCollected: false,
    status: 'in_repair',
    createdBy: 'owner',
    updatedBy: 'owner',
    createdAt: '',
    updatedAt: '',
    syncStatus: 'synced',
    version: 1,
  };
  const repairCollected: RepairRecord = { ...repairPending, id: 'r-col', chargeCollected: true };
  const repairPaidViaCash: RepairRecord = { ...repairPending, id: 'r-paid', chargeCollected: false };

  assert.equal(computeRepairPendingBalance(repairPending, entries).hasPendingBalance, true);
  assert.equal(computeRepairPendingBalance(repairPending, entries).pendingAmount, 850);
  assert.equal(computeRepairPendingBalance(repairCollected, entries).hasPendingBalance, false);
  assert.equal(computeRepairPendingBalance(repairPaidViaCash, entries).hasPendingBalance, false);

  // Person-scoped filtering: never show everyone's or another person's orders/repairs
  const otherPersonOrder: OrderRecord = { ...orderOpen, id: 'o-other', partyId: 'c2', price: 24000, advance: 10000 };
  const otherPersonRepair: RepairRecord = { ...repairPending, id: 'r-other', partyId: 'c2', charge: 300 };
  const allOrders = [orderOpen, orderPaid, orderCancelled, otherPersonOrder];
  const allRepairs = [repairPending, repairCollected, repairPaidViaCash, otherPersonRepair];

  const noneSelected = getPendingItemsForParty('', allOrders, allRepairs, entries);
  assert.equal(noneSelected.pendingOrders.length, 0);
  assert.equal(noneSelected.pendingRepairs.length, 0);

  const c1Items = getPendingItemsForParty('c1', allOrders, allRepairs, entries);
  assert.deepEqual(c1Items.pendingOrders.map((x) => x.order.id), ['o-open']);
  assert.deepEqual(c1Items.pendingRepairs.map((x) => x.repair.id), ['r-open']);

  const c2Items = getPendingItemsForParty('c2', allOrders, allRepairs, entries);
  assert.deepEqual(c2Items.pendingOrders.map((x) => x.order.id), ['o-other']);
  assert.deepEqual(c2Items.pendingRepairs.map((x) => x.repair.id), ['r-other']);
});

test('subsidy settles remaining order/repair balance and tracks total in Settings without inflating Cash In', () => {
  const order: OrderRecord = {
    id: 'ord-sub',
    partyId: 'cust-sub',
    description: 'Gold Ring',
    metal: 'gold',
    purity: '22K (916)',
    estWeight: 3,
    advance: 0,
    price: 2000,
    status: 'ready',
    dueDate: '2026-12-10',
    createdBy: 'owner',
    updatedBy: 'owner',
    createdAt: '',
    updatedAt: '',
    syncStatus: 'synced',
    version: 1,
  };
  const repair: RepairRecord = {
    id: 'rep-sub',
    partyId: 'cust-rep',
    description: 'Silver Chain',
    issue: 'Clasp',
    metal: 'silver',
    purity: 'Sterling 925',
    receivedDate: '2026-12-08',
    dueDate: '2026-12-09',
    charge: 2000,
    chargeCollected: false,
    status: 'ready',
    createdBy: 'owner',
    updatedBy: 'owner',
    createdAt: '',
    updatedAt: '',
    syncStatus: 'synced',
    version: 1,
  };

  const entries: LedgerEntry[] = [
    makeEntry({ partyId: 'cust-sub', kind: 'charge', direction: 'gave', amount: 2000, linkedType: 'order', linkedId: 'ord-sub', entryDate: '2026-12-08' }),
    makeEntry({ partyId: 'cust-sub', kind: 'cash', direction: 'received', amount: 1500, linkedType: 'order', linkedId: 'ord-sub', entryDate: '2026-12-08' }),
    makeEntry({ partyId: 'cust-sub', kind: 'subsidy', direction: 'received', amount: 500, linkedType: 'order', linkedId: 'ord-sub', entryDate: '2026-12-08' }),
    makeEntry({ partyId: 'cust-rep', kind: 'cash', direction: 'received', amount: 1500, linkedType: 'repair', linkedId: 'rep-sub', entryDate: '2026-12-08' }),
    makeEntry({ partyId: 'cust-rep', kind: 'subsidy', direction: 'received', amount: 500, linkedType: 'repair', linkedId: 'rep-sub', entryDate: '2026-12-08' }),
  ];

  // Order pending drops to 0, actual paid stays 1500, subsidised is 500
  const ordStatus = computeOrderPendingBalance(order, entries);
  assert.equal(ordStatus.totalPaid, 1500);
  assert.equal(ordStatus.totalSubsidised, 500);
  assert.equal(ordStatus.pendingAmount, 0);
  assert.equal(ordStatus.hasPendingBalance, false);

  // Repair pending drops to 0, actual paid stays 1500, subsidised is 500
  const repStatus = computeRepairPendingBalance(repair, entries);
  assert.equal(repStatus.totalPaid, 1500);
  assert.equal(repStatus.totalSubsidised, 500);
  assert.equal(repStatus.pendingAmount, 0);
  assert.equal(repStatus.hasPendingBalance, false);

  // Order customer's ledger balance is completely settled (0 owed)
  const custSubBal = computePartyBalance('cust-sub', entries, settings);
  assert.equal(custSubBal.theyOweCash, 0);
  assert.equal(custSubBal.weOweCash, 0);

  // Repair customer's ledger balance is not falsely pushed into extra credit by subsidy
  const custRepBal = computePartyBalance('cust-rep', entries, settings);
  assert.equal(custRepBal.theyOweCash, 0);

  // Home Cash In counts ONLY real cash (1500 + 1500 = 3000), never the 1000 subsidy
  const metrics = computeHomeMetrics([], entries, [order], [repair], [], settings, '2026-12-08');
  assert.equal(metrics.todayCashIn, 3000);

  // Settings subsidy summary totals 500 + 500 = 1000
  const subSummary = computeSubsidySummary(entries);
  assert.equal(subSummary.totalSubsidised, 1000);
  assert.equal(subSummary.entries.length, 2);
});

test('monthly subsidy dashboard pins current month with customer rows at top and archived past months newest-first without customer data', () => {
  const entries: LedgerEntry[] = [
    makeEntry({
      id: 'sub-dec-1',
      partyId: 'cust-1',
      kind: 'subsidy',
      direction: 'received',
      amount: 500,
      linkedType: 'order',
      linkedId: 'ord-1',
      entryDate: '2026-12-03',
    }),
    makeEntry({
      id: 'sub-dec-2',
      partyId: 'cust-2',
      kind: 'subsidy',
      direction: 'received',
      amount: 750,
      linkedType: 'repair',
      linkedId: 'rep-1',
      entryDate: '2026-12-08',
    }),
    // Voided current-month subsidy must be excluded from totals & active count
    makeEntry({
      id: 'sub-dec-void',
      partyId: 'cust-3',
      kind: 'subsidy',
      direction: 'received',
      amount: 999,
      entryDate: '2026-12-06',
      voided: true,
    }),
  ];

  const archived: MonthlySubsidySummary[] = [
    {
      id: 'sub-2026-10',
      month: '2026-10',
      totalAmount: 1800,
      billCount: 3,
      archivedAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
      syncStatus: 'synced',
      version: 1,
    },
    {
      id: 'sub-2026-11',
      month: '2026-11',
      totalAmount: 2450,
      billCount: 4,
      archivedAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      syncStatus: 'synced',
      version: 1,
    },
  ];

  const dash = computeMonthlySubsidyDashboard(entries, archived, '2026-12');
  assert.equal(dash.currentMonth.month, '2026-12');
  assert.equal(dash.currentMonth.label, formatMonthLabel('2026-12'));
  assert.equal(dash.currentMonth.totalAmount, 1250);
  assert.equal(dash.currentMonth.billCount, 2);
  // Voided row stays in current-month audit history while excluded from totalAmount & billCount
  assert.deepEqual(dash.currentMonth.entries.map((e) => e.id), ['sub-dec-2', 'sub-dec-void', 'sub-dec-1']);

  // Past months ordered newest-first with money + bill count only
  assert.deepEqual(dash.pastMonths.map((m) => m.month), ['2026-11', '2026-10']);
  assert.equal(dash.pastMonths[0].totalAmount, 2450);
  assert.equal(dash.pastMonths[0].billCount, 4);
  assert.equal(dash.allTimeTotal, 1250 + 2450 + 1800);
});

test('automatic month-end rollup purges past-month customer subsidy rows, stores money-only totals, is idempotent, and preserves exact balances', () => {
  const orderNov: OrderRecord = {
    id: 'ord-nov',
    partyId: 'cust-nov',
    description: 'Gold Chain',
    metal: 'gold',
    purity: '22K (916)',
    estWeight: 10,
    advance: 0,
    price: 2000,
    status: 'delivered',
    dueDate: '2026-11-20',
    createdBy: 'owner',
    updatedBy: 'owner',
    createdAt: '',
    updatedAt: '',
    syncStatus: 'synced',
    version: 1,
  };
  const repairNov: RepairRecord = {
    id: 'rep-nov',
    partyId: 'cust-rep-nov',
    description: 'Silver Anklet',
    issue: 'Hook',
    metal: 'silver',
    purity: 'Sterling 925',
    receivedDate: '2026-11-10',
    dueDate: '2026-11-12',
    charge: 2000,
    chargeCollected: true,
    status: 'returned',
    createdBy: 'owner',
    updatedBy: 'owner',
    createdAt: '',
    updatedAt: '',
    syncStatus: 'synced',
    version: 1,
  };

  const entries: LedgerEntry[] = [
    // November order: ₹2,000 charge, ₹1,500 cash paid, ₹500 subsidised
    makeEntry({ id: 'chg-nov', partyId: 'cust-nov', kind: 'charge', direction: 'gave', amount: 2000, linkedType: 'order', linkedId: 'ord-nov', entryDate: '2026-11-10' }),
    makeEntry({ id: 'pay-nov', partyId: 'cust-nov', kind: 'cash', direction: 'received', amount: 1500, linkedType: 'order', linkedId: 'ord-nov', entryDate: '2026-11-15' }),
    makeEntry({ id: 'sub-nov-1', partyId: 'cust-nov', kind: 'subsidy', direction: 'received', amount: 500, linkedType: 'order', linkedId: 'ord-nov', entryDate: '2026-11-15' }),
    // November repair (unbilled repair without explicit charge row): ₹1,500 cash + ₹500 subsidy
    makeEntry({ id: 'pay-rep-nov', partyId: 'cust-rep-nov', kind: 'cash', direction: 'received', amount: 1500, linkedType: 'repair', linkedId: 'rep-nov', entryDate: '2026-11-18' }),
    makeEntry({ id: 'sub-nov-2', partyId: 'cust-rep-nov', kind: 'subsidy', direction: 'received', amount: 500, linkedType: 'repair', linkedId: 'rep-nov', entryDate: '2026-11-18' }),
    // Voided November subsidy should be purged from storage without adding to total or billCount
    makeEntry({ id: 'sub-nov-void', partyId: 'cust-nov', kind: 'subsidy', direction: 'received', amount: 400, entryDate: '2026-11-19', voided: true }),
    // Current month (December) subsidy must remain untouched with full customer details
    makeEntry({ id: 'sub-dec-keep', partyId: 'cust-dec', kind: 'subsidy', direction: 'received', amount: 300, linkedType: 'order', linkedId: 'ord-dec', entryDate: '2026-12-05' }),
  ];

  // Snapshot balances BEFORE month-end compaction
  const preOrderPending = computeOrderPendingBalance(orderNov, entries);
  const preRepairPending = computeRepairPendingBalance(repairNov, entries);
  const prePartyOrderBal = computePartyBalance('cust-nov', entries, settings);
  const prePartyRepairBal = computePartyBalance('cust-rep-nov', entries, settings);

  assert.equal(preOrderPending.pendingAmount, 0);
  assert.equal(preRepairPending.pendingAmount, 0);
  assert.equal(prePartyOrderBal.theyOweCash, 0);
  assert.equal(prePartyRepairBal.theyOweCash, 0);

  // Run automatic month-end compaction for active month 2026-12
  const plan = planMonthEndSubsidyRollup(entries, [], '2026-12', '2026-12-01T00:00:00Z');
  assert.equal(plan.hasWork, true);
  assert.equal(plan.updatedMonthlySummaries.length, 1);

  const novSummary = plan.updatedMonthlySummaries[0];
  assert.equal(novSummary.id, 'sub-2026-11');
  assert.equal(novSummary.month, '2026-11');
  assert.equal(novSummary.totalAmount, 1000);
  assert.equal(novSummary.billCount, 2);
  // Confirm zero customer details stored on summary record
  assert.equal('partyId' in novSummary, false);
  assert.equal('entries' in novSummary, false);

  // Past-month subsidy rows are marked for deletion; December row is NOT purged
  assert.deepEqual(plan.entryIdsToPurge.sort(), ['sub-nov-1', 'sub-nov-2', 'sub-nov-void']);

  // Apply the plan just like runAutomaticMonthEndSubsidyRollup does
  const purgedSet = new Set(plan.entryIdsToPurge);
  const remainingEntries = entries.filter((e) => !purgedSet.has(e.id));
  const compactedOrder: OrderRecord = {
    ...orderNov,
    archivedSubsidy: (orderNov.archivedSubsidy || 0) + (plan.orderSubsidyDeltas.get(orderNov.id) || 0),
  };
  const compactedRepair: RepairRecord = {
    ...repairNov,
    archivedSubsidy: (repairNov.archivedSubsidy || 0) + (plan.repairSubsidyDeltas.get(repairNov.id) || 0),
  };
  const orderPartyAdj = plan.partySubsidyDeltas.get('cust-nov') || 0;
  const repairPartyAdj = plan.partySubsidyDeltas.get('cust-rep-nov') || 0;

  // Verify balances AFTER purging past-month rows are 100% identical
  const postOrderPending = computeOrderPendingBalance(compactedOrder, remainingEntries);
  const postRepairPending = computeRepairPendingBalance(compactedRepair, remainingEntries);
  const postPartyOrderBal = computePartyBalance('cust-nov', remainingEntries, settings, orderPartyAdj);
  const postPartyRepairBal = computePartyBalance('cust-rep-nov', remainingEntries, settings, repairPartyAdj);

  assert.equal(postOrderPending.pendingAmount, preOrderPending.pendingAmount);
  assert.equal(postOrderPending.hasPendingBalance, false);
  assert.equal(postRepairPending.pendingAmount, preRepairPending.pendingAmount);
  assert.equal(postRepairPending.hasPendingBalance, false);
  assert.equal(postPartyOrderBal.theyOweCash, prePartyOrderBal.theyOweCash);
  assert.equal(postPartyOrderBal.weOweCash, prePartyOrderBal.weOweCash);
  assert.equal(postPartyRepairBal.theyOweCash, prePartyRepairBal.theyOweCash);
  assert.equal(postPartyRepairBal.weOweCash, prePartyRepairBal.weOweCash);

  // Verify idempotency: running again in the same month does nothing
  const secondRun = planMonthEndSubsidyRollup(remainingEntries, plan.updatedMonthlySummaries, '2026-12');
  assert.equal(secondRun.hasWork, false);
  assert.equal(secondRun.entryIdsToPurge.length, 0);
});

test('owner editing repair price after work completion updates pending balance and settled flag accurately', () => {
  const repair: RepairRecord = {
    id: 'rep-edit-1',
    partyId: 'cust-1',
    description: '22K Necklace Clasp',
    issue: 'Replace clasp and polish',
    metal: 'gold',
    purity: '22K (916)',
    receivedDate: '2026-12-08',
    dueDate: '2026-12-10',
    charge: 0,
    chargeCollected: false,
    status: 'in_repair',
    createdBy: 'Owner',
    updatedBy: 'Owner',
    createdAt: '',
    updatedAt: '',
    syncStatus: 'pending',
    version: 1,
  };

  // 1) Owner enters exact price ₹1,250 after worker finishes
  const afterWorkerQuote = computeUpdatedRepairChargeState(repair, 1250, []);
  assert.equal(afterWorkerQuote.charge, 1250);
  assert.equal(afterWorkerQuote.chargeCollected, false);
  assert.equal(afterWorkerQuote.pendingAmount, 1250);

  // 2) Customer pays ₹500 advance -> owner later updates final price to ₹1,400 -> ₹900 pending
  const entriesWithPartial: LedgerEntry[] = [
    makeEntry({
      partyId: 'cust-1',
      kind: 'cash',
      direction: 'received',
      amount: 500,
      linkedType: 'repair',
      linkedId: 'rep-edit-1',
    }),
  ];
  const raised = computeUpdatedRepairChargeState(
    { ...repair, charge: 500, chargeCollected: true },
    1400,
    entriesWithPartial
  );
  assert.equal(raised.charge, 1400);
  assert.equal(raised.chargeCollected, false);
  assert.equal(raised.pendingAmount, 900);

  // 3) If owner adjusts final price down to match already-paid ₹500 -> automatically settled
  const loweredToPaid = computeUpdatedRepairChargeState(
    { ...repair, charge: 1400, chargeCollected: false },
    500,
    entriesWithPartial
  );
  assert.equal(loweredToPaid.charge, 500);
  assert.equal(loweredToPaid.chargeCollected, true);
  assert.equal(loweredToPaid.pendingAmount, 0);
});

test('person-level Read and Write access applies uniformly across all sections', () => {
  const readPerms = permissionsForAccessLevel('read');
  assert.equal(getPersonAccessLevel(readPerms), 'read');
  for (const mod of ALL_MODULES) {
    assert.equal(canReadModule(readPerms, mod), true);
    assert.equal(canWriteModule(readPerms, mod), false);
  }

  const writePerms = permissionsForAccessLevel('write');
  assert.equal(getPersonAccessLevel(writePerms), 'write');
  for (const mod of ALL_MODULES) {
    assert.equal(canReadModule(writePerms, mod), true);
    assert.equal(canWriteModule(writePerms, mod), true);
  }
});




