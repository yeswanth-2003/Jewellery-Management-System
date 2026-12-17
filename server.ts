import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import crypto from 'node:crypto';
import dns from 'node:dns';
import path from 'node:path';
import { MongoClient, type Db } from 'mongodb';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

type ModuleKey = 'cash' | 'customers' | 'workers' | 'dealers' | 'orders' | 'repairs' | 'stock';
type PermissionLevel = 'none' | 'read' | 'write';
type ModulePermissions = Record<ModuleKey, PermissionLevel>;

interface JwtPayload {
  sub: string;
  storeId: string;
  role: 'owner' | 'co-owner';
  name: string;
  identifier: string;
}

interface AuthedRequest extends Request {
  user?: JwtPayload & { permissions: ModulePermissions };
}

function getEnvConfig() {
  return {
    port: Number(process.env.PORT || 3000),
    host: (process.env.HOST || (process.env.PHONE_SERVER === '1' ? '127.0.0.1' : '0.0.0.0')).trim(),
    isProd: process.env.NODE_ENV === 'production',
    isPhoneServer: process.env.PHONE_SERVER === '1',
    mongoUri: (process.env.MONGODB_URI || '').trim(),
    mongoDbName: (process.env.MONGODB_DB_NAME || 'yeswanth_jewellery').trim() || 'yeswanth_jewellery',
    configuredOwnerEmail: (process.env.OWNER_EMAIL || '').trim().toLowerCase(),
    configuredOwnerPassword: (process.env.OWNER_PASSWORD || '').trim(),
  };
}

