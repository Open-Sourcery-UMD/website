'use client';

import { logInPath } from '@/lib/authRedirect';
import { useAuth } from '@context/AuthContext';
import { changeUnverifiedEmail, sendVerificationEmail } from '@lib/userService';
import { User as FirebaseUser } from 'firebase/auth';
import { usePathname, useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import DeleteAccountDialog from './DeleteAccountDialog';

interface VerificationGateProps {
  children: React.ReactNode;
}

export default function VerificationGate({ children }: VerificationGateProps) {
  const { firebaseUser, firestoreUser, profileMissing, emailVerified, loading, loggedOut } =
    useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const redirect = loading
    ? null
    : !firebaseUser
      ? loggedOut
        ? '/'
        : logInPath(pathname)
      : profileMissing
        ? '/sign-up'
        : null;

  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  if (loading || redirect || !firebaseUser) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p className="text-graphite-mute">Loading...</p>
      </div>
    );
  }

  if (!emailVerified) return <VerifyEmailCard firebaseUser={firebaseUser} />;

  // Neither loaded nor known to be missing: the read failed
  if (!firestoreUser) {
    return (
      <div className="flex items-center justify-center min-h-screen px-4 text-center">
        <p className="text-graphite-soft">
          We couldn&apos;t load your profile. Please refresh the page to try again.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}

const SECONDARY_BUTTON =
  'w-full text-gray-600 hover:text-gray-900 font-medium py-2 px-4 border border-gray-300 rounded-lg transition disabled:opacity-50';
const FIELD = 'mt-1 w-full p-2 rounded-xl border-2 border-gray-300 text-black';

function VerifyEmailCard({ firebaseUser }: { firebaseUser: FirebaseUser }) {
  const { refresh, logOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [changingEmail, setChangingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);

  const attempt = async (action: () => Promise<void>, success?: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      if (success) setMessage({ type: 'success', text: success });
    } catch (error) {
      setMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Something went wrong. Please try again.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleChangeEmail = (event: FormEvent) => {
    event.preventDefault();
    attempt(async () => {
      await changeUnverifiedEmail(firebaseUser, newEmail.trim(), password);
      await refresh();
      setChangingEmail(false);
      setNewEmail('');
      setPassword('');
    }, `Verification email sent to ${newEmail.trim()}.`);
  };

  return (
    <div className="flex items-center justify-center min-h-screen px-4 py-12">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-lg p-8">
        <div className="flex justify-center mb-6">
          <div className="text-5xl">✉️</div>
        </div>
        <h2 className="text-2xl font-bold text-black text-center mb-3">
          Email Verification Required
        </h2>
        <p className="text-gray-600 text-center mb-6">
          Please verify your email address to access this feature.
        </p>
        <p className="text-sm text-gray-500 text-center mb-6">
          We sent a verification link to{' '}
          <strong className="text-gray-700">{firebaseUser.email}</strong>. Click the link in your
          email to verify your account. If you cannot locate the email, please check your spam.
        </p>

        {message && (
          <div
            role={message.type === 'error' ? 'alert' : 'status'}
            className={`mb-6 p-3 rounded-lg text-sm ${
              message.type === 'success'
                ? 'bg-green-100 text-green-800 border border-green-300'
                : 'bg-red-100 text-red-800 border border-red-300'
            }`}
          >
            {message.text}
          </div>
        )}

        {changingEmail ? (
          <form onSubmit={handleChangeEmail} className="space-y-4 text-black">
            <label className="block">
              New email address
              <input
                type="email"
                autoComplete="email"
                required
                autoFocus
                maxLength={100}
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                className={FIELD}
              />
            </label>
            <label className="block">
              Your password
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className={FIELD}
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="w-full bg-ycs-blue hover:bg-blue-600 disabled:bg-gray-400 text-white font-semibold py-2 px-4 rounded-lg transition"
            >
              {busy ? 'Changing...' : 'Change Email'}
            </button>
            <button
              type="button"
              onClick={() => setChangingEmail(false)}
              disabled={busy}
              className={SECONDARY_BUTTON}
            >
              Cancel
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <button
              onClick={() =>
                attempt(
                  () => sendVerificationEmail(firebaseUser),
                  'Verification email sent! Please check your inbox.'
                )
              }
              disabled={busy}
              className="w-full bg-ycs-blue hover:bg-blue-600 disabled:bg-gray-400 text-white font-semibold py-2 px-4 rounded-lg transition"
            >
              {busy ? 'Working...' : 'Resend Verification Email'}
            </button>
            <button
              onClick={() => {
                setMessage(null);
                setChangingEmail(true);
              }}
              disabled={busy}
              className={SECONDARY_BUTTON}
            >
              Wrong address? Change it
            </button>
            <button onClick={() => attempt(logOut)} disabled={busy} className={SECONDARY_BUTTON}>
              Sign Out
            </button>
            <button
              onClick={() => setShowDeleteDialog(true)}
              disabled={busy}
              className="w-full text-sm text-red-600 hover:underline"
            >
              Delete my account
            </button>
          </div>
        )}
      </div>

      {showDeleteDialog && <DeleteAccountDialog onClose={() => setShowDeleteDialog(false)} />}
    </div>
  );
}
