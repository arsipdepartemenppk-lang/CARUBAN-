import { describe, expect, it } from 'vitest';
import { computePkAppTelemetry, normalizePkEntityKey } from '../coreTelemetry';
import { calculateCoreScoreAndGrade } from '../../constants/coreRules';

describe('coreTelemetry', () => {
  it('normalizes PK names consistently across modules', () => {
    expect(normalizePkEntityKey('PK MA Babakan Ciwaringin')).toBe('mababakanciwaringin');
    expect(normalizePkEntityKey('Pimpinan Komisariat MA Babakan Ciwaringin')).toBe(
      'mababakanciwaringin'
    );
  });

  it('aggregates live Caruban Core app modules per PK into 5-pillar evidence and suggested scores', () => {
    const telemetry = computePkAppTelemetry({
      pk: {
        id: 'pk1',
        pkId: 'PK-01',
        namaPk: 'PK MA Babakan Ciwaringin',
        namaPK: 'PK MA Babakan Ciwaringin',
        jenisLembaga: 'Madrasah',
        pacInduk: 'PAC IPNU Kec. Ciwaringin',
        periodeTerakhir: '2025-2026',
        nomorSpTerakhir: '012/PC/SK/2025',
        tanggalMulaiTerakhir: '2025-01-01',
        tanggalBerakhirTerakhir: '2027-01-01',
        statusAktif: 'Aktif',
        statusArsipTerakhir: 'SK Lengkap',
        alamat: 'Jl. Pondok Babakan, Ciwaringin',
        organisasi: 'IPNU',
        kecamatan: 'Ciwaringin',
        zona: 'Zona 2',
        koorzon: 'Koorzon 2',
        status: 'Aktif',
        namaKetua: 'Ahmad Fauzi',
        noHp: '081234567890',
        emailKomisariat: 'pk.babakan@example.com',
        tanggalBerdiri: '2020-01-01',
        statusVisitasi: 'Visitasi',
        priority: 'Medium',
        taskType: 'Regular Visit',
        workspace_id: 'ws_pk1',
        nomor_sk: '012/PC/SK/2025',
        status_sk: 'active',
        jumlahAnggota: 24,
      },
      namaPK: 'PK MA Babakan Ciwaringin',
      organisasi: 'IPNU',
      workspaces: [
        {
          id: 'ws_pk1',
          banom: 'IPNU',
          tingkatan: 'PK',
          nama_lembaga: 'MA Babakan Ciwaringin',
          zona_koorzon: 'Zona 2',
          nomor_sk: '012/PC/SK/2025',
          tgl_mulai_sk: '2025-01-01',
          tgl_berakhir_sk: '2027-01-01',
          koordinat_gps: { lat: -6.69, lng: 108.39 },
          status_sk: 'active',
          sk_susunan_ringkas: Array.from({ length: 12 }, (_, idx) => ({
            nama: `Pengurus ${idx + 1}`,
            jabatan: 'Anggota',
            unit_bidang: 'Departemen Kaderisasi',
            role_workspace: 'BPH_BIDANG' as const,
          })),
        },
      ],
      members: [
        { id: 'm1', namaSekolah: 'MA Babakan Ciwaringin', organisasi: 'IPNU', nomorIndukAnggota: '10.20.25.0001' },
        { id: 'm2', namaSekolah: 'PK MA Babakan Ciwaringin', organisasi: 'IPNU', nomorIndukAnggota: '10.20.25.0002' },
      ],
      visitasis: [
        { id: 'v1', targetLembaga: 'PK MA Babakan Ciwaringin', tanggalVisitasi: '2026-04-10', status: 'Selesai' },
      ],
      suratKeluar: [
        { id: 'sk1', workspace_id: 'ws_pk1', tujuan: 'PC IPNU' },
        { id: 'sk2', workspace_id: 'ws_pk1', tujuan: 'Kepala Sekolah MA Babakan Ciwaringin' },
      ],
      suratMasuk: [
        { id: 'sm1', workspace_id: 'ws_pk1', asalSurat: 'PAC Ciwaringin' },
      ],
      agendas: [
        { id: 'ag1', workspace_id: 'ws_pk1', title: 'MAKESTA Raya PK MA Babakan Ciwaringin', category: 'Kaderisasi' },
      ],
      attendances: [
        { id: 'at1', meetingId: 'ag1', memberName: 'Ahmad' },
        { id: 'at2', meetingId: 'ag1', memberName: 'Budi' },
      ],
      programs: [
        {
          id: 'pr1',
          workspace_id: 'ws_pk1',
          unit_bidang: 'Departemen Kaderisasi',
          nama_program: 'MAKESTA 2026',
          target_output: '40 kader baru',
          estimasi_biaya: 1500000,
          linked_letter_ids: ['sk1'],
          linked_agenda_ids: ['ag1'],
          status_realisasi: 'Terlaksana',
          dokumentasi_urls: [],
          tor: {
            latar_belakang: 'Kaderisasi awal siswa baru',
            tujuan: 'Membentuk pelajar Aswaja',
            sasaran_peserta: 'Siswa kelas X',
            susunan_acara: [{ waktu: '08.00', agenda: 'Pembukaan' }],
            rincian_anggaran: [
              { kategori: 'Kesekretariatan', uraian: 'ATK', nominal: 250000 },
              { kategori: 'Konsumsi', uraian: 'Snack', nominal: 500000 },
            ],
          },
          created_by: 'u1',
          created_by_name: 'Ketua PK',
          created_at: '2026-04-01T00:00:00Z',
        },
      ],
      notulensi: [
        {
          id: 'not1',
          workspace_id: 'ws_pk1',
          judul_rapat: 'Raker PK',
          jenis_rapat: 'Rapat Kerja',
          tanggal: '2026-02-01',
          pimpinan_rapat: 'Ketua',
          notulis_nama: 'Sekretaris',
          peserta_hadir: ['Ketua', 'Sekretaris'],
          pembahasan: 'Penyusunan kalender kerja',
          keputusan_rapat: ['Disahkan'],
          tindak_lanjut: [{ tugas: 'Distribusi kalender proker', penanggung_jawab: 'Sekretaris', status: 'Selesai' }],
          status: 'Final',
          created_by: 'u1',
          created_by_name: 'Sekretaris',
          created_at: '2026-02-01T00:00:00Z',
        },
      ],
      kasTransaksi: [
        { id: 'k1', workspace_id: 'ws_pk1', nominal: 200000 },
        { id: 'k2', workspace_id: 'ws_pk1', nominal: 150000 },
      ],
    });

    expect(telemetry.hasActiveSkWorkspace).toBe(true);
    expect(telemetry.connectedPillarsCount).toBe(5);
    expect(telemetry.digitalReadinessPercent).toBe(100);
    expect(telemetry.torCount).toBe(1);
    expect(telemetry.totalRabOrEstimasi).toBe(750000);
    expect(telemetry.suratKeluarCount).toBe(2);
    expect(telemetry.notulensiCount).toBe(1);

    const computed = calculateCoreScoreAndGrade(telemetry.suggestedScores);
    expect(computed.finalScore).toBeGreaterThanOrEqual(70);
  });
});
