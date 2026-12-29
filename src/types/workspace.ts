export type WorkspaceBanom = 'IPNU' | 'IPPNU';
export type WorkspaceTingkatan = 'PC' | 'PAC' | 'PK' | 'PR' | 'PAR';
export type WorkspaceStatusSK = 'pending' | 'active' | 'expired' | 'rejected';

export type WorkspaceRole =
  | 'WAKIL_ADMIN'
  | 'VALIDATOR_KETUA'
  | 'BENDAHARA'
  | 'BPH_BIDANG';

export type WorkspaceMenuKey =
  | 'profil'
  | 'struktur'
  | 'kepengurusan_anggota'
  | 'kebijakan'
  | 'program'
  | 'core'
  | 'kesekretariatan'
  | 'keuangan'
  | 'lpj';

export interface WorkspaceGpsCoords {
  lat: number;
  lng: number;
  alamat?: string;
}

export interface WorkspaceSkHistoryEntry {
  sk_version: number;
  nomor_sk: string;
  tgl_mulai_sk: string;
  tgl_berakhir_sk: string;
  catatan?: string;
  updated_at: string;
  updated_by?: string;
  updated_by_name?: string;
}

export interface WorkspaceSkSummaryMember {
  unit_bidang: string;
  jabatan: string;
  nama: string;
}

export interface Workspace {
  id: string;
  banom: WorkspaceBanom;
  tingkatan: WorkspaceTingkatan;
  nama_lembaga: string;
  zona_koorzon: string;
  covered_kecamatan?: string[];
  nomor_sk: string;
  tgl_mulai_sk: string;
  tgl_berakhir_sk: string;
  koordinat_gps: WorkspaceGpsCoords;
  status_sk: WorkspaceStatusSK;
  sk_version?: number;
  sk_history?: WorkspaceSkHistoryEntry[];
  sk_file_url?: string;
  sk_file_name?: string;
  sk_susunan_ringkas?: WorkspaceSkSummaryMember[];
  master_pk_id?: string;
  sp_key?: string;
  approved_by?: string;
  approved_by_name?: string;
  approved_at?: string;
  rejection_reason?: string;
  created_by?: string;
  created_by_name?: string;
  created_at?: string;
  updated_at?: string;
}

export interface WorkspaceMember {
  id: string;
  workspace_id: string;
  member_id?: string;
  uid?: string;
  nia: string;
  nia_pusat?: string;
  nia_cabang?: string;
  nama: string;
  email?: string;
  unit_bidang: string;
  jabatan: string;
  role_workspace: WorkspaceRole;
  tupoksi: string;
  is_koorzon: boolean;
  assigned_zona: string;
  covered_kecamatan: string[];
  access_valid_from: string;
  access_valid_until: string;
  sk_version?: number;
  is_active?: boolean;
  reshuffle_note?: string;
  ended_at?: string;
  created_at?: string;
  updated_at?: string;
}

export type PendingUpdateTargetCollection = 'members' | 'master_pk' | 'pks' | 'pimpinan' | 'workspaces';
export type PendingUpdateStatus = 'pending' | 'approved' | 'rejected';

export interface PendingUpdate {
  id: string;
  workspace_id: string;
  workspace_name?: string;
  target_collection: PendingUpdateTargetCollection;
  target_doc_id: string;
  action_type?: 'create' | 'update';
  old_data: Record<string, any>;
  new_data: Record<string, any>;
  proposed_by: string;
  proposed_by_name?: string;
  proposed_by_role?: string;
  reason?: string;
  status: PendingUpdateStatus;
  reviewed_by?: string;
  reviewed_by_name?: string;
  reviewed_at?: string;
  rejection_reason?: string;
  created_at: string;
}

export interface WorkspaceAuditLog {
  id?: string;
  workspace_id: string;
  workspace_name?: string;
  uid: string;
  actor_name: string;
  actor_email?: string;
  role_workspace: string;
  action: string;
  target_collection?: string;
  target_id?: string;
  summary: string;
  metadata?: Record<string, any>;
  created_at: string;
}

