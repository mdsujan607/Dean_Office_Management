import { getAccessToken } from './auth';
import type {
  AcademicYearRecord,
  BackupEntry,
  CalendarSyncResponse,
  CategoryRecord,
  DocumentMetadata,
  MeetingRecord,
  MemorandumRecord,
  ScheduleEventRecord,
  SemesterRecord,
  StaffRecord,
  SystemConfig,
  UserRecord,
  WhatsAppLinkItem,
  WhatsAppNotificationLog,
  WhatsAppRecipient,
  WorkspaceBootstrapData,
} from '../types';

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = getAccessToken();
  if (!token) {
    throw new ApiError('Your session has expired. Please sign in with Google again.', 401);
  }
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const data = (await res.json()) as { error?: string; code?: string };
      if (data.error) msg = data.error;
      if (data.code) code = data.code;
    } catch {
      // ignore
    }
    throw new ApiError(msg, res.status, code);
  }
  return (await res.json()) as T;
}

export function fetchBootstrap(): Promise<WorkspaceBootstrapData> {
  return apiFetch<WorkspaceBootstrapData>('/api/bootstrap');
}

// Meetings
export function createMeeting(payload: Partial<MeetingRecord>): Promise<MeetingRecord> {
  return apiFetch<MeetingRecord>('/api/meetings', { method: 'POST', body: JSON.stringify(payload) });
}
export function updateMeeting(id: string, payload: Partial<MeetingRecord>): Promise<MeetingRecord> {
  return apiFetch<MeetingRecord>(`/api/meetings/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}
export function archiveMeeting(id: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/meetings/${encodeURIComponent(id)}/archive`, { method: 'POST' });
}
export function restoreMeeting(id: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/meetings/${encodeURIComponent(id)}/restore`, { method: 'POST' });
}

// Memorandums
export function createMemorandum(payload: Partial<MemorandumRecord>): Promise<MemorandumRecord> {
  return apiFetch<MemorandumRecord>('/api/memorandums', { method: 'POST', body: JSON.stringify(payload) });
}
export function updateMemorandum(id: string, payload: Partial<MemorandumRecord>): Promise<MemorandumRecord> {
  return apiFetch<MemorandumRecord>(`/api/memorandums/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}
export function archiveMemorandum(id: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/memorandums/${encodeURIComponent(id)}/archive`, { method: 'POST' });
}
export function restoreMemorandum(id: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/memorandums/${encodeURIComponent(id)}/restore`, { method: 'POST' });
}

// Staff & Coordination
export function createStaffRecord(
  payload: Partial<StaffRecord> & { parentModule?: string }
): Promise<StaffRecord> {
  return apiFetch<StaffRecord>('/api/staff-records', { method: 'POST', body: JSON.stringify(payload) });
}
export function updateStaffRecord(id: string, payload: Partial<StaffRecord>): Promise<StaffRecord> {
  return apiFetch<StaffRecord>(`/api/staff-records/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}
export function archiveStaffRecord(id: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/staff-records/${encodeURIComponent(id)}/archive`, { method: 'POST' });
}
export function restoreStaffRecord(id: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/staff-records/${encodeURIComponent(id)}/restore`, { method: 'POST' });
}

// Documents Upload (XHR for live upload progress indicator)
export function uploadDocumentsWithProgress(
  formData: FormData,
  onProgress?: (percent: number) => void
): Promise<{ documents: DocumentMetadata[] }> {
  return new Promise((resolve, reject) => {
    const token = getAccessToken();
    if (!token) {
      reject(new ApiError('Session expired. Please sign in again.', 401));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/documents/upload', true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}') as {
          documents?: DocumentMetadata[];
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && parsed.documents) {
          resolve({ documents: parsed.documents });
        } else {
          reject(new ApiError(parsed.error || `Upload failed (${xhr.status})`, xhr.status));
        }
      } catch {
        reject(new ApiError(`Upload failed (${xhr.status})`, xhr.status));
      }
    };

    xhr.onerror = () => reject(new ApiError('Network error during file upload.', 0));
    xhr.send(formData);
  });
}

export function replaceDocumentFile(docId: string, file: File): Promise<{ success: boolean }> {
  const fd = new FormData();
  fd.append('file', file);
  return apiFetch(`/api/documents/${encodeURIComponent(docId)}/replace`, {
    method: 'POST',
    body: fd,
  });
}

export function removeAttachment(docId: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/documents/${encodeURIComponent(docId)}`, { method: 'DELETE' });
}

