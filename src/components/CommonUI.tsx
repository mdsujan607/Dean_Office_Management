import React, { useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Mail,
  Printer,
  RefreshCw,
  ScanText,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { DocumentMetadata, UserRole } from '../types';

export interface ConfirmDialogState {
  open: boolean;
  title: string;
  description: string;
  items?: string[];
  confirmLabel?: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => Promise<void> | void;
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function formatDateShort(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function statusTextClass(status: string): string {
  switch (status) {
    case 'Completed':
    case 'Active':
    case 'Indexed':
    case 'Sent':
    case 'Success':
      return 'text-[#15803D] font-medium';
    case 'Postponed':
    case 'Not Indexed':
    case 'Draft Created':
    case 'Scheduled':
      return 'text-[#B45309] font-medium';
    case 'Cancelled':
    case 'Archived':
    case 'Disabled':
    case 'Failed':
      return 'text-[#B91C1C] font-medium';
    default:
      return 'text-slate-600';
  }
}

export const ConfirmationModal: React.FC<{
  state: ConfirmDialogState | null;
  busy?: boolean;
  onClose: () => void;
}> = ({ state, busy, onClose }) => {
  if (!state?.open) return null;
  const isDanger = state.tone === 'danger';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start gap-3">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
              isDanger ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700'
            }`}
          >
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="confirm-dialog-title" className="text-base font-semibold text-slate-900">
              {state.title}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{state.description}</p>
            {state.items && state.items.length > 0 && (
              <ul className="mt-3 max-h-36 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
                {state.items.map((item, idx) => (
                  <li key={idx} className="truncate">
                    • {item}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => state.onConfirm()}
            className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors disabled:opacity-50 whitespace-nowrap ${
              isDanger ? 'bg-red-700 hover:bg-red-800' : 'bg-blue-700 hover:bg-blue-800'
            }`}
          >
            {busy ? 'Processing...' : state.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ToastStack: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (toasts.length === 0) return null;
  return (
    <div className="no-print fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-start gap-2.5 rounded-lg border bg-white px-4 py-3 text-sm shadow-lg ${
            t.type === 'error'
              ? 'border-red-200 text-red-900'
              : t.type === 'success'
              ? 'border-emerald-200 text-slate-900'
              : 'border-slate-200 text-slate-900'
          }`}
        >
          {t.type === 'success' && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />}
          {t.type === 'error' && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />}
          <span className="flex-1 leading-snug">{t.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss message"
            className="text-slate-400 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
};

export const SimpleFileUploadZone: React.FC<{
  files: File[];
  onFilesChange: (next: File[]) => void;
  runOcr: boolean;
  onRunOcrChange: (val: boolean) => void;
  manualNotes: string;
  onManualNotesChange: (val: string) => void;
  uploadProgress?: number | null;
}> = ({
  files,
  onFilesChange,
  runOcr,
  onRunOcrChange,
  manualNotes,
  onManualNotesChange,
  uploadProgress,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSelect = (incoming: FileList | null) => {
    if (!incoming) return;
    const allowed = ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png'];
    const valid: File[] = [];
    Array.from(incoming).forEach((f) => {
      const ext = f.name.split('.').pop()?.toLowerCase() || '';
      if (allowed.includes(ext) && f.size <= 25 * 1024 * 1024) {
        valid.push(f);
      }
    });
    if (valid.length > 0) {
      onFilesChange([...files, ...valid]);
    }
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleSelect(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        className="flex cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-6 py-7 text-center transition-colors hover:border-blue-500 hover:bg-blue-50/40"
      >
        <Upload className="h-6 w-6 text-blue-700" />
        <p className="mt-2 text-sm font-medium text-slate-900">
          Click to choose documents or drag & drop files here
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Supports PDF, DOC, DOCX, JPG, JPEG, PNG · Up to 25 MB per file · Multiple files allowed
        </p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
          onChange={(e) => {
            handleSelect(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
      </div>

      {files.length > 0 && (
        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {files.map((file, idx) => (
            <div key={`${file.name}-${idx}`} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileText className="h-4 w-4 shrink-0 text-blue-700" />
                <span className="truncate font-medium text-slate-800">{file.name}</span>
                <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                  {formatBytes(file.size)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onFilesChange(files.filter((_, i) => i !== idx))}
                className="text-slate-400 hover:text-red-700"
                aria-label={`Remove ${file.name}`}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* User-requested explicit upload-time OCR & searchable text option */}
      <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2.5">
        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-800">
          <input
            type="checkbox"
            checked={runOcr}
            onChange={(e) => onRunOcrChange(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
          />
          <span>
            <span className="font-medium text-slate-900">Extract & index scanned text (OCR) during upload</span>
            <span className="block text-xs text-slate-500">
              Optional — enables full-text keyword search inside scanned PDFs and images via Google Drive OCR. You can also index documents later from Global Search.
            </span>
          </span>
        </label>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">
            Optional Searchable Text Notes (Manual summary for faster lookup)
          </label>
          <input
            type="text"
            value={manualNotes}
            onChange={(e) => onManualNotesChange(e.target.value)}
            placeholder="e.g., Course allocation decision, thesis defense schedule, committee names..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
        </div>
      </div>

      {uploadProgress !== null && uploadProgress !== undefined && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>Uploading to Google Drive...</span>
            <span className="font-mono tabular-nums">{uploadProgress}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full bg-blue-700 transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export const AttachmentList: React.FC<{
  documents: DocumentMetadata[];
  role: UserRole;
  onDownload: (doc: DocumentMetadata) => void;
  onShare: (docs: DocumentMetadata[]) => void;
  onReplace: (doc: DocumentMetadata, file: File) => void;
  onRemove: (doc: DocumentMetadata) => void;
  onRunOcr: (doc: DocumentMetadata) => void;
  busyDocId?: string | null;
}> = ({ documents, role, onDownload, onShare, onReplace, onRemove, onRunOcr, busyDocId }) => {
  const canEdit = role === 'Administrator' || role === 'Editor';
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceTargetRef = useRef<DocumentMetadata | null>(null);

  if (documents.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-5 py-8 text-center text-sm text-slate-500">
        No files attached to this record yet.
      </div>
    );
  }

  return (
    <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
      <input
        ref={replaceInputRef}
        type="file"
        accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f && replaceTargetRef.current) {
            onReplace(replaceTargetRef.current, f);
          }
          e.target.value = '';
        }}
      />
      {documents.map((doc) => {
        const viewUrl = doc.webViewLink || `https://drive.google.com/file/d/${doc.driveFileId}/view`;
        const isBusy = busyDocId === doc.documentId;
        return (
          <div
            key={doc.documentId}
            className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-blue-700" />
                <a
                  href={viewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="truncate text-sm font-medium text-slate-900 hover:text-blue-700 hover:underline"
                >
                  {doc.originalFileName}
                </a>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <span className="font-mono">{doc.fileType}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{formatBytes(doc.fileSize)}</span>
                <span aria-hidden="true">·</span>
                <span>Uploaded {formatDateShort(doc.uploadDate)}</span>
                <span aria-hidden="true">·</span>
                <span className={statusTextClass(doc.ocrStatus)}>
                  {doc.ocrStatus === 'Not Indexed' ? 'Not OCR-indexed' : `OCR: ${doc.ocrStatus}`}
                </span>
              </div>
            </div>

            <div className="no-print flex flex-wrap items-center gap-1.5 shrink-0">
              <a
                href={viewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                View
              </a>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onDownload(doc)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                Print
              </button>
              {canEdit && (
                <>
                  <button
                    type="button"
                    onClick={() => onShare([doc])}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 whitespace-nowrap"
                  >
                    <Mail className="h-3.5 w-3.5" />
                    Share
                  </button>
                  {doc.ocrStatus === 'Not Indexed' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onRunOcr(doc)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 whitespace-nowrap disabled:opacity-50"
                    >
                      <ScanText className="h-3.5 w-3.5" />
                      {isBusy ? 'Indexing...' : 'Index OCR'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      replaceTargetRef.current = doc;
                      replaceInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Replace
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onRemove(doc)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const InstitutionalPrintHeader: React.FC<{ subtitle: string }> = ({ subtitle }) => (
  <div className="print-only mb-6 border-b-2 border-slate-900 pb-4">
    <p className="text-xs font-medium text-slate-600">Daffodil International University (DIU)</p>
    <h1 className="mt-0.5 text-xl font-bold text-slate-900">
      Office of the Dean — Faculty of Science and Information Technology (FSIT)
    </h1>
    <div className="mt-1 flex items-center justify-between text-xs text-slate-600">
      <span>{subtitle}</span>
      <span className="font-mono">Printed: {new Date().toLocaleDateString('en-GB')}</span>
    </div>
  </div>
);
