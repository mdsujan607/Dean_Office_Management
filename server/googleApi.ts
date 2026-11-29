import crypto from 'crypto';
import { DEFAULT_CONFIG, OCR_ELIGIBLE_MIME_TYPES, SHEET_SCHEMAS } from './config.ts';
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

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';

// Concurrency guard: serializes Sheet mutations per spreadsheetId to prevent concurrent row corruption
const writeQueues = new Map<string, Promise<unknown>>();

export function withSheetWriteLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = writeQueues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  writeQueues.set(
    key,
    next.catch(() => {})
  );
  return next;
}

// Short-lived in-memory token verification cache (avoids hitting userinfo on every rapid request)
interface VerifiedIdentity {
  email: string;
  name: string;
  picture?: string;
  verifiedAt: number;
}
const tokenCache = new Map<string, VerifiedIdentity>();

export async function verifyGoogleAccessToken(token: string): Promise<VerifiedIdentity> {
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const cached = tokenCache.get(tokenHash);
  if (cached && Date.now() - cached.verifiedAt < 3 * 60 * 1000) {
    return cached;
  }

  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error('Google session expired or invalid. Please sign in again.');
  }
  const data = (await res.json()) as { email?: string; name?: string; picture?: string; email_verified?: boolean };
  if (!data.email) {
    throw new Error('Unable to verify Google account email address.');
  }
  const identity: VerifiedIdentity = {
    email: data.email.toLowerCase(),
    name: data.name || data.email.split('@')[0],
    picture: data.picture,
    verifiedAt: Date.now(),
  };
  tokenCache.set(tokenHash, identity);
  return identity;
}

async function googleFetch(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let errDetail = `${res.status} ${res.statusText}`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body?.error?.message) errDetail = body.error.message;
    } catch {
      // ignore non-json error bodies
    }
    const err = new Error(errDetail) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res;
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

// ============================================================================
// GOOGLE DRIVE OPERATIONS (Shared Drive compatible via supportsAllDrives=true)
// ============================================================================

export async function findFolderByName(
  token: string,
  parentId: string,
  folderName: string
): Promise<{ id: string; name: string } | null> {
  const q = `mimeType='application/vnd.google-apps.folder' and name='${escapeDriveQuery(folderName)}' and '${escapeDriveQuery(parentId)}' in parents and trashed=false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    pageSize: '5',
  });
  const res = await googleFetch(`${DRIVE_API}/files?${params.toString()}`, token);
  const data = (await res.json()) as { files?: Array<{ id: string; name: string }> };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

export async function findOrCreateFolder(
  token: string,
  parentId: string,
  folderName: string
): Promise<string> {
  const existing = await findFolderByName(token, parentId, folderName);
  if (existing) return existing.id;

  const res = await googleFetch(`${DRIVE_API}/files?supportsAllDrives=true&fields=id,name`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentId],
    }),
  });
  const created = (await res.json()) as { id: string };
  return created.id;
}

export async function renameDriveFolder(token: string, folderId: string, newName: string): Promise<void> {
  await googleFetch(`${DRIVE_API}/files/${encodeURIComponent(folderId)}?supportsAllDrives=true`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName }),
  });
}

export async function findFileByName(
  token: string,
  parentId: string,
  fileName: string,
  mimeType?: string
): Promise<{ id: string; name: string; webViewLink?: string } | null> {
  let q = `name='${escapeDriveQuery(fileName)}' and '${escapeDriveQuery(parentId)}' in parents and trashed=false`;
  if (mimeType) {
    q += ` and mimeType='${escapeDriveQuery(mimeType)}'`;
  }
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,webViewLink)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    pageSize: '5',
  });
  const res = await googleFetch(`${DRIVE_API}/files?${params.toString()}`, token);
  const data = (await res.json()) as { files?: Array<{ id: string; name: string; webViewLink?: string }> };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

export async function uploadBufferToDrive(
  token: string,
  parentId: string,
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<{ id: string; name: string; size: number; mimeType: string; webViewLink: string }> {
  const boundary = `fsit_boundary_${crypto.randomBytes(12).toString('hex')}`;
  const metadata = JSON.stringify({
    name: fileName,
    parents: [parentId],
  });

  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    'utf-8'
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf-8');
  const body = Buffer.concat([preamble, buffer, epilogue]);

  const res = await googleFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,size,mimeType,webViewLink`,
    token,
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  const created = (await res.json()) as {
    id: string;
    name: string;
    size?: string;
    mimeType: string;
    webViewLink?: string;
  };
  return {
    id: created.id,
    name: created.name,
    size: Number(created.size || buffer.length),
    mimeType: created.mimeType || mimeType,
    webViewLink: created.webViewLink || `https://drive.google.com/file/d/${created.id}/view`,
  };
}

