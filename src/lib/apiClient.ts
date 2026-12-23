'use client';

import { auth } from '@/firebaseConfig';

/** Waits for the session to be restored, or early calls would go out anonymously */
export async function authorizedFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  await auth.authStateReady();

  const headers = new Headers(init.headers);
  const user = auth.currentUser;
  if (user) {
    headers.set('Authorization', `Bearer ${await user.getIdToken()}`);
  }

  return fetch(input, { ...init, headers });
}

export async function postAuthorized<T = unknown>(url: string, body: unknown): Promise<T> {
  const response = await authorizedFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Something went wrong. Please try again.');
  }

  return response.json().catch(() => ({}) as T);
}
