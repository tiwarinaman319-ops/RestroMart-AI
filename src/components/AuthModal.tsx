import { useEffect, useState } from 'react';
import { CORRIDORS, VENDOR_CATEGORIES } from '../types/procurement';
import type {
  AuthUser,
  CorridorId,
  UserRole,
  VendorCategory,
} from '../types/procurement';
import { signInWithGooglePopup } from '../lib/googleAuth';

async function readJsonSafe<T>(res: Response): Promise<T | null> {
  try {
    const text = await res.text();
    if (!text) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export type AuthModalMode = 'signin' | 'signup' | 'forgot' | 'account';

interface AuthModalProps {
  open: boolean;
  initialMode: AuthModalMode;
  initialRole?: UserRole;
  authUser: AuthUser | null;
  authToken: string | null;
  onClose: () => void;
  onAuthSuccess: (token: string, user: AuthUser, notice: string) => void;
  onUserUpdated: (user: AuthUser, notice?: string) => void;
  onLogout: () => Promise<void>;
  onOpenVendorsTab: () => void;
  onNotify: (msg: string) => void;
}

function GoogleLogoSvg() {
  return (
    <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 48 48" aria-hidden="true">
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
    </svg>
  );
}

function getPasswordStrength(pw: string): { score: number; label: string } {
  if (!pw) return { score: 0, label: '' };
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score += 1;
  const labels = ['Too short', 'Weak', 'Fair', 'Strong', 'Very strong'];
  return { score, label: labels[score] };
}

export function AuthModal({
  open,
  initialMode,
  initialRole = 'BUYER',
  authUser,
  authToken,
  onClose,
  onAuthSuccess,
  onUserUpdated,
  onLogout,
  onOpenVendorsTab,
  onNotify,
}: AuthModalProps) {
  const [mode, setMode] = useState<AuthModalMode>(authUser ? 'account' : initialMode);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Sign-in state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);

  // Sign-up state
  const [signupRole, setSignupRole] = useState<UserRole>(initialRole);
  const [fullName, setFullName] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showSignupPw, setShowSignupPw] = useState(false);
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('');
  const [corridor, setCorridor] = useState<CorridorId>('main');
  const [locality, setLocality] = useState('Vasai East');

  // Vendor onboarding options
  const [vendorCategory, setVendorCategory] = useState<VendorCategory>('Fresh Produce');
  const [vendorTagline, setVendorTagline] = useState('');
  const [vendorMinOrder, setVendorMinOrder] = useState('800');
  const [vendorEta, setVendorEta] = useState('28');
  const [vendorFssai, setVendorFssai] = useState('');
  const [vendorGstin, setVendorGstin] = useState('');
  const [vendorUpi, setVendorUpi] = useState('');
  const [vendorInstant, setVendorInstant] = useState(true);
  const [vendorKhata, setVendorKhata] = useState(true);

  // Forgot / Reset password state
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');

  // Account settings state
  const [acctName, setAcctName] = useState('');
  const [acctBusiness, setAcctBusiness] = useState('');
  const [acctPhone, setAcctPhone] = useState('');
  const [acctLocality, setAcctLocality] = useState('');
  const [acctCorridor, setAcctCorridor] = useState<CorridorId>('main');
  const [acctRole, setAcctRole] = useState<UserRole>('BUYER');
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setInfoMsg(null);
    if (authUser) {
      setMode('account');
      setAcctName(authUser.fullName);
      setAcctBusiness(authUser.businessName);
      setAcctPhone(authUser.phone || '');
      setAcctLocality(authUser.locality);
      setAcctCorridor(authUser.corridor);
      setAcctRole(authUser.role);
    } else {
      setMode(initialMode === 'account' ? 'signin' : initialMode);
      setSignupRole(initialRole);
    }
  }, [open, initialMode, initialRole, authUser]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onNotify(`Copied ${label}`);
    } catch {
      onNotify(value);
    }
  };

  const handleGoogleAuth = async (targetMode: 'signin' | 'signup') => {
    setErrorMsg(null);
    setInfoMsg(null);
    setGoogleBusy(true);
    try {
      const popupResult = await signInWithGooglePopup();

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (popupResult.accessToken) {
        headers.Authorization = `Bearer ${popupResult.accessToken}`;
      }

      const payload: Record<string, unknown> = {
        idToken: popupResult.idToken,
        role: targetMode === 'signup' ? signupRole : 'BUYER',
      };
      if (targetMode === 'signup') {
        if (businessName.trim()) payload.businessName = businessName.trim();
        if (locality.trim()) payload.locality = locality.trim();
        payload.corridor = corridor;
        if (phone.trim()) payload.phone = phone.trim();
        if (signupRole === 'SUPPLIER') {
          payload.vendorOptions = {
            category: vendorCategory,
            tagline: vendorTagline.trim() || undefined,
            minOrderInr: Number(vendorMinOrder) || 800,
            deliveryEtaMins: Number(vendorEta) || 28,
            fssai: vendorFssai.trim() || undefined,
            gstin: vendorGstin.trim() || undefined,
            upiId: vendorUpi.trim() || undefined,
            instantDispatch: vendorInstant,
            khataEnabled: vendorKhata,
          };
        }
      }

      const res = await fetch('/api/auth/google/session', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await readJsonSafe<{
        token?: string;
        user?: AuthUser;
        isNewUser?: boolean;
        error?: string;
      }>(res);

      if (!res.ok || !data?.token || !data?.user) {
        setErrorMsg(data?.error || 'Could not verify Google sign-in with RestroMart server. Please retry.');
        return;
      }

      onAuthSuccess(
        data.token,
        data.user,
        data.isNewUser
          ? `Welcome to RestroMart AI, ${data.user.fullName} (${data.user.accountCode})`
          : `Signed in with Google as ${data.user.fullName}`,
      );
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : 'Could not complete Google sign-in. Please retry.',
      );
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });
      const data = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
      if (!res.ok || !data.token || !data.user) {
        setErrorMsg(data.error || 'Invalid email or password.');
        return;
      }
      setLoginPassword('');
      onAuthSuccess(data.token, data.user, `Signed in as ${data.user.businessName} (${data.user.accountCode})`);
      onClose();
    } catch {
      setErrorMsg('Network error during sign-in. Please retry.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    if (signupPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters.');
      return;
    }
    if (signupPassword !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: signupEmail.trim(),
          password: signupPassword,
          fullName: fullName.trim(),
          role: signupRole,
          businessName: businessName.trim(),
          locality: locality.trim() || 'Vasai East',
          corridor,
          phone: phone.trim() || undefined,
          vendorOptions:
            signupRole === 'SUPPLIER'
              ? {
                  category: vendorCategory,
                  tagline: vendorTagline.trim() || undefined,
                  minOrderInr: Number(vendorMinOrder) || 800,
                  deliveryEtaMins: Number(vendorEta) || 28,
                  fssaiNo: vendorFssai.trim() || undefined,
                  gstin: vendorGstin.trim() || undefined,
                  upiId: vendorUpi.trim() || undefined,
                  instantDispatch: vendorInstant,
                  acceptsKhata: vendorKhata,
                  khataDays: vendorKhata ? 7 : 0,
                }
              : undefined,
        }),
      });
      const data = (await res.json()) as { token?: string; user?: AuthUser; error?: string };
      if (!res.ok || !data.token || !data.user) {
        setErrorMsg(data.error || 'Could not create account.');
        return;
      }
      setSignupPassword('');
      setConfirmPassword('');
      onAuthSuccess(
        data.token,
        data.user,
        data.user.role === 'SUPPLIER'
          ? `Vendor storefront published for ${data.user.businessName} (${data.user.accountCode})`
          : `Account created for ${data.user.businessName} (${data.user.accountCode})`,
      );
      onClose();
    } catch {
      setErrorMsg('Network error creating account. Please retry.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      if (resetStep === 'request') {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: resetEmail.trim() }),
        });
        const data = (await res.json()) as { message?: string; error?: string };
        if (!res.ok) {
          setErrorMsg(data.error || 'Could not process reset request.');
          return;
        }
        setInfoMsg(data.message || 'Reset request recorded.');
        setResetStep('confirm');
      } else {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: resetEmail.trim(),
            code: resetCode.trim(),
            newPassword: resetNewPw,
          }),
        });
        const data = (await res.json()) as { message?: string; error?: string };
        if (!res.ok) {
          setErrorMsg(data.error || 'Invalid or expired reset code.');
          return;
        }
        setResetCode('');
        setResetNewPw('');
        setInfoMsg(data.message || 'Password updated. You can now sign in.');
        setMode('signin');
        setLoginEmail(resetEmail.trim());
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          fullName: acctName.trim(),
          businessName: acctBusiness.trim(),
          phone: acctPhone.trim(),
          locality: acctLocality.trim(),
          corridor: acctCorridor,
          role: acctRole,
        }),
      });
      const data = (await res.json()) as { user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        setErrorMsg(data.error || 'Could not update profile.');
        return;
      }
      onUserUpdated(data.user, 'Account profile saved to Neon PostgreSQL');
      setInfoMsg('Profile updated successfully.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    setErrorMsg(null);
    setInfoMsg(null);
    if (newPw.length < 8) {
      setErrorMsg('New password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          currentPassword: curPw || undefined,
          newPassword: newPw,
        }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Could not update password.');
        return;
      }
      setCurPw('');
      setNewPw('');
      setInfoMsg(data.message || 'Password updated.');
      onNotify('Password updated');
    } finally {
      setBusy(false);
    }
  };

  const strength = getPasswordStrength(signupPassword);
  const inputCls =
    'w-full rounded-[8px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface px-3 py-2 font-body text-body-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline focus:outline-none focus:ring-2 focus:ring-accent/35';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="RestroMart AI account authentication"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[490px] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col rounded-[14px] bg-light-surface dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant shadow-xl overflow-hidden">
        {/* Modal Header */}
        <div className="px-6 pt-5 pb-4 shrink-0 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-light-outline dark:text-dark-outline">
              RestroMart AI · Neon Auth
            </p>
            <h2 className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface mt-0.5">
              {mode === 'signin'
                ? 'Sign in to your account'
                : mode === 'signup'
                ? 'Create your account'
                : mode === 'forgot'
                ? 'Reset your password'
                : 'Account & Security'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="p-1.5 rounded-[8px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {/* Mode Tabs (when signed out) */}
        {!authUser && (
          <div className="px-6 pt-4">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-[10px] bg-light-surface-container dark:bg-dark-surface-container">
              {(
                [
                  { id: 'signin', label: 'Sign In' },
                  { id: 'signup', label: 'Sign Up' },
                  { id: 'forgot', label: 'Reset' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setMode(t.id);
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`py-1.5 rounded-[7px] font-label text-label-sm transition-colors cursor-pointer ${
                    mode === t.id
                      ? 'bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface shadow-xs'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Body */}
        <div className="px-6 py-5 flex-1 min-h-0 overflow-y-auto thin-scroll flex flex-col gap-4">
          {errorMsg && (
            <div className="rounded-[8px] border border-light-error/40 bg-light-error-container/50 dark:bg-dark-error-container/40 px-3.5 py-2.5 font-body text-[13px] text-light-on-error-container dark:text-dark-on-error-container">
              {errorMsg}
            </div>
          )}
          {infoMsg && (
            <div className="rounded-[8px] border border-status-online/40 bg-status-online/10 px-3.5 py-2.5 font-body text-[13px] text-light-on-surface dark:text-dark-on-surface">
              {infoMsg}
            </div>
          )}

          {/* SIGN IN */}
          {mode === 'signin' && !authUser && (
            <>
              <button
                type="button"
                disabled={googleBusy}
                onClick={() => void handleGoogleAuth('signin')}
                className="w-full h-10 px-4 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-dark-surface text-[#1f1f1f] dark:text-dark-on-surface hover:bg-[#f8f9fa] dark:hover:bg-dark-surface-container flex items-center justify-center gap-2.5 font-label text-label-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                <GoogleLogoSvg />
                <span>{googleBusy ? 'Signing in with Google…' : 'Continue with Google'}</span>
              </button>

              <div className="flex items-center gap-3">
                <span className="flex-1 h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
                <span className="font-label text-[11px] uppercase tracking-wider text-light-outline dark:text-dark-outline">
                  or sign in with email
                </span>
                <span className="flex-1 h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
              </div>

              <form onSubmit={(e) => void handleSignInSubmit(e)} className="flex flex-col gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Work email
                  </span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="chef@hotelroyalpalace.in"
                    className={inputCls}
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <span className="font-label text-label-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Password
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(loginEmail);
                        setResetStep('request');
                        setMode('forgot');
                      }}
                      className="font-label text-[11px] text-accent dark:text-dark-primary hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showLoginPw ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className={`${inputCls} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPw((v) => !v)}
                      aria-label={showLoginPw ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-light-outline dark:text-dark-outline hover:text-light-on-surface cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[18px]">
                        {showLoginPw ? 'visibility_off' : 'visibility'}
                      </span>
                    </button>
                  </div>
                </label>

                <button
                  type="submit"
                  disabled={busy}
                  className="mt-1 w-full h-10 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? 'Signing in…' : 'Sign in'}
                </button>
              </form>

              <div className="pt-2 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2 text-center">
                <p className="font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  New to RestroMart?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setSignupRole('BUYER');
                      setMode('signup');
                    }}
                    className="font-label text-accent dark:text-dark-primary hover:underline cursor-pointer"
                  >
                    Create Buyer account
                  </button>{' '}
                  or{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setSignupRole('SUPPLIER');
                      setMode('signup');
                    }}
                    className="font-label text-accent dark:text-dark-primary hover:underline cursor-pointer"
                  >
                    Join as a Vendor
                  </button>
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className="font-label text-[12px] text-light-outline dark:text-dark-outline hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
                >
                  Continue exploring in guest mode (Hotel Royal Palace)
                </button>
              </div>
            </>
          )}

          {/* SIGN UP */}
          {mode === 'signup' && !authUser && (
            <>
              {/* Account Type Selector */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setSignupRole('BUYER')}
                  className={`p-3 rounded-[10px] border text-left transition-colors cursor-pointer ${
                    signupRole === 'BUYER'
                      ? 'border-accent bg-accent/6 dark:bg-dark-primary/10'
                      : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface hover:border-light-outline'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-accent dark:text-dark-primary">
                      restaurant
                    </span>
                    <span className="font-title text-body-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                      Restaurant Buyer
                    </span>
                  </div>
                  <p className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                    Hotels, cafes & cloud kitchens ordering wholesale
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setSignupRole('SUPPLIER')}
                  className={`p-3 rounded-[10px] border text-left transition-colors cursor-pointer ${
                    signupRole === 'SUPPLIER'
                      ? 'border-accent bg-accent/6 dark:bg-dark-primary/10'
                      : 'border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface hover:border-light-outline'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[18px] text-accent dark:text-dark-primary">
                      storefront
                    </span>
                    <span className="font-title text-body-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                      Wholesale Vendor
                    </span>
                  </div>
                  <p className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                    List SKU catalog & bid live on buyer SOS polls
                  </p>
                </button>
              </div>

              <button
                type="button"
                disabled={googleBusy}
                onClick={() => void handleGoogleAuth('signup')}
                className="w-full h-10 px-4 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-white dark:bg-dark-surface text-[#1f1f1f] dark:text-dark-on-surface hover:bg-[#f8f9fa] dark:hover:bg-dark-surface-container flex items-center justify-center gap-2.5 font-label text-label-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                <GoogleLogoSvg />
                <span>
                  {googleBusy
                    ? 'Connecting with Google…'
                    : signupRole === 'SUPPLIER'
                    ? 'Sign up with Google as Vendor'
                    : 'Sign up with Google'}
                </span>
              </button>

              <div className="flex items-center gap-3">
                <span className="flex-1 h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
                <span className="font-label text-[11px] uppercase tracking-wider text-light-outline dark:text-dark-outline">
                  or register with email
                </span>
                <span className="flex-1 h-px bg-light-outline-variant dark:bg-dark-outline-variant" />
              </div>

              <form onSubmit={(e) => void handleSignUpSubmit(e)} className="flex flex-col gap-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Full name *
                    </span>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Rohan Sharma"
                      className={inputCls}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Mobile number
                    </span>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98204 55102"
                      className={inputCls}
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {signupRole === 'SUPPLIER' ? 'Vendor / Wholesale Store Name *' : 'Restaurant / Hotel Name *'}
                  </span>
                  <input
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder={
                      signupRole === 'SUPPLIER' ? 'Sai Krupa Fresh Produce' : 'Spice Route Kitchen'
                    }
                    className={inputCls}
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Work email *
                  </span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={signupEmail}
                    onChange={(e) => setSignupEmail(e.target.value)}
                    placeholder="owner@business.in"
                    className={inputCls}
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Corridor
                    </span>
                    <select
                      value={corridor}
                      onChange={(e) => {
                        const next = e.target.value as CorridorId;
                        setCorridor(next);
                        const cfg = CORRIDORS.find((c) => c.id === next);
                        if (cfg) setLocality(cfg.defaultLocality);
                      }}
                      className={inputCls}
                    >
                      {CORRIDORS.filter((c) => c.id !== 'supplier').map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label} — {c.defaultLocality}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Locality
                    </span>
                    <input
                      type="text"
                      value={locality}
                      onChange={(e) => setLocality(e.target.value)}
                      placeholder="Vasai East"
                      className={inputCls}
                    />
                  </label>
                </div>

                {/* Extra Vendor Onboarding Options */}
                {signupRole === 'SUPPLIER' && (
                  <div className="rounded-[10px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/70 dark:bg-dark-surface p-3.5 flex flex-col gap-2.5">
                    <p className="font-label text-[11px] uppercase tracking-wider text-accent dark:text-dark-primary">
                      Vendor Storefront Options
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <label className="flex flex-col gap-1">
                        <span className="font-label text-[11px] text-light-outline dark:text-dark-outline">
                          Primary category
                        </span>
                        <select
                          value={vendorCategory}
                          onChange={(e) => setVendorCategory(e.target.value as VendorCategory)}
                          className={inputCls}
                        >
                          {VENDOR_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-[11px] text-light-outline dark:text-dark-outline">
                            Min order (₹)
                          </span>
                          <input
                            type="number"
                            min={100}
                            value={vendorMinOrder}
                            onChange={(e) => setVendorMinOrder(e.target.value)}
                            className={`${inputCls} font-mono tabular-nums`}
                          />
                        </label>
                        <label className="flex flex-col gap-1">
                          <span className="font-label text-[11px] text-light-outline dark:text-dark-outline">
                            ETA (mins)
                          </span>
                          <input
                            type="number"
                            min={10}
                            max={180}
                            value={vendorEta}
                            onChange={(e) => setVendorEta(e.target.value)}
                            className={`${inputCls} font-mono tabular-nums`}
                          />
                        </label>
                      </div>
                    </div>
                    <input
                      type="text"
                      value={vendorTagline}
                      onChange={(e) => setVendorTagline(e.target.value)}
                      placeholder="Short specialty tagline (e.g. Dawn Nashik crates & sorted herbs)"
                      className={inputCls}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        value={vendorFssai}
                        onChange={(e) => setVendorFssai(e.target.value)}
                        placeholder="FSSAI (opt.)"
                        className={`${inputCls} font-mono text-[12px]`}
                      />
                      <input
                        type="text"
                        value={vendorGstin}
                        onChange={(e) => setVendorGstin(e.target.value)}
                        placeholder="GSTIN (opt.)"
                        className={`${inputCls} font-mono text-[12px]`}
                      />
                      <input
                        type="text"
                        value={vendorUpi}
                        onChange={(e) => setVendorUpi(e.target.value)}
                        placeholder="UPI ID (opt.)"
                        className={`${inputCls} font-mono text-[12px]`}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-4 pt-0.5 text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={vendorInstant}
                          onChange={(e) => setVendorInstant(e.target.checked)}
                          className="accent-accent"
                        />
                        <span>Instant Dispatch (SOS)</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={vendorKhata}
                          onChange={(e) => setVendorKhata(e.target.checked)}
                          className="accent-accent"
                        />
                        <span>Accept 7-day Udhaar Khata</span>
                      </label>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Password (8+ chars) *
                    </span>
                    <div className="relative">
                      <input
                        type={showSignupPw ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={signupPassword}
                        onChange={(e) => setSignupPassword(e.target.value)}
                        placeholder="Min 8 characters"
                        className={`${inputCls} pr-9`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowSignupPw((v) => !v)}
                        aria-label={showSignupPw ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-light-outline cursor-pointer"
                      >
                        <span className="material-symbols-outlined text-[16px]">
                          {showSignupPw ? 'visibility_off' : 'visibility'}
                        </span>
                      </button>
                    </div>
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Confirm password *
                    </span>
                    <input
                      type={showSignupPw ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repeat password"
                      className={inputCls}
                    />
                  </label>
                </div>

                {signupPassword && (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 grid grid-cols-4 gap-1">
                      {[1, 2, 3, 4].map((step) => (
                        <span
                          key={step}
                          className={`h-1 rounded-full transition-colors ${
                            strength.score >= step
                              ? strength.score >= 3
                                ? 'bg-status-online'
                                : 'bg-accent'
                              : 'bg-light-outline-variant dark:bg-dark-outline-variant'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="font-mono text-[10px] text-light-outline dark:text-dark-outline">
                      {strength.label}
                    </span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="mt-1 w-full h-10 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {busy
                    ? 'Creating account…'
                    : signupRole === 'SUPPLIER'
                    ? 'Create Vendor Account & Publish Store'
                    : 'Create Buyer Account'}
                </button>
              </form>
            </>
          )}

          {/* FORGOT / RESET PASSWORD */}
          {mode === 'forgot' && !authUser && (
            <form onSubmit={(e) => void handleForgotSubmit(e)} className="flex flex-col gap-3">
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {resetStep === 'request'
                  ? 'Enter your registered account email to initiate a password reset.'
                  : 'Enter your 6-digit verification code and choose a new password.'}
              </p>
              <label className="flex flex-col gap-1">
                <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Account email
                </span>
                <input
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="you@restaurant.in"
                  className={inputCls}
                />
              </label>

              {resetStep === 'confirm' && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      6-digit reset code
                    </span>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className={`${inputCls} font-mono tracking-widest`}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      New password (8+ chars)
                    </span>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={resetNewPw}
                      onChange={(e) => setResetNewPw(e.target.value)}
                      placeholder="New strong password"
                      className={inputCls}
                    />
                  </label>
                </>
              )}

              <button
                type="submit"
                disabled={busy}
                className="mt-1 w-full h-10 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-lg hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {busy
                  ? 'Submitting…'
                  : resetStep === 'request'
                  ? 'Request password reset'
                  : 'Set new password'}
              </button>

              <div className="flex items-center justify-between pt-2 text-[12px]">
                <button
                  type="button"
                  onClick={() => setResetStep(resetStep === 'request' ? 'confirm' : 'request')}
                  className="font-label text-light-outline dark:text-dark-outline hover:underline cursor-pointer"
                >
                  {resetStep === 'request' ? 'Already have a reset code?' : 'Request new code'}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('signin')}
                  className="font-label text-accent dark:text-dark-primary hover:underline cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>
            </form>
          )}

          {/* ACCOUNT & SECURITY (SIGNED IN) */}
          {authUser && (
            <div className="flex flex-col gap-5">
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-[10px] border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface">
                <div className="flex items-center gap-3 min-w-0">
                  {authUser.avatarUrl ? (
                    <img
                      src={authUser.avatarUrl}
                      alt={authUser.fullName}
                      className="w-10 h-10 rounded-full object-cover border border-light-outline-variant"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center font-headline text-title-sm shrink-0">
                      {authUser.fullName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="font-title text-body-md font-medium text-light-on-surface dark:text-dark-on-surface truncate">
                      {authUser.fullName}
                    </p>
                    <p className="font-body text-[12px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                      {authUser.email}
                    </p>
                    <p className="font-mono text-[11px] text-light-outline dark:text-dark-outline tabular-nums">
                      {authUser.accountCode} · {authUser.role} ·{' '}
                      {authUser.provider === 'google'
                        ? 'Google'
                        : authUser.provider === 'both'
                        ? 'Email + Google'
                        : 'Email'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText(authUser.accountCode, 'Account ID')}
                  className="px-2.5 py-1 rounded-[6px] border border-light-outline-variant dark:border-dark-outline-variant font-mono text-[11px] text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container cursor-pointer shrink-0"
                >
                  Copy ID
                </button>
              </div>

              <form onSubmit={(e) => void handleSaveProfile(e)} className="flex flex-col gap-3">
                <p className="font-label text-[11px] uppercase tracking-wider text-light-outline dark:text-dark-outline">
                  Business Profile & Role
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Full name
                    </span>
                    <input
                      type="text"
                      required
                      value={acctName}
                      onChange={(e) => setAcctName(e.target.value)}
                      className={inputCls}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Workspace role
                    </span>
                    <select
                      value={acctRole}
                      onChange={(e) => setAcctRole(e.target.value as UserRole)}
                      className={inputCls}
                    >
                      <option value="BUYER">Restaurant Buyer</option>
                      <option value="SUPPLIER">Wholesale Vendor</option>
                    </select>
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Business name
                    </span>
                    <input
                      type="text"
                      required
                      value={acctBusiness}
                      onChange={(e) => setAcctBusiness(e.target.value)}
                      className={inputCls}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Mobile
                    </span>
                    <input
                      type="tel"
                      value={acctPhone}
                      onChange={(e) => setAcctPhone(e.target.value)}
                      className={inputCls}
                    />
                  </label>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Locality
                    </span>
                    <input
                      type="text"
                      value={acctLocality}
                      onChange={(e) => setAcctLocality(e.target.value)}
                      className={inputCls}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Corridor
                    </span>
                    <select
                      value={acctCorridor}
                      onChange={(e) => setAcctCorridor(e.target.value as CorridorId)}
                      className={inputCls}
                    >
                      {CORRIDORS.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenVendorsTab();
                    }}
                    className="font-label text-label-sm text-accent dark:text-dark-primary hover:underline cursor-pointer"
                  >
                    {acctRole === 'SUPPLIER' ? 'Manage Vendor Storefront →' : 'Browse Vendors Directory →'}
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-1.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
                  >
                    {busy ? 'Saving…' : 'Save profile'}
                  </button>
                </div>
              </form>

              <form
                onSubmit={(e) => void handleChangePassword(e)}
                className="pt-4 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2.5"
              >
                <p className="font-label text-[11px] uppercase tracking-wider text-light-outline dark:text-dark-outline">
                  {authUser.provider === 'google' ? 'Add Backup Password' : 'Change Password'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {authUser.provider !== 'google' && (
                    <input
                      type="password"
                      required
                      value={curPw}
                      onChange={(e) => setCurPw(e.target.value)}
                      placeholder="Current password"
                      className={inputCls}
                    />
                  )}
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    placeholder="New password (8+ chars)"
                    className={inputCls}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      await onLogout();
                      onClose();
                    }}
                    className="px-3.5 py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant font-label text-label-sm text-light-error dark:text-dark-error hover:bg-light-error-container/30 cursor-pointer"
                  >
                    Sign out
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-4 py-1.5 rounded-full border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface font-label text-label-sm text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container cursor-pointer"
                  >
                    Update password
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
