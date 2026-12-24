import { describe, expect, it } from 'vitest';
import type { D1DatabaseLike, D1PreparedStatementLike, RequireAuthFn } from '../../workerBiometric';
import { handleWorkerMediaRoute } from '../../workerMedia';

function createMediaFakeD1(): D1DatabaseLike {
  const media = new Map<string, { id: string; filename: string; mime_type: string; size_bytes: number; uploaded_by: string | null; created_at: string }>();
  const chunks = new Map<string, Array<{ media_id: string; chunk_index: number; data_b64: string }>>();

  return {
    prepare(sql: string): D1PreparedStatementLike {
      let args: unknown[] = [];
      const stmt: D1PreparedStatementLike = {
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        async run() {
          if (sql.includes('CREATE TABLE')) {
            return { success: true };
          }
          if (sql.includes('INSERT INTO worker_media_chunks')) {
            const [media_id, chunk_index, data_b64] = args as [string, number, string];
            const list = chunks.get(media_id) || [];
            list.push({ media_id, chunk_index, data_b64 });
            chunks.set(media_id, list);
            return { success: true };
          }
          if (sql.includes('INSERT INTO worker_media')) {
            const [id, filename, mime_type, size_bytes, uploaded_by, created_at] = args as [
              string,
              string,
              string,
              number,
              string | null,
              string,
            ];
            media.set(id, { id, filename, mime_type, size_bytes, uploaded_by, created_at });
            return { success: true };
          }
          if (sql.includes('DELETE FROM worker_media_chunks')) {
            const [media_id] = args as [string];
            chunks.delete(media_id);
            return { success: true };
          }
          return { success: true };
        },
        async first<T = Record<string, unknown>>() {
          if (sql.includes('FROM worker_media')) {
            const [id] = args as [string];
            return (media.get(id) as unknown as T) || null;
          }
          return null;
        },
        async all<T = Record<string, unknown>>() {
          if (sql.includes('FROM worker_media_chunks')) {
            const [media_id] = args as [string];
            const list = (chunks.get(media_id) || []).slice().sort((a, b) => a.chunk_index - b.chunk_index);
            return { results: list as unknown as T[] };
          }
          return { results: [] };
        },
      };
      return stmt;
    },
  };
}

const okAuth: RequireAuthFn = async () => ({
  user: { uid: 'user-sekretaris-1', email: 'sekretaris@example.org' },
});

