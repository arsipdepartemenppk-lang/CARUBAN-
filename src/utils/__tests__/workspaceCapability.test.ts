import { describe, expect, it } from 'vitest';
import {
  resolveSkEntriesToAccounts,
  resolveWorkspaceCapability,
} from '../../services/workspaceService';
import { canPublishWorkspaceSk } from '../rbac';
import { parseSkText } from '../skParser';
import { getPedomanBanomProfile, resolveWorkspaceKopSpec } from '../pedomanIpnuIppnu';
import type { Workspace, WorkspaceMember } from '../../types/workspace';

const baseWorkspace: Workspace = {
  id: 'ws-1',
  banom: 'IPNU',
  tingkatan: 'PC',
  nama_lembaga: 'PC IPNU Kabupaten Cirebon',
  zona_koorzon: 'Zona 1',
  covered_kecamatan: ['Weru', 'Sumber'],
  nomor_sk: '001/PW/SK/2025',
  tgl_mulai_sk: '2025-01-01',
  tgl_berakhir_sk: '2027-01-01',
  koordinat_gps: { lat: -6.7, lng: 108.5 },
  status_sk: 'active',
};

const makeMember = (overrides: Partial<WorkspaceMember>): WorkspaceMember => ({
  id: 'wm-1',
  workspace_id: 'ws-1',
  uid: 'u-1',
  nia: '3209.01.001',
  nama: 'Rekan Uji',
  unit_bidang: 'Pengurus Harian',
  jabatan: 'Sekretaris',
  role_workspace: 'WAKIL_ADMIN',
  tupoksi: 'Tupoksi',
  is_koorzon: false,
  assigned_zona: '',
  covered_kecamatan: [],
  access_valid_from: '2026-06-01',
  access_valid_until: '2026-06-30',
  is_active: true,
  ...overrides,
});

