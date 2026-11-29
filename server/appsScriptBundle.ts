import JSZip from 'jszip';
import type { SystemConfig } from '../src/types.ts';

export async function generateAppsScriptZipBuffer(config: SystemConfig): Promise<Buffer> {
  const zip = new JSZip();

  zip.file(
    'appsscript.json',
    JSON.stringify(
      {
        timeZone: 'Asia/Dhaka',
        dependencies: {
          enabledAdvancedServices: [
            {
              userSymbol: 'Drive',
              version: 'v3',
              serviceId: 'drive',
            },
          ],
        },
        exceptionLogging: 'STACKDRIVER',
        runtimeVersion: 'V8',
        webapp: {
          executeAs: 'USER_DEPLOYING',
          access: 'DOMAIN',
        },
      },
      null,
      2
    )
  );

  zip.file(
    'Config.gs',
    `/**
 * Dean Office Management System – FSIT
 * Configuration Manager (uses Script Properties — never hardcode secrets)
 */
var FSIT_DEFAULTS = {
  MAIN_DRIVE_FOLDER_ID: '${config.mainDriveFolderId}',
  AUTHORIZED_DOMAIN: '${config.authorizedDomain}',
  OFFICIAL_SENDER_EMAIL: '${config.officialSenderEmail}',
  ADMIN_ALLOWLIST: '${config.adminAllowlist.join(',')}',
  DATABASE_SPREADSHEET_ID: '${config.databaseSpreadsheetId || ''}',
  DEFAULT_SEMESTERS: '${config.defaultSemesters.join(',')}',
  CURRENT_ACADEMIC_YEAR: '${config.currentAcademicYear}',
  CURRENT_SEMESTER: '${config.currentSemester}'
};

function getSystemConfig() {
  var props = PropertiesService.getScriptProperties();
  var stored = props.getProperties();
  return {
    mainDriveFolderId: stored.MAIN_DRIVE_FOLDER_ID || FSIT_DEFAULTS.MAIN_DRIVE_FOLDER_ID,
    authorizedDomain: (stored.AUTHORIZED_DOMAIN || FSIT_DEFAULTS.AUTHORIZED_DOMAIN).toLowerCase(),
    officialSenderEmail: (stored.OFFICIAL_SENDER_EMAIL || FSIT_DEFAULTS.OFFICIAL_SENDER_EMAIL).toLowerCase(),
    adminAllowlist: (stored.ADMIN_ALLOWLIST || FSIT_DEFAULTS.ADMIN_ALLOWLIST)
      .split(',')
      .map(function (e) { return e.trim().toLowerCase(); })
      .filter(Boolean),
    databaseSpreadsheetId: stored.DATABASE_SPREADSHEET_ID || FSIT_DEFAULTS.DATABASE_SPREADSHEET_ID,
    defaultSemesters: (stored.DEFAULT_SEMESTERS || FSIT_DEFAULTS.DEFAULT_SEMESTERS)
      .split(',')
      .map(function (s) { return s.trim(); })
      .filter(Boolean),
    currentAcademicYear: stored.CURRENT_ACADEMIC_YEAR || FSIT_DEFAULTS.CURRENT_ACADEMIC_YEAR,
    currentSemester: stored.CURRENT_SEMESTER || FSIT_DEFAULTS.CURRENT_SEMESTER
  };
}

function updateSystemConfig(patch) {
  requireRole_(['Administrator']);
  var props = PropertiesService.getScriptProperties();
  Object.keys(patch).forEach(function (k) {
    if (patch[k] !== undefined && patch[k] !== null) {
      props.setProperty(k, String(patch[k]));
    }
  });
  return getSystemConfig();
}
`
  );

  zip.file(
    'Code.gs',
    `/**
 * Dean Office Management System – FSIT
 * Entry Point & Server-Side Access Control
 */
function doGet() {
  var user = verifyAuthorizedUser_();
  var template = HtmlService.createTemplateFromFile('Index');
  template.currentUserJson = JSON.stringify(user);
  return template
    .evaluate()
    .setTitle('Dean Office Management System – FSIT')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function verifyAuthorizedUser_() {
  var email = (Session.getActiveUser().getEmail() || '').toLowerCase().trim();
  if (!email) {
    throw new Error('Access denied: Unable to verify Google Workspace identity.');
  }
  var cfg = getSystemConfig();
  var isDomainUser = email.endsWith('@' + cfg.authorizedDomain);
  var isAllowlistedAdmin = cfg.adminAllowlist.indexOf(email) !== -1;

  if (!isDomainUser && !isAllowlistedAdmin) {
    throw new Error('Access denied: Only authorized @' + cfg.authorizedDomain + ' personnel may access FSIT Dean Office.');
  }

  var users = getSheetRecords_('Users');
  var existing = users.filter(function (u) { return (u.email || '').toLowerCase() === email; })[0];
  if (existing && existing.status === 'Disabled') {
    throw new Error('Access denied: Account is disabled. Contact the FSIT Administrator.');
  }

  var role = existing ? existing.role : (isAllowlistedAdmin ? 'Administrator' : 'Viewer');
  return { email: email, role: role, fullName: existing ? existing.fullName : email.split('@')[0] };
}

function requireRole_(allowedRoles) {
  var user = verifyAuthorizedUser_();
  if (allowedRoles.indexOf(user.role) === -1) {
    throw new Error('Forbidden: Requires role ' + allowedRoles.join(' or ') + '.');
  }
  return user;
}

function bootstrapSystem() {
  var user = verifyAuthorizedUser_();
  var folderMap = initializeFolderHierarchy_();
  var spreadsheetId = ensureMasterSpreadsheet_(folderMap['00_System/Master Database']);
  return {
    user: user,
    config: getSystemConfig(),
    spreadsheetId: spreadsheetId,
    folderMap: folderMap
  };
}
`
  );

  zip.file(
    'DriveService.gs',
    `/**
 * Google Drive Advanced Service (Shared Drive Compatible)
 */
function findOrCreateFolder_(parentId, name) {
  var escaped = name.replace(/'/g, "\\\\'");
  var q = "mimeType='application/vnd.google-apps.folder' and name='" + escaped + "' and '" + parentId + "' in parents and trashed=false";
  var list = Drive.Files.list({
    q: q,
    fields: 'files(id,name)',
    supportsAllDrives: true,
    includeItemsFromAllDrives: true
  });
  if (list.files && list.files.length > 0) return list.files[0].id;

  var created = Drive.Files.create(
    { name: name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId] },
    null,
    { supportsAllDrives: true, fields: 'id' }
  );
  return created.id;
}

function initializeFolderHierarchy_() {
  var cfg = getSystemConfig();
  var rootId = findOrCreateFolder_(cfg.mainDriveFolderId, 'Dean Office Management – FSIT');
  var sysId = findOrCreateFolder_(rootId, '00_System');
  var meetingsId = findOrCreateFolder_(rootId, '01_Meetings');
  var memoId = findOrCreateFolder_(rootId, '02_Memorandum');
  var staffId = findOrCreateFolder_(rootId, '03_Staff_and_Coordination');
  var archiveId = findOrCreateFolder_(rootId, '99_Archive');

  var map = {
    root: rootId,
    '00_System': sysId,
    '00_System/Master Database': findOrCreateFolder_(sysId, 'Master Database'),
    '00_System/Configuration': findOrCreateFolder_(sysId, 'Configuration'),
    '00_System/Backup': findOrCreateFolder_(sysId, 'Backup'),
    '00_System/Activity Logs': findOrCreateFolder_(sysId, 'Activity Logs'),
    '01_Meetings': meetingsId,
    '02_Memorandum': memoId,
    '03_Staff_and_Coordination': staffId,
    '99_Archive': archiveId
  };

  ['Faculty Meeting', 'EC Meeting', 'AC Meeting'].forEach(function (type) {
    var typeId = findOrCreateFolder_(meetingsId, type);
    map['01_Meetings/' + type] = typeId;
    cfg.defaultSemesters.forEach(function (sem) {
      map['01_Meetings/' + type + '/' + sem] = findOrCreateFolder_(typeId, sem);
    });
  });

  cfg.defaultSemesters.forEach(function (sem) {
    map['02_Memorandum/' + sem] = findOrCreateFolder_(memoId, sem);
  });

  ['Faculty', 'Administration', 'Supporting Staff'].forEach(function (cat) {
    map['03_Staff_and_Coordination/' + cat] = findOrCreateFolder_(staffId, cat);
  });

  return map;
}

function uploadBase64File_(folderId, fileName, mimeType, base64Data) {
  requireRole_(['Administrator', 'Editor']);
  var allowed = ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png'];
  if (allowed.indexOf(mimeType) === -1) {
    throw new Error('Unsupported file format: ' + mimeType);
  }
  var blob = Utilities.newBlob(Utilities.base64Decode(base64Data), mimeType, fileName);
  var file = Drive.Files.create(
    { name: fileName, parents: [folderId] },
    blob,
    { supportsAllDrives: true, fields: 'id,name,size,mimeType,webViewLink' }
  );
  return file;
}
`
  );

  zip.file(
    'SheetsService.gs',
    `/**
 * Google Sheets Master Database Service (with LockService Concurrency Safety)
 */
var FSIT_SHEETS = {
  Users: ['userId','email','fullName','role','department','status','addedBy','createdAt','lastLoginAt'],
  Meetings: ['recordId','meetingType','title','referenceNumber','academicYear','semester','meetingDate','meetingTime','department','venue','chairperson','organizer','agenda','status','keywords','remarks','folderId','recordStatus','createdBy','createdAt','updatedAt'],
  Memorandums: ['recordId','memoNumber','title','memoDate','academicYear','semester','issuingOffice','recipientDepartment','memoCategory','referenceNumber','keywords','description','folderId','recordStatus','createdBy','createdAt','updatedAt'],
  Staff_Records: ['recordId','category','subcategory','title','referenceNumber','academicYear','semester','recordDate','department','contactPerson','keywords','remarks','folderId','recordStatus','createdBy','createdAt','updatedAt'],
  Categories: ['categoryId','parentModule','label','slug','driveFolderId','sortOrder','isSystemProtected','isEnabled','status','updatedAt'],
  Semesters: ['semesterId','name','sortOrder','isActive'],
  Academic_Years: ['yearId','label','isCurrent','isActive'],
  Document_Metadata: ['documentId','recordId','driveFileId','driveFolderId','originalFileName','fileType','fileSize','module','subcategory','academicYear','semester','uploadDate','uploadedBy','updatedDate','keywords','ocrStatus','extractedTextSnippet','documentStatus'],
  Email_Sharing_Logs: ['logId','sender','requestedAlias','recipient','cc','subject','documentIds','documentNames','sentAt','status','errorMessage'],
  Activity_Logs: ['activityId','timestamp','userEmail','userRole','action','module','targetRecordId','summary','status']
};

function ensureMasterSpreadsheet_(masterDbFolderId) {
  var cfg = getSystemConfig();
  if (cfg.databaseSpreadsheetId) return cfg.databaseSpreadsheetId;

  var q = "name='FSIT_Dean_Office_Master_Database' and '" + masterDbFolderId + "' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
  var found = Drive.Files.list({ q: q, supportsAllDrives: true, includeItemsFromAllDrives: true, fields: 'files(id)' });
  if (found.files && found.files.length > 0) {
    PropertiesService.getScriptProperties().setProperty('DATABASE_SPREADSHEET_ID', found.files[0].id);
    return found.files[0].id;
  }

  var ss = SpreadsheetApp.create('FSIT_Dean_Office_Master_Database');
  var id = ss.getId();
  Drive.Files.update({}, id, null, { addParents: masterDbFolderId, supportsAllDrives: true });

  var names = Object.keys(FSIT_SHEETS);
  ss.getSheets()[0].setName(names[0]).appendRow(FSIT_SHEETS[names[0]]);
  for (var i = 1; i < names.length; i++) {
    ss.insertSheet(names[i]).appendRow(FSIT_SHEETS[names[i]]);
  }
  PropertiesService.getScriptProperties().setProperty('DATABASE_SPREADSHEET_ID', id);
  return id;
}

function getSheetRecords_(sheetName) {
  var cfg = getSystemConfig();
  if (!cfg.databaseSpreadsheetId) return [];
  var sheet = SpreadsheetApp.openById(cfg.databaseSpreadsheetId).getSheetByName(sheetName);
  if (!sheet) return [];
  var values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  var headers = values[0];
  return values.slice(1).map(function (row) {
    var obj = {};
    headers.forEach(function (h, i) { obj[h] = row[i]; });
    return obj;
  });
}

function appendSheetRecord_(sheetName, recordObj) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var cfg = getSystemConfig();
    var sheet = SpreadsheetApp.openById(cfg.databaseSpreadsheetId).getSheetByName(sheetName);
    var headers = FSIT_SHEETS[sheetName];
    var row = headers.map(function (h) { return recordObj[h] !== undefined ? recordObj[h] : ''; });
    sheet.appendRow(row);
  } finally {
    lock.releaseLock();
  }
}
`
  );

  zip.file(
    'GmailService.gs',
    `/**
 * Official Gmail Sharing Service (Verified Alias Only — Zero Spoofing)
 */
function checkOfficialSenderPermission() {
  var cfg = getSystemConfig();
  var aliases = GmailApp.getAliases().map(function (a) { return a.toLowerCase(); });
  var current = Session.getActiveUser().getEmail().toLowerCase();
  var canUseOfficial = current === cfg.officialSenderEmail || aliases.indexOf(cfg.officialSenderEmail) !== -1;
  return {
    authenticatedEmail: current,
    officialSenderEmail: cfg.officialSenderEmail,
    canUseOfficial: canUseOfficial
  };
}

function sendOfficialDocumentEmail(payload) {
  var user = requireRole_(['Administrator', 'Editor']);
  var status = checkOfficialSenderPermission();
  var options = { cc: payload.cc || '' };

  if (status.canUseOfficial) {
    options.from = status.officialSenderEmail;
    GmailApp.sendEmail(payload.to, payload.subject, payload.body, options);
  } else if (payload.createDraftIfUnavailable) {
    GmailApp.createDraft(payload.to, payload.subject, payload.body, options);
  } else {
    throw new Error('Official sender alias ' + status.officialSenderEmail + ' is not configured on this Gmail account.');
  }

  appendSheetRecord_('Email_Sharing_Logs', {
    logId: 'MAIL-' + Utilities.getUuid().slice(0, 8),
    sender: status.canUseOfficial ? status.officialSenderEmail : user.email,
    requestedAlias: status.officialSenderEmail,
    recipient: payload.to,
    cc: payload.cc || '',
    subject: payload.subject,
    documentIds: payload.documentIds || '',
    documentNames: payload.documentNames || '',
    sentAt: new Date().toISOString(),
    status: status.canUseOfficial ? 'Sent' : 'Draft Created',
    errorMessage: ''
  });
}
`
  );

  zip.file(
    'BackupService.gs',
    `/**
 * Automated Daily Backup Trigger & Recovery Utility
 */
function runDailyMetadataBackup() {
  var folderMap = initializeFolderHierarchy_();
  var cfg = getSystemConfig();
  var stamp = Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd_HH-mm-ss');
  var datedFolderId = findOrCreateFolder_(folderMap['00_System/Backup'], 'Backup_' + stamp);
  Drive.Files.copy(
    { name: 'Master_Database_Backup_' + stamp, parents: [datedFolderId] },
    cfg.databaseSpreadsheetId,
    { supportsAllDrives: true }
  );
  PropertiesService.getScriptProperties().setProperty('LAST_BACKUP_AT', new Date().toISOString());
}

function installDailyBackupTrigger() {
  requireRole_(['Administrator']);
  ScriptApp.newTrigger('runDailyMetadataBackup').timeBased().everyDays(1).atHour(2).create();
}
`
  );

  zip.file(
    'Index.html',
    `<!DOCTYPE html>
<html>
  <head>
    <base target="_top" />
    <meta charset="UTF-8" />
    <title>Dean Office Management System – FSIT</title>
    <style>
      body { font-family: system-ui, sans-serif; margin: 0; background: #f8fafc; color: #0f172a; padding: 32px; }
      .card { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 28px; }
      h1 { margin-top: 0; font-size: 22px; color: #0f2544; }
      button { background: #1d4ed8; color: #fff; border: none; padding: 10px 18px; border-radius: 8px; cursor: pointer; font-weight: 600; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>Dean Office Management System – FSIT</h1>
      <p>Office of the Dean · Faculty of Science and Information Technology · Daffodil International University</p>
      <p>Signed in as: <strong id="user-email"></strong></p>
      <button onclick="runInit()">Initialize Drive Folders & Master Database</button>
      <pre id="output" style="margin-top:16px;background:#f1f5f9;padding:12px;border-radius:6px;overflow:auto;"></pre>
    </div>
    <script>
      var user = <?!= currentUserJson ?>;
      document.getElementById('user-email').textContent = user.email + ' (' + user.role + ')';
      function runInit() {
        google.script.run.withSuccessHandler(function (res) {
          document.getElementById('output').textContent = JSON.stringify(res, null, 2);
        }).withFailureHandler(function (err) {
          document.getElementById('output').textContent = 'Error: ' + err.message;
        }).bootstrapSystem();
      }
    </script>
  </body>
</html>
`
  );

  zip.file(
    'docs/SETUP_AND_DEPLOYMENT_GUIDE.md',
    `# Setup & Deployment Guide — Dean Office Management System – FSIT

## 1. Google Drive Parent Folder Verification
- Parent Folder ID: \`${config.mainDriveFolderId}\`
- Ensure the deploying Administrator account has **Editor / Content Manager** permissions on this Google Drive folder.
- On first sign-in, the system automatically creates:
  - \`Dean Office Management – FSIT/00_System/{Master Database, Configuration, Backup, Activity Logs}\`
  - \`Dean Office Management – FSIT/01_Meetings/{Faculty Meeting, EC Meeting, AC Meeting}/{Spring, Summer, Fall}\`
  - \`Dean Office Management – FSIT/02_Memorandum/{Spring, Summer, Fall}\`
  - \`Dean Office Management – FSIT/03_Staff_and_Coordination/{Faculty, Administration, Supporting Staff}\`
  - \`Dean Office Management – FSIT/99_Archive\`

## 2. Google Apps Script Deployment Steps
1. Open [script.google.com](https://script.google.com) under the designated FSIT Office administrator account.
2. Create a new project named **Dean Office Management System – FSIT**.
3. Enable **Advanced Google Services → Drive API (v3)**.
4. Copy \`appsscript.json\`, \`Config.gs\`, \`Code.gs\`, \`DriveService.gs\`, \`SheetsService.gs\`, \`GmailService.gs\`, \`BackupService.gs\`, and \`Index.html\` into the project.
5. Open **Project Settings → Script Properties** and verify \`MAIN_DRIVE_FOLDER_ID\`, \`AUTHORIZED_DOMAIN\`, \`OFFICIAL_SENDER_EMAIL\`, and \`ADMIN_ALLOWLIST\`.
6. Click **Deploy → New Deployment → Web App**:
   - Execute as: **Me** (designated authorized application owner)
   - Who has access: **Anyone within daffodilvarsity.edu.bd**
7. Run \`installDailyBackupTrigger()\` once from the Apps Script editor to schedule automatic 2:00 AM daily metadata backups.
`
  );

  zip.file(
    'docs/GMAIL_ALIAS_CONFIGURATION.md',
    `# Official Gmail Sender Alias Configuration

Official Default Sender: \`${config.officialSenderEmail}\`

To authorize sending directly from \`${config.officialSenderEmail}\` (without spoofing):
1. Sign in to Gmail with the authorized Dean's Office Google Workspace account.
2. Go to **Settings (gear) → See all settings → Accounts → Send mail as**.
3. Click **Add another email address** and enter \`${config.officialSenderEmail}\` with display name **Office of the Dean – FSIT, DIU**.
4. Complete the verification email sent by Google Workspace.
5. Once verified, reload the Dean Office Management System — the Share Email panel will automatically show **Verified Official Sender**.
6. If not configured, the system safely blocks spoofing and provides a **Save as Official Gmail Draft** option.
`
  );

  zip.file(
    'docs/ADMIN_SETUP_GUIDE.md',
    `# Administrator Setup Guide

1. **First Login**: Sign in with an allowlisted Administrator Google account or a \`@${config.authorizedDomain}\` Administrator account.
2. **User Roles**: Open **Administration Panel → User Management** to add faculty/staff emails and assign **Administrator**, **Editor**, or **Viewer** roles.
3. **Semesters & Academic Years**: Open **Menu Management** to add upcoming Academic Years (e.g., 2027-2028) or custom Semesters. Drive subfolders are auto-created automatically.
4. **Custom Menus & Categories**: Add custom Staff & Coordination subcategories or custom menus. Core modules (Dashboard, Meeting Management, Memorandum) are system-protected.
5. **Drive & Database Sync**: Use **Backup & Recovery → Sync Drive & Database** anytime to detect missing files or sync manual Drive additions.
`
  );

  zip.file(
    'docs/USER_MANUAL.md',
    `# User Manual — Dean Office Management System – FSIT

## Daily Workflows
- **Add a Meeting / Memorandum / Staff Record**: Click the primary blue button (e.g., **New Meeting**), fill in the quick required fields, attach one or more files (PDF, DOC, DOCX, JPG, JPEG, PNG), optionally check **Extract scanned text (OCR)**, and click **Save Record**. Click **Additional Details** if you need venue, chairperson, agenda, or remarks.
- **View, Download & Print**: Open any record to view original Drive files, download unchanged originals, or print an official A4 institutional summary.
- **Global Search & ZIP Download**: Use the top search bar or **Global Search** page to filter across all modules, check items, and click **Download Selected as ZIP**.
- **Official Email Sharing**: Click **Share** on any record or document, enter recipients, preview the official DIU FSIT message, and confirm to send (or save as a Gmail Draft).
`
  );

  zip.file(
    'docs/ACCEPTANCE_TESTING_CHECKLIST.md',
    `# Acceptance Testing Checklist

- [ ] 1. Authorized user (\`@${config.authorizedDomain}\` or admin allowlist) logs in cleanly.
- [ ] 2. Unauthorized external Gmail account is blocked server-side (403 Forbidden).
- [ ] 3. Faculty Meeting upload routes to \`01_Meetings/Faculty Meeting/{Semester}\`.
- [ ] 4. EC Meeting upload routes to \`01_Meetings/EC Meeting/{Semester}\`.
- [ ] 5. AC Meeting upload routes to \`01_Meetings/AC Meeting/{Semester}\`.
- [ ] 6. Memorandum upload routes to \`02_Memorandum/{Semester}\`.
- [ ] 7. Creating a new category/semester automatically creates its Google Drive folder.
- [ ] 8. Global Search matches metadata fields (Title, Ref/Memo No., Keywords, Year, Semester).
- [ ] 9. OCR-indexed scanned PDF/Image text is searchable; unindexed docs show clear indicator.
- [ ] 10. Dashboard KPIs & charts refresh immediately after upload, edit, archive, or restore.
- [ ] 11. Original uploaded files download in original format without quality loss.
- [ ] 12. Record Details and Reports print cleanly with A4 institutional header.
- [ ] 13. Official email sends when \`${config.officialSenderEmail}\` alias is verified.
- [ ] 14. Email safely warns and offers Gmail Draft when official sender alias is unavailable.
- [ ] 15. Archived records move to \`99_Archive\` and restore cleanly from Backup & Recovery.
- [ ] 16. Dated backups create in \`00_System/Backup/\` and restore metadata safely.
- [ ] 17. Concurrent edits serialize cleanly without duplicate/corrupted rows.
- [ ] 18. Responsive layout works smoothly across desktop, tablet, and mobile.
`
  );

  zip.file(
    'docs/TROUBLESHOOTING_GUIDE.md',
    `# Troubleshooting Guide

- **403 Permission Denied on Drive Folder**: Confirm your signed-in Google account has Editor access to Parent Folder ID \`${config.mainDriveFolderId}\`.
- **Gmail Official Alias Warning**: Verify \`${config.officialSenderEmail}\` under Gmail → Settings → Accounts → Send mail as. Until verified, use the **Create Gmail Draft** option.
- **Session Expired**: Access tokens are kept strictly in browser memory for security. Click **Sign in with Google** to refresh your session.
- **File Upload Rejected**: Confirm file extension is PDF, DOC, DOCX, JPG, JPEG, or PNG and under 25 MB.
`
  );

  zip.file(
    'CalendarWhatsApp.gs',
    `/**
 * Dean Office Management System – FSIT
 * Daily Schedules of FSIT — Automated Google Calendar to WhatsApp & Email Trigger
 *
 * Setup:
 * 1. Open script.google.com under ${config.officialSenderEmail}
 * 2. In Project Settings -> Script Properties, optionally set:
 *    - FSIT_CALENDAR_ID (default: ${config.calendarId || 'deanoffice-fsit@daffodilvarsity.edu.bd'})
 *    - WHATSAPP_NUMBERS (comma-separated E.164 numbers, e.g. +8801712345678,+8801812345678)
 *    - WHATSAPP_CLOUD_ACCESS_TOKEN (optional Meta WhatsApp Cloud API permanent token)
 *    - WHATSAPP_PHONE_NUMBER_ID (optional Meta WhatsApp Phone Number ID)
 * 3. Add a Time-driven Trigger:
 *    - sendMorningFsitScheduleWhatsApp -> Day timer -> 8am to 9am (Asia/Dhaka)
 *    - checkUpcomingFsitEventAlerts -> Minutes timer -> Every 10 minutes
 */
function getFsitCalendarEventsForDate_(targetDate) {
  var props = PropertiesService.getScriptProperties();
  var calId = props.getProperty('FSIT_CALENDAR_ID') || '${config.calendarId || 'deanoffice-fsit@daffodilvarsity.edu.bd'}';
  var cal = CalendarApp.getCalendarById(calId) || CalendarApp.getDefaultCalendar();
  var start = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 0, 0, 0);
  var end = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate(), 23, 59, 59);
  return { calendarId: calId, events: cal.getEvents(start, end) };
}

function sendWhatsAppCloudText_(phoneE164, text) {
  var props = PropertiesService.getScriptProperties();
  var token = props.getProperty('WHATSAPP_CLOUD_ACCESS_TOKEN');
  var phoneId = props.getProperty('WHATSAPP_PHONE_NUMBER_ID');
  if (!token || !phoneId) {
    Logger.log('WhatsApp Cloud API properties not set. Skipping auto API dispatch.');
    return false;
  }
  var digits = String(phoneE164).replace(/[^0-9]/g, '');
  var url = 'https://graph.facebook.com/v21.0/' + encodeURIComponent(phoneId) + '/messages';
  var res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify({
      messaging_product: 'whatsapp',
      to: digits,
      type: 'text',
      text: { preview_url: false, body: text }
    }),
    muteHttpExceptions: true
  });
  return res.getResponseCode() >= 200 && res.getResponseCode() < 300;
}

function sendMorningFsitScheduleWhatsApp() {
  var props = PropertiesService.getScriptProperties();
  var numbers = (props.getProperty('WHATSAPP_NUMBERS') || '').split(',').map(function (n) { return n.trim(); }).filter(Boolean);
  var today = new Date();
  var result = getFsitCalendarEventsForDate_(today);
  var dateLabel = Utilities.formatDate(today, 'Asia/Dhaka', 'EEEE, dd MMM yyyy');
  var lines = [
    '*Daily Schedules of FSIT — Morning Briefing*',
    'Office of the Dean – FSIT, DIU',
    'Date: ' + dateLabel,
    ''
  ];
  if (result.events.length === 0) {
    lines.push('No scheduled events recorded for today.');
  } else {
    result.events.forEach(function (ev, i) {
      var timeStr = ev.isAllDayEvent()
        ? 'All Day'
        : Utilities.formatDate(ev.getStartTime(), 'Asia/Dhaka', 'hh:mm a') + ' - ' + Utilities.formatDate(ev.getEndTime(), 'Asia/Dhaka', 'hh:mm a');
      lines.push((i + 1) + '. *' + timeStr + '* — ' + ev.getTitle());
      if (ev.getLocation()) lines.push('   Venue: ' + ev.getLocation());
    });
  }
  lines.push('');
  lines.push('Calendar: ' + result.calendarId);
  var message = lines.join('\\n');
  numbers.forEach(function (num) { sendWhatsAppCloudText_(num, message); });
}

function checkUpcomingFsitEventAlerts() {
  var props = PropertiesService.getScriptProperties();
  var leadMin = Number(props.getProperty('BEFORE_EVENT_MINUTES') || 30);
  var numbers = (props.getProperty('WHATSAPP_NUMBERS') || '').split(',').map(function (n) { return n.trim(); }).filter(Boolean);
  var now = new Date();
  var result = getFsitCalendarEventsForDate_(now);
  result.events.forEach(function (ev) {
    if (ev.isAllDayEvent()) return;
    var diffMin = (ev.getStartTime().getTime() - now.getTime()) / 60000;
    if (diffMin >= leadMin - 5 && diffMin <= leadMin + 5) {
      var key = 'WA_SENT_' + ev.getId() + '_' + Utilities.formatDate(now, 'Asia/Dhaka', 'yyyy-MM-dd');
      if (props.getProperty(key)) return;
      var msg = '*FSIT Schedule Reminder (in ~' + Math.round(diffMin) + ' min)*\\n' +
        '*Event:* ' + ev.getTitle() + '\\n' +
        '*Time:* ' + Utilities.formatDate(ev.getStartTime(), 'Asia/Dhaka', 'hh:mm a') +
        (ev.getLocation() ? '\\n*Venue:* ' + ev.getLocation() : '');
      numbers.forEach(function (num) { sendWhatsAppCloudText_(num, msg); });
      props.setProperty(key, '1');
    }
  });
}
`
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
