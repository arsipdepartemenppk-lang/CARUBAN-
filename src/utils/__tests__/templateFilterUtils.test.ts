import { describe, expect, it } from 'vitest';
import {
  filterLetterTemplates,
  isTemplateAuthorizedForRole,
  pickBestDefaultTemplate,
  type FilterableLetterTemplate,
} from '../templateFilterUtils';

const SAMPLE_TEMPLATES: FilterableLetterTemplate[] = [
  {
    id: 'sk-pengesahan',
    name: 'Surat Keputusan (SK) Pengesahan Kepengurusan',
    type: 'Keputusan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '01',
    requiresSKAuthority: true,
    tingkatWewenang: ['PC'],
  },
  {
    id: 'srp',
    name: 'Surat Rekomendasi Pengesahan (SRP)',
    type: 'Rekomendasi',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '06',
    tingkatWewenang: ['PAC', 'PR', 'PK'],
  },
  {
    id: 'rapat-pc',
    name: 'Undangan Rapat Pleno Cabang (PC)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PC'],
  },
  {
    id: 'rapat-pac',
    name: 'Undangan Rapat Pleno Anak Cabang (PAC)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PAC'],
  },
  {
    id: 'izin-pk',
    name: 'Surat Permohonan Izin Kegiatan & Dispensasi Siswa (PK Sekolah)',
    type: 'Permohonan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '04',
    tingkatWewenang: ['PK'],
  },
  {
    id: 'rapat-pr',
    name: 'Undangan Rapat Anggota Ranting (PR Desa)',
    type: 'Rapat',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Internal',
    indeks: '03',
    isRapat: true,
    tingkatWewenang: ['PR'],
  },
  {
    id: 'undangan-eksternal',
    name: 'Surat Undangan Tokoh / Instansi Eksternal',
    type: 'Undangan',
    organisasi: 'IPNU',
    isUniversalOrg: true,
    category: 'Eksternal',
    indeks: '03',
    tingkatWewenang: ['PC', 'PAC', 'PR', 'PK'],
  },
];

describe('templateFilterUtils strict tier and authority filtering', () => {
  it('blocks PC-only SK Pengesahan and higher-tier templates for PAC, PK, and PR even when switching categories', () => {
    const sk = SAMPLE_TEMPLATES[0];
    expect(isTemplateAuthorizedForRole(sk, 'PC', ['PC', 'PAC', 'PK', 'PR'])).toBe(true);
    expect(isTemplateAuthorizedForRole(sk, 'PAC', ['PAC', 'PK', 'PR'])).toBe(false);
    expect(isTemplateAuthorizedForRole(sk, 'PK', ['PK', 'PR'])).toBe(false);
    expect(isTemplateAuthorizedForRole(sk, 'PR', ['PR'])).toBe(false);

    // Clicking Internal (A) category or ALL tier must NOT bypass strict hierarchy
    const pacInternal = filterLetterTemplates({
      templates: SAMPLE_TEMPLATES,
      searchTerm: '',
      selectedOrgChoice: 'IPNU',
      categoryFilter: 'Internal',
      tierFilter: 'ALL',
      activeKodeTingkat: 'PAC',
      userLevel: 'PAC',
      allowedPresets: ['PAC', 'PK', 'PR'],
      strictHierarchyMode: true,
    });
    expect(pacInternal.map((t) => t.id)).toEqual(['srp', 'rapat-pac']);
  });

  it('shows PK-specific school templates to PK without mixing PR-only village templates', () => {
    const pkList = filterLetterTemplates({
      templates: SAMPLE_TEMPLATES,
      searchTerm: '',
      selectedOrgChoice: 'IPNU',
      categoryFilter: 'Semua',
      tierFilter: 'PK',
      activeKodeTingkat: 'PK',
      userLevel: 'PK',
      allowedPresets: ['PK', 'PR'],
      strictHierarchyMode: true,
    });
    expect(pkList.map((t) => t.id)).toEqual(['srp', 'izin-pk', 'undangan-eksternal']);
  });

  it('never picks an unauthorized PC SK template as the initial default for PAC/PK/PR', () => {
    const defaultForPac = pickBestDefaultTemplate(SAMPLE_TEMPLATES, {
      userLevel: 'PAC',
      allowedPresets: ['PAC', 'PK', 'PR'],
      activeKodeTingkat: 'PAC',
      selectedOrgChoice: 'IPNU',
    });
    expect(defaultForPac?.id).toBe('srp');

    const defaultForPr = pickBestDefaultTemplate(SAMPLE_TEMPLATES, {
      userLevel: 'PR',
      allowedPresets: ['PR'],
      activeKodeTingkat: 'PR',
      selectedOrgChoice: 'IPNU',
    });
    expect(defaultForPr?.id).toBe('srp');

    const defaultForPc = pickBestDefaultTemplate(SAMPLE_TEMPLATES, {
      userLevel: 'PC',
      allowedPresets: ['PC', 'PAC', 'PK', 'PR'],
      activeKodeTingkat: 'PC',
      selectedOrgChoice: 'IPNU',
    });
    expect(defaultForPc?.id).toBe('sk-pengesahan');
  });
});
