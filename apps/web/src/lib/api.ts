const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as any),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || res.statusText);
  }
  return res.json();
}

export const apiGet = <T = any>(path: string) => api<T>(path);
export const apiPost = <T = any>(path: string, body?: any) =>
  api<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
export const apiPatch = <T = any>(path: string, body?: any) =>
  api<T>(path, { method: 'PATCH', body: body ? JSON.stringify(body) : undefined });
export const apiDelete = <T = any>(path: string) => api<T>(path, { method: 'DELETE' });

/** Photos uploaded by staff are stored by the API and referenced by a path (/uploads/...); other values are used as they are. */
export const assetUrl = (url: string) => (url.startsWith('/') ? `${API_URL}${url}` : url);

/** Sends one file as multipart form data (field "file"). The browser sets the multipart boundary itself. */
export async function apiUpload<T = unknown>(path: string, file: File): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;
  const body = new FormData();
  body.append('file', file);
  const res = await fetch(`${API_URL}${path}`, { method: 'POST', body, headers: token ? { Authorization: `Bearer ${token}` } : undefined });
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return res.json();
}
