import crypto from 'node:crypto';
import type { BookingComEmailParsed } from '@lunja/contracts';
import { parseFlexibleDate, parseMoneyToMinor } from './bookingcom-import.js';
import { OTA_CHANNELS, OTA_PROFILES, type OtaChannelCode } from './ota-channels.js';

/**
 * Booking.com email tracking — parser for Booking.com notification emails (new booking confirmations,
 * modifications and cancellations), in raw RFC 5322 form or as plain pasted text.
 *
 * No external dependency: headers + MIME multipart, quoted-printable / base64, RFC 2047 encoded words, HTML→text,
 * English/French month names, day-first numeric dates, European/US money formats.
 *
 * The parse result is intentionally conservative: unclear / missing fields become `issues` and the caller refuses
 * to import until the booking number and dates are present (cancellations only need the booking number).
 */

export interface CsvBuildResult {
  csv: string;
  mapping: Record<string, number>;
}

/* ───────────────────────── MIME decoding ───────────────────────── */

interface MimePart {
  headers: Record<string, string>;
  body: string;
}

interface CollectedText {
  plain: string[];
  html: string[];
}

function decodeBytes(buf: Buffer, charset?: string | null): string {
  const cs = (charset ?? 'utf-8').toLowerCase().trim();
  const label = cs === 'utf8' || cs === 'us-ascii' || !cs ? 'utf-8' : cs === 'iso-8859-1' || cs === 'latin1' ? 'windows-1252' : cs;
  try {
    return new TextDecoder(label).decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

function decodeQuotedPrintableBytes(input: string): Buffer {
  const soft = input.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < soft.length; i++) {
    const ch = soft[i];
    if (ch === '=' && /^[0-9A-Fa-f]{2}$/.test(soft.slice(i + 1, i + 3))) {
      bytes.push(parseInt(soft.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = soft.charCodeAt(i);
      if (code < 128) bytes.push(code);
      else bytes.push(...Buffer.from(ch, 'utf8'));
    }
  }
  return Buffer.from(bytes);
}

function decodeHeaderWords(value: string): string {
  return value.replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_m, cs: string, enc: string, text: string) => {
    try {
      const charset = cs.split('*')[0];
      const buf = enc.toLowerCase() === 'b' ? Buffer.from(text, 'base64') : decodeQuotedPrintableBytes(text.replace(/_/g, ' '));
      return decodeBytes(buf, charset);
    } catch {
      return text;
    }
  });
}

function splitHeadersBody(raw: string): MimePart {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const idx = normalized.indexOf('\n\n');
  const headText = idx >= 0 ? normalized.slice(0, idx) : '';
  const looksLikeHeaders =
    idx > 0 && /^(from|subject|to|date|message-id|content-type|mime-version|return-path|delivered-to|reply-to|sender)\s*:/im.test(headText);
  if (!looksLikeHeaders) return { headers: {}, body: normalized };
  const headers: Record<string, string> = {};
  const unfolded = headText.replace(/\n[ \t]+/g, ' ');
  for (const line of unfolded.split('\n')) {
    const m = /^([A-Za-z0-9-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    if (!(key in headers)) headers[key] = m[2].trim();
  }
  return { headers, body: normalized.slice(idx + 2) };
}

function decodePartBody(body: string, cte: string, charset?: string | null): string {
  const enc = cte.toLowerCase().trim();
  if (enc === 'base64') return decodeBytes(Buffer.from(body.replace(/\s+/g, ''), 'base64'), charset);
  if (enc === 'quoted-printable') return decodeBytes(decodeQuotedPrintableBytes(body), charset);
  return body;
}

const HTML_BLOCK_TAGS = /^(?:p|div|tr|li|h[1-6]|table|section|blockquote|ul|ol|body|html)$/i;

/**
 * Linear-time HTML → text conversion. Avoids backtracking regular expressions (`<[^>]+>` and
 * `<(style|script)[\s\S]*?<\/…>` are quadratic on attacker-controlled input such as 400 KB of `<` or unclosed tags).
 */
function htmlToText(html: string): string {
  const lower = html.toLowerCase();
  const n = html.length;
  let out = '';
  let i = 0;
  while (i < n) {
    const ch = html[i];
    if (ch !== '<') {
      out += ch;
      i += 1;
      continue;
    }
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      i = end === -1 ? n : end + 3;
      out += ' ';
      continue;
    }
    // style / script / head blocks: skip everything up to the closing tag (or end of input)
    const rawMatch = /^<(style|script|head)\b/i.exec(html.slice(i, i + 8));
    if (rawMatch) {
      const tag = rawMatch[1].toLowerCase();
      const closeIdx = lower.indexOf(`</${tag}`, i + 1);
      if (closeIdx === -1) {
        i = n;
      } else {
        const closeEnd = html.indexOf('>', closeIdx);
        i = closeEnd === -1 ? n : closeEnd + 1;
      }
      out += ' ';
      continue;
    }
    // scan to the closing '>' (quotes respected) — if none, treat '<' as plain text and continue
    let j = i + 1;
    let quote: string | null = null;
    while (j < n) {
      const c = html[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === '>') {
        break;
      }
      j += 1;
    }
    if (j >= n) {
      out += '<';
      i += 1;
      continue;
    }
    const inner = html.slice(i + 1, j).trim();
    const closing = inner.startsWith('/');
    const name = (closing ? inner.slice(1) : inner).split(/[\s/]/, 1)[0].toLowerCase();
    if (name === 'br' || name === 'hr' || HTML_BLOCK_TAGS.test(name)) out += '\n';
    else out += ' ';
    i = j + 1;
  }
  return out
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, n2: string) => String.fromCodePoint(Number(n2)));
}

