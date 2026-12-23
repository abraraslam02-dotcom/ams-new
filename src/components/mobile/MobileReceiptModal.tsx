import React, { useMemo, useState } from 'react';
import { X, Copy, Check, MessageSquare, Receipt, Printer } from 'lucide-react';
import type { MobileBookingRecord } from './SalesmanMobileBookingApp';

interface MobileReceiptModalProps {
  booking: MobileBookingRecord | null;
  storeName: string;
  partyPhone?: string;
  onClose: () => void;
}

function formatWhatsAppPhone(raw?: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length === 11) {
    return `92${digits.slice(1)}`;
  }
  return digits;
}

export const MobileReceiptModal: React.FC<MobileReceiptModalProps> = ({
  booking,
  storeName,
  partyPhone,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const receiptText = useMemo(() => {
    if (!booking) return '';
    const totalTax = Number(booking.tax_amount || 0) + Number(booking.further_tax_amount || 0);
    const header = [
      `*${storeName || 'ABRAR MEDICAL STORE'}*`,
      `Order Receipt: ${booking.booking_number}`,
      `Date: ${booking.booking_date} | Mode: ${booking.payment_type}`,
      `Customer: ${booking.party_name} (${booking.party_code || '-'})`,
      `Town/Area: ${booking.town_name}${booking.area_name ? ` / ${booking.area_name}` : ''}`,
      `Salesman: ${booking.salesman_name} (${booking.salesman_code})`,
      `--------------------------------`,
    ];

    const lines = booking.items.map((it, idx) => {
      const lineTax = Number(it.tax_amount || 0) + Number(it.further_tax_amount || 0);
      const linePayable = Number(it.net_amount || 0) + lineTax;
      const variantLabel = it.variant_name ? ` (${it.variant_name})` : '';
      const bonusLabel = Number(it.bonus_quantity || 0) > 0 ? ` +${it.bonus_quantity} Bonus` : '';
      const discLabel = Number(it.discount_percent || 0) > 0 ? ` (${it.discount_percent.toFixed(1)}% off)` : '';
      return `${idx + 1}. ${it.item_name}${variantLabel} x ${it.quantity}${bonusLabel}${discLabel} = Rs. ${linePayable.toFixed(2)}`;
    });

    const footer = [
      `--------------------------------`,
      `Items: ${booking.total_items} | Qty: ${booking.total_quantity} | Bonus: ${booking.total_bonus}`,
      `Gross: Rs. ${Number(booking.gross_amount || 0).toFixed(2)}`,
      `Discount: Rs. ${Number(booking.discount_amount || 0).toFixed(2)}`,
      `Tax: Rs. ${totalTax.toFixed(2)}`,
      `*Net Payable: Rs. ${Number(booking.net_amount || 0).toFixed(2)}*`,
      booking.remarks ? `Note: ${booking.remarks}` : '',
      `Status: ${booking.status}${booking.supply_number ? ` (Supply: ${booking.supply_number})` : ''}`,
    ].filter(Boolean);

    return [...header, ...lines, ...footer].join('\n');
  }, [booking, storeName]);

  if (!booking) return null;

  const totalTax = Number(booking.tax_amount || 0) + Number(booking.further_tax_amount || 0);
  const waPhone = formatWhatsAppPhone(partyPhone);
  const whatsappUrl = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(receiptText)}`
    : `https://wa.me/?text=${encodeURIComponent(receiptText)}`;

  const handleCopy = () => {
    if (!navigator.clipboard) return;
    navigator.clipboard.writeText(receiptText).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-slate-900 border border-slate-700 rounded-t-3xl sm:rounded-3xl max-w-[440px] w-full max-h-[90vh] flex flex-col text-slate-100 shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 flex items-center justify-center">
              <Receipt className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-white">Order Booking Receipt</h3>
              <p className="text-[11px] font-mono text-emerald-300">{booking.booking_number}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
            aria-label="Close receipt preview"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          <div className="bg-white text-slate-900 rounded-2xl p-4 font-sans text-xs space-y-3 shadow-inner">
            <div className="text-center border-b border-dashed border-slate-300 pb-2.5">
              <div className="text-sm font-extrabold uppercase tracking-wide">{storeName || 'ABRAR MEDICAL STORE'}</div>
              <div className="text-[11px] text-slate-600">Salesman Field Order Confirmation</div>
              <div className="text-[11px] font-mono font-bold text-slate-800 mt-1">
                {booking.booking_number} · {booking.booking_date}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px] border-b border-dashed border-slate-300 pb-2.5">
              <div>
                <div className="text-slate-500">Customer</div>
                <div className="font-bold text-slate-900">{booking.party_name}</div>
                <div className="text-slate-600">
                  {booking.town_name}
                  {booking.area_name ? ` / ${booking.area_name}` : ''}
                </div>
              </div>
              <div className="text-right">
                <div className="text-slate-500">Salesman</div>
                <div className="font-bold text-slate-900">{booking.salesman_name}</div>
                <div className="text-slate-600">
                  {booking.payment_type} · {booking.status}
                </div>
              </div>
            </div>

            <table className="w-full text-[11px] border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-slate-300 text-slate-600">
                  <th className="py-1 text-left">Item</th>
                  <th className="py-1 text-center">Qty</th>
                  <th className="py-1 text-right">Rate</th>
                  <th className="py-1 text-right">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {booking.items.map((it, idx) => {
                  const lineTax = Number(it.tax_amount || 0) + Number(it.further_tax_amount || 0);
                  const linePayable = Number(it.net_amount || 0) + lineTax;
                  return (
                    <tr key={`${it.item_id}-${idx}`}>
                      <td className="py-1.5 pr-2">
                        <div className="font-semibold text-slate-900">
                          {it.item_name}
                          {it.variant_name ? ` (${it.variant_name})` : ''}
                        </div>
                        {(Number(it.discount_percent || 0) > 0 || Number(it.bonus_quantity || 0) > 0) && (
                          <div className="text-[10px] text-slate-500">
                            {Number(it.bonus_quantity || 0) > 0 ? `+${it.bonus_quantity} Bonus ` : ''}
                            {Number(it.discount_percent || 0) > 0 ? `Disc ${it.discount_percent.toFixed(1)}%` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 text-center font-mono font-bold">{it.quantity}</td>
                      <td className="py-1.5 text-right font-mono">{Number(it.trade_price || 0).toFixed(2)}</td>
                      <td className="py-1.5 text-right font-mono font-bold">{linePayable.toFixed(2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="border-t border-dashed border-slate-300 pt-2.5 space-y-1 text-[11px] tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Items: {booking.total_items} · Qty: {booking.total_quantity} · Bonus: {booking.total_bonus}</span>
                <span>Gross: Rs. {Number(booking.gross_amount || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Discount</span>
                <span>- Rs. {Number(booking.discount_amount || 0).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Est. Sales &amp; Further Tax</span>
                <span>Rs. {totalTax.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm font-extrabold text-slate-950 pt-1 border-t border-slate-300">
                <span>Net Payable</span>
                <span className="font-mono">Rs. {Number(booking.net_amount || 0).toFixed(2)}</span>
              </div>
              {booking.remarks && (
                <div className="pt-1 text-[10px] text-slate-600">
                  Remarks: {booking.remarks}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="p-4 border-t border-slate-800 bg-slate-950 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied Text' : 'Copy Slip'}
          </button>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-1.5"
          >
            <MessageSquare className="w-4 h-4" />
            Send on WhatsApp
          </a>

          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
            title="Print receipt"
          >
            <Printer className="w-4 h-4" />
            Print
          </button>
        </div>
      </div>
    </div>
  );
};
