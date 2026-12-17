import React, { useEffect, useState } from 'react';
import { ArrowLeft, Fingerprint, KeyRound, LogIn, RefreshCw, ShieldCheck } from 'lucide-react';
import type { DeviceSessionRecord } from '../types';
import type { ServerHealth } from '../services/syncService';
import {
  formatRemainingSessionTime,
  isSessionTokenValid,
  resolveInitialAuthStep,
  validateOwnerSetupInput,
  type AuthStep,
} from '../utils/auth';
import { BrandMark } from './BrandMark';

interface LoginScreenProps {
  ownerName: string;
  ownerEmail: string;
  localOwnerSetupComplete: boolean;
  serverOwnerSetupComplete: boolean;
  serverHealth: ServerHealth;
  savedDeviceSession: DeviceSessionRecord | null;
  biometricAvailable: boolean;
  onCompleteInitialOwnerSetup: (payload: {
    name: string;
    email: string;
    password: string;
  }) => Promise<void>;
  onOwnerPasswordLogin: (email: string, password: string) => Promise<void>;
  onCoOwnerLogin: (identifier: string, password: string) => Promise<void>;
  onUnlockWithFingerprint: () => Promise<void>;
  onUnlockWithActivePass: () => Promise<void>;
  onRetryServerConnection?: () => Promise<void>;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  ownerName,
  ownerEmail,
  localOwnerSetupComplete,
  serverOwnerSetupComplete,
  serverHealth,
  savedDeviceSession,
  biometricAvailable,
  onCompleteInitialOwnerSetup,
  onOwnerPasswordLogin,
  onCoOwnerLogin,
  onUnlockWithFingerprint,
  onUnlockWithActivePass,
  onRetryServerConnection,
}) => {
  const hasValidSavedSession = Boolean(
    savedDeviceSession && isSessionTokenValid(savedDeviceSession.expiresAt)
  );

  // Setup is allowed only when the server database is reachable.
  const canSetup = serverHealth.mongoConnected;

  const [step, setStep] = useState<AuthStep>(() =>
    resolveInitialAuthStep({ hasValidSavedSession, localOwnerSetupComplete })
  );
  const [mode, setMode] = useState<'owner' | 'coowner'>('owner');

  // Initial Setup fields (completely empty on fresh setup)
  const [setupName, setSetupName] = useState(ownerName || '');
  const [setupEmail, setSetupEmail] = useState(ownerEmail || '');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');

  // Returning Owner Sign-In fields
  const [loginOwnerEmail, setLoginOwnerEmail] = useState(ownerEmail || '');
  const [loginOwnerPassword, setLoginOwnerPassword] = useState('');

  // Co-owner Sign-In fields
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [retryingConnection, setRetryingConnection] = useState(false);
  const [error, setError] = useState('');

  const handleRetryConnectionClick = async () => {
    if (!onRetryServerConnection || retryingConnection) return;
    setRetryingConnection(true);
    try {
      await onRetryServerConnection();
    } finally {
      setRetryingConnection(false);
    }
  };

  const renderServerStatusPill = () => {
    const serverUp = serverHealth.ok;
    const mongoUp = serverHealth.mongoConnected;
    const dotClass =
      serverUp && mongoUp
        ? 'bg-[#15803D]'
        : serverUp
          ? 'bg-[#D97706]'
          : 'bg-[#B91C1C]';
    const headline =
      serverUp && mongoUp
        ? 'Server connected · MongoDB connected'
        : serverUp
          ? 'Phone server running · MongoDB not connected'
          : 'Phone server unreachable';

    return (
      <div className="rounded-xl border border-[#E6DFD1] dark:border-[#2C271F] bg-[#FAF8F4] dark:bg-[#12100D] px-3 py-2.5 text-xs space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
            <span className="font-semibold text-[#1C1915] dark:text-[#F5EFE2] truncate">
              {headline}
            </span>
          </div>
          {onRetryServerConnection && !mongoUp && (
            <button
              type="button"
              disabled={retryingConnection}
              onClick={handleRetryConnectionClick}
              className="inline-flex items-center gap-1 font-semibold text-[#875B15] dark:text-[#F2C57C] hover:underline shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${retryingConnection ? 'animate-spin' : ''}`} />
              <span>{retryingConnection ? 'Checking…' : 'Retry'}</span>
            </button>
          )}
        </div>
        {!mongoUp && serverHealth.message && (
          <p className="text-[11px] text-[#6E6557] dark:text-[#A99E8C] break-words">
            {serverHealth.message}
          </p>
        )}
      </div>
    );
  };

  useEffect(() => {
    if (ownerEmail && !setupEmail) setSetupEmail(ownerEmail);
    if (ownerEmail && !loginOwnerEmail) setLoginOwnerEmail(ownerEmail);
  }, [ownerEmail, setupEmail, loginOwnerEmail]);

  useEffect(() => {
    if (hasValidSavedSession) {
      setStep('fingerprint');
    } else {
      setStep((curr) => (curr === 'fingerprint' ? (localOwnerSetupComplete ? 'login' : 'choice') : curr));
    }
  }, [hasValidSavedSession, localOwnerSetupComplete]);

  const handleInitialSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const validationErr = validateOwnerSetupInput({
      name: setupName,
      email: setupEmail,
      password: setupPassword,
      confirmPassword: setupConfirmPassword,
    });
    if (validationErr) {
      setError(validationErr);
      return;
    }

    setSubmitting(true);
    try {
      await onCompleteInitialOwnerSetup({
        name: setupName.trim(),
        email: setupEmail.trim().toLowerCase(),
        password: setupPassword,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not complete initial setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOwnerLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!loginOwnerEmail.trim() || !loginOwnerPassword) {
      setError('Enter your owner email and password.');
      return;
    }
    setSubmitting(true);
    try {
      await onOwnerPasswordLogin(loginOwnerEmail.trim().toLowerCase(), loginOwnerPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid owner email or password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCoOwnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!identifier.trim() || !password) {
      setError('Enter your email or phone and password.');
      return;
    }
    setSubmitting(true);
    try {
      await onCoOwnerLogin(identifier.trim().toLowerCase(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFingerprintUnlockClick = async () => {
    setError('');
    setSubmitting(true);
    try {
      await onUnlockWithFingerprint();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Fingerprint verification was cancelled or failed. Try again or use password.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivePassUnlockClick = async () => {
    setError('');
    setSubmitting(true);
    try {
      await onUnlockWithActivePass();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Session expired. Please sign in with your password.');
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================================================
  // 1. ACTIVE 1-DAY TOKEN — DEVICE FINGERPRINT UNLOCK (NO PASSWORD NEEDED)
  // ============================================================================
  if (step === 'fingerprint' && hasValidSavedSession && savedDeviceSession) {
    const timeRemaining = formatRemainingSessionTime(savedDeviceSession.expiresAt);
    return (
      <div className="min-h-screen bg-[#FAF8F4] dark:bg-[#0E0D0B] text-[#1C1915] dark:text-[#F5EFE2] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-3xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex flex-col items-center">
            <BrandMark compact={false} />
            <h2 className="mt-4 text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
              Welcome back, {savedDeviceSession.name}
            </h2>
            <p className="mt-1 text-sm text-[#6E6557] dark:text-[#A99E8C] text-center">
              {savedDeviceSession.role === 'owner' ? 'Store Owner' : 'Co-owner'} ·{' '}
              {savedDeviceSession.identifier}
            </p>
            <p className="mt-2 text-xs font-medium text-[#875B15] dark:text-[#F2C57C] tabular-nums">
              1-day login token active · {timeRemaining}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[#B91C1C]/35 bg-[#FEF2F2] dark:bg-[#2A1414] px-3.5 py-2.5 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
            >
              {error}
            </div>
          )}

          <div className="space-y-3">
            {biometricAvailable ? (
              <button
                type="button"
                disabled={submitting}
                onClick={handleFingerprintUnlockClick}
                className="w-full min-h-[50px] px-4 py-3 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50"
              >
                <Fingerprint className="w-5 h-5 shrink-0" />
                <span>
                  {submitting
                    ? 'Verifying...'
                    : savedDeviceSession.biometricCredentialId
                      ? 'Unlock with Fingerprint'
                      : 'Enable Fingerprint'}
                </span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleActivePassUnlockClick}
                  className="w-full min-h-[50px] px-4 py-3 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50"
                >
                  <ShieldCheck className="w-5 h-5 shrink-0" />
                  <span>{submitting ? 'Opening...' : 'Unlock Register'}</span>
                </button>
                <p className="text-xs text-center text-[#857B6B]">
                  Device fingerprint sensor not detected on this browser. Your 1-day token stays active for {timeRemaining}.
                </p>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                setError('');
                setStep('login');
              }}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm font-medium text-[#595246] dark:text-[#C5BBA8] hover:text-[#1C1915] dark:hover:text-[#F5EFE2] whitespace-nowrap transition-colors"
            >
              Use Password
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 2. NEW DEVICE WELCOME CHOICE — LOG IN OR INITIAL STORE SETUP
  // ============================================================================
  if (step === 'choice') {
    return (
      <div className="min-h-screen bg-[#FAF8F4] dark:bg-[#0E0D0B] text-[#1C1915] dark:text-[#F5EFE2] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-3xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex flex-col items-center">
            <BrandMark compact={false} />
            <h2 className="mt-4 text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
              Welcome
            </h2>
          </div>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStep('login');
                }}
                className="w-full min-h-[50px] px-4 py-3 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <LogIn className="w-5 h-5 shrink-0" />
                <span>Log In</span>
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex-1 h-px bg-[#EDE6D8] dark:bg-[#2A251E]" />
              <span className="text-xs text-[#857B6B]">or</span>
              <div className="flex-1 h-px bg-[#EDE6D8] dark:bg-[#2A251E]" />
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                disabled={!canSetup}
                onClick={() => {
                  setError('');
                  setStep('setup');
                }}
                className="w-full min-h-[50px] px-4 py-3 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-[#FAF8F4] dark:bg-[#12100D] text-[#1C1915] dark:text-[#F5EFE2] hover:border-[#875B15] dark:hover:border-[#E8BC6E] text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors disabled:opacity-50"
              >
                <ShieldCheck className="w-5 h-5 shrink-0 text-[#875B15] dark:text-[#F2C57C]" />
                <span>Initial Store Setup</span>
              </button>
              {renderServerStatusPill()}
              {!canSetup && (
                <p className="text-xs text-center text-[#857B6B]">Connect MongoDB to set up the owner account.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 3. FIRST-RUN INITIAL STORE OWNER SETUP
  // ============================================================================
  if (step === 'setup') {
    return (
      <div className="min-h-screen bg-[#FAF8F4] dark:bg-[#0E0D0B] text-[#1C1915] dark:text-[#F5EFE2] flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-3xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setError('');
                setStep('choice');
              }}
              className="min-h-[38px] px-3 py-1.5 -ml-2 rounded-lg text-sm font-medium text-[#6E6557] dark:text-[#A99E8C] hover:text-[#1C1915] dark:hover:text-[#F5EFE2] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Back</span>
            </button>
          </div>

          <div className="flex flex-col items-center -mt-2">
            <BrandMark compact={false} />
            <h2 className="mt-4 text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
              Initial Store Setup
            </h2>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[#B91C1C]/35 bg-[#FEF2F2] dark:bg-[#2A1414] px-3.5 py-2.5 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleInitialSetupSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="setup-owner-name"
                className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1"
              >
                Owner Name
              </label>
              <input
                id="setup-owner-name"
                type="text"
                autoComplete="name"
                value={setupName}
                onChange={(e) => setSetupName(e.target.value)}
                placeholder="Yeswanth"
                required
                className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            <div>
              <label
                htmlFor="setup-owner-email"
                className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1"
              >
                Owner Email
              </label>
              <input
                id="setup-owner-email"
                type="email"
                autoComplete="email"
                value={setupEmail}
                onChange={(e) => setSetupEmail(e.target.value)}
                placeholder="owner@example.com"
                required
                className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            <div>
              <label
                htmlFor="setup-owner-password"
                className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1"
              >
                Create Password
              </label>
              <input
                id="setup-owner-password"
                type="password"
                autoComplete="new-password"
                value={setupPassword}
                onChange={(e) => setSetupPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                minLength={6}
                required
                className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            <div>
              <label
                htmlFor="setup-owner-confirm"
                className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1"
              >
                Confirm Password
              </label>
              <input
                id="setup-owner-confirm"
                type="password"
                autoComplete="new-password"
                value={setupConfirmPassword}
                onChange={(e) => setSetupConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                minLength={6}
                required
                className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50 mt-2"
            >
              <ShieldCheck className="w-5 h-5 shrink-0" />
              <span>{submitting ? 'Saving...' : 'Save & Continue'}</span>
            </button>
          </form>

          <p className="text-xs text-center text-[#857B6B]">
            Already set up your store?{' '}
            <button
              type="button"
              onClick={() => {
                setError('');
                setStep('login');
              }}
              className="font-semibold text-[#875B15] dark:text-[#F2C57C] underline underline-offset-2"
            >
              Log In
            </button>
          </p>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 4. SIGN-IN (OWNER EMAIL + PASSWORD OR CO-OWNER)
  // ============================================================================
  return (
    <div className="min-h-screen bg-[#FAF8F4] dark:bg-[#0E0D0B] text-[#1C1915] dark:text-[#F5EFE2] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-6 sm:p-8 shadow-sm space-y-6">
        {!localOwnerSetupComplete && (
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setError('');
                setStep('choice');
              }}
              className="min-h-[38px] px-3 py-1.5 -ml-2 rounded-lg text-sm font-medium text-[#6E6557] dark:text-[#A99E8C] hover:text-[#1C1915] dark:hover:text-[#F5EFE2] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Back</span>
            </button>
          </div>
        )}

        <div className={`flex flex-col items-center ${!localOwnerSetupComplete ? '-mt-2' : ''}`}>
          <BrandMark compact={false} />
        </div>

        {renderServerStatusPill()}

        {hasValidSavedSession && (
          <button
            type="button"
            onClick={() => {
              setError('');
              setStep('fingerprint');
            }}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FAF4E8] dark:bg-[#241F17] text-[#875B15] dark:text-[#F2C57C] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <Fingerprint className="w-4 h-4 shrink-0" />
            <span>{biometricAvailable ? 'Back to Fingerprint Unlock' : 'Back to 1-Day Pass'}</span>
          </button>
        )}

        {/* Role Selector */}
        <div
          className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F4EFE6] dark:bg-[#110F0D]"
          role="tablist"
          aria-label="Sign in role"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'owner'}
            onClick={() => {
              setMode('owner');
              setError('');
            }}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors ${
              mode === 'owner'
                ? 'bg-white dark:bg-[#241F17] text-[#875B15] dark:text-[#F2C57C] shadow-xs'
                : 'text-[#6E6557] dark:text-[#A99E8C]'
            }`}
          >
            Store Owner
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'coowner'}
            onClick={() => {
              setMode('coowner');
              setError('');
            }}
            className={`min-h-[44px] px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors ${
              mode === 'coowner'
                ? 'bg-white dark:bg-[#241F17] text-[#875B15] dark:text-[#F2C57C] shadow-xs'
                : 'text-[#6E6557] dark:text-[#A99E8C]'
            }`}
          >
            Co-owner
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-[#B91C1C]/35 bg-[#FEF2F2] dark:bg-[#2A1414] px-3.5 py-2.5 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
          >
            {error}
          </div>
        )}

        {mode === 'owner' ? (
          <div className="space-y-4">
            <form onSubmit={handleOwnerLoginSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="login-owner-email"
                  className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1"
                >
                  Owner Email
                </label>
                <input
                  id="login-owner-email"
                  type="email"
                  autoComplete="username"
                  value={loginOwnerEmail}
                  onChange={(e) => setLoginOwnerEmail(e.target.value)}
                  placeholder="owner@example.com"
                  required
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>

              <div>
                <label
                  htmlFor="login-owner-pass"
                  className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1"
                >
                  Password
                </label>
                <input
                  id="login-owner-pass"
                  type="password"
                  autoComplete="current-password"
                  value={loginOwnerPassword}
                  onChange={(e) => setLoginOwnerPassword(e.target.value)}
                  placeholder="Enter owner password"
                  required
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50"
              >
                <ShieldCheck className="w-5 h-5 shrink-0" />
                <span>{submitting ? 'Signing in...' : 'Sign In as Owner'}</span>
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-4">
            <form onSubmit={handleCoOwnerSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="login-coowner-id"
                  className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1"
                >
                  Email or Phone
                </label>
                <input
                  id="login-coowner-id"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter email or phone"
                  required
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>

              <div>
                <label
                  htmlFor="login-coowner-pass"
                  className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1"
                >
                  Password
                </label>
                <input
                  id="login-coowner-pass"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  required
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50"
              >
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>{submitting ? 'Signing in...' : 'Sign In as Co-owner'}</span>
              </button>
            </form>
          </div>
        )}

        {!localOwnerSetupComplete && !serverOwnerSetupComplete && (
          <p className="text-xs text-center text-[#857B6B]">
            {canSetup && 'First time here? '}
            {canSetup && <button
              type="button"
              onClick={() => {
                setError('');
                setStep('setup');
              }}
              className="font-semibold text-[#875B15] dark:text-[#F2C57C] underline underline-offset-2"
            >
              Initial Store Setup
            </button>}
            {!canSetup && 'MongoDB connection required for setup.'}
          </p>
        )}
      </div>
    </div>
  );
};