export async function replaceDriveFileContent(
  token: string,
  fileId: string,
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<{ id: string; name: string; size: number; mimeType: string }> {
  const boundary = `fsit_replace_${crypto.randomBytes(12).toString('hex')}`;
  const metadata = JSON.stringify({ name: fileName });
  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    'utf-8'
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf-8');
  const body = Buffer.concat([preamble, buffer, epilogue]);

  const res = await googleFetch(
    `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(fileId)}?uploadType=multipart&supportsAllDrives=true&fields=id,name,size,mimeType`,
    token,
    {
      method: 'PATCH',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    }
  );
  const updated = (await res.json()) as { id: string; name: string; size?: string; mimeType: string };
  return {
    id: updated.id,
    name: updated.name,
    size: Number(updated.size || buffer.length),
    mimeType: updated.mimeType || mimeType,
  };
}

export async function moveDriveFile(token: string, fileId: string, targetFolderId: string): Promise<void> {
  const metaRes = await googleFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=parents`,
    token
  );
  const meta = (await metaRes.json()) as { parents?: string[] };
  const removeParents = (meta.parents || []).filter((p) => p !== targetFolderId).join(',');
  const params = new URLSearchParams({
    addParents: targetFolderId,
    supportsAllDrives: 'true',
  });
  if (removeParents) params.set('removeParents', removeParents);

  await googleFetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?${params.toString()}`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
}

export async function downloadDriveFileRaw(
  token: string,
  fileId: string
): Promise<{ buffer: Buffer; mimeType: string; name: string }> {
  const metaRes = await googleFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true&fields=id,name,mimeType`,
    token
  );
  const meta = (await metaRes.json()) as { name: string; mimeType: string };

  const mediaRes = await googleFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    token
  );
  const arrayBuf = await mediaRes.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuf),
    mimeType: meta.mimeType || 'application/octet-stream',
    name: meta.name || `document_${fileId}`,
  };
}

export async function extractTextViaDriveOcr(
  token: string,
  fileId: string,
  mimeType: string
): Promise<string> {
  if (!OCR_ELIGIBLE_MIME_TYPES.has(mimeType.toLowerCase())) {
    return '';
  }

  // Create a temporary Google Doc copy with Drive OCR enabled, read plain text, then delete temp file
  let tempDocId: string | null = null;
  try {
    const copyRes = await googleFetch(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}/copy?supportsAllDrives=true&fields=id`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `_fsit_ocr_temp_${Date.now()}`,
          mimeType: 'application/vnd.google-apps.document',
        }),
      }
    );
    const copied = (await copyRes.json()) as { id: string };
    tempDocId = copied.id;

    const exportRes = await googleFetch(
      `${DRIVE_API}/files/${encodeURIComponent(tempDocId)}/export?mimeType=text/plain`,
      token
    );
    const fullText = await exportRes.text();
    return fullText.replace(/\s+/g, ' ').trim().slice(0, 12000);
  } finally {
    if (tempDocId) {
      await fetch(`${DRIVE_API}/files/${encodeURIComponent(tempDocId)}?supportsAllDrives=true`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  }
}

export async function searchDriveFullTextIds(token: string, queryText: string): Promise<Set<string>> {
  const clean = queryText.trim();
  if (!clean) return new Set();
  const q = `fullText contains '${escapeDriveQuery(clean)}' and trashed=false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    pageSize: '100',
  });
  try {
    const res = await googleFetch(`${DRIVE_API}/files?${params.toString()}`, token);
    const data = (await res.json()) as { files?: Array<{ id: string }> };
    return new Set((data.files || []).map((f) => f.id));
  } catch {
    return new Set();
  }
}

export async function grantRestrictedDriveReadAccess(
  token: string,
  fileId: string,
  recipientEmail: string
): Promise<void> {
  await googleFetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions?supportsAllDrives=true&sendNotificationEmail=false`,
    token,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'user',
        role: 'reader',
        emailAddress: recipientEmail.trim(),
      }),
    }
  );
}

