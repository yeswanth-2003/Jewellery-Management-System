import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Plus, Search, UserPlus, X } from 'lucide-react';
import type { Party, PartyType } from '../types';
import { DEALER_SUPPLY_TYPES, findDuplicatePartyByPhone } from '../utils/ledger';
import { SearchableSelect } from './SearchableSelect';

export interface InlineNewPartyDraft {
  name: string;
  phone: string;
  type: PartyType;
  dealerSupplyType?: string;
}

interface PartyPickerProps {
  id?: string;
  label: string;
  parties: Party[];
  allowedTypes?: PartyType[];
  defaultNewType?: PartyType;
  selectedPartyId: string;
  newPartyDraft: InlineNewPartyDraft | null;
  onSelectParty: (partyId: string) => void;
  onChangeNewPartyDraft: (draft: InlineNewPartyDraft | null) => void;
  placeholder?: string;
  required?: boolean;
}

const TYPE_LABELS: Record<PartyType, string> = {
  customer: 'Customer',
  worker: 'Worker',
  dealer: 'Dealer',
  wholesale: 'Manufacturer',
};

/**
 * Reusable Dynamic Party Picker (MVP Spec Section 6.1):
 * - Single search box by name or phone
 * - Matching parties appear as user types
 * - Allows creating a new Customer, Worker, or Dealer inline in one save without leaving the form
 * - Duplicate phone warning suggests existing party instead of creating a duplicate
 */
