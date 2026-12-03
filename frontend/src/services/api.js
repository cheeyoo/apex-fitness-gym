import axios from "axios";

const options = {
  baseURL: import.meta.env?.VITE_API_URL || "/api",
  timeout: 12000,
  withCredentials: true,
};
export const api = axios.create(options);
const sessionApi = axios.create(options);
let accessToken = null;
let sessionVersion = 0;
let refreshRequest = null;
const sessionListeners = new Set();

export function sessionRequest(path, payload) {
  const send = () => sessionApi.post(path, payload);
  // Refresh cookies are shared across tabs. Serialize rotations and sign-in/out
  // so concurrent tabs do not accidentally trigger refresh-token reuse detection.
  return globalThis.navigator?.locks?.request
    ? navigator.locks.request("apex-auth-session", send)
    : send();
}

export function setAccessToken(token) {
  sessionVersion += 1;
  accessToken = token || null;
}

export function clearSession() {
  setAccessToken(null);
  sessionListeners.forEach((listener) => listener());
}

export function onSessionExpired(listener) {
  sessionListeners.add(listener);
  return () => sessionListeners.delete(listener);
}

export function refreshSession() {
  if (refreshRequest?.version === sessionVersion) return refreshRequest.promise;
  const version = sessionVersion;
  const promise = sessionRequest("/auth/refresh").then(({ data, status }) => {
    if (version !== sessionVersion) throw new axios.CanceledError("Session changed");
    if (status === 204) {
      clearSession();
      return null;
    }
    if (!data.token || !data.user) throw new Error("Invalid session response.");
    accessToken = data.token;
    return data;
  }).catch((error) => {
    if (version === sessionVersion && error.response?.status === 401) clearSession();
    throw error;
  }).finally(() => {
    if (refreshRequest?.promise === promise) refreshRequest = null;
  });
  refreshRequest = { version, promise };
  return promise;
}

api.interceptors.request.use((config) => {
  config._sessionVersion = sessionVersion;
  config._accessToken = accessToken;
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  else delete config.headers.Authorization;
  return config;
});

api.interceptors.response.use((response) => response, async (error) => {
  const config = error.config;
  if (error.response?.status === 401 && config?._retry &&
      config._sessionVersion === sessionVersion && config._accessToken === accessToken) {
    clearSession();
    throw error;
  }
  if (error.response?.status !== 401 || !config?._accessToken || config._retry ||
      config._sessionVersion !== sessionVersion ||
      /^\/auth\/(login|register|logout|refresh)$/.test(config.url)) throw error;
  config._retry = true;
  if (config._accessToken === accessToken) await refreshSession();
  if (config._sessionVersion !== sessionVersion || !accessToken) throw error;
  return api.request(config);
});

export const getProducts = (params = {}, signal) => api.get("/products", { params, signal });
export const getProduct = (id) => api.get(`/products/${encodeURIComponent(id)}`);
export const getPlans = () => api.get("/plans");
export const getCoaches = () => api.get("/coaches");
export const getEquipment = () => api.get("/equipment");
export const getLocations = () => api.get("/locations");
export const sendMessage = (payload) => api.post("/contact", payload);
export default api;
