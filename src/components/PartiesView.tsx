import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  Edit3,
  Phone,
  Plus,
  Scale,
  Search,
  X,
} from 'lucide-react';
import type {
  LedgerDirection,
  LedgerEntry,
  LedgerKind,
  MetalType,
  OrderRecord,
  Party,
  PartyBalance,
  PartyType,
  PaymentMode,
  RepairRecord,
  StoreSettings,
} from '../types';
import {
  computeGroupSummary,
  computeOrderPendingBalance,
  computeRepairPendingBalance,
  DEALER_SUPPLY_TYPES,
  findDuplicatePartyByPhone,
  formatINR,
  formatPartyTypeLabel,
  formatWeight,
  getPendingItemsForParty,
  roundGrams,
  roundRupees,
  todayIsoDate,
} from '../utils/ledger';
import { SearchableSelect, type SearchableOption } from './SearchableSelect';

type PartyModuleMode = 'customers' | 'workers' | 'dealers';
type BalanceFilter = 'all' | 'they_owe' | 'we_owe' | 'settled';

interface PartiesViewProps {
  mode: PartyModuleMode;
  parties: Party[];
  entries: LedgerEntry[];
  orders: OrderRecord[];
  repairs: RepairRecord[];
  balancesByPartyId: Map<string, PartyBalance>;
  settings: StoreSettings;
  canWrite: boolean;
  selectedPartyId: string | null;
  onSelectParty: (partyId: string | null) => void;
  onSaveParty: (payload: {
    id?: string;
    type: PartyType;
    name: string;
    phone: string;
    firmName?: string;
    dealerSupplyType?: string;
    workerRole?: string;
    address?: string;
    notes?: string;
  }) => Promise<void>;
  onAddLedgerEntry: (payload: {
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
  }) => Promise<void>;
  onSettleMetalInCash: (payload: {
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
  }) => Promise<void>;
  onVoidEntry: (entryId: string) => Promise<void>;
}

const MODE_CONFIG: Record<
  PartyModuleMode,
  { title: string; singular: string; types: PartyType[]; defaultType: PartyType }
> = {
  customers: {
    title: 'Customers',
    singular: 'Customer',
    types: ['customer'],
    defaultType: 'customer',
  },
  workers: {
    title: 'Workers',
    singular: 'Worker',
    types: ['worker'],
    defaultType: 'worker',
  },
  dealers: {
    title: 'Dealers',
    singular: 'Dealer',
    types: ['dealer', 'wholesale'],
    defaultType: 'dealer',
  },
};