function collectText(part: MimePart, depth: number, out: CollectedText): void {
  const contentTypeRaw = part.headers['content-type'] ?? 'text/plain';
  const contentType = contentTypeRaw.toLowerCase();
  const charset = /charset\s*=\s*"?([^";\s]+)/i.exec(contentTypeRaw)?.[1] ?? null;
  if (contentType.startsWith('multipart/') && depth < 5) {
    const boundary = /boundary\s*=\s*"?([^";]+)"?/i.exec(contentTypeRaw)?.[1];
    if (boundary) {
      const pieces = part.body.split(`--${boundary}`);
      for (const piece of pieces.slice(1)) {
        if (piece.startsWith('--')) break;
        const trimmed = piece.replace(/^\n/, '');
        const inner = splitHeadersBody(trimmed);
        collectText({ headers: inner.headers, body: inner.body }, depth + 1, out);
      }
      return;
    }
  }
  const decoded = decodePartBody(part.body, part.headers['content-transfer-encoding'] ?? '', charset);
  if (contentType.includes('text/html')) out.html.push(decoded);
  else if (contentType.includes('text/') || !part.headers['content-type']) out.plain.push(decoded);
}

function normalizeText(text: string): string {
  return text
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/* ───────────────────────── Field extraction ───────────────────────── */

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, janv: 1, janvier: 1,
  feb: 2, february: 2, fevr: 2, fevrier: 2, 'févr': 2, 'février': 2,
  mar: 3, march: 3, mars: 3,
  apr: 4, april: 4, avr: 4, avril: 4,
  may: 5, mai: 5,
  jun: 6, june: 6, juin: 6,
  jul: 7, july: 7, juil: 7, juillet: 7,
  aug: 8, august: 8, aout: 8, 'août': 8,
  sep: 9, sept: 9, september: 9, septembre: 9,
  oct: 10, october: 10, octobre: 10,
  nov: 11, november: 11, novembre: 11,
  dec: 12, december: 12, 'déc': 12, decembre: 12, 'décembre': 12,
};

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function monthFromToken(token: string): number | null {
  const clean = stripAccents(token.toLowerCase()).replace(/\.$/, '');
  return MONTHS[clean] ?? MONTHS[clean.slice(0, 4)] ?? MONTHS[clean.slice(0, 3)] ?? null;
}

function validIso(y: number, m: number, d: number): string {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return '';
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso) return '';
  return iso;
}

