import type {
  ScheduleEventRecord,
  WhatsAppLinkItem,
  WhatsAppRecipient,
} from '../src/types.ts';

const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const META_WHATSAPP_GRAPH_API = 'https://graph.facebook.com/v21.0';
const DHAKA_TZ = 'Asia/Dhaka';
const DHAKA_OFFSET = '+06:00';

// ============================================================================
// ASIA/DHAKA DATE & TIME UTILITIES
// ============================================================================

export function getDhakaDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function getDhakaTimeHHMM(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === 'hour')?.value || '00';
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hour === '24' ? '00' : hour}:${minute}`;
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatTime12h(hhmm: string): string {
  if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return hhmm || '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatHumanDate(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const dt = new Date(`${dateStr}T12:00:00+06:00`);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    weekday: 'long',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

export function validateCalendarId(raw: string): string {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return 'deanoffice-fsit@daffodilvarsity.edu.bd';
  if (!/^[a-zA-Z0-9._%+\-@]+$/.test(cleaned) || cleaned.length > 256) {
    throw new Error('Invalid Google Calendar ID format. Enter a valid calendar email or "primary".');
  }
  return cleaned;
}

export function isValidDateString(val: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(val);
}

export function isValidTimeString(val: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(val);
}

// ============================================================================
// GOOGLE CALENDAR API v3 (TWO-WAY SYNC)
// ============================================================================

interface GoogleCalendarEventItem {
  id?: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  htmlLink?: string;
  created?: string;
  updated?: string;
  creator?: { email?: string };
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  extendedProperties?: { private?: Record<string, string> };
}

async function calendarFetch(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body?.error?.message) detail = body.error.message;
    } catch {
      // ignore non-JSON body
    }
    const err = new Error(detail) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res;
}

function parseGoogleDateTimeToDhaka(iso?: string): { date: string; time: string } {
  if (!iso) return { date: getDhakaDateString(), time: '' };
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
  }
  return {
    date: getDhakaDateString(dt),
    time: getDhakaTimeHHMM(dt),
  };
}

function buildGoogleEventBody(input: {
  title: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  venue: string;
  category: string;
  notes: string;
}) {
  const start = input.allDay
    ? { date: input.eventDate }
    : {
        dateTime: `${input.eventDate}T${input.startTime || '09:00'}:00${DHAKA_OFFSET}`,
        timeZone: DHAKA_TZ,
      };

  let endTimeClean = input.endTime;
  if (!input.allDay && (!endTimeClean || endTimeClean <= (input.startTime || '09:00'))) {
    const [h, m] = (input.startTime || '09:00').split(':').map(Number);
    const nextH = Math.min(23, (h || 9) + 1);
    endTimeClean = `${String(nextH).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
  }

  const end = input.allDay
    ? { date: addDaysToDateString(input.eventDate, 1) }
    : {
        dateTime: `${input.eventDate}T${endTimeClean}:00${DHAKA_OFFSET}`,
        timeZone: DHAKA_TZ,
      };

  return {
    summary: input.title.trim(),
    location: input.venue.trim() || undefined,
    description: input.notes.trim() || undefined,
    start,
    end,
    extendedProperties: {
      private: {
        fsitPortalManaged: 'true',
        fsitCategory: input.category || 'Meeting',
      },
    },
    reminders: {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: 30 }],
    },
  };
}

