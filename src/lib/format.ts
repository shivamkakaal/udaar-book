import { InterestPolicySnapshot } from './interest/types';

export type MessageLanguage = 'english' | 'hindi' | 'hinglish';
export type MessageChannel = 'whatsapp' | 'sms';

export const SHOP_DISPLAY_NAME = 'Kathua Fresh';
export const DEFAULT_UPI_ID = '7006506721@jkb';
export const SHOP_PAYMENT_PHONE = '7006506721';
export const SHOP_WEBSITE_URL = 'https://premiumstorekathua.shop';
export const MESSAGE_FOOTER = `Order ke liye: ${SHOP_WEBSITE_URL} - ${SHOP_DISPLAY_NAME}`;
export const MESSAGE_FOOTER_EN = `Order here: ${SHOP_WEBSITE_URL} - ${SHOP_DISPLAY_NAME}`;

export function buildPaymentFooter(upiId?: string): string {
  const resolvedUpi = resolveUpiId(upiId);
  return `Payment karein:\nUPI ID: ${resolvedUpi}\nGPay / PhonePe / Paytm: ${SHOP_PAYMENT_PHONE}\n${MESSAGE_FOOTER}`;
}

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

export function formatTimeIN(isoTimestamp?: string): string {
  if (!isoTimestamp) return '';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return '';
  return d
    .toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    })
    .toUpperCase();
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
  const paymentFooter = buildPaymentFooter(upiId);

  if (language === 'english') {
    if (direction === 'got') {
      return isClear
        ? `Hello ${partyName}, we have received ${amt} at ${SHOP_DISPLAY_NAME}. Your account is now clear. Thank you!\n${paymentFooter}`
        : `Hello ${partyName}, we have received ${amt} at ${SHOP_DISPLAY_NAME}. Your remaining balance is ${bal}.\n${paymentFooter}`;
    }
    return isClear
      ? `Your ${SHOP_DISPLAY_NAME} account is now clear. Thank you!\n${paymentFooter}`
      : `Hello ${partyName}, an entry of ${amt} has been added to your ${SHOP_DISPLAY_NAME} account. Your total pending balance is ${bal}.\n${paymentFooter}`;
  }

  if (language === 'hindi') {
    if (direction === 'got') {
      return isClear
        ? `नमस्ते ${partyName} जी, ${SHOP_DISPLAY_NAME} में आपके ${amt} मिल गए हैं। आपका खाता क्लियर हो गया है। धन्यवाद!\n${paymentFooter}`
        : `नमस्ते ${partyName} जी, ${SHOP_DISPLAY_NAME} में आपके ${amt} मिल गए हैं। अब आपका बाकी बैलेंस ${bal} है।\n${paymentFooter}`;
    }
    return isClear
      ? `आपका ${SHOP_DISPLAY_NAME} खाता क्लियर हो गया है। धन्यवाद!\n${paymentFooter}`
      : `नमस्ते ${partyName} जी, आपके ${SHOP_DISPLAY_NAME} खाते में ${amt} की एंट्री हुई है। अब आपका कुल बाकी बैलेंस ${bal} है।\n${paymentFooter}`;
  }

  // Default: hinglish
  if (direction === 'got') {
    return isClear
      ? `Namaste ${partyName} ji, ${SHOP_DISPLAY_NAME} mein aapke ${amt} mil gaye hain. Aapka khata clear ho gaya hai. Dhanyavaad!\n${paymentFooter}`
      : `Namaste ${partyName} ji, ${SHOP_DISPLAY_NAME} mein aapke ${amt} mil gaye hain. Ab aapka baaki balance ${bal} hai.\n${paymentFooter}`;
  }
  return isClear
    ? `Aapka ${SHOP_DISPLAY_NAME} khata clear ho gaya hai. Dhanyavaad!\n${paymentFooter}`
    : `Namaste ${partyName} ji, aapke ${SHOP_DISPLAY_NAME} khate mein ${amt} ki entry hui hai. Ab aapka kul baaki balance ${bal} hai.\n${paymentFooter}`;
}

export function buildReminderMessage(params: {
  language?: MessageLanguage;
  partyName: string;
  balancePaise: number;
  upiId?: string;
}): string {
  const { language = 'hinglish', partyName, balancePaise, upiId } = params;
  const bal = formatRupees(Math.max(0, balancePaise));
  const paymentFooter = buildPaymentFooter(upiId);

  if (balancePaise <= 0) {
    if (language === 'english') return `Your ${SHOP_DISPLAY_NAME} account is now clear. Thank you!\n${paymentFooter}`;
    if (language === 'hindi') return `आपका ${SHOP_DISPLAY_NAME} खाता क्लियर हो गया है। धन्यवाद!\n${paymentFooter}`;
    return `Aapka ${SHOP_DISPLAY_NAME} khata clear ho gaya hai. Dhanyavaad!\n${paymentFooter}`;
  }

  if (language === 'english') {
    return `Hello ${partyName}, you have a pending balance of ${bal} at ${SHOP_DISPLAY_NAME}. Please pay soon.\n${paymentFooter}`;
  }
  if (language === 'hindi') {
    return `नमस्ते ${partyName} जी, आपके ${SHOP_DISPLAY_NAME} खाते में ${bal} बाकी है। कृपया जल्द भुगतान कर दें।\n${paymentFooter}`;
  }
  return `Namaste ${partyName} ji, aapke ${SHOP_DISPLAY_NAME} khate mein ${bal} baaki hai. Kripya jald payment kar dein.\n${paymentFooter}`;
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
  const paymentFooter = buildPaymentFooter();

  if (!policy.interestEnabled) {
    return [
      `Namaste ${customerName} ji,`,
      `Aaj ka udhaar: ${formatRupees(amountPaise)} (${formatDateIN(entryDate)}) - ${SHOP_DISPLAY_NAME}.`,
      `Bhugtan ki antim tareekh: ${formatDateIN(interestFreeTill)}.`,
      paymentFooter,
    ].join('\n');
  }

  const rateText = `${policy.ratePercent}% ${policy.ratePeriod === 'monthly' ? 'mahina' : 'saal'} (${policy.interestType === 'simple' ? 'simple' : 'compound'})`;

  return [
    `Namaste ${customerName} ji,`,
    `Aaj ka udhaar: ${formatRupees(amountPaise)} (${formatDateIN(entryDate)}) - ${SHOP_DISPLAY_NAME}.`,
    `Bhugtan ki antim tareekh: ${formatDateIN(interestFreeTill)}. Is tareekh tak koi byaaj nahi.`,
    `Iske baad ${rateText} byaaj lagega.`,
    paymentFooter,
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

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidPromiseDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}
