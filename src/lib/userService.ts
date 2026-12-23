"use client";

import { auth, db } from "@firebaseConfig";
import { doc, getDoc, serverTimestamp, updateDoc } from "firebase/firestore";
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendEmailVerification,
  signInWithEmailAndPassword,
  User as FirebaseUser,
} from "firebase/auth";
import { User } from "@/types/users";
import { authorizedFetch, postAuthorized } from "./apiClient";
import type { ProfileFields } from "./server/account";
import type { DiscordInviteStatus } from "./server/discordSync";

export type { ProfileFields };

export async function saveProfile(profile: ProfileFields): Promise<ProfileFields> {
  return postAuthorized<ProfileFields>("/api/account", { action: "saveProfile", profile });
}

/** The user's own profile, or null if they don't have one yet */
export async function getUserProfile(uid: string): Promise<User | null> {
  try {
    const userRef = doc(db, "users", uid);
    const userDoc = await getDoc(userRef);

    if (!userDoc.exists()) {
      return null;
    }

    // Older profiles may still carry a password hash until the cleanup
    // script has run; never let it into app state
    const data = userDoc.data() as User & { hashedPassword?: string };
    const { hashedPassword, ...userWithoutPassword } = data;
    return userWithoutPassword as User;
  } catch (error) {
    console.error("Error fetching user profile:", error);
    throw new Error("Failed to fetch user profile");
  }
}

const RESEND_INTERVAL_SECONDS = 60;

export async function sendVerificationEmail(firebaseUser: FirebaseUser): Promise<void> {
  const profile = await getUserProfile(firebaseUser.uid);
  const lastSent = profile?.lastVerificationEmailSent?.toMillis() ?? 0;
  const secondsLeft = Math.ceil(RESEND_INTERVAL_SECONDS - (Date.now() - lastSent) / 1000);
  if (secondsLeft > 0) {
    throw new Error(
      `Please wait ${secondsLeft} second${secondsLeft === 1 ? "" : "s"} before requesting another verification email.`
    );
  }

  try {
    await sendEmailVerification(firebaseUser);
  } catch (error) {
    console.error("Error sending verification email:", error);
    throw new Error("Failed to send the verification email. Please try again later.");
  }

  // Only paces the button, so the email having gone out is what counts
  if (profile) {
    await updateDoc(doc(db, "users", firebaseUser.uid), {
      lastVerificationEmailSent: serverTimestamp(),
    }).catch((error) => console.error("Couldn't note when the email was sent:", error));
  }
}

/** The fresh token is what proves it to the server */
async function confirmPassword(firebaseUser: FirebaseUser, password: string): Promise<void> {
  if (!firebaseUser.email) {
    throw new Error("Your account has no email address to confirm with.");
  }

  try {
    await reauthenticateWithCredential(
      firebaseUser,
      EmailAuthProvider.credential(firebaseUser.email, password)
    );
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
      throw new Error("That password isn't right.");
    }
    if (code === "auth/too-many-requests") {
      throw new Error("Too many attempts. Please wait a few minutes and try again.");
    }
    console.error("Error confirming password:", error);
    throw new Error("We couldn't confirm your password. Please try again.");
  }

  await firebaseUser.getIdToken(true);
}

export async function changeUnverifiedEmail(
  firebaseUser: FirebaseUser,
  newEmail: string,
  password: string
): Promise<void> {
  await confirmPassword(firebaseUser, password);
  const { email } = await postAuthorized<{ email: string }>("/api/account", {
    action: "changeEmail",
    email: newEmail,
  });

  // Changing the address ends every session, this one included
  const { user } = await signInWithEmailAndPassword(auth, email, password);
  // Past the once-a-minute limit: that one is for repeats to the same address
  await sendEmailVerification(user);
}

/** The caller signs out afterwards */
export async function deleteAccount(firebaseUser: FirebaseUser, password: string): Promise<void> {
  await confirmPassword(firebaseUser, password);
  await postAuthorized("/api/account", { action: "delete" });
}

export async function checkDiscordMembership(): Promise<DiscordInviteStatus> {
  const response = await authorizedFetch("/api/discord", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "inviteIfNeeded" }),
  });
  if (!response.ok) throw new Error(`Discord check failed: ${response.status}`);
  return response.json();
}
