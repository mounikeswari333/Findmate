import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "firebase/auth";
import {
  auth,
  isFirebaseConfigured,
  missingFirebaseEnvKeys,
} from "../firebase";
import { AuthContext } from "./authContext";

/**
 * Maps Firebase Auth error codes to concise user-facing messages.
 *
 * @param {unknown} error
 * @returns {string}
 */
function formatAuthError(error) {
  const code = error?.code || "";
  switch (code) {
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/email-already-in-use":
      return "An account with this email already exists. Try signing in instead.";
    case "auth/weak-password":
      return "Password must be at least 6 characters long.";
    case "auth/invalid-credential":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "Invalid email or password.";
    case "auth/too-many-requests":
      return "Too many failed attempts. Please wait a moment and try again.";
    case "auth/network-request-failed":
      return "Network error while contacting Firebase Authentication.";
    case "auth/operation-not-allowed":
      return "Email/Password sign-in is not enabled in Firebase Console.";
    default:
      return error?.message || "Authentication failed. Please try again.";
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(isFirebaseConfigured);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      return undefined;
    }

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const ensureConfigured = useCallback(() => {
    if (!isFirebaseConfigured || !auth) {
      throw new Error(
        `Firebase client is not configured. Set ${missingFirebaseEnvKeys.join(", ")} in client/.env.`
      );
    }
  }, []);

  const register = useCallback(
    async (email, password) => {
      ensureConfigured();
      try {
        const credential = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password
        );
        return credential.user;
      } catch (error) {
        throw new Error(formatAuthError(error), { cause: error });
      }
    },
    [ensureConfigured]
  );

  const login = useCallback(
    async (email, password) => {
      ensureConfigured();
      try {
        const credential = await signInWithEmailAndPassword(
          auth,
          email.trim(),
          password
        );
        return credential.user;
      } catch (error) {
        throw new Error(formatAuthError(error), { cause: error });
      }
    },
    [ensureConfigured]
  );

  const logout = useCallback(async () => {
    ensureConfigured();
    await signOut(auth);
  }, [ensureConfigured]);

  const getIdToken = useCallback(
    async (forceRefresh = false) => {
      ensureConfigured();
      if (!auth.currentUser) {
        throw new Error("No authenticated user found.");
      }
      return auth.currentUser.getIdToken(forceRefresh);
    },
    [ensureConfigured]
  );

  const value = useMemo(
    () => ({
      user,
      loading,
      isConfigured: isFirebaseConfigured,
      missingEnvKeys: missingFirebaseEnvKeys,
      register,
      login,
      logout,
      getIdToken,
    }),
    [user, loading, register, login, logout, getIdToken]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
