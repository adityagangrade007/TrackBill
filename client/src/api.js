export const BASE = import.meta.env.VITE_API || '/api';

export const getToken = () => localStorage.getItem('tb_token');
export const setToken = (t) => (t ? localStorage.setItem('tb_token', t) : localStorage.removeItem('tb_token'));

async function req(method, path, body, withMeta) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && getToken()) { setToken(null); window.location.href = '/login'; }
  if (res.status === 403 && /suspended/i.test(data.error || '') && getToken()) {
    setToken(null); sessionStorage.setItem('tb_notice', data.error); window.location.href = '/login'
  }
  if (res.status === 402 && data.upgrade) window.dispatchEvent(new CustomEvent('tb:upgrade', { detail: data })) // the app shows an upgrade pop-up
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  if (withMeta) return { data, total: Number(res.headers.get('X-Total-Count') || 0), sum: Number(res.headers.get('X-Total-Sum') || 0) };
  return data;
}

export const api = {
  get: (p) => req('GET', p),
  getPaged: (p) => req('GET', p, undefined, true),
  post: (p, b) => req('POST', p, b || {}),
  put: (p, b) => req('PUT', p, b),
  patch: (p, b) => req('PATCH', p, b),
  del: (p) => req('DELETE', p),
};
