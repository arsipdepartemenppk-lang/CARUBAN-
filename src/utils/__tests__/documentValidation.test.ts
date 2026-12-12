import { describe, expect, it } from 'vitest';
import {
  detectBinaryTypeFromBytes,
  validateCertificateTextAndStage,
  validateSkTextContent,
} from '../documentValidation';

describe('documentValidation binary & content guards', () => {
  it('detects magic bytes accurately for PDF, JPEG, PNG, WEBP, ZIP/Office, and HTML', () => {
    // %PDF-1.4 with UTF-8 BOM
    expect(
      detectBinaryTypeFromBytes(new Uint8Array([0xef, 0xbb, 0xbf, 0x25, 0x50, 0x44, 0x46, 0x2d]))
    ).toBe('pdf');

    // JPEG FF D8 FF E0
    expect(detectBinaryTypeFromBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBe('jpeg');

    // PNG 89 50 4E 47 0D 0A 1A 0A
    expect(
      detectBinaryTypeFromBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    ).toBe('png');

    // WEBP RIFF....WEBP
    expect(
      detectBinaryTypeFromBytes(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50])
      )
    ).toBe('webp');

    // ZIP/DOCX PK\x03\x04
    expect(detectBinaryTypeFromBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14]))).toBe(
      'zip_or_office'
    );

    // HTML masquerading as document
    const htmlBytes = new TextEncoder().encode('<!DOCTYPE html><html><body>Fake</body></html>');
    expect(detectBinaryTypeFromBytes(htmlBytes)).toBe('html_or_text');
  });

  it('accepts valid SK Kepengurusan PDF text and rejects certificates, invoices, or oversized docs', () => {
    const validSkText =
      'SURAT KEPUTUSAN Pimpinan Cabang IPNU Kabupaten Cirebon Nomor 012/PC/SK/2026 Menimbang Mengingat Memutuskan Menetapkan Susunan Pengurus Pimpinan Komisariat Masa Khidmat 2026-2027 Ketua Sekretaris';
    expect(validateSkTextContent(validSkText, 'SK_PK_MAN_1.pdf', 3).valid).toBe(true);

    // Certificate mistakenly uploaded as SK
    const certText =
      'SERTIFIKAT PENGKADERAN Diberikan kepada Ahmad Fauzi Telah mengikuti MAKESTA sebagai peserta aktif IPNU';
    expect(validateSkTextContent(certText, 'sertifikat_makesta.pdf', 1).valid).toBe(false);
    expect(validateSkTextContent(certText, 'dokumen.pdf', 1).valid).toBe(false);

    // Financial receipt mistakenly uploaded as SK
    const receiptText =
      'KUITANSI PEMBAYARAN INVOICE #991 Total Bayar Rp 500.000 atas pembelian perlengkapan kantor';
    expect(validateSkTextContent(receiptText, 'dokumen_resmi.pdf', 1).valid).toBe(false);

    // Too many pages (book/module)
    expect(validateSkTextContent(validSkText, 'SK_Resmi.pdf', 60).valid).toBe(false);
  });

  it('validates Kaderisasi certificates and enforces stage matching', () => {
    const makestaCertText =
      'SYAHADAH PENGKADERAN Diberikan kepada Siti Aisyah telah mengikuti dan lulus Masa Kesetiaan Anggota (MAKESTA) IPPNU';
    expect(
      validateCertificateTextAndStage(makestaCertText, 'sertifikat_makesta.pdf', 'makesta', 1).valid
    ).toBe(true);

    // Wrong stage: MAKESTA certificate uploaded in LAKMUD slot
    const stageMismatch = validateCertificateTextAndStage(
      makestaCertText,
      'sertifikat_makesta.pdf',
      'lakmud',
      1
    );
    expect(stageMismatch.valid).toBe(false);
    expect(stageMismatch.error).toContain('MAKESTA');

    // SK Kepengurusan mistakenly uploaded as certificate
    const skInsteadOfCert =
      'SURAT KEPUTUSAN Menimbang Mengingat Memutuskan Menetapkan Susunan Pengurus Pimpinan Anak Cabang IPNU';
    expect(
      validateCertificateTextAndStage(skInsteadOfCert, 'sk_pengurus.pdf', 'makesta', 2).valid
    ).toBe(false);

    // Blocked non-cert filename for image or scanned file
    expect(
      validateCertificateTextAndStage('', 'ktp_ahmad.jpg', 'makesta', 1).valid
    ).toBe(false);

    // Too many pages for a certificate
    expect(
      validateCertificateTextAndStage(makestaCertText, 'sertifikat_makesta.pdf', 'makesta', 8).valid
    ).toBe(false);
  });
});
