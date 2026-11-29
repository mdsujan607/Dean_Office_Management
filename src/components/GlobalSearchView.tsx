import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Download,
  ExternalLink,
  FolderArchive,
  Mail,
  Printer,
  ScanText,
  Search,
} from 'lucide-react';
import type { DocumentMetadata, PageId, WorkspaceBootstrapData } from '../types';
import { searchDriveFullText } from '../services/api';
import {
  InstitutionalPrintHeader,
  formatBytes,
  formatDateShort,
  statusTextClass,
} from './CommonUI';

interface GlobalSearchViewProps {
  data: WorkspaceBootstrapData;
  initialQuery?: string;
  onNavigate: (page: PageId, ctx?: Record<string, string>) => void;
  onDownloadDoc: (doc: DocumentMetadata) => void;
  onDownloadZip: (docIds: string[]) => Promise<void>;
  onShareDocs: (docs: DocumentMetadata[], subject: string) => void;
  onRunOcr: (doc: DocumentMetadata) => Promise<void>;
  busyDocId?: string | null;
}

export const GlobalSearchView: React.FC<GlobalSearchViewProps> = ({
  data,
  initialQuery = '',
  onNavigate,
  onDownloadDoc,
  onDownloadZip,
  onShareDocs,
  onRunOcr,
  busyDocId,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [moduleFilter, setModuleFilter] = useState('All');
  const [yearFilter, setYearFilter] = useState('All');
  const [semesterFilter, setSemesterFilter] = useState('All');
  const [ocrFilter, setOcrFilter] = useState('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [driveMatchedIds, setDriveMatchedIds] = useState<Set<string>>(new Set());
  const [searchingDrive, setSearchingDrive] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [zipBusy, setZipBusy] = useState(false);

  const canEdit = data.currentUser.role === 'Administrator' || data.currentUser.role === 'Editor';

  useEffect(() => {
    setQuery(initialQuery);
  }, [initialQuery]);

  // Run Google Drive full-text search alongside local metadata index when user types
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setDriveMatchedIds(new Set());
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingDrive(true);
      try {
        const res = await searchDriveFullText(trimmed);
        setDriveMatchedIds(new Set(res.driveMatchedFileIds));
      } catch {
        setDriveMatchedIds(new Set());
      } finally {
        setSearchingDrive(false);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [query]);

  // Lookup map to enrich documents with parent record Title, Reference Number, and Department
  const parentLookup = useMemo(() => {
    const map = new Map<
      string,
      { title: string; ref: string; dept: string; page: PageId; keywords: string }
    >();
    data.meetings.forEach((m) =>
      map.set(m.recordId, {
        title: m.title,
        ref: m.referenceNumber,
        dept: m.department,
        page: 'meeting-detail',
        keywords: `${m.agenda} ${m.keywords} ${m.chairperson}`,
      })
    );
    data.memorandums.forEach((m) =>
      map.set(m.recordId, {
        title: m.title,
        ref: m.memoNumber,
        dept: m.recipientDepartment,
        page: 'memorandum-detail',
        keywords: `${m.memoCategory} ${m.keywords} ${m.description}`,
      })
    );
    data.staffRecords.forEach((s) =>
      map.set(s.recordId, {
        title: s.title,
        ref: s.referenceNumber,
        dept: s.department,
        page: 'staff',
        keywords: `${s.category} ${s.contactPerson} ${s.keywords} ${s.remarks}`,
      })
    );
    return map;
  }, [data.meetings, data.memorandums, data.staffRecords]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.documents
      .filter((d) => d.documentStatus === 'Active')
      .filter((d) => {
        if (moduleFilter === 'Meeting Management' && d.module !== 'Meeting Management') return false;
        if (moduleFilter === 'Memorandum' && d.module !== 'Memorandum') return false;
        if (moduleFilter === 'Staff & Coordination' && d.module !== 'Staff & Coordination') return false;
        if (
          ['Faculty Meeting', 'EC Meeting', 'AC Meeting'].includes(moduleFilter) &&
          d.subcategory !== moduleFilter
        ) {
          return false;
        }
        if (yearFilter !== 'All' && d.academicYear !== yearFilter) return false;
        if (semesterFilter !== 'All' && d.semester !== semesterFilter) return false;
        if (ocrFilter !== 'All' && d.ocrStatus !== ocrFilter) return false;

        const uploadDate = (d.uploadDate || '').slice(0, 10);
        if (dateFrom && uploadDate < dateFrom) return false;
        if (dateTo && uploadDate > dateTo) return false;

        if (!q) return true;
        if (driveMatchedIds.has(d.driveFileId)) return true;

        const parent = parentLookup.get(d.recordId);
        const haystack = [
          d.originalFileName,
          d.module,
          d.subcategory,
          d.academicYear,
          d.semester,
          d.keywords,
          d.uploadedBy,
          d.extractedTextSnippet,
          parent?.title,
          parent?.ref,
          parent?.dept,
          parent?.keywords,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => (b.uploadDate || '').localeCompare(a.uploadDate || ''));
  }, [
    data.documents,
    moduleFilter,
    yearFilter,
    semesterFilter,
    ocrFilter,
    dateFrom,
    dateTo,
    query,
    driveMatchedIds,
    parentLookup,
  ]);

  const toggleSelect = (docId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedIds.size === results.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(results.map((r) => r.documentId)));
    }
  };

  const handleZipDownload = async () => {
    if (selectedIds.size === 0) return;
    setZipBusy(true);
    try {
      await onDownloadZip(Array.from(selectedIds));
    } finally {
      setZipBusy(false);
    }
  };

  const selectedDocs = results.filter((d) => selectedIds.has(d.documentId));

  return (
    <div className="space-y-5">
      <InstitutionalPrintHeader subtitle="Global Document Search Results — Office of the Dean, FSIT" />

      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Global Keyword & Full-Text Search</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Searches Sheets metadata, OCR-indexed scans, and Google Drive full-text content across all modules.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.size > 0 && (
            <>
              <button
                type="button"
                disabled={zipBusy}
                onClick={handleZipDownload}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
              >
                <FolderArchive className="h-4 w-4" />
                {zipBusy ? 'Building ZIP...' : `Download ${selectedIds.size} as ZIP`}
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={() =>
                    onShareDocs(selectedDocs, `FSIT Documents (${selectedDocs.length} files)`)
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800 hover:bg-blue-100 whitespace-nowrap"
                >
                  <Mail className="h-4 w-4" />
                  Share Selected
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Results
          </button>
        </div>
      </div>

      {/* Prominent Search + Filter Bar */}
      <div className="no-print space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title, memo number, meeting reference, department, file name, keyword, or scanned text..."
            className="w-full rounded-lg border border-slate-300 bg-slate-50/50 py-2.5 pr-28 pl-10 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
          {searchingDrive && (
            <span className="absolute top-1/2 right-3 -translate-y-1/2 text-xs text-blue-700">
              Searching Drive...
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="All">All Modules</option>
            <option value="Meeting Management">Meeting Management (All)</option>
            <option value="Faculty Meeting">Faculty Meeting</option>
            <option value="EC Meeting">EC Meeting</option>
            <option value="AC Meeting">AC Meeting</option>
            <option value="Memorandum">Memorandum</option>
            <option value="Staff & Coordination">Staff & Coordination</option>
          </select>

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
            value={ocrFilter}
            onChange={(e) => setOcrFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          >
            <option value="All">All OCR Statuses</option>
            <option value="Indexed">OCR Indexed</option>
            <option value="Not Indexed">Not OCR-Indexed</option>
          </select>

          <input
            type="date"
            aria-label="Upload date from"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          />
          <span className="text-xs text-slate-400">to</span>
          <input
            type="date"
            aria-label="Upload date to"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
          />

          <span className="ml-auto font-mono text-xs text-slate-500 tabular-nums">
            {results.length} document{results.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* 9-Column Search Results Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        {results.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Archive className="mx-auto h-7 w-7 text-slate-300" />
            <p className="mt-2 text-sm font-medium text-slate-900">No matching documents found</p>
            <p className="mt-1 text-xs text-slate-500">
              Try broadening your keywords or clearing one of the semester/module filters.
            </p>
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-3 py-3 whitespace-nowrap">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={results.length > 0 && selectedIds.size === results.length}
                      onChange={toggleSelectAll}
                      className="no-print h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                    />
                    S/N
                  </label>
                </th>
                <th className="px-3 py-3">Document Name</th>
                <th className="px-3 py-3">Category</th>
                <th className="px-3 py-3">Reference No.</th>
                <th className="px-3 py-3">Academic Year</th>
                <th className="px-3 py-3">Semester</th>
                <th className="px-3 py-3">Upload Date</th>
                <th className="px-3 py-3">Uploaded By</th>
                <th className="no-print px-3 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {results.map((doc, idx) => {
                const parent = parentLookup.get(doc.recordId);
                const viewUrl = doc.webViewLink || `https://drive.google.com/file/d/${doc.driveFileId}/view`;
                const isBusy = busyDocId === doc.documentId;
                return (
                  <tr key={doc.documentId} className="hover:bg-slate-50/70">
                    <td className="px-3 py-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(doc.documentId)}
                          onChange={() => toggleSelect(doc.documentId)}
                          className="no-print h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                        />
                        {idx + 1}
                      </label>
                    </td>
                    <td className="px-3 py-3">
                      <a
                        href={viewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-slate-900 hover:text-blue-700 hover:underline"
                      >
                        {doc.originalFileName}
                      </a>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                        <span className="font-mono">{doc.fileType} · {formatBytes(doc.fileSize)}</span>
                        <span>·</span>
                        <span className={statusTextClass(doc.ocrStatus)}>
                          {doc.ocrStatus === 'Not Indexed' ? 'Not OCR-indexed' : `OCR: ${doc.ocrStatus}`}
                        </span>
                        {driveMatchedIds.has(doc.driveFileId) && (
                          <>
                            <span>·</span>
                            <span className="font-medium text-blue-700">Drive content match</span>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-700 whitespace-nowrap">
                      {doc.subcategory || doc.module}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {parent?.ref || doc.documentId}
                    </td>
                    <td className="px-3 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {doc.academicYear}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">{doc.semester}</td>
                    <td className="px-3 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateShort(doc.uploadDate)}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-500">{doc.uploadedBy}</td>
                    <td className="no-print px-3 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <a
                          href={viewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="View original in Google Drive"
                          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => onDownloadDoc(doc)}
                          title="Download original file"
                          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => window.print()}
                          title="Print"
                          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Printer className="h-3.5 w-3.5" />
                        </button>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => onShareDocs([doc], `FSIT Document – ${doc.originalFileName}`)}
                              title="Share via official email"
                              className="rounded-md p-1.5 text-blue-700 hover:bg-blue-50"
                            >
                              <Mail className="h-3.5 w-3.5" />
                            </button>
                            {doc.ocrStatus === 'Not Indexed' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onRunOcr(doc)}
                                title="Index scanned text via Drive OCR"
                                className="rounded-md px-2 py-1 text-[11px] font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 disabled:opacity-50"
                              >
                                <ScanText className="inline h-3 w-3 mr-1" />
                                {isBusy ? '...' : 'OCR'}
                              </button>
                            )}
                            {parent && (
                              <button
                                type="button"
                                onClick={() => onNavigate(parent.page, { id: doc.recordId })}
                                className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                Record
                              </button>
                            )}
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