export async function listGoogleCalendarEvents(
  token: string,
  calendarId: string,
  startDate: string,
  endDate: string
): Promise<ScheduleEventRecord[]> {
  const safeCalId = validateCalendarId(calendarId);
  const params = new URLSearchParams({
    timeMin: `${startDate}T00:00:00${DHAKA_OFFSET}`,
    timeMax: `${endDate}T23:59:59${DHAKA_OFFSET}`,
    singleEvents: 'true',
    orderBy: 'startTime',
    timeZone: DHAKA_TZ,
    maxResults: '150',
  });

  const url = `${CALENDAR_API}/calendars/${encodeURIComponent(safeCalId)}/events?${params.toString()}`;
  const res = await calendarFetch(url, token);
  const data = (await res.json()) as { items?: GoogleCalendarEventItem[] };
  const items = (data.items || []).filter((item) => item.status !== 'cancelled');

  return items.map((item) => {
    const isAllDay = Boolean(item.start?.date && !item.start?.dateTime);
    const startParsed = isAllDay
      ? { date: item.start?.date || startDate, time: '' }
      : parseGoogleDateTimeToDhaka(item.start?.dateTime);
    const endParsed = isAllDay
      ? { date: item.end?.date || startParsed.date, time: '' }
      : parseGoogleDateTimeToDhaka(item.end?.dateTime);

    const googleEventId = item.id || '';
    const category = item.extendedProperties?.private?.fsitCategory || 'Calendar Event';

    return {
      scheduleId: `GCAL-${googleEventId}`,
      googleEventId,
      calendarId: safeCalId,
      title: item.summary?.trim() || '(Untitled Calendar Event)',
      eventDate: startParsed.date,
      startTime: startParsed.time,
      endTime: endParsed.time,
      allDay: isAllDay,
      venue: item.location?.trim() || '',
      category,
      notes: item.description?.trim() || '',
      source: 'google-calendar',
      htmlLink: item.htmlLink || '',
      recordStatus: 'Active',
      createdBy: item.creator?.email || safeCalId,
      createdAt: item.created || new Date().toISOString(),
      updatedAt: item.updated || new Date().toISOString(),
    };
  });
}

export async function createGoogleCalendarEvent(
  token: string,
  calendarId: string,
  input: {
    title: string;
    eventDate: string;
    startTime: string;
    endTime: string;
    allDay: boolean;
    venue: string;
    category: string;
    notes: string;
  }
): Promise<{ googleEventId: string; htmlLink: string }> {
  const safeCalId = validateCalendarId(calendarId);
  const url = `${CALENDAR_API}/calendars/${encodeURIComponent(safeCalId)}/events`;
  const res = await calendarFetch(url, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildGoogleEventBody(input)),
  });
  const created = (await res.json()) as { id?: string; htmlLink?: string };
  return {
    googleEventId: created.id || '',
    htmlLink: created.htmlLink || '',
  };
}

export async function updateGoogleCalendarEvent(
  token: string,
  calendarId: string,
  googleEventId: string,
  input: {
    title: string;
    eventDate: string;
    startTime: string;
    endTime: string;
    allDay: boolean;
    venue: string;
    category: string;
    notes: string;
  }
): Promise<{ googleEventId: string; htmlLink: string }> {
  const safeCalId = validateCalendarId(calendarId);
  const url = `${CALENDAR_API}/calendars/${encodeURIComponent(safeCalId)}/events/${encodeURIComponent(
    googleEventId
  )}`;
  const res = await calendarFetch(url, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(buildGoogleEventBody(input)),
  });
  const updated = (await res.json()) as { id?: string; htmlLink?: string };
  return {
    googleEventId: updated.id || googleEventId,
    htmlLink: updated.htmlLink || '',
  };
}

export async function deleteGoogleCalendarEvent(
  token: string,
  calendarId: string,
  googleEventId: string
): Promise<void> {
  const safeCalId = validateCalendarId(calendarId);
  const url = `${CALENDAR_API}/calendars/${encodeURIComponent(safeCalId)}/events/${encodeURIComponent(
    googleEventId
  )}`;
  try {
    await calendarFetch(url, token, { method: 'DELETE' });
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status;
    if (status === 404 || status === 410) return;
    throw err;
  }
}

