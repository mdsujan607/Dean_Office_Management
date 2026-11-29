export type UserRole = 'Administrator' | 'Editor' | 'Viewer';

export type MeetingType = 'Faculty Meeting' | 'EC Meeting' | 'AC Meeting';

export type MeetingStatus = 'Scheduled' | 'Completed' | 'Cancelled' | 'Postponed';

export type RecordStatus = 'Active' | 'Archived';

export type OCRStatus = 'Indexed' | 'Not Indexed' | 'Not Applicable';

export type PageId =
  | 'dashboard'
  | 'daily-schedules'
  | 'meetings'
  | 'meetings-faculty'
  | 'meetings-ec'
  | 'meetings-ac'
  | 'meeting-form'
  | 'meeting-detail'
  | 'memorandums'
  | 'memorandum-form'
  | 'memorandum-detail'
  | 'staff'
  | 'custom-module'
  | 'search'
  | 'reports'
  | 'admin-menus'
  | 'admin-users'
  | 'admin-backup'
  | 'admin-logs'
  | 'admin-config'
  | 'profile';

export interface UserRecord {
  userId: string;
  email: string;
  fullName: string;
  role: UserRole;
  department: string;
  status: 'Active' | 'Disabled';
  addedBy: string;
  createdAt: string;
  lastLoginAt: string;
}

export interface MeetingRecord {
  recordId: string;
  meetingType: MeetingType;
  title: string;
  referenceNumber: string;
  academicYear: string;
  semester: string;
  meetingDate: string;
  meetingTime: string;
  department: string;
  venue: string;
  chairperson: string;
  organizer: string;
  agenda: string;
  status: MeetingStatus;
  keywords: string;
  remarks: string;
  folderId: string;
  recordStatus: RecordStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemorandumRecord {
  recordId: string;
  memoNumber: string;
  title: string;
  memoDate: string;
  academicYear: string;
  semester: string;
  issuingOffice: string;
  recipientDepartment: string;
  memoCategory: string;
  referenceNumber: string;
  keywords: string;
  description: string;
  folderId: string;
  recordStatus: RecordStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StaffRecord {
  recordId: string;
  category: string;
  subcategory: string;
  title: string;
  referenceNumber: string;
  academicYear: string;
  semester: string;
  recordDate: string;
  department: string;
  contactPerson: string;
  keywords: string;
  remarks: string;
  folderId: string;
  recordStatus: RecordStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryRecord {
  categoryId: string;
  parentModule: string; // 'Root' | 'Meeting Management' | 'Memorandum' | 'Staff & Coordination' | custom main menu ID
  label: string;
  slug: string;
  driveFolderId: string;
  sortOrder: number;
  isSystemProtected: boolean;
  isEnabled: boolean;
  status: RecordStatus;
  updatedAt: string;
}

export interface SemesterRecord {
  semesterId: string;
  name: string;
  sortOrder: number;
  isActive: boolean;
}

export interface AcademicYearRecord {
  yearId: string;
  label: string;
  isCurrent: boolean;
  isActive: boolean;
}

export interface DocumentMetadata {
  documentId: string;
  recordId: string;
  driveFileId: string;
  driveFolderId: string;
  originalFileName: string;
  fileType: string;
  fileSize: number;
  module: string;
  subcategory: string;
  academicYear: string;
  semester: string;
  uploadDate: string;
  uploadedBy: string;
  updatedDate: string;
  keywords: string;
  ocrStatus: OCRStatus;
  extractedTextSnippet: string;
  documentStatus: RecordStatus;
  webViewLink?: string;
}

export interface EmailSharingLog {
  logId: string;
  sender: string;
  requestedAlias: string;
  recipient: string;
  cc: string;
  subject: string;
  documentIds: string;
  documentNames: string;
  sentAt: string;
  status: 'Sent' | 'Draft Created' | 'Failed';
  errorMessage: string;
}

export interface ActivityLog {
  activityId: string;
  timestamp: string;
  userEmail: string;
  userRole: string;
  action: string;
  module: string;
  targetRecordId: string;
  summary: string;
  status: 'Success' | 'Failed';
}

export type ScheduleSource = 'google-calendar' | 'portal' | 'synced';

export interface ScheduleEventRecord {
  scheduleId: string;
  googleEventId: string;
  calendarId: string;
  title: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  venue: string;
  category: string;
  notes: string;
  source: ScheduleSource;
  htmlLink: string;
  recordStatus: RecordStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsAppRecipient {
  recipientId: string;
  name: string;
  roleTitle: string;
  phone: string;
  receiveMorningSummary: boolean;
  receiveBeforeEventAlert: boolean;
  isActive: boolean;
  addedBy: string;
  createdAt: string;
}

export interface WhatsAppNotificationLog {
  logId: string;
  sentAt: string;
  triggerType: 'Morning Summary' | 'Before-Event Alert' | 'Manual Broadcast';
  scheduleDate: string;
  recipientCount: number;
  recipientsSummary: string;
  deliveryMethod: 'WhatsApp Cloud API' | 'WhatsApp Web Link' | 'Mixed';
  messagePreview: string;
  status: 'Sent' | 'Prepared' | 'Partial' | 'Failed';
  errorMessage: string;
}

export interface WhatsAppLinkItem {
  recipientId: string;
  name: string;
  roleTitle: string;
  phone: string;
  url: string;
}

export interface CalendarSyncResponse {
  events: ScheduleEventRecord[];
  calendarSynced: boolean;
  activeCalendarId: string;
  calendarError?: string;
  range: string;
  startDate: string;
  endDate: string;
}

export interface SystemConfig {
  mainDriveFolderId: string;
  authorizedDomain: string;
  officialSenderEmail: string;
  adminAllowlist: string[];
  databaseSpreadsheetId: string;
  defaultSemesters: string[];
  currentAcademicYear: string;
  currentSemester: string;
  lastBackupAt: string;
  lastBackupStatus: string;
  folderMap: Record<string, string>;
  calendarId?: string;
  timezone?: string;
  morningSummaryTime?: string;
  beforeEventMinutes?: number;
}

export interface BackupEntry {
  folderId: string;
  name: string;
  createdTime: string;
  snapshotFileId?: string;
  spreadsheetCopyId?: string;
  webViewLink?: string;
}

export interface GmailAliasStatus {
  authenticatedEmail: string;
  officialSenderEmail: string;
  isOfficialAliasAuthorized: boolean;
  verifiedAliases: string[];
  setupWarning?: string;
}

export interface WorkspaceBootstrapData {
  storageMode: 'google-workspace' | 'local-server';
  currentUser: UserRecord;
  config: SystemConfig;
  gmailStatus: GmailAliasStatus;
  users: UserRecord[];
  meetings: MeetingRecord[];
  memorandums: MemorandumRecord[];
  staffRecords: StaffRecord[];
  categories: CategoryRecord[];
  semesters: SemesterRecord[];
  academicYears: AcademicYearRecord[];
  documents: DocumentMetadata[];
  emailLogs: EmailSharingLog[];
  activityLogs: ActivityLog[];
  scheduleEvents: ScheduleEventRecord[];
  whatsappRecipients: WhatsAppRecipient[];
  whatsappLogs: WhatsAppNotificationLog[];
  whatsappApiConfigured: boolean;
  calendarSynced?: boolean;
  calendarError?: string;
  backups: BackupEntry[];
}
