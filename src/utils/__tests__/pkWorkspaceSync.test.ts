import { describe, expect, it } from 'vitest';
import {
  buildMasterPkPatchFromWorkspace,
  buildWorkspacePatchFromMasterPk,
  evaluatePkCompleteness,
  matchPkToWorkspace,
  matchWorkspaceToPk,
  normalizePkEntityName,
} from '../pkWorkspaceSync';
import { DEFAULT_CIREBON_LAT, DEFAULT_CIREBON_LNG } from '../coordinateSync';
import type { MasterPK } from '../../services/pkService';
import type { Workspace, WorkspaceMember } from '../../types/workspace';

const samplePk: MasterPK = {
  id: 'pk_mansa_ipnu',
  pkId: 'PK-001',
  namaPK: 'PK IPNU MAN 1 Kabupaten Cirebon',
  organisasi: 'IPNU',
  kecamatan: 'Weru',
  zona: 'Zona Tengah',
  koorzon: 'Ahmad',
  status: 'Aktif',
  namaKetua: 'Ahmad Fauzi',
  noHp: '08123456789',
  emailKomisariat: '',
  tanggalBerdiri: '2020-01-01',
  jumlahAnggota: 45,
  statusVisitasi: 'Unvisited',
  priority: 'Medium',
  taskType: 'Regular Visit',
  alamat: 'Jl. Kantor Pos Weru',
  lat: DEFAULT_CIREBON_LAT,
  lng: DEFAULT_CIREBON_LNG,
};

const sampleWorkspace: Workspace = {
  id: 'ws_pk_mansa_ipnu',
  banom: 'IPNU',
  tingkatan: 'PK',
  nama_lembaga: 'Pimpinan Komisariat IPNU MAN 1 Kabupaten Cirebon',
  zona_koorzon: 'Zona Tengah',
  covered_kecamatan: ['Weru'],
  nomor_sk: '015/PC/SK/XXII/7354/V/2026',
  tgl_mulai_sk: '2026-05-01',
  tgl_berakhir_sk: '2027-05-01',
  koordinat_gps: { lat: -6.7123, lng: 108.5123, alamat: 'Jl. Raya Weru No. 12' },
  status_sk: 'active',
  sk_file_url: 'https://example.com/sk-pk.pdf',
};

