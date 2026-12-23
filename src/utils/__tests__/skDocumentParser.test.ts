import { describe, expect, it } from 'vitest';
import {
  attachSpHintsAndDeduplicate,
  DEFAULT_PK_DRIVE_FOLDER_ID,
  extractBufferForSpUpload,
  extractCleanDriveFolderId,
  parseDriveFolderEntriesHtml,
  parseSkTextToRecord,
  parseSpUploadContent,
  selectUniqueSkFiles,
} from '../skDocumentParser';

describe('skDocumentParser (shared Express & Cloudflare Worker Drive SK parser)', () => {
  it('extracts Drive folder IDs cleanly from messy URLs, query params, and fallback', () => {
    expect(extractCleanDriveFolderId('')).toBe(DEFAULT_PK_DRIVE_FOLDER_ID);
    expect(
      extractCleanDriveFolderId(
        '\u200BLink Drive: https://drive.google.com/drive/u/0/folders/1z2m705-gE8pzaXhWwV2VU_y4n-YoWLFx?usp=sharing'
      )
    ).toBe('1z2m705-gE8pzaXhWwV2VU_y4n-YoWLFx');
    expect(
      extractCleanDriveFolderId('https://drive.google.com/embeddedfolderview?id=1abcDEF_12345678')
    ).toBe('1abcDEF_12345678');
    expect(extractCleanDriveFolderId('1abcDEF_12345678')).toBe('1abcDEF_12345678');
  });

  it('parses Drive embeddedfolderview HTML and rejects private folders cleanly', () => {
    const html = `
      <html>
        <head><title>SK Komisariat</title></head>
        <body>
          <div class="flip-entry" id="entry-1subFolderId001">
            <a href="https://drive.google.com/drive/folders/1subFolderId001">
              <div class="flip-entry-list-icon"><img src="https://ssl.gstatic.com/docs/doclist/images/icon_11_collection_list.png" /></div>
              <div class="flip-entry-title">Sub Folder</div>
            </a>
          </div>
          <div class="flip-entry" id="entry-1docFileId00002">
            <a href="https://drive.google.com/file/d/1docFileId00002/view">
              <div class="flip-entry-list-icon"><img src="https://drive-thirdparty.googleusercontent.com/16/type/application/vnd.openxmlformats-officedocument.wordprocessingml.document" /></div>
              <div class="flip-entry-title">SK PK MA Al-Azhar.docx</div>
            </a>
          </div>
          <div class="flip-entry" id="entry-1tempLockFile03">
            <a href="https://drive.google.com/file/d/1tempLockFile03/view">
              <div class="flip-entry-list-icon"><img src="https://example.com/icon.png" /></div>
              <div class="flip-entry-title">~$SK PK MA Al-Azhar.docx</div>
            </a>
          </div>
        </body>
      </html>
    `;
    const parsed = parseDriveFolderEntriesHtml(html);
    expect(parsed.folderName).toBe('SK Komisariat');
    expect(parsed.entries).toHaveLength(3);
    expect(parsed.entries[0].isFolder).toBe(true);

    const unique = selectUniqueSkFiles(parsed.entries);
    expect(unique).toHaveLength(1);
    expect(unique[0].id).toBe('1docFileId00002');

    expect(() =>
      parseDriveFolderEntriesHtml('<html><body><title>Sign in</title>ServiceLogin</body></html>')
    ).toThrow(/Siapa saja yang memiliki link/i);
  });

  it('parses Susunan Pengurus document and attaches companion SP hint cleanly', () => {
    const plainText = `
SUSUNAN KEPENGURUSAN PIMPINAN KOMISARIAT IPNU MA AL-AZHAR
MASA KHIDMAT 2024-2026
Kecamatan Weru Kabupaten Cirebon
BADAN PENGURUS HARIAN
Ketua : Ahmad Fauzi
Sekretaris : Bagus Pratama
Bendahara : Ilham Akbar
    `.trim();

    const record = parseSkTextToRecord(
      { plainText, lampiranRows: [], lampiranTailLines: plainText.split('\n') },
      {
        driveFileId: 'file-susunan-1',
        driveFileName: 'Susunan Pengurus MA Al-Azhar.docx',
        driveFileUrl: 'https://drive.google.com/file/d/file-susunan-1/view',
        folderName: 'SK Komisariat - Susunan Kepengurusan',
      }
    );

    expect(record).not.toBeNull();
    expect(record!.namaPK).toBe('PK IPNU MA Al-Azhar');
    expect(record!.kelengkapanArsip).toBe('Arsip Susunan Pengurus');

    const merged = attachSpHintsAndDeduplicate(
      [record!],
      [
        {
          namaPK: 'PK IPNU MA Al-Azhar',
          organisasi: 'IPNU',
          masaKhidmat: '2024-2026',
          nomor_sk: '012/PC/SP/2024',
          tgl_mulai_sk: '2024-02-01',
          tgl_berakhir_sk: '2026-02-01',
          fileSpUrl: 'https://drive.google.com/file/d/file-sp-1/view',
        },
      ]
    );

    expect(merged).toHaveLength(1);
    expect(merged[0].kelengkapanArsip).toBe('SK Lengkap');
    expect(merged[0].nomor_sk).toBe('012/PC/SP/2024');
    expect(merged[0].fileSpUrl).toBe('https://drive.google.com/file/d/file-sp-1/view');
  });

  it('supports SP-only Surat Pengesahan and scanned SP uploads without rejecting missing structure', async () => {
    const spOnlyText = `
SURAT PENGESAHAN
Nomor : 045/PC/SP/XXII/7354/V/2025
Pimpinan Cabang IPNU Kabupaten Cirebon mengesahkan
Pimpinan Komisariat IPNU SMK Plus Palimanan Kecamatan Palimanan
Masa Khidmat 2025-2026
berlaku mulai tanggal 10 Mei 2025 sampai dengan tanggal 10 Mei 2026
    `.trim();

    const spRes = parseSpUploadContent(
      { plainText: spOnlyText, lampiranRows: [], lampiranTailLines: [] },
      {
        driveFileId: '',
        driveFileName: 'SP_PK_IPNU_SMK_Plus_Palimanan.pdf',
        driveFileUrl: '/api/media/sp-123',
      }
    );

    expect(spRes.isScanOnly).toBe(false);
    expect(spRes.isSpOnly).toBe(true);
    expect(spRes.record).not.toBeNull();
    expect(spRes.record!.namaPK).toBe('PK IPNU SMK Plus Palimanan');
    expect(spRes.record!.nomor_sk).toBe('045/PC/SP/XXII/7354/V/2025');
    expect(spRes.record!.masaKhidmat).toBe('2025-2026');
    expect(spRes.record!.tgl_mulai_sk).toBe('2025-05-10');
    expect(spRes.record!.tgl_berakhir_sk).toBe('2026-05-10');
    expect(spRes.record!.fileSpUrl).toBe('/api/media/sp-123');
    expect(spRes.record!.kelengkapanArsip).toBe('SK Lengkap');

    const imgRes = await extractBufferForSpUpload(
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
      'scan_surat_pengesahan.jpg',
      { driveFileId: '', driveFileUrl: '/api/media/sp-scan' }
    );
    expect(imgRes.isScanOnly).toBe(true);
    expect(imgRes.isSpOnly).toBe(true);
    expect(imgRes.record).toBeNull();
  });
});