export const PartiesView: React.FC<PartiesViewProps> = ({
  mode,
  parties,
  entries,
  orders,
  repairs,
  balancesByPartyId,
  settings,
  canWrite,
  selectedPartyId,
  onSelectParty,
  onSaveParty,
  onAddLedgerEntry,
  onSettleMetalInCash,
  onVoidEntry,
}) => {
  const cfg = MODE_CONFIG[mode];
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<BalanceFilter>('all');

  // Add/Edit party modal
  const [partyModalOpen, setPartyModalOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<Party | null>(null);
  const [pName, setPName] = useState('');
  const [pPhone, setPPhone] = useState('');
  const [pType, setPType] = useState<PartyType>(cfg.defaultType);
  const [pFirm, setPFirm] = useState('');
  const [pSupplyType, setPSupplyType] = useState('');
  const [pRole, setPRole] = useState('');
  const [pAddress, setPAddress] = useState('');
  const [pNotes, setPNotes] = useState('');
  const [pError, setPError] = useState('');

  // Quick Entry / Settle Up modal on party detail page
  const [entryModal, setEntryModal] = useState<
    null | 'cash' | 'metal' | 'charge_or_wage' | 'settle_metal_cash'
  >(null);
  const [lDirection, setLDirection] = useState<LedgerDirection>('received');
  const [lAmount, setLAmount] = useState('');
  const [lWeight, setLWeight] = useState('');
  const [lWastage, setLWastage] = useState('');
  const [lMetal, setLMetal] = useState<MetalType>('gold');
  const [lPurity, setLPurity] = useState(settings.goldPurities[1]?.label || '22K (916)');
  const [lRate, setLRate] = useState('');
  const [lMode, setLMode] = useState<PaymentMode>('cash');
  const [lDate, setLDate] = useState(todayIsoDate());
  const [lLinkedRef, setLLinkedRef] = useState('');
  const [lApplySubsidy, setLApplySubsidy] = useState(false);
  const [lSubsidyInput, setLSubsidyInput] = useState('');
  const [lNote, setLNote] = useState('');
  const [lError, setLError] = useState('');

  const groupParties = useMemo(
    () => parties.filter((p) => !p.hidden && cfg.types.includes(p.type)),
    [parties, cfg.types]
  );

  const summary = useMemo(
    () => computeGroupSummary(groupParties, balancesByPartyId),
    [groupParties, balancesByPartyId]
  );

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return groupParties
      .filter((p) => {
        if (q) {
          const hit =
            p.name.toLowerCase().includes(q) ||
            p.phone.toLowerCase().includes(q) ||
            (p.firmName && p.firmName.toLowerCase().includes(q)) ||
            (p.dealerSupplyType && p.dealerSupplyType.toLowerCase().includes(q));
          if (!hit) return false;
        }
        const bal = balancesByPartyId.get(p.id);
        if (!bal) return filter === 'all' || filter === 'settled';
        if (filter === 'they_owe') return bal.status === 'they_owe' || bal.status === 'both';
        if (filter === 'we_owe') return bal.status === 'we_owe' || bal.status === 'both';
        if (filter === 'settled') return bal.status === 'settled';
        return true;
      })
      .sort((a, b) => {
        const ba = balancesByPartyId.get(a.id)?.outstandingMagnitude || 0;
        const bb = balancesByPartyId.get(b.id)?.outstandingMagnitude || 0;
        return bb - ba;
      });
  }, [groupParties, search, filter, balancesByPartyId]);

  const activeParty = useMemo(
    () => (selectedPartyId ? parties.find((p) => p.id === selectedPartyId) || null : null),
    [parties, selectedPartyId]
  );

  const activePartyPending = useMemo(() => {
    const { pendingOrders, pendingRepairs } = getPendingItemsForParty(
      activeParty?.id,
      orders,
      repairs,
      entries
    );
    const options: SearchableOption[] = [];
    const pendingByRef = new Map<string, number>();

    for (const { order: o, status } of pendingOrders) {
      const ref = `order:${o.id}`;
      pendingByRef.set(ref, status.pendingAmount);
      options.push({
        value: ref,
        label: `Order: ${o.description}`,
        sublabel: [
          status.pendingAmount > 0 ? `Pending ${formatINR(status.pendingAmount)}` : 'Open balance',
          `Due ${o.dueDate}`,
        ].join(' · '),
        keywords: `${o.description} ${o.metal} ${o.purity} ${status.pendingAmount}`,
      });
    }

    for (const { repair: r, status } of pendingRepairs) {
      const ref = `repair:${r.id}`;
      pendingByRef.set(ref, status.pendingAmount);
      options.push({
        value: ref,
        label: `Repair: ${r.description}`,
        sublabel: [
          status.pendingAmount > 0 ? `Pending ${formatINR(status.pendingAmount)}` : 'Pending charge',
          r.issue,
        ]
          .filter(Boolean)
          .join(' · '),
        keywords: `${r.description} ${r.issue} ${status.pendingAmount}`,
      });
    }

    return { options, pendingByRef };
  }, [activeParty?.id, orders, repairs, entries]);

  const openAddParty = (existing?: Party) => {
    setEditingParty(existing || null);
    setPName(existing?.name || '');
    setPPhone(existing?.phone || '');
    setPType(existing?.type || cfg.defaultType);
    setPFirm(existing?.firmName || '');
    setPSupplyType(existing?.dealerSupplyType || '');
    setPRole(existing?.workerRole || '');
    setPAddress(existing?.address || '');
    setPNotes(existing?.notes || '');
    setPError('');
    setPartyModalOpen(true);
  };

  const handleSaveParty = async (e: React.FormEvent) => {
    e.preventDefault();
    setPError('');
    if (!pName.trim()) {
      setPError('Name is required.');
      return;
    }
    if (pPhone.trim()) {
      const dup = findDuplicatePartyByPhone(parties, pPhone, editingParty?.id);
      if (dup) {
        setPError(`That phone number already belongs to ${dup.name}.`);
        return;
      }
    }
    await onSaveParty({
      id: editingParty?.id,
      type: pType,
      name: pName.trim(),
      phone: pPhone.trim(),
      firmName: pFirm.trim() || undefined,
      dealerSupplyType:
        pType === 'dealer' || pType === 'wholesale' ? pSupplyType.trim() || undefined : undefined,
      workerRole: pRole.trim() || undefined,
      address: pAddress.trim() || undefined,
      notes: pNotes.trim() || undefined,
    });
    setPartyModalOpen(false);
  };

  const openSettleUp = (party: Party, bal: PartyBalance) => {
    setLError('');
    setLDate(todayIsoDate());
    setLNote('Settlement');
    setLMode('cash');
    if (bal.theyOweCash > 0) {
      setEntryModal('cash');
      setLDirection('received');
      setLAmount(String(bal.theyOweCash));
    } else if (bal.weOweCash > 0) {
      setEntryModal('cash');
      setLDirection('gave');
      setLAmount(String(bal.weOweCash));
    } else if (bal.goldByPurity.length > 0) {
      const first = bal.goldByPurity[0];
      setEntryModal('metal');
      setLMetal('gold');
      setLPurity(first.purity);
      setLDirection(first.grams > 0 ? 'received' : 'gave');
      setLWeight(String(Math.abs(first.grams)));
      setLWastage('');
    } else if (bal.silverByPurity.length > 0) {
      const first = bal.silverByPurity[0];
      setEntryModal('metal');
      setLMetal('silver');
      setLPurity(first.purity);
      setLDirection(first.grams > 0 ? 'received' : 'gave');
      setLWeight(String(Math.abs(first.grams)));
      setLWastage('');
    } else {
      setEntryModal('cash');
      setLDirection(party.type === 'customer' ? 'received' : 'gave');
      setLAmount('');
    }
  };

  const openQuickAction = (
    kind: 'cash' | 'metal' | 'charge_or_wage' | 'settle_metal_cash',
    direction: LedgerDirection,
    defaultMetal: MetalType = 'gold'
  ) => {
    setLError('');
    setEntryModal(kind);
    setLDirection(direction);
    setLAmount('');
    setLWeight('');
    setLWastage('');
    setLMetal(defaultMetal);
    setLPurity(
      defaultMetal === 'gold'
        ? settings.goldPurities[1]?.label || settings.goldPurities[0]?.label || '22K (916)'
        : settings.silverPurities[1]?.label || settings.silverPurities[0]?.label || 'Sterling 925'
    );
    setLRate(
      String(defaultMetal === 'gold' ? settings.goldRatePer10g : settings.silverRatePerKg)
    );
    setLMode('cash');
    setLDate(todayIsoDate());
    setLLinkedRef('');
    setLApplySubsidy(false);
    setLSubsidyInput('');
    setLNote('');
  };

  const handleSaveLedgerModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeParty || !entryModal) return;
    setLError('');

    if (entryModal === 'settle_metal_cash') {
      const w = Number(lWeight);
      const amt = Number(lAmount);
      const rate = Number(lRate) || 0;
      if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(amt) || amt <= 0) {
        setLError('Enter valid metal weight and settled cash amount.');
        return;
      }
      await onSettleMetalInCash({
        partyId: activeParty.id,
        metalDirectionToSettle: lDirection,
        metal: lMetal,
        purity: lPurity,
        weight: roundGrams(w),
        ratePerUnit: rate,
        cashAmount: roundRupees(amt),
        mode: lMode,
        entryDate: lDate,
        note: lNote.trim() || undefined,
      });
      setEntryModal(null);
      return;
    }

    if (entryModal === 'metal') {
      const w = Number(lWeight);
      const wast = Number(lWastage) || 0;
      if (!Number.isFinite(w) || w <= 0) {
        setLError('Enter a valid metal weight in grams.');
        return;
      }
      await onAddLedgerEntry({
        partyId: activeParty.id,
        kind: 'metal',
        direction: lDirection,
        amount: 0,
        weight: roundGrams(w),
        wastage: lDirection === 'received' ? roundGrams(Math.max(0, wast)) : 0,
        metal: lMetal,
        purity: lPurity,
        mode: 'metal',
        entryDate: lDate,
        note: lNote.trim() || undefined,
      });
      setEntryModal(null);
      return;
    }

    const amt = Number(lAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setLError('Enter a valid amount in rupees.');
      return;
    }
    const kind: LedgerKind =
      entryModal === 'cash'
        ? 'cash'
        : activeParty.type === 'worker'
          ? 'wage'
          : 'charge';

    let linkedType: 'none' | 'order' | 'repair' = 'none';
    let linkedId: string | undefined;
    if (entryModal === 'cash' && lDirection === 'received' && lLinkedRef) {
      if (lLinkedRef.startsWith('order:')) {
        linkedType = 'order';
        linkedId = lLinkedRef.slice(6);
      } else if (lLinkedRef.startsWith('repair:')) {
        linkedType = 'repair';
        linkedId = lLinkedRef.slice(7);
      }
    }

    const selectedPending = lLinkedRef ? activePartyPending.pendingByRef.get(lLinkedRef) || 0 : 0;
    const shortfall =
      entryModal === 'cash' &&
      lDirection === 'received' &&
      selectedPending > 0 &&
      amt < selectedPending
        ? roundRupees(selectedPending - amt)
        : 0;
    const parsedSub = lApplySubsidy ? Number(lSubsidyInput) || 0 : 0;
    const subsidyAmount =
      shortfall > 0 && parsedSub > 0
        ? roundRupees(Math.min(parsedSub, shortfall))
        : undefined;

    await onAddLedgerEntry({
      partyId: activeParty.id,
      kind,
      direction: lDirection,
      amount: roundRupees(amt),
      weight: 0,
      wastage: 0,
      metal: 'none',
      purity: '',
      mode: lMode,
      entryDate: lDate,
      linkedType,
      linkedId,
      subsidyAmount,
      note: lNote.trim() || undefined,
    });
    setEntryModal(null);
  };

  // DETAIL VIEW FOR A SINGLE PARTY (MVP Spec Sections 5.2, 5.3, 5.4, 6.2)
  if (activeParty) {
    const bal = balancesByPartyId.get(activeParty.id) || {
      partyId: activeParty.id,
      cashNet: 0,
      theyOweCash: 0,
      weOweCash: 0,
      goldByPurity: [],
      silverByPurity: [],
      theyOweGoldGrams: 0,
      weOweGoldGrams: 0,
      theyOweSilverGrams: 0,
      weOweSilverGrams: 0,
      theyOweGoldFineGrams: 0,
      weOweGoldFineGrams: 0,
      theyOweSilverFineGrams: 0,
      weOweSilverFineGrams: 0,
      theyOweEstimatedTotalRupees: 0,
      weOweEstimatedTotalRupees: 0,
      outstandingMagnitude: 0,
      status: 'settled' as const,
    };

    // Keep subsidised entries private to Settings (never shown in the main ledger UI)
    const partyEntries = entries
      .filter((e) => e.partyId === activeParty.id && e.kind !== 'subsidy')
      .sort((a, b) => (b.entryDate + b.createdAt).localeCompare(a.entryDate + a.createdAt));

    const partyOrders = orders.filter(
      (o) => o.partyId === activeParty.id || o.workerId === activeParty.id
    );
    const partyRepairs = repairs.filter(
      (r) => r.partyId === activeParty.id || r.workerId === activeParty.id
    );

    const theyOweMetals = [
      ...bal.goldByPurity.filter((m) => m.grams > 0),
      ...bal.silverByPurity.filter((m) => m.grams > 0),
    ];
    const weOweMetals = [
      ...bal.goldByPurity.filter((m) => m.grams < 0),
      ...bal.silverByPurity.filter((m) => m.grams < 0),
    ];

    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onSelectParty(null)}
            className="inline-flex items-center gap-2 min-h-[44px] px-3 -ml-3 rounded-xl text-base font-medium text-[#595246] dark:text-[#C5BBA8] hover:text-[#1C1915] dark:hover:text-[#F5EFE2]"
          >
            <ArrowLeft className="w-5 h-5" />
            All {cfg.title}
          </button>

          {canWrite && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openAddParty(activeParty)}
                aria-label="Edit party details"
                className="min-h-[44px] px-3.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] inline-flex items-center gap-1.5"
              >
                <Edit3 className="w-4 h-4" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => openSettleUp(activeParty, bal)}
                className="min-h-[44px] px-4 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold whitespace-nowrap"
              >
                Settle up
              </button>
            </div>
          )}
        </div>

        {/* Party Header Card */}
        <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 space-y-2">
          <h2 className="text-2xl font-bold text-[#1C1915] dark:text-[#F5EFE2]">
            {activeParty.name}
          </h2>
          <div className="text-sm text-[#6E6557] dark:text-[#A99E8C] flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{formatPartyTypeLabel(activeParty.type)}</span>
            {activeParty.dealerSupplyType && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[#875B15] dark:text-[#E8BC6E]">
                  {activeParty.dealerSupplyType}
                </span>
              </>
            )}
            {activeParty.workerRole && (
              <>
                <span aria-hidden="true">·</span>
                <span>{activeParty.workerRole}</span>
              </>
            )}
            {activeParty.firmName && (
              <>
                <span aria-hidden="true">·</span>
                <span>{activeParty.firmName}</span>
              </>
            )}
            {activeParty.phone && (
              <>
                <span aria-hidden="true">·</span>
                <a
                  href={`tel:${activeParty.phone}`}
                  className="inline-flex items-center gap-1 font-mono tabular-nums text-[#875B15] dark:text-[#E8BC6E] hover:underline"
                >
                  <Phone className="w-3.5 h-3.5" />
                  {activeParty.phone}
                </a>
              </>
            )}
          </div>
          {(activeParty.address || activeParty.notes) && (
            <p className="text-sm text-[#595246] dark:text-[#B5AB99] pt-1">
              {[activeParty.address, activeParty.notes].filter(Boolean).join(' · ')}
            </p>
          )}
        </section>

        {/* Side-by-side "They owe us" and "We owe them" (MVP Spec Section 6.2) */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 space-y-3">
            <div className="text-sm font-semibold text-[#15803D] dark:text-[#4ADE80]">
              They owe us
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-[#6E6557] dark:text-[#A99E8C]">Cash</span>
              <span className="text-xl font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                {formatINR(bal.theyOweCash)}
              </span>
            </div>
            <div className="border-t border-[#F0EAE0] dark:border-[#26221B] pt-3 space-y-2">
              <div className="text-xs font-medium text-[#6E6557] dark:text-[#A99E8C]">
                Ornament / Metal (Gold & Silver separate)
              </div>
              {theyOweMetals.length === 0 ? (
                <div className="text-sm text-[#857B6B]">0 g</div>
              ) : (
                theyOweMetals.map((m) => (
                  <div key={`${m.metal}-${m.purity}`} className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="text-[#3D372E] dark:text-[#D5CBB8]">
                      {m.metal === 'gold' ? 'Gold' : 'Silver'} {m.purity}
                    </span>
                    <div className="text-right font-mono tabular-nums">
                      <span className="font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                        {formatWeight(m.grams, m.metal)}
                      </span>
                      <span className="block text-xs text-[#6E6557] dark:text-[#A99E8C]">
                        Pure {m.fineGrams} g · est. {formatINR(m.estimatedRupees)}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 space-y-3">
            <div className="text-sm font-semibold text-[#B91C1C] dark:text-[#F87171]">
              We owe them
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-[#6E6557] dark:text-[#A99E8C]">Cash</span>
              <span className="text-xl font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171]">
                {formatINR(bal.weOweCash)}
              </span>
            </div>
            <div className="border-t border-[#F0EAE0] dark:border-[#26221B] pt-3 space-y-2">
              <div className="text-xs font-medium text-[#6E6557] dark:text-[#A99E8C]">
                Ornament / Metal (Gold & Silver separate)
              </div>
              {weOweMetals.length === 0 ? (
                <div className="text-sm text-[#857B6B]">0 g</div>
              ) : (
                weOweMetals.map((m) => (
                  <div key={`${m.metal}-${m.purity}`} className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="text-[#3D372E] dark:text-[#D5CBB8]">
                      {m.metal === 'gold' ? 'Gold' : 'Silver'} {m.purity}
                    </span>
                    <div className="text-right font-mono tabular-nums">
                      <span className="font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
                        {formatWeight(Math.abs(m.grams), m.metal)}
                      </span>
                      <span className="block text-xs text-[#6E6557] dark:text-[#A99E8C]">
                        Pure {Math.abs(m.fineGrams)} g · est. {formatINR(Math.abs(m.estimatedRupees))}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>

        {/* Contextual Quick Actions for this Party */}
        {canWrite && (
          <section className="flex flex-wrap gap-2.5">
            {activeParty.type === 'worker' ? (
              <>
                <button
                  type="button"
                  onClick={() => openQuickAction('metal', 'gave', 'gold')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold whitespace-nowrap"
                >
                  Issue Metal
                </button>
                <button
                  type="button"
                  onClick={() => openQuickAction('metal', 'received', 'gold')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] text-sm font-semibold text-[#1C1915] dark:text-[#F5EFE2] whitespace-nowrap"
                >
                  Return Metal
                </button>
                <button
                  type="button"
                  onClick={() => openQuickAction('charge_or_wage', 'received')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] text-sm font-semibold text-[#1C1915] dark:text-[#F5EFE2] whitespace-nowrap"
                >
                  Log Wages
                </button>
                <button
                  type="button"
                  onClick={() => openQuickAction('cash', 'gave')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] text-sm font-semibold text-[#B91C1C] dark:text-[#F87171] whitespace-nowrap"
                >
                  Pay Advance
                </button>
              </>
            ) : activeParty.type === 'dealer' || activeParty.type === 'wholesale' ? (
              <>
                <button
                  type="button"
                  onClick={() => openQuickAction('metal', 'received', 'gold')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold whitespace-nowrap"
                >
                  Receive Metal
                </button>
                <button
                  type="button"
                  onClick={() => openQuickAction('cash', 'gave')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] text-sm font-semibold text-[#B91C1C] dark:text-[#F87171] whitespace-nowrap"
                >
                  Pay Cash
                </button>
                <button
                  type="button"
                  onClick={() => openQuickAction('charge_or_wage', 'received')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] text-sm font-semibold text-[#1C1915] dark:text-[#F5EFE2] whitespace-nowrap"
                >
                  Purchase Bill
                </button>
                <button
                  type="button"
                  onClick={() => openQuickAction('metal', 'gave', 'gold')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] text-sm font-semibold text-[#1C1915] dark:text-[#F5EFE2] whitespace-nowrap"
                >
                  Return Metal
                </button>
                <button
                  type="button"
                  onClick={() => openQuickAction('settle_metal_cash', 'gave', 'gold')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] text-sm font-medium text-[#595246] dark:text-[#C5BBA8] inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Scale className="w-4 h-4 shrink-0" />
                  Cash for Metal
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => openQuickAction('cash', 'received')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold whitespace-nowrap"
                >
                  Receive Cash
                </button>
                <button
                  type="button"
                  onClick={() => openQuickAction('charge_or_wage', 'gave')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] text-sm font-semibold text-[#1C1915] dark:text-[#F5EFE2] whitespace-nowrap"
                >
                  Credit Sale
                </button>
                <button
                  type="button"
                  onClick={() => openQuickAction('metal', 'received', 'gold')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] text-sm font-semibold text-[#1C1915] dark:text-[#F5EFE2] whitespace-nowrap"
                >
                  Metal Entry
                </button>
                <button
                  type="button"
                  onClick={() => openQuickAction('settle_metal_cash', 'received', 'gold')}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] text-sm font-medium text-[#595246] dark:text-[#C5BBA8] inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Scale className="w-4 h-4 shrink-0" />
                  Cash for Metal
                </button>
              </>
            )}
          </section>
        )}

        {/* Linked Orders & Repairs */}
        {(partyOrders.length > 0 || partyRepairs.length > 0) && (
          <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 space-y-3">
            <h3 className="text-base font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
              Active Orders & Repairs
            </h3>
            <div className="divide-y divide-[#F0EAE0] dark:divide-[#26221B]">
              {partyOrders.map((o) => {
                const ordPending = computeOrderPendingBalance(o, entries);
                return (
                  <div key={o.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <div className="font-medium text-[#1C1915] dark:text-[#F5EFE2]">{o.description}</div>
                      <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">
                        Order · {o.metal === 'gold' ? 'Gold' : 'Silver'} {o.purity} · {o.estWeight} g · Due {o.dueDate}
                        {ordPending.totalBilled > 0 && ordPending.pendingAmount > 0 && (
                          <span className="ml-1.5 font-mono font-semibold text-[#B91C1C] dark:text-[#F87171]">
                            · Pending {formatINR(ordPending.pendingAmount)}
                          </span>
                        )}
                        {ordPending.totalBilled > 0 && ordPending.pendingAmount === 0 && o.status !== 'cancelled' && (
                          <span className="ml-1.5 font-semibold text-[#15803D] dark:text-[#4ADE80]">
                            · Settled
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="text-xs font-medium capitalize text-[#875B15] dark:text-[#E8BC6E]">
                      {o.status.replace('_', ' ')}
                    </span>
                  </div>
                );
              })}
              {partyRepairs.map((r) => {
                const repPending = computeRepairPendingBalance(r, entries);
                return (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <div className="font-medium text-[#1C1915] dark:text-[#F5EFE2]">{r.description}</div>
                      <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">
                        Repair · {r.issue} · Due {r.dueDate}
                        {repPending.hasPendingBalance && repPending.pendingAmount > 0 && (
                          <span className="ml-1.5 font-mono font-semibold text-[#B91C1C] dark:text-[#F87171]">
                            · Pending {formatINR(repPending.pendingAmount)}
                          </span>
                        )}
                        {!repPending.hasPendingBalance && (
                          <span className="ml-1.5 font-semibold text-[#15803D] dark:text-[#4ADE80]">
                            · Settled
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="text-xs font-medium capitalize text-[#875B15] dark:text-[#E8BC6E]">
                      {r.status.replace('_', ' ')}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Full Ledger Timeline */}
        <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] overflow-hidden">
          <div className="px-5 py-4 border-b border-[#F0EAE0] dark:border-[#26221B] flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#1C1915] dark:text-[#F5EFE2]">
              Ledger Timeline ({partyEntries.length})
            </h3>
            <span className="text-xs text-[#6E6557] dark:text-[#A99E8C]">
              Append-only · Voided entries stay in history
            </span>
          </div>

          {partyEntries.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#6E6557] dark:text-[#A99E8C]">
              No ledger entries yet for {activeParty.name}.
            </div>
          ) : (
            <ul className="divide-y divide-[#F0EAE0] dark:divide-[#26221B]">
              {partyEntries.map((entry) => {
                const isMetal = entry.kind === 'metal' && entry.metal !== 'none';
                const label =
                  entry.kind === 'cash'
                    ? entry.direction === 'received'
                      ? 'Cash received'
                      : 'Cash paid'
                    : entry.kind === 'wage'
                      ? 'Wages owed'
                      : entry.kind === 'charge'
                        ? entry.direction === 'gave'
                          ? 'Credit sale billed'
                          : 'Dealer purchase bill'
                        : entry.direction === 'gave'
                          ? `Gave ${entry.metal === 'gold' ? 'Gold' : 'Silver'} (${entry.purity})`
                          : `Received ${entry.metal === 'gold' ? 'Gold' : 'Silver'} (${entry.purity})`;

                return (
                  <li
                    key={entry.id}
                    className={`px-5 py-4 flex items-center justify-between gap-3 ${entry.voided ? 'opacity-60' : ''}`}
                  >
                    <div className="min-w-0">
                      <div className={`text-base font-medium text-[#1C1915] dark:text-[#F5EFE2] ${entry.voided ? 'line-through' : ''}`}>
                        {label}
                      </div>
                      <div className="mt-0.5 text-xs text-[#6E6557] dark:text-[#A99E8C] flex flex-wrap items-center gap-x-1.5">
                        <span className="tabular-nums">{entry.entryDate}</span>
                        <span aria-hidden="true">·</span>
                        <span className="uppercase">{entry.mode}</span>
                        {entry.wastage > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">Wastage {entry.wastage} g</span>
                          </>
                        )}
                        {entry.rate ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">Rate {formatINR(entry.rate)}</span>
                          </>
                        ) : null}
                        {entry.note && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{entry.note}</span>
                          </>
                        )}
                        {entry.voided && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-[#875B15] dark:text-[#E8BC6E]">Voided</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right font-mono tabular-nums font-bold text-base">
                        {isMetal && entry.metal !== 'none' ? (
                          <span className={entry.voided ? 'line-through text-[#857B6B]' : 'text-[#1C1915] dark:text-[#F5EFE2]'}>
                            {entry.direction === 'gave' ? '+' : '-'}
                            {formatWeight(entry.weight, entry.metal)}
                          </span>
                        ) : entry.kind === 'cash' ? (
                          <span
                            className={
                              entry.voided
                                ? 'line-through text-[#857B6B]'
                                : entry.direction === 'received'
                                  ? 'text-[#15803D] dark:text-[#4ADE80]'
                                  : 'text-[#B91C1C] dark:text-[#F87171]'
                            }
                          >
                            {entry.direction === 'received' ? '+' : '-'}
                            {formatINR(entry.amount)}
                          </span>
                        ) : (
                          <span className={entry.voided ? 'line-through text-[#857B6B]' : 'text-[#1C1915] dark:text-[#F5EFE2]'}>
                            {formatINR(entry.amount)}
                          </span>
                        )}
                      </div>
                      {canWrite && !entry.voided && (
                        <button
                          type="button"
                          onClick={() => onVoidEntry(entry.id)}
                          aria-label={`Void ${label}`}
                          title="Void entry (remains in history)"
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

        {/* Ledger / Settle Up Modal */}
        {entryModal && (
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="party-ledger-modal-title"
          >
            <form
              onSubmit={handleSaveLedgerModal}
              className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F] p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 id="party-ledger-modal-title" className="text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                  {entryModal === 'cash'
                    ? 'Cash Entry'
                    : entryModal === 'metal'
                      ? 'Gold / Silver Entry'
                      : entryModal === 'settle_metal_cash'
                        ? 'Settle Metal in Cash (2 linked entries)'
                        : activeParty.type === 'worker'
                          ? 'Log Worker Wages Owed'
                          : 'Record Credit Sale / Bill'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEntryModal(null)}
                  aria-label="Close modal"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6E6557]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {lError && (
                <div className="rounded-xl border border-[#B91C1C]/40 bg-[#FEF2F2] dark:bg-[#2A1414] px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]">
                  {lError}
                </div>
              )}

              {entryModal !== 'charge_or_wage' && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setLDirection('received')}
                    className={`min-h-[44px] px-3 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap ${
                      lDirection === 'received'
                        ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                        : 'border border-[#DFD6C6] dark:border-[#332E25] text-[#4C453A] dark:text-[#C5BBA8]'
                    }`}
                  >
                    {entryModal === 'metal'
                      ? 'Received Metal'
                      : entryModal === 'settle_metal_cash'
                        ? 'Settled in Cash'
                        : 'Received Cash'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLDirection('gave')}
                    className={`min-h-[44px] px-3 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap ${
                      lDirection === 'gave'
                        ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                        : 'border border-[#DFD6C6] dark:border-[#332E25] text-[#4C453A] dark:text-[#C5BBA8]'
                    }`}
                  >
                    {entryModal === 'metal'
                      ? 'Gave Metal'
                      : entryModal === 'settle_metal_cash'
                        ? 'Paid Cash'
                        : 'Paid Cash'}
                  </button>
                </div>
              )}

              {(entryModal === 'metal' || entryModal === 'settle_metal_cash') && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    {(['gold', 'silver'] as MetalType[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setLMetal(m);
                          const grades = m === 'gold' ? settings.goldPurities : settings.silverPurities;
                          setLPurity(grades[1]?.label || grades[0]?.label || '');
                          setLRate(String(m === 'gold' ? settings.goldRatePer10g : settings.silverRatePerKg));
                        }}
                        className={`min-h-[44px] rounded-xl text-sm font-semibold capitalize ${
                          lMetal === m
                            ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                            : 'border border-[#DFD6C6] dark:border-[#332E25] text-[#4C453A] dark:text-[#C5BBA8]'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>

                  <SearchableSelect
                    id="pl-purity"
                    label="Purity"
                    required
                    value={lPurity}
                    options={(lMetal === 'gold' ? settings.goldPurities : settings.silverPurities).map((g) => ({
                      value: g.label,
                      label: g.label,
                      sublabel: `${g.percent}%`,
                      keywords: `${g.label} ${g.percent}`,
                    }))}
                    onChange={setLPurity}
                    placeholder="Type purity e.g. 22K, 916, 925..."
                  />

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="pl-weight" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                        Net weight (g) *
                      </label>
                      <input
                        id="pl-weight"
                        type="number"
                        step="0.001"
                        min="0.001"
                        value={lWeight}
                        onChange={(e) => setLWeight(e.target.value)}
                        placeholder="0.00"
                        className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                        required
                      />
                    </div>
                    {entryModal === 'metal' && lDirection === 'received' && activeParty.type === 'worker' && (
                      <div>
                        <label htmlFor="pl-wastage" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                          Wastage (g)
                        </label>
                        <input
                          id="pl-wastage"
                          type="number"
                          step="0.001"
                          min="0"
                          value={lWastage}
                          onChange={(e) => setLWastage(e.target.value)}
                          placeholder="0.00"
                          className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                        />
                      </div>
                    )}
                    {entryModal === 'settle_metal_cash' && (
                      <div>
                        <label htmlFor="pl-rate" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                          Rate ({lMetal === 'gold' ? 'per 10g' : 'per kg'})
                        </label>
                        <input
                          id="pl-rate"
                          type="number"
                          value={lRate}
                          onChange={(e) => setLRate(e.target.value)}
                          className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                        />
                      </div>
                    )}
                  </div>
                </>
              )}

              {entryModal !== 'metal' && (
                <div>
                  <label htmlFor="pl-amount" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                    Amount (₹) *
                  </label>
                  <input
                    id="pl-amount"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={lAmount}
                    onChange={(e) => setLAmount(e.target.value)}
                    placeholder="0"
                    className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-lg font-mono tabular-nums font-semibold text-[#1C1915] dark:text-[#F5EFE2]"
                    required
                  />
                </div>
              )}

              {(entryModal === 'cash' || entryModal === 'settle_metal_cash') && (
                <div className="grid grid-cols-3 gap-2">
                  {(['cash', 'upi', 'bank'] as PaymentMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setLMode(m)}
                      className={`min-h-[42px] rounded-xl text-sm font-semibold uppercase ${
                        lMode === m
                          ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                          : 'border border-[#DFD6C6] dark:border-[#332E25] text-[#4C453A] dark:text-[#C5BBA8]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}

              {entryModal === 'cash' && lDirection === 'received' && (() => {
                const selectedPending = lLinkedRef ? activePartyPending.pendingByRef.get(lLinkedRef) || 0 : 0;
                const enteredAmt = Number(lAmount) || 0;
                const partyShortfall =
                  selectedPending > 0 && enteredAmt > 0 && enteredAmt < selectedPending
                    ? roundRupees(selectedPending - enteredAmt)
                    : 0;
                return (
                  <div className="space-y-3">
                    <SearchableSelect
                      id="pl-against"
                      label={`Received against (${activeParty.name}'s pending orders & repairs)`}
                      value={lLinkedRef}
                      options={activePartyPending.options}
                      onChange={(nextRef) => {
                        setLLinkedRef(nextRef);
                        setLApplySubsidy(false);
                        setLSubsidyInput('');
                        if (nextRef && !lAmount) {
                          const pendingAmt = activePartyPending.pendingByRef.get(nextRef) || 0;
                          if (pendingAmt > 0) setLAmount(String(pendingAmt));
                        }
                      }}
                      clearable
                      clearLabel="Old balance / General"
                      placeholder={
                        activePartyPending.options.length > 0
                          ? `Search ${activeParty.name}'s pending orders or repairs...`
                          : 'No pending orders or repairs (Old balance / General)'
                      }
                      emptyMessage={`No pending orders or repairs for ${activeParty.name}`}
                    />

                    {partyShortfall > 0 && (
                      <div className="rounded-xl border border-[#E6DFD1] dark:border-[#2C271F] bg-[#FAF8F4] dark:bg-[#12100D] p-3.5 space-y-2.5">
                        <label className="flex items-start gap-2.5 cursor-pointer text-sm text-[#1C1915] dark:text-[#F5EFE2]">
                          <input
                            id="pl-subsidy-toggle"
                            type="checkbox"
                            checked={lApplySubsidy}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setLApplySubsidy(checked);
                              setLSubsidyInput(checked ? String(partyShortfall) : '');
                            }}
                            className="mt-0.5 h-4 w-4 accent-[#875B15]"
                          />
                          <span>
                            Subsidise remaining{' '}
                            <strong className="font-mono">{formatINR(partyShortfall)}</strong>{' '}
                            (out of {formatINR(selectedPending)} pending)
                          </span>
                        </label>

                        {lApplySubsidy && (
                          <div>
                            <label
                              htmlFor="pl-subsidy-amt"
                              className="block text-xs font-medium text-[#595246] dark:text-[#B5AB99] mb-1"
                            >
                              Subsidised amount (₹) — shown only in Settings
                            </label>
                            <input
                              id="pl-subsidy-amt"
                              type="number"
                              inputMode="decimal"
                              step="0.01"
                              min="1"
                              max={partyShortfall}
                              value={lSubsidyInput}
                              onChange={(e) => setLSubsidyInput(e.target.value)}
                              className="w-full min-h-[40px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] px-3 text-sm font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                            />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pl-date" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                    Date
                  </label>
                  <input
                    id="pl-date"
                    type="date"
                    value={lDate}
                    onChange={(e) => setLDate(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                  />
                </div>
                <div>
                  <label htmlFor="pl-note" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                    Note
                  </label>
                  <input
                    id="pl-note"
                    type="text"
                    value={lNote}
                    onChange={(e) => setLNote(e.target.value)}
                    placeholder="Optional note..."
                    className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEntryModal(null)}
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm sm:text-base font-medium text-[#4C453A] dark:text-[#C5BBA8] whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold whitespace-nowrap"
                >
                  Save Entry
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // DASHBOARD LIST VIEW (MVP Spec Section 6.3)
  return (
    <div className="space-y-6">
      {/* Summary Strip: Total they owe us / Total we owe them (Cash, Gold, Silver separate) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 space-y-2">
          <div className="text-sm font-semibold text-[#15803D] dark:text-[#4ADE80]">
            Total they owe us
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div>
              <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">Cash</div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#15803D] dark:text-[#4ADE80]">
                {formatINR(summary.theyOweCash)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">Gold</div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]">
                {formatWeight(summary.theyOweGoldGrams, 'gold')}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">Silver</div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]">
                {formatWeight(summary.theyOweSilverGrams, 'silver')}
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 space-y-2">
          <div className="text-sm font-semibold text-[#B91C1C] dark:text-[#F87171]">
            Total we owe them
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div>
              <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">Cash</div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#B91C1C] dark:text-[#F87171]">
                {formatINR(summary.weOweCash)}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">Gold</div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]">
                {formatWeight(summary.weOweGoldGrams, 'gold')}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6E6557] dark:text-[#A99E8C]">Silver</div>
              <div className="text-base sm:text-lg font-bold font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]">
                {formatWeight(summary.weOweSilverGrams, 'silver')}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Search, Filter & Add Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#857B6B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            aria-label={`Search ${cfg.title.toLowerCase()}`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              mode === 'dealers'
                ? 'Search dealers by name, phone, or type...'
                : `Search ${cfg.title.toLowerCase()} by name or phone...`
            }
            className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] pl-10 pr-4 text-base text-[#1C1915] dark:text-[#F5EFE2] placeholder:text-[#968C7B] focus:outline-none focus:border-[#875B15] dark:focus:border-[#E8BC6E]"
          />
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => openAddParty()}
            className="min-h-[46px] px-4 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add {cfg.singular}
          </button>
        )}
      </div>

      {/* Filter Tabs: All, They owe us, We owe them, Settled */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F0EAE0] dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F]">
        {(
          [
            ['all', 'All'],
            ['they_owe', 'They owe us'],
            ['we_owe', 'We owe them'],
            ['settled', 'Settled'],
          ] as Array<[BalanceFilter, string]>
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

      {/* Sorted List of Parties (Largest Outstanding Balance First) */}
      <section className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] overflow-hidden">
        {filteredParties.length === 0 ? (
          <div className="p-8 text-center text-base text-[#6E6557] dark:text-[#A99E8C]">
            No {cfg.title.toLowerCase()} match this filter.
          </div>
        ) : (
          <ul className="divide-y divide-[#F0EAE0] dark:divide-[#26221B]">
            {filteredParties.map((party) => {
              const bal = balancesByPartyId.get(party.id);
              const netCash = bal?.cashNet || 0;
              const theyAu = bal?.theyOweGoldGrams || 0;
              const weAu = bal?.weOweGoldGrams || 0;
              const theyAg = bal?.theyOweSilverGrams || 0;
              const weAg = bal?.weOweSilverGrams || 0;

              return (
                <li key={party.id}>
                  <button
                    type="button"
                    onClick={() => onSelectParty(party.id)}
                    className="w-full px-4 sm:px-5 py-4 text-left flex items-center justify-between gap-4 hover:bg-[#FAF6EE] dark:hover:bg-[#1E1B16] transition-colors min-h-[68px]"
                  >
                    <div className="min-w-0">
                      <div className="text-base font-semibold text-[#1C1915] dark:text-[#F5EFE2] truncate">
                        {party.name}
                      </div>
                      <div className="mt-0.5 text-sm text-[#6E6557] dark:text-[#A99E8C] flex flex-wrap items-center gap-x-1.5">
                        {party.type === 'wholesale' && (
                          <>
                            <span className="font-medium text-[#875B15] dark:text-[#E8BC6E]">Manufacturer</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        {party.type === 'dealer' && (
                          <>
                            <span>Dealer</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        {party.dealerSupplyType && (
                          <>
                            <span>{party.dealerSupplyType}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        {party.workerRole && (
                          <>
                            <span>{party.workerRole}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="tabular-nums">{party.phone || 'No phone'}</span>
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-0.5 font-mono tabular-nums">
                      {netCash !== 0 && (
                        <div
                          className={`text-base font-bold ${
                            netCash > 0
                              ? 'text-[#15803D] dark:text-[#4ADE80]'
                              : 'text-[#B91C1C] dark:text-[#F87171]'
                          }`}
                        >
                          {netCash > 0 ? 'Owes ' : 'Pay '}
                          {formatINR(Math.abs(netCash))}
                        </div>
                      )}
                      {theyAu > 0 && (
                        <div className="text-sm font-semibold text-[#875B15] dark:text-[#F2C57C]">
                          Gold {formatWeight(theyAu, 'gold')}
                        </div>
                      )}
                      {weAu > 0 && (
                        <div className="text-sm font-semibold text-[#B91C1C] dark:text-[#F87171]">
                          We owe Gold {formatWeight(weAu, 'gold')}
                        </div>
                      )}
                      {theyAg > 0 && (
                        <div className="text-xs font-medium text-[#595246] dark:text-[#C5BBA8]">
                          Silver {formatWeight(theyAg, 'silver')}
                        </div>
                      )}
                      {weAg > 0 && (
                        <div className="text-xs font-medium text-[#B91C1C] dark:text-[#F87171]">
                          We owe Silver {formatWeight(weAg, 'silver')}
                        </div>
                      )}
                      {bal?.status === 'settled' && (
                        <div className="text-sm font-sans text-[#857B6B]">Settled</div>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Add / Edit Party Modal */}
      {partyModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="party-form-title"
        >
          <form
            onSubmit={handleSaveParty}
            className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 id="party-form-title" className="text-xl font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                {editingParty ? `Edit ${cfg.singular}` : `Add ${cfg.singular}`}
              </h3>
              <button
                type="button"
                onClick={() => setPartyModalOpen(false)}
                aria-label="Close form"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6E6557]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {pError && (
              <div className="rounded-xl border border-[#B91C1C]/40 bg-[#FEF2F2] dark:bg-[#2A1414] px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]">
                {pError}
              </div>
            )}

            {mode === 'dealers' && (
              <div className="grid grid-cols-2 gap-2">
                {(['dealer', 'wholesale'] as PartyType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setPType(t)}
                    className={`min-h-[44px] rounded-xl text-sm font-semibold ${
                      pType === t
                        ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                        : 'border border-[#DFD6C6] dark:border-[#332E25] text-[#4C453A] dark:text-[#C5BBA8]'
                    }`}
                  >
                    {formatPartyTypeLabel(t)}
                  </button>
                ))}
              </div>
            )}

            <div>
              <label htmlFor="pf-name" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                Name *
              </label>
              <input
                id="pf-name"
                type="text"
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                required
                className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            <div>
              <label htmlFor="pf-phone" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                Phone number
              </label>
              <input
                id="pf-phone"
                type="tel"
                value={pPhone}
                onChange={(e) => setPPhone(e.target.value)}
                className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            {mode === 'dealers' && (
              <>
                <SearchableSelect
                  id="pf-supply-type"
                  label="Type (what they sell)"
                  value={pSupplyType}
                  options={DEALER_SUPPLY_TYPES.map((st) => ({ value: st, label: st }))}
                  onChange={setPSupplyType}
                  allowCustom
                  clearable
                  placeholder="Type e.g. Stones, Gold Ornaments, Silver..."
                />

                <div>
                  <label htmlFor="pf-firm" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                    Firm name
                  </label>
                  <input
                    id="pf-firm"
                    type="text"
                    value={pFirm}
                    onChange={(e) => setPFirm(e.target.value)}
                    className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                  />
                </div>
              </>
            )}

            {mode === 'workers' && (
              <div>
                <label htmlFor="pf-role" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Role (Goldsmith, Polisher, Sales, Helper)
                </label>
                <input
                  id="pf-role"
                  type="text"
                  value={pRole}
                  onChange={(e) => setPRole(e.target.value)}
                  placeholder="e.g. Goldsmith"
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>
            )}

            {mode === 'customers' && (
              <div>
                <label htmlFor="pf-address" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Address (optional)
                </label>
                <input
                  id="pf-address"
                  type="text"
                  value={pAddress}
                  onChange={(e) => setPAddress(e.target.value)}
                  className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>
            )}

            <div>
              <label htmlFor="pf-notes" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                Notes (optional)
              </label>
              <textarea
                id="pf-notes"
                rows={2}
                value={pNotes}
                onChange={(e) => setPNotes(e.target.value)}
                className="w-full rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 py-2.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setPartyModalOpen(false)}
                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm sm:text-base font-medium text-[#4C453A] dark:text-[#C5BBA8] whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold whitespace-nowrap"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