/** Parse the first date found in a free-text snippet: ISO, day-first numeric, or month-name (EN/FR). */
export function parseDateFromText(value: string): string {
  const text = value.trim();
  if (!text) return '';
  // 1) numeric formats handled by the CSV importer (ISO, DD/MM/YYYY, DD.MM.YYYY, DD-MM-YYYY)
  const numeric = /(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})|(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})/.exec(text);
  if (numeric) {
    const iso = parseFlexibleDate(numeric[0]);
    if (iso) return iso;
  }
  // 2) "12 January 2027", "12 Janv. 2027", "12th January 2027"
  let m = /(\d{1,2})(?:st|nd|rd|th)?[\s./-]+([A-Za-zÀ-ÿ]{3,12}\.?)[\s,./-]+(\d{4})/.exec(text);
  if (m) {
    const month = monthFromToken(m[2]);
    if (month) {
      const iso = validIso(Number(m[3]), month, Number(m[1]));
      if (iso) return iso;
    }
  }
  // 3) "January 12, 2027" / "Jan 12 2027"
  m = /([A-Za-zÀ-ÿ]{3,12}\.?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/.exec(text);
  if (m) {
    const month = monthFromToken(m[1]);
    if (month) {
      const iso = validIso(Number(m[3]), month, Number(m[2]));
      if (iso) return iso;
    }
  }
  return '';
}

function extractByLabel(text: string, patterns: RegExp[], pick: (value: string) => string | null): string {
  for (const source of patterns) {
    const re = new RegExp(source.source, source.flags.includes('g') ? source.flags : source.flags + 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const value = pick(m[1] ?? '');
      if (value) return value;
      if (re.lastIndex === m.index) re.lastIndex += 1;
    }
  }
  return '';
}

function cleanName(value: string): string {
  const cleaned = value
    .replace(/\s+/g, ' ')
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .replace(/[,;:]+$/, '')
    .trim();
  return cleaned.slice(0, 120);
}

function extractMoney(text: string, labels: string[]): number | null {
  for (const label of labels) {
    const re = new RegExp(
      `${label}\\s*(?:is|:|-)?\\s*((?:MAD|EUR|USD|GBP|CHF)\\s?[\\d][\\d.,\\s]{0,14}|[\\d][\\d.,\\s]{0,14}\\s?(?:MAD|EUR|USD|GBP|CHF)|[€£$]\\s?[\\d][\\d.,\\s]{0,14}|[\\d][\\d.,\\s]{0,14}\\s?[€£$])`,
      'i',
    );
    const m = re.exec(text);
    if (m) {
      const minor = parseMoneyToMinor(m[1]);
      if (minor !== null) return minor;
    }
  }
  return null;
}

function detectCurrency(text: string, amountSource?: string | null): string {
  const inAmount = amountSource ? /\b(MAD|EUR|USD|GBP|CHF)\b/i.exec(amountSource)?.[1] : undefined;
  if (inAmount) return inAmount.toUpperCase();
  if (amountSource?.includes('€')) return 'EUR';
  if (amountSource?.includes('£')) return 'GBP';
  if (amountSource?.includes('$')) return 'USD';
  const code = /\b(MAD|EUR|USD|GBP|CHF)\b/.exec(text)?.[1];
  return code ? code.toUpperCase() : '';
}

const OTA_BODY_HINTS: Record<OtaChannelCode, RegExp> = {
  booking_com: /booking\.com/i,
  expedia: /expedia(\.com| group| partner)?|hotels\.com|itinerary number|partner central/i,
  airbnb: /airbnb/i,
  agoda: /agoda/i,
  accor: /accor|accorhotels/i,
  yanolja_ezee: /yanolja|\be?zee\b|ezeetechnosys|ipms247/i,
};

/** Detects which OTA a notification email came from. Sender/subject domains win; body markers break ties. */
export function detectOtaChannel(headerHaystack: string, fullHaystack = headerHaystack): OtaChannelCode {
  const head = headerHaystack.toLowerCase();
  for (const code of OTA_CHANNELS) {
    for (const domain of OTA_PROFILES[code].senderDomains) {
      if (head.includes(domain)) return code;
    }
  }
  // "expedia" / "airbnb" brand words in the subject line (e.g. "Your Airbnb reservation")
  for (const code of OTA_CHANNELS) {
    const label = OTA_PROFILES[code].label.toLowerCase().split(/[\s(]/)[0];
    if (label.length >= 4 && head.includes(label)) return code;
  }
  for (const code of OTA_CHANNELS) {
    if (OTA_BODY_HINTS[code].test(fullHaystack)) return code;
  }
  return 'booking_com';
}

/** True when the text/address belongs to an OTA itself (must not be used as the guest's e-mail). */
export function isOtaDomainAddress(value: string): boolean {
  const v = value.toLowerCase();
  if (v.includes('lunjavillage.com')) return true;
  return OTA_CHANNELS.some((code) => OTA_PROFILES[code].senderDomains.some((d) => v.includes(d)));
}

const EMAIL_TOKEN_RE = /[^\s<>()"'`,;:]+/g;
const EMAIL_SHAPE_RE = /^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i;

/** Finds the first usable guest e-mail address in linear time (skips OTA sender/notification addresses). */
function extractGuestEmail(text: string): string {
  EMAIL_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = EMAIL_TOKEN_RE.exec(text)) !== null) {
    const raw = m[0];
    if (!raw.includes('@')) continue;
    const token = raw.replace(/^\.+|\.+$/g, '');
    if (token.length < 6 || token.length > 320) continue;
    if (!EMAIL_SHAPE_RE.test(token)) continue;
    const candidate = token.toLowerCase();
    if (isOtaDomainAddress(candidate)) continue;
    return candidate;
  }
  return '';
}

