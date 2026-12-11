import * as XLSX from 'xlsx';
import type {
  MasterSiswaComputed,
  MasterSiswaPKL,
  MasterStatusPkl,
  MitraDudi,
  MitraDudiComputed,
  PklSettings,
  StatusLaporanPkl,
  StatusSertifikatPkl,
  StatusSidangPkl,
} from '../types/pkl';
import {
  buildSampleMasterSiswa,
  buildSampleMitraDudi,
  computeRekapPerProgram,
  enrichMasterSiswa,
  enrichMitraDudi,
  MASTER_STATUS_PKL_OPTIONS,
  MAX_DUDI_CAPACITY,
  MAX_SISWA_CAPACITY,
  parseLocalDate,
  STATUS_LAPORAN_OPTIONS,
  STATUS_SERTIFIKAT_OPTIONS,
  STATUS_SIDANG_OPTIONS,
} from './pklMaster';
import { todayLocalISO } from './pklService';
import {
  isSuspiciousFormulaInput,
  maskNisNisn,
  maskParentContact,
  maskPhoneNumber,
  sanitizeParsedObjectKeys,
  sanitizeSafeText,
  sanitizeSpreadsheetExportCell,
} from './security';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB strict limit

export const DATABASE_PKL_HEADERS = [
  'No',
  'NIS / NISN',
  'Nama Lengkap Siswa',
  'Kelas',
  'Program Keahlian',
  'Konsentrasi / Sub-Jurusan',
  'No. HP / WhatsApp Siswa',
  'Nama & No. HP Orang Tua/Wali',
  'Nama Perusahaan / Instansi',
  'Alamat DU/DI',
  'Kontak HRD / PIC DU/DI',
  'Guru Pembimbing Sekolah',
  'Instruktur Lapangan (DU/DI)',
  'Tanggal Mulai',
  'Tanggal Selesai',
  'Sisa Hari Magang',
  'Status PKL',
  'Hadir (Hari)',
  'Sakit (Hari)',
  'Izin (Hari)',
  'Alpa (Hari)',
  'Persentase Kehadiran',
  'Tgl Monitoring Terakhir',
  'Catatan Masalah / Kendala',
  'Status Laporan PKL',
  'Status Sidang / Presentasi',
  'Nilai DU/DI',
  'Nilai Sekolah',
  'Nilai Akhir PKL',
  'Status Kelulusan KKM',
  'Status Sertifikat PKL',
] as const;

export const DATA_DUDI_HEADERS = [
  'No',
  'Kode DU/DI',
  'Nama Perusahaan / Instansi',
  'Program Keahlian Relevan',
  'Alamat Lengkap',
  'Kota / Kabupaten',
  'Nama Pimpinan / HRD',
  'No. HP / Telp PIC',
  'Kuota Siswa',
  'Terisi',
  'Sisa Kuota',
  'Latitude',
  'Longitude',
  'Radius Toleransi (m)',
] as const;

function sanitizeExcelText(raw: unknown): string {
  return sanitizeSpreadsheetExportCell(raw);
}

function buildPengaturanSheet(settings: PklSettings): XLSX.WorkSheet {
  const rows: (string | number)[][] = [
    ['PENGATURAN & REFERENSI MASTER PANTAUVOKASI', '', '', ''],
    ['Parameter', 'Nilai', 'Satuan / Keterangan', ''],
    ['Bobot Nilai DU/DI', settings.bobotDudi, '%', ''],
    ['Bobot Nilai Sekolah', settings.bobotSekolah, '%', ''],
    ['Nilai KKM Kelulusan', settings.nilaiKkm, 'Skor 0-100', ''],
    ['Kapasitas Database Siswa', settings.kapasitasSiswa, 'Maksimal 1.000 siswa', ''],
    ['Kapasitas Mitra DU/DI', settings.kapasitasDudi, 'Maksimal 250 mitra', ''],
    ['', '', '', ''],
    ['MASTER PROGRAM KEAHLIAN & SUB-JURUSAN', '', '', ''],
    ['No', 'Kode', 'Program Keahlian', 'Daftar Konsentrasi / Sub-Jurusan'],
  ];

  settings.programKeahlianList.forEach((p, idx) => {
    rows.push([idx + 1, p.kode, p.nama, p.subJurusan.join(' | ')]);
  });

  rows.push(['', '', '', '']);
  rows.push(['REFERENSI PILIHAN STATUS RESMI', '', '', '']);
  rows.push([
    'Status PKL',
    MASTER_STATUS_PKL_OPTIONS.join(' | '),
    'Status Laporan',
    STATUS_LAPORAN_OPTIONS.join(' | '),
  ]);
  rows.push([
    'Status Sidang',
    STATUS_SIDANG_OPTIONS.join(' | '),
    'Status Sertifikat',
    STATUS_SERTIFIKAT_OPTIONS.join(' | '),
  ]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 30 }, { wch: 24 }, { wch: 40 }, { wch: 64 }];
  return ws;
}

