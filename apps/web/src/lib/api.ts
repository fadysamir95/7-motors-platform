const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

/** Where the guest cart secret (issued by POST /cart/session) is kept in this browser. */
export const SESSION_KEY = 'sessionId';

/** Only cart and checkout calls carry the guest secret, in a header so it never appears in a URL or a server log. */
const usesSession = (path: string) => path === '/cart' || path.startsWith('/cart/') || path.startsWith('/cart?') || path === '/orders/checkout';

/** A failed API call. `message` is the response text (as before); `status` and `body` let a screen react to the exact reason. */
export class ApiError extends Error {
  status: number;
  constructor(status: number, text: string) {
    super(text);
    this.status = status;
  }
  /** The JSON body of the error, or null when the response was not JSON. */
  get body(): Record<string, unknown> | null {
    try {
      const parsed = JSON.parse(this.message);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as any),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (typeof window !== 'undefined' && usesSession(path)) {
    try {
      const sessionId = localStorage.getItem(SESSION_KEY);
      if (sessionId) headers['x-session-id'] = sessionId;
    } catch {
      // Storage can be blocked; the call goes out without a guest cart.
    }
  }
  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  if (!res.ok) {
    const text = await res.text();
    throw new ApiError(res.status, text || res.statusText);
  }
  return res.json();
}

export const apiGet = <T = any>(path: string) => api<T>(path);
export const apiPost = <T = any>(path: string, body?: any) =>
  api<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
export const apiPatch = <T = any>(path: string, body?: any) =>
  api<T>(path, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined });
export const apiPut = <T = any>(path: string, body?: any) =>
  api<T>(path, { method: 'PUT', body: body ? JSON.stringify(body) : undefined });
export const apiDelete = <T = any>(path: string) => api<T>(path, { method: 'DELETE' });

/** Photos uploaded by staff are stored by the API and referenced by a path (/uploads/...); other values are used as they are. */
export const assetUrl = (url: string) => (url.startsWith('/') ? `${API_URL}${url}` : url);

/** Posts multipart form data (fields and files together). The browser sets the multipart boundary itself. */
export async function apiPostForm<T = unknown>(path: string, body: FormData): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', body, headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return res.json();
}

/** Sends one file as multipart form data (field "file"). The browser sets the multipart boundary itself. */
export async function apiUpload<T = unknown>(path: string, file: File): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const body = new FormData();
  body.append('file', file);
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', body, headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return res.json();
}