export async function listDriveFolderChildren(
  token: string,
  folderId: string
): Promise<Array<{ id: string; name: string; mimeType: string; size?: string; createdTime?: string; webViewLink?: string }>> {
  const q = `'${escapeDriveQuery(folderId)}' in parents and trashed=false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,size,createdTime,webViewLink)',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true',
    orderBy: 'createdTime desc',
    pageSize: '100',
  });
  const res = await googleFetch(`${DRIVE_API}/files?${params.toString()}`, token);
  const data = (await res.json()) as {
    files?: Array<{ id: string; name: string; mimeType: string; size?: string; createdTime?: string; webViewLink?: string }>;
  };
  return data.files || [];
}

// ============================================================================
// FOLDER TREE & SYSTEM CONFIG INITIALIZATION
// ============================================================================

export async function ensureWorkspaceFolderHierarchy(
  token: string,
  mainParentFolderId: string,
  semesters: string[] = DEFAULT_CONFIG.defaultSemesters,
  staffSubcategories: string[] = ['Faculty', 'Administration', 'Supporting Staff']
): Promise<Record<string, string>> {
  const folderMap: Record<string, string> = {};

  // Verify parent folder exists and is accessible
  await googleFetch(
    `${DRIVE_API}/files/${encodeURIComponent(mainParentFolderId)}?supportsAllDrives=true&fields=id,name,mimeType`,
    token
  );

  // Root folder inside main parent folder
  const rootId = await findOrCreateFolder(token, mainParentFolderId, 'Dean Office Management – FSIT');
  folderMap['root'] = rootId;

  // Top-level system sections in parallel
  const [sysId, meetingsId, memoId, staffId, archiveId] = await Promise.all([
    findOrCreateFolder(token, rootId, '00_System'),
    findOrCreateFolder(token, rootId, '01_Meetings'),
    findOrCreateFolder(token, rootId, '02_Memorandum'),
    findOrCreateFolder(token, rootId, '03_Staff_and_Coordination'),
    findOrCreateFolder(token, rootId, '99_Archive'),
  ]);

  folderMap['00_System'] = sysId;
  folderMap['01_Meetings'] = meetingsId;
  folderMap['02_Memorandum'] = memoId;
  folderMap['03_Staff_and_Coordination'] = staffId;
  folderMap['99_Archive'] = archiveId;

  // 00_System subfolders + 01_Meetings subtypes + 02_Memorandum semesters + 03_Staff subcategories
  const [
    masterDbId,
    configFolderId,
    backupFolderId,
    logsFolderId,
    facultyMeetingId,
    ecMeetingId,
    acMeetingId,
  ] = await Promise.all([
    findOrCreateFolder(token, sysId, 'Master Database'),
    findOrCreateFolder(token, sysId, 'Configuration'),
    findOrCreateFolder(token, sysId, 'Backup'),
    findOrCreateFolder(token, sysId, 'Activity Logs'),
    findOrCreateFolder(token, meetingsId, 'Faculty Meeting'),
    findOrCreateFolder(token, meetingsId, 'EC Meeting'),
    findOrCreateFolder(token, meetingsId, 'AC Meeting'),
  ]);

  folderMap['00_System/Master Database'] = masterDbId;
  folderMap['00_System/Configuration'] = configFolderId;
  folderMap['00_System/Backup'] = backupFolderId;
  folderMap['00_System/Activity Logs'] = logsFolderId;
  folderMap['01_Meetings/Faculty Meeting'] = facultyMeetingId;
  folderMap['01_Meetings/EC Meeting'] = ecMeetingId;
  folderMap['01_Meetings/AC Meeting'] = acMeetingId;

  // Create semester subfolders under each meeting type and under Memorandum
  const semesterPromises: Array<Promise<void>> = [];
  for (const sem of semesters) {
    semesterPromises.push(
      findOrCreateFolder(token, facultyMeetingId, sem).then((id) => {
        folderMap[`01_Meetings/Faculty Meeting/${sem}`] = id;
      }),
      findOrCreateFolder(token, ecMeetingId, sem).then((id) => {
        folderMap[`01_Meetings/EC Meeting/${sem}`] = id;
      }),
      findOrCreateFolder(token, acMeetingId, sem).then((id) => {
        folderMap[`01_Meetings/AC Meeting/${sem}`] = id;
      }),
      findOrCreateFolder(token, memoId, sem).then((id) => {
        folderMap[`02_Memorandum/${sem}`] = id;
      })
    );
  }
  for (const staffCat of staffSubcategories) {
    semesterPromises.push(
      findOrCreateFolder(token, staffId, staffCat).then((id) => {
        folderMap[`03_Staff_and_Coordination/${staffCat}`] = id;
      })
    );
  }

  await Promise.all(semesterPromises);
  return folderMap;
}

export async function loadOrSaveConfigFile(
  token: string,
  configFolderId: string,
  fallbackConfig: SystemConfig
): Promise<{ config: SystemConfig; configFileId: string }> {
  const existing = await findFileByName(token, configFolderId, DEFAULT_CONFIG.configFileName);
  if (existing) {
    try {
      const raw = await downloadDriveFileRaw(token, existing.id);
      const parsed = JSON.parse(raw.buffer.toString('utf-8')) as Partial<SystemConfig>;
      return {
        config: {
          ...fallbackConfig,
          ...parsed,
          folderMap: { ...fallbackConfig.folderMap, ...(parsed.folderMap || {}) },
          adminAllowlist: Array.from(
            new Set([...(parsed.adminAllowlist || []), ...fallbackConfig.adminAllowlist])
          ),
        },
        configFileId: existing.id,
      };
    } catch {
      // Fall through to save fresh config
    }
  }
  const uploaded = await uploadBufferToDrive(
    token,
    configFolderId,
    Buffer.from(JSON.stringify(fallbackConfig, null, 2), 'utf-8'),
    DEFAULT_CONFIG.configFileName,
    'application/json'
  );
  return { config: fallbackConfig, configFileId: uploaded.id };
}

export async function persistConfigFile(
  token: string,
  configFolderId: string,
  config: SystemConfig
): Promise<void> {
  const existing = await findFileByName(token, configFolderId, DEFAULT_CONFIG.configFileName);
  const buf = Buffer.from(JSON.stringify(config, null, 2), 'utf-8');
  if (existing) {
    await replaceDriveFileContent(token, existing.id, buf, DEFAULT_CONFIG.configFileName, 'application/json');
  } else {
    await uploadBufferToDrive(token, configFolderId, buf, DEFAULT_CONFIG.configFileName, 'application/json');
  }
}

// ============================================================================
// GOOGLE SHEETS MASTER DATABASE (10 LOGICAL TABLES)
// ============================================================================

export async function ensureMasterDatabaseSpreadsheet(
  token: string,
  masterDbFolderId: string
): Promise<string> {
  const existing = await findFileByName(
    token,
    masterDbFolderId,
    DEFAULT_CONFIG.spreadsheetName,
    'application/vnd.google-apps.spreadsheet'
  );

  let spreadsheetId: string;
  if (existing) {
    spreadsheetId = existing.id;
  } else {
    // Create new spreadsheet with all 10 tabs
    const sheetDefs = Object.keys(SHEET_SCHEMAS).map((title) => ({
      properties: { title },
    }));
    const createRes = await googleFetch(SHEETS_API, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        properties: { title: DEFAULT_CONFIG.spreadsheetName },
        sheets: sheetDefs,
      }),
    });
    const created = (await createRes.json()) as { spreadsheetId: string };
    spreadsheetId = created.spreadsheetId;

    // Move spreadsheet into 00_System/Master Database
    await moveDriveFile(token, spreadsheetId, masterDbFolderId);

    // Write headers for all 10 sheets in one batch update
    const valueData = Object.entries(SHEET_SCHEMAS).map(([sheetName, headers]) => ({
      range: `'${sheetName}'!A1`,
      values: [headers],
    }));
    await googleFetch(`${SHEETS_API}/${spreadsheetId}/values:batchUpdate`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: valueData,
      }),
    });
    return spreadsheetId;
  }

  // Verify existing spreadsheet contains all 10 required tabs (add any missing ones safely)
  const metaRes = await googleFetch(`${SHEETS_API}/${spreadsheetId}?fields=sheets.properties.title`, token);
  const meta = (await metaRes.json()) as { sheets?: Array<{ properties?: { title?: string } }> };
  const existingTitles = new Set((meta.sheets || []).map((s) => s.properties?.title || ''));
  const missingTabs = Object.keys(SHEET_SCHEMAS).filter((t) => !existingTitles.has(t));

  if (missingTabs.length > 0) {
    await googleFetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({ addSheet: { properties: { title } } })),
      }),
    });
    await googleFetch(`${SHEETS_API}/${spreadsheetId}/values:batchUpdate`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: missingTabs.map((sheetName) => ({
          range: `'${sheetName}'!A1`,
          values: [SHEET_SCHEMAS[sheetName]],
        })),
      }),
    });
  }

  return spreadsheetId;
}

function parseSheetRows(sheetName: string, values: string[][] | undefined): Record<string, string>[] {
  if (!values || values.length <= 1) return [];
  const headers = SHEET_SCHEMAS[sheetName] || values[0];
  return values
    .slice(1)
    .filter((row) => row.some((cell) => cell !== undefined && cell !== ''))
    .map((row) => {
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = row[idx] !== undefined ? String(row[idx]) : '';
      });
      return obj;
    });
}

function serializeRow(sheetName: string, record: Record<string, unknown>): string[] {
  const headers = SHEET_SCHEMAS[sheetName];
  return headers.map((h) => {
    const val = record[h];
    if (val === undefined || val === null) return '';
    if (typeof val === 'boolean') return val ? 'true' : 'false';
    return String(val);
  });
}

export async function readAllDatabaseSheets(token: string, spreadsheetId: string) {
  const ranges = Object.keys(SHEET_SCHEMAS)
    .map((name) => `ranges=${encodeURIComponent(`'${name}'!A:Z`)}`)
    .join('&');
  const res = await googleFetch(`${SHEETS_API}/${spreadsheetId}/values:batchGet?${ranges}`, token);
  const data = (await res.json()) as {
    valueRanges?: Array<{ range: string; values?: string[][] }>;
  };

  const sheetNames = Object.keys(SHEET_SCHEMAS);
  const parsed: Record<string, Record<string, string>[]> = {};
  sheetNames.forEach((name, idx) => {
    parsed[name] = parseSheetRows(name, data.valueRanges?.[idx]?.values);
  });

  const users: UserRecord[] = parsed.Users.map((r) => ({
    userId: r.userId,
    email: r.email.toLowerCase(),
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
    webViewLink: r.driveFileId ? `https://drive.google.com/file/d/${r.driveFileId}/view` : undefined,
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

export async function appendSheetRow(
  token: string,
  spreadsheetId: string,
  sheetName: string,
  record: Record<string, unknown>
): Promise<void> {
  await withSheetWriteLock(spreadsheetId, async () => {
    const row = serializeRow(sheetName, record);
    await googleFetch(
      `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(`'${sheetName}'!A:Z`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [row] }),
      }
    );
  });
}

export async function overwriteSheetTable(
  token: string,
  spreadsheetId: string,
  sheetName: string,
  records: Record<string, unknown>[]
): Promise<void> {
  await withSheetWriteLock(spreadsheetId, async () => {
    const headers = SHEET_SCHEMAS[sheetName];
    const rows = [headers, ...records.map((r) => serializeRow(sheetName, r))];

    // Clear first so stale trailing rows never remain
    await googleFetch(
      `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(`'${sheetName}'!A:Z`)}:clear`,
      token,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }
    );
    await googleFetch(
      `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(`'${sheetName}'!A1`)}?valueInputOption=RAW`,
      token,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: rows }),
      }
    );
  });
}

export async function updateSheetRowById(
  token: string,
  spreadsheetId: string,
  sheetName: string,
  idField: string,
  idValue: string,
  updater: (existing: Record<string, string>) => Record<string, unknown>
): Promise<boolean> {
  return withSheetWriteLock(spreadsheetId, async () => {
    const res = await googleFetch(
      `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(`'${sheetName}'!A:Z`)}`,
      token
    );
    const data = (await res.json()) as { values?: string[][] };
    const rows = parseSheetRows(sheetName, data.values);
    const idx = rows.findIndex((r) => r[idField] === idValue);
    if (idx === -1) return false;

    const updatedRecord = updater(rows[idx]);
    const serialized = serializeRow(sheetName, updatedRecord);
    const rowNumber = idx + 2; // 1-indexed + header row

    await googleFetch(
      `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(`'${sheetName}'!A${rowNumber}`)}?valueInputOption=RAW`,
      token,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [serialized] }),
      }
    );
    return true;
  });
}

export async function logActivity(
  token: string,
  spreadsheetId: string,
  entry: Omit<ActivityLog, 'activityId' | 'timestamp'>
): Promise<void> {
  try {
    await appendSheetRow(token, spreadsheetId, 'Activity_Logs', {
      activityId: `ACT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      ...entry,
    });
  } catch (err) {
    console.error('Failed to write activity log:', err);
  }
}