function buildDatabasePklSheet(
  rows: MasterSiswaComputed[],
  useFormulas: boolean,
  maskPii: boolean = false
): XLSX.WorkSheet {
  const aoa: (string | number | { f: string })[][] = [[...DATABASE_PKL_HEADERS]];
  rows.forEach((r, idx) => {
    const excelRow = idx + 2;
    const nisOut = maskPii ? maskNisNisn(r.nisNisn) : r.nisNisn;
    const hpOut = maskPii ? maskPhoneNumber(r.noHpSiswa) : r.noHpSiswa;
    const ortuOut = maskPii ? maskParentContact(r.kontakOrtu) : r.kontakOrtu;

    aoa.push([
      idx + 1,
      sanitizeExcelText(nisOut),
      sanitizeExcelText(r.namaSiswa),
      sanitizeExcelText(r.kelas),
      sanitizeExcelText(r.programKeahlian),
      sanitizeExcelText(r.konsentrasi),
      sanitizeExcelText(hpOut),
      sanitizeExcelText(ortuOut),
      sanitizeExcelText(r.namaPerusahaan),
      sanitizeExcelText(r.alamatDudi),
      sanitizeExcelText(r.kontakHrdDudi),
      sanitizeExcelText(r.guruPembimbing),
      sanitizeExcelText(r.instrukturLapangan),
      r.tanggalMulai,
      r.tanggalSelesai,
      useFormulas
        ? { f: `IF(O${excelRow}="","",O${excelRow}-TODAY())` }
        : r.sisaHariMagang ?? '-',
      r.statusPkl,
      r.hadir,
      r.sakit,
      r.izin,
      r.alpa,
      useFormulas
        ? { f: `IF((R${excelRow}+S${excelRow}+T${excelRow}+U${excelRow})=0,0,ROUND(R${excelRow}/(R${excelRow}+S${excelRow}+T${excelRow}+U${excelRow})*100,1))` }
        : r.persentaseKehadiran,
      r.tglMonitoringTerakhir,
      sanitizeExcelText(r.catatanMasalah),
      r.statusLaporan,
      r.statusSidang,
      r.nilaiDudi,
      r.nilaiSekolah,
      useFormulas
        ? {
            f: `ROUND((AA${excelRow}*Pengaturan_Referensi!$B$3/100)+(AB${excelRow}*Pengaturan_Referensi!$B$4/100),1)`,
          }
        : r.nilaiAkhir,
      useFormulas
        ? { f: `IF(AC${excelRow}>=Pengaturan_Referensi!$B$5,"LULUS","BELUM LULUS")` }
        : r.statusKelulusan,
      r.statusSertifikat,
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 15 },
    { wch: 24 },
    { wch: 14 },
    { wch: 30 },
    { wch: 30 },
    { wch: 18 },
    { wch: 28 },
    { wch: 28 },
    { wch: 36 },
    { wch: 28 },
    { wch: 24 },
    { wch: 22 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 22 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 18 },
    { wch: 18 },
    { wch: 32 },
    { wch: 20 },
    { wch: 18 },
    { wch: 13 },
    { wch: 13 },
    { wch: 15 },
    { wch: 18 },
    { wch: 22 },
  ];
  return ws;
}

function buildDataDudiSheet(dudiRows: MitraDudiComputed[], useFormulas: boolean): XLSX.WorkSheet {
  const aoa: (string | number | { f: string })[][] = [[...DATA_DUDI_HEADERS]];
  dudiRows.forEach((d, idx) => {
    const excelRow = idx + 2;
    aoa.push([
      idx + 1,
      sanitizeExcelText(d.kodeDudi),
      sanitizeExcelText(d.namaPerusahaan),
      sanitizeExcelText(d.programKeahlianRelevan),
      sanitizeExcelText(d.alamatLengkap),
      sanitizeExcelText(d.kotaKabupaten),
      sanitizeExcelText(d.namaPimpinanHrd),
      sanitizeExcelText(d.noTelpPic),
      d.kuotaSiswa,
      useFormulas
        ? {
            f: `COUNTIFS(Database_PKL!$I$2:$I$1001,C${excelRow},Database_PKL!$Q$2:$Q$1001,"Sedang Berjalan")`,
          }
        : d.terisi,
      useFormulas ? { f: `I${excelRow}-J${excelRow}` } : d.sisaKuota,
      typeof d.latitude === 'number' && Number.isFinite(d.latitude) ? d.latitude : '',
      typeof d.longitude === 'number' && Number.isFinite(d.longitude) ? d.longitude : '',
      typeof d.radiusToleransiMeter === 'number' && Number.isFinite(d.radiusToleransiMeter)
        ? d.radiusToleransiMeter
        : 100,
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 12 },
    { wch: 30 },
    { wch: 30 },
    { wch: 36 },
    { wch: 20 },
    { wch: 22 },
    { wch: 18 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 20 },
  ];
  return ws;
}

function buildDashboardRekapSheet(
  siswaRows: MasterSiswaComputed[],
  settings: PklSettings,
  filterLabel?: string
): XLSX.WorkSheet {
  const rekap = computeRekapPerProgram(siswaRows, settings.programKeahlianList);
  const total = siswaRows.length;
  const berjalan = siswaRows.filter((s) => s.statusPkl === 'Sedang Berjalan').length;
  const selesai = siswaRows.filter((s) => s.statusPkl === 'Selesai').length;
  const sisaKapasitas = Math.max(0, settings.kapasitasSiswa - total);

  const aoa: (string | number)[][] = [
    ['PANTAUVOKASI — DASHBOARD REKAPITULASI PKL SMK'],
    ['Tagline', 'Sinergi, Pantau Tepat, Vokasi Hebat', 'Tanggal Ekspor', todayLocalISO()],
    ['Filter Aktif', filterLabel || 'Semua Data Database PKL', 'Bobot & KKM', `DU/DI ${settings.bobotDudi}% · Sekolah ${settings.bobotSekolah}% · KKM ${settings.nilaiKkm}`],
    [],
    ['RINGKASAN KAPASITAS & STATUS PKL', 'Jumlah'],
    ['Total Siswa PKL', total],
    ['Sedang Berjalan', berjalan],
    ['Selesai PKL', selesai],
    ['Sisa Kapasitas Database (dari 1.000 Siswa)', sisaKapasitas],
    [],
    ['REKAPITULASI PER PROGRAM KEAHLIAN'],
    [
      'No',
      'Program Keahlian',
      'Total Siswa',
      'Persiapan',
      'Sedang Berjalan',
      'Selesai',
      'Laporan ACC',
      'Sudah Sidang',
      'Lulus KKM',
    ],
  ];

  rekap.forEach((row, idx) => {
    aoa.push([
      idx + 1,
      row.programKeahlian,
      row.totalSiswa,
      row.persiapan,
      row.sedangBerjalan,
      row.selesai,
      row.laporanAcc,
      row.sudahSidang,
      row.lulusKkm,
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 24 },
    { wch: 42 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
  ];
  return ws;
}

function buildFormInputSheet(settings: PklSettings): XLSX.WorkSheet {
  const aoa: (string | number)[][] = [
    ['FORM INPUT PKL & PANDUAN PENGISIAN TEMPLATE PANTAUVOKASI', '', ''],
    ['Tagline: Sinergi, Pantau Tepat, Vokasi Hebat', '', ''],
    ['', '', ''],
    ['PETUNJUK PENGISIAN KOLOM (SHEET: Database_PKL)', '', ''],
    ['No Urut Kolom', 'Nama Kolom', 'Format & Aturan Validasi'],
    ['1', 'No', 'Nomor urut 1 sampai 1.000'],
    ['2', 'NIS / NISN', 'Wajib diisi & unik (tidak boleh duplikat antar siswa)'],
    ['3', 'Nama Lengkap Siswa', 'Wajib diisi (2-120 karakter)'],
    ['4', 'Kelas', 'Contoh: XII TKR 1'],
    ['5', 'Program Keahlian', `Pilih dari ${settings.programKeahlianList.length} Program Keahlian di sheet Pengaturan_Referensi`],
    ['6', 'Konsentrasi / Sub-Jurusan', 'Sesuai sub-jurusan Program Keahlian terkait'],
    ['7', 'No. HP / WhatsApp Siswa', 'Contoh: 0812-xxxx-xxxx'],
    ['8', 'Nama & No. HP Orang Tua/Wali', 'Contoh: Budi Santoso (0812-xxxx-xxxx)'],
    ['9', 'Nama Perusahaan / Instansi', 'Sesuaikan dengan sheet Data_DUDI agar alamat & kontak HRD terisi otomatis'],
    ['10', 'Alamat DU/DI', 'Otomatis terisi saat sinkronisasi dengan Data_DUDI (boleh diisi manual)'],
    ['11', 'Kontak HRD / PIC DU/DI', 'Otomatis terisi saat sinkronisasi dengan Data_DUDI'],
    ['12', 'Guru Pembimbing Sekolah', 'Nama lengkap & gelar guru pembimbing'],
    ['13', 'Instruktur Lapangan (DU/DI)', 'Nama pembimbing lapangan di industri'],
    ['14', 'Tanggal Mulai', 'Format YYYY-MM-DD (contoh: 2026-09-01)'],
    ['15', 'Tanggal Selesai', 'Format YYYY-MM-DD (contoh: 2027-02-28)'],
    ['16', 'Sisa Hari Magang', 'Dihitung otomatis dari Tanggal Selesai - Hari Ini'],
    ['17', 'Status PKL', MASTER_STATUS_PKL_OPTIONS.join(' | ')],
    ['18 - 21', 'Hadir / Sakit / Izin / Alpa', 'Angka jumlah hari (>= 0)'],
    ['22', 'Persentase Kehadiran', 'Otomatis: Hadir / (Hadir + Sakit + Izin + Alpa) x 100%'],
    ['23', 'Tgl Monitoring Terakhir', 'Format YYYY-MM-DD'],
    ['24', 'Catatan Masalah / Kendala', 'Keterangan perkembangan / kendala siswa'],
    ['25', 'Status Laporan PKL', STATUS_LAPORAN_OPTIONS.join(' | ')],
    ['26', 'Status Sidang / Presentasi', STATUS_SIDANG_OPTIONS.join(' | ')],
    ['27 - 28', 'Nilai DU/DI & Nilai Sekolah', 'Angka rentang 0 sampai 100'],
    ['29', 'Nilai Akhir PKL', `Otomatis: (${settings.bobotDudi}% x DU/DI) + (${settings.bobotSekolah}% x Sekolah)`],
    ['30', 'Status Kelulusan KKM', `Otomatis: LULUS jika Nilai Akhir >= ${settings.nilaiKkm}, selain itu BELUM LULUS`],
    ['31', 'Status Sertifikat PKL', STATUS_SERTIFIKAT_OPTIONS.join(' | ')],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 16 }, { wch: 30 }, { wch: 70 }];
  return ws;
}

export function downloadTemplateExcel(settings: PklSettings): void {
  const sampleDudi = buildSampleMitraDudi('template').map((d, i) => ({
    ...d,
    id: `tpl_dudi_${i + 1}`,
  }));
  const sampleSiswa = buildSampleMasterSiswa('template').map((s, i) => ({
    ...s,
    id: `tpl_siswa_${i + 1}`,
  }));
  const computedSiswa = enrichMasterSiswa(sampleSiswa, settings);
  const computedDudi = enrichMitraDudi(sampleDudi, sampleSiswa);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildFormInputSheet(settings), 'Form_Input_PKL');
  XLSX.utils.book_append_sheet(wb, buildDatabasePklSheet(computedSiswa, true), 'Database_PKL');
  XLSX.utils.book_append_sheet(wb, buildDataDudiSheet(computedDudi, true), 'Data_DUDI');
  XLSX.utils.book_append_sheet(
    wb,
    buildDashboardRekapSheet(computedSiswa, settings, 'Template Resmi PantauVokasi'),
    'Dashboard_Rekap'
  );
  XLSX.utils.book_append_sheet(wb, buildPengaturanSheet(settings), 'Pengaturan_Referensi');

  XLSX.writeFile(wb, `Template_Database_PKL_PantauVokasi_${todayLocalISO()}.xlsx`);
}

export function exportLaporanExcel(params: {
  siswaRows: MasterSiswaComputed[];
  dudiRows: MitraDudiComputed[];
  settings: PklSettings;
  filterLabel?: string;
  maskPii?: boolean;
}): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildDashboardRekapSheet(params.siswaRows, params.settings, params.filterLabel),
    'Dashboard_Rekap'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildDatabasePklSheet(params.siswaRows, false, Boolean(params.maskPii)),
    'Database_PKL'
  );
  XLSX.utils.book_append_sheet(wb, buildDataDudiSheet(params.dudiRows, false), 'Data_DUDI');
  XLSX.utils.book_append_sheet(wb, buildPengaturanSheet(params.settings), 'Pengaturan_Referensi');

  XLSX.writeFile(wb, `Laporan_Rekap_PKL_PantauVokasi_${todayLocalISO()}.xlsx`);
}

export function exportBackupDatabaseExcel(params: {
  siswaRows: MasterSiswaComputed[];
  dudiRows: MitraDudiComputed[];
  settings: PklSettings;
}): string {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildDashboardRekapSheet(
      params.siswaRows,
      params.settings,
      'Backup Utuh Database PantauVokasi'
    ),
    'Dashboard_Rekap'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildDatabasePklSheet(params.siswaRows, false, false),
    'Database_PKL'
  );
  XLSX.utils.book_append_sheet(wb, buildDataDudiSheet(params.dudiRows, false), 'Data_DUDI');
  XLSX.utils.book_append_sheet(wb, buildPengaturanSheet(params.settings), 'Pengaturan_Referensi');

  const filename = `Backup_PantauVokasi_${todayLocalISO()}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

// --- Excel / CSV Import & Validation Engine ---

export interface ParsedSiswaImportRow {
  rowNumber: number;
  data: Omit<MasterSiswaPKL, 'id' | 'createdAt' | 'updatedAt'>;
  action: 'insert' | 'update' | 'skip_duplicate' | 'invalid';
  issues: string[];
}

export interface ParsedDudiImportRow {
  rowNumber: number;
  data: Omit<MitraDudi, 'id' | 'createdAt' | 'updatedAt'>;
  action: 'insert' | 'update' | 'skip_duplicate' | 'invalid';
  issues: string[];
}

export interface ExcelImportPreview {
  fileName: string;
  siswaRows: ParsedSiswaImportRow[];
  dudiRows: ParsedDudiImportRow[];
  globalErrors: string[];
}

function normKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function getField(row: Record<string, unknown>, candidates: string[]): unknown {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const nc = normKey(cand);
    const exact = keys.find((k) => normKey(k) === nc);
    if (exact !== undefined) return row[exact];
  }
  for (const cand of candidates) {
    const nc = normKey(cand);
    const partial = keys.find((k) => normKey(k).includes(nc));
    if (partial !== undefined) return row[partial];
  }
  return undefined;
}

function normalizeDateCell(raw: unknown): { value: string; valid: boolean } {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return { value: '', valid: true };
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const iso = `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
      return { value: iso, valid: Boolean(parseLocalDate(iso)) };
    }
    return { value: String(raw), valid: false };
  }
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return { value: s, valid: Boolean(parseLocalDate(s)) };
  }
  // Support DD/MM/YYYY or DD-MM-YYYY
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    return { value: iso, valid: Boolean(parseLocalDate(iso)) };
  }
  return { value: s, valid: false };
}

