import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import JSZip from 'jszip';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import 'dotenv/config';

import {
  DEFAULT_CONFIG,
  MAX_FILE_SIZE_BYTES,
  OCR_ELIGIBLE_MIME_TYPES,
  validateUploadedFile,
} from './server/config.ts';
import {
  appendSheetRow,
  createDatedBackup,
  dispatchOfficialGmail,
  downloadDriveFileRaw,
  downloadLocalFileRawForInline,
  ensureMasterDatabaseSpreadsheet,
  ensureWorkspaceFolderHierarchy,
  extractTextViaDriveOcr,
  findOrCreateFolder,
  generateFullLocalRepositoryZipBuffer,
  grantRestrictedDriveReadAccess,
  isLocalSessionToken,
  issueLocalSessionToken,
  listBackups,
  listDriveFolderChildren,
  loadOrSaveConfigFile,
  logActivity,
  moveDriveFile,
  overwriteSheetTable,
  persistConfigFile,
  readAllDatabaseSheets,
  renameDriveFolder,
  replaceDriveFileContent,
  searchDriveFullTextIds,
  updateSheetRowById,
  uploadBufferToDrive,
  verifyAccessToken,
  verifyGmailSendAsStatus,
  verifyInlinePreviewSignature,
} from './server/storage.ts';
import { generateAppsScriptZipBuffer } from './server/appsScriptBundle.ts';
import {
  addDaysToDateString,
  buildGoogleCalendarTemplateLink,
  buildWhatsAppLinksForRecipients,
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  formatScheduleWhatsAppMessage,
  getDhakaDateString,
  getDhakaTimeHHMM,
  isValidDateString,
  isValidTimeString,
  isWhatsAppCloudApiConfigured,
  listGoogleCalendarEvents,
  mergeCalendarAndPortalEvents,
  normalizeWhatsAppPhone,
  sendWhatsAppCloudMessage,
  updateGoogleCalendarEvent,
  validateCalendarId,
} from './server/calendarWhatsapp.ts';
import type {
  AcademicYearRecord,
  CategoryRecord,
  DocumentMetadata,
  MeetingRecord,
  MemorandumRecord,
  ScheduleEventRecord,
  SemesterRecord,
  StaffRecord,
  SystemConfig,
  UserRecord,
  UserRole,
  WhatsAppNotificationLog,
  WhatsAppRecipient,
} from './src/types.ts';

type StorageMode = 'google-workspace' | 'local-server';

interface AuthContext {
  token: string;
  storageMode: StorageMode;
  email: string;
  name: string;
  user: UserRecord;
  config: SystemConfig;
  spreadsheetId: string;
  folderMap: Record<string, string>;
}

declare global {
  namespace Express {
    interface Request {
      authCtx?: AuthContext;
    }
  }
}

