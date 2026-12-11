import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import type {
  KopSuratSettings,
  MasterSiswaComputed,
  PklSettings,
  SertifikatPkl,
} from '../types/pkl';
import { DEFAULT_KOP_SURAT } from './pklMaster';
import { estimateDataUrlBytes, isSafeImageDataUrl } from './presensiUtils';
import { sanitizeSpreadsheetExportCell } from './security';

export type JenisSuratAdmin =
  | 'permohonan_izin'
  | 'pengantar_penyerahan'
  | 'surat_tugas_guru';

export type PaperSizeId = 'A4' | 'F4' | 'LETTER' | 'LEGAL';

export interface PaperSizeSpec {
  id: PaperSizeId;
  label: string;
  shortLabel: string;
  widthMm: number;
  heightMm: number;
}

export const PAPER_SIZE_SPECS: Record<PaperSizeId, PaperSizeSpec> = {
  A4: {
    id: 'A4',
    label: 'A4 (210 × 297 mm)',
    shortLabel: 'A4',
    widthMm: 210,
    heightMm: 297,
  },
  F4: {
    id: 'F4',
    label: 'F4 / Folio (215 × 330 mm)',
    shortLabel: 'F4 / Folio',
    widthMm: 215,
    heightMm: 330,
  },
  LETTER: {
    id: 'LETTER',
    label: 'Letter (215.9 × 279.4 mm)',
    shortLabel: 'Letter',
    widthMm: 215.9,
    heightMm: 279.4,
  },
  LEGAL: {
    id: 'LEGAL',
    label: 'Legal (215.9 × 355.6 mm)',
    shortLabel: 'Legal',
    widthMm: 215.9,
    heightMm: 355.6,
  },
};

export interface PageMarginMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PagePrintSettings {
  paperSize: PaperSizeId;
  margin: PageMarginMm;
}

export const DEFAULT_PAGE_PRINT_SETTINGS: PagePrintSettings = {
  paperSize: 'A4',
  margin: {
    top: 20,
    right: 20,
    bottom: 20,
    left: 20,
  },
};

export const MARGIN_PRESETS: Array<{
  id: string;
  label: string;
  margin: PageMarginMm;
}> = [
  {
    id: 'dinas_simetris',
    label: 'Standar Dinas (20 mm)',
    margin: { top: 20, right: 20, bottom: 20, left: 20 },
  },
  {
    id: 'tata_naskah',
    label: 'Tata Naskah (20/25 mm)',
    margin: { top: 20, right: 20, bottom: 20, left: 25 },
  },
  {
    id: 'sempit',
    label: 'Sempit (12 mm)',
    margin: { top: 12, right: 12, bottom: 12, left: 12 },
  },
  {
    id: 'lebar',
    label: 'Lebar (25 mm)',
    margin: { top: 25, right: 25, bottom: 25, left: 25 },
  },
];

export function clampMarginMm(val: number, fallback = 20): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(55, Math.max(5, Math.round(num)));
}

export function normalizePagePrintSettings(
  raw?: Partial<PagePrintSettings> | null
): PagePrintSettings {
  const paperSize: PaperSizeId =
    raw?.paperSize && raw.paperSize in PAPER_SIZE_SPECS
      ? raw.paperSize
      : 'A4';
  const m = raw?.margin;
  return {
    paperSize,
    margin: {
      top: clampMarginMm(m?.top ?? DEFAULT_PAGE_PRINT_SETTINGS.margin.top, 20),
      right: clampMarginMm(m?.right ?? DEFAULT_PAGE_PRINT_SETTINGS.margin.right, 20),
      bottom: clampMarginMm(m?.bottom ?? DEFAULT_PAGE_PRINT_SETTINGS.margin.bottom, 20),
      left: clampMarginMm(m?.left ?? DEFAULT_PAGE_PRINT_SETTINGS.margin.left, 20),
    },
  };
}

export interface SuratStudentRow {
  nisNisn: string;
  namaSiswa: string;
  kelas: string;
  programKeahlian: string;
  namaPerusahaan?: string;
}

export interface SuratAdminParams {
  jenis: JenisSuratAdmin;
  nomorSurat: string;
  tanggalSurat: string;
  periodeLabel: string;
  kopSurat?: KopSuratSettings;
  namaPerusahaan?: string;
  alamatPerusahaan?: string;
  namaPimpinanDudi?: string;
  guruNama?: string;
  guruNip?: string;
  guruJabatan?: string;
  siswaList: SuratStudentRow[];
  catatanTambahan?: string;
  pageSettings?: PagePrintSettings;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatTanggalIndonesia(isoOrText: string): string {
  const clean = (isoOrText || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return clean || '-';
  const months = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  const monthIdx = Math.max(0, Math.min(11, Number(match[2]) - 1));
  return `${Number(match[3])} ${months[monthIdx]} ${match[1]}`;
}

/**
 * Compresses an uploaded Logo Sekolah, TTD Digital, or Kunjungan Foto Bukti
 * into a safe PNG/WebP/JPEG data URL strictly under maxBytes (< 95 KB for Firestore).
 */
export async function compressImageAssetToDataUrl(
  file: File,
  options?: { maxWidth?: number; maxBytes?: number; preserveAlpha?: boolean }
): Promise<{ dataUrl: string; byteSize: number }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Berkas harus berupa gambar (.png, .jpg, atau .webp).');
  }
  const maxWidth = options?.maxWidth ?? 520;
  const maxBytes = Math.min(options?.maxBytes ?? 84 * 1024, 84 * 1024);
  const preserveAlpha = options?.preserveAlpha ?? false;

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
      el.src = objectUrl;
    });

    const rawW = img.naturalWidth || maxWidth;
    const rawH = img.naturalHeight || Math.round(maxWidth * 0.75);
    const scaleFactors = [1, 0.72, 0.5, 0.35];

    for (const factor of scaleFactors) {
      const targetW = Math.max(48, Math.round(Math.min(maxWidth, rawW) * factor));
      const targetH = Math.max(32, Math.round((rawH / rawW) * targetW));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Kanvas browser tidak tersedia.');

      if (!preserveAlpha) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const candidates: Array<{ mime: string; q?: number }> = preserveAlpha
        ? [
            { mime: 'image/webp', q: 0.82 },
            { mime: 'image/webp', q: 0.68 },
            { mime: 'image/webp', q: 0.52 },
            { mime: 'image/png' },
            { mime: 'image/jpeg', q: 0.7 },
          ]
        : [
            { mime: 'image/webp', q: 0.75 },
            { mime: 'image/jpeg', q: 0.72 },
            { mime: 'image/jpeg', q: 0.56 },
            { mime: 'image/jpeg', q: 0.42 },
          ];

      for (const c of candidates) {
        const url = canvas.toDataURL(c.mime, c.q);
        const bytes = estimateDataUrlBytes(url);
        if (isSafeImageDataUrl(url) && url.length <= 115000 && bytes <= maxBytes) {
          return { dataUrl: url, byteSize: bytes };
        }
      }
    }

    throw new Error('Ukuran gambar terlalu besar setelah dikompresi (maksimal 85 KB).');
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

interface NormalizedPngAsset {
  dataUrl: string;
  base64: string;
  width: number;
  height: number;
}

/**
 * Converts WebP/JPEG/PNG data URLs into crisp PNG data URLs + base64 payloads.
 * Microsoft Word (.doc) and jsPDF cannot reliably embed image/webp directly;
 * PNG ensures 100% compatibility and allows optional white-background knockout for TTD/Stempel.
 */