export function buildGoogleCalendarTemplateLink(event: {
  title: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  venue: string;
  notes: string;
  calendarId?: string;
}): string {
  const dateCompact = event.eventDate.replace(/-/g, '');
  let datesParam: string;
  if (event.allDay) {
    const nextCompact = addDaysToDateString(event.eventDate, 1).replace(/-/g, '');
    datesParam = `${dateCompact}/${nextCompact}`;
  } else {
    const startCompact = `${dateCompact}T${(event.startTime || '09:00').replace(':', '')}00`;
    const endRaw = event.endTime && event.endTime > (event.startTime || '09:00') ? event.endTime : event.startTime || '10:00';
    const endCompact = `${dateCompact}T${endRaw.replace(':', '')}00`;
    datesParam = `${startCompact}/${endCompact}`;
  }
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: datesParam,
    ctz: DHAKA_TZ,
  });
  if (event.venue) params.set('location', event.venue);
  if (event.notes) params.set('details', event.notes);
  if (event.calendarId && event.calendarId !== 'primary') params.set('src', event.calendarId);
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function mergeCalendarAndPortalEvents(
  portalEvents: ScheduleEventRecord[],
  googleEvents: ScheduleEventRecord[],
  startDate: string,
  endDate: string
): ScheduleEventRecord[] {
  const activePortal = portalEvents.filter((e) => e.recordStatus === 'Active');
  const portalByGoogleId = new Map<string, ScheduleEventRecord>();
  const merged: ScheduleEventRecord[] = [];
  const seenGoogleIds = new Set<string>();

  for (const p of activePortal) {
    if (p.googleEventId) {
      portalByGoogleId.set(p.googleEventId, p);
    }
  }

  // Merge live Google Calendar items first so live edits from Google Calendar always reflect
  for (const g of googleEvents) {
    if (g.eventDate < startDate || g.eventDate > endDate) continue;
    seenGoogleIds.add(g.googleEventId);
    const matchedPortal = portalByGoogleId.get(g.googleEventId);
    if (matchedPortal) {
      merged.push({
        ...matchedPortal,
        title: g.title,
        eventDate: g.eventDate,
        startTime: g.startTime,
        endTime: g.endTime,
        allDay: g.allDay,
        venue: g.venue || matchedPortal.venue,
        notes: g.notes || matchedPortal.notes,
        htmlLink: g.htmlLink || matchedPortal.htmlLink,
        source: 'synced',
        updatedAt: g.updatedAt || matchedPortal.updatedAt,
      });
    } else {
      merged.push(g);
    }
  }

  // Add portal events that are not already represented by a live Google event
  for (const p of activePortal) {
    if (p.eventDate < startDate || p.eventDate > endDate) continue;
    if (p.googleEventId && seenGoogleIds.has(p.googleEventId)) continue;
    merged.push({
      ...p,
      htmlLink: p.htmlLink || buildGoogleCalendarTemplateLink(p),
    });
  }

  return merged.sort((a, b) => {
    const dateCmp = a.eventDate.localeCompare(b.eventDate);
    if (dateCmp !== 0) return dateCmp;
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    return (a.startTime || '').localeCompare(b.startTime || '');
  });
}

// ============================================================================
// WHATSAPP NUMBER VALIDATION, BRIEFING FORMATTER & HYBRID DELIVERY
// ============================================================================

export function normalizeWhatsAppPhone(raw: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  let cleaned = String(raw || '').trim().replace(/[\s\-().]/g, '');
  if (!cleaned) {
    return { valid: false, normalized: '', error: 'WhatsApp number is required.' };
  }
  if (cleaned.startsWith('00')) {
    cleaned = `+${cleaned.slice(2)}`;
  } else if (/^01\d{9}$/.test(cleaned)) {
    // Bangladesh local mobile format (e.g. 01712345678 -> +8801712345678)
    cleaned = `+88${cleaned}`;
  } else if (/^8801\d{9}$/.test(cleaned)) {
    cleaned = `+${cleaned}`;
  } else if (!cleaned.startsWith('+') && /^\d{10,15}$/.test(cleaned)) {
    cleaned = `+${cleaned}`;
  }

  if (!/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return {
      valid: false,
      normalized: '',
      error: 'Enter a valid WhatsApp number with country code (e.g., +8801712345678 or 01712345678).',
    };
  }
  return { valid: true, normalized: cleaned };
}

export function isWhatsAppCloudApiConfigured(): boolean {
  return Boolean(
    process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim() &&
      process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
  );
}

