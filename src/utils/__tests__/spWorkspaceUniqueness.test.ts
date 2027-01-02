import { describe, expect, it } from 'vitest';
import {
  buildInstitutionLockDocId,
  buildSpLockDocId,
  extractWorkspaceSpKeys,
  findActiveWorkspaceForInstitution,
  findDuplicateActiveWorkspaceGroups,
  findDuplicateWorkspaceForSp,
  isWorkspacePeriodStillActive,
  normalizeSpNumberKey,
  normalizeWorkspaceInstitutionKey,
} from '../spWorkspaceUniqueness';
import type { Workspace } from '../../types/workspace';

const makeWorkspace = (overrides: Partial<Workspace> = {}): Workspace => ({
  id: 'ws_demo_1',
  banom: 'IPNU',
  tingkatan: 'PAC',
  nama_lembaga: 'PAC IPNU Palimanan',
  zona_koorzon: 'Zona 1',
  nomor_sk: '018/PC/SP/7354/XX/2025',
  tgl_mulai_sk: '2025-01-01',
  tgl_berakhir_sk: '2027-01-01',
  koordinat_gps: { lat: -6.7, lng: 108.4 },
  status_sk: 'active',
  ...overrides,
});

describe('spWorkspaceUniqueness', () => {
  it('menormalkan nomor SP lintas spasi dan huruf besar/kecil menjadi kunci konsisten', () => {
    expect(normalizeSpNumberKey('018/PC/SP/7354/XX/2025')).toBe('018-pc-sp-7354-xx-2025');
    expect(normalizeSpNumberKey(' 018 / pc / sp / 7354 / xx / 2025 ')).toBe('018-pc-sp-7354-xx-2025');
    expect(buildSpLockDocId('018/PC/SP/7354/XX/2025')).toBe(
      buildSpLockDocId('018 / pc / sp / 7354 / xx / 2025')
    );
  });

  it('menolak nomor SP kosong atau placeholder "-"', () => {
    expect(normalizeSpNumberKey('')).toBe('');
    expect(normalizeSpNumberKey('-')).toBe('');
    expect(normalizeSpNumberKey('---')).toBe('');
    expect(normalizeSpNumberKey('belum ada')).toBe('');
    expect(buildSpLockDocId('-')).toBe('');
  });

  it('menghasilkan ID lock Firestore yang valid dan <= 128 karakter untuk SP sangat panjang', () => {
    const longSp = `${'A'.repeat(200)}/PC/SP/7354/XX/2025`;
    const lockId = buildSpLockDocId(longSp);
    expect(lockId.length).toBeLessThanOrEqual(128);
    expect(/^[a-z0-9_-]+$/.test(lockId)).toBe(true);
  });

  it('mendeteksi duplikasi SP pada ruang kerja aktif, pending, expired, atau riwayat reshuffle', () => {
    const activeWs = makeWorkspace({ id: 'ws_1', nomor_sk: '018/PC/SP/7354/XX/2025', status_sk: 'active' });
    const reshuffledWs = makeWorkspace({
      id: 'ws_2',
      nomor_sk: '025/PC/SP/7354/XX/2025',
      sk_history: [
        {
          sk_version: 1,
          nomor_sk: '019/PC/SP/7354/XX/2025',
          tgl_mulai_sk: '2025-01-01',
          tgl_berakhir_sk: '2027-01-01',
          updated_at: '2025-02-01T00:00:00Z',
        },
      ],
    });
    const rejectedWs = makeWorkspace({
      id: 'ws_3',
      nomor_sk: '030/PC/SP/7354/XX/2025',
      status_sk: 'rejected',
    });

    expect(
      findDuplicateWorkspaceForSp({
        nomorSk: '018 / pc / sp / 7354 / xx / 2025',
        workspaces: [activeWs, reshuffledWs, rejectedWs],
      })?.id
    ).toBe('ws_1');

    expect(
      findDuplicateWorkspaceForSp({
        nomorSk: '019/PC/SP/7354/XX/2025',
        workspaces: [activeWs, reshuffledWs, rejectedWs],
      })?.id
    ).toBe('ws_2');

    // Pengajuan yang sudah ditolak tidak menghalangi pengajuan ulang SP valid
    expect(
      findDuplicateWorkspaceForSp({
        nomorSk: '030/PC/SP/7354/XX/2025',
        workspaces: [activeWs, reshuffledWs, rejectedWs],
      })
    ).toBeNull();

    // Reshuffle pada ruang kerja sendiri tidak dianggap bentrok dengan dirinya sendiri
    expect(
      findDuplicateWorkspaceForSp({
        nomorSk: '018/PC/SP/7354/XX/2025',
        workspaces: [activeWs],
        excludeWorkspaceId: 'ws_1',
      })
    ).toBeNull();
  });

  it('mengekstrak seluruh kunci lock SP termasuk sp_key dan riwayat SP untuk pembersihan', () => {
    const ws = makeWorkspace({
      sp_key: 'sp_018_pc_sp_7354_xx_2025',
      nomor_sk: '025/PC/SP/7354/XX/2025',
      sk_history: [
        {
          sk_version: 1,
          nomor_sk: '018/PC/SP/7354/XX/2025',
          tgl_mulai_sk: '2025-01-01',
          tgl_berakhir_sk: '2027-01-01',
          updated_at: '2025-02-01T00:00:00Z',
        },
      ],
    });
    const keys = extractWorkspaceSpKeys(ws);
    expect(keys).toContain('sp_018_pc_sp_7354_xx_2025');
    expect(keys).toContain('sp_025_pc_sp_7354_xx_2025');
  });

  it('menormalkan identitas lembaga dan membedakan IPNU vs IPPNU', () => {
    const pc1 = normalizeWorkspaceInstitutionKey({
      banom: 'IPNU',
      tingkatan: 'PC',
      nama_lembaga: 'PC IPNU Kabupaten Cirebon',
    });
    const pc2 = normalizeWorkspaceInstitutionKey({
      banom: 'IPNU',
      tingkatan: 'PC',
      nama_lembaga: 'Pimpinan Cabang IPNU Kab. Cirebon',
    });
    expect(pc1).toBe(pc2);
    expect(pc1).toBe('IPNU::PC::cirebon');

    const pkIpnu = normalizeWorkspaceInstitutionKey({
      banom: 'IPNU',
      tingkatan: 'PK',
      nama_lembaga: 'PK IPNU MAN 3 Cirebon',
    });
    const pkIppnu = normalizeWorkspaceInstitutionKey({
      banom: 'IPPNU',
      tingkatan: 'PK',
      nama_lembaga: 'PK IPPNU MAN 3 Cirebon',
    });
    expect(pkIpnu).not.toBe(pkIppnu);

    const longInstId = buildInstitutionLockDocId({
      banom: 'IPPNU',
      tingkatan: 'PK',
      nama_lembaga: `PK IPPNU Pondok Pesantren ${'SangatPanjang'.repeat(15)}`,
    });
    expect(longInstId.startsWith('inst_')).toBe(true);
    expect(longInstId.length).toBeLessThanOrEqual(128);
    expect(/^[a-z0-9_-]+$/.test(longInstId)).toBe(true);
  });

  it('mengevaluasi masa aktif ruang kerja secara akurat (active, pending, rejected, expired)', () => {
    const ref = '2026-06-01';
    expect(
      isWorkspacePeriodStillActive(
        makeWorkspace({ status_sk: 'active', tgl_mulai_sk: '2025-01-01', tgl_berakhir_sk: '2027-01-01' }),
        ref
      )
    ).toBe(true);
    expect(
      isWorkspacePeriodStillActive(
        makeWorkspace({ status_sk: 'active', tgl_mulai_sk: '2023-01-01', tgl_berakhir_sk: '2025-01-01' }),
        ref
      )
    ).toBe(false);
    expect(isWorkspacePeriodStillActive(makeWorkspace({ status_sk: 'pending' }), ref)).toBe(true);
    expect(isWorkspacePeriodStillActive(makeWorkspace({ status_sk: 'rejected' }), ref)).toBe(false);
    expect(isWorkspacePeriodStillActive(makeWorkspace({ status_sk: 'expired' }), ref)).toBe(false);
  });

  it('memblokir lembaga yang masih punya ruang kerja aktif dan mengizinkan setelah masa bakti habis', () => {
    const ref = '2026-06-01';
    const activePc = makeWorkspace({
      id: 'ws_pc_active',
      banom: 'IPNU',
      tingkatan: 'PC',
      nama_lembaga: 'PC IPNU Kabupaten Cirebon',
      nomor_sk: '001/PP/SP/2025',
      tgl_mulai_sk: '2025-01-01',
      tgl_berakhir_sk: '2027-01-01',
      status_sk: 'active',
    });
    const expiredPac = makeWorkspace({
      id: 'ws_pac_old',
      banom: 'IPNU',
      tingkatan: 'PAC',
      nama_lembaga: 'PAC IPNU Palimanan',
      nomor_sk: '002/PC/SP/2023',
      tgl_mulai_sk: '2023-01-01',
      tgl_berakhir_sk: '2025-01-01',
      status_sk: 'active',
    });
    const activePk = makeWorkspace({
      id: 'ws_pk_active',
      banom: 'IPPNU',
      tingkatan: 'PK',
      master_pk_id: 'pk_man3',
      nama_lembaga: 'PK IPPNU MAN 3 Cirebon',
      nomor_sk: '014/PC/SP/2026',
      tgl_mulai_sk: '2026-01-01',
      tgl_berakhir_sk: '2027-01-01',
      status_sk: 'active',
    });

    expect(
      findActiveWorkspaceForInstitution({
        banom: 'IPNU',
        tingkatan: 'PC',
        nama_lembaga: 'Pimpinan Cabang IPNU Kab. Cirebon',
        workspaces: [activePc, expiredPac, activePk],
        referenceDateIso: ref,
      })?.id
    ).toBe('ws_pc_active');

    // Periode lama sudah habis -> boleh membuat ruang kerja periode baru
    expect(
      findActiveWorkspaceForInstitution({
        banom: 'IPNU',
        tingkatan: 'PAC',
        nama_lembaga: 'PAC IPNU Palimanan',
        workspaces: [activePc, expiredPac, activePk],
        referenceDateIso: ref,
      })
    ).toBeNull();

    // PK dengan master_pk_id sama terdeteksi walau nama sedikit berbeda
    expect(
      findActiveWorkspaceForInstitution({
        banom: 'IPPNU',
        tingkatan: 'PK',
        nama_lembaga: 'PK MAN 3 Cirebon Astanajapura',
        master_pk_id: 'pk_man3',
        workspaces: [activePc, expiredPac, activePk],
        referenceDateIso: ref,
      })?.id
    ).toBe('ws_pk_active');
  });

  it('mengelompokkan ruang kerja duplikat aktif dan memprioritaskan yang paling lengkap sebagai utama', () => {
    const ref = '2026-06-01';
    const wsBare = makeWorkspace({
      id: 'ws_dup_bare',
      banom: 'IPPNU',
      tingkatan: 'PK',
      master_pk_id: 'pk_man3',
      nama_lembaga: 'PK MAN 3 Cirebon Astanajapura',
      nomor_sk: '014-B/PC/SP/2026',
      tgl_mulai_sk: '2026-01-01',
      tgl_berakhir_sk: '2027-01-01',
      status_sk: 'active',
      sk_susunan_ringkas: [],
    });
    const wsComplete = makeWorkspace({
      id: 'ws_dup_complete',
      banom: 'IPPNU',
      tingkatan: 'PK',
      master_pk_id: 'pk_man3',
      nama_lembaga: 'PK IPPNU MAN 3 Cirebon',
      nomor_sk: '014/PC/SP/2026',
      tgl_mulai_sk: '2026-01-01',
      tgl_berakhir_sk: '2027-01-01',
      status_sk: 'active',
      sk_file_url: 'https://example.com/sp.pdf',
      sk_susunan_ringkas: [{ unit_bidang: 'KSB', jabatan: 'Ketua', nama: 'Nur Hikmah' }],
    });
    const wsOther = makeWorkspace({
      id: 'ws_unique',
      banom: 'IPNU',
      tingkatan: 'PAC',
      nama_lembaga: 'PAC IPNU Sumber',
      tgl_mulai_sk: '2025-01-01',
      tgl_berakhir_sk: '2027-01-01',
      status_sk: 'active',
    });

    const groups = findDuplicateActiveWorkspaceGroups([wsBare, wsComplete, wsOther], ref);
    expect(groups).toHaveLength(1);
    expect(groups[0].map((w) => w.id)).toEqual(['ws_dup_complete', 'ws_dup_bare']);
  });

  it('mengelompokkan variasi ejaan minor (Sabila vs Sabilah) dan nomor SP sama tanpa menggabungkan MAN 1 vs MAN 10', () => {
    const ref = '2026-12-01';
    const wsSabila = makeWorkspace({
      id: 'ws_sabila',
      banom: 'IPNU',
      tingkatan: 'PK',
      nama_lembaga: 'PK IPNU SMAIT AKMALA SABILA',
      nomor_sk: '049/PC/SP/XXII/7354/X/2026',
      tgl_mulai_sk: '2026-11-06',
      tgl_berakhir_sk: '2027-11-05',
      status_sk: 'active',
    });
    const wsSabilah = makeWorkspace({
      id: 'ws_sabilah',
      banom: 'IPNU',
      tingkatan: 'PK',
      nama_lembaga: 'PK IPNU SMAIT AKMALA SABILAH',
      nomor_sk: '049-B/PC/SP/XXII/7354/X/2026',
      tgl_mulai_sk: '2027-11-05',
      tgl_berakhir_sk: '2028-11-05',
      status_sk: 'active',
    });
    const wsMan1 = makeWorkspace({
      id: 'ws_man1',
      banom: 'IPNU',
      tingkatan: 'PK',
      nama_lembaga: 'PK IPNU MAN 1 CIREBON',
      nomor_sk: '010/PC/SP/2026',
      tgl_mulai_sk: '2026-01-01',
      tgl_berakhir_sk: '2027-01-01',
      status_sk: 'active',
    });
    const wsMan10 = makeWorkspace({
      id: 'ws_man10',
      banom: 'IPNU',
      tingkatan: 'PK',
      nama_lembaga: 'PK IPNU MAN 10 CIREBON',
      nomor_sk: '011/PC/SP/2026',
      tgl_mulai_sk: '2026-01-01',
      tgl_berakhir_sk: '2027-01-01',
      status_sk: 'active',
    });

    const groups = findDuplicateActiveWorkspaceGroups(
      [wsSabila, wsSabilah, wsMan1, wsMan10],
      ref
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].map((w) => w.id).sort()).toEqual(['ws_sabila', 'ws_sabilah']);
  });
});
