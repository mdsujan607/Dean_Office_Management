import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Calendar as CalendarIcon,
  ChevronDown,
  ChevronUp,
  Edit3,
  List,
  Mail,
  Plus,
  Printer,
  Search,
  Upload,
} from 'lucide-react';
import type {
  DocumentMetadata,
  MeetingRecord,
  MeetingStatus,
  MeetingType,
  PageId,
  WorkspaceBootstrapData,
} from '../types';
import {
  AttachmentList,
  InstitutionalPrintHeader,
  SimpleFileUploadZone,
  formatDateShort,
  statusTextClass,
} from './CommonUI';

interface MeetingsListViewProps {
  data: WorkspaceBootstrapData;
  lockedType?: MeetingType; // undefined => All Meeting Management Overview
  onNavigate: (page: PageId, ctx?: Record<string, string>) => void;
  onEditMeeting: (meeting: MeetingRecord) => void;
  onArchiveMeeting: (meeting: MeetingRecord) => void;
}

export const MeetingsListView: React.FC<MeetingsListViewProps> = ({
  data,
  lockedType,
  onNavigate,
  onEditMeeting,
  onArchiveMeeting,
}) => {
  const [viewMode, setViewMode] = useState<'table' | 'calendar'>('table');
  const [typeFilter, setTypeFilter] = useState<string>(lockedType || 'All');
  const [yearFilter, setYearFilter] = useState('All');
  const [semesterFilter, setSemesterFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [query, setQuery] = useState('');

  const effectiveType = lockedType || typeFilter;
  const canEdit = data.currentUser.role === 'Administrator' || data.currentUser.role === 'Editor';

  const activeMeetings = useMemo(
    () => data.meetings.filter((m) => m.recordStatus === 'Active'),
    [data.meetings]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeMeetings
      .filter((m) => {
        if (effectiveType !== 'All' && m.meetingType !== effectiveType) return false;
        if (yearFilter !== 'All' && m.academicYear !== yearFilter) return false;
        if (semesterFilter !== 'All' && m.semester !== semesterFilter) return false;
        if (statusFilter !== 'All' && m.status !== statusFilter) return false;
        if (q) {
          const hay = `${m.title} ${m.referenceNumber} ${m.department} ${m.chairperson} ${m.agenda} ${m.keywords}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.meetingDate || '').localeCompare(a.meetingDate || ''));
  }, [activeMeetings, effectiveType, yearFilter, semesterFilter, statusFilter, query]);

  const counts = useMemo(() => {
    const base = lockedType ? activeMeetings.filter((m) => m.meetingType === lockedType) : activeMeetings;
    return {
      total: base.length,
      faculty: activeMeetings.filter((m) => m.meetingType === 'Faculty Meeting').length,
      ec: activeMeetings.filter((m) => m.meetingType === 'EC Meeting').length,
      ac: activeMeetings.filter((m) => m.meetingType === 'AC Meeting').length,
      scheduled: base.filter((m) => m.status === 'Scheduled').length,
      completed: base.filter((m) => m.status === 'Completed').length,
      docs: data.documents.filter(
        (d) =>
          d.documentStatus === 'Active' &&
          d.module === 'Meeting Management' &&
          (!lockedType || d.subcategory === lockedType)
      ).length,
    };
  }, [activeMeetings, lockedType, data.documents]);

  // Group filtered meetings by Month for clean calendar schedule view
  const calendarGroups = useMemo(() => {
    const map = new Map<string, MeetingRecord[]>();
    filtered.forEach((m) => {
      const d = new Date(m.meetingDate || m.createdAt);
      const key = Number.isNaN(d.getTime())
        ? 'Unscheduled'
        : d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      const list = map.get(key) || [];
      list.push(m);
      map.set(key, list);
    });
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {lockedType || 'Meeting Management'}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {lockedType
              ? `Official records, minutes, and documents for ${lockedType} stored in Google Drive.`
              : 'Central schedule and document collections for Faculty, EC, and AC meetings.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === 'calendar' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              Schedule
            </button>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={() =>
                onNavigate('meeting-form', lockedType ? { presetType: lockedType } : undefined)
              }
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Add {lockedType ? lockedType.replace(' Meeting', '') : 'Meeting'}
            </button>
          )}
        </div>
      </div>

      {/* Independent KPI Strip */}
      {!lockedType ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => onNavigate('meetings-faculty')}
            className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-blue-300"
          >
            <p className="text-xs font-medium text-slate-500">Faculty Meetings</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{counts.faculty}</p>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('meetings-ec')}
            className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-blue-300"
          >
            <p className="text-xs font-medium text-slate-500">EC Meetings</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{counts.ec}</p>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('meetings-ac')}
            className="rounded-xl border border-slate-200 bg-white p-4 text-left hover:border-blue-300"
          >
            <p className="text-xs font-medium text-slate-500">AC Meetings</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{counts.ac}</p>
          </button>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium text-slate-500">Meeting Documents</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{counts.docs}</p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium text-slate-500">Total {lockedType}s</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{counts.total}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium text-slate-500">Scheduled</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-amber-700 tabular-nums">{counts.scheduled}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium text-slate-500">Completed</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-700 tabular-nums">{counts.completed}</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-xs font-medium text-slate-500">Attached Files</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{counts.docs}</p>
          </div>
        </div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by title, reference no., venue, chairperson, or keywords..."
            className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-9 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </div>
        {!lockedType && (
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="All">All Types</option>
            <option value="Faculty Meeting">Faculty Meeting</option>
            <option value="EC Meeting">EC Meeting</option>
            <option value="AC Meeting">AC Meeting</option>
          </select>
        )}
        <select
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="All">All Years</option>
          {data.academicYears.map((y) => (
            <option key={y.yearId} value={y.label}>
              {y.label}
            </option>
          ))}
        </select>
        <select
          value={semesterFilter}
          onChange={(e) => setSemesterFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="All">All Semesters</option>
          {data.semesters.map((s) => (
            <option key={s.semesterId} value={s.name}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="All">All Statuses</option>
          <option value="Scheduled">Scheduled</option>
          <option value="Completed">Completed</option>
          <option value="Postponed">Postponed</option>
          <option value="Cancelled">Cancelled</option>
        </select>
      </div>

      {/* Table or Calendar Schedule View */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-900">No meeting records match your criteria</p>
          <p className="mt-1 text-xs text-slate-500">
            Add a new meeting record with its agenda or minutes to automatically store it in Google Drive.
          </p>
          {canEdit && (
            <button
              type="button"
              onClick={() =>
                onNavigate('meeting-form', lockedType ? { presetType: lockedType } : undefined)
              }
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
            >
              <Plus className="h-4 w-4" />
              Create First Meeting Record
            </button>
          )}
        </div>
      ) : viewMode === 'table' ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Meeting Title & Ref</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Term</th>
                <th className="px-4 py-3">Date & Time</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Files</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.map((m) => {
                const fileCount = data.documents.filter(
                  (d) => d.recordId === m.recordId && d.documentStatus === 'Active'
                ).length;
                return (
                  <tr key={m.recordId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onNavigate('meeting-detail', { id: m.recordId })}
                        className="text-left font-medium text-slate-900 hover:text-blue-700 hover:underline"
                      >
                        {m.title}
                      </button>
                      <p className="font-mono text-xs text-slate-500">{m.referenceNumber}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">{m.meetingType}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {m.semester} · <span className="font-mono">{m.academicYear}</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {formatDateShort(m.meetingDate)}
                      {m.meetingTime ? ` · ${m.meetingTime}` : ''}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      <span className={statusTextClass(m.status)}>{m.status}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {fileCount}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onNavigate('meeting-detail', { id: m.recordId })}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Open
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => onEditMeeting(m)}
                              title="Edit meeting"
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onArchiveMeeting(m)}
                              title="Archive meeting"
                              className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                            >
                              <Archive className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-4">
          {calendarGroups.map(([monthLabel, items]) => (
            <div key={monthLabel} className="rounded-xl border border-slate-200 bg-white">
              <div className="border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-xs font-semibold text-slate-700">
                {monthLabel} ({items.length})
              </div>
              <div className="divide-y divide-slate-200">
                {items.map((m) => (
                  <button
                    key={m.recordId}
                    type="button"
                    onClick={() => onNavigate('meeting-detail', { id: m.recordId })}
                    className="flex w-full flex-col gap-2 px-5 py-3.5 text-left hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start gap-4">
                      <div className="w-16 shrink-0 rounded-lg border border-slate-200 bg-slate-50 py-1.5 text-center font-mono">
                        <div className="text-sm font-bold text-slate-900 tabular-nums">
                          {m.meetingDate?.slice(8, 10) || '--'}
                        </div>
                        <div className="text-[11px] text-slate-500">{m.meetingTime || 'TBD'}</div>
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{m.title}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {m.meetingType} · {m.referenceNumber} · {m.venue || 'FSIT'} · Chair: {m.chairperson || 'Dean'}
                        </p>
                      </div>
                    </div>
                    <span className={`text-xs ${statusTextClass(m.status)}`}>{m.status}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// SIMPLE QUICK FORM (WITH EXPANDABLE ADDITIONAL DETAILS) FOR ADD/EDIT MEETING
// ============================================================================

interface MeetingFormViewProps {
  data: WorkspaceBootstrapData;
  editingMeeting?: MeetingRecord | null;
  presetType?: MeetingType;
  onCancel: () => void;
  onSave: (
    payload: Partial<MeetingRecord>,
    files: File[],
    runOcr: boolean,
    manualNotes: string,
    onProgress: (p: number) => void
  ) => Promise<void>;
}

export const MeetingFormView: React.FC<MeetingFormViewProps> = ({
  data,
  editingMeeting,
  presetType,
  onCancel,
  onSave,
}) => {
  const [meetingType, setMeetingType] = useState<MeetingType>(
    editingMeeting?.meetingType || presetType || 'Faculty Meeting'
  );
  const [title, setTitle] = useState(editingMeeting?.title || '');
  const [referenceNumber, setReferenceNumber] = useState(editingMeeting?.referenceNumber || '');
  const [academicYear, setAcademicYear] = useState(
    editingMeeting?.academicYear || data.config.currentAcademicYear
  );
  const [semester, setSemester] = useState(editingMeeting?.semester || data.config.currentSemester);
  const [meetingDate, setMeetingDate] = useState(
    editingMeeting?.meetingDate || new Date().toISOString().slice(0, 10)
  );
  const [meetingTime, setMeetingTime] = useState(editingMeeting?.meetingTime || '10:30');
  const [department, setDepartment] = useState(editingMeeting?.department || 'FSIT');
  const [venue, setVenue] = useState(editingMeeting?.venue || 'FSIT Conference Room');
  const [chairperson, setChairperson] = useState(editingMeeting?.chairperson || 'Dean, FSIT');
  const [organizer, setOrganizer] = useState(editingMeeting?.organizer || 'Office of the Dean, FSIT');
  const [agenda, setAgenda] = useState(editingMeeting?.agenda || '');
  const [status, setStatus] = useState<MeetingStatus>(editingMeeting?.status || 'Scheduled');
  const [keywords, setKeywords] = useState(editingMeeting?.keywords || '');
  const [remarks, setRemarks] = useState(editingMeeting?.remarks || '');

  const [showAdvanced, setShowAdvanced] = useState(Boolean(editingMeeting));
  const [files, setFiles] = useState<File[]>([]);
  const [runOcr, setRunOcr] = useState(false);
  const [manualNotes, setManualNotes] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onSave(
        {
          meetingType,
          title: title.trim(),
          referenceNumber: referenceNumber.trim(),
          academicYear,
          semester,
          meetingDate,
          meetingTime,
          department: department.trim(),
          venue: venue.trim(),
          chairperson: chairperson.trim(),
          organizer: organizer.trim(),
          agenda: agenda.trim(),
          status,
          keywords: keywords.trim(),
          remarks: remarks.trim(),
        },
        files,
        runOcr,
        manualNotes,
        setProgress
      );
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
          aria-label="Go back"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {editingMeeting ? 'Edit Meeting Record' : 'New Meeting Record'}
          </h1>
          <p className="text-xs text-slate-500">
            Quick entry form — files save automatically to 01_Meetings / {meetingType} / {semester}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 rounded-xl border border-slate-200 bg-white p-6">
        {/* Core Quick Fields */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Meeting Type <span className="text-red-600">*</span>
            </label>
            <select
              value={meetingType}
              onChange={(e) => setMeetingType(e.target.value as MeetingType)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            >
              <option value="Faculty Meeting">Faculty Meeting</option>
              <option value="EC Meeting">EC Meeting</option>
              <option value="AC Meeting">AC Meeting</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Meeting Reference Number
            </label>
            <input
              type="text"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="Auto-generated if left blank (e.g. DIU/FSIT/FM/2026-04)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Meeting Title <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., 14th FSIT Faculty Coordination Meeting — Fall Semester Review"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Academic Year <span className="text-red-600">*</span>
            </label>
            <select
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {data.academicYears.map((y) => (
                <option key={y.yearId} value={y.label}>
                  {y.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Semester <span className="text-red-600">*</span>
            </label>
            <select
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {data.semesters
                .filter((s) => s.isActive)
                .map((s) => (
                  <option key={s.semesterId} value={s.name}>
                    {s.name}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Meeting Date <span className="text-red-600">*</span>
            </label>
            <input
              type="date"
              required
              value={meetingDate}
              onChange={(e) => setMeetingDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Meeting Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as MeetingStatus)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="Scheduled">Scheduled</option>
              <option value="Completed">Completed</option>
              <option value="Postponed">Postponed</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {/* Expandable Additional Details */}
        <div className="border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 hover:text-blue-800"
          >
            {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            {showAdvanced ? 'Hide Additional Details' : 'Additional Details (Time, Venue, Chair, Agenda, Keywords)'}
          </button>

          {showAdvanced && (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Meeting Time</label>
                <input
                  type="time"
                  value={meetingTime}
                  onChange={(e) => setMeetingTime(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Department / Faculty</label>
                <input
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="FSIT / CSE / SWE / CIS / MCT"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Venue</label>
                <input
                  type="text"
                  value={venue}
                  onChange={(e) => setVenue(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Chairperson</label>
                <input
                  type="text"
                  value={chairperson}
                  onChange={(e) => setChairperson(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Meeting Organizer</label>
                <input
                  type="text"
                  value={organizer}
                  onChange={(e) => setOrganizer(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Keywords / Tags</label>
                <input
                  type="text"
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  placeholder="curriculum, accreditation, exam committee"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Agenda / Subject</label>
                <textarea
                  rows={3}
                  value={agenda}
                  onChange={(e) => setAgenda(e.target.value)}
                  placeholder="Key discussion items and resolutions..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Remarks</label>
                <textarea
                  rows={2}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
            </div>
          )}
        </div>

        {/* Multi-File Upload Zone with Optional OCR Toggle */}
        <div className="border-t border-slate-200 pt-5">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">
            {editingMeeting ? 'Attach Additional Documents (Optional)' : 'Upload Meeting Documents'}
          </h2>
          <SimpleFileUploadZone
            files={files}
            onFilesChange={setFiles}
            runOcr={runOcr}
            onRunOcrChange={setRunOcr}
            manualNotes={manualNotes}
            onManualNotesChange={setManualNotes}
            uploadProgress={progress}
          />
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-700 px-5 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {saving ? 'Saving to Google Drive...' : editingMeeting ? 'Save Changes' : 'Save Meeting Record'}
          </button>
        </div>
      </form>
    </div>
  );
};

// ============================================================================
// MEETING DETAILS PAGE (PRINT-FRIENDLY DOSSIER + FULL ATTACHMENT CONTROLS)
// ============================================================================

interface MeetingDetailViewProps {
  meeting: MeetingRecord;
  documents: DocumentMetadata[];
  role: WorkspaceBootstrapData['currentUser']['role'];
  onBack: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onShare: (docs: DocumentMetadata[], subject: string) => void;
  onDownloadDoc: (doc: DocumentMetadata) => void;
  onReplaceDoc: (doc: DocumentMetadata, file: File) => void;
  onRemoveDoc: (doc: DocumentMetadata) => void;
  onRunOcr: (doc: DocumentMetadata) => void;
  onAddMoreFiles: (files: File[], runOcr: boolean, manualNotes: string) => Promise<void>;
  busyDocId?: string | null;
}

export const MeetingDetailView: React.FC<MeetingDetailViewProps> = ({
  meeting,
  documents,
  role,
  onBack,
  onEdit,
  onArchive,
  onShare,
  onDownloadDoc,
  onReplaceDoc,
  onRemoveDoc,
  onRunOcr,
  onAddMoreFiles,
  busyDocId,
}) => {
  const canEdit = role === 'Administrator' || role === 'Editor';
  const [showAddFiles, setShowAddFiles] = useState(false);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [runOcr, setRunOcr] = useState(false);
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);

  const handleUploadMore = async () => {
    if (newFiles.length === 0) return;
    setUploading(true);
    try {
      await onAddMoreFiles(newFiles, runOcr, notes);
      setNewFiles([]);
      setNotes('');
      setShowAddFiles(false);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-5">
      <InstitutionalPrintHeader subtitle={`${meeting.meetingType} Official Record — ${meeting.referenceNumber}`} />

      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Meetings
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Dossier
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() =>
                  onShare(documents, `${meeting.meetingType} – ${meeting.referenceNumber} (${meeting.title})`)
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100"
              >
                <Mail className="h-3.5 w-3.5" />
                Share via Email
              </button>
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Edit3 className="h-3.5 w-3.5" />
                Edit Details
              </button>
              <button
                type="button"
                onClick={onArchive}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
              >
                <Archive className="h-3.5 w-3.5" />
                Archive
              </button>
            </>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-4">
          <div>
            <p className="text-xs font-medium text-blue-700">
              {meeting.meetingType} · <span className="font-mono">{meeting.referenceNumber}</span>
            </p>
            <h1 className="mt-1 text-xl font-bold text-slate-900">{meeting.title}</h1>
          </div>
          <span className={`text-sm ${statusTextClass(meeting.status)}`}>{meeting.status}</span>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs text-slate-500">Academic Year & Semester</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {meeting.semester} · <span className="font-mono">{meeting.academicYear}</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Meeting Date & Time</dt>
            <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
              {formatDateShort(meeting.meetingDate)} {meeting.meetingTime ? `at ${meeting.meetingTime}` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Department / Faculty</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{meeting.department || 'FSIT'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Venue</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{meeting.venue || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Chairperson</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{meeting.chairperson || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Organizer</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{meeting.organizer || '—'}</dd>
          </div>
        </dl>

        {meeting.agenda && (
          <div className="mt-5 border-t border-slate-200 pt-4">
            <h3 className="text-xs font-semibold text-slate-500">Agenda / Subject</h3>
            <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-800">
              {meeting.agenda}
            </p>
          </div>
        )}

        {(meeting.keywords || meeting.remarks) && (
          <div className="mt-4 grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
            {meeting.keywords && (
              <div>
                <h3 className="text-xs font-semibold text-slate-500">Keywords</h3>
                <p className="mt-1 text-sm text-slate-700">{meeting.keywords}</p>
              </div>
            )}
            {meeting.remarks && (
              <div>
                <h3 className="text-xs font-semibold text-slate-500">Remarks</h3>
                <p className="mt-1 text-sm text-slate-700">{meeting.remarks}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Attached Documents */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Attached Documents ({documents.length})
          </h2>
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowAddFiles((v) => !v)}
              className="no-print inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5 text-blue-700" />
              {showAddFiles ? 'Close Uploader' : 'Add More Documents'}
            </button>
          )}
        </div>

        {showAddFiles && (
          <div className="no-print rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <SimpleFileUploadZone
              files={newFiles}
              onFilesChange={setNewFiles}
              runOcr={runOcr}
              onRunOcrChange={setRunOcr}
              manualNotes={notes}
              onManualNotesChange={setNotes}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddFiles(false)}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={uploading || newFiles.length === 0}
                onClick={handleUploadMore}
                className="rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {uploading ? 'Uploading...' : `Upload ${newFiles.length} File(s)`}
              </button>
            </div>
          </div>
        )}

        <AttachmentList
          documents={documents}
          role={role}
          onDownload={onDownloadDoc}
          onShare={(docs) => onShare(docs, `${meeting.meetingType} – ${meeting.referenceNumber}`)}
          onReplace={onReplaceDoc}
          onRemove={onRemoveDoc}
          onRunOcr={onRunOcr}
          busyDocId={busyDocId}
        />
      </div>
    </div>
  );
};
