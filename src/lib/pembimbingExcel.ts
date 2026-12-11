import * as XLSX from 'xlsx';
import { normalizePersonName } from './masterRegistry';
import { MAX_UPLOAD_BYTES } from './pklExcel';
import { todayLocalISO } from './pklService';
import {
  isSuspiciousFormulaInput,
  sanitizeParsedObjectKeys,
  sanitizeSafeText,
  sanitizeSpreadsheetExportCell,
} from './security';
import type {
  DudiProfile,
  GuruProfile,
  KuotaJurusanItem,
  MitraDudi,
  UserAuth,
  UserRole,
} from '../types/pkl';

// ============================================================================
// HEADERS & CONSTANTS
// ============================================================================

export const GURU_TEMPLATE_HEADERS = [
  'Nama Lengkap Guru',
  'NIP/NUPTK',
  'Bidang Keahlian/Jurusan',
  'Nomor Kontak/WhatsApp',
  'Email Akun Guru (Opsional)',
  'Jabatan Pembimbing',
  'Kuota Bimbingan',
] as const;

export const DUDI_TEMPLATE_HEADERS = [
  'Nama Pembimbing Industri',
  'Jabatan di Perusahaan',
  'Instansi Perusahaan/DUDI',
  'Bidang Usaha',
  'Alamat Lengkap',
  'Kota/Kabupaten',
  'Nomor Kontak/WhatsApp',
  'Email Pembimbing DUDI (Opsional)',
  'Kuota Penerimaan Mitra & Jurusan',
] as const;

const ROLE_LABELS: Record<UserRole, string> = {
  siswa: 'Siswa PKL',
  guru: 'Guru Pembimbing',
  dudi: 'Pembimbing Industri / DUDI',
  admin: 'Admin Sekolah',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ============================================================================
// SHARED SANITIZATION & PARSING HELPERS
// ============================================================================

function normHeaderKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizePhoneKey(val: unknown): string {
  return String(val ?? '').trim();
}

function normalizeUniqueNip(nip: string): string {
  return nip.trim().toLowerCase().replace(/\s+/g, '');
}

function validatePhoneNumber(
  raw: string,
  issues: string[],
  label: string
): string {
  const clean = sanitizeSafeText(raw, 40);
  if (!clean) return '';
  const digits = clean.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 16) {
    issues.push(`${label} harus terdiri dari 8–16 digit angka (contoh: 6281234567890)`);
  }
  return clean;
}

function readRowCell(
  row: Record<string, unknown>,
  candidates: string[]
): { raw: unknown; matched: boolean } {
  const keys = Object.keys(row);
  for (const cand of candidates) {
    const nc = normHeaderKey(cand);
    const exact = keys.find((k) => normHeaderKey(k) === nc);
    if (exact !== undefined) return { raw: row[exact], matched: true };
  }
  for (const cand of candidates) {
    const nc = normHeaderKey(cand);
    const partial = keys.find((k) => normHeaderKey(k).includes(nc));
    if (partial !== undefined) return { raw: row[partial], matched: true };
  }
  return { raw: undefined, matched: false };
}

function readSafeCellText(
  row: Record<string, unknown>,
  candidates: string[],
  maxLen: number,
  issues: string[],
  label: string
): string {
  const { raw } = readRowCell(row, candidates);
  if (isSuspiciousFormulaInput(raw)) {
    issues.push(`Karakter formula/skrip tidak aman pada kolom ${label}`);
  }
  return sanitizeSafeText(raw, maxLen);
}

function validateSpreadsheetFile(file: File): string[] {
  const errors: string[] = [];
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext !== 'xlsx' && ext !== 'xls') {
    errors.push(
      'Format file tidak didukung. Hanya berkas Excel (.xlsx atau .xls) yang diperbolehkan.'
    );
  }
  if (file.size === 0) {
    errors.push('File Excel kosong (0 byte).');
  } else if (file.size > MAX_UPLOAD_BYTES) {
    errors.push('Ukuran file melebihi batas maksimal 5 MB.');
  }
  return errors;
}

function extractSheetHeaderKeys(sheet: XLSX.WorkSheet): string[] {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  const firstRow = rows[0];
  if (!Array.isArray(firstRow)) return [];
  return firstRow.map((cell) => normHeaderKey(String(cell ?? ''))).filter(Boolean);
}

function isCompletelyBlankRow(raw: Record<string, unknown>): boolean {
  return Object.values(raw).every((v) => String(v ?? '').trim() === '');
}

function formatKuotaMitraSummary(
  kuotaSiswa?: number,
  kuotaJurusanList?: KuotaJurusanItem[]
): string {
  const hasList = Array.isArray(kuotaJurusanList) && kuotaJurusanList.length > 0;
  const total = typeof kuotaSiswa === 'number' && kuotaSiswa > 0 ? kuotaSiswa : 0;
  if (hasList) {
    const breakdown = kuotaJurusanList!
      .map((item) => `${item.jurusan}: ${item.kuota}`)
      .join(', ');
    return total > 0 ? `Total: ${total} | ${breakdown}` : breakdown;
  }
  return total > 0 ? `Total: ${total}` : '-';
}

