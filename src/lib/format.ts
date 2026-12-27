import { InterestPolicySnapshot } from './interest/types';

export type MessageLanguage = 'english' | 'hindi' | 'hinglish';
export type MessageChannel = 'whatsapp' | 'sms';

export const SHOP_DISPLAY_NAME = 'Kathua Fresh';
export const DEFAULT_UPI_ID = '7006506721@jkb';
export const SHOP_WEBSITE_URL = 'https://premiumstorekathua.shop';
export const MESSAGE_FOOTER = `Order ke liye: ${SHOP_WEBSITE_URL} - ${SHOP_DISPLAY_NAME}`;
export const MESSAGE_FOOTER_EN = `Order here: ${SHOP_WEBSITE_URL} - ${SHOP_DISPLAY_NAME}`;

export function resolveUpiId(raw?: string | null): string {
  const clean = (raw ?? '').trim();
  if (!clean || clean === 'shivam@upi') return DEFAULT_UPI_ID;
  return clean;
}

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

export function buildEntryMessage(params: {
  language?: MessageLanguage;
  partyName: string;
  direction: 'gave' | 'got';
  amountPaise: number;
  balancePaise: number;
  upiId?: string;
}): string {
  const { language = 'hinglish', partyName, direction, amountPaise, balancePaise, upiId } = params;
  const amt = formatRupees(amountPaise);
  const bal = formatRupees(Math.max(0, balancePaise));
  const isClear = balancePaise <= 0;
  const resolvedUpi = resolveUpiId(upiId);

  if (language === 'english') {
    if (direction === 'got') {
      return isClear
        ? `Hello ${partyName}, we have received ${amt}. Your account is now clear. Thank you! ${MESSAGE_FOOTER_EN}`
        : `Hello ${partyName}, we have received ${amt}. Your remaining balance is ${bal}. Pay on UPI ID: ${resolvedUpi}. ${MESSAGE_FOOTER_EN}`;
    }
    return isClear
      ? `Your account is now clear. Thank you! ${MESSAGE_FOOTER_EN}`
      : `Hello ${partyName}, an entry of ${amt} has been added to your account. Your total pending balance is ${bal}. Pay on UPI ID: ${resolvedUpi}. ${MESSAGE_FOOTER_EN}`;
  }

  if (language === 'hindi') {
    if (direction === 'got') {
      return isClear
        ? `नमस्ते ${partyName} जी, आपके ${amt} मिल गए हैं। आपका खाता क्लियर हो गया है। धन्यवाद! ${MESSAGE_FOOTER}`
        : `नमस्ते ${partyName} जी, आपके ${amt} मिल गए हैं। अब आपका बाकी बैलेंस ${bal} है। UPI ID: ${resolvedUpi} पर पेमेंट करें। ${MESSAGE_FOOTER}`;
    }
    return isClear
      ? `आपका खाता क्लियर हो गया है। धन्यवाद! ${MESSAGE_FOOTER}`
      : `नमस्ते ${partyName} जी, आपके खाते में ${amt} की एंट्री हुई है। अब आपका कुल बाकी बैलेंस ${bal} है। UPI ID: ${resolvedUpi} पर पेमेंट करें। ${MESSAGE_FOOTER}`;
  }

  // Default: hinglish
  if (direction === 'got') {
    return isClear
      ? `Namaste ${partyName} ji, aapke ${amt} mil gaye hain. Aapka khata clear ho gaya hai. Dhanyavaad! ${MESSAGE_FOOTER}`
      : `Namaste ${partyName} ji, aapke ${amt} mil gaye hain. Ab aapka baaki balance ${bal} hai. UPI ID: ${resolvedUpi} par pay karein. ${MESSAGE_FOOTER}`;
  }
  return isClear
    ? `Aapka khata clear ho gaya hai. Dhanyavaad! ${MESSAGE_FOOTER}`
    : `Namaste ${partyName} ji, aapke khate mein ${amt} ki entry hui hai. Ab aapka kul baaki balance ${bal} hai. UPI ID: ${resolvedUpi} par pay karein. ${MESSAGE_FOOTER}`;
}