export function runDocumentOcr(
  docId: string
): Promise<{ success: boolean; ocrStatus: string; extractedTextSnippet: string }> {
  return apiFetch(`/api/documents/${encodeURIComponent(docId)}/ocr`, { method: 'POST' });
}

export async function downloadOriginalDocument(docId: string, fallbackName: string): Promise<void> {
  const token = getAccessToken();
  if (!token) throw new ApiError('Session expired. Please sign in again.', 401);

  const res = await fetch(`/api/documents/${encodeURIComponent(docId)}/download`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Download failed' }));
    throw new ApiError(err.error || 'Download failed', res.status);
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, fallbackName);
}

export async function downloadDocumentsAsZip(documentIds: string[]): Promise<void> {
  const token = getAccessToken();
  if (!token) throw new ApiError('Session expired. Please sign in again.', 401);

  const res = await fetch('/api/documents/zip', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ documentIds }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'ZIP download failed' }));
    throw new ApiError(err.error || 'ZIP download failed', res.status);
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, `FSIT_Documents_${new Date().toISOString().slice(0, 10)}.zip`);
}

export function searchDriveFullText(q: string): Promise<{ driveMatchedFileIds: string[] }> {
  return apiFetch(`/api/search?q=${encodeURIComponent(q)}`);
}

