import * as googleApi from './googleApi.ts';
import * as localStore from './localStore.ts';
import type {
  ActivityLog,
  BackupEntry,
  GmailAliasStatus,
  SystemConfig,
} from '../src/types.ts';

export {
  isLocalSessionToken,
  issueLocalSessionToken,
  verifyInlinePreviewSignature,
  generateFullLocalRepositoryZipBuffer,
} from './localStore.ts';

export async function verifyAccessToken(token: string) {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.verifyLocalSessionToken(token);
  }
  return googleApi.verifyGoogleAccessToken(token);
}

export async function ensureWorkspaceFolderHierarchy(
  token: string,
  mainParentFolderId: string,
  semesters?: string[],
  staffSubcategories?: string[]
): Promise<Record<string, string>> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localEnsureFolderHierarchy(mainParentFolderId, semesters, staffSubcategories);
  }
  return googleApi.ensureWorkspaceFolderHierarchy(token, mainParentFolderId, semesters, staffSubcategories);
}

export async function findOrCreateFolder(token: string, parentId: string, folderName: string): Promise<string> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localFindOrCreateFolder(parentId, folderName);
  }
  return googleApi.findOrCreateFolder(token, parentId, folderName);
}

export async function renameDriveFolder(token: string, folderId: string, newName: string): Promise<void> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localRenameFolder(folderId, newName);
  }
  return googleApi.renameDriveFolder(token, folderId, newName);
}

export async function loadOrSaveConfigFile(
  token: string,
  configFolderId: string,
  fallbackConfig: SystemConfig
): Promise<{ config: SystemConfig; configFileId: string }> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localLoadOrSaveConfig(configFolderId, fallbackConfig);
  }
  return googleApi.loadOrSaveConfigFile(token, configFolderId, fallbackConfig);
}

export async function persistConfigFile(
  token: string,
  configFolderId: string,
  config: SystemConfig
): Promise<void> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localPersistConfig(configFolderId, config);
  }
  return googleApi.persistConfigFile(token, configFolderId, config);
}

export async function ensureMasterDatabaseSpreadsheet(
  token: string,
  masterDbFolderId: string
): Promise<string> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localEnsureMasterDatabase();
  }
  return googleApi.ensureMasterDatabaseSpreadsheet(token, masterDbFolderId);
}

export async function readAllDatabaseSheets(token: string, spreadsheetId: string) {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localReadAllDatabaseSheets();
  }
  return googleApi.readAllDatabaseSheets(token, spreadsheetId);
}

export async function appendSheetRow(
  token: string,
  spreadsheetId: string,
  sheetName: string,
  record: Record<string, unknown>
): Promise<void> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localAppendSheetRow(sheetName, record);
  }
  return googleApi.appendSheetRow(token, spreadsheetId, sheetName, record);
}

export async function overwriteSheetTable(
  token: string,
  spreadsheetId: string,
  sheetName: string,
  records: Record<string, unknown>[]
): Promise<void> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localOverwriteSheetTable(sheetName, records);
  }
  return googleApi.overwriteSheetTable(token, spreadsheetId, sheetName, records);
}

export async function updateSheetRowById(
  token: string,
  spreadsheetId: string,
  sheetName: string,
  idField: string,
  idValue: string,
  updater: (existing: Record<string, string>) => Record<string, unknown>
): Promise<boolean> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localUpdateSheetRowById(sheetName, idField, idValue, updater);
  }
  return googleApi.updateSheetRowById(token, spreadsheetId, sheetName, idField, idValue, updater);
}

export async function logActivity(
  token: string,
  spreadsheetId: string,
  entry: Omit<ActivityLog, 'activityId' | 'timestamp'>
): Promise<void> {
  if (localStore.isLocalSessionToken(token)) {
    await localStore.localAppendSheetRow('Activity_Logs', {
      activityId: `ACT-${Date.now().toString(36).toUpperCase()}`,
      timestamp: new Date().toISOString(),
      ...entry,
    });
    return;
  }
  return googleApi.logActivity(token, spreadsheetId, entry);
}