describe('pkWorkspaceSync utilities', () => {
  it('normalizes PK institution names consistently across Master PK and Workspace formats', () => {
    expect(normalizePkEntityName('PK IPNU MAN 1 Kabupaten Cirebon')).toBe('man 1 kabupaten cirebon');
    expect(normalizePkEntityName('Pimpinan Komisariat IPNU MAN 1 Kabupaten Cirebon')).toBe(
      'man 1 kabupaten cirebon'
    );
    expect(normalizePkEntityName('Komisariat IPPNU SMK Negeri 1 Kedawung')).toBe(
      'smk negeri 1 kedawung'
    );
  });

  it('matches Master PK to PK Workspace bidirectionally via explicit link or normalized name + banom', () => {
    const ippnuWs: Workspace = {
      ...sampleWorkspace,
      id: 'ws_pk_mansa_ippnu',
      banom: 'IPPNU',
      nama_lembaga: 'PK IPPNU MAN 1 Kabupaten Cirebon',
    };

    expect(matchPkToWorkspace(samplePk, [ippnuWs, sampleWorkspace])?.id).toBe('ws_pk_mansa_ipnu');
    expect(matchWorkspaceToPk(sampleWorkspace, [samplePk])?.id).toBe('pk_mansa_ipnu');

    // Explicit master_pk_id link wins even if name differs
    const renamedWs: Workspace = {
      ...sampleWorkspace,
      nama_lembaga: 'PK IPNU MANSACIR',
      master_pk_id: 'pk_mansa_ipnu',
    };
    expect(matchPkToWorkspace(samplePk, [renamedWs])?.id).toBe('ws_pk_mansa_ipnu');
  });

  it('evaluates completeness score and surfaces specific missing Master PK and Workspace gaps', () => {
    const partialReport = evaluatePkCompleteness(samplePk, sampleWorkspace);
    expect(partialReport.missingMasterFields).toContain('Nama Sekretaris PK');
    expect(partialReport.missingMasterFields).toContain('Email Komisariat');
    expect(partialReport.missingMasterFields).toContain('Pembina / Kepala Sekolah');
    expect(partialReport.missingMasterFields).toContain('Koordinat GPS Presisi'); // default placeholder detected
    expect(partialReport.missingWorkspaceFields).toHaveLength(0);
    expect(partialReport.score).toBeLessThan(85);

    const completeReport = evaluatePkCompleteness(
      {
        ...samplePk,
        namaSekretaris: 'M. Rizky',
        emailKomisariat: 'pk.mansa@example.com',
        namaPembina: 'H. Drs. Ahmad',
        lat: -6.7123,
        lng: 108.5123,
      },
      sampleWorkspace
    );
    expect(completeReport.score).toBe(100);
    expect(completeReport.statusLabel).toBe('Lengkap');
    expect(completeReport.missingMasterFields).toHaveLength(0);
  });

  it('builds non-destructive bidirectional sync patches between Master PK and Workspace', () => {
    const members: WorkspaceMember[] = [
      {
        id: 'wm_1',
        workspace_id: sampleWorkspace.id,
        nia: '10.20.03.26.0001',
        nama: 'Ahmad Fauzi',
        unit_bidang: 'Pengurus Harian',
        jabatan: 'Ketua',
        role_workspace: 'VALIDATOR_KETUA',
        tupoksi: '',
        is_koorzon: false,
        assigned_zona: '',
        covered_kecamatan: [],
        access_valid_from: '2026-05-01',
        access_valid_until: '2027-05-01',
      },
      {
        id: 'wm_2',
        workspace_id: sampleWorkspace.id,
        nia: '10.20.03.26.0002',
        nama: 'M. Rizky Pratama',
        unit_bidang: 'Pengurus Harian',
        jabatan: 'Sekretaris',
        role_workspace: 'WAKIL_ADMIN',
        tupoksi: '',
        is_koorzon: false,
        assigned_zona: '',
        covered_kecamatan: [],
        access_valid_from: '2026-05-01',
        access_valid_until: '2027-05-01',
      },
      {
        id: 'wm_3',
        workspace_id: sampleWorkspace.id,
        nia: '',
        nama: 'Drs. H. Sulaiman, M.Pd',
        unit_bidang: 'Pelindung',
        jabatan: 'Kepala Sekolah MAN 1',
        role_workspace: 'BPH_BIDANG',
        tupoksi: '',
        is_koorzon: false,
        assigned_zona: '',
        covered_kecamatan: [],
        access_valid_from: '2026-05-01',
        access_valid_until: '2027-05-01',
      },
    ];

    const pkPatch = buildMasterPkPatchFromWorkspace(samplePk, sampleWorkspace, members);
    expect(pkPatch.workspace_id).toBe(sampleWorkspace.id);
    expect(pkPatch.nomor_sk).toBe('015/PC/SK/XXII/7354/V/2026');
    expect(pkPatch.status_sk).toBe('active');
    expect(pkPatch.namaSekretaris).toBe('M. Rizky Pratama');
    expect(pkPatch.namaPembina).toBe('Drs. H. Sulaiman, M.Pd');
    expect(pkPatch.lat).toBe(-6.7123); // overwrites default placeholder

    const wsWithPlaceholder: Workspace = {
      ...sampleWorkspace,
      zona_koorzon: '',
      koordinat_gps: { lat: DEFAULT_CIREBON_LAT, lng: DEFAULT_CIREBON_LNG, alamat: '' },
    };
    const accuratePk: MasterPK = {
      ...samplePk,
      lat: -6.72,
      lng: 108.52,
      alamat: 'Komplek MAN 1 Weru',
    };
    const wsPatch = buildWorkspacePatchFromMasterPk(wsWithPlaceholder, accuratePk);
    expect(wsPatch.master_pk_id).toBe('pk_mansa_ipnu');
    expect(wsPatch.zona_koorzon).toBe('Zona Tengah');
    expect(wsPatch.koordinat_gps).toEqual({
      lat: -6.72,
      lng: 108.52,
      alamat: 'Komplek MAN 1 Weru',
    });
  });
});