async function normalizeImageToPng(
  srcUrl?: string | null,
  options?: { knockOutWhite?: boolean }
): Promise<NormalizedPngAsset | null> {
  if (!isSafeImageDataUrl(srcUrl)) return null;
  if (typeof document === 'undefined') return null;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = srcUrl;
    });

    const width = Math.max(1, img.naturalWidth || img.width || 120);
    const height = Math.max(1, img.naturalHeight || img.height || 120);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, width, height);

    if (options?.knockOutWhite) {
      const imgData = ctx.getImageData(0, 0, width, height);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const a = d[i + 3];
        if (a === 0) continue;
        const spread = Math.max(r, g, b) - Math.min(r, g, b);
        if (r > 235 && g > 235 && b > 235 && spread < 20) {
          d[i + 3] = 0;
        }
      }
      ctx.putImageData(imgData, 0, 0);
    }

    const dataUrl = canvas.toDataURL('image/png');
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    return {
      dataUrl,
      base64: dataUrl.slice(commaIdx + 1),
      width,
      height,
    };
  } catch {
    return null;
  }
}

function fitProportionalDimensions(
  naturalW: number,
  naturalH: number,
  maxW: number,
  maxH: number
): { width: number; height: number } {
  if (naturalW <= 0 || naturalH <= 0) {
    return { width: maxW, height: maxH };
  }
  const ratio = Math.min(maxW / naturalW, maxH / naturalH);
  return {
    width: Math.max(1, Number((naturalW * ratio).toFixed(2))),
    height: Math.max(1, Number((naturalH * ratio).toFixed(2))),
  };
}

