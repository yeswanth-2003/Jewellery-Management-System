import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  ChevronRight,
  ClipboardList,
  Cloud,
  Coins,
  Fingerprint,
  Lock,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Percent,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Sun,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  ActiveSession,
  AuditLogEntry,
  CoOwnerAccount,
  LedgerEntry,
  MetalType,
  ModulePermissions,
  MonthlySubsidySummary,
  OrderRecord,
  Party,
  PersonAccessLevel,
  RepairRecord,
  SettingsSubView,
  StoreSettings,
} from '../types';
import type { ServerHealth } from '../services/syncService';
import {
  calculate22kGoldRate,
  computeMonthlySubsidyDashboard,
  DEFAULT_GOLD_22K_MULTIPLIER_PERCENT,
  formatINR,
  getPersonAccessLevel,
  permissionsForAccessLevel,
} from '../utils/ledger';
import { formatRemainingSessionTime } from '../utils/auth';
import { BrandMark } from './BrandMark';
import { PWAInstallButton } from './PWAInstallButton';
import { SearchableSelect } from './SearchableSelect';

interface SettingsViewProps {
  activeSubView: SettingsSubView;
  onSelectSubView: (sub: SettingsSubView) => void;
  settings: StoreSettings;
  session: ActiveSession;
  coowners: CoOwnerAccount[];
  auditLog: AuditLogEntry[];
  entries: LedgerEntry[];
  monthlySubsidies: MonthlySubsidySummary[];
  parties: Party[];
  orders: OrderRecord[];
  repairs: RepairRecord[];
  serverHealth: ServerHealth;
  pendingCount: number;
  syncing: boolean;
  theme: 'light' | 'dark' | 'system';
  onSetTheme: (theme: 'light' | 'dark' | 'system') => void;
  onSaveRatesAndPurities: (updated: Partial<StoreSettings>) => Promise<void>;
  onAddCoOwner: (payload: {
    name: string;
    identifier: string;
    password: string;
    permissions: ModulePermissions;
  }) => Promise<void>;
  onUpdateCoOwner: (
    id: string,
    payload: {
      permissions?: ModulePermissions;
      active?: boolean;
      newPassword?: string;
    }
  ) => Promise<void>;
  onChangeOwnerPassword: (payload: {
    currentPassword: string;
    newPassword: string;
    email?: string;
  }) => Promise<void>;
  biometricAvailable: boolean;
  biometricEnabled: boolean;
  sessionExpiresAt?: string;
  onEnableFingerprint: () => Promise<void>;
  onLockSession: () => void;
  onSignOut: () => Promise<void> | void;
  onVoidEntry: (entryId: string) => Promise<void>;
  onSyncNow: () => Promise<void>;
  onReplayOpeningVideo: () => void;
}

const DEFAULT_COOWNER_ACCESS: PersonAccessLevel = 'write';

