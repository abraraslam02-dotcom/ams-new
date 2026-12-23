import React, { useState, useEffect, useRef, useMemo } from 'react';
import { ChevronDown, PlusCircle, X, Type } from 'lucide-react';
import { api } from '../../services/api';
import { Item } from '../../types/item';

interface ItemNameSelectProps {
  value: string;
  onChange: (name: string) => void;
  onSelectExistingItem?: (item: Item) => void;
  selectedExistingItemId?: number | null;
  mode?: 'create' | 'edit';
  placeholder?: string;
  className?: string;
  required?: boolean;
}

export const ItemNameSelect: React.FC<ItemNameSelectProps> = ({
  value,
  onChange,
  onSelectExistingItem,
  selectedExistingItemId = null,
  mode = 'create',
  placeholder = 'Type new item name (suggests names only)...',
  className = '',
  required = false,
}) => {
  const [items, setItems] = useState<Item[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [searchText, setSearchText] = useState(value || '');
  // Start at -1 so pressing Enter keeps the exact text the user typed unless they arrow-select a suggestion
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);

  // Sync external value into input when editing or resetting form
  useEffect(() => {
    setSearchText(value || '');
  }, [value]);

  // Fetch registered items once for lightweight name-only suggestions
  useEffect(() => {
    let active = true;
    const loadItems = async () => {
      try {
        setLoadingItems(true);
        const res = await api.getItems();
        if (active && Array.isArray(res.items)) {
          setItems(res.items);
        }
      } catch {
        // Non-fatal: user can still type any item name
      } finally {
        if (active) setLoadingItems(false);
      }
    };
    loadItems();
    return () => {
      active = false;
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const trimmedQuery = searchText.trim();

  // Deduplicated item names ONLY (never expose/load existing item attributes or records)
  const uniqueNames = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const it of items) {
      const cleanName = String(it.item_name || '').trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      names.push(cleanName);
    }
    return names;
  }, [items]);

  const filteredNames = useMemo(() => {
    if (!trimmedQuery) {
      return uniqueNames.slice(0, 60);
    }
    const tokens = trimmedQuery.toLowerCase().split(/\s+/).filter(Boolean);
    const qLower = trimmedQuery.toLowerCase();

    const matched = uniqueNames.filter((name) => {
      const lower = name.toLowerCase();
      return tokens.every((tok) => lower.includes(tok));
    });

    matched.sort((a, b) => {
      const aLower = a.toLowerCase();
      const bLower = b.toLowerCase();
      const aExact = aLower === qLower ? 0 : 1;
      const bExact = bLower === qLower ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      const aStarts = aLower.startsWith(qLower) ? 0 : 1;
      const bStarts = bLower.startsWith(qLower) ? 0 : 1;
      if (aStarts !== bStarts) return aStarts - bStarts;
      return aLower.localeCompare(bLower);
    });

    return matched.slice(0, 60);
  }, [uniqueNames, trimmedQuery]);

  const exactMatchItem = useMemo(() => {
    if (!trimmedQuery) return null;
    const qLower = trimmedQuery.toLowerCase();
    return items.find((it) => (it.item_name || '').trim().toLowerCase() === qLower) || null;
  }, [items, trimmedQuery]);

  useEffect(() => {
    setHighlightedIndex(-1);
  }, [trimmedQuery, filteredNames.length]);

  useEffect(() => {
    if (!isOpen || !listRef.current || highlightedIndex < 0) return;
    const activeEl = listRef.current.querySelector(
      `[data-name-idx="${highlightedIndex}"]`
    ) as HTMLElement | null;
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  // Autofill ONLY the name field — never load existing item records or attributes
  const handleSelectNameOnly = (selectedName: string) => {
    setSearchText(selectedName);
    onChange(selectedName);
    setIsOpen(false);
    setHighlightedIndex(-1);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(filteredNames.length > 0 ? 0 : -1);
      } else if (filteredNames.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filteredNames.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(filteredNames.length > 0 ? filteredNames.length - 1 : -1);
      } else if (filteredNames.length > 0) {
        setHighlightedIndex((prev) =>
          prev <= 0 ? filteredNames.length - 1 : prev - 1
        );
      }
    } else if (e.key === 'Enter') {
      // Only fill a suggestion if the user explicitly highlighted one with Arrow keys
      if (isOpen && highlightedIndex >= 0 && highlightedIndex < filteredNames.length) {
        e.preventDefault();
        handleSelectNameOnly(filteredNames[highlightedIndex]);
      } else if (isOpen) {
        setIsOpen(false);
      }
    } else if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        e.stopPropagation();
        setIsOpen(false);
      }
    } else if (e.key === 'Tab') {
      if (isOpen) {
        setIsOpen(false);
      }
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          type="text"
          value={searchText}
          required={required}
          autoComplete="off"
          placeholder={placeholder}
          onChange={(e) => {
            const val = e.target.value;
            setSearchText(val);
            onChange(val);
            setIsOpen(val.trim().length > 0);
          }}
          onKeyDown={handleKeyDown}
          className="w-full pl-3 pr-14 py-2 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {searchText && (
            <button
              type="button"
              tabIndex={-1}
              title="Clear item name"
              onClick={() => {
                setSearchText('');
                onChange('');
                setIsOpen(false);
                inputRef.current?.focus();
              }}
              className="p-1 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            title="Show item name suggestions"
            onClick={() => {
              setIsOpen((prev) => !prev);
              inputRef.current?.focus();
            }}
            className="p-1 text-slate-400 hover:text-emerald-600 rounded cursor-pointer"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180 text-emerald-600' : ''}`}
            />
          </button>
        </div>
      </div>

      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
          <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
            <span className="flex items-center gap-1.5">
              <Type className="w-3 h-3 text-emerald-600" />
              <span>
                Name Suggestions ({filteredNames.length}
                {uniqueNames.length > filteredNames.length ? ` of ${uniqueNames.length}` : ''})
              </span>
            </span>
            <span className="normal-case font-normal text-slate-400">
              Fills name field only
            </span>
          </div>

          <div ref={listRef} className="max-h-56 overflow-y-auto divide-y divide-slate-100">
            {loadingItems ? (
              <div className="px-3 py-3 text-center text-xs text-slate-500">
                Loading name suggestions...
              </div>
            ) : filteredNames.length === 0 ? (
              <div className="px-3 py-3 text-center space-y-0.5">
                <div className="text-xs font-semibold text-slate-600">
                  No similar name found for "{trimmedQuery}"
                </div>
                {mode === 'create' && (
                  <div className="text-[11px] text-emerald-700 flex items-center justify-center gap-1">
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>Will be saved as a new item</span>
                  </div>
                )}
              </div>
            ) : (
              filteredNames.map((name, idx) => {
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={name.toLowerCase()}
                    type="button"
                    data-name-idx={idx}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectNameOnly(name);
                    }}
                    onMouseMove={(e) => {
                      const prev = lastPointerPosRef.current;
                      if (!prev || prev.x !== e.clientX || prev.y !== e.clientY) {
                        lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
                        if (highlightedIndex !== idx) setHighlightedIndex(idx);
                      }
                    }}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isHighlighted
                        ? 'bg-emerald-50 text-emerald-950'
                        : 'hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <span className="text-xs font-semibold truncate">{name}</span>
                    <span className="text-[10px] text-slate-400 shrink-0">Fill name</span>
                  </button>
                );
              })
            )}
          </div>

          {exactMatchItem && selectedExistingItemId !== exactMatchItem.id && (
            <div className="px-3 py-1.5 bg-amber-50 border-t border-amber-200 flex items-center justify-between gap-2 text-[11px] text-amber-900">
              <span>
                Note: <strong>"{exactMatchItem.item_name}"</strong> already exists ({exactMatchItem.item_code}).
              </span>
              {onSelectExistingItem && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSearchText(exactMatchItem.item_name);
                    setIsOpen(false);
                    setHighlightedIndex(-1);
                    onSelectExistingItem(exactMatchItem);
                  }}
                  className="px-2 py-0.5 rounded bg-amber-600 text-white font-bold text-[10px] hover:bg-amber-700 cursor-pointer shrink-0"
                >
                  Load Existing Item
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