let cachedJwtSecret = '';
function getJwtSecret(): string {
  const fromEnv = (process.env.JWT_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  if (!cachedJwtSecret) {
    cachedJwtSecret = crypto.randomBytes(32).toString('hex');
  }
  return cachedJwtSecret;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 1 day (24 hours)

// In-memory claimed owner fallback when running locally without MONGODB_URI
let claimedOwnerMemory: { name: string; email: string; passwordHash: string } | null = null;

interface InMemorySessionRecord {
  userId: string;
  role: 'owner' | 'co-owner';
  name: string;
  identifier: string;
  permissions: ModulePermissions;
  authMode: 'local' | 'coowner';
  tokenHash: string;
  expiresAt: string;
}

// In-memory 1-day session token store when running locally without MONGODB_URI
const inMemorySessions = new Map<string, InMemorySessionRecord>();

function hashTokenSha256(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function issueDbSessionToken(
  db: Db | null,
  info: {
    storeId: string;
    userId: string;
    role: 'owner' | 'co-owner';
    name: string;
    identifier: string;
    permissions: ModulePermissions;
    authMode: 'local' | 'coowner';
  }
): Promise<{ sessionToken: string; sessionExpiresAt: string }> {
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashTokenSha256(sessionToken);
  const sessionExpiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

  if (db) {
    if (info.role === 'owner') {
      await db.collection('stores').updateOne(
        { id: info.storeId },
        {
          $set: {
            storeId: info.storeId,
            activeSessionTokenHash: tokenHash,
            activeSessionExpiresAt: sessionExpiresAt,
          },
        },
        { upsert: true }
      );
    } else {
      await db.collection('users').updateOne(
        { id: info.userId, storeId: info.storeId, role: 'co-owner' },
        {
          $set: {
            activeSessionTokenHash: tokenHash,
            activeSessionExpiresAt: sessionExpiresAt,
          },
        }
      );
    }
  } else {
    inMemorySessions.set(`${info.role}:${info.userId}`, {
      userId: info.userId,
      role: info.role,
      name: info.name,
      identifier: info.identifier,
      permissions: info.permissions,
      authMode: info.authMode,
      tokenHash,
      expiresAt: sessionExpiresAt,
    });
  }

  return { sessionToken, sessionExpiresAt };
}

async function revokeDbSessionToken(
  db: Db | null,
  storeId: string,
  role: 'owner' | 'co-owner',
  userId: string
): Promise<void> {
  if (db) {
    if (role === 'owner') {
      await db.collection('stores').updateOne(
        { id: storeId },
        { $unset: { activeSessionTokenHash: '', activeSessionExpiresAt: '' } }
      );
    } else {
      await db.collection('users').updateOne(
        { id: userId, storeId, role: 'co-owner' },
        { $unset: { activeSessionTokenHash: '', activeSessionExpiresAt: '' } }
      );
    }
  } else {
    inMemorySessions.delete(`${role}:${userId}`);
  }
}

const OWNER_PERMS: ModulePermissions = {
  cash: 'write',
  customers: 'write',
  workers: 'write',
  dealers: 'write',
  orders: 'write',
  repairs: 'write',
  stock: 'write',
};

const VALID_MODULES: ModuleKey[] = [
  'cash',
  'customers',
  'workers',
  'dealers',
  'orders',
  'repairs',
  'stock',
];

let mongoClient: MongoClient | null = null;
let mongoDb: Db | null = null;
let mongoError: string | null = null;
let resolvedPhoneMongoUri: string | null = null;

async function queryDohJson(name: string, type: 'SRV' | 'TXT'): Promise<{ Status?: number; Answer?: Array<{ data?: string }> }> {
  const encoded = encodeURIComponent(name);
  const endpoints = [
    `https://dns.google/resolve?name=${encoded}&type=${type}`,
    `https://cloudflare-dns.com/dns-query?name=${encoded}&type=${type}`,
  ];
  let lastErr: unknown = null;
  for (const url of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/dns-json' },
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`DoH HTTP ${res.status}`);
      const json = (await res.json()) as { Status?: number; Answer?: Array<{ data?: string }> };
      if (json.Status === 0 && (Array.isArray(json.Answer) || type === 'TXT')) {
        return json;
      }
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
  }
  if (lastErr) throw lastErr;
  return {};
}

/**
 * Resolves mongodb+srv:// URIs via DNS-over-HTTPS when running on Android,
 * where /etc/resolv.conf is absent and c-ares SRV lookups can fail.
 */
async function resolveMongoUriForRuntime(rawUri: string, isPhone: boolean): Promise<string> {
  if (!isPhone || !rawUri.startsWith('mongodb+srv://')) {
    return rawUri;
  }
  try {
    dns.setServers(['8.8.8.8', '1.1.1.1']);
  } catch {
    // Ignore if dns.setServers is restricted
  }
  try {
    const rest = rawUri.slice('mongodb+srv://'.length);
    const qIdx = rest.indexOf('?');
    const beforeQuery = qIdx >= 0 ? rest.slice(0, qIdx) : rest;
    const existingQuery = qIdx >= 0 ? rest.slice(qIdx + 1) : '';
    const slashIdx = beforeQuery.indexOf('/');
    const authority = slashIdx >= 0 ? beforeQuery.slice(0, slashIdx) : beforeQuery;
    const pathPart = slashIdx >= 0 && beforeQuery.slice(slashIdx) ? beforeQuery.slice(slashIdx) : '/';
    const atIdx = authority.lastIndexOf('@');
    const userInfo = atIdx >= 0 ? authority.slice(0, atIdx + 1) : '';
    const srvHost = atIdx >= 0 ? authority.slice(atIdx + 1) : authority;
    if (!srvHost) return rawUri;

    const srvJson = await queryDohJson(`_mongodb._tcp.${srvHost}`, 'SRV');
    const hosts: string[] = [];
    for (const ans of srvJson.Answer || []) {
      const parts = String(ans.data || '').trim().split(/\s+/);
      if (parts.length >= 4) {
        const port = parts[2].trim();
        const target = parts[3].trim().replace(/\.$/, '');
        if (target && port) hosts.push(`${target}:${port}`);
      }
    }
    if (hosts.length === 0) return rawUri;

    const params = new URLSearchParams();
    params.set('tls', 'true');
    try {
      const txtJson = await queryDohJson(srvHost, 'TXT');
      const txtStr = (txtJson.Answer || [])
        .map((a) => String(a.data || '').trim().replace(/^"|"$/g, ''))
        .filter(Boolean)
        .join('&');
      if (txtStr) {
        for (const [k, v] of new URLSearchParams(txtStr).entries()) {
          params.set(k, v);
        }
      }
    } catch {
      // Optional TXT record
    }
    if (existingQuery) {
      for (const [k, v] of new URLSearchParams(existingQuery).entries()) {
        params.set(k, v);
      }
    }
    const qs = params.toString();
    return `mongodb://${userInfo}${hosts.join(',')}${pathPart}${qs ? `?${qs}` : ''}`;
  } catch {
    return rawUri;
  }
}

async function getDb(): Promise<Db | null> {
  const { mongoUri, mongoDbName, isPhoneServer } = getEnvConfig();
  if (!mongoUri) return null;
  if (mongoDb) return mongoDb;
  try {
    if (!resolvedPhoneMongoUri) {
      resolvedPhoneMongoUri = await resolveMongoUriForRuntime(mongoUri, isPhoneServer);
    }
    mongoClient = new MongoClient(resolvedPhoneMongoUri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 6000,
    });
    await mongoClient.connect();
    mongoDb = mongoClient.db(mongoDbName);
    mongoError = null;
    // Ensure indexes for fast delta sync and lookup
    await Promise.all([
      mongoDb.collection('users').createIndex({ storeId: 1, identifier: 1 }, { unique: true }),
      mongoDb.collection('parties').createIndex({ storeId: 1, updatedAt: 1 }),
      mongoDb.collection('ledger_entries').createIndex({ storeId: 1, updatedAt: 1 }),
      mongoDb.collection('orders').createIndex({ storeId: 1, updatedAt: 1 }),
      mongoDb.collection('repairs').createIndex({ storeId: 1, updatedAt: 1 }),
      mongoDb.collection('stock_items').createIndex({ storeId: 1, updatedAt: 1 }),
      mongoDb.collection('audit_log').createIndex({ storeId: 1, timestamp: -1 }),
    ]);
    return mongoDb;
  } catch (err) {
    mongoError = err instanceof Error ? err.message : 'Unable to connect to MongoDB';
    if (mongoClient) {
      try {
        await mongoClient.close();
      } catch {
        // Ignore close error
      }
      mongoClient = null;
    }
    mongoDb = null;
    resolvedPhoneMongoUri = null;
    return null;
  }
}

/** Recursively strip keys starting with '$' or prototype pollution keys to prevent NoSQL operator injection */
function sanitizeDocument(value: unknown, depth = 0): unknown {
  if (depth > 8) return null;
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 200).map((item) => sanitizeDocument(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k.startsWith('$') || k === '__proto__' || k === 'constructor' || k === 'prototype' || k === '_id') {
        continue;
      }
      clean[k] = sanitizeDocument(v, depth + 1);
    }
    return clean;
  }
  return null;
}

function normalizePermissions(raw: unknown): ModulePermissions {
  if (raw === 'read' || raw === 'write') {
    return {
      cash: raw,
      customers: raw,
      workers: raw,
      dealers: raw,
      orders: raw,
      repairs: raw,
      stock: raw,
    };
  }
  const out: ModulePermissions = {
    cash: 'none',
    customers: 'none',
    workers: 'none',
    dealers: 'none',
    orders: 'none',
    repairs: 'none',
    stock: 'none',
  };
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    for (const key of VALID_MODULES) {
      const val = obj[key];
      if (val === 'read' || val === 'write' || val === 'none') {
        out[key] = val;
      }
    }
  }
  return out;
}

