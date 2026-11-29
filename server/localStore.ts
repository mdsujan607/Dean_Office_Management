import crypto from 'crypto';
import fs from 'fs';
import JSZip from 'jszip';
import path from 'path';
import { DEFAULT_CONFIG, SHEET_SCHEMAS } from './config.ts';
import type {
  AcademicYearRecord,
  ActivityLog,
  BackupEntry,
  CategoryRecord,
  DocumentMetadata,
  EmailSharingLog,
  GmailAliasStatus,
  MeetingRecord,
  MemorandumRecord,
  ScheduleEventRecord,
  SemesterRecord,
  StaffRecord,
  SystemConfig,
  UserRecord,
  WhatsAppNotificationLog,
  WhatsAppRecipient,
} from '../src/types.ts';

const DATA_ROOT = path.resolve(process.cwd(), '.fsit-data');
const REPO_ROOT = path.join(DATA_ROOT, 'Dean Office Management – FSIT');
const INDEX_FILE = path.join(DATA_ROOT, 'repository_index.json');
const SECRET_FILE = path.join(DATA_ROOT, '.session_secret');
const LOCAL_SPREADSHEET_ID = 'LOCAL_FSIT_MASTER_DB';

interface LocalFolderMeta {
  id: string;
  name: string;
  parentId: string;
  relPath: string;
  createdTime: string;
}

interface LocalFileMeta {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  parentId: string;
  relPath: string;
  createdTime: string;
}

interface LocalIndex {
  folders: Record<string, LocalFolderMeta>;
  files: Record<string, LocalFileMeta>;
}

interface LocalDatabaseTables {
  Users: Record<string, string>[];
  Meetings: Record<string, string>[];
  Memorandums: Record<string, string>[];
  Staff_Records: Record<string, string>[];
  Categories: Record<string, string>[];
  Semesters: Record<string, string>[];
  Academic_Years: Record<string, string>[];
  Document_Metadata: Record<string, string>[];
  Email_Sharing_Logs: Record<string, string>[];
  Activity_Logs: Record<string, string>[];
  Daily_Schedules: Record<string, string>[];
  WhatsApp_Recipients: Record<string, string>[];
  WhatsApp_Notification_Logs: Record<string, string>[];
}

// Serialized write lock for local JSON persistence
let localWriteChain: Promise<unknown> = Promise.resolve();
function withLocalLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = localWriteChain.then(fn, fn);
  localWriteChain = next.catch(() => {});
  return next;
}

function ensureDir(dirPath: string) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function sanitizeSegment(segment: string): string {
  const cleaned = segment
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.\./g, '_')
    .trim();
  return cleaned || 'untitled';
}

function resolveSafeRepoPath(relPath: string): string {
  const full = path.resolve(REPO_ROOT, relPath);
  if (!full.startsWith(REPO_ROOT + path.sep) && full !== REPO_ROOT) {
    throw new Error('Invalid repository path.');
  }
  return full;
}

// ============================================================================
// SIGNED LOCAL SESSION TOKENS & INLINE PREVIEW TOKENS (NO HARDCODED SECRETS)
// ============================================================================

let cachedSessionSecret: string | null = null;

function getSessionSecret(): string {
  if (cachedSessionSecret) return cachedSessionSecret;
  if (process.env.LOCAL_SESSION_SECRET && process.env.LOCAL_SESSION_SECRET.length >= 16) {
    cachedSessionSecret = process.env.LOCAL_SESSION_SECRET;
    return cachedSessionSecret;
  }
  ensureDir(DATA_ROOT);
  if (fs.existsSync(SECRET_FILE)) {
    const existing = fs.readFileSync(SECRET_FILE, 'utf-8').trim();
    if (existing.length >= 32) {
      cachedSessionSecret = existing;
      return cachedSessionSecret;
    }
  }
  const fresh = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, fresh, { mode: 0o600 });
  cachedSessionSecret = fresh;
  return cachedSessionSecret;
}

export function isLocalSessionToken(token: string): boolean {
  return typeof token === 'string' && token.startsWith('local.');
}

