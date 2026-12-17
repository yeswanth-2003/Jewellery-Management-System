import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';

export interface SearchableOption {
  value: string;
  label: string;
  sublabel?: string;
  keywords?: string;
}

interface SearchableSelectProps {
  id?: string;
  label?: string;
  ariaLabel?: string;
  value: string;
  options: SearchableOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  emptyMessage?: string;
  clearable?: boolean;
  clearLabel?: string;
  allowCustom?: boolean;
  required?: boolean;
  compact?: boolean;
  disabled?: boolean;
}

/**
 * Reusable dynamic type-and-search combobox.
 * Eliminates scrolling through native <select> dropdowns by letting users type
 * immediately to filter options across every form in the app.
 */
export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  id,
  label,
  ariaLabel,
  value,
  options,
  onChange,
  placeholder = 'Type to search...',
  emptyMessage = 'No matching options',
  clearable = false,
  clearLabel,
  allowCustom = false,
  required = false,
  compact = false,
  disabled = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const displayText = selectedOption ? selectedOption.label : value || '';

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => {
      const haystack = `${opt.label} ${opt.sublabel || ''} ${opt.keywords || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [options, query]);

  const trimmedQuery = query.trim();
  const showCustomOption =
    allowCustom &&
    trimmedQuery.length > 0 &&
    !options.some(
      (opt) =>
        opt.label.toLowerCase() === trimmedQuery.toLowerCase() ||
        opt.value.toLowerCase() === trimmedQuery.toLowerCase()
    );

  useEffect(() => {
    setHighlightIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
      setQuery('');
    }
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [open]);

  const selectValue = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
    setQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    const totalCount = filtered.length + (showCustomOption ? 1 : 0);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (totalCount > 0) {
        setHighlightIndex((i) => (i + 1) % totalCount);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open && totalCount > 0) {
        setHighlightIndex((i) => (i - 1 + totalCount) % totalCount);
      }
    } else if (e.key === 'Enter' && open) {
      e.preventDefault();
      if (showCustomOption && highlightIndex === 0) {
        selectValue(trimmedQuery);
      } else {
        const optionIdx = showCustomOption ? highlightIndex - 1 : highlightIndex;
        const target = filtered[optionIdx];
        if (target) {
          selectValue(target.value);
        } else if (showCustomOption) {
          selectValue(trimmedQuery);
        }
      }
    } else if (e.key === 'Escape') {
      setOpen(false);
      setQuery('');
      inputRef.current?.blur();
    }
  };

  return (
    <div ref={containerRef} className="relative">
      {label && (
        <label
          htmlFor={id}
          className="block text-sm font-medium text-[#3D372E] dark:text-[#D5CBB8] mb-1"
        >
          {label} {required && <span className="text-[#B91C1C] dark:text-[#F87171]">*</span>}
        </label>
      )}

      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-[#857B6B] absolute left-3 pointer-events-none" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          disabled={disabled}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-label={ariaLabel || label || placeholder}
          autoComplete="off"
          value={open ? query : displayText}
          onFocus={() => {
            if (disabled) return;
            setOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            if (disabled) return;
            if (!open) setOpen(true);
            setQuery(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder={open ? placeholder : displayText || placeholder}
          className={`w-full ${
            compact ? 'min-h-[42px] text-sm' : 'min-h-[44px] text-base'
          } rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#12100D] pl-9 ${
            clearable && value && !disabled ? 'pr-14' : 'pr-9'
          } text-[#1C1915] dark:text-[#F5EFE2] placeholder:text-[#968C7B] focus:outline-none focus:border-[#875B15] dark:focus:border-[#E8BC6E] disabled:opacity-60 disabled:cursor-not-allowed`}
        />

        <div className="absolute right-1.5 flex items-center gap-0.5">
          {clearable && value && !disabled && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                selectValue('');
              }}
              aria-label={`Clear ${label || ariaLabel || 'selection'}`}
              className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-[#857B6B] hover:text-[#1C1915] dark:hover:text-[#F5EFE2] hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={() => {
              if (disabled) return;
              if (open) {
                setOpen(false);
                setQuery('');
              } else {
                setOpen(true);
                setQuery('');
                inputRef.current?.focus();
              }
            }}
            aria-label={`Toggle ${label || ariaLabel || 'options'}`}
            className="min-h-[32px] min-w-[28px] flex items-center justify-center rounded-lg text-[#857B6B] disabled:opacity-50"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {open && !disabled && (
        <div
          role="listbox"
          className="absolute z-40 mt-1.5 w-full rounded-xl border border-[#DFD6C6] dark:border-[#332E25] bg-white dark:bg-[#1B1814] shadow-xl max-h-56 overflow-y-auto divide-y divide-[#F3EDE2] dark:divide-[#26221B]"
        >
          {clearable && clearLabel && !trimmedQuery && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => selectValue('')}
              className={`w-full px-3.5 py-2.5 text-left text-sm flex items-center justify-between gap-2 min-h-[42px] hover:bg-[#FAF6EE] dark:hover:bg-[#25211B] ${
                !value
                  ? 'font-semibold text-[#875B15] dark:text-[#E8BC6E]'
                  : 'text-[#6E6557] dark:text-[#A99E8C]'
              }`}
            >
              <span>{clearLabel}</span>
              {!value && <Check className="w-4 h-4 shrink-0" />}
            </button>
          )}

          {showCustomOption && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => selectValue(trimmedQuery)}
              className={`w-full px-3.5 py-2.5 text-left text-sm font-semibold text-[#875B15] dark:text-[#F2C57C] flex items-center gap-2 min-h-[42px] ${
                highlightIndex === 0
                  ? 'bg-[#FAF6EE] dark:bg-[#25211B]'
                  : 'hover:bg-[#FAF6EE] dark:hover:bg-[#25211B]'
              }`}
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Use &ldquo;{trimmedQuery}&rdquo;</span>
            </button>
          )}

          {filtered.length === 0 && !showCustomOption ? (
            <div className="px-3.5 py-3 text-sm text-[#6E6557] dark:text-[#A99E8C]">
              {emptyMessage}
            </div>
          ) : (
            filtered.map((opt, idx) => {
              const rowIdx = showCustomOption ? idx + 1 : idx;
              const isSelected = opt.value === value;
              const isHighlighted = rowIdx === highlightIndex;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlightIndex(rowIdx)}
                  onClick={() => selectValue(opt.value)}
                  className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 min-h-[42px] transition-colors ${
                    isHighlighted
                      ? 'bg-[#FAF6EE] dark:bg-[#25211B]'
                      : 'hover:bg-[#FAF6EE] dark:hover:bg-[#25211B]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[#1C1915] dark:text-[#F5EFE2] truncate">
                      {opt.label}
                    </div>
                    {opt.sublabel && (
                      <div className="text-xs text-[#6E6557] dark:text-[#A99E8C] truncate">
                        {opt.sublabel}
                      </div>
                    )}
                  </div>
                  {isSelected && (
                    <Check className="w-4 h-4 text-[#875B15] dark:text-[#E8BC6E] shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
