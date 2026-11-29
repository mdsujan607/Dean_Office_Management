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
import { Download, Printer } from 'lucide-react';
import type { WorkspaceBootstrapData } from '../types';
import { triggerBlobDownload } from '../services/api';
import { InstitutionalPrintHeader, formatDateShort } from './CommonUI';

interface ReportsViewProps {
  data: WorkspaceBootstrapData;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ data }) => {
  const [yearFilter, setYearFilter] = useState('All');
  const [semesterFilter, setSemesterFilter] = useState('All');
  const [meetingTypeFilter, setMeetingTypeFilter] = useState('All');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [memoCatFilter, setMemoCatFilter] = useState('All');
  const [uploaderFilter, setUploaderFilter] = useState('All');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const uploaders = useMemo(
    () => Array.from(new Set(data.documents.map((d) => d.uploadedBy).filter(Boolean))).sort(),
    [data.documents]
  );

  const departments = useMemo(() => {
    const s = new Set<string>();
    data.meetings.forEach((m) => m.department && s.add(m.department));
    data.memorandums.forEach((m) => m.recipientDepartment && s.add(m.recipientDepartment));
    data.staffRecords.forEach((r) => r.department && s.add(r.department));
    return Array.from(s).sort();
  }, [data.meetings, data.memorandums, data.staffRecords]);

  const memoCategories = useMemo(
    () => Array.from(new Set(data.memorandums.map((m) => m.memoCategory).filter(Boolean))).sort(),
    [data.memorandums]
  );

  const inRange = (d?: string) => {
    if (!d) return true;
    const day = d.slice(0, 10);
    if (dateFrom && day < dateFrom) return false;
    if (dateTo && day > dateTo) return false;
    return true;
  };

  const filteredMeetings = useMemo(
    () =>
      data.meetings.filter((m) => {
        if (m.recordStatus !== 'Active') return false;
        if (yearFilter !== 'All' && m.academicYear !== yearFilter) return false;
        if (semesterFilter !== 'All' && m.semester !== semesterFilter) return false;
        if (meetingTypeFilter !== 'All' && m.meetingType !== meetingTypeFilter) return false;
        if (departmentFilter !== 'All' && m.department !== departmentFilter) return false;
        if (uploaderFilter !== 'All' && m.createdBy !== uploaderFilter) return false;
        return inRange(m.meetingDate);
      }),
    [data.meetings, yearFilter, semesterFilter, meetingTypeFilter, departmentFilter, uploaderFilter, dateFrom, dateTo]
  );

  const filteredMemos = useMemo(
    () =>
      data.memorandums.filter((m) => {
        if (m.recordStatus !== 'Active') return false;
        if (yearFilter !== 'All' && m.academicYear !== yearFilter) return false;
        if (semesterFilter !== 'All' && m.semester !== semesterFilter) return false;
        if (departmentFilter !== 'All' && m.recipientDepartment !== departmentFilter) return false;
        if (memoCatFilter !== 'All' && m.memoCategory !== memoCatFilter) return false;
        if (uploaderFilter !== 'All' && m.createdBy !== uploaderFilter) return false;
        return inRange(m.memoDate);
      }),
    [data.memorandums, yearFilter, semesterFilter, departmentFilter, memoCatFilter, uploaderFilter, dateFrom, dateTo]
  );

  const filteredDocs = useMemo(
    () =>
      data.documents.filter((d) => {
        if (d.documentStatus !== 'Active') return false;
        if (yearFilter !== 'All' && d.academicYear !== yearFilter) return false;
        if (semesterFilter !== 'All' && d.semester !== semesterFilter) return false;
        if (meetingTypeFilter !== 'All' && d.module === 'Meeting Management' && d.subcategory !== meetingTypeFilter) {
          return false;
        }
        if (uploaderFilter !== 'All' && d.uploadedBy !== uploaderFilter) return false;
        return inRange(d.uploadDate);
      }),
    [data.documents, yearFilter, semesterFilter, meetingTypeFilter, uploaderFilter, dateFrom, dateTo]
  );

  const facultyCount = filteredMeetings.filter((m) => m.meetingType === 'Faculty Meeting').length;
  const ecCount = filteredMeetings.filter((m) => m.meetingType === 'EC Meeting').length;
  const acCount = filteredMeetings.filter((m) => m.meetingType === 'AC Meeting').length;

  const monthlyActivity = useMemo(() => {
    const map = new Map<string, number>();
    filteredDocs.forEach((d) => {
      const m = (d.uploadDate || '').slice(0, 7);
      if (m) map.set(m, (map.get(m) || 0) + 1);
    });
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, uploads]) => ({ month, uploads }));
  }, [filteredDocs]);

  const semesterBreakdown = useMemo(
    () =>
      data.semesters.map((s) => ({
        semester: s.name,
        faculty: filteredMeetings.filter((m) => m.semester === s.name && m.meetingType === 'Faculty Meeting').length,
        ec: filteredMeetings.filter((m) => m.semester === s.name && m.meetingType === 'EC Meeting').length,
        ac: filteredMeetings.filter((m) => m.semester === s.name && m.meetingType === 'AC Meeting').length,
        memos: filteredMemos.filter((m) => m.semester === s.name).length,
        docs: filteredDocs.filter((d) => d.semester === s.name).length,
      })),
    [data.semesters, filteredMeetings, filteredMemos, filteredDocs]
  );

  const exportCsv = () => {
    const csvEscape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'Document ID',
      'File Name',
      'Module',
      'Category',
      'Academic Year',
      'Semester',
      'File Type',
      'Upload Date',
      'Uploaded By',
      'OCR Status',
    ];
    const rows = filteredDocs.map((d) => [
      d.documentId,
      d.originalFileName,
      d.module,
      d.subcategory,
      d.academicYear,
      d.semester,
      d.fileType,
      formatDateShort(d.uploadDate),
      d.uploadedBy,
      d.ocrStatus,
    ]);
    const csvContent = [headers, ...rows].map((r) => r.map(csvEscape).join(',')).join('\r\n');
    triggerBlobDownload(
      new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
      `FSIT_Dean_Office_Report_${new Date().toISOString().slice(0, 10)}.csv`
    );
  };

  return (
    <div className="space-y-5">
      <InstitutionalPrintHeader subtitle="Analytics & Statistical Report — Office of the Dean, FSIT" />

      <div className="no-print flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Reports & Analytics</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Generate filtered institutional statistics and export as Excel/CSV or printable PDF.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-blue-700" />
            Export Excel / CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
          >
            <Printer className="h-4 w-4" />
            Save / Print PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="no-print flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4">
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
          value={meetingTypeFilter}
          onChange={(e) => setMeetingTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="All">All Meeting Types</option>
          <option value="Faculty Meeting">Faculty Meeting</option>
          <option value="EC Meeting">EC Meeting</option>
          <option value="AC Meeting">AC Meeting</option>
        </select>

        <select
          value={departmentFilter}
          onChange={(e) => setDepartmentFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="All">All Departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        <select
          value={memoCatFilter}
          onChange={(e) => setMemoCatFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="All">All Memo Categories</option>
          {memoCategories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={uploaderFilter}
          onChange={(e) => setUploaderFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="All">All Uploaders</option>
          {uploaders.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        />
        <span className="text-xs text-slate-400">to</span>
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700"
        />
      </div>

      {/* Report Metric Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Total Document Uploads</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {filteredDocs.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Faculty Meetings</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{facultyCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">EC Meetings</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{ecCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">AC Meetings</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{acCount}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Memorandums</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-blue-700 tabular-nums">
            {filteredMemos.length}
          </p>
        </div>
      </div>

      {/* Monthly Activity Chart */}
      <div className="print-break-inside-avoid rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">Monthly Upload Activity</h2>
        <div className="mt-4 h-52">
          {monthlyActivity.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-slate-400">
              No upload data in selected filter range.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyActivity} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 8, borderColor: '#E2E8F0', fontSize: 12 }} />
                <Bar dataKey="uploads" name="Uploads" fill="#1D4ED8" radius={[4, 4, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* Semester-Wise Statistics Table */}
      <div className="print-break-inside-avoid overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">Semester-Wise Institutional Statistics</h2>
        </div>
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="px-4 py-3">Semester</th>
              <th className="px-4 py-3 text-right">Faculty Meetings</th>
              <th className="px-4 py-3 text-right">EC Meetings</th>
              <th className="px-4 py-3 text-right">AC Meetings</th>
              <th className="px-4 py-3 text-right">Memorandums</th>
              <th className="px-4 py-3 text-right">Total Uploaded Docs</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 font-mono text-xs tabular-nums">
            {semesterBreakdown.map((row) => (
              <tr key={row.semester}>
                <td className="px-4 py-3 font-sans text-sm font-medium text-slate-900">{row.semester}</td>
                <td className="px-4 py-3 text-right text-slate-700">{row.faculty}</td>
                <td className="px-4 py-3 text-right text-slate-700">{row.ec}</td>
                <td className="px-4 py-3 text-right text-slate-700">{row.ac}</td>
                <td className="px-4 py-3 text-right text-slate-700">{row.memos}</td>
                <td className="px-4 py-3 text-right font-semibold text-slate-900">{row.docs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
