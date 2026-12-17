import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Ban, ChevronDown, ChevronUp, X } from 'lucide-react';
import type {
  LedgerEntry,
  OrderRecord,
  Party,
  PaymentMode,
  RepairRecord,
} from '../types';
import {
  computeOrderPendingBalance,
  computeRepairPendingBalance,
  formatINR,
  getPendingItemsForParty,
  roundRupees,
  todayIsoDate,
} from '../utils/ledger';
import { PartyPicker, type InlineNewPartyDraft } from './PartyPicker';
import { SearchableSelect, type SearchableOption } from './SearchableSelect';

interface CashViewProps {
  entries: LedgerEntry[];
  parties: Party[];
  orders: OrderRecord[];
  repairs: RepairRecord[];
  canWrite: boolean;
  onCreateCashEntry: (payload: {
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
  }) => Promise<void>;
  onVoidEntry: (entryId: string) => Promise<void>;
  onOpenParty: (partyId: string) => void;
}

type DateFilter = 'today' | '7days' | 'all' | 'custom';

export const CashView: React.FC<CashViewProps> = ({
  entries,
  parties,
  orders,
  repairs,
  canWrite,
  onCreateCashEntry,
  onVoidEntry,
  onOpenParty,
}) => {
  const today = todayIsoDate();
  const [dateFilter, setDateFilter] = useState<DateFilter>('today');
  const [customDate, setCustomDate] = useState(today);
  const [activeForm, setActiveForm] = useState<'credit' | 'debit' | null>(null);

  // Form state
  const [entryDate, setEntryDate] = useState(today);
  const [selectedPartyId, setSelectedPartyId] = useState('');
  const [newPartyDraft, setNewPartyDraft] = useState<InlineNewPartyDraft | null>(null);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<PaymentMode>('cash');
  const [showMore, setShowMore] = useState(false);
  const [linkedRef, setLinkedRef] = useState('');
  const [applySubsidy, setApplySubsidy] = useState(false);
  const [subsidyInput, setSubsidyInput] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const partyById = useMemo(() => {
    const map = new Map<string, Party>();
    for (const p of parties) map.set(p.id, p);
    return map;
  }, [parties]);

  const selectedParty = useMemo(
    () => (selectedPartyId ? partyById.get(selectedPartyId) || null : null),
    [selectedPartyId, partyById]
  );

  // Dynamic options strictly scoped to the selected person's orders & repairs
  // (Credit -> strictly pending orders & repairs for THIS person only; never everyone's)
  const linkedMetaByRef = useMemo(() => {
    const meta = new Map<string, { partyId: string; pendingAmount: number }>();
    for (const o of orders) {
      const status = computeOrderPendingBalance(o, entries);
      meta.set(`order:${o.id}`, { partyId: o.partyId, pendingAmount: status.pendingAmount });
    }
    for (const r of repairs) {
      const status = computeRepairPendingBalance(r, entries);
      meta.set(`repair:${r.id}`, { partyId: r.partyId, pendingAmount: status.pendingAmount });
    }
    return meta;
  }, [orders, repairs, entries]);

  const againstOptions = useMemo<SearchableOption[]>(() => {
    if (!selectedPartyId || newPartyDraft) return [];
    const list: SearchableOption[] = [];
    const isCredit = activeForm === 'credit';

    if (isCredit) {
      const { pendingOrders, pendingRepairs } = getPendingItemsForParty(
        selectedPartyId,
        orders,
        repairs,
        entries
      );

      for (const { order: o, status: pending } of pendingOrders) {
        list.push({
          value: `order:${o.id}`,
          label: `Order: ${o.description}`,
          sublabel: [
            pending.pendingAmount > 0
              ? `Pending ${formatINR(pending.pendingAmount)}`
              : 'Open balance',
            `Due ${o.dueDate}`,
          ]
            .filter(Boolean)
            .join(' · '),
          keywords: `${o.description} ${o.metal} ${o.purity} ${pending.pendingAmount} ${o.dueDate}`,
        });
      }

      for (const { repair: r, status: pending } of pendingRepairs) {
        list.push({
          value: `repair:${r.id}`,
          label: `Repair: ${r.description}`,
          sublabel: [
            pending.pendingAmount > 0
              ? `Pending ${formatINR(pending.pendingAmount)}`
              : 'Pending charge',
            r.issue,
          ]
            .filter(Boolean)
            .join(' · '),
          keywords: `${r.description} ${r.issue} ${pending.pendingAmount}`,
        });
      }

      return list;
    }

    for (const o of orders) {
      if (o.partyId !== selectedPartyId) continue;
      list.push({
        value: `order:${o.id}`,
        label: `Order: ${o.description}`,
        sublabel: `${o.status.replace('_', ' ')} · Due ${o.dueDate}`,
        keywords: `${o.description} ${o.metal} ${o.purity} ${o.dueDate}`,
      });
    }

    for (const r of repairs) {
      if (r.partyId !== selectedPartyId) continue;
      list.push({
        value: `repair:${r.id}`,
        label: `Repair: ${r.description}`,
        sublabel: `${r.status.replace('_', ' ')} · ${r.issue}`,
        keywords: `${r.description} ${r.issue}`,
      });
    }

    return list;
  }, [activeForm, orders, repairs, entries, selectedPartyId, newPartyDraft]);

  const cashEntries = useMemo(() => {
    const sevenDaysAgoDate = new Date();
    sevenDaysAgoDate.setDate(sevenDaysAgoDate.getDate() - 6);
    const sevenDaysIso = sevenDaysAgoDate.toISOString().slice(0, 10);

    return entries
      .filter((e) => e.kind === 'cash')
      .filter((e) => {
        if (dateFilter === 'today') return e.entryDate === today;
        if (dateFilter === '7days') return e.entryDate >= sevenDaysIso;
        if (dateFilter === 'custom') return e.entryDate === customDate;
        return true;
      })
      .sort((a, b) => (b.entryDate + b.createdAt).localeCompare(a.entryDate + a.createdAt));
  }, [entries, dateFilter, customDate, today]);

  const totals = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;
    for (const e of cashEntries) {
      if (e.voided) continue;
      if (e.direction === 'received') totalIn += e.amount;
      else totalOut += e.amount;
    }
    return {
      totalIn: roundRupees(totalIn),
      totalOut: roundRupees(totalOut),
      net: roundRupees(totalIn - totalOut),
    };
  }, [cashEntries]);

  const selectedLinkedPending = useMemo(() => {
    if (activeForm !== 'credit' || !linkedRef) return 0;
    return linkedMetaByRef.get(linkedRef)?.pendingAmount || 0;
  }, [activeForm, linkedRef, linkedMetaByRef]);

  const shortfallAmount = useMemo(() => {
    const numAmt = Number(amount) || 0;
    if (selectedLinkedPending > 0 && numAmt > 0 && numAmt < selectedLinkedPending) {
      return roundRupees(selectedLinkedPending - numAmt);
    }
    return 0;
  }, [selectedLinkedPending, amount]);

  const openForm = (type: 'credit' | 'debit') => {
    setActiveForm(type);
    setEntryDate(today);
    setSelectedPartyId('');
    setNewPartyDraft(null);
    setAmount('');
    setMode('cash');
    setShowMore(false);
    setLinkedRef('');
    setApplySubsidy(false);
    setSubsidyInput('');
    setNote('');
    setFormError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      setFormError('Enter a valid amount greater than zero.');
      return;
    }

    if (!selectedPartyId && !newPartyDraft) {
      setFormError(
        activeForm === 'credit'
          ? 'Choose who you received money from, or add a new party.'
          : 'Choose who you paid, or add a new party.'
      );
      return;
    }

    if (newPartyDraft && (!newPartyDraft.name.trim() || !newPartyDraft.phone.trim())) {
      setFormError('Enter both name and phone number for the new party.');
      return;
    }

    let linkedType: 'none' | 'order' | 'repair' = 'none';
    let linkedId: string | undefined;
    if (linkedRef.startsWith('order:')) {
      linkedType = 'order';
      linkedId = linkedRef.slice(6);
    } else if (linkedRef.startsWith('repair:')) {
      linkedType = 'repair';
      linkedId = linkedRef.slice(7);
    }

    const parsedSubsidy = applySubsidy ? Number(subsidyInput) || 0 : 0;
    const subsidyAmount =
      activeForm === 'credit' && shortfallAmount > 0 && parsedSubsidy > 0
        ? roundRupees(Math.min(parsedSubsidy, shortfallAmount))
        : undefined;

    setSaving(true);
    try {
      await onCreateCashEntry({
        direction: activeForm === 'credit' ? 'received' : 'gave',
        entryDate,
        partyId: selectedPartyId,
        newParty: newPartyDraft,
        amount: roundRupees(numAmount),
        mode,
        linkedType,
        linkedId,
        subsidyAmount,
        note: note.trim() || undefined,
      });
      setActiveForm(null);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Two Large Options: Credit & Debit (MVP Spec Section 5.1) */}
      {canWrite ? (
        <div className="grid grid-cols-2 gap-3.5 sm:gap-5">
          <button
            type="button"
            onClick={() => openForm('credit')}
            className="flex flex-col items-start justify-between rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 sm:p-6 min-h-[112px] hover:border-[#15803D] dark:hover:border-[#4ADE80] active:scale-[0.99] transition-all text-left"
          >
            <div className="w-10 h-10 rounded-xl bg-[#ECFDF3] dark:bg-[#10261A] text-[#15803D] dark:text-[#4ADE80] flex items-center justify-center">
              <ArrowDownLeft className="w-5 h-5" />
            </div>
            <div className="mt-3">
              <div className="text-lg font-bold text-[#15803D] dark:text-[#4ADE80]">Credit</div>
              <div className="text-sm text-[#6E6557] dark:text-[#A99E8C]">Money coming in</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => openForm('debit')}
            className="flex flex-col items-start justify-between rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 sm:p-6 min-h-[112px] hover:border-[#B91C1C] dark:hover:border-[#F87171] active:scale-[0.99] transition-all text-left"
          >
            <div className="w-10 h-10 rounded-xl bg-[#FEF2F2] dark:bg-[#2A1414] text-[#B91C1C] dark:text-[#F87171] flex items-center justify-center">
              <ArrowUpRight className="w-5 h-5" />
            </div>
            <div className="mt-3">
              <div className="text-lg font-bold text-[#B91C1C] dark:text-[#F87171]">Debit</div>
              <div className="text-sm text-[#6E6557] dark:text-[#A99E8C]">Money going out</div>
            </div>
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-[#E6DFD1] dark:border-[#2C271F] bg-[#FAF6EE] dark:bg-[#191612] px-4 py-3 text-sm text-[#6E6557] dark:text-[#A99E8C]">
          View-only access for Cash. Contact the store owner to add entries.
        </div>
      )}

      {/* Running Total & Date Filter */}
      <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F4EFE6] dark:bg-[#110F0D]">
            {(
              [
                ['today', 'Today'],
                ['7days', '7 Days'],
                ['all', 'All'],
                ['custom', 'Date'],
              ] as Array<[DateFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDateFilter(key)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  dateFilter === key
                    ? 'bg-white dark:bg-[#231F19] text-[#1C1915] dark:text-[#F5EFE2] shadow-xs'
                    : 'text-[#6E6557] dark:text-[#A99E8C] hover:text-[#1C1915] dark:hover:text-[#F5EFE2]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {dateFilter === 'custom' && (
            <input
              type="date"
              aria-label="Filter cash by date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="min-h-[42px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3 text-sm text-[#1C1915] dark:text-[#F5EFE2]"
            />
          )}
        </div>

        <div className="grid grid-cols-3 gap-3 border-t border-[#F0EAE0] dark:border-[#26221B] pt-4">
          <div>
            <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">Received</div>
            <div className="mt-0.5 text-base sm:text-xl font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
              {formatINR(totals.totalIn)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">Paid</div>
            <div className="mt-0.5 text-base sm:text-xl font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171]">
              {formatINR(totals.totalOut)}
            </div>
          </div>
          <div>
            <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">Net</div>
            <div
              className={`mt-0.5 text-base sm:text-xl font-bold font-mono tabular-nums ${
                totals.net > 0
                  ? 'text-[#15803D] dark:text-[#4ADE80]'
                  : totals.net < 0
                    ? 'text-[#B91C1C] dark:text-[#F87171]'
                    : 'text-[#1C1915] dark:text-[#F5EFE2]'
              }`}
            >
              {totals.net >= 0 ? '+' : ''}
              {formatINR(totals.net)}
            </div>
          </div>
        </div>
      </section>

      {/* Cash Entries List */}
      <section aria-label="Cash entries" className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] overflow-hidden">
        {cashEntries.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <p className="text-base font-medium text-[#1C1915] dark:text-[#F5EFE2]">
              No cash entries for this period
            </p>
            <p className="text-sm text-[#6E6557] dark:text-[#A99E8C]">
              Tap Credit or Debit above to record money coming in or going out.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#F0EAE0] dark:divide-[#26221B]">
            {cashEntries.map((entry) => {
              const party = partyById.get(entry.partyId);
              const isCredit = entry.direction === 'received';
              return (
                <li
                  key={entry.id}
                  className={`px-4 sm:px-5 py-4 flex items-center justify-between gap-3 ${
                    entry.voided ? 'opacity-60' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => party && onOpenParty(party.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className={`text-base font-semibold text-[#1C1915] dark:text-[#F5EFE2] truncate ${entry.voided ? 'line-through' : ''}`}>
                      {party ? party.name : 'Unknown party'}
                    </div>
                    <div className="mt-0.5 text-sm text-[#6E6557] dark:text-[#A99E8C] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span>{isCredit ? 'Credit' : 'Debit'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="uppercase">{entry.mode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{entry.entryDate}</span>
                      {entry.note && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[220px]">{entry.note}</span>
                        </>
                      )}
                      {entry.voided && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#875B15] dark:text-[#E8BC6E]">Voided</span>
                        </>
                      )}
                    </div>
                  </button>

                  <div className="flex items-center gap-3 shrink-0">
                    <div
                      className={`text-base sm:text-lg font-bold font-mono tabular-nums ${
                        entry.voided
                          ? 'line-through text-[#857B6B]'
                          : isCredit
                            ? 'text-[#15803D] dark:text-[#4ADE80]'
                            : 'text-[#B91C1C] dark:text-[#F87171]'
                      }`}
                    >
                      {isCredit ? '+' : '-'}
                      {formatINR(entry.amount)}
                    </div>

                    {canWrite && !entry.voided && (
                      <button
                        type="button"
                        onClick={() => onVoidEntry(entry.id)}
                        aria-label={`Void cash entry for ${party?.name || 'party'}`}
                        title="Mark entry as Void (kept in history)"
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
      </section>

      {/* Credit / Debit Entry Sheet Modal */}
      {activeForm && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cash-form-title"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F] p-5 sm:p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3
                  id="cash-form-title"
                  className={`text-xl font-bold ${
                    activeForm === 'credit'
                      ? 'text-[#15803D] dark:text-[#4ADE80]'
                      : 'text-[#B91C1C] dark:text-[#F87171]'
                  }`}
                >
                  {activeForm === 'credit' ? 'Credit — Money In' : 'Debit — Money Out'}
                </h3>
                <p className="text-sm text-[#6E6557] dark:text-[#A99E8C]">
                  Updates the party&apos;s balance immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveForm(null)}
                aria-label="Close cash form"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6E6557] hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="rounded-xl border border-[#B91C1C]/40 bg-[#FEF2F2] dark:bg-[#2A1414] px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]">
                {formError}
              </div>
            )}

            <PartyPicker
              id="cash-party-picker"
              label={activeForm === 'credit' ? 'Received from' : 'Paid to'}
              parties={parties}
              defaultNewType={activeForm === 'credit' ? 'customer' : 'dealer'}
              selectedPartyId={selectedPartyId}
              newPartyDraft={newPartyDraft}
              onSelectParty={(nextPartyId) => {
                setSelectedPartyId(nextPartyId);
                if (linkedRef) {
                  const meta = linkedMetaByRef.get(linkedRef);
                  if (!nextPartyId || !meta || meta.partyId !== nextPartyId) {
                    setLinkedRef('');
                    setApplySubsidy(false);
                    setSubsidyInput('');
                  }
                }
              }}
              onChangeNewPartyDraft={(draft) => {
                setNewPartyDraft(draft);
                if (draft) {
                  setLinkedRef('');
                  setApplySubsidy(false);
                  setSubsidyInput('');
                }
              }}
              placeholder="Type customer, worker or dealer name..."
            />

            <div>
              <label htmlFor="cash-amount" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1.5">
                Amount (₹) *
              </label>
              <input
                id="cash-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setAmount(nextVal);
                  if (applySubsidy && selectedLinkedPending > 0) {
                    const num = Number(nextVal) || 0;
                    const nextShortfall =
                      num > 0 && num < selectedLinkedPending
                        ? roundRupees(selectedLinkedPending - num)
                        : 0;
                    setSubsidyInput(nextShortfall > 0 ? String(nextShortfall) : '');
                  }
                }}
                placeholder="0"
                className="w-full min-h-[50px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-4 py-3 text-xl font-mono tabular-nums font-semibold text-[#1C1915] dark:text-[#F5EFE2] focus:outline-none focus:border-[#875B15] dark:focus:border-[#E8BC6E]"
                required
              />
            </div>

            <div>
              <span className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1.5">
                Mode
              </span>
              <div className="grid grid-cols-3 gap-2">
                {(['cash', 'upi', 'bank'] as PaymentMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`min-h-[44px] rounded-xl text-sm font-semibold uppercase transition-colors ${
                      mode === m
                        ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                        : 'border border-[#DFD6C6] dark:border-[#332E25] text-[#4C453A] dark:text-[#C5BBA8] hover:border-[#A97624]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {activeForm === 'credit' && (
              <div className="space-y-3">
                <SearchableSelect
                  id="cash-against-credit"
                  label={
                    selectedParty
                      ? `Received against (${selectedParty.name}'s pending orders & repairs)`
                      : 'Received against (pending orders & repairs)'
                  }
                  disabled={!selectedPartyId || Boolean(newPartyDraft)}
                  value={linkedRef}
                  options={againstOptions}
                  onChange={(nextRef) => {
                    setLinkedRef(nextRef);
                    setApplySubsidy(false);
                    setSubsidyInput('');
                    if (nextRef) {
                      const meta = linkedMetaByRef.get(nextRef);
                      if (meta && !amount && meta.pendingAmount > 0) {
                        setAmount(String(meta.pendingAmount));
                      }
                    }
                  }}
                  clearable
                  clearLabel="Old balance / General"
                  placeholder={
                    newPartyDraft
                      ? 'New person has no pending orders or repairs'
                      : !selectedPartyId
                        ? 'Select a person above first...'
                        : againstOptions.length > 0
                          ? `Search ${selectedParty?.name || 'their'} pending orders or repairs...`
                          : 'No pending orders or repairs (Old balance / General)'
                  }
                  emptyMessage={
                    selectedParty
                      ? `No pending orders or repairs for ${selectedParty.name}`
                      : 'Select a person above to view their pending orders or repairs'
                  }
                />

                {shortfallAmount > 0 && (
                  <div className="rounded-xl border border-[#E6DFD1] dark:border-[#2C271F] bg-[#FAF8F4] dark:bg-[#12100D] p-3.5 space-y-2.5">
                    <label className="flex items-start gap-2.5 cursor-pointer text-sm text-[#1C1915] dark:text-[#F5EFE2]">
                      <input
                        id="cash-subsidy-toggle"
                        type="checkbox"
                        checked={applySubsidy}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setApplySubsidy(checked);
                          setSubsidyInput(checked ? String(shortfallAmount) : '');
                        }}
                        className="mt-0.5 h-4 w-4 accent-[#875B15]"
                      />
                      <span>
                        Subsidise remaining{' '}
                        <strong className="font-mono">{formatINR(shortfallAmount)}</strong>{' '}
                        (out of {formatINR(selectedLinkedPending)} pending)
                      </span>
                    </label>

                    {applySubsidy && (
                      <div>
                        <label
                          htmlFor="cash-subsidy-amt"
                          className="block text-xs font-medium text-[#595246] dark:text-[#B5AB99] mb-1"
                        >
                          Subsidised amount (₹) — shown only in Settings
                        </label>
                        <input
                          id="cash-subsidy-amt"
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="1"
                          max={shortfallAmount}
                          value={subsidyInput}
                          onChange={(e) => setSubsidyInput(e.target.value)}
                          className="w-full min-h-[40px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] px-3 text-sm font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Optional fields collapsed under "More" (MVP Spec Section 8) */}
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              aria-expanded={showMore}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-[#875B15] dark:text-[#E8BC6E] min-h-[40px] py-2 whitespace-nowrap"
            >
              {showMore ? <ChevronUp className="w-4 h-4 shrink-0" /> : <ChevronDown className="w-4 h-4 shrink-0" />}
              {showMore ? 'Hide options' : 'More options'}
            </button>

            {showMore && (
              <div className="space-y-4 pt-1 border-t border-[#F0EAE0] dark:border-[#26221B]">
                <div>
                  <label htmlFor="cash-date" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1.5">
                    Date
                  </label>
                  <input
                    id="cash-date"
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                  />
                </div>

                {activeForm === 'debit' && (
                  <SearchableSelect
                    id="cash-against"
                    label="Against (optional)"
                    disabled={!selectedPartyId || Boolean(newPartyDraft)}
                    value={linkedRef}
                    options={againstOptions}
                    onChange={setLinkedRef}
                    clearable
                    clearLabel="Old balance / General"
                    placeholder={
                      !selectedPartyId
                        ? 'Select a person above first...'
                        : 'Type order or repair...'
                    }
                    emptyMessage="No matching orders or repairs for this person"
                  />
                )}

                <div>
                  <label htmlFor="cash-note" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1.5">
                    Note
                  </label>
                  <input
                    id="cash-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Optional note..."
                    className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                  />
                </div>
              </div>
            )}

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setActiveForm(null)}
                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm sm:text-base font-medium text-[#4C453A] dark:text-[#C5BBA8] whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold hover:bg-[#6E490F] dark:hover:bg-[#F2C57C] disabled:opacity-60 whitespace-nowrap transition-colors"
              >
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