// ============================================================================
// BACKUP & RECOVERY IN 00_System/Backup/
// ============================================================================

export async function createDatedBackup(
  token: string,
  backupRootFolderId: string,
  spreadsheetId: string,
  config: SystemConfig,
  dbSnapshot: unknown
): Promise<BackupEntry> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const folderName = `Backup_${stamp}`;
  const datedFolderId = await findOrCreateFolder(token, backupRootFolderId, folderName);

  // 1. Save full JSON database + config snapshot (lightweight, never duplicates large uploaded documents)
  const snapshotPayload = {
    createdAt: new Date().toISOString(),
    system: 'Dean Office Management System – FSIT',
    config,
    database: dbSnapshot,
  };
  const jsonFile = await uploadBufferToDrive(
    token,
    datedFolderId,
    Buffer.from(JSON.stringify(snapshotPayload, null, 2), 'utf-8'),
    `fsit_metadata_backup_${stamp}.json`,
    'application/json'
  );

  // 2. Copy Master Database Google Sheet into the dated backup folder
  let spreadsheetCopyId: string | undefined;
  try {
    const copyRes = await googleFetch(
      `${DRIVE_API}/files/${encodeURIComponent(spreadsheetId)}/copy?supportsAllDrives=true&fields=id`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: `Master_Database_Backup_${stamp}`,
          parents: [datedFolderId],
        }),
      }
    );
    const copied = (await copyRes.json()) as { id: string };
    spreadsheetCopyId = copied.id;
  } catch {
    // JSON snapshot still succeeds even if copy hits a Drive quota edge case
  }

  return {
    folderId: datedFolderId,
    name: folderName,
    createdTime: new Date().toISOString(),
    snapshotFileId: jsonFile.id,
    spreadsheetCopyId,
    webViewLink: `https://drive.google.com/drive/folders/${datedFolderId}`,
  };
}

