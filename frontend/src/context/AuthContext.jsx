import { useCallback, useEffect, useRef, useState } from "react";
import { clearSession, onSessionExpired, refreshSession, sessionRequest, setAccessToken } from "../services/api";
import { removeLegacyValue } from "../utils/storage";
import { AuthContext } from "./authContextValue";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    const current = generation.current;
    try {
      const data = await refreshSession();
      if (current !== generation.current) return null;
      if (!data) {
        setUser(null);
        setSessionError("");
        return null;
      }
      setUser(data.user);
      setSessionError("");
      return data.user;
    } catch (error) {
      if (current !== generation.current) return null;
      setUser(null);
      if (error.code !== "ERR_CANCELED" && error.response?.status !== 401) {
        setSessionError("We could not restore your session. Please try signing in again.");
      }
      return null;
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Retire bearer tokens persisted by previous releases.
    removeLegacyValue("apex_token");
    const unsubscribe = onSessionExpired(() => setUser(null));
    queueMicrotask(() => void refresh());
    return unsubscribe;
  }, [refresh]);

  async function authenticate(path, payload) {
    const current = ++generation.current;
    clearSession();
    try {
      const { data } = await sessionRequest(path, payload);
      if (!data.token || !data.user) throw new Error("Invalid sign-in response.");
      if (current !== generation.current) return data;
      setAccessToken(data.token);
      setUser(data.user);
      setSessionError("");
      return data;
    } finally {
      if (current === generation.current) setLoading(false);
    }
  }

  const login = (identifier, password, remember_me = false) =>
    authenticate("/auth/login", { identifier, password, remember_me });
  const register = async (payload) => {
    const { data } = await sessionRequest("/auth/register", payload);
    return data;
  };

  async function logout() {
    // Only report success after the server has revoked the cookie.
    await sessionRequest("/auth/logout");
    generation.current += 1;
    clearSession();
    setUser(null);
    setLoading(false);
  }

  return (
    <AuthContext.Provider value={{ user, loading, sessionError, login, register, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}
