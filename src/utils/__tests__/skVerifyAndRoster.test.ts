import { describe, expect, it } from 'vitest';
import {
  buildWorkspaceVerifyUrl,
  evaluateWorkspaceSkVerification,
  parseVerifyUrlTarget,
} from '../skVerifyUtils';
import {
  doesMemberMatchWorkspaceScope,
  extractKaderisasiBadges,
  getNonCadrePatronOriginLabel,
  isNonCadrePatronPosition,
  matchWorkspaceMemberIdentity,
} from '../workspaceRosterUtils';
import { isNIAUnique } from '../niaGenerator';
import { getSkCountdownInfo } from '../timestampUtils';
import { resolveEffectiveWorkspaceSkDates } from '../pedomanIpnuIppnu';
import { buildSkSusunanRingkas } from '../../services/workspaceService';
import type { Member } from '../../pages/DataAnggota';
import type { Workspace, WorkspaceMember } from '../../types/workspace';

const baseWorkspace: Workspace = {
  id: 'ws_pk_mansa_01',
  banom: 'IPNU',
  tingkatan: 'PK',
  nama_lembaga: 'PK IPNU MAN 1 Kabupaten Cirebon',
  zona_koorzon: 'Zona Tengah',
  covered_kecamatan: ['Weru', 'Plered'],
  nomor_sk: '012/PC/SK/XXII/7354/V/2025',
  tgl_mulai_sk: '2025-05-01',
  tgl_berakhir_sk: '2026-05-01',
  koordinat_gps: { lat: -6.7076, lng: 108.5048, alamat: 'Jl. Kantor Pos Weru' },
  status_sk: 'active',
  sk_version: 2,
  sk_history: [
    {
      sk_version: 1,
      nomor_sk: '003/PC/SK/XXII/7354/V/2024',
      tgl_mulai_sk: '2024-05-01',
      tgl_berakhir_sk: '2025-05-01',
      updated_at: '2025-05-01T00:00:00Z',
    },
  ],
};

describe('SK Kepengurusan QR verification utils', () => {
  it('builds and parses SK verify URLs cleanly', () => {
    const url = buildWorkspaceVerifyUrl(
      'https://caruban.example.com',
      'ws_pk_mansa_01',
      '012/PC/SK/XXII/7354/V/2025'
    );
    const parsed = parseVerifyUrlTarget(url);
    expect(parsed).toEqual({
      kind: 'sk_kepengurusan',
      workspaceId: 'ws_pk_mansa_01',
      nomorSk: '012/PC/SK/XXII/7354/V/2025',
      path: '/verify?workspace=ws_pk_mansa_01&sk=012%2FPC%2FSK%2FXXII%2F7354%2FV%2F2025',
    });

    const letterParsed = parseVerifyUrlTarget('https://caruban.example.com/verify/001-PC-A-2026');
    expect(letterParsed?.kind).toBe('surat');
    expect(letterParsed?.suratId).toBe('001-PC-A-2026');
  });

  it('evaluates active, expired, superseded, and mismatched SKs accurately', () => {
    const activeEval = evaluateWorkspaceSkVerification(
      baseWorkspace,
      '012/PC/SK/XXII/7354/V/2025',
      new Date('2025-10-01T00:00:00Z')
    );
    expect(activeEval.isAuthentic).toBe(true);
    expect(activeEval.statusCode).toBe('VALID_ACTIVE');
    expect(activeEval.tone).toBe('emerald');
    expect(activeEval.masaKhidmatPedoman).toContain('1 Tahun');

    const expiredEval = evaluateWorkspaceSkVerification(
      baseWorkspace,
      '012/PC/SK/XXII/7354/V/2025',
      new Date('2026-07-01T00:00:00Z')
    );
    expect(expiredEval.isAuthentic).toBe(true);
    expect(expiredEval.statusCode).toBe('EXPIRED');
    expect(expiredEval.tone).toBe('amber');

    const supersededEval = evaluateWorkspaceSkVerification(
      baseWorkspace,
      '003/PC/SK/XXII/7354/V/2024',
      new Date('2025-10-01T00:00:00Z')
    );
    expect(supersededEval.isAuthentic).toBe(true);
    expect(supersededEval.statusCode).toBe('SUPERSEDED');
    expect(supersededEval.supersededEntry?.sk_version).toBe(1);

    const mismatchEval = evaluateWorkspaceSkVerification(
      baseWorkspace,
      '999/PALSU/SK/2025',
      new Date('2025-10-01T00:00:00Z')
    );
    expect(mismatchEval.isAuthentic).toBe(false);
    expect(mismatchEval.statusCode).toBe('MISMATCH');
    expect(mismatchEval.tone).toBe('rose');
  });
});