export async function listBackups(token: string, backupRootFolderId: string): Promise<BackupEntry[]> {
  const folders = await listDriveFolderChildren(token, backupRootFolderId);
  const backupFolders = folders.filter(
    (f) => f.mimeType === 'application/vnd.google-apps.folder' && f.name.startsWith('Backup_')
  );

  const entries: BackupEntry[] = await Promise.all(
    backupFolders.slice(0, 20).map(async (folder) => {
      const children = await listDriveFolderChildren(token, folder.id);
      const jsonFile = children.find((c) => c.name.endsWith('.json'));
      const sheetFile = children.find((c) => c.mimeType === 'application/vnd.google-apps.spreadsheet');
      return {
        folderId: folder.id,
        name: folder.name,
        createdTime: folder.createdTime || '',
        snapshotFileId: jsonFile?.id,
        spreadsheetCopyId: sheetFile?.id,
        webViewLink: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`,
      };
    })
  );
  return entries;
}

// ============================================================================
// GMAIL OFFICIAL SHARING & ALIAS VERIFICATION (NO SPOOFING)
// ============================================================================

export async function verifyGmailSendAsStatus(
  token: string,
  authenticatedEmail: string,
  officialSenderEmail: string
): Promise<GmailAliasStatus> {
  const normalizedAuth = authenticatedEmail.toLowerCase();
  const normalizedOfficial = officialSenderEmail.toLowerCase();

  try {
    const res = await googleFetch(`${GMAIL_API}/settings/sendAs`, token);
    const data = (await res.json()) as {
      sendAs?: Array<{ sendAsEmail?: string; verificationStatus?: string; isPrimary?: boolean }>;
    };
    const verifiedAliases = (data.sendAs || [])
      .filter((a) => a.isPrimary || a.verificationStatus === 'accepted')
      .map((a) => (a.sendAsEmail || '').toLowerCase())
      .filter(Boolean);

    const isOfficialAliasAuthorized =
      normalizedAuth === normalizedOfficial || verifiedAliases.includes(normalizedOfficial);

    return {
      authenticatedEmail: normalizedAuth,
      officialSenderEmail: normalizedOfficial,
      isOfficialAliasAuthorized,
      verifiedAliases,
      setupWarning: isOfficialAliasAuthorized
        ? undefined
        : `Your Google account (${normalizedAuth}) does not currently have verified Gmail "Send mail as" permission for ${normalizedOfficial}. To protect sender authenticity, you can create an official Gmail Draft or send from your verified account until the alias is configured in Gmail Settings.`,
    };
  } catch {
    const isSame = normalizedAuth === normalizedOfficial;
    return {
      authenticatedEmail: normalizedAuth,
      officialSenderEmail: normalizedOfficial,
      isOfficialAliasAuthorized: isSame,
      verifiedAliases: [normalizedAuth],
      setupWarning: isSame
        ? undefined
        : `Could not confirm Gmail Send-As permission for ${normalizedOfficial}. Create a Gmail Draft or configure ${normalizedOfficial} as a verified Send-As alias in Gmail Settings.`,
    };
  }
}

function encodeBase64Url(str: string): string {
  return Buffer.from(str, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function dispatchOfficialGmail(
  token: string,
  options: {
    fromEmail: string;
    to: string;
    cc?: string;
    subject: string;
    bodyText: string;
    mode: 'send' | 'draft';
    attachments?: Array<{ filename: string; mimeType: string; buffer: Buffer }>;
  }
): Promise<{ id: string; mode: 'send' | 'draft' }> {
  const boundary = `fsit_mail_${crypto.randomBytes(10).toString('hex')}`;
  const sanitizeHeader = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

  const headers = [
    `From: ${sanitizeHeader(options.fromEmail)}`,
    `To: ${sanitizeHeader(options.to)}`,
    options.cc ? `Cc: ${sanitizeHeader(options.cc)}` : null,
    `Subject: ${sanitizeHeader(options.subject)}`,
    'MIME-Version: 1.0',
  ].filter(Boolean) as string[];

  let rawMessage: string;

  if (options.attachments && options.attachments.length > 0) {
    headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
    const parts: string[] = [
      `--${boundary}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: 7bit\r\n\r\n${options.bodyText}\r\n`,
    ];

    for (const att of options.attachments) {
      const safeName = att.filename.replace(/["\r\n]/g, '');
      const b64 = att.buffer.toString('base64').replace(/.{76}/g, '$&\r\n');
      parts.push(
        `--${boundary}\r\nContent-Type: ${att.mimeType}; name="${safeName}"\r\nContent-Disposition: attachment; filename="${safeName}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64}\r\n`
      );
    }
    parts.push(`--${boundary}--`);
    rawMessage = `${headers.join('\r\n')}\r\n\r\n${parts.join('')}`;
  } else {
    headers.push('Content-Type: text/plain; charset="UTF-8"');
    rawMessage = `${headers.join('\r\n')}\r\n\r\n${options.bodyText}`;
  }

  const rawEncoded = encodeBase64Url(rawMessage);

  if (options.mode === 'draft') {
    const res = await googleFetch(`${GMAIL_API}/drafts`, token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { raw: rawEncoded } }),
    });
    const data = (await res.json()) as { id: string };
    return { id: data.id, mode: 'draft' };
  }

  const res = await googleFetch(`${GMAIL_API}/messages/send`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: rawEncoded }),
  });
  const data = (await res.json()) as { id: string };
  return { id: data.id, mode: 'send' };
}