function toSafeInt(raw: unknown, fallback = 0): { num: number; valid: boolean } {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return { num: fallback, valid: true };
  }
  const n = Number(String(raw).replace(',', '.'));
  if (!Number.isFinite(n)) return { num: fallback, valid: false };
  return { num: Math.round(n), valid: true };
}

function toSafeScore(raw: unknown, fallback = 0): { num: number; valid: boolean } {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return { num: fallback, valid: true };
  }
  const n = Number(String(raw).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 100) return { num: fallback, valid: false };
  return { num: Number(n.toFixed(1)), valid: true };
}

function normalizeStatusPkl(raw: unknown): MasterStatusPkl {
  const val = String(raw || '').trim().toLowerCase();
  if (val.includes('persiap')) return 'Persiapan';
  if (val.includes('selesai')) return 'Selesai';
  if (val.includes('mundur') || val.includes('pindah')) return 'Mengundurkan Diri / Pindah';
  return 'Sedang Berjalan';
}

function normalizeStatusLaporan(raw: unknown): StatusLaporanPkl {
  const val = String(raw || '').trim().toLowerCase();
  if (val.includes('acc') || val.includes('setuju')) return 'Sudah ACC';
  if (val.includes('revisi')) return 'Revisi';
  return 'Belum Mengumpulkan';
}

