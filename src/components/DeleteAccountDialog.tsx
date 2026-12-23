'use client';

import { FormEvent, useState } from 'react';
import { useAuth } from '@context/AuthContext';
import { useBodyScrollLock } from '@hooks/useBodyScrollLock';
import { useEscapeKey } from '@hooks/useEscapeKey';
import { deleteAccount } from '@lib/userService';

/** Confirms with a password, then deletes the account for good */
export default function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const { firebaseUser, logOut } = useAuth();
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const close = () => {
    if (!deleting) onClose();
  };

  // The page behind stays put while this is open
  useBodyScrollLock(true);
  useEscapeKey(true, close);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!firebaseUser || !password || deleting) return;

    setDeleting(true);
    setError('');

    try {
      await deleteAccount(firebaseUser, password);
      // The account is gone on the server; this drops the local session too,
      // and the page behind sends them home
      await logOut();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to delete your account. Please try again.'
      );
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-black/50 p-4"
      onClick={close}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-account-title"
        onSubmit={handleSubmit}
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md max-h-[85dvh] overflow-y-auto overscroll-contain bg-white rounded-2xl p-6 shadow-xl"
      >
        <h3 id="delete-account-title" className="text-xl font-semibold text-black mb-2">
          Delete your account?
        </h3>
        <p className="text-sm text-gray-600 mb-4">
          This permanently deletes your profile and gems, and removes you from your project&apos;s
          GitHub repository. A project you lead with nobody else on it will be archived. Enter your
          password to confirm.
        </p>

        <label className="block text-sm font-medium text-black mb-1" htmlFor="delete-password">
          Password
        </label>
        <input
          id="delete-password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={deleting}
          className="w-full p-2 rounded-xl border-2 border-gray-300 text-black focus:border-red-400 outline-none mb-3"
        />

        {error && (
          <p role="alert" className="mb-3 text-sm text-red-600">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-3 mt-2">
          <button
            type="button"
            onClick={close}
            disabled={deleting}
            className="px-4 py-2 rounded-lg bg-gray-200 text-gray-800 hover:opacity-90 disabled:opacity-50 font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!password || deleting}
            className="px-4 py-2 rounded-lg bg-red-500 text-white hover:opacity-90 disabled:opacity-50 font-medium"
          >
            {deleting ? 'Deleting...' : 'Delete my account'}
          </button>
        </div>
      </form>
    </div>
  );
}