describe('Workspace Role Matrix & Authorization', () => {
  it('enforces WAKIL_ADMIN time-bound access window for proposing updates', () => {
    const insideNow = new Date('2026-06-15T09:00:00Z');
    const outsideNow = new Date('2026-07-05T09:00:00Z');
    const member = makeMember({ role_workspace: 'WAKIL_ADMIN' });

    const capInside = resolveWorkspaceCapability(baseWorkspace, member, insideNow);
    expect(capInside.isWakilAdminInWindow).toBe(true);
    expect(capInside.canProposeDirectoryUpdate).toBe(true);
    expect(capInside.canManageLettersLockedTier).toBe(true);

    const capOutside = resolveWorkspaceCapability(baseWorkspace, member, outsideNow);
    expect(capOutside.isWakilAdminInWindow).toBe(false);
    expect(capOutside.canProposeDirectoryUpdate).toBe(false);
    // Persuratan & structure on locked tier still readable/workable
    expect(capOutside.canManageLettersLockedTier).toBe(true);
  });

  it('gives BPH_BIDANG read-only directory access but full Agenda/QR/Program creation', () => {
    const member = makeMember({
      role_workspace: 'BPH_BIDANG',
      unit_bidang: 'Departemen Kaderisasi',
      jabatan: 'Sekretaris Departemen',
    });
    const cap = resolveWorkspaceCapability(baseWorkspace, member);
    expect(cap.isBphBidang).toBe(true);
    expect(cap.isReadOnlyDirectory).toBe(true);
    expect(cap.canProposeDirectoryUpdate).toBe(false);
    expect(cap.canManageLettersLockedTier).toBe(false);
    expect(cap.canCreateAgendaOrProgram).toBe(true);
    expect(cap.unitBidang).toBe('Departemen Kaderisasi');
  });

  it('grants Koorzon on PC workspace visitasi & CORE coaching + zone proposal rights', () => {
    const member = makeMember({
      role_workspace: 'BPH_BIDANG',
      is_koorzon: true,
      assigned_zona: 'Zona 1',
      covered_kecamatan: ['Weru', 'Sumber', 'Plered'],
    });
    const cap = resolveWorkspaceCapability(baseWorkspace, member);
    expect(cap.isKoorzon).toBe(true);
    expect(cap.canInputVisitasiOrCore).toBe(true);
    expect(cap.canProposeDirectoryUpdate).toBe(true);
    expect(cap.coveredKecamatan).toEqual(['Weru', 'Sumber', 'Plered']);
  });

  it('grants VALIDATOR_KETUA letter signing and BENDAHARA finance control', () => {
    const ketua = resolveWorkspaceCapability(baseWorkspace, makeMember({ role_workspace: 'VALIDATOR_KETUA', jabatan: 'Ketua' }));
    expect(ketua.canSignLetters).toBe(true);
    expect(ketua.canManageLettersLockedTier).toBe(true);

    const bendahara = resolveWorkspaceCapability(baseWorkspace, makeMember({ role_workspace: 'BENDAHARA', jabatan: 'Bendahara' }));
    expect(bendahara.canManageFinance).toBe(true);
    expect(bendahara.canSignLetters).toBe(false);
  });

  it('grants Developer full control on active workspace even without a membership row', () => {
    const cap = resolveWorkspaceCapability(baseWorkspace, null, new Date(), 'developer');
    expect(cap.isWorkspaceMode).toBe(true);
    expect(cap.isPersonalMode).toBe(false);
    expect(cap.isDeveloperFullControl).toBe(true);
    expect(cap.canManageLettersLockedTier).toBe(true);
    expect(cap.canSignLetters).toBe(true);
    expect(cap.canManageFinance).toBe(true);
    expect(cap.canCreateAgendaOrProgram).toBe(true);
    expect(cap.canManageStructure).toBe(true);
    expect(cap.canManagePolicies).toBe(true);
    expect(cap.isReadOnlyDirectory).toBe(false);
    expect(cap.canProposeDirectoryUpdate).toBe(true);
    expect(cap.canInputVisitasiOrCore).toBe(true);
    expect(cap.isBphBidang).toBe(false);
    expect(cap.isKoorzon).toBe(true);
  });

  it('grants Developer full control on pending or expired workspaces', () => {
    const pendingWs: Workspace = { ...baseWorkspace, id: 'ws-pending', status_sk: 'pending' };
    const expiredWs: Workspace = { ...baseWorkspace, id: 'ws-expired', status_sk: 'expired' };

    const capPending = resolveWorkspaceCapability(pendingWs, null, new Date(), 'developer');
    expect(capPending.isWorkspaceMode).toBe(true);
    expect(capPending.isDeveloperFullControl).toBe(true);
    expect(capPending.canManageStructure).toBe(true);

    const capExpired = resolveWorkspaceCapability(expiredWs, null, new Date(), 'developer');
    expect(capExpired.isWorkspaceMode).toBe(true);
    expect(capExpired.isDeveloperFullControl).toBe(true);
    expect(capExpired.canManageFinance).toBe(true);
  });

  it('grants Developer full control even when linked to a restricted BPH_BIDANG membership row', () => {
    const bphMember = makeMember({
      role_workspace: 'BPH_BIDANG',
      unit_bidang: 'Departemen Olahraga',
      jabatan: 'Anggota Departemen',
    });
    const cap = resolveWorkspaceCapability(baseWorkspace, bphMember, new Date(), 'developer');
    expect(cap.isDeveloperFullControl).toBe(true);
    expect(cap.isBphBidang).toBe(false);
    expect(cap.isReadOnlyDirectory).toBe(false);
    expect(cap.canSignLetters).toBe(true);
    expect(cap.canManageFinance).toBe(true);
    expect(cap.canManageLettersLockedTier).toBe(true);
  });

  it('restricts SK publishing strictly to Admin, Developer, and Sekretaris/Sekjen PC', () => {
    const wsMap = new Map<string, Workspace>([['ws-1', baseWorkspace]]);

    expect(canPublishWorkspaceSk({ role: 'admin' })).toBe(true);
    expect(canPublishWorkspaceSk({ role: 'developer' })).toBe(true);
    expect(
      canPublishWorkspaceSk({
        role: 'PC',
        userData: { jabatan: 'Sekjen PC', isPcSekretaris: true },
      })
    ).toBe(true);
    expect(
      canPublishWorkspaceSk({
        role: 'PC',
        activeMemberships: [makeMember({ workspace_id: 'ws-1', role_workspace: 'WAKIL_ADMIN', jabatan: 'Sekretaris' })],
        activeWorkspacesById: wsMap,
      })
    ).toBe(true);

    // Non-Sekretaris PC, PAC/PK/PR, and ordinary users are strictly denied
    expect(
      canPublishWorkspaceSk({
        role: 'PC',
        userData: { jabatan: 'Ketua PC', isPcSekretaris: false },
      })
    ).toBe(false);
    expect(
      canPublishWorkspaceSk({
        role: 'PC',
        userData: { jabatan: 'Wakil Sekretaris PC', isPcSekretaris: false },
      })
    ).toBe(false);
    expect(canPublishWorkspaceSk({ role: 'PAC', userData: { jabatan: 'Sekretaris PAC' } })).toBe(false);
    expect(canPublishWorkspaceSk({ role: 'PK', userData: { jabatan: 'Sekretaris PK' } })).toBe(false);
    expect(canPublishWorkspaceSk({ role: 'user' })).toBe(false);
    expect(canPublishWorkspaceSk({ role: 'Anggota' })).toBe(false);
  });

  it('auto-matches parsed SK officers to users & members by NIA and normalized name', () => {
    const skText = `
PENGURUS HARIAN
Ketua : Rekan Ahmad Fauzi
Sekretaris : Rekanita Siti Aminah
DEPARTEMEN KADERISASI
Koordinator : Rekan Budi Santoso
    `;
    const parsed = parseSkText(skText);
    const resolved = resolveSkEntriesToAccounts(
      parsed.entries,
      [
        {
          id: 'uid-ketua',
          displayName: 'Ahmad Fauzi',
          email: 'ketua@example.com',
          nomorIndukAnggota: '3209.01.100',
        },
        {
          id: 'uid-sekretaris',
          displayName: 'Siti Aminah, S.Pd',
          email: 'sek@example.com',
          nomorIndukAnggota: '3209.01.101',
        },
      ],
      [
        {
          id: 'mem-budi',
          namaLengkap: 'Budi Santoso',
          nomorIndukAnggota: '3209.01.102',
          userId: 'uid-budi',
          email: 'budi@example.com',
        },
      ]
    );

    expect(resolved.entries).toHaveLength(3);
    expect(resolved.entries[0].uid).toBe('uid-ketua');
    expect(resolved.entries[0].role_workspace).toBe('VALIDATOR_KETUA');
    expect(resolved.entries[1].uid).toBe('uid-sekretaris');
    expect(resolved.entries[1].role_workspace).toBe('WAKIL_ADMIN');
    expect(resolved.entries[2].member_id).toBe('mem-budi');
    expect(resolved.entries[2].nia).toBe('3209.01.102');
    expect(resolved.entries[2].role_workspace).toBe('BPH_BIDANG');
  });

  it('resolves official PP IPNU (7354) and PP IPPNU (7455) pedoman profiles accurately by banom & tier', () => {
    const pcIpnu = getPedomanBanomProfile('IPNU', 'PC');
    expect(pcIpnu.kodeOrganisasi).toBe('7354');
    expect(pcIpnu.masaKhidmatLabel).toBe('2 Tahun');
    expect(pcIpnu.forumTertinggi).toContain('Konfercab');
    expect(pcIpnu.semiOtonomLabel).toContain('CBP');
    expect(pcIpnu.specialLetterCodes.some((c) => c.code === 'SI')).toBe(true);

    const pkIppnu = getPedomanBanomProfile('IPPNU', 'PK');
    expect(pkIppnu.kodeOrganisasi).toBe('7455');
    expect(pkIppnu.masaKhidmatLabel).toBe('1 Tahun');
    expect(pkIppnu.forumTertinggi).toContain('Rapat Anggota');
    expect(pkIppnu.semiOtonomLabel).toContain('KPP');
    expect(pkIppnu.specialLetterCodes.some((c) => c.code === 'S.Ins')).toBe(true);
    expect(pkIppnu.tupoksiSekretaris).not.toEqual(pkIppnu.tupoksiBendahara);
  });

  it('resolves official single-banom LPJ Kop Surat strictly separated between IPNU and IPPNU (no gabungan)', () => {
    const ipnuKop = resolveWorkspaceKopSpec({
      banom: 'IPNU',
      tingkatan: 'PC',
      nama_lembaga: 'PC IPNU Kabupaten Cirebon',
      zona_koorzon: 'Kabupaten Cirebon',
      koordinat_gps: { lat: -6.7, lng: 108.5, alamat: 'Gedung PCNU Sumber' },
    });
    expect(ipnuKop.banom).toBe('IPNU');
    expect(ipnuKop.organisasiNama).toBe('IKATAN PELAJAR NAHDLATUL ULAMA');
    expect(ipnuKop.organisasiNama).not.toContain('PUTRI');
    expect(ipnuKop.tingkatPimpinan).toBe('PIMPINAN CABANG');
    expect(ipnuKop.namaWilayah).toBe('KABUPATEN CIREBON');
    expect(ipnuKop.brandHex).toBe('#006633');
    expect(ipnuKop.fontStyle).toBe('sans');
    expect(ipnuKop.pdfFont).toBe('helvetica');

    const ippnuKop = resolveWorkspaceKopSpec({
      banom: 'IPPNU',
      tingkatan: 'PAC',
      nama_lembaga: 'PAC IPPNU Kecamatan Palimanan',
      zona_koorzon: 'Zona 2',
      koordinat_gps: { lat: -6.7, lng: 108.4, alamat: 'MWCNU Palimanan' },
    });
    expect(ippnuKop.banom).toBe('IPPNU');
    expect(ippnuKop.organisasiNama).toBe('IKATAN PELAJAR PUTRI NAHDLATUL ULAMA');
    expect(ippnuKop.tingkatPimpinan).toBe('PIMPINAN ANAK CABANG');
    expect(ippnuKop.namaWilayah).toBe('KECAMATAN PALIMANAN');
    expect(ippnuKop.brandHex).toBe('#00592e');
    expect(ippnuKop.fontStyle).toBe('serif');
    expect(ippnuKop.pdfFont).toBe('times');
    expect(ippnuKop.logoUrl).not.toBe(ipnuKop.logoUrl);
  });

  it('restricts Kokpit Koorzon cockpit strictly to Koorzon, Admin, and Developer', () => {
    const devCap = resolveWorkspaceCapability(baseWorkspace, null, new Date(), 'developer');
    expect(devCap.canAccessKoorzonCockpit).toBe(true);

    const adminCap = resolveWorkspaceCapability(baseWorkspace, null, new Date(), 'admin');
    expect(adminCap.canAccessKoorzonCockpit).toBe(true);

    const koorzonCap = resolveWorkspaceCapability(
      baseWorkspace,
      makeMember({ role_workspace: 'BPH_BIDANG', is_koorzon: true, assigned_zona: 'Zona 1' }),
      new Date(),
      'PC'
    );
    expect(koorzonCap.canAccessKoorzonCockpit).toBe(true);

    // Non-Koorzon workspace officers (even Ketua / Sekretaris / Bendahara / PK) must NOT access Kokpit Koorzon
    const ketuaCap = resolveWorkspaceCapability(
      baseWorkspace,
      makeMember({ role_workspace: 'VALIDATOR_KETUA', jabatan: 'Ketua', is_koorzon: false }),
      new Date(),
      'PC'
    );
    expect(ketuaCap.canAccessKoorzonCockpit).toBe(false);

    const sekCap = resolveWorkspaceCapability(
      baseWorkspace,
      makeMember({ role_workspace: 'WAKIL_ADMIN', jabatan: 'Sekretaris', is_koorzon: false }),
      new Date(),
      'PAC'
    );
    expect(sekCap.canAccessKoorzonCockpit).toBe(false);

    const pkWorkspace: Workspace = { ...baseWorkspace, tingkatan: 'PK' };
    const pkCap = resolveWorkspaceCapability(
      pkWorkspace,
      makeMember({ role_workspace: 'VALIDATOR_KETUA', jabatan: 'Ketua PK', is_koorzon: false }),
      new Date(),
      'PK'
    );
    expect(pkCap.canAccessKoorzonCockpit).toBe(false);
    expect(pkCap.canInputVisitasiOrCore).toBe(true);
  });

  it('skips Pelindung/Kepala Sekolah NIA matching during SK parsing while auto-populating Dual-NIA by name for cadres', () => {
    const skText = `
PELINDUNG
Pelindung : K.H. Abdullah (Pengasuh Pondok Pesantren)
Kepala Sekolah : Drs. H. Hasanudin, M.Pd
PENGURUS HARIAN
Ketua : Rekan Ahmad Fauzi
    `;
    const parsed = parseSkText(skText, {
      banomHint: 'IPNU',
      decryptedMembers: [
        {
          id: 'mem-fauzi',
          namaLengkap: 'Ahmad Fauzi',
          nomorIndukAnggota: '10.20.03.26.0010',
          niaCabang: '10.20.03.26.0010',
          niaPusat: '10.20.00.001122',
          organisasi: 'IPNU',
        },
        {
          id: 'mem-hasan',
          namaLengkap: 'Hasanudin',
          nomorIndukAnggota: '10.20.01.20.0001',
          organisasi: 'IPNU',
        },
      ],
    });

    const resolved = resolveSkEntriesToAccounts(parsed.entries, [
      {
        id: 'uid-ketua',
        displayName: 'Ahmad Fauzi',
        email: 'ahmad@example.com',
        nomorIndukAnggota: '10.20.03.26.0010',
      },
    ]);

    expect(resolved.entries).toHaveLength(3);
    // Pelindung & Kepala Sekolah remain Non-NIA / unmatched
    expect(resolved.entries[0].is_non_cadre_patron).toBe(true);
    expect(resolved.entries[0].nia).toBe('');
    expect(resolved.entries[0].uid).toBeUndefined();

    expect(resolved.entries[1].is_non_cadre_patron).toBe(true);
    expect(resolved.entries[1].nia).toBe('');
    expect(resolved.entries[1].member_id).toBe('');

    // Cadre matched automatically via name even though SK omitted NIA, carrying both Dual-NIAs
    expect(resolved.entries[2].is_non_cadre_patron).toBe(false);
    expect(resolved.entries[2].uid).toBe('uid-ketua');
    expect(resolved.entries[2].nia).toBe('10.20.03.26.0010');
    expect(resolved.entries[2].nia_cabang).toBe('10.20.03.26.0010');
    expect(resolved.entries[2].nia_pusat).toBe('10.20.00.001122');
  });
});