const SUBVIEW_TITLES: Record<Exclude<SettingsSubView, 'menu'>, string> = {
  account: 'Account & Backup',
  rates: 'Metal Rates & Purities',
  coowners: 'Co-owners & Permissions',
  subsidised: 'Subsidised Amounts',
  activity: 'Activity Log',
  appearance: 'Appearance & App',
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  activeSubView,
  onSelectSubView,
  settings,
  session,
  coowners,
  auditLog,
  entries,
  monthlySubsidies,
  parties,
  orders,
  repairs,
  serverHealth,
  pendingCount,
  syncing,
  theme,
  onSetTheme,
  onSaveRatesAndPurities,
  onAddCoOwner,
  onUpdateCoOwner,
  onChangeOwnerPassword,
  biometricAvailable,
  biometricEnabled,
  sessionExpiresAt,
  onEnableFingerprint,
  onLockSession,
  onSignOut,
  onVoidEntry,
  onSyncNow,
  onReplayOpeningVideo,
}) => {
  const isOwner = session.role === 'owner';

  const monthlySubsidyData = useMemo(
    () => computeMonthlySubsidyDashboard(entries, monthlySubsidies),
    [entries, monthlySubsidies]
  );
  const partyById = useMemo(() => new Map(parties.map((p) => [p.id, p])), [parties]);
  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const repairById = useMemo(() => new Map(repairs.map((r) => [r.id, r])), [repairs]);

  // Manual Rates form
  const [goldRate, setGoldRate] = useState(String(settings.goldRatePer10g || ''));
  const [gold22kPct, setGold22kPct] = useState(
    String(settings.gold22kMultiplierPercent ?? DEFAULT_GOLD_22K_MULTIPLIER_PERCENT)
  );
  const [silverRate, setSilverRate] = useState(String(settings.silverRatePerKg || ''));
  const [ratesSavedMsg, setRatesSavedMsg] = useState('');

  // Add Purity grade form
  const [newPurityMetal, setNewPurityMetal] = useState<MetalType>('silver');
  const [newPurityLabel, setNewPurityLabel] = useState('');
  const [newPurityPct, setNewPurityPct] = useState('');

  // Owner password update state
  const [showOwnerPassForm, setShowOwnerPassForm] = useState(false);
  const [ownerCurrPass, setOwnerCurrPass] = useState('');
  const [ownerNewPass, setOwnerNewPass] = useState('');
  const [ownerPassMsg, setOwnerPassMsg] = useState('');
  const [ownerPassError, setOwnerPassError] = useState('');

  // Add Co-owner modal
  const [coModalOpen, setCoModalOpen] = useState(false);
  const [coName, setCoName] = useState('');
  const [coIdentifier, setCoIdentifier] = useState('');
  const [coPassword, setCoPassword] = useState('');
  const [coAccess, setCoAccess] = useState<PersonAccessLevel>(DEFAULT_COOWNER_ACCESS);
  const [coError, setCoError] = useState('');

  // Reset password state
  const [resetTarget, setResetTarget] = useState<CoOwnerAccount | null>(null);
  const [resetPass, setResetPass] = useState('');

  const handleSaveRates = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPct = Number(gold22kPct);
    const validPct =
      Number.isFinite(parsedPct) && parsedPct > 0 && parsedPct <= 100
        ? Math.round(parsedPct * 100) / 100
        : DEFAULT_GOLD_22K_MULTIPLIER_PERCENT;
    await onSaveRatesAndPurities({
      goldRatePer10g: Math.max(0, Number(goldRate) || 0),
      gold22kMultiplierPercent: validPct,
      silverRatePerKg: Math.max(0, Number(silverRate) || 0),
    });
    setGold22kPct(String(validPct));
    setRatesSavedMsg('Rates updated');
    window.setTimeout(() => setRatesSavedMsg(''), 2500);
  };

  const handleAddPurity = async (e: React.FormEvent) => {
    e.preventDefault();
    const pct = Number(newPurityPct);
    if (!newPurityLabel.trim() || !Number.isFinite(pct) || pct <= 0 || pct > 100) return;
    const entry = {
      id: `${newPurityMetal}-${Date.now()}`,
      label: newPurityLabel.trim(),
      percent: Math.round(pct * 100) / 100,
    };
    if (newPurityMetal === 'gold') {
      await onSaveRatesAndPurities({ goldPurities: [...settings.goldPurities, entry] });
    } else {
      await onSaveRatesAndPurities({ silverPurities: [...settings.silverPurities, entry] });
    }
    setNewPurityLabel('');
    setNewPurityPct('');
  };

  const handleCreateCoOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    setCoError('');
    if (!coName.trim() || !coIdentifier.trim() || coPassword.length < 4) {
      setCoError('Name, email/phone, and password (at least 4 characters) are required.');
      return;
    }
    try {
      await onAddCoOwner({
        name: coName.trim(),
        identifier: coIdentifier.trim().toLowerCase(),
        password: coPassword,
        permissions: permissionsForAccessLevel(coAccess),
      });
      setCoModalOpen(false);
      setCoName('');
      setCoIdentifier('');
      setCoPassword('');
      setCoAccess(DEFAULT_COOWNER_ACCESS);
    } catch (err) {
      setCoError(err instanceof Error ? err.message : 'Unable to add co-owner');
    }
  };

  const rate22kPreview =
    settings.goldRatePer10g > 0
      ? calculate22kGoldRate(
          settings.goldRatePer10g,
          settings.gold22kMultiplierPercent ?? DEFAULT_GOLD_22K_MULTIPLIER_PERCENT
        )
      : 0;

  const activeCoOwnerCount = coowners.filter((c) => c.active).length;

  // Enforce owner-only guard if a co-owner somehow lands on an owner sub-view
  const resolvedSubView: SettingsSubView =
    !isOwner &&
    (activeSubView === 'rates' ||
      activeSubView === 'coowners' ||
      activeSubView === 'subsidised' ||
      activeSubView === 'activity')
      ? 'menu'
      : activeSubView;

  const menuItems: Array<{
    key: Exclude<SettingsSubView, 'menu'>;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    ownerOnly?: boolean;
  }> = [
    {
      key: 'account',
      title: 'Account & Cloud Sync',
      subtitle: `${session.name} (${session.role}) · ${serverHealth.mongoConnected ? 'Cloud backup on' : 'On-device storage'}`,
      icon: UserCheck,
    },
    {
      key: 'rates',
      title: 'Metal Rates & Purities',
      subtitle:
        settings.goldRatePer10g > 0
          ? `24K ${formatINR(settings.goldRatePer10g)} · 22K ${formatINR(rate22kPreview)} · Silver ${formatINR(settings.silverRatePerKg)}/kg`
          : 'Configure 24K gold, 22K %, silver rate, and purity lists',
      icon: Coins,
      ownerOnly: true,
    },
    {
      key: 'coowners',
      title: 'Co-owners & Permissions',
      subtitle: `${activeCoOwnerCount} active ${activeCoOwnerCount === 1 ? 'co-owner' : 'co-owners'} · Read or Write access per person`,
      icon: Shield,
      ownerOnly: true,
    },
    {
      key: 'subsidised',
      title: 'Subsidised Amounts',
      subtitle: `${monthlySubsidyData.currentMonth.label}: ${formatINR(
        monthlySubsidyData.currentMonth.totalAmount
      )} · ${monthlySubsidyData.currentMonth.billCount} ${
        monthlySubsidyData.currentMonth.billCount === 1 ? 'bill' : 'bills'
      }`,
      icon: Percent,
      ownerOnly: true,
    },
    {
      key: 'activity',
      title: 'Activity Log',
      subtitle: `${auditLog.length} recent ${auditLog.length === 1 ? 'event' : 'events'} · Append-only store history`,
      icon: ClipboardList,
      ownerOnly: true,
    },
    {
      key: 'appearance',
      title: 'Appearance & App',
      subtitle: `Theme: ${theme === 'system' ? 'Device' : theme === 'dark' ? 'Dark' : 'Light'} · Opening video & app install`,
      icon: Palette,
    },
  ];

  const visibleMenuItems = menuItems.filter((item) => !item.ownerOnly || isOwner);

  // ============================================================================
  // 1. SETTINGS HUB MENU (Redirects to 6 dedicated sub-dashboards)
  // ============================================================================
  if (resolvedSubView === 'menu') {
    return (
      <div className="space-y-5">
        <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 flex items-center justify-between gap-4">
          <BrandMark compact />
          <div className="text-right min-w-0">
            <div className="text-sm font-semibold text-[#1C1915] dark:text-[#F5EFE2] truncate">
              {session.name}
            </div>
            <div className="text-xs text-[#6E6557] dark:text-[#A99E8C] truncate">
              {session.role === 'owner' ? 'Store Owner' : 'Co-owner'} · {session.identifier}
            </div>
          </div>
        </section>

        <nav
          aria-label="Settings sections"
          className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] divide-y divide-[#F0EAE0] dark:divide-[#26221B] overflow-hidden"
        >
          {visibleMenuItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelectSubView(item.key)}
                className="w-full min-h-[68px] px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#FAF8F4] dark:hover:bg-[#1E1B16] transition-colors"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#FAF4E8] dark:bg-[#241F17] text-[#875B15] dark:text-[#F2C57C] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-base font-semibold text-[#1C1915] dark:text-[#F5EFE2] truncate">
                      {item.title}
                    </div>
                    <div className="text-xs text-[#6E6557] dark:text-[#A99E8C] truncate tabular-nums">
                      {item.subtitle}
                    </div>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-[#857B6B] shrink-0" />
              </button>
            );
          })}
        </nav>
      </div>
    );
  }

  // ============================================================================
  // SHARED SUB-DASHBOARD HEADER BAR
  // ============================================================================
  const subViewHeader = (
    <div className="flex items-center justify-between gap-3">
      <button
        type="button"
        onClick={() => onSelectSubView('menu')}
        className="min-h-[44px] px-3 -ml-3 rounded-xl text-sm font-semibold text-[#875B15] dark:text-[#F2C57C] hover:bg-[#FAF4E8] dark:hover:bg-[#241F17] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
      >
        <ArrowLeft className="w-4 h-4" />
        Settings
      </button>
      <span className="text-sm font-semibold text-[#6E6557] dark:text-[#A99E8C] truncate">
        {SUBVIEW_TITLES[resolvedSubView]}
      </span>
    </div>
  );

  // ============================================================================
  // SUB-DASHBOARD 1: ACCOUNT & CLOUD SYNC
  // ============================================================================
  if (resolvedSubView === 'account') {
    return (
      <div className="space-y-5">
        {subViewHeader}

        <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                Account & Cloud Sync
              </h2>
              <p className="text-sm text-[#6E6557] dark:text-[#A99E8C]">
                Signed in as <strong>{session.name}</strong> ({session.role}) · {session.identifier}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onLockSession}
                className="min-h-[44px] px-4 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm font-semibold text-[#1C1915] dark:text-[#F5EFE2] hover:border-[#875B15] dark:hover:border-[#E8BC6E] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Lock className="w-4 h-4" />
                Lock App
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[44px] px-4 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm font-semibold text-[#1C1915] dark:text-[#F5EFE2] hover:border-[#B91C1C]/60 hover:text-[#B91C1C] dark:hover:text-[#FCA5A5] inline-flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </div>

          <div className="divide-y divide-[#F0EAE0] dark:divide-[#26221B] border-t border-[#F0EAE0] dark:border-[#26221B]">
            {/* 1-Day DB Session Token & Device Fingerprint Unlock */}
            <div className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <Fingerprint
                  className={`w-5 h-5 shrink-0 mt-0.5 ${
                    biometricEnabled
                      ? 'text-[#15803D] dark:text-[#4ADE80]'
                      : 'text-[#875B15] dark:text-[#E8BC6E]'
                  }`}
                />
                <div className="text-sm">
                  <div className="font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                    1-Day Login Token & Device Fingerprint
                  </div>
                  <div className="text-[#6E6557] dark:text-[#A99E8C]">
                    {sessionExpiresAt
                      ? `Token saved in database (${formatRemainingSessionTime(sessionExpiresAt)}). `
                      : 'Token saved in database for 24 hours. '}
                    {biometricEnabled
                      ? 'Fingerprint unlock is active on this device.'
                      : biometricAvailable
                        ? 'Enable fingerprint unlock to skip your password during the 24-hour window.'
                        : 'Unlock without password on this device until the 24-hour token expires.'}
                  </div>
                </div>
              </div>
              {biometricAvailable && !biometricEnabled && (
                <button
                  type="button"
                  onClick={() => void onEnableFingerprint()}
                  className="min-h-[42px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold whitespace-nowrap shrink-0"
                >
                  Enable Fingerprint
                </button>
              )}
            </div>
            {/* Stored Owner Credentials in Database */}
            {isOwner && (
              <div className="py-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <UserCheck className="w-5 h-5 text-[#15803D] dark:text-[#4ADE80] shrink-0 mt-0.5" />
                    <div className="text-sm">
                      <div className="font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                        {settings.ownerSetupComplete || serverHealth.ownerSetupComplete
                          ? 'Owner Login Saved in Database'
                          : 'Owner Password Not Set Yet'}
                      </div>
                      <div className="text-[#6E6557] dark:text-[#A99E8C]">
                        Owner email: <span className="font-medium text-[#1C1915] dark:text-[#F5EFE2]">{settings.ownerEmail}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowOwnerPassForm((v) => !v);
                      setOwnerPassError('');
                      setOwnerPassMsg('');
                    }}
                    className="min-h-[42px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm font-medium text-[#1C1915] dark:text-[#F5EFE2] whitespace-nowrap shrink-0"
                  >
                    {showOwnerPassForm ? 'Close' : 'Update Password'}
                  </button>
                </div>

                {ownerPassMsg && (
                  <p className="text-xs font-medium text-[#15803D] dark:text-[#4ADE80]">{ownerPassMsg}</p>
                )}

                {showOwnerPassForm && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setOwnerPassError('');
                      setOwnerPassMsg('');
                      if (ownerNewPass.length < 6) {
                        setOwnerPassError('New password must be at least 6 characters.');
                        return;
                      }
                      try {
                        await onChangeOwnerPassword({
                          currentPassword: ownerCurrPass,
                          newPassword: ownerNewPass,
                        });
                        setOwnerCurrPass('');
                        setOwnerNewPass('');
                        setShowOwnerPassForm(false);
                        setOwnerPassMsg('Owner password updated and saved in database.');
                      } catch (err) {
                        setOwnerPassError(err instanceof Error ? err.message : 'Could not update password.');
                      }
                    }}
                    className="rounded-xl bg-[#FAF8F4] dark:bg-[#12100D] border border-[#E6DFD1] dark:border-[#2C271F] p-4 space-y-3"
                  >
                    {ownerPassError && (
                      <div className="text-xs text-[#B91C1C] dark:text-[#FCA5A5]">{ownerPassError}</div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {settings.ownerPasswordHash && (
                        <div>
                          <label htmlFor="owner-curr-pass" className="block text-xs font-medium text-[#595246] dark:text-[#B5AB99] mb-1">
                            Current password
                          </label>
                          <input
                            id="owner-curr-pass"
                            type="password"
                            value={ownerCurrPass}
                            onChange={(e) => setOwnerCurrPass(e.target.value)}
                            required
                            className="w-full min-h-[42px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] px-3 text-sm"
                          />
                        </div>
                      )}
                      <div>
                        <label htmlFor="owner-new-pass" className="block text-xs font-medium text-[#595246] dark:text-[#B5AB99] mb-1">
                          New password (min 6 chars)
                        </label>
                        <input
                          id="owner-new-pass"
                          type="password"
                          minLength={6}
                          value={ownerNewPass}
                          onChange={(e) => setOwnerNewPass(e.target.value)}
                          required
                          className="w-full min-h-[42px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] px-3 text-sm"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold whitespace-nowrap"
                    >
                      Save Password
                    </button>
                  </form>
                )}
              </div>
            )}

            {/* On-device backend and optional cloud backup */}
            <div className="pt-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Cloud className="w-5 h-5 text-[#875B15] dark:text-[#E8BC6E] shrink-0 mt-0.5" />
                  <div className="text-sm">
                    <div className="font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                      {serverHealth.mongoConnected ? 'Cloud backup connected' : 'On-device storage active'}
                    </div>
                    <div className="text-[#6E6557] dark:text-[#A99E8C]">
                      {pendingCount > 0
                        ? `${pendingCount} unsynced ${pendingCount === 1 ? 'entry' : 'entries'} · saved on this device`
                        : serverHealth.mongoConnected
                          ? 'All entries backed up.'
                          : 'Saved on this device.'}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={syncing || !serverHealth.mongoConnected}
                  onClick={onSyncNow}
                  className="min-h-[44px] px-4 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#1B1814] text-sm font-medium text-[#1C1915] dark:text-[#F5EFE2] inline-flex items-center justify-center gap-2 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                  {syncing ? 'Syncing...' : 'Sync Now'}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // ============================================================================
  // SUB-DASHBOARD 2: METAL RATES & PURITIES (Owner Only)
  // ============================================================================
  if (resolvedSubView === 'rates') {
    return (
      <div className="space-y-5">
        {subViewHeader}

        <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 sm:p-6 space-y-4">
          <div>
            <h2 className="text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
              Gold & Silver Rates (Manual Reference)
            </h2>
            <p className="text-sm text-[#6E6557] dark:text-[#A99E8C]">
              Used only to show estimated rupee value beside metal balances. Never changes ledger entries.
            </p>
          </div>

          <form onSubmit={handleSaveRates} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label htmlFor="set-gold-rate" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Gold 24K Pure per 10 g (₹)
                </label>
                <input
                  id="set-gold-rate"
                  type="number"
                  min="0"
                  value={goldRate}
                  onChange={(e) => setGoldRate(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>

              <div>
                <label htmlFor="set-gold-22k-pct" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  22K Gold multiplier (% of pure)
                </label>
                <input
                  id="set-gold-22k-pct"
                  type="number"
                  step="0.1"
                  min="1"
                  max="100"
                  value={gold22kPct}
                  onChange={(e) => setGold22kPct(e.target.value)}
                  placeholder="91.6"
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>

              <div>
                <label htmlFor="set-silver-rate" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Silver rate per kg (₹)
                </label>
                <input
                  id="set-silver-rate"
                  type="number"
                  min="0"
                  value={silverRate}
                  onChange={(e) => setSilverRate(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#F0EAE0] dark:border-[#26221B]">
              <div className="text-sm text-[#595246] dark:text-[#C5BBA8]">
                Calculated 22K Gold rate per 10 g:{' '}
                <strong className="font-mono tabular-nums text-[#875B15] dark:text-[#F2C57C]">
                  {Number(goldRate) > 0
                    ? formatINR(
                        calculate22kGoldRate(
                          Number(goldRate),
                          Number(gold22kPct) || DEFAULT_GOLD_22K_MULTIPLIER_PERCENT
                        )
                      )
                    : 'Not set'}
                </strong>
                <span className="ml-1.5 text-xs text-[#6E6557] dark:text-[#A99E8C]">
                  ({Number(gold22kPct) || DEFAULT_GOLD_22K_MULTIPLIER_PERCENT}% of pure)
                </span>
              </div>

              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold whitespace-nowrap"
              >
                {ratesSavedMsg || 'Save Rates'}
              </button>
            </div>
          </form>
        </section>

        <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 sm:p-6 space-y-4">
          <h2 className="text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
            Gold & Silver Purity Lists
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <div className="text-sm font-semibold text-[#875B15] dark:text-[#F2C57C]">Gold Purities</div>
              <ul className="divide-y divide-[#F0EAE0] dark:divide-[#26221B] text-sm">
                {settings.goldPurities.map((g) => (
                  <li key={g.id} className="py-2 flex justify-between text-[#3D372E] dark:text-[#D5CBB8]">
                    <span>{g.label}</span>
                    <span className="font-mono tabular-nums text-[#6E6557] dark:text-[#A99E8C]">{g.percent}%</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-1.5">
              <div className="text-sm font-semibold text-[#5C6168] dark:text-[#CBD1D8]">Silver Purities</div>
              <ul className="divide-y divide-[#F0EAE0] dark:divide-[#26221B] text-sm">
                {settings.silverPurities.map((s) => (
                  <li key={s.id} className="py-2 flex justify-between text-[#3D372E] dark:text-[#D5CBB8]">
                    <span>{s.label}</span>
                    <span className="font-mono tabular-nums text-[#6E6557] dark:text-[#A99E8C]">{s.percent}%</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <form onSubmit={handleAddPurity} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 pt-4 border-t border-[#F0EAE0] dark:border-[#26221B]">
            <SearchableSelect
              ariaLabel="New purity metal"
              value={newPurityMetal}
              options={[
                { value: 'gold', label: 'Gold' },
                { value: 'silver', label: 'Silver' },
              ]}
              onChange={(val) => val && setNewPurityMetal(val as MetalType)}
              placeholder="Type Gold or Silver..."
              compact
            />
            <input
              type="text"
              aria-label="New purity grade label"
              value={newPurityLabel}
              onChange={(e) => setNewPurityLabel(e.target.value)}
              placeholder="Label (e.g. Shop 85%)"
              className="min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3 text-sm text-[#1C1915] dark:text-[#F5EFE2]"
            />
            <input
              type="number"
              aria-label="New purity percentage"
              step="0.1"
              min="1"
              max="100"
              value={newPurityPct}
              onChange={(e) => setNewPurityPct(e.target.value)}
              placeholder="Purity %"
              className="min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3 text-sm font-mono text-[#1C1915] dark:text-[#F5EFE2]"
            />
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl border border-[#875B15] dark:border-[#E8BC6E] text-[#875B15] dark:text-[#E8BC6E] text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add Grade
            </button>
          </form>
        </section>
      </div>
    );
  }

  // ============================================================================
  // SUB-DASHBOARD 3: CO-OWNERS & PERMISSIONS (Owner Only)
  // ============================================================================
  if (resolvedSubView === 'coowners') {
    return (
      <div className="space-y-5">
        {subViewHeader}

        <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                Co-owners & Permissions
              </h2>
              <p className="text-sm text-[#6E6557] dark:text-[#A99E8C]">
                Add co-owners with email or phone and set Read or Write access. Disabling is soft so past entries stay attributed.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setCoError('');
                setCoModalOpen(true);
              }}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              Add Co-owner
            </button>
          </div>

          {coowners.length === 0 ? (
            <p className="text-sm text-[#6E6557] dark:text-[#A99E8C]">No co-owners added yet.</p>
          ) : (
            <div className="divide-y divide-[#F0EAE0] dark:divide-[#26221B] border-t border-[#F0EAE0] dark:border-[#26221B]">
              {coowners.map((co) => {
                const accessLevel = getPersonAccessLevel(co.permissions);
                return (
                  <div
                    key={co.id}
                    className={`py-5 first:pt-4 last:pb-0 space-y-3 ${!co.active ? 'opacity-60' : ''}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-base font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                          {co.name}
                          {!co.active && (
                            <span className="ml-1.5 text-xs font-normal text-[#857B6B]">· Disabled</span>
                          )}
                        </div>
                        <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">{co.identifier}</div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(co);
                            setResetPass('');
                          }}
                          className="min-h-[40px] px-3 rounded-lg border border-[#DFD6C6] dark:border-[#332E25] text-xs font-medium text-[#3D372E] dark:text-[#D5CBB8] whitespace-nowrap"
                        >
                          Reset Password
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateCoOwner(co.id, { active: !co.active })}
                          className="min-h-[40px] px-3 rounded-lg border border-[#DFD6C6] dark:border-[#332E25] text-xs font-medium text-[#3D372E] dark:text-[#D5CBB8] whitespace-nowrap"
                        >
                          {co.active ? 'Disable' : 'Re-enable'}
                        </button>
                      </div>
                    </div>

                    {/* Person-level Read / Write access control */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">
                        <span className="font-medium text-[#3D372E] dark:text-[#D5CBB8]">Access:</span>{' '}
                        {accessLevel === 'write'
                          ? 'Can view and record entries across all sections'
                          : 'Can view all sections (read only)'}
                      </div>
                      <div
                        className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F4EFE6] dark:bg-[#110F0D] w-full sm:w-64 shrink-0"
                        role="group"
                        aria-label={`Access level for ${co.name}`}
                      >
                        {(
                          [
                            { value: 'read', label: 'Read' },
                            { value: 'write', label: 'Write' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={accessLevel === opt.value}
                            onClick={() =>
                              onUpdateCoOwner(co.id, {
                                permissions: permissionsForAccessLevel(opt.value),
                              })
                            }
                            className={`min-h-[38px] rounded-lg text-sm font-medium transition-colors ${
                              accessLevel === opt.value
                                ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                                : 'text-[#6E6557] dark:text-[#A99E8C] hover:text-[#1C1915] dark:hover:text-[#F5EFE2]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Add Co-owner Modal */}
        {coModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-coowner-title"
          >
            <form
              onSubmit={handleCreateCoOwner}
              className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F] p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 id="add-coowner-title" className="text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                  Add Co-owner
                </h3>
                <button
                  type="button"
                  onClick={() => setCoModalOpen(false)}
                  aria-label="Close co-owner form"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6E6557]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {coError && (
                <div className="rounded-xl border border-[#B91C1C]/40 bg-[#FEF2F2] dark:bg-[#2A1414] px-3.5 py-2.5 text-sm text-[#B91C1C] dark:text-[#FCA5A5]">
                  {coError}
                </div>
              )}

              <div>
                <label htmlFor="co-name" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Name *
                </label>
                <input
                  id="co-name"
                  type="text"
                  value={coName}
                  onChange={(e) => setCoName(e.target.value)}
                  required
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>

              <div>
                <label htmlFor="co-id" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Email or Phone *
                </label>
                <input
                  id="co-id"
                  type="text"
                  value={coIdentifier}
                  onChange={(e) => setCoIdentifier(e.target.value)}
                  placeholder="Enter email or phone number"
                  required
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>

              <div>
                <label htmlFor="co-pass" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Password *
                </label>
                <input
                  id="co-pass"
                  type="password"
                  minLength={4}
                  value={coPassword}
                  onChange={(e) => setCoPassword(e.target.value)}
                  required
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>

              <div className="space-y-2">
                <div className="text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8]">
                  Access level
                </div>
                <div
                  className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F4EFE6] dark:bg-[#110F0D]"
                  role="group"
                  aria-label="Co-owner access level"
                >
                  {(
                    [
                      { value: 'read', label: 'Read', desc: 'View only' },
                      { value: 'write', label: 'Write', desc: 'View & add entries' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={coAccess === opt.value}
                      onClick={() => setCoAccess(opt.value)}
                      className={`min-h-[46px] px-3 py-2 rounded-lg text-left transition-colors ${
                        coAccess === opt.value
                          ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                          : 'text-[#595246] dark:text-[#B5AB99] hover:text-[#1C1915] dark:hover:text-[#F5EFE2]'
                      }`}
                    >
                      <div className="text-sm font-semibold">{opt.label}</div>
                      <div
                        className={`text-xs ${
                          coAccess === opt.value
                            ? 'text-white/85 dark:text-[#12100C]/80'
                            : 'text-[#857B6B] dark:text-[#8E8474]'
                        }`}
                      >
                        {opt.desc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCoModalOpen(false)}
                  className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm sm:text-base font-medium whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold whitespace-nowrap"
                >
                  Save Co-owner
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Reset Co-owner Password Modal */}
        {resetTarget && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reset-pass-title"
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (resetPass.length < 4) return;
                await onUpdateCoOwner(resetTarget.id, { newPassword: resetPass });
                setResetTarget(null);
              }}
              className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F] p-5 sm:p-6 space-y-4"
            >
              <h3 id="reset-pass-title" className="text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                Reset Password for {resetTarget.name}
              </h3>
              <input
                type="password"
                aria-label="New password"
                minLength={4}
                value={resetPass}
                onChange={(e) => setResetPass(e.target.value)}
                placeholder="New password (min 4 chars)"
                required
                className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
              />
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm font-medium whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold whitespace-nowrap"
                >
                  Save Password
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // SUB-DASHBOARD 4: MONTHLY SUBSIDISED AMOUNTS (Owner Only — Current Month at Top)
  // ============================================================================
  if (resolvedSubView === 'subsidised') {
    const { currentMonth, pastMonths } = monthlySubsidyData;

    return (
      <div className="space-y-6">
        {subViewHeader}

        {/* PINNED TOP: Current Month Subsidised (Full Customer Breakdown) */}
        <section
          aria-label="Current month subsidised amounts"
          className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[#875B15] dark:text-[#F2C57C]">
                Current Month
              </div>
              <h2 className="text-xl font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                {currentMonth.label}
              </h2>
              <p className="text-xs text-[#6E6557] dark:text-[#A99E8C] mt-0.5 tabular-nums">
                {currentMonth.billCount} {currentMonth.billCount === 1 ? 'bill' : 'bills'} subsidised · Customer details kept until month end
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">Month Subsidised</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#875B15] dark:text-[#F2C57C]">
                {formatINR(currentMonth.totalAmount)}
              </div>
            </div>
          </div>

          {currentMonth.entries.length === 0 ? (
            <p className="text-sm text-[#6E6557] dark:text-[#A99E8C] pt-3 border-t border-[#F0EAE0] dark:border-[#26221B]">
              No subsidised amounts recorded in {currentMonth.label} yet.
            </p>
          ) : (
            <ul className="divide-y divide-[#F0EAE0] dark:divide-[#26221B] border-t border-[#F0EAE0] dark:border-[#26221B]">
              {currentMonth.entries.map((entry) => {
                const party = partyById.get(entry.partyId);
                const linkedLabel =
                  entry.linkedType === 'order' && entry.linkedId
                    ? `Order: ${orderById.get(entry.linkedId)?.description || entry.linkedId}`
                    : entry.linkedType === 'repair' && entry.linkedId
                      ? `Repair: ${repairById.get(entry.linkedId)?.description || entry.linkedId}`
                      : 'General balance';
                return (
                  <li
                    key={entry.id}
                    className={`py-3.5 flex items-center justify-between gap-3 ${
                      entry.voided ? 'opacity-60' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div
                        className={`text-sm font-semibold text-[#1C1915] dark:text-[#F5EFE2] truncate ${
                          entry.voided ? 'line-through' : ''
                        }`}
                      >
                        {party?.name || 'Unknown customer'} · {linkedLabel}
                      </div>
                      <div className="text-xs text-[#6E6557] dark:text-[#A99E8C] flex flex-wrap items-center gap-x-1.5">
                        <span className="tabular-nums">{entry.entryDate}</span>
                        {entry.note && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[240px]">{entry.note}</span>
                          </>
                        )}
                        {entry.voided && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-[#875B15] dark:text-[#E8BC6E]">
                              Voided
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`text-sm font-bold font-mono tabular-nums ${
                          entry.voided
                            ? 'line-through text-[#857B6B]'
                            : 'text-[#875B15] dark:text-[#F2C57C]'
                        }`}
                      >
                        {formatINR(entry.amount)}
                      </span>
                      {!entry.voided && (
                        <button
                          type="button"
                          onClick={() => onVoidEntry(entry.id)}
                          aria-label={`Void subsidised amount for ${party?.name || 'customer'}`}
                          title="Void subsidy (restores pending balance)"
                          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#857B6B] hover:text-[#B91C1C] hover:bg-black/5 dark:hover:bg-white/10"
                        >
                          <Ban className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="text-xs text-[#857B6B] pt-2 border-t border-[#F0EAE0] dark:border-[#26221B]">
            At the start of every new month, completed months automatically condense into a monthly money total and clear customer details to keep database storage lean.
          </p>
        </section>

        {/* PAST MONTHS ARCHIVE (Newest First — Month Name, Total Money, and Bill Count Only) */}
        <section
          aria-label="Past months subsidised archive"
          className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 sm:p-6 space-y-3"
        >
          <div>
            <h3 className="text-base font-bold text-[#1C1915] dark:text-[#F5EFE2]">
              Past Months
            </h3>
            <p className="text-xs text-[#6E6557] dark:text-[#A99E8C]">
              Archived monthly totals only — customer details automatically cleared at month end.
            </p>
          </div>

          {pastMonths.length === 0 ? (
            <p className="text-sm text-[#6E6557] dark:text-[#A99E8C] pt-2 border-t border-[#F0EAE0] dark:border-[#26221B]">
              No past months archived yet. When a new month begins, the finished month&apos;s total and bill count will appear here automatically.
            </p>
          ) : (
            <ul className="divide-y divide-[#F0EAE0] dark:divide-[#26221B] border-t border-[#F0EAE0] dark:border-[#26221B]">
              {pastMonths.map((item) => (
                <li
                  key={item.id}
                  className="py-3.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                      {item.label}
                    </div>
                    <div className="text-xs text-[#6E6557] dark:text-[#A99E8C] tabular-nums">
                      {item.billCount} {item.billCount === 1 ? 'bill' : 'bills'} subsidised
                    </div>
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-[#875B15] dark:text-[#F2C57C] shrink-0">
                    {formatINR(item.totalAmount)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  // ============================================================================
  // SUB-DASHBOARD 5: ACTIVITY LOG (Owner Only)
  // ============================================================================
  if (resolvedSubView === 'activity') {
    return (
      <div className="space-y-5">
        {subViewHeader}

        <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 sm:p-6 space-y-3">
          <div>
            <h2 className="text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
              Activity Log
            </h2>
            <p className="text-xs text-[#6E6557] dark:text-[#A99E8C]">
              Append-only audit trail showing who created, updated, or voided store records.
            </p>
          </div>
          {auditLog.length === 0 ? (
            <p className="text-sm text-[#6E6557] dark:text-[#A99E8C] pt-2 border-t border-[#F0EAE0] dark:border-[#26221B]">
              No activity recorded yet.
            </p>
          ) : (
            <ul className="divide-y divide-[#F0EAE0] dark:divide-[#26221B] border-t border-[#F0EAE0] dark:border-[#26221B]">
              {auditLog.slice(0, 60).map((item) => (
                <li key={item.id} className="py-3 text-sm flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[#1C1915] dark:text-[#F5EFE2]">{item.summary}</span>
                  <span className="text-xs text-[#6E6557] dark:text-[#A99E8C] tabular-nums whitespace-nowrap">
                    {item.userName} · {new Date(item.timestamp).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  // ============================================================================
  // SUB-DASHBOARD 6: APPEARANCE & APP
  // ============================================================================
  return (
    <div className="space-y-5">
      {subViewHeader}

      <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#1C1915] dark:text-[#F5EFE2]">Appearance</h2>
            <p className="text-sm text-[#6E6557] dark:text-[#A99E8C]">
              Follows your device theme or switch manually.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F0EAE0] dark:bg-[#110F0D]">
            {(
              [
                ['light', 'Light', Sun],
                ['dark', 'Dark', Moon],
                ['system', 'Device', Monitor],
              ] as const
            ).map(([val, label, Icon]) => (
              <button
                key={val}
                type="button"
                onClick={() => onSetTheme(val)}
                className={`min-h-[42px] px-3.5 rounded-lg text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
                  theme === val
                    ? 'bg-white dark:bg-[#242019] text-[#1C1915] dark:text-[#F5EFE2] shadow-xs'
                    : 'text-[#6E6557] dark:text-[#A99E8C]'
                }`}
              >
                <Icon className="w-4 h-4" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-5 border-t border-[#F0EAE0] dark:border-[#26221B] flex flex-col sm:flex-row items-center justify-between gap-5">
          <BrandMark compact={false} className="scale-90 origin-center sm:origin-left" />
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-2.5">
            <button
              type="button"
              onClick={onReplayOpeningVideo}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm font-medium text-[#1C1915] dark:text-[#F5EFE2] inline-flex items-center gap-2 hover:border-[#A97624] dark:hover:border-[#E8BC6E] whitespace-nowrap"
            >
              <Play className="w-4 h-4 shrink-0 text-[#875B15] dark:text-[#E8BC6E]" />
              Replay Intro Video
            </button>
            <PWAInstallButton />
          </div>
        </div>
      </section>
    </div>
  );
};
