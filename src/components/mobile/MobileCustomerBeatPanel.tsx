import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertCircle,
  Clock,
  Phone,
  Search,
  Plus,
  Edit3,
  Receipt,
  Copy,
  XCircle,
  MapPin,
} from 'lucide-react';
import type { MobileBookingRecord } from './SalesmanMobileBookingApp';

export interface BeatParty {
  id: number;
  account_code: string;
  account_name: string;
  town: string;
  town_name?: string;
  area: string;
  area_name?: string;
  phone: string;
}

export interface BeatTown {
  id: number;
  town_name: string;
  areas: Array<{ id: number; area_name: string }>;
}

export interface NoOrderVisitLog {
  party_id: number;
  date: string;
  reason: string;
  note?: string;
  logged_at: string;
}

export interface PartyBeatStatusSummary {
  status: 'booked' | 'pending' | 'no_order';
  ordersCount: number;
  totalNet: number;
  latestLocalBooking: MobileBookingRecord | null;
  latestServerBookingNumber?: string;
  latestAnyLocalBooking: MobileBookingRecord | null;
  noOrderLog?: NoOrderVisitLog | null;
}

interface MobileCustomerBeatPanelProps {
  bookingDate: string;
  parties: BeatParty[];
  towns: BeatTown[];
  partyStatusMap: Map<number, PartyBeatStatusSummary>;
  onStartBookingForParty: (party: BeatParty) => void;
  onEditBooking: (booking: MobileBookingRecord) => void;
  onRepeatBooking: (booking: MobileBookingRecord) => void;
  onViewReceipt: (booking: MobileBookingRecord) => void;
  onLogNoOrder: (party: BeatParty, reason: string, note?: string) => void;
  onClearNoOrder: (partyId: number) => void;
}

const NO_ORDER_REASONS = [
  'Shop Closed',
  'Stock Already Available',
  'Owner Not Present',
  'Balance / Recovery Issue',
  'Next Beat Visit Requested',
];

