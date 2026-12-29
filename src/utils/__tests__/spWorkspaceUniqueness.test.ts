import { describe, expect, it } from 'vitest';
import {
  buildSpLockDocId,
  extractWorkspaceSpKeys,
  findDuplicateWorkspaceForSp,
  normalizeSpNumberKey,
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
});
