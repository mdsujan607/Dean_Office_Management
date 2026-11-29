import React, { useMemo, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronUp,
  Edit3,
  Mail,
  Plus,
  Printer,
  Search,
  X,
} from 'lucide-react';
import type { DocumentMetadata, StaffRecord, WorkspaceBootstrapData } from '../types';
import {
  AttachmentList,
  InstitutionalPrintHeader,
  SimpleFileUploadZone,
  formatDateShort,
} from './CommonUI';

interface StaffModuleProps {
  data: WorkspaceBootstrapData;
  moduleTitle?: string; // Defaults to 'Staff & Coordination', or custom admin-created main menu
  initialCategory?: string;
  initialOpenForm?: boolean;
  onCreateOrUpdate: (
    editingId: string | null,
    payload: Partial<StaffRecord> & { parentModule?: string },
    files: File[],
    runOcr: boolean,
    manualNotes: string,
    onProgress: (p: number) => void
  ) => Promise<void>;
  onArchive: (rec: StaffRecord) => void;
  onDownloadDoc: (doc: DocumentMetadata) => void;
  onShareDocs: (docs: DocumentMetadata[], subject: string) => void;
  onReplaceDoc: (doc: DocumentMetadata, file: File) => void;
  onRemoveDoc: (doc: DocumentMetadata) => void;
  onRunOcr: (doc: DocumentMetadata) => void;
  busyDocId?: string | null;
}

