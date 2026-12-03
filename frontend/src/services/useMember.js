import { useCallback, useEffect, useState } from "react";
import api from "./api";
import { useAuth } from "../context/useAuth";

export function useMember(endpoint) {
  const { user } = useAuth();
  const userId = user?.id;
  const key = `${userId || "guest"}:${endpoint}`;
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const reload = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    api.get(endpoint, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setResult({ key, revision, data, error: "" });
    }).catch((error) => {
      if (!controller.signal.aborted) setResult({
        key, revision, data: null,
        error: error.response?.data?.message || "Unable to load your account data. Please try again.",
      });
    });
    return () => controller.abort();
  }, [endpoint, userId, key, revision]);

  const current = userId && result?.key === key && result.revision === revision;
  return {
    data: current ? result.data : null,
    error: current ? result.error : "",
    loading: Boolean(userId && !current),
    reload,
  };
}
