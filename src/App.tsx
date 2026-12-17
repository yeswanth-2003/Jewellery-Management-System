import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  Building2,
  ClipboardList,
  Hammer,
  Home,
  Package,
  Settings,
  Users,
  Wrench,
} from 'lucide-react';
import {
  ensureInitializedLocalStore,
  localDb,
  makeId,
  requestPersistentStorage,
  runAutomaticMonthEndSubsidyRollup,
  sha256Hex,
} from './db/localDb';
import {
  changeOwnerPasswordOnServer,
  countPendingLocalChanges,
  createCoOwnerOnServer,
  fetchServerHealth,
  hasAuthToken,
  initEmbeddedBackend,
  loginCoOwnerServer,
  loginOwnerOnServer,
  logoutServerSession,
  setAuthToken,
  setupOwnerOnServer,
  syncWithMongoDB,
  unlockSessionOnServer,
  updateCoOwnerOnServer,
  type ServerHealth,
} from './services/syncService';
import {
  computeSessionExpiryIso,
  generateSessionToken,
  hashLocalPassword,
  hashSessionToken,
  isDeviceBiometricAvailable,
  isSessionTokenValid,
  registerDeviceFingerprint,
  verifyDeviceFingerprint,
  verifyLocalPassword,
  verifyStoredSessionToken,
} from './utils/auth';
import type {
  ActiveSession,
  AuditLogEntry,
  CoOwnerAccount,
  DeviceSessionRecord,
  LedgerDirection,
  LedgerEntry,
  LedgerKind,
  MakingChargeType,
  MetalType,
  ModuleKey,
  ModulePermissions,
  MonthlySubsidySummary,
  OrderRecord,
  OrderStatus,
  Party,
  PartyBalance,
  PartyType,
  PaymentMode,
  RepairRecord,
  RepairStatus,
  SettingsSubView,
  StockItem,
  StockStatus,
  StoreSettings,
} from './types';
import {
  canReadModule,
  canWriteModule,
  computeHomeMetrics,
  computePartyBalance,
  computeUpdatedRepairChargeState,
  DEFAULT_GOLD_PURITIES,
  DEFAULT_SILVER_PURITIES,
  formatINR,
  OWNER_PERMISSIONS,
  roundRupees,
  todayIsoDate,
} from './utils/ledger';
import { BrandMark } from './components/BrandMark';
import { CashView } from './components/CashView';
import { HomeView } from './components/HomeView';
import { LoginScreen } from './components/LoginScreen';
import { OpeningVideo } from './components/OpeningVideo';
import { OrdersView } from './components/OrdersView';
import { PartiesView } from './components/PartiesView';
import type { InlineNewPartyDraft } from './components/PartyPicker';
import { RepairsView } from './components/RepairsView';
import { SettingsView } from './components/SettingsView';
import { StockView } from './components/StockView';

type ActiveRoute = 'home' | ModuleKey | 'settings';
type ThemePreference = 'light' | 'dark' | 'system';

const FALLBACK_SETTINGS: StoreSettings = {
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
  updatedAt: new Date().toISOString(),
  syncStatus: 'pending',
  version: 1,
};

const DEFAULT_OWNER_SESSION: ActiveSession = {
  userId: 'owner-primary',
  name: 'Owner',
  identifier: '',
  role: 'owner',
  permissions: OWNER_PERMISSIONS,
  authMode: 'local',
};

const ROUTE_TITLES: Record<ActiveRoute, string> = {
  home: 'Yeswanth Jewellery Works',
  cash: 'Cash',
  customers: 'Customers',
  workers: 'Workers',
  dealers: 'Dealers',
  orders: 'Orders',
  repairs: 'Repairs',
  stock: 'Stock',
  settings: 'Settings',
};

