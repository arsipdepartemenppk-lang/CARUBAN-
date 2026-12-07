import { describe, expect, it } from 'vitest';
import { resolveOfficialPaperSpec } from '../letterPaperRules';

describe('letterPaperRules Pedoman Administrasi PP IPNU & PP IPPNU Konbes 2024', () => {
  it('uses F4 (21.5 x 33 cm) for IPNU letters with konsideran and A4 (21 x 29.7 cm) for general IPNU letters', () => {
    const skIpnu = resolveOfficialPaperSpec({
      organisasi: 'IPNU',
      templateName: 'Surat Keputusan (SK) Pengesahan Kepengurusan',
      templateType: 'Keputusan',
      templateIndeks: '01',
      isKeputusanTemplate: true,
    });
    expect(skIpnu.code).toBe('F4_IPNU');
    expect(skIpnu.widthMm).toBe(215);
    expect(skIpnu.heightMm).toBe(330);
    expect(skIpnu.orientation).toBe('portrait');

    const mandatKonsideran = resolveOfficialPaperSpec({
      organisasi: 'IPNU',
      templateName: 'Surat Mandat Delegasi Resmi',
      templateType: 'Mandat',
      templateIndeks: '02',
      bodyText: 'Menimbang : a. bahwa...\nMengingat : 1. PD/PRT...\nMEMUTUSKAN',
    });
    expect(mandatKonsideran.code).toBe('F4_IPNU');

    const undanganIpnu = resolveOfficialPaperSpec({
      organisasi: 'IPNU',
      templateName: 'Undangan Rapat Pleno Cabang (PC)',
      templateType: 'Rapat',
      templateIndeks: '03',
      isKeputusanTemplate: false,
      bodyText: 'Nomor: 048/PC/A/XX/7354/XII/26\nPerihal: Undangan',
    });
    expect(undanganIpnu.code).toBe('A4');
    expect(undanganIpnu.widthMm).toBe(210);
    expect(undanganIpnu.heightMm).toBe(297);
    expect(undanganIpnu.orientation).toBe('portrait');
  });

  it('uses A4 for IPPNU Surat Pengesahan and F4 (22 x 33 cm) for all other IPPNU letters including SRP and Undangan', () => {
    const pengesahanIppnu = resolveOfficialPaperSpec({
      organisasi: 'IPPNU',
      templateName: 'Surat Keputusan (SK) Pengesahan Kepengurusan',
      templateType: 'Keputusan',
      templateIndeks: '01',
      isKeputusanTemplate: true,
    });
    expect(pengesahanIppnu.code).toBe('A4');
    expect(pengesahanIppnu.widthMm).toBe(210);
    expect(pengesahanIppnu.heightMm).toBe(297);

    const srpIppnu = resolveOfficialPaperSpec({
      organisasi: 'IPPNU',
      templateName: 'Surat Rekomendasi Pengesahan (SRP) Kepengurusan',
      templateType: 'Rekomendasi',
      templateIndeks: '06',
    });
    expect(srpIppnu.code).toBe('F4_IPPNU');
    expect(srpIppnu.widthMm).toBe(220);
    expect(srpIppnu.heightMm).toBe(330);

    const undanganIppnu = resolveOfficialPaperSpec({
      organisasi: 'IPPNU',
      templateName: 'Undangan Rapat Pleno Anak Cabang (PAC)',
      templateType: 'Rapat',
      templateIndeks: '03',
    });
    expect(undanganIppnu.code).toBe('F4_IPPNU');
    expect(undanganIppnu.widthMm).toBe(220);
    expect(undanganIppnu.heightMm).toBe(330);
  });

  it('uses A4 Landscape (297 x 210 mm) for Sertifikat / Piagam across IPNU, IPPNU, and BERSAMA', () => {
    for (const org of ['IPNU', 'IPPNU', 'BERSAMA'] as const) {
      const cert = resolveOfficialPaperSpec({
        organisasi: org,
        templateName: 'Sertifikat / Piagam Penghargaan Kaderisasi',
        templateType: 'Sertifikat',
        templateCategory: 'Dokumen',
      });
      expect(cert.code).toBe('A4_LANDSCAPE');
      expect(cert.widthMm).toBe(297);
      expect(cert.heightMm).toBe(210);
      expect(cert.orientation).toBe('landscape');
    }
  });
});