/* ───────────────────────── Main parser ───────────────────────── */

export function parseBookingComEmail(raw: string): BookingComEmailParsed {
  const root = splitHeadersBody(raw.replace(/^\uFEFF/, ''));
  const headers = root.headers;
  const collected: CollectedText = { plain: [], html: [] };
  collectText(root, 0, collected);
  const bodyText = normalizeText(collected.plain.join('\n').trim() || htmlToText(collected.html.join('\n')));
  const rawText = collected.plain.length > 0 ? collected.plain.join('\n') : htmlToText(collected.html.join('\n'));

  const from = decodeHeaderWords(headers['from'] ?? '');
  const subject = decodeHeaderWords(headers['subject'] ?? '');
  const text = normalizeText(rawText);
  const haystack = `${from}\n${subject}\n${text}`;
  const messageIdHeader = headers['message-id']?.replace(/^<|>$/g, '').trim();
  const messageId = messageIdHeader || `sha256:${crypto.createHash('sha256').update(`${subject}\n${bodyText}`).digest('hex')}`;

  // Channel detection across every OTA in the registry (sender/subject first, then body markers).
  const channel: OtaChannelCode = detectOtaChannel(`${from}\n${subject}`, haystack);

  // Booking number: "Booking number: 4829173654", "Reservation ID 71820394", "Itinerary number 7310045528816", "Confirmation number 4829 1736 54"
  let bookingNumber = '';
  const bnLabeled = /(?:booking|reservation|confirmation|itinerary|trip)\s*(?:number|no\.?|id|code|reference)\s*(?:is\s*)?[:#]?\s*([A-Z0-9][A-Z0-9-]{4,})/i.exec(haystack);
  if (bnLabeled) bookingNumber = bnLabeled[1].replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
  if (!bookingNumber) {
    const bnSpaced = /(?:booking|reservation|confirmation|itinerary)\s*(?:number|no\.?|id|code|reference)\D{0,12}?(\d[\d ]{6,}\d)/i.exec(haystack);
    if (bnSpaced) bookingNumber = bnSpaced[1].replace(/\s+/g, '');
  }
  if (!bookingNumber) {
    const bnItinerary = /(?:itinerary|trip)\s*(?:number|no\.?|id|ref(?:erence)?)?\s*(?:is\s*)?[:#]?\s*(\d{8,20})\b/i.exec(haystack);
    if (bnItinerary) bookingNumber = bnItinerary[1];
  }
  if (!bookingNumber) {
    const bnFr = /(?:num[ée]ro\s+de\s+r[ée]servation|r[ée]servation\s*n[°o]\.?|booking\s*n[°o]\.?|booking\s+reference|reference\s+number)\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,})/i.exec(haystack);
    if (bnFr) bookingNumber = bnFr[1].replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
  }
  if (!bookingNumber) {
    const bnBare = /(?:booking|reservation|r[ée]servation)\s+([0-9]{8,12})\b/i.exec(haystack);
    if (bnBare) bookingNumber = bnBare[1];
  }
  if (bookingNumber.length < 5) bookingNumber = '';

  // Dates
  const checkIn = extractByLabel(
    text,
    [/(?:check[\s-]?in(?:\s*date)?|arrival(?:\s*date)?)\s*[:\-]\s*([^\n]{3,80})/i, /(?:check[\s-]?in(?:\s*date)?|arrival(?:\s*date)?)\s+([^\n]{3,50})/i],
    parseDateFromText,
  );
  const checkOut = extractByLabel(
    text,
    [/(?:check[\s-]?out(?:\s*date)?|departure(?:\s*date)?)\s*[:\-]\s*([^\n]{3,80})/i, /(?:check[\s-]?out(?:\s*date)?|departure(?:\s*date)?)\s+([^\n]{3,50})/i],
    parseDateFromText,
  );

  // Guest name
  const guestRaw = extractByLabel(
    text,
    [
      /(?:guest(?:'s)?\s*name|name\s+of\s+(?:the\s+)?guest|lead\s+guest|main\s+guest|primary\s+guest|guest\s+full\s+name|booked\s+by)\s*[:\-]\s*([^\n]{2,120})/i,
      /(?:nom\s+du\s+client|nom\s+du\s+voyageur|voyageur|client)\s*[:\-]\s*([^\n]{2,120})/i,
      /^\s*(?:guest|guest name|travell?er|primary guest|lead guest)\s*[:\-]\s*([^\n]{2,120})/im,
      /^\s*name\s*[:\-]\s*([^\n]{2,120})/im,
    ],
    (v) => cleanName(v),
  );
  const guestName = guestRaw;

  // Contact details (skip OTA addresses). Tokenised linearly: a global `[A-Z0-9._%+-]+@…` regex is quadratic on
  // long text without an '@' (e.g. 400 KB of 'a').
  const email = extractGuestEmail(text);
  const phone = extractByLabel(text, [/(?:guest\s*)?phone(?:\s*number)?\s*[:\-]\s*(\+?[\d ().-]{6,24})/i], (v) => v.trim());

  // Room, rate, occupancy
  const roomType = extractByLabel(
    text,
    [/(?:room\s*type|room\s*name|room\s*description|accommodation(?:\s*type)?|room\s*category|type\s*of\s*room)\s*[:\-]\s*([^\n]{2,90})/i],
    (v) => cleanName(v),
  );
  const ratePlan = extractByLabel(text, [/(?:rate\s*plan|meal\s*plan|board(?:\s*type)?|room\s*rate)\s*[:\-]\s*([^\n]{2,90})/i], (v) => cleanName(v));

  const pickInt = (patterns: RegExp[]): number | null => {
    for (const re of patterns) {
      const m = re.exec(text);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n)) return Math.trunc(n);
      }
    }
    return null;
  };
  const adults = pickInt([/adults?\s*[:\-]\s*(\d{1,2})/i, /(?:^|[^\d])(\d{1,2})\s+adults?\b/i, /(?:^|[^\d])(\d{1,2})\s+adultes?\b/i]);
  const children = pickInt([/children\s*[:\-]\s*(\d{1,2})/i, /(?:^|[^\d])(\d{1,2})\s+children\b/i, /(?:^|[^\d])(\d{1,2})\s+enfants?\b/i]);
  const rooms = pickInt([/^\s*rooms\s*[:\-]\s*(\d{1,2})/im, /number\s+of\s+rooms\s*[:\-]\s*(\d{1,2})/i, /rooms\s*[:\-]\s*(\d{1,2})/i, /(?:^|[^\d])(\d{1,2})\s+rooms\b/i]);

  // Amounts
  const totalRaw = /(?:total\s*(?:price|amount|cost)?(?:\s+for\s+the\s+stay)?|price\s*total|amount\s*due|grand\s*total)\s*(?:is|:|-)?\s*((?:MAD|EUR|USD|GBP|CHF)\s?[\d][\d.,\s]{0,14}|[\d][\d.,\s]{0,14}\s?(?:MAD|EUR|USD|GBP|CHF)|[€£$]\s?[\d][\d.,\s]{0,14}|[\d][\d.,\s]{0,14}\s?[€£$])/i.exec(text);
  const totalMinor = totalRaw ? parseMoneyToMinor(totalRaw[1]) : extractMoney(text, ['total', 'amount']);
  const commissionRaw = /commission\s*(?:amount|incl\.?\s*tax)?\s*(?:is|:|-)?\s*((?:MAD|EUR|USD|GBP|CHF)\s?[\d][\d.,\s]{0,14}|[\d][\d.,\s]{0,14}\s?(?:MAD|EUR|USD|GBP|CHF)|[€£$]\s?[\d][\d.,\s]{0,14})/i.exec(text);
  const commissionMinor = commissionRaw ? parseMoneyToMinor(commissionRaw[1]) : null;
  const currency = detectCurrency(haystack, totalRaw?.[1] ?? null);

  // Kind detection
  const top = `${subject}\n${text.slice(0, 500)}`;
  let kind: BookingComEmailParsed['kind'] = 'unknown';
  const cancellationSubject = /(cancel|annul|storn|cancelaci[oó]n|cancellazione)/i.test(subject);
  const cancellationBody =
    /(has been cancell?ed|was cancell?ed|is now cancell?ed|booking (?:has been )?cancell?ed|cancellation confirmation|a été annul[ée]e?|annulation (?:de|d'une) (?:la )?réservation|est annul[ée]e?)/i.test(text);
  if (cancellationSubject || cancellationBody) kind = 'cancellation';
  else if (/(modif|chang|updated|modificat|geändert|modificaci[oó]n)/i.test(subject)) kind = 'modification';
  else if (/(booking\s*(?:is\s*)?confirmed|booking\s*confirmed|new booking|you have a new booking|new reservation|you have a new reservation|reservation confirmed|nouvelle réservation|réservation confirmée|bestätigt|confirmed!)/i.test(top)) kind = 'confirmation';
  else if (bookingNumber && checkIn && checkOut) kind = 'confirmation';

  const otaSender = OTA_CHANNELS.some((code) => OTA_PROFILES[code].senderDomains.some((d) => `${from}\n${subject}`.toLowerCase().includes(d)));
  const recognized = otaSender || Boolean(bookingNumber && (checkIn || kind !== 'unknown'));

  const issues: string[] = [];
  if (!recognized) issues.push('This does not look like an OTA reservation notification email (Booking.com, Expedia, Airbnb, Agoda, Accor, eZee).');
  if (!bookingNumber) issues.push('Booking number not found in the email.');
  if (kind === 'unknown') issues.push('Could not tell whether this is a confirmation or a cancellation email.');
  if (kind !== 'cancellation' && kind !== 'unknown') {
    if (!checkIn) issues.push('Check-in date not found in the email (use the CSV import for this booking).');
    if (!checkOut) issues.push('Check-out date not found in the email (use the CSV import for this booking).');
    if (checkIn && checkOut && checkOut <= checkIn) issues.push('Check-out must be after check-in.');
  }

  return {
    channel,
    messageId,
    from: from.slice(0, 300),
    subject: subject.slice(0, 500),
    date: headers['date'] ?? null,
    kind,
    status: kind === 'cancellation' ? 'cancelled' : kind === 'unknown' ? 'unknown' : 'confirmed',
    bookingNumber,
    guestName,
    email,
    phone,
    checkIn,
    checkOut,
    roomType,
    ratePlan,
    adults,
    children,
    rooms,
    totalMinor,
    commissionMinor,
    currency,
    recognized,
    issues,
  };
}

/* ───────────────────────── Parsed email → CSV row for the existing importer ───────────────────────── */

function csvCell(value: string): string {
  return /[;"\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Build a one-row CSV (same layout as the Extranet export) + explicit mapping, so the email import reuses the
 *  CSV importer's validation, mapping, overbooking handling, folio, audit and webhook logic untouched. */
export function buildCsvFromBookingEmail(parsed: BookingComEmailParsed): CsvBuildResult {
  const header = 'Booking number;Booked on;Status;Guest name;Guest e-mail;Guest phone;Check-in;Check-out;Room type;Rate plan;Adults;Children;Rooms;Total price;Currency;Commission';
  const row = [
    parsed.bookingNumber,
    '',
    parsed.kind === 'cancellation' ? 'cancelled' : 'confirmed',
    parsed.guestName,
    parsed.email,
    parsed.phone,
    parsed.checkIn,
    parsed.checkOut,
    parsed.roomType,
    parsed.ratePlan,
    String(parsed.adults ?? 2),
    String(parsed.children ?? 0),
    String(parsed.rooms ?? 1),
    parsed.totalMinor !== null ? (parsed.totalMinor / 100).toFixed(2) : '',
    parsed.currency,
    parsed.commissionMinor !== null ? (parsed.commissionMinor / 100).toFixed(2) : '',
  ];
  const mapping = {
    bookingNumber: 0,
    bookedAt: -1,
    status: 2,
    guestName: 3,
    email: 4,
    phone: 5,
    checkIn: 6,
    checkOut: 7,
    roomType: 8,
    ratePlan: 9,
    adults: 10,
    children: 11,
    rooms: 12,
    total: 13,
    currency: 14,
    commission: 15,
  };
  return { csv: [header, row.map(csvCell).join(';')].join('\n'), mapping };
}