export function buildWhatsAppWebLink(phone: string, messageText: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(messageText)}`;
}

export function buildWhatsAppLinksForRecipients(
  recipients: WhatsAppRecipient[],
  messageText: string
): WhatsAppLinkItem[] {
  return recipients
    .filter((r) => r.isActive)
    .map((r) => ({
      recipientId: r.recipientId,
      name: r.name,
      roleTitle: r.roleTitle,
      phone: r.phone,
      url: buildWhatsAppWebLink(r.phone, messageText),
    }));
}

export function formatScheduleWhatsAppMessage(options: {
  triggerType: 'Morning Summary' | 'Before-Event Alert' | 'Manual Broadcast';
  scheduleDate: string;
  events: ScheduleEventRecord[];
  targetEvent?: ScheduleEventRecord;
  beforeEventMinutes?: number;
  calendarId: string;
}): string {
  const humanDate = formatHumanDate(options.scheduleDate);

  if (options.triggerType === 'Before-Event Alert' && options.targetEvent) {
    const ev = options.targetEvent;
    const timeLabel = ev.allDay
      ? 'All Day'
      : `${formatTime12h(ev.startTime)}${ev.endTime ? ` – ${formatTime12h(ev.endTime)}` : ''}`;
    const leadText = options.beforeEventMinutes
      ? `Upcoming in ~${options.beforeEventMinutes} min`
      : 'Upcoming Schedule Reminder';

    const lines = [
      `*FSIT Schedule Reminder (${leadText})*`,
      `Office of the Dean – FSIT, DIU`,
      ``,
      `*Event:* ${ev.title}`,
      `*Date:* ${formatHumanDate(ev.eventDate)}`,
      `*Time:* ${timeLabel} (Asia/Dhaka)`,
      ev.venue ? `*Venue:* ${ev.venue}` : null,
      ev.category ? `*Category:* ${ev.category}` : null,
      ev.notes ? `*Notes:* ${ev.notes.slice(0, 260)}` : null,
      ``,
      `Calendar: ${options.calendarId}`,
    ].filter((l): l is string => l !== null);
    return lines.join('\n');
  }

  const dayEvents = options.events
    .filter((e) => e.recordStatus === 'Active' && e.eventDate === options.scheduleDate)
    .sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return (a.startTime || '').localeCompare(b.startTime || '');
    });

  const headerTitle =
    options.triggerType === 'Morning Summary'
      ? '*Daily Schedules of FSIT — Morning Briefing*'
      : '*Daily Schedules of FSIT*';

  const lines: string[] = [
    headerTitle,
    `Office of the Dean – FSIT, Daffodil International University`,
    `Date: ${humanDate}`,
    ``,
  ];

  if (dayEvents.length === 0) {
    lines.push('No scheduled events recorded for this date.');
  } else {
    dayEvents.forEach((ev, idx) => {
      const timeLabel = ev.allDay
        ? 'All Day'
        : `${formatTime12h(ev.startTime)}${ev.endTime ? ` – ${formatTime12h(ev.endTime)}` : ''}`;
      lines.push(`${idx + 1}. *${timeLabel}* — ${ev.title}`);
      if (ev.venue) {
        lines.push(`   Venue: ${ev.venue}`);
      }
      if (ev.notes) {
        const snippet = ev.notes.replace(/\s+/g, ' ').trim().slice(0, 140);
        if (snippet) lines.push(`   Note: ${snippet}`);
      }
    });
  }

  lines.push('');
  lines.push(`Total Scheduled Items: ${dayEvents.length}`);
  lines.push(`Source Calendar: ${options.calendarId}`);
  return lines.join('\n');
}

export async function sendWhatsAppCloudMessage(
  phoneE164: string,
  messageText: string
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const accessToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();

  if (!accessToken || !phoneNumberId) {
    return {
      ok: false,
      error:
        'Automated WhatsApp Cloud API is not configured on the server (set WHATSAPP_CLOUD_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID). Use the 1-click WhatsApp links instead.',
    };
  }

  const normalized = normalizeWhatsAppPhone(phoneE164);
  if (!normalized.valid) {
    return { ok: false, error: normalized.error || 'Invalid recipient WhatsApp number.' };
  }

  const recipientDigits = normalized.normalized.replace(/[^\d]/g, '');
  const endpoint = `${META_WHATSAPP_GRAPH_API}/${encodeURIComponent(phoneNumberId)}/messages`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientDigits,
        type: 'text',
        text: {
          preview_url: false,
          body: messageText.slice(0, 4000),
        },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      return {
        ok: false,
        error: data.error?.message || `WhatsApp Cloud API returned HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      messageId: data.messages?.[0]?.id,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error contacting WhatsApp Cloud API.',
    };
  }
}
