import { adminAuth } from "./firebaseAdmin";
import { HttpError } from "./httpErrors";

function getBearerToken(request: Request): string | null {
  const match = (request.headers.get("authorization") || "").match(
    /^Bearer\s+(.+)$/i
  );
  return match ? match[1] : null;
}

/** Checks revocation, so a deleted account can't keep using an old token */
export async function requireUser(request: Request): Promise<string> {
  const token = getBearerToken(request);
  if (!token) {
    throw new HttpError(401, "You need to be signed in to do that.");
  }

  // Resolved outside the try so a missing server credential surfaces as a
  // 500, not as a misleading "signed out"
  const auth = adminAuth();

  try {
    const decoded = await auth.verifyIdToken(token, true);
    return decoded.uid;
  } catch {
    throw new HttpError(401, "Your session has expired. Please sign in again.");
  }
}

/** For irreversible actions: the password was entered minutes ago */
export async function requireRecentSignIn(
  request: Request,
  maxAgeSeconds = 300
): Promise<string> {
  const token = getBearerToken(request);
  if (!token) {
    throw new HttpError(401, "You need to be signed in to do that.");
  }

  const auth = adminAuth();

  let decoded;
  try {
    decoded = await auth.verifyIdToken(token, true);
  } catch {
    throw new HttpError(401, "Your session has expired. Please sign in again.");
  }

  if (Date.now() / 1000 - decoded.auth_time > maxAgeSeconds) {
    throw new HttpError(401, "Please confirm your password again.");
  }
  return decoded.uid;
}

export async function getOptionalUser(request: Request): Promise<string | null> {
  const token = getBearerToken(request);
  if (!token) return null;

  try {
    const decoded = await adminAuth().verifyIdToken(token);
    return decoded.uid;
  } catch {
    return null;
  }
}
