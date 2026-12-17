import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSessionExpiryIso,
  formatRemainingSessionTime,
  generateSessionToken,
  hashLocalPassword,
  hashSessionToken,
  isSessionTokenValid,
  resolveInitialAuthStep,
  SESSION_TOKEN_TTL_MS,
  validateOwnerSetupInput,
  verifyLocalPassword,
  verifyStoredSessionToken,
} from './auth';

test('validateOwnerSetupInput enforces owner name, valid email, min 6-char password, and confirmation match', () => {
  assert.equal(
    validateOwnerSetupInput({
      name: '',
      email: 'owner@yjworks.in',
      password: 'secret123',
      confirmPassword: 'secret123',
    }),
    'Enter the store owner name.'
  );

  assert.equal(
    validateOwnerSetupInput({
      name: 'Yeswanth',
      email: 'not-an-email',
      password: 'secret123',
      confirmPassword: 'secret123',
    }),
    'Enter a valid owner email address.'
  );

  assert.equal(
    validateOwnerSetupInput({
      name: 'Yeswanth',
      email: 'owner@yjworks.in',
      password: '12345',
      confirmPassword: '12345',
    }),
    'Password must be at least 6 characters long.'
  );

  assert.equal(
    validateOwnerSetupInput({
      name: 'Yeswanth',
      email: 'owner@yjworks.in',
      password: 'secret123',
      confirmPassword: 'secret456',
    }),
    'Passwords do not match.'
  );

  assert.equal(
    validateOwnerSetupInput({
      name: 'Yeswanth',
      email: 'owner@yjworks.in',
      password: 'secret123',
      confirmPassword: 'secret123',
    }),
    null
  );
});

test('PBKDF2 password hashing uses unique random salts and verifies accurately', async () => {
  const hashA = await hashLocalPassword('GoldVault@2026');
  const hashB = await hashLocalPassword('GoldVault@2026');

  assert.ok(hashA.startsWith('pbkdf2$100000$'));
  assert.notEqual(hashA, hashB, 'Two hashes of the same password must use distinct random salts');
  assert.equal(await verifyLocalPassword('GoldVault@2026', hashA), true);
  assert.equal(await verifyLocalPassword('GoldVault@2026', hashB), true);
  assert.equal(await verifyLocalPassword('WrongPass@2026', hashA), false);
  assert.equal(await verifyLocalPassword('', hashA), false);
  assert.equal(await verifyLocalPassword('GoldVault@2026', 'malformed-hash'), false);
});

test('1-day DB session token stays valid for 24 hours and expires strictly after 1 day', async () => {
  const baseTime = Date.parse('2026-12-08T10:00:00.000Z');
  const token = generateSessionToken();
  assert.equal(token.length, 64);

  const tokenHash = await hashSessionToken(token);
  assert.notEqual(tokenHash, token);

  const expiresAt = computeSessionExpiryIso(baseTime);
  assert.equal(Date.parse(expiresAt) - baseTime, SESSION_TOKEN_TTL_MS);

  // Still valid 23 hours 59 minutes later
  const almostExpired = baseTime + SESSION_TOKEN_TTL_MS - 60_000;
  assert.equal(isSessionTokenValid(expiresAt, almostExpired), true);
  assert.equal(await verifyStoredSessionToken(token, tokenHash, expiresAt, almostExpired), true);
  assert.equal(await verifyStoredSessionToken('wrong-token', tokenHash, expiresAt, almostExpired), false);
  assert.equal(formatRemainingSessionTime(expiresAt, almostExpired), '1m left');

  // Expired strictly at and after 24 hours
  const exactExpiry = baseTime + SESSION_TOKEN_TTL_MS;
  assert.equal(isSessionTokenValid(expiresAt, exactExpiry), false);
  assert.equal(await verifyStoredSessionToken(token, tokenHash, expiresAt, exactExpiry), false);
  assert.equal(formatRemainingSessionTime(expiresAt, exactExpiry), 'Expired');
});

test('resolveInitialAuthStep asks choice on a new device, login on returning device, and fingerprint with 1-day token', () => {
  assert.equal(
    resolveInitialAuthStep({ hasValidSavedSession: false, localOwnerSetupComplete: false }),
    'choice'
  );
  assert.equal(
    resolveInitialAuthStep({ hasValidSavedSession: false, localOwnerSetupComplete: true }),
    'login'
  );
  assert.equal(
    resolveInitialAuthStep({ hasValidSavedSession: true, localOwnerSetupComplete: false }),
    'fingerprint'
  );
  assert.equal(
    resolveInitialAuthStep({ hasValidSavedSession: true, localOwnerSetupComplete: true }),
    'fingerprint'
  );
});