const app = express();
app.use(express.json({ limit: '10mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES, files: 10 },
});

// In-memory cache of resolved system context isolated by storage mode
type RuntimeCacheEntry = {
  config: SystemConfig;
  spreadsheetId: string;
  folderMap: Record<string, string>;
  updatedAt: number;
};

const cachedRuntimeConfigs: Partial<Record<StorageMode, RuntimeCacheEntry>> = {};

async function resolveWorkspaceContext(token: string, forceRefresh = false) {
  const mode: StorageMode = isLocalSessionToken(token) ? 'local-server' : 'google-workspace';
  const existingCache = cachedRuntimeConfigs[mode];
  if (existingCache && !forceRefresh && Date.now() - existingCache.updatedAt < 5 * 60 * 1000) {
    return existingCache;
  }

  const baseFolderId = existingCache?.config.mainDriveFolderId || DEFAULT_CONFIG.mainDriveFolderId;
  const folderMap = await ensureWorkspaceFolderHierarchy(token, baseFolderId);

  const fallbackConfig: SystemConfig = {
    mainDriveFolderId: baseFolderId,
    authorizedDomain: DEFAULT_CONFIG.authorizedDomain,
    officialSenderEmail: DEFAULT_CONFIG.officialSenderEmail,
    adminAllowlist: [...DEFAULT_CONFIG.adminAllowlist],
    databaseSpreadsheetId: '',
    defaultSemesters: [...DEFAULT_CONFIG.defaultSemesters],
    currentAcademicYear: DEFAULT_CONFIG.currentAcademicYear,
    currentSemester: DEFAULT_CONFIG.currentSemester,
    lastBackupAt: '',
    lastBackupStatus: 'Not yet run',
    folderMap,
    calendarId: DEFAULT_CONFIG.calendarId,
    timezone: DEFAULT_CONFIG.timezone,
    morningSummaryTime: DEFAULT_CONFIG.morningSummaryTime,
    beforeEventMinutes: DEFAULT_CONFIG.beforeEventMinutes,
  };

  const { config } = await loadOrSaveConfigFile(token, folderMap['00_System/Configuration'], fallbackConfig);
  const spreadsheetId =
    config.databaseSpreadsheetId ||
    (await ensureMasterDatabaseSpreadsheet(token, folderMap['00_System/Master Database']));

  config.databaseSpreadsheetId = spreadsheetId;
  config.folderMap = { ...config.folderMap, ...folderMap };
  config.calendarId = config.calendarId || DEFAULT_CONFIG.calendarId;
  config.timezone = config.timezone || DEFAULT_CONFIG.timezone;
  config.morningSummaryTime = config.morningSummaryTime || DEFAULT_CONFIG.morningSummaryTime;
  config.beforeEventMinutes = Number(config.beforeEventMinutes || DEFAULT_CONFIG.beforeEventMinutes);

  // Persist spreadsheet ID into config file if newly created
  if (!fallbackConfig.databaseSpreadsheetId && spreadsheetId) {
    await persistConfigFile(token, folderMap['00_System/Configuration'], config).catch(() => {});
  }

  const nextEntry: RuntimeCacheEntry = {
    config,
    spreadsheetId,
    folderMap: config.folderMap,
    updatedAt: Date.now(),
  };
  cachedRuntimeConfigs[mode] = nextEntry;
  return nextEntry;
}

async function seedDefaultTablesIfEmpty(
  token: string,
  spreadsheetId: string,
  folderMap: Record<string, string>,
  config: SystemConfig
) {
  const db = await readAllDatabaseSheets(token, spreadsheetId);
  const now = new Date().toISOString();

  if (db.semesters.length === 0) {
    const defaultSems: SemesterRecord[] = config.defaultSemesters.map((name, i) => ({
      semesterId: `SEM-${i + 1}`,
      name,
      sortOrder: i + 1,
      isActive: true,
    }));
    await overwriteSheetTable(token, spreadsheetId, 'Semesters', defaultSems as unknown as Record<string, unknown>[]);
  }

  if (db.academicYears.length === 0) {
    const defaultYears: AcademicYearRecord[] = DEFAULT_CONFIG.defaultAcademicYears.map((label, i) => ({
      yearId: `AY-${i + 1}`,
      label,
      isCurrent: label === config.currentAcademicYear,
      isActive: true,
    }));
    await overwriteSheetTable(
      token,
      spreadsheetId,
      'Academic_Years',
      defaultYears as unknown as Record<string, unknown>[]
    );
  }

  if (db.categories.length === 0) {
    const defaultCats: CategoryRecord[] = [
      {
        categoryId: 'CAT-DASH',
        parentModule: 'Root',
        label: 'Dashboard',
        slug: 'dashboard',
        driveFolderId: folderMap['root'] || '',
        sortOrder: 1,
        isSystemProtected: true,
        isEnabled: true,
        status: 'Active',
        updatedAt: now,
      },
      {
        categoryId: 'CAT-MEET',
        parentModule: 'Root',
        label: 'Meeting Management',
        slug: 'meetings',
        driveFolderId: folderMap['01_Meetings'] || '',
        sortOrder: 2,
        isSystemProtected: true,
        isEnabled: true,
        status: 'Active',
        updatedAt: now,
      },
      {
        categoryId: 'CAT-MEET-FAC',
        parentModule: 'Meeting Management',
        label: 'Faculty Meeting',
        slug: 'faculty-meeting',
        driveFolderId: folderMap['01_Meetings/Faculty Meeting'] || '',
        sortOrder: 1,
        isSystemProtected: true,
        isEnabled: true,
        status: 'Active',
        updatedAt: now,
      },
      {
        categoryId: 'CAT-MEET-EC',
        parentModule: 'Meeting Management',
        label: 'EC Meeting',
        slug: 'ec-meeting',
        driveFolderId: folderMap['01_Meetings/EC Meeting'] || '',
        sortOrder: 2,
        isSystemProtected: true,
        isEnabled: true,
        status: 'Active',
        updatedAt: now,
      },
      {
        categoryId: 'CAT-MEET-AC',
        parentModule: 'Meeting Management',
        label: 'AC Meeting',
        slug: 'ac-meeting',
        driveFolderId: folderMap['01_Meetings/AC Meeting'] || '',
        sortOrder: 3,
        isSystemProtected: true,
        isEnabled: true,
        status: 'Active',
        updatedAt: now,
      },
      {
        categoryId: 'CAT-MEMO',
        parentModule: 'Root',
        label: 'Memorandum',
        slug: 'memorandums',
        driveFolderId: folderMap['02_Memorandum'] || '',
        sortOrder: 3,
        isSystemProtected: true,
        isEnabled: true,
        status: 'Active',
        updatedAt: now,
      },
      {
        categoryId: 'CAT-STAFF',
        parentModule: 'Root',
        label: 'Staff & Coordination',
        slug: 'staff',
        driveFolderId: folderMap['03_Staff_and_Coordination'] || '',
        sortOrder: 4,
        isSystemProtected: false,
        isEnabled: true,
        status: 'Active',
        updatedAt: now,
      },
      {
        categoryId: 'CAT-STAFF-FAC',
        parentModule: 'Staff & Coordination',
        label: 'Faculty',
        slug: 'faculty',
        driveFolderId: folderMap['03_Staff_and_Coordination/Faculty'] || '',
        sortOrder: 1,
        isSystemProtected: false,
        isEnabled: true,
        status: 'Active',
        updatedAt: now,
      },
      {
        categoryId: 'CAT-STAFF-ADM',
        parentModule: 'Staff & Coordination',
        label: 'Administration',
        slug: 'administration',
        driveFolderId: folderMap['03_Staff_and_Coordination/Administration'] || '',
        sortOrder: 2,
        isSystemProtected: false,
        isEnabled: true,
        status: 'Active',
        updatedAt: now,
      },
      {
        categoryId: 'CAT-STAFF-SUP',
        parentModule: 'Staff & Coordination',
        label: 'Supporting Staff',
        slug: 'supporting-staff',
        driveFolderId: folderMap['03_Staff_and_Coordination/Supporting Staff'] || '',
        sortOrder: 3,
        isSystemProtected: false,
        isEnabled: true,
        status: 'Active',
        updatedAt: now,
      },
    ];
    await overwriteSheetTable(token, spreadsheetId, 'Categories', defaultCats as unknown as Record<string, unknown>[]);
  }
}

// ============================================================================
// SERVER-SIDE AUTHENTICATION & RBAC MIDDLEWARE
// ============================================================================

async function requireAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return res.status(401).json({ error: 'Authentication required. Please sign in with your Google Workspace account.' });
    }

    const identity = await verifyAccessToken(token);
    const storageMode: StorageMode = isLocalSessionToken(token) ? 'local-server' : 'google-workspace';
    const runtime = await resolveWorkspaceContext(token);

    const isDomainUser = identity.email.endsWith(`@${runtime.config.authorizedDomain.toLowerCase()}`);
    const isAllowlistedAdmin = runtime.config.adminAllowlist
      .map((e) => e.toLowerCase())
      .includes(identity.email);

    const db = await readAllDatabaseSheets(token, runtime.spreadsheetId);
    const existingUser = db.users.find((u) => u.email.toLowerCase() === identity.email);

    if (!isDomainUser && !isAllowlistedAdmin && !existingUser) {
      return res.status(403).json({
        error: `Access denied for ${identity.email}. Only authorized @${runtime.config.authorizedDomain} accounts or approved administrators can access the FSIT Dean Office Management System.`,
      });
    }

    if (existingUser && existingUser.status === 'Disabled') {
      return res.status(403).json({
        error: `Your account (${identity.email}) has been disabled. Contact the Office of the Dean – FSIT Administrator.`,
      });
    }

    let resolvedUser: UserRecord;
    if (existingUser) {
      resolvedUser = existingUser;
    } else {
      const assignedRole: UserRole = isAllowlistedAdmin ? 'Administrator' : 'Viewer';
      resolvedUser = {
        userId: `USR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        email: identity.email,
        fullName: identity.name,
        role: assignedRole,
        department: 'FSIT Dean Office',
        status: 'Active',
        addedBy: 'System Auto-Provision',
        createdAt: new Date().toISOString(),
        lastLoginAt: new Date().toISOString(),
      };
      await appendSheetRow(token, runtime.spreadsheetId, 'Users', resolvedUser as unknown as Record<string, unknown>);
    }

    req.authCtx = {
      token,
      storageMode,
      email: identity.email,
      name: identity.name,
      user: resolvedUser,
      config: runtime.config,
      spreadsheetId: runtime.spreadsheetId,
      folderMap: runtime.folderMap,
    };
    next();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Authentication failed.';
    const status = (err as { status?: number })?.status;
    if (status === 401) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }
    if (status === 403 || status === 404) {
      return res.status(403).json({
        error: `Google Drive access error: ${message}. Confirm your account has Editor access to folder ${DEFAULT_CONFIG.mainDriveFolderId}.`,
      });
    }
    return res.status(500).json({ error: message });
  }
}

function requireRole(allowed: UserRole[]) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const role = req.authCtx?.user.role;
    if (!role || !allowed.includes(role)) {
      return res.status(403).json({
        error: `Access denied: This operation requires ${allowed.join(' or ')} privileges (your role is ${role || 'Unknown'}).`,
      });
    }
    next();
  };
}

async function resolveTargetDriveFolder(
  ctx: AuthContext,
  moduleName: string,
  subcategory: string,
  semester: string
): Promise<string> {
  if (moduleName === 'Meeting Management') {
    const typeKey = `01_Meetings/${subcategory}`;
    const semKey = `01_Meetings/${subcategory}/${semester}`;
    if (ctx.folderMap[semKey]) return ctx.folderMap[semKey];
    const typeFolderId =
      ctx.folderMap[typeKey] ||
      (await findOrCreateFolder(ctx.token, ctx.folderMap['01_Meetings'], subcategory));
    ctx.folderMap[typeKey] = typeFolderId;
    const semFolderId = await findOrCreateFolder(ctx.token, typeFolderId, semester || ctx.config.currentSemester);
    ctx.folderMap[semKey] = semFolderId;
    return semFolderId;
  }

  if (moduleName === 'Memorandum') {
    const semKey = `02_Memorandum/${semester}`;
    if (ctx.folderMap[semKey]) return ctx.folderMap[semKey];
    const semFolderId = await findOrCreateFolder(
      ctx.token,
      ctx.folderMap['02_Memorandum'],
      semester || ctx.config.currentSemester
    );
    ctx.folderMap[semKey] = semFolderId;
    return semFolderId;
  }

  if (moduleName === 'Staff & Coordination') {
    const staffKey = `03_Staff_and_Coordination/${subcategory}`;
    if (ctx.folderMap[staffKey]) return ctx.folderMap[staffKey];
    const catFolderId = await findOrCreateFolder(
      ctx.token,
      ctx.folderMap['03_Staff_and_Coordination'],
      subcategory || 'Administration'
    );
    ctx.folderMap[staffKey] = catFolderId;
    return catFolderId;
  }

  // Custom module folder directly under root
  const customKey = `custom/${moduleName}/${subcategory || 'General'}`;
  if (ctx.folderMap[customKey]) return ctx.folderMap[customKey];
  const modFolder = await findOrCreateFolder(ctx.token, ctx.folderMap['root'], moduleName);
  const target = subcategory ? await findOrCreateFolder(ctx.token, modFolder, subcategory) : modFolder;
  ctx.folderMap[customKey] = target;
  return target;
}

// ============================================================================
// BOOTSTRAP & HEALTH ROUTES
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'Dean Office Management System – FSIT' });
});

// Direct Institutional Workspace Access (bypasses Google Cloud Testing-mode OAuth 403 block while enforcing DIU domain/allowlist + RBAC)
app.post('/api/auth/local-signin', async (req, res) => {
  try {
    const { email, fullName } = req.body as { email?: string; fullName?: string };
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid institutional email address.' });
    }

    // Bootstrap local config to verify domain & allowlist
    const probeToken = issueLocalSessionToken(cleanEmail, String(fullName || '').trim() || cleanEmail.split('@')[0]);
    const runtime = await resolveWorkspaceContext(probeToken);
    const db = await readAllDatabaseSheets(probeToken, runtime.spreadsheetId);

    const isDomainUser = cleanEmail.endsWith(`@${runtime.config.authorizedDomain.toLowerCase()}`);
    const isAllowlistedAdmin = runtime.config.adminAllowlist
      .map((e) => e.toLowerCase())
      .includes(cleanEmail);
    const existingUser = db.users.find((u) => u.email.toLowerCase() === cleanEmail);

    if (!isDomainUser && !isAllowlistedAdmin && !existingUser) {
      return res.status(403).json({
        error: `Access denied for ${cleanEmail}. Only authorized @${runtime.config.authorizedDomain} accounts or approved FSIT administrators may sign in.`,
      });
    }
    if (existingUser && existingUser.status === 'Disabled') {
      return res.status(403).json({
        error: `Your account (${cleanEmail}) is currently disabled. Contact the FSIT Administrator.`,
      });
    }

    const displayName =
      existingUser?.fullName ||
      String(fullName || '').trim() ||
      (cleanEmail === DEFAULT_CONFIG.officialSenderEmail ? 'Office of the Dean – FSIT' : cleanEmail.split('@')[0]);
    const accessToken = issueLocalSessionToken(cleanEmail, displayName);
    res.json({ accessToken, email: cleanEmail, name: displayName, storageMode: 'local-server' });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Institutional sign-in failed.' });
  }
});

// Public Apps Script Deployment Kit download (source templates & setup guides only — zero private data)
app.get('/api/export/apps-script-public', async (_req, res) => {
  try {
    const publicConfig: SystemConfig = {
      mainDriveFolderId: DEFAULT_CONFIG.mainDriveFolderId,
      authorizedDomain: DEFAULT_CONFIG.authorizedDomain,
      officialSenderEmail: DEFAULT_CONFIG.officialSenderEmail,
      adminAllowlist: [...DEFAULT_CONFIG.adminAllowlist],
      databaseSpreadsheetId: '',
      defaultSemesters: [...DEFAULT_CONFIG.defaultSemesters],
      currentAcademicYear: DEFAULT_CONFIG.currentAcademicYear,
      currentSemester: DEFAULT_CONFIG.currentSemester,
      lastBackupAt: '',
      lastBackupStatus: 'Not yet run',
      folderMap: {},
    };
    const zipBuffer = await generateAppsScriptZipBuffer(publicConfig);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="FSIT_Dean_Office_AppsScript_Bundle.zip"');
    res.send(zipBuffer);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate Apps Script kit.' });
  }
});

// Signed inline document preview for Direct Institutional Server Mode
app.get('/api/documents/:id/inline', async (req, res) => {
  try {
    const fileId = req.params.id;
    const exp = String(req.query.exp || '');
    const sig = String(req.query.sig || '');
    if (!verifyInlinePreviewSignature(fileId, exp, sig)) {
      return res.status(401).json({ error: 'Preview link expired or invalid. Refresh the page and try again.' });
    }
    const raw = await downloadLocalFileRawForInline(fileId);
    const safeName = raw.name.replace(/["\r\n]/g, '');
    res.setHeader('Content-Type', raw.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.send(raw.buffer);
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Document preview unavailable.' });
  }
});

app.get('/api/bootstrap', requireAuth, async (req, res) => {
  try {
    const ctx = req.authCtx!;
    await seedDefaultTablesIfEmpty(ctx.token, ctx.spreadsheetId, ctx.folderMap, ctx.config);

    // Update lastLoginAt asynchronously
    updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Users', 'userId', ctx.user.userId, (u) => ({
      ...u,
      lastLoginAt: new Date().toISOString(),
    })).catch(() => {});

    const [db, gmailStatus, backups] = await Promise.all([
      readAllDatabaseSheets(ctx.token, ctx.spreadsheetId),
      verifyGmailSendAsStatus(ctx.token, ctx.email, ctx.config.officialSenderEmail),
      listBackups(ctx.token, ctx.folderMap['00_System/Backup']).catch(() => []),
    ]);

    const todayStr = getDhakaDateString();
    const startWindow = addDaysToDateString(todayStr, -1);
    const endWindow = addDaysToDateString(todayStr, 14);
    const activeCalendarId = ctx.config.calendarId || DEFAULT_CONFIG.calendarId;

    let calendarSynced = false;
    let calendarError: string | undefined;
    let googleEvents: ScheduleEventRecord[] = [];
    let resolvedCalendarId = activeCalendarId;

    if (ctx.storageMode === 'google-workspace') {
      try {
        googleEvents = await listGoogleCalendarEvents(ctx.token, activeCalendarId, startWindow, endWindow);
        calendarSynced = true;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to fetch Google Calendar events.';
        if (activeCalendarId !== 'primary') {
          try {
            googleEvents = await listGoogleCalendarEvents(ctx.token, 'primary', startWindow, endWindow);
            calendarSynced = true;
            resolvedCalendarId = 'primary';
            calendarError = `Could not access "${activeCalendarId}" (${msg}). Showing your primary Google Calendar instead until "${activeCalendarId}" is shared with ${ctx.email}.`;
          } catch {
            calendarError = `Could not sync Google Calendar (${activeCalendarId}): ${msg}. Ensure this calendar is shared with your signed-in account and re-sign in to grant Calendar permission.`;
          }
        } else {
          calendarError = `Could not sync Google Calendar (${activeCalendarId}): ${msg}. Re-sign in to grant Calendar permission.`;
        }
      }
    }

    const mergedWindowEvents = mergeCalendarAndPortalEvents(
      db.scheduleEvents,
      googleEvents,
      startWindow,
      endWindow
    );
    const outsideWindowPortal = db.scheduleEvents
      .filter((e) => e.recordStatus === 'Active' && (e.eventDate < startWindow || e.eventDate > endWindow))
      .map((e) => ({
        ...e,
        htmlLink: e.htmlLink || buildGoogleCalendarTemplateLink(e),
      }));
    const combinedScheduleEvents = [...mergedWindowEvents, ...outsideWindowPortal].sort((a, b) => {
      const cmp = a.eventDate.localeCompare(b.eventDate);
      if (cmp !== 0) return cmp;
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return (a.startTime || '').localeCompare(b.startTime || '');
    });

    res.json({
      storageMode: ctx.storageMode,
      currentUser: ctx.user,
      config: { ...ctx.config, calendarId: ctx.config.calendarId || resolvedCalendarId },
      gmailStatus,
      ...db,
      scheduleEvents: combinedScheduleEvents,
      whatsappApiConfigured: isWhatsAppCloudApiConfigured(),
      calendarSynced,
      calendarError,
      backups,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to bootstrap workspace.' });
  }
});

// ============================================================================
// MODULE 1: MEETING MANAGEMENT
// ============================================================================

app.post('/api/meetings', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const body = req.body as Partial<MeetingRecord>;
    if (!body.title?.trim() || !body.meetingType || !body.semester || !body.academicYear) {
      return res.status(400).json({ error: 'Meeting Title, Type, Academic Year, and Semester are required.' });
    }

    const folderId = await resolveTargetDriveFolder(ctx, 'Meeting Management', body.meetingType, body.semester);
    const now = new Date().toISOString();
    const record: MeetingRecord = {
      recordId: `MTG-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      meetingType: body.meetingType,
      title: body.title.trim(),
      referenceNumber: body.referenceNumber?.trim() || `DIU/FSIT/${body.meetingType.split(' ')[0].toUpperCase()}/${Date.now().toString().slice(-4)}`,
      academicYear: body.academicYear,
      semester: body.semester,
      meetingDate: body.meetingDate || now.slice(0, 10),
      meetingTime: body.meetingTime || '10:00',
      department: body.department?.trim() || 'FSIT',
      venue: body.venue?.trim() || 'Dean Conference Room, FSIT',
      chairperson: body.chairperson?.trim() || 'Dean, FSIT',
      organizer: body.organizer?.trim() || 'Office of the Dean, FSIT',
      agenda: body.agenda?.trim() || '',
      status: body.status || 'Scheduled',
      keywords: body.keywords?.trim() || '',
      remarks: body.remarks?.trim() || '',
      folderId,
      recordStatus: 'Active',
      createdBy: ctx.email,
      createdAt: now,
      updatedAt: now,
    };

    await appendSheetRow(ctx.token, ctx.spreadsheetId, 'Meetings', record as unknown as Record<string, unknown>);
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Create Meeting',
      module: 'Meeting Management',
      targetRecordId: record.recordId,
      summary: `Created ${record.meetingType}: ${record.title} (${record.referenceNumber})`,
      status: 'Success',
    });

    res.status(201).json(record);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create meeting.' });
  }
});

