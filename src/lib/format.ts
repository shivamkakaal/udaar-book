import { InterestPolicySnapshot } from './interest/types';

export function formatRupees(paise: number): string {
  const isNeg = paise < 0;
  const abs = Math.abs(paise) / 100;
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: abs % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${isNeg ? '-' : ''}₹${formatted}`;
}

export function formatDateIN(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function todayIST(): string {
  const now = new Date();
  const istOffset = 5.5 * 60 * 60 * 1000;
  const ist = new Date(now.getTime() + istOffset);
  return ist.toISOString().slice(0, 10);
}

export function buildWhatsAppReceiptText(params: {
  customerName: string;
  shopName: string;
  amountPaise: number;
  entryDate: string;
  interestFreeTill: string;
  policy: InterestPolicySnapshot;
  customerLink: string;
}): string {
  const { customerName, shopName, amountPaise, entryDate, interestFreeTill, policy, customerLink } = params;

  if (!policy.interestEnabled) {
    return [
      `Namaste ${customerName} ji,`,
      `Aaj ka udhaar: ${formatRupees(amountPaise)} (${formatDateIN(entryDate)}) - ${shopName}.`,
      `Bhugtan ki antim tareekh: ${formatDateIN(interestFreeTill)}.`,
      `Apna hisaab dekhein aur UPI se pay karein: ${customerLink}`,
    ].join('\n');
  }

  const rateText = `${policy.ratePercent}% ${policy.ratePeriod === 'monthly' ? 'mahina' : 'saal'} (${policy.interestType === 'simple' ? 'simple' : 'compound'})`;

  return [
    `Namaste ${customerName} ji,`,
    `Aaj ka udhaar: ${formatRupees(amountPaise)} (${formatDateIN(entryDate)}) - ${shopName}.`,
    `Bhugtan ki antim tareekh: ${formatDateIN(interestFreeTill)}. Is tareekh tak koi byaaj nahi.`,
    `Iske baad ${rateText} byaaj lagega.`,
    `Apna hisaab dekhein aur UPI se pay karein: ${customerLink}`,
  ].join('\n');
}

export function buildWhatsAppUrl(phone: string, text: string): string {
  const cleanPhone = phone.replace(/\D/g, '');
  const withCountry = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  return `https://wa.me/${withCountry}?text=${encodeURIComponent(text)}`;
}

export function buildUpiDeepLink(params: {
  upiId: string;
  shopName: string;
  amountPaise: number;
  note?: string;
}): string {
  const { upiId, shopName, amountPaise, note } = params;
  const am = (amountPaise / 100).toFixed(2);
  const query = new URLSearchParams({
    pa: upiId,
    pn: shopName,
    am,
    cu: 'INR',
    tn: note || `Udhaar payment - ${shopName}`,
  });
  return `upi://pay?${query.toString()}`;
}
