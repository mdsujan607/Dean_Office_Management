import React, { useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  FolderSync,
  HardDrive,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Shield,
  UserPlus,
} from 'lucide-react';
import type {
  BackupEntry,
  CategoryRecord,
  SystemConfig,
  UserRecord,
  UserRole,
  WorkspaceBootstrapData,
} from '../types';
import { formatDateShort, formatDateTime, statusTextClass } from './CommonUI';

// ============================================================================
// 1. MENU, CATEGORY, SEMESTER & ACADEMIC YEAR MANAGEMENT PAGE
// ============================================================================

export const MenuManagementView: React.FC<{
  data: WorkspaceBootstrapData;
  onAddCategory: (parentModule: string, label: string) => Promise<void>;
  onUpdateCategory: (id: string, patch: Partial<CategoryRecord>) => Promise<void>;
  onAddSemester: (name: string) => Promise<void>;
  onAddAcademicYear: (label: string, isCurrent: boolean) => Promise<void>;
}> = ({ data, onAddCategory, onUpdateCategory, onAddSemester, onAddAcademicYear }) => {
  const [parentModule, setParentModule] = useState('Staff & Coordination');
  const [newLabel, setNewLabel] = useState('');
  const [newSemester, setNewSemester] = useState('');
  const [newYear, setNewYear] = useState('');
  const [setAsCurrentYear, setSetAsCurrentYear] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const rootMenus = data.categories.filter((c) => c.parentModule === 'Root' && c.status === 'Active');

  const handleCreateCat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    setBusy(true);
    try {
      await onAddCategory(parentModule, newLabel.trim());
      setNewLabel('');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSemester.trim()) return;
    setBusy(true);
    try {
      await onAddSemester(newSemester.trim());
      setNewSemester('');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newYear.trim()) return;
    setBusy(true);
    try {
      await onAddAcademicYear(newYear.trim(), setAsCurrentYear);
      setNewYear('');
      setSetAsCurrentYear(false);
    } finally {
      setBusy(false);
    }
  };

  const handleMoveOrder = async (cat: CategoryRecord, delta: number) => {
    await onUpdateCategory(cat.categoryId, { sortOrder: Math.max(1, cat.sortOrder + delta) });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Menu, Category & Academic Term Management</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Adding or renaming menus, categories, or semesters automatically synchronizes Google Drive folders without breaking existing document links.
        </p>
      </div>

      {/* Add Menu / Submenu / Category */}
      <form
        onSubmit={handleCreateCat}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-12 sm:items-end"
      >
        <div className="sm:col-span-4">
          <label className="mb-1 block text-xs font-medium text-slate-700">Parent Section</label>
          <select
            value={parentModule}
            onChange={(e) => setParentModule(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          >
            <option value="Root">New Main Menu (Top Level)</option>
            <option value="Staff & Coordination">Staff & Coordination (Subcategory)</option>
            {rootMenus
              .filter((m) => !m.isSystemProtected && m.label !== 'Staff & Coordination')
              .map((m) => (
                <option key={m.categoryId} value={m.label}>
                  {m.label} (Submenu)
                </option>
              ))}
          </select>
        </div>
        <div className="sm:col-span-5">
          <label className="mb-1 block text-xs font-medium text-slate-700">Menu / Category Name</label>
          <input
            type="text"
            required
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="e.g., Research & Grants, Lab Assistants, Quality Assurance"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
        </div>
        <div className="sm:col-span-3">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Add & Create Folder
          </button>
        </div>
      </form>

      {/* Navigation & Folder Registry Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">Active Navigation & Drive Folder Registry</h2>
        </div>
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="px-4 py-3">Label</th>
              <th className="px-4 py-3">Parent Module</th>
              <th className="px-4 py-3">Drive Folder ID</th>
              <th className="px-4 py-3">Order</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {[...data.categories]
              .sort((a, b) => a.parentModule.localeCompare(b.parentModule) || a.sortOrder - b.sortOrder)
              .map((cat) => (
                <tr key={cat.categoryId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {editingId === cat.categoryId ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          className="rounded border border-blue-400 px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            await onUpdateCategory(cat.categoryId, { label: editLabel });
                            setEditingId(null);
                          }}
                          className="rounded bg-blue-700 px-2 py-1 text-xs text-white"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="text-xs text-slate-500"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span>{cat.label}</span>
                        {cat.isSystemProtected && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-normal text-slate-400">
                            <Lock className="h-3 w-3" />
                            Core Protected
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{cat.parentModule}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">
                    {cat.driveFolderId ? (
                      <a
                        href={`https://drive.google.com/drive/folders/${cat.driveFolderId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:text-blue-700 hover:underline"
                      >
                        {cat.driveFolderId.slice(0, 14)}…
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                    <div className="inline-flex items-center gap-1">
                      <span>{cat.sortOrder}</span>
                      <button
                        type="button"
                        onClick={() => handleMoveOrder(cat, -1)}
                        className="rounded p-0.5 text-slate-400 hover:text-slate-800"
                        title="Move up"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveOrder(cat, 1)}
                        className="rounded p-0.5 text-slate-400 hover:text-slate-800"
                        title="Move down"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className={statusTextClass(cat.status === 'Archived' ? 'Archived' : cat.isEnabled ? 'Active' : 'Disabled')}>
                      {cat.status === 'Archived' ? 'Archived' : cat.isEnabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(cat.categoryId);
                          setEditLabel(cat.label);
                        }}
                        className="font-medium text-blue-700 hover:underline"
                      >
                        Rename
                      </button>
                      {!cat.isSystemProtected && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateCategory(cat.categoryId, { isEnabled: !cat.isEnabled })
                            }
                            className="font-medium text-slate-600 hover:underline"
                          >
                            {cat.isEnabled ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateCategory(cat.categoryId, {
                                status: cat.status === 'Archived' ? 'Active' : 'Archived',
                              })
                            }
                            className="font-medium text-red-700 hover:underline"
                          >
                            {cat.status === 'Archived' ? 'Restore' : 'Archive'}
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {/* Semester & Academic Year Config */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Manage Semesters</h2>
          <form onSubmit={handleCreateSem} className="flex gap-2">
            <input
              type="text"
              required
              value={newSemester}
              onChange={(e) => setNewSemester(e.target.value)}
              placeholder="e.g., Winter / Special Term"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
            >
              Add Semester
            </button>
          </form>
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {data.semesters.map((s) => (
              <div key={s.semesterId} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                <span className="font-medium text-slate-800">{s.name}</span>
                <span className="text-xs text-emerald-700">Auto-synced in Drive</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Manage Academic Years</h2>
          <form onSubmit={handleCreateYear} className="space-y-2.5">
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={newYear}
                onChange={(e) => setNewYear(e.target.value)}
                placeholder="e.g., 2027-2028"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
              >
                Add Year
              </button>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={setAsCurrentYear}
                onChange={(e) => setSetAsCurrentYear(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
              />
              Set as default current academic year for quick forms
            </label>
          </form>
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {data.academicYears.map((y) => (
              <div key={y.yearId} className="flex items-center justify-between px-3.5 py-2.5 text-sm">
                <span className="font-mono font-medium text-slate-800">{y.label}</span>
                <span className="text-xs text-slate-500">{y.isCurrent ? 'Current Active Year' : 'Archive Year'}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. USER MANAGEMENT PAGE
// ============================================================================

export const UserManagementView: React.FC<{
  data: WorkspaceBootstrapData;
  onAddUser: (payload: Partial<UserRecord>) => Promise<void>;
  onUpdateUser: (user: UserRecord, patch: Partial<UserRecord>) => Promise<void>;
}> = ({ data, onAddUser, onUpdateUser }) => {
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('Editor');
  const [department, setDepartment] = useState('FSIT');
  const [saving, setSaving] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSaving(true);
    try {
      await onAddUser({ email: email.trim(), fullName: fullName.trim(), role, department: department.trim() });
      setEmail('');
      setFullName('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">User Management & Role Permissions</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Approve personnel and assign Administrator, Editor, or Viewer roles enforced server-side on every operation.
        </p>
      </div>

      <form
        onSubmit={handleAdd}
        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-12 sm:items-end"
      >
        <div className="sm:col-span-4">
          <label className="mb-1 block text-xs font-medium text-slate-700">
            Email Address <span className="text-red-600">*</span>
          </label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={`name@${data.config.authorizedDomain}`}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div className="sm:col-span-3">
          <label className="mb-1 block text-xs font-medium text-slate-700">Full Name</label>
          <input
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Dr. / Officer Name"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-xs font-medium text-slate-700">Role</label>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="Administrator">Administrator</option>
            <option value="Editor">Editor</option>
            <option value="Viewer">Viewer</option>
          </select>
        </div>
        <div className="sm:col-span-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" />
            {saving ? 'Adding...' : 'Add User'}
          </button>
        </div>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Department</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Last Login</th>
              <th className="px-4 py-3 text-right">Access</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {data.users.map((u) => (
              <tr key={u.userId} className="hover:bg-slate-50/70">
                <td className="px-4 py-3">
                  <p className="font-medium text-slate-900">{u.fullName}</p>
                  <p className="font-mono text-xs text-slate-500">{u.email}</p>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">{u.department || 'FSIT'}</td>
                <td className="px-4 py-3">
                  <select
                    value={u.role}
                    onChange={(e) => onUpdateUser(u, { role: e.target.value as UserRole })}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                  >
                    <option value="Administrator">Administrator</option>
                    <option value="Editor">Editor</option>
                    <option value="Viewer">Viewer</option>
                  </select>
                </td>
                <td className="px-4 py-3 text-xs">
                  <span className={statusTextClass(u.status)}>{u.status}</span>
                </td>
                <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums">
                  {formatDateTime(u.lastLoginAt)}
                </td>
                <td className="px-4 py-3 text-right">
                  {u.email !== data.currentUser.email && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateUser(u, { status: u.status === 'Active' ? 'Disabled' : 'Active' })
                      }
                      className={`text-xs font-medium hover:underline ${
                        u.status === 'Active' ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {u.status === 'Active' ? 'Disable' : 'Re-enable'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ============================================================================
// 3. BACKUP, SYNC & ARCHIVE RECOVERY PAGE
// ============================================================================

export const BackupRecoveryView: React.FC<{
  data: WorkspaceBootstrapData;
  onRunBackup: () => Promise<void>;
  onRestoreBackup: (entry: BackupEntry) => void;
  onSyncDrive: () => Promise<void>;
  onExportRepositoryZip?: () => Promise<void>;
  onRestoreRecord: (type: 'meeting' | 'memorandum' | 'staff', id: string, title: string) => void;
}> = ({ data, onRunBackup, onRestoreBackup, onSyncDrive, onExportRepositoryZip, onRestoreRecord }) => {
  const [backingUp, setBackingUp] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [exportingRepo, setExportingRepo] = useState(false);

  const archivedMeetings = data.meetings.filter((m) => m.recordStatus === 'Archived');
  const archivedMemos = data.memorandums.filter((m) => m.recordStatus === 'Archived');
  const archivedStaff = data.staffRecords.filter((s) => s.recordStatus === 'Archived');

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Backup, Sync & Recovery</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Create dated metadata backups in 00_System/Backup/, synchronize repository files, and recover archived records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data.storageMode === 'local-server' && onExportRepositoryZip && (
            <button
              type="button"
              disabled={exportingRepo}
              onClick={async () => {
                setExportingRepo(true);
                try {
                  await onExportRepositoryZip();
                } finally {
                  setExportingRepo(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-medium text-blue-800 hover:bg-blue-100 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              {exportingRepo ? 'Preparing ZIP...' : 'Export Full Drive-Ready ZIP'}
            </button>
          )}
          <button
            type="button"
            disabled={syncing}
            onClick={async () => {
              setSyncing(true);
              try {
                await onSyncDrive();
              } finally {
                setSyncing(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <FolderSync className="h-4 w-4 text-blue-700" />
            {syncing ? 'Synchronizing...' : 'Sync Repository & Database'}
          </button>
          <button
            type="button"
            disabled={backingUp}
            onClick={async () => {
              setBackingUp(true);
              try {
                await onRunBackup();
              } finally {
                setBackingUp(false);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <HardDrive className="h-4 w-4" />
            {backingUp ? 'Creating Backup...' : 'Run Backup Now'}
          </button>
        </div>
      </div>

      {/* Backup Status Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Last Successful Backup</p>
          <p className="mt-1.5 font-mono text-sm font-semibold text-slate-900">
            {data.config.lastBackupAt ? formatDateTime(data.config.lastBackupAt) : 'Not yet run'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Backup Snapshots Stored</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {data.backups.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Recoverable Archived Records</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {archivedMeetings.length + archivedMemos.length + archivedStaff.length}
          </p>
        </div>
      </div>

      {/* Dated Backups Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">Dated Backups (00_System/Backup/)</h2>
        </div>
        {data.backups.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500">
            No backup snapshots created yet. Click <strong>Run Backup Now</strong> to generate a dated snapshot without duplicating large uploaded files.
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Backup Folder</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3">Contents</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.backups.map((b) => (
                <tr key={b.folderId} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900">{b.name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                    {formatDateTime(b.createdTime)}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {b.snapshotFileId ? 'JSON Metadata Snapshot' : ''}
                    {b.snapshotFileId && b.spreadsheetCopyId ? ' · ' : ''}
                    {b.spreadsheetCopyId ? 'Sheets Copy' : ''}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      {b.webViewLink && (
                        <a
                          href={b.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {data.storageMode === 'local-server' ? 'View Snapshot' : 'Open in Drive'}
                        </a>
                      )}
                      {b.snapshotFileId && (
                        <button
                          type="button"
                          onClick={() => onRestoreBackup(b)}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Restore
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Archived Records Recovery Bin */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">Archive Recovery (99_Archive)</h2>
          <p className="text-xs text-slate-500">
            Archived records remain safely stored and can be restored back to their original folder at any time.
          </p>
        </div>
        {archivedMeetings.length + archivedMemos.length + archivedStaff.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">No archived records.</div>
        ) : (
          <div className="divide-y divide-slate-200">
            {archivedMeetings.map((m) => (
              <div key={m.recordId} className="flex items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{m.title}</p>
                  <p className="text-xs text-slate-500">
                    {m.meetingType} · {m.referenceNumber} · {formatDateShort(m.meetingDate)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRestoreRecord('meeting', m.recordId, m.title)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  <ArchiveRestore className="h-3.5 w-3.5" />
                  Restore
                </button>
              </div>
            ))}
            {archivedMemos.map((m) => (
              <div key={m.recordId} className="flex items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{m.title}</p>
                  <p className="text-xs text-slate-500">
                    Memorandum · {m.memoNumber} · {formatDateShort(m.memoDate)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRestoreRecord('memorandum', m.recordId, m.title)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  <ArchiveRestore className="h-3.5 w-3.5" />
                  Restore
                </button>
              </div>
            ))}
            {archivedStaff.map((s) => (
              <div key={s.recordId} className="flex items-center justify-between gap-3 px-5 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-900">{s.title}</p>
                  <p className="text-xs text-slate-500">
                    {s.category} · {s.referenceNumber} · {formatDateShort(s.recordDate)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onRestoreRecord('staff', s.recordId, s.title)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  <ArchiveRestore className="h-3.5 w-3.5" />
                  Restore
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// 4. ACTIVITY & EMAIL SHARING LOGS PAGE
// ============================================================================

export const ActivityLogsView: React.FC<{ data: WorkspaceBootstrapData }> = ({ data }) => {
  const [tab, setTab] = useState<'activity' | 'email'>('activity');

  const sortedActivity = [...data.activityLogs].sort((a, b) =>
    (b.timestamp || '').localeCompare(a.timestamp || '')
  );
  const sortedEmails = [...data.emailLogs].sort((a, b) =>
    (b.sentAt || '').localeCompare(a.sentAt || '')
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Activity & Email Audit Logs</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Complete institutional audit trail synchronized with Google Sheets.
          </p>
        </div>
        <div className="flex items-center rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setTab('activity')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'activity' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            System Activity ({sortedActivity.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('email')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              tab === 'email' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Email Sharing Logs ({sortedEmails.length})
          </button>
        </div>
      </div>

      {tab === 'activity' ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Module</th>
                <th className="px-4 py-3">Summary</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {sortedActivity.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No activity recorded yet.
                  </td>
                </tr>
              ) : (
                sortedActivity.map((log) => (
                  <tr key={log.activityId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(log.timestamp)}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {log.userEmail} · <span className="text-slate-400">{log.userRole}</span>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">{log.action}</td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{log.module}</td>
                    <td className="px-4 py-3 text-slate-700">{log.summary}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={statusTextClass(log.status)}>{log.status}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Date & Time</th>
                <th className="px-4 py-3">Sender</th>
                <th className="px-4 py-3">Recipient</th>
                <th className="px-4 py-3">Subject</th>
                <th className="px-4 py-3">Document(s)</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {sortedEmails.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No emails shared yet.
                  </td>
                </tr>
              ) : (
                sortedEmails.map((log) => (
                  <tr key={log.logId} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(log.sentAt)}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">{log.sender}</td>
                    <td className="px-4 py-3 font-mono text-slate-700">{log.recipient}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{log.subject}</td>
                    <td className="px-4 py-3 text-slate-600">{log.documentNames || '—'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span className={statusTextClass(log.status)}>{log.status}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 5. SYSTEM CONFIGURATION & EXPORTABLE APPS SCRIPT PACKAGE PAGE
// ============================================================================

export const SystemConfigView: React.FC<{
  data: WorkspaceBootstrapData;
  onSaveConfig: (patch: Partial<SystemConfig>) => Promise<void>;
  onDownloadAppsScript: () => Promise<void>;
}> = ({ data, onSaveConfig, onDownloadAppsScript }) => {
  const [authorizedDomain, setAuthorizedDomain] = useState(data.config.authorizedDomain);
  const [officialSenderEmail, setOfficialSenderEmail] = useState(data.config.officialSenderEmail);
  const [adminAllowlistText, setAdminAllowlistText] = useState(data.config.adminAllowlist.join(', '));
  const [currentAcademicYear, setCurrentAcademicYear] = useState(data.config.currentAcademicYear);
  const [currentSemester, setCurrentSemester] = useState(data.config.currentSemester);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveConfig({
        authorizedDomain: authorizedDomain.trim(),
        officialSenderEmail: officialSenderEmail.trim(),
        adminAllowlist: adminAllowlistText
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
        currentAcademicYear,
        currentSemester,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">System Configuration & Deployment</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Manage Google Drive storage settings, official Gmail sender verification, institutional defaults, and export standalone Google Apps Script deployment files.
        </p>
      </div>

      {/* Connected Google Workspace Resources */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Database className="h-4 w-4 text-blue-700" />
            Connected Google Drive & Master Database
          </div>
          <dl className="mt-3 space-y-2.5 text-xs">
            <div>
              <dt className="text-slate-500">Parent Drive Folder ID</dt>
              <dd className="mt-0.5 flex items-center gap-2 font-mono text-slate-800">
                <span>{data.config.mainDriveFolderId}</span>
                <a
                  href={`https://drive.google.com/drive/folders/${data.config.mainDriveFolderId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-700 hover:underline inline-flex items-center gap-0.5"
                >
                  Open <ExternalLink className="h-3 w-3" />
                </a>
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Master Database Spreadsheet ID (10 Sheets)</dt>
              <dd className="mt-0.5 flex items-center gap-2 font-mono text-slate-800">
                <span>{data.config.databaseSpreadsheetId || 'Initialized on sync'}</span>
                {data.config.databaseSpreadsheetId && (
                  <a
                    href={`https://docs.google.com/spreadsheets/d/${data.config.databaseSpreadsheetId}/edit`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-700 hover:underline inline-flex items-center gap-0.5"
                  >
                    Open Sheet <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Shield className="h-4 w-4 text-blue-700" />
            Official Gmail Sender Verification
          </div>
          <div className="mt-3 text-xs">
            {data.gmailStatus.isOfficialAliasAuthorized ? (
              <div className="flex items-start gap-2 text-emerald-800">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <p>
                  Authorized to send directly from{' '}
                  <span className="font-mono font-semibold">{data.gmailStatus.officialSenderEmail}</span>.
                </p>
              </div>
            ) : (
              <div className="flex items-start gap-2 text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <p className="leading-relaxed">
                  Signed in as <span className="font-mono">{data.gmailStatus.authenticatedEmail}</span>. To send directly from{' '}
                  <span className="font-mono">{data.gmailStatus.officialSenderEmail}</span>, add it under{' '}
                  <strong>Gmail → Settings → Accounts → Send mail as</strong>. Until then, Share creates official Gmail Drafts safely without spoofing.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Editable Settings Form */}
      <form onSubmit={handleSave} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-sm font-semibold text-slate-900">Institutional Parameters</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Authorized Email Domain</label>
            <input
              type="text"
              required
              value={authorizedDomain}
              onChange={(e) => setAuthorizedDomain(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Official Default Sender Email</label>
            <input
              type="email"
              required
              value={officialSenderEmail}
              onChange={(e) => setOfficialSenderEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Default Active Academic Year</label>
            <select
              value={currentAcademicYear}
              onChange={(e) => setCurrentAcademicYear(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {data.academicYears.map((y) => (
                <option key={y.yearId} value={y.label}>
                  {y.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Default Active Semester</label>
            <select
              value={currentSemester}
              onChange={(e) => setCurrentSemester(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {data.semesters.map((s) => (
                <option key={s.semesterId} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Administrator Allowlist Emails (comma-separated)
            </label>
            <input
              type="text"
              value={adminAllowlistText}
              onChange={(e) => setAdminAllowlistText(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Allows specified administrator emails to sign in alongside @{authorizedDomain} accounts.
            </p>
          </div>
        </div>
        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      </form>

      {/* Exportable Google Apps Script Project & Complete Documentation Bundle */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Exportable Google Apps Script Project & Documentation Suite
            </h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">
              Download the complete standalone Google Apps Script package pre-configured with your Drive Folder ID (
              <span className="font-mono">{data.config.mainDriveFolderId}</span>), Master Database ID, and all 6 guides:
              Deployment Guide, Gmail Alias Setup, Administrator Guide, User Manual, 18-Point Acceptance Testing Checklist, and Troubleshooting Guide.
            </p>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={async () => {
              setExporting(true);
              try {
                await onDownloadAppsScript();
              } finally {
                setExporting(false);
              }
            }}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#0F2544] px-4 py-2.5 text-xs font-medium text-white hover:bg-[#16335B] disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            {exporting ? 'Preparing Bundle...' : 'Download Apps Script (.ZIP)'}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 6. USER PROFILE PAGE
// ============================================================================

export const UserProfileView: React.FC<{
  data: WorkspaceBootstrapData;
  onLogout: () => void;
}> = ({ data, onLogout }) => {
  const { currentUser, gmailStatus } = data;
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-xl font-bold text-slate-900">User Profile & Permissions</h1>

      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{currentUser.fullName}</h2>
            <p className="font-mono text-xs text-slate-500">{currentUser.email}</p>
          </div>
          <span className="text-sm font-semibold text-blue-700">{currentUser.role}</span>
        </div>

        <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-slate-500">Department</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{currentUser.department || 'FSIT'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Account Status</dt>
            <dd className={`mt-0.5 ${statusTextClass(currentUser.status)}`}>{currentUser.status}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Official Gmail Alias ({gmailStatus.officialSenderEmail})</dt>
            <dd className="mt-0.5 text-xs font-medium text-slate-800">
              {gmailStatus.isOfficialAliasAuthorized ? 'Verified & Ready' : 'Not Verified (Draft Mode Active)'}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Last Verified Login</dt>
            <dd className="mt-0.5 font-mono text-xs text-slate-700">
              {formatDateTime(currentUser.lastLoginAt)}
            </dd>
          </div>
        </dl>

        <div className="border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-medium text-red-700 hover:bg-red-100"
          >
            <LogOut className="h-4 w-4" />
            Sign Out of Google Workspace Session
          </button>
        </div>
      </div>
    </div>
  );
};
