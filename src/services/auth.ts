import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/calendar.events',
];

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({ prompt: 'select_account' });

let isSigningIn = false;
// Strictly in-memory OAuth access token cache (never written to localStorage or sessionStorage)
let cachedAccessToken: string | null = null;

export function initAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    // Do not wipe an active in-memory Direct Institutional Server session
    if (cachedAccessToken && cachedAccessToken.startsWith('local.')) {
      return;
    }
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
}

export async function googleSignIn(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Could not obtain Google Workspace access token. Please try signing in again.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export async function localInstitutionalSignIn(
  email: string,
  fullName?: string
): Promise<{ accessToken: string; email: string; name: string }> {
  const res = await fetch('/api/auth/local-signin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), fullName: fullName?.trim() || '' }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    accessToken?: string;
    email?: string;
    name?: string;
    error?: string;
  };
  if (!res.ok || !body.accessToken) {
    throw new Error(body.error || 'Could not start institutional workspace session.');
  }
  cachedAccessToken = body.accessToken;
  return {
    accessToken: body.accessToken,
    email: body.email || email.trim().toLowerCase(),
    name: body.name || fullName?.trim() || email.split('@')[0],
  };
}

export function getAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
}

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const OAUTH_AUDIENCE_URL = `https://console.cloud.google.com/auth/audience?project=${encodeURIComponent(
  firebaseConfig.projectId
)}`;

export interface FormattedAuthError {
  message: string;
  showOAuthTestUserHelp: boolean;
}

export function formatAuthError(err: unknown): FormattedAuthError {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');
  const lower = `${code} ${rawMessage}`.toLowerCase();

  if (code === 'auth/popup-closed-by-user' || lower.includes('popup-closed-by-user')) {
    return {
      message:
        'Google Sign-In popup was closed before completing authentication. If Google showed "Error 403: access_denied", add your email under Test Users in Google Cloud Console using the steps below and try again.',
      showOAuthTestUserHelp: true,
    };
  }

  if (code === 'auth/popup-blocked' || lower.includes('popup-blocked')) {
    return {
      message:
        'Your browser blocked the Google Sign-In popup. Please allow popups for this site and click "Sign in with Google" again.',
      showOAuthTestUserHelp: false,
    };
  }

  if (code === 'auth/cancelled-popup-request' || lower.includes('cancelled-popup-request')) {
    return {
      message:
        'A sign-in popup was cancelled because another sign-in request started. Please click "Sign in with Google" once and complete the open window.',
      showOAuthTestUserHelp: false,
    };
  }

  if (code === 'auth/network-request-failed' || lower.includes('network-request-failed')) {
    return {
      message:
        'Network error while contacting Google Sign-In. Please check your internet connection and try again.',
      showOAuthTestUserHelp: false,
    };
  }

  if (lower.includes('access_denied') || lower.includes('verification')) {
    return {
      message:
        'Google blocked sign-in because this OAuth app is currently in Testing mode. Add your Google account under Test Users in Google Cloud Console (steps below) and try again.',
      showOAuthTestUserHelp: true,
    };
  }

  return {
    message: rawMessage || 'Google Sign-In could not be completed. Please try again.',
    showOAuthTestUserHelp: false,
  };
}

export async function logoutGoogle(): Promise<void> {
  cachedAccessToken = null;
  await auth.signOut();
}
