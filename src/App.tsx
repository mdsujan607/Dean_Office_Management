import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Building2,
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  FileText,
  FolderKanban,
  HardDrive,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import type {
  BackupEntry,
  CategoryRecord,
  DocumentMetadata,
  MeetingRecord,
  MeetingType,
  MemorandumRecord,
  PageId,
  StaffRecord,
  SystemConfig,
  UserRecord,
  WorkspaceBootstrapData,
} from './types';
import {
  clearAccessToken,
  formatAuthError,
  googleSignIn,
  initAuth,
  localInstitutionalSignIn,
  logoutGoogle,
} from './services/auth';
import {
  ApiError,
  addUser,
  archiveMeeting,
  archiveMemorandum,
  archiveStaffRecord,
  createAcademicYear,
  createCategory,
  createMeeting,
  createMemorandum,
  createSemester,
  createStaffRecord,
  downloadAppsScriptBundleZip,
  downloadDocumentsAsZip,
  downloadFullRepositoryZip,
  downloadOriginalDocument,
  fetchBootstrap,
  removeAttachment,
  replaceDocumentFile,
  restoreBackupSnapshot,
  restoreMeeting,
  restoreMemorandum,
  restoreStaffRecord,
  runBackupNow,
  runDocumentOcr,
  shareOfficialEmail,
  syncDriveAndSheets,
  updateCategory,
  updateMeeting,
  updateMemorandum,
  updateStaffRecord,
  updateSystemConfig,
  updateUser,
  uploadDocumentsWithProgress,
} from './services/api';
import { LoginPage } from './components/LoginPage';
import {
  ConfirmationModal,
  ToastStack,
  type ConfirmDialogState,
  type ToastItem,
} from './components/CommonUI';
import { EmailShareModal } from './components/EmailShareModal';
import { DashboardView } from './components/DashboardView';
import { DailySchedulesView } from './components/DailySchedulesView';
import {
  MeetingDetailView,
  MeetingFormView,
  MeetingsListView,
} from './components/MeetingsModule';
import {
  MemorandumDashboardView,
  MemorandumDetailView,
  MemorandumFormView,
} from './components/MemorandumModule';
import { StaffModuleView } from './components/StaffModule';
import { GlobalSearchView } from './components/GlobalSearchView';
import { ReportsView } from './components/ReportsView';
import {
  ActivityLogsView,
  BackupRecoveryView,
  MenuManagementView,
  SystemConfigView,
  UserManagementView,
  UserProfileView,
} from './components/AdminModules';

