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
  Archive,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Edit3,
  Mail,
  Plus,
  Printer,
  Search,
  Upload,
} from 'lucide-react';
import type {
  DocumentMetadata,
  MemorandumRecord,
  PageId,
  WorkspaceBootstrapData,
} from '../types';
import {
  AttachmentList,
  InstitutionalPrintHeader,
  SimpleFileUploadZone,
  formatDateShort,
} from './CommonUI';

interface MemorandumDashboardProps {
  data: WorkspaceBootstrapData;
  onNavigate: (page: PageId, ctx?: Record<string, string>) => void;
  onEditMemo: (memo: MemorandumRecord) => void;
  onArchiveMemo: (memo: MemorandumRecord) => void;
}

export const MemorandumDashboardView: React.FC<MemorandumDashboardProps> = ({
  data,
  onNavigate,
  onEditMemo,
  onArchiveMemo,
}) => {
  const [semesterFilter, setSemesterFilter] = useState('All');
  const [yearFilter, setYearFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [query, setQuery] = useState('');

  const canEdit = data.currentUser.role === 'Administrator' || data.currentUser.role === 'Editor';
  const activeMemos = useMemo(
    () => data.memorandums.filter((m) => m.recordStatus === 'Active'),
    [data.memorandums]
  );

  const memoCategories = useMemo(() => {
    const s = new Set<string>(['General Office Order', 'Academic Notice', 'Committee Formation', 'Exam & Result', 'Administrative Circular']);
    activeMemos.forEach((m) => m.memoCategory && s.add(m.memoCategory));
    return Array.from(s);
  }, [activeMemos]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeMemos
      .filter((m) => {
        if (semesterFilter !== 'All' && m.semester !== semesterFilter) return false;
        if (yearFilter !== 'All' && m.academicYear !== yearFilter) return false;
        if (categoryFilter !== 'All' && m.memoCategory !== categoryFilter) return false;
        if (q) {
          const hay = `${m.memoNumber} ${m.title} ${m.issuingOffice} ${m.recipientDepartment} ${m.memoCategory} ${m.keywords}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.memoDate || '').localeCompare(a.memoDate || ''));
  }, [activeMemos, semesterFilter, yearFilter, categoryFilter, query]);

  const stats = useMemo(() => {
    const curSem = activeMemos.filter(
      (m) => m.semester === data.config.currentSemester && m.academicYear === data.config.currentAcademicYear
    ).length;
    const curYear = activeMemos.filter((m) => m.academicYear === data.config.currentAcademicYear).length;
    const bySemester = data.semesters
      .filter((s) => s.isActive)
      .map((s) => ({
        name: s.name,
        count: activeMemos.filter((m) => m.semester === s.name).length,
      }));
    const monthlyMap = new Map<string, number>();
    activeMemos.forEach((m) => {
      const ym = (m.memoDate || m.createdAt || '').slice(0, 7);
      if (ym) monthlyMap.set(ym, (monthlyMap.get(ym) || 0) + 1);
    });
    const monthly = Array.from(monthlyMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([month, count]) => ({ month, count }));
    return { total: activeMemos.length, curSem, curYear, bySemester, monthly };
  }, [activeMemos, data.config, data.semesters]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Memorandum Management</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Independent semester-wise repository for FSIT official memorandums and office orders.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => onNavigate('memorandum-form')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            New Memorandum
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Memorandums</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{stats.total}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Current Semester ({data.config.currentSemester})
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-blue-700 tabular-nums">{stats.curSem}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Academic Year ({data.config.currentAcademicYear})
          </p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{stats.curYear}</p>
        </div>
      </div>

      {/* Charts: Semester-Wise & Monthly Upload Statistics */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Memorandums by Semester</h2>
          <div className="mt-3 h-44">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.bySemester} margin={{ top: 6, right: 12, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#E2E8F0', fontSize: 12 }} />
                <Bar dataKey="count" name="Memorandums" fill="#1D4ED8" radius={[4, 4, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Monthly Upload Statistics</h2>
          <div className="mt-3 h-44">
            {stats.monthly.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-400">
                Upload memorandums to populate monthly trends
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.monthly} margin={{ top: 6, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#E2E8F0', fontSize: 12 }} />
                  <Bar dataKey="count" name="Uploads" fill="#0F2544" radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Semester Segmented Filter + Search Bar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {['All', ...data.semesters.filter((s) => s.isActive).map((s) => s.name)].map((sem) => (
            <button
              key={sem}
              type="button"
              onClick={() => setSemesterFilter(sem)}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                semesterFilter === sem
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {sem}
            </button>
          ))}
        </div>

        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search memo number, title, recipient, or keywords..."
            className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-9 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </div>

        <select
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="All">All Academic Years</option>
          {data.academicYears.map((y) => (
            <option key={y.yearId} value={y.label}>
              {y.label}
            </option>
          ))}
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="All">All Categories</option>
          {memoCategories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <p className="text-sm font-medium text-slate-900">No memorandums found</p>
          <p className="mt-1 text-xs text-slate-500">
            Upload your first official memorandum to store it cleanly under 02_Memorandum.
          </p>
          {canEdit && (
            <button
              type="button"
              onClick={() => onNavigate('memorandum-form')}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
            >
              <Plus className="h-4 w-4" />
              Upload Memorandum
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Memo Number & Subject</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Term</th>
                <th className="px-4 py-3">Recipient</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Files</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.map((m) => {
                const count = data.documents.filter(
                  (d) => d.recordId === m.recordId && d.documentStatus === 'Active'
                ).length;
                return (
                  <tr key={m.recordId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onNavigate('memorandum-detail', { id: m.recordId })}
                        className="text-left font-medium text-slate-900 hover:text-blue-700 hover:underline"
                      >
                        {m.title}
                      </button>
                      <p className="font-mono text-xs text-slate-500">{m.memoNumber}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">{m.memoCategory}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {m.semester} · <span className="font-mono">{m.academicYear}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{m.recipientDepartment}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {formatDateShort(m.memoDate)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {count}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onNavigate('memorandum-detail', { id: m.recordId })}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Open
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => onEditMemo(m)}
                              title="Edit memorandum"
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onArchiveMemo(m)}
                              title="Archive memorandum"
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
      )}
    </div>
  );
};

// ============================================================================
// SIMPLE QUICK FORM FOR ADD / EDIT MEMORANDUM
// ============================================================================

interface MemorandumFormViewProps {
  data: WorkspaceBootstrapData;
  editingMemo?: MemorandumRecord | null;
  onCancel: () => void;
  onSave: (
    payload: Partial<MemorandumRecord>,
    files: File[],
    runOcr: boolean,
    manualNotes: string,
    onProgress: (p: number) => void
  ) => Promise<void>;
}

export const MemorandumFormView: React.FC<MemorandumFormViewProps> = ({
  data,
  editingMemo,
  onCancel,
  onSave,
}) => {
  const [memoNumber, setMemoNumber] = useState(editingMemo?.memoNumber || '');
  const [title, setTitle] = useState(editingMemo?.title || '');
  const [memoDate, setMemoDate] = useState(editingMemo?.memoDate || new Date().toISOString().slice(0, 10));
  const [academicYear, setAcademicYear] = useState(
    editingMemo?.academicYear || data.config.currentAcademicYear
  );
  const [semester, setSemester] = useState(editingMemo?.semester || data.config.currentSemester);
  const [memoCategory, setMemoCategory] = useState(editingMemo?.memoCategory || 'General Office Order');
  const [issuingOffice, setIssuingOffice] = useState(
    editingMemo?.issuingOffice || 'Office of the Dean, FSIT'
  );
  const [recipientDepartment, setRecipientDepartment] = useState(
    editingMemo?.recipientDepartment || 'All Departments, FSIT'
  );
  const [referenceNumber, setReferenceNumber] = useState(editingMemo?.referenceNumber || '');
  const [keywords, setKeywords] = useState(editingMemo?.keywords || '');
  const [description, setDescription] = useState(editingMemo?.description || '');

  const [showAdvanced, setShowAdvanced] = useState(Boolean(editingMemo));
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
          memoNumber: memoNumber.trim(),
          title: title.trim(),
          memoDate,
          academicYear,
          semester,
          memoCategory,
          issuingOffice: issuingOffice.trim(),
          recipientDepartment: recipientDepartment.trim(),
          referenceNumber: referenceNumber.trim(),
          keywords: keywords.trim(),
          description: description.trim(),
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
            {editingMemo ? 'Edit Memorandum' : 'Upload New Memorandum'}
          </h1>
          <p className="text-xs text-slate-500">
            Quick entry form — files save automatically to 02_Memorandum / {semester}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 rounded-xl border border-slate-200 bg-white p-6">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Memorandum Number</label>
            <input
              type="text"
              value={memoNumber}
              onChange={(e) => setMemoNumber(e.target.value)}
              placeholder="Auto-generated if left blank (e.g. DIU/FSIT/MEMO/2026/12)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Memorandum Category</label>
            <select
              value={memoCategory}
              onChange={(e) => setMemoCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="General Office Order">General Office Order</option>
              <option value="Academic Notice">Academic Notice</option>
              <option value="Committee Formation">Committee Formation</option>
              <option value="Exam & Result">Exam & Result</option>
              <option value="Administrative Circular">Administrative Circular</option>
              <option value="Faculty Coordination">Faculty Coordination</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Memorandum Title / Subject <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Guidelines for Final Examination Invigilation & Grade Submission"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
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
              Memorandum Date <span className="text-red-600">*</span>
            </label>
            <input
              type="date"
              required
              value={memoDate}
              onChange={(e) => setMemoDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Recipient / Department</label>
            <input
              type="text"
              value={recipientDepartment}
              onChange={(e) => setRecipientDepartment(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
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
            {showAdvanced ? 'Hide Additional Details' : 'Additional Details (Issuing Office, Reference No., Keywords, Description)'}
          </button>

          {showAdvanced && (
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Issuing Office</label>
                <input
                  type="text"
                  value={issuingOffice}
                  onChange={(e) => setIssuingOffice(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Reference Number</label>
                <input
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Keywords / Tags</label>
                <input
                  type="text"
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  placeholder="exam, notice, dean order, scholarship"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700">Description / Remarks</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 pt-5">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">
            {editingMemo ? 'Add More Attachments (Optional)' : 'Memorandum Document Attachment(s)'}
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
            {saving ? 'Saving to Google Drive...' : editingMemo ? 'Save Changes' : 'Save Memorandum'}
          </button>
        </div>
      </form>
    </div>
  );
};

// ============================================================================
// MEMORANDUM DETAILS PAGE
// ============================================================================

interface MemorandumDetailViewProps {
  memo: MemorandumRecord;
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

export const MemorandumDetailView: React.FC<MemorandumDetailViewProps> = ({
  memo,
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
      <InstitutionalPrintHeader subtitle={`Official Memorandum — ${memo.memoNumber}`} />

      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Memorandums
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Brief
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={() => onShare(documents, `Memorandum – ${memo.memoNumber} / ${memo.title}`)}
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
                Edit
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
        <div className="border-b border-slate-200 pb-4">
          <p className="text-xs font-medium text-blue-700">
            {memo.memoCategory} · <span className="font-mono">{memo.memoNumber}</span>
          </p>
          <h1 className="mt-1 text-xl font-bold text-slate-900">{memo.title}</h1>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs text-slate-500">Memorandum Date</dt>
            <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
              {formatDateShort(memo.memoDate)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Academic Year & Semester</dt>
            <dd className="mt-0.5 font-medium text-slate-900">
              {memo.semester} · <span className="font-mono">{memo.academicYear}</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Issuing Office</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{memo.issuingOffice}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Recipient / Department</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{memo.recipientDepartment}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Reference Number</dt>
            <dd className="mt-0.5 font-mono font-medium text-slate-900">{memo.referenceNumber || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Keywords</dt>
            <dd className="mt-0.5 text-slate-700">{memo.keywords || '—'}</dd>
          </div>
        </dl>

        {memo.description && (
          <div className="mt-5 border-t border-slate-200 pt-4">
            <h3 className="text-xs font-semibold text-slate-500">Description / Remarks</h3>
            <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-slate-800">
              {memo.description}
            </p>
          </div>
        )}
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Attached Memorandum Files ({documents.length})
          </h2>
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowAddFiles((v) => !v)}
              className="no-print inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Upload className="h-3.5 w-3.5 text-blue-700" />
              {showAddFiles ? 'Close Uploader' : 'Add Attachment'}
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
          onShare={(docs) => onShare(docs, `Memorandum – ${memo.memoNumber} / ${memo.title}`)}
          onReplace={onReplaceDoc}
          onRemove={onRemoveDoc}
          onRunOcr={onRunOcr}
          busyDocId={busyDocId}
        />
      </div>
    </div>
  );
};
