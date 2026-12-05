import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import type { User } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

/**
 * Exact OAuth scopes provisioned via AI Studio Google People setup.
 * Keep in sync with `set_up_oauth` / `remove_oauth`.
 */
export const SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

const hasConfig = Boolean(firebaseConfig?.apiKey && firebaseConfig?.authDomain && firebaseConfig?.projectId);

const app = hasConfig ? (getApps().length ? getApp() : initializeApp(firebaseConfig)) : null;
const auth = app ? getAuth(app) : null;

// Strictly in-memory token cache (never stored in localStorage or sessionStorage)
let cachedAccessToken: string | null = null;

if (auth) {
  onAuthStateChanged(auth, (user: User | null) => {
    if (!user) {
      cachedAccessToken = null;
    }
  });
}

export function isGoogleAuthConfigured(): boolean {
  return Boolean(auth);
}

export function getCachedGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export interface GooglePopupAuthResult {
  accessToken: string;
  idToken: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/cancelled-popup-request':
      return 'Previous sign-in popup was superseded. Please try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and retry.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method. Sign in with email and password first.';
    case 'auth/unauthorized-domain':
      return 'This preview domain is not yet authorized for Google sign-in. Wait a moment or sign in with email and password.';
    case 'auth/network-request-failed':
      return 'Network error contacting Google sign-in. Check your connection and retry.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is not enabled on the connected project yet.';
    default: {
      const msg =
        err instanceof Error && err.message
          ? err.message.replace(/^Firebase:\s*/i, '').replace(/\s*\(auth\/[^)]+\)\.?$/, '')
          : '';
      return msg || 'Could not complete Google sign-in. Please try again.';
    }
  }
}

/**
 * Opens the native Firebase Google sign-in popup directly from a user click
 * and returns a short-lived OAuth access token + project-bound ID token.
 */
export async function signInWithGooglePopup(): Promise<GooglePopupAuthResult> {
  if (!auth) {
    throw new Error('Google sign-in is not configured for this environment.');
  }

  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || '';
    const idToken = await result.user.getIdToken();

    if (!accessToken && !idToken) {
      throw new Error('Google did not return a valid sign-in token.');
    }

    cachedAccessToken = accessToken || null;

    return {
      accessToken,
      idToken,
      email: result.user.email,
      displayName: result.user.displayName,
      photoURL: result.user.photoURL,
    };
  } catch (err) {
    cachedAccessToken = null;
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function signOutGoogle(): Promise<void> {
  cachedAccessToken = null;
  if (!auth) return;
  try {
    await signOut(auth);
  } catch {
    // Best-effort cleanup
  }
}