export const PartyPicker: React.FC<PartyPickerProps> = ({
  id = 'party-picker',
  label,
  parties,
  allowedTypes = ['customer', 'worker', 'dealer', 'wholesale'],
  defaultNewType = 'customer',
  selectedPartyId,
  newPartyDraft,
  onSelectParty,
  onChangeNewPartyDraft,
  placeholder = 'Search by name or phone...',
  required = true,
}) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  const visibleParties = useMemo(
    () => parties.filter((p) => !p.hidden && allowedTypes.includes(p.type)),
    [parties, allowedTypes]
  );

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === selectedPartyId),
    [parties, selectedPartyId]
  );

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return visibleParties.slice(0, 8);
    return visibleParties
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.phone.toLowerCase().includes(q) ||
          (p.firmName && p.firmName.toLowerCase().includes(q)) ||
          (p.dealerSupplyType && p.dealerSupplyType.toLowerCase().includes(q))
      )
      .slice(0, 8);
  }, [visibleParties, query]);

  const duplicateByPhone = useMemo(() => {
    if (!newPartyDraft?.phone) return undefined;
    return findDuplicatePartyByPhone(parties, newPartyDraft.phone);
  }, [parties, newPartyDraft?.phone]);

  const startInlineCreate = (type: PartyType) => {
    const trimmed = query.trim();
    const isMostlyDigits = /^[\d\s+\-]{5,}$/.test(trimmed);
    onSelectParty('');
    onChangeNewPartyDraft({
      name: isMostlyDigits ? '' : trimmed,
      phone: isMostlyDigits ? trimmed : '',
      type,
    });
    setOpen(false);
  };

  const clearSelection = () => {
    onSelectParty('');
    onChangeNewPartyDraft(null);
    setQuery('');
    setOpen(true);
  };

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8]">
        {label} {required && <span className="text-[#B91C1C] dark:text-[#F87171]">*</span>}
      </label>

      {selectedParty && !newPartyDraft ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[#A97624] dark:border-[#E8BC6E] bg-[#FAF6EE] dark:bg-[#1F1B15] px-4 py-3">
          <div className="min-w-0">
            <div className="font-semibold text-base text-[#1C1915] dark:text-[#F5EFE2] truncate">
              {selectedParty.name}
            </div>
            <div className="text-sm text-[#6E6557] dark:text-[#A99E8C] flex flex-wrap items-center gap-1.5">
              <span>{TYPE_LABELS[selectedParty.type]}</span>
              {selectedParty.dealerSupplyType && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{selectedParty.dealerSupplyType}</span>
                </>
              )}
              {selectedParty.phone && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{selectedParty.phone}</span>
                </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={clearSelection}
            aria-label={`Change ${label}`}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#6E6557] dark:text-[#A99E8C] hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : newPartyDraft ? (
        <div className="rounded-xl border border-[#A97624]/70 dark:border-[#E8BC6E]/60 bg-[#FAF6EE] dark:bg-[#1D1A14] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#875B15] dark:text-[#F2C57C]">
              <UserPlus className="w-4 h-4" />
              New {TYPE_LABELS[newPartyDraft.type]} (created on save)
            </div>
            <button
              type="button"
              onClick={clearSelection}
              aria-label="Cancel new party"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#6E6557] dark:text-[#A99E8C] hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {allowedTypes.length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="New party type">
              {allowedTypes.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onChangeNewPartyDraft({ ...newPartyDraft, type: t })}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    newPartyDraft.type === t
                      ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                      : 'bg-white dark:bg-[#14120F] border border-[#E6DFD1] dark:border-[#332E25] text-[#4C453A] dark:text-[#C5BBA8]'
                  }`}
                >
                  {TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${id}-new-name`} className="block text-xs font-medium text-[#595246] dark:text-[#B5AB99] mb-1">
                Full name *
              </label>
              <input
                id={`${id}-new-name`}
                type="text"
                value={newPartyDraft.name}
                onChange={(e) => onChangeNewPartyDraft({ ...newPartyDraft, name: e.target.value })}
                placeholder="e.g. Lakshmi Devi"
                className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 py-2.5 text-base text-[#1C1915] dark:text-[#F5EFE2] focus:outline-none focus:border-[#875B15] dark:focus:border-[#E8BC6E]"
                required
              />
            </div>
            <div>
              <label htmlFor={`${id}-new-phone`} className="block text-xs font-medium text-[#595246] dark:text-[#B5AB99] mb-1">
                Phone number *
              </label>
              <input
                id={`${id}-new-phone`}
                type="tel"
                value={newPartyDraft.phone}
                onChange={(e) => onChangeNewPartyDraft({ ...newPartyDraft, phone: e.target.value })}
                placeholder="10-digit mobile"
                className="w-full min-h-[44px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] px-3.5 py-2.5 text-base tabular-nums text-[#1C1915] dark:text-[#F5EFE2] focus:outline-none focus:border-[#875B15] dark:focus:border-[#E8BC6E]"
                required
              />
            </div>
          </div>

          {(newPartyDraft.type === 'dealer' || newPartyDraft.type === 'wholesale') && (
            <SearchableSelect
              id={`${id}-new-supply`}
              label="Type (what they sell)"
              value={newPartyDraft.dealerSupplyType || ''}
              options={DEALER_SUPPLY_TYPES.map((st) => ({ value: st, label: st }))}
              onChange={(val) =>
                onChangeNewPartyDraft({
                  ...newPartyDraft,
                  dealerSupplyType: val || undefined,
                })
              }
              allowCustom
              clearable
              placeholder="Type e.g. Stones, Gold Ornaments..."
              compact
            />
          )}

          {duplicateByPhone && (
            <div className="rounded-xl border border-[#C6913B]/50 bg-[#FDF5E4] dark:bg-[#2A2214] p-3 text-sm text-[#6E490F] dark:text-[#F8DFAA] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Phone already belongs to <strong>{duplicateByPhone.name}</strong> ({TYPE_LABELS[duplicateByPhone.type]}).
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  onChangeNewPartyDraft(null);
                  onSelectParty(duplicateByPhone.id);
                  setQuery('');
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C] text-xs font-semibold whitespace-nowrap shrink-0"
              >
                Use {duplicateByPhone.name}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="relative">
          <div className="relative">
            <Search className="w-4 h-4 text-[#857B6B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id={id}
              type="text"
              value={query}
              onFocus={() => setOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setOpen(true);
              }}
              placeholder={placeholder}
              autoComplete="off"
              className="w-full min-h-[46px] rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] pl-10 pr-4 py-2.5 text-base text-[#1C1915] dark:text-[#F5EFE2] placeholder:text-[#968C7B] focus:outline-none focus:border-[#875B15] dark:focus:border-[#E8BC6E]"
            />
          </div>

          {open && (
            <div className="mt-1.5 rounded-xl border border-[#E6DFD1] dark:border-[#332E25] bg-white dark:bg-[#171512] shadow-lg overflow-hidden z-30">
              {matches.length > 0 && (
                <ul className="max-h-56 overflow-y-auto divide-y divide-[#F0EAE0] dark:divide-[#26221B]">
                  {matches.map((party) => (
                    <li key={party.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectParty(party.id);
                          onChangeNewPartyDraft(null);
                          setQuery('');
                          setOpen(false);
                        }}
                        className="w-full min-h-[48px] px-4 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-[#FAF6EE] dark:hover:bg-[#221E18] transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-base font-medium text-[#1C1915] dark:text-[#F5EFE2] truncate">
                            {party.name}
                          </div>
                          <div className="text-xs text-[#6E6557] dark:text-[#A99E8C] flex items-center gap-1.5">
                            <span>{TYPE_LABELS[party.type]}</span>
                            {party.phone && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{party.phone}</span>
                              </>
                            )}
                          </div>
                        </div>
                        {selectedPartyId === party.id && (
                          <Check className="w-4 h-4 text-[#875B15] dark:text-[#E8BC6E] shrink-0" />
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {/* Inline creation action */}
              <div className="border-t border-[#ECE5D8] dark:border-[#2C271F] bg-[#FAF8F4] dark:bg-[#14120F] p-3">
                <div className="text-xs font-medium text-[#6E6557] dark:text-[#A99E8C] mb-2">
                  {query.trim()
                    ? `Add "${query.trim()}" as new:`
                    : 'Or create a new party inline:'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {allowedTypes.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => startInlineCreate(t)}
                      className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                        t === defaultNewType
                          ? 'bg-[#875B15] dark:bg-[#E8BC6E] text-white dark:text-[#12100C]'
                          : 'bg-white dark:bg-[#1D1A14] border border-[#DFD6C6] dark:border-[#332E25] text-[#2F2A22] dark:text-[#E5DCCB] hover:border-[#A97624]'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add as {TYPE_LABELS[t]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