export default function App() {
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showOAuthHelp, setShowOAuthHelp] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [data, setData] = useState<WorkspaceBootstrapData | null>(null);

  // Navigation & Route Context
  const [page, setPage] = useState<PageId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [meetingsExpanded, setMeetingsExpanded] = useState(true);
  const [staffExpanded, setStaffExpanded] = useState(false);
  const [adminExpanded, setAdminExpanded] = useState(false);

  const [selectedMeetingId, setSelectedMeetingId] = useState<string | null>(null);
  const [editingMeeting, setEditingMeeting] = useState<MeetingRecord | null>(null);
  const [presetMeetingType, setPresetMeetingType] = useState<MeetingType | undefined>(undefined);

  const [selectedMemoId, setSelectedMemoId] = useState<string | null>(null);
  const [editingMemo, setEditingMemo] = useState<MemorandumRecord | null>(null);

  const [staffInitialCat, setStaffInitialCat] = useState<string | undefined>(undefined);
  const [staffOpenForm, setStaffOpenForm] = useState(false);
  const [scheduleOpenForm, setScheduleOpenForm] = useState(false);
  const [scheduleFocusWa, setScheduleFocusWa] = useState(false);
  const [customModuleTitle, setCustomModuleTitle] = useState<string>('Custom Section');

  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [busyDocId, setBusyDocId] = useState<string | null>(null);

  // Global Confirmation Modal, Email Share Modal & Toasts
  const [confirmState, setConfirmState] = useState<ConfirmDialogState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [shareModal, setShareModal] = useState<{
    open: boolean;
    docs: DocumentMetadata[];
    subject: string;
  }>({ open: false, docs: [], subject: '' });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((type: ToastItem['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const handleApiError = useCallback(
    (err: unknown, fallback = 'Operation failed.') => {
      if (err instanceof ApiError && err.status === 401) {
        clearAccessToken();
        setNeedsAuth(true);
        setData(null);
        setAuthError(err.message);
        return;
      }
      pushToast('error', err instanceof Error ? err.message : fallback);
    },
    [pushToast]
  );

  const loadWorkspace = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoadingData(true);
      try {
        const payload = await fetchBootstrap();
        setData(payload);
        setNeedsAuth(false);
        setAuthError(null);
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          clearAccessToken();
          setNeedsAuth(true);
          setData(null);
          setAuthError(err.message);
        } else {
          handleApiError(err, 'Could not load FSIT Dean Office workspace.');
        }
      } finally {
        setLoadingData(false);
        setRefreshing(false);
      }
    },
    [handleApiError]
  );

  useEffect(() => {
    const unsub = initAuth(
      () => {
        setNeedsAuth(false);
        loadWorkspace(false);
      },
      () => {
        setNeedsAuth(true);
        setData(null);
      }
    );
    return () => unsub();
  }, [loadWorkspace]);

  const handleSignIn = async () => {
    setIsLoggingIn(true);
    setAuthError(null);
    setShowOAuthHelp(false);
    try {
      await googleSignIn();
      await loadWorkspace(false);
    } catch (err: unknown) {
      const formatted = formatAuthError(err);
      setAuthError(formatted.message);
      setShowOAuthHelp(formatted.showOAuthTestUserHelp);
      setNeedsAuth(true);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLocalSignIn = async (email: string, fullName?: string) => {
    setIsLoggingIn(true);
    setAuthError(null);
    setShowOAuthHelp(false);
    try {
      await localInstitutionalSignIn(email, fullName);
      await loadWorkspace(false);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Institutional sign-in failed.');
      setNeedsAuth(true);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logoutGoogle();
    setData(null);
    setNeedsAuth(true);
    setPage('dashboard');
  };

  const openConfirm = (cfg: Omit<ConfirmDialogState, 'open'>) => {
    setConfirmState({ ...cfg, open: true });
  };

  const runConfirmedAction = async () => {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } catch (err) {
      handleApiError(err);
    } finally {
      setConfirmBusy(false);
    }
  };

  const navigate = (nextPage: PageId, ctx?: Record<string, string>) => {
    setMobileMenuOpen(false);
    setStaffOpenForm(false);
    setScheduleOpenForm(false);
    setScheduleFocusWa(false);

    if (nextPage === 'daily-schedules') {
      setScheduleOpenForm(ctx?.openForm === 'true');
      setScheduleFocusWa(ctx?.focusWhatsApp === 'true');
    }
    if (nextPage === 'meeting-form') {
      setEditingMeeting(null);
      setPresetMeetingType(ctx?.presetType as MeetingType | undefined);
    }
    if (nextPage === 'meeting-detail' && ctx?.id) {
      setSelectedMeetingId(ctx.id);
    }
    if (nextPage === 'memorandum-form') {
      setEditingMemo(null);
    }
    if (nextPage === 'memorandum-detail' && ctx?.id) {
      setSelectedMemoId(ctx.id);
    }
    if (nextPage === 'staff') {
      setStaffInitialCat(ctx?.category);
      setStaffOpenForm(ctx?.openForm === 'true');
    }
    if (nextPage === 'custom-module' && ctx?.title) {
      setCustomModuleTitle(ctx.title);
    }
    setPage(nextPage);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Document Handlers
  const handleDownloadDoc = async (doc: DocumentMetadata) => {
    setBusyDocId(doc.documentId);
    try {
      await downloadOriginalDocument(doc.documentId, doc.originalFileName);
      pushToast('success', `Downloaded original file "${doc.originalFileName}".`);
    } catch (err) {
      handleApiError(err, 'Download failed.');
    } finally {
      setBusyDocId(null);
    }
  };

  const handleReplaceDoc = (doc: DocumentMetadata, file: File) => {
    openConfirm({
      title: 'Replace Document in Google Drive?',
      description: `This will replace the contents of "${doc.originalFileName}" with "${file.name}" while keeping the same Google Drive File ID and link.`,
      items: [`Existing: ${doc.originalFileName}`, `Replacement: ${file.name}`],
      confirmLabel: 'Replace File',
      tone: 'primary',
      onConfirm: async () => {
        setBusyDocId(doc.documentId);
        try {
          await replaceDocumentFile(doc.documentId, file);
          pushToast('success', `Replaced "${doc.originalFileName}" with "${file.name}".`);
          await loadWorkspace(true);
        } finally {
          setBusyDocId(null);
        }
      },
    });
  };

  const handleRemoveDoc = (doc: DocumentMetadata) => {
    openConfirm({
      title: 'Remove & Archive Attachment?',
      description: `"${doc.originalFileName}" will be moved to 99_Archive in Google Drive and detached from active listings. Administrators can recover it anytime.`,
      items: [doc.originalFileName],
      confirmLabel: 'Remove Attachment',
      tone: 'danger',
      onConfirm: async () => {
        setBusyDocId(doc.documentId);
        try {
          await removeAttachment(doc.documentId);
          pushToast('success', `Archived attachment "${doc.originalFileName}".`);
          await loadWorkspace(true);
        } finally {
          setBusyDocId(null);
        }
      },
    });
  };

  const handleRunOcr = async (doc: DocumentMetadata) => {
    setBusyDocId(doc.documentId);
    try {
      await runDocumentOcr(doc.documentId);
      pushToast('success', `OCR indexing completed for "${doc.originalFileName}".`);
      await loadWorkspace(true);
    } catch (err) {
      handleApiError(err, 'OCR indexing failed.');
    } finally {
      setBusyDocId(null);
    }
  };

  const uploadBatchForRecord = async (
    params: {
      recordId: string;
      module: string;
      subcategory: string;
      academicYear: string;
      semester: string;
      keywords: string;
      folderId: string;
    },
    files: File[],
    runOcr: boolean,
    manualNotes: string,
    onProgress?: (p: number) => void
  ) => {
    if (files.length === 0) return;
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    fd.append('recordId', params.recordId);
    fd.append('module', params.module);
    fd.append('subcategory', params.subcategory);
    fd.append('academicYear', params.academicYear);
    fd.append('semester', params.semester);
    fd.append('keywords', params.keywords);
    fd.append('folderId', params.folderId);
    fd.append('runOcr', String(runOcr));
    fd.append('manualTextNotes', manualNotes);
    await uploadDocumentsWithProgress(fd, onProgress);
  };

  // Dynamic Navigation Helpers
  const staffSubcategories = useMemo(() => {
    if (!data) return ['Faculty', 'Administration', 'Supporting Staff'];
    const rows = data.categories
      .filter((c) => c.parentModule === 'Staff & Coordination' && c.isEnabled && c.status === 'Active')
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((c) => c.label);
    return rows.length > 0 ? rows : ['Faculty', 'Administration', 'Supporting Staff'];
  }, [data]);

  const customMainMenus = useMemo(() => {
    if (!data) return [];
    return data.categories
      .filter(
        (c) =>
          c.parentModule === 'Root' &&
          !c.isSystemProtected &&
          c.label !== 'Staff & Coordination' &&
          c.isEnabled &&
          c.status === 'Active'
      )
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [data]);

  const breadcrumbTrail = useMemo(() => {
    const map: Record<PageId, string[]> = {
      dashboard: ['Dashboard'],
      'daily-schedules': ['Daily Schedules of FSIT'],
      meetings: ['Meeting Management'],
      'meetings-faculty': ['Meeting Management', 'Faculty Meeting'],
      'meetings-ec': ['Meeting Management', 'EC Meeting'],
      'meetings-ac': ['Meeting Management', 'AC Meeting'],
      'meeting-form': ['Meeting Management', editingMeeting ? 'Edit Meeting' : 'New Meeting'],
      'meeting-detail': ['Meeting Management', 'Meeting Details'],
      memorandums: ['Memorandum'],
      'memorandum-form': ['Memorandum', editingMemo ? 'Edit Memorandum' : 'New Memorandum'],
      'memorandum-detail': ['Memorandum', 'Memorandum Details'],
      staff: ['Staff & Coordination', ...(staffInitialCat ? [staffInitialCat] : [])],
      'custom-module': [customModuleTitle],
      search: ['Global Search'],
      reports: ['Reports & Analytics'],
      'admin-menus': ['Administration', 'Menu Management'],
      'admin-users': ['Administration', 'User Management'],
      'admin-backup': ['Backup & Recovery'],
      'admin-logs': ['Administration', 'Activity Logs'],
      'admin-config': ['Administration', 'System Configuration'],
      profile: ['User Profile'],
    };
    return map[page] || ['Dashboard'];
  }, [page, editingMeeting, editingMemo, staffInitialCat, customModuleTitle]);

  if (needsAuth) {
    return (
      <LoginPage
        isLoggingIn={isLoggingIn}
        errorMessage={authError}
        showOAuthHelp={showOAuthHelp}
        onSignIn={handleSignIn}
        onLocalSignIn={handleLocalSignIn}
      />
    );
  }

  if (loadingData || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#0F2544] text-white">
            <Building2 className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-slate-900">
            Initializing FSIT Dean Office Workspace
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
            Verifying Google Workspace permissions, checking Drive folder hierarchy, and loading the 10-sheet Master Database...
          </p>
          <div className="mt-5 space-y-2.5">
            <div className="h-2.5 w-full animate-pulse rounded bg-slate-200" />
            <div className="h-2.5 w-3/4 mx-auto animate-pulse rounded bg-slate-200" />
          </div>
        </div>
      </div>
    );
  }

  const isAdmin = data.currentUser.role === 'Administrator';
  const selectedMeeting = data.meetings.find((m) => m.recordId === selectedMeetingId) || null;
  const selectedMemo = data.memorandums.find((m) => m.recordId === selectedMemoId) || null;

  const navItemClass = (active: boolean) =>
    `flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
      active
        ? 'bg-blue-700 text-white'
        : 'text-slate-200 hover:bg-white/10 hover:text-white'
    }`;

  const subNavItemClass = (active: boolean) =>
    `flex w-full items-center gap-2 rounded-md py-1.5 pr-3 pl-9 text-xs transition-colors whitespace-nowrap ${
      active
        ? 'bg-white/15 font-medium text-white'
        : 'text-slate-300 hover:bg-white/10 hover:text-white'
    }`;

  const SidebarContent = (
    <div className="flex h-full flex-col bg-[#0F2544] text-white">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
        <button
          type="button"
          onClick={() => navigate('dashboard')}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
            <Building2 className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold tracking-tight text-white">FSIT Dean Office</p>
            <p className="truncate text-[11px] text-slate-300">Daffodil Int. University</p>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-md p-1 text-slate-300 hover:bg-white/10 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {/* 1. Dashboard */}
        <button
          type="button"
          onClick={() => navigate('dashboard')}
          className={navItemClass(page === 'dashboard')}
        >
          <LayoutDashboard className="h-4 w-4 shrink-0" />
          Dashboard
        </button>

        {/* 1b. Daily Schedules of FSIT */}
        <button
          type="button"
          onClick={() => navigate('daily-schedules')}
          className={navItemClass(page === 'daily-schedules')}
        >
          <CalendarClock className="h-4 w-4 shrink-0" />
          Daily Schedules of FSIT
        </button>

        {/* 2. Meeting Management */}
        <div>
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => navigate('meetings')}
              className={`${navItemClass(page === 'meetings')} flex-1`}
            >
              <CalendarDays className="h-4 w-4 shrink-0" />
              Meeting Management
            </button>
            <button
              type="button"
              onClick={() => setMeetingsExpanded((v) => !v)}
              className="rounded p-1.5 text-slate-300 hover:bg-white/10"
              aria-label="Toggle meeting submenus"
            >
              {meetingsExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          </div>
          {meetingsExpanded && (
            <div className="mt-0.5 space-y-0.5">
              <button
                type="button"
                onClick={() => navigate('meetings-faculty')}
                className={subNavItemClass(page === 'meetings-faculty')}
              >
                Faculty Meeting
              </button>
              <button
                type="button"
                onClick={() => navigate('meetings-ec')}
                className={subNavItemClass(page === 'meetings-ec')}
              >
                EC Meeting
              </button>
              <button
                type="button"
                onClick={() => navigate('meetings-ac')}
                className={subNavItemClass(page === 'meetings-ac')}
              >
                AC Meeting
              </button>
            </div>
          )}
        </div>

        {/* 3. Memorandum */}
        <button
          type="button"
          onClick={() => navigate('memorandums')}
          className={navItemClass(
            page === 'memorandums' || page === 'memorandum-form' || page === 'memorandum-detail'
          )}
        >
          <FileText className="h-4 w-4 shrink-0" />
          Memorandum
        </button>

        {/* 4. Staff & Coordination */}
        <div>
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => navigate('staff')}
              className={`${navItemClass(page === 'staff' && !staffInitialCat)} flex-1`}
            >
              <Users className="h-4 w-4 shrink-0" />
              Staff & Coordination
            </button>
            <button
              type="button"
              onClick={() => setStaffExpanded((v) => !v)}
              className="rounded p-1.5 text-slate-300 hover:bg-white/10"
              aria-label="Toggle staff submenus"
            >
              {staffExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          </div>
          {staffExpanded && (
            <div className="mt-0.5 space-y-0.5">
              {staffSubcategories.map((sub) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => navigate('staff', { category: sub })}
                  className={subNavItemClass(page === 'staff' && staffInitialCat === sub)}
                >
                  {sub}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Dynamic Admin-Created Custom Main Menus */}
        {customMainMenus.map((menu) => (
          <button
            key={menu.categoryId}
            type="button"
            onClick={() => navigate('custom-module', { title: menu.label })}
            className={navItemClass(page === 'custom-module' && customModuleTitle === menu.label)}
          >
            <FolderKanban className="h-4 w-4 shrink-0" />
            <span className="truncate">{menu.label}</span>
          </button>
        ))}

        {/* 5. Global Search */}
        <button
          type="button"
          onClick={() => navigate('search')}
          className={navItemClass(page === 'search')}
        >
          <Search className="h-4 w-4 shrink-0" />
          Global Search
        </button>

        {/* 6. Reports & Analytics */}
        <button
          type="button"
          onClick={() => navigate('reports')}
          className={navItemClass(page === 'reports')}
        >
          <BarChart3 className="h-4 w-4 shrink-0" />
          Reports & Analytics
        </button>

        {/* 7 & 8. Administration Panel & Backup & Recovery */}
        {isAdmin && (
          <>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setAdminExpanded((v) => !v)}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/10 hover:text-white"
              >
                <span className="flex items-center gap-2.5">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  Administration Panel
                </span>
                {adminExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
              {adminExpanded && (
                <div className="mt-0.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => navigate('admin-menus')}
                    className={subNavItemClass(page === 'admin-menus')}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                    Menu Management
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('admin-users')}
                    className={subNavItemClass(page === 'admin-users')}
                  >
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    User Management
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('admin-logs')}
                    className={subNavItemClass(page === 'admin-logs')}
                  >
                    <Activity className="h-3.5 w-3.5 shrink-0" />
                    Activity Logs
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('admin-config')}
                    className={subNavItemClass(page === 'admin-config')}
                  >
                    <Settings className="h-3.5 w-3.5 shrink-0" />
                    System Configuration
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => navigate('admin-backup')}
              className={navItemClass(page === 'admin-backup')}
            >
              <HardDrive className="h-4 w-4 shrink-0" />
              Backup & Recovery
            </button>
          </>
        )}
      </nav>

      {/* 9 & 10. User Profile & Logout */}
      <div className="space-y-1 border-t border-white/10 p-3">
        <button
          type="button"
          onClick={() => navigate('profile')}
          className={navItemClass(page === 'profile')}
        >
          <UserCircle className="h-4 w-4 shrink-0" />
          <span className="truncate">{data.currentUser.fullName}</span>
        </button>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-red-500/20 hover:text-red-100"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          Logout
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] lg:flex">
      {/* Desktop Fixed Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 lg:block lg:sticky lg:top-0 lg:h-screen">
        {SidebarContent}
      </aside>

      {/* Mobile Slide-Over Sidebar */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-40 flex lg:hidden">
          <div className="w-64 max-w-[82vw] shrink-0 shadow-xl">{SidebarContent}</div>
          <div
            className="flex-1 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Contextual Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-4 w-4" />
            </button>

            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-xs text-slate-500">
              <span className="hidden font-semibold text-slate-900 sm:inline whitespace-nowrap">
                Dean Office – FSIT
              </span>
              {breadcrumbTrail.map((crumb, i) => (
                <React.Fragment key={i}>
                  <span className="hidden text-slate-300 sm:inline">/</span>
                  <span
                    className={`truncate ${
                      i === breadcrumbTrail.length - 1 ? 'font-medium text-slate-900' : 'text-slate-500'
                    }`}
                  >
                    {crumb}
                  </span>
                </React.Fragment>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => loadWorkspace(true)}
              title="Refresh synchronized Google Sheets data"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-blue-700' : ''}`} />
              <span className="hidden sm:inline">{refreshing ? 'Syncing...' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('profile')}
              className="hidden items-center gap-2 text-right text-xs sm:flex"
            >
              <div>
                <p className="font-medium text-slate-900 leading-tight">{data.currentUser.fullName}</p>
                <p className="text-[11px] text-slate-500 leading-tight">{data.currentUser.role}</p>
              </div>
            </button>
          </div>
        </header>

        {/* Active Page Viewport */}
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {page === 'dashboard' && (
            <DashboardView
              data={data}
              onNavigate={navigate}
              onQuickSearch={(q) => {
                setGlobalSearchQuery(q);
                navigate('search');
              }}
              onDownloadDoc={handleDownloadDoc}
              onShareDocs={(docs, subject) => setShareModal({ open: true, docs, subject })}
            />
          )}

          {page === 'daily-schedules' && (
            <DailySchedulesView
              key={`schedules-${scheduleOpenForm}-${scheduleFocusWa}`}
              data={data}
              initialOpenForm={scheduleOpenForm}
              initialFocusWhatsApp={scheduleFocusWa}
              onRequestConfirm={openConfirm}
              onToast={pushToast}
              onRefreshWorkspace={() => loadWorkspace(true)}
            />
          )}

          {(page === 'meetings' ||
            page === 'meetings-faculty' ||
            page === 'meetings-ec' ||
            page === 'meetings-ac') && (
            <MeetingsListView
              data={data}
              lockedType={
                page === 'meetings-faculty'
                  ? 'Faculty Meeting'
                  : page === 'meetings-ec'
                  ? 'EC Meeting'
                  : page === 'meetings-ac'
                  ? 'AC Meeting'
                  : undefined
              }
              onNavigate={navigate}
              onEditMeeting={(m) => {
                setEditingMeeting(m);
                setPage('meeting-form');
              }}
              onArchiveMeeting={(m) =>
                openConfirm({
                  title: 'Archive Meeting Record?',
                  description: `"${m.title}" and its attached documents will move to 99_Archive in Google Drive. Administrators can recover archived meetings anytime.`,
                  items: [`${m.meetingType} — ${m.referenceNumber}`],
                  confirmLabel: 'Archive Meeting',
                  tone: 'danger',
                  onConfirm: async () => {
                    await archiveMeeting(m.recordId);
                    pushToast('success', `Archived "${m.title}".`);
                    await loadWorkspace(true);
                  },
                })
              }
            />
          )}

          {page === 'meeting-form' && (
            <MeetingFormView
              data={data}
              editingMeeting={editingMeeting}
              presetType={presetMeetingType}
              onCancel={() => navigate('meetings')}
              onSave={async (payload, files, runOcr, manualNotes, onProgress) => {
                try {
                  let saved: MeetingRecord;
                  if (editingMeeting) {
                    saved = await updateMeeting(editingMeeting.recordId, payload);
                  } else {
                    saved = await createMeeting(payload);
                  }
                  if (files.length > 0) {
                    await uploadBatchForRecord(
                      {
                        recordId: saved.recordId,
                        module: 'Meeting Management',
                        subcategory: saved.meetingType,
                        academicYear: saved.academicYear,
                        semester: saved.semester,
                        keywords: saved.keywords,
                        folderId: saved.folderId,
                      },
                      files,
                      runOcr,
                      manualNotes,
                      onProgress
                    );
                  }
                  pushToast(
                    'success',
                    editingMeeting
                      ? `Updated "${saved.title}".`
                      : `Saved "${saved.title}" to Google Drive & Master Database.`
                  );
                  await loadWorkspace(true);
                  setSelectedMeetingId(saved.recordId);
                  setEditingMeeting(null);
                  setPage('meeting-detail');
                } catch (err) {
                  handleApiError(err, 'Failed to save meeting record.');
                }
              }}
            />
          )}

          {page === 'meeting-detail' && selectedMeeting && (
            <MeetingDetailView
              meeting={selectedMeeting}
              documents={data.documents.filter(
                (d) => d.recordId === selectedMeeting.recordId && d.documentStatus === 'Active'
              )}
              role={data.currentUser.role}
              onBack={() => navigate('meetings')}
              onEdit={() => {
                setEditingMeeting(selectedMeeting);
                setPage('meeting-form');
              }}
              onArchive={() =>
                openConfirm({
                  title: 'Archive Meeting Record?',
                  description: `Move "${selectedMeeting.title}" and its attachments to 99_Archive?`,
                  confirmLabel: 'Archive Meeting',
                  tone: 'danger',
                  onConfirm: async () => {
                    await archiveMeeting(selectedMeeting.recordId);
                    pushToast('success', 'Meeting archived safely.');
                    await loadWorkspace(true);
                    navigate('meetings');
                  },
                })
              }
              onShare={(docs, subject) => setShareModal({ open: true, docs, subject })}
              onDownloadDoc={handleDownloadDoc}
              onReplaceDoc={handleReplaceDoc}
              onRemoveDoc={handleRemoveDoc}
              onRunOcr={handleRunOcr}
              busyDocId={busyDocId}
              onAddMoreFiles={async (files, runOcr, notes) => {
                await uploadBatchForRecord(
                  {
                    recordId: selectedMeeting.recordId,
                    module: 'Meeting Management',
                    subcategory: selectedMeeting.meetingType,
                    academicYear: selectedMeeting.academicYear,
                    semester: selectedMeeting.semester,
                    keywords: selectedMeeting.keywords,
                    folderId: selectedMeeting.folderId,
                  },
                  files,
                  runOcr,
                  notes
                );
                pushToast('success', `Uploaded ${files.length} document(s).`);
                await loadWorkspace(true);
              }}
            />
          )}

          {page === 'memorandums' && (
            <MemorandumDashboardView
              data={data}
              onNavigate={navigate}
              onEditMemo={(m) => {
                setEditingMemo(m);
                setPage('memorandum-form');
              }}
              onArchiveMemo={(m) =>
                openConfirm({
                  title: 'Archive Memorandum?',
                  description: `"${m.memoNumber} — ${m.title}" and its attachments will move to 99_Archive and remain recoverable.`,
                  confirmLabel: 'Archive Memorandum',
                  tone: 'danger',
                  onConfirm: async () => {
                    await archiveMemorandum(m.recordId);
                    pushToast('success', `Archived memorandum ${m.memoNumber}.`);
                    await loadWorkspace(true);
                  },
                })
              }
            />
          )}

          {page === 'memorandum-form' && (
            <MemorandumFormView
              data={data}
              editingMemo={editingMemo}
              onCancel={() => navigate('memorandums')}
              onSave={async (payload, files, runOcr, manualNotes, onProgress) => {
                try {
                  const saved = editingMemo
                    ? await updateMemorandum(editingMemo.recordId, payload)
                    : await createMemorandum(payload);
                  if (files.length > 0) {
                    await uploadBatchForRecord(
                      {
                        recordId: saved.recordId,
                        module: 'Memorandum',
                        subcategory: saved.memoCategory,
                        academicYear: saved.academicYear,
                        semester: saved.semester,
                        keywords: saved.keywords,
                        folderId: saved.folderId,
                      },
                      files,
                      runOcr,
                      manualNotes,
                      onProgress
                    );
                  }
                  pushToast('success', `Saved memorandum ${saved.memoNumber}.`);
                  await loadWorkspace(true);
                  setSelectedMemoId(saved.recordId);
                  setEditingMemo(null);
                  setPage('memorandum-detail');
                } catch (err) {
                  handleApiError(err, 'Failed to save memorandum.');
                }
              }}
            />
          )}

          {page === 'memorandum-detail' && selectedMemo && (
            <MemorandumDetailView
              memo={selectedMemo}
              documents={data.documents.filter(
                (d) => d.recordId === selectedMemo.recordId && d.documentStatus === 'Active'
              )}
              role={data.currentUser.role}
              onBack={() => navigate('memorandums')}
              onEdit={() => {
                setEditingMemo(selectedMemo);
                setPage('memorandum-form');
              }}
              onArchive={() =>
                openConfirm({
                  title: 'Archive Memorandum?',
                  description: `Move "${selectedMemo.memoNumber}" and its attachments to 99_Archive?`,
                  confirmLabel: 'Archive Memorandum',
                  tone: 'danger',
                  onConfirm: async () => {
                    await archiveMemorandum(selectedMemo.recordId);
                    pushToast('success', 'Memorandum archived.');
                    await loadWorkspace(true);
                    navigate('memorandums');
                  },
                })
              }
              onShare={(docs, subject) => setShareModal({ open: true, docs, subject })}
              onDownloadDoc={handleDownloadDoc}
              onReplaceDoc={handleReplaceDoc}
              onRemoveDoc={handleRemoveDoc}
              onRunOcr={handleRunOcr}
              busyDocId={busyDocId}
              onAddMoreFiles={async (files, runOcr, notes) => {
                await uploadBatchForRecord(
                  {
                    recordId: selectedMemo.recordId,
                    module: 'Memorandum',
                    subcategory: selectedMemo.memoCategory,
                    academicYear: selectedMemo.academicYear,
                    semester: selectedMemo.semester,
                    keywords: selectedMemo.keywords,
                    folderId: selectedMemo.folderId,
                  },
                  files,
                  runOcr,
                  notes
                );
                pushToast('success', `Uploaded ${files.length} document(s).`);
                await loadWorkspace(true);
              }}
            />
          )}

          {(page === 'staff' || page === 'custom-module') && (
            <StaffModuleView
              key={`${page}-${customModuleTitle}-${staffInitialCat || 'all'}`}
              data={data}
              moduleTitle={page === 'custom-module' ? customModuleTitle : 'Staff & Coordination'}
              initialCategory={page === 'staff' ? staffInitialCat : undefined}
              initialOpenForm={staffOpenForm}
              onCreateOrUpdate={async (editingId, payload, files, runOcr, manualNotes, onProgress) => {
                try {
                  const saved: StaffRecord = editingId
                    ? await updateStaffRecord(editingId, payload)
                    : await createStaffRecord(payload);
                  if (files.length > 0) {
                    await uploadBatchForRecord(
                      {
                        recordId: saved.recordId,
                        module: payload.parentModule || 'Staff & Coordination',
                        subcategory: saved.category,
                        academicYear: saved.academicYear,
                        semester: saved.semester,
                        keywords: saved.keywords,
                        folderId: saved.folderId,
                      },
                      files,
                      runOcr,
                      manualNotes,
                      onProgress
                    );
                  }
                  pushToast('success', `Saved "${saved.title}".`);
                  await loadWorkspace(true);
                } catch (err) {
                  handleApiError(err, 'Failed to save staff record.');
                }
              }}
              onArchive={(rec) =>
                openConfirm({
                  title: 'Archive Record?',
                  description: `Move "${rec.title}" and attached files to 99_Archive?`,
                  confirmLabel: 'Archive Record',
                  tone: 'danger',
                  onConfirm: async () => {
                    await archiveStaffRecord(rec.recordId);
                    pushToast('success', `Archived "${rec.title}".`);
                    await loadWorkspace(true);
                  },
                })
              }
              onDownloadDoc={handleDownloadDoc}
              onShareDocs={(docs, subject) => setShareModal({ open: true, docs, subject })}
              onReplaceDoc={handleReplaceDoc}
              onRemoveDoc={handleRemoveDoc}
              onRunOcr={handleRunOcr}
              busyDocId={busyDocId}
            />
          )}

          {page === 'search' && (
            <GlobalSearchView
              data={data}
              initialQuery={globalSearchQuery}
              onNavigate={navigate}
              onDownloadDoc={handleDownloadDoc}
              onDownloadZip={async (ids) => {
                try {
                  await downloadDocumentsAsZip(ids);
                  pushToast('success', `Downloaded ${ids.length} original document(s) as ZIP.`);
                } catch (err) {
                  handleApiError(err, 'ZIP download failed.');
                }
              }}
              onShareDocs={(docs, subject) => setShareModal({ open: true, docs, subject })}
              onRunOcr={handleRunOcr}
              busyDocId={busyDocId}
            />
          )}

          {page === 'reports' && <ReportsView data={data} />}

          {page === 'admin-menus' && isAdmin && (
            <MenuManagementView
              data={data}
              onAddCategory={async (parentModule, label) => {
                try {
                  await createCategory(parentModule, label);
                  pushToast('success', `Created "${label}" and synchronized Google Drive folder.`);
                  await loadWorkspace(true);
                } catch (err) {
                  handleApiError(err);
                }
              }}
              onUpdateCategory={async (id, patch) => {
                const target = data.categories.find((c) => c.categoryId === id);
                if (patch.status === 'Archived' || patch.isEnabled === false) {
                  openConfirm({
                    title: patch.status === 'Archived' ? 'Archive Custom Menu?' : 'Disable Menu Item?',
                    description: `Updating "${target?.label}" will hide it from navigation while keeping all existing Google Drive documents intact.`,
                    confirmLabel: 'Confirm Change',
                    tone: 'danger',
                    onConfirm: async () => {
                      await updateCategory(id, patch);
                      pushToast('success', 'Navigation updated.');
                      await loadWorkspace(true);
                    },
                  });
                  return;
                }
                try {
                  await updateCategory(id, patch);
                  pushToast('success', 'Menu updated without breaking existing Drive links.');
                  await loadWorkspace(true);
                } catch (err) {
                  handleApiError(err);
                }
              }}
              onAddSemester={async (name) => {
                try {
                  await createSemester(name);
                  pushToast('success', `Added semester "${name}" and created Drive subfolders.`);
                  await loadWorkspace(true);
                } catch (err) {
                  handleApiError(err);
                }
              }}
              onAddAcademicYear={async (label, isCurrent) => {
                try {
                  await createAcademicYear(label, isCurrent);
                  pushToast('success', `Added Academic Year ${label}.`);
                  await loadWorkspace(true);
                } catch (err) {
                  handleApiError(err);
                }
              }}
            />
          )}

          {page === 'admin-users' && isAdmin && (
            <UserManagementView
              data={data}
              onAddUser={async (payload) => {
                try {
                  await addUser(payload);
                  pushToast('success', `Added user ${payload.email}.`);
                  await loadWorkspace(true);
                } catch (err) {
                  handleApiError(err);
                }
              }}
              onUpdateUser={async (user: UserRecord, patch: Partial<UserRecord>) => {
                openConfirm({
                  title: 'Update User Access Permissions?',
                  description: `Apply changes to ${user.email}${patch.role ? ` (Role → ${patch.role})` : ''}${patch.status ? ` (Status → ${patch.status})` : ''}?`,
                  confirmLabel: 'Apply Permission Change',
                  tone: patch.status === 'Disabled' ? 'danger' : 'primary',
                  onConfirm: async () => {
                    await updateUser(user.userId, patch);
                    pushToast('success', `Updated permissions for ${user.email}.`);
                    await loadWorkspace(true);
                  },
                });
              }}
            />
          )}

          {page === 'admin-backup' && isAdmin && (
            <BackupRecoveryView
              data={data}
              onRunBackup={async () => {
                try {
                  const entry = await runBackupNow();
                  pushToast('success', `Backup "${entry.name}" created in 00_System/Backup/.`);
                  await loadWorkspace(true);
                } catch (err) {
                  handleApiError(err);
                }
              }}
              onRestoreBackup={(entry: BackupEntry) =>
                openConfirm({
                  title: 'Restore Database Metadata from Backup?',
                  description: `This will restore Meetings, Memorandums, Staff Records, Categories, Semesters, Academic Years, and Document Metadata from "${entry.name}". Original Drive files remain untouched.`,
                  items: [entry.name],
                  confirmLabel: 'Restore Snapshot',
                  tone: 'danger',
                  onConfirm: async () => {
                    if (!entry.snapshotFileId) return;
                    await restoreBackupSnapshot(entry.snapshotFileId);
                    pushToast('success', `Restored database metadata from ${entry.name}.`);
                    await loadWorkspace(true);
                  },
                })
              }
              onSyncDrive={async () => {
                try {
                  const res = await syncDriveAndSheets();
                  pushToast(
                    'success',
                    `Verified ${res.verifiedFolders} folders and indexed ${res.discoveredCount} new file(s).`
                  );
                  await loadWorkspace(true);
                } catch (err) {
                  handleApiError(err);
                }
              }}
              onExportRepositoryZip={async () => {
                try {
                  await downloadFullRepositoryZip();
                  pushToast('success', 'Downloaded full Drive-ready folder & CSV repository ZIP.');
                } catch (err) {
                  handleApiError(err, 'Repository ZIP export failed.');
                }
              }}
              onRestoreRecord={(type, id, title) =>
                openConfirm({
                  title: 'Restore Archived Record?',
                  description: `Move "${title}" and its attached files back from 99_Archive to their original active folder?`,
                  confirmLabel: 'Restore Record',
                  tone: 'primary',
                  onConfirm: async () => {
                    if (type === 'meeting') await restoreMeeting(id);
                    else if (type === 'memorandum') await restoreMemorandum(id);
                    else await restoreStaffRecord(id);
                    pushToast('success', `Restored "${title}" from archive.`);
                    await loadWorkspace(true);
                  },
                })
              }
            />
          )}

          {page === 'admin-logs' && isAdmin && <ActivityLogsView data={data} />}

          {page === 'admin-config' && isAdmin && (
            <SystemConfigView
              data={data}
              onSaveConfig={async (patch: Partial<SystemConfig>) => {
                openConfirm({
                  title: 'Save System Configuration?',
                  description:
                    'Update institutional domain, official sender email, active academic term, and admin allowlist in system configuration?',
                  confirmLabel: 'Save Settings',
                  tone: 'primary',
                  onConfirm: async () => {
                    await updateSystemConfig(patch);
                    pushToast('success', 'System configuration saved to 00_System/Configuration.');
                    await loadWorkspace(true);
                  },
                });
              }}
              onDownloadAppsScript={async () => {
                try {
                  await downloadAppsScriptBundleZip();
                  pushToast('success', 'Downloaded Apps Script project & documentation bundle (.zip).');
                } catch (err) {
                  handleApiError(err, 'Failed to download Apps Script bundle.');
                }
              }}
            />
          )}

          {page === 'profile' && <UserProfileView data={data} onLogout={handleLogout} />}
        </main>
      </div>

      {/* Mandatory Confirmation Dialog */}
      <ConfirmationModal
        state={confirmState}
        busy={confirmBusy}
        onClose={() => !confirmBusy && setConfirmState(null)}
      />

      {/* Official Gmail Sharing Modal */}
      <EmailShareModal
        open={shareModal.open}
        storageMode={data.storageMode}
        documents={shareModal.docs}
        defaultSubject={shareModal.subject}
        gmailStatus={data.gmailStatus}
        onClose={() => setShareModal({ open: false, docs: [], subject: '' })}
        onSubmitConfirmed={async (payload) => {
          const res = await shareOfficialEmail(payload);
          pushToast(
            'success',
            res.gmailComposeUrl
              ? 'Logged in Email Sharing Logs. Click "Open Pre-Filled Gmail Compose" to send.'
              : res.mode === 'draft'
              ? 'Official Gmail Draft created and logged in Email Sharing Logs.'
              : `Official email sent to ${payload.to} and logged.`
          );
          await loadWorkspace(true);
          return res;
        }}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
