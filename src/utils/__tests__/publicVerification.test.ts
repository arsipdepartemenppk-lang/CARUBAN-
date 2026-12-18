import { describe, expect, it } from 'vitest';
import {
  buildPublicVerificationPayload,
  buildPublicVerificationSlug,
  parseFirestoreRestDocument,
  parseFirestoreRestValue,
} from '../publicVerification';
import { buildSuratReviewMailtoUrl } from '../adminNotificationService';

describe('publicVerification utilities', () => {
  it('normalizes official letter numbers into URL-safe Firestore IDs', () => {
    expect(buildPublicVerificationSlug('012/PC/A/7354/IV/2026')).toBe('012-PC-A-7354-IV-2026');
    expect(buildPublicVerificationSlug('  //005\\PAC\\SK\\2026  ')).toBe('005-PAC-SK-2026');
    expect(buildPublicVerificationSlug('')).toBe('');
    const overlong = 'A'.repeat(200);
    expect(buildPublicVerificationSlug(overlong).length).toBe(128);
  });

  it('parses Firestore REST API typed values and documents cleanly', () => {
    expect(parseFirestoreRestValue({ stringValue: 'Diterima' })).toBe('Diterima');
    expect(parseFirestoreRestValue({ integerValue: '42' })).toBe(42);
    expect(parseFirestoreRestValue({ doubleValue: 3.14 })).toBe(3.14);
    expect(parseFirestoreRestValue({ booleanValue: true })).toBe(true);
    expect(parseFirestoreRestValue({ nullValue: null })).toBeNull();

    const doc = parseFirestoreRestDocument({
      name: 'projects/demo/databases/db/documents/workspaces/ws_pc_ipnu_2026',
      fields: {
        banom: { stringValue: 'IPNU' },
        sk_version: { integerValue: '2' },
        sk_susunan_ringkas: {
          arrayValue: {
            values: [
              {
                mapValue: {
                  fields: {
                    unit_bidang: { stringValue: 'Pengurus Harian' },
                    jabatan: { stringValue: 'Ketua' },
                    nama: { stringValue: 'Ahmad Fauzi' },
                  },
                },
              },
            ],
          },
        },
        koordinat_gps: {
          mapValue: {
            fields: {
              alamat: { stringValue: 'Jl. Tuparev No. 10, Cirebon' },
            },
          },
        },
      },
    });

    expect(doc).toEqual({
      id: 'ws_pc_ipnu_2026',
      banom: 'IPNU',
      sk_version: 2,
      sk_susunan_ringkas: [
        {
          unit_bidang: 'Pengurus Harian',
          jabatan: 'Ketua',
          nama: 'Ahmad Fauzi',
        },
      ],
      koordinat_gps: {
        alamat: 'Jl. Tuparev No. 10, Cirebon',
      },
    });
  });

  it('builds sanitized non-PII verification payloads without private contact or file fields', () => {
    const payload = buildPublicVerificationPayload({
      source: 'suratMasuk',
      jenisSurat: 'Surat Masuk',
      nomorSurat: '024/PAC/B/2026',
      perihal: 'Permohonan Rekomendasi Pengesahan',
      tujuan: 'PAC IPNU Palimanan',
      tanggal: '2026-04-12',
      status: 'Diterima',
      penandatangan: 'Sekretariat Cabang',
      sourceDocId: 'doc_123',
      workspace_id: 'ws_pc_ipnu_2026',
      updatedBy: 'uid_admin_1',
    });

    expect(payload).not.toBeNull();
    expect(payload?.slug).toBe('024-PAC-B-2026');
    expect(payload?.workspace_id).toBe('ws_pc_ipnu_2026');
    expect((payload as any).emailPengirim).toBeUndefined();
    expect((payload as any).noHpPengirim).toBeUndefined();
    expect((payload as any).alasanCatatan).toBeUndefined();
    expect((payload as any).fileUrl).toBeUndefined();

    // Invalid workspace_id should be dropped safely rather than failing payload creation
    const invalidWsPayload = buildPublicVerificationPayload({
      source: 'suratKeluar',
      jenisSurat: 'Surat Keluar',
      nomorSurat: '001/PC/A/2026',
      perihal: 'Undangan Rapat',
      tujuan: 'Seluruh PAC',
      workspace_id: 'bad/workspace id!',
      updatedBy: 'uid_admin_1',
    });
    expect(invalidWsPayload?.workspace_id).toBeUndefined();
  });

  it('builds mailto fallback links cleanly and rejects malformed emails', () => {
    const mailto = buildSuratReviewMailtoUrl({
      toEmail: 'pengirim@example.org',
      subject: 'Surat Diterima: 001/PC/2026',
      status: 'Diterima',
      nomorSurat: '001/PC/2026',
      perihal: 'Permohonan SK',
      namaPengirim: 'PAC Sumber',
      alasan: 'Dokumen lengkap',
    });

    expect(mailto.startsWith('mailto:pengirim%40example.org?subject=')).toBe(true);
    expect(mailto).toContain('001%2FPC%2F2026');
    expect(
      buildSuratReviewMailtoUrl({
        toEmail: 'not-an-email',
        subject: 'Subjek',
        status: 'Revisi',
        nomorSurat: '1',
        perihal: 'Test',
        alasan: 'Perbaiki',
      })
    ).toBe('');
  });
});
