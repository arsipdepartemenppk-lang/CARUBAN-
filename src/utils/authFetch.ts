import { auth } from '../firebase';

/**
 * Mengambil token ID Firebase terbaru dari pengguna yang sedang login.
 */
export async function getFirebaseIdToken(): Promise<string | null> {
  try {
    const user = auth.currentUser;
    if (!user) return null;
    return await user.getIdToken();
  } catch {
    return null;
  }
}

/**
 * Mengembalikan header otorisasi Bearer untuk permintaan API ke backend.
 */
export async function getAuthHeaders(
  extraHeaders?: Record<string, string>
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extraHeaders || {}) };
  const token = await getFirebaseIdToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Wrapper fetch terautentikasi yang otomatis menyisipkan Firebase ID Token
 * pada header Authorization tanpa menimpa boundary FormData.
 */
export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers || undefined);
  const hadExplicitAuth = headers.has('Authorization');

  if (!hadExplicitAuth) {
    const token = await getFirebaseIdToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const response = await fetch(input, {
    ...init,
    headers,
  });

  if (response.status === 401 && !hadExplicitAuth && auth.currentUser) {
    try {
      const freshToken = await auth.currentUser.getIdToken(true);
      if (freshToken) {
        const retryHeaders = new Headers(init.headers || undefined);
        retryHeaders.set('Authorization', `Bearer ${freshToken}`);
        return fetch(input, {
          ...init,
          headers: retryHeaders,
        });
      }
    } catch {
      // Return original 401 response if forced refresh fails
    }
  }

  return response;
}
