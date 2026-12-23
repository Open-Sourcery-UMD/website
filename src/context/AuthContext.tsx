"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from "react";
import { onAuthStateChanged, signOut, User as FirebaseUser } from "firebase/auth";
import { auth } from "@firebaseConfig";
import { getUserProfile } from "@lib/userService";
import { User } from "@/types/users";

type AuthContextType = {
  firebaseUser: FirebaseUser | null;
  firestoreUser: User | null;
  setFirestoreUser: React.Dispatch<React.SetStateAction<User | null>>;
  /** Sign-up was cut short. Not set when the profile merely failed to load. */
  profileMissing: boolean;
  loading: boolean;
  emailVerified: boolean;
  /** Re-reads the account and profile after changing either of them */
  refresh: () => Promise<void>;
  logOut: () => Promise<void>;
  /** They logged out just now, so a page that needs an account shouldn't ask them to log in */
  loggedOut: boolean;
};

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [firestoreUser, setFirestoreUser] = useState<User | null>(null);
  const [profileMissing, setProfileMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [emailVerified, setEmailVerified] = useState(false);
  const [loggedOut, setLoggedOut] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!isMounted) return;

      setLoading(true);
      setFirebaseUser(user);
      setEmailVerified(user?.emailVerified ?? false);
      // Whoever was here before, this isn't their profile
      setFirestoreUser(null);
      setProfileMissing(false);

      try {
        if (user) {
          setLoggedOut(false);
          const userProfile = await getUserProfile(user.uid);

          // Signing up saves the profile while this is reading it, and what
          // that stored is newer than what was read
          if (!isMounted || auth.currentUser?.uid !== user.uid) return;

          setFirestoreUser((current) => current ?? userProfile);
          setProfileMissing(!userProfile);
        }
      } catch (err) {
        console.error("Auth error:", err);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    });

    // Set up window focus listener to refresh email verification status
    const handleWindowFocus = async () => {
      const currentUser = auth.currentUser;
      if (currentUser && isMounted) {
        try {
          await currentUser.reload();
          setEmailVerified(currentUser.emailVerified);
          setFirebaseUser(currentUser);
        } catch (err) {
          console.error("Error refreshing user verification status:", err);
        }
      }
    };

    window.addEventListener("focus", handleWindowFocus);

    return () => {
      isMounted = false;
      unsubscribe();
      window.removeEventListener("focus", handleWindowFocus);
    };
  }, []);

  const refresh = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;

    const userProfile = await getUserProfile(user.uid);
    setFirebaseUser(user);
    setEmailVerified(user.emailVerified);
    setFirestoreUser(userProfile);
    setProfileMissing(!userProfile);
  }, []);

  const logOut = useCallback(async () => {
    setLoggedOut(true);
    try {
      await signOut(auth);
    } catch (error) {
      setLoggedOut(false);
      throw error;
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        firestoreUser,
        setFirestoreUser,
        // The read that found nothing can land after sign-up has saved one
        profileMissing: profileMissing && !firestoreUser,
        loading,
        emailVerified,
        refresh,
        logOut,
        loggedOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return ctx;
}
