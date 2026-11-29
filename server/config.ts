export const DEFAULT_CONFIG = {
  mainDriveFolderId: process.env.MAIN_DRIVE_FOLDER_ID || '1XPQbRFRUV9Bi9_r4tYSnZ3tuEGX9KUsD',
  authorizedDomain: (process.env.AUTHORIZED_DOMAIN || 'daffodilvarsity.edu.bd').toLowerCase(),
  officialSenderEmail: (process.env.OFFICIAL_SENDER_EMAIL || 'deanoffice-fsit@daffodilvarsity.edu.bd').toLowerCase(),
  adminAllowlist: (
    process.env.ADMIN_ALLOWLIST_EMAILS ||
    'mdsujan607@gmail.com,deanoffice-fsit@daffodilvarsity.edu.bd'
  )
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
  defaultSemesters: ['Spring', 'Summer', 'Fall'],
  defaultAcademicYears: ['2024-2025', '2025-2026', '2026-2027'],
  currentAcademicYear: '2026-2027',
  currentSemester: 'Fall',
  spreadsheetName: 'FSIT_Dean_Office_Master_Database',
  configFileName: 'system_config.json',
  calendarId: (process.env.FSIT_CALENDAR_ID || 'deanoffice-fsit@daffodilvarsity.edu.bd').toLowerCase(),
  timezone: 'Asia/Dhaka',
  morningSummaryTime: '08:30',
  beforeEventMinutes: 30,
};

export const ALLOWED_EXTENSIONS = new Set(['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png']);

export const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

export const OCR_ELIGIBLE_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB per file

export const SHEET_SCHEMAS: Record<string, string[]> = {
  Users: [
    'userId',
    'email',
    'fullName',
    'role',
    'department',
    'status',
    'addedBy',
    'createdAt',
    'lastLoginAt',
  ],
  Meetings: [
    'recordId',
    'meetingType',
    'title',
    'referenceNumber',
    'academicYear',
    'semester',
    'meetingDate',
    'meetingTime',
    'department',
    'venue',
    'chairperson',
    'organizer',
    'agenda',
    'status',
    'keywords',
    'remarks',
    'folderId',
    'recordStatus',
    'createdBy',
    'createdAt',
    'updatedAt',
  ],
  Memorandums: [
    'recordId',
    'memoNumber',
    'title',
    'memoDate',
    'academicYear',
    'semester',
    'issuingOffice',
    'recipientDepartment',
    'memoCategory',
    'referenceNumber',
    'keywords',
    'description',
    'folderId',
    'recordStatus',
    'createdBy',
    'createdAt',
    'updatedAt',
  ],
  Staff_Records: [
    'recordId',
    'category',
    'subcategory',
    'title',
    'referenceNumber',
    'academicYear',
    'semester',
    'recordDate',
    'department',
    'contactPerson',
    'keywords',
    'remarks',
    'folderId',
    'recordStatus',
    'createdBy',
    'createdAt',
    'updatedAt',
  ],
  Categories: [
    'categoryId',
    'parentModule',
    'label',
    'slug',
    'driveFolderId',
    'sortOrder',
    'isSystemProtected',
    'isEnabled',
    'status',
    'updatedAt',
  ],
  Semesters: ['semesterId', 'name', 'sortOrder', 'isActive'],
  Academic_Years: ['yearId', 'label', 'isCurrent', 'isActive'],
  Document_Metadata: [
    'documentId',
    'recordId',
    'driveFileId',
    'driveFolderId',
    'originalFileName',
    'fileType',
    'fileSize',
    'module',
    'subcategory',
    'academicYear',
    'semester',
    'uploadDate',
    'uploadedBy',
    'updatedDate',
    'keywords',
    'ocrStatus',
    'extractedTextSnippet',
    'documentStatus',
  ],
  Email_Sharing_Logs: [
    'logId',
    'sender',
    'requestedAlias',
    'recipient',
    'cc',
    'subject',
    'documentIds',
    'documentNames',
    'sentAt',
    'status',
    'errorMessage',
  ],
  Activity_Logs: [
    'activityId',
    'timestamp',
    'userEmail',
    'userRole',
    'action',
    'module',
    'targetRecordId',
    'summary',
    'status',
  ],
  Daily_Schedules: [
    'scheduleId',
    'googleEventId',
    'calendarId',
    'title',
    'eventDate',
    'startTime',
    'endTime',
    'allDay',
    'venue',
    'category',
    'notes',
    'source',
    'htmlLink',
    'recordStatus',
    'createdBy',
    'createdAt',
    'updatedAt',
  ],
  WhatsApp_Recipients: [
    'recipientId',
    'name',
    'roleTitle',
    'phone',
    'receiveMorningSummary',
    'receiveBeforeEventAlert',
    'isActive',
    'addedBy',
    'createdAt',
  ],
  WhatsApp_Notification_Logs: [
    'logId',
    'sentAt',
    'triggerType',
    'scheduleDate',
    'recipientCount',
    'recipientsSummary',
    'deliveryMethod',
    'messagePreview',
    'status',
    'errorMessage',
  ],
};

export function validateUploadedFile(fileName: string, mimeType: string, size: number): string | null {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return `Unsupported file extension ".${ext}". Allowed formats: PDF, DOC, DOCX, JPG, JPEG, PNG.`;
  }
  if (mimeType && !ALLOWED_MIME_TYPES.has(mimeType.toLowerCase()) && mimeType !== 'application/octet-stream') {
    return `Unsupported file MIME type "${mimeType}". Allowed formats: PDF, DOC, DOCX, JPG, JPEG, PNG.`;
  }
  if (size <= 0) {
    return 'Uploaded file is empty.';
  }
  if (size > MAX_FILE_SIZE_BYTES) {
    return `File exceeds the maximum allowed size of ${Math.round(MAX_FILE_SIZE_BYTES / (1024 * 1024))} MB.`;
  }
  return null;
}