export default function App() {
  const [showOpening, setShowOpening] = useState<boolean>(true);

  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState<ActiveRoute>('home');
  const [settingsSubView, setSettingsSubView] = useState<SettingsSubView>('menu');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Theme preference (follows device setting by default per MVP Spec Section 8)
  const [theme, setTheme] = useState<ThemePreference>(() => {
    if (typeof window === 'undefined') return 'system';
    const saved = window.localStorage.getItem('yj_theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    return 'system';
  });

  // Local-first state hydrated from Dexie IndexedDB
  const [settings, setSettings] = useState<StoreSettings>(FALLBACK_SETTINGS);
  const [coowners, setCoowners] = useState<CoOwnerAccount[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [repairs, setRepairs] = useState<RepairRecord[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([]);
  const [monthlySubsidies, setMonthlySubsidies] = useState<MonthlySubsidySummary[]>([]);

  // Session & Sync state (active session lives strictly in memory; 1-day hashed token lives in DB)
  const [sessionState, setSessionState] = useState<ActiveSession | null>(null);
  const [savedDeviceSession, setSavedDeviceSession] = useState<DeviceSessionRecord | null>(null);
  const [biometricAvailable, setBiometricAvailable] = useState<boolean>(false);
  const session = sessionState ?? DEFAULT_OWNER_SESSION;

  const setSession = useCallback((next: ActiveSession | null) => {
    setSessionState(next);
  }, []);

  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [serverConnecting, setServerConnecting] = useState<boolean>(true);
  const [serverHealth, setServerHealth] = useState<ServerHealth>({
    ok: false,
    ownerSetupComplete: false,
    mongoConfigured: false,
    mongoConnected: false,
    dbName: 'yeswanth_jewellery',
    message: 'Connecting to server...',
  });
  const [pendingCount, setPendingCount] = useState<number>(0);
  const [syncing, setSyncing] = useState<boolean>(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  // Apply light/dark theme to <html>
  useEffect(() => {
    window.localStorage.setItem('yj_theme', theme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  const reloadLocalData = useCallback(async () => {
    const [s, co, p, l, o, r, k, a, ms, pending] = await Promise.all([
      localDb.settings.get('primary-store'),
      localDb.coowners.toArray(),
      localDb.parties.toArray(),
      localDb.ledger_entries.toArray(),
      localDb.orders.toArray(),
      localDb.repairs.toArray(),
      localDb.stock_items.toArray(),
      localDb.audit_log.orderBy('timestamp').reverse().limit(100).toArray(),
      localDb.monthly_subsidies.toArray(),
      countPendingLocalChanges(),
    ]);
    if (s) setSettings(s);
    setCoowners(co);
    setParties(p);
    setEntries(l);
    setOrders(o);
    setRepairs(r);
    setStock(k);
    setAuditLog(a);
    setMonthlySubsidies(ms);
    setPendingCount(pending);
  }, []);

  const triggerBackgroundSync = useCallback(async () => {
    if (!hasAuthToken() || !navigator.onLine) return;
    setSyncing(true);
    try {
      const report = await syncWithMongoDB();
      if (report) {
        await runAutomaticMonthEndSubsidyRollup();
        await reloadLocalData();
        if (report.conflicts.length > 0) {
          showToast(report.conflicts[0]);
        }
      }
    } finally {
      setSyncing(false);
    }
  }, [reloadLocalData, showToast]);

  // Clear any expired 1-day token from DB (Owner or Co-owner) + device_sessions
  const clearStoredDeviceToken = useCallback(async (record?: DeviceSessionRecord | null) => {
    await localDb.device_sessions.delete('current');
    if (record?.role === 'owner') {
      await localDb.settings.update('primary-store', {
        activeSessionTokenHash: undefined,
        activeSessionExpiresAt: undefined,
      });
    } else if (record?.role === 'co-owner' && record.userId) {
      await localDb.coowners.update(record.userId, {
        activeSessionTokenHash: undefined,
        activeSessionExpiresAt: undefined,
      });
    }
    setSavedDeviceSession(null);
  }, []);

  // Initial local-first hydration (< 1 second on mid-range phone!)
  useEffect(() => {
    let active = true;
    (async () => {
      // Clean up any legacy localStorage session key from earlier versions
      try {
        window.localStorage.removeItem('yj_active_session');
      } catch {
        // Ignore storage errors
      }
      await requestPersistentStorage();
      await ensureInitializedLocalStore();
      await runAutomaticMonthEndSubsidyRollup();
      await reloadLocalData();

      const [bioSupported, storedDevSession, storedSettings, storedCoOwners] = await Promise.all([
        isDeviceBiometricAvailable(),
        localDb.device_sessions.get('current'),
        localDb.settings.get('primary-store'),
        localDb.coowners.toArray(),
      ]);

      if (active) setBiometricAvailable(bioSupported);

      if (storedDevSession) {
        let isValid = false;
        if (storedDevSession.role === 'owner' && storedSettings) {
          isValid = await verifyStoredSessionToken(
            storedDevSession.sessionToken,
            storedSettings.activeSessionTokenHash,
            storedSettings.activeSessionExpiresAt
          );
        } else if (storedDevSession.role === 'co-owner') {
          const co = storedCoOwners.find((c) => c.id === storedDevSession.userId);
          if (co && co.active) {
            isValid = await verifyStoredSessionToken(
              storedDevSession.sessionToken,
              co.activeSessionTokenHash,
              co.activeSessionExpiresAt
            );
          }
        }

        if (isValid) {
          if (active) setSavedDeviceSession(storedDevSession);
        } else {
          await clearStoredDeviceToken(storedDevSession);
          if (active && !isSessionTokenValid(storedDevSession.expiresAt)) {
            showToast('Your 1-day login expired. Please sign in with your password.');
          }
        }
      }

      if (active) setReady(true);
      await initEmbeddedBackend();
      let health = await fetchServerHealth();
      if (!health.ok) {
        await new Promise((r) => window.setTimeout(r, 400));
        health = await fetchServerHealth();
      }
      if (active) {
        setServerHealth(health);
        setServerConnecting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [reloadLocalData, clearStoredDeviceToken, showToast]);

  const refreshServerConnection = useCallback(async () => {
    await initEmbeddedBackend();
    let health = await fetchServerHealth();
    if (!health.ok) {
      await new Promise((r) => window.setTimeout(r, 400));
      health = await fetchServerHealth();
    }
    setServerHealth(health);
  }, []);

  // Enforce strict 24-hour expiration while the app is open or when returning to the tab
  useEffect(() => {
    const expiresAt = sessionState?.sessionExpiresAt;
    if (!expiresAt) return;

    const checkExpiry = async () => {
      if (!isSessionTokenValid(expiresAt)) {
        const currentRec = await localDb.device_sessions.get('current');
        await clearStoredDeviceToken(currentRec);
        setAuthToken(null);
        setSessionState(null);
        showToast('Your 1-day login token expired. Please sign in with your password.');
      }
    };

    const interval = window.setInterval(() => void checkExpiry(), 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkExpiry();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [sessionState?.sessionExpiresAt, clearStoredDeviceToken, showToast]);

  // Online / Offline connectivity listeners for automatic background sync retry
  useEffect(() => {
    const onOnline = async () => {
      setIsOnline(true);
      const health = await fetchServerHealth();
      setServerHealth(health);
      if (health.mongoConnected && hasAuthToken()) {
        await triggerBackgroundSync();
      }
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [triggerBackgroundSync]);

  // Helper to log append-only audit record
  const logAudit = useCallback(
    async (
      action: AuditLogEntry['action'],
      entityType: AuditLogEntry['entityType'],
      entityId: string,
      summary: string
    ) => {
      await localDb.audit_log.put({
        id: makeId('aud'),
        userId: session.userId,
        userName: session.name,
        action,
        entityType,
        entityId,
        summary,
        timestamp: new Date().toISOString(),
        syncStatus: 'pending',
      });
    },
    [session]
  );

  // Derived balances & home metrics (recomputed strictly from ledger)
  const balancesByPartyId = useMemo(() => {
    const map = new Map<string, PartyBalance>();
    for (const p of parties) {
      map.set(p.id, computePartyBalance(p.id, entries, settings, p.archivedSubsidyAdjustment || 0));
    }
    return map;
  }, [parties, entries, settings]);

  const homeMetrics = useMemo(
    () => computeHomeMetrics(parties, entries, orders, repairs, stock, settings),
    [parties, entries, orders, repairs, stock, settings]
  );

  // Resolve inline party creation if user created a party inside a form
  const resolveOrCreateParty = useCallback(
    async (partyId: string, newParty: InlineNewPartyDraft | null): Promise<Party> => {
      if (partyId) {
        const existing = await localDb.parties.get(partyId);
        if (existing) return existing;
      }
      if (!newParty) {
        throw new Error('Party is required');
      }
      const now = new Date().toISOString();
      const created: Party = {
        id: makeId('pty'),
        type: newParty.type,
        name: newParty.name.trim(),
        phone: newParty.phone.trim(),
        dealerSupplyType: newParty.dealerSupplyType?.trim() || undefined,
        hidden: false,
        createdBy: session.name,
        updatedBy: session.name,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
        version: 1,
      };
      await localDb.parties.put(created);
      await logAudit('create', 'party', created.id, `Created ${created.type} "${created.name}" inline`);
      return created;
    },
    [session.name, logAudit]
  );

  // Navigation helpers
  const openModule = (mod: ModuleKey) => {
    if (!canReadModule(session.permissions, mod)) return;
    setSelectedPartyId(null);
    setRoute(mod);
  };

  const openPartyPage = (partyId: string) => {
    const p = parties.find((item) => item.id === partyId);
    if (!p) return;
    const targetMod: ModuleKey =
      p.type === 'worker' ? 'workers' : p.type === 'dealer' || p.type === 'wholesale' ? 'dealers' : 'customers';
    if (!canReadModule(session.permissions, targetMod)) return;
    setRoute(targetMod);
    setSelectedPartyId(partyId);
  };

  // --- MUTATION HANDLERS (Local-First Dexie -> UI Instant Update -> Background MongoDB Sync) ---

  const handleCreateCashEntry = async (payload: {
    direction: 'received' | 'gave';
    entryDate: string;
    partyId: string;
    newParty: InlineNewPartyDraft | null;
    amount: number;
    mode: PaymentMode;
    linkedType: 'none' | 'order' | 'repair';
    linkedId?: string;
    subsidyAmount?: number;
    note?: string;
  }) => {
    if (!canWriteModule(session.permissions, 'cash')) return;
    const party = await resolveOrCreateParty(payload.partyId, payload.newParty);
    const now = new Date().toISOString();
    const entry: LedgerEntry = {
      id: makeId('ldg'),
      partyId: party.id,
      kind: 'cash',
      direction: payload.direction,
      amount: payload.amount,
      weight: 0,
      wastage: 0,
      metal: 'none',
      purity: '',
      mode: payload.mode,
      linkedType: payload.linkedType,
      linkedId: payload.linkedId,
      note: payload.note,
      entryDate: payload.entryDate,
      voided: false,
      createdBy: session.name,
      updatedBy: session.name,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      version: 1,
    };
    const toWrite: LedgerEntry[] = [entry];
    const subsidyAmt =
      payload.direction === 'received' && payload.subsidyAmount && payload.subsidyAmount > 0
        ? roundRupees(payload.subsidyAmount)
        : 0;
    if (subsidyAmt > 0) {
      toWrite.push({
        id: makeId('sub'),
        partyId: party.id,
        kind: 'subsidy',
        direction: 'received',
        amount: subsidyAmt,
        weight: 0,
        wastage: 0,
        metal: 'none',
        purity: '',
        mode: payload.mode,
        linkedType: payload.linkedType,
        linkedId: payload.linkedId,
        note: payload.note || 'Subsidised balance',
        entryDate: payload.entryDate,
        voided: false,
        createdBy: session.name,
        updatedBy: session.name,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
        version: 1,
      });
    }
    await localDb.ledger_entries.bulkPut(toWrite);
    await logAudit(
      'create',
      'ledger',
      entry.id,
      `${payload.direction === 'received' ? 'Credit' : 'Debit'} ${formatINR(payload.amount)} (${party.name})${subsidyAmt > 0 ? ` · Subsidised ${formatINR(subsidyAmt)}` : ''}`
    );
    await reloadLocalData();
    showToast(
      `Saved ${payload.direction === 'received' ? 'Credit' : 'Debit'} ${formatINR(payload.amount)} for ${party.name}`
    );
    void triggerBackgroundSync();
  };

  const handleVoidEntry = async (entryId: string) => {
    const existing = await localDb.ledger_entries.get(entryId);
    if (!existing || existing.voided) return;
    const now = new Date().toISOString();
    await localDb.ledger_entries.update(entryId, {
      voided: true,
      voidedBy: session.name,
      voidedAt: now,
      updatedBy: session.name,
      updatedAt: now,
      syncStatus: 'pending',
      version: existing.version + 1,
    });
    await logAudit('void', 'ledger', entryId, `Voided ledger entry ${entryId} (kept in history)`);
    await reloadLocalData();
    showToast('Entry marked Void (preserved in history)');
    void triggerBackgroundSync();
  };

  const handleSaveParty = async (payload: {
    id?: string;
    type: PartyType;
    name: string;
    phone: string;
    firmName?: string;
    dealerSupplyType?: string;
    workerRole?: string;
    address?: string;
    notes?: string;
  }) => {
    const now = new Date().toISOString();
    if (payload.id) {
      const prev = await localDb.parties.get(payload.id);
      if (!prev) return;
      await localDb.parties.put({
        ...prev,
        ...payload,
        updatedBy: session.name,
        updatedAt: now,
        syncStatus: 'pending',
        version: prev.version + 1,
      });
      await logAudit('update', 'party', prev.id, `Updated ${payload.type} "${payload.name}"`);
      showToast(`Updated ${payload.name}`);
    } else {
      const created: Party = {
        id: makeId('pty'),
        type: payload.type,
        name: payload.name,
        phone: payload.phone,
        firmName: payload.firmName,
        dealerSupplyType: payload.dealerSupplyType,
        workerRole: payload.workerRole,
        address: payload.address,
        notes: payload.notes,
        hidden: false,
        createdBy: session.name,
        updatedBy: session.name,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
        version: 1,
      };
      await localDb.parties.put(created);
      await logAudit('create', 'party', created.id, `Added ${created.type} "${created.name}"`);
      showToast(`Added ${created.name}`);
    }
    await reloadLocalData();
    void triggerBackgroundSync();
  };

  const handleAddLedgerEntry = async (payload: {
    partyId: string;
    kind: LedgerKind;
    direction: LedgerDirection;
    amount: number;
    weight: number;
    wastage: number;
    metal: MetalType | 'none';
    purity: string;
    rate?: number;
    mode: PaymentMode;
    entryDate: string;
    linkedType?: 'none' | 'order' | 'repair';
    linkedId?: string;
    subsidyAmount?: number;
    note?: string;
  }) => {
    const now = new Date().toISOString();
    const { subsidyAmount, ...entryFields } = payload;
    const entry: LedgerEntry = {
      id: makeId('ldg'),
      ...entryFields,
      linkedType: payload.linkedType || 'none',
      linkedId: payload.linkedId,
      voided: false,
      createdBy: session.name,
      updatedBy: session.name,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      version: 1,
    };
    const toWrite: LedgerEntry[] = [entry];
    const subsidyAmt =
      payload.kind === 'cash' &&
      payload.direction === 'received' &&
      subsidyAmount &&
      subsidyAmount > 0
        ? roundRupees(subsidyAmount)
        : 0;
    if (subsidyAmt > 0) {
      toWrite.push({
        id: makeId('sub'),
        partyId: payload.partyId,
        kind: 'subsidy',
        direction: 'received',
        amount: subsidyAmt,
        weight: 0,
        wastage: 0,
        metal: 'none',
        purity: '',
        mode: payload.mode,
        linkedType: payload.linkedType || 'none',
        linkedId: payload.linkedId,
        note: payload.note || 'Subsidised balance',
        entryDate: payload.entryDate,
        voided: false,
        createdBy: session.name,
        updatedBy: session.name,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
        version: 1,
      });
    }
    await localDb.ledger_entries.bulkPut(toWrite);
    await logAudit(
      'create',
      'ledger',
      entry.id,
      `Logged ${entry.kind} (${entry.direction}) entry${subsidyAmt > 0 ? ` · Subsidised ${formatINR(subsidyAmt)}` : ''}`
    );
    await reloadLocalData();
    showToast('Ledger entry saved');
    void triggerBackgroundSync();
  };

  // MVP Spec Section 6.2: Settling metal debt in cash records two linked entries (metal settled + cash received/paid with rate)
  const handleSettleMetalInCash = async (payload: {
    partyId: string;
    metalDirectionToSettle: LedgerDirection;
    metal: MetalType;
    purity: string;
    weight: number;
    ratePerUnit: number;
    cashAmount: number;
    mode: PaymentMode;
    entryDate: string;
    note?: string;
  }) => {
    const now = new Date().toISOString();
    const metalEntryId = makeId('ldg');
    const cashEntryId = makeId('ldg');

    const metalEntry: LedgerEntry = {
      id: metalEntryId,
      partyId: payload.partyId,
      kind: 'metal',
      direction: payload.metalDirectionToSettle,
      amount: 0,
      weight: payload.weight,
      wastage: 0,
      metal: payload.metal,
      purity: payload.purity,
      rate: payload.ratePerUnit,
      mode: 'metal',
      linkedType: 'entry',
      linkedId: cashEntryId,
      note: payload.note || `Metal settled in cash at ${formatINR(payload.ratePerUnit)}`,
      entryDate: payload.entryDate,
      voided: false,
      createdBy: session.name,
      updatedBy: session.name,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      version: 1,
    };

    const cashEntry: LedgerEntry = {
      id: cashEntryId,
      partyId: payload.partyId,
      kind: 'cash',
      direction: payload.metalDirectionToSettle,
      amount: payload.cashAmount,
      weight: 0,
      wastage: 0,
      metal: 'none',
      purity: '',
      rate: payload.ratePerUnit,
      mode: payload.mode,
      linkedType: 'entry',
      linkedId: metalEntryId,
      note: `Cash settlement for ${payload.weight}g ${payload.metal} (${payload.purity})`,
      entryDate: payload.entryDate,
      voided: false,
      createdBy: session.name,
      updatedBy: session.name,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      version: 1,
    };

    await localDb.ledger_entries.bulkPut([metalEntry, cashEntry]);
    await logAudit('create', 'ledger', metalEntryId, `Settled ${payload.weight}g ${payload.metal} in cash (${formatINR(payload.cashAmount)})`);
    await reloadLocalData();
    showToast('Recorded linked metal & cash settlement');
    void triggerBackgroundSync();
  };

  // MVP Spec Section 5.5: Order advance creates a Credit entry in Cash automatically and links the two
  const handleCreateOrder = async (payload: {
    partyId: string;
    newParty: InlineNewPartyDraft | null;
    description: string;
    metal: MetalType;
    purity: string;
    estWeight: number;
    advance: number;
    advanceMode: PaymentMode;
    price?: number;
    dueDate: string;
    workerId?: string;
    notes?: string;
    photoDataUrl?: string;
  }) => {
    if (!canWriteModule(session.permissions, 'orders')) return;
    const party = await resolveOrCreateParty(payload.partyId, payload.newParty);
    const now = new Date().toISOString();
    const orderId = makeId('ord');

    const order: OrderRecord = {
      id: orderId,
      partyId: party.id,
      description: payload.description,
      metal: payload.metal,
      purity: payload.purity,
      estWeight: payload.estWeight,
      advance: payload.advance,
      price: payload.price,
      status: payload.workerId ? 'in_making' : 'placed',
      dueDate: payload.dueDate,
      workerId: payload.workerId,
      notes: payload.notes,
      photoDataUrl: payload.photoDataUrl,
      createdBy: session.name,
      updatedBy: session.name,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      version: 1,
    };

    await localDb.orders.put(order);

    const linkedEntries: LedgerEntry[] = [];
    if (payload.price && payload.price > 0) {
      linkedEntries.push({
        id: makeId('ldg'),
        partyId: party.id,
        kind: 'charge',
        direction: 'gave',
        amount: payload.price,
        weight: 0,
        wastage: 0,
        metal: 'none',
        purity: '',
        mode: 'cash',
        linkedType: 'order',
        linkedId: orderId,
        note: `Order: ${payload.description}`,
        entryDate: todayIsoDate(),
        voided: false,
        createdBy: session.name,
        updatedBy: session.name,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
        version: 1,
      });
    }
    if (payload.advance > 0) {
      linkedEntries.push({
        id: makeId('ldg'),
        partyId: party.id,
        kind: 'cash',
        direction: 'received',
        amount: payload.advance,
        weight: 0,
        wastage: 0,
        metal: 'none',
        purity: '',
        mode: payload.advanceMode,
        linkedType: 'order',
        linkedId: orderId,
        note: `Advance for order: ${payload.description}`,
        entryDate: todayIsoDate(),
        voided: false,
        createdBy: session.name,
        updatedBy: session.name,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
        version: 1,
      });
    }

    if (linkedEntries.length > 0) {
      await localDb.ledger_entries.bulkPut(linkedEntries);
    }

    await logAudit('create', 'order', orderId, `Created order "${order.description}" for ${party.name}`);
    await reloadLocalData();
    showToast(
      payload.advance > 0
        ? `Order saved & ${formatINR(payload.advance)} Credit added to Cash`
        : 'Order saved'
    );
    void triggerBackgroundSync();
  };

  const handleUpdateOrderStatus = async (orderId: string, status: OrderStatus, workerId?: string) => {
    const prev = await localDb.orders.get(orderId);
    if (!prev) return;
    await localDb.orders.put({
      ...prev,
      status,
      workerId,
      updatedBy: session.name,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
      version: prev.version + 1,
    });
    await logAudit('status_change', 'order', orderId, `Order "${prev.description}" marked ${status.replace('_', ' ')}`);
    await reloadLocalData();
    showToast(`Order marked ${status.replace('_', ' ')}`);
    void triggerBackgroundSync();
  };

  const handleUpdateOrderPhoto = async (orderId: string, photoDataUrl?: string) => {
    if (!canWriteModule(session.permissions, 'orders')) return;
    const prev = await localDb.orders.get(orderId);
    if (!prev) return;
    await localDb.orders.put({
      ...prev,
      photoDataUrl,
      updatedBy: session.name,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
      version: prev.version + 1,
    });
    await logAudit(
      'update',
      'order',
      orderId,
      photoDataUrl
        ? `Updated reference photo for order "${prev.description}"`
        : `Removed reference photo for order "${prev.description}"`
    );
    await reloadLocalData();
    showToast(photoDataUrl ? 'Reference photo saved' : 'Reference photo removed');
    void triggerBackgroundSync();
  };

  const handleCreateRepair = async (payload: {
    partyId: string;
    newParty: InlineNewPartyDraft | null;
    description: string;
    issue: string;
    metal: MetalType;
    purity: string;
    receivedDate: string;
    dueDate: string;
    workerId?: string;
    charge: number;
    notes?: string;
  }) => {
    if (!canWriteModule(session.permissions, 'repairs')) return;
    const party = await resolveOrCreateParty(payload.partyId, payload.newParty);
    const now = new Date().toISOString();
    const repair: RepairRecord = {
      id: makeId('rep'),
      partyId: party.id,
      description: payload.description,
      issue: payload.issue,
      metal: payload.metal,
      purity: payload.purity,
      receivedDate: payload.receivedDate,
      dueDate: payload.dueDate,
      workerId: payload.workerId,
      charge: payload.charge,
      chargeCollected: false,
      status: payload.workerId ? 'in_repair' : 'received',
      notes: payload.notes,
      createdBy: session.name,
      updatedBy: session.name,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      version: 1,
    };
    await localDb.repairs.put(repair);
    await logAudit('create', 'repair', repair.id, `Logged repair "${repair.description}" for ${party.name}`);
    await reloadLocalData();
    showToast('Repair logged');
    void triggerBackgroundSync();
  };

  const handleUpdateRepairStatus = async (repairId: string, status: RepairStatus, workerId?: string) => {
    const prev = await localDb.repairs.get(repairId);
    if (!prev) return;
    await localDb.repairs.put({
      ...prev,
      status,
      workerId,
      updatedBy: session.name,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
      version: prev.version + 1,
    });
    await logAudit('status_change', 'repair', repairId, `Repair "${prev.description}" marked ${status.replace('_', ' ')}`);
    await reloadLocalData();
    showToast(`Repair marked ${status.replace('_', ' ')}`);
    void triggerBackgroundSync();
  };

  // Owner-only: update exact repair charge after receiving the final price from the worker
  const handleUpdateRepairCharge = async (repairId: string, newCharge: number) => {
    if (session.role !== 'owner') return;
    if (!Number.isFinite(newCharge) || newCharge < 0) return;
    const prev = await localDb.repairs.get(repairId);
    if (!prev) return;
    const now = new Date().toISOString();
    const existingEntries = await localDb.ledger_entries.toArray();
    const { charge, chargeCollected } = computeUpdatedRepairChargeState(prev, newCharge, existingEntries);

    await localDb.repairs.put({
      ...prev,
      charge,
      chargeCollected,
      updatedBy: session.name,
      updatedAt: now,
      syncStatus: 'pending',
      version: prev.version + 1,
    });
    await logAudit(
      'update',
      'repair',
      repairId,
      `Updated repair price for "${prev.description}" from ${formatINR(prev.charge)} to ${formatINR(charge)}`
    );
    await reloadLocalData();
    showToast(`Repair price updated to ${formatINR(charge)}`);
    void triggerBackgroundSync();
  };

  // MVP Spec Section 5.6: Collecting repair charge creates a Credit entry in Cash
  const handleCollectRepairCharge = async (
    repairId: string,
    amount: number,
    mode: PaymentMode,
    subsidyAmount?: number
  ) => {
    const prev = await localDb.repairs.get(repairId);
    if (!prev) return;
    const now = new Date().toISOString();
    const subsidyAmt = subsidyAmount && subsidyAmount > 0 ? roundRupees(subsidyAmount) : 0;

    const entry: LedgerEntry = {
      id: makeId('ldg'),
      partyId: prev.partyId,
      kind: 'cash',
      direction: 'received',
      amount,
      weight: 0,
      wastage: 0,
      metal: 'none',
      purity: '',
      mode,
      linkedType: 'repair',
      linkedId: repairId,
      note: `Repair charge: ${prev.description}`,
      entryDate: todayIsoDate(),
      voided: false,
      createdBy: session.name,
      updatedBy: session.name,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      version: 1,
    };
    const toWrite: LedgerEntry[] = [entry];
    if (subsidyAmt > 0) {
      toWrite.push({
        id: makeId('sub'),
        partyId: prev.partyId,
        kind: 'subsidy',
        direction: 'received',
        amount: subsidyAmt,
        weight: 0,
        wastage: 0,
        metal: 'none',
        purity: '',
        mode,
        linkedType: 'repair',
        linkedId: repairId,
        note: `Repair subsidy: ${prev.description}`,
        entryDate: todayIsoDate(),
        voided: false,
        createdBy: session.name,
        updatedBy: session.name,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
        version: 1,
      });
    }
    await localDb.ledger_entries.bulkPut(toWrite);

    const existingEntries = await localDb.ledger_entries.toArray();
    const effectiveCharge = prev.charge > 0 ? prev.charge : roundRupees(amount + subsidyAmt);
    const updatedRepair: RepairRecord = {
      ...prev,
      charge: effectiveCharge,
    };
    let settledTotal = prev.archivedSubsidy || 0;
    for (const e of existingEntries) {
      if (e.voided || e.linkedType !== 'repair' || e.linkedId !== repairId) continue;
      if ((e.kind === 'cash' && e.direction === 'received') || e.kind === 'subsidy') {
        settledTotal += e.amount;
      }
    }
    const isNowSettled = effectiveCharge > 0 && roundRupees(settledTotal) >= effectiveCharge;

    await localDb.repairs.put({
      ...updatedRepair,
      chargeCollected: isNowSettled,
      status: isNowSettled ? 'returned' : prev.status,
      updatedBy: session.name,
      updatedAt: now,
      syncStatus: 'pending',
      version: prev.version + 1,
    });

    await logAudit(
      'update',
      'repair',
      repairId,
      `Collected repair charge ${formatINR(amount)} for "${prev.description}"${subsidyAmt > 0 ? ` · Subsidised ${formatINR(subsidyAmt)}` : ''}`
    );
    await reloadLocalData();
    showToast(`Collected ${formatINR(amount)} & added Credit to Cash`);
    void triggerBackgroundSync();
  };

  const handleSaveStockItem = async (payload: {
    id?: string;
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
    notes?: string;
  }) => {
    if (!canWriteModule(session.permissions, 'stock')) return;
    const now = new Date().toISOString();
    if (payload.id) {
      const prev = await localDb.stock_items.get(payload.id);
      if (!prev) return;
      await localDb.stock_items.put({
        ...prev,
        ...payload,
        updatedBy: session.name,
        updatedAt: now,
        syncStatus: 'pending',
        version: prev.version + 1,
      });
      await logAudit('update', 'stock', prev.id, `Updated stock "${payload.name}"`);
      showToast('Stock item updated');
    } else {
      const created: StockItem = {
        id: makeId('stk'),
        ...payload,
        createdBy: session.name,
        updatedBy: session.name,
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
        version: 1,
      };
      await localDb.stock_items.put(created);
      await logAudit('create', 'stock', created.id, `Added stock "${created.name}" (${created.netWeight}g ${created.metal})`);
      showToast('Stock item added');
    }
    await reloadLocalData();
    void triggerBackgroundSync();
  };

  const handleUpdateStockStatus = async (itemId: string, status: StockStatus) => {
    const prev = await localDb.stock_items.get(itemId);
    if (!prev) return;
    await localDb.stock_items.put({
      ...prev,
      status,
      updatedBy: session.name,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
      version: prev.version + 1,
    });
    await logAudit('status_change', 'stock', itemId, `Stock "${prev.name}" marked ${status.replace('_', ' ')}`);
    await reloadLocalData();
    showToast(`Marked ${status.replace('_', ' ')}`);
    void triggerBackgroundSync();
  };

  // Settings & Co-owner handlers
  const handleSaveRatesAndPurities = async (updated: Partial<StoreSettings>) => {
    const next: StoreSettings = {
      ...settings,
      ...updated,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
      version: settings.version + 1,
    };
    await localDb.settings.put(next);
    await logAudit('settings_update', 'store', next.id, 'Updated metal rates or purity list');
    await reloadLocalData();
    showToast('Settings saved');
    void triggerBackgroundSync();
  };

  const handleAddCoOwner = async (payload: {
    name: string;
    identifier: string;
    password: string;
    permissions: ModulePermissions;
  }) => {
    const now = new Date().toISOString();
    const id = makeId('co');
    const localPasscodeHash = await hashLocalPassword(payload.password);
    const record: CoOwnerAccount = {
      id,
      name: payload.name,
      identifier: payload.identifier,
      role: 'co-owner',
      permissions: payload.permissions,
      active: true,
      localPasscodeHash,
      createdBy: session.name,
      updatedBy: session.name,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
      version: 1,
    };
    await localDb.coowners.put(record);
    await createCoOwnerOnServer({
      id,
      name: payload.name,
      identifier: payload.identifier,
      password: payload.password,
      permissions: payload.permissions,
    });
    await logAudit('create', 'coowner', id, `Added co-owner "${payload.name}"`);
    await reloadLocalData();
    showToast(`Co-owner ${payload.name} added`);
  };

  const handleUpdateCoOwner = async (
    id: string,
    payload: {
      permissions?: ModulePermissions;
      active?: boolean;
      newPassword?: string;
    }
  ) => {
    const prev = await localDb.coowners.get(id);
    if (!prev) return;
    const localPasscodeHash = payload.newPassword
      ? await hashLocalPassword(payload.newPassword)
      : prev.localPasscodeHash;
    const updatedRecord: CoOwnerAccount = {
      ...prev,
      permissions: payload.permissions || prev.permissions,
      active: typeof payload.active === 'boolean' ? payload.active : prev.active,
      localPasscodeHash,
      updatedBy: session.name,
      updatedAt: new Date().toISOString(),
      syncStatus: 'pending',
      version: prev.version + 1,
    };
    await localDb.coowners.put(updatedRecord);
    await updateCoOwnerOnServer(id, payload);
    await logAudit('update', 'coowner', id, `Updated co-owner "${prev.name}"`);
    await reloadLocalData();
    showToast(`Updated ${prev.name}`);
  };

  // Persist a 1-day hashed session token against the owner or co-owner in DB (no password needed for 24h)
  const persistOneDaySessionToken = useCallback(
    async (
      nextSession: ActiveSession,
      serverTokenInfo?: { sessionToken?: string; sessionExpiresAt?: string }
    ): Promise<ActiveSession> => {
      const sessionToken = serverTokenInfo?.sessionToken || generateSessionToken();
      const expiresAt = serverTokenInfo?.sessionExpiresAt || computeSessionExpiryIso();
      const tokenHash = await hashSessionToken(sessionToken);
      const now = new Date().toISOString();

      let existingBiometricId: string | undefined;

      if (nextSession.role === 'owner') {
        const currentStore = await localDb.settings.get('primary-store');
        existingBiometricId = currentStore?.biometricCredentialId;
        if (currentStore) {
          await localDb.settings.update('primary-store', {
            activeSessionTokenHash: tokenHash,
            activeSessionExpiresAt: expiresAt,
          });
        }
      } else {
        const currentCo = await localDb.coowners.get(nextSession.userId);
        existingBiometricId = currentCo?.biometricCredentialId;
        if (currentCo) {
          await localDb.coowners.update(nextSession.userId, {
            activeSessionTokenHash: tokenHash,
            activeSessionExpiresAt: expiresAt,
          });
        }
      }

      const deviceRec: DeviceSessionRecord = {
        id: 'current',
        userId: nextSession.userId,
        name: nextSession.name,
        identifier: nextSession.identifier,
        role: nextSession.role,
        permissions: nextSession.permissions,
        authMode: nextSession.authMode,
        sessionToken,
        issuedAt: now,
        expiresAt,
        biometricCredentialId: existingBiometricId,
      };
      await localDb.device_sessions.put(deviceRec);
      setSavedDeviceSession(deviceRec);

      const sessionWithExpiry: ActiveSession = {
        ...nextSession,
        sessionExpiresAt: expiresAt,
      };
      setSession(sessionWithExpiry);
      return sessionWithExpiry;
    },
    [setSession]
  );

  const handleCompleteInitialOwnerSetup = async (payload: {
    name: string;
    email: string;
    password: string;
  }) => {
    const cleanName = payload.name.trim();
    const cleanEmail = payload.email.trim().toLowerCase();

    // Always create the owner on the server/MongoDB first so all family devices share one owner record.
    const serverRes = await setupOwnerOnServer({
      name: cleanName,
      email: cleanEmail,
      password: payload.password,
    });

    // Keep a salted PBKDF2 password hash on-device so sign-in works offline later.
    const localHash = await hashLocalPassword(payload.password);
    const current = (await localDb.settings.get('primary-store')) || settings;
    const now = new Date().toISOString();
    const nextSettings: StoreSettings = {
      ...current,
      ownerName: cleanName,
      ownerEmail: cleanEmail,
      ownerPasswordHash: localHash,
      ownerSetupComplete: true,
      updatedAt: now,
      syncStatus: 'synced',
      version: current.version + 1,
    };
    await localDb.settings.put(nextSettings);

    const nextSession: ActiveSession = serverRes.session;

    await localDb.audit_log.put({
      id: makeId('aud'),
      userId: nextSession.userId,
      userName: nextSession.name,
      action: 'settings_update',
      entityType: 'store',
      entityId: 'primary-store',
      summary: `Completed initial store owner setup (${cleanEmail})`,
      timestamp: now,
      syncStatus: 'pending',
    });

    setSettings(nextSettings);
    await persistOneDaySessionToken(nextSession, {
      sessionToken: serverRes?.sessionToken,
      sessionExpiresAt: serverRes?.sessionExpiresAt,
    });
    setRoute('home');
    setSettingsSubView('menu');
    setSelectedPartyId(null);
    setServerHealth((prev) => ({
      ...prev,
      ownerSetupComplete: true,
      mongoConnected: Boolean(serverRes?.mongoConnected) || prev.mongoConnected,
    }));
    await reloadLocalData();
    showToast(`Owner account saved for ${cleanEmail}`);
    if (serverRes?.mongoConnected) {
      await triggerBackgroundSync();
    }
  };

  const handleOwnerPasswordLogin = async (email: string, password: string) => {
    const cleanEmail = email.trim().toLowerCase();
    const srvResult = await loginOwnerOnServer(cleanEmail, password);

    if (srvResult.status === 'ok') {
      // Hydrate local store record on a new device so offline sign-in and 1-day token work immediately
      const currentLocal = (await localDb.settings.get('primary-store')) || settings;
      const localHash = await hashLocalPassword(password);
      await localDb.settings.put({
        ...currentLocal,
        ownerName: srvResult.session.name || currentLocal.ownerName,
        ownerEmail: srvResult.session.identifier || cleanEmail,
        ownerPasswordHash: localHash,
        ownerSetupComplete: true,
        syncStatus: currentLocal.syncStatus === 'pending' ? 'pending' : 'synced',
      });

      await persistOneDaySessionToken(srvResult.session, {
        sessionToken: srvResult.sessionToken,
        sessionExpiresAt: srvResult.sessionExpiresAt,
      });
      await reloadLocalData();
      setRoute('home');
      setSettingsSubView('menu');
      setSelectedPartyId(null);
      setServerHealth((prev) => ({
        ...prev,
        ownerSetupComplete: true,
        mongoConnected: srvResult.mongoConnected,
      }));
      showToast(`Signed in as ${srvResult.session.name}`);
      if (srvResult.mongoConnected) {
        await triggerBackgroundSync();
      }
      return;
    }

    // Local-first offline / restarted-local-server fallback verified against PBKDF2 hash in IndexedDB
    const stored = (await localDb.settings.get('primary-store')) || settings;
    const storedEmail = (stored.ownerEmail || '').trim().toLowerCase();
    const validLocal =
      Boolean(stored.ownerSetupComplete && stored.ownerPasswordHash) &&
      storedEmail === cleanEmail &&
      (await verifyLocalPassword(password, stored.ownerPasswordHash));

    if (!validLocal) {
      if (srvResult.status === 'offline' && !stored.ownerSetupComplete) {
        throw new Error('No store account is saved on this device yet.');
      }
      if (srvResult.status === 'setup_required' && !stored.ownerSetupComplete) {
        throw new Error('No store account found yet. Go back and run Initial Store Setup first.');
      }
      throw new Error('Invalid owner email or password.');
    }

    // Re-sync local owner credentials to server memory if server was restarted without MongoDB
    let serverTokenInfo: { sessionToken?: string; sessionExpiresAt?: string } | undefined;
    if (srvResult.status === 'setup_required') {
      const reSetup = await setupOwnerOnServer({
        name: stored.ownerName || 'Store Owner',
        email: storedEmail,
        password,
      }).catch(() => null);
      if (reSetup) {
        serverTokenInfo = {
          sessionToken: reSetup.sessionToken,
          sessionExpiresAt: reSetup.sessionExpiresAt,
        };
      }
    }

    await persistOneDaySessionToken(
      {
        userId: 'owner-primary',
        name: stored.ownerName || 'Store Owner',
        identifier: storedEmail,
        role: 'owner',
        permissions: OWNER_PERMISSIONS,
        authMode: 'local',
      },
      serverTokenInfo
    );
    await reloadLocalData();
    setRoute('home');
    setSettingsSubView('menu');
    setSelectedPartyId(null);
    showToast(`Signed in as ${stored.ownerName || 'Store Owner'}`);
  };

  const handleChangeOwnerPassword = async (payload: {
    currentPassword: string;
    newPassword: string;
    email?: string;
  }) => {
    if (session.role !== 'owner') return;
    const current = (await localDb.settings.get('primary-store')) || settings;

    if (current.ownerPasswordHash) {
      const ok = await verifyLocalPassword(payload.currentPassword, current.ownerPasswordHash);
      if (!ok) {
        throw new Error('Current password is incorrect.');
      }
    }

    const nextEmail = payload.email ? payload.email.trim().toLowerCase() : current.ownerEmail;
    await changeOwnerPasswordOnServer({
      currentPassword: payload.currentPassword,
      newPassword: payload.newPassword,
      email: nextEmail,
    });

    const nextHash = await hashLocalPassword(payload.newPassword);
    const now = new Date().toISOString();
    await localDb.settings.put({
      ...current,
      ownerEmail: nextEmail,
      ownerPasswordHash: nextHash,
      ownerSetupComplete: true,
      updatedAt: now,
      syncStatus: 'pending',
      version: current.version + 1,
    });
    await logAudit('settings_update', 'store', 'primary-store', 'Updated store owner login credentials');
    await reloadLocalData();
    showToast('Owner credentials updated');
    void triggerBackgroundSync();
  };

  const handleCoOwnerLogin = async (identifier: string, password: string) => {
    if (serverHealth.mongoConnected) {
      const { session: srvSession, sessionToken, sessionExpiresAt } = await loginCoOwnerServer(
        identifier,
        password
      );
      const now = new Date().toISOString();
      const localPasscodeHash = await hashLocalPassword(password);
      const existingLocalCo = await localDb.coowners.get(srvSession.userId);
      await localDb.coowners.put({
        id: srvSession.userId,
        name: srvSession.name,
        identifier: srvSession.identifier,
        role: 'co-owner',
        permissions: srvSession.permissions,
        active: true,
        localPasscodeHash,
        biometricCredentialId: existingLocalCo?.biometricCredentialId,
        createdBy: existingLocalCo?.createdBy || 'Owner',
        updatedBy: existingLocalCo?.updatedBy || 'Owner',
        createdAt: existingLocalCo?.createdAt || now,
        updatedAt: now,
        syncStatus: 'synced',
        version: existingLocalCo?.version || 1,
      });
      const currentLocalSettings = await localDb.settings.get('primary-store');
      if (currentLocalSettings && !currentLocalSettings.ownerSetupComplete) {
        await localDb.settings.update('primary-store', { ownerSetupComplete: true });
      }

      await persistOneDaySessionToken(srvSession, { sessionToken, sessionExpiresAt });
      await reloadLocalData();
      setRoute('home');
      setSettingsSubView('menu');
      setSelectedPartyId(null);
      showToast(`Signed in as ${srvSession.name} (Co-owner)`);
      await triggerBackgroundSync();
      return;
    }

    // Local-first offline verification against stored co-owner hash
    const allCo = await localDb.coowners.toArray();
    const matched = allCo.find((c) => c.identifier.toLowerCase() === identifier.toLowerCase());
    let validCoPass = false;
    if (matched && matched.active && matched.localPasscodeHash) {
      if (matched.localPasscodeHash.startsWith('pbkdf2$')) {
        validCoPass = await verifyLocalPassword(password, matched.localPasscodeHash);
      } else {
        const legacyHash = await sha256Hex(`yj-local:${password}`);
        validCoPass = matched.localPasscodeHash === legacyHash;
        if (validCoPass) {
          const upgradedHash = await hashLocalPassword(password);
          await localDb.coowners.update(matched.id, { localPasscodeHash: upgradedHash });
        }
      }
    }
    if (!matched || !matched.active || !validCoPass) {
      throw new Error('Invalid email/phone, wrong password, or account is disabled.');
    }

    await persistOneDaySessionToken({
      userId: matched.id,
      name: matched.name,
      identifier: matched.identifier,
      role: 'co-owner',
      permissions: matched.permissions,
      authMode: 'coowner',
    });
    await reloadLocalData();
    setRoute('home');
    setSettingsSubView('menu');
    setSelectedPartyId(null);
    showToast(`Signed in as ${matched.name} (Co-owner)`);
  };

  const completeOneDayTokenUnlock = useCallback(
    async (rec: DeviceSessionRecord) => {
      // 1) Verify local DB token hash + 24-hour expiry strictly
      let localValid = false;
      let latestPermissions = rec.permissions;
      let latestName = rec.name;

      if (rec.role === 'owner') {
        const stored = await localDb.settings.get('primary-store');
        localValid = Boolean(
          stored &&
            (await verifyStoredSessionToken(
              rec.sessionToken,
              stored.activeSessionTokenHash,
              stored.activeSessionExpiresAt
            ))
        );
        if (stored?.ownerName) latestName = stored.ownerName;
      } else {
        const co = await localDb.coowners.get(rec.userId);
        if (co && co.active) {
          localValid = await verifyStoredSessionToken(
            rec.sessionToken,
            co.activeSessionTokenHash,
            co.activeSessionExpiresAt
          );
          latestPermissions = co.permissions;
          latestName = co.name;
        }
      }

      if (!localValid) {
        await clearStoredDeviceToken(rec);
        throw new Error('Your 1-day login token has expired. Please sign in with your password.');
      }

      // 2) Verify against server DB if reachable (also restores in-memory Bearer JWT for MongoDB sync)
      const srvUnlock = await unlockSessionOnServer({
        userId: rec.userId,
        role: rec.role,
        sessionToken: rec.sessionToken,
      });

      if (srvUnlock.status === 'expired') {
        await clearStoredDeviceToken(rec);
        throw new Error(srvUnlock.message);
      }

      const unlockedSession: ActiveSession =
        srvUnlock.status === 'ok'
          ? { ...srvUnlock.session, sessionExpiresAt: srvUnlock.sessionExpiresAt }
          : {
              userId: rec.userId,
              name: latestName,
              identifier: rec.identifier,
              role: rec.role,
              permissions: latestPermissions,
              authMode: rec.authMode,
              sessionExpiresAt: rec.expiresAt,
            };

      setSession(unlockedSession);
      setRoute('home');
      setSettingsSubView('menu');
      setSelectedPartyId(null);
      showToast(`Unlocked as ${unlockedSession.name}`);
      if (srvUnlock.status === 'ok' && srvUnlock.mongoConnected) {
        await triggerBackgroundSync();
      }
    },
    [clearStoredDeviceToken, setSession, showToast, triggerBackgroundSync]
  );

  const handleEnableFingerprint = async () => {
    try {
      const credId = await registerDeviceFingerprint({
        userId: session.userId,
        name: session.name,
        identifier: session.identifier,
      });

      if (session.role === 'owner') {
        await localDb.settings.update('primary-store', { biometricCredentialId: credId });
      } else {
        await localDb.coowners.update(session.userId, { biometricCredentialId: credId });
      }

      const currentRec = await localDb.device_sessions.get('current');
      if (currentRec) {
        const updatedRec: DeviceSessionRecord = { ...currentRec, biometricCredentialId: credId };
        await localDb.device_sessions.put(updatedRec);
        setSavedDeviceSession(updatedRec);
      }
      await reloadLocalData();
      showToast('Device fingerprint unlock enabled');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not register device fingerprint.');
    }
  };

  const handleUnlockWithFingerprint = async () => {
    const rec = savedDeviceSession || (await localDb.device_sessions.get('current'));
    if (!rec || !isSessionTokenValid(rec.expiresAt)) {
      await clearStoredDeviceToken(rec);
      throw new Error('Your 1-day login token has expired. Please sign in with your password.');
    }

    if (!rec.biometricCredentialId) {
      // First-time fingerprint enrollment on this device during active 1-day session
      const credId = await registerDeviceFingerprint({
        userId: rec.userId,
        name: rec.name,
        identifier: rec.identifier,
      });
      if (rec.role === 'owner') {
        await localDb.settings.update('primary-store', { biometricCredentialId: credId });
      } else {
        await localDb.coowners.update(rec.userId, { biometricCredentialId: credId });
      }
      const updatedRec: DeviceSessionRecord = { ...rec, biometricCredentialId: credId };
      await localDb.device_sessions.put(updatedRec);
      setSavedDeviceSession(updatedRec);
      await completeOneDayTokenUnlock(updatedRec);
      return;
    }

    const verified = await verifyDeviceFingerprint(rec.biometricCredentialId);
    if (!verified) {
      throw new Error('Fingerprint verification did not complete. Please try again.');
    }
    await completeOneDayTokenUnlock(rec);
  };

  const handleUnlockWithActivePass = async () => {
    const rec = savedDeviceSession || (await localDb.device_sessions.get('current'));
    if (!rec) {
      throw new Error('No active 1-day session found. Please sign in with your password.');
    }
    await completeOneDayTokenUnlock(rec);
  };

  const handleLockSession = () => {
    setAuthToken(null);
    setSession(null);
    setRoute('home');
    setSettingsSubView('menu');
    setSelectedPartyId(null);
    showToast('Register locked — unlock with fingerprint anytime within 24 hours');
  };

  const handleSignOut = async () => {
    const currentRec = savedDeviceSession || (await localDb.device_sessions.get('current'));
    await logoutServerSession();
    await clearStoredDeviceToken(currentRec);
    setSession(null);
    setRoute('home');
    setSettingsSubView('menu');
    setSelectedPartyId(null);
    await reloadLocalData();
    showToast('Signed out and cleared 1-day token');
  };

  // Sidebar navigation items (respecting per-module permissions)
  const navItems: Array<{
    key: ActiveRoute;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'home', label: 'Home', icon: Home },
    ...(canReadModule(session.permissions, 'cash') ? [{ key: 'cash' as const, label: 'Cash', icon: Banknote }] : []),
    ...(canReadModule(session.permissions, 'customers') ? [{ key: 'customers' as const, label: 'Customers', icon: Users }] : []),
    ...(canReadModule(session.permissions, 'workers') ? [{ key: 'workers' as const, label: 'Workers', icon: Hammer }] : []),
    ...(canReadModule(session.permissions, 'dealers') ? [{ key: 'dealers' as const, label: 'Dealers', icon: Building2 }] : []),
    ...(canReadModule(session.permissions, 'orders') ? [{ key: 'orders' as const, label: 'Orders', icon: ClipboardList }] : []),
    ...(canReadModule(session.permissions, 'repairs') ? [{ key: 'repairs' as const, label: 'Repairs', icon: Wrench }] : []),
    ...(canReadModule(session.permissions, 'stock') ? [{ key: 'stock' as const, label: 'Stock', icon: Package }] : []),
    { key: 'settings', label: 'Settings', icon: Settings },
  ];

  // Quiet sync indicator state (MVP Spec Section 4 & Flow D)
  const syncDotClass = syncing
    ? 'bg-[#D8A44F]'
    : isOnline && serverHealth.mongoConnected && pendingCount === 0
      ? 'bg-[#15803D]'
      : 'bg-[#857B6B]';

  const syncLabel = syncing
    ? 'Syncing'
    : !isOnline
      ? 'Saved on device'
      : serverHealth.mongoConnected
        ? pendingCount > 0
          ? `${pendingCount} not yet backed up`
          : 'Synced'
        : 'Saved on device';

  const localOwnerSetupComplete = Boolean(settings.ownerSetupComplete);

  if (!sessionState) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] dark:bg-[#0E0D0B] text-[#1C1915] dark:text-[#F5EFE2]">
        {showOpening && <OpeningVideo onComplete={() => setShowOpening(false)} />}
        {!showOpening &&
          (!ready || serverConnecting ? (
            <div className="min-h-screen flex items-center justify-center px-4 py-10">
              <div className="w-full max-w-sm rounded-3xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-8 shadow-sm flex flex-col items-center text-center space-y-5">
                <BrandMark compact={false} />
                <div className="relative flex items-center justify-center w-14 h-14">
                  <div className="absolute inset-0 rounded-full border-2 border-[#E8BC6E]/25" />
                  <div className="w-14 h-14 rounded-full border-2 border-transparent border-t-[#875B15] dark:border-t-[#E8BC6E] animate-spin" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[#875B15] dark:bg-[#E8BC6E] animate-pulse" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                    Preparing your app…
                  </h2>
                </div>
              </div>
            </div>
          ) : (
            <LoginScreen
              ownerName={settings.ownerName || ''}
              ownerEmail={settings.ownerEmail || ''}
              localOwnerSetupComplete={localOwnerSetupComplete}
              serverOwnerSetupComplete={serverHealth.ownerSetupComplete}
              serverHealth={serverHealth}
              savedDeviceSession={savedDeviceSession}
              biometricAvailable={biometricAvailable}
              onCompleteInitialOwnerSetup={handleCompleteInitialOwnerSetup}
              onOwnerPasswordLogin={handleOwnerPasswordLogin}
              onCoOwnerLogin={handleCoOwnerLogin}
              onUnlockWithFingerprint={handleUnlockWithFingerprint}
              onUnlockWithActivePass={handleUnlockWithActivePass}
              onRetryServerConnection={refreshServerConnection}
            />
          ))}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-[#1C1915] dark:bg-[#F2C57C] text-[#FAF8F4] dark:text-[#12100C] text-sm font-medium shadow-lg whitespace-nowrap max-w-[92vw] truncate"
          >
            {toast}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF8F4] dark:bg-[#0E0D0B] text-[#1C1915] dark:text-[#F5EFE2]">
      {showOpening && <OpeningVideo onComplete={() => setShowOpening(false)} />}

      <div className="flex min-h-screen">
        {/* Desktop Sidebar (248px, crisp 1px border, zero clutter) */}
        <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[#E6DFD1] dark:border-[#26221B] bg-white dark:bg-[#14120F]">
          <div className="px-5 py-5 border-b border-[#F0EAE0] dark:border-[#242019]">
            <button
              type="button"
              onClick={() => {
                setRoute('home');
                setSettingsSubView('menu');
                setSelectedPartyId(null);
              }}
              className="w-full text-left"
            >
              <BrandMark compact />
            </button>
          </div>

          <nav aria-label="Main navigation" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = route === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setRoute(item.key);
                    if (item.key === 'settings') setSettingsSubView('menu');
                    setSelectedPartyId(null);
                  }}
                  className={`w-full min-h-[44px] px-3.5 rounded-xl flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#FAF4E8] dark:bg-[#241F17] text-[#875B15] dark:text-[#F2C57C] font-semibold'
                      : 'text-[#595246] dark:text-[#B5AB99] hover:bg-[#FAF8F4] dark:hover:bg-[#1C1915] hover:text-[#1C1915] dark:hover:text-[#F5EFE2]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Quiet sync status footer */}
          <div className="px-5 py-4 border-t border-[#F0EAE0] dark:border-[#242019] space-y-1">
            <div className="flex items-center gap-2 text-xs text-[#6E6557] dark:text-[#A99E8C]">
              <span className={`w-2 h-2 rounded-full shrink-0 ${syncDotClass}`} aria-hidden="true" />
              <span className="truncate">{syncLabel}</span>
            </div>
            <div className="text-xs text-[#857B6B] truncate">
              {session.role === 'owner'
                ? session.name === 'Owner'
                  ? 'Store Owner'
                  : `${session.name} · Owner`
                : `${session.name} · Co-owner`}
            </div>
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
          {/* Compact Top App Bar (52px mobile, 64px desktop — clean 3-zone structure) */}
          <header className="sticky top-0 z-30 h-14 lg:h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 border-b border-[#E6DFD1] dark:border-[#26221B] bg-[#FAF8F4]/92 dark:bg-[#0E0D0B]/92 backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0">
              {route !== 'home' ? (
                <button
                  type="button"
                  onClick={() => {
                    if (selectedPartyId) {
                      setSelectedPartyId(null);
                    } else if (route === 'settings' && settingsSubView !== 'menu') {
                      setSettingsSubView('menu');
                    } else {
                      setRoute('home');
                    }
                  }}
                  aria-label="Go back"
                  className="lg:hidden min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-xl text-[#595246] dark:text-[#C5BBA8]"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              ) : (
                <div className="lg:hidden">
                  <BrandMark compact />
                </div>
              )}

              <h1
                className={`font-semibold text-lg lg:text-xl text-[#1C1915] dark:text-[#F5EFE2] truncate ${
                  route === 'home' ? 'hidden lg:block' : 'block'
                }`}
              >
                {ROUTE_TITLES[route]}
              </h1>
            </div>

            {/* Quiet Sync State + Settings trigger on mobile */}
            <div className="flex items-center gap-3 shrink-0">
              <div className="flex items-center gap-1.5 text-xs text-[#6E6557] dark:text-[#A99E8C] whitespace-nowrap">
                <span className={`w-2 h-2 rounded-full ${syncDotClass}`} aria-hidden="true" />
                <span className="hidden sm:inline">{syncLabel}</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setRoute('settings');
                  setSettingsSubView('menu');
                  setSelectedPartyId(null);
                }}
                aria-label="Open Settings"
                className="lg:hidden min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#595246] dark:text-[#C5BBA8]"
              >
                <Settings className="w-5 h-5" />
              </button>
            </div>
          </header>

          {/* Main Scrollable Viewport */}
          <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-24 lg:pb-12">
            {!ready ? (
              <div className="py-20 text-center text-sm text-[#6E6557] dark:text-[#A99E8C]">
                Loading local register...
              </div>
            ) : route === 'home' ? (
              <HomeView
                metrics={homeMetrics}
                settings={settings}
                permissions={session.permissions}
                onOpenModule={openModule}
                onOpenSettings={() => {
                  setRoute('settings');
                  setSettingsSubView(session.role === 'owner' ? 'rates' : 'menu');
                }}
              />
            ) : route === 'cash' ? (
              <CashView
                entries={entries}
                parties={parties}
                orders={orders}
                repairs={repairs}
                canWrite={canWriteModule(session.permissions, 'cash')}
                onCreateCashEntry={handleCreateCashEntry}
                onVoidEntry={handleVoidEntry}
                onOpenParty={openPartyPage}
              />
            ) : route === 'customers' || route === 'workers' || route === 'dealers' ? (
              <PartiesView
                mode={route}
                parties={parties}
                entries={entries}
                orders={orders}
                repairs={repairs}
                balancesByPartyId={balancesByPartyId}
                settings={settings}
                canWrite={canWriteModule(session.permissions, route)}
                selectedPartyId={selectedPartyId}
                onSelectParty={setSelectedPartyId}
                onSaveParty={handleSaveParty}
                onAddLedgerEntry={handleAddLedgerEntry}
                onSettleMetalInCash={handleSettleMetalInCash}
                onVoidEntry={handleVoidEntry}
              />
            ) : route === 'orders' ? (
              <OrdersView
                orders={orders}
                entries={entries}
                parties={parties}
                settings={settings}
                canWrite={canWriteModule(session.permissions, 'orders')}
                onCreateOrder={handleCreateOrder}
                onUpdateOrderStatus={handleUpdateOrderStatus}
                onUpdateOrderPhoto={handleUpdateOrderPhoto}
                onOpenParty={openPartyPage}
              />
            ) : route === 'repairs' ? (
              <RepairsView
                repairs={repairs}
                entries={entries}
                parties={parties}
                settings={settings}
                canWrite={canWriteModule(session.permissions, 'repairs')}
                isOwner={session.role === 'owner'}
                onCreateRepair={handleCreateRepair}
                onUpdateRepairStatus={handleUpdateRepairStatus}
                onUpdateRepairCharge={handleUpdateRepairCharge}
                onCollectRepairCharge={handleCollectRepairCharge}
                onOpenParty={openPartyPage}
              />
            ) : route === 'stock' ? (
              <StockView
                items={stock}
                settings={settings}
                canWrite={canWriteModule(session.permissions, 'stock')}
                onSaveStockItem={handleSaveStockItem}
                onUpdateStockStatus={handleUpdateStockStatus}
              />
            ) : (
              <SettingsView
                activeSubView={settingsSubView}
                onSelectSubView={setSettingsSubView}
                settings={settings}
                session={session}
                coowners={coowners}
                auditLog={auditLog}
                entries={entries}
                monthlySubsidies={monthlySubsidies}
                parties={parties}
                orders={orders}
                repairs={repairs}
                serverHealth={serverHealth}
                pendingCount={pendingCount}
                syncing={syncing}
                theme={theme}
                onSetTheme={setTheme}
                onSaveRatesAndPurities={handleSaveRatesAndPurities}
                onAddCoOwner={handleAddCoOwner}
                onUpdateCoOwner={handleUpdateCoOwner}
                onChangeOwnerPassword={handleChangeOwnerPassword}
                biometricAvailable={biometricAvailable}
                biometricEnabled={Boolean(
                  session.role === 'owner'
                    ? settings.biometricCredentialId || savedDeviceSession?.biometricCredentialId
                    : coowners.find((c) => c.id === session.userId)?.biometricCredentialId ||
                        savedDeviceSession?.biometricCredentialId
                )}
                sessionExpiresAt={session.sessionExpiresAt || savedDeviceSession?.expiresAt}
                onEnableFingerprint={handleEnableFingerprint}
                onLockSession={handleLockSession}
                onSignOut={handleSignOut}
                onVoidEntry={handleVoidEntry}
                onSyncNow={triggerBackgroundSync}
                onReplayOpeningVideo={() => setShowOpening(true)}
              />
            )}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Navigation Bar (56px height, thumb zone, <= 15% aggregate sticky cap) */}
      <nav
        aria-label="Mobile quick navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-[#E6DFD1] dark:border-[#26221B] bg-white/95 dark:bg-[#14120F]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-4 h-14">
          {(
            [
              { key: 'home' as const, label: 'Home', icon: Home, enabled: true },
              { key: 'cash' as const, label: 'Cash', icon: Banknote, enabled: canReadModule(session.permissions, 'cash') },
              { key: 'orders' as const, label: 'Orders', icon: ClipboardList, enabled: canReadModule(session.permissions, 'orders') },
              { key: 'settings' as const, label: 'Settings', icon: Settings, enabled: true },
            ]
          ).map((tab) => {
            const Icon = tab.icon;
            const active = route === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                disabled={!tab.enabled}
                onClick={() => {
                  setRoute(tab.key);
                  if (tab.key === 'settings') setSettingsSubView('menu');
                  setSelectedPartyId(null);
                }}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors disabled:opacity-35 ${
                  active
                    ? 'text-[#875B15] dark:text-[#F2C57C]'
                    : 'text-[#6E6557] dark:text-[#A99E8C]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Subtle Confirmation Toast (MVP Spec Section 8) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-18 lg:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-[#1C1915] dark:bg-[#F2C57C] text-[#FAF8F4] dark:text-[#12100C] text-sm font-medium shadow-lg whitespace-nowrap max-w-[92vw] truncate"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