export async function uploadBufferToDrive(
  token: string,
  parentId: string,
  buffer: Buffer,
  fileName: string,
  mimeType: string
) {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localUploadBuffer(parentId, buffer, fileName, mimeType);
  }
  return googleApi.uploadBufferToDrive(token, parentId, buffer, fileName, mimeType);
}

export async function replaceDriveFileContent(
  token: string,
  fileId: string,
  buffer: Buffer,
  fileName: string,
  mimeType: string
) {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localReplaceFileContent(fileId, buffer, fileName, mimeType);
  }
  return googleApi.replaceDriveFileContent(token, fileId, buffer, fileName, mimeType);
}

export async function moveDriveFile(token: string, fileId: string, targetFolderId: string): Promise<void> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localMoveFile(fileId, targetFolderId);
  }
  return googleApi.moveDriveFile(token, fileId, targetFolderId);
}

export async function downloadDriveFileRaw(token: string, fileId: string) {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localDownloadFileRaw(fileId);
  }
  return googleApi.downloadDriveFileRaw(token, fileId);
}

export async function downloadLocalFileRawForInline(fileId: string) {
  return localStore.localDownloadFileRaw(fileId);
}

export async function extractTextViaDriveOcr(
  token: string,
  fileId: string,
  mimeType: string
): Promise<string> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localExtractText(fileId, mimeType);
  }
  return googleApi.extractTextViaDriveOcr(token, fileId, mimeType);
}

export async function searchDriveFullTextIds(token: string, queryText: string): Promise<Set<string>> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localSearchFullTextIds(queryText);
  }
  return googleApi.searchDriveFullTextIds(token, queryText);
}

export async function grantRestrictedDriveReadAccess(
  token: string,
  fileId: string,
  recipientEmail: string
): Promise<void> {
  if (localStore.isLocalSessionToken(token)) return;
  return googleApi.grantRestrictedDriveReadAccess(token, fileId, recipientEmail);
}

export async function listDriveFolderChildren(token: string, folderId: string) {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localListFolderChildren(folderId);
  }
  return googleApi.listDriveFolderChildren(token, folderId);
}

export async function createDatedBackup(
  token: string,
  backupRootFolderId: string,
  spreadsheetId: string,
  config: SystemConfig,
  dbSnapshot: unknown
): Promise<BackupEntry> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localCreateDatedBackup(backupRootFolderId, config, dbSnapshot);
  }
  return googleApi.createDatedBackup(token, backupRootFolderId, spreadsheetId, config, dbSnapshot);
}

export async function listBackups(token: string, backupRootFolderId: string): Promise<BackupEntry[]> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localListBackups(backupRootFolderId);
  }
  return googleApi.listBackups(token, backupRootFolderId);
}

export async function verifyGmailSendAsStatus(
  token: string,
  authenticatedEmail: string,
  officialSenderEmail: string
): Promise<GmailAliasStatus> {
  if (localStore.isLocalSessionToken(token)) {
    return localStore.localGmailStatus(authenticatedEmail, officialSenderEmail);
  }
  return googleApi.verifyGmailSendAsStatus(token, authenticatedEmail, officialSenderEmail);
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
): Promise<{ id: string; mode: 'send' | 'draft'; gmailComposeUrl?: string }> {
  if (localStore.isLocalSessionToken(token)) {
    const params = new URLSearchParams({
      view: 'cm',
      fs: '1',
      to: options.to,
      su: options.subject,
      body: options.bodyText,
    });
    if (options.cc) params.set('cc', options.cc);
    return {
      id: `COMPOSE-${Date.now().toString(36).toUpperCase()}`,
      mode: 'draft',
      gmailComposeUrl: `https://mail.google.com/mail/?${params.toString()}`,
    };
  }
  return googleApi.dispatchOfficialGmail(token, options);
}