export function issueLocalSessionToken(email: string, name: string): string {
  const payloadObj = {
    email: email.trim().toLowerCase(),
    name: name.trim() || email.split('@')[0],
    iat: Date.now(),
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('hex');
  return `local.${payloadB64}.${sig}`;
}

export function verifyLocalSessionToken(token: string): {
  email: string;
  name: string;
  verifiedAt: number;
} {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'local') {
    const err = new Error('Invalid institutional session token. Please sign in again.') as Error & { status?: number };
    err.status = 401;
    throw err;
  }
  const [, payloadB64, sigHex] = parts;
  const expectedHex = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('hex');
  const sigBuf = Buffer.from(sigHex, 'hex');
  const expBuf = Buffer.from(expectedHex, 'hex');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    const err = new Error('Session signature invalid. Please sign in again.') as Error & { status?: number };
    err.status = 401;
    throw err;
  }
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
    email?: string;
    name?: string;
    exp?: number;
  };
  if (!payload.email || !payload.exp || Date.now() > payload.exp) {
    const err = new Error('Institutional session expired. Please sign in again.') as Error & { status?: number };
    err.status = 401;
    throw err;
  }
  return {
    email: payload.email.toLowerCase(),
    name: payload.name || payload.email.split('@')[0],
    verifiedAt: Date.now(),
  };
}

export function signInlinePreviewUrl(fileId: string): string {
  const exp = Date.now() + 4 * 60 * 60 * 1000;
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`inline:${fileId}:${exp}`)
    .digest('hex');
  return `/api/documents/${encodeURIComponent(fileId)}/inline?exp=${exp}&sig=${sig}`;
}

export function verifyInlinePreviewSignature(fileId: string, expStr: string, sigHex: string): boolean {
  const exp = Number(expStr);
  if (!exp || Date.now() > exp || !sigHex) return false;
  const expectedHex = crypto
    .createHmac('sha256', getSessionSecret())
    .update(`inline:${fileId}:${exp}`)
    .digest('hex');
  try {
    const sigBuf = Buffer.from(sigHex, 'hex');
    const expBuf = Buffer.from(expectedHex, 'hex');
    return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    return false;
  }
}

// ============================================================================
// LOCAL INDEX & FILESYSTEM MIRROR
// ============================================================================

function loadIndex(): LocalIndex {
  ensureDir(DATA_ROOT);
  ensureDir(REPO_ROOT);
  if (fs.existsSync(INDEX_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(INDEX_FILE, 'utf-8')) as LocalIndex;
    } catch {
      // fall through
    }
  }
  const initial: LocalIndex = { folders: {}, files: {} };
  fs.writeFileSync(INDEX_FILE, JSON.stringify(initial, null, 2), 'utf-8');
  return initial;
}

function saveIndex(index: LocalIndex) {
  ensureDir(DATA_ROOT);
  fs.writeFileSync(INDEX_FILE, JSON.stringify(index, null, 2), 'utf-8');
}

function findOrCreateLocalFolderSync(parentId: string, folderName: string): string {
  const index = loadIndex();
  const cleanName = sanitizeSegment(folderName);

  const existing = Object.values(index.folders).find(
    (f) => f.parentId === parentId && f.name.toLowerCase() === cleanName.toLowerCase()
  );
  if (existing) {
    ensureDir(resolveSafeRepoPath(existing.relPath));
    return existing.id;
  }

  let relPath = '';
  if (parentId === 'ROOT_PARENT') {
    relPath = '';
  } else {
    const parentFolder = index.folders[parentId];
    relPath = parentFolder ? path.join(parentFolder.relPath, cleanName) : cleanName;
  }

  const fullPath = resolveSafeRepoPath(relPath);
  ensureDir(fullPath);

  const id = `LF-${crypto.createHash('sha1').update(`${parentId}/${cleanName}`).digest('hex').slice(0, 12)}`;
  index.folders[id] = {
    id,
    name: cleanName,
    parentId,
    relPath,
    createdTime: new Date().toISOString(),
  };
  saveIndex(index);
  return id;
}

export async function localFindOrCreateFolder(parentId: string, folderName: string): Promise<string> {
  return withLocalLock(async () => findOrCreateLocalFolderSync(parentId, folderName));
}

