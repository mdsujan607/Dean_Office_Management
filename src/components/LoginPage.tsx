import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  HelpCircle,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { FIREBASE_PROJECT_ID, OAUTH_AUDIENCE_URL } from '../services/auth';
import { downloadPublicAppsScriptKit } from '../services/api';

interface LoginPageProps {
  isLoggingIn: boolean;
  errorMessage: string | null;
  showOAuthHelp?: boolean;
  onSignIn: () => void;
  onLocalSignIn: (email: string, fullName?: string) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  isLoggingIn,
  errorMessage,
  showOAuthHelp = false,
  onSignIn,
  onLocalSignIn,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [helpExpanded, setHelpExpanded] = useState(showOAuthHelp);
  const [email, setEmail] = useState('deanoffice-fsit@daffodilvarsity.edu.bd');
  const [fullName, setFullName] = useState('Office of the Dean – FSIT');
  const [downloadingKit, setDownloadingKit] = useState(false);
  const [kitError, setKitError] = useState<string | null>(null);

  useEffect(() => {
    if (showOAuthHelp) {
      setHelpExpanded(true);
    }
  }, [showOAuthHelp]);

  const handleDirectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || isLoggingIn) return;
    onLocalSignIn(email.trim(), fullName.trim());
  };

  const handleDownloadAppsScript = async () => {
    setDownloadingKit(true);
    setKitError(null);
    try {
      await downloadPublicAppsScriptKit();
    } catch (err: unknown) {
      setKitError(err instanceof Error ? err.message : 'Could not download Apps Script kit.');
    } finally {
      setDownloadingKit(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] lg:grid lg:grid-cols-12">
      {/* Left Sign-In Workspace */}
      <div className="flex flex-col justify-between px-6 py-8 sm:px-10 lg:col-span-6 xl:col-span-5 xl:px-14">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#0F2544] text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Daffodil International University</p>
            <p className="text-sm font-semibold text-slate-900">Office of the Dean · FSIT</p>
          </div>
        </div>

        <div className="my-8 max-w-md">
          <p className="text-xs font-medium text-blue-700">
            Faculty of Science and Information Technology
          </p>
          <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Dean Office Management System – FSIT
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
            Centralized institutional portal for managing Faculty, EC, and AC meeting documents,
            official memorandums, staff coordination, search, and official correspondence.
          </p>

          {(errorMessage || kitError) && (
            <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
              <p className="leading-relaxed">{errorMessage || kitError}</p>
            </div>
          )}

          {/* Option 1: Direct Institutional Access (Works Immediately — No Google Verification Block) */}
          <form
            onSubmit={handleDirectSubmit}
            className="mt-6 rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                Direct Institutional Workspace Access
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Use all modules, file uploads, search, reports, and backups immediately without waiting for Google OAuth verification.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Authorized Institutional Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="deanoffice-fsit@daffodilvarsity.edu.bd"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Display Name (Optional)
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Office of the Dean – FSIT"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
              </div>
              <button
                type="submit"
                disabled={isLoggingIn}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50"
              >
                {isLoggingIn ? 'Opening Workspace...' : 'Enter FSIT Workspace Now'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>

          {/* Divider */}
          <div className="my-4 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-[11px] font-medium text-slate-400">
              OR CONNECT LIVE GOOGLE WORKSPACE
            </span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          {/* Option 2: Direct Google Workspace OAuth */}
          <button
            type="button"
            onClick={onSignIn}
            disabled={isLoggingIn}
            className="gsi-material-button w-full"
          >
            <div className="gsi-material-button-content-wrapper">
              <div className="gsi-material-button-icon">
                <svg
                  version="1.1"
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 48 48"
                  style={{ display: 'block' }}
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                  <path fill="none" d="M0 0h48v48H0z" />
                </svg>
              </div>
              <span className="gsi-material-button-contents">
                {isLoggingIn ? 'Signing in & verifying Workspace...' : 'Sign in with Google (Drive, Sheets & Gmail)'}
              </span>
            </div>
          </button>

          {/* Option 3: Standalone Google Apps Script Deployment Kit */}
          <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-800">
                Prefer native Google Apps Script on script.google.com?
              </p>
              <p className="text-[11px] text-slate-500">
                Runs inside DIU Workspace with zero Cloud OAuth verification error.
              </p>
            </div>
            <button
              type="button"
              disabled={downloadingKit}
              onClick={handleDownloadAppsScript}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-blue-700" />
              {downloadingKit ? 'Downloading...' : 'Apps Script .ZIP'}
            </button>
          </div>

          {/* Collapsible Google OAuth Error 403 / Test Users Help */}
          <div className="mt-3 rounded-lg border border-slate-200 bg-white">
            <button
              type="button"
              onClick={() => setHelpExpanded((prev) => !prev)}
              className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <span className="flex items-center gap-2">
                <HelpCircle className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                How to unblock Google &ldquo;Error 403: access_denied&rdquo;
              </span>
              {helpExpanded ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              )}
            </button>

            {helpExpanded && (
              <div className="space-y-2 border-t border-slate-200 px-3.5 py-3 text-xs leading-relaxed text-slate-600">
                <p>
                  To enable live Google Drive/Sheets/Gmail login for project{' '}
                  <span className="font-mono text-[11px] text-slate-800">{FIREBASE_PROJECT_ID}</span>:
                </p>
                <ol className="list-decimal space-y-1.5 pl-4 text-slate-700">
                  <li>
                    Open{' '}
                    <a
                      href={OAUTH_AUDIENCE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-blue-700 underline underline-offset-2 hover:text-blue-800"
                    >
                      Google Cloud OAuth Audience
                      <ExternalLink className="h-3 w-3" />
                    </a>{' '}
                    signed in as the project owner.
                  </li>
                  <li>
                    Under <span className="font-medium text-slate-900">Test users</span>, click{' '}
                    <span className="font-medium text-slate-900">+ Add users</span>, add{' '}
                    <span className="font-mono text-[11px] text-slate-900">
                      deanoffice-fsit@daffodilvarsity.edu.bd
                    </span>{' '}
                    (and any FSIT staff emails), then click <span className="font-medium text-slate-900">Save</span>.
                  </li>
                  <li>
                    Click <span className="font-medium text-slate-900">Sign in with Google</span> above and choose{' '}
                    <span className="font-medium text-slate-900">Continue</span> on the Testing notice.
                  </li>
                </ol>
              </div>
            )}
          </div>

          <div className="mt-4 space-y-2 border-t border-slate-200 pt-4 text-xs text-slate-600">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
              <span>
                Restricted to authorized{' '}
                <span className="font-mono font-medium text-slate-800">@daffodilvarsity.edu.bd</span>{' '}
                accounts and approved FSIT administrators.
              </span>
            </div>
            <div className="flex items-start gap-2">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <span>
                Role-based access control (Administrator, Editor, Viewer) and private institutional storage are enforced server-side.
              </span>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-500">
          Office of the Dean · Faculty of Science and Information Technology (FSIT) · DIU
        </p>
      </div>

      {/* Right Institutional Visual Panel */}
      <div className="relative hidden overflow-hidden bg-[#0F2544] lg:col-span-6 lg:block xl:col-span-7">
        {!imgFailed ? (
          <img
            src="/src/assets/images/diu_fsit_campus_1795360602992.jpg"
            alt="Faculty of Science and Information Technology university campus architecture"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="h-full w-full bg-gradient-to-br from-[#0F2544] via-[#16335B] to-[#1E40AF]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#09182E]/90 via-[#09182E]/35 to-transparent" />
        <div className="absolute right-10 bottom-10 left-10 text-white">
          <p className="text-xs font-medium text-blue-200">
            Official Institutional Repository
          </p>
          <h2 className="mt-1.5 max-w-xl text-2xl font-semibold leading-snug">
            Structured document storage, automated semester indexing, and verified official
            correspondence for FSIT leadership.
          </h2>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-200">
            <span>Meeting Management (Faculty · EC · AC)</span>
            <span aria-hidden="true">·</span>
            <span>Semester-Wise Memorandums</span>
            <span aria-hidden="true">·</span>
            <span>Staff Coordination</span>
            <span aria-hidden="true">·</span>
            <span>Global OCR Search</span>
          </div>
        </div>
      </div>
    </div>
  );
};