const unauth: RequireAuthFn = async () => ({
  response: new Response(JSON.stringify({ error: 'Unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  }),
});

describe('workerMedia (/api/media/upload & /api/media/:id)', () => {
  it('requires authentication on POST /api/media/upload', async () => {
    const db = createMediaFakeD1();
    const form = new FormData();
    form.append('file', new File(['%PDF-1.4\ntest'], 'sp.pdf', { type: 'application/pdf' }));
    const req = new Request('https://example.org/api/media/upload', { method: 'POST', body: form });

    const res = await handleWorkerMediaRoute(req, new URL(req.url), { DB: db }, unauth);
    expect(res?.status).toBe(401);
  });

  it('rejects disallowed SVG/HTML uploads and unsupported extensions', async () => {
    const db = createMediaFakeD1();

    const svgForm = new FormData();
    svgForm.append('file', new File(['<svg><script>alert(1)</script></svg>'], 'evil.svg', { type: 'image/svg+xml' }));
    const svgReq = new Request('https://example.org/api/media/upload', { method: 'POST', body: svgForm });
    const svgRes = await handleWorkerMediaRoute(svgReq, new URL(svgReq.url), { DB: db }, okAuth);
    expect(svgRes?.status).toBe(400);

    const exeForm = new FormData();
    exeForm.append('file', new File(['MZ'], 'payload.exe', { type: 'application/octet-stream' }));
    const exeReq = new Request('https://example.org/api/media/upload', { method: 'POST', body: exeForm });
    const exeRes = await handleWorkerMediaRoute(exeReq, new URL(exeReq.url), { DB: db }, okAuth);
    expect(exeRes?.status).toBe(400);
  });

  it('uploads multi-chunk PDF SP files into D1 and serves inline/download responses with safe headers', async () => {
    const db = createMediaFakeD1();
    // Create a ~450KB PDF buffer (> 384KB single chunk) to verify multi-chunk reassembly
    const size = 450 * 1024;
    const raw = new Uint8Array(size);
    const header = new TextEncoder().encode('%PDF-1.4\n%SP Kepengurusan\n');
    raw.set(header, 0);
    for (let i = header.length; i < size; i++) {
      raw[i] = (i * 31) % 256;
    }

    const form = new FormData();
    form.append('file', new File([raw], 'SP_PC_IPNU_2025.pdf', { type: 'application/pdf' }));
    const uploadReq = new Request('https://example.org/api/media/upload', { method: 'POST', body: form });

    const uploadRes = await handleWorkerMediaRoute(uploadReq, new URL(uploadReq.url), { DB: db }, okAuth);
    expect(uploadRes?.status).toBe(200);
    const payload = (await uploadRes!.json()) as Record<string, any>;
    expect(payload.url).toMatch(/^\/api\/media\/[a-zA-Z0-9_-]+$/);
    expect(payload.mimeType).toBe('application/pdf');
    expect(payload.size).toBe(size);
    expect(payload.persistent).toBe(true);

    // Inline view for PDF preview modal
    const getReq = new Request(`https://example.org${payload.url}`, { method: 'GET' });
    const getRes = await handleWorkerMediaRoute(getReq, new URL(getReq.url), { DB: db }, unauth);
    expect(getRes?.status).toBe(200);
    expect(getRes?.headers.get('content-type')).toBe('application/pdf');
    expect(getRes?.headers.get('content-disposition')).toBe('inline; filename="SP_PC_IPNU_2025.pdf"');
    expect(getRes?.headers.get('x-content-type-options')).toBe('nosniff');
    expect(getRes?.headers.get('content-security-policy')).toBe("frame-ancestors 'self'");

    const fetchedBytes = new Uint8Array(await getRes!.arrayBuffer());
    expect(fetchedBytes.byteLength).toBe(size);
    expect(fetchedBytes[0]).toBe(raw[0]);
    expect(fetchedBytes[size - 1]).toBe(raw[size - 1]);

    // HEAD probe
    const headReq = new Request(`https://example.org${payload.url}`, { method: 'HEAD' });
    const headRes = await handleWorkerMediaRoute(headReq, new URL(headReq.url), { DB: db }, unauth);
    expect(headRes?.status).toBe(200);
    expect(headRes?.headers.get('content-length')).toBe(String(size));

    // Attachment download
    const dlReq = new Request(`https://example.org${payload.url}?download=1`, { method: 'GET' });
    const dlRes = await handleWorkerMediaRoute(dlReq, new URL(dlReq.url), { DB: db }, unauth);
    expect(dlRes?.status).toBe(200);
    expect(dlRes?.headers.get('content-disposition')).toBe('attachment; filename="SP_PC_IPNU_2025.pdf"');
    expect(dlRes?.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
  });

  it('returns 400 for malformed IDs and 404 for unknown media', async () => {
    const db = createMediaFakeD1();
    const badReq = new Request('https://example.org/api/media/..%2Fsecret', { method: 'GET' });
    const badRes = await handleWorkerMediaRoute(badReq, new URL(badReq.url), { DB: db }, unauth);
    expect(badRes?.status).toBe(400);

    const missReq = new Request('https://example.org/api/media/12345678-1234-4234-8234-123456789012', {
      method: 'GET',
    });
    const missRes = await handleWorkerMediaRoute(missReq, new URL(missReq.url), { DB: db }, unauth);
    expect(missRes?.status).toBe(404);
  });
});
