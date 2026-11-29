import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  Calendar,
  CalendarPlus,
  Check,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Send,
  Settings2,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  ScheduleEventRecord,
  WhatsAppLinkItem,
  WhatsAppRecipient,
  WorkspaceBootstrapData,
} from '../types';
import {
  addWhatsAppRecipient,
  createScheduleEvent,
  deleteScheduleEvent,
  deleteWhatsAppRecipient,
  dispatchWhatsAppNotification,
  fetchSchedules,
  updateScheduleEvent,
  updateScheduleSettings,
  updateWhatsAppRecipient,
} from '../services/api';
import { formatDateTime, type ConfirmDialogState, type ToastItem } from './CommonUI';

interface DailySchedulesViewProps {
  data: WorkspaceBootstrapData;
  initialOpenForm?: boolean;
  initialFocusWhatsApp?: boolean;
  onRequestConfirm: (cfg: Omit<ConfirmDialogState, 'open'>) => void;
  onToast: (type: ToastItem['type'], message: string) => void;
  onRefreshWorkspace: () => Promise<void>;
}

const DHAKA_TZ = 'Asia/Dhaka';

export function getTodayDhakaStr(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function getNowDhakaHHMM(): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const h = parts.find((p) => p.type === 'hour')?.value || '00';
  const m = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${h === '24' ? '00' : h}:${m}`;
}

export function formatTime12hClient(hhmm: string): string {
  if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return hhmm || '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${period}`;
}

