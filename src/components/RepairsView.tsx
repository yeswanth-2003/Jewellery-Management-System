import React, { useMemo, useState } from 'react';
import { Banknote, CheckCircle2, Pencil, Plus, X } from 'lucide-react';
import type {
  LedgerEntry,
  MetalType,
  Party,
  PaymentMode,
  RepairRecord,
  RepairStatus,
  StoreSettings,
} from '../types';
import { computeRepairPendingBalance, formatINR, roundRupees, todayIsoDate } from '../utils/ledger';
import { PartyPicker, type InlineNewPartyDraft } from './PartyPicker';
import { SearchableSelect } from './SearchableSelect';

interface RepairsViewProps {
  repairs: RepairRecord[];
  entries: LedgerEntry[];
  parties: Party[];
  settings: StoreSettings;
  canWrite: boolean;
  isOwner: boolean;
  onCreateRepair: (payload: {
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
  }) => Promise<void>;
  onUpdateRepairStatus: (repairId: string, status: RepairStatus, workerId?: string) => Promise<void>;
  onUpdateRepairCharge: (repairId: string, newCharge: number) => Promise<void>;
  onCollectRepairCharge: (
    repairId: string,
    amount: number,
    mode: PaymentMode,
    subsidyAmount?: number
  ) => Promise<void>;
  onOpenParty: (partyId: string) => void;
}

const STATUS_LABELS: Record<RepairStatus, string> = {
  received: 'Received',
  in_repair: 'In repair',
  ready: 'Ready',
  returned: 'Returned',
};

const STATUS_FLOW: RepairStatus[] = ['received', 'in_repair', 'ready', 'returned'];