export interface WorkspacePolicy {
  id: string;
  workspace_id: string;
  nomor_keputusan: string;
  tanggal: string;
  forum_rapat: string;
  judul: string;
  isi_kebijakan: string;
  unit_bidang: string;
  status: 'Aktif' | 'Direvisi' | 'Dicabut';
  created_by: string;
  created_by_name: string;
  created_at: string;
  updated_at?: string;
}

export interface TorRundownItem {
  waktu: string;
  agenda: string;
  pengisi?: string;
}

export type TorRabCategory = 'Kesekretariatan' | 'Konsumsi' | 'Lainnya';

export interface TorRabItem {
  kategori?: TorRabCategory;
  uraian: string;
  volume?: string;
  nominal: number;
}

export interface ActivityTor {
  latar_belakang: string;
  tema?: string;
  tujuan: string;
  sasaran_peserta: string;
  metode_pelaksanaan?: string;
  indikator_keberhasilan?: string;
  panitia_pelaksana?: string;
  susunan_acara: TorRundownItem[];
  rincian_anggaran?: TorRabItem[];
}

export type ProgramRealizationStatus =
  | 'Direncanakan'
  | 'Terlaksana'
  | 'Perubahan Waktu'
  | 'Tidak Terlaksana';

export interface WorkspaceProgram {
  id: string;
  workspace_id: string;
  unit_bidang: string;
  nama_program: string;
  tujuan?: string;
  target_output: string;
  estimasi_biaya: number;
  realisasi_biaya?: number;
  linked_letter_ids: string[];
  linked_agenda_ids: string[];
  status_realisasi: ProgramRealizationStatus;
  alasan_perubahan?: string;
  kendala_teknis?: string;
  dokumentasi_urls: string[];
  tanggal_rencana?: string;
  tanggal_realisasi?: string;
  pic_name?: string;
  tor?: ActivityTor;
  created_by: string;
  created_by_name: string;
  created_at: string;
  updated_at?: string;
}

export type WorkspaceNotulensiStatus = 'Draft' | 'Final';

export interface WorkspaceNotulensiFollowUp {
  tugas: string;
  penanggung_jawab: string;
  tenggat?: string;
  status: 'Belum' | 'Proses' | 'Selesai';
}

export interface WorkspaceNotulensi {
  id: string;
  workspace_id: string;
  judul_rapat: string;
  jenis_rapat: string;
  tanggal: string;
  waktu_mulai?: string;
  waktu_selesai?: string;
  tempat?: string;
  pimpinan_rapat: string;
  notulis_nama: string;
  linked_agenda_id?: string;
  linked_agenda_title?: string;
  peserta_hadir: string[];
  pembahasan: string;
  keputusan_rapat: string[];
  tindak_lanjut: WorkspaceNotulensiFollowUp[];
  status: WorkspaceNotulensiStatus;
  created_by: string;
  created_by_name: string;
  created_at: string;
  updated_at?: string;
}

export interface WorkspaceCapability {
  isPersonalMode: boolean;
  isWorkspaceMode: boolean;
  isDeveloperFullControl: boolean;
  workspace: Workspace | null;
  membership: WorkspaceMember | null;
  roleWorkspace: WorkspaceRole | null;
  isWakilAdmin: boolean;
  isWakilAdminInWindow: boolean;
  isKetuaValidator: boolean;
  isBendahara: boolean;
  isBphBidang: boolean;
  isKoorzon: boolean;
  assignedZona: string;
  coveredKecamatan: string[];
  unitBidang: string;
  canManageLettersLockedTier: boolean;
  canSignLetters: boolean;
  canManageFinance: boolean;
  canCreateAgendaOrProgram: boolean;
  canManageStructure: boolean;
  canManagePolicies: boolean;
  isReadOnlyDirectory: boolean;
  canProposeDirectoryUpdate: boolean;
  canInputVisitasiOrCore: boolean;
  canAccessKoorzonCockpit: boolean;
}