app.put('/api/meetings/:id', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const body = req.body as Partial<MeetingRecord>;
    let updated: MeetingRecord | null = null;

    const ok = await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Meetings', 'recordId', id, (existing) => {
      const merged: MeetingRecord = {
        ...(existing as unknown as MeetingRecord),
        ...body,
        recordId: id,
        updatedAt: new Date().toISOString(),
      };
      updated = merged;
      return merged as unknown as Record<string, unknown>;
    });

    if (!ok || !updated) return res.status(404).json({ error: 'Meeting record not found.' });

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Update Meeting',
      module: 'Meeting Management',
      targetRecordId: id,
      summary: `Updated meeting: ${(updated as MeetingRecord).title}`,
      status: 'Success',
    });

    res.json(updated);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update meeting.' });
  }
});

app.post('/api/meetings/:id/archive', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const ok = await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Meetings', 'recordId', id, (existing) => ({
      ...existing,
      recordStatus: 'Archived',
      updatedAt: new Date().toISOString(),
    }));
    if (!ok) return res.status(404).json({ error: 'Meeting not found.' });

    // Move attached Drive documents to 99_Archive non-destructively
    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const docs = db.documents.filter((d) => d.recordId === id && d.documentStatus === 'Active');
    for (const doc of docs) {
      await moveDriveFile(ctx.token, doc.driveFileId, ctx.folderMap['99_Archive']).catch(() => {});
      await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Document_Metadata', 'documentId', doc.documentId, (d) => ({
        ...d,
        documentStatus: 'Archived',
        updatedDate: new Date().toISOString(),
      }));
    }

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Archive Meeting',
      module: 'Meeting Management',
      targetRecordId: id,
      summary: `Archived meeting ${id} and ${docs.length} attachment(s) to 99_Archive`,
      status: 'Success',
    });

    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to archive meeting.' });
  }
});

app.post('/api/meetings/:id/restore', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    let restoredFolderId = ctx.folderMap['01_Meetings'];
    const ok = await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Meetings', 'recordId', id, (existing) => {
      restoredFolderId = existing.folderId || restoredFolderId;
      return { ...existing, recordStatus: 'Active', updatedAt: new Date().toISOString() };
    });
    if (!ok) return res.status(404).json({ error: 'Meeting not found.' });

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const docs = db.documents.filter((d) => d.recordId === id && d.documentStatus === 'Archived');
    for (const doc of docs) {
      await moveDriveFile(ctx.token, doc.driveFileId, doc.driveFolderId || restoredFolderId).catch(() => {});
      await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Document_Metadata', 'documentId', doc.documentId, (d) => ({
        ...d,
        documentStatus: 'Active',
        updatedDate: new Date().toISOString(),
      }));
    }

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Restore Meeting',
      module: 'Meeting Management',
      targetRecordId: id,
      summary: `Restored meeting ${id} from archive`,
      status: 'Success',
    });
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to restore meeting.' });
  }
});

// ============================================================================
// MODULE 2: MEMORANDUM MANAGEMENT
// ============================================================================

app.post('/api/memorandums', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const body = req.body as Partial<MemorandumRecord>;
    if (!body.title?.trim() || !body.semester || !body.academicYear) {
      return res.status(400).json({ error: 'Memorandum Title, Academic Year, and Semester are required.' });
    }

    const folderId = await resolveTargetDriveFolder(ctx, 'Memorandum', 'Memorandum', body.semester);
    const now = new Date().toISOString();
    const record: MemorandumRecord = {
      recordId: `MEM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      memoNumber: body.memoNumber?.trim() || `DIU/FSIT/MEMO/${new Date().getFullYear()}/${Date.now().toString().slice(-4)}`,
      title: body.title.trim(),
      memoDate: body.memoDate || now.slice(0, 10),
      academicYear: body.academicYear,
      semester: body.semester,
      issuingOffice: body.issuingOffice?.trim() || 'Office of the Dean, FSIT',
      recipientDepartment: body.recipientDepartment?.trim() || 'All Departments, FSIT',
      memoCategory: body.memoCategory?.trim() || 'General Office Order',
      referenceNumber: body.referenceNumber?.trim() || '',
      keywords: body.keywords?.trim() || '',
      description: body.description?.trim() || '',
      folderId,
      recordStatus: 'Active',
      createdBy: ctx.email,
      createdAt: now,
      updatedAt: now,
    };

    await appendSheetRow(ctx.token, ctx.spreadsheetId, 'Memorandums', record as unknown as Record<string, unknown>);
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Create Memorandum',
      module: 'Memorandum',
      targetRecordId: record.recordId,
      summary: `Created memorandum ${record.memoNumber}: ${record.title}`,
      status: 'Success',
    });

    res.status(201).json(record);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create memorandum.' });
  }
});

app.put('/api/memorandums/:id', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const body = req.body as Partial<MemorandumRecord>;
    let updated: MemorandumRecord | null = null;

    const ok = await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Memorandums', 'recordId', id, (existing) => {
      const merged: MemorandumRecord = {
        ...(existing as unknown as MemorandumRecord),
        ...body,
        recordId: id,
        updatedAt: new Date().toISOString(),
      };
      updated = merged;
      return merged as unknown as Record<string, unknown>;
    });
    if (!ok || !updated) return res.status(404).json({ error: 'Memorandum not found.' });

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Update Memorandum',
      module: 'Memorandum',
      targetRecordId: id,
      summary: `Updated memorandum ${(updated as MemorandumRecord).memoNumber}`,
      status: 'Success',
    });
    res.json(updated);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update memorandum.' });
  }
});

app.post('/api/memorandums/:id/archive', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const ok = await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Memorandums', 'recordId', id, (existing) => ({
      ...existing,
      recordStatus: 'Archived',
      updatedAt: new Date().toISOString(),
    }));
    if (!ok) return res.status(404).json({ error: 'Memorandum not found.' });

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const docs = db.documents.filter((d) => d.recordId === id && d.documentStatus === 'Active');
    for (const doc of docs) {
      await moveDriveFile(ctx.token, doc.driveFileId, ctx.folderMap['99_Archive']).catch(() => {});
      await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Document_Metadata', 'documentId', doc.documentId, (d) => ({
        ...d,
        documentStatus: 'Archived',
        updatedDate: new Date().toISOString(),
      }));
    }

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Archive Memorandum',
      module: 'Memorandum',
      targetRecordId: id,
      summary: `Archived memorandum ${id} to 99_Archive`,
      status: 'Success',
    });
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to archive memorandum.' });
  }
});

app.post('/api/memorandums/:id/restore', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    let folderId = ctx.folderMap['02_Memorandum'];
    const ok = await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Memorandums', 'recordId', id, (existing) => {
      folderId = existing.folderId || folderId;
      return { ...existing, recordStatus: 'Active', updatedAt: new Date().toISOString() };
    });
    if (!ok) return res.status(404).json({ error: 'Memorandum not found.' });

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const docs = db.documents.filter((d) => d.recordId === id && d.documentStatus === 'Archived');
    for (const doc of docs) {
      await moveDriveFile(ctx.token, doc.driveFileId, doc.driveFolderId || folderId).catch(() => {});
      await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Document_Metadata', 'documentId', doc.documentId, (d) => ({
        ...d,
        documentStatus: 'Active',
        updatedDate: new Date().toISOString(),
      }));
    }

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Restore Memorandum',
      module: 'Memorandum',
      targetRecordId: id,
      summary: `Restored memorandum ${id} from archive`,
      status: 'Success',
    });
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to restore memorandum.' });
  }
});

// ============================================================================
// MODULE 3: STAFF & ADMINISTRATIVE COORDINATION (+ CUSTOM MODULES)
// ============================================================================

app.post('/api/staff-records', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const body = req.body as Partial<StaffRecord> & { parentModule?: string };
    if (!body.title?.trim() || !body.category) {
      return res.status(400).json({ error: 'Record Title and Category are required.' });
    }

    const targetModule = body.parentModule || 'Staff & Coordination';
    const folderId = await resolveTargetDriveFolder(
      ctx,
      targetModule,
      body.category,
      body.semester || ctx.config.currentSemester
    );
    const now = new Date().toISOString();
    const record: StaffRecord = {
      recordId: `STF-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      category: body.category,
      subcategory: body.subcategory?.trim() || targetModule,
      title: body.title.trim(),
      referenceNumber: body.referenceNumber?.trim() || `DIU/FSIT/COORD/${Date.now().toString().slice(-4)}`,
      academicYear: body.academicYear || ctx.config.currentAcademicYear,
      semester: body.semester || ctx.config.currentSemester,
      recordDate: body.recordDate || now.slice(0, 10),
      department: body.department?.trim() || 'FSIT',
      contactPerson: body.contactPerson?.trim() || '',
      keywords: body.keywords?.trim() || '',
      remarks: body.remarks?.trim() || '',
      folderId,
      recordStatus: 'Active',
      createdBy: ctx.email,
      createdAt: now,
      updatedAt: now,
    };

    await appendSheetRow(ctx.token, ctx.spreadsheetId, 'Staff_Records', record as unknown as Record<string, unknown>);
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Create Staff Record',
      module: targetModule,
      targetRecordId: record.recordId,
      summary: `Created ${record.category} record: ${record.title}`,
      status: 'Success',
    });

    res.status(201).json(record);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create staff record.' });
  }
});

app.put('/api/staff-records/:id', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const body = req.body as Partial<StaffRecord>;
    let updated: StaffRecord | null = null;

    const ok = await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Staff_Records', 'recordId', id, (existing) => {
      const merged: StaffRecord = {
        ...(existing as unknown as StaffRecord),
        ...body,
        recordId: id,
        updatedAt: new Date().toISOString(),
      };
      updated = merged;
      return merged as unknown as Record<string, unknown>;
    });
    if (!ok || !updated) return res.status(404).json({ error: 'Staff record not found.' });

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Update Staff Record',
      module: 'Staff & Coordination',
      targetRecordId: id,
      summary: `Updated staff record ${(updated as StaffRecord).title}`,
      status: 'Success',
    });
    res.json(updated);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update staff record.' });
  }
});

app.post('/api/staff-records/:id/archive', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const ok = await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Staff_Records', 'recordId', id, (existing) => ({
      ...existing,
      recordStatus: 'Archived',
      updatedAt: new Date().toISOString(),
    }));
    if (!ok) return res.status(404).json({ error: 'Record not found.' });

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const docs = db.documents.filter((d) => d.recordId === id && d.documentStatus === 'Active');
    for (const doc of docs) {
      await moveDriveFile(ctx.token, doc.driveFileId, ctx.folderMap['99_Archive']).catch(() => {});
      await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Document_Metadata', 'documentId', doc.documentId, (d) => ({
        ...d,
        documentStatus: 'Archived',
        updatedDate: new Date().toISOString(),
      }));
    }

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Archive Staff Record',
      module: 'Staff & Coordination',
      targetRecordId: id,
      summary: `Archived staff record ${id}`,
      status: 'Success',
    });
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to archive staff record.' });
  }
});

