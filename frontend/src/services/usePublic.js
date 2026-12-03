import { useEffect, useState } from "react";
import api from "./api";
import { normalizePublicList } from "../data/publicData";

export function usePublic(endpoint) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState(null);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    api.get(endpoint, { signal: controller.signal })
      .then(({ data }) => {
        const records = normalizePublicList(data);
        if (active) setResult({ endpoint, version, data: records, error: "" });
      })
      .catch((error) => {
        if (active) setResult({
          endpoint, version, data: [],
          error: error.response?.data?.message || "This information is temporarily unavailable. Please try again.",
        });
      });
    return () => { active = false; controller.abort(); };
  }, [endpoint, version]);
  const current = result?.endpoint === endpoint && result?.version === version;
  return {
    data: current ? result.data : [],
    loading: !current,
    error: current ? result.error : "",
    reload: () => setVersion((value) => value + 1),
  };
}
