import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Calendar,
  CalendarClock,
  CalendarPlus,
  Clock,
  Download,
  ExternalLink,
  FilePlus2,
  FolderPlus,
  Mail,
  MapPin,
  MessageSquare,
  Plus,
  Search,
} from 'lucide-react';
import type {
  DocumentMetadata,
  MeetingRecord,
  PageId,
  WorkspaceBootstrapData,
} from '../types';
import { formatDateShort, formatDateTime, statusTextClass } from './CommonUI';
import {
  formatHumanDateClient,
  formatTime12hClient,
  getTodayDhakaStr,
} from './DailySchedulesView';

interface DashboardViewProps {
  data: WorkspaceBootstrapData;
  onNavigate: (page: PageId, context?: Record<string, string>) => void;
  onQuickSearch: (query: string) => void;
  onDownloadDoc: (doc: DocumentMetadata) => void;
  onShareDocs: (docs: DocumentMetadata[], subject: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  data,
  onNavigate,
  onQuickSearch,
  onDownloadDoc,
  onShareDocs,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [yearFilter, setYearFilter] = useState('All');
  const [semesterFilter, setSemesterFilter] = useState('All');
  const [meetingTypeFilter, setMeetingTypeFilter] = useState('All');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const canEdit = data.currentUser.role === 'Administrator' || data.currentUser.role === 'Editor';

  const activeMeetings = useMemo(
    () => data.meetings.filter((m) => m.recordStatus === 'Active'),
    [data.meetings]
  );
  const activeMemos = useMemo(
    () => data.memorandums.filter((m) => m.recordStatus === 'Active'),
    [data.memorandums]
  );
  const activeStaff = useMemo(
    () => data.staffRecords.filter((s) => s.recordStatus === 'Active'),
    [data.staffRecords]
  );
  const activeDocs = useMemo(
    () => data.documents.filter((d) => d.documentStatus === 'Active'),
    [data.documents]
  );

  const departments = useMemo(() => {
    const set = new Set<string>();
    activeMeetings.forEach((m) => m.department && set.add(m.department));
    activeMemos.forEach((m) => m.recipientDepartment && set.add(m.recipientDepartment));
    activeStaff.forEach((s) => s.department && set.add(s.department));
    return Array.from(set).sort();
  }, [activeMeetings, activeMemos, activeStaff]);

  const inDateRange = (dateStr?: string) => {
    if (!dateStr) return true;
    const d = dateStr.slice(0, 10);
    if (dateFrom && d < dateFrom) return false;
    if (dateTo && d > dateTo) return false;
    return true;
  };

  const filteredMeetings = useMemo(
    () =>
      activeMeetings.filter((m) => {
        if (yearFilter !== 'All' && m.academicYear !== yearFilter) return false;
        if (semesterFilter !== 'All' && m.semester !== semesterFilter) return false;
        if (meetingTypeFilter !== 'All' && m.meetingType !== meetingTypeFilter) return false;
        if (departmentFilter !== 'All' && m.department !== departmentFilter) return false;
        if (categoryFilter !== 'All' && categoryFilter !== 'Meeting Management') return false;
        return inDateRange(m.meetingDate);
      }),
    [activeMeetings, yearFilter, semesterFilter, meetingTypeFilter, departmentFilter, categoryFilter, dateFrom, dateTo]
  );

  const filteredMemos = useMemo(
    () =>
      activeMemos.filter((m) => {
        if (yearFilter !== 'All' && m.academicYear !== yearFilter) return false;
        if (semesterFilter !== 'All' && m.semester !== semesterFilter) return false;
        if (departmentFilter !== 'All' && m.recipientDepartment !== departmentFilter) return false;
        if (categoryFilter !== 'All' && categoryFilter !== 'Memorandum') return false;
        return inDateRange(m.memoDate);
      }),
    [activeMemos, yearFilter, semesterFilter, departmentFilter, categoryFilter, dateFrom, dateTo]
  );

  const filteredDocs = useMemo(
    () =>
      activeDocs.filter((d) => {
        if (yearFilter !== 'All' && d.academicYear !== yearFilter) return false;
        if (semesterFilter !== 'All' && d.semester !== semesterFilter) return false;
        if (categoryFilter !== 'All' && d.module !== categoryFilter) return false;
        if (meetingTypeFilter !== 'All' && d.module === 'Meeting Management' && d.subcategory !== meetingTypeFilter) {
          return false;
        }
        return inDateRange(d.uploadDate);
      }),
    [activeDocs, yearFilter, semesterFilter, categoryFilter, meetingTypeFilter, dateFrom, dateTo]
  );

  const kpis = useMemo(() => {
    const facultyCount = filteredMeetings.filter((m) => m.meetingType === 'Faculty Meeting').length;
    const ecCount = filteredMeetings.filter((m) => m.meetingType === 'EC Meeting').length;
    const acCount = filteredMeetings.filter((m) => m.meetingType === 'AC Meeting').length;
    const completedMeetings = filteredMeetings.filter((m) => m.status === 'Completed').length;
    const docsThisSemester = activeDocs.filter(
      (d) => d.semester === data.config.currentSemester && d.academicYear === data.config.currentAcademicYear
    ).length;
    const docsThisYear = activeDocs.filter((d) => d.academicYear === data.config.currentAcademicYear).length;

    return [
      { label: 'Faculty Meetings', value: facultyCount, action: () => onNavigate('meetings-faculty') },
      { label: 'EC Meetings', value: ecCount, action: () => onNavigate('meetings-ec') },
      { label: 'AC Meetings', value: acCount, action: () => onNavigate('meetings-ac') },
      { label: 'Total Memorandums', value: filteredMemos.length, action: () => onNavigate('memorandums') },
      { label: 'Uploaded Documents', value: filteredDocs.length, action: () => onNavigate('search') },
      { label: `Docs (${data.config.currentSemester})`, value: docsThisSemester, action: () => onNavigate('search') },
      { label: `Docs (${data.config.currentAcademicYear})`, value: docsThisYear, action: () => onNavigate('search') },
      { label: 'Meetings Completed', value: completedMeetings, action: () => onNavigate('meetings') },
    ];
  }, [filteredMeetings, filteredMemos, filteredDocs, activeDocs, data.config, onNavigate]);

  const docsBySemesterData = useMemo(() => {
    const semNames = data.semesters.filter((s) => s.isActive).map((s) => s.name);
    return semNames.map((name) => ({
      name,
      documents: filteredDocs.filter((d) => d.semester === name).length,
    }));
  }, [data.semesters, filteredDocs]);

  const docsByCategoryData = useMemo(() => {
    const buckets: Record<string, number> = {
      'Faculty Meeting': 0,
      'EC Meeting': 0,
      'AC Meeting': 0,
      Memorandum: 0,
      'Staff & Coordination': 0,
    };
    filteredDocs.forEach((d) => {
      if (d.module === 'Meeting Management' && buckets[d.subcategory] !== undefined) {
        buckets[d.subcategory] += 1;
      } else if (d.module === 'Memorandum') {
        buckets.Memorandum += 1;
      } else {
        buckets['Staff & Coordination'] += 1;
      }
    });
    return Object.entries(buckets).map(([name, count]) => ({ name, count }));
  }, [filteredDocs]);

  const todayDhaka = getTodayDhakaStr();

  const todaySchedules = useMemo(() => {
    return (data.scheduleEvents || [])
      .filter((e) => e.recordStatus === 'Active' && e.eventDate === todayDhaka)
      .sort((a, b) => {
        if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
        return (a.startTime || '').localeCompare(b.startTime || '');
      });
  }, [data.scheduleEvents, todayDhaka]);

  const activeWhatsAppCount = useMemo(
    () => (data.whatsappRecipients || []).filter((r) => r.isActive).length,
    [data.whatsappRecipients]
  );

  const upcomingMeetings = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return filteredMeetings
      .filter((m) => m.status === 'Scheduled' && m.meetingDate >= today)
      .sort((a, b) => a.meetingDate.localeCompare(b.meetingDate))
      .slice(0, 5);
  }, [filteredMeetings]);

  const recentDocs = useMemo(
    () =>
      [...filteredDocs]
        .sort((a, b) => (b.uploadDate || '').localeCompare(a.uploadDate || ''))
        .slice(0, 6),
    [filteredDocs]
  );

  const recentlyUpdated = useMemo(() => {
    const combined: Array<{ id: string; title: string; type: string; updatedAt: string; page: PageId }> = [
      ...activeMeetings.map((m) => ({
        id: m.recordId,
        title: m.title,
        type: m.meetingType,
        updatedAt: m.updatedAt || m.createdAt,
        page: 'meeting-detail' as PageId,
      })),
      ...activeMemos.map((m) => ({
        id: m.recordId,
        title: `${m.memoNumber} — ${m.title}`,
        type: 'Memorandum',
        updatedAt: m.updatedAt || m.createdAt,
        page: 'memorandum-detail' as PageId,
      })),
    ];
    return combined.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 5);
  }, [activeMeetings, activeMemos]);

  const recentActivity = useMemo(
    () =>
      [...data.activityLogs]
        .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
        .slice(0, 6),
    [data.activityLogs]
  );

  const hasActiveFilters =
    yearFilter !== 'All' ||
    semesterFilter !== 'All' ||
    meetingTypeFilter !== 'All' ||
    departmentFilter !== 'All' ||
    categoryFilter !== 'All' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const clearFilters = () => {
    setYearFilter('All');
    setSemesterFilter('All');
    setMeetingTypeFilter('All');
    setDepartmentFilter('All');
    setCategoryFilter('All');
    setDateFrom('');
    setDateTo('');
  };

  return (
    <div className="space-y-6">
      {/* Header + Quick Search + One-Click Primary Actions */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              Dean Office Management System – FSIT
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Office of the Dean · Faculty of Science and Information Technology · Daffodil International University
            </p>
          </div>

          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('meeting-form')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                New Meeting
              </button>
              <button
                type="button"
                onClick={() => onNavigate('memorandum-form')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                <FilePlus2 className="h-4 w-4 text-blue-700" />
                New Memorandum
              </button>
              <button
                type="button"
                onClick={() => onNavigate('daily-schedules', { openForm: 'true' })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                <CalendarPlus className="h-4 w-4 text-blue-700" />
                Add Schedule
              </button>
              <button
                type="button"
                onClick={() => onNavigate('staff', { openForm: 'true' })}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              >
                <FolderPlus className="h-4 w-4 text-blue-700" />
                Staff Upload
              </button>
            </div>
          )}
        </div>

        {/* Prominent Global Search Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onQuickSearch(searchInput);
          }}
          className="mt-4 flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search meetings, memorandum numbers, keywords, file names, or OCR document text..."
              className="w-full rounded-lg border border-slate-300 bg-slate-50/50 py-2.5 pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            Search Records
          </button>
        </form>
      </div>

      {/* Daily Schedules of FSIT — Today Widget */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Daily Schedules of FSIT — Today ({formatHumanDateClient(todayDhaka)})
              </h2>
              <p className="text-[11px] text-slate-500">
                Calendar:{' '}
                <span className="font-mono text-slate-700">
                  {data.config.calendarId || 'deanoffice-fsit@daffodilvarsity.edu.bd'}
                </span>
                {' · '}
                <span className="font-mono tabular-nums">
                  {todaySchedules.length} {todaySchedules.length === 1 ? 'event' : 'events'} today
                </span>
                {' · '}
                <span>{activeWhatsAppCount} WhatsApp recipient(s)</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={() => onNavigate('daily-schedules', { openForm: 'true' })}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5 text-blue-700" />
                Add Event
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('daily-schedules', { focusWhatsApp: 'true' })}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/60 px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100/70 whitespace-nowrap"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Send Daily WhatsApp
            </button>
            <button
              type="button"
              onClick={() => onNavigate('daily-schedules')}
              className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              Open Full Schedule
            </button>
          </div>
        </div>

        {todaySchedules.length === 0 ? (
          <div className="flex flex-col items-center justify-between gap-2 px-5 py-5 text-xs text-slate-500 sm:flex-row">
            <span>
              No events scheduled for today yet. Add an event manually or sync from{' '}
              <span className="font-mono text-slate-700">
                {data.config.calendarId || 'deanoffice-fsit@daffodilvarsity.edu.bd'}
              </span>
              .
            </span>
            <button
              type="button"
              onClick={() => onNavigate('daily-schedules')}
              className="font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              Manage Daily Schedules
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {todaySchedules.slice(0, 4).map((ev) => (
              <div
                key={ev.scheduleId}
                className="flex flex-col gap-1.5 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="inline-flex w-32 shrink-0 items-center gap-1 font-mono text-xs font-medium text-blue-700 tabular-nums">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    {ev.allDay
                      ? 'All Day'
                      : `${formatTime12hClient(ev.startTime)}${
                          ev.endTime ? ` – ${formatTime12hClient(ev.endTime)}` : ''
                        }`}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{ev.title}</p>
                    <p className="truncate text-xs text-slate-500">
                      {ev.venue ? (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-slate-400" />
                          {ev.venue}
                        </span>
                      ) : (
                        ev.category
                      )}
                      {' · '}
                      <span className={ev.source === 'portal' ? 'text-slate-500' : 'text-emerald-700'}>
                        {ev.source === 'portal' ? 'Portal' : 'Google Calendar'}
                      </span>
                    </p>
                  </div>
                </div>
                {ev.htmlLink && (
                  <a
                    href={ev.htmlLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-500 hover:text-blue-700 whitespace-nowrap"
                  >
                    Calendar
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            ))}
            {todaySchedules.length > 4 && (
              <div className="px-5 py-2.5 text-right">
                <button
                  type="button"
                  onClick={() => onNavigate('daily-schedules')}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  View all {todaySchedules.length} events for today
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dashboard Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Academic Year"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="All">All Academic Years</option>
            {data.academicYears.map((y) => (
              <option key={y.yearId} value={y.label}>
                {y.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Semester"
            value={semesterFilter}
            onChange={(e) => setSemesterFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="All">All Semesters</option>
            {data.semesters.map((s) => (
              <option key={s.semesterId} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Meeting Type"
            value={meetingTypeFilter}
            onChange={(e) => setMeetingTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="All">All Meeting Types</option>
            <option value="Faculty Meeting">Faculty Meeting</option>
            <option value="EC Meeting">EC Meeting</option>
            <option value="AC Meeting">AC Meeting</option>
          </select>

          <select
            aria-label="Document Category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="All">All Categories</option>
            <option value="Meeting Management">Meeting Management</option>
            <option value="Memorandum">Memorandum</option>
            <option value="Staff & Coordination">Staff & Coordination</option>
          </select>

          <select
            aria-label="Department"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none"
          >
            <option value="All">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="Date from"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            aria-label="Date to"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          />

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="ml-auto text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
            >
              Reset filters
            </button>
          )}
        </div>
      </div>

      {/* Dynamic KPI Grid (8 Institutional Counters) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {kpis.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={kpi.action}
            className="rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/20"
          >
            <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
            <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {kpi.value}
            </p>
          </button>
        ))}
      </div>

      {/* Charts Row: Documents by Semester & Documents by Category */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Documents by Semester</h2>
          <p className="mt-0.5 text-xs text-slate-500">Live distribution across active academic semesters</p>
          <div className="mt-4 h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={docsBySemesterData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{ borderRadius: 8, borderColor: '#E2E8F0', fontSize: 12 }}
                />
                <Bar dataKey="documents" name="Documents" fill="#1D4ED8" radius={[4, 4, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Documents by Category</h2>
          <p className="mt-0.5 text-xs text-slate-500">Breakdown across meetings, memorandums, and staff records</p>
          <div className="mt-4 h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={docsByCategoryData}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 20, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 12, fill: '#334155' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#E2E8F0', fontSize: 12 }} />
                <Bar dataKey="count" name="Documents" fill="#0F2544" radius={[0, 4, 4, 0]} barSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recently Uploaded Documents + Upcoming Meetings */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">Recently Uploaded Documents</h2>
            <button
              type="button"
              onClick={() => onNavigate('search')}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              View all
            </button>
          </div>
          {recentDocs.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-slate-500">
              No uploaded documents yet. Create a Meeting, Memorandum, or Staff record to get started.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {recentDocs.map((doc) => (
                <div key={doc.documentId} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{doc.originalFileName}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {doc.subcategory || doc.module} · {doc.semester} {doc.academicYear} · {formatDateShort(doc.uploadDate)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={doc.webViewLink || `https://drive.google.com/file/d/${doc.driveFileId}/view`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open in Drive"
                      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onDownloadDoc(doc)}
                      title="Download Original"
                      className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => onShareDocs([doc], `FSIT Document – ${doc.originalFileName}`)}
                        title="Share via Email"
                        className="rounded-md p-1.5 text-blue-700 hover:bg-blue-50"
                      >
                        <Mail className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">Upcoming Meetings</h2>
            <button
              type="button"
              onClick={() => onNavigate('meetings')}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              Schedule
            </button>
          </div>
          {upcomingMeetings.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-slate-500">
              No upcoming scheduled meetings.
              {canEdit && (
                <button
                  type="button"
                  onClick={() => onNavigate('meeting-form')}
                  className="mt-2 block w-full text-xs font-medium text-blue-700 hover:underline"
                >
                  Schedule a meeting
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {upcomingMeetings.map((m: MeetingRecord) => (
                <button
                  key={m.recordId}
                  type="button"
                  onClick={() => onNavigate('meeting-detail', { id: m.recordId })}
                  className="flex w-full items-start justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{m.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {m.meetingType} · {m.venue || 'FSIT'}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono text-xs text-slate-600 tabular-nums">
                    <div className="flex items-center justify-end gap-1">
                      <Calendar className="h-3.5 w-3.5 text-blue-700" />
                      {formatDateShort(m.meetingDate)}
                    </div>
                    <p className="text-[11px] text-slate-400">{m.meetingTime}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recently Updated Records + Recent Activity Feed */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">Recently Updated Records</h2>
          </div>
          {recentlyUpdated.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-500">No updated records yet.</div>
          ) : (
            <div className="divide-y divide-slate-200">
              {recentlyUpdated.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.page, { id: item.id })}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{item.title}</p>
                    <p className="text-xs text-slate-500">{item.type}</p>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-slate-400 tabular-nums">
                    {formatDateShort(item.updatedAt)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">Recent Activity</h2>
            {data.currentUser.role === 'Administrator' && (
              <button
                type="button"
                onClick={() => onNavigate('admin-logs')}
                className="text-xs font-medium text-blue-700 hover:underline"
              >
                Full Audit Log
              </button>
            )}
          </div>
          {recentActivity.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-500">No recorded activity yet.</div>
          ) : (
            <div className="divide-y divide-slate-200">
              {recentActivity.map((log) => (
                <div key={log.activityId} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-900">{log.action}</span>
                    <span className="font-mono text-slate-400 tabular-nums">{formatDateTime(log.timestamp)}</span>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-slate-600">{log.summary}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {log.userEmail} · <span className={statusTextClass(log.status)}>{log.status}</span>
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