export const StaffModuleView: React.FC<StaffModuleProps> = ({
  data,
  moduleTitle = 'Staff & Coordination',
  initialCategory,
  initialOpenForm = false,
  onCreateOrUpdate,
  onArchive,
  onDownloadDoc,
  onShareDocs,
  onReplaceDoc,
  onRemoveDoc,
  onRunOcr,
  busyDocId,
}) => {
  const canEdit = data.currentUser.role === 'Administrator' || data.currentUser.role === 'Editor';

  const availableCategories = useMemo(() => {
    const fromSheet = data.categories
      .filter((c) => c.parentModule === moduleTitle && c.isEnabled && c.status === 'Active')
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((c) => c.label);
    if (fromSheet.length > 0) return fromSheet;
    return moduleTitle === 'Staff & Coordination'
      ? ['Faculty', 'Administration', 'Supporting Staff']
      : ['General'];
  }, [data.categories, moduleTitle]);

  const [activeCat, setActiveCat] = useState<string>(initialCategory || 'All');
  const [query, setQuery] = useState('');
  const [showForm, setShowForm] = useState(initialOpenForm);
  const [editing, setEditing] = useState<StaffRecord | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<StaffRecord | null>(null);

  // Quick Form state
  const [category, setCategory] = useState(initialCategory || availableCategories[0]);
  const [title, setTitle] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [academicYear, setAcademicYear] = useState(data.config.currentAcademicYear);
  const [semester, setSemester] = useState(data.config.currentSemester);
  const [recordDate, setRecordDate] = useState(new Date().toISOString().slice(0, 10));
  const [department, setDepartment] = useState('FSIT');
  const [contactPerson, setContactPerson] = useState('');
  const [keywords, setKeywords] = useState('');
  const [remarks, setRemarks] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [runOcr, setRunOcr] = useState(false);
  const [manualNotes, setManualNotes] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const openNewForm = () => {
    setEditing(null);
    setCategory(activeCat !== 'All' ? activeCat : availableCategories[0]);
    setTitle('');
    setReferenceNumber('');
    setAcademicYear(data.config.currentAcademicYear);
    setSemester(data.config.currentSemester);
    setRecordDate(new Date().toISOString().slice(0, 10));
    setDepartment('FSIT');
    setContactPerson('');
    setKeywords('');
    setRemarks('');
    setFiles([]);
    setRunOcr(false);
    setManualNotes('');
    setShowAdvanced(false);
    setShowForm(true);
  };

  const openEditForm = (rec: StaffRecord) => {
    setEditing(rec);
    setCategory(rec.category);
    setTitle(rec.title);
    setReferenceNumber(rec.referenceNumber);
    setAcademicYear(rec.academicYear);
    setSemester(rec.semester);
    setRecordDate(rec.recordDate);
    setDepartment(rec.department);
    setContactPerson(rec.contactPerson);
    setKeywords(rec.keywords);
    setRemarks(rec.remarks);
    setFiles([]);
    setShowAdvanced(true);
    setShowForm(true);
  };

  const records = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.staffRecords
      .filter((r) => {
        if (r.recordStatus !== 'Active') return false;
        const belongsToModule =
          moduleTitle === 'Staff & Coordination'
            ? !r.subcategory || r.subcategory === 'Staff & Coordination' || availableCategories.includes(r.category)
            : r.subcategory === moduleTitle;
        if (!belongsToModule) return false;
        if (activeCat !== 'All' && r.category !== activeCat) return false;
        if (q) {
          const hay = `${r.title} ${r.referenceNumber} ${r.category} ${r.department} ${r.contactPerson} ${r.keywords}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.recordDate || '').localeCompare(a.recordDate || ''));
  }, [data.staffRecords, moduleTitle, availableCategories, activeCat, query]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onCreateOrUpdate(
        editing?.recordId || null,
        {
          category,
          subcategory: moduleTitle,
          parentModule: moduleTitle,
          title: title.trim(),
          referenceNumber: referenceNumber.trim(),
          academicYear,
          semester,
          recordDate,
          department: department.trim(),
          contactPerson: contactPerson.trim(),
          keywords: keywords.trim(),
          remarks: remarks.trim(),
        },
        files,
        runOcr,
        manualNotes,
        setProgress
      );
      setShowForm(false);
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  const selectedDocs = useMemo(
    () =>
      selectedRecord
        ? data.documents.filter(
            (d) => d.recordId === selectedRecord.recordId && d.documentStatus === 'Active'
          )
        : [],
    [selectedRecord, data.documents]
  );

  return (
    <div className="space-y-5">
      {selectedRecord && (
        <InstitutionalPrintHeader
          subtitle={`${moduleTitle} — ${selectedRecord.category} (${selectedRecord.referenceNumber})`}
        />
      )}

      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{moduleTitle}</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Configurable administrative records organized automatically into Google Drive subfolders.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openNewForm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Add Record
          </button>
        )}
      </div>

      {/* Category Filter Tabs + Search */}
      <div className="no-print flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
          {['All', ...availableCategories].map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCat(cat)}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                activeCat === cat
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title, person, department, reference, or keyword..."
            className="w-full rounded-lg border border-slate-300 py-1.5 pr-3 pl-9 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Simple Quick Add / Edit Panel */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="no-print space-y-5 rounded-xl border border-blue-200 bg-white p-6"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              {editing ? 'Edit Record' : `Add ${moduleTitle} Record`}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="text-slate-400 hover:text-slate-700"
              aria-label="Close form"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Category <span className="text-red-600">*</span>
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {availableCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Record Date</label>
              <input
                type="date"
                value={recordDate}
                onChange={(e) => setRecordDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Record Title <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Faculty Workload Roster — Fall 2026"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700"
            >
              {showAdvanced ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              {showAdvanced ? 'Hide Additional Details' : 'Additional Details (Ref No., Term, Contact, Keywords, Remarks)'}
            </button>

            {showAdvanced && (
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Reference Number</label>
                  <input
                    type="text"
                    value={referenceNumber}
                    onChange={(e) => setReferenceNumber(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Department</label>
                  <input
                    type="text"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Academic Year</label>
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
                  <label className="mb-1 block text-xs font-medium text-slate-700">Semester</label>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                  >
                    {data.semesters.map((s) => (
                      <option key={s.semesterId} value={s.name}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Contact Person</label>
                  <input
                    type="text"
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">Keywords</label>
                  <input
                    type="text"
                    value={keywords}
                    onChange={(e) => setKeywords(e.target.value)}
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

          <SimpleFileUploadZone
            files={files}
            onFilesChange={setFiles}
            runOcr={runOcr}
            onRunOcrChange={setRunOcr}
            manualNotes={manualNotes}
            onManualNotesChange={setManualNotes}
            uploadProgress={progress}
          />

          <div className="flex justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              disabled={saving}
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-700 px-5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Save Record'}
            </button>
          </div>
        </form>
      )}

      {/* Selected Record Dossier */}
      {selectedRecord && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <p className="text-xs font-medium text-blue-700">
                {selectedRecord.category} · <span className="font-mono">{selectedRecord.referenceNumber}</span>
              </p>
              <h2 className="mt-1 text-lg font-bold text-slate-900">{selectedRecord.title}</h2>
              <p className="mt-1 text-xs text-slate-500">
                {selectedRecord.department} · {selectedRecord.semester} {selectedRecord.academicYear} · {formatDateShort(selectedRecord.recordDate)}
                {selectedRecord.contactPerson ? ` · Contact: ${selectedRecord.contactPerson}` : ''}
              </p>
            </div>
            <div className="no-print flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() =>
                    onShareDocs(selectedDocs, `${selectedRecord.category} – ${selectedRecord.title}`)
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Share
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedRecord(null)}
                className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50"
                aria-label="Close detail"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {selectedRecord.remarks && (
            <p className="text-sm leading-relaxed text-slate-700">{selectedRecord.remarks}</p>
          )}

          <AttachmentList
            documents={selectedDocs}
            role={data.currentUser.role}
            onDownload={onDownloadDoc}
            onShare={(docs) => onShareDocs(docs, `${selectedRecord.category} – ${selectedRecord.title}`)}
            onReplace={onReplaceDoc}
            onRemove={onRemoveDoc}
            onRunOcr={onRunOcr}
            busyDocId={busyDocId}
          />
        </div>
      )}

      {/* Records Table */}
      <div className="no-print overflow-x-auto rounded-xl border border-slate-200 bg-white">
        {records.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">No records in this category yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Click "Add Record" to upload staff or administrative documents directly to Google Drive.
            </p>
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Title & Ref</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Files</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {records.map((rec) => {
                const count = data.documents.filter(
                  (d) => d.recordId === rec.recordId && d.documentStatus === 'Active'
                ).length;
                return (
                  <tr key={rec.recordId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setSelectedRecord(rec)}
                        className="text-left font-medium text-slate-900 hover:text-blue-700 hover:underline"
                      >
                        {rec.title}
                      </button>
                      <p className="font-mono text-xs text-slate-500">{rec.referenceNumber}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{rec.category}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{rec.department}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                      {formatDateShort(rec.recordDate)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {count}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedRecord(rec)}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          View
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(rec)}
                              title="Edit record"
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onArchive(rec)}
                              title="Archive record"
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
        )}
      </div>
    </div>
  );
};