export function parseKuotaJurusanCell(raw: unknown): {
  kuotaSiswa: number;
  kuotaJurusanList: KuotaJurusanItem[];
  hasExplicitValue: boolean;
  error?: string;
} {
  const text = sanitizeSafeText(raw, 400);
  if (!text || text === '-') {
    return { kuotaSiswa: 5, kuotaJurusanList: [], hasExplicitValue: false };
  }

  // Case 1: Pure number e.g. "12"
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    if (n < 0 || n > 1000) {
      return {
        kuotaSiswa: 5,
        kuotaJurusanList: [],
        hasExplicitValue: true,
        error: 'Kuota penerimaan harus bernilai antara 0 sampai 1000.',
      };
    }
    return { kuotaSiswa: n, kuotaJurusanList: [], hasExplicitValue: true };
  }

  let explicitTotal: number | null = null;
  let breakdownPart = text;

  // Support "Total: 10 | RPL: 4, TKJ: 6" or "Total 10"
  const pipeSplit = text.split('|').map((s) => s.trim()).filter(Boolean);
  if (pipeSplit.length >= 1 && /^total\b/i.test(pipeSplit[0])) {
    const totalMatch = /^total\s*[:=]?\s*(\d+)$/i.exec(pipeSplit[0]);
    if (!totalMatch) {
      return {
        kuotaSiswa: 5,
        kuotaJurusanList: [],
        hasExplicitValue: true,
        error: 'Format Total Kuota tidak valid (contoh: "Total: 8 | RPL: 4, TKJ: 4").',
      };
    }
    explicitTotal = Number(totalMatch[1]);
    breakdownPart = pipeSplit.slice(1).join(', ');
  } else {
    // Support "10 (RPL: 4, TKJ: 6)"
    const parenMatch = /^(\d+)\s*\(([^)]+)\)$/.exec(text);
    if (parenMatch) {
      explicitTotal = Number(parenMatch[1]);
      breakdownPart = parenMatch[2];
    }
  }

  const parsedJurusan: KuotaJurusanItem[] = [];
  if (breakdownPart) {
    const segments = breakdownPart
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    for (const seg of segments) {
      // Match "Jurusan: 4", "Jurusan = 4", or "Jurusan (4)"
      const colonMatch = /^(.+?)\s*[:=]\s*(\d+)$/.exec(seg);
      const parenSegMatch = /^(.+?)\s*\((\d+)\)$/.exec(seg);
      const m = colonMatch || parenSegMatch;
      if (!m) {
        return {
          kuotaSiswa: 5,
          kuotaJurusanList: [],
          hasExplicitValue: true,
          error:
            'Format Kuota Penerimaan & Jurusan tidak dikenali. Gunakan angka (mis. 8) atau "Total: 8 | RPL: 4, TKJ: 4".',
        };
      }
      const jurusanName = sanitizeSafeText(m[1], 100);
      const qty = Number(m[2]);
      if (!jurusanName || !Number.isFinite(qty) || qty < 0 || qty > 500) {
        return {
          kuotaSiswa: 5,
          kuotaJurusanList: [],
          hasExplicitValue: true,
          error: `Kuota jurusan "${seg}" harus berupa angka 0–500.`,
        };
      }
      parsedJurusan.push({ jurusan: jurusanName, kuota: Math.round(qty) });
    }
  }

  if (parsedJurusan.length > 20) {
    return {
      kuotaSiswa: 5,
      kuotaJurusanList: [],
      hasExplicitValue: true,
      error: 'Maksimal 20 rincian jurusan per mitra DU/DI.',
    };
  }

  const sumJurusan = parsedJurusan.reduce((acc, item) => acc + item.kuota, 0);
  const finalTotal = explicitTotal !== null ? explicitTotal : sumJurusan;

  if (finalTotal < 0 || finalTotal > 1000) {
    return {
      kuotaSiswa: 5,
      kuotaJurusanList: [],
      hasExplicitValue: true,
      error: 'Total kuota penerimaan mitra harus antara 0–1000.',
    };
  }

  if (explicitTotal !== null && sumJurusan > explicitTotal) {
    return {
      kuotaSiswa: 5,
      kuotaJurusanList: [],
      hasExplicitValue: true,
      error: `Jumlah rincian jurusan (${sumJurusan}) melebihi total kuota (${explicitTotal}).`,
    };
  }

  return {
    kuotaSiswa: Math.round(finalTotal),
    kuotaJurusanList: parsedJurusan,
    hasExplicitValue: true,
  };
}

