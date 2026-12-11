import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'siswa' | 'guru' | 'dudi' | 'admin';
export type UserRoleOrReset = UserRole | 'unassigned' | null;
export type ProfileAccountStatus = 'verified' | 'incomplete' | 'unverified';

export function isRoleUnassigned(role: UserRoleOrReset | undefined): boolean {
  return !role || role === 'unassigned';
}

export type MenuId =
  | 'dashboard'
  | 'master_pkl'
  | 'siswa_bimbingan'
  | 'guru_pembimbing'
  | 'pembimbing_dudi'
  | 'pengajuan_dudi'
  | 'cetak_surat'
  | 'absensi'
  | 'jurnal'
  | 'kunjungan'
  | 'penilaian'
  | 'rekap'
  | 'sertifikat_pkl'
  | 'pengaturan_sistem'
  | 'reset_akun';

export interface UserAuth {
  uid: string;
  email: string;
  displayName: string;
  role: UserRoleOrReset;
  isActive: boolean;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SiswaProfile {
  id: string;
  uid: string;
  nisn: string;
  fullName: string;
  kelas: string;
  jurusan: string;
  angkatan: string;
  masterRegistryId?: string;
  masterRecordId?: string;
  profileStatus?: ProfileAccountStatus;
  lastResetAt?: Timestamp | null;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface GuruProfile {
  id: string;
  uid: string;
  nip: string;
  fullName: string;
  bidangKeahlian: string;
  jabatan: string;
  noKontak?: string;
  kuotaMaksimal?: number;
  masterRegistryId?: string;
  masterRecordId?: string;
  profileStatus?: ProfileAccountStatus;
  lastResetAt?: Timestamp | null;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface MasterRoleRegistry {
  id: string;
  role: 'siswa' | 'guru';
  sourceCollection: 'database_pkl' | 'master_guru' | 'siswa_profiles' | 'guru_profiles';
  sourceRecordId: string;
  fullName: string;
  fullNameLower: string;
  identifierNumber: string;
  kelas: string;
  jurusan: string;
  angkatan: string;
  bidangKeahlian: string;
  jabatan: string;
  claimedUid: string;
  verifiedStatus: 'unclaimed' | 'verified';
  adminUid: string;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface DudiProfile {
  id: string;
  uid: string;
  namaPerusahaan: string;
  bidangUsaha: string;
  namaPembimbing: string;
  jabatan: string;
  kota: string;
  noKontak?: string;
  profileStatus?: ProfileAccountStatus;
  lastResetAt?: Timestamp | null;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AdminProfile {
  id: string;
  uid: string;
  nip: string;
  fullName: string;
  unitKerja: string;
  jabatan: string;
  profileStatus?: ProfileAccountStatus;
  lastResetAt?: Timestamp | null;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PenempatanPKL {
  id: string;
  siswaUid: string;
  siswaProfileId: string;
  siswaName: string;
  siswaKelas: string;
  siswaJurusan: string;
  guruUid: string;
  guruProfileId: string;
  guruName: string;
  dudiUid: string;
  dudiProfileId: string;
  dudiName: string;
  perusahaanName: string;
  kota: string;
  adminUid: string;
  periodeMulai: string;
  periodeSelesai: string;
  status: 'aktif' | 'selesai' | 'ditangguhkan';
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AbsensiPKL {
  id: string;
  penempatanId: string;
  siswaUid: string;
  guruUid: string;
  dudiUid: string;
  siswaName: string;
  perusahaanName: string;
  tanggal: string;
  jamMasuk: string;
  jamPulang: string;
  statusKehadiran: 'hadir' | 'terlambat' | 'izin' | 'sakit' | 'tugas_luar' | 'alpha';
  catatanLokasi: string;
  verifikasiDudi: 'menunggu' | 'terverifikasi' | 'ditolak';
  fotoMasukUrl?: string;
  fotoPulangUrl?: string;
  buktiIzinUrl?: string;
  masukLat?: number | null;
  masukLng?: number | null;
  masukJarakMeter?: number | null;
  pulangLat?: number | null;
  pulangLng?: number | null;
  pulangJarakMeter?: number | null;
  alasanKetidakhadiran?: string;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface JurnalHarian {
  id: string;
  penempatanId: string;
  siswaUid: string;
  guruUid: string;
  dudiUid: string;
  siswaName: string;
  guruName: string;
  perusahaanName: string;
  tanggal: string;
  judulKegiatan: string;
  uraianKegiatan: string;
  kompetensi: string;
  jurusan?: string;
  capaianKompetensi?: string[];
  kompetensiManual?: string;
  statusReview: 'menunggu' | 'disetujui' | 'perlu_revisi';
  catatanRevisi: string;
  reviewedByUid: string;
  reviewedByRole: '' | 'guru' | 'dudi' | 'admin';
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface KunjunganLapangan {
  id: string;
  penempatanId: string;
  siswaUid: string;
  guruUid: string;
  dudiUid: string;
  siswaName: string;
  guruName: string;
  perusahaanName: string;
  tanggalKunjungan: string;
  metode: 'luring' | 'daring';
  ringkasanTemuan: string;
  rekomendasi: string;
  statusTindakLanjut: 'tercatat' | 'ditindaklanjuti' | 'selesai';
  fotoBuktiUrl?: string;
  beritaAcara?: string;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PenilaianPKL {
  id: string;
  penempatanId: string;
  siswaUid: string;
  guruUid: string;
  dudiUid: string;
  siswaName: string;
  guruName: string;
  perusahaanName: string;
  nilaiDisiplin: number;
  nilaiKompetensi: number;
  nilaiKerjasama: number;
  nilaiInisiatif: number;
  nilaiLaporan: number;
  nilaiAkhir: number;
  predikat: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Kurang';
  catatanPenilai: string;
  statusFinal: 'draft' | 'final';
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface NotificationItem {
  id: string;
  recipientUid: string;
  actorUid: string;
  actorName: string;
  penempatanId: string;
  relatedId: string;
  type:
    | 'penempatan_baru'
    | 'jurnal_baru'
    | 'jurnal_revisi'
    | 'jurnal_disetujui'
    | 'absensi_baru'
    | 'kunjungan_baru'
    | 'nilai_masuk'
    | 'chat_baru'
    | 'pengajuan_dudi'
    | 'kendala_darurat';
  title: string;
  message: string;
  isRead: boolean;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  penempatanId: string;
  senderUid: string;
  senderName: string;
  senderRole: 'siswa' | 'guru' | 'admin';
  receiverUid: string;
  siswaUid: string;
  guruUid: string;
  text: string;
  isRead: boolean;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SecurityAuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAt?: Timestamp | null;
}

export type MasterStatusPkl =
  | 'Persiapan'
  | 'Sedang Berjalan'
  | 'Selesai'
  | 'Mengundurkan Diri / Pindah';

export type StatusLaporanPkl = 'Belum Mengumpulkan' | 'Revisi' | 'Sudah ACC';
export type StatusSidangPkl = 'Belum Sidang' | 'Sudah Sidang';
export type StatusSertifikatPkl = 'Belum Terbit' | 'Proses Cetak' | 'Sudah Diterima Siswa';

export interface MasterSiswaPKL {
  id: string;
  adminUid: string;
  siswaUid?: string;
  guruUid?: string;
  dudiUid?: string;
  noUrut: number;
  nisNisn: string;
  namaSiswa: string;
  kelas: string;
  programKeahlian: string;
  konsentrasi: string;
  noHpSiswa: string;
  kontakOrtu: string;
  namaPerusahaan: string;
  alamatDudi: string;
  kontakHrdDudi: string;
  guruPembimbing: string;
  instrukturLapangan: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  statusPkl: MasterStatusPkl;
  hadir: number;
  sakit: number;
  izin: number;
  alpa: number;
  tglMonitoringTerakhir: string;
  catatanMasalah: string;
  statusLaporan: StatusLaporanPkl;
  statusSidang: StatusSidangPkl;
  nilaiDudi: number;
  nilaiSekolah: number;
  statusSertifikat: StatusSertifikatPkl;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface MasterSiswaComputed extends MasterSiswaPKL {
  sisaHariMagang: number | null;
  persentaseKehadiran: number;
  nilaiAkhir: number;
  statusKelulusan: 'LULUS' | 'BELUM LULUS';
}

export interface KuotaJurusanItem {
  jurusan: string;
  kuota: number;
}

export interface MitraDudi {
  id: string;
  adminUid: string;
  dudiUid?: string;
  noUrut: number;
  kodeDudi: string;
  namaPerusahaan: string;
  programKeahlianRelevan: string;
  alamatLengkap: string;
  kotaKabupaten: string;
  namaPimpinanHrd: string;
  noTelpPic: string;
  kuotaSiswa: number;
  kuotaJurusanList?: KuotaJurusanItem[];
  latitude?: number | null;
  longitude?: number | null;
  radiusToleransiMeter?: number;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface MitraDudiComputed extends MitraDudi {
  terisi: number;
  sisaKuota: number;
}

export interface ProgramKeahlianItem {
  kode: string;
  nama: string;
  subJurusan: string[];
}

export interface GelombangPkl {
  id: string;
  nama: string;
  tanggalMulai: string;
  tanggalSelesai: string;
  aktif: boolean;
}

export interface AspekNilaiBobot {
  disiplin: number;
  kompetensi: number;
  kerjasama: number;
  inisiatif: number;
  laporan: number;
}

export interface KopSuratSettings {
  namaSekolah: string;
  subJudul: string;
  alamatSekolah: string;
  kontakSekolah: string;
  kotaTerbit: string;
  kepalaSekolah: string;
  nipKepalaSekolah: string;
  ketuaPokjaPkl: string;
  nipKetuaPokja: string;
  prefixNomorSurat: string;
  prefixNomorSertifikat: string;
  logoDataUrl: string;
  logoProvinsiDataUrl?: string;
  ttdDataUrl: string;
}

export interface PublicSchoolBranding {
  namaSekolah: string;
  subJudul: string;
  logoDataUrl: string;
}

export interface PklSettings {
  updatedByUid: string;
  bobotDudi: number;
  bobotSekolah: number;
  nilaiKkm: number;
  kapasitasSiswa: number;
  kapasitasDudi: number;
  programKeahlianList: ProgramKeahlianItem[];
  tahunAjaran?: string;
  gelombangList?: GelombangPkl[];
  aspekNilai?: AspekNilaiBobot;
  kopSurat?: KopSuratSettings;
  updatedAt?: Timestamp | null;
}

export interface PengajuanDudi {
  id: string;
  siswaUid: string;
  siswaName: string;
  siswaKelas: string;
  siswaJurusan: string;
  anggotaKelompok: string;
  namaPerusahaan: string;
  bidangUsaha: string;
  alamatDudi: string;
  kota: string;
  namaPic: string;
  noTelpPic: string;
  gelombang: string;
  catatanPengajuan: string;
  status: 'menunggu' | 'disetujui' | 'ditolak';
  catatanAdmin: string;
  reviewedByUid: string;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface LaporanKendala {
  id: string;
  pelaporUid: string;
  pelaporName: string;
  pelaporRole: 'guru' | 'dudi' | 'admin';
  penempatanId: string;
  siswaName: string;
  perusahaanName: string;
  tingkat: 'normal' | 'darurat';
  judul: string;
  deskripsi: string;
  status: 'terbuka' | 'ditangani' | 'selesai';
  tindakLanjutAdmin: string;
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SertifikatPkl {
  id: string;
  certNumber: string;
  siswaUid: string;
  masterSiswaId: string;
  siswaName: string;
  kelas: string;
  jurusan: string;
  perusahaanName: string;
  periodeLabel: string;
  nilaiAkhir: number;
  predikat: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Kurang';
  tanggalTerbit: string;
  penandatanganNama: string;
  penandatanganJabatan: string;
  adminUid: string;
  status: 'valid' | 'dicabut';
  updatedBy?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface RekapProgramRow {
  programKeahlian: string;
  kode: string;
  totalSiswa: number;
  persiapan: number;
  sedangBerjalan: number;
  selesai: number;
  laporanAcc: number;
  sudahSidang: number;
  lulusKkm: number;
}
