import React, { useMemo, useRef, useState } from 'react';
import { Camera, CheckCircle2, ChevronDown, ChevronUp, ImagePlus, Plus, Trash2, X } from 'lucide-react';
import type {
  LedgerEntry,
  MetalType,
  OrderRecord,
  OrderStatus,
  Party,
  PaymentMode,
  StoreSettings,
} from '../types';
import {
  computeOrderPendingBalance,
  formatINR,
  formatWeight,
  roundGrams,
  roundRupees,
  todayIsoDate,
} from '../utils/ledger';
import { compressImageFileToDataUrl, isSafeImageDataUrl } from '../utils/image';
import { PartyPicker, type InlineNewPartyDraft } from './PartyPicker';
import { SearchableSelect } from './SearchableSelect';

interface OrdersViewProps {
  orders: OrderRecord[];
  entries: LedgerEntry[];
  parties: Party[];
  settings: StoreSettings;
  canWrite: boolean;
  onCreateOrder: (payload: {
    partyId: string;
    newParty: InlineNewPartyDraft | null;
    description: string;
    metal: MetalType;
    purity: string;
    estWeight: number;
    advance: number;
    advanceMode: PaymentMode;
    price?: number;
    dueDate: string;
    workerId?: string;
    notes?: string;
    photoDataUrl?: string;
  }) => Promise<void>;
  onUpdateOrderStatus: (orderId: string, status: OrderStatus, workerId?: string) => Promise<void>;
  onUpdateOrderPhoto: (orderId: string, photoDataUrl?: string) => Promise<void>;
  onOpenParty: (partyId: string) => void;
}

