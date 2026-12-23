import { describe, expect, it } from 'vitest';
import {
  attachSpHintsAndDeduplicate,
  DEFAULT_PK_DRIVE_FOLDER_ID,
  extractCleanDriveFolderId,
  parseDriveFolderEntriesHtml,
  parseSkTextToRecord,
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
});
