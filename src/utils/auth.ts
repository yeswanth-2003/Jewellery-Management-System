const PBKDF2_ITERATIONS = 100_000;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const SESSION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 1 day (24 hours)

export type AuthStep = 'fingerprint' | 'choice' | 'login' | 'setup';

export function resolveInitialAuthStep(params: {
  hasValidSavedSession: boolean;
  localOwnerSetupComplete: boolean;
}): AuthStep {
  if (params.hasValidSavedSession) return 'fingerprint';
  if (params.localOwnerSetupComplete) return 'login';
  return 'choice';
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const buffer = new ArrayBuffer(clean.length / 2);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(length);
  const bytes = new Uint8Array(buffer);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function validateOwnerSetupInput(input: {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
}): string | null {
  const cleanName = input.name.trim();
  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanName) return 'Enter the store owner name.';
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) return 'Enter a valid owner email address.';
  if (!input.password || input.password.length < 6) {
    return 'Password must be at least 6 characters long.';
  }
  if (input.password !== input.confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

/**
 * Derives a salted PBKDF2-SHA256 hash for local-first IndexedDB credential storage.
 * Format: pbkdf2$<iterations>$<saltHex>$<derivedHex>
 */
export async function hashLocalPassword(password: string, saltHexOverride?: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Secure password hashing is unavailable in this browser.');
  }

  const saltBytes: Uint8Array<ArrayBuffer> = saltHexOverride
    ? hexToBytes(saltHexOverride)
    : randomBytes(16);

  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const derivedBuffer = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(saltBytes)}$${bytesToHex(new Uint8Array(derivedBuffer))}`;
}

export async function verifyLocalPassword(password: string, storedHash: string | undefined): Promise<boolean> {
  if (!storedHash || !password) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;

  const iterations = Number(parts[1]);
  const saltHex = parts[2];
  const expectedHex = parts[3];
  if (!Number.isFinite(iterations) || iterations < 10_000 || !saltHex || !expectedHex) {
    return false;
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return false;

  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBuffer = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: hexToBytes(saltHex),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );

  return timingSafeEqualHex(bytesToHex(new Uint8Array(derivedBuffer)), expectedHex);
}

/** Generate a 256-bit cryptographically random opaque 1-day session token */
export function generateSessionToken(): string {
  return bytesToHex(randomBytes(32));
}

/** Hash an opaque session token with SHA-256 before storing against owner/co-owner in DB */
export async function hashSessionToken(token: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Secure token hashing is unavailable in this browser.');
  }
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(token));
  return bytesToHex(new Uint8Array(digest));
}

export function computeSessionExpiryIso(nowMs: number = Date.now()): string {
  return new Date(nowMs + SESSION_TOKEN_TTL_MS).toISOString();
}

export function isSessionTokenValid(expiresAt: string | undefined, nowMs: number = Date.now()): boolean {
  if (!expiresAt) return false;
  const expMs = Date.parse(expiresAt);
  return Number.isFinite(expMs) && expMs > nowMs;
}

export async function verifyStoredSessionToken(
  token: string | undefined,
  expectedHash: string | undefined,
  expiresAt: string | undefined,
  nowMs: number = Date.now()
): Promise<boolean> {
  if (!token || !expectedHash || !isSessionTokenValid(expiresAt, nowMs)) {
    return false;
  }
  const actualHash = await hashSessionToken(token);
  return timingSafeEqualHex(actualHash, expectedHash);
}

export function formatRemainingSessionTime(expiresAt: string, nowMs: number = Date.now()): string {
  const expMs = Date.parse(expiresAt);
  if (!Number.isFinite(expMs)) return 'Expired';
  const remainingMs = expMs - nowMs;
  if (remainingMs <= 0) return 'Expired';
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${mins}m left`;
  }
  return `${mins}m left`;
}

/**
 * Checks whether the current device/browser supports platform biometrics
 * (Android Fingerprint, iOS Touch ID / Face ID, Windows Hello, macOS Touch ID).
 */
export async function isDeviceBiometricAvailable(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
    return false;
  }
  if (typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') {
    return false;
  }
  try {
    return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/**
 * Registers a platform biometric credential (fingerprint / Face ID / Windows Hello)
 * bound to this device for unlocking an active 1-day store session.
 */
export async function registerDeviceFingerprint(user: {
  userId: string;
  name: string;
  identifier: string;
}): Promise<string> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
    throw new Error('Device fingerprint unlock is not supported in this browser.');
  }

  const challenge = randomBytes(32);
  const userIdRaw = new TextEncoder().encode(user.userId.slice(0, 64));
  const userIdBuf = new ArrayBuffer(userIdRaw.byteLength);
  new Uint8Array(userIdBuf).set(userIdRaw);

  const credential = (await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: {
        name: 'Yeswanth Jewellery Works',
        id: window.location.hostname,
      },
      user: {
        id: new Uint8Array(userIdBuf),
        name: user.identifier,
        displayName: user.name,
      },
      pubKeyCredParams: [
        { alg: -7, type: 'public-key' }, // ES256
        { alg: -257, type: 'public-key' }, // RS256
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;

  if (!credential) {
    throw new Error('Fingerprint registration was cancelled.');
  }

  return bytesToBase64Url(new Uint8Array(credential.rawId));
}

/**
 * Prompts the device's native fingerprint / biometric sensor to verify the user
 * before unlocking their active 1-day session.
 */
export async function verifyDeviceFingerprint(credentialIdBase64Url: string): Promise<boolean> {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
    throw new Error('Device fingerprint unlock is not supported in this browser.');
  }
  if (!credentialIdBase64Url) {
    throw new Error('No fingerprint credential registered on this device yet.');
  }

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: randomBytes(32),
      rpId: window.location.hostname,
      allowCredentials: [
        {
          id: base64UrlToBytes(credentialIdBase64Url),
          type: 'public-key',
          transports: ['internal'],
        },
      ],
      userVerification: 'required',
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;

  return Boolean(assertion);
}