export function formatHumanDateClient(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const dt = new Date(`${dateStr}T12:00:00+06:00`);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

function addDaysClient(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function buildClientWhatsAppMessage(options: {
  triggerType: 'Morning Summary' | 'Before-Event Alert' | 'Manual Broadcast';
  scheduleDate: string;
  events: ScheduleEventRecord[];
  targetEvent?: ScheduleEventRecord | null;
  beforeEventMinutes: number;
  calendarId: string;
}): string {
  if (options.triggerType === 'Before-Event Alert' && options.targetEvent) {
    const ev = options.targetEvent;
    const timeStr = ev.allDay
      ? 'All Day'
      : `${formatTime12hClient(ev.startTime)}${ev.endTime ? ` – ${formatTime12hClient(ev.endTime)}` : ''}`;
    return [
      `*FSIT Schedule Reminder (Upcoming in ~${options.beforeEventMinutes} min)*`,
      `Office of the Dean – FSIT, DIU`,
      ``,
      `*Event:* ${ev.title}`,
      `*Date:* ${formatHumanDateClient(ev.eventDate)}`,
      `*Time:* ${timeStr} (Asia/Dhaka)`,
      ev.venue ? `*Venue:* ${ev.venue}` : null,
      ev.category ? `*Category:* ${ev.category}` : null,
      ev.notes ? `*Notes:* ${ev.notes.slice(0, 260)}` : null,
      ``,
      `Calendar: ${options.calendarId}`,
    ]
      .filter((l): l is string => l !== null)
      .join('\n');
  }

  const dayEvents = options.events
    .filter((e) => e.recordStatus === 'Active' && e.eventDate === options.scheduleDate)
    .sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return (a.startTime || '').localeCompare(b.startTime || '');
    });

  const titleLine =
    options.triggerType === 'Morning Summary'
      ? '*Daily Schedules of FSIT — Morning Briefing*'
      : '*Daily Schedules of FSIT*';

  const lines: string[] = [
    titleLine,
    `Office of the Dean – FSIT, Daffodil International University`,
    `Date: ${formatHumanDateClient(options.scheduleDate)}`,
    ``,
  ];

  if (dayEvents.length === 0) {
    lines.push('No scheduled events recorded for this date.');
  } else {
    dayEvents.forEach((ev, idx) => {
      const timeStr = ev.allDay
        ? 'All Day'
        : `${formatTime12hClient(ev.startTime)}${ev.endTime ? ` – ${formatTime12hClient(ev.endTime)}` : ''}`;
      lines.push(`${idx + 1}. *${timeStr}* — ${ev.title}`);
      if (ev.venue) lines.push(`   Venue: ${ev.venue}`);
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

function buildWaLink(phone: string, text: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

const CATEGORIES = ['Meeting', 'Academic', 'Appointment', 'Inspection', 'Deadline', 'General'];

export const DailySchedulesView: React.FC<DailySchedulesViewProps> = ({
  data,
  initialOpenForm = false,
  initialFocusWhatsApp = false,
  onRequestConfirm,
  onToast,
  onRefreshWorkspace,
}) => {
  const canEdit = data.currentUser.role === 'Administrator' || data.currentUser.role === 'Editor';
  const todayStr = getTodayDhakaStr();
  const activeCalendarId = data.config.calendarId || 'deanoffice-fsit@daffodilvarsity.edu.bd';
  const morningSummaryTime = data.config.morningSummaryTime || '08:30';
  const beforeEventMinutes = Number(data.config.beforeEventMinutes || 30);

  // Schedule View State
  const [range, setRange] = useState<'today' | 'tomorrow' | 'week' | 'custom'>('today');
  const [customDate, setCustomDate] = useState(todayStr);
  const [events, setEvents] = useState<ScheduleEventRecord[]>(data.scheduleEvents || []);
  const [syncingCalendar, setSyncingCalendar] = useState(false);
  const [calendarSynced, setCalendarSynced] = useState<boolean>(Boolean(data.calendarSynced));
  const [calendarError, setCalendarError] = useState<string | undefined>(data.calendarError);

  // Add / Edit Schedule Form State
  const [showForm, setShowForm] = useState(initialOpenForm);
  const [editingEvent, setEditingEvent] = useState<ScheduleEventRecord | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState(todayStr);
  const [formAllDay, setFormAllDay] = useState(false);
  const [formStartTime, setFormStartTime] = useState('10:00');
  const [formEndTime, setFormEndTime] = useState('11:00');
  const [formVenue, setFormVenue] = useState('Dean Conference Room, FSIT');
  const [formCategory, setFormCategory] = useState('Meeting');
  const [formNotes, setFormNotes] = useState('');
  const [formSyncGoogle, setFormSyncGoogle] = useState(true);
  const [savingEvent, setSavingEvent] = useState(false);

  // WhatsApp Recipients State
  const [recipients, setRecipients] = useState<WhatsAppRecipient[]>(data.whatsappRecipients || []);
  const [showAddRecipient, setShowAddRecipient] = useState(false);
  const [editingRecipientId, setEditingRecipientId] = useState<string | null>(null);
  const [recName, setRecName] = useState('');
  const [recRole, setRecRole] = useState('');
  const [recPhone, setRecPhone] = useState('');
  const [recMorning, setRecMorning] = useState(true);
  const [recBeforeEvent, setRecBeforeEvent] = useState(true);
  const [savingRecipient, setSavingRecipient] = useState(false);

  // WhatsApp Message Builder & Dispatch State
  const [triggerType, setTriggerType] = useState<'Morning Summary' | 'Before-Event Alert' | 'Manual Broadcast'>(
    'Morning Summary'
  );
  const [selectedEventForAlert, setSelectedEventForAlert] = useState<ScheduleEventRecord | null>(null);
  const [messageText, setMessageText] = useState('');
  const [messageEditedManually, setMessageEditedManually] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [dispatchingWa, setDispatchingWa] = useState(false);
  const [lastPreparedLinks, setLastPreparedLinks] = useState<WhatsAppLinkItem[]>([]);

  // Settings State
  const [showSettings, setShowSettings] = useState(false);
  const [cfgCalendarId, setCfgCalendarId] = useState(activeCalendarId);
  const [cfgMorningTime, setCfgMorningTime] = useState(morningSummaryTime);
  const [cfgLeadMin, setCfgLeadMin] = useState(beforeEventMinutes);
  const [savingSettings, setSavingSettings] = useState(false);

  const whatsappPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setRecipients(data.whatsappRecipients || []);
  }, [data.whatsappRecipients]);

  useEffect(() => {
    setCfgCalendarId(data.config.calendarId || 'deanoffice-fsit@daffodilvarsity.edu.bd');
    setCfgMorningTime(data.config.morningSummaryTime || '08:30');
    setCfgLeadMin(Number(data.config.beforeEventMinutes || 30));
  }, [data.config]);

  useEffect(() => {
    if (initialFocusWhatsApp && whatsappPanelRef.current) {
      whatsappPanelRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [initialFocusWhatsApp]);

  const activeFocusDate = useMemo(() => {
    if (range === 'tomorrow') return addDaysClient(todayStr, 1);
    if (range === 'custom') return customDate || todayStr;
    return todayStr;
  }, [range, customDate, todayStr]);

  const loadRangeFromServer = useCallback(
    async (
      targetRange: 'today' | 'tomorrow' | 'week' | 'custom',
      targetCustomDate?: string,
      showSuccessToast = false
    ) => {
      setSyncingCalendar(true);
      try {
        const res = await fetchSchedules({
          range: targetRange,
          date: targetRange === 'custom' ? targetCustomDate || customDate : undefined,
        });
        setEvents(res.events);
        setCalendarSynced(res.calendarSynced);
        setCalendarError(res.calendarError);
        if (showSuccessToast) {
          onToast(
            res.calendarError ? 'info' : 'success',
            res.calendarSynced
              ? `Synced ${res.events.length} schedule event(s) from Google Calendar (${res.activeCalendarId}).`
              : `Loaded ${res.events.length} schedule event(s) from institutional workspace.`
          );
        }
      } catch (err: unknown) {
        onToast('error', err instanceof Error ? err.message : 'Failed to sync schedules.');
      } finally {
        setSyncingCalendar(false);
      }
    },
    [customDate, onToast]
  );

  useEffect(() => {
    loadRangeFromServer(range, customDate, false);
  }, [range, customDate, loadRangeFromServer]);

  // Auto-compose WhatsApp message whenever schedule events / focus date / trigger change (unless user edited manually)
  useEffect(() => {
    if (messageEditedManually) return;
    const autoText = buildClientWhatsAppMessage({
      triggerType,
      scheduleDate: selectedEventForAlert?.eventDate || activeFocusDate,
      events,
      targetEvent: selectedEventForAlert,
      beforeEventMinutes,
      calendarId: activeCalendarId,
    });
    setMessageText(autoText);
  }, [
    events,
    activeFocusDate,
    triggerType,
    selectedEventForAlert,
    beforeEventMinutes,
    activeCalendarId,
    messageEditedManually,
  ]);

  // Detect live due alerts (Morning Summary due or Before-Event Alert due)
  const dueAlert = useMemo(() => {
    const nowHHMM = getNowDhakaHHMM();
    const [nowH, nowM] = nowHHMM.split(':').map(Number);
    const nowMin = nowH * 60 + nowM;

    const todayEvents = (data.scheduleEvents || []).filter(
      (e) => e.recordStatus === 'Active' && e.eventDate === todayStr
    );

    // 1. Check upcoming event within beforeEventMinutes
    for (const ev of todayEvents) {
      if (ev.allDay || !ev.startTime) continue;
      const [eh, em] = ev.startTime.split(':').map(Number);
      const diff = eh * 60 + em - nowMin;
      if (diff >= 0 && diff <= beforeEventMinutes) {
        return {
          kind: 'Before-Event Alert' as const,
          label: `"${ev.title}" starts in ${diff} min (${formatTime12hClient(ev.startTime)})${
            ev.venue ? ` at ${ev.venue}` : ''
          }.`,
          event: ev,
        };
      }
    }

    // 2. Check morning summary if past morningSummaryTime and not logged today
    const alreadySentMorning = (data.whatsappLogs || []).some(
      (l) => l.scheduleDate === todayStr && l.triggerType === 'Morning Summary'
    );
    if (todayEvents.length > 0 && nowHHMM >= morningSummaryTime && !alreadySentMorning) {
      return {
        kind: 'Morning Summary' as const,
        label: `Today's Morning Briefing (${todayEvents.length} scheduled item${
          todayEvents.length === 1 ? '' : 's'
        }) is ready to send to WhatsApp.`,
        event: null,
      };
    }
    return null;
  }, [data.scheduleEvents, data.whatsappLogs, todayStr, beforeEventMinutes, morningSummaryTime]);

  const activeMatchingRecipients = useMemo(() => {
    return recipients.filter((r) => {
      if (!r.isActive) return false;
      if (triggerType === 'Morning Summary') return r.receiveMorningSummary;
      if (triggerType === 'Before-Event Alert') return r.receiveBeforeEventAlert;
      return true;
    });
  }, [recipients, triggerType]);

  const liveWhatsAppLinks: WhatsAppLinkItem[] = useMemo(() => {
    if (lastPreparedLinks.length > 0 && !messageEditedManually) {
      // Keep fresh links synced with current message text
    }
    return activeMatchingRecipients.map((r) => ({
      recipientId: r.recipientId,
      name: r.name,
      roleTitle: r.roleTitle,
      phone: r.phone,
      url: buildWaLink(r.phone, messageText),
    }));
  }, [activeMatchingRecipients, messageText, lastPreparedLinks.length, messageEditedManually]);

  // Group events by date for Next 7 Days view
  const groupedEvents = useMemo(() => {
    const map = new Map<string, ScheduleEventRecord[]>();
    for (const ev of events) {
      const list = map.get(ev.eventDate) || [];
      list.push(ev);
      map.set(ev.eventDate, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [events]);

  const resetForm = () => {
    setEditingEvent(null);
    setFormTitle('');
    setFormDate(activeFocusDate);
    setFormAllDay(false);
    setFormStartTime('10:00');
    setFormEndTime('11:00');
    setFormVenue('Dean Conference Room, FSIT');
    setFormCategory('Meeting');
    setFormNotes('');
    setFormSyncGoogle(true);
  };

  const openCreateForm = () => {
    resetForm();
    setFormDate(activeFocusDate);
    setShowForm(true);
  };

  const openEditForm = (ev: ScheduleEventRecord) => {
    setEditingEvent(ev);
    setFormTitle(ev.title);
    setFormDate(ev.eventDate);
    setFormAllDay(ev.allDay);
    setFormStartTime(ev.startTime || '10:00');
    setFormEndTime(ev.endTime || '11:00');
    setFormVenue(ev.venue || '');
    setFormCategory(ev.category || 'Meeting');
    setFormNotes(ev.notes || '');
    setFormSyncGoogle(Boolean(ev.googleEventId) || ev.source !== 'portal');
    setShowForm(true);
  };

  const handleSaveScheduleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      onToast('error', 'Please enter a schedule event title.');
      return;
    }

    const willSyncGoogle =
      data.storageMode === 'google-workspace' && (editingEvent ? Boolean(editingEvent.googleEventId) : formSyncGoogle);

    const executeSave = async () => {
      setSavingEvent(true);
      try {
        const payload = {
          title: formTitle.trim(),
          eventDate: formDate,
          allDay: formAllDay,
          startTime: formAllDay ? '' : formStartTime,
          endTime: formAllDay ? '' : formEndTime,
          venue: formVenue.trim(),
          category: formCategory,
          notes: formNotes.trim(),
          calendarId: activeCalendarId,
          syncToGoogleCalendar: formSyncGoogle,
        };

        if (editingEvent) {
          const res = await updateScheduleEvent(editingEvent.scheduleId, payload);
          onToast(
            res.calendarWarning ? 'info' : 'success',
            res.calendarWarning ||
              (res.calendarSynced
                ? `Updated "${res.event.title}" and synced with Google Calendar.`
                : `Updated "${res.event.title}".`)
          );
        } else {
          const res = await createScheduleEvent(payload);
          onToast(
            res.calendarWarning ? 'info' : 'success',
            res.calendarWarning ||
              (res.calendarSynced
                ? `Added "${res.event.title}" and synced to Google Calendar (${activeCalendarId}).`
                : `Added "${res.event.title}" to Daily Schedules of FSIT.`)
          );
        }
        setShowForm(false);
        resetForm();
        setMessageEditedManually(false);
        await loadRangeFromServer(range, customDate, false);
        await onRefreshWorkspace();
      } catch (err: unknown) {
        onToast('error', err instanceof Error ? err.message : 'Could not save schedule event.');
      } finally {
        setSavingEvent(false);
      }
    };

    if (willSyncGoogle) {
      onRequestConfirm({
        title: editingEvent ? 'Update Google Calendar Event?' : 'Add Event to Google Calendar?',
        description: editingEvent
          ? `This will update "${formTitle.trim()}" on ${activeCalendarId} and in the FSIT portal.`
          : `This will create "${formTitle.trim()}" on Google Calendar (${activeCalendarId}) and save it in Daily Schedules of FSIT.`,
        items: [
          `Event: ${formTitle.trim()}`,
          `Date & Time: ${formatHumanDateClient(formDate)} · ${
            formAllDay ? 'All Day' : `${formatTime12hClient(formStartTime)} – ${formatTime12hClient(formEndTime)}`
          }`,
          formVenue.trim() ? `Venue: ${formVenue.trim()}` : `Calendar: ${activeCalendarId}`,
        ],
        confirmLabel: editingEvent ? 'Update Calendar Event' : 'Add & Sync to Calendar',
        tone: 'primary',
        onConfirm: executeSave,
      });
    } else {
      executeSave();
    }
  };

  const handleDeleteSchedule = (ev: ScheduleEventRecord) => {
    const isGoogleLinked = Boolean(ev.googleEventId) && data.storageMode === 'google-workspace';
    onRequestConfirm({
      title: isGoogleLinked ? 'Delete Event from Google Calendar & Portal?' : 'Remove Schedule Event?',
      description: isGoogleLinked
        ? `"${ev.title}" will be deleted from Google Calendar (${ev.calendarId || activeCalendarId}) and archived from Daily Schedules of FSIT.`
        : `"${ev.title}" will be removed from the active Daily Schedules of FSIT list.`,
      items: [
        `${ev.title}`,
        `${formatHumanDateClient(ev.eventDate)} · ${
          ev.allDay ? 'All Day' : `${formatTime12hClient(ev.startTime)} – ${formatTime12hClient(ev.endTime)}`
        }`,
      ],
      confirmLabel: isGoogleLinked ? 'Delete from Calendar' : 'Remove Schedule',
      tone: 'danger',
      onConfirm: async () => {
        await deleteScheduleEvent(ev.scheduleId, ev.calendarId || activeCalendarId);
        onToast('success', `Removed "${ev.title}".`);
        setMessageEditedManually(false);
        await loadRangeFromServer(range, customDate, false);
        await onRefreshWorkspace();
      },
    });
  };

  const resetRecipientForm = () => {
    setEditingRecipientId(null);
    setRecName('');
    setRecRole('');
    setRecPhone('');
    setRecMorning(true);
    setRecBeforeEvent(true);
  };

  const openEditRecipient = (rec: WhatsAppRecipient) => {
    setEditingRecipientId(rec.recipientId);
    setRecName(rec.name);
    setRecRole(rec.roleTitle || '');
    setRecPhone(rec.phone);
    setRecMorning(rec.receiveMorningSummary);
    setRecBeforeEvent(rec.receiveBeforeEventAlert);
    setShowAddRecipient(true);
  };

  const handleAddRecipient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recName.trim() || !recPhone.trim()) {
      onToast('error', 'Enter both recipient name and WhatsApp number.');
      return;
    }
    setSavingRecipient(true);
    try {
      if (editingRecipientId) {
        const updated = await updateWhatsAppRecipient(editingRecipientId, {
          name: recName.trim(),
          roleTitle: recRole.trim() || 'FSIT Officer',
          phone: recPhone.trim(),
          receiveMorningSummary: recMorning,
          receiveBeforeEventAlert: recBeforeEvent,
        });
        setRecipients((prev) => prev.map((r) => (r.recipientId === updated.recipientId ? updated : r)));
        resetRecipientForm();
        setShowAddRecipient(false);
        onToast('success', `Updated ${updated.name} (${updated.phone}).`);
      } else {
        const created = await addWhatsAppRecipient({
          name: recName.trim(),
          roleTitle: recRole.trim() || 'FSIT Officer',
          phone: recPhone.trim(),
          receiveMorningSummary: recMorning,
          receiveBeforeEventAlert: recBeforeEvent,
        });
        setRecipients((prev) => [...prev, created]);
        resetRecipientForm();
        setShowAddRecipient(false);
        onToast('success', `Added ${created.name} (${created.phone}) to WhatsApp notifications.`);
      }
      await onRefreshWorkspace();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save WhatsApp number.');
    } finally {
      setSavingRecipient(false);
    }
  };

  const handleToggleRecipientActive = async (rec: WhatsAppRecipient) => {
    try {
      const updated = await updateWhatsAppRecipient(rec.recipientId, { isActive: !rec.isActive });
      setRecipients((prev) => prev.map((r) => (r.recipientId === rec.recipientId ? updated : r)));
      onToast('info', `${updated.name} ${updated.isActive ? 'enabled' : 'paused'} for WhatsApp alerts.`);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update recipient.');
    }
  };

  const handleDeleteRecipient = (rec: WhatsAppRecipient) => {
    onRequestConfirm({
      title: 'Remove WhatsApp Number?',
      description: `${rec.name} (${rec.phone}) will no longer receive Daily Schedules of FSIT notifications.`,
      items: [`${rec.name} · ${rec.phone}`],
      confirmLabel: 'Remove Number',
      tone: 'danger',
      onConfirm: async () => {
        await deleteWhatsAppRecipient(rec.recipientId);
        setRecipients((prev) => prev.filter((r) => r.recipientId !== rec.recipientId));
        onToast('success', `Removed ${rec.name} from WhatsApp recipients.`);
        await onRefreshWorkspace();
      },
    });
  };

  const handleLogPreparedLinks = async () => {
    if (activeMatchingRecipients.length === 0) {
      onToast('error', 'Add at least one active WhatsApp number first.');
      return;
    }
    setDispatchingWa(true);
    try {
      const res = await dispatchWhatsAppNotification({
        triggerType,
        scheduleDate: selectedEventForAlert?.eventDate || activeFocusDate,
        eventId: selectedEventForAlert?.scheduleId,
        recipientIds: activeMatchingRecipients.map((r) => r.recipientId),
        customMessage: messageText,
        deliveryMode: 'links',
      });
      setLastPreparedLinks(res.whatsappLinks);
      onToast('success', `Logged WhatsApp schedule briefing for ${res.whatsappLinks.length} recipient(s).`);
      await onRefreshWorkspace();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'Failed to log WhatsApp briefing.');
    } finally {
      setDispatchingWa(false);
    }
  };

  const handleAutoSendCloudApi = () => {
    if (activeMatchingRecipients.length === 0) {
      onToast('error', 'Add at least one active WhatsApp number first.');
      return;
    }
    onRequestConfirm({
      title: 'Send Automated WhatsApp Notification Now?',
      description: `This will send the schedule notification directly via WhatsApp Cloud API to ${activeMatchingRecipients.length} recipient(s).`,
      items: activeMatchingRecipients.map((r) => `${r.name} (${r.phone})`),
      confirmLabel: 'Send via WhatsApp API',
      tone: 'primary',
      onConfirm: async () => {
        setDispatchingWa(true);
        try {
          const res = await dispatchWhatsAppNotification({
            triggerType,
            scheduleDate: selectedEventForAlert?.eventDate || activeFocusDate,
            eventId: selectedEventForAlert?.scheduleId,
            recipientIds: activeMatchingRecipients.map((r) => r.recipientId),
            customMessage: messageText,
            deliveryMode: 'auto-api',
          });
          const okCount = res.apiResults.filter((r) => r.ok).length;
          onToast(
            okCount === res.apiResults.length ? 'success' : 'info',
            `WhatsApp Cloud API delivered to ${okCount} of ${res.apiResults.length} recipient(s).`
          );
          await onRefreshWorkspace();
        } finally {
          setDispatchingWa(false);
        }
      },
    });
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await updateScheduleSettings({
        calendarId: cfgCalendarId.trim(),
        morningSummaryTime: cfgMorningTime,
        beforeEventMinutes: Number(cfgLeadMin),
      });
      onToast('success', 'Saved Google Calendar & WhatsApp alert timing settings.');
      setShowSettings(false);
      await onRefreshWorkspace();
      await loadRangeFromServer(range, customDate, false);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save schedule settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(messageText);
      setCopiedMsg(true);
      onToast('success', 'Schedule briefing copied to clipboard.');
      setTimeout(() => setCopiedMsg(false), 2000);
    } catch {
      onToast('error', 'Could not copy to clipboard.');
    }
  };

  const loadSingleEventIntoWhatsApp = (ev: ScheduleEventRecord) => {
    setTriggerType('Before-Event Alert');
    setSelectedEventForAlert(ev);
    setMessageEditedManually(false);
    whatsappPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const recentWaLogs = useMemo(
    () => [...(data.whatsappLogs || [])].sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || '')).slice(0, 6),
    [data.whatsappLogs]
  );

  const renderEventRow = (ev: ScheduleEventRecord) => {
    const timeLabel = ev.allDay
      ? 'All Day'
      : `${formatTime12hClient(ev.startTime)}${ev.endTime ? ` – ${formatTime12hClient(ev.endTime)}` : ''}`;
    const sourceLabel =
      ev.source === 'synced'
        ? 'Google Calendar · Synced'
        : ev.source === 'google-calendar'
        ? 'Google Calendar'
        : 'Portal Schedule';

    return (
      <div
        key={ev.scheduleId}
        className="flex flex-col gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50/70 sm:flex-row sm:items-start sm:justify-between"
      >
        <div className="flex min-w-0 flex-1 gap-4">
          <div className="w-32 shrink-0 pt-0.5 font-mono text-xs font-medium text-blue-700 tabular-nums">
            <div className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span>{timeLabel}</span>
            </div>
            <p className="mt-0.5 pl-5 text-[11px] text-slate-400">{ev.category || 'Schedule'}</p>
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900">{ev.title}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
              {ev.venue && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-slate-400" />
                  {ev.venue}
                </span>
              )}
              {ev.venue && <span className="text-slate-300">·</span>}
              <span className={ev.source === 'portal' ? 'text-slate-500' : 'font-medium text-emerald-700'}>
                {sourceLabel}
              </span>
            </div>
            {ev.notes && <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600">{ev.notes}</p>}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1 self-end sm:self-start">
          {ev.htmlLink && (
            <a
              href={ev.htmlLink}
              target="_blank"
              rel="noopener noreferrer"
              title={ev.googleEventId ? 'Open in Google Calendar' : 'Add to Google Calendar'}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
          <button
            type="button"
            onClick={() => loadSingleEventIntoWhatsApp(ev)}
            title="Prepare WhatsApp Reminder for this event"
            className="rounded-md p-1.5 text-emerald-700 hover:bg-emerald-50"
          >
            <MessageSquare className="h-4 w-4" />
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => openEditForm(ev)}
                title="Edit schedule"
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => handleDeleteSchedule(ev)}
                title="Remove schedule"
                className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Daily Schedules of FSIT
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Google Calendar:{' '}
              <span className="font-mono font-medium text-slate-700">{activeCalendarId}</span>
              {' · '}
              <span>Asia/Dhaka</span>
              {' · '}
              {data.storageMode === 'google-workspace' ? (
                calendarSynced ? (
                  <span className="font-medium text-emerald-700">Two-Way Google Calendar Sync Active</span>
                ) : (
                  <span className="font-medium text-amber-700">Calendar Sync Pending Permission</span>
                )
              ) : (
                <span className="font-medium text-slate-600">
                  Direct Institutional Mode (1-Click Google Calendar Links Enabled)
                </span>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncingCalendar}
              onClick={() => loadRangeFromServer(range, customDate, true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingCalendar ? 'animate-spin text-blue-700' : ''}`} />
              {syncingCalendar ? 'Syncing...' : 'Sync Calendar'}
            </button>

            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => setShowSettings((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  Schedule Settings
                </button>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                >
                  <CalendarPlus className="h-4 w-4" />
                  Add Schedule
                </button>
              </>
            )}
          </div>
        </div>

        {/* Date Range Segmented Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {(
              [
                ['today', 'Today'],
                ['tomorrow', 'Tomorrow'],
                ['week', 'Next 7 Days'],
                ['custom', 'Custom Date'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setRange(key);
                  setMessageEditedManually(false);
                  if (key !== 'week') setSelectedEventForAlert(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  range === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            {range === 'custom' && (
              <input
                type="date"
                aria-label="Select schedule date"
                value={customDate}
                onChange={(e) => {
                  setCustomDate(e.target.value);
                  setMessageEditedManually(false);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
              />
            )}
            <span className="font-mono tabular-nums">
              {range === 'week'
                ? `${formatHumanDateClient(todayStr)} – ${formatHumanDateClient(addDaysClient(todayStr, 6))}`
                : formatHumanDateClient(activeFocusDate)}
            </span>
            <span className="text-slate-300">·</span>
            <span className="font-mono font-medium text-slate-700 tabular-nums">
              {events.length} {events.length === 1 ? 'event' : 'events'}
            </span>
          </div>
        </div>

        {calendarError && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-medium">Google Calendar sync notice</p>
              <p className="mt-0.5 leading-relaxed text-amber-800">{calendarError}</p>
            </div>
          </div>
        )}
      </div>

      {/* Live Due Alert Banner (Morning Summary or Before-Event Reminder) */}
      {dueAlert && (
        <div className="flex flex-col gap-3 rounded-xl border border-blue-200 bg-blue-50/50 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
            <div className="text-xs">
              <p className="font-semibold text-slate-900">
                WhatsApp Alert Ready · {dueAlert.kind}
              </p>
              <p className="mt-0.5 text-slate-700">{dueAlert.label}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setTriggerType(dueAlert.kind);
              setSelectedEventForAlert(dueAlert.event);
              setMessageEditedManually(false);
              whatsappPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="inline-flex items-center gap-1.5 self-start rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 sm:self-auto whitespace-nowrap"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            Prepare WhatsApp Alert
          </button>
        </div>
      )}

      {/* Collapsible Calendar & Alert Settings Panel */}
      {showSettings && canEdit && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Google Calendar & WhatsApp Notification Timing
              </h2>
              <p className="text-xs text-slate-500">
                Configure the target FSIT Google Calendar ID, daily morning summary time, and before-event lead time.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close settings"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Google Calendar ID</label>
              <input
                type="text"
                required
                value={cfgCalendarId}
                onChange={(e) => setCfgCalendarId(e.target.value)}
                placeholder="deanoffice-fsit@daffodilvarsity.edu.bd"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Use official calendar email or <span className="font-mono">primary</span>.
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Morning Daily Summary Time (Asia/Dhaka)
              </label>
              <input
                type="time"
                required
                value={cfgMorningTime}
                onChange={(e) => setCfgMorningTime(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">
                Before-Event Alert Lead Time
              </label>
              <select
                value={cfgLeadMin}
                onChange={(e) => setCfgLeadMin(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value={15}>15 minutes before event</option>
                <option value={30}>30 minutes before event</option>
                <option value={45}>45 minutes before event</option>
                <option value={60}>60 minutes before event</option>
                <option value={120}>2 hours before event</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowSettings(false)}
              className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingSettings}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {savingSettings ? 'Saving...' : 'Save Schedule Settings'}
            </button>
          </div>
        </form>
      )}

      {/* Main Two-Column Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN (7 cols): Add/Edit Form + Schedule Timeline */}
        <div className="space-y-6 lg:col-span-7">
          {/* Inline Add / Edit Schedule Form */}
          {showForm && canEdit && (
            <form
              onSubmit={handleSaveScheduleSubmit}
              className="rounded-xl border border-blue-200 bg-white p-5 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    {editingEvent ? 'Edit Schedule Event' : 'Add Manual Schedule Event'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Events added here can automatically sync to Google Calendar ({activeCalendarId}).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    resetForm();
                  }}
                  className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Close form"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Event Title *</label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="e.g., FSIT Heads Coordination Meeting with Dean"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">Date *</label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">Category</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2 flex items-center gap-2">
                  <input
                    id="schedule-all-day"
                    type="checkbox"
                    checked={formAllDay}
                    onChange={(e) => setFormAllDay(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <label htmlFor="schedule-all-day" className="text-xs text-slate-700">
                    All-day event
                  </label>
                </div>

                {!formAllDay && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Start Time *</label>
                      <input
                        type="time"
                        required
                        value={formStartTime}
                        onChange={(e) => setFormStartTime(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">End Time</label>
                      <input
                        type="time"
                        value={formEndTime}
                        onChange={(e) => setFormEndTime(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                  </>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Venue / Location</label>
                  <input
                    type="text"
                    value={formVenue}
                    onChange={(e) => setFormVenue(e.target.value)}
                    placeholder="Dean Conference Room, FSIT / Knowledge Tower"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700">Notes / Agenda</label>
                  <textarea
                    rows={2}
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder="Brief agenda, participants, or preparation notes..."
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                {!editingEvent && (
                  <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                    <label className="flex items-start gap-2.5 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={formSyncGoogle}
                        onChange={(e) => setFormSyncGoogle(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                      />
                      <span>
                        <span className="font-medium text-slate-900">
                          Automatically connect & add to Google Calendar ({activeCalendarId})
                        </span>
                        <span className="mt-0.5 block text-[11px] text-slate-500">
                          {data.storageMode === 'google-workspace'
                            ? 'Creates the event directly on Google Calendar via live OAuth sync.'
                            : 'Saves in FSIT portal and generates a 1-click Google Calendar link (live automatic sync activates when signed in with Google Workspace).'}
                        </span>
                      </span>
                    </label>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    resetForm();
                  }}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEvent}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <CalendarPlus className="h-3.5 w-3.5" />
                  {savingEvent ? 'Saving...' : editingEvent ? 'Save Changes' : 'Save Schedule'}
                </button>
              </div>
            </form>
          )}

          {/* Schedule Events Timeline Card */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {range === 'today'
                    ? "Today's Schedule"
                    : range === 'tomorrow'
                    ? "Tomorrow's Schedule"
                    : range === 'week'
                    ? 'Upcoming 7-Day Schedule'
                    : `Schedule for ${formatHumanDateClient(customDate)}`}
                </h2>
                <p className="text-[11px] text-slate-500">
                  Events created in Google Calendar or added manually appear together chronologically.
                </p>
              </div>
              {canEdit && !showForm && (
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                >
                  + Add Event
                </button>
              )}
            </div>

            {syncingCalendar && events.length === 0 ? (
              <div className="space-y-3 p-5">
                <div className="h-14 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-14 animate-pulse rounded-lg bg-slate-100" />
              </div>
            ) : events.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <Calendar className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-2.5 text-sm font-medium text-slate-700">
                  No scheduled events found for this period
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Add an event manually here (it syncs to Google Calendar) or add one in{' '}
                  <span className="font-mono">{activeCalendarId}</span> and click Sync Calendar.
                </p>
                {canEdit && (
                  <button
                    type="button"
                    onClick={openCreateForm}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add First Schedule
                  </button>
                )}
              </div>
            ) : range === 'week' ? (
              <div className="divide-y divide-slate-200">
                {groupedEvents.map(([dateKey, dayList]) => (
                  <div key={dateKey}>
                    <div className="flex items-center justify-between bg-slate-50 px-5 py-2 text-xs font-semibold text-slate-700">
                      <span>
                        {formatHumanDateClient(dateKey)}
                        {dateKey === todayStr ? ' · Today' : ''}
                      </span>
                      <span className="font-mono text-[11px] font-normal text-slate-500 tabular-nums">
                        {dayList.length} {dayList.length === 1 ? 'item' : 'items'}
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100">{dayList.map(renderEventRow)}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="divide-y divide-slate-200">{events.map(renderEventRow)}</div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (5 cols): WhatsApp Numbers, Auto-Collected Briefing & Delivery Logs */}
        <div ref={whatsappPanelRef} className="space-y-6 lg:col-span-5">
          {/* Card 1: Saved WhatsApp Numbers (2-3+ Recipients) */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">WhatsApp Notification Numbers</h2>
                <p className="text-[11px] text-slate-500">
                  Add 2–3 (or more) FSIT numbers to receive calendar schedule briefings.
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    if (showAddRecipient && !editingRecipientId) {
                      setShowAddRecipient(false);
                    } else {
                      resetRecipientForm();
                      setShowAddRecipient(true);
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  <UserPlus className="h-3.5 w-3.5 text-blue-700" />
                  Add Number
                </button>
              )}
            </div>

            {showAddRecipient && canEdit && (
              <form
                onSubmit={handleAddRecipient}
                className="space-y-3 border-b border-slate-200 bg-slate-50/70 px-5 py-4"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Name *</label>
                    <input
                      type="text"
                      required
                      value={recName}
                      onChange={(e) => setRecName(e.target.value)}
                      placeholder="e.g., Dean Office PA"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">Role / Designation</label>
                    <input
                      type="text"
                      value={recRole}
                      onChange={(e) => setRecRole(e.target.value)}
                      placeholder="e.g., Dean, FSIT"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700">
                    WhatsApp Number (with country code or BD 01...) *
                  </label>
                  <input
                    type="tel"
                    required
                    value={recPhone}
                    onChange={(e) => setRecPhone(e.target.value)}
                    placeholder="+8801712345678 or 01712345678"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={recMorning}
                      onChange={(e) => setRecMorning(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    Morning Summary ({morningSummaryTime})
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={recBeforeEvent}
                      onChange={(e) => setRecBeforeEvent(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    Before-Event Alert ({beforeEventMinutes}m)
                  </label>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetRecipientForm();
                      setShowAddRecipient(false);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingRecipient}
                    className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    {savingRecipient ? 'Saving...' : editingRecipientId ? 'Update Number' : 'Save Number'}
                  </button>
                </div>
              </form>
            )}

            {recipients.length === 0 ? (
              <div className="px-5 py-7 text-center text-xs text-slate-500">
                <Phone className="mx-auto h-6 w-6 text-slate-300" />
                <p className="mt-2 font-medium text-slate-700">No WhatsApp numbers added yet</p>
                <p className="mt-0.5">
                  Click <span className="font-medium text-slate-800">Add Number</span> to save 2–3 Dean Office WhatsApp numbers.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {recipients.map((rec) => (
                  <div key={rec.recipientId} className="flex items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {rec.name}{' '}
                        {rec.roleTitle && (
                          <span className="font-normal text-slate-500">· {rec.roleTitle}</span>
                        )}
                      </p>
                      <p className="mt-0.5 font-mono text-xs text-slate-600 tabular-nums">{rec.phone}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {[
                          rec.receiveMorningSummary ? 'Morning Summary' : null,
                          rec.receiveBeforeEventAlert ? 'Before-Event Alert' : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Manual only'}
                        {' · '}
                        <span className={rec.isActive ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                          {rec.isActive ? 'Active' : 'Paused'}
                        </span>
                      </p>
                    </div>
                    {canEdit && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditRecipient(rec)}
                          title="Edit WhatsApp number"
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleRecipientActive(rec)}
                          className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
                        >
                          {rec.isActive ? 'Pause' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRecipient(rec)}
                          title="Remove WhatsApp number"
                          className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Card 2: Automatic WhatsApp Schedule Notification Builder & Hybrid Dispatch */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  WhatsApp Schedule Notification
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Automatically collects events from Google Calendar & Portal into a formatted WhatsApp message.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMessageEditedManually(false);
                  setSelectedEventForAlert(null);
                  const fresh = buildClientWhatsAppMessage({
                    triggerType,
                    scheduleDate: activeFocusDate,
                    events,
                    targetEvent: null,
                    beforeEventMinutes,
                    calendarId: activeCalendarId,
                  });
                  setMessageText(fresh);
                  onToast('info', 'Refreshed WhatsApp briefing from calendar.');
                }}
                className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
              >
                Auto-Collect
              </button>
            </div>

            {/* Trigger Mode Selector */}
            <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1">
              {(['Morning Summary', 'Before-Event Alert', 'Manual Broadcast'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setTriggerType(mode);
                    setMessageEditedManually(false);
                    if (mode === 'Before-Event Alert' && !selectedEventForAlert && events.length > 0) {
                      setSelectedEventForAlert(events[0]);
                    }
                    if (mode !== 'Before-Event Alert') {
                      setSelectedEventForAlert(null);
                    }
                  }}
                  className={`rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    triggerType === mode ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode === 'Morning Summary'
                    ? 'Morning Summary'
                    : mode === 'Before-Event Alert'
                    ? 'Before-Event'
                    : 'Broadcast'}
                </button>
              ))}
            </div>

            {triggerType === 'Before-Event Alert' && events.length > 0 && (
              <div>
                <label className="block text-[11px] font-medium text-slate-600">Select Event to Alert</label>
                <select
                  value={selectedEventForAlert?.scheduleId || events[0]?.scheduleId || ''}
                  onChange={(e) => {
                    const found = events.find((ev) => ev.scheduleId === e.target.value) || null;
                    setSelectedEventForAlert(found);
                    setMessageEditedManually(false);
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:outline-none"
                >
                  {events.map((ev) => (
                    <option key={ev.scheduleId} value={ev.scheduleId}>
                      {ev.allDay ? 'All Day' : formatTime12hClient(ev.startTime)} — {ev.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Editable Message Preview */}
            <div>
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500">
                <span>Formatted WhatsApp Message</span>
                <button
                  type="button"
                  onClick={handleCopyMessage}
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                >
                  {copiedMsg ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
                  {copiedMsg ? 'Copied' : 'Copy'}
                </button>
              </div>
              <textarea
                rows={7}
                value={messageText}
                onChange={(e) => {
                  setMessageText(e.target.value);
                  setMessageEditedManually(true);
                }}
                className="w-full rounded-lg border border-slate-300 bg-slate-50/50 p-3 font-mono text-[11px] leading-relaxed text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
            </div>

            {/* 1-Click WhatsApp Links (Zero Setup) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-900">
                  1-Click Send on WhatsApp ({liveWhatsAppLinks.length})
                </p>
                {canEdit && liveWhatsAppLinks.length > 0 && (
                  <button
                    type="button"
                    disabled={dispatchingWa}
                    onClick={handleLogPreparedLinks}
                    className="text-[11px] font-medium text-blue-700 hover:underline disabled:opacity-50"
                  >
                    Log Briefing Sent
                  </button>
                )}
              </div>

              {liveWhatsAppLinks.length === 0 ? (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
                  Add and activate at least one WhatsApp number above to generate 1-click send links.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {liveWhatsAppLinks.map((link) => (
                    <a
                      key={link.recipientId}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-100/70"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <MessageSquare className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                        <span className="truncate">
                          Send to {link.name}{' '}
                          <span className="font-mono text-[11px] font-normal text-emerald-800">
                            ({link.phone})
                          </span>
                        </span>
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* Optional Automated WhatsApp Cloud API Section */}
            <div className="border-t border-slate-200 pt-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900">Automated WhatsApp Cloud API</span>
                <span
                  className={`text-[11px] font-medium ${
                    data.whatsappApiConfigured ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {data.whatsappApiConfigured ? 'Server API Ready' : 'Optional Server Env'}
                </span>
              </div>

              {data.whatsappApiConfigured ? (
                <button
                  type="button"
                  disabled={dispatchingWa || activeMatchingRecipients.length === 0 || !canEdit}
                  onClick={handleAutoSendCloudApi}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F2544] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {dispatchingWa
                    ? 'Dispatching...'
                    : `Auto-Send to All ${activeMatchingRecipients.length} Recipient(s) via API`}
                </button>
              ) : (
                <p className="text-[11px] leading-relaxed text-slate-500">
                  1-click WhatsApp links above work immediately with zero setup. For unattended background sending at{' '}
                  <span className="font-mono text-slate-700">{morningSummaryTime}</span> and{' '}
                  <span className="font-mono text-slate-700">{beforeEventMinutes}m</span> before events, configure{' '}
                  <span className="font-mono text-slate-700">WHATSAPP_CLOUD_ACCESS_TOKEN</span> and{' '}
                  <span className="font-mono text-slate-700">WHATSAPP_PHONE_NUMBER_ID</span> in your server environment
                  (or use <span className="font-mono text-slate-700">CalendarWhatsApp.gs</span> inside the Apps Script
                  deployment bundle).
                </p>
              )}
            </div>
          </div>

          {/* Card 3: Recent WhatsApp Delivery Logs */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-3">
              <h2 className="text-sm font-semibold text-slate-900">Recent WhatsApp Notification Logs</h2>
            </div>
            {recentWaLogs.length === 0 ? (
              <div className="px-5 py-6 text-center text-xs text-slate-500">
                No WhatsApp notifications logged yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {recentWaLogs.map((log) => (
                  <div key={log.logId} className="px-5 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900">
                        {log.triggerType} · {log.scheduleDate}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {formatDateTime(log.sentAt)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-slate-600">{log.recipientsSummary}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {log.deliveryMethod} ·{' '}
                      <span
                        className={
                          log.status === 'Sent' || log.status === 'Prepared'
                            ? 'font-medium text-emerald-700'
                            : log.status === 'Partial'
                            ? 'font-medium text-amber-700'
                            : 'font-medium text-red-700'
                        }
                      >
                        {log.status}
                      </span>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