app.post('/api/staff-records/:id/restore', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    let folderId = ctx.folderMap['03_Staff_and_Coordination'];
    const ok = await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Staff_Records', 'recordId', id, (existing) => {
      folderId = existing.folderId || folderId;
      return { ...existing, recordStatus: 'Active', updatedAt: new Date().toISOString() };
    });
    if (!ok) return res.status(404).json({ error: 'Record not found.' });

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const docs = db.documents.filter((d) => d.recordId === id && d.documentStatus === 'Archived');
    for (const doc of docs) {
      await moveDriveFile(ctx.token, doc.driveFileId, doc.driveFolderId || folderId).catch(() => {});
      await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Document_Metadata', 'documentId', doc.documentId, (d) => ({
        ...d,
        documentStatus: 'Active',
        updatedDate: new Date().toISOString(),
      }));
    }
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to restore staff record.' });
  }
});

// ============================================================================
// DOCUMENT UPLOAD, OCR, REPLACE, REMOVE, ORIGINAL DOWNLOAD & BATCH ZIP
// ============================================================================

app.post(
  '/api/documents/upload',
  requireAuth,
  requireRole(['Administrator', 'Editor']),
  upload.array('files', 10),
  async (req, res) => {
    try {
      const ctx = req.authCtx!;
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        return res.status(400).json({ error: 'Please select at least one document to upload.' });
      }

      const {
        recordId,
        module: moduleName,
        subcategory,
        academicYear,
        semester,
        keywords,
        folderId: explicitFolderId,
        runOcr,
        manualTextNotes,
      } = req.body as Record<string, string>;

      // Validate all files upfront before uploading any (prevents partial corrupt states)
      for (const file of files) {
        const validationErr = validateUploadedFile(file.originalname, file.mimetype, file.size);
        if (validationErr) {
          return res.status(400).json({ error: `${file.originalname}: ${validationErr}` });
        }
      }

      const targetFolderId =
        explicitFolderId ||
        (await resolveTargetDriveFolder(
          ctx,
          moduleName || 'Staff & Coordination',
          subcategory || 'General',
          semester || ctx.config.currentSemester
        ));

      const shouldRunOcr = runOcr === 'true';
      const uploadedDocs: DocumentMetadata[] = [];
      const now = new Date().toISOString();

      for (const file of files) {
        const uploaded = await uploadBufferToDrive(
          ctx.token,
          targetFolderId,
          file.buffer,
          file.originalname,
          file.mimetype
        );

        const isOcrEligible = OCR_ELIGIBLE_MIME_TYPES.has(file.mimetype.toLowerCase());
        let ocrStatus: DocumentMetadata['ocrStatus'] = isOcrEligible ? 'Not Indexed' : 'Not Applicable';
        let extractedText = (manualTextNotes || '').trim();

        if (shouldRunOcr && isOcrEligible) {
          try {
            const ocrText = await extractTextViaDriveOcr(ctx.token, uploaded.id, file.mimetype);
            if (ocrText) {
              extractedText = extractedText ? `${extractedText} ${ocrText}` : ocrText;
            }
            ocrStatus = 'Indexed';
          } catch {
            ocrStatus = 'Not Indexed';
          }
        }

        const docMeta: DocumentMetadata = {
          documentId: `DOC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          recordId: recordId || '',
          driveFileId: uploaded.id,
          driveFolderId: targetFolderId,
          originalFileName: uploaded.name,
          fileType: file.originalname.split('.').pop()?.toUpperCase() || file.mimetype,
          fileSize: uploaded.size,
          module: moduleName || 'General',
          subcategory: subcategory || '',
          academicYear: academicYear || ctx.config.currentAcademicYear,
          semester: semester || ctx.config.currentSemester,
          uploadDate: now,
          uploadedBy: ctx.email,
          updatedDate: now,
          keywords: keywords || '',
          ocrStatus,
          extractedTextSnippet: extractedText.slice(0, 4000),
          documentStatus: 'Active',
          webViewLink: uploaded.webViewLink,
        };

        await appendSheetRow(
          ctx.token,
          ctx.spreadsheetId,
          'Document_Metadata',
          docMeta as unknown as Record<string, unknown>
        );
        uploadedDocs.push(docMeta);
      }

      await logActivity(ctx.token, ctx.spreadsheetId, {
        userEmail: ctx.email,
        userRole: ctx.user.role,
        action: 'Upload Documents',
        module: moduleName || 'Documents',
        targetRecordId: recordId || uploadedDocs[0].documentId,
        summary: `Uploaded ${uploadedDocs.length} file(s): ${uploadedDocs.map((d) => d.originalFileName).join(', ')}`,
        status: 'Success',
      });

      res.status(201).json({ documents: uploadedDocs });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Document upload failed.' });
    }
  }
);

app.post(
  '/api/documents/:id/replace',
  requireAuth,
  requireRole(['Administrator', 'Editor']),
  upload.single('file'),
  async (req, res) => {
    try {
      const ctx = req.authCtx!;
      const docId = req.params.id;
      const file = req.file;
      if (!file) return res.status(400).json({ error: 'Replacement file is required.' });

      const validationErr = validateUploadedFile(file.originalname, file.mimetype, file.size);
      if (validationErr) return res.status(400).json({ error: validationErr });

      const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
      const existing = db.documents.find((d) => d.documentId === docId);
      if (!existing) return res.status(404).json({ error: 'Document metadata not found.' });

      const replaced = await replaceDriveFileContent(
        ctx.token,
        existing.driveFileId,
        file.buffer,
        file.originalname,
        file.mimetype
      );

      const isOcrEligible = OCR_ELIGIBLE_MIME_TYPES.has(file.mimetype.toLowerCase());
      const now = new Date().toISOString();

      await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Document_Metadata', 'documentId', docId, (d) => ({
        ...d,
        originalFileName: replaced.name,
        fileType: file.originalname.split('.').pop()?.toUpperCase() || file.mimetype,
        fileSize: replaced.size,
        updatedDate: now,
        ocrStatus: isOcrEligible ? 'Not Indexed' : 'Not Applicable',
      }));

      await logActivity(ctx.token, ctx.spreadsheetId, {
        userEmail: ctx.email,
        userRole: ctx.user.role,
        action: 'Replace Document',
        module: existing.module,
        targetRecordId: existing.recordId || docId,
        summary: `Replaced "${existing.originalFileName}" with "${replaced.name}" (Drive ID preserved)`,
        status: 'Success',
      });

      res.json({ success: true, fileName: replaced.name, fileSize: replaced.size });
    } catch (err: unknown) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to replace document.' });
    }
  }
);

app.delete('/api/documents/:id', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const docId = req.params.id;
    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const existing = db.documents.find((d) => d.documentId === docId);
    if (!existing) return res.status(404).json({ error: 'Document not found.' });

    // Non-destructive removal: move Drive file to 99_Archive and mark Archived
    await moveDriveFile(ctx.token, existing.driveFileId, ctx.folderMap['99_Archive']).catch(() => {});
    await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Document_Metadata', 'documentId', docId, (d) => ({
      ...d,
      documentStatus: 'Archived',
      updatedDate: new Date().toISOString(),
    }));

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Remove Attachment',
      module: existing.module,
      targetRecordId: existing.recordId || docId,
      summary: `Archived attachment "${existing.originalFileName}" to 99_Archive`,
      status: 'Success',
    });
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to remove attachment.' });
  }
});

app.post('/api/documents/:id/ocr', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const docId = req.params.id;
    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const doc = db.documents.find((d) => d.documentId === docId);
    if (!doc) return res.status(404).json({ error: 'Document not found.' });

    const ext = doc.fileType.toLowerCase();
    const mimeGuess =
      ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : 'image/jpeg';

    const extracted = await extractTextViaDriveOcr(ctx.token, doc.driveFileId, mimeGuess);
    await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Document_Metadata', 'documentId', docId, (d) => ({
      ...d,
      ocrStatus: 'Indexed',
      extractedTextSnippet: extracted.slice(0, 4000),
      updatedDate: new Date().toISOString(),
    }));

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'OCR Index Document',
      module: doc.module,
      targetRecordId: docId,
      summary: `Completed Drive OCR indexing for "${doc.originalFileName}" (${extracted.length} chars extracted)`,
      status: 'Success',
    });

    res.json({ success: true, ocrStatus: 'Indexed', extractedTextSnippet: extracted.slice(0, 4000) });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'OCR indexing failed.' });
  }
});

app.get('/api/documents/:id/download', requireAuth, async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const docId = req.params.id;
    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const doc = db.documents.find((d) => d.documentId === docId || d.driveFileId === docId);
    if (!doc) return res.status(404).json({ error: 'Document not found.' });

    const raw = await downloadDriveFileRaw(ctx.token, doc.driveFileId);
    const safeFileName = (doc.originalFileName || raw.name).replace(/["\r\n]/g, '');

    res.setHeader('Content-Type', raw.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    res.send(raw.buffer);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to download original document.' });
  }
});

app.post('/api/documents/zip', requireAuth, async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const { documentIds } = req.body as { documentIds?: string[] };
    if (!Array.isArray(documentIds) || documentIds.length === 0) {
      return res.status(400).json({ error: 'Select at least one document to bundle as ZIP.' });
    }

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const targets = db.documents.filter((d) => documentIds.includes(d.documentId));
    if (targets.length === 0) {
      return res.status(404).json({ error: 'No matching documents found.' });
    }

    const zip = new JSZip();
    const usedNames = new Map<string, number>();

    for (const doc of targets) {
      const raw = await downloadDriveFileRaw(ctx.token, doc.driveFileId);
      let fileName = doc.originalFileName || raw.name;
      const count = usedNames.get(fileName) || 0;
      if (count > 0) {
        const dotIdx = fileName.lastIndexOf('.');
        fileName =
          dotIdx > 0
            ? `${fileName.slice(0, dotIdx)}_${count}${fileName.slice(dotIdx)}`
            : `${fileName}_${count}`;
      }
      usedNames.set(doc.originalFileName || raw.name, count + 1);
      zip.file(fileName, raw.buffer);
    }

    const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="FSIT_Dean_Office_Documents_${new Date().toISOString().slice(0, 10)}.zip"`);
    res.send(zipBuf);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate ZIP archive.' });
  }
});

// ============================================================================
// GLOBAL KEYWORD + GOOGLE DRIVE FULL-TEXT SEARCH
// ============================================================================

app.get('/api/search', requireAuth, async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const q = String(req.query.q || '').trim().toLowerCase();
    const driveMatchedIds = q ? await searchDriveFullTextIds(ctx.token, q) : new Set<string>();
    res.json({ driveMatchedFileIds: Array.from(driveMatchedIds) });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Search failed.' });
  }
});

// ============================================================================
// OFFICIAL GMAIL SHARING (ALIAS VERIFICATION + RESTRICTED DRIVE PERMISSIONS)
// ============================================================================