const STATUS_LABELS: Record<OrderStatus, string> = {
  placed: 'Placed',
  in_making: 'In making',
  ready: 'Ready',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const STATUS_FLOW: OrderStatus[] = ['placed', 'in_making', 'ready', 'delivered', 'cancelled'];

export const OrdersView: React.FC<OrdersViewProps> = ({
  orders,
  entries,
  parties,
  settings,
  canWrite,
  onCreateOrder,
  onUpdateOrderStatus,
  onUpdateOrderPhoto,
  onOpenParty,
}) => {
  const [filter, setFilter] = useState<'open' | OrderStatus | 'all'>('open');
  const [modalOpen, setModalOpen] = useState(false);

  // Reference image preview / edit state
  const [previewOrderId, setPreviewOrderId] = useState<string | null>(null);
  const photoTargetOrderIdRef = useRef<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoActionError, setPhotoActionError] = useState('');
  const existingOrderPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const newOrderPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // Form state
  const [partyId, setPartyId] = useState('');
  const [newParty, setNewParty] = useState<InlineNewPartyDraft | null>(null);
  const [description, setDescription] = useState('');
  const [metal, setMetal] = useState<MetalType>('gold');
  const [purity, setPurity] = useState(settings.goldPurities[1]?.label || '22K (916)');
  const [estWeight, setEstWeight] = useState('');
  const [advance, setAdvance] = useState('');
  const [advanceMode, setAdvanceMode] = useState<PaymentMode>('cash');
  const [price, setPrice] = useState('');
  const [dueDate, setDueDate] = useState(todayIsoDate());
  const [workerId, setWorkerId] = useState('');
  const [notes, setNotes] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(undefined);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [error, setError] = useState('');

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
    return orders
      .filter((o) => {
        if (filter === 'all') return true;
        if (filter === 'open') {
          return o.status === 'placed' || o.status === 'in_making' || o.status === 'ready';
        }
        return o.status === filter;
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [orders, filter]);

  const previewOrder = useMemo(
    () => (previewOrderId ? orders.find((o) => o.id === previewOrderId) || null : null),
    [orders, previewOrderId]
  );

  const openModal = () => {
    setPartyId('');
    setNewParty(null);
    setDescription('');
    setMetal('gold');
    setPurity(settings.goldPurities[1]?.label || settings.goldPurities[0]?.label || '22K (916)');
    setEstWeight('');
    setAdvance('');
    setAdvanceMode('cash');
    setPrice('');
    const d = new Date();
    d.setDate(d.getDate() + 7);
    setDueDate(d.toISOString().slice(0, 10));
    setWorkerId('');
    setNotes('');
    setPhotoDataUrl(undefined);
    setProcessingPhoto(false);
    setShowMore(false);
    setError('');
    setModalOpen(true);
  };

  const handleNewOrderPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setError('');
    setProcessingPhoto(true);
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      setPhotoDataUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load reference image.');
    } finally {
      setProcessingPhoto(false);
      try {
        input.value = '';
      } catch {
        // Ignore reset errors on detached inputs
      }
    }
  };

  const triggerExistingOrderPhotoPicker = (orderId: string) => {
    setPhotoActionError('');
    photoTargetOrderIdRef.current = orderId;
    existingOrderPhotoInputRef.current?.click();
  };

  const handleExistingOrderPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    const targetId = photoTargetOrderIdRef.current;
    if (!file || !targetId) return;
    setPhotoActionError('');
    setPhotoBusy(true);
    try {
      const dataUrl = await compressImageFileToDataUrl(file);
      await onUpdateOrderPhoto(targetId, dataUrl);
    } catch (err) {
      setPhotoActionError(err instanceof Error ? err.message : 'Could not update reference image.');
    } finally {
      setPhotoBusy(false);
      photoTargetOrderIdRef.current = null;
      try {
        input.value = '';
      } catch {
        // Ignore reset errors on detached inputs
      }
    }
  };

  const handleRemoveExistingOrderPhoto = async (orderId: string) => {
    setPhotoActionError('');
    setPhotoBusy(true);
    try {
      await onUpdateOrderPhoto(orderId, undefined);
      setPreviewOrderId(null);
    } catch (err) {
      setPhotoActionError(err instanceof Error ? err.message : 'Could not remove reference image.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!partyId && !newParty) {
      setError('Select a customer or add a new one inline.');
      return;
    }
    if (newParty && (!newParty.name.trim() || !newParty.phone.trim())) {
      setError('Enter both name and phone for the new customer.');
      return;
    }
    if (!description.trim()) {
      setError('Enter an item description.');
      return;
    }
    const w = Number(estWeight);
    if (!Number.isFinite(w) || w <= 0) {
      setError('Enter an estimated weight in grams.');
      return;
    }
    const adv = Number(advance) || 0;
    const totalP = Number(price) || 0;

    await onCreateOrder({
      partyId,
      newParty,
      description: description.trim(),
      metal,
      purity,
      estWeight: roundGrams(w),
      advance: roundRupees(Math.max(0, adv)),
      advanceMode,
      price: totalP > 0 ? roundRupees(totalP) : undefined,
      dueDate,
      workerId: workerId || undefined,
      notes: notes.trim() || undefined,
      photoDataUrl,
    });
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Hidden file input for attaching/changing reference photo on existing orders */}
      <input
        ref={existingOrderPhotoInputRef}
        type="file"
        accept="image/*"
        aria-label="Upload reference photo for order"
        onChange={handleExistingOrderPhotoChange}
        className="hidden"
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#F0EAE0] dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F]">
          {(
            [
              ['open', 'Open'],
              ['placed', 'Placed'],
              ['in_making', 'In making'],
              ['ready', 'Ready'],
              ['delivered', 'Delivered'],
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
            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            New Order
          </button>
        )}
      </div>

      {photoActionError && !previewOrder && (
        <div
          role="alert"
          className="rounded-xl border border-[#B91C1C]/40 bg-[#FEF2F2] dark:bg-[#2A1414] px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5] flex items-center justify-between gap-3"
        >
          <span>{photoActionError}</span>
          <button
            type="button"
            onClick={() => setPhotoActionError('')}
            aria-label="Dismiss error"
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-8 text-center text-base text-[#6E6557] dark:text-[#A99E8C]">
          No orders in this list.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map((order) => {
            const customer = partyById.get(order.partyId);
            const worker = order.workerId ? partyById.get(order.workerId) : undefined;
            const pending = computeOrderPendingBalance(order, entries);
            const safePhoto = isSafeImageDataUrl(order.photoDataUrl) ? order.photoDataUrl : null;
            return (
              <article
                key={order.id}
                className="rounded-2xl border border-[#E6DFD1] dark:border-[#2C271F] bg-white dark:bg-[#171512] p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start gap-3.5">
                  {safePhoto && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoActionError('');
                        setPreviewOrderId(order.id);
                      }}
                      aria-label={`View reference photo for ${order.description}`}
                      className="w-16 h-16 sm:w-20 sm:h-20 shrink-0 rounded-xl overflow-hidden border border-[#E6DFD1] dark:border-[#2C271F] bg-[#FAF8F4] dark:bg-[#12100D] hover:border-[#875B15] dark:hover:border-[#E8BC6E] transition-colors focus:outline-none focus:ring-2 focus:ring-[#875B15]"
                    >
                      <img
                        src={safePhoto}
                        alt={`Reference design for ${order.description}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  )}

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-base font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                        {order.description}
                      </h3>
                      <span className="text-xs font-semibold text-[#875B15] dark:text-[#F2C57C] whitespace-nowrap">
                        {STATUS_LABELS[order.status]}
                      </span>
                    </div>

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
                        {order.metal === 'gold' ? 'Gold' : 'Silver'} {order.purity}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Est. {formatWeight(order.estWeight, order.metal)}
                      </span>
                    </div>

                    <div className="text-sm text-[#595246] dark:text-[#B5AB99] flex flex-wrap items-center gap-x-2 gap-y-1 font-mono tabular-nums">
                      <span>Due {order.dueDate}</span>
                      {pending.totalBilled > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Total {formatINR(pending.totalBilled)}</span>
                        </>
                      )}
                      {pending.totalPaid > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#15803D] dark:text-[#4ADE80]">
                            Paid {formatINR(pending.totalPaid)}
                          </span>
                        </>
                      )}
                      {pending.totalBilled > 0 && pending.pendingAmount > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#B91C1C] dark:text-[#F87171]">
                            Pending {formatINR(pending.pendingAmount)}
                          </span>
                        </>
                      )}
                      {pending.totalBilled > 0 && pending.pendingAmount === 0 && order.status !== 'cancelled' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-sans text-xs font-semibold text-[#15803D] dark:text-[#4ADE80]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Settled
                          </span>
                        </>
                      )}
                      {worker && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans">Worker: {worker.name}</span>
                        </>
                      )}
                    </div>

                    {order.notes && (
                      <p className="text-xs text-[#6E6557] dark:text-[#A99E8C] pt-1">{order.notes}</p>
                    )}

                    {canWrite && !safePhoto && (
                      <div className="pt-1">
                        <button
                          type="button"
                          disabled={photoBusy}
                          onClick={() => triggerExistingOrderPhotoPicker(order.id)}
                          aria-label={`Add reference photo for ${order.description}`}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#DFD6C6] dark:border-[#332E25] text-xs font-medium text-[#6E6557] dark:text-[#B5AB99] hover:border-[#875B15] dark:hover:border-[#E8BC6E] hover:text-[#1C1915] dark:hover:text-[#F5EFE2] inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50"
                        >
                          <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                          <span>Add Photo</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {canWrite && (
                  <div className="pt-3 border-t border-[#F0EAE0] dark:border-[#26221B] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <SearchableSelect
                      id={`ord-status-${order.id}`}
                      ariaLabel={`Order status for ${order.description}`}
                      value={order.status}
                      options={STATUS_FLOW.map((st) => ({
                        value: st,
                        label: `Status: ${STATUS_LABELS[st]}`,
                        keywords: `${st} ${STATUS_LABELS[st]}`,
                      }))}
                      onChange={(val) =>
                        val && onUpdateOrderStatus(order.id, val as OrderStatus, order.workerId)
                      }
                      placeholder="Type status..."
                      compact
                    />

                    {workers.length > 0 && (
                      <SearchableSelect
                        ariaLabel={`Assign worker for ${order.description}`}
                        value={order.workerId || ''}
                        options={workers.map((w) => ({
                          value: w.id,
                          label: w.name,
                          sublabel: w.workerRole || w.phone,
                          keywords: `${w.name} ${w.workerRole || ''} ${w.phone}`,
                        }))}
                        onChange={(val) =>
                          onUpdateOrderStatus(order.id, order.status, val || undefined)
                        }
                        clearable
                        clearLabel="Unassigned worker"
                        placeholder="Assign worker..."
                        emptyMessage="No matching workers"
                        compact
                      />
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Reference Image Full-Size Preview Modal */}
      {previewOrder && isSafeImageDataUrl(previewOrder.photoDataUrl) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="order-photo-preview-title"
          onClick={() => setPreviewOrderId(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F] p-4 sm:p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="order-photo-preview-title"
                  className="text-base sm:text-lg font-bold text-[#1C1915] dark:text-[#F5EFE2] truncate"
                >
                  {previewOrder.description}
                </h3>
                <p className="text-xs text-[#6E6557] dark:text-[#A99E8C]">
                  Reference photo
                  {partyById.get(previewOrder.partyId)?.name
                    ? ` · ${partyById.get(previewOrder.partyId)?.name}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewOrderId(null)}
                aria-label="Close reference photo"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#6E6557] hover:text-[#1C1915] dark:hover:text-[#F5EFE2]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {photoActionError && (
              <div
                role="alert"
                className="rounded-xl border border-[#B91C1C]/40 bg-[#FEF2F2] dark:bg-[#2A1414] px-3.5 py-2.5 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                {photoActionError}
              </div>
            )}

            <div className="rounded-xl overflow-hidden border border-[#E6DFD1] dark:border-[#2C271F] bg-[#FAF8F4] dark:bg-[#12100D] flex items-center justify-center max-h-[65vh]">
              <img
                src={previewOrder.photoDataUrl}
                alt={`Reference design for ${previewOrder.description}`}
                className="max-h-[65vh] w-auto object-contain"
              />
            </div>

            {canWrite && (
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={photoBusy}
                  onClick={() => triggerExistingOrderPhotoPicker(previewOrder.id)}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-[#DFD6C6] dark:border-[#332E25] text-sm font-medium text-[#1C1915] dark:text-[#F5EFE2] inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50"
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  <span>{photoBusy ? 'Updating...' : 'Change Photo'}</span>
                </button>
                <button
                  type="button"
                  disabled={photoBusy}
                  onClick={() => handleRemoveExistingOrderPhoto(previewOrder.id)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#B91C1C]/35 text-sm font-medium text-[#B91C1C] dark:text-[#FCA5A5] inline-flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Remove Photo</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* New Order Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-order-title"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#171512] border border-[#E6DFD1] dark:border-[#2C271F] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 id="new-order-title" className="text-xl font-bold text-[#1C1915] dark:text-[#F5EFE2]">
                New Custom Order
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close order form"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6E6557]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-[#B91C1C]/40 bg-[#FEF2F2] dark:bg-[#2A1414] px-4 py-3 text-sm text-[#B91C1C] dark:text-[#FCA5A5]"
              >
                {error}
              </div>
            )}

            <PartyPicker
              id="order-customer-picker"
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
              <label htmlFor="ord-desc" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                Item description *
              </label>
              <input
                id="ord-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. 22K Bridal Gold Necklace"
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
                  className={`min-h-[44px] px-3 py-2 rounded-xl text-sm font-semibold capitalize whitespace-nowrap ${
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
                id="ord-purity"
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
                placeholder="Type purity e.g. 22K, 916..."
              />
              <div>
                <label htmlFor="ord-weight" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Est. weight (g) *
                </label>
                <input
                  id="ord-weight"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={estWeight}
                  onChange={(e) => setEstWeight(e.target.value)}
                  required
                  className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="ord-due" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Delivery date *
                </label>
                <input
                  id="ord-due"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  required
                  className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3 text-base text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>
              <div>
                <label htmlFor="ord-advance" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                  Advance paid (₹)
                </label>
                <input
                  id="ord-advance"
                  type="number"
                  step="1"
                  min="0"
                  value={advance}
                  onChange={(e) => setAdvance(e.target.value)}
                  placeholder="Auto-logs Cash Credit"
                  className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                />
              </div>
            </div>

            {/* Optional Reference Image Upload */}
            <div>
              <label
                htmlFor="ord-reference-photo"
                className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1"
              >
                Reference image (optional)
              </label>
              <input
                ref={newOrderPhotoInputRef}
                id="ord-reference-photo"
                type="file"
                accept="image/*"
                onChange={handleNewOrderPhotoChange}
                className="hidden"
              />
              {photoDataUrl ? (
                <div className="rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-[#FAF8F4] dark:bg-[#12100D] p-3 flex items-center gap-3">
                  <img
                    src={photoDataUrl}
                    alt="Selected order reference preview"
                    className="w-16 h-16 rounded-lg object-cover border border-[#E6DFD1] dark:border-[#2C271F] shrink-0"
                  />
                  <div className="flex-1 min-w-0 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={processingPhoto}
                      onClick={() => newOrderPhotoInputRef.current?.click()}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#171512] text-xs sm:text-sm font-medium text-[#1C1915] dark:text-[#F5EFE2] inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Camera className="w-4 h-4 shrink-0" />
                      <span>Change Photo</span>
                    </button>
                    <button
                      type="button"
                      disabled={processingPhoto}
                      onClick={() => setPhotoDataUrl(undefined)}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg border border-[#B91C1C]/35 text-xs sm:text-sm font-medium text-[#B91C1C] dark:text-[#FCA5A5] inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Trash2 className="w-4 h-4 shrink-0" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={processingPhoto}
                  onClick={() => newOrderPhotoInputRef.current?.click()}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-dashed border-[#D3C7B2] dark:border-[#3B3429] bg-[#FAF8F4] dark:bg-[#12100D] hover:border-[#875B15] dark:hover:border-[#E8BC6E] text-sm font-medium text-[#595246] dark:text-[#C5BBA8] inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors disabled:opacity-50"
                >
                  <ImagePlus className="w-4 h-4 shrink-0 text-[#875B15] dark:text-[#F2C57C]" />
                  <span>{processingPhoto ? 'Processing photo...' : 'Attach Reference Photo'}</span>
                </button>
              )}
            </div>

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
              <div className="space-y-3 pt-2 border-t border-[#F0EAE0] dark:border-[#26221B]">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ord-price" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                      Agreed total price (₹)
                    </label>
                    <input
                      id="ord-price"
                      type="number"
                      min="0"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base font-mono tabular-nums text-[#1C1915] dark:text-[#F5EFE2]"
                    />
                  </div>
                  <SearchableSelect
                    id="ord-adv-mode"
                    label="Advance mode"
                    value={advanceMode}
                    options={[
                      { value: 'cash', label: 'Cash' },
                      { value: 'upi', label: 'UPI' },
                      { value: 'bank', label: 'Bank' },
                    ]}
                    onChange={(v) => setAdvanceMode((v || 'cash') as PaymentMode)}
                    placeholder="Type cash, upi, bank..."
                  />
                </div>

                <SearchableSelect
                  id="ord-worker"
                  label="Assign worker"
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
                  placeholder="Type worker name or phone..."
                  emptyMessage="No matching workers"
                />

                <div>
                  <label htmlFor="ord-notes" className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1">
                    Notes
                  </label>
                  <input
                    id="ord-notes"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Design details, stone specs..."
                    className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 text-base text-[#1C1915] dark:text-[#F5EFE2]"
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
                disabled={processingPhoto}
                className="flex-1 min-h-[48px] px-4 py-2.5 rounded-xl bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-sm sm:text-base font-semibold whitespace-nowrap disabled:opacity-50"
              >
                Save Order
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