export const MobileCustomerBeatPanel: React.FC<MobileCustomerBeatPanelProps> = ({
  bookingDate,
  parties,
  towns,
  partyStatusMap,
  onStartBookingForParty,
  onEditBooking,
  onRepeatBooking,
  onViewReceipt,
  onLogNoOrder,
  onClearNoOrder,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'booked' | 'no_order'>('all');
  const [townFilter, setTownFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [noOrderModalParty, setNoOrderModalParty] = useState<BeatParty | null>(null);
  const [selectedReason, setSelectedReason] = useState<string>(NO_ORDER_REASONS[0]);
  const [reasonNote, setReasonNote] = useState<string>('');

  const counts = useMemo(() => {
    let booked = 0;
    let pending = 0;
    let noOrder = 0;
    let bookedNet = 0;
    for (const p of parties) {
      const st = partyStatusMap.get(p.id);
      if (st?.status === 'booked') {
        booked++;
        bookedNet += Number(st.totalNet || 0);
      } else if (st?.status === 'no_order') {
        noOrder++;
      } else {
        pending++;
      }
    }
    const coveragePct = parties.length > 0 ? Math.round((booked / parties.length) * 100) : 0;
    return { total: parties.length, booked, pending, noOrder, bookedNet, coveragePct };
  }, [parties, partyStatusMap]);

  const filteredParties = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return parties
      .filter((p) => {
        const st = partyStatusMap.get(p.id)?.status || 'pending';
        if (statusFilter !== 'all' && st !== statusFilter) return false;
        const pTown = (p.town || p.town_name || '').toLowerCase();
        if (townFilter && pTown !== townFilter.toLowerCase()) return false;
        if (q) {
          return (
            p.account_name.toLowerCase().includes(q) ||
            (p.account_code || '').toLowerCase().includes(q) ||
            (p.phone || '').toLowerCase().includes(q) ||
            pTown.includes(q) ||
            (p.area || p.area_name || '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        // Show Pending (Red) first, then No-Order, then Booked (Green) when viewing All
        const rank = (s?: string) => (s === 'pending' ? 0 : s === 'no_order' ? 1 : 2);
        const sa = partyStatusMap.get(a.id)?.status || 'pending';
        const sb = partyStatusMap.get(b.id)?.status || 'pending';
        if (rank(sa) !== rank(sb)) return rank(sa) - rank(sb);
        return a.account_name.localeCompare(b.account_name);
      });
  }, [parties, partyStatusMap, statusFilter, townFilter, searchQuery]);

  return (
    <div className="p-3 pb-24 space-y-3 flex-1">
      {/* Beat Coverage KPI Strip */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-white flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              Customer Route Beat
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {bookingDate} · Green = Booked · Red = Pending
            </p>
          </div>
          <div className="text-right tabular-nums shrink-0">
            <div className="text-[10px] text-slate-400">Coverage</div>
            <div className="text-xs font-extrabold text-emerald-400 font-mono">
              {counts.booked}/{counts.total} ({counts.coveragePct}%)
            </div>
          </div>
        </div>

        <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${Math.min(100, counts.coveragePct)}%` }}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
          <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
            <div className="text-[11px] text-slate-400">Total Customers</div>
            <div className="text-base font-extrabold text-white font-mono">{counts.total}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-950/30 border border-emerald-700/50">
            <div className="text-[11px] text-emerald-300 font-semibold flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Order Booked
            </div>
            <div className="text-base font-extrabold text-emerald-300 font-mono">{counts.booked}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-rose-950/30 border border-rose-700/50">
            <div className="text-[11px] text-rose-300 font-semibold flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" />
              Pending Customers
            </div>
            <div className="text-base font-extrabold text-rose-300 font-mono">{counts.pending}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800">
            <div className="text-[11px] text-slate-400">Today&apos;s Total Rs.</div>
            <div className="text-base font-extrabold text-emerald-400 font-mono">
              {counts.bookedNet.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </div>
          </div>
        </div>

        {/* Filter & Search Toolbar */}
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`flex-1 px-2 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold cursor-pointer ${
                statusFilter === 'all' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              All ({counts.total})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('pending')}
              className={`flex-1 px-2 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                statusFilter === 'pending'
                  ? 'bg-rose-600 text-white'
                  : 'text-rose-300 hover:bg-rose-950/50'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" />
              Pending ({counts.pending})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('booked')}
              className={`flex-1 px-2 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer ${
                statusFilter === 'booked'
                  ? 'bg-emerald-600 text-white'
                  : 'text-emerald-300 hover:bg-emerald-950/50'
              }`}
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
              Booked ({counts.booked})
            </button>
            {counts.noOrder > 0 && (
              <button
                type="button"
                onClick={() => setStatusFilter('no_order')}
                className={`px-2.5 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                  statusFilter === 'no_order'
                    ? 'bg-amber-600 text-white'
                    : 'text-amber-300 hover:bg-amber-950/50'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                No Order ({counts.noOrder})
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2">
            <select
              value={townFilter}
              onChange={(e) => setTownFilter(e.target.value)}
              className="w-full px-3 py-2 min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
              aria-label="Filter customers by town"
            >
              <option value="">All Towns ({towns.length})</option>
              {towns.map((t) => (
                <option key={t.id} value={t.town_name}>
                  {t.town_name}
                </option>
              ))}
            </select>

            <div className="relative w-full">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search customer, code, phone or area..."
                className="w-full pl-8 pr-3 py-2 min-h-[42px] rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Customer List */}
      <div className="space-y-2.5">
        {filteredParties.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-400">
            No customers match your selected filter.
          </div>
        ) : (
          filteredParties.map((p) => {
            const summary = partyStatusMap.get(p.id) || {
              status: 'pending' as const,
              ordersCount: 0,
              totalNet: 0,
              latestLocalBooking: null,
              latestAnyLocalBooking: null,
              noOrderLog: null,
            };
            const isBooked = summary.status === 'booked';
            const isNoOrder = summary.status === 'no_order';
            const localBk = summary.latestLocalBooking;
            const isEditableLocal =
              Boolean(localBk && localBk.status !== 'Supply Generated');

            const cardClass = isBooked
              ? 'bg-emerald-950/20 border-emerald-700/50'
              : isNoOrder
              ? 'bg-amber-950/15 border-amber-700/50'
              : 'bg-rose-950/15 border-rose-700/50';

            return (
              <div
                key={p.id}
                className={`rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 ${cardClass}`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isBooked ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-emerald-300">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                        Order Booked
                      </span>
                    ) : isNoOrder ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-amber-300">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                        Visited · No Order
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-rose-300">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-500" />
                        Pending Visit
                      </span>
                    )}

                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className="text-xs font-bold text-white">{p.account_name}</span>
                    {p.account_code && (
                      <span className="text-[10px] font-mono text-slate-400">{p.account_code}</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300 tabular-nums">
                    <span>
                      {p.town || p.town_name || 'No Town'}
                      {p.area || p.area_name ? ` / ${p.area || p.area_name}` : ''}
                    </span>
                    {p.phone && (
                      <>
                        <span aria-hidden="true">·</span>
                        <a
                          href={`tel:${p.phone}`}
                          className="inline-flex items-center gap-1 text-sky-300 hover:underline font-mono"
                        >
                          <Phone className="w-3 h-3" />
                          {p.phone}
                        </a>
                      </>
                    )}
                  </div>

                  {isBooked && (
                    <div className="text-[11px] text-emerald-300 font-semibold tabular-nums">
                      {summary.ordersCount} Order(s) Today · Total Rs. {summary.totalNet.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      {localBk
                        ? ` · ${localBk.booking_number} (${localBk.status})`
                        : summary.latestServerBookingNumber
                        ? ` · ${summary.latestServerBookingNumber} (Synced)`
                        : ''}
                    </div>
                  )}

                  {isNoOrder && summary.noOrderLog && (
                    <div className="text-[11px] text-amber-200">
                      Reason: <strong>{summary.noOrderLog.reason}</strong>
                      {summary.noOrderLog.note ? ` — ${summary.noOrderLog.note}` : ''}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isBooked ? (
                    <>
                      {isEditableLocal && localBk && (
                        <button
                          type="button"
                          onClick={() => onEditBooking(localBk)}
                          className="px-3.5 py-2 min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit Invoice
                        </button>
                      )}
                      {localBk && (
                        <button
                          type="button"
                          onClick={() => onViewReceipt(localBk)}
                          className="px-3.5 py-2 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          Receipt
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onStartBookingForParty(p)}
                        className="px-3.5 py-2 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Order
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onStartBookingForParty(p)}
                        className="px-4 py-2 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Book Order
                      </button>

                      {summary.latestAnyLocalBooking && (
                        <button
                          type="button"
                          onClick={() => onRepeatBooking(summary.latestAnyLocalBooking!)}
                          className="px-3 py-2 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          title={`Repeat previous order (${summary.latestAnyLocalBooking.booking_number})`}
                        >
                          <Copy className="w-3.5 h-3.5" />
                          Repeat Last
                        </button>
                      )}

                      {isNoOrder ? (
                        <button
                          type="button"
                          onClick={() => onClearNoOrder(p.id)}
                          className="px-3 py-2 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Clear
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setNoOrderModalParty(p);
                            setSelectedReason(NO_ORDER_REASONS[0]);
                            setReasonNote('');
                          }}
                          className="px-3 py-2 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          No Order
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* No-Order Reason Modal */}
      {noOrderModalParty && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 space-y-4 text-white shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white">Log Shop Visit (No Order)</h3>
                <p className="text-xs text-slate-400">{noOrderModalParty.account_name}</p>
              </div>
              <button
                type="button"
                onClick={() => setNoOrderModalParty(null)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-slate-800 text-slate-300 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2">
              {NO_ORDER_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setSelectedReason(r)}
                  className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-left text-xs font-semibold cursor-pointer ${
                    selectedReason === r
                      ? 'bg-amber-600/20 border-amber-500 text-amber-200'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-400 mb-1">
                Optional Note
              </label>
              <input
                type="text"
                value={reasonNote}
                onChange={(e) => setReasonNote(e.target.value)}
                placeholder="e.g. Owner said visit again Thursday..."
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setNoOrderModalParty(null)}
                className="flex-1 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onLogNoOrder(noOrderModalParty, selectedReason, reasonNote.trim());
                  setNoOrderModalParty(null);
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-bold text-white cursor-pointer"
              >
                Save Visit Status
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
