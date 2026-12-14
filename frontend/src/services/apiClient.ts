import axios, { type InternalAxiosRequestConfig } from 'axios';

const rawBaseUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;
export const API_BASE_URL =
  rawBaseUrl !== undefined
    ? rawBaseUrl
    : typeof window !== 'undefined' && ['localhost', '127.0.0.1'].includes(window.location.hostname)
    ? 'http://localhost:8000'
    : '';
const TOKEN_KEY = 'codecraft_access_token';
let lastWarmUpAt = 0;

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  __coldStartRetries?: number;
  __allowTestRetry?: boolean;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null, remember = true): void {
  if (token) {
    if (remember) {
      localStorage.setItem(TOKEN_KEY, token);
      sessionStorage.removeItem(TOKEN_KEY);
    } else {
      sessionStorage.setItem(TOKEN_KEY, token);
      localStorage.removeItem(TOKEN_KEY);
    }
  } else {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  }
}

function dispatchBackendWaking(waking: boolean, attempt = 0): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('codecraft:backend-waking', { detail: { waking, attempt } }));
  }
}

export function warmUpBackend(force = false): void {
  if (typeof window === 'undefined' || import.meta.env.MODE === 'test') return;
  const now = Date.now();
  if (!force && now - lastWarmUpAt < 30000) return;
  lastWarmUpAt = now;
  const healthUrl = `${API_BASE_URL}/api/health`;
  void fetch(healthUrl, { method: 'GET', mode: 'cors', cache: 'no-store' }).catch(() => {
    // Ignore silent wake-up ping failures while sleeping container boots
  });
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 150000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

function isRetryableColdStart(error: unknown, config?: RetryableRequestConfig): boolean {
  if (!axios.isAxiosError(error) || !config) return false;
  if (import.meta.env.MODE === 'test' && !config.__allowTestRetry) return false;
  const method = (config.method || 'get').toLowerCase();
  const url = config.url || '';
  const safePath =
    method === 'get' || url.includes('/api/auth/login') || url.includes('/api/auth/register');
  if (!safePath) return false;
  const status = error.response?.status;
  return !error.response || status === 502 || status === 503 || status === 504;
}

apiClient.interceptors.response.use(
  (response) => {
    dispatchBackendWaking(false);
    return response;
  },
  async (error) => {
    const config = (axios.isAxiosError(error) ? error.config : undefined) as RetryableRequestConfig | undefined;
    if (isRetryableColdStart(error, config) && config) {
      const retries = config.__coldStartRetries ?? 0;
      if (retries < 2) {
        config.__coldStartRetries = retries + 1;
        dispatchBackendWaking(true, config.__coldStartRetries);
        const delayMs = import.meta.env.MODE === 'test' ? 10 : 3000 * config.__coldStartRetries;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        return apiClient.request(config);
      }
      dispatchBackendWaking(false);
    }

    if (error.response?.status === 401) {
      const path = window.location.pathname;
      if (!['/login', '/signup', '/forgot-password'].includes(path)) {
        setStoredToken(null);
        window.dispatchEvent(new CustomEvent('codecraft:unauthorized'));
      }
    }
    return Promise.reject(error);
  }
);

export function extractErrorMessage(err: unknown, fallback = 'An unexpected error occurred.'): string {
  if (axios.isAxiosError(err)) {
    const detail = err.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
    if (!err.response || [502, 503, 504].includes(err.response.status)) {
      return 'Backend server is waking up from sleep or unreachable. Please wait 20–40 seconds and try again.';
    }
    if (err.message) return err.message;
  } else if (err instanceof Error) {
    return err.message;
  }
  return fallback;
}
