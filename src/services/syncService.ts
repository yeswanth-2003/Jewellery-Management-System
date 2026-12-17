import {
  clearQueuedPurgedSubsidyIds,
  getQueuedPurgedSubsidyIds,
  localDb,
} from '../db/localDb';
import type { ActiveSession, CoOwnerAccount, ModulePermissions, PurityGrade } from '../types';

export interface ServerHealth {
  ok: boolean;
  ownerSetupComplete: boolean;
  mongoConfigured: boolean;
  mongoConnected: boolean;
  dbName: string;
  message: string;
}

export interface SyncReport {
  pushedCount: number;
  pulledCount: number;
  conflicts: string[];
  serverTime?: string;
}

// Keep JWT Bearer token strictly in JS memory (never localStorage or sessionStorage)
let inMemoryToken: string | null = null;
let lastSyncCursor: string = '';

const EMBEDDED_SERVER_URL = 'http://127.0.0.1:38742';
const SYNC_PUSH_BATCH_SIZE = 50;
const SYNC_PUSH_MAX_BYTES = 1_500_000;
let embeddedReady = false;
let embeddedInitPromise: Promise<string> | null = null;

export function isNativeCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(cap?.isNativePlatform?.()) || window.location.protocol === 'capacitor:';
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

/** Wait for the embedded Node.js Express server inside the APK to start listening. */
export async function initEmbeddedBackend(): Promise<string> {
  if (!isNativeCapacitor()) return '';
  if (embeddedReady) return EMBEDDED_SERVER_URL;
  if (embeddedInitPromise) return embeddedInitPromise;

  embeddedInitPromise = (async () => {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      try {
        const res = await fetchWithTimeout(`${EMBEDDED_SERVER_URL}/api/health`, 8000);
        if (res.ok) {
          embeddedReady = true;
          return EMBEDDED_SERVER_URL;
        }
      } catch {
        // Server still starting
      }
      await new Promise((r) => window.setTimeout(r, 250));
    }
    return EMBEDDED_SERVER_URL;
  })().finally(() => {
    embeddedInitPromise = null;
  });

  return embeddedInitPromise;
}

/** Server address fixed at build time (.env: VITE_API_BASE_URL) or embedded loopback on phone. */
export function getServerBaseUrl(): string {
  if (isNativeCapacitor()) {
    return EMBEDDED_SERVER_URL;
  }
  const url = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '';
  return url.trim().replace(/\/+$/, '').replace(/\/api$/i, '');
}

function apiUrl(path: string): string {
  const base = getServerBaseUrl();
  return base ? `${base}${path}` : path;
}

export function setAuthToken(token: string | null): void {
  inMemoryToken = token;
}

export function hasAuthToken(): boolean {
  return Boolean(inMemoryToken);
}

export async function fetchServerHealth(): Promise<ServerHealth> {
  if (isNativeCapacitor()) {
    await initEmbeddedBackend();
  }
  try {
    const res = await fetch(apiUrl('/api/health'));
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('application/json')) {
      throw new Error('Health endpoint unavailable');
    }
    const data = (await res.json()) as Partial<ServerHealth>;
    return {
      ok: Boolean(data.ok),
      ownerSetupComplete: Boolean(data.ownerSetupComplete),
      mongoConfigured: Boolean(data.mongoConfigured),
      mongoConnected: Boolean(data.mongoConnected),
      dbName: data.dbName || 'yeswanth_jewellery',
      message: data.message || 'Local-first mode active',
    };
  } catch {
    return {
      ok: false,
      ownerSetupComplete: false,
      mongoConfigured: false,
      mongoConnected: false,
      dbName: 'yeswanth_jewellery',
      message: 'Server unreachable — check internet connection',
    };
  }
}

