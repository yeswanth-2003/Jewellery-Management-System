import React, { useMemo, useState } from 'react';
import { Edit3, Plus, Search, X } from 'lucide-react';
import type {
  MakingChargeType,
  MetalType,
  StockItem,
  StockStatus,
  StoreSettings,
} from '../types';
import {
  calculateEstimatedMetalValue,
  calculateFineWeight,
  computeStockTotals,
  formatINR,
  formatWeight,
  getPurityPercent,
  roundGrams,
  roundRupees,
} from '../utils/ledger';
import { SearchableSelect } from './SearchableSelect';

interface StockViewProps {
  items: StockItem[];
  settings: StoreSettings;
  canWrite: boolean;
  onSaveStockItem: (payload: {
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
  }) => Promise<void>;
  onUpdateStockStatus: (itemId: string, status: StockStatus) => Promise<void>;
}

const CATEGORIES = ['Ring', 'Chain', 'Bangle', 'Necklace', 'Pendant', 'Earring', 'Article', 'Anklet', 'Raw Metal', 'Other'];

const STATUS_LABELS: Record<StockStatus, string> = {
  in_stock: 'In stock',
  sold: 'Sold',
  with_dealer: 'With dealer',
  with_worker: 'With worker',
};

export const StockView: React.FC<StockViewProps> = ({
  items,
  settings,
  canWrite,
  onSaveStockItem,
  onUpdateStockStatus,
}) => {
  const [search, setSearch] = useState('');
  const [metalFilter, setMetalFilter] = useState<'all' | MetalType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | StockStatus>('in_stock');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StockItem | null>(null);
  const [itemKind, setItemKind] = useState<'finished' | 'raw'>('finished');
  const [tag, setTag] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Ring');
  const [metal, setMetal] = useState<MetalType>('gold');
  const [purity, setPurity] = useState(settings.goldPurities[1]?.label || '22K (916)');
  const [grossWeight, setGrossWeight] = useState('');
  const [netWeight, setNetWeight] = useState('');
  const [makingCharge, setMakingCharge] = useState('');
  const [makingChargeType, setMakingChargeType] = useState<MakingChargeType>('per_gram');
  const [qty, setQty] = useState('1');
  const [status, setStatus] = useState<StockStatus>('in_stock');
  const [notes, setNotes] = useState('');

  const totals = useMemo(() => computeStockTotals(items, settings), [items, settings]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (metalFilter !== 'all' && item.metal !== metalFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (q) {
        return (
          item.name.toLowerCase().includes(q) ||
          item.tag.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.purity.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, search, metalFilter, statusFilter, categoryFilter]);

  const openModal = (existing?: StockItem) => {
    setEditing(existing || null);
    setItemKind(existing?.itemKind || 'finished');
    setTag(existing?.tag || '');
    setName(existing?.name || '');
    setCategory(existing?.category || 'Ring');
    setMetal(existing?.metal || 'gold');
    setPurity(
      existing?.purity ||
        settings.goldPurities[1]?.label ||
        settings.goldPurities[0]?.label ||
        '22K (916)'
    );
    setGrossWeight(existing ? String(existing.grossWeight) : '');
    setNetWeight(existing ? String(existing.netWeight) : '');
    setMakingCharge(existing ? String(existing.makingCharge) : '');
    setMakingChargeType(existing?.makingChargeType || 'per_gram');
    setQty(existing ? String(existing.qty) : '1');
    setStatus(existing?.status || 'in_stock');
    setNotes(existing?.notes || '');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const g = Number(grossWeight) || 0;
    const n = Number(netWeight) || g;
    if (!name.trim() || n <= 0) return;

    await onSaveStockItem({
      id: editing?.id,
      itemKind,
      tag: tag.trim() || `YJ-${Math.floor(100 + Math.random() * 900)}`,
      name: name.trim(),
      category: itemKind === 'raw' ? 'Raw Metal' : category,
      metal,
      purity,
      grossWeight: roundGrams(Math.max(g, n)),
      netWeight: roundGrams(n),
      makingCharge: roundRupees(Math.max(0, Number(makingCharge) || 0)),
      makingChargeType,
      qty: Math.max(1, Math.round(Number(qty) || 1)),
      status,
      notes: notes.trim() || undefined,
    });
    setModalOpen(false);
  };

  const goldBreakdown = useMemo(() => {
    const combined: Record<string, number> = {};
    for (const [p, w] of Object.entries(totals.goldRawByPurity)) combined[p] = roundGrams((combined[p] || 0) + w);
    for (const [p, w] of Object.entries(totals.goldFinishedByPurity)) combined[p] = roundGrams((combined[p] || 0) + w);
    return Object.entries(combined);
  }, [totals]);

  const silverBreakdown = useMemo(() => {
    const combined: Record<string, number> = {};
    for (const [p, w] of Object.entries(totals.silverRawByPurity)) combined[p] = roundGrams((combined[p] || 0) + w);
    for (const [p, w] of Object.entries(totals.silverFinishedByPurity)) combined[p] = roundGrams((combined[p] || 0) + w);
    return Object.entries(combined);
  }, [totals]);

  return (
    <div className="space-y-6">
      {/* Side-by-side Gold & Silver Totals (MVP Spec Section 1 & 5.7) */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#875B15] dark:text-[#F2C57C]">
              Gold in hand
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#6E6557] dark:text-[#A99E8C]">
              Est. {formatINR(totals.goldInHandEstimatedRupees)}
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]">
            {formatWeight(totals.goldInHandGrams, 'gold')}
          </div>
          {goldBreakdown.length > 0 && (
            <div className="border-t border-[#F0EAE0] dark:border-[#26221B] pt-2.5 space-y-1.5 text-sm">
              {goldBreakdown.map(([p, w]) => {
                const fine = calculateFineWeight(w, getPurityPercent('gold', p, settings));
                return (
                  <div key={p} className="flex items-center justify-between text-[#595246] dark:text-[#BFB5A3]">
                    <span>{p}</span>
                    <span className="font-mono tabular-nums">
                      {formatWeight(w, 'gold')} · pure {fine} g
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#5C6168] dark:text-[#CBD1D8]">
              Silver in hand
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#6E6557] dark:text-[#A99E8C]">
              Est. {formatINR(totals.silverInHandEstimatedRupees)}
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]">
            {formatWeight(totals.silverInHandGrams, 'silver')}
          </div>
          {silverBreakdown.length > 0 && (
            <div className="border-t border-[#F0EAE0] dark:border-[#26221B] pt-2.5 space-y-1.5 text-sm">
              {silverBreakdown.map(([p, w]) => {
                const fine = calculateFineWeight(w, getPurityPercent('silver', p, settings));
                return (
                  <div key={p} className="flex items-center justify-between text-[#595246] dark:text-[#BFB5A3]">
                    <span>{p}</span>
                    <span className="font-mono tabular-nums">
                      {formatWeight(w, 'silver')} · pure {fine} g
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Search, Filters & Add Item */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#857B6B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            aria-label="Search stock"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by tag, name, category or purity..."
            className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] pl-10 pr-4 text-base text-[#1C1915] dark:text-[#F5EFE2]"
          />
        </div>

        {canWrite && (
          <button
            type="button"
            onClick={() => openModal()}
            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            Add Stock
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#F0EAE0] dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F]">
          {(['all', 'gold', 'silver'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMetalFilter(m)}
              className={`min-h-[38px] px-3 rounded-lg text-sm font-medium capitalize ${
                metalFilter === m
                  ? 'bg-white dark:bg-[#242019] text-[#1C1915] dark:text-[#F5EFE2] shadow-xs'
                  : 'text-[#6E6557] dark:text-[#A99E8C]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <div className="min-w-[160px]">
          <SearchableSelect
            ariaLabel="Filter stock by status"
            value={statusFilter}
            options={[
              { value: 'all', label: 'All statuses' },
              { value: 'in_stock', label: 'In stock' },
              { value: 'sold', label: 'Sold' },
              { value: 'with_worker', label: 'With worker' },
              { value: 'with_dealer', label: 'With dealer' },
            ]}
            onChange={(v) => setStatusFilter((v || 'all') as 'all' | StockStatus)}
            placeholder="Filter status..."
            compact
          />
        </div>

        <div className="min-w-[170px]">
          <SearchableSelect
            ariaLabel="Filter stock by category"
            value={categoryFilter}
            options={[
              { value: 'all', label: 'All categories' },
              ...CATEGORIES.map((c) => ({ value: c, label: c })),
            ]}
            onChange={(v) => setCategoryFilter(v || 'all')}
            placeholder="Filter category..."
            compact
          />
        </div>
      </div>

      {/* Inventory Cards */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-8 text-center text-base text-[#6E6557] dark:text-[#A99E8C]">
          No stock items match your filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredItems.map((item) => {
            const pct = getPurityPercent(item.metal, item.purity, settings);
            const totalNet = roundGrams(item.netWeight * item.qty);
            const fine = calculateFineWeight(totalNet, pct);
            const est = calculateEstimatedMetalValue(item.metal, fine, settings);
            return (
              <article
                key={item.id}
                className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-[#6E6557] dark:text-[#A99E8C]">
                        {item.tag} · {item.category}
                      </div>
                      <h3 className="text-base font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                        {item.name}
                      </h3>
                    </div>
                    <span className="text-xs font-semibold text-[#875B15] dark:text-[#F2C57C] whitespace-nowrap">
                      {STATUS_LABELS[item.status]}
                    </span>
                  </div>

                  <div className="text-sm text-[#595246] dark:text-[#BFB5A3] flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
                    <span className="font-sans font-medium">
                      {item.metal === 'gold' ? 'Gold' : 'Silver'} {item.purity}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Net {formatWeight(item.netWeight, item.metal)}</span>
                    {item.grossWeight !== item.netWeight && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Gross {item.grossWeight} g</span>
                      </>
                    )}
                    {item.qty > 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Qty {item.qty}</span>
                      </>
                    )}
                  </div>

                  <div className="text-xs text-[#6E6557] dark:text-[#A99E8C] font-mono tabular-nums">
                    Pure {fine} g · Est. metal value {formatINR(est)}
                    {item.makingCharge > 0 && (
                      <span>
                        {' '}
                        · MC{' '}
                        {item.makingChargeType === 'percent'
                          ? `${item.makingCharge}%`
                          : `${formatINR(item.makingCharge)}/${item.makingChargeType === 'per_gram' ? 'g' : 'pc'}`}
                      </span>
                    )}
                  </div>
                </div>

                {canWrite && (
                  <div className="pt-3 border-t border-[#F0EAE0] dark:border-[#26221B] flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-[165px] flex-1">
                      <SearchableSelect
                        ariaLabel={`Stock status for ${item.name}`}
                        value={item.status}
                        options={[
                          { value: 'in_stock', label: 'In stock' },
                          { value: 'sold', label: 'Mark sold' },
                          { value: 'with_worker', label: 'With worker' },
                          { value: 'with_dealer', label: 'With dealer' },
                        ]}
                        onChange={(val) => val && onUpdateStockStatus(item.id, val as StockStatus)}
                        placeholder="Type status..."
                        compact
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => openModal(item)}
                      className="min-h-[40px] px-3.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] inline-flex items-center gap-1.5"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Stock Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-form-title"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 id="stock-form-title" className="text-xl font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                {editing ? 'Edit Stock Item' : 'Add Stock Item'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close stock form"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6E6557]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['finished', 'Finished Item'],
                  ['raw', 'Raw Metal'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setItemKind(k)}
                  className={`min-h-[44px] px-3 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap ${
                    itemKind === k
                      ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                      : 'border border-[#DFD6C6] dark:border-[#332E25] text-[#4C453A] dark:text-[#C5BBA8]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="stk-tag" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Tag / Code
                </label>
                <input
                  id="stk-tag"
                  type="text"
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                  placeholder="YJ-CH-105"
                  className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base font-mono text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>
              {itemKind === 'finished' && (
                <SearchableSelect
                  id="stk-cat"
                  label="Category"
                  value={category}
                  options={CATEGORIES.filter((c) => c !== 'Raw Metal').map((c) => ({
                    value: c,
                    label: c,
                  }))}
                  onChange={setCategory}
                  allowCustom
                  placeholder="Type e.g. Ring, Chain, Bangle..."
                />
              )}
            </div>

            <div>
              <label htmlFor="stk-name" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                Item name *
              </label>
              <input
                id="stk-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder={itemKind === 'raw' ? 'e.g. 22K Melting Gold' : 'e.g. 22K Gold Drop Earrings'}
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

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-3 sm:col-span-1">
                <SearchableSelect
                  id="stk-purity"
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
                  placeholder="Type purity..."
                  compact
                />
              </div>
              <div>
                <label htmlFor="stk-gross" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Gross (g)
                </label>
                <input
                  id="stk-gross"
                  type="number"
                  step="0.001"
                  value={grossWeight}
                  onChange={(e) => setGrossWeight(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>
              <div>
                <label htmlFor="stk-net" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Net (g) *
                </label>
                <input
                  id="stk-net"
                  type="number"
                  step="0.001"
                  min="0.001"
                  required
                  value={netWeight}
                  onChange={(e) => setNetWeight(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>
            </div>

            {itemKind === 'finished' && (
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label htmlFor="stk-mc" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                    Making charge
                  </label>
                  <input
                    id="stk-mc"
                    type="number"
                    min="0"
                    value={makingCharge}
                    onChange={(e) => setMakingCharge(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                  />
                </div>
                <SearchableSelect
                  id="stk-mct"
                  label="Charge type"
                  value={makingChargeType}
                  options={[
                    { value: 'per_gram', label: 'Per gram' },
                    { value: 'per_piece', label: 'Per piece' },
                    { value: 'percent', label: 'Percent %' },
                  ]}
                  onChange={(v) => setMakingChargeType((v || 'per_gram') as MakingChargeType)}
                  placeholder="Type charge type..."
                  compact
                />
                <div>
                  <label htmlFor="stk-qty" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                    Qty
                  </label>
                  <input
                    id="stk-qty"
                    type="number"
                    min="1"
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                    className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                  />
                </div>
              </div>
            )}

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
                Save Stock
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