// ============================================================================
// 1. DOWNLOAD TEMPLATE (.XLSX)
// ============================================================================

export function downloadGuruTemplateExcel(): string {
  const wb = XLSX.utils.book_new();

  const templateRows: (string | number)[][] = [
    [...GURU_TEMPLATE_HEADERS],
    [
      'Drs. Hendra Wijaya, M.Pd.',
      '198504122010011008',
      'Rekayasa Perangkat Lunak',
      '6281220401101',
      'hendra.wijaya@guru.smkvokasi.sch.id',
      'Koordinator Pokja PKL',
      15,
    ],
  ];

  const wsData = XLSX.utils.aoa_to_sheet(templateRows);
  wsData['!cols'] = [
    { wch: 28 },
    { wch: 22 },
    { wch: 28 },
    { wch: 22 },
    { wch: 32 },
    { wch: 24 },
    { wch: 16 },
  ];

  const notesRows: string[][] = [
    ['PANDUAN PENGISIAN TEMPLATE DATA GURU PEMBIMBING - PANTAUVOKASI', '', ''],
    ['Kolom', 'Status', 'Ketentuan & Contoh Format Pengisian'],
    [
      'Nama Lengkap Guru',
      'WAJIB',
      'Nama lengkap beserta gelar (2–120 karakter). Contoh: Drs. Hendra Wijaya, M.Pd.',
    ],
    [
      'NIP/NUPTK',
      'WAJIB (Kunci Unik)',
      'Nomor NIP/NUPTK minimal 4 karakter, tanpa tanda kutip berlebih. Digunakan sebagai kunci utama sync/update.',
    ],
    [
      'Bidang Keahlian/Jurusan',
      'WAJIB',
      'Konsentrasi/jurusan yang dibimbing (2–120 karakter). Contoh: Rekayasa Perangkat Lunak.',
    ],
    [
      'Nomor Kontak/WhatsApp',
      'Disarankan',
      'Gunakan format internasional 628xxx (tanpa + atau spasi) agar angka nol tidak terpotong Excel. Contoh: 6281220401101.',
    ],
    [
      'Email Akun Guru (Opsional)',
      'Opsional (Kunci Cadangan)',
      'Email Google/sekolah milik guru. Jika kosong saat tambah baru, sistem membuat email internal otomatis. Satu email hanya berlaku untuk 1 peran.',
    ],
    [
      'Jabatan Pembimbing',
      'WAJIB',
      'Jabatan tugas pembimbingan (2–100 karakter). Contoh: Guru Pembimbing PKL / Koordinator Pokja.',
    ],
    [
      'Kuota Bimbingan',
      'WAJIB (Angka 1–100)',
      'Bilangan bulat batas maksimal siswa bimbingan per periode (1–100). Contoh: 15.',
    ],
  ];

  const wsGuide = XLSX.utils.aoa_to_sheet(notesRows);
  wsGuide['!cols'] = [{ wch: 28 }, { wch: 22 }, { wch: 76 }];

  XLSX.utils.book_append_sheet(wb, wsData, 'Data_Guru_Pembimbing');
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan_Format');

  const filename = `Template_Guru_Pembimbing_PantauVokasi.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function downloadDudiTemplateExcel(): string {
  const wb = XLSX.utils.book_new();

  const templateRows: (string | number)[][] = [
    [...DUDI_TEMPLATE_HEADERS],
    [
      'Rina Kurniawati, S.Kom.',
      'Engineering Lead / HRD PIC',
      'PT Nusantara Digital Solusi',
      'Pengembangan Perangkat Lunak',
      'Jl. Soekarno Hatta No. 245, Kec. Buahbatu',
      'Bandung',
      '6281290112201',
      'rina.kurniawati@nusantaradigital.co.id',
      'Total: 8 | Rekayasa Perangkat Lunak: 4, Teknik Komputer dan Jaringan: 4',
    ],
  ];

  const wsData = XLSX.utils.aoa_to_sheet(templateRows);
  wsData['!cols'] = [
    { wch: 26 },
    { wch: 24 },
    { wch: 28 },
    { wch: 28 },
    { wch: 36 },
    { wch: 18 },
    { wch: 22 },
    { wch: 32 },
    { wch: 52 },
  ];

  const notesRows: string[][] = [
    ['PANDUAN PENGISIAN TEMPLATE MITRA DU/DI & INSTRUKTUR - PANTAUVOKASI', '', ''],
    ['Kolom', 'Status', 'Ketentuan & Contoh Format Pengisian'],
    [
      'Nama Pembimbing Industri',
      'WAJIB (Kunci Gabungan)',
      'Nama lengkap instruktur/pembimbing di perusahaan (2–120 karakter). Contoh: Rina Kurniawati, S.Kom.',
    ],
    [
      'Jabatan di Perusahaan',
      'WAJIB',
      'Posisi/jabatan instruktur di industri (2–100 karakter). Contoh: Supervisor Produksi / HRD PIC.',
    ],
    [
      'Instansi Perusahaan/DUDI',
      'WAJIB (Kunci Gabungan)',
      'Nama resmi perusahaan/instansi mitra PKL (2–140 karakter). Kombinasi Perusahaan + Nama Instruktur menjadi kunci unik sync.',
    ],
    [
      'Bidang Usaha',
      'WAJIB',
      'Sektor industri perusahaan (2–120 karakter). Contoh: Pengembangan Perangkat Lunak / Otomotif.',
    ],
    [
      'Alamat Lengkap',
      'WAJIB',
      'Alamat jalan/lokasi perusahaan untuk sinkronisasi direktori Mitra DU/DI (5–300 karakter).',
    ],
    [
      'Kota/Kabupaten',
      'WAJIB',
      'Nama kota atau kabupaten lokasi DU/DI (2–80 karakter). Contoh: Bandung.',
    ],
    [
      'Nomor Kontak/WhatsApp',
      'Disarankan',
      'Gunakan format 628xxx (tanpa + atau spasi) agar angka tidak terpotong Excel. Contoh: 6281290112201.',
    ],
    [
      'Email Pembimbing DUDI (Opsional)',
      'Opsional',
      'Email akun pembimbing industri. Jika dikosongkan saat data baru, email internal dibuat otomatis. Satu email hanya untuk 1 peran.',
    ],
    [
      'Kuota Penerimaan Mitra & Jurusan',
      'Disarankan',
      'Format: "Total: 8 | Jurusan A: 4, Jurusan B: 4" atau cukup angka total seperti "8" atau "RPL: 4, TKJ: 4".',
    ],
  ];

  const wsGuide = XLSX.utils.aoa_to_sheet(notesRows);
  wsGuide['!cols'] = [{ wch: 32 }, { wch: 24 }, { wch: 76 }];

  XLSX.utils.book_append_sheet(wb, wsData, 'Mitra_DUDI_Instruktur');
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan_Format');

  const filename = `Template_Mitra_DUDI_Instruktur_PantauVokasi.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

// ============================================================================
// 2. EXPORT FILTERED DATA (.XLSX)
// ============================================================================

export interface GuruExcelExportRow {
  fullName: string;
  nip: string;
  bidangKeahlian: string;
  noKontak: string;
  email: string;
  jabatan: string;
  kuotaMaksimal: number;
  studentCount: number;
  companies: string[];
}

export function exportGuruPembimbingExcel(rows: GuruExcelExportRow[]): string {
  const wb = XLSX.utils.book_new();
  const aoa: (string | number)[][] = [
    [
      ...GURU_TEMPLATE_HEADERS,
      'Siswa Bimbingan Aktif',
      'Instansi / Perusahaan DUDI Binaan',
    ],
  ];

  rows.forEach((r) => {
    aoa.push([
      sanitizeSpreadsheetExportCell(r.fullName),
      sanitizeSpreadsheetExportCell(r.nip),
      sanitizeSpreadsheetExportCell(r.bidangKeahlian),
      sanitizeSpreadsheetExportCell(r.noKontak || ''),
      sanitizeSpreadsheetExportCell(r.email || ''),
      sanitizeSpreadsheetExportCell(r.jabatan),
      r.kuotaMaksimal,
      r.studentCount,
      sanitizeSpreadsheetExportCell(
        r.companies.length > 0 ? r.companies.join(', ') : '-'
      ),
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 28 },
    { wch: 22 },
    { wch: 28 },
    { wch: 20 },
    { wch: 30 },
    { wch: 24 },
    { wch: 16 },
    { wch: 20 },
    { wch: 36 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Data_Guru_Pembimbing');
  const filename = `Data_Guru_Pembimbing_PantauVokasi_${todayLocalISO()}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export interface DudiExcelExportRow {
  namaPembimbing: string;
  jabatan: string;
  namaPerusahaan: string;
  bidangUsaha: string;
  alamatLengkap: string;
  kota: string;
  noKontak: string;
  email: string;
  kuotaSiswa?: number;
  kuotaJurusanList?: KuotaJurusanItem[];
  studentCount: number;
}

export function exportDudiInstrukturExcel(rows: DudiExcelExportRow[]): string {
  const wb = XLSX.utils.book_new();
  const aoa: (string | number)[][] = [
    [...DUDI_TEMPLATE_HEADERS, 'Siswa Magang Terploting'],
  ];

  rows.forEach((r) => {
    aoa.push([
      sanitizeSpreadsheetExportCell(r.namaPembimbing),
      sanitizeSpreadsheetExportCell(r.jabatan),
      sanitizeSpreadsheetExportCell(r.namaPerusahaan),
      sanitizeSpreadsheetExportCell(r.bidangUsaha),
      sanitizeSpreadsheetExportCell(r.alamatLengkap || '-'),
      sanitizeSpreadsheetExportCell(r.kota),
      sanitizeSpreadsheetExportCell(r.noKontak || ''),
      sanitizeSpreadsheetExportCell(r.email || ''),
      sanitizeSpreadsheetExportCell(
        formatKuotaMitraSummary(r.kuotaSiswa, r.kuotaJurusanList)
      ),
      r.studentCount,
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 26 },
    { wch: 24 },
    { wch: 28 },
    { wch: 26 },
    { wch: 36 },
    { wch: 18 },
    { wch: 20 },
    { wch: 30 },
    { wch: 46 },
    { wch: 22 },
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Mitra_DUDI_Instruktur');
  const filename = `Mitra_DUDI_Instruktur_PantauVokasi_${todayLocalISO()}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

// ============================================================================
// 3. IMPORT / SYNC PARSERS & VALIDATORS (.XLSX / .XLS)
// ============================================================================

export interface ParsedGuruSyncRow {
  rowNumber: number;
  action: 'insert' | 'update' | 'invalid';
  issues: string[];
  matchedProfileId?: string;
  matchedUid?: string;
  data: {
    fullName: string;
    nip: string;
    bidangKeahlian: string;
    noKontak: string;
    email: string;
    jabatan: string;
    kuotaMaksimal: number;
  };
}

export interface GuruExcelImportPreview {
  fileName: string;
  rows: ParsedGuruSyncRow[];
  globalErrors: string[];
}

export async function parseGuruExcelUpload(params: {
  file: File;
  existingGurus: GuruProfile[];
  existingUsers: UserAuth[];
}): Promise<GuruExcelImportPreview> {
  const fileErrors = validateSpreadsheetFile(params.file);
  if (fileErrors.length > 0) {
    return { fileName: params.file.name, rows: [], globalErrors: fileErrors };
  }

  let wb: XLSX.WorkBook;
  try {
    const buffer = await params.file.arrayBuffer();
    wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  } catch {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: [
        'Gagal membaca isi file Excel. Pastikan file berformat .xlsx atau .xls yang valid dan tidak terenkripsi.',
      ],
    };
  }

  if (wb.SheetNames.length === 0) {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: ['File Excel tidak memiliki sheet yang dapat dibaca.'],
    };
  }

  const targetSheetName =
    wb.SheetNames.find((name) => {
      const n = normHeaderKey(name);
      return n.includes('guru') && !n.includes('panduan');
    }) ||
    wb.SheetNames.find((name) => !normHeaderKey(name).includes('panduan')) ||
    wb.SheetNames[0];

  const sheet = wb.Sheets[targetSheetName];
  if (!sheet) {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: ['Sheet Data Guru Pembimbing tidak ditemukan dalam file Excel.'],
    };
  }

  const headerKeys = extractSheetHeaderKeys(sheet);
  const hasGuruHeaders =
    headerKeys.some((h) => h.includes('nama') && h.includes('guru')) &&
    headerKeys.some((h) => h.includes('nip') || h.includes('nuptk'));

  if (!hasGuruHeaders) {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: [
        'Header kolom tidak sesuai template Data Guru Pembimbing. Wajib memiliki kolom "Nama Lengkap Guru" dan "NIP/NUPTK".',
      ],
    };
  }

  const rawRows = XLSX.utils
    .sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
    .map(sanitizeParsedObjectKeys)
    .filter((r) => !isCompletelyBlankRow(r));

  if (rawRows.length === 0) {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: ['File Excel tidak berisi baris data guru untuk diproses.'],
    };
  }

  if (rawRows.length > 500) {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: ['Jumlah baris melebihi batas maksimal 500 data per unggahan.'],
    };
  }

  // Index existing Guru profiles & Users
  const userByUid = new Map<string, UserAuth>();
  const userByEmail = new Map<string, UserAuth>();
  params.existingUsers.forEach((u) => {
    userByUid.set(u.uid, u);
    if (u.email) userByEmail.set(u.email.trim().toLowerCase(), u);
  });

  const guruByNip = new Map<string, GuruProfile>();
  const guruByEmail = new Map<string, GuruProfile>();
  params.existingGurus.forEach((g) => {
    const nipKey = normalizeUniqueNip(g.nip);
    if (nipKey) guruByNip.set(nipKey, g);
    const linkedEmail = userByUid.get(g.uid)?.email?.trim().toLowerCase();
    if (linkedEmail) guruByEmail.set(linkedEmail, g);
  });

  const seenNips = new Set<string>();
  const seenEmails = new Set<string>();
  const rows: ParsedGuruSyncRow[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const issues: string[] = [];

    const fullName = readSafeCellText(
      raw,
      ['Nama Lengkap Guru', 'Nama Guru', 'Nama Lengkap'],
      120,
      issues,
      'Nama Lengkap Guru'
    );
    const nip = readSafeCellText(
      raw,
      ['NIP/NUPTK', 'NIP NUPTK', 'NIP', 'NUPTK'],
      40,
      issues,
      'NIP/NUPTK'
    );
    const bidangKeahlian = readSafeCellText(
      raw,
      ['Bidang Keahlian/Jurusan', 'Bidang Keahlian Jurusan', 'Bidang Keahlian', 'Jurusan'],
      120,
      issues,
      'Bidang Keahlian/Jurusan'
    );
    const rawKontak = readSafeCellText(
      raw,
      ['Nomor Kontak/WhatsApp', 'Nomor Kontak WhatsApp', 'Nomor Kontak', 'No HP', 'WhatsApp'],
      40,
      issues,
      'Nomor Kontak/WhatsApp'
    );
    const noKontak = validatePhoneNumber(
      normalizePhoneKey(rawKontak),
      issues,
      'Nomor Kontak/WhatsApp'
    );
    const rawEmail = readSafeCellText(
      raw,
      ['Email Akun Guru (Opsional)', 'Email Akun Guru', 'Email'],
      200,
      issues,
      'Email Akun Guru'
    ).toLowerCase();
    const jabatan = readSafeCellText(
      raw,
      ['Jabatan Pembimbing', 'Jabatan'],
      100,
      issues,
      'Jabatan Pembimbing'
    );

    const kuotaCell = readRowCell(raw, ['Kuota Bimbingan', 'Kuota Maksimal', 'Kuota']);
    const kuotaStr = String(kuotaCell.raw ?? '').trim();
    let kuotaMaksimal = 15;
    if (kuotaStr === '') {
      issues.push('Kolom Kuota Bimbingan wajib diisi (angka 1–100)');
    } else {
      const parsedKuota = Number(kuotaStr.replace(',', '.'));
      if (!Number.isFinite(parsedKuota) || parsedKuota < 1 || parsedKuota > 100) {
        issues.push('Kuota Bimbingan harus berupa angka 1–100');
      } else {
        kuotaMaksimal = Math.round(parsedKuota);
      }
    }

    if (!fullName || fullName.length < 2) {
      issues.push('Kolom Nama Lengkap Guru wajib diisi (minimal 2 karakter)');
    }
    if (!nip || nip.length < 4) {
      issues.push('Kolom NIP/NUPTK wajib diisi (minimal 4 karakter)');
    }
    if (!bidangKeahlian || bidangKeahlian.length < 2) {
      issues.push('Kolom Bidang Keahlian/Jurusan wajib diisi');
    }
    if (!jabatan || jabatan.length < 2) {
      issues.push('Kolom Jabatan Pembimbing wajib diisi');
    }
    if (rawEmail && !EMAIL_RE.test(rawEmail)) {
      issues.push('Format Email Akun Guru tidak valid');
    }

    const nipKey = normalizeUniqueNip(nip);
    if (nipKey) {
      if (seenNips.has(nipKey)) {
        issues.push(`Duplikasi NIP/NUPTK "${nip}" di dalam file Excel`);
      }
      seenNips.add(nipKey);
    }

    if (rawEmail) {
      if (seenEmails.has(rawEmail)) {
        issues.push(`Duplikasi Email "${rawEmail}" di dalam file Excel`);
      }
      seenEmails.add(rawEmail);

      const userCollision = userByEmail.get(rawEmail);
      if (
        userCollision &&
        userCollision.role &&
        userCollision.role !== 'unassigned' &&
        userCollision.role !== 'guru'
      ) {
        issues.push(
          `Email "${rawEmail}" sudah terdaftar pada peran ${ROLE_LABELS[userCollision.role]}`
        );
      }
    }

    const existingByNip = nipKey ? guruByNip.get(nipKey) : undefined;
    const existingByEmail = rawEmail ? guruByEmail.get(rawEmail) : undefined;
    const matchedProfile = existingByNip || existingByEmail;

    let action: ParsedGuruSyncRow['action'] = 'insert';
    if (issues.length > 0) {
      action = 'invalid';
    } else if (matchedProfile) {
      action = 'update';
    }

    rows.push({
      rowNumber,
      action,
      issues,
      matchedProfileId: matchedProfile?.id,
      matchedUid: matchedProfile?.uid,
      data: {
        fullName,
        nip,
        bidangKeahlian,
        noKontak,
        email: rawEmail,
        jabatan,
        kuotaMaksimal,
      },
    });
  });

  return { fileName: params.file.name, rows, globalErrors: [] };
}