function normalizeStatusSidang(raw: unknown): StatusSidangPkl {
  const val = String(raw || '').trim().toLowerCase();
  if (val.includes('sudah')) return 'Sudah Sidang';
  return 'Belum Sidang';
}

function normalizeStatusSertifikat(raw: unknown): StatusSertifikatPkl {
  const val = String(raw || '').trim().toLowerCase();
  if (val.includes('terima')) return 'Sudah Diterima Siswa';
  if (val.includes('proses') || val.includes('cetak')) return 'Proses Cetak';
  return 'Belum Terbit';
}

export async function parseAndValidateExcelUpload(params: {
  file: File;
  adminUid: string;
  existingSiswa: MasterSiswaPKL[];
  existingDudi: MitraDudi[];
  mode: 'append' | 'replace';
  settings: PklSettings;
}): Promise<ExcelImportPreview> {
  const globalErrors: string[] = [];
  const ext = params.file.name.split('.').pop()?.toLowerCase() || '';
  if (ext !== 'xlsx' && ext !== 'csv') {
    return {
      fileName: params.file.name,
      siswaRows: [],
      dudiRows: [],
      globalErrors: [
        'Format file ditolak demi keamanan. Hanya berkas .xlsx atau .csv yang diperbolehkan.',
      ],
    };
  }

  if (params.file.size > MAX_UPLOAD_BYTES) {
    return {
      fileName: params.file.name,
      siswaRows: [],
      dudiRows: [],
      globalErrors: ['Ukuran file melebihi batas maksimal 5 MB.'],
    };
  }

  const buffer = await params.file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  if (wb.SheetNames.length === 0) {
    return {
      fileName: params.file.name,
      siswaRows: [],
      dudiRows: [],
      globalErrors: ['File Excel tidak memiliki sheet yang dapat dibaca.'],
    };
  }

  const findSheet = (keywords: string[]) =>
    wb.SheetNames.find((name) =>
      keywords.some((kw) => normKey(name).includes(normKey(kw)))
    );

  let dudiSheetName = findSheet(['data dudi', 'mitra dudi', 'dudi']);
  let siswaSheetName = findSheet(['database pkl', 'data siswa', 'siswa pkl']);

  // Fallback for single-sheet XLSX or CSV uploads
  if (!siswaSheetName && !dudiSheetName) {
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const previewRows = XLSX.utils
      .sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' })
      .map(sanitizeParsedObjectKeys);
    if (previewRows.length > 0) {
      const sampleKeys = Object.keys(previewRows[0]).map(normKey);
      if (sampleKeys.some((k) => k.includes('kode du di') || k.includes('kuota siswa'))) {
        dudiSheetName = wb.SheetNames[0];
      } else {
        siswaSheetName = wb.SheetNames[0];
      }
    }
  }

  const readSafeField = (
    row: Record<string, unknown>,
    candidates: string[],
    maxLen: number,
    issues: string[],
    label: string
  ): string => {
    const val = getField(row, candidates);
    if (isSuspiciousFormulaInput(val)) {
      issues.push(`Karakter rumus/skrip tidak aman pada kolom ${label}`);
    }
    return sanitizeSafeText(val, maxLen);
  };

  const existingDudiCodes = new Set(
    params.existingDudi.map((d) => d.kodeDudi.trim().toLowerCase())
  );
  const seenDudiCodes = new Set<string>();
  const dudiLookupByName = new Map<string, { alamat: string; kontak: string }>();

  for (const d of params.existingDudi) {
    dudiLookupByName.set(d.namaPerusahaan.trim().toLowerCase(), {
      alamat: `${d.alamatLengkap}${d.kotaKabupaten ? `, ${d.kotaKabupaten}` : ''}`,
      kontak: `${d.namaPimpinanHrd}${d.noTelpPic ? ` · ${d.noTelpPic}` : ''}`,
    });
  }

  const dudiRows: ParsedDudiImportRow[] = [];
  if (dudiSheetName && wb.Sheets[dudiSheetName]) {
    const rawDudi = XLSX.utils
      .sheet_to_json<Record<string, unknown>>(wb.Sheets[dudiSheetName], { defval: '' })
      .map(sanitizeParsedObjectKeys);
    if (rawDudi.length > MAX_DUDI_CAPACITY) {
      globalErrors.push(
        `Jumlah baris Data DU/DI (${rawDudi.length}) melebihi kapasitas maksimal ${MAX_DUDI_CAPACITY} mitra.`
      );
    }

    rawDudi.slice(0, MAX_DUDI_CAPACITY).forEach((raw, idx) => {
      const rowNum = idx + 2;
      const issues: string[] = [];
      const kodeDudi = readSafeField(raw, ['Kode DU/DI', 'Kode DUDI', 'Kode'], 32, issues, 'Kode DU/DI');
      const namaPerusahaan = readSafeField(
        raw,
        ['Nama Perusahaan / Instansi', 'Nama Perusahaan'],
        160,
        issues,
        'Nama Perusahaan'
      );
      const programKeahlianRelevan = readSafeField(
        raw,
        ['Program Keahlian Relevan', 'Program Keahlian', 'Jurusan'],
        200,
        issues,
        'Program Keahlian'
      );
      const alamatLengkap = readSafeField(raw, ['Alamat Lengkap', 'Alamat'], 300, issues, 'Alamat');
      const kotaKabupaten = readSafeField(
        raw,
        ['Kota / Kabupaten', 'Kota', 'Kabupaten'],
        100,
        issues,
        'Kota/Kabupaten'
      );
      const namaPimpinanHrd = readSafeField(
        raw,
        ['Nama Pimpinan / HRD', 'Pimpinan', 'HRD'],
        120,
        issues,
        'Pimpinan/HRD'
      );
      const noTelpPic = readSafeField(
        raw,
        ['No. HP / Telp PIC', 'No HP PIC', 'Telepon'],
        60,
        issues,
        'No. Telp PIC'
      );
      const kuotaParsed = toSafeInt(getField(raw, ['Kuota Siswa', 'Kuota']), 5);
      const noParsed = toSafeInt(getField(raw, ['No']), idx + 1);
      const rawLat = getField(raw, ['Latitude', 'Lat']);
      const rawLng = getField(raw, ['Longitude', 'Lng', 'Long']);
      const parsedLat =
        rawLat !== undefined && String(rawLat).trim() !== ''
          ? Number(String(rawLat).replace(',', '.'))
          : null;
      const parsedLng =
        rawLng !== undefined && String(rawLng).trim() !== ''
          ? Number(String(rawLng).replace(',', '.'))
          : null;
      const radiusParsed = toSafeInt(
        getField(raw, ['Radius Toleransi (m)', 'Radius Toleransi', 'Radius']),
        100
      );

      if (!kodeDudi) issues.push('Kode DU/DI wajib diisi');
      if (!namaPerusahaan) issues.push('Nama Perusahaan wajib diisi');
      if (!kuotaParsed.valid || kuotaParsed.num < 0 || kuotaParsed.num > 1000) {
        issues.push('Kuota Siswa tidak valid (0-1000)');
      }
      if (parsedLat !== null && (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90)) {
        issues.push('Latitude tidak valid (-90 sampai 90)');
      }
      if (parsedLng !== null && (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180)) {
        issues.push('Longitude tidak valid (-180 sampai 180)');
      }

      const codeKey = kodeDudi.toLowerCase();
      if (codeKey && seenDudiCodes.has(codeKey)) {
        issues.push(`Duplikasi Kode DU/DI "${kodeDudi}" dalam file`);
      }
      if (codeKey) seenDudiCodes.add(codeKey);

      const existsInDb = Boolean(codeKey && existingDudiCodes.has(codeKey));
      let action: ParsedDudiImportRow['action'] = 'insert';
      if (issues.length > 0) {
        action = 'invalid';
      } else if (existsInDb) {
        action = params.mode === 'replace' ? 'update' : 'skip_duplicate';
        if (params.mode === 'append') {
          issues.push(`Kode "${kodeDudi}" sudah ada di database (dilewati pada mode Tambah)`);
        }
      }

      if (namaPerusahaan) {
        dudiLookupByName.set(namaPerusahaan.toLowerCase(), {
          alamat: `${alamatLengkap}${kotaKabupaten ? `, ${kotaKabupaten}` : ''}`,
          kontak: `${namaPimpinanHrd}${noTelpPic ? ` · ${noTelpPic}` : ''}`,
        });
      }

      dudiRows.push({
        rowNumber: rowNum,
        action,
        issues,
        data: {
          adminUid: params.adminUid,
          dudiUid: '',
          noUrut: Math.max(1, noParsed.num),
          kodeDudi,
          namaPerusahaan,
          programKeahlianRelevan: programKeahlianRelevan || 'Umum',
          alamatLengkap,
          kotaKabupaten,
          namaPimpinanHrd,
          noTelpPic,
          kuotaSiswa: Math.max(0, kuotaParsed.num),
          latitude: parsedLat !== null && Number.isFinite(parsedLat) ? parsedLat : null,
          longitude: parsedLng !== null && Number.isFinite(parsedLng) ? parsedLng : null,
          radiusToleransiMeter: Math.min(5000, Math.max(10, radiusParsed.num || 100)),
        },
      });
    });
  }

  const existingNisSet = new Set(
    params.existingSiswa.map((s) => s.nisNisn.trim().toLowerCase())
  );
  const seenNisInFile = new Set<string>();
  const siswaRows: ParsedSiswaImportRow[] = [];

  if (siswaSheetName && wb.Sheets[siswaSheetName]) {
    const rawSiswa = XLSX.utils
      .sheet_to_json<Record<string, unknown>>(wb.Sheets[siswaSheetName], { defval: '' })
      .map(sanitizeParsedObjectKeys);
    if (rawSiswa.length > MAX_SISWA_CAPACITY) {
      globalErrors.push(
        `Jumlah baris siswa (${rawSiswa.length}) melebihi kapasitas maksimal ${MAX_SISWA_CAPACITY} siswa.`
      );
    }

    rawSiswa.slice(0, MAX_SISWA_CAPACITY).forEach((raw, idx) => {
      const rowNum = idx + 2;
      const issues: string[] = [];

      const nisNisn = readSafeField(
        raw,
        ['NIS / NISN', 'NIS/NISN', 'NISN', 'NIS'],
        40,
        issues,
        'NIS/NISN'
      );
      const namaSiswa = readSafeField(
        raw,
        ['Nama Lengkap Siswa', 'Nama Siswa', 'Nama Lengkap'],
        120,
        issues,
        'Nama Siswa'
      );
      const kelas = readSafeField(raw, ['Kelas'], 40, issues, 'Kelas');
      const programKeahlian = readSafeField(
        raw,
        ['Program Keahlian', 'Jurusan'],
        100,
        issues,
        'Program Keahlian'
      );
      const konsentrasi = readSafeField(
        raw,
        ['Konsentrasi / Sub-Jurusan', 'Konsentrasi', 'Sub-Jurusan'],
        120,
        issues,
        'Konsentrasi'
      );
      const noHpSiswa = readSafeField(
        raw,
        ['No. HP / WhatsApp Siswa', 'No HP Siswa', 'WhatsApp Siswa'],
        40,
        issues,
        'No. HP Siswa'
      );
      const kontakOrtu = readSafeField(
        raw,
        ['Nama & No. HP Orang Tua/Wali', 'Orang Tua', 'Wali'],
        160,
        issues,
        'Kontak Orang Tua'
      );
      const namaPerusahaan = readSafeField(
        raw,
        ['Nama Perusahaan / Instansi', 'Nama Perusahaan', 'DUDI'],
        160,
        issues,
        'Nama Perusahaan'
      );
      let alamatDudi = readSafeField(
        raw,
        ['Alamat DU/DI', 'Alamat DUDI'],
        300,
        issues,
        'Alamat DU/DI'
      );
      let kontakHrdDudi = readSafeField(
        raw,
        ['Kontak HRD / PIC DU/DI', 'Kontak HRD', 'PIC DUDI'],
        160,
        issues,
        'Kontak HRD'
      );
      const guruPembimbing = readSafeField(
        raw,
        ['Guru Pembimbing Sekolah', 'Guru Pembimbing'],
        120,
        issues,
        'Guru Pembimbing'
      );
      const instrukturLapangan = readSafeField(
        raw,
        ['Instruktur Lapangan (DU/DI)', 'Instruktur Lapangan'],
        120,
        issues,
        'Instruktur Lapangan'
      );

      if (namaPerusahaan && (!alamatDudi || !kontakHrdDudi)) {
        const refDudi = dudiLookupByName.get(namaPerusahaan.toLowerCase());
        if (refDudi) {
          if (!alamatDudi) alamatDudi = refDudi.alamat;
          if (!kontakHrdDudi) kontakHrdDudi = refDudi.kontak;
        }
      }

      const tglMulai = normalizeDateCell(getField(raw, ['Tanggal Mulai']));
      const tglSelesai = normalizeDateCell(getField(raw, ['Tanggal Selesai']));
      const tglMonitoring = normalizeDateCell(
        getField(raw, ['Tgl Monitoring Terakhir', 'Tanggal Monitoring'])
      );

      if (!tglMulai.valid) issues.push(`Format Tanggal Mulai tidak valid (${tglMulai.value})`);
      if (!tglSelesai.valid) issues.push(`Format Tanggal Selesai tidak valid (${tglSelesai.value})`);
      if (!tglMonitoring.valid) {
        issues.push(`Format Tgl Monitoring tidak valid (${tglMonitoring.value})`);
      }
      if (tglMulai.valid && tglSelesai.valid && tglMulai.value && tglSelesai.value && tglSelesai.value < tglMulai.value) {
        issues.push('Tanggal Selesai lebih awal daripada Tanggal Mulai');
      }

      const noParsed = toSafeInt(getField(raw, ['No']), idx + 1);
      const hadirParsed = toSafeInt(getField(raw, ['Hadir (Hari)', 'Hadir']), 0);
      const sakitParsed = toSafeInt(getField(raw, ['Sakit (Hari)', 'Sakit']), 0);
      const izinParsed = toSafeInt(getField(raw, ['Izin (Hari)', 'Izin']), 0);
      const alpaParsed = toSafeInt(getField(raw, ['Alpa (Hari)', 'Alpa']), 0);
      const nilaiDudiParsed = toSafeScore(getField(raw, ['Nilai DU/DI', 'Nilai DUDI']), 0);
      const nilaiSekolahParsed = toSafeScore(getField(raw, ['Nilai Sekolah']), 0);
      const catatanMasalah = readSafeField(
        raw,
        ['Catatan Masalah / Kendala', 'Catatan Masalah'],
        600,
        issues,
        'Catatan Masalah'
      );

      if (!nisNisn || nisNisn.length < 2) issues.push('Kolom NIS/NISN wajib diisi');
      if (!namaSiswa || namaSiswa.length < 2) issues.push('Kolom Nama Lengkap Siswa wajib diisi');
      if (!kelas) issues.push('Kolom Kelas wajib diisi');
      if (!programKeahlian) issues.push('Kolom Program Keahlian wajib diisi');
      if (!hadirParsed.valid || !sakitParsed.valid || !izinParsed.valid || !alpaParsed.valid) {
        issues.push('Rekap kehadiran harus berupa angka >= 0');
      }
      if (!nilaiDudiParsed.valid || !nilaiSekolahParsed.valid) {
        issues.push('Nilai DU/DI dan Nilai Sekolah harus rentang 0-100');
      }

      const nisKey = nisNisn.toLowerCase();
      if (nisKey && seenNisInFile.has(nisKey)) {
        issues.push(`Duplikasi NIS/NISN "${nisNisn}" di dalam file Excel`);
      }
      if (nisKey) seenNisInFile.add(nisKey);

      const existsInDb = Boolean(nisKey && existingNisSet.has(nisKey));
      let action: ParsedSiswaImportRow['action'] = 'insert';
      if (issues.length > 0) {
        action = 'invalid';
      } else if (existsInDb) {
        action = params.mode === 'replace' ? 'update' : 'skip_duplicate';
        if (params.mode === 'append') {
          issues.push(`NIS/NISN "${nisNisn}" sudah ada di database (dilewati pada mode Tambah)`);
        }
      }

      siswaRows.push({
        rowNumber: rowNum,
        action,
        issues,
        data: {
          adminUid: params.adminUid,
          siswaUid: '',
          guruUid: '',
          dudiUid: '',
          noUrut: Math.max(1, noParsed.num),
          nisNisn,
          namaSiswa,
          kelas: kelas || '-',
          programKeahlian,
          konsentrasi,
          noHpSiswa,
          kontakOrtu,
          namaPerusahaan,
          alamatDudi,
          kontakHrdDudi,
          guruPembimbing,
          instrukturLapangan,
          tanggalMulai: tglMulai.valid ? tglMulai.value : '',
          tanggalSelesai: tglSelesai.valid ? tglSelesai.value : '',
          statusPkl: normalizeStatusPkl(getField(raw, ['Status PKL'])),
          hadir: Math.max(0, hadirParsed.num),
          sakit: Math.max(0, sakitParsed.num),
          izin: Math.max(0, izinParsed.num),
          alpa: Math.max(0, alpaParsed.num),
          tglMonitoringTerakhir: tglMonitoring.valid ? tglMonitoring.value : '',
          catatanMasalah,
          statusLaporan: normalizeStatusLaporan(getField(raw, ['Status Laporan PKL', 'Status Laporan'])),
          statusSidang: normalizeStatusSidang(getField(raw, ['Status Sidang / Presentasi', 'Status Sidang'])),
          nilaiDudi: nilaiDudiParsed.num,
          nilaiSekolah: nilaiSekolahParsed.num,
          statusSertifikat: normalizeStatusSertifikat(
            getField(raw, ['Status Sertifikat PKL', 'Status Sertifikat'])
          ),
        },
      });
    });
  }

  if (siswaRows.length === 0 && dudiRows.length === 0 && globalErrors.length === 0) {
    globalErrors.push('Tidak ditemukan baris data pada sheet Database_PKL maupun Data_DUDI.');
  }

  return {
    fileName: params.file.name,
    siswaRows,
    dudiRows,
    globalErrors,
  };
}