describe('Workspace roster identity & scope utils', () => {
  const membersList: Member[] = [
    {
      id: 'mem_1',
      namaLengkap: 'Ahmad Fauzi',
      nomorIndukAnggota: '10.20.03.001.0001',
      noHp: '08123456789',
      email: 'ahmad@example.com',
      namaSekolah: 'MAN 1 Kabupaten Cirebon',
      alamatSekolah: 'Weru, Kab. Cirebon',
      alamatLengkap: 'Desa Setu Kulon, Weru',
      statusPimpinan: 'PK',
      organisasi: 'IPNU',
      jenjangKaderisasi: 'LAKMUD',
      riwayatKaderisasi: {
        makesta: { diikuti: true, waktu: '2024', tempat: 'MAN 1' },
        lakmud: { diikuti: true, waktu: '2025', tempat: 'PAC Weru' },
      },
      kelasTingkat: 'XI IPA 1',
      tanggalLahir: '2008-03-14',
      userId: 'uid_ahmad',
      statusKeanggotaan: 'Pengurus',
    },
    {
      id: 'mem_2',
      namaLengkap: 'Siti Aisyah',
      nomorIndukAnggota: '10.20.03.002.0001',
      noHp: '08987654321',
      email: 'siti@example.com',
      namaSekolah: 'MAN 1 Kabupaten Cirebon',
      alamatSekolah: 'Weru, Kab. Cirebon',
      alamatLengkap: 'Plered, Cirebon',
      statusPimpinan: 'PK',
      organisasi: 'IPPNU',
      jenjangKaderisasi: 'MAKESTA',
      kelasTingkat: 'X IPS 2',
      tanggalLahir: '2009-01-10',
      statusKeanggotaan: 'Aktif',
    },
  ];

  it('matches pengurus SK to full decrypted Member identity by member_id, uid, NIA, or name', () => {
    const wsMemByNia: WorkspaceMember = {
      id: 'wm_1',
      workspace_id: baseWorkspace.id,
      nia: '10.20.03.001.0001',
      nama: 'Ahmad Fauzi',
      unit_bidang: 'Pengurus Harian',
      jabatan: 'Ketua',
      role_workspace: 'VALIDATOR_KETUA',
      tupoksi: 'Memimpin organisasi',
      is_koorzon: false,
      assigned_zona: '',
      covered_kecamatan: [],
      access_valid_from: '2025-05-01',
      access_valid_until: '2026-05-01',
    };

    const matched = matchWorkspaceMemberIdentity(wsMemByNia, membersList);
    expect(matched?.id).toBe('mem_1');
    expect(matched?.noHp).toBe('08123456789');

    const badges = extractKaderisasiBadges(matched);
    expect(badges.map((b) => b.jenjang)).toEqual(['MAKESTA', 'LAKMUD']);
  });

  it('filters members by workspace banom and institution/kecamatan scope', () => {
    expect(doesMemberMatchWorkspaceScope(membersList[0], baseWorkspace)).toBe(true);
    // Different banom (IPPNU) excluded from IPNU workspace
    expect(doesMemberMatchWorkspaceScope(membersList[1], baseWorkspace)).toBe(false);
    // Unless explicitly linked in workspace_members
    expect(
      doesMemberMatchWorkspaceScope(membersList[1], baseWorkspace, new Set(['mem_2']))
    ).toBe(true);
  });

  it('distinguishes non-cadre Pelindung/Sekolah/Pesantren positions from cadre positions', () => {
    expect(isNonCadrePatronPosition('Pelindung (Kepala Sekolah)', 'Dewan Pelindung')).toBe(true);
    expect(isNonCadrePatronPosition('Kepala Madrasah', 'Pihak Sekolah')).toBe(true);
    expect(isNonCadrePatronPosition('Pengasuh Pondok Pesantren', 'Pelindung')).toBe(true);
    expect(isNonCadrePatronPosition('Dewan Pembina', 'Majelis Pembina')).toBe(true);
    expect(isNonCadrePatronPosition('Ketua MWC NU Weru', 'Pelindung')).toBe(true);
    expect(getNonCadrePatronOriginLabel('Kepala Madrasah MAN 1', 'Pelindung')).toBe('Pihak Sekolah / Madrasah (Non-NIA)');
    expect(getNonCadrePatronOriginLabel('Pengasuh Pondok Pesantren', 'Pelindung')).toBe('Pihak Pondok Pesantren (Non-NIA)');

    // Must not misclassify Departemen Pembinaan Kader
    expect(isNonCadrePatronPosition('Koordinator', 'Departemen Pembinaan Kader')).toBe(false);
    expect(isNonCadrePatronPosition('Ketua', 'Pengurus Harian')).toBe(false);
  });

  it('skips NIA/cadre matching for Pelindung/Pembina while matching Dual-NIA (niaPusat & niaCabang) for cadres', () => {
    const dualNiaMembers: Member[] = [
      {
        ...membersList[0],
        niaCabang: '10.20.03.26.0042',
        niaPusat: '10.20.00.009911',
      },
    ];

    const patronWsMember: WorkspaceMember = {
      id: 'wm_patron',
      workspace_id: baseWorkspace.id,
      nia: '',
      nama: 'Ahmad Fauzi',
      unit_bidang: 'Pelindung',
      jabatan: 'Kepala Sekolah MAN 1',
      role_workspace: 'BPH_BIDANG',
      tupoksi: 'Mengayomi',
      is_koorzon: false,
      assigned_zona: '',
      covered_kecamatan: [],
      access_valid_from: '2025-05-01',
      access_valid_until: '2026-05-01',
    };
    expect(matchWorkspaceMemberIdentity(patronWsMember, dualNiaMembers)).toBeNull();

    const byPusatNia: WorkspaceMember = {
      ...patronWsMember,
      id: 'wm_pusat',
      unit_bidang: 'Pengurus Harian',
      jabatan: 'Ketua',
      nama: 'Nama Berbeda di SK',
      nia: '10.20.00.009911',
    };
    expect(matchWorkspaceMemberIdentity(byPusatNia, dualNiaMembers)?.id).toBe('mem_1');

    const byCabangField: WorkspaceMember = {
      ...byPusatNia,
      id: 'wm_cabang',
      nia: '',
      nia_cabang: '10.20.03.26.0042',
    };
    expect(matchWorkspaceMemberIdentity(byCabangField, dualNiaMembers)?.id).toBe('mem_1');

    expect(
      isNIAUnique('10.20.00.009911', [], undefined, [
        { id: 'mem_1', nomorIndukAnggota: '10.20.03.26.0042', niaCabang: '10.20.03.26.0042', niaPusat: '10.20.00.009911' },
      ])
    ).toBe(false);
    expect(
      isNIAUnique('10.20.00.009911', [], 'mem_1', [
        { id: 'mem_1', nomorIndukAnggota: '10.20.03.26.0042', niaCabang: '10.20.03.26.0042', niaPusat: '10.20.00.009911' },
      ])
    ).toBe(true);
  });
});