export interface ParsedDudiSyncRow {
  rowNumber: number;
  action: 'insert' | 'update' | 'invalid';
  issues: string[];
  matchedProfileId?: string;
  matchedUid?: string;
  matchedMitraId?: string;
  data: {
    namaPembimbing: string;
    jabatan: string;
    namaPerusahaan: string;
    bidangUsaha: string;
    alamatLengkap: string;
    kota: string;
    noKontak: string;
    email: string;
    kuotaSiswa: number;
    kuotaJurusanList: KuotaJurusanItem[];
    hasExplicitKuota: boolean;
  };
}

export interface DudiExcelImportPreview {
  fileName: string;
  rows: ParsedDudiSyncRow[];
  globalErrors: string[];
}

export async function parseDudiExcelUpload(params: {
  file: File;
  existingDudis: DudiProfile[];
  existingMitraDudi: MitraDudi[];
  existingUsers: UserAuth[];
}): Promise<DudiExcelImportPreview> {
  const fileErrors = validateSpreadsheetFile(params.file);
  if (fileErrors.length > 0) {
    return { fileName: params.file.name, rows: [], globalErrors: fileErrors };
  }

  let wb: XLSX.WorkBook;
  try {
    const buffer = await params.file.arrayBuffer();
    wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  } catch {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: [
        'Gagal membaca isi file Excel. Pastikan file berformat .xlsx atau .xls yang valid dan tidak terenkripsi.',
      ],
    };
  }

  if (wb.SheetNames.length === 0) {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: ['File Excel tidak memiliki sheet yang dapat dibaca.'],
    };
  }

  const targetSheetName =
    wb.SheetNames.find((name) => {
      const n = normHeaderKey(name);
      return (n.includes('dudi') || n.includes('mitra') || n.includes('instruktur')) && !n.includes('panduan');
    }) ||
    wb.SheetNames.find((name) => !normHeaderKey(name).includes('panduan')) ||
    wb.SheetNames[0];

  const sheet = wb.Sheets[targetSheetName];
  if (!sheet) {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: ['Sheet Mitra DU/DI & Instruktur tidak ditemukan dalam file Excel.'],
    };
  }

  const headerKeys = extractSheetHeaderKeys(sheet);
  const hasDudiHeaders =
    headerKeys.some((h) => h.includes('pembimbing') || h.includes('instruktur')) &&
    headerKeys.some((h) => h.includes('perusahaan') || h.includes('instansi') || h.includes('dudi'));

  if (!hasDudiHeaders) {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: [
        'Header kolom tidak sesuai template Mitra DU/DI & Instruktur. Wajib memiliki kolom "Nama Pembimbing Industri" dan "Instansi Perusahaan/DUDI".',
      ],
    };
  }

  const rawRows = XLSX.utils
    .sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })
    .map(sanitizeParsedObjectKeys)
    .filter((r) => !isCompletelyBlankRow(r));

  if (rawRows.length === 0) {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: ['File Excel tidak berisi baris data Mitra DU/DI untuk diproses.'],
    };
  }

  if (rawRows.length > 500) {
    return {
      fileName: params.file.name,
      rows: [],
      globalErrors: ['Jumlah baris melebihi batas maksimal 500 data per unggahan.'],
    };
  }

  const userByEmail = new Map<string, UserAuth>();
  params.existingUsers.forEach((u) => {
    if (u.email) userByEmail.set(u.email.trim().toLowerCase(), u);
  });

  const dudiByComposite = new Map<string, DudiProfile>();
  params.existingDudis.forEach((d) => {
    const key = `${normalizePersonName(d.namaPerusahaan)}::${normalizePersonName(d.namaPembimbing)}`;
    if (key !== '::') dudiByComposite.set(key, d);
  });

  const mitraByCompany = new Map<string, MitraDudi>();
  params.existingMitraDudi.forEach((m) => {
    const key = normalizePersonName(m.namaPerusahaan);
    if (key && !mitraByCompany.has(key)) mitraByCompany.set(key, m);
  });

  const seenComposite = new Set<string>();
  const seenEmails = new Set<string>();
  const rows: ParsedDudiSyncRow[] = [];

  rawRows.forEach((raw, idx) => {
    const rowNumber = idx + 2;
    const issues: string[] = [];

    const namaPembimbing = readSafeCellText(
      raw,
      ['Nama Pembimbing Industri', 'Nama Instruktur', 'Pembimbing Industri'],
      120,
      issues,
      'Nama Pembimbing Industri'
    );
    const jabatan = readSafeCellText(
      raw,
      ['Jabatan di Perusahaan', 'Jabatan'],
      100,
      issues,
      'Jabatan di Perusahaan'
    );
    const namaPerusahaan = readSafeCellText(
      raw,
      ['Instansi Perusahaan/DUDI', 'Instansi Perusahaan DUDI', 'Nama Perusahaan', 'Perusahaan'],
      140,
      issues,
      'Instansi Perusahaan/DUDI'
    );
    const bidangUsaha = readSafeCellText(
      raw,
      ['Bidang Usaha', 'Sektor Usaha'],
      120,
      issues,
      'Bidang Usaha'
    );
    const alamatLengkap = readSafeCellText(
      raw,
      ['Alamat Lengkap', 'Alamat'],
      300,
      issues,
      'Alamat Lengkap'
    );
    const kota = readSafeCellText(
      raw,
      ['Kota/Kabupaten', 'Kota Kabupaten', 'Kota'],
      80,
      issues,
      'Kota/Kabupaten'
    );
    const rawKontak = readSafeCellText(
      raw,
      ['Nomor Kontak/WhatsApp', 'Nomor Kontak WhatsApp', 'Nomor Kontak', 'No HP', 'WhatsApp'],
      40,
      issues,
      'Nomor Kontak/WhatsApp'
    );
    const noKontak = validatePhoneNumber(
      normalizePhoneKey(rawKontak),
      issues,
      'Nomor Kontak/WhatsApp'
    );
    const rawEmail = readSafeCellText(
      raw,
      ['Email Pembimbing DUDI (Opsional)', 'Email Pembimbing DUDI', 'Email'],
      200,
      issues,
      'Email Pembimbing DUDI'
    ).toLowerCase();

    const kuotaCell = readRowCell(raw, [
      'Kuota Penerimaan Mitra & Jurusan',
      'Kuota Penerimaan Mitra',
      'Kuota Penerimaan',
      'Kuota',
    ]);
    const kuotaParsed = parseKuotaJurusanCell(kuotaCell.raw);
    if (kuotaParsed.error) {
      issues.push(kuotaParsed.error);
    }

    if (!namaPembimbing || namaPembimbing.length < 2) {
      issues.push('Kolom Nama Pembimbing Industri wajib diisi (minimal 2 karakter)');
    }
    if (!jabatan || jabatan.length < 2) {
      issues.push('Kolom Jabatan di Perusahaan wajib diisi');
    }
    if (!namaPerusahaan || namaPerusahaan.length < 2) {
      issues.push('Kolom Instansi Perusahaan/DUDI wajib diisi (minimal 2 karakter)');
    }
    if (!bidangUsaha || bidangUsaha.length < 2) {
      issues.push('Kolom Bidang Usaha wajib diisi');
    }
    if (!alamatLengkap || alamatLengkap.length < 5) {
      issues.push('Kolom Alamat Lengkap wajib diisi (minimal 5 karakter)');
    }
    if (!kota || kota.length < 2) {
      issues.push('Kolom Kota/Kabupaten wajib diisi');
    }
    if (rawEmail && !EMAIL_RE.test(rawEmail)) {
      issues.push('Format Email Pembimbing DUDI tidak valid');
    }

    const compositeKey = `${normalizePersonName(namaPerusahaan)}::${normalizePersonName(namaPembimbing)}`;
    if (namaPerusahaan && namaPembimbing) {
      if (seenComposite.has(compositeKey)) {
        issues.push(
          `Duplikasi kombinasi "${namaPerusahaan} + ${namaPembimbing}" di dalam file Excel`
        );
      }
      seenComposite.add(compositeKey);
    }

    if (rawEmail) {
      if (seenEmails.has(rawEmail)) {
        issues.push(`Duplikasi Email "${rawEmail}" di dalam file Excel`);
      }
      seenEmails.add(rawEmail);

      const userCollision = userByEmail.get(rawEmail);
      if (
        userCollision &&
        userCollision.role &&
        userCollision.role !== 'unassigned' &&
        userCollision.role !== 'dudi'
      ) {
        issues.push(
          `Email "${rawEmail}" sudah terdaftar pada peran ${ROLE_LABELS[userCollision.role]}`
        );
      }
    }

    const matchedProfile =
      namaPerusahaan && namaPembimbing ? dudiByComposite.get(compositeKey) : undefined;
    const matchedMitra = namaPerusahaan
      ? mitraByCompany.get(normalizePersonName(namaPerusahaan))
      : undefined;

    let action: ParsedDudiSyncRow['action'] = 'insert';
    if (issues.length > 0) {
      action = 'invalid';
    } else if (matchedProfile) {
      action = 'update';
    }

    rows.push({
      rowNumber,
      action,
      issues,
      matchedProfileId: matchedProfile?.id,
      matchedUid: matchedProfile?.uid,
      matchedMitraId: matchedMitra?.id,
      data: {
        namaPembimbing,
        jabatan,
        namaPerusahaan,
        bidangUsaha,
        alamatLengkap,
        kota,
        noKontak,
        email: rawEmail,
        kuotaSiswa: kuotaParsed.kuotaSiswa,
        kuotaJurusanList: kuotaParsed.kuotaJurusanList,
        hasExplicitKuota: kuotaParsed.hasExplicitValue,
      },
    });
  });

  return { fileName: params.file.name, rows, globalErrors: [] };
}