function signSession(payload: JwtPayload, expiresInSeconds: number = 86400): string {
  const safeTtl = Math.max(60, Math.min(86400, Math.floor(expiresInSeconds)));
  return jwt.sign(payload, getJwtSecret(), { expiresIn: safeTtl });
}

async function resolvePermissions(db: Db | null, payload: JwtPayload): Promise<ModulePermissions | null> {
  if (payload.role === 'owner') return OWNER_PERMS;
  if (!db) return null;
  const userDoc = await db.collection('users').findOne({
    id: String(payload.sub),
    storeId: String(payload.storeId),
    active: true,
  });
  if (!userDoc) return null;
  return normalizePermissions(userDoc.permissions);
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = header.slice(7).trim();
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as JwtPayload;
    const db = await getDb();
    const perms = await resolvePermissions(db, decoded);
    if (!perms) {
      res.status(403).json({ error: 'Account is disabled or no longer active' });
      return;
    }
    req.user = { ...decoded, permissions: perms };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session token' });
  }
}

function collectionToModule(collection: string, doc?: Record<string, unknown>): ModuleKey | 'settings' | 'audit' | null {
  switch (collection) {
    case 'ledger_entries':
      return 'cash';
    case 'orders':
      return 'orders';
    case 'repairs':
      return 'repairs';
    case 'stock_items':
      return 'stock';
    case 'parties': {
      const pType = typeof doc?.type === 'string' ? doc.type : 'customer';
      if (pType === 'worker') return 'workers';
      if (pType === 'dealer' || pType === 'wholesale') return 'dealers';
      return 'customers';
    }
    case 'stores':
      return 'settings';
    case 'audit_log':
      return 'audit';
    default:
      return null;
  }
}

function canWriteCollection(
  perms: ModulePermissions,
  role: 'owner' | 'co-owner',
  collection: string,
  doc: Record<string, unknown>
): boolean {
  if (role === 'owner') return true;
  if (collection === 'stores') return false;
  if (collection === 'audit_log') {
    return VALID_MODULES.some((m) => perms[m] === 'write');
  }
  if (collection === 'parties') {
    // Dynamic party picker allows inline creation if user can write to any module that links parties
    const targetMod = collectionToModule(collection, doc);
    if (targetMod && targetMod !== 'settings' && targetMod !== 'audit' && perms[targetMod] === 'write') {
      return true;
    }
    return perms.cash === 'write' || perms.orders === 'write' || perms.repairs === 'write';
  }
  if (collection === 'ledger_entries') {
    return (
      perms.cash === 'write' ||
      perms.customers === 'write' ||
      perms.workers === 'write' ||
      perms.dealers === 'write' ||
      perms.orders === 'write' ||
      perms.repairs === 'write'
    );
  }
  const mod = collectionToModule(collection, doc);
  if (!mod || mod === 'settings' || mod === 'audit') return false;
  return perms[mod] === 'write';
}