describe('Statutory 1-year countdown & SK letter document payload', () => {
  it('computes calendar-exact remaining years, months, and days for 1-year and multi-year SKs', () => {
    const exactOneYear = getSkCountdownInfo('2027-12-11', new Date(2026, 11, 11, 8, 0, 0));
    expect(exactOneYear.status).toBe('active');
    expect(exactOneYear.daysRemaining).toBe(365);
    expect(exactOneYear.label).toBe('1 tahun lagi');

    const oneYearSixDays = getSkCountdownInfo('2027-12-17', new Date(2026, 11, 11, 8, 0, 0));
    expect(oneYearSixDays.status).toBe('active');
    expect(oneYearSixDays.label).toBe('1 tahun 6 hari lagi');

    const elevenMonthsSixDays = getSkCountdownInfo('2027-11-17', new Date(2026, 11, 11, 8, 0, 0));
    expect(elevenMonthsSixDays.status).toBe('active');
    expect(elevenMonthsSixDays.label).toBe('11 bulan 6 hari lagi');

    const exactToday = getSkCountdownInfo('2026-12-11', new Date(2026, 11, 11, 8, 0, 0));
    expect(exactToday.status).toBe('expiring_soon');
    expect(exactToday.daysRemaining).toBe(0);
    expect(exactToday.label).toBe('Berakhir hari ini');

    const yesterday = getSkCountdownInfo('2026-12-10', new Date(2026, 11, 11, 8, 0, 0));
    expect(yesterday.status).toBe('expired');
    expect(yesterday.daysRemaining).toBe(-1);
    expect(yesterday.label).toBe('Kedaluwarsa 1 hari lalu');

    const invalidDate = getSkCountdownInfo('bukan-tanggal', new Date(2026, 11, 11, 8, 0, 0));
    expect(invalidDate.status).toBe('unknown');
    expect(invalidDate.daysRemaining).toBeNull();
  });

  it('auto-normalizes legacy 2-year PK/PAR end dates so countdown reflects 1-year pedoman instead of ~23 months', () => {
    const legacyPk: Workspace = {
      ...baseWorkspace,
      tingkatan: 'PK',
      tgl_mulai_sk: '2026-11-17',
      tgl_berakhir_sk: '2028-11-17', // legacy 2-year value
      sk_file_url: 'https://example.com/sk-pk.pdf',
      sk_file_name: 'SK-PK.pdf',
      sk_susunan_ringkas: [
        { unit_bidang: 'Pengurus Harian', jabatan: 'Ketua', nama: 'Ahmad Fauzi' },
      ],
    };

    const resolved = resolveEffectiveWorkspaceSkDates({
      tglMulaiSk: legacyPk.tgl_mulai_sk,
      tglBerakhirSk: legacyPk.tgl_berakhir_sk,
      tingkatan: legacyPk.tingkatan,
    });
    expect(resolved.wasCorrectedToPedoman).toBe(true);
    expect(resolved.effectiveEndDate).toBe('2027-11-17');

    const evalRes = evaluateWorkspaceSkVerification(
      legacyPk,
      legacyPk.nomor_sk,
      new Date('2026-12-11T08:00:00Z')
    );
    expect(evalRes.wasAdjustedToPedoman).toBe(true);
    expect(evalRes.countdownLabel).toBe('11 bulan 6 hari lagi');
    expect(evalRes.skFileUrl).toBe('https://example.com/sk-pk.pdf');
    expect(evalRes.skSusunanRingkas).toHaveLength(1);
  });

  it('builds public SK lampiran summary with strictly non-PII fields and excludes empty/placeholder names', () => {
    const summary = buildSkSusunanRingkas([
      {
        unit_bidang: 'Pengurus Harian',
        jabatan: 'Ketua',
        nama: 'Ahmad Fauzi',
        is_active: true,
      },
      {
        unit_bidang: 'Pengurus Harian',
        jabatan: 'Wakil Ketua',
        nama: '-',
        is_active: true,
      },
      {
        unit_bidang: 'Pengurus Harian',
        jabatan: 'Sekretaris',
        nama: '(kosong)',
        is_active: true,
      },
      {
        unit_bidang: 'Departemen Kaderisasi',
        jabatan: 'Koordinator',
        nama: 'Lama Nonaktif',
        is_active: false,
      },
    ]);
    expect(summary).toEqual([
      { unit_bidang: 'Pengurus Harian', jabatan: 'Ketua', nama: 'Ahmad Fauzi' },
    ]);
  });
});