// Official Email Sharing
export function shareOfficialEmail(payload: {
  to: string;
  cc?: string;
  subject: string;
  message: string;
  documentIds: string[];
  shareMode: 'send' | 'draft';
  includeAttachments: boolean;
  grantRestrictedDriveAccess: boolean;
  allowFallbackSender?: boolean;
}) {
  return apiFetch<{ success: boolean; mode: 'send' | 'draft'; gmailComposeUrl?: string }>('/api/email/share', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// Admin Panel APIs
export function createCategory(parentModule: string, label: string): Promise<CategoryRecord> {
  return apiFetch('/api/admin/categories', {
    method: 'POST',
    body: JSON.stringify({ parentModule, label }),
  });
}
export function updateCategory(id: string, patch: Partial<CategoryRecord>): Promise<CategoryRecord> {
  return apiFetch(`/api/admin/categories/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}
export function createSemester(name: string): Promise<SemesterRecord> {
  return apiFetch('/api/admin/semesters', { method: 'POST', body: JSON.stringify({ name }) });
}
export function createAcademicYear(label: string, isCurrent: boolean): Promise<AcademicYearRecord> {
  return apiFetch('/api/admin/academic-years', {
    method: 'POST',
    body: JSON.stringify({ label, isCurrent }),
  });
}
export function addUser(payload: Partial<UserRecord>): Promise<UserRecord> {
  return apiFetch('/api/admin/users', { method: 'POST', body: JSON.stringify(payload) });
}
export function updateUser(id: string, patch: Partial<UserRecord>): Promise<UserRecord> {
  return apiFetch(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}
export function runBackupNow(): Promise<BackupEntry> {
  return apiFetch('/api/admin/backups/run', { method: 'POST' });
}
export function restoreBackupSnapshot(snapshotFileId: string): Promise<{ success: boolean }> {
  return apiFetch('/api/admin/backups/restore', {
    method: 'POST',
    body: JSON.stringify({ snapshotFileId }),
  });
}
export function syncDriveAndSheets(): Promise<{
  verifiedFolders: number;
  discoveredCount: number;
  discoveredFiles: string[];
}> {
  return apiFetch('/api/admin/sync', { method: 'POST' });
}
export function updateSystemConfig(patch: Partial<SystemConfig>): Promise<SystemConfig> {
  return apiFetch('/api/admin/config', { method: 'PUT', body: JSON.stringify(patch) });
}

export async function downloadAppsScriptBundleZip(): Promise<void> {
  const token = getAccessToken();
  if (!token) throw new ApiError('Session expired. Please sign in again.', 401);

  const res = await fetch('/api/admin/apps-script-bundle', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Export failed' }));
    throw new ApiError(err.error || 'Export failed', res.status);
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, 'FSIT_Dean_Office_AppsScript_Bundle.zip');
}

export async function downloadPublicAppsScriptKit(): Promise<void> {
  const res = await fetch('/api/export/apps-script-public');
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Download failed' }));
    throw new ApiError(err.error || 'Download failed', res.status);
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, 'FSIT_Dean_Office_AppsScript_Bundle.zip');
}

export async function downloadFullRepositoryZip(): Promise<void> {
  const token = getAccessToken();
  if (!token) throw new ApiError('Session expired. Please sign in again.', 401);

  const res = await fetch('/api/admin/export-repository-zip', {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Repository export failed' }));
    throw new ApiError(err.error || 'Repository export failed', res.status);
  }
  const blob = await res.blob();
  triggerBlobDownload(blob, `FSIT_Dean_Office_Repository_${new Date().toISOString().slice(0, 10)}.zip`);
}

// Daily Schedules of FSIT (Google Calendar + WhatsApp)
export function fetchSchedules(params: {
  range: 'today' | 'tomorrow' | 'week' | 'custom';
  date?: string;
  calendarId?: string;
}): Promise<CalendarSyncResponse> {
  const qs = new URLSearchParams({ range: params.range });
  if (params.date) qs.set('date', params.date);
  if (params.calendarId) qs.set('calendarId', params.calendarId);
  return apiFetch<CalendarSyncResponse>(`/api/schedules?${qs.toString()}`);
}

export function createScheduleEvent(
  payload: Partial<ScheduleEventRecord> & { syncToGoogleCalendar?: boolean }
): Promise<{ event: ScheduleEventRecord; calendarSynced: boolean; calendarWarning?: string }> {
  return apiFetch('/api/schedules', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateScheduleEvent(
  id: string,
  payload: Partial<ScheduleEventRecord>
): Promise<{ event: ScheduleEventRecord; calendarSynced: boolean; calendarWarning?: string }> {
  return apiFetch(`/api/schedules/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteScheduleEvent(
  id: string,
  calendarId?: string
): Promise<{ success: boolean; calendarDeleted: boolean }> {
  const qs = calendarId ? `?calendarId=${encodeURIComponent(calendarId)}` : '';
  return apiFetch(`/api/schedules/${encodeURIComponent(id)}${qs}`, {
    method: 'DELETE',
  });
}

export function updateScheduleSettings(payload: {
  calendarId?: string;
  morningSummaryTime?: string;
  beforeEventMinutes?: number;
}): Promise<SystemConfig> {
  return apiFetch('/api/schedules/settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function addWhatsAppRecipient(payload: {
  name: string;
  roleTitle?: string;
  phone: string;
  receiveMorningSummary?: boolean;
  receiveBeforeEventAlert?: boolean;
}): Promise<WhatsAppRecipient> {
  return apiFetch('/api/whatsapp/recipients', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateWhatsAppRecipient(
  id: string,
  patch: Partial<WhatsAppRecipient>
): Promise<WhatsAppRecipient> {
  return apiFetch(`/api/whatsapp/recipients/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function deleteWhatsAppRecipient(id: string): Promise<{ success: boolean }> {
  return apiFetch(`/api/whatsapp/recipients/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function dispatchWhatsAppNotification(payload: {
  triggerType: 'Morning Summary' | 'Before-Event Alert' | 'Manual Broadcast';
  scheduleDate: string;
  eventId?: string;
  recipientIds?: string[];
  customMessage?: string;
  deliveryMode: 'links' | 'auto-api';
}): Promise<{
  messageText: string;
  whatsappLinks: WhatsAppLinkItem[];
  apiResults: Array<{
    recipientId: string;
    name: string;
    phone: string;
    ok: boolean;
    messageId?: string;
    error?: string;
  }>;
  log: WhatsAppNotificationLog;
  apiConfigured: boolean;
}> {
  return apiFetch('/api/whatsapp/notify', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