export async function localRenameFolder(folderId: string, newName: string): Promise<void> {
  return withLocalLock(async () => {
    const index = loadIndex();
    const target = index.folders[folderId];
    if (!target) return;
    const cleanNew = sanitizeSegment(newName);
    const parent = index.folders[target.parentId];
    const oldRel = target.relPath;
    const newRel = parent ? path.join(parent.relPath, cleanNew) : cleanNew;

    const oldAbs = resolveSafeRepoPath(oldRel);
    const newAbs = resolveSafeRepoPath(newRel);
    if (fs.existsSync(oldAbs) && oldAbs !== newAbs && !fs.existsSync(newAbs)) {
      fs.renameSync(oldAbs, newAbs);
    }

    target.name = cleanNew;
    target.relPath = newRel;

    // Update descendant relative paths so file IDs stay valid
    for (const f of Object.values(index.folders)) {
      if (f.id !== folderId && oldRel && f.relPath.startsWith(oldRel + path.sep)) {
        f.relPath = newRel + f.relPath.slice(oldRel.length);
      }
    }
    for (const file of Object.values(index.files)) {
      if (oldRel && file.relPath.startsWith(oldRel + path.sep)) {
        file.relPath = newRel + file.relPath.slice(oldRel.length);
      }
    }
    saveIndex(index);
  });
}

export async function localEnsureFolderHierarchy(
  _mainParentFolderId: string,
  semesters: string[] = DEFAULT_CONFIG.defaultSemesters,
  staffSubcategories: string[] = ['Faculty', 'Administration', 'Supporting Staff']
): Promise<Record<string, string>> {
  return withLocalLock(async () => {
    const folderMap: Record<string, string> = {};
    const rootId = findOrCreateLocalFolderSync('ROOT_PARENT', 'Dean Office Management – FSIT');
    folderMap['root'] = rootId;

    const sysId = findOrCreateLocalFolderSync(rootId, '00_System');
    const meetingsId = findOrCreateLocalFolderSync(rootId, '01_Meetings');
    const memoId = findOrCreateLocalFolderSync(rootId, '02_Memorandum');
    const staffId = findOrCreateLocalFolderSync(rootId, '03_Staff_and_Coordination');
    const archiveId = findOrCreateLocalFolderSync(rootId, '99_Archive');

    folderMap['00_System'] = sysId;
    folderMap['01_Meetings'] = meetingsId;
    folderMap['02_Memorandum'] = memoId;
    folderMap['03_Staff_and_Coordination'] = staffId;
    folderMap['99_Archive'] = archiveId;

    folderMap['00_System/Master Database'] = findOrCreateLocalFolderSync(sysId, 'Master Database');
    folderMap['00_System/Configuration'] = findOrCreateLocalFolderSync(sysId, 'Configuration');
    folderMap['00_System/Backup'] = findOrCreateLocalFolderSync(sysId, 'Backup');
    folderMap['00_System/Activity Logs'] = findOrCreateLocalFolderSync(sysId, 'Activity Logs');

    const facultyMeetingId = findOrCreateLocalFolderSync(meetingsId, 'Faculty Meeting');
    const ecMeetingId = findOrCreateLocalFolderSync(meetingsId, 'EC Meeting');
    const acMeetingId = findOrCreateLocalFolderSync(meetingsId, 'AC Meeting');
    folderMap['01_Meetings/Faculty Meeting'] = facultyMeetingId;
    folderMap['01_Meetings/EC Meeting'] = ecMeetingId;
    folderMap['01_Meetings/AC Meeting'] = acMeetingId;

    for (const sem of semesters) {
      folderMap[`01_Meetings/Faculty Meeting/${sem}`] = findOrCreateLocalFolderSync(facultyMeetingId, sem);
      folderMap[`01_Meetings/EC Meeting/${sem}`] = findOrCreateLocalFolderSync(ecMeetingId, sem);
      folderMap[`01_Meetings/AC Meeting/${sem}`] = findOrCreateLocalFolderSync(acMeetingId, sem);
      folderMap[`02_Memorandum/${sem}`] = findOrCreateLocalFolderSync(memoId, sem);
    }

    for (const cat of staffSubcategories) {
      folderMap[`03_Staff_and_Coordination/${cat}`] = findOrCreateLocalFolderSync(staffId, cat);
    }

    return folderMap;
  });
}

