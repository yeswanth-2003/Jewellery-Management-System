import Dexie, { type Table } from 'dexie';
import type {
  AuditLogEntry,
  CoOwnerAccount,
  DeviceSessionRecord,
  LedgerEntry,
  MonthlySubsidySummary,
  OrderRecord,
  Party,
  RepairRecord,
  StockItem,
  StoreSettings,
} from '../types';
import {
  currentMonthKey,
  DEFAULT_GOLD_PURITIES,
  DEFAULT_SILVER_PURITIES,
  planMonthEndSubsidyRollup,
  roundRupees,
} from '../utils/ledger';

class JewelleryStoreDB extends Dexie {
  settings!: Table<StoreSettings, string>;
  coowners!: Table<CoOwnerAccount, string>;
  parties!: Table<Party, string>;
  ledger_entries!: Table<LedgerEntry, string>;
  orders!: Table<OrderRecord, string>;
  repairs!: Table<RepairRecord, string>;
  stock_items!: Table<StockItem, string>;
  audit_log!: Table<AuditLogEntry, string>;
  monthly_subsidies!: Table<MonthlySubsidySummary, string>;
  device_sessions!: Table<DeviceSessionRecord, string>;

  constructor() {
    super('yeswanth_jewellery_works_clean_v1');
    this.version(1).stores({
      settings: 'id, updatedAt, syncStatus',
      coowners: 'id, identifier, active, updatedAt, syncStatus',
      parties: 'id, type, name, phone, hidden, updatedAt, syncStatus',
      ledger_entries: 'id, partyId, kind, direction, metal, entryDate, voided, updatedAt, syncStatus',
      orders: 'id, partyId, status, dueDate, workerId, updatedAt, syncStatus',
      repairs: 'id, partyId, status, dueDate, workerId, updatedAt, syncStatus',
      stock_items: 'id, itemKind, tag, category, metal, status, updatedAt, syncStatus',
      audit_log: 'id, entityType, entityId, timestamp, syncStatus',
      monthly_subsidies: 'id, month, updatedAt, syncStatus',
      device_sessions: 'id, userId, expiresAt',
    });
  }
}

export const localDb = new JewelleryStoreDB();

const PURGED_SUBSIDY_IDS_KEY = 'yj_purged_subsidy_ids';

export function getQueuedPurgedSubsidyIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PURGED_SUBSIDY_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function clearQueuedPurgedSubsidyIds(clearedIds: string[]): void {
  if (typeof window === 'undefined' || clearedIds.length === 0) return;
  const clearSet = new Set(clearedIds);
  const remaining = getQueuedPurgedSubsidyIds().filter((id) => !clearSet.has(id));
  if (remaining.length === 0) {
    window.localStorage.removeItem(PURGED_SUBSIDY_IDS_KEY);
  } else {
    window.localStorage.setItem(PURGED_SUBSIDY_IDS_KEY, JSON.stringify(remaining));
  }
}

function enqueuePurgedSubsidyIds(newIds: string[]): void {
  if (typeof window === 'undefined' || newIds.length === 0) return;
  const merged = Array.from(new Set([...getQueuedPurgedSubsidyIds(), ...newIds]));
  window.localStorage.setItem(PURGED_SUBSIDY_IDS_KEY, JSON.stringify(merged));
}

/**
 * Automatic month-end subsidy compaction:
 * Whenever a new month starts, rolls up any finished prior-month subsidy entries into
 * money + bill-count monthly summaries, silently preserves settled balances on orders/repairs/parties,
 * and deletes the old customer-level subsidy rows to keep database storage lean.
 */
export async function runAutomaticMonthEndSubsidyRollup(
  activeMonthKey: string = currentMonthKey()
): Promise<string[]> {
  const [entries, existingArchived] = await Promise.all([
    localDb.ledger_entries.toArray(),
    localDb.monthly_subsidies.toArray(),
  ]);

  const nowIso = new Date().toISOString();
  const plan = planMonthEndSubsidyRollup(entries, existingArchived, activeMonthKey, nowIso);
  if (!plan.hasWork) return [];

  await localDb.transaction(
    'rw',
    [
      localDb.ledger_entries,
      localDb.monthly_subsidies,
      localDb.orders,
      localDb.repairs,
      localDb.parties,
    ],
    async () => {
      if (plan.updatedMonthlySummaries.length > 0) {
        await localDb.monthly_subsidies.bulkPut(plan.updatedMonthlySummaries);
      }

      for (const [orderId, delta] of plan.orderSubsidyDeltas.entries()) {
        const ord = await localDb.orders.get(orderId);
        if (ord) {
          await localDb.orders.put({
            ...ord,
            archivedSubsidy: roundRupees((ord.archivedSubsidy || 0) + delta),
            updatedAt: nowIso,
            syncStatus: 'pending',
            version: ord.version + 1,
          });
        }
      }

      for (const [repairId, delta] of plan.repairSubsidyDeltas.entries()) {
        const rep = await localDb.repairs.get(repairId);
        if (rep) {
          await localDb.repairs.put({
            ...rep,
            archivedSubsidy: roundRupees((rep.archivedSubsidy || 0) + delta),
            updatedAt: nowIso,
            syncStatus: 'pending',
            version: rep.version + 1,
          });
        }
      }

      for (const [partyId, delta] of plan.partySubsidyDeltas.entries()) {
        const party = await localDb.parties.get(partyId);
        if (party) {
          await localDb.parties.put({
            ...party,
            archivedSubsidyAdjustment: roundRupees((party.archivedSubsidyAdjustment || 0) + delta),
            updatedAt: nowIso,
            syncStatus: 'pending',
            version: party.version + 1,
          });
        }
      }

      if (plan.entryIdsToPurge.length > 0) {
        await localDb.ledger_entries.bulkDelete(plan.entryIdsToPurge);
      }
    }
  );

  enqueuePurgedSubsidyIds(plan.entryIdsToPurge);
  return plan.entryIdsToPurge;
}

export function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}-${rand}`;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // Ignore unsupported environments
  }
  return false;
}

export async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return input;
}

/**
 * Initialize a completely fresh, empty store with zero sample or pre-filled data.
 * Also removes any legacy demo database so the app starts 100% clean.
 */
export async function ensureInitializedLocalStore(): Promise<void> {
  if (typeof indexedDB !== 'undefined') {
    try {
      indexedDB.deleteDatabase('yeswanth_jewellery_works_v3');
    } catch {
      // Ignore cleanup errors
    }
  }

  const existingSettings = await localDb.settings.get('primary-store');
  if (existingSettings) return;

  const now = new Date().toISOString();
  const cleanSettings: StoreSettings = {
    id: 'primary-store',
    name: 'Yeswanth Jewellery Works',
    ownerName: '',
    ownerEmail: '',
    ownerSetupComplete: false,
    goldRatePer10g: 0,
    gold22kMultiplierPercent: 91.6,
    silverRatePerKg: 0,
    goldPurities: DEFAULT_GOLD_PURITIES,
    silverPurities: DEFAULT_SILVER_PURITIES,
    updatedAt: now,
    syncStatus: 'synced',
    version: 1,
  };

  await localDb.settings.put(cleanSettings);
}