app.post('/api/email/share', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const {
      to,
      cc,
      subject,
      message,
      documentIds = [],
      shareMode = 'send', // 'send' | 'draft'
      includeAttachments = false,
      grantRestrictedDriveAccess = true,
    } = req.body as {
      to: string;
      cc?: string;
      subject: string;
      message: string;
      documentIds?: string[];
      shareMode?: 'send' | 'draft';
      includeAttachments?: boolean;
      grantRestrictedDriveAccess?: boolean;
    };

    if (!to?.trim() || !subject?.trim() || !message?.trim()) {
      return res.status(400).json({ error: 'Recipient email, subject, and message are required.' });
    }

    const gmailStatus = await verifyGmailSendAsStatus(ctx.token, ctx.email, ctx.config.officialSenderEmail);

    // Prevent spoofing: only send from officialSenderEmail if verified; otherwise allow draft or verified user email
    let effectiveMode: 'send' | 'draft' = shareMode === 'draft' ? 'draft' : 'send';
    let fromEmail = ctx.email;
    if (gmailStatus.isOfficialAliasAuthorized) {
      fromEmail = ctx.config.officialSenderEmail;
    } else if (effectiveMode === 'send' && req.body.allowFallbackSender !== true) {
      return res.status(409).json({
        error: gmailStatus.setupWarning,
        code: 'ALIAS_NOT_CONFIGURED',
      });
    }

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const docs = db.documents.filter((d) => documentIds.includes(d.documentId));

    // Grant restricted (recipient-only) Drive reader access when requested — NEVER public!
    const recipients = [
      ...to.split(',').map((e) => e.trim()),
      ...(cc ? cc.split(',').map((e) => e.trim()) : []),
    ].filter((e) => e.includes('@'));

    if (grantRestrictedDriveAccess && docs.length > 0) {
      for (const doc of docs) {
        for (const rec of recipients) {
          await grantRestrictedDriveReadAccess(ctx.token, doc.driveFileId, rec).catch(() => {});
        }
      }
    }

    // Optionally attach raw original files (keeping total under 15MB safe Gmail MIME limit)
    const attachments: Array<{ filename: string; mimeType: string; buffer: Buffer }> = [];
    if (includeAttachments && docs.length > 0) {
      let totalSize = 0;
      for (const doc of docs) {
        if (totalSize + doc.fileSize <= 15 * 1024 * 1024) {
          const raw = await downloadDriveFileRaw(ctx.token, doc.driveFileId);
          attachments.push({ filename: doc.originalFileName || raw.name, mimeType: raw.mimeType, buffer: raw.buffer });
          totalSize += raw.buffer.length;
        }
      }
    }

    const driveLinksBlock =
      docs.length > 0
        ? ctx.storageMode === 'google-workspace'
          ? `\n\nDocument Link(s) (Restricted Access):\n${docs
              .map((d, i) => `${i + 1}. ${d.originalFileName} — https://drive.google.com/file/d/${d.driveFileId}/view`)
              .join('\n')}`
          : `\n\nReferenced Document(s):\n${docs
              .map((d, i) => `${i + 1}. ${d.originalFileName} (${d.fileType})`)
              .join('\n')}`
        : '';

    const dispatched = await dispatchOfficialGmail(ctx.token, {
      fromEmail,
      to: to.trim(),
      cc: cc?.trim(),
      subject: subject.trim(),
      bodyText: `${message.trim()}${driveLinksBlock}`,
      mode: effectiveMode,
      attachments,
    });

    const logEntry = {
      logId: `MAIL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      sender: fromEmail,
      requestedAlias: ctx.config.officialSenderEmail,
      recipient: to.trim(),
      cc: cc?.trim() || '',
      subject: subject.trim(),
      documentIds: docs.map((d) => d.documentId).join(', '),
      documentNames: docs.map((d) => d.originalFileName).join(', '),
      sentAt: new Date().toISOString(),
      status: dispatched.mode === 'draft' ? 'Draft Created' : 'Sent',
      errorMessage: '',
    };

    await appendSheetRow(ctx.token, ctx.spreadsheetId, 'Email_Sharing_Logs', logEntry);
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: dispatched.mode === 'draft' ? 'Create Email Draft' : 'Send Official Email',
      module: 'Email Sharing',
      targetRecordId: logEntry.logId,
      summary: `${logEntry.status} to ${to.trim()} — "${subject.trim()}"`,
      status: 'Success',
    });

    res.json({
      success: true,
      mode: dispatched.mode,
      gmailComposeUrl: dispatched.gmailComposeUrl,
      log: logEntry,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Email sharing failed.' });
  }
});

// ============================================================================
// ADMIN PANEL: MENUS, CATEGORIES, SEMESTERS, ACADEMIC YEARS, USERS, BACKUP & SYNC
// ============================================================================

app.post('/api/admin/categories', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const { parentModule, label } = req.body as { parentModule: string; label: string };
    if (!label?.trim() || !parentModule?.trim()) {
      return res.status(400).json({ error: 'Parent module and category label are required.' });
    }

    const cleanLabel = label.trim();
    const slug = cleanLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    // Automatically create matching Google Drive folder!
    let parentDriveId = ctx.folderMap['root'];
    if (parentModule === 'Meeting Management') parentDriveId = ctx.folderMap['01_Meetings'];
    else if (parentModule === 'Memorandum') parentDriveId = ctx.folderMap['02_Memorandum'];
    else if (parentModule === 'Staff & Coordination') parentDriveId = ctx.folderMap['03_Staff_and_Coordination'];
    else if (parentModule !== 'Root') {
      const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
      const parentCat = db.categories.find((c) => c.label === parentModule || c.categoryId === parentModule);
      if (parentCat?.driveFolderId) parentDriveId = parentCat.driveFolderId;
    }

    const driveFolderId = await findOrCreateFolder(ctx.token, parentDriveId, cleanLabel);
    if (parentModule === 'Staff & Coordination') {
      ctx.folderMap[`03_Staff_and_Coordination/${cleanLabel}`] = driveFolderId;
    }

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const siblings = db.categories.filter((c) => c.parentModule === parentModule);

    const newCat: CategoryRecord = {
      categoryId: `CAT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      parentModule,
      label: cleanLabel,
      slug,
      driveFolderId,
      sortOrder: siblings.length + 1,
      isSystemProtected: false,
      isEnabled: true,
      status: 'Active',
      updatedAt: new Date().toISOString(),
    };

    await appendSheetRow(ctx.token, ctx.spreadsheetId, 'Categories', newCat as unknown as Record<string, unknown>);
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Create Menu/Category',
      module: 'Administration',
      targetRecordId: newCat.categoryId,
      summary: `Created "${cleanLabel}" under ${parentModule} with synced Drive folder`,
      status: 'Success',
    });

    res.status(201).json(newCat);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to create category.' });
  }
});

app.put('/api/admin/categories/:id', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const { label, isEnabled, status, sortOrder } = req.body as Partial<CategoryRecord>;

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const existing = db.categories.find((c) => c.categoryId === id);
    if (!existing) return res.status(404).json({ error: 'Category not found.' });

    if (existing.isSystemProtected && (isEnabled === false || status === 'Archived')) {
      return res.status(400).json({
        error: `"${existing.label}" is a protected core system module and cannot be disabled or archived.`,
      });
    }

    // Rename Drive folder in-place (preserving immutable Folder ID & all document links!)
    if (label && label.trim() && label.trim() !== existing.label && existing.driveFolderId) {
      await renameDriveFolder(ctx.token, existing.driveFolderId, label.trim()).catch(() => {});
    }

    let updated: CategoryRecord | null = null;
    await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Categories', 'categoryId', id, (row) => {
      const next: CategoryRecord = {
        ...existing,
        label: label?.trim() || row.label,
        isEnabled: isEnabled !== undefined ? isEnabled : existing.isEnabled,
        status: status || existing.status,
        sortOrder: sortOrder !== undefined ? sortOrder : existing.sortOrder,
        updatedAt: new Date().toISOString(),
      };
      updated = next;
      return next as unknown as Record<string, unknown>;
    });

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Update Menu/Category',
      module: 'Administration',
      targetRecordId: id,
      summary: `Updated category "${existing.label}" -> "${label || existing.label}" (links preserved)`,
      status: 'Success',
    });

    res.json(updated);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update category.' });
  }
});

app.post('/api/admin/semesters', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const { name } = req.body as { name: string };
    if (!name?.trim()) return res.status(400).json({ error: 'Semester name is required.' });
    const clean = name.trim();

    // Auto-create semester subfolders inside Meetings (Faculty, EC, AC) and Memorandum!
    await Promise.all([
      findOrCreateFolder(ctx.token, ctx.folderMap['01_Meetings/Faculty Meeting'], clean).then((id) => {
        ctx.folderMap[`01_Meetings/Faculty Meeting/${clean}`] = id;
      }),
      findOrCreateFolder(ctx.token, ctx.folderMap['01_Meetings/EC Meeting'], clean).then((id) => {
        ctx.folderMap[`01_Meetings/EC Meeting/${clean}`] = id;
      }),
      findOrCreateFolder(ctx.token, ctx.folderMap['01_Meetings/AC Meeting'], clean).then((id) => {
        ctx.folderMap[`01_Meetings/AC Meeting/${clean}`] = id;
      }),
      findOrCreateFolder(ctx.token, ctx.folderMap['02_Memorandum'], clean).then((id) => {
        ctx.folderMap[`02_Memorandum/${clean}`] = id;
      }),
    ]);

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const sem: SemesterRecord = {
      semesterId: `SEM-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      name: clean,
      sortOrder: db.semesters.length + 1,
      isActive: true,
    };

    await appendSheetRow(ctx.token, ctx.spreadsheetId, 'Semesters', sem as unknown as Record<string, unknown>);
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Add Semester',
      module: 'Administration',
      targetRecordId: sem.semesterId,
      summary: `Added semester "${clean}" and created matching Drive subfolders`,
      status: 'Success',
    });

    res.status(201).json(sem);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to add semester.' });
  }
});

app.post('/api/admin/academic-years', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const { label, isCurrent } = req.body as { label: string; isCurrent?: boolean };
    if (!label?.trim()) return res.status(400).json({ error: 'Academic year label is required.' });

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const nextYears = db.academicYears.map((y) => ({
      ...y,
      isCurrent: isCurrent ? false : y.isCurrent,
    }));
    const newYear: AcademicYearRecord = {
      yearId: `AY-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
      label: label.trim(),
      isCurrent: Boolean(isCurrent),
      isActive: true,
    };
    nextYears.push(newYear);

    await overwriteSheetTable(
      ctx.token,
      ctx.spreadsheetId,
      'Academic_Years',
      nextYears as unknown as Record<string, unknown>[]
    );

    if (isCurrent) {
      ctx.config.currentAcademicYear = newYear.label;
      await persistConfigFile(ctx.token, ctx.folderMap['00_System/Configuration'], ctx.config);
    }

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Add Academic Year',
      module: 'Administration',
      targetRecordId: newYear.yearId,
      summary: `Added Academic Year ${newYear.label}`,
      status: 'Success',
    });

    res.status(201).json(newYear);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to add academic year.' });
  }
});

app.post('/api/admin/users', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const { email, fullName, role, department } = req.body as Partial<UserRecord>;
    if (!email?.trim() || !role) {
      return res.status(400).json({ error: 'Email address and role are required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    if (db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      return res.status(409).json({ error: `User ${cleanEmail} already exists.` });
    }

    const newUser: UserRecord = {
      userId: `USR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      email: cleanEmail,
      fullName: fullName?.trim() || cleanEmail.split('@')[0],
      role,
      department: department?.trim() || 'FSIT',
      status: 'Active',
      addedBy: ctx.email,
      createdAt: new Date().toISOString(),
      lastLoginAt: '',
    };

    await appendSheetRow(ctx.token, ctx.spreadsheetId, 'Users', newUser as unknown as Record<string, unknown>);
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Add User',
      module: 'User Management',
      targetRecordId: newUser.userId,
      summary: `Added ${newUser.email} as ${newUser.role}`,
      status: 'Success',
    });
    res.status(201).json(newUser);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to add user.' });
  }
});

app.put('/api/admin/users/:id', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const { role, status, department, fullName } = req.body as Partial<UserRecord>;

    let updated: UserRecord | null = null;
    const ok = await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Users', 'userId', id, (u) => {
      const next: UserRecord = {
        ...(u as unknown as UserRecord),
        role: role || (u.role as UserRole),
        status: status || (u.status as 'Active' | 'Disabled'),
        department: department !== undefined ? department : u.department,
        fullName: fullName !== undefined ? fullName : u.fullName,
      };
      updated = next;
      return next as unknown as Record<string, unknown>;
    });
    if (!ok || !updated) return res.status(404).json({ error: 'User not found.' });

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Update User',
      module: 'User Management',
      targetRecordId: id,
      summary: `Updated ${(updated as UserRecord).email} -> ${(updated as UserRecord).role} (${(updated as UserRecord).status})`,
      status: 'Success',
    });
    res.json(updated);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update user.' });
  }
});

app.post('/api/admin/backups/run', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const entry = await createDatedBackup(
      ctx.token,
      ctx.folderMap['00_System/Backup'],
      ctx.spreadsheetId,
      ctx.config,
      db
    );

    ctx.config.lastBackupAt = entry.createdTime;
    ctx.config.lastBackupStatus = 'Success';
    await persistConfigFile(ctx.token, ctx.folderMap['00_System/Configuration'], ctx.config);

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Run Backup',
      module: 'Backup & Recovery',
      targetRecordId: entry.folderId,
      summary: `Created dated backup "${entry.name}" in 00_System/Backup/`,
      status: 'Success',
    });
    res.status(201).json(entry);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Backup failed.' });
  }
});