export async function localUploadBuffer(
  parentId: string,
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<{ id: string; name: string; size: number; mimeType: string; webViewLink: string }> {
  return withLocalLock(async () => {
    const index = loadIndex();
    const folder = index.folders[parentId];
    const cleanName = sanitizeSegment(fileName);
    const id = `LFILE-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;
    const diskName = `${id}_${cleanName}`;
    const relPath = folder ? path.join(folder.relPath, diskName) : diskName;
    const absPath = resolveSafeRepoPath(relPath);
    ensureDir(path.dirname(absPath));
    fs.writeFileSync(absPath, buffer);

    index.files[id] = {
      id,
      name: fileName,
      mimeType,
      size: buffer.length,
      parentId,
      relPath,
      createdTime: new Date().toISOString(),
    };
    saveIndex(index);

    return {
      id,
      name: fileName,
      size: buffer.length,
      mimeType,
      webViewLink: signInlinePreviewUrl(id),
    };
  });
}

export async function localReplaceFileContent(
  fileId: string,
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<{ id: string; name: string; size: number; mimeType: string }> {
  return withLocalLock(async () => {
    const index = loadIndex();
    const existing = index.files[fileId];
    if (!existing) throw new Error('File not found in institutional repository.');

    const oldAbs = resolveSafeRepoPath(existing.relPath);
    const folder = index.folders[existing.parentId];
    const cleanName = sanitizeSegment(fileName);
    const newRel = folder ? path.join(folder.relPath, `${fileId}_${cleanName}`) : `${fileId}_${cleanName}`;
    const newAbs = resolveSafeRepoPath(newRel);
    ensureDir(path.dirname(newAbs));
    fs.writeFileSync(newAbs, buffer);
    if (oldAbs !== newAbs && fs.existsSync(oldAbs)) {
      fs.unlinkSync(oldAbs);
    }

    existing.name = fileName;
    existing.mimeType = mimeType;
    existing.size = buffer.length;
    existing.relPath = newRel;
    saveIndex(index);

    return { id: fileId, name: fileName, size: buffer.length, mimeType };
  });
}

export async function localMoveFile(fileId: string, targetFolderId: string): Promise<void> {
  return withLocalLock(async () => {
    const index = loadIndex();
    const file = index.files[fileId];
    const targetFolder = index.folders[targetFolderId];
    if (!file || !targetFolder) return;

    const oldAbs = resolveSafeRepoPath(file.relPath);
    const baseName = path.basename(file.relPath);
    const newRel = path.join(targetFolder.relPath, baseName);
    const newAbs = resolveSafeRepoPath(newRel);

    ensureDir(path.dirname(newAbs));
    if (fs.existsSync(oldAbs) && oldAbs !== newAbs) {
      fs.renameSync(oldAbs, newAbs);
    }

    file.parentId = targetFolderId;
    file.relPath = newRel;
    saveIndex(index);
  });
}

export async function localDownloadFileRaw(
  fileId: string
): Promise<{ buffer: Buffer; mimeType: string; name: string }> {
  const index = loadIndex();
  const file = index.files[fileId];
  if (!file) throw new Error('Document file not found in local repository.');
  const abs = resolveSafeRepoPath(file.relPath);
  if (!fs.existsSync(abs)) throw new Error('Stored file payload is missing on disk.');
  return {
    buffer: fs.readFileSync(abs),
    mimeType: file.mimeType || 'application/octet-stream',
    name: file.name,
  };
}

export async function localExtractText(fileId: string, mimeType: string): Promise<string> {
  const raw = await localDownloadFileRaw(fileId);
  // Best-effort real text extraction for plain text / PDF text streams / DOCX XML without external paid services
  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    try {
      const zip = await JSZip.loadAsync(raw.buffer);
      const xml = await zip.file('word/document.xml')?.async('string');
      if (xml) {
        return xml
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 6000);
      }
    } catch {
      // fall through
    }
  }
  if (mimeType === 'application/pdf') {
    const latin = raw.buffer.toString('latin1');
    const textRuns: string[] = [];
    const matches = latin.match(/\(([A-Za-z0-9 ,.;:!?'"\/\-–—()]{4,})\)/g) || [];
    for (const m of matches.slice(0, 600)) {
      textRuns.push(m.slice(1, -1));
    }
    const joined = textRuns.join(' ').replace(/\s+/g, ' ').trim();
    if (joined.length >= 12) return joined.slice(0, 6000);
  }
  return '';
}

export async function localListFolderChildren(
  folderId: string
): Promise<Array<{ id: string; name: string; mimeType: string; size?: string; createdTime?: string; webViewLink?: string }>> {
  const index = loadIndex();
  const childFolders = Object.values(index.folders)
    .filter((f) => f.parentId === folderId)
    .map((f) => ({
      id: f.id,
      name: f.name,
      mimeType: 'application/vnd.google-apps.folder',
      createdTime: f.createdTime,
    }));
  const childFiles = Object.values(index.files)
    .filter((f) => f.parentId === folderId)
    .map((f) => ({
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
      size: String(f.size),
      createdTime: f.createdTime,
      webViewLink: signInlinePreviewUrl(f.id),
    }));
  return [...childFolders, ...childFiles].sort((a, b) =>
    (b.createdTime || '').localeCompare(a.createdTime || '')
  );
}

// ============================================================================
// CONFIG & 10-TABLE MASTER DATABASE
// ============================================================================

function getConfigPath(configFolderId: string): string {
  const index = loadIndex();
  const folder = index.folders[configFolderId];
  const rel = folder ? path.join(folder.relPath, DEFAULT_CONFIG.configFileName) : DEFAULT_CONFIG.configFileName;
  return resolveSafeRepoPath(rel);
}

export async function localLoadOrSaveConfig(
  configFolderId: string,
  fallbackConfig: SystemConfig
): Promise<{ config: SystemConfig; configFileId: string }> {
  return withLocalLock(async () => {
    const cfgPath = getConfigPath(configFolderId);
    if (fs.existsSync(cfgPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as Partial<SystemConfig>;
        return {
          config: {
            ...fallbackConfig,
            ...parsed,
            folderMap: { ...fallbackConfig.folderMap, ...(parsed.folderMap || {}) },
            adminAllowlist: Array.from(
              new Set([...(parsed.adminAllowlist || []), ...fallbackConfig.adminAllowlist])
            ),
          },
          configFileId: 'LOCAL_CONFIG',
        };
      } catch {
        // fall through
      }
    }
    ensureDir(path.dirname(cfgPath));
    fs.writeFileSync(cfgPath, JSON.stringify(fallbackConfig, null, 2), 'utf-8');
    return { config: fallbackConfig, configFileId: 'LOCAL_CONFIG' };
  });
}

export async function localPersistConfig(configFolderId: string, config: SystemConfig): Promise<void> {
  return withLocalLock(async () => {
    const cfgPath = getConfigPath(configFolderId);
    ensureDir(path.dirname(cfgPath));
    fs.writeFileSync(cfgPath, JSON.stringify(config, null, 2), 'utf-8');
  });
}

function getDbFilePath(): string {
  const dbDir = resolveSafeRepoPath(path.join('00_System', 'Master Database'));
  ensureDir(dbDir);
  return path.join(dbDir, 'master_database.json');
}

function readRawLocalDb(): LocalDatabaseTables {
  const dbPath = getDbFilePath();
  const empty: LocalDatabaseTables = {
    Users: [],
    Meetings: [],
    Memorandums: [],
    Staff_Records: [],
    Categories: [],
    Semesters: [],
    Academic_Years: [],
    Document_Metadata: [],
    Email_Sharing_Logs: [],
    Activity_Logs: [],
    Daily_Schedules: [],
    WhatsApp_Recipients: [],
    WhatsApp_Notification_Logs: [],
  };
  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(dbPath, JSON.stringify(empty, null, 2), 'utf-8');
    return empty;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(dbPath, 'utf-8')) as Partial<LocalDatabaseTables>;
    return { ...empty, ...parsed };
  } catch {
    return empty;
  }
}

function writeRawLocalDb(db: LocalDatabaseTables) {
  const dbPath = getDbFilePath();
  ensureDir(path.dirname(dbPath));
  fs.writeFileSync(dbPath, JSON.stringify(db, null, 2), 'utf-8');
}

export async function localEnsureMasterDatabase(): Promise<string> {
  return withLocalLock(async () => {
    readRawLocalDb();
    return LOCAL_SPREADSHEET_ID;
  });
}

function stringifyRecord(sheetName: string, record: Record<string, unknown>): Record<string, string> {
  const headers = SHEET_SCHEMAS[sheetName] || Object.keys(record);
  const out: Record<string, string> = {};
  for (const h of headers) {
    const v = record[h];
    if (v === undefined || v === null) out[h] = '';
    else if (typeof v === 'boolean') out[h] = v ? 'true' : 'false';
    else out[h] = String(v);
  }
  return out;
}

export async function localReadAllDatabaseSheets() {
  const parsed = readRawLocalDb();

  const users: UserRecord[] = parsed.Users.map((r) => ({
    userId: r.userId,
    email: (r.email || '').toLowerCase(),
    fullName: r.fullName,
    role: (r.role as UserRecord['role']) || 'Viewer',
    department: r.department || 'FSIT',
    status: r.status === 'Disabled' ? 'Disabled' : 'Active',
    addedBy: r.addedBy,
    createdAt: r.createdAt,
    lastLoginAt: r.lastLoginAt,
  }));

  const meetings: MeetingRecord[] = parsed.Meetings.map((r) => ({
    recordId: r.recordId,
    meetingType: (r.meetingType as MeetingRecord['meetingType']) || 'Faculty Meeting',
    title: r.title,
    referenceNumber: r.referenceNumber,
    academicYear: r.academicYear,
    semester: r.semester,
    meetingDate: r.meetingDate,
    meetingTime: r.meetingTime,
    department: r.department,
    venue: r.venue,
    chairperson: r.chairperson,
    organizer: r.organizer,
    agenda: r.agenda,
    status: (r.status as MeetingRecord['status']) || 'Scheduled',
    keywords: r.keywords,
    remarks: r.remarks,
    folderId: r.folderId,
    recordStatus: r.recordStatus === 'Archived' ? 'Archived' : 'Active',
    createdBy: r.createdBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));

  const memorandums: MemorandumRecord[] = parsed.Memorandums.map((r) => ({
    recordId: r.recordId,
    memoNumber: r.memoNumber,
    title: r.title,
    memoDate: r.memoDate,
    academicYear: r.academicYear,
    semester: r.semester,
    issuingOffice: r.issuingOffice,
    recipientDepartment: r.recipientDepartment,
    memoCategory: r.memoCategory,
    referenceNumber: r.referenceNumber,
    keywords: r.keywords,
    description: r.description,
    folderId: r.folderId,
    recordStatus: r.recordStatus === 'Archived' ? 'Archived' : 'Active',
    createdBy: r.createdBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));

  const staffRecords: StaffRecord[] = parsed.Staff_Records.map((r) => ({
    recordId: r.recordId,
    category: r.category || 'Faculty',
    subcategory: r.subcategory,
    title: r.title,
    referenceNumber: r.referenceNumber,
    academicYear: r.academicYear,
    semester: r.semester,
    recordDate: r.recordDate,
    department: r.department,
    contactPerson: r.contactPerson,
    keywords: r.keywords,
    remarks: r.remarks,
    folderId: r.folderId,
    recordStatus: r.recordStatus === 'Archived' ? 'Archived' : 'Active',
    createdBy: r.createdBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  }));

  const categories: CategoryRecord[] = parsed.Categories.map((r) => ({
    categoryId: r.categoryId,
    parentModule: r.parentModule,
    label: r.label,
    slug: r.slug,
    driveFolderId: r.driveFolderId,
    sortOrder: Number(r.sortOrder || 0),
    isSystemProtected: r.isSystemProtected === 'true',
    isEnabled: r.isEnabled !== 'false',
    status: r.status === 'Archived' ? 'Archived' : 'Active',
    updatedAt: r.updatedAt,
  }));

  const semesters: SemesterRecord[] = parsed.Semesters.map((r) => ({
    semesterId: r.semesterId,
    name: r.name,
    sortOrder: Number(r.sortOrder || 0),
    isActive: r.isActive !== 'false',
  }));

  const academicYears: AcademicYearRecord[] = parsed.Academic_Years.map((r) => ({
    yearId: r.yearId,
    label: r.label,
    isCurrent: r.isCurrent === 'true',
    isActive: r.isActive !== 'false',
  }));

  const documents: DocumentMetadata[] = parsed.Document_Metadata.map((r) => ({
    documentId: r.documentId,
    recordId: r.recordId,
    driveFileId: r.driveFileId,
    driveFolderId: r.driveFolderId,
    originalFileName: r.originalFileName,
    fileType: r.fileType,
    fileSize: Number(r.fileSize || 0),
    module: r.module,
    subcategory: r.subcategory,
    academicYear: r.academicYear,
    semester: r.semester,
    uploadDate: r.uploadDate,
    uploadedBy: r.uploadedBy,
    updatedDate: r.updatedDate,
    keywords: r.keywords,
    ocrStatus: (r.ocrStatus as DocumentMetadata['ocrStatus']) || 'Not Applicable',
    extractedTextSnippet: r.extractedTextSnippet,
    documentStatus: r.documentStatus === 'Archived' ? 'Archived' : 'Active',
    webViewLink: r.driveFileId ? signInlinePreviewUrl(r.driveFileId) : undefined,
  }));

  const emailLogs: EmailSharingLog[] = parsed.Email_Sharing_Logs.map((r) => ({
    logId: r.logId,
    sender: r.sender,
    requestedAlias: r.requestedAlias,
    recipient: r.recipient,
    cc: r.cc,
    subject: r.subject,
    documentIds: r.documentIds,
    documentNames: r.documentNames,
    sentAt: r.sentAt,
    status: (r.status as EmailSharingLog['status']) || 'Sent',
    errorMessage: r.errorMessage,
  }));

  const activityLogs: ActivityLog[] = parsed.Activity_Logs.map((r) => ({
    activityId: r.activityId,
    timestamp: r.timestamp,
    userEmail: r.userEmail,
    userRole: r.userRole,
    action: r.action,
    module: r.module,
    targetRecordId: r.targetRecordId,
    summary: r.summary,
    status: r.status === 'Failed' ? 'Failed' : 'Success',
  }));

  const scheduleEvents: ScheduleEventRecord[] = (parsed.Daily_Schedules || []).map((r) => ({
    scheduleId: r.scheduleId,
    googleEventId: r.googleEventId || '',
    calendarId: r.calendarId || DEFAULT_CONFIG.calendarId,
    title: r.title,
    eventDate: r.eventDate,
    startTime: r.startTime || '',
    endTime: r.endTime || '',
    allDay: r.allDay === 'true',
    venue: r.venue || '',
    category: r.category || 'Meeting',
    notes: r.notes || '',
    source: (r.source as ScheduleEventRecord['source']) || 'portal',
    htmlLink: r.htmlLink || '',
    recordStatus: r.recordStatus === 'Archived' ? 'Archived' : 'Active',
    createdBy: r.createdBy || '',
    createdAt: r.createdAt || '',
    updatedAt: r.updatedAt || '',
  }));

  const whatsappRecipients: WhatsAppRecipient[] = (parsed.WhatsApp_Recipients || []).map((r) => ({
    recipientId: r.recipientId,
    name: r.name,
    roleTitle: r.roleTitle || '',
    phone: r.phone,
    receiveMorningSummary: r.receiveMorningSummary !== 'false',
    receiveBeforeEventAlert: r.receiveBeforeEventAlert !== 'false',
    isActive: r.isActive !== 'false',
    addedBy: r.addedBy || '',
    createdAt: r.createdAt || '',
  }));

  const whatsappLogs: WhatsAppNotificationLog[] = (parsed.WhatsApp_Notification_Logs || []).map((r) => ({
    logId: r.logId,
    sentAt: r.sentAt,
    triggerType: (r.triggerType as WhatsAppNotificationLog['triggerType']) || 'Manual Broadcast',
    scheduleDate: r.scheduleDate,
    recipientCount: Number(r.recipientCount || 0),
    recipientsSummary: r.recipientsSummary || '',
    deliveryMethod: (r.deliveryMethod as WhatsAppNotificationLog['deliveryMethod']) || 'WhatsApp Web Link',
    messagePreview: r.messagePreview || '',
    status: (r.status as WhatsAppNotificationLog['status']) || 'Prepared',
    errorMessage: r.errorMessage || '',
  }));

  return {
    users,
    meetings,
    memorandums,
    staffRecords,
    categories,
    semesters,
    academicYears,
    documents,
    emailLogs,
    activityLogs,
    scheduleEvents,
    whatsappRecipients,
    whatsappLogs,
  };
}

export async function localAppendSheetRow(
  sheetName: string,
  record: Record<string, unknown>
): Promise<void> {
  return withLocalLock(async () => {
    const db = readRawLocalDb();
    const key = sheetName as keyof LocalDatabaseTables;
    if (!db[key]) return;
    db[key].push(stringifyRecord(sheetName, record));
    writeRawLocalDb(db);
  });
}

export async function localOverwriteSheetTable(
  sheetName: string,
  records: Record<string, unknown>[]
): Promise<void> {
  return withLocalLock(async () => {
    const db = readRawLocalDb();
    const key = sheetName as keyof LocalDatabaseTables;
    if (!db[key]) return;
    db[key] = records.map((r) => stringifyRecord(sheetName, r));
    writeRawLocalDb(db);
  });
}

export async function localUpdateSheetRowById(
  sheetName: string,
  idField: string,
  idValue: string,
  updater: (existing: Record<string, string>) => Record<string, unknown>
): Promise<boolean> {
  return withLocalLock(async () => {
    const db = readRawLocalDb();
    const key = sheetName as keyof LocalDatabaseTables;
    const rows = db[key];
    if (!rows) return false;
    const idx = rows.findIndex((r) => r[idField] === idValue);
    if (idx === -1) return false;
    rows[idx] = stringifyRecord(sheetName, updater(rows[idx]));
    writeRawLocalDb(db);
    return true;
  });
}

export async function localSearchFullTextIds(queryText: string): Promise<Set<string>> {
  const clean = queryText.trim().toLowerCase();
  if (!clean) return new Set();
  const db = await localReadAllDatabaseSheets();
  const matched = new Set<string>();
  for (const doc of db.documents) {
    const hay = `${doc.originalFileName} ${doc.keywords} ${doc.extractedTextSnippet}`.toLowerCase();
    if (hay.includes(clean)) {
      matched.add(doc.driveFileId);
    }
  }
  return matched;
}

// ============================================================================
// BACKUPS & FULL REPOSITORY EXPORT ZIP (READY TO UPLOAD TO GOOGLE DRIVE)
// ============================================================================

export async function localCreateDatedBackup(
  backupRootFolderId: string,
  config: SystemConfig,
  dbSnapshot: unknown
): Promise<BackupEntry> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const folderName = `Backup_${stamp}`;
  const datedFolderId = await localFindOrCreateFolder(backupRootFolderId, folderName);

  const payload = {
    createdAt: new Date().toISOString(),
    system: 'Dean Office Management System – FSIT',
    config,
    database: dbSnapshot,
  };
  const uploaded = await localUploadBuffer(
    datedFolderId,
    Buffer.from(JSON.stringify(payload, null, 2), 'utf-8'),
    `fsit_metadata_backup_${stamp}.json`,
    'application/json'
  );

  return {
    folderId: datedFolderId,
    name: folderName,
    createdTime: new Date().toISOString(),
    snapshotFileId: uploaded.id,
    webViewLink: uploaded.webViewLink,
  };
}

export async function localListBackups(backupRootFolderId: string): Promise<BackupEntry[]> {
  const children = await localListFolderChildren(backupRootFolderId);
  const folders = children.filter(
    (c) => c.mimeType === 'application/vnd.google-apps.folder' && c.name.startsWith('Backup_')
  );
  const entries: BackupEntry[] = [];
  for (const f of folders.slice(0, 20)) {
    const files = await localListFolderChildren(f.id);
    const jsonFile = files.find((x) => x.name.endsWith('.json'));
    entries.push({
      folderId: f.id,
      name: f.name,
      createdTime: f.createdTime || '',
      snapshotFileId: jsonFile?.id,
      webViewLink: jsonFile?.webViewLink,
    });
  }
  return entries;
}

export function localGmailStatus(authenticatedEmail: string, officialSenderEmail: string): GmailAliasStatus {
  return {
    authenticatedEmail: authenticatedEmail.toLowerCase(),
    officialSenderEmail: officialSenderEmail.toLowerCase(),
    isOfficialAliasAuthorized: false,
    verifiedAliases: [authenticatedEmail.toLowerCase()],
    setupWarning: `Direct Institutional Server Mode is active. Official email sharing logs your correspondence here and generates a one-click pre-filled Gmail Compose window so you can send directly from ${officialSenderEmail} in your browser (or sign in with Google Workspace once Test Users are approved for automatic Gmail API sending).`,
  };
}

function escapeCsvCell(val: string): string {
  if (val.includes(',') || val.includes('"') || val.includes('\n') || val.includes('\r')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export async function generateFullLocalRepositoryZipBuffer(): Promise<Buffer> {
  const zip = new JSZip();
  const index = loadIndex();
  const db = readRawLocalDb();

  // Add all 10 tables as Google-Sheets-ready CSV files
  for (const [sheetName, headers] of Object.entries(SHEET_SCHEMAS)) {
    const rows = db[sheetName as keyof LocalDatabaseTables] || [];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => headers.map((h) => escapeCsvCell(String(r[h] ?? ''))).join(',')),
    ];
    zip.file(`Dean Office Management – FSIT/00_System/Master Database/${sheetName}.csv`, lines.join('\r\n'));
  }
  zip.file(
    'Dean Office Management – FSIT/00_System/Master Database/master_database.json',
    JSON.stringify(db, null, 2)
  );

  // Add every real uploaded document in its mirrored folder path
  for (const file of Object.values(index.files)) {
    const abs = resolveSafeRepoPath(file.relPath);
    if (!fs.existsSync(abs)) continue;
    const folder = index.folders[file.parentId];
    const targetDir = folder?.relPath
      ? `Dean Office Management – FSIT/${folder.relPath.replace(/\\/g, '/')}`
      : 'Dean Office Management – FSIT';
    zip.file(`${targetDir}/${file.name}`, fs.readFileSync(abs));
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