export async function generateQrSvgString(text: string, width: number = 112): Promise<string> {
  return QRCode.toString(text, {
    type: 'svg',
    width,
    margin: 1,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

export async function generateQrDataUrl(text: string, width: number = 140): Promise<string> {
  return QRCode.toDataURL(text, {
    width,
    margin: 1,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

export interface KopTextMetrics {
  subJudulPt: number;
  subJudulSingleLine: boolean;
  namaPt: number;
  alamatPt: number;
  alamatSingleLine: boolean;
  kontakPt: number;
  kontakSingleLine: boolean;
}

/**
 * Estimates a clean point size so Kop Surat lines stay tight, bold on the school name,
 * and single-line for address & contact without colliding with or clipping behind logos.
 */
export function computeKopTextMetrics(
  kop: Pick<KopSuratSettings, 'subJudul' | 'namaSekolah' | 'alamatSekolah' | 'kontakSekolah'>,
  centerWidthMm = 120
): KopTextMetrics {
  const fitLinePt = (
    text: string,
    basePt: number,
    minPt: number,
    avgCharWidthFactor: number
  ): { pt: number; singleLine: boolean } => {
    const len = (text || '').trim().length;
    if (len === 0) return { pt: basePt, singleLine: true };
    // 1pt = 0.352778mm
    for (let pt = basePt; pt >= minPt; pt = Number((pt - 0.3).toFixed(1))) {
      const estMm = len * pt * 0.352778 * avgCharWidthFactor;
      if (estMm <= centerWidthMm - 4) {
        return { pt, singleLine: true };
      }
    }
    return { pt: minPt, singleLine: false };
  };

  const subFit = fitLinePt(kop.subJudul || '', 9.5, 7.2, 0.57);
  const namaFit = fitLinePt(kop.namaSekolah || '', 17.5, 13.5, 0.58);
  const alamatFit = fitLinePt(kop.alamatSekolah || '', 8.8, 6.2, 0.51);
  const kontakFit = fitLinePt(kop.kontakSekolah || '', 8.3, 6.0, 0.51);

  return {
    subJudulPt: subFit.pt,
    subJudulSingleLine: subFit.singleLine,
    namaPt: namaFit.pt,
    alamatPt: alamatFit.pt,
    alamatSingleLine: alamatFit.singleLine,
    kontakPt: kontakFit.pt,
    kontakSingleLine: kontakFit.singleLine,
  };
}

interface KopHeaderRenderOptions {
  provSrc?: string;
  provWidthPx?: number;
  provHeightPx?: number;
  sekSrc?: string;
  sekWidthPx?: number;
  sekHeightPx?: number;
  forWord?: boolean;
  centerWidthMm?: number;
}

export function buildKopSuratHeaderHtml(
  kop?: KopSuratSettings,
  renderOpts?: KopHeaderRenderOptions
): string {
  const k = { ...DEFAULT_KOP_SURAT, ...(kop || {}) };
  const provSrc = renderOpts?.provSrc ?? (isSafeImageDataUrl(k.logoProvinsiDataUrl) ? k.logoProvinsiDataUrl : '');
  const sekSrc = renderOpts?.sekSrc ?? (isSafeImageDataUrl(k.logoDataUrl) ? k.logoDataUrl : '');

  const provW = Math.round(renderOpts?.provWidthPx ?? 84);
  const provH = Math.round(renderOpts?.provHeightPx ?? 84);
  const sekW = Math.round(renderOpts?.sekWidthPx ?? 84);
  const sekH = Math.round(renderOpts?.sekHeightPx ?? 84);

  const metrics = computeKopTextMetrics(k, renderOpts?.centerWidthMm ?? 120);

  const logoProvinsiImg = provSrc
    ? `<img src="${provSrc}" width="${provW}" height="${provH}" alt="Logo Resmi Provinsi" style="display:block;width:${provW}px;height:${provH}px;" />`
    : `<div style="width:82px;height:82px;">&nbsp;</div>`;

  const logoSekolahImg = sekSrc
    ? `<img src="${sekSrc}" width="${sekW}" height="${sekH}" alt="Logo Sekolah" style="display:block;margin-left:auto;width:${sekW}px;height:${sekH}px;" />`
    : `<table border="0" cellspacing="0" cellpadding="0" style="width:74px;height:74px;border:1.5pt solid #1e293b;margin-left:auto;border-collapse:collapse;"><tr><td style="text-align:center;vertical-align:middle;font-weight:bold;font-size:15pt;color:#0f172a;font-family:'Times New Roman',serif;">SMK</td></tr></table>`;

  return `
    <table border="0" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;mso-table-lspace:0pt;mso-table-rspace:0pt;margin-bottom:10pt;">
      <tr>
        <td style="width:88px;text-align:left;vertical-align:middle;padding:0 4px 5pt 0;">
          ${logoProvinsiImg}
        </td>
        <td style="text-align:center;vertical-align:middle;padding:0 4px 5pt 4px;">
          <p style="margin:0;mso-margin-top-alt:0pt;mso-margin-bottom-alt:0pt;text-align:center;font-size:${metrics.subJudulPt}pt;font-weight:bold;letter-spacing:0.4pt;text-transform:uppercase;color:#334155;line-height:1.12;${metrics.subJudulSingleLine ? 'white-space:nowrap;' : ''}">
            ${escapeHtml(k.subJudul)}
          </p>
          <p style="margin:1pt 0 1pt 0;mso-margin-top-alt:1pt;mso-margin-bottom-alt:1pt;text-align:center;font-size:${metrics.namaPt}pt;font-weight:bold;color:#0f172a;line-height:1.1;">
            ${escapeHtml(k.namaSekolah)}
          </p>
          <p style="margin:0;mso-margin-top-alt:0pt;mso-margin-bottom-alt:0pt;text-align:center;font-size:${metrics.alamatPt}pt;color:#334155;line-height:1.15;${metrics.alamatSingleLine ? 'white-space:nowrap;' : ''}">
            ${escapeHtml(k.alamatSekolah)}
          </p>
          <p style="margin:0.5pt 0 0 0;mso-margin-top-alt:0pt;mso-margin-bottom-alt:0pt;text-align:center;font-size:${metrics.kontakPt}pt;color:#475569;line-height:1.15;${metrics.kontakSingleLine ? 'white-space:nowrap;' : ''}">
            ${escapeHtml(k.kontakSekolah)}
          </p>
        </td>
        <td style="width:88px;text-align:right;vertical-align:middle;padding:0 0 5pt 4px;">
          ${logoSekolahImg}
        </td>
      </tr>
      <tr>
        <td colspan="3" style="padding:0;height:2pt;border-bottom:2.25pt solid #0f172a;font-size:1pt;line-height:2pt;">&nbsp;</td>
      </tr>
      <tr>
        <td colspan="3" style="padding:0;height:2pt;border-bottom:0.75pt solid #0f172a;font-size:1pt;line-height:2pt;">&nbsp;</td>
      </tr>
    </table>
  `;
}

interface SuratBodyWordAssets {
  provSrc?: string;
  provWidthPx?: number;
  provHeightPx?: number;
  sekSrc?: string;
  sekWidthPx?: number;
  sekHeightPx?: number;
  ttdSrc?: string;
  ttdWidthPx?: number;
  ttdHeightPx?: number;
  forWord?: boolean;
  centerWidthMm?: number;
}

export function buildSuratBodyHtml(
  params: SuratAdminParams,
  wordAssets?: SuratBodyWordAssets
): string {
  const kop = { ...DEFAULT_KOP_SURAT, ...(params.kopSurat || {}) };
  const tglIndo = formatTanggalIndonesia(params.tanggalSurat);

  const ttdSrc = wordAssets?.ttdSrc ?? (isSafeImageDataUrl(kop.ttdDataUrl) ? kop.ttdDataUrl : '');
  const ttdPx = fitProportionalDimensions(
    wordAssets?.ttdWidthPx ?? 240,
    wordAssets?.ttdHeightPx ?? 120,
    220,
    110
  );
  const ttdPtW = Math.round(ttdPx.width * 0.75);
  const ttdPtH = Math.round(ttdPx.height * 0.75);

  const ttdSignatureAreaHtml = ttdSrc
    ? wordAssets?.forWord
      ? `
        <div style="height:54pt;position:relative;margin:2pt 0;">
          <!--[if gte vml 1]>
          <v:shape type="#_x0000_t75" alt="Tanda Tangan Digital &amp; Stempel"
            style="position:absolute;left:0;margin-left:-44pt;margin-top:-10pt;width:${ttdPtW}pt;height:${ttdPtH}pt;z-index:251659264;mso-position-horizontal-relative:text;mso-position-vertical-relative:text;"
            stroked="f" filled="f">
            <v:imagedata src="${ttdSrc}" o:title="TTD Digital Stempel" />
          </v:shape>
          <![endif]-->
          <!--[if !mso]><!-->
          <img src="${ttdSrc}" width="${Math.round(ttdPx.width)}" height="${Math.round(ttdPx.height)}" alt="Tanda Tangan Digital &amp; Stempel" style="display:block;margin:-4pt 0 2pt -24pt;width:${Math.round(ttdPx.width)}px;height:${Math.round(ttdPx.height)}px;" />
          <!--<![endif]-->
        </div>
      `
      : `
        <div style="height:58px;position:relative;">
          <img src="${ttdSrc}" alt="Tanda Tangan Digital &amp; Stempel" style="position:absolute;left:-76px;top:-8px;width:${Math.round(ttdPx.width)}px;height:${Math.round(ttdPx.height)}px;object-fit:contain;z-index:10;pointer-events:none;mix-blend-mode:multiply;" />
        </div>
      `
    : `<div style="height:56pt;">&nbsp;</div>`;

  const studentRowsHtml =
    params.siswaList.length > 0
      ? params.siswaList
          .map(
            (s, i) => `
          <tr>
            <td style="border:1px solid #334155;padding:5px 7px;text-align:center;">${i + 1}</td>
            <td style="border:1px solid #334155;padding:5px 7px;">${escapeHtml(s.nisNisn)}</td>
            <td style="border:1px solid #334155;padding:5px 7px;font-weight:bold;">${escapeHtml(s.namaSiswa)}</td>
            <td style="border:1px solid #334155;padding:5px 7px;">${escapeHtml(s.kelas)}</td>
            <td style="border:1px solid #334155;padding:5px 7px;">${escapeHtml(s.programKeahlian)}</td>
            ${
              params.jenis === 'surat_tugas_guru'
                ? `<td style="border:1px solid #334155;padding:5px 7px;">${escapeHtml(s.namaPerusahaan || '-')}</td>`
                : ''
            }
          </tr>
        `
          )
          .join('')
      : `<tr><td colspan="${params.jenis === 'surat_tugas_guru' ? 6 : 5}" style="border:1px solid #334155;padding:9px;text-align:center;color:#64748b;">Daftar siswa belum dipilih.</td></tr>`;

  let perihal = 'Permohonan Izin Praktik Kerja Lapangan (PKL)';
  let recipientBlock = `
    <p style="margin:0 0 10pt 0;line-height:1.45;">
      Yth. Pimpinan / HRD <strong>${escapeHtml(params.namaPerusahaan || 'Mitra Industri/DU/DI')}</strong><br/>
      ${escapeHtml(params.alamatPerusahaan || 'Di Tempat')}
    </p>
  `;
  let introHtml = '';
  let closingHtml = '';
  const signerName = kop.kepalaSekolah;
  const signerNip = kop.nipKepalaSekolah;
  const signerTitle = `Kepala ${kop.namaSekolah}`;

  if (params.jenis === 'permohonan_izin') {
    perihal = 'Permohonan Izin Penempatan Praktik Kerja Lapangan (PKL)';
    introHtml = `
      <p style="margin:0 0 8pt 0;text-align:justify;line-height:1.5;">
        Dengan hormat, dalam rangka pelaksanaan program link and match pendidikan kejuruan serta pemenuhan kurikulum
        Praktik Kerja Lapangan (PKL) siswa ${escapeHtml(kop.namaSekolah)}, kami mengajukan permohonan izin agar siswa/i kami
        dapat melaksanakan PKL di perusahaan/instansi yang Bapak/Ibu pimpin pada periode
        <strong>${escapeHtml(params.periodeLabel)}</strong>.
      </p>
      <p style="margin:0 0 8pt 0;">Adapun data peserta yang kami ajukan adalah sebagai berikut:</p>
    `;
    closingHtml = `
      <p style="margin:10pt 0 0 0;text-align:justify;line-height:1.5;">
        Besar harapan kami Bapak/Ibu berkenan menerima permohonan ini. Atas perhatian dan kerja sama yang baik, kami ucapkan terima kasih.
      </p>
    `;
  } else if (params.jenis === 'pengantar_penyerahan') {
    perihal = 'Surat Pengantar & Penyerahan Siswa PKL';
    introHtml = `
      <p style="margin:0 0 8pt 0;text-align:justify;line-height:1.5;">
        Dengan hormat, menindaklanjuti persetujuan penempatan Praktik Kerja Lapangan (PKL) periode
        <strong>${escapeHtml(params.periodeLabel)}</strong>, bersama surat ini kami menyerahkan siswa-siswi
        ${escapeHtml(kop.namaSekolah)} untuk mengikuti kegiatan PKL dan bimbingan teknis di
        <strong>${escapeHtml(params.namaPerusahaan || 'Mitra Industri')}</strong>${
      params.namaPimpinanDudi ? ` di bawah arahan ${escapeHtml(params.namaPimpinanDudi)}` : ''
    }.
      </p>
      <p style="margin:0 0 8pt 0;">Daftar siswa yang diserahkan terlampir di bawah ini:</p>
    `;
    closingHtml = `
      <p style="margin:10pt 0 0 0;text-align:justify;line-height:1.5;">
        Selama pelaksanaan PKL, siswa wajib mematuhi seluruh tata tertib keselamatan kerja (K3) dan peraturan perusahaan.
        Pembimbing sekolah yang ditugaskan adalah <strong>${escapeHtml(params.guruNama || kop.ketuaPokjaPkl)}</strong>.
      </p>
    `;
  } else {
    perihal = 'Surat Tugas Monitoring & Supervisi Guru Pembimbing PKL';
    recipientBlock = '';
    introHtml = `
      <p style="margin:4pt 0 2pt 0;text-align:center;font-size:12pt;font-weight:bold;text-decoration:underline;letter-spacing:0.6pt;">
        SURAT TUGAS
      </p>
      <p style="margin:0 0 10pt 0;text-align:center;font-size:10pt;">
        Nomor: ${escapeHtml(params.nomorSurat)}
      </p>
      <p style="margin:0 0 6pt 0;text-align:justify;line-height:1.5;">
        Kepala ${escapeHtml(kop.namaSekolah)} menugaskan kepada Guru Pembimbing PKL berikut ini:
      </p>
      <table border="0" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin:4pt 0 10pt 0;font-size:10.5pt;">
        <tr><td style="width:140px;padding:2px 0;">Nama Lengkap</td><td>: <strong>${escapeHtml(params.guruNama || '-')}</strong></td></tr>
        <tr><td style="padding:2px 0;">NIP / NUPTK</td><td>: ${escapeHtml(params.guruNip || '-')}</td></tr>
        <tr><td style="padding:2px 0;">Jabatan Tugas</td><td>: ${escapeHtml(params.guruJabatan || 'Guru Pembimbing PKL')}</td></tr>
        <tr><td style="padding:2px 0;">Periode Supervisi</td><td>: ${escapeHtml(params.periodeLabel)}</td></tr>
      </table>
      <p style="margin:0 0 8pt 0;line-height:1.45;">
        Untuk melaksanakan monitoring, pembimbingan lapangan, dan penyusunan berita acara supervisi bagi daftar siswa &amp; lokasi DU/DI berikut:
      </p>
    `;
    closingHtml = `
      <p style="margin:10pt 0 0 0;text-align:justify;line-height:1.5;">
        Setelah melaksanakan tugas monitoring, guru wajib mengunggah bukti foto kunjungan dan berita acara melalui sistem PantauVokasi.
      </p>
    `;
  }

  return `
    <div style="font-family:'Times New Roman',Georgia,serif;color:#0f172a;font-size:10.5pt;line-height:1.45;">
      ${buildKopSuratHeaderHtml(kop, {
        provSrc: wordAssets?.provSrc,
        provWidthPx: wordAssets?.provWidthPx,
        provHeightPx: wordAssets?.provHeightPx,
        sekSrc: wordAssets?.sekSrc,
        sekWidthPx: wordAssets?.sekWidthPx,
        sekHeightPx: wordAssets?.sekHeightPx,
        forWord: wordAssets?.forWord,
        centerWidthMm: wordAssets?.centerWidthMm,
      })}

      ${
        params.jenis === 'surat_tugas_guru'
          ? ''
          : `
        <table border="0" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin-bottom:10pt;font-size:10.5pt;">
          <tr>
            <td style="width:70px;vertical-align:top;padding:1pt 0;">Nomor</td>
            <td style="width:12px;vertical-align:top;padding:1pt 0;">:</td>
            <td style="vertical-align:top;padding:1pt 0;">${escapeHtml(params.nomorSurat)}</td>
            <td style="text-align:right;vertical-align:top;padding:1pt 0;white-space:nowrap;">${escapeHtml(kop.kotaTerbit)}, ${escapeHtml(tglIndo)}</td>
          </tr>
          <tr>
            <td style="vertical-align:top;padding:1pt 0;">Lampiran</td>
            <td style="vertical-align:top;padding:1pt 0;">:</td>
            <td colspan="2" style="padding:1pt 0;">1 (Satu) Berkas Daftar Peserta</td>
          </tr>
          <tr>
            <td style="vertical-align:top;padding:1pt 0;">Perihal</td>
            <td style="vertical-align:top;padding:1pt 0;">:</td>
            <td colspan="2" style="padding:1pt 0;"><strong>${escapeHtml(perihal)}</strong></td>
          </tr>
        </table>
        ${recipientBlock}
      `
      }

      ${introHtml}

      <table border="1" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;font-size:9.5pt;margin-top:6pt;">
        <thead>
          <tr style="background-color:#f1f5f9;">
            <th style="border:1px solid #334155;padding:5px 7px;width:30px;text-align:center;">No</th>
            <th style="border:1px solid #334155;padding:5px 7px;text-align:left;">NIS / NISN</th>
            <th style="border:1px solid #334155;padding:5px 7px;text-align:left;">Nama Lengkap Siswa</th>
            <th style="border:1px solid #334155;padding:5px 7px;text-align:left;">Kelas</th>
            <th style="border:1px solid #334155;padding:5px 7px;text-align:left;">Kompetensi Keahlian</th>
            ${
              params.jenis === 'surat_tugas_guru'
                ? '<th style="border:1px solid #334155;padding:5px 7px;text-align:left;">Lokasi DU/DI</th>'
                : ''
            }
          </tr>
        </thead>
        <tbody>
          ${studentRowsHtml}
        </tbody>
      </table>

      ${
        params.catatanTambahan
          ? `<p style="margin:8pt 0 0 0;font-size:9.5pt;"><strong>Catatan Koordinator PKL:</strong> ${escapeHtml(params.catatanTambahan)}</p>`
          : ''
      }

      ${closingHtml}

      <table border="0" cellspacing="0" cellpadding="0" style="width:100%;border-collapse:collapse;margin-top:18pt;mso-table-lspace:0pt;mso-table-rspace:0pt;">
        <tr>
          <td style="width:54%;">&nbsp;</td>
          <td style="width:46%;text-align:left;vertical-align:top;font-size:10.5pt;line-height:1.35;">
            <p style="margin:0;">${escapeHtml(kop.kotaTerbit)}, ${escapeHtml(tglIndo)}</p>
            <p style="margin:0;">${escapeHtml(signerTitle)},</p>
            ${ttdSignatureAreaHtml}
            <p style="margin:0;font-weight:bold;text-decoration:underline;">${escapeHtml(signerName)}</p>
            <p style="margin:1pt 0 0 0;font-size:9.5pt;">NIP. ${escapeHtml(signerNip)}</p>
          </td>
        </tr>
      </table>
    </div>
  `;
}

/**
 * Generates and downloads a true Microsoft Word (.doc) MHTML package.
 * MHTML embeds PNG-normalized logos and transparent TTD/stempel via MIME parts
 * so Microsoft Word, LibreOffice Writer, and WPS render all images, tables,
 * double borders, VML signature overlap, and exact @page paper/margin sizes reliably.
 */
export async function downloadSuratWord(params: SuratAdminParams): Promise<string> {
  const kop = { ...DEFAULT_KOP_SURAT, ...(params.kopSurat || {}) };
  const pageCfg = normalizePagePrintSettings(params.pageSettings);
  const spec = PAPER_SIZE_SPECS[pageCfg.paperSize];
  const m = pageCfg.margin;

  const [provPng, sekPng, ttdPng] = await Promise.all([
    normalizeImageToPng(kop.logoProvinsiDataUrl),
    normalizeImageToPng(kop.logoDataUrl),
    normalizeImageToPng(kop.ttdDataUrl, { knockOutWhite: true }),
  ]);

  const provFit = provPng
    ? fitProportionalDimensions(provPng.width, provPng.height, 84, 84)
    : undefined;
  const sekFit = sekPng
    ? fitProportionalDimensions(sekPng.width, sekPng.height, 84, 84)
    : undefined;
  const ttdFit = ttdPng
    ? fitProportionalDimensions(ttdPng.width, ttdPng.height, 210, 108)
    : undefined;

  const centerWidthMm = Math.max(70, spec.widthMm - m.left - m.right - 48);

  const bodyHtml = buildSuratBodyHtml(params, {
    provSrc: provPng ? 'logo_provinsi.png' : undefined,
    provWidthPx: provFit?.width,
    provHeightPx: provFit?.height,
    sekSrc: sekPng ? 'logo_sekolah.png' : undefined,
    sekWidthPx: sekFit?.width,
    sekHeightPx: sekFit?.height,
    ttdSrc: ttdPng ? 'ttd_stempel.png' : undefined,
    ttdWidthPx: ttdFit?.width,
    ttdHeightPx: ttdFit?.height,
    forWord: true,
    centerWidthMm,
  });

  const fullHtml = `<!DOCTYPE html>
<html xmlns:v="urn:schemas-microsoft-com:vml"
      xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(params.nomorSurat)}</title>
  <!--[if gte mso 9]>
  <xml>
    <w:WordDocument>
      <w:View>Print</w:View>
      <w:Zoom>100</w:Zoom>
      <w:DoNotOptimizeForBrowser/>
    </w:WordDocument>
  </xml>
  <![endif]-->
  <style>
    @page Section1 {
      size: ${spec.widthMm}mm ${spec.heightMm}mm;
      margin: ${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm;
      mso-header-margin: 10mm;
      mso-footer-margin: 10mm;
      mso-paper-source: 0;
    }
    div.Section1 {
      page: Section1;
    }
    body {
      font-family: 'Times New Roman', Georgia, serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
    }
    v\\:* { behavior: url(#default#VML); }
    o\\:* { behavior: url(#default#VML); }
    w\\:* { behavior: url(#default#VML); }
  </style>
</head>
<body>
  <!--[if gte vml 1]>
  <v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f">
    <v:stroke joinstyle="miter"/>
    <v:formulas>
      <v:f eqn="if lineDrawn pixelLineWidth 0"/>
      <v:f eqn="sum @0 1 0"/>
      <v:f eqn="sum 0 0 @1"/>
      <v:f eqn="prod @2 1 2"/>
      <v:f eqn="prod @3 21600 pixelWidth"/>
      <v:f eqn="prod @3 21600 pixelHeight"/>
      <v:f eqn="sum @0 0 1"/>
      <v:f eqn="prod @6 1 2"/>
      <v:f eqn="prod @7 21600 pixelWidth"/>
      <v:f eqn="sum @8 21600 0"/>
      <v:f eqn="prod @7 21600 pixelHeight"/>
      <v:f eqn="sum @10 21600 0"/>
    </v:formulas>
    <v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/>
    <o:lock v:ext="edit" aspectratio="t"/>
  </v:shapetype>
  <![endif]-->
  <div class="Section1">
    ${bodyHtml}
  </div>
</body>
</html>`;

  const boundary = '----=_NextPart_PantauVokasi_Doc_001';
  const wrapBase64 = (b64: string) => b64.replace(/(.{76})/g, '$1\r\n');

  const parts: string[] = [
    'MIME-Version: 1.0',
    `Content-Type: multipart/related; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="utf-8"',
    'Content-Location: file:///C:/PantauVokasi/surat.htm',
    'Content-Transfer-Encoding: 8bit',
    '',
    fullHtml,
    '',
  ];

  const pushImagePart = (filename: string, asset: NormalizedPngAsset | null) => {
    if (!asset) return;
    parts.push(
      `--${boundary}`,
      `Content-Location: file:///C:/PantauVokasi/${filename}`,
      `Content-ID: <${filename}>`,
      'Content-Transfer-Encoding: base64',
      'Content-Type: image/png',
      '',
      wrapBase64(asset.base64),
      ''
    );
  };

  pushImagePart('logo_provinsi.png', provPng);
  pushImagePart('logo_sekolah.png', sekPng);
  pushImagePart('ttd_stempel.png', ttdPng);

  parts.push(`--${boundary}--`, '');

  const mhtmlPayload = parts.join('\r\n');
  const blob = new Blob([mhtmlPayload], {
    type: 'application/msword;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeBase = params.jenis.replace(/[^a-z_]/gi, '');
  const filename = `Surat_${safeBase}_${params.tanggalSurat || 'PKL'}.doc`;
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return filename;
}

/**
 * Generates and downloads a crisp vector PDF formatted cleanly to the exact
 * selected paper size (A4 default, F4, Letter, Legal) and millimeter margins.
 */
export async function downloadSuratPdf(params: SuratAdminParams): Promise<string> {
  const kop = { ...DEFAULT_KOP_SURAT, ...(params.kopSurat || {}) };
  const pageCfg = normalizePagePrintSettings(params.pageSettings);
  const spec = PAPER_SIZE_SPECS[pageCfg.paperSize];
  const m = pageCfg.margin;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [spec.widthMm, spec.heightMm],
    compress: true,
  });

  const pageW = spec.widthMm;
  const pageH = spec.heightMm;
  const contentW = pageW - m.left - m.right;
  const maxY = pageH - m.bottom;

  const [provPng, sekPng, ttdPng] = await Promise.all([
    normalizeImageToPng(kop.logoProvinsiDataUrl),
    normalizeImageToPng(kop.logoDataUrl),
    normalizeImageToPng(kop.ttdDataUrl, { knockOutWhite: true }),
  ]);

  let y = m.top;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > maxY) {
      doc.addPage([pageW, pageH]);
      y = m.top;
      return true;
    }
    return false;
  };

  // --- 1. KOP SURAT ---
  const logoBoxMm = 22.5;
  const headerStartY = y;

  if (provPng) {
    const fit = fitProportionalDimensions(provPng.width, provPng.height, logoBoxMm, logoBoxMm);
    const logoY = headerStartY + Math.max(0, (logoBoxMm - fit.height) / 2);
    doc.addImage(provPng.dataUrl, 'PNG', m.left, logoY, fit.width, fit.height);
  }

  if (sekPng) {
    const fit = fitProportionalDimensions(sekPng.width, sekPng.height, logoBoxMm, logoBoxMm);
    const logoX = pageW - m.right - fit.width;
    const logoY = headerStartY + Math.max(0, (logoBoxMm - fit.height) / 2);
    doc.addImage(sekPng.dataUrl, 'PNG', logoX, logoY, fit.width, fit.height);
  } else {
    const bx = pageW - m.right - 18;
    doc.setDrawColor(30, 41, 59);
    doc.setLineWidth(0.5);
    doc.roundedRect(bx, headerStartY + 2, 18, 18, 2, 2);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('SMK', bx + 9, headerStartY + 12.2, { align: 'center' });
  }

  const textCenterX = pageW / 2;
  const headerTextMaxW = Math.max(70, contentW - logoBoxMm * 2 - 4);

  const fitPdfSingleLine = (text: string, startPt: number, minPt: number, bold: boolean): number => {
    doc.setFont('times', bold ? 'bold' : 'normal');
    let pt = startPt;
    while (pt > minPt) {
      doc.setFontSize(pt);
      if (doc.getTextWidth(text) <= headerTextMaxW) return pt;
      pt = Number((pt - 0.3).toFixed(1));
    }
    return minPt;
  };

  let hy = headerStartY + 3.6;

  const subText = (kop.subJudul || '').toUpperCase();
  const subPt = fitPdfSingleLine(subText, 9.5, 7.2, true);
  doc.setFont('times', 'bold');
  doc.setFontSize(subPt);
  doc.setTextColor(51, 65, 85);
  const subLines = doc.splitTextToSize(subText, headerTextMaxW) as string[];
  doc.text(subLines, textCenterX, hy, { align: 'center' });
  hy += subLines.length * 3.5;

  const schoolText = kop.namaSekolah || '';
  const schoolPt = fitPdfSingleLine(schoolText, 16.5, 13.0, true);
  doc.setFont('times', 'bold');
  doc.setFontSize(schoolPt);
  doc.setTextColor(15, 23, 42);
  const schoolLines = doc.splitTextToSize(schoolText, headerTextMaxW) as string[];
  doc.text(schoolLines, textCenterX, hy + 1.2, { align: 'center' });
  hy += schoolLines.length * 5.3 + 0.5;

  const addrText = kop.alamatSekolah || '';
  const addrPt = fitPdfSingleLine(addrText, 8.8, 6.2, false);
  doc.setFont('times', 'normal');
  doc.setFontSize(addrPt);
  doc.setTextColor(51, 65, 85);
  const addrLines = doc.splitTextToSize(addrText, headerTextMaxW) as string[];
  doc.text(addrLines, textCenterX, hy + 0.3, { align: 'center' });
  hy += addrLines.length * 3.2;

  const contactText = kop.kontakSekolah || '';
  const contactPt = fitPdfSingleLine(contactText, 8.2, 6.0, false);
  doc.setFontSize(contactPt);
  doc.setTextColor(71, 85, 105);
  const contactLines = doc.splitTextToSize(contactText, headerTextMaxW) as string[];
  doc.text(contactLines, textCenterX, hy + 0.2, { align: 'center' });
  hy += contactLines.length * 3.0;

  const kopBottomY = Math.max(headerStartY + logoBoxMm + 1, hy + 1.2);
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.75);
  doc.line(m.left, kopBottomY, pageW - m.right, kopBottomY);
  doc.setLineWidth(0.25);
  doc.line(m.left, kopBottomY + 1.0, pageW - m.right, kopBottomY + 1.0);

  y = kopBottomY + 6;

  const tglIndo = formatTanggalIndonesia(params.tanggalSurat);
  doc.setTextColor(15, 23, 42);

  const drawParagraph = (text: string, fontSize = 10.5, lineHeight = 4.9, bold = false) => {
    doc.setFont('times', bold ? 'bold' : 'normal');
    doc.setFontSize(fontSize);
    const lines = doc.splitTextToSize(text, contentW) as string[];
    for (const line of lines) {
      ensureSpace(lineHeight + 1);
      doc.text(line, m.left, y);
      y += lineHeight;
    }
  };

  let perihal = 'Permohonan Izin Penempatan Praktik Kerja Lapangan (PKL)';
  if (params.jenis === 'pengantar_penyerahan') {
    perihal = 'Surat Pengantar & Penyerahan Siswa PKL';
  }

  // --- 2. LETTER HEADER & BODY INTRO ---
  if (params.jenis === 'surat_tugas_guru') {
    doc.setFont('times', 'bold');
    doc.setFontSize(12);
    const title = 'SURAT TUGAS';
    doc.text(title, pageW / 2, y, { align: 'center' });
    const titleW = doc.getTextWidth(title);
    doc.setLineWidth(0.35);
    doc.line(pageW / 2 - titleW / 2, y + 0.8, pageW / 2 + titleW / 2, y + 0.8);
    y += 5;

    doc.setFont('times', 'normal');
    doc.setFontSize(10);
    doc.text(`Nomor: ${params.nomorSurat}`, pageW / 2, y, { align: 'center' });
    y += 7;

    drawParagraph(
      `Kepala ${kop.namaSekolah} menugaskan kepada Guru Pembimbing PKL berikut ini:`,
      10.5,
      5
    );
    y += 1.5;

    const taskMeta: Array<[string, string, boolean]> = [
      ['Nama Lengkap', params.guruNama || '-', true],
      ['NIP / NUPTK', params.guruNip || '-', false],
      ['Jabatan Tugas', params.guruJabatan || 'Guru Pembimbing PKL', false],
      ['Periode Supervisi', params.periodeLabel, false],
    ];
    for (const [label, val, isBold] of taskMeta) {
      ensureSpace(5);
      doc.setFont('times', 'normal');
      doc.setFontSize(10);
      doc.text(label, m.left, y);
      doc.text(':', m.left + 38, y);
      doc.setFont('times', isBold ? 'bold' : 'normal');
      const wrapped = doc.splitTextToSize(val, contentW - 41) as string[];
      doc.text(wrapped, m.left + 41, y);
      y += Math.max(1, wrapped.length) * 4.5;
    }
    y += 2;
    drawParagraph(
      'Untuk melaksanakan monitoring, pembimbingan lapangan, dan penyusunan berita acara supervisi bagi daftar siswa & lokasi DU/DI berikut:',
      10.5,
      4.9
    );
  } else {
    doc.setFont('times', 'normal');
    doc.setFontSize(10);
    const dateStr = `${kop.kotaTerbit}, ${tglIndo}`;
    const dateW = doc.getTextWidth(dateStr);
    doc.text(dateStr, pageW - m.right, y, { align: 'right' });

    const metaWidth = Math.max(70, contentW - dateW - 6);
    const metaRows: Array<[string, string, boolean]> = [
      ['Nomor', params.nomorSurat, false],
      ['Lampiran', '1 (Satu) Berkas Daftar Peserta', false],
      ['Perihal', perihal, true],
    ];
    for (const [idx, [k, v, b]] of metaRows.entries()) {
      doc.setFont('times', 'normal');
      doc.text(k, m.left, y);
      doc.text(':', m.left + 20, y);
      doc.setFont('times', b ? 'bold' : 'normal');
      const avail = idx === 0 ? metaWidth - 23 : contentW - 23;
      const lines = doc.splitTextToSize(v, avail) as string[];
      doc.text(lines, m.left + 23, y);
      y += Math.max(1, lines.length) * 4.6;
    }

    y += 3;
    doc.setFont('times', 'normal');
    doc.setFontSize(10.5);
    doc.text('Yth. Pimpinan / HRD ', m.left, y);
    const prefixW = doc.getTextWidth('Yth. Pimpinan / HRD ');
    doc.setFont('times', 'bold');
    const compLines = doc.splitTextToSize(
      params.namaPerusahaan || 'Mitra Industri/DU/DI',
      contentW - prefixW
    ) as string[];
    doc.text(compLines, m.left + prefixW, y);
    y += compLines.length * 4.6;

    doc.setFont('times', 'normal');
    const addrCompLines = doc.splitTextToSize(
      params.alamatPerusahaan || 'Di Tempat',
      contentW
    ) as string[];
    doc.text(addrCompLines, m.left, y);
    y += addrCompLines.length * 4.6 + 2.5;

    if (params.jenis === 'permohonan_izin') {
      drawParagraph(
        `Dengan hormat, dalam rangka pelaksanaan program link and match pendidikan kejuruan serta pemenuhan kurikulum Praktik Kerja Lapangan (PKL) siswa ${kop.namaSekolah}, kami mengajukan permohonan izin agar siswa/i kami dapat melaksanakan PKL di perusahaan/instansi yang Bapak/Ibu pimpin pada periode ${params.periodeLabel}. Adapun data peserta yang kami ajukan adalah sebagai berikut:`,
        10.5,
        4.9
      );
    } else {
      const picSuffix = params.namaPimpinanDudi
        ? ` di bawah arahan ${params.namaPimpinanDudi}`
        : '';
      drawParagraph(
        `Dengan hormat, menindaklanjuti persetujuan penempatan Praktik Kerja Lapangan (PKL) periode ${params.periodeLabel}, bersama surat ini kami menyerahkan siswa-siswi ${kop.namaSekolah} untuk mengikuti kegiatan PKL dan bimbingan teknis di ${params.namaPerusahaan || 'Mitra Industri'}${picSuffix}.`,
        10.5,
        4.9
      );
    }
  }

  y += 2;

  // --- 3. STUDENT TABLE WITH PAGINATION ---
  const isTugas = params.jenis === 'surat_tugas_guru';
  const colRatios = isTugas
    ? [0.06, 0.16, 0.25, 0.12, 0.21, 0.2]
    : [0.07, 0.18, 0.31, 0.15, 0.29];
  const colWidths = colRatios.map((r) => Number((contentW * r).toFixed(2)));
  const colHeaders = isTugas
    ? ['No', 'NIS / NISN', 'Nama Lengkap Siswa', 'Kelas', 'Kompetensi Keahlian', 'Lokasi DU/DI']
    : ['No', 'NIS / NISN', 'Nama Lengkap Siswa', 'Kelas', 'Kompetensi Keahlian'];

  const drawTableHeader = () => {
    const headerH = 7.5;
    ensureSpace(headerH + 8);
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.25);
    let cx = m.left;
    doc.setFont('times', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);

    colHeaders.forEach((title, idx) => {
      const w = colWidths[idx];
      doc.rect(cx, y, w, headerH, 'FD');
      const align = idx === 0 ? 'center' : 'left';
      const tx = idx === 0 ? cx + w / 2 : cx + 2;
      doc.text(title, tx, y + 4.9, { align });
      cx += w;
    });
    y += headerH;
  };

  drawTableHeader();

  if (params.siswaList.length === 0) {
    const emptyH = 9;
    ensureSpace(emptyH);
    doc.setDrawColor(51, 65, 85);
    doc.rect(m.left, y, contentW, emptyH, 'D');
    doc.setFont('times', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Pilih siswa pada panel di atas untuk mengisi daftar lampiran surat.',
      m.left + contentW / 2,
      y + 5.7,
      { align: 'center' }
    );
    y += emptyH;
  } else {
    params.siswaList.forEach((s, idx) => {
      const vals = isTugas
        ? [
            String(idx + 1),
            s.nisNisn || '-',
            s.namaSiswa || '-',
            s.kelas || '-',
            s.programKeahlian || '-',
            s.namaPerusahaan || '-',
          ]
        : [
            String(idx + 1),
            s.nisNisn || '-',
            s.namaSiswa || '-',
            s.kelas || '-',
            s.programKeahlian || '-',
          ];

      doc.setFontSize(9);
      const cellLines = vals.map((val, cIdx) => {
        doc.setFont('times', cIdx === 2 ? 'bold' : 'normal');
        return doc.splitTextToSize(val, Math.max(6, colWidths[cIdx] - 3.5)) as string[];
      });
      const maxLines = Math.max(...cellLines.map((l) => l.length), 1);
      const rowH = Math.max(6.8, maxLines * 3.9 + 2.8);

      if (ensureSpace(rowH)) {
        drawTableHeader();
      }

      let cx = m.left;
      doc.setDrawColor(51, 65, 85);
      doc.setLineWidth(0.22);
      doc.setTextColor(15, 23, 42);

      cellLines.forEach((lines, cIdx) => {
        const w = colWidths[cIdx];
        doc.rect(cx, y, w, rowH, 'D');
        doc.setFont('times', cIdx === 2 ? 'bold' : 'normal');
        const tx = cIdx === 0 ? cx + w / 2 : cx + 1.8;
        lines.forEach((ln, lIdx) => {
          doc.text(ln, tx, y + 4.3 + lIdx * 3.9, {
            align: cIdx === 0 ? 'center' : 'left',
          });
        });
        cx += w;
      });
      y += rowH;
    });
  }

  y += 4;

  // --- 4. CATATAN & CLOSING ---
  if (params.catatanTambahan) {
    drawParagraph(`Catatan Koordinator PKL: ${params.catatanTambahan}`, 9.5, 4.5, false);
    y += 1.5;
  }

  const closingText =
    params.jenis === 'permohonan_izin'
      ? 'Besar harapan kami Bapak/Ibu berkenan menerima permohonan ini. Atas perhatian dan kerja sama yang baik, kami ucapkan terima kasih.'
      : params.jenis === 'pengantar_penyerahan'
        ? `Selama pelaksanaan PKL, siswa wajib mematuhi tata tertib keselamatan kerja (K3) dan peraturan perusahaan. Pembimbing sekolah yang ditugaskan adalah ${params.guruNama || kop.ketuaPokjaPkl}.`
        : 'Setelah melaksanakan tugas monitoring, guru wajib mengunggah bukti foto kunjungan dan berita acara melalui sistem PantauVokasi.';

  drawParagraph(closingText, 10.5, 4.9, false);

  // --- 5. SIGNATURE BLOCK + TRANSPARENT STAMP/TTD ---
  y += 5;
  ensureSpace(40);

  const sigBlockW = Math.min(68, contentW * 0.48);
  const sigX = pageW - m.right - sigBlockW;
  const sigTopY = y;

  doc.setFont('times', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`${kop.kotaTerbit}, ${tglIndo}`, sigX, y);
  y += 4.5;

  const signerTitleLines = doc.splitTextToSize(`Kepala ${kop.namaSekolah},`, sigBlockW) as string[];
  doc.text(signerTitleLines, sigX, y);
  y += signerTitleLines.length * 4.5;

  // Space for handwritten/digital signature
  y += 16;

  doc.setFont('times', 'bold');
  doc.text(kop.kepalaSekolah || '-', sigX, y);
  const nameW = doc.getTextWidth(kop.kepalaSekolah || '-');
  doc.setLineWidth(0.3);
  doc.line(sigX, y + 0.8, sigX + nameW, y + 0.8);
  y += 4.5;

  doc.setFont('times', 'normal');
  doc.setFontSize(9.5);
  doc.text(`NIP. ${kop.nipKepalaSekolah || '-'}`, sigX, y);

  if (ttdPng) {
    const ttdFitMm = fitProportionalDimensions(ttdPng.width, ttdPng.height, 58, 30);
    const ttdDrawX = Math.max(m.left, sigX - 16);
    const ttdDrawY = sigTopY + 3.5;
    doc.addImage(ttdPng.dataUrl, 'PNG', ttdDrawX, ttdDrawY, ttdFitMm.width, ttdFitMm.height);
  }

  const safeBase = params.jenis.replace(/[^a-z_]/gi, '');
  const filename = `Surat_${safeBase}_${params.tanggalSurat || 'PKL'}.pdf`;
  doc.save(filename);
  return filename;
}

export function exportRekapNilaiRaporExcel(params: {
  siswaRows: MasterSiswaComputed[];
  settings: PklSettings;
  filenamePrefix?: string;
}): string {
  const headers = [
    'No',
    'NIS / NISN',
    'Nama Lengkap Siswa',
    'Kelas',
    'Program Keahlian',
    'Konsentrasi',
    'Perusahaan / DU/DI',
    'Guru Pembimbing',
    'Kehadiran (%)',
    `Nilai DU/DI (${params.settings.bobotDudi}%)`,
    `Nilai Sekolah (${params.settings.bobotSekolah}%)`,
    'Nilai Akhir PKL',
    'Predikat',
    `Kelulusan (KKM ${params.settings.nilaiKkm})`,
    'Status Sertifikat',
  ];

  const predikatLabel = (nilai: number) => {
    if (nilai >= 86) return 'Sangat Baik';
    if (nilai >= 75) return 'Baik';
    if (nilai >= 60) return 'Cukup';
    return 'Kurang';
  };

  const aoa: (string | number)[][] = [headers];
  params.siswaRows.forEach((r, idx) => {
    aoa.push([
      idx + 1,
      sanitizeSpreadsheetExportCell(r.nisNisn),
      sanitizeSpreadsheetExportCell(r.namaSiswa),
      sanitizeSpreadsheetExportCell(r.kelas),
      sanitizeSpreadsheetExportCell(r.programKeahlian),
      sanitizeSpreadsheetExportCell(r.konsentrasi),
      sanitizeSpreadsheetExportCell(r.namaPerusahaan || '-'),
      sanitizeSpreadsheetExportCell(r.guruPembimbing || '-'),
      r.persentaseKehadiran,
      r.nilaiDudi,
      r.nilaiSekolah,
      r.nilaiAkhir,
      predikatLabel(r.nilaiAkhir),
      r.statusKelulusan,
      r.statusSertifikat,
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 16 },
    { wch: 26 },
    { wch: 14 },
    { wch: 28 },
    { wch: 24 },
    { wch: 28 },
    { wch: 24 },
    { wch: 14 },
    { wch: 16 },
    { wch: 18 },
    { wch: 15 },
    { wch: 14 },
    { wch: 18 },
    { wch: 20 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap_Nilai_Rapor_PKL');
  const today = new Date().toISOString().slice(0, 10);
  const filename = `${params.filenamePrefix || 'Rekap_Nilai_Rapor_PKL'}_${today}.xlsx`;
  XLSX.writeFile(wb, filename);
  return filename;
}

export function buildVerifyCertificateUrl(certId: string): string {
  if (typeof window === 'undefined') return `?verify=${encodeURIComponent(certId)}`;
  return `${window.location.origin}/?verify=${encodeURIComponent(certId)}`;
}

export function buildCertificateCardHtml(params: {
  cert: SertifikatPkl;
  kop?: KopSuratSettings;
  qrSvg: string;
}): string {
  const kop = { ...DEFAULT_KOP_SURAT, ...(params.kop || {}) };
  const c = params.cert;
  const tgl = formatTanggalIndonesia(c.tanggalTerbit);
  const logoHtml = isSafeImageDataUrl(kop.logoDataUrl)
    ? `<img src="${kop.logoDataUrl}" alt="Logo" style="height:64px;width:64px;object-fit:contain;" />`
    : `<div style="width:58px;height:58px;border:2px solid #047857;border-radius:12px;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:16px;color:#065f46;">PV</div>`;
  const ttdHtml = isSafeImageDataUrl(kop.ttdDataUrl)
    ? `<img src="${kop.ttdDataUrl}" alt="TTD" style="height:54px;object-fit:contain;margin:2px auto;" />`
    : `<div style="height:48px;"></div>`;

  return `
    <div style="border:6px double #047857;padding:22px 28px;background:#ffffff;color:#0f172a;font-family:Georgia,serif;position:relative;page-break-after:always;">
      <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:14px;">
        <div style="display:flex;align-items:center;gap:12px;">
          ${logoHtml}
          <div>
            <div style="font-size:10px;font-weight:700;letter-spacing:0.08em;color:#047857;text-transform:uppercase;">${escapeHtml(kop.subJudul)}</div>
            <div style="font-size:16px;font-weight:800;color:#0f172a;">${escapeHtml(kop.namaSekolah)}</div>
            <div style="font-size:10px;color:#475569;">${escapeHtml(kop.alamatSekolah)}</div>
          </div>
        </div>
        <div style="text-align:right;font-family:monospace;font-size:10.5px;color:#334155;">
          <div>NOMOR SERTIFIKAT</div>
          <div style="font-weight:700;color:#0f172a;">${escapeHtml(c.certNumber)}</div>
        </div>
      </div>

      <div style="text-align:center;margin:10px 0 14px 0;">
        <div style="font-size:24px;font-weight:800;letter-spacing:0.12em;color:#064e3b;">SERTIFIKAT PRAKTIK KERJA LAPANGAN</div>
        <div style="font-size:12px;color:#475569;margin-top:4px;">Diberikan sebagai pengakuan resmi atas penyelesaian Program Praktik Kerja Lapangan (PKL) kepada:</div>
        <div style="font-size:22px;font-weight:800;color:#0f172a;margin:10px 0 4px 0;text-decoration:underline;">${escapeHtml(c.siswaName)}</div>
        <div style="font-size:12.5px;color:#334155;">
          Kelas <strong>${escapeHtml(c.kelas)}</strong> · Kompetensi Keahlian <strong>${escapeHtml(c.jurusan)}</strong>
        </div>
      </div>

      <p style="text-align:center;font-size:12.5px;max-width:680px;margin:0 auto 14px auto;line-height:1.55;">
        Telah melaksanakan Praktik Kerja Lapangan (PKL) secara penuh di <strong>${escapeHtml(c.perusahaanName)}</strong>
        pada periode <strong>${escapeHtml(c.periodeLabel)}</strong> dan dinyatakan <strong>LULUS</strong> dengan hasil evaluasi:
      </p>

      <div style="display:flex;justify-content:center;gap:24px;margin-bottom:14px;">
        <div style="border:1.5px solid #cbd5e1;border-radius:8px;padding:8px 20px;text-align:center;">
          <div style="font-size:10px;text-transform:uppercase;color:#64748b;">Nilai Akhir</div>
          <div style="font-size:20px;font-weight:800;color:#047857;font-family:monospace;">${c.nilaiAkhir}</div>
        </div>
        <div style="border:1.5px solid #cbd5e1;border-radius:8px;padding:8px 20px;text-align:center;">
          <div style="font-size:10px;text-transform:uppercase;color:#64748b;">Predikat</div>
          <div style="font-size:18px;font-weight:800;color:#0f172a;">${escapeHtml(c.predikat)}</div>
        </div>
      </div>

      <div style="display:flex;align-items:flex-end;justify-content:space-between;margin-top:12px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <div style="width:94px;height:94px;border:1px solid #cbd5e1;padding:4px;background:#fff;">${params.qrSvg}</div>
          <div style="font-size:9.5px;color:#475569;max-width:170px;line-height:1.35;">
            <div style="font-weight:700;color:#0f172a;">QR Validasi Keaslian</div>
            <div>ID Ledger: ${escapeHtml(c.id)}</div>
            <div>Pindai untuk verifikasi keaslian sertifikat resmi PantauVokasi.</div>
          </div>
        </div>

        <div style="text-align:center;min-width:220px;font-size:12px;">
          <div>${escapeHtml(kop.kotaTerbit)}, ${escapeHtml(tgl)}</div>
          <div>${escapeHtml(c.penandatanganJabatan)}</div>
          ${ttdHtml}
          <div style="font-weight:700;text-decoration:underline;">${escapeHtml(c.penandatanganNama)}</div>
          <div style="font-size:10.5px;">NIP. ${escapeHtml(kop.nipKepalaSekolah)}</div>
        </div>
      </div>
    </div>
  `;
}