app.post('/api/admin/backups/restore', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const { snapshotFileId } = req.body as { snapshotFileId?: string };
    if (!snapshotFileId) return res.status(400).json({ error: 'Backup snapshot file ID is required.' });

    const raw = await downloadDriveFileRaw(ctx.token, snapshotFileId);
    const parsed = JSON.parse(raw.buffer.toString('utf-8')) as {
      database?: Record<string, Record<string, unknown>[]>;
    };
    if (!parsed.database) {
      return res.status(400).json({ error: 'Invalid backup snapshot file format.' });
    }

    const restoreMap: Array<[string, string]> = [
      ['Meetings', 'meetings'],
      ['Memorandums', 'memorandums'],
      ['Staff_Records', 'staffRecords'],
      ['Categories', 'categories'],
      ['Semesters', 'semesters'],
      ['Academic_Years', 'academicYears'],
      ['Document_Metadata', 'documents'],
      ['Daily_Schedules', 'scheduleEvents'],
      ['WhatsApp_Recipients', 'whatsappRecipients'],
      ['WhatsApp_Notification_Logs', 'whatsappLogs'],
    ];

    for (const [sheetName, prop] of restoreMap) {
      const rows = parsed.database[prop];
      if (Array.isArray(rows)) {
        await overwriteSheetTable(ctx.token, ctx.spreadsheetId, sheetName, rows);
      }
    }

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Restore Backup',
      module: 'Backup & Recovery',
      targetRecordId: snapshotFileId,
      summary: `Restored metadata tables from backup snapshot ${snapshotFileId}`,
      status: 'Success',
    });
    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Backup restore failed.' });
  }
});

app.post('/api/admin/sync', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const activeSemesters = db.semesters.filter((s) => s.isActive).map((s) => s.name);
    const activeStaffCats = db.categories
      .filter((c) => c.parentModule === 'Staff & Coordination' && c.isEnabled && c.status === 'Active')
      .map((c) => c.label);

    const freshMap = await ensureWorkspaceFolderHierarchy(
      ctx.token,
      ctx.config.mainDriveFolderId,
      activeSemesters.length > 0 ? activeSemesters : DEFAULT_CONFIG.defaultSemesters,
      activeStaffCats.length > 0 ? activeStaffCats : ['Faculty', 'Administration', 'Supporting Staff']
    );

    ctx.config.folderMap = { ...ctx.config.folderMap, ...freshMap };
    await persistConfigFile(ctx.token, freshMap['00_System/Configuration'], ctx.config);

    // Scan Drive folders to detect any manually uploaded files not yet in Document_Metadata
    const knownDriveIds = new Set(db.documents.map((d) => d.driveFileId));
    const discoveredFiles: string[] = [];

    const foldersToScan: Array<{ key: string; module: string; sub: string; sem: string }> = [];
    for (const sem of activeSemesters) {
      foldersToScan.push(
        { key: `01_Meetings/Faculty Meeting/${sem}`, module: 'Meeting Management', sub: 'Faculty Meeting', sem },
        { key: `01_Meetings/EC Meeting/${sem}`, module: 'Meeting Management', sub: 'EC Meeting', sem },
        { key: `01_Meetings/AC Meeting/${sem}`, module: 'Meeting Management', sub: 'AC Meeting', sem },
        { key: `02_Memorandum/${sem}`, module: 'Memorandum', sub: 'Memorandum', sem }
      );
    }
    for (const cat of activeStaffCats) {
      foldersToScan.push({
        key: `03_Staff_and_Coordination/${cat}`,
        module: 'Staff & Coordination',
        sub: cat,
        sem: ctx.config.currentSemester,
      });
    }

    for (const target of foldersToScan) {
      const fId = freshMap[target.key];
      if (!fId) continue;
      const children = await listDriveFolderChildren(ctx.token, fId).catch(() => []);
      for (const file of children) {
        if (file.mimeType === 'application/vnd.google-apps.folder') continue;
        if (knownDriveIds.has(file.id)) continue;

        const docMeta: DocumentMetadata = {
          documentId: `DOC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          recordId: '',
          driveFileId: file.id,
          driveFolderId: fId,
          originalFileName: file.name,
          fileType: file.name.split('.').pop()?.toUpperCase() || 'FILE',
          fileSize: Number(file.size || 0),
          module: target.module,
          subcategory: target.sub,
          academicYear: ctx.config.currentAcademicYear,
          semester: target.sem,
          uploadDate: file.createdTime || new Date().toISOString(),
          uploadedBy: 'Drive Sync',
          updatedDate: new Date().toISOString(),
          keywords: 'Synced from Google Drive',
          ocrStatus: OCR_ELIGIBLE_MIME_TYPES.has(file.mimeType) ? 'Not Indexed' : 'Not Applicable',
          extractedTextSnippet: '',
          documentStatus: 'Active',
        };
        await appendSheetRow(
          ctx.token,
          ctx.spreadsheetId,
          'Document_Metadata',
          docMeta as unknown as Record<string, unknown>
        );
        discoveredFiles.push(file.name);
      }
    }

    delete cachedRuntimeConfigs[ctx.storageMode]; // Force fresh load on next call
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Drive/Sheets Sync',
      module: 'Backup & Recovery',
      targetRecordId: ctx.spreadsheetId,
      summary: `Verified folder tree (${Object.keys(freshMap).length} folders) and indexed ${discoveredFiles.length} new file(s)`,
      status: 'Success',
    });

    res.json({
      verifiedFolders: Object.keys(freshMap).length,
      discoveredCount: discoveredFiles.length,
      discoveredFiles,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Synchronization failed.' });
  }
});

app.put('/api/admin/config', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const patch = req.body as Partial<SystemConfig>;
    const updatedConfig: SystemConfig = {
      ...ctx.config,
      authorizedDomain: (patch.authorizedDomain || ctx.config.authorizedDomain).trim().toLowerCase(),
      officialSenderEmail: (patch.officialSenderEmail || ctx.config.officialSenderEmail).trim().toLowerCase(),
      adminAllowlist: Array.isArray(patch.adminAllowlist)
        ? patch.adminAllowlist.map((e) => e.trim().toLowerCase()).filter(Boolean)
        : ctx.config.adminAllowlist,
      currentAcademicYear: patch.currentAcademicYear || ctx.config.currentAcademicYear,
      currentSemester: patch.currentSemester || ctx.config.currentSemester,
    };

    await persistConfigFile(ctx.token, ctx.folderMap['00_System/Configuration'], updatedConfig);
    cachedRuntimeConfigs[ctx.storageMode] = {
      config: updatedConfig,
      spreadsheetId: ctx.spreadsheetId,
      folderMap: ctx.folderMap,
      updatedAt: Date.now(),
    };

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Update Configuration',
      module: 'System Configuration',
      targetRecordId: 'CONFIG',
      summary: `Updated institutional configuration (domain: ${updatedConfig.authorizedDomain}, sender: ${updatedConfig.officialSenderEmail})`,
      status: 'Success',
    });

    res.json(updatedConfig);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save configuration.' });
  }
});

app.get('/api/admin/apps-script-bundle', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const zipBuffer = await generateAppsScriptZipBuffer(ctx.config);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="FSIT_Dean_Office_AppsScript_Bundle.zip"');
    res.send(zipBuffer);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate Apps Script bundle.' });
  }
});

app.get('/api/admin/export-repository-zip', requireAuth, requireRole(['Administrator']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    if (ctx.storageMode !== 'local-server') {
      return res.status(400).json({
        error: 'Your files are already stored directly in Google Drive folder ' + ctx.config.mainDriveFolderId,
      });
    }
    const zipBuffer = await generateFullLocalRepositoryZipBuffer();
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="FSIT_Dean_Office_Repository_${new Date().toISOString().slice(0, 10)}.zip"`
    );
    res.send(zipBuffer);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to export repository ZIP.' });
  }
});

// ============================================================================
// DAILY SCHEDULES OF FSIT — GOOGLE CALENDAR SYNC & HYBRID WHATSAPP NOTIFICATIONS
// ============================================================================

app.get('/api/schedules', requireAuth, async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const range = String(req.query.range || 'today');
    const customDate = String(req.query.date || '');
    const todayStr = getDhakaDateString();

    let startDate = todayStr;
    let endDate = todayStr;
    if (range === 'tomorrow') {
      startDate = addDaysToDateString(todayStr, 1);
      endDate = startDate;
    } else if (range === 'week') {
      startDate = todayStr;
      endDate = addDaysToDateString(todayStr, 6);
    } else if (range === 'custom' && isValidDateString(customDate)) {
      startDate = customDate;
      endDate = customDate;
    }

    const activeCalendarId = req.query.calendarId
      ? validateCalendarId(String(req.query.calendarId))
      : ctx.config.calendarId || DEFAULT_CONFIG.calendarId;

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    let googleEvents: ScheduleEventRecord[] = [];
    let calendarSynced = false;
    let calendarError: string | undefined;
    let resolvedCalendarId = activeCalendarId;

    if (ctx.storageMode === 'google-workspace') {
      try {
        googleEvents = await listGoogleCalendarEvents(ctx.token, activeCalendarId, startDate, endDate);
        calendarSynced = true;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to reach Google Calendar.';
        if (activeCalendarId !== 'primary') {
          try {
            googleEvents = await listGoogleCalendarEvents(ctx.token, 'primary', startDate, endDate);
            calendarSynced = true;
            resolvedCalendarId = 'primary';
            calendarError = `Could not access "${activeCalendarId}" (${msg}). Showing your primary Google Calendar instead until "${activeCalendarId}" is shared with ${ctx.email}.`;
          } catch {
            calendarError = `Could not load Google Calendar "${activeCalendarId}": ${msg}. Confirm calendar sharing permissions or sign in again with Calendar access.`;
          }
        } else {
          calendarError = `Could not load Google Calendar "${activeCalendarId}": ${msg}. Sign in again with Calendar access.`;
        }
      }
    }

    const events = mergeCalendarAndPortalEvents(db.scheduleEvents, googleEvents, startDate, endDate);
    res.json({
      events,
      calendarSynced,
      activeCalendarId: resolvedCalendarId,
      calendarError,
      range,
      startDate,
      endDate,
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to load schedules.' });
  }
});

app.put('/api/schedules/settings', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const body = req.body as {
      calendarId?: string;
      morningSummaryTime?: string;
      beforeEventMinutes?: number;
    };

    const nextCalendarId = body.calendarId
      ? validateCalendarId(body.calendarId)
      : ctx.config.calendarId || DEFAULT_CONFIG.calendarId;

    const nextMorningTime = body.morningSummaryTime
      ? String(body.morningSummaryTime).trim()
      : ctx.config.morningSummaryTime || DEFAULT_CONFIG.morningSummaryTime;

    if (!isValidTimeString(nextMorningTime)) {
      return res.status(400).json({ error: 'Morning summary time must be in HH:mm format (e.g., 08:30).' });
    }

    const nextLead =
      body.beforeEventMinutes !== undefined
        ? Number(body.beforeEventMinutes)
        : Number(ctx.config.beforeEventMinutes || DEFAULT_CONFIG.beforeEventMinutes);
    if (!Number.isFinite(nextLead) || nextLead < 5 || nextLead > 240) {
      return res.status(400).json({ error: 'Before-event reminder time must be between 5 and 240 minutes.' });
    }

    const updatedConfig: SystemConfig = {
      ...ctx.config,
      calendarId: nextCalendarId,
      timezone: 'Asia/Dhaka',
      morningSummaryTime: nextMorningTime,
      beforeEventMinutes: Math.round(nextLead),
    };

    await persistConfigFile(ctx.token, ctx.folderMap['00_System/Configuration'], updatedConfig);
    cachedRuntimeConfigs[ctx.storageMode] = {
      config: updatedConfig,
      spreadsheetId: ctx.spreadsheetId,
      folderMap: ctx.folderMap,
      updatedAt: Date.now(),
    };

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Update Schedule Settings',
      module: 'Daily Schedules of FSIT',
      targetRecordId: 'SCHEDULE-CFG',
      summary: `Calendar: ${nextCalendarId}, Morning Summary: ${nextMorningTime}, Alert Lead: ${Math.round(nextLead)}m`,
      status: 'Success',
    });

    res.json(updatedConfig);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update schedule settings.' });
  }
});