export async function createServer() {
  const envCfg = getEnvConfig();
  const app = express();
  app.disable('x-powered-by');
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '86400');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: '4mb' }));

  // 1. Health, Owner Setup & MongoDB status endpoint (exposes zero secrets)
  app.get('/api/health', async (_req: Request, res: Response) => {
    const { mongoUri, mongoDbName, configuredOwnerEmail, configuredOwnerPassword } = getEnvConfig();
    const db = await getDb();
    let dbHasOwner = false;
    if (db) {
      const storeDoc = await db
        .collection('stores')
        .findOne({ id: 'primary-store' }, { projection: { _id: 0, ownerPasswordHash: 1 } });
      dbHasOwner = typeof storeDoc?.ownerPasswordHash === 'string' && storeDoc.ownerPasswordHash.length > 0;
    }
    const ownerSetupComplete = Boolean(
      dbHasOwner ||
        claimedOwnerMemory ||
        (configuredOwnerEmail && configuredOwnerPassword)
    );
    res.json({
      ok: true,
      ownerSetupComplete,
      mongoConfigured: Boolean(mongoUri),
      mongoConnected: Boolean(db),
      dbName: mongoDbName,
      message: !mongoUri
        ? 'Local-first mode active. Add MONGODB_URI to .env when ready for cloud sync.'
        : db
          ? 'Connected to MongoDB'
          : mongoError || 'MongoDB unreachable — offline local-first mode active',
    });
  });

  // 1b. One-time Atomic Initial Owner Setup (stores owner email + bcrypt password hash in DB)
  app.post('/api/auth/owner-setup', async (req: Request, res: Response) => {
    const { configuredOwnerPassword } = getEnvConfig();
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 120) : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!name || !email || !EMAIL_REGEX.test(email) || password.length < 6) {
      res.status(400).json({
        error: 'Owner name, valid email address, and password (at least 6 characters) are required.',
      });
      return;
    }

    if (configuredOwnerPassword) {
      res.status(409).json({
        error: 'Store owner credentials are already configured. Please sign in with your owner email and password.',
      });
      return;
    }

    const db = await getDb();
    const storeId = 'primary-store';
    const now = new Date().toISOString();
    const passwordHash = await bcrypt.hash(password, 10);

    if (db) {
      const existing = await db
        .collection('stores')
        .findOne({ id: storeId }, { projection: { _id: 0, ownerPasswordHash: 1 } });
      if (existing && typeof existing.ownerPasswordHash === 'string' && existing.ownerPasswordHash.length > 0) {
        res.status(409).json({
          error: 'Store owner account has already been set up. Please sign in.',
        });
        return;
      }

      if (existing) {
        const updateRes = await db.collection('stores').updateOne(
          { id: storeId, $or: [{ ownerPasswordHash: { $exists: false } }, { ownerPasswordHash: '' }] },
          {
            $set: {
              storeId,
              ownerName: name,
              ownerEmail: email,
              ownerPasswordHash: passwordHash,
              ownerSetupComplete: true,
              updatedAt: now,
            },
            $inc: { version: 1 },
          }
        );
        if (updateRes.modifiedCount === 0) {
          res.status(409).json({ error: 'Store owner account has already been set up. Please sign in.' });
          return;
        }
      } else {
        await db.collection('stores').insertOne({
          id: storeId,
          storeId,
          name: 'Yeswanth Jewellery Works',
          ownerName: name,
          ownerEmail: email,
          ownerPasswordHash: passwordHash,
          ownerSetupComplete: true,
          goldRatePer10g: 0,
          gold22kMultiplierPercent: 91.6,
          silverRatePerKg: 0,
          createdAt: now,
          updatedAt: now,
          version: 1,
        });
      }
    } else {
      if (claimedOwnerMemory) {
        res.status(409).json({
          error: 'Store owner account has already been set up. Please sign in.',
        });
        return;
      }
      claimedOwnerMemory = { name, email, passwordHash };
    }

    const { sessionToken, sessionExpiresAt } = await issueDbSessionToken(db, {
      storeId,
      userId: 'owner-primary',
      role: 'owner',
      name,
      identifier: email,
      permissions: OWNER_PERMS,
      authMode: 'local',
    });

    const token = signSession({
      sub: 'owner-primary',
      storeId,
      role: 'owner',
      name,
      identifier: email,
    });

    res.status(201).json({
      token,
      sessionToken,
      sessionExpiresAt,
      session: {
        userId: 'owner-primary',
        name,
        identifier: email,
        role: 'owner',
        permissions: OWNER_PERMS,
        authMode: 'local',
        sessionExpiresAt,
      },
      mongoConnected: Boolean(db),
    });
  });

  // 1c. Owner Email + Password Sign-In (verified strictly on server with bcrypt / timing-safe check)
  app.post('/api/auth/owner-login', async (req: Request, res: Response) => {
    const { configuredOwnerEmail, configuredOwnerPassword } = getEnvConfig();
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Owner email and password are required.' });
      return;
    }

    const db = await getDb();
    const storeId = 'primary-store';

    // Priority 1: Env override (OWNER_PASSWORD) if configured in Secrets / .env
    if (configuredOwnerPassword) {
      const expectedEmail = configuredOwnerEmail || email;
      if (email !== expectedEmail || !timingSafeTextEqual(password, configuredOwnerPassword)) {
        res.status(401).json({ error: 'Invalid owner email or password.' });
        return;
      }
      const { sessionToken, sessionExpiresAt } = await issueDbSessionToken(db, {
        storeId,
        userId: 'owner-primary',
        role: 'owner',
        name: 'Store Owner',
        identifier: email,
        permissions: OWNER_PERMS,
        authMode: 'local',
      });
      const token = signSession({
        sub: 'owner-primary',
        storeId,
        role: 'owner',
        name: 'Store Owner',
        identifier: email,
      });
      res.json({
        token,
        sessionToken,
        sessionExpiresAt,
        session: {
          userId: 'owner-primary',
          name: 'Store Owner',
          identifier: email,
          role: 'owner',
          permissions: OWNER_PERMS,
          authMode: 'local',
          sessionExpiresAt,
        },
        mongoConnected: Boolean(db),
      });
      return;
    }

    // Priority 2: MongoDB stored owner record
    if (db) {
      const storeDoc = await db.collection('stores').findOne({ id: storeId });
      if (!storeDoc || typeof storeDoc.ownerPasswordHash !== 'string' || !storeDoc.ownerPasswordHash) {
        res.status(404).json({
          error: 'Owner account has not been set up in the database yet.',
          code: 'SETUP_REQUIRED',
        });
        return;
      }
      const storedEmail = String(storeDoc.ownerEmail || '').trim().toLowerCase();
      const valid = storedEmail === email && (await bcrypt.compare(password, storeDoc.ownerPasswordHash));
      if (!valid) {
        res.status(401).json({ error: 'Invalid owner email or password.' });
        return;
      }
      const ownerName = String(storeDoc.ownerName || 'Store Owner');
      const { sessionToken, sessionExpiresAt } = await issueDbSessionToken(db, {
        storeId,
        userId: 'owner-primary',
        role: 'owner',
        name: ownerName,
        identifier: storedEmail,
        permissions: OWNER_PERMS,
        authMode: 'local',
      });
      const token = signSession({
        sub: 'owner-primary',
        storeId,
        role: 'owner',
        name: ownerName,
        identifier: storedEmail,
      });
      res.json({
        token,
        sessionToken,
        sessionExpiresAt,
        session: {
          userId: 'owner-primary',
          name: ownerName,
          identifier: storedEmail,
          role: 'owner',
          permissions: OWNER_PERMS,
          authMode: 'local',
          sessionExpiresAt,
        },
        mongoConnected: true,
      });
      return;
    }

    // Priority 3: Local server in-memory owner record (when MONGODB_URI is not attached yet)
    if (claimedOwnerMemory) {
      const valid =
        claimedOwnerMemory.email === email &&
        (await bcrypt.compare(password, claimedOwnerMemory.passwordHash));
      if (!valid) {
        res.status(401).json({ error: 'Invalid owner email or password.' });
        return;
      }
      const { sessionToken, sessionExpiresAt } = await issueDbSessionToken(null, {
        storeId,
        userId: 'owner-primary',
        role: 'owner',
        name: claimedOwnerMemory.name,
        identifier: claimedOwnerMemory.email,
        permissions: OWNER_PERMS,
        authMode: 'local',
      });
      const token = signSession({
        sub: 'owner-primary',
        storeId,
        role: 'owner',
        name: claimedOwnerMemory.name,
        identifier: claimedOwnerMemory.email,
      });
      res.json({
        token,
        sessionToken,
        sessionExpiresAt,
        session: {
          userId: 'owner-primary',
          name: claimedOwnerMemory.name,
          identifier: claimedOwnerMemory.email,
          role: 'owner',
          permissions: OWNER_PERMS,
          authMode: 'local',
          sessionExpiresAt,
        },
        mongoConnected: false,
      });
      return;
    }

    res.status(404).json({
      error: 'Owner account not initialized on server yet.',
      code: 'SETUP_REQUIRED',
    });
  });

  // 1e. 1-Day DB Session Unlock (validates stored token hash + 24h expiry without asking for password)
  app.post('/api/auth/session-unlock', async (req: Request, res: Response) => {
    const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    const role = req.body?.role === 'co-owner' ? 'co-owner' : req.body?.role === 'owner' ? 'owner' : null;
    const sessionToken = typeof req.body?.sessionToken === 'string' ? req.body.sessionToken.trim() : '';

    if (!userId || !role || sessionToken.length < 32) {
      res.status(400).json({ error: 'Invalid session unlock request.' });
      return;
    }

    const db = await getDb();
    const storeId = 'primary-store';
    const providedHash = hashTokenSha256(sessionToken);

    if (db) {
      if (role === 'owner') {
        const storeDoc = await db.collection('stores').findOne({ id: storeId });
        const storedHash = typeof storeDoc?.activeSessionTokenHash === 'string' ? storeDoc.activeSessionTokenHash : '';
        const expiresAt = typeof storeDoc?.activeSessionExpiresAt === 'string' ? storeDoc.activeSessionExpiresAt : '';
        const expMs = Date.parse(expiresAt);

        if (!storedHash || !Number.isFinite(expMs) || expMs <= Date.now()) {
          await revokeDbSessionToken(db, storeId, 'owner', userId);
          res.status(401).json({
            error: 'Your 1-day login token has expired. Please sign in with your password.',
            code: 'TOKEN_EXPIRED',
          });
          return;
        }

        if (!timingSafeTextEqual(providedHash, storedHash)) {
          res.status(401).json({ error: 'Invalid session token. Please sign in with your password.' });
          return;
        }

        const ownerName = String(storeDoc?.ownerName || 'Store Owner');
        const ownerEmail = String(storeDoc?.ownerEmail || '');
        const remainingSec = Math.floor((expMs - Date.now()) / 1000);
        const token = signSession(
          { sub: 'owner-primary', storeId, role: 'owner', name: ownerName, identifier: ownerEmail },
          remainingSec
        );
        res.json({
          token,
          sessionExpiresAt: expiresAt,
          session: {
            userId: 'owner-primary',
            name: ownerName,
            identifier: ownerEmail,
            role: 'owner',
            permissions: OWNER_PERMS,
            authMode: 'local',
            sessionExpiresAt: expiresAt,
          },
          mongoConnected: true,
        });
        return;
      }

      const userDoc = await db.collection('users').findOne({
        id: userId,
        storeId,
        role: 'co-owner',
      });
      if (!userDoc || !userDoc.active) {
        res.status(403).json({ error: 'Co-owner account is disabled or not found.' });
        return;
      }
      const storedHash = typeof userDoc.activeSessionTokenHash === 'string' ? userDoc.activeSessionTokenHash : '';
      const expiresAt = typeof userDoc.activeSessionExpiresAt === 'string' ? userDoc.activeSessionExpiresAt : '';
      const expMs = Date.parse(expiresAt);

      if (!storedHash || !Number.isFinite(expMs) || expMs <= Date.now()) {
        await revokeDbSessionToken(db, storeId, 'co-owner', userId);
        res.status(401).json({
          error: 'Your 1-day login token has expired. Please sign in with your password.',
          code: 'TOKEN_EXPIRED',
        });
        return;
      }

      if (!timingSafeTextEqual(providedHash, storedHash)) {
        res.status(401).json({ error: 'Invalid session token. Please sign in with your password.' });
        return;
      }

      const permissions = normalizePermissions(userDoc.permissions);
      const remainingSec = Math.floor((expMs - Date.now()) / 1000);
      const token = signSession(
        {
          sub: String(userDoc.id),
          storeId,
          role: 'co-owner',
          name: String(userDoc.name),
          identifier: String(userDoc.identifier),
        },
        remainingSec
      );
      res.json({
        token,
        sessionExpiresAt: expiresAt,
        session: {
          userId: String(userDoc.id),
          name: String(userDoc.name),
          identifier: String(userDoc.identifier),
          role: 'co-owner',
          permissions,
          authMode: 'coowner',
          sessionExpiresAt: expiresAt,
        },
        mongoConnected: true,
      });
      return;
    }

    // Local server in-memory validation when MongoDB is not connected
    const mem = inMemorySessions.get(`${role}:${userId}`);
    if (!mem) {
      res.status(404).json({ error: 'Session not present in server memory.', code: 'LOCAL_ONLY' });
      return;
    }
    const expMs = Date.parse(mem.expiresAt);
    if (!Number.isFinite(expMs) || expMs <= Date.now()) {
      inMemorySessions.delete(`${role}:${userId}`);
      res.status(401).json({
        error: 'Your 1-day login token has expired. Please sign in with your password.',
        code: 'TOKEN_EXPIRED',
      });
      return;
    }
    if (!timingSafeTextEqual(providedHash, mem.tokenHash)) {
      res.status(401).json({ error: 'Invalid session token. Please sign in with your password.' });
      return;
    }
    const remainingSec = Math.floor((expMs - Date.now()) / 1000);
    const token = signSession(
      { sub: mem.userId, storeId, role: mem.role, name: mem.name, identifier: mem.identifier },
      remainingSec
    );
    res.json({
      token,
      sessionExpiresAt: mem.expiresAt,
      session: {
        userId: mem.userId,
        name: mem.name,
        identifier: mem.identifier,
        role: mem.role,
        permissions: mem.permissions,
        authMode: mem.authMode,
        sessionExpiresAt: mem.expiresAt,
      },
      mongoConnected: false,
    });
  });

  // 1f. Authenticated Logout (revokes stored 1-day session token in DB immediately)
  app.post('/api/auth/logout', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const db = await getDb();
    await revokeDbSessionToken(db, req.user.storeId, req.user.role, req.user.sub);
    res.json({ ok: true });
  });

  // 1d. Authenticated Owner-Only Password Update
  app.post('/api/auth/owner-change-password', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (req.user?.role !== 'owner') {
      res.status(403).json({ error: 'Only the store owner can update owner credentials.' });
      return;
    }
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const newEmailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';

    if (newPassword.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    if (newEmailRaw && !EMAIL_REGEX.test(newEmailRaw)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }

    const db = await getDb();
    const storeId = req.user.storeId;
    const nextHash = await bcrypt.hash(newPassword, 10);
    const now = new Date().toISOString();

    if (db) {
      const storeDoc = await db.collection('stores').findOne({ id: storeId });
      if (storeDoc && typeof storeDoc.ownerPasswordHash === 'string' && storeDoc.ownerPasswordHash) {
        const valid = await bcrypt.compare(currentPassword, storeDoc.ownerPasswordHash);
        if (!valid) {
          res.status(401).json({ error: 'Current password is incorrect.' });
          return;
        }
      }
      await db.collection('stores').updateOne(
        { id: storeId },
        {
          $set: {
            storeId,
            ...(newEmailRaw ? { ownerEmail: newEmailRaw } : {}),
            ownerPasswordHash: nextHash,
            ownerSetupComplete: true,
            updatedAt: now,
          },
          $inc: { version: 1 },
        },
        { upsert: true }
      );
    } else if (claimedOwnerMemory) {
      const valid = await bcrypt.compare(currentPassword, claimedOwnerMemory.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Current password is incorrect.' });
        return;
      }
      claimedOwnerMemory = {
        ...claimedOwnerMemory,
        email: newEmailRaw || claimedOwnerMemory.email,
        passwordHash: nextHash,
      };
    }

    res.json({ ok: true });
  });

  // 2. Co-owner login with email/phone + bcrypt password (verified strictly on server)
  app.post('/api/auth/coowner-login', async (req: Request, res: Response) => {
    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!identifier || !password) {
      res.status(400).json({ error: 'Email/phone and password are required' });
      return;
    }

    const db = await getDb();
    if (!db) {
      res.status(503).json({ error: 'MongoDB is not configured yet — use local co-owner login on this device' });
      return;
    }

    const user = await db.collection('users').findOne({
      storeId: 'primary-store',
      identifier,
      role: 'co-owner',
    });

    if (!user || !user.active || typeof user.passwordHash !== 'string') {
      res.status(401).json({ error: 'Invalid credentials or disabled account' });
      return;
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid credentials or disabled account' });
      return;
    }

    const permissions = normalizePermissions(user.permissions);
    const { sessionToken, sessionExpiresAt } = await issueDbSessionToken(db, {
      storeId: 'primary-store',
      userId: String(user.id),
      role: 'co-owner',
      name: String(user.name),
      identifier,
      permissions,
      authMode: 'coowner',
    });
    const token = signSession({
      sub: String(user.id),
      storeId: 'primary-store',
      role: 'co-owner',
      name: String(user.name),
      identifier,
    });

    res.json({
      token,
      sessionToken,
      sessionExpiresAt,
      session: {
        userId: String(user.id),
        name: String(user.name),
        identifier,
        role: 'co-owner',
        permissions,
        authMode: 'coowner',
        sessionExpiresAt,
      },
    });
  });

  // 4. Co-owner management (Owner only, passwords hashed with bcrypt on server)
  app.get('/api/coowners', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (req.user?.role !== 'owner') {
      res.status(403).json({ error: 'Only the store owner can manage co-owners' });
      return;
    }
    const db = await getDb();
    if (!db) {
      res.json({ coowners: [] });
      return;
    }
    const docs = await db
      .collection('users')
      .find(
        { storeId: req.user.storeId, role: 'co-owner' },
        { projection: { _id: 0, passwordHash: 0, activeSessionTokenHash: 0 } }
      )
      .toArray();
    res.json({ coowners: docs });
  });

  app.post('/api/coowners', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (req.user?.role !== 'owner') {
      res.status(403).json({ error: 'Only the store owner can add co-owners' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const identifier = typeof req.body?.identifier === 'string' ? req.body.identifier.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const permissions = normalizePermissions(req.body?.permissions);

    if (!name || !identifier || password.length < 4) {
      res.status(400).json({ error: 'Name, email/phone, and password (min 4 chars) are required' });
      return;
    }

    const db = await getDb();
    if (!db) {
      res.status(503).json({ error: 'MongoDB not connected' });
      return;
    }

    const now = new Date().toISOString();
    const id = typeof req.body?.id === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(req.body.id)
      ? req.body.id
      : `co-${crypto.randomUUID().slice(0, 12)}`;
    const passwordHash = await bcrypt.hash(password, 10);

    const record = {
      id,
      storeId: req.user.storeId,
      name,
      identifier,
      passwordHash,
      role: 'co-owner' as const,
      permissions,
      active: true,
      createdBy: req.user.name,
      updatedBy: req.user.name,
      createdAt: now,
      updatedAt: now,
      version: 1,
    };

    try {
      await db.collection('users').insertOne(record);
      const { passwordHash: _omit, ...safeRecord } = record;
      res.status(201).json({ coowner: safeRecord });
    } catch {
      res.status(409).json({ error: 'A co-owner with that email or phone already exists' });
    }
  });

  app.patch('/api/coowners/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (req.user?.role !== 'owner') {
      res.status(403).json({ error: 'Only the store owner can update co-owners' });
      return;
    }
    const targetId = String(req.params.id || '');
    if (!/^[a-zA-Z0-9_-]{3,80}$/.test(targetId)) {
      res.status(400).json({ error: 'Invalid co-owner ID' });
      return;
    }
    const db = await getDb();
    if (!db) {
      res.status(503).json({ error: 'MongoDB not connected' });
      return;
    }

    const updates: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
      updatedBy: req.user.name,
    };
    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      updates.name = req.body.name.trim();
    }
    if (typeof req.body?.active === 'boolean') {
      updates.active = req.body.active;
    }
    if (req.body?.permissions && typeof req.body.permissions === 'object') {
      updates.permissions = normalizePermissions(req.body.permissions);
    }
    if (typeof req.body?.newPassword === 'string' && req.body.newPassword.length >= 4) {
      updates.passwordHash = await bcrypt.hash(req.body.newPassword, 10);
    }

    await db.collection('users').updateOne(
      { id: targetId, storeId: req.user.storeId, role: 'co-owner' },
      { $set: updates, $inc: { version: 1 } }
    );

    const updated = await db
      .collection('users')
      .findOne({ id: targetId, storeId: req.user.storeId }, { projection: { _id: 0, passwordHash: 0 } });
    res.json({ coowner: updated });
  });

  // 5. Sync Push — Local-first writes pushed to MongoDB with server-side RBAC & version conflict tracking
  const ALLOWED_SYNC_COLLECTIONS = new Set([
    'stores',
    'parties',
    'ledger_entries',
    'orders',
    'repairs',
    'stock_items',
    'audit_log',
    'monthly_subsidies',
  ]);

  app.post('/api/sync/push', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = await getDb();
    if (!db || !req.user) {
      res.status(503).json({ error: 'MongoDB is not connected' });
      return;
    }

    const items = Array.isArray(req.body?.changes) ? req.body.changes : [];
    const serverTime = new Date().toISOString();
    const accepted: Array<{ collection: string; id: string; serverUpdatedAt: string; conflictNotice?: string }> = [];
    const rejected: Array<{ collection: string; id: string; reason: string }> = [];

    for (const rawItem of items.slice(0, 200)) {
      const col = typeof rawItem?.collection === 'string' ? rawItem.collection : '';
      const doc = sanitizeDocument(rawItem?.doc) as Record<string, unknown> | null;
      const docId = typeof doc?.id === 'string' ? doc.id : '';

      if (!ALLOWED_SYNC_COLLECTIONS.has(col) || !doc || !/^[a-zA-Z0-9_-]{2,128}$/.test(docId)) {
        rejected.push({ collection: col, id: docId, reason: 'Invalid collection or document ID' });
        continue;
      }

      if (col === 'stores' && docId !== req.user.storeId) {
        rejected.push({ collection: col, id: docId, reason: 'Invalid store ID' });
        continue;
      }

      if (!canWriteCollection(req.user.permissions, req.user.role, col, doc)) {
        rejected.push({ collection: col, id: docId, reason: 'Write permission denied for this module' });
        continue;
      }

      const collectionRef = db.collection(col);
      // Match the single store doc by { id: docId } so we never create a second shop record
      const docFilter = col === 'stores' ? { id: docId } : { id: docId, storeId: req.user.storeId };
      const existing = await collectionRef.findOne(docFilter);
      let conflictNotice: string | undefined;

      // Append-only ledger rule: existing entries can ONLY be voided, never modified in amount/weight
      if (col === 'ledger_entries' && existing) {
        if (doc.voided === true && !existing.voided) {
          await collectionRef.updateOne(
            { id: docId, storeId: req.user.storeId },
            {
              $set: {
                voided: true,
                voidedBy: req.user.name,
                voidedAt: serverTime,
                updatedBy: req.user.name,
                updatedAt: serverTime,
              },
              $inc: { version: 1 },
            }
          );
          accepted.push({ collection: col, id: docId, serverUpdatedAt: serverTime });
        } else {
          accepted.push({ collection: col, id: docId, serverUpdatedAt: String(existing.updatedAt || serverTime) });
        }
        continue;
      }

      if (existing && typeof doc.version === 'number' && typeof existing.version === 'number' && existing.version >= doc.version) {
        conflictNotice = 'Updated by another device; latest version preserved in history';
      }

      // Never allow generic sync push to overwrite server-managed owner password or session token hashes
      const safeDoc = { ...doc };
      if (col === 'stores') {
        delete safeDoc.ownerPasswordHash;
        delete safeDoc.activeSessionTokenHash;
        delete safeDoc.activeSessionExpiresAt;
      }
      if ('photoDataUrl' in safeDoc) {
        const rawPhoto = safeDoc.photoDataUrl;
        if (rawPhoto === undefined || rawPhoto === null || rawPhoto === '') {
          safeDoc.photoDataUrl = '';
        } else if (
          typeof rawPhoto !== 'string' ||
          rawPhoto.length > 2_000_000 ||
          !/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(rawPhoto)
        ) {
          delete safeDoc.photoDataUrl;
        }
      }

      const recordToStore = {
        ...safeDoc,
        id: docId,
        storeId: req.user.storeId,
        updatedBy: req.user.name,
        updatedAt: serverTime,
        createdAt: existing?.createdAt || doc.createdAt || serverTime,
        createdBy: existing?.createdBy || doc.createdBy || req.user.name,
        version: Math.max(Number(doc.version || 1), Number(existing?.version || 0) + (existing ? 1 : 0)),
      };

      await collectionRef.updateOne(
        docFilter,
        { $set: recordToStore },
        { upsert: true }
      );
      accepted.push({ collection: col, id: docId, serverUpdatedAt: serverTime, conflictNotice });
    }

    res.json({ serverTime, accepted, rejected });
  });

  // 5b. Owner-only month-end subsidy detail purge (only deletes kind === 'subsidy' entries after rollup)
  app.post('/api/sync/purge-subsidies', requireAuth, async (req: AuthedRequest, res: Response) => {
    if (req.user?.role !== 'owner') {
      res.status(403).json({ error: 'Only the store owner can archive past-month subsidies' });
      return;
    }
    const db = await getDb();
    if (!db) {
      res.status(503).json({ error: 'MongoDB is not connected' });
      return;
    }
    const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const safeIds = rawIds
      .filter((id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{2,128}$/.test(id))
      .slice(0, 500);
    if (safeIds.length === 0) {
      res.json({ purgedCount: 0 });
      return;
    }
    const result = await db.collection('ledger_entries').deleteMany({
      storeId: req.user.storeId,
      kind: 'subsidy',
      id: { $in: safeIds },
    });
    res.json({ purgedCount: result.deletedCount || 0 });
  });

  // 6. Sync Pull — Pulls all changes since `since` cursor respecting user's module permissions
  app.get('/api/sync/pull', requireAuth, async (req: AuthedRequest, res: Response) => {
    const db = await getDb();
    if (!db || !req.user) {
      res.status(503).json({ error: 'MongoDB is not connected' });
      return;
    }

    const serverTime = new Date().toISOString();
    const since = typeof req.query.since === 'string' ? req.query.since.trim() : '';
    const filterBase: Record<string, unknown> = { storeId: req.user.storeId };
    if (since) {
      filterBase.updatedAt = { $gt: since };
    }

    const perms = req.user.permissions;
    const isOwner = req.user.role === 'owner';
    const hasRead = (m: ModuleKey) => isOwner || perms[m] === 'read' || perms[m] === 'write';

    const storeDoc = await db
      .collection('stores')
      .findOne(
        { id: req.user.storeId },
        { projection: { _id: 0, ownerPasswordHash: 0, activeSessionTokenHash: 0 } }
      );

    const allowedPartyTypes: string[] = [];
    if (hasRead('customers') || hasRead('cash') || hasRead('orders') || hasRead('repairs')) {
      allowedPartyTypes.push('customer');
    }
    if (hasRead('workers') || hasRead('orders') || hasRead('repairs') || hasRead('cash')) {
      allowedPartyTypes.push('worker');
    }
    if (hasRead('dealers') || hasRead('cash') || hasRead('stock')) {
      allowedPartyTypes.push('dealer', 'wholesale');
    }

    const auditFilter: Record<string, unknown> = { storeId: req.user.storeId };
    if (since) {
      auditFilter.timestamp = { $gt: since };
    }

    const [parties, ledger_entries, orders, repairs, stock_items, audit_log, monthly_subsidies] = await Promise.all([
      allowedPartyTypes.length > 0
        ? db
            .collection('parties')
            .find({ ...filterBase, type: { $in: allowedPartyTypes } }, { projection: { _id: 0 } })
            .toArray()
        : Promise.resolve([]),
      hasRead('cash') || hasRead('customers') || hasRead('workers') || hasRead('dealers')
        ? db.collection('ledger_entries').find(filterBase, { projection: { _id: 0 } }).toArray()
        : Promise.resolve([]),
      hasRead('orders')
        ? db.collection('orders').find(filterBase, { projection: { _id: 0 } }).toArray()
        : Promise.resolve([]),
      hasRead('repairs')
        ? db.collection('repairs').find(filterBase, { projection: { _id: 0 } }).toArray()
        : Promise.resolve([]),
      hasRead('stock')
        ? db.collection('stock_items').find(filterBase, { projection: { _id: 0 } }).toArray()
        : Promise.resolve([]),
      isOwner
        ? db.collection('audit_log').find(auditFilter, { projection: { _id: 0 } }).sort({ timestamp: -1 }).toArray()
        : Promise.resolve([]),
      isOwner
        ? db.collection('monthly_subsidies').find(filterBase, { projection: { _id: 0 } }).toArray()
        : Promise.resolve([]),
    ]);

    res.json({
      serverTime,
      store: storeDoc,
      parties,
      ledger_entries,
      orders,
      repairs,
      stock_items,
      audit_log,
      monthly_subsidies,
    });
  });

  // Mount Vite middleware in dev or serve static dist in production (skipped on embedded phone server)
  if (!envCfg.isPhoneServer) {
    if (!envCfg.isProd) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return new Promise<void>((resolve) => {
    app.listen(envCfg.port, envCfg.host, () => {
      console.log(`Yeswanth Jewellery Works server listening on http://${envCfg.host}:${envCfg.port}`);
      resolve();
    });
  });
}

if (process.env.YJ_MANUAL_START !== '1') {
  createServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