export const RepairsView: React.FC<RepairsViewProps> = ({
  repairs,
  entries,
  parties,
  settings,
  canWrite,
  isOwner,
  onCreateRepair,
  onUpdateRepairStatus,
  onUpdateRepairCharge,
  onCollectRepairCharge,
  onOpenParty,
}) => {
  const [filter, setFilter] = useState<'pending' | RepairStatus | 'all'>('pending');
  const [modalOpen, setModalOpen] = useState(false);

  // Form state
  const [partyId, setPartyId] = useState('');
  const [newParty, setNewParty] = useState<InlineNewPartyDraft | null>(null);
  const [description, setDescription] = useState('');
  const [issue, setIssue] = useState('');
  const [metal, setMetal] = useState<MetalType>('gold');
  const [purity, setPurity] = useState(settings.goldPurities[1]?.label || '22K (916)');
  const [dueDate, setDueDate] = useState(todayIsoDate());
  const [workerId, setWorkerId] = useState('');
  const [charge, setCharge] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  // Collect charge modal
  const [collectingRepair, setCollectingRepair] = useState<RepairRecord | null>(null);
  const [collectAmt, setCollectAmt] = useState('');
  const [collectMode, setCollectMode] = useState<PaymentMode>('cash');
  const [collectSubsidise, setCollectSubsidise] = useState(false);
  const [collectSubsidyAmt, setCollectSubsidyAmt] = useState('');

  // Owner-only Edit Price modal
  const [editingPriceRepair, setEditingPriceRepair] = useState<RepairRecord | null>(null);
  const [editPriceValue, setEditPriceValue] = useState('');
  const [editPriceError, setEditPriceError] = useState('');

  const partyById = useMemo(() => {
    const map = new Map<string, Party>();
    for (const p of parties) map.set(p.id, p);
    return map;
  }, [parties]);

  const workers = useMemo(
    () => parties.filter((p) => p.type === 'worker' && !p.hidden),
    [parties]
  );

  const filtered = useMemo(() => {
    return repairs
      .filter((r) => {
        if (filter === 'all') return true;
        if (filter === 'pending') return r.status !== 'returned';
        return r.status === filter;
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [repairs, filter]);

  const openModal = () => {
    setPartyId('');
    setNewParty(null);
    setDescription('');
    setIssue('');
    setMetal('gold');
    setPurity(settings.goldPurities[1]?.label || settings.goldPurities[0]?.label || '22K (916)');
    const d = new Date();
    d.setDate(d.getDate() + 2);
    setDueDate(d.toISOString().slice(0, 10));
    setWorkerId('');
    setCharge('');
    setNotes('');
    setError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!partyId && !newParty) {
      setError('Select a customer or create one inline.');
      return;
    }
    if (newParty && (!newParty.name.trim() || !newParty.phone.trim())) {
      setError('Enter both name and phone for the new customer.');
      return;
    }
    if (!description.trim() || !issue.trim()) {
      setError('Enter both the item description and repair issue.');
      return;
    }

    await onCreateRepair({
      partyId,
      newParty,
      description: description.trim(),
      issue: issue.trim(),
      metal,
      purity,
      receivedDate: todayIsoDate(),
      dueDate,
      workerId: workerId || undefined,
      charge: roundRupees(Math.max(0, Number(charge) || 0)),
      notes: notes.trim() || undefined,
    });
    setModalOpen(false);
  };

  const collectingPendingAmount = useMemo(() => {
    if (!collectingRepair) return 0;
    return computeRepairPendingBalance(collectingRepair, entries).pendingAmount;
  }, [collectingRepair, entries]);

  const collectShortfall = useMemo(() => {
    const amt = Number(collectAmt) || 0;
    if (collectingPendingAmount > 0 && amt > 0 && amt < collectingPendingAmount) {
      return roundRupees(collectingPendingAmount - amt);
    }
    return 0;
  }, [collectingPendingAmount, collectAmt]);

  const handleCollectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectingRepair) return;
    const amt = Number(collectAmt);
    if (!Number.isFinite(amt) || amt <= 0) return;
    const parsedSub = collectSubsidise ? Number(collectSubsidyAmt) || 0 : 0;
    const finalSubsidy =
      collectShortfall > 0 && parsedSub > 0
        ? roundRupees(Math.min(parsedSub, collectShortfall))
        : undefined;
    await onCollectRepairCharge(collectingRepair.id, roundRupees(amt), collectMode, finalSubsidy);
    setCollectingRepair(null);
  };

  const editingPriceStatus = useMemo(() => {
    if (!editingPriceRepair) return null;
    return computeRepairPendingBalance(editingPriceRepair, entries);
  }, [editingPriceRepair, entries]);

  const handleEditPriceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPriceRepair || !isOwner) return;
    setEditPriceError('');
    const parsed = Number(editPriceValue);
    if (editPriceValue.trim() === '' || !Number.isFinite(parsed) || parsed < 0) {
      setEditPriceError('Enter a valid price (₹0 or more).');
      return;
    }
    await onUpdateRepairCharge(editingPriceRepair.id, roundRupees(parsed));
    setEditingPriceRepair(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F0EAE0] dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F]">
          {(
            [
              ['pending', 'Pending'],
              ['received', 'Received'],
              ['in_repair', 'In repair'],
              ['ready', 'Ready'],
              ['returned', 'Returned'],
              ['all', 'All'],
            ] as Array<[typeof filter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                filter === key
                  ? 'bg-white dark:bg-[#242019] text-[#1C1915] dark:text-[#F5EFE2] shadow-xs'
                  : 'text-[#6E6557] dark:text-[#A99E8C] hover:text-[#1C1915] dark:hover:text-[#F5EFE2]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={openModal}
            className="min-h-[46px] px-4 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Repair
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-8 text-center text-base text-[#6E6557] dark:text-[#A99E8C]">
          No repairs match this filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((repair) => {
            const customer = partyById.get(repair.partyId);
            const worker = repair.workerId ? partyById.get(repair.workerId) : undefined;
            const pending = computeRepairPendingBalance(repair, entries);
            return (
              <article
                key={repair.id}
                className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="text-base font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                      {repair.description}
                    </h3>
                    <span className="text-xs font-semibold text-[#875B15] dark:text-[#F2C57C] whitespace-nowrap">
                      {STATUS_LABELS[repair.status]}
                    </span>
                  </div>

                  <p className="text-sm text-[#3D372E] dark:text-[#D5CBB8]">{repair.issue}</p>

                  <div className="text-sm text-[#6E6557] dark:text-[#A99E8C] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    {customer && (
                      <button
                        type="button"
                        onClick={() => onOpenParty(customer.id)}
                        className="font-medium text-[#1C1915] dark:text-[#F5EFE2] hover:underline"
                      >
                        {customer.name}
                      </button>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      {repair.metal === 'gold' ? 'Gold' : 'Silver'} {repair.purity}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Promised {repair.dueDate}</span>
                    {worker && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{worker.name}</span>
                      </>
                    )}
                  </div>

                  <div className="text-sm font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
                    <span className="font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                      {pending.totalCharge > 0 ? `Charge: ${formatINR(pending.totalCharge)}` : 'Charge: Not set'}
                    </span>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPriceRepair(repair);
                          setEditPriceValue(repair.charge > 0 ? String(repair.charge) : '');
                          setEditPriceError('');
                        }}
                        aria-label={`Edit price for ${repair.description}`}
                        className="font-sans min-h-[32px] px-2.5 rounded-lg border border-[#DFD6C6] dark:border-[#332E25] hover:border-[#875B15] dark:hover:border-[#E8BC6E] text-xs font-semibold text-[#875B15] dark:text-[#F2C57C] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                      >
                        <Pencil className="w-3 h-3" />
                        {repair.charge > 0 ? 'Edit Price' : 'Set Price'}
                      </button>
                    )}
                    {pending.totalPaid > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#15803D] dark:text-[#4ADE80]">
                          Paid {formatINR(pending.totalPaid)}
                        </span>
                      </>
                    )}
                    {pending.hasPendingBalance && pending.pendingAmount > 0 ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#B91C1C] dark:text-[#F87171]">
                          Pending {formatINR(pending.pendingAmount)}
                        </span>
                      </>
                    ) : !pending.hasPendingBalance ? (
                      <span className="inline-flex items-center gap-1 font-sans text-xs font-semibold text-[#15803D] dark:text-[#4ADE80]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Settled
                      </span>
                    ) : null}
                  </div>
                </div>

                {canWrite && (
                  <div className="pt-3 border-t border-[#F0EAE0] dark:border-[#26221B] flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-[180px] flex-1">
                      <SearchableSelect
                        ariaLabel={`Repair status for ${repair.description}`}
                        value={repair.status}
                        options={STATUS_FLOW.map((st) => ({
                          value: st,
                          label: `Status: ${STATUS_LABELS[st]}`,
                          keywords: `${st} ${STATUS_LABELS[st]}`,
                        }))}
                        onChange={(val) =>
                          val && onUpdateRepairStatus(repair.id, val as RepairStatus, repair.workerId)
                        }
                        placeholder="Type status..."
                        compact
                      />
                    </div>

                    {pending.hasPendingBalance && (
                      <button
                        type="button"
                        onClick={() => {
                          setCollectingRepair(repair);
                          setCollectAmt(String(pending.pendingAmount || repair.charge || ''));
                          setCollectMode('cash');
                          setCollectSubsidise(false);
                          setCollectSubsidyAmt('');
                        }}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Banknote className="w-4 h-4" />
                        Collect Charge
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* New Repair Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-repair-title"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 id="new-repair-title" className="text-xl font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                Log Repair Item
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close repair form"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6E6557]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {error && (
              <div className="rounded-xl border border-[#B91C1C]/40 bg-[#FEF2F2] dark:bg-[#2A1414] px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]">
                {error}
              </div>
            )}

            <PartyPicker
              id="repair-customer-picker"
              label="Customer"
              parties={parties}
              allowedTypes={['customer']}
              defaultNewType="customer"
              selectedPartyId={partyId}
              newPartyDraft={newParty}
              onSelectParty={setPartyId}
              onChangeNewPartyDraft={setNewParty}
              placeholder="Search or add customer..."
            />

            <div>
              <label htmlFor="rep-desc" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                Item description *
              </label>
              <input
                id="rep-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. 22K Chain / Silver Anklet"
                required
                className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            <div>
              <label htmlFor="rep-issue" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                Repair issue *
              </label>
              <input
                id="rep-issue"
                type="text"
                value={issue}
                onChange={(e) => setIssue(e.target.value)}
                placeholder="e.g. Clasp solder and polish"
                required
                className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['gold', 'silver'] as MetalType[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMetal(m);
                    const list = m === 'gold' ? settings.goldPurities : settings.silverPurities;
                    setPurity(list[1]?.label || list[0]?.label || '');
                  }}
                  className={`min-h-[44px] rounded-xl text-sm font-semibold capitalize ${
                    metal === m
                      ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                      : 'border border-[#DFD6C6] dark:border-[#332E25] text-[#4C453A] dark:text-[#C5BBA8]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <SearchableSelect
                id="rep-purity"
                label="Purity"
                required
                value={purity}
                options={(metal === 'gold' ? settings.goldPurities : settings.silverPurities).map((g) => ({
                  value: g.label,
                  label: g.label,
                  sublabel: `${g.percent}%`,
                  keywords: `${g.label} ${g.percent}`,
                }))}
                onChange={setPurity}
                placeholder="Type purity e.g. 22K, 925..."
              />
              <div>
                <label htmlFor="rep-charge" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Est. charge (₹)
                </label>
                <input
                  id="rep-charge"
                  type="number"
                  min="0"
                  value={charge}
                  onChange={(e) => setCharge(e.target.value)}
                  placeholder="0"
                  className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="rep-due" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Promised date
                </label>
                <input
                  id="rep-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>
              <SearchableSelect
                id="rep-worker"
                label="Assigned worker"
                value={workerId}
                options={workers.map((w) => ({
                  value: w.id,
                  label: w.name,
                  sublabel: [w.workerRole, w.phone].filter(Boolean).join(' · '),
                  keywords: `${w.name} ${w.workerRole || ''} ${w.phone}`,
                }))}
                onChange={setWorkerId}
                clearable
                clearLabel="Assign later"
                placeholder="Type worker name..."
                emptyMessage="No matching workers"
              />
            </div>

            <div>
              <label htmlFor="rep-notes" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                Notes (optional)
              </label>
              <input
                id="rep-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm sm:text-base font-medium text-[#4C453A] dark:text-[#C5BBA8] whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold whitespace-nowrap"
              >
                Save Repair
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Collect Repair Charge Modal (creates linked Credit entry in Cash) */}
      {collectingRepair && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="collect-repair-title"
        >
          <form
            onSubmit={handleCollectSubmit}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F] p-5 sm:p-6 space-y-4"
          >
            <h3 id="collect-repair-title" className="text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
              Collect Repair Charge
            </h3>
            <p className="text-sm text-[#6E6557] dark:text-[#A99E8C]">
              Pending for {collectingRepair.description}:{' '}
              <strong className="font-mono text-[#1C1915] dark:text-[#F5EFE2]">
                {formatINR(collectingPendingAmount)}
              </strong>
            </p>
            <div>
              <label htmlFor="col-amt" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                Amount collected (₹) *
              </label>
              <input
                id="col-amt"
                type="number"
                min="1"
                value={collectAmt}
                onChange={(e) => {
                  setCollectAmt(e.target.value);
                  if (collectSubsidise) {
                    const nextAmt = Number(e.target.value) || 0;
                    const nextShortfall =
                      collectingPendingAmount > 0 && nextAmt > 0 && nextAmt < collectingPendingAmount
                        ? roundRupees(collectingPendingAmount - nextAmt)
                        : 0;
                    setCollectSubsidyAmt(nextShortfall > 0 ? String(nextShortfall) : '');
                  }
                }}
                required
                className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-lg font-mono tabular-nums font-semibold text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            {collectShortfall > 0 && (
              <div className="rounded-xl border border-[#E6DFD1] dark:border-[#2C271F] bg-[#FAF8F4] dark:bg-[#12100D] p-3.5 space-y-2.5">
                <label className="flex items-start gap-2.5 cursor-pointer text-sm text-[#1C1915] dark:text-[#F5EFE2]">
                  <input
                    id="col-subsidy-toggle"
                    type="checkbox"
                    checked={collectSubsidise}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setCollectSubsidise(checked);
                      setCollectSubsidyAmt(checked ? String(collectShortfall) : '');
                    }}
                    className="mt-0.5 h-4 w-4 accent-[#875B15]"
                  />
                  <span>
                    Subsidise remaining{' '}
                    <strong className="font-mono">{formatINR(collectShortfall)}</strong> to settle balance
                  </span>
                </label>

                {collectSubsidise && (
                  <div>
                    <label htmlFor="col-subsidy-amt" className="block text-xs font-medium text-[#595246] dark:text-[#B5AB99] mb-1">
                      Subsidised amount (₹) — recorded privately in Settings
                    </label>
                    <input
                      id="col-subsidy-amt"
                      type="number"
                      min="1"
                      max={collectShortfall}
                      step="0.01"
                      value={collectSubsidyAmt}
                      onChange={(e) => setCollectSubsidyAmt(e.target.value)}
                      className="w-full min-h-[40px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] px-3 text-sm font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              {(['cash', 'upi', 'bank'] as PaymentMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCollectMode(m)}
                  className={`min-h-[42px] rounded-xl text-sm font-semibold uppercase ${
                    collectMode === m
                      ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                      : 'border border-[#DFD6C6] dark:border-[#332E25] text-[#4C453A] dark:text-[#C5BBA8]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setCollectingRepair(null)}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm font-medium whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold whitespace-nowrap"
              >
                Collect & Save
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Owner-Only Edit Repair Price Modal */}
      {isOwner && editingPriceRepair && editingPriceStatus && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-repair-price-title"
        >
          <form
            onSubmit={handleEditPriceSubmit}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 id="edit-repair-price-title" className="text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                {editingPriceRepair.charge > 0 ? 'Edit Repair Price' : 'Set Repair Price'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPriceRepair(null)}
                aria-label="Close edit price modal"
                className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-[#6E6557]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1 text-sm text-[#6E6557] dark:text-[#A99E8C]">
              <div className="font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                {editingPriceRepair.description}
              </div>
              <div>
                Set the exact repair price after receiving the final cost from the worker.
              </div>
            </div>

            {editPriceError && (
              <div className="rounded-xl border border-[#B91C1C]/40 bg-[#FEF2F2] dark:bg-[#2A1414] px-3.5 py-2.5 text-sm text-[#B91C1C] dark:text-[#FCA5A5]">
                {editPriceError}
              </div>
            )}

            <div>
              <label
                htmlFor="edit-repair-price-input"
                className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1"
              >
                Final repair price (₹) *
              </label>
              <input
                id="edit-repair-price-input"
                type="number"
                min="0"
                step="0.01"
                autoFocus
                value={editPriceValue}
                onChange={(e) => setEditPriceValue(e.target.value)}
                placeholder="e.g. 1250"
                required
                className="w-full min-h-[48px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-lg font-mono tabular-nums font-semibold text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            <div className="rounded-xl bg-[#FAF8F4] dark:bg-[#12100D] border border-[#EAE2D3] dark:border-[#26221B] px-3.5 py-2.5 text-xs font-mono tabular-nums flex flex-wrap items-center justify-between gap-2 text-[#595246] dark:text-[#B5AB99]">
              <span>Already paid: {formatINR(editingPriceStatus.totalPaid)}</span>
              <span className="font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                New pending:{' '}
                {formatINR(
                  roundRupees(
                    Math.max(
                      0,
                      (Number(editPriceValue) || 0) -
                        editingPriceStatus.totalPaid -
                        editingPriceStatus.totalSubsidised
                    )
                  )
                )}
              </span>
            </div>

            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setEditingPriceRepair(null)}
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm font-medium text-[#4C453A] dark:text-[#C5BBA8] whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold whitespace-nowrap"
              >
                Save Price
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
