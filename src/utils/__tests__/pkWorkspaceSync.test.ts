import { describe, expect, it } from 'vitest';
import {
  buildMasterPkPatchFromWorkspace,
  buildNewMasterPkPayloadFromWorkspace,
  buildWorkspacePatchFromMasterPk,
  evaluatePkCompleteness,
  inferKecamatanAndKoorzonFromWorkspace,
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
  namaPk: 'PK IPNU MAN 1 Kabupaten Cirebon',
  namaPK: 'PK IPNU MAN 1 Kabupaten Cirebon',
  jenisLembaga: 'Madrasah',
  pacInduk: 'PAC IPNU Kec. Weru',
  periodeTerakhir: '2025-2026',
  nomorSpTerakhir: '-',
  tanggalMulaiTerakhir: '',
  tanggalBerakhirTerakhir: '',
  statusAktif: 'Aktif',
  statusArsipTerakhir: 'Arsip Susunan Pengurus',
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

  it('builds non-destructive bidirectional sync patches and supports leadership overwrite on reshuffle', () => {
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

    // Reshuffle changes Ketua -> overwriteLeadership updates Master PK
    const reshuffledMembers: WorkspaceMember[] = [
      { ...members[0], nama: 'Fajar Hidayat' },
      members[1],
      members[2],
    ];
    const reshufflePatch = buildMasterPkPatchFromWorkspace(
      { ...samplePk, status: 'Non Aktif' },
      sampleWorkspace,
      reshuffledMembers,
      { overwriteLeadership: true }
    );
    expect(reshufflePatch.namaKetua).toBe('Fajar Hidayat');
    expect(reshufflePatch.status).toBe('Aktif');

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

  it('automatically builds a complete new Master PK record from an unmatched PK Workspace SK', () => {
    const newPkWorkspace: Workspace = {
      id: 'ws_pk_smk_palimanan',
      banom: 'IPPNU',
      tingkatan: 'PK',
      nama_lembaga: 'PK IPPNU SMK Plus Palimanan',
      zona_koorzon: 'Zona 2',
      nomor_sk: '042/PC/SK/7455/IX/2026',
      tgl_mulai_sk: '2026-09-10',
      tgl_berakhir_sk: '2027-09-10',
      koordinat_gps: {
        lat: -6.7055,
        lng: 108.4312,
        alamat: 'Jl. Ki Ageng Tepak, Kec. Palimanan, Kab. Cirebon',
      },
      status_sk: 'active',
    };

    const wsMembers: WorkspaceMember[] = [
      {
        id: 'm_ketua',
        workspace_id: newPkWorkspace.id,
        nia: '10.20.05.001',
        nama: 'Nadia Putri',
        unit_bidang: 'Pengurus Harian',
        jabatan: 'Ketua',
        role_workspace: 'VALIDATOR_KETUA',
        tupoksi: '',
        is_koorzon: false,
        assigned_zona: '',
        covered_kecamatan: [],
        access_valid_from: '2026-09-10',
        access_valid_until: '2027-09-10',
      },
      {
        id: 'm_sek',
        workspace_id: newPkWorkspace.id,
        nia: '10.20.05.002',
        nama: 'Siti Aisyah',
        unit_bidang: 'Pengurus Harian',
        jabatan: 'Sekretaris',
        role_workspace: 'WAKIL_ADMIN',
        tupoksi: '',
        is_koorzon: false,
        assigned_zona: '',
        covered_kecamatan: [],
        access_valid_from: '2026-09-10',
        access_valid_until: '2027-09-10',
      },
      {
        id: 'm_pel',
        workspace_id: newPkWorkspace.id,
        nia: '',
        nama: 'Hj. Aminah, S.Pd',
        unit_bidang: 'Pelindung',
        jabatan: 'Kepala Sekolah',
        role_workspace: 'BPH_BIDANG',
        tupoksi: '',
        is_koorzon: false,
        assigned_zona: '',
        covered_kecamatan: [],
        access_valid_from: '2026-09-10',
        access_valid_until: '2027-09-10',
      },
    ];

    const geo = inferKecamatanAndKoorzonFromWorkspace({
      banom: newPkWorkspace.banom,
      nama_lembaga: newPkWorkspace.nama_lembaga,
      alamat: newPkWorkspace.koordinat_gps.alamat,
      zona_koorzon: newPkWorkspace.zona_koorzon,
    });
    expect(geo.kecamatan).toBe('Palimanan');
    expect(geo.zona).toBe('Zona 2');
    expect(geo.koorzon).toBe('Azza Emila');

    const payload = buildNewMasterPkPayloadFromWorkspace(newPkWorkspace, wsMembers, [samplePk]);
    expect(payload.namaPK).toBe('PK IPPNU SMK Plus Palimanan');
    expect(payload.organisasi).toBe('IPPNU');
    expect(payload.kecamatan).toBe('Palimanan');
    expect(payload.zona).toBe('Zona 2');
    expect(payload.koorzon).toBe('Azza Emila');
    expect(payload.status).toBe('Aktif');
    expect(payload.workspace_id).toBe('ws_pk_smk_palimanan');
    expect(payload.nomor_sk).toBe('042/PC/SK/7455/IX/2026');
    expect(payload.namaKetua).toBe('Nadia Putri');
    expect(payload.namaSekretaris).toBe('Siti Aisyah');
    expect(payload.namaPembina).toBe('Hj. Aminah, S.Pd');
    expect(payload.pkId).toMatch(/_ZONA2_001$/);
  });
});