export async function setupOwnerOnServer(payload: {
  name: string;
  email: string;
  password: string;
}): Promise<{
  session: ActiveSession;
  sessionToken?: string;
  sessionExpiresAt?: string;
  mongoConnected: boolean;
}> {
  let res: Response;
  try {
    res = await fetch(apiUrl('/api/auth/owner-setup'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      'Cannot reach the backend server. Check your Server URL and internet connection before signing up.'
    );
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Server did not return a valid API response. Verify your Server URL points to the Yeswanth Jewellery backend.'
    );
  }

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    token?: string;
    sessionToken?: string;
    sessionExpiresAt?: string;
    session?: ActiveSession;
    mongoConnected?: boolean;
  };

  if (res.status === 409) {
    throw new Error(data.error || 'Store owner account has already been set up. Please sign in.');
  }
  if (!res.ok || !data.token || !data.session) {
    throw new Error(data.error || 'Could not save owner account on server.');
  }
  if (!data.mongoConnected) {
    throw new Error(
      'Server responded, but MongoDB is not connected. Verify MONGODB_URI on the backend server.'
    );
  }

  inMemoryToken = data.token;
  return {
    session: data.session,
    sessionToken: data.sessionToken,
    sessionExpiresAt: data.sessionExpiresAt,
    mongoConnected: true,
  };
}

export async function loginOwnerOnServer(
  email: string,
  password: string
): Promise<
  | {
      status: 'ok';
      session: ActiveSession;
      sessionToken?: string;
      sessionExpiresAt?: string;
      mongoConnected: boolean;
    }
  | { status: 'setup_required' }
  | { status: 'offline' }
> {
  try {
    const res = await fetch(apiUrl('/api/auth/owner-login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { status: 'offline' };
    }
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      token?: string;
      sessionToken?: string;
      sessionExpiresAt?: string;
      session?: ActiveSession;
      mongoConnected?: boolean;
    };
    if (res.status === 404 && data.code === 'SETUP_REQUIRED') {
      return { status: 'setup_required' };
    }
    if (res.status >= 500) return { status: 'offline' };
    if (!res.ok || !data.token || !data.session) {
      if (!data.error) return { status: 'offline' };
      throw new Error(data.error || 'Invalid owner email or password.');
    }
    inMemoryToken = data.token;
    return {
      status: 'ok',
      session: data.session,
      sessionToken: data.sessionToken,
      sessionExpiresAt: data.sessionExpiresAt,
      mongoConnected: Boolean(data.mongoConnected),
    };
  } catch (err) {
    if (err instanceof TypeError) {
      return { status: 'offline' };
    }
    throw err;
  }
}

export async function unlockSessionOnServer(payload: {
  userId: string;
  role: 'owner' | 'co-owner';
  sessionToken: string;
}): Promise<
  | { status: 'ok'; session: ActiveSession; sessionExpiresAt: string; mongoConnected: boolean }
  | { status: 'expired'; message: string }
  | { status: 'local_only' }
> {
  try {
    const res = await fetch(apiUrl('/api/auth/session-unlock'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      code?: string;
      token?: string;
      session?: ActiveSession;
      sessionExpiresAt?: string;
      mongoConnected?: boolean;
    };
    if (res.status === 404 && data.code === 'LOCAL_ONLY') {
      return { status: 'local_only' };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        status: 'expired',
        message: data.error || 'Your 1-day login token has expired. Please sign in with your password.',
      };
    }
    if (!res.ok || !data.token || !data.session || !data.sessionExpiresAt) {
      return { status: 'local_only' };
    }
    inMemoryToken = data.token;
    return {
      status: 'ok',
      session: data.session,
      sessionExpiresAt: data.sessionExpiresAt,
      mongoConnected: Boolean(data.mongoConnected),
    };
  } catch {
    return { status: 'local_only' };
  }
}