export function buildReminderMessage(params: {
  language?: MessageLanguage;
  partyName: string;
  balancePaise: number;
  upiId?: string;
}): string {
  const { language = 'hinglish', partyName, balancePaise, upiId } = params;
  const bal = formatRupees(Math.max(0, balancePaise));
  const resolvedUpi = resolveUpiId(upiId);

  if (balancePaise <= 0) {
    if (language === 'english') return `Your account is now clear. Thank you! ${MESSAGE_FOOTER_EN}`;
    if (language === 'hindi') return `आपका खाता क्लियर हो गया है। धन्यवाद! ${MESSAGE_FOOTER}`;
    return `Aapka khata clear ho gaya hai. Dhanyavaad! ${MESSAGE_FOOTER}`;
  }

  if (language === 'english') {
    return `Hello ${partyName}, you have a pending balance of ${bal}. Please pay on UPI ID: ${resolvedUpi} soon. ${MESSAGE_FOOTER_EN}`;
  }
  if (language === 'hindi') {
    return `नमस्ते ${partyName} जी, आपके खाते में ${bal} बाकी है। कृपया जल्द UPI ID: ${resolvedUpi} पर भुगतान कर दें। ${MESSAGE_FOOTER}`;
  }
  return `Namaste ${partyName} ji, aapke khate mein ${bal} baaki hai. Kripya jald UPI ID: ${resolvedUpi} par payment kar dein. ${MESSAGE_FOOTER}`;
}

export function buildWhatsAppReceiptText(params: {
  customerName: string;
  shopName?: string;
  amountPaise: number;
  entryDate: string;
  interestFreeTill: string;
  policy: InterestPolicySnapshot;
  customerLink?: string;
}): string {
  const { customerName, amountPaise, entryDate, interestFreeTill, policy } = params;

  if (!policy.interestEnabled) {
    return [
      `Namaste ${customerName} ji,`,
      `Aaj ka udhaar: ${formatRupees(amountPaise)} (${formatDateIN(entryDate)}) - ${SHOP_DISPLAY_NAME}.`,
      `Bhugtan ki antim tareekh: ${formatDateIN(interestFreeTill)}.`,
      MESSAGE_FOOTER,
    ].join('\n');
  }

  const rateText = `${policy.ratePercent}% ${policy.ratePeriod === 'monthly' ? 'mahina' : 'saal'} (${policy.interestType === 'simple' ? 'simple' : 'compound'})`;

  return [
    `Namaste ${customerName} ji,`,
    `Aaj ka udhaar: ${formatRupees(amountPaise)} (${formatDateIN(entryDate)}) - ${SHOP_DISPLAY_NAME}.`,
    `Bhugtan ki antim tareekh: ${formatDateIN(interestFreeTill)}. Is tareekh tak koi byaaj nahi.`,
    `Iske baad ${rateText} byaaj lagega.`,
    MESSAGE_FOOTER,
  ].join('\n');
}

export function normalizeIndianPhone(phone: string): string {
  const cleanPhone = phone.replace(/\D/g, '');
  if (!cleanPhone) return '';
  return cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
}

export function buildWhatsAppUrl(phone: string, text: string): string {
  const withCountry = normalizeIndianPhone(phone);
  return `https://wa.me/${withCountry}?text=${encodeURIComponent(text)}`;
}

export function buildSmsUrl(phone: string, text: string): string {
  const withCountry = normalizeIndianPhone(phone);
  const target = withCountry ? `+${withCountry}` : '';
  return `sms:${target}?body=${encodeURIComponent(text)}`;
}

export function buildUpiDeepLink(params: {
  upiId?: string;
  shopName?: string;
  amountPaise: number;
  note?: string;
}): string {
  const { upiId, shopName = SHOP_DISPLAY_NAME, amountPaise, note } = params;
  const resolvedUpi = resolveUpiId(upiId);
  const query = new URLSearchParams({
    pa: resolvedUpi,
    pn: shopName,
    cu: 'INR',
    tn: note || `Udhaar payment - ${shopName}`,
  });
  if (amountPaise > 0) {
    query.set('am', (amountPaise / 100).toFixed(2));
  }
  return `upi://pay?${query.toString()}`;
}