app.post('/api/schedules', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const body = req.body as Partial<ScheduleEventRecord> & { syncToGoogleCalendar?: boolean };

    const title = String(body.title || '').trim();
    const eventDate = String(body.eventDate || getDhakaDateString()).trim();
    const allDay = Boolean(body.allDay);
    const startTime = allDay ? '' : String(body.startTime || '10:00').trim();
    const endTime = allDay ? '' : String(body.endTime || '11:00').trim();
    const venue = String(body.venue || '').trim();
    const category = String(body.category || 'Meeting').trim();
    const notes = String(body.notes || '').trim();
    const calendarId = validateCalendarId(body.calendarId || ctx.config.calendarId || DEFAULT_CONFIG.calendarId);
    const syncRequested = body.syncToGoogleCalendar !== false;

    if (!title) {
      return res.status(400).json({ error: 'Schedule event title is required.' });
    }
    if (!isValidDateString(eventDate)) {
      return res.status(400).json({ error: 'Event date must be in YYYY-MM-DD format.' });
    }
    if (!allDay && (!isValidTimeString(startTime) || (endTime && !isValidTimeString(endTime)))) {
      return res.status(400).json({ error: 'Start and end time must be valid HH:mm times.' });
    }

    let googleEventId = '';
    let htmlLink = '';
    let source: ScheduleEventRecord['source'] = 'portal';
    let calendarSynced = false;
    let calendarWarning: string | undefined;

    if (syncRequested && ctx.storageMode === 'google-workspace') {
      try {
        const created = await createGoogleCalendarEvent(ctx.token, calendarId, {
          title,
          eventDate,
          startTime,
          endTime,
          allDay,
          venue,
          category,
          notes,
        });
        googleEventId = created.googleEventId;
        htmlLink = created.htmlLink;
        source = 'synced';
        calendarSynced = true;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Google Calendar write failed.';
        calendarWarning = `Saved in portal, but could not push to Google Calendar (${calendarId}): ${msg}`;
      }
    }

    if (!htmlLink) {
      htmlLink = buildGoogleCalendarTemplateLink({
        title,
        eventDate,
        startTime,
        endTime,
        allDay,
        venue,
        notes,
        calendarId,
      });
    }

    const now = new Date().toISOString();
    const record: ScheduleEventRecord = {
      scheduleId: `SCH-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      googleEventId,
      calendarId,
      title,
      eventDate,
      startTime,
      endTime,
      allDay,
      venue,
      category,
      notes,
      source,
      htmlLink,
      recordStatus: 'Active',
      createdBy: ctx.email,
      createdAt: now,
      updatedAt: now,
    };

    await appendSheetRow(ctx.token, ctx.spreadsheetId, 'Daily_Schedules', record as unknown as Record<string, unknown>);
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Create Schedule Event',
      module: 'Daily Schedules of FSIT',
      targetRecordId: record.scheduleId,
      summary: `Scheduled "${record.title}" on ${record.eventDate}${calendarSynced ? ' (synced to Google Calendar)' : ''}`,
      status: 'Success',
    });

    res.status(201).json({ event: record, calendarSynced, calendarWarning });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create schedule event.' });
  }
});

app.put('/api/schedules/:id', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const body = req.body as Partial<ScheduleEventRecord>;

    const title = body.title !== undefined ? String(body.title).trim() : '';
    const eventDate = body.eventDate !== undefined ? String(body.eventDate).trim() : '';
    const allDay = Boolean(body.allDay);
    const startTime = allDay ? '' : String(body.startTime || '10:00').trim();
    const endTime = allDay ? '' : String(body.endTime || '11:00').trim();
    const venue = String(body.venue || '').trim();
    const category = String(body.category || 'Meeting').trim();
    const notes = String(body.notes || '').trim();
    const activeCalendarId = validateCalendarId(
      body.calendarId || ctx.config.calendarId || DEFAULT_CONFIG.calendarId
    );

    if (!title) return res.status(400).json({ error: 'Schedule event title is required.' });
    if (!isValidDateString(eventDate)) return res.status(400).json({ error: 'Valid YYYY-MM-DD event date is required.' });
    if (!allDay && (!isValidTimeString(startTime) || (endTime && !isValidTimeString(endTime)))) {
      return res.status(400).json({ error: 'Valid HH:mm start and end times are required.' });
    }

    // Direct update of a Google-Calendar-originated event
    if (id.startsWith('GCAL-')) {
      const googleEventId = id.slice(5);
      if (ctx.storageMode !== 'google-workspace') {
        return res.status(400).json({
          error: 'Sign in with Google Workspace to edit events created directly in Google Calendar.',
        });
      }
      const patched = await updateGoogleCalendarEvent(ctx.token, activeCalendarId, googleEventId, {
        title,
        eventDate,
        startTime,
        endTime,
        allDay,
        venue,
        category,
        notes,
      });
      await logActivity(ctx.token, ctx.spreadsheetId, {
        userEmail: ctx.email,
        userRole: ctx.user.role,
        action: 'Update Google Calendar Event',
        module: 'Daily Schedules of FSIT',
        targetRecordId: id,
        summary: `Updated Google Calendar event "${title}" (${eventDate})`,
        status: 'Success',
      });
      return res.json({
        event: {
          scheduleId: id,
          googleEventId: patched.googleEventId,
          calendarId: activeCalendarId,
          title,
          eventDate,
          startTime,
          endTime,
          allDay,
          venue,
          category,
          notes,
          source: 'google-calendar',
          htmlLink: patched.htmlLink,
          recordStatus: 'Active',
          createdBy: ctx.email,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } satisfies ScheduleEventRecord,
        calendarSynced: true,
      });
    }

    let updated: ScheduleEventRecord | null = null;
    let linkedGoogleId = '';
    let linkedCalId = activeCalendarId;

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const existingRow = db.scheduleEvents.find((s) => s.scheduleId === id);
    if (!existingRow) {
      return res.status(404).json({ error: 'Schedule event not found.' });
    }
    linkedGoogleId = existingRow.googleEventId || '';
    linkedCalId = existingRow.calendarId || activeCalendarId;

    let calendarSynced = false;
    let calendarWarning: string | undefined;
    let nextHtmlLink = existingRow.htmlLink;

    if (linkedGoogleId && ctx.storageMode === 'google-workspace') {
      try {
        const patched = await updateGoogleCalendarEvent(ctx.token, linkedCalId, linkedGoogleId, {
          title,
          eventDate,
          startTime,
          endTime,
          allDay,
          venue,
          category,
          notes,
        });
        nextHtmlLink = patched.htmlLink || nextHtmlLink;
        calendarSynced = true;
      } catch (err: unknown) {
        calendarWarning = `Updated in portal, but Google Calendar patch failed: ${
          err instanceof Error ? err.message : 'Unknown error'
        }`;
      }
    } else if (!linkedGoogleId) {
      nextHtmlLink = buildGoogleCalendarTemplateLink({
        title,
        eventDate,
        startTime,
        endTime,
        allDay,
        venue,
        notes,
        calendarId: linkedCalId,
      });
    }

    const ok = await updateSheetRowById(
      ctx.token,
      ctx.spreadsheetId,
      'Daily_Schedules',
      'scheduleId',
      id,
      (existing) => {
        const merged: ScheduleEventRecord = {
          ...(existing as unknown as ScheduleEventRecord),
          scheduleId: id,
          title,
          eventDate,
          startTime,
          endTime,
          allDay,
          venue,
          category,
          notes,
          htmlLink: nextHtmlLink,
          updatedAt: new Date().toISOString(),
        };
        updated = merged;
        return merged as unknown as Record<string, unknown>;
      }
    );

    if (!ok || !updated) return res.status(404).json({ error: 'Schedule event not found.' });

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Update Schedule Event',
      module: 'Daily Schedules of FSIT',
      targetRecordId: id,
      summary: `Updated schedule "${title}" (${eventDate})`,
      status: 'Success',
    });

    res.json({ event: updated, calendarSynced, calendarWarning });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update schedule event.' });
  }
});

app.delete('/api/schedules/:id', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const calIdParam = req.query.calendarId
      ? validateCalendarId(String(req.query.calendarId))
      : ctx.config.calendarId || DEFAULT_CONFIG.calendarId;

    if (id.startsWith('GCAL-')) {
      const googleEventId = id.slice(5);
      if (ctx.storageMode !== 'google-workspace') {
        return res.status(400).json({
          error: 'Sign in with Google Workspace to remove events directly from Google Calendar.',
        });
      }
      await deleteGoogleCalendarEvent(ctx.token, calIdParam, googleEventId);
      await logActivity(ctx.token, ctx.spreadsheetId, {
        userEmail: ctx.email,
        userRole: ctx.user.role,
        action: 'Delete Google Calendar Event',
        module: 'Daily Schedules of FSIT',
        targetRecordId: id,
        summary: `Deleted Google Calendar event ${googleEventId} from ${calIdParam}`,
        status: 'Success',
      });
      return res.json({ success: true, calendarDeleted: true });
    }

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const existing = db.scheduleEvents.find((s) => s.scheduleId === id);
    if (!existing) return res.status(404).json({ error: 'Schedule event not found.' });

    let calendarDeleted = false;
    if (existing.googleEventId && ctx.storageMode === 'google-workspace') {
      await deleteGoogleCalendarEvent(
        ctx.token,
        existing.calendarId || calIdParam,
        existing.googleEventId
      ).catch(() => {});
      calendarDeleted = true;
    }

    await updateSheetRowById(ctx.token, ctx.spreadsheetId, 'Daily_Schedules', 'scheduleId', id, (row) => ({
      ...row,
      recordStatus: 'Archived',
      updatedAt: new Date().toISOString(),
    }));

    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Remove Schedule Event',
      module: 'Daily Schedules of FSIT',
      targetRecordId: id,
      summary: `Removed schedule "${existing.title}" (${existing.eventDate})${
        calendarDeleted ? ' and deleted from Google Calendar' : ''
      }`,
      status: 'Success',
    });

    res.json({ success: true, calendarDeleted });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to remove schedule event.' });
  }
});

app.post('/api/whatsapp/recipients', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const body = req.body as Partial<WhatsAppRecipient>;
    const name = String(body.name || '').trim();
    const roleTitle = String(body.roleTitle || '').trim();
    if (!name) return res.status(400).json({ error: 'Recipient name is required.' });

    const phoneCheck = normalizeWhatsAppPhone(String(body.phone || ''));
    if (!phoneCheck.valid) {
      return res.status(400).json({ error: phoneCheck.error || 'Invalid WhatsApp phone number.' });
    }

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    if (db.whatsappRecipients.some((r) => r.phone === phoneCheck.normalized)) {
      return res.status(409).json({ error: `WhatsApp number ${phoneCheck.normalized} is already saved.` });
    }

    const recipient: WhatsAppRecipient = {
      recipientId: `WA-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      name,
      roleTitle: roleTitle || 'FSIT Officer',
      phone: phoneCheck.normalized,
      receiveMorningSummary: body.receiveMorningSummary !== false,
      receiveBeforeEventAlert: body.receiveBeforeEventAlert !== false,
      isActive: true,
      addedBy: ctx.email,
      createdAt: new Date().toISOString(),
    };

    await appendSheetRow(
      ctx.token,
      ctx.spreadsheetId,
      'WhatsApp_Recipients',
      recipient as unknown as Record<string, unknown>
    );
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Add WhatsApp Recipient',
      module: 'Daily Schedules of FSIT',
      targetRecordId: recipient.recipientId,
      summary: `Added WhatsApp recipient ${recipient.name} (${recipient.phone})`,
      status: 'Success',
    });

    res.status(201).json(recipient);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to add WhatsApp recipient.' });
  }
});

app.put('/api/whatsapp/recipients/:id', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const body = req.body as Partial<WhatsAppRecipient>;

    let normalizedPhone: string | undefined;
    if (body.phone !== undefined) {
      const check = normalizeWhatsAppPhone(String(body.phone));
      if (!check.valid) return res.status(400).json({ error: check.error || 'Invalid WhatsApp phone number.' });
      normalizedPhone = check.normalized;
    }

    let updated: WhatsAppRecipient | null = null;
    const ok = await updateSheetRowById(
      ctx.token,
      ctx.spreadsheetId,
      'WhatsApp_Recipients',
      'recipientId',
      id,
      (existing) => {
        const merged: WhatsAppRecipient = {
          recipientId: id,
          name: body.name !== undefined ? String(body.name).trim() || existing.name : existing.name,
          roleTitle: body.roleTitle !== undefined ? String(body.roleTitle).trim() : existing.roleTitle,
          phone: normalizedPhone || existing.phone,
          receiveMorningSummary:
            body.receiveMorningSummary !== undefined
              ? Boolean(body.receiveMorningSummary)
              : existing.receiveMorningSummary !== 'false',
          receiveBeforeEventAlert:
            body.receiveBeforeEventAlert !== undefined
              ? Boolean(body.receiveBeforeEventAlert)
              : existing.receiveBeforeEventAlert !== 'false',
          isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive !== 'false',
          addedBy: existing.addedBy,
          createdAt: existing.createdAt,
        };
        updated = merged;
        return merged as unknown as Record<string, unknown>;
      }
    );

    if (!ok || !updated) return res.status(404).json({ error: 'WhatsApp recipient not found.' });
    res.json(updated);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update WhatsApp recipient.' });
  }
});