export async function changeOwnerPasswordOnServer(payload: {
  currentPassword: string;
  newPassword: string;
  email?: string;
}): Promise<boolean> {
  if (!inMemoryToken) return false;
  const res = await fetch(apiUrl('/api/auth/owner-change-password'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${inMemoryToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Could not update owner password.');
  }
  return true;
}

export async function logoutServerSession(): Promise<void> {
  if (inMemoryToken) {
    try {
      await fetch(apiUrl('/api/auth/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${inMemoryToken}` },
      });
    } catch {
      // Ignore offline logout error
    }
  }
  inMemoryToken = null;
}

export async function loginCoOwnerServer(
  identifier: string,
  password: string
): Promise<{ session: ActiveSession; sessionToken?: string; sessionExpiresAt?: string }> {
  const res = await fetch(apiUrl('/api/auth/coowner-login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Invalid co-owner credentials');
  }
  const data = (await res.json()) as {
    token: string;
    session: ActiveSession;
    sessionToken?: string;
    sessionExpiresAt?: string;
  };
  inMemoryToken = data.token;
  return {
    session: data.session,
    sessionToken: data.sessionToken,
    sessionExpiresAt: data.sessionExpiresAt,
  };
}

export async function createCoOwnerOnServer(payload: {
  id: string;
  name: string;
  identifier: string;
  password: string;
  permissions: ModulePermissions;
}): Promise<boolean> {
  if (!inMemoryToken) return false;
  const res = await fetch(apiUrl('/api/coowners'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${inMemoryToken}`,
    },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

export async function updateCoOwnerOnServer(
  id: string,
  payload: Partial<Pick<CoOwnerAccount, 'name' | 'active' | 'permissions'>> & {
    newPassword?: string;
  }
): Promise<boolean> {
  if (!inMemoryToken) return false;
  const res = await fetch(apiUrl(`/api/coowners/${encodeURIComponent(id)}`), {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${inMemoryToken}`,
    },
    body: JSON.stringify(payload),
  });
  return res.ok;
}

export async function countPendingLocalChanges(): Promise<number> {
  const [s, p, l, o, r, k, m] = await Promise.all([
    localDb.settings.where('syncStatus').equals('pending').count(),
    localDb.parties.where('syncStatus').equals('pending').count(),
    localDb.ledger_entries.where('syncStatus').equals('pending').count(),
    localDb.orders.where('syncStatus').equals('pending').count(),
    localDb.repairs.where('syncStatus').equals('pending').count(),
    localDb.stock_items.where('syncStatus').equals('pending').count(),
    localDb.monthly_subsidies.where('syncStatus').equals('pending').count(),
  ]);
  return s + p + l + o + r + k + m;
}

/**
 * Push all pending local IndexedDB mutations to MongoDB via Express API,
 * then pull any new/updated records since lastSyncCursor and merge locally.
 */
export async function syncWithMongoDB(): Promise<SyncReport | null> {
  if (!inMemoryToken) return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  const [
    pendingSettings,
    pendingParties,
    pendingLedger,
    pendingOrders,
    pendingRepairs,
    pendingStock,
    pendingAudit,
    pendingMonthlySubsidies,
  ] = await Promise.all([
    localDb.settings.where('syncStatus').equals('pending').toArray(),
    localDb.parties.where('syncStatus').equals('pending').toArray(),
    localDb.ledger_entries.where('syncStatus').equals('pending').toArray(),
    localDb.orders.where('syncStatus').equals('pending').toArray(),
    localDb.repairs.where('syncStatus').equals('pending').toArray(),
    localDb.stock_items.where('syncStatus').equals('pending').toArray(),
    localDb.audit_log.where('syncStatus').equals('pending').toArray(),
    localDb.monthly_subsidies.where('syncStatus').equals('pending').toArray(),
  ]);

  const changes: Array<{ collection: string; doc: unknown }> = [
    ...pendingSettings.map((doc) => ({ collection: 'stores', doc })),
    ...pendingParties.map((doc) => ({ collection: 'parties', doc })),
    ...pendingLedger.map((doc) => ({ collection: 'ledger_entries', doc })),
    ...pendingOrders.map((doc) => ({ collection: 'orders', doc })),
    ...pendingRepairs.map((doc) => ({ collection: 'repairs', doc })),
    ...pendingStock.map((doc) => ({ collection: 'stock_items', doc })),
    ...pendingAudit.map((doc) => ({ collection: 'audit_log', doc })),
    ...pendingMonthlySubsidies.map((doc) => ({ collection: 'monthly_subsidies', doc })),
  ];

  let pushedCount = 0;
  const conflicts: string[] = [];

  if (changes.length > 0) {
    const batches: Array<Array<{ collection: string; doc: unknown }>> = [];
    let currentBatch: Array<{ collection: string; doc: unknown }> = [];
    let currentBytes = 0;

    for (const item of changes) {
      const itemBytes = JSON.stringify(item).length;
      if (
        currentBatch.length > 0 &&
        (currentBatch.length >= SYNC_PUSH_BATCH_SIZE || currentBytes + itemBytes > SYNC_PUSH_MAX_BYTES)
      ) {
        batches.push(currentBatch);
        currentBatch = [];
        currentBytes = 0;
      }
      currentBatch.push(item);
      currentBytes += itemBytes;
    }
    if (currentBatch.length > 0) {
      batches.push(currentBatch);
    }

    for (const batch of batches) {
      const pushRes = await fetch(apiUrl('/api/sync/push'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${inMemoryToken}`,
        },
        body: JSON.stringify({ changes: batch }),
      });

      if (!pushRes.ok) {
        break;
      }

      const result = (await pushRes.json()) as {
        accepted: Array<{ collection: string; id: string; serverUpdatedAt: string; conflictNotice?: string }>;
      };
      for (const acc of result.accepted) {
        pushedCount++;
        if (acc.conflictNotice) conflicts.push(acc.conflictNotice);
        if (acc.collection === 'stores') {
          await localDb.settings.update(acc.id, { syncStatus: 'synced', updatedAt: acc.serverUpdatedAt });
        } else if (acc.collection === 'parties') {
          await localDb.parties.update(acc.id, { syncStatus: 'synced', updatedAt: acc.serverUpdatedAt });
        } else if (acc.collection === 'ledger_entries') {
          await localDb.ledger_entries.update(acc.id, { syncStatus: 'synced', updatedAt: acc.serverUpdatedAt });
        } else if (acc.collection === 'orders') {
          await localDb.orders.update(acc.id, { syncStatus: 'synced', updatedAt: acc.serverUpdatedAt });
        } else if (acc.collection === 'repairs') {
          await localDb.repairs.update(acc.id, { syncStatus: 'synced', updatedAt: acc.serverUpdatedAt });
        } else if (acc.collection === 'stock_items') {
          await localDb.stock_items.update(acc.id, { syncStatus: 'synced', updatedAt: acc.serverUpdatedAt });
        } else if (acc.collection === 'audit_log') {
          await localDb.audit_log.update(acc.id, { syncStatus: 'synced' });
        } else if (acc.collection === 'monthly_subsidies') {
          await localDb.monthly_subsidies.update(acc.id, { syncStatus: 'synced', updatedAt: acc.serverUpdatedAt });
        }
      }
    }
  }

  // Purge compacted past-month subsidy customer rows from MongoDB to keep remote storage lean
  const queuedPurgeIds = getQueuedPurgedSubsidyIds();
  if (queuedPurgeIds.length > 0) {
    try {
      const purgeRes = await fetch(apiUrl('/api/sync/purge-subsidies'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${inMemoryToken}`,
        },
        body: JSON.stringify({ ids: queuedPurgeIds }),
      });
      if (purgeRes.ok) {
        clearQueuedPurgedSubsidyIds(queuedPurgeIds);
      }
    } catch {
      // Retry next sync
    }
  }

  // Pull remote changes
  const pullUrl = lastSyncCursor
    ? apiUrl(`/api/sync/pull?since=${encodeURIComponent(lastSyncCursor)}`)
    : apiUrl('/api/sync/pull');
  const pullRes = await fetch(pullUrl, {
    headers: { Authorization: `Bearer ${inMemoryToken}` },
  });

  let pulledCount = 0;
  let serverTime: string | undefined;

  if (pullRes.ok) {
    const data = await pullRes.json();
    serverTime = data.serverTime;
    if (serverTime) lastSyncCursor = serverTime;

    const putSyncedPreservingPending = async <T extends { id: string; syncStatus?: string }>(
      table: {
        bulkGet: (keys: string[]) => Promise<Array<T | undefined>>;
        bulkPut: (items: T[]) => Promise<unknown>;
      },
      docs: Array<Record<string, unknown>>
    ): Promise<number> => {
      if (docs.length === 0) return 0;
      const ids = docs.map((d) => String(d.id));
      const existing = await table.bulkGet(ids);
      const toWrite: T[] = [];
      for (let i = 0; i < docs.length; i++) {
        if (existing[i]?.syncStatus === 'pending') {
          continue;
        }
        toWrite.push({ ...docs[i], syncStatus: 'synced' } as unknown as T);
      }
      if (toWrite.length > 0) {
        await table.bulkPut(toWrite);
      }
      return toWrite.length;
    };

    await localDb.transaction(
      'rw',
      [
        localDb.settings,
        localDb.parties,
        localDb.ledger_entries,
        localDb.orders,
        localDb.repairs,
        localDb.stock_items,
        localDb.audit_log,
        localDb.monthly_subsidies,
      ],
      async () => {
        if (data.store && typeof data.store === 'object') {
          const remoteStore = data.store as Record<string, unknown>;
          const currentLocal = await localDb.settings.get('primary-store');
          if (currentLocal) {
            if (currentLocal.syncStatus === 'pending') {
              await localDb.settings.put({
                ...currentLocal,
                ownerName:
                  currentLocal.ownerName ||
                  (typeof remoteStore.ownerName === 'string' ? remoteStore.ownerName : ''),
                ownerEmail:
                  currentLocal.ownerEmail ||
                  (typeof remoteStore.ownerEmail === 'string' ? remoteStore.ownerEmail : ''),
                ownerSetupComplete: Boolean(currentLocal.ownerSetupComplete || remoteStore.ownerSetupComplete),
              });
            } else {
              await localDb.settings.put({
                ...currentLocal,
                name: typeof remoteStore.name === 'string' && remoteStore.name ? remoteStore.name : currentLocal.name,
                ownerName:
                  typeof remoteStore.ownerName === 'string' && remoteStore.ownerName
                    ? remoteStore.ownerName
                    : currentLocal.ownerName,
                ownerEmail:
                  typeof remoteStore.ownerEmail === 'string' && remoteStore.ownerEmail
                    ? remoteStore.ownerEmail
                    : currentLocal.ownerEmail,
                ownerSetupComplete: Boolean(remoteStore.ownerSetupComplete || currentLocal.ownerSetupComplete),
                goldRatePer10g:
                  typeof remoteStore.goldRatePer10g === 'number'
                    ? remoteStore.goldRatePer10g
                    : currentLocal.goldRatePer10g,
                gold22kMultiplierPercent:
                  typeof remoteStore.gold22kMultiplierPercent === 'number'
                    ? remoteStore.gold22kMultiplierPercent
                    : currentLocal.gold22kMultiplierPercent,
                silverRatePerKg:
                  typeof remoteStore.silverRatePerKg === 'number'
                    ? remoteStore.silverRatePerKg
                    : currentLocal.silverRatePerKg,
                goldPurities: Array.isArray(remoteStore.goldPurities)
                  ? (remoteStore.goldPurities as PurityGrade[])
                  : currentLocal.goldPurities,
                silverPurities: Array.isArray(remoteStore.silverPurities)
                  ? (remoteStore.silverPurities as PurityGrade[])
                  : currentLocal.silverPurities,
                updatedAt:
                  typeof remoteStore.updatedAt === 'string' ? remoteStore.updatedAt : currentLocal.updatedAt,
                version:
                  typeof remoteStore.version === 'number'
                    ? Math.max(remoteStore.version, currentLocal.version)
                    : currentLocal.version,
                syncStatus: 'synced',
              });
            }
          }
        }
        if (Array.isArray(data.parties) && data.parties.length) {
          pulledCount += await putSyncedPreservingPending(localDb.parties, data.parties);
        }
        if (Array.isArray(data.ledger_entries) && data.ledger_entries.length) {
          pulledCount += await putSyncedPreservingPending(localDb.ledger_entries, data.ledger_entries);
        }
        if (Array.isArray(data.orders) && data.orders.length) {
          pulledCount += await putSyncedPreservingPending(localDb.orders, data.orders);
        }
        if (Array.isArray(data.repairs) && data.repairs.length) {
          pulledCount += await putSyncedPreservingPending(localDb.repairs, data.repairs);
        }
        if (Array.isArray(data.stock_items) && data.stock_items.length) {
          pulledCount += await putSyncedPreservingPending(localDb.stock_items, data.stock_items);
        }
        if (Array.isArray(data.audit_log) && data.audit_log.length) {
          pulledCount += await putSyncedPreservingPending(localDb.audit_log, data.audit_log);
        }
        if (Array.isArray(data.monthly_subsidies) && data.monthly_subsidies.length) {
          pulledCount += await putSyncedPreservingPending(localDb.monthly_subsidies, data.monthly_subsidies);
        }
      }
    );
  }

  return { pushedCount, pulledCount, conflicts, serverTime };
}
