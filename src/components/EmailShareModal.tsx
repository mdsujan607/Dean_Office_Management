import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, FileText, Mail, Send, X } from 'lucide-react';
import type { DocumentMetadata, GmailAliasStatus } from '../types';
import { formatBytes } from './CommonUI';

interface EmailShareModalProps {
  open: boolean;
  storageMode: 'google-workspace' | 'local-server';
  documents: DocumentMetadata[];
  defaultSubject: string;
  gmailStatus: GmailAliasStatus;
  onClose: () => void;
  onSubmitConfirmed: (payload: {
    to: string;
    cc: string;
    subject: string;
    message: string;
    documentIds: string[];
    shareMode: 'send' | 'draft';
    includeAttachments: boolean;
    grantRestrictedDriveAccess: boolean;
    allowFallbackSender: boolean;
  }) => Promise<{ gmailComposeUrl?: string } | void>;
}

const DEFAULT_OFFICIAL_MESSAGE = `Dear Sir/Madam,

Please find the attached document for your kind information and necessary action.

Thank you.

Office of the Dean
Faculty of Science and Information Technology
Daffodil International University`;

export const EmailShareModal: React.FC<EmailShareModalProps> = ({
  open,
  storageMode,
  documents,
  defaultSubject,
  gmailStatus,
  onClose,
  onSubmitConfirmed,
}) => {
  const isLocalServer = storageMode === 'local-server';
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState(defaultSubject);
  const [message, setMessage] = useState(DEFAULT_OFFICIAL_MESSAGE);
  const [includeAttachments, setIncludeAttachments] = useState(false);
  const [grantRestrictedDriveAccess, setGrantRestrictedDriveAccess] = useState(true);
  const [shareMode, setShareMode] = useState<'send' | 'draft'>(
    gmailStatus.isOfficialAliasAuthorized ? 'send' : 'draft'
  );
  const [allowFallbackSender, setAllowFallbackSender] = useState(false);
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [composeReadyUrl, setComposeReadyUrl] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSubject(defaultSubject);
      setMessage(DEFAULT_OFFICIAL_MESSAGE);
      setShareMode(isLocalServer ? 'draft' : gmailStatus.isOfficialAliasAuthorized ? 'send' : 'draft');
      setAllowFallbackSender(false);
      setConfirmStep(false);
      setError('');
      setComposeReadyUrl(null);
    }
  }, [open, defaultSubject, gmailStatus.isOfficialAliasAuthorized, isLocalServer]);

  if (!open) return null;

  const effectiveSender = gmailStatus.isOfficialAliasAuthorized
    ? gmailStatus.officialSenderEmail
    : gmailStatus.authenticatedEmail;

  const handleValidateAndAskConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!to.trim() || !to.includes('@')) {
      setError('Please enter at least one valid recipient email address.');
      return;
    }
    if (!subject.trim()) {
      setError('Subject is required.');
      return;
    }
    if (!isLocalServer && shareMode === 'send' && !gmailStatus.isOfficialAliasAuthorized && !allowFallbackSender) {
      setError(
        `Your account cannot send as ${gmailStatus.officialSenderEmail}. Choose "Create Official Gmail Draft" or confirm sending from ${gmailStatus.authenticatedEmail}.`
      );
      return;
    }
    setConfirmStep(true);
  };

  const handleFinalDispatch = async () => {
    setSubmitting(true);
    setError('');
    try {
      const result = await onSubmitConfirmed({
        to: to.trim(),
        cc: cc.trim(),
        subject: subject.trim(),
        message: message.trim(),
        documentIds: documents.map((d) => d.documentId),
        shareMode: isLocalServer ? 'draft' : shareMode,
        includeAttachments: isLocalServer ? false : includeAttachments,
        grantRestrictedDriveAccess: isLocalServer ? false : grantRestrictedDriveAccess,
        allowFallbackSender,
      });
      if (result && result.gmailComposeUrl) {
        setComposeReadyUrl(result.gmailComposeUrl);
        setConfirmStep(false);
      } else {
        onClose();
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to process email.');
      setConfirmStep(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Mail className="h-5 w-5 text-blue-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Official Email Sharing</h2>
              <p className="text-xs text-slate-500">Office of the Dean · FSIT, Daffodil International University</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close email dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleValidateAndAskConfirm} className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {/* Sender Verification Banner (Zero Spoofing Guarantee) */}
          {isLocalServer ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-blue-200 bg-blue-50/80 p-3.5 text-xs text-slate-800">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
              <div>
                <p className="font-semibold text-slate-900">
                  Direct Institutional Server Mode · Official Gmail Compose
                </p>
                <p className="mt-0.5 leading-relaxed text-slate-600">
                  Confirming logs this correspondence in FSIT Email Sharing Logs and prepares a pre-filled Gmail Compose link so you can send directly from{' '}
                  <span className="font-mono text-slate-800">{gmailStatus.officialSenderEmail}</span>.
                </p>
              </div>
            </div>
          ) : gmailStatus.isOfficialAliasAuthorized ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <div>
                <p className="font-semibold">Verified Official Sender: {gmailStatus.officialSenderEmail}</p>
                <p className="mt-0.5 text-emerald-800">
                  Your Gmail account is authorized to dispatch official emails from this address.
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-950">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div className="space-y-1.5">
                  <p className="font-semibold">
                    Official Sender Alias ({gmailStatus.officialSenderEmail}) Not Verified on This Account
                  </p>
                  <p className="leading-relaxed text-amber-900">
                    To prevent email spoofing, this system will not falsely display{' '}
                    <span className="font-mono">{gmailStatus.officialSenderEmail}</span>. Configure it in{' '}
                    <strong>Gmail Settings → Accounts → Send mail as</strong>, or prepare an official Gmail Draft below.
                  </p>
                  <div className="flex flex-wrap items-center gap-4 pt-1">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
                      <input
                        type="radio"
                        name="shareMode"
                        checked={shareMode === 'draft'}
                        onChange={() => {
                          setShareMode('draft');
                          setAllowFallbackSender(false);
                        }}
                      />
                      Prepare Gmail Draft (Recommended)
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium">
                      <input
                        type="radio"
                        name="shareMode"
                        checked={shareMode === 'send' && allowFallbackSender}
                        onChange={() => {
                          setShareMode('send');
                          setAllowFallbackSender(true);
                        }}
                      />
                      Send from {gmailStatus.authenticatedEmail}
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Recipient Email(s) <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="faculty@daffodilvarsity.edu.bd"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">CC (Optional)</label>
              <input
                type="text"
                value={cc}
                onChange={(e) => setCc(e.target.value)}
                placeholder="head-cse@daffodilvarsity.edu.bd"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Subject <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Official Message</label>
            <textarea
              rows={6}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          {/* Document Preview Section */}
          <div>
            <p className="mb-1.5 text-xs font-medium text-slate-700">
              Documents Included ({documents.length})
            </p>
            <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-slate-50/70">
              {documents.map((doc) => (
                <div key={doc.documentId} className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileText className="h-4 w-4 shrink-0 text-blue-700" />
                    <span className="truncate font-medium text-slate-800">{doc.originalFileName}</span>
                  </div>
                  <span className="font-mono text-slate-500 tabular-nums shrink-0">
                    {doc.fileType} · {formatBytes(doc.fileSize)}
                  </span>
                </div>
              ))}
            </div>

            {!isLocalServer && (
              <div className="mt-2.5 flex flex-col gap-2 text-xs text-slate-700 sm:flex-row sm:items-center sm:gap-5">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={grantRestrictedDriveAccess}
                    onChange={(e) => setGrantRestrictedDriveAccess(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  Grant restricted Drive view access only to recipients (never public)
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={includeAttachments}
                    onChange={(e) => setIncludeAttachments(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  Also attach original file(s) directly
                </label>
              </div>
            )}
          </div>

          {/* Ready-to-Open Gmail Compose Card (Local Institutional Server Mode) */}
          {composeReadyUrl ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 p-4">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-emerald-950">
                    Correspondence Logged & Ready for Gmail
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-emerald-900">
                    Click below to open this pre-filled email in Gmail. Attach downloaded originals if needed before clicking Send.
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Done
                    </button>
                    <a
                      href={composeReadyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                    >
                      Open Pre-Filled Gmail Compose
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          ) : confirmStep ? (
            <div className="rounded-lg border border-blue-200 bg-blue-50/80 p-4">
              <p className="text-sm font-semibold text-slate-900">
                {isLocalServer
                  ? 'Confirm Correspondence Log & Prepare Gmail'
                  : shareMode === 'draft'
                  ? 'Confirm Gmail Draft Creation'
                  : 'Confirm Official Email Dispatch'}
              </p>
              <p className="mt-1 text-xs text-slate-700 leading-relaxed">
                From: <span className="font-mono">{effectiveSender}</span> · To:{' '}
                <span className="font-mono">{to}</span>
                {cc ? ` · CC: ${cc}` : ''} · Documents: {documents.length}.
                {!isLocalServer && grantRestrictedDriveAccess
                  ? ' Restricted Drive reader permissions will be granted only to the listed recipients.'
                  : ''}
              </p>
              <div className="mt-3 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmStep(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Back to Edit
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleFinalDispatch}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {submitting
                    ? 'Processing...'
                    : isLocalServer
                    ? 'Log & Prepare Gmail Link'
                    : shareMode === 'draft'
                    ? 'Confirm & Save Draft'
                    : 'Confirm & Send Email'}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                <Send className="h-4 w-4" />
                {isLocalServer
                  ? 'Review & Prepare Gmail'
                  : shareMode === 'draft'
                  ? 'Review & Create Draft'
                  : 'Review & Send'}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