app.delete('/api/whatsapp/recipients/:id', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const id = req.params.id;
    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    const target = db.whatsappRecipients.find((r) => r.recipientId === id);
    if (!target) return res.status(404).json({ error: 'WhatsApp recipient not found.' });

    const remaining = db.whatsappRecipients.filter((r) => r.recipientId !== id);
    await overwriteSheetTable(
      ctx.token,
      ctx.spreadsheetId,
      'WhatsApp_Recipients',
      remaining as unknown as Record<string, unknown>[]
    );
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: 'Remove WhatsApp Recipient',
      module: 'Daily Schedules of FSIT',
      targetRecordId: id,
      summary: `Removed WhatsApp recipient ${target.name} (${target.phone})`,
      status: 'Success',
    });

    res.json({ success: true });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to remove WhatsApp recipient.' });
  }
});

app.post('/api/whatsapp/notify', requireAuth, requireRole(['Administrator', 'Editor']), async (req, res) => {
  try {
    const ctx = req.authCtx!;
    const body = req.body as {
      triggerType?: 'Morning Summary' | 'Before-Event Alert' | 'Manual Broadcast';
      scheduleDate?: string;
      eventId?: string;
      recipientIds?: string[];
      customMessage?: string;
      deliveryMode?: 'links' | 'auto-api';
    };

    const triggerType = body.triggerType || 'Morning Summary';
    const scheduleDate =
      body.scheduleDate && isValidDateString(body.scheduleDate)
        ? body.scheduleDate
        : getDhakaDateString();
    const deliveryMode = body.deliveryMode === 'auto-api' ? 'auto-api' : 'links';
    const activeCalendarId = ctx.config.calendarId || DEFAULT_CONFIG.calendarId;

    const db = await readAllDatabaseSheets(ctx.token, ctx.spreadsheetId);
    let googleEvents: ScheduleEventRecord[] = [];
    if (ctx.storageMode === 'google-workspace') {
      googleEvents = await listGoogleCalendarEvents(
        ctx.token,
        activeCalendarId,
        scheduleDate,
        scheduleDate
      ).catch(() => []);
    }

    const mergedDayEvents = mergeCalendarAndPortalEvents(
      db.scheduleEvents,
      googleEvents,
      scheduleDate,
      scheduleDate
    );

    const targetEvent = body.eventId
      ? mergedDayEvents.find((e) => e.scheduleId === body.eventId || e.googleEventId === body.eventId)
      : undefined;

    const messageText =
      body.customMessage && body.customMessage.trim()
        ? body.customMessage.trim()
        : formatScheduleWhatsAppMessage({
            triggerType,
            scheduleDate,
            events: mergedDayEvents,
            targetEvent,
            beforeEventMinutes: ctx.config.beforeEventMinutes || DEFAULT_CONFIG.beforeEventMinutes,
            calendarId: activeCalendarId,
          });

    let targetRecipients = db.whatsappRecipients.filter((r) => r.isActive);
    if (Array.isArray(body.recipientIds) && body.recipientIds.length > 0) {
      const idSet = new Set(body.recipientIds);
      targetRecipients = targetRecipients.filter((r) => idSet.has(r.recipientId));
    } else if (triggerType === 'Morning Summary') {
      targetRecipients = targetRecipients.filter((r) => r.receiveMorningSummary);
    } else if (triggerType === 'Before-Event Alert') {
      targetRecipients = targetRecipients.filter((r) => r.receiveBeforeEventAlert);
    }

    if (targetRecipients.length === 0) {
      return res.status(400).json({
        error: 'No active WhatsApp recipients matched. Please add at least one WhatsApp number first.',
      });
    }

    const whatsappLinks = buildWhatsAppLinksForRecipients(targetRecipients, messageText);
    const apiConfigured = isWhatsAppCloudApiConfigured();
    const apiResults: Array<{
      recipientId: string;
      name: string;
      phone: string;
      ok: boolean;
      messageId?: string;
      error?: string;
    }> = [];

    let logStatus: WhatsAppNotificationLog['status'] = 'Prepared';
    let logMethod: WhatsAppNotificationLog['deliveryMethod'] = 'WhatsApp Web Link';
    let errorSummary = '';

    if (deliveryMode === 'auto-api') {
      logMethod = 'WhatsApp Cloud API';
      if (!apiConfigured) {
        return res.status(400).json({
          error:
            'Automated WhatsApp Cloud API credentials are not configured on the server yet. Use the 1-click WhatsApp links or set WHATSAPP_CLOUD_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in server environment variables.',
          whatsappLinks,
          messageText,
          apiConfigured: false,
        });
      }

      for (const recipient of targetRecipients) {
        const result = await sendWhatsAppCloudMessage(recipient.phone, messageText);
        apiResults.push({
          recipientId: recipient.recipientId,
          name: recipient.name,
          phone: recipient.phone,
          ...result,
        });
      }

      const okCount = apiResults.filter((r) => r.ok).length;
      if (okCount === apiResults.length) {
        logStatus = 'Sent';
      } else if (okCount > 0) {
        logStatus = 'Partial';
        errorSummary = apiResults
          .filter((r) => !r.ok)
          .map((r) => `${r.name}: ${r.error}`)
          .join('; ');
      } else {
        logStatus = 'Failed';
        errorSummary = apiResults[0]?.error || 'WhatsApp Cloud API send failed.';
      }
    }

    const logEntry: WhatsAppNotificationLog = {
      logId: `WAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      sentAt: new Date().toISOString(),
      triggerType,
      scheduleDate,
      recipientCount: targetRecipients.length,
      recipientsSummary: targetRecipients.map((r) => `${r.name} (${r.phone})`).join(', '),
      deliveryMethod: logMethod,
      messagePreview: messageText.slice(0, 220),
      status: logStatus,
      errorMessage: errorSummary,
    };

    await appendSheetRow(
      ctx.token,
      ctx.spreadsheetId,
      'WhatsApp_Notification_Logs',
      logEntry as unknown as Record<string, unknown>
    );
    await logActivity(ctx.token, ctx.spreadsheetId, {
      userEmail: ctx.email,
      userRole: ctx.user.role,
      action: deliveryMode === 'auto-api' ? 'Send WhatsApp Notification' : 'Prepare WhatsApp Links',
      module: 'Daily Schedules of FSIT',
      targetRecordId: logEntry.logId,
      summary: `${triggerType} for ${scheduleDate} -> ${targetRecipients.length} recipient(s) (${logStatus})`,
      status: logStatus === 'Failed' ? 'Failed' : 'Success',
    });

    res.json({
      messageText,
      whatsappLinks,
      apiResults,
      log: logEntry,
      apiConfigured,
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to prepare WhatsApp notification.' });
  }
});

// ============================================================================
// OPTIONAL AUTOMATED BACKGROUND WHATSAPP SCHEDULER (WHEN CLOUD API ENV SET)
// ============================================================================

const autoDispatchedKeys = new Set<string>();

function startAutomatedWhatsAppScheduler() {
  if (!isWhatsAppCloudApiConfigured()) return;

  setInterval(async () => {
    try {
      const today = getDhakaDateString();
      const nowHHMM = getDhakaTimeHHMM();
      const [nowH, nowM] = nowHHMM.split(':').map(Number);
      const nowTotalMin = nowH * 60 + nowM;

      const probeToken = issueLocalSessionToken(DEFAULT_CONFIG.officialSenderEmail, 'FSIT Auto Scheduler');
      const runtime = await resolveWorkspaceContext(probeToken);
      const db = await readAllDatabaseSheets(probeToken, runtime.spreadsheetId);

      const morningTime = runtime.config.morningSummaryTime || DEFAULT_CONFIG.morningSummaryTime;
      const leadMin = Number(runtime.config.beforeEventMinutes || DEFAULT_CONFIG.beforeEventMinutes);
      const calendarId = runtime.config.calendarId || DEFAULT_CONFIG.calendarId;
      const todayEvents = db.scheduleEvents.filter((e) => e.recordStatus === 'Active' && e.eventDate === today);

      // 1. Morning Daily Summary trigger
      const morningKey = `${today}:morning`;
      if (nowHHMM === morningTime && !autoDispatchedKeys.has(morningKey)) {
        const recipients = db.whatsappRecipients.filter((r) => r.isActive && r.receiveMorningSummary);
        if (recipients.length > 0) {
          autoDispatchedKeys.add(morningKey);
          const msg = formatScheduleWhatsAppMessage({
            triggerType: 'Morning Summary',
            scheduleDate: today,
            events: todayEvents,
            calendarId,
          });
          let sentOk = 0;
          for (const r of recipients) {
            const res = await sendWhatsAppCloudMessage(r.phone, msg);
            if (res.ok) sentOk += 1;
          }
          await appendSheetRow(probeToken, runtime.spreadsheetId, 'WhatsApp_Notification_Logs', {
            logId: `WAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
            sentAt: new Date().toISOString(),
            triggerType: 'Morning Summary',
            scheduleDate: today,
            recipientCount: recipients.length,
            recipientsSummary: recipients.map((r) => `${r.name} (${r.phone})`).join(', '),
            deliveryMethod: 'WhatsApp Cloud API',
            messagePreview: msg.slice(0, 220),
            status: sentOk === recipients.length ? 'Sent' : sentOk > 0 ? 'Partial' : 'Failed',
            errorMessage: '',
          });
        }
      }

      // 2. Before-Event Alert trigger
      const alertRecipients = db.whatsappRecipients.filter((r) => r.isActive && r.receiveBeforeEventAlert);
      if (alertRecipients.length > 0) {
        for (const ev of todayEvents) {
          if (ev.allDay || !ev.startTime) continue;
          const [eh, em] = ev.startTime.split(':').map(Number);
          const diff = eh * 60 + em - nowTotalMin;
          const evKey = `${today}:event:${ev.scheduleId}`;
          if (diff >= Math.max(0, leadMin - 2) && diff <= leadMin + 2 && !autoDispatchedKeys.has(evKey)) {
            autoDispatchedKeys.add(evKey);
            const msg = formatScheduleWhatsAppMessage({
              triggerType: 'Before-Event Alert',
              scheduleDate: today,
              events: todayEvents,
              targetEvent: ev,
              beforeEventMinutes: leadMin,
              calendarId,
            });
            let sentOk = 0;
            for (const r of alertRecipients) {
              const res = await sendWhatsAppCloudMessage(r.phone, msg);
              if (res.ok) sentOk += 1;
            }
            await appendSheetRow(probeToken, runtime.spreadsheetId, 'WhatsApp_Notification_Logs', {
              logId: `WAL-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
              sentAt: new Date().toISOString(),
              triggerType: 'Before-Event Alert',
              scheduleDate: today,
              recipientCount: alertRecipients.length,
              recipientsSummary: alertRecipients.map((r) => `${r.name} (${r.phone})`).join(', '),
              deliveryMethod: 'WhatsApp Cloud API',
              messagePreview: msg.slice(0, 220),
              status: sentOk === alertRecipients.length ? 'Sent' : sentOk > 0 ? 'Partial' : 'Failed',
              errorMessage: '',
            });
          }
        }
      }
    } catch (err) {
      console.error('Automated WhatsApp scheduler tick error:', err);
    }
  }, 60 * 1000);
}

// ============================================================================
// VITE DEV / STATIC PRODUCTION SERVER
// ============================================================================

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  const distDir = path.resolve(process.cwd(), 'dist');
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production' && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  startAutomatedWhatsAppScheduler();

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Dean Office Management System – FSIT listening on http://localhost:${PORT}`);
  });
}

startServer();
