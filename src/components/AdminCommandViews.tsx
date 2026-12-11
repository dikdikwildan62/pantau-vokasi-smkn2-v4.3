import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Award,
  Building2,
  Calendar,
  CheckCircle2,
  Database,
  Download,
  FileText,
  KeyRound,
  Lock,
  Minus,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  buildVerifyCertificateUrl,
  clampMarginMm,
  compressImageAssetToDataUrl,
  computeKopTextMetrics,
  DEFAULT_PAGE_PRINT_SETTINGS,
  downloadSuratPdf,
  downloadSuratWord,
  exportRekapNilaiRaporExcel,
  formatTanggalIndonesia,
  generateQrDataUrl,
  MARGIN_PRESETS,
  normalizePagePrintSettings,
  PAPER_SIZE_SPECS,
  type JenisSuratAdmin,
  type PageMarginMm,
  type PagePrintSettings,
  type PaperSizeId,
  type SuratAdminParams,
  type SuratStudentRow,
} from '../lib/dokumenPkl';
import {
  DEFAULT_ASPEK_NILAI,
  DEFAULT_GELOMBANG_LIST,
  DEFAULT_KOP_SURAT,
  enrichMasterSiswa,
  MAX_DUDI_CAPACITY,
  MAX_SISWA_CAPACITY,
} from '../lib/pklMaster';
import {
  adminAutoCreateSiswaAccounts,
  adminRequestPasswordReset,
  adminToggleUserActive,
  computePredikat,
  getUserRoleLabel,
  issueSertifikatPklBatch,
  logExportAudit,
  reviewPengajuanDudi,
  savePklSettings,
  submitPengajuanDudi,
  todayLocalISO,
  updateSertifikatStatus,
  verifySertifikatById,
} from '../lib/pklService';
import { isSafeImageDataUrl } from '../lib/presensiUtils';
import type {
  AspekNilaiBobot,
  GelombangPkl,
  GuruProfile,
  KopSuratSettings,
  MasterSiswaPKL,
  MenuId,
  MitraDudi,
  PengajuanDudi,
  PenempatanPKL,
  PenilaianPKL,
  PklSettings,
  SertifikatPkl,
  SiswaProfile,
  UserAuth,
  UserRole,
} from '../types/pkl';

// ============================================================================
// 1. PENGAJUAN DUDI MANDIRI (Siswa Ajukan + Admin Persetujuan)
// ============================================================================
interface PengajuanDudiViewProps {
  actorUid: string;
  actorName: string;
  effectiveRole: UserRole;
  pengajuanList: PengajuanDudi[];
  mitraDudi: MitraDudi[];
  placements: PenempatanPKL[];
  masterSiswa: MasterSiswaPKL[];
  settings: PklSettings;
}

export function PengajuanDudiView({
  actorUid,
  actorName,
  effectiveRole,
  pengajuanList,
  mitraDudi,
  placements,
  masterSiswa,
  settings,
}: PengajuanDudiViewProps) {
  const isAdmin = effectiveRole === 'admin';
  const [filterStatus, setFilterStatus] = useState<'semua' | 'menunggu' | 'disetujui' | 'ditolak'>(
    'semua'
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Siswa submission form states
  const myMaster = useMemo(
    () =>
      masterSiswa.find((s) => s.siswaUid === actorUid) ||
      masterSiswa.find(
        (s) => s.namaSiswa.trim().toLowerCase() === actorName.trim().toLowerCase()
      ) ||
      null,
    [masterSiswa, actorUid, actorName]
  );
  const myPlacement = placements[0] || null;
  const activeGelombang =
    settings.gelombangList?.find((g) => g.aktif)?.nama ||
    settings.gelombangList?.[0]?.nama ||
    'Gelombang 1';

  const [namaPerusahaan, setNamaPerusahaan] = useState('');
  const [bidangUsaha, setBidangUsaha] = useState('');
  const [alamatDudi, setAlamatDudi] = useState('');
  const [kota, setKota] = useState('');
  const [namaPic, setNamaPic] = useState('');
  const [noTelpPic, setNoTelpPic] = useState('');
  const [anggotaKelompok, setAnggotaKelompok] = useState('');
  const [gelombang, setGelombang] = useState(activeGelombang);
  const [catatanPengajuan, setCatatanPengajuan] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Admin review states
  const [reviewTarget, setReviewTarget] = useState<PengajuanDudi | null>(null);
  const [catatanAdmin, setCatatanAdmin] = useState('');
  const [autoAddMitra, setAutoAddMitra] = useState(true);
  const [reviewing, setReviewing] = useState(false);

  const filteredList = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return pengajuanList.filter((item) => {
      if (filterStatus !== 'semua' && item.status !== filterStatus) return false;
      if (!q) return true;
      return (
        item.siswaName.toLowerCase().includes(q) ||
        item.namaPerusahaan.toLowerCase().includes(q) ||
        item.kota.toLowerCase().includes(q) ||
        item.siswaJurusan.toLowerCase().includes(q)
      );
    });
  }, [pengajuanList, filterStatus, searchTerm]);

  const handleSubmitPengajuan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (namaPerusahaan.trim().length < 2 || alamatDudi.trim().length < 3) {
      setFeedback({
        type: 'error',
        text: 'Nama perusahaan minimal 2 karakter dan alamat lengkap DU/DI minimal 3 karakter.',
      });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await submitPengajuanDudi({
        siswaUid: actorUid,
        siswaName: myMaster?.namaSiswa || myPlacement?.siswaName || actorName,
        siswaKelas: myMaster?.kelas || myPlacement?.siswaKelas || 'XII',
        siswaJurusan:
          myMaster?.programKeahlian || myPlacement?.siswaJurusan || 'Kompetensi Keahlian',
        anggotaKelompok: anggotaKelompok.trim(),
        namaPerusahaan: namaPerusahaan.trim(),
        bidangUsaha: bidangUsaha.trim() || 'Industri & Jasa',
        alamatDudi: alamatDudi.trim(),
        kota: kota.trim() || '-',
        namaPic: namaPic.trim(),
        noTelpPic: noTelpPic.trim(),
        gelombang,
        catatanPengajuan: catatanPengajuan.trim(),
      });
      setNamaPerusahaan('');
      setBidangUsaha('');
      setAlamatDudi('');
      setKota('');
      setNamaPic('');
      setNoTelpPic('');
      setAnggotaKelompok('');
      setCatatanPengajuan('');
      setFeedback({
        type: 'success',
        text: 'Pengajuan tempat PKL mandiri berhasil dikirim ke Admin / Pokja PKL.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim pengajuan tempat PKL.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewDecision = async (decision: 'disetujui' | 'ditolak') => {
    if (!reviewTarget || reviewing) return;
    setReviewing(true);
    setFeedback(null);
    try {
      await reviewPengajuanDudi({
        pengajuan: reviewTarget,
        status: decision,
        catatanAdmin: catatanAdmin.trim(),
        adminUid: actorUid,
        adminName: actorName,
        autoAddMitraDudi: decision === 'disetujui' && autoAddMitra,
        existingDudi: mitraDudi,
      });
      setFeedback({
        type: 'success',
        text:
          decision === 'disetujui'
            ? `Pengajuan ${reviewTarget.namaPerusahaan} disetujui${autoAddMitra ? ' & ditambahkan ke Database Mitra DU/DI' : ''}.`
            : `Pengajuan ${reviewTarget.namaPerusahaan} ditolak.`,
      });
      setReviewTarget(null);
      setCatatanAdmin('');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses persetujuan pengajuan.',
      });
    } finally {
      setReviewing(false);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`rounded-2xl border p-4 flex items-start justify-between gap-3 text-xs ${
            feedback.type === 'success' ? 'pv-success-box' : 'pv-danger-box'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-words font-medium">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg hover:opacity-75 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!isAdmin && (
        <form
          onSubmit={handleSubmitPengajuan}
          className="pv-surface border rounded-2xl p-5 space-y-4"
        >
          <div>
            <h2 className="font-display text-base font-bold pv-heading">
              Ajukan Tempat PKL Mandiri
            </h2>
            <p className="text-xs pv-text-muted mt-0.5">
              Usulkan perusahaan/instansi pilihan Anda atau kelompok untuk diverifikasi dan disetujui oleh Pokja PKL Sekolah.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
            <div>
              <label className="block font-semibold pv-heading mb-1">
                Nama Perusahaan / Instansi *
              </label>
              <input
                type="text"
                required
                value={namaPerusahaan}
                onChange={(e) => setNamaPerusahaan(e.target.value)}
                placeholder="Contoh: PT Karya Teknik Mandiri"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Bidang Usaha</label>
              <input
                type="text"
                value={bidangUsaha}
                onChange={(e) => setBidangUsaha(e.target.value)}
                placeholder="Contoh: Otomotif / Desain / Manufaktur"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Gelombang / Periode</label>
              <select
                value={gelombang}
                onChange={(e) => setGelombang(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              >
                {(settings.gelombangList && settings.gelombangList.length > 0
                  ? settings.gelombangList
                  : DEFAULT_GELOMBANG_LIST
                ).map((g) => (
                  <option key={g.id} value={g.nama}>
                    {g.nama} ({g.tanggalMulai} s.d. {g.tanggalSelesai})
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold pv-heading mb-1">
                Alamat Lengkap DU/DI *
              </label>
              <input
                type="text"
                required
                value={alamatDudi}
                onChange={(e) => setAlamatDudi(e.target.value)}
                placeholder="Jalan, Nomor, Kecamatan..."
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Kota / Kabupaten</label>
              <input
                type="text"
                value={kota}
                onChange={(e) => setKota(e.target.value)}
                placeholder="Contoh: Kota Bandung"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Nama Pimpinan / HRD</label>
              <input
                type="text"
                value={namaPic}
                onChange={(e) => setNamaPic(e.target.value)}
                placeholder="Nama kontak di perusahaan"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">No. Telp / WA PIC</label>
              <input
                type="text"
                value={noTelpPic}
                onChange={(e) => setNoTelpPic(e.target.value)}
                placeholder="0812-xxxx-xxxx"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">
                Anggota Kelompok (Opsional)
              </label>
              <input
                type="text"
                value={anggotaKelompok}
                onChange={(e) => setAnggotaKelompok(e.target.value)}
                placeholder="Pisahkan dengan koma jika berkelompok"
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-semibold pv-heading mb-1">
              Alasan / Keterangan Pengajuan
            </label>
            <textarea
              rows={2}
              value={catatanPengajuan}
              onChange={(e) => setCatatanPengajuan(e.target.value)}
              placeholder="Jelaskan kesesuaian pekerjaan di perusahaan dengan jurusan Anda..."
              className="w-full px-3 py-2 rounded-xl border pv-input"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[42px] px-5 py-2 rounded-xl pv-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'Mengirim Pengajuan...' : 'Kirim Pengajuan Tempat PKL'}
          </button>
        </form>
      )}

      {/* List / Admin Verification Queue */}
      <div className="pv-surface border rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b pv-divider flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold pv-heading">
              {isAdmin
                ? 'Persetujuan Pengajuan Tempat PKL Mandiri'
                : 'Riwayat Pengajuan Tempat PKL Saya'}
            </h2>
            <p className="text-xs pv-text-muted">
              {isAdmin
                ? 'Verifikasi usulan lokasi PKL dari siswa dan daftarkan otomatis ke Mitra DU/DI jika disetujui.'
                : 'Pantau status verifikasi pengajuan DU/DI mandiri dari Koordinator PKL.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 pv-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari siswa atau perusahaan..."
                className="min-h-[38px] pl-8 pr-3 py-1.5 text-xs rounded-xl border pv-input"
              />
            </div>
            <div className="flex items-center gap-1 p-1 pv-surface-subtle border rounded-xl">
              {(['semua', 'menunggu', 'disetujui', 'ditolak'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilterStatus(st)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                    filterStatus === st ? 'pv-btn-primary' : 'pv-text-secondary'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="pv-divide">
          {filteredList.length === 0 ? (
            <div className="p-8 text-center text-xs pv-text-muted">
              Belum ada pengajuan tempat PKL mandiri pada filter ini.
            </div>
          ) : (
            filteredList.map((item) => (
              <div key={item.id} className="p-4 sm:p-5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-bold pv-heading">
                        {item.namaPerusahaan}
                      </span>
                      {item.bidangUsaha && (
                        <span className="px-2 py-0.5 rounded-md pv-surface-subtle border text-[11px] pv-text-secondary">
                          {item.bidangUsaha}
                        </span>
                      )}
                    </div>
                    <div className="pv-text-secondary">
                      Pengusul: <strong className="pv-heading">{item.siswaName}</strong> ({item.siswaKelas} ·{' '}
                      {item.siswaJurusan})
                    </div>
                    <div className="pv-text-muted">
                      Alamat: {item.alamatDudi} ({item.kota}) · PIC: {item.namaPic || '-'}{' '}
                      {item.noTelpPic ? `(${item.noTelpPic})` : ''}
                    </div>
                    {item.anggotaKelompok && (
                      <div className="pv-text-secondary">
                        Anggota Kelompok: {item.anggotaKelompok}
                      </div>
                    )}
                    {item.gelombang && (
                      <div className="font-mono text-[11px] pv-text-muted">
                        Periode: {item.gelombang}
                      </div>
                    )}
                    {item.catatanPengajuan && (
                      <p className="pv-text-secondary italic">"{item.catatanPengajuan}"</p>
                    )}
                    {item.catatanAdmin && (
                      <div className="p-2.5 rounded-xl pv-surface-subtle border">
                        <strong className="pv-heading">Catatan Koordinator PKL:</strong>{' '}
                        {item.catatanAdmin}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase border ${
                        item.status === 'disetujui'
                          ? 'pv-accent-soft border-transparent'
                          : item.status === 'ditolak'
                            ? 'pv-danger-box'
                            : 'pv-warn-box'
                      }`}
                    >
                      {item.status}
                    </span>
                    {isAdmin && item.status === 'menunggu' && (
                      <button
                        type="button"
                        onClick={() => {
                          setReviewTarget(item);
                          setCatatanAdmin('');
                          setAutoAddMitra(true);
                        }}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl pv-btn-primary text-xs font-semibold cursor-pointer"
                      >
                        Proses Persetujuan
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Modal Review Admin */}
      {isAdmin && reviewTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setReviewTarget(null)}
        >
          <div
            className="w-full max-w-lg pv-surface-elevated border rounded-2xl p-5 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b pv-divider">
              <div>
                <h3 className="font-display text-sm font-bold pv-heading">
                  Verifikasi Pengajuan: {reviewTarget.namaPerusahaan}
                </h3>
                <p className="text-[11px] pv-text-muted">
                  Pengusul: {reviewTarget.siswaName} ({reviewTarget.siswaKelas})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewTarget(null)}
                className="p-1.5 rounded-lg pv-btn-ghost cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block font-semibold pv-heading mb-1">
                Catatan Koordinator PKL (Dikirim ke Siswa)
              </label>
              <textarea
                rows={3}
                value={catatanAdmin}
                onChange={(e) => setCatatanAdmin(e.target.value)}
                placeholder="Contoh: Disetujui, silakan cetak surat pengantar di Pokja PKL."
                className="w-full px-3 py-2 rounded-xl border pv-input"
              />
            </div>

            <label className="flex items-start gap-2 p-3 rounded-xl pv-surface-subtle border cursor-pointer">
              <input
                type="checkbox"
                checked={autoAddMitra}
                onChange={(e) => setAutoAddMitra(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Tambahkan otomatis <strong>{reviewTarget.namaPerusahaan}</strong> ke{' '}
                <strong>Database Mitra DU/DI</strong> apabila disetujui.
              </span>
            </label>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t pv-divider">
              <button
                type="button"
                disabled={reviewing}
                onClick={() => void handleReviewDecision('ditolak')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-60"
              >
                Tolak Pengajuan
              </button>
              <button
                type="button"
                disabled={reviewing}
                onClick={() => void handleReviewDecision('disetujui')}
                className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-accent font-semibold cursor-pointer disabled:opacity-60"
              >
                {reviewing ? 'Memproses...' : 'Setujui Pengajuan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 2. CETAK SURAT ADMINISTRASI PKL (PDF PRINT + WORD .DOC EXPORT)
// ============================================================================
interface CetakSuratAdminViewProps {
  actorUid: string;
  actorName: string;
  masterSiswa: MasterSiswaPKL[];
  mitraDudi: MitraDudi[];
  guruProfiles: GuruProfile[];
  settings: PklSettings;
}

const SURAT_PAGE_SETTINGS_STORAGE_KEY = 'pv_surat_page_settings_v1';
const MM_TO_PX = 96 / 25.4;

export function CetakSuratAdminView({
  actorUid,
  actorName,
  masterSiswa,
  mitraDudi,
  guruProfiles,
  settings,
}: CetakSuratAdminViewProps) {
  const kop = useMemo(
    () => ({ ...DEFAULT_KOP_SURAT, ...(settings.kopSurat || {}) }),
    [settings.kopSurat]
  );

  const [jenis, setJenis] = useState<JenisSuratAdmin>('permohonan_izin');
  const [nomorSurat, setNomorSurat] = useState(
    `001/${kop.prefixNomorSurat || DEFAULT_KOP_SURAT.prefixNomorSurat}`
  );
  const [tanggalSurat, setTanggalSurat] = useState(todayLocalISO());
  const [periodeLabel, setPeriodeLabel] = useState(() => {
    const active = settings.gelombangList?.find((g) => g.aktif) || settings.gelombangList?.[0];
    return active
      ? `${active.nama} (${formatTanggalIndonesia(active.tanggalMulai)} s.d. ${formatTanggalIndonesia(active.tanggalSelesai)})`
      : `Tahun Ajaran ${settings.tahunAjaran || '2026/2027'}`;
  });

  const [selectedDudiId, setSelectedDudiId] = useState(mitraDudi[0]?.id || '');
  const [selectedGuruId, setSelectedGuruId] = useState(guruProfiles[0]?.id || '');
  const [customCompanyName, setCustomCompanyName] = useState('');
  const [customCompanyAddr, setCustomCompanyAddr] = useState('');
  const [customPicName, setCustomPicName] = useState('');
  const [catatanTambahan, setCatatanTambahan] = useState('');

  // Paper size & margin settings (A4 default)
  const [pageSettings, setPageSettings] = useState<PagePrintSettings>(() => {
    if (typeof window === 'undefined') return DEFAULT_PAGE_PRINT_SETTINGS;
    try {
      const saved = window.localStorage.getItem(SURAT_PAGE_SETTINGS_STORAGE_KEY);
      if (saved) {
        return normalizePagePrintSettings(JSON.parse(saved) as Partial<PagePrintSettings>);
      }
    } catch {
      // Ignore storage read error
    }
    return DEFAULT_PAGE_PRINT_SETTINGS;
  });
  const [previewZoomMode, setPreviewZoomMode] = useState<'fit' | 'actual'>('fit');
  const [exportBusy, setExportBusy] = useState<'pdf' | 'word' | null>(null);

  // Student picker filters
  const [filterKelas, setFilterKelas] = useState('ALL');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const letterPrefixDirtyRef = useRef(false);
  const periodeDirtyRef = useRef(false);

  // Scaled A4/Paper preview measurements
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [stageWidthPx, setStageWidthPx] = useState(860);
  const [sheetHeightPx, setSheetHeightPx] = useState(1123);

  const paperSpec = PAPER_SIZE_SPECS[pageSettings.paperSize];

  useEffect(() => {
    try {
      window.localStorage.setItem(SURAT_PAGE_SETTINGS_STORAGE_KEY, JSON.stringify(pageSettings));
    } catch {
      // Ignore storage quota error
    }
  }, [pageSettings]);

  // Keep @page print CSS synchronized with chosen paper size & margins
  useEffect(() => {
    const styleId = 'pv-surat-dynamic-page-style';
    let el = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = styleId;
      document.head.appendChild(el);
    }
    const { top, right, bottom, left } = pageSettings.margin;
    el.textContent = `@media print { @page { size: ${paperSpec.widthMm}mm ${paperSpec.heightMm}mm; margin: ${top}mm ${right}mm ${bottom}mm ${left}mm; } }`;
    return () => {
      el?.remove();
    };
  }, [paperSpec.widthMm, paperSpec.heightMm, pageSettings.margin]);

  useEffect(() => {
    const stageEl = stageRef.current;
    const sheetEl = sheetRef.current;
    if (!stageEl && !sheetEl) return;

    const updateSizes = () => {
      if (stageEl) {
        setStageWidthPx(Math.max(240, stageEl.clientWidth - 24));
      }
      if (sheetEl) {
        setSheetHeightPx(Math.max(400, sheetEl.offsetHeight));
      }
    };
    updateSizes();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSizes);
      return () => window.removeEventListener('resize', updateSizes);
    }

    const observer = new ResizeObserver(updateSizes);
    if (stageEl) observer.observe(stageEl);
    if (sheetEl) observer.observe(sheetEl);
    return () => observer.disconnect();
  }, [pageSettings, jenis, chosenStudentsLengthMarker(selectedStudentIds.length)]);

  useEffect(() => {
    if (!selectedDudiId && mitraDudi[0]?.id) {
      setSelectedDudiId(mitraDudi[0].id);
    }
  }, [mitraDudi, selectedDudiId]);

  useEffect(() => {
    if (!selectedGuruId && guruProfiles[0]?.id) {
      setSelectedGuruId(guruProfiles[0].id);
    }
  }, [guruProfiles, selectedGuruId]);

  useEffect(() => {
    if (!letterPrefixDirtyRef.current && kop.prefixNomorSurat) {
      setNomorSurat(`001/${kop.prefixNomorSurat}`);
    }
  }, [kop.prefixNomorSurat]);

  useEffect(() => {
    if (periodeDirtyRef.current) return;
    const active = settings.gelombangList?.find((g) => g.aktif) || settings.gelombangList?.[0];
    setPeriodeLabel(
      active
        ? `${active.nama} (${formatTanggalIndonesia(active.tanggalMulai)} s.d. ${formatTanggalIndonesia(active.tanggalSelesai)})`
        : `Tahun Ajaran ${settings.tahunAjaran || '2026/2027'}`
    );
  }, [settings.gelombangList, settings.tahunAjaran]);

  const selectedDudi = mitraDudi.find((d) => d.id === selectedDudiId) || null;
  const selectedGuru = guruProfiles.find((g) => g.id === selectedGuruId) || null;

  const resolvedCompanyName = customCompanyName || selectedDudi?.namaPerusahaan || 'Mitra Industri PKL';
  const resolvedCompanyAddr =
    customCompanyAddr ||
    (selectedDudi
      ? `${selectedDudi.alamatLengkap}${selectedDudi.kotaKabupaten ? `, ${selectedDudi.kotaKabupaten}` : ''}`
      : 'Di Tempat');
  const resolvedPicName = customPicName || selectedDudi?.namaPimpinanHrd || '';

  const kelasOptions = useMemo(() => {
    const set = new Set<string>();
    masterSiswa.forEach((s) => {
      if (s.kelas) set.add(s.kelas);
    });
    return Array.from(set).sort();
  }, [masterSiswa]);

  const candidateStudents = useMemo(() => {
    return masterSiswa.filter((s) => {
      if (filterKelas !== 'ALL' && s.kelas !== filterKelas) return false;
      if (jenis === 'surat_tugas_guru' && selectedGuru) {
        return (
          s.guruUid === selectedGuru.uid ||
          s.guruPembimbing.trim().toLowerCase() === selectedGuru.fullName.trim().toLowerCase()
        );
      }
      if (jenis !== 'surat_tugas_guru' && selectedDudi) {
        return (
          s.namaPerusahaan.trim().toLowerCase() ===
            selectedDudi.namaPerusahaan.trim().toLowerCase() || !s.namaPerusahaan
        );
      }
      return true;
    });
  }, [masterSiswa, filterKelas, jenis, selectedGuru, selectedDudi]);

  const chosenStudents = useMemo<SuratStudentRow[]>(() => {
    const chosen = masterSiswa.filter((s) => selectedStudentIds.includes(s.id));
    return chosen.map((s) => ({
      nisNisn: s.nisNisn,
      namaSiswa: s.namaSiswa,
      kelas: s.kelas,
      programKeahlian: s.programKeahlian,
      namaPerusahaan: s.namaPerusahaan,
    }));
  }, [masterSiswa, selectedStudentIds]);

  const toggleStudent = (id: string) => {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const selectAllCandidates = () => {
    setSelectedStudentIds(candidateStudents.map((s) => s.id));
  };

  const buildParams = (): SuratAdminParams => ({
    jenis,
    nomorSurat,
    tanggalSurat,
    periodeLabel,
    kopSurat: kop,
    namaPerusahaan: resolvedCompanyName,
    alamatPerusahaan: resolvedCompanyAddr,
    namaPimpinanDudi: resolvedPicName,
    guruNama: selectedGuru?.fullName || kop.ketuaPokjaPkl,
    guruNip: selectedGuru?.nip || kop.nipKetuaPokja,
    guruJabatan: selectedGuru?.jabatan || 'Guru Pembimbing PKL',
    siswaList: chosenStudents,
    catatanTambahan: catatanTambahan.trim(),
    pageSettings,
  });

  const handleDownloadWord = async () => {
    setExportBusy('word');
    setBanner(null);
    try {
      const fname = await downloadSuratWord(buildParams());
      setBanner({
        type: 'success',
        text: `Dokumen Word "${fname}" (${paperSpec.shortLabel}, Margin ${pageSettings.margin.top}/${pageSettings.margin.right}/${pageSettings.margin.bottom}/${pageSettings.margin.left} mm) berhasil diunduh lengkap dengan kop, logo, dan TTD/stempel.`,
      });
      void logExportAudit({
        actorUid,
        actorName,
        actorRole: 'admin',
        action: 'CETAK_SURAT_ADMIN',
        summary: `Mengunduh surat Word ${jenis} nomor ${nomorSurat} (${chosenStudents.length} siswa).`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat dokumen Word.',
      });
    } finally {
      setExportBusy(null);
    }
  };

  const handleSavePdf = async () => {
    setExportBusy('pdf');
    setBanner(null);
    try {
      const fname = await downloadSuratPdf(buildParams());
      setBanner({
        type: 'success',
        text: `Dokumen PDF "${fname}" (${paperSpec.shortLabel}, Margin ${pageSettings.margin.top}/${pageSettings.margin.right}/${pageSettings.margin.bottom}/${pageSettings.margin.left} mm) berhasil dibuat dan diunduh.`,
      });
      void logExportAudit({
        actorUid,
        actorName,
        actorRole: 'admin',
        action: 'CETAK_SURAT_ADMIN',
        summary: `Mengunduh PDF surat ${jenis} nomor ${nomorSurat} (${paperSpec.shortLabel}).`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat file PDF.',
      });
    } finally {
      setExportBusy(null);
    }
  };

  const handleNativePrint = () => {
    try {
      window.print();
      void logExportAudit({
        actorUid,
        actorName,
        actorRole: 'admin',
        action: 'CETAK_SURAT_ADMIN',
        summary: `Membuka dialog cetak printer surat ${jenis} nomor ${nomorSurat}.`,
      });
    } catch {
      setBanner({
        type: 'error',
        text: 'Browser memblokir dialog cetak langsung di mode embed. Gunakan tombol "Cetak / Simpan PDF" untuk mengunduh file PDF siap cetak.',
      });
    }
  };

  const updateMarginField = (side: keyof PageMarginMm, rawValue: string) => {
    const val = rawValue === '' ? 5 : clampMarginMm(Number(rawValue), 20);
    setPageSettings((prev) => ({
      ...prev,
      margin: {
        ...prev.margin,
        [side]: val,
      },
    }));
  };

  const stepMarginField = (side: keyof PageMarginMm, delta: number) => {
    setPageSettings((prev) => ({
      ...prev,
      margin: {
        ...prev.margin,
        [side]: clampMarginMm(prev.margin[side] + delta, 20),
      },
    }));
  };

  const resetPageSettings = () => {
    setPageSettings(DEFAULT_PAGE_PRINT_SETTINGS);
  };

  const isDefaultPageSettings =
    pageSettings.paperSize === DEFAULT_PAGE_PRINT_SETTINGS.paperSize &&
    pageSettings.margin.top === DEFAULT_PAGE_PRINT_SETTINGS.margin.top &&
    pageSettings.margin.right === DEFAULT_PAGE_PRINT_SETTINGS.margin.right &&
    pageSettings.margin.bottom === DEFAULT_PAGE_PRINT_SETTINGS.margin.bottom &&
    pageSettings.margin.left === DEFAULT_PAGE_PRINT_SETTINGS.margin.left;

  const activePresetId = useMemo(() => {
    const m = pageSettings.margin;
    return (
      MARGIN_PRESETS.find(
        (p) =>
          p.margin.top === m.top &&
          p.margin.right === m.right &&
          p.margin.bottom === m.bottom &&
          p.margin.left === m.left
      )?.id || 'custom'
    );
  }, [pageSettings.margin]);

  const kopMetrics = useMemo(() => {
    const centerWidthMm = Math.max(
      70,
      paperSpec.widthMm - pageSettings.margin.left - pageSettings.margin.right - 48
    );
    return computeKopTextMetrics(kop, centerWidthMm);
  }, [kop, paperSpec.widthMm, pageSettings.margin.left, pageSettings.margin.right]);

  const sheetWidthPx = paperSpec.widthMm * MM_TO_PX;
  const previewScale =
    previewZoomMode === 'actual'
      ? 1
      : Math.min(1, Math.max(0.32, stageWidthPx / sheetWidthPx));

  const perihalText =
    jenis === 'permohonan_izin'
      ? 'Permohonan Izin Penempatan Praktik Kerja Lapangan (PKL)'
      : jenis === 'pengantar_penyerahan'
        ? 'Surat Pengantar & Penyerahan Siswa PKL'
        : 'Surat Tugas Monitoring & Supervisi Guru Pembimbing PKL';

  return (
    <div className="space-y-6">
      {/* Control Panel (hidden during print) */}
      <div className="pv-surface border rounded-2xl p-5 space-y-5 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b pv-divider">
          <div>
            <h2 className="font-display text-base font-bold pv-heading flex items-center gap-2">
              <FileText className="w-5 h-5 pv-accent-text" />
              <span>Generator Surat Administrasi PKL</span>
            </h2>
            <p className="text-xs pv-text-muted mt-0.5">
              Terbitkan Surat Permohonan Izin, Surat Pengantar/Penyerahan Siswa, dan Surat Tugas Monitoring Guru otomatis dengan Kop Sekolah &amp; TTD Digital.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportBusy !== null}
              onClick={() => void handleSavePdf()}
              className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>{exportBusy === 'pdf' ? 'Menyiapkan PDF...' : 'Cetak / Simpan PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handleNativePrint}
              title="Cetak langsung ke printer melalui dialog browser"
              className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-ghost border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-4 h-4 shrink-0" />
              <span>Print Browser</span>
            </button>
            <button
              type="button"
              disabled={exportBusy !== null}
              onClick={() => void handleDownloadWord()}
              className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-accent text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{exportBusy === 'word' ? 'Menyiapkan Word...' : 'Unduh Word (.doc)'}</span>
            </button>
          </div>
        </div>

        {banner && (
          <div
            className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              banner.type === 'success' ? 'pv-success-box' : 'pv-danger-box'
            }`}
          >
            <span className="font-medium break-words">{banner.text}</span>
            <button type="button" onClick={() => setBanner(null)} className="shrink-0 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
          <div>
            <label className="block font-semibold pv-heading mb-1">Jenis Surat</label>
            <select
              value={jenis}
              onChange={(e) => setJenis(e.target.value as JenisSuratAdmin)}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
            >
              <option value="permohonan_izin">1. Surat Permohonan Izin PKL</option>
              <option value="pengantar_penyerahan">2. Surat Pengantar / Penyerahan Siswa</option>
              <option value="surat_tugas_guru">3. Surat Tugas Monitoring Guru</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold pv-heading mb-1">Nomor Surat</label>
            <input
              type="text"
              value={nomorSurat}
              onChange={(e) => {
                letterPrefixDirtyRef.current = true;
                setNomorSurat(e.target.value);
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold pv-heading mb-1">Tanggal Surat</label>
            <input
              type="date"
              value={tanggalSurat}
              onChange={(e) => setTanggalSurat(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold pv-heading mb-1">Gelombang / Periode</label>
            <input
              type="text"
              value={periodeLabel}
              onChange={(e) => {
                periodeDirtyRef.current = true;
                setPeriodeLabel(e.target.value);
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
          {jenis !== 'surat_tugas_guru' && (
            <>
              <div>
                <label className="block font-semibold pv-heading mb-1">Pilih Mitra DU/DI</label>
                <select
                  value={selectedDudiId}
                  onChange={(e) => {
                    setSelectedDudiId(e.target.value);
                    setCustomCompanyName('');
                    setCustomCompanyAddr('');
                    setCustomPicName('');
                  }}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
                >
                  <option value="">-- Ketik Manual / Pilih DU/DI --</option>
                  {mitraDudi.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.namaPerusahaan} ({d.kotaKabupaten})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold pv-heading mb-1">
                  Nama Perusahaan (Opsional Ubah)
                </label>
                <input
                  type="text"
                  value={customCompanyName}
                  onChange={(e) => setCustomCompanyName(e.target.value)}
                  placeholder={selectedDudi?.namaPerusahaan || 'Ketik nama perusahaan...'}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
                />
              </div>
              <div>
                <label className="block font-semibold pv-heading mb-1">
                  Alamat Perusahaan (Opsional Ubah)
                </label>
                <input
                  type="text"
                  value={customCompanyAddr}
                  onChange={(e) => setCustomCompanyAddr(e.target.value)}
                  placeholder={selectedDudi?.alamatLengkap || 'Alamat lengkap tujuan surat'}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
                />
              </div>
            </>
          )}

          {(jenis === 'pengantar_penyerahan' || jenis === 'surat_tugas_guru') && (
            <div>
              <label className="block font-semibold pv-heading mb-1">
                Guru Pembimbing Penanggung Jawab
              </label>
              <select
                value={selectedGuruId}
                onChange={(e) => setSelectedGuruId(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              >
                <option value="">-- Pilih Guru Pembimbing --</option>
                {guruProfiles.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.fullName} (NIP {g.nip})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="sm:col-span-2">
            <label className="block font-semibold pv-heading mb-1">
              Catatan Koordinator PKL (Opsional)
            </label>
            <input
              type="text"
              value={catatanTambahan}
              onChange={(e) => setCatatanTambahan(e.target.value)}
              placeholder="Contoh: Mohon konfirmasi balasan kesediaan paling lambat 7 hari kerja."
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
            />
          </div>
        </div>

        {/* Pengaturan Ukuran Kertas & Margin Cetak */}
        <div className="pt-5 border-t pv-divider space-y-4 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-bold pv-heading flex items-center gap-2">
                <Settings2 className="w-4 h-4 pv-accent-text shrink-0" />
                <span>Pengaturan Kertas &amp; Margin Cetak</span>
              </h3>
              <p className="text-[11.5px] pv-text-muted mt-0.5">
                Pilih ukuran kertas standar dan batas tepi halaman; otomatis diterapkan ke pratinjau, PDF, cetak browser, serta Word.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[11.5px] font-mono pv-text-secondary tabular-nums">
                {paperSpec.shortLabel} · {paperSpec.widthMm}×{paperSpec.heightMm} mm · Margin{' '}
                {pageSettings.margin.top}/{pageSettings.margin.right}/{pageSettings.margin.bottom}/
                {pageSettings.margin.left} mm
              </span>
              {!isDefaultPageSettings && (
                <button
                  type="button"
                  onClick={resetPageSettings}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg pv-btn-ghost border text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Standar A4</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Kolom Kiri: Pemilihan Visual Ukuran Kertas */}
            <div className="lg:col-span-5 space-y-2">
              <div className="text-[11.5px] font-semibold pv-heading">Ukuran Kertas</div>
              <div className="grid grid-cols-2 gap-2.5">
                {(
                  [
                    { id: 'A4', badge: 'Standar ISO' },
                    { id: 'F4', badge: 'Kertas Dinas' },
                    { id: 'LETTER', badge: 'US Letter' },
                    { id: 'LEGAL', badge: 'US Legal' },
                  ] as const
                ).map(({ id, badge }) => {
                  const spec = PAPER_SIZE_SPECS[id];
                  const active = pageSettings.paperSize === id;
                  const iconW = 24;
                  const iconH = Math.round((spec.heightMm / spec.widthMm) * iconW);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() =>
                        setPageSettings((prev) => ({
                          ...prev,
                          paperSize: id as PaperSizeId,
                        }))
                      }
                      className={`min-h-[64px] p-2.5 rounded-xl border text-left transition-all flex items-center gap-3 cursor-pointer ${
                        active
                          ? 'pv-accent-soft border-[var(--pv-accent-text)]'
                          : 'pv-surface-subtle hover:bg-[var(--pv-surface-hover)] hover:border-[var(--pv-border-strong)]'
                      }`}
                    >
                      {/* Miniatur Proporsi Kertas */}
                      <div
                        aria-hidden="true"
                        className={`shrink-0 rounded-[3px] border flex flex-col justify-start p-1 gap-[2px] bg-white ${
                          active
                            ? 'border-[var(--pv-accent-text)]'
                            : 'border-slate-300 dark:border-slate-500'
                        }`}
                        style={{ width: `${iconW}px`, height: `${iconH}px` }}
                      >
                        <span className="block h-[2px] w-full bg-slate-400/70 rounded-full" />
                        <span className="block h-[1.5px] w-3/4 bg-slate-300 rounded-full" />
                        <span className="block h-[1.5px] w-full bg-slate-200 rounded-full mt-0.5" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-display font-bold text-xs pv-heading truncate">
                            {spec.shortLabel}
                          </span>
                          {active && (
                            <CheckCircle2 className="w-3.5 h-3.5 pv-accent-text shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] font-mono pv-text-muted tabular-nums mt-0.5">
                          {spec.widthMm} × {spec.heightMm} mm
                        </div>
                        <div className="text-[10.5px] pv-text-secondary truncate">{badge}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Kolom Kanan: Preset Segmented + Blueprint Visualizer + Precision Steppers */}
            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold pv-heading">
                  Pengaturan Margin Halaman (mm)
                </span>
                <span className="text-[11px] pv-text-muted tabular-nums">
                  Mode:{' '}
                  <strong className="pv-heading font-semibold">
                    {MARGIN_PRESETS.find((p) => p.id === activePresetId)?.label || 'Kustom'}
                  </strong>
                </span>
              </div>

              {/* Segmented Preset Bar */}
              <div
                role="tablist"
                aria-label="Preset Margin Halaman"
                className="p-1 rounded-xl pv-surface-subtle border grid grid-cols-2 sm:grid-cols-4 gap-1"
              >
                {MARGIN_PRESETS.map((preset) => {
                  const isActive = activePresetId === preset.id;
                  const shortPreset =
                    preset.id === 'dinas_simetris'
                      ? 'Standar 20mm'
                      : preset.id === 'tata_naskah'
                        ? 'Resmi 20/25'
                        : preset.id === 'sempit'
                          ? 'Sempit 12mm'
                          : 'Lebar 25mm';
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() =>
                        setPageSettings((prev) => ({ ...prev, margin: { ...preset.margin } }))
                      }
                      className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-[11.5px] transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-[var(--pv-input-bg)] pv-heading font-bold shadow-xs border border-[var(--pv-border-strong)]'
                          : 'font-medium pv-text-secondary hover:text-[var(--pv-text-heading)] hover:bg-[var(--pv-surface-hover)] border border-transparent'
                      }`}
                    >
                      {shortPreset}
                    </button>
                  );
                })}
              </div>

              {/* Interactive Margin Blueprint + 2x2 Precision Steppers */}
              <div className="flex flex-col sm:flex-row gap-3.5 items-stretch pt-0.5">
                {/* Live Blueprint Diagram */}
                <div className="hidden sm:flex w-32 shrink-0 rounded-xl pv-surface-subtle border p-2.5 flex-col items-center justify-center gap-1.5">
                  <div
                    aria-hidden="true"
                    className="bg-white border border-slate-300 shadow-xs rounded-[3px] relative box-border transition-all duration-150"
                    style={{
                      width: '62px',
                      height: `${Math.round((paperSpec.heightMm / paperSpec.widthMm) * 62)}px`,
                      paddingTop: `${Math.max(3, Math.round(pageSettings.margin.top * 0.34))}px`,
                      paddingRight: `${Math.max(3, Math.round(pageSettings.margin.right * 0.34))}px`,
                      paddingBottom: `${Math.max(3, Math.round(pageSettings.margin.bottom * 0.34))}px`,
                      paddingLeft: `${Math.max(3, Math.round(pageSettings.margin.left * 0.34))}px`,
                    }}
                  >
                    <div className="w-full h-full border border-dashed border-teal-600/60 bg-teal-50/60 rounded-[1px] flex flex-col justify-start p-1 gap-1">
                      <div className="h-[2px] w-full bg-slate-300 rounded-full" />
                      <div className="h-[1.5px] w-4/5 bg-slate-200 rounded-full" />
                      <div className="h-[1.5px] w-full bg-slate-200 rounded-full" />
                      <div className="h-[1.5px] w-3/5 bg-slate-200 rounded-full" />
                    </div>
                  </div>
                  <div className="text-[10px] font-mono pv-text-muted tabular-nums text-center leading-tight">
                    Area Cetak {paperSpec.shortLabel}
                  </div>
                </div>

                {/* 4 Precision Stepper Fields */}
                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {(
                    [
                      { key: 'top', label: 'Margin Atas' },
                      { key: 'bottom', label: 'Margin Bawah' },
                      { key: 'left', label: 'Margin Kiri' },
                      { key: 'right', label: 'Margin Kanan' },
                    ] as const
                  ).map((side) => (
                    <div
                      key={side.key}
                      className="rounded-xl border pv-input px-3 py-2 flex items-center justify-between gap-2 min-h-[46px]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <svg
                          viewBox="0 0 16 16"
                          className="w-3.5 h-3.5 pv-accent-text shrink-0"
                          aria-hidden="true"
                          fill="none"
                        >
                          <rect
                            x="2.5"
                            y="2.5"
                            width="11"
                            height="11"
                            rx="1.5"
                            stroke="currentColor"
                            strokeOpacity="0.35"
                            strokeWidth="1.2"
                          />
                          {side.key === 'top' && (
                            <path d="M2.5 5H13.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                          )}
                          {side.key === 'bottom' && (
                            <path d="M2.5 11H13.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                          )}
                          {side.key === 'left' && (
                            <path d="M5 2.5V13.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                          )}
                          {side.key === 'right' && (
                            <path d="M11 2.5V13.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                          )}
                        </svg>
                        <span className="text-[11.5px] font-semibold pv-heading whitespace-nowrap">
                          {side.label}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`Kurangi ${side.label}`}
                          onClick={() => stepMarginField(side.key, -1)}
                          className="w-7 h-7 rounded-lg pv-btn-ghost border flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <input
                          type="number"
                          min={5}
                          max={55}
                          aria-label={`${side.label} dalam milimeter`}
                          value={pageSettings.margin[side.key]}
                          onChange={(e) => updateMarginField(side.key, e.target.value)}
                          className="w-11 min-h-[30px] px-1 py-0.5 rounded-lg border pv-input font-mono font-semibold text-xs text-center tabular-nums"
                        />
                        <button
                          type="button"
                          aria-label={`Tambah ${side.label}`}
                          onClick={() => stepMarginField(side.key, 1)}
                          className="w-7 h-7 rounded-lg pv-btn-ghost border flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <span className="text-[10.5px] font-mono pv-text-muted pl-0.5">mm</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Multi-select Siswa */}
        <div className="p-4 rounded-xl pv-surface-subtle border space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold pv-heading">
              Pilih Siswa dalam Lampiran Surat ({selectedStudentIds.length} terpilih)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filterKelas}
                onChange={(e) => setFilterKelas(e.target.value)}
                className="min-h-[34px] px-2.5 py-1 rounded-lg border pv-input text-xs"
              >
                <option value="ALL">Semua Kelas</option>
                {kelasOptions.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={selectAllCandidates}
                className="min-h-[34px] px-3 py-1 rounded-lg pv-btn-ghost text-xs font-semibold cursor-pointer"
              >
                Pilih Semua ({candidateStudents.length})
              </button>
              <button
                type="button"
                onClick={() => setSelectedStudentIds([])}
                className="min-h-[34px] px-3 py-1 rounded-lg pv-btn-ghost text-xs cursor-pointer"
              >
                Kosongkan
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
            {candidateStudents.map((s) => {
              const checked = selectedStudentIds.includes(s.id);
              return (
                <label
                  key={s.id}
                  className={`p-2.5 rounded-lg border flex items-start gap-2 cursor-pointer ${
                    checked ? 'pv-accent-soft border-[var(--pv-accent-text)]' : 'pv-surface'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleStudent(s.id)}
                    className="mt-0.5"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold pv-heading truncate">{s.namaSiswa}</div>
                    <div className="text-[11px] pv-text-muted truncate">
                      {s.kelas} · {s.namaPerusahaan || 'Belum DUDI'}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Scaled Paper Preview Stage (A4 Default) */}
      <div
        ref={stageRef}
        className="pv-print-stage pv-surface-subtle border rounded-2xl p-3 sm:p-5 space-y-3 overflow-x-auto"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs print:hidden">
          <div className="font-semibold pv-heading flex items-center gap-2">
            <FileText className="w-4 h-4 pv-accent-text" />
            <span>Pratinjau Kertas {paperSpec.label}</span>
            <span className="text-[11px] font-mono pv-text-muted tabular-nums">
              · Skala {Math.round(previewScale * 100)}%
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPreviewZoomMode('fit')}
              className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                previewZoomMode === 'fit' ? 'pv-btn-primary' : 'pv-btn-ghost border'
              }`}
            >
              Sesuaikan Layar
            </button>
            <button
              type="button"
              onClick={() => setPreviewZoomMode('actual')}
              className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                previewZoomMode === 'actual' ? 'pv-btn-primary' : 'pv-btn-ghost border'
              }`}
            >
              Ukuran Asli (100%)
            </button>
          </div>
        </div>

        <div className="flex justify-center">
          <div
            className="pv-print-sheet-scaler relative"
            style={{
              width: `${Math.round(sheetWidthPx * previewScale)}px`,
              height: `${Math.round(sheetHeightPx * previewScale)}px`,
            }}
          >
            <div
              ref={sheetRef}
              className="pv-print-sheet bg-white text-slate-900 border border-slate-300 shadow-md origin-top-left box-border"
              style={{
                width: `${paperSpec.widthMm}mm`,
                minHeight: `${paperSpec.heightMm}mm`,
                padding: `${pageSettings.margin.top}mm ${pageSettings.margin.right}mm ${pageSettings.margin.bottom}mm ${pageSettings.margin.left}mm`,
                transform: previewScale !== 1 ? `scale(${previewScale})` : undefined,
              }}
            >
              {/* Kop Surat: Logo Provinsi (Kiri) · Identitas Sekolah (Tengah) · Logo Sekolah (Kanan) */}
              <div className="flex items-center gap-2 border-b-[4px] border-double border-slate-900 pb-2 mb-3.5">
                <div className="shrink-0 w-[86px] flex items-center justify-start">
                  {isSafeImageDataUrl(kop.logoProvinsiDataUrl) ? (
                    <img
                      src={kop.logoProvinsiDataUrl}
                      alt="Logo Resmi Provinsi"
                      className="w-[84px] h-[84px] object-contain"
                    />
                  ) : (
                    <div className="w-[84px] h-[84px]" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0 flex-1 text-center font-serif">
                  <div
                    className={`font-bold uppercase tracking-[0.03em] text-slate-700 ${
                      kopMetrics.subJudulSingleLine ? 'whitespace-nowrap' : ''
                    }`}
                    style={{ fontSize: `${kopMetrics.subJudulPt}pt`, lineHeight: 1.12 }}
                  >
                    {kop.subJudul}
                  </div>
                  <div
                    className="font-extrabold text-slate-950 my-[2px]"
                    style={{ fontSize: `${kopMetrics.namaPt}pt`, lineHeight: 1.1 }}
                  >
                    {kop.namaSekolah}
                  </div>
                  <div
                    className={`text-slate-700 ${
                      kopMetrics.alamatSingleLine ? 'whitespace-nowrap' : ''
                    }`}
                    style={{ fontSize: `${kopMetrics.alamatPt}pt`, lineHeight: 1.15 }}
                  >
                    {kop.alamatSekolah}
                  </div>
                  <div
                    className={`text-slate-600 mt-[1px] ${
                      kopMetrics.kontakSingleLine ? 'whitespace-nowrap' : ''
                    }`}
                    style={{ fontSize: `${kopMetrics.kontakPt}pt`, lineHeight: 1.15 }}
                  >
                    {kop.kontakSekolah}
                  </div>
                </div>
                <div className="shrink-0 w-[86px] flex items-center justify-end">
                  {isSafeImageDataUrl(kop.logoDataUrl) ? (
                    <img
                      src={kop.logoDataUrl}
                      alt="Logo Sekolah"
                      className="w-[84px] h-[84px] object-contain"
                    />
                  ) : (
                    <div className="w-[74px] h-[74px] border-2 border-slate-800 rounded-xl flex items-center justify-center font-bold text-xl text-slate-900">
                      SMK
                    </div>
                  )}
                </div>
              </div>

              {/* Body */}
              <div className="font-serif text-[13px] leading-relaxed space-y-3">
                {jenis === 'surat_tugas_guru' ? (
                  <>
                    <div className="text-center my-3">
                      <div className="text-base font-extrabold underline tracking-wider">SURAT TUGAS</div>
                      <div className="text-xs font-mono">Nomor: {nomorSurat}</div>
                    </div>
                    <p className="text-justify">
                      Kepala {kop.namaSekolah} menugaskan kepada Guru Pembimbing PKL berikut ini:
                    </p>
                    <table className="w-full text-xs my-2">
                      <tbody>
                        <tr>
                          <td className="w-40 py-0.5">Nama Lengkap</td>
                          <td>
                            : <strong>{selectedGuru?.fullName || kop.ketuaPokjaPkl}</strong>
                          </td>
                        </tr>
                        <tr>
                          <td className="py-0.5">NIP / NUPTK</td>
                          <td>: {selectedGuru?.nip || kop.nipKetuaPokja}</td>
                        </tr>
                        <tr>
                          <td className="py-0.5">Jabatan Tugas</td>
                          <td>: {selectedGuru?.jabatan || 'Guru Pembimbing PKL'}</td>
                        </tr>
                        <tr>
                          <td className="py-0.5">Periode Supervisi</td>
                          <td>: {periodeLabel}</td>
                        </tr>
                      </tbody>
                    </table>
                    <p>
                      Untuk melaksanakan monitoring, pembimbingan lapangan, dan penyusunan berita acara supervisi bagi daftar siswa &amp; lokasi DU/DI berikut:
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex flex-wrap justify-between gap-2 text-xs mb-3">
                      <div className="space-y-0.5">
                        <div>
                          <span className="inline-block w-20">Nomor</span>: {nomorSurat}
                        </div>
                        <div>
                          <span className="inline-block w-20">Lampiran</span>: 1 (Satu) Berkas Daftar Peserta
                        </div>
                        <div>
                          <span className="inline-block w-20">Perihal</span>: <strong>{perihalText}</strong>
                        </div>
                      </div>
                      <div>
                        {kop.kotaTerbit}, {formatTanggalIndonesia(tanggalSurat)}
                      </div>
                    </div>
                    <p>
                      Yth. Pimpinan / HRD <strong>{resolvedCompanyName}</strong>
                      <br />
                      {resolvedCompanyAddr}
                    </p>
                    {jenis === 'permohonan_izin' ? (
                      <p className="text-justify">
                        Dengan hormat, dalam rangka pelaksanaan program link and match pendidikan kejuruan serta pemenuhan kurikulum Praktik Kerja Lapangan (PKL) siswa {kop.namaSekolah}, kami mengajukan permohonan izin agar siswa/i kami dapat melaksanakan PKL di perusahaan/instansi yang Bapak/Ibu pimpin pada periode{' '}
                        <strong>{periodeLabel}</strong>. Adapun data peserta yang kami ajukan adalah sebagai berikut:
                      </p>
                    ) : (
                      <p className="text-justify">
                        Dengan hormat, menindaklanjuti persetujuan penempatan Praktik Kerja Lapangan (PKL) periode{' '}
                        <strong>{periodeLabel}</strong>, bersama surat ini kami menyerahkan siswa-siswi{' '}
                        {kop.namaSekolah} untuk mengikuti kegiatan PKL dan bimbingan teknis di{' '}
                        <strong>{resolvedCompanyName}</strong>
                        {resolvedPicName ? ` di bawah arahan ${resolvedPicName}` : ''}.
                      </p>
                    )}
                  </>
                )}

                {/* Student Table */}
                <table className="w-full border-collapse text-xs mt-2">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-700 px-2 py-1.5 text-center w-10">No</th>
                      <th className="border border-slate-700 px-2 py-1.5 text-left">NIS / NISN</th>
                      <th className="border border-slate-700 px-2 py-1.5 text-left">Nama Lengkap Siswa</th>
                      <th className="border border-slate-700 px-2 py-1.5 text-left">Kelas</th>
                      <th className="border border-slate-700 px-2 py-1.5 text-left">Kompetensi Keahlian</th>
                      {jenis === 'surat_tugas_guru' && (
                        <th className="border border-slate-700 px-2 py-1.5 text-left">Lokasi DU/DI</th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {chosenStudents.length === 0 ? (
                      <tr>
                        <td
                          colSpan={jenis === 'surat_tugas_guru' ? 6 : 5}
                          className="border border-slate-700 px-3 py-3 text-center text-slate-500"
                        >
                          Pilih siswa pada panel di atas untuk mengisi daftar lampiran surat.
                        </td>
                      </tr>
                    ) : (
                      chosenStudents.map((s, idx) => (
                        <tr key={`${s.nisNisn}_${idx}`}>
                          <td className="border border-slate-700 px-2 py-1 text-center">{idx + 1}</td>
                          <td className="border border-slate-700 px-2 py-1 font-mono">{s.nisNisn}</td>
                          <td className="border border-slate-700 px-2 py-1 font-semibold">{s.namaSiswa}</td>
                          <td className="border border-slate-700 px-2 py-1">{s.kelas}</td>
                          <td className="border border-slate-700 px-2 py-1">{s.programKeahlian}</td>
                          {jenis === 'surat_tugas_guru' && (
                            <td className="border border-slate-700 px-2 py-1">
                              {s.namaPerusahaan || '-'}
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>

                {catatanTambahan && (
                  <p className="text-xs">
                    <strong>Catatan Koordinator PKL:</strong> {catatanTambahan}
                  </p>
                )}

                <p className="text-justify pt-1">
                  {jenis === 'permohonan_izin'
                    ? 'Besar harapan kami Bapak/Ibu berkenan menerima permohonan ini. Atas perhatian dan kerja sama yang baik, kami ucapkan terima kasih.'
                    : jenis === 'pengantar_penyerahan'
                      ? `Selama pelaksanaan PKL, siswa wajib mematuhi tata tertib keselamatan kerja (K3) dan peraturan perusahaan. Pembimbing sekolah yang ditugaskan adalah ${selectedGuru?.fullName || kop.ketuaPokjaPkl}.`
                      : 'Setelah melaksanakan tugas monitoring, guru wajib mengunggah bukti foto kunjungan dan berita acara melalui sistem PantauVokasi.'}
                </p>

                {/* Signature Block */}
                <div className="flex justify-end pt-4">
                  <div className="relative w-64 text-left text-xs">
                    <div className="relative z-[1] space-y-1">
                      <div>
                        {kop.kotaTerbit}, {formatTanggalIndonesia(tanggalSurat)}
                      </div>
                      <div>Kepala {kop.namaSekolah},</div>
                      <div className="h-14" />
                      <div className="font-bold underline">{kop.kepalaSekolah}</div>
                      <div>NIP. {kop.nipKepalaSekolah}</div>
                    </div>
                    {isSafeImageDataUrl(kop.ttdDataUrl) && (
                      <img
                        src={kop.ttdDataUrl}
                        alt="Tanda Tangan Digital & Stempel"
                        className="pointer-events-none absolute -left-20 sm:-left-[88px] top-2.5 z-10 w-60 sm:w-64 h-32 sm:h-36 object-contain mix-blend-multiply select-none"
                      />
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function chosenStudentsLengthMarker(len: number): number {
  return len;
}

// ============================================================================
// 3. GENERATOR SERTIFIKAT PKL + VALIDASI QR CODE
// ============================================================================
interface SertifikatPklViewProps {
  actorUid: string;
  actorName: string;
  effectiveRole: UserRole;
  masterSiswa: MasterSiswaPKL[];
  sertifikatList: SertifikatPkl[];
  settings: PklSettings;
}

export function SertifikatPklView({
  actorUid,
  actorName,
  effectiveRole,
  masterSiswa,
  sertifikatList,
  settings,
}: SertifikatPklViewProps) {
  const isAdmin = effectiveRole === 'admin';
  const kop = useMemo(
    () => ({ ...DEFAULT_KOP_SURAT, ...(settings.kopSurat || {}) }),
    [settings.kopSurat]
  );

  const computedSiswa = useMemo(
    () => enrichMasterSiswa(masterSiswa, settings),
    [masterSiswa, settings]
  );

  const [selectedMasterIds, setSelectedMasterIds] = useState<string[]>([]);
  const [prefixNomor, setPrefixNomor] = useState(
    kop.prefixNomorSertifikat || DEFAULT_KOP_SURAT.prefixNomorSertifikat
  );
  const [startSequence, setStartSequence] = useState(sertifikatList.length + 1);
  const [tanggalTerbit, setTanggalTerbit] = useState(todayLocalISO());
  const [periodeLabel, setPeriodeLabel] = useState(
    `Tahun Ajaran ${settings.tahunAjaran || '2026/2027'}`
  );
  const [issuing, setIssuing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const seqDirtyRef = useRef(false);
  const certPrefixDirtyRef = useRef(false);
  const certPeriodeDirtyRef = useRef(false);

  useEffect(() => {
    if (!seqDirtyRef.current) {
      setStartSequence(sertifikatList.length + 1);
    }
  }, [sertifikatList.length]);

  useEffect(() => {
    if (!certPrefixDirtyRef.current && kop.prefixNomorSertifikat) {
      setPrefixNomor(kop.prefixNomorSertifikat);
    }
  }, [kop.prefixNomorSertifikat]);

  useEffect(() => {
    if (!certPeriodeDirtyRef.current && settings.tahunAjaran) {
      setPeriodeLabel(`Tahun Ajaran ${settings.tahunAjaran}`);
    }
  }, [settings.tahunAjaran]);

  // Preview & QR map
  const [previewCerts, setPreviewCerts] = useState<SertifikatPkl[]>([]);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});

  // Manual authenticity checker
  const [lookupId, setLookupId] = useState('');
  const [lookupResult, setLookupResult] = useState<SertifikatPkl | 'not_found' | null>(null);
  const [checkingLookup, setCheckingLookup] = useState(false);

  const activePreview = useMemo(() => {
    if (previewCerts.length > 0) return previewCerts;
    return sertifikatList.slice(0, isAdmin ? 1 : 5);
  }, [previewCerts, sertifikatList, isAdmin]);

  useEffect(() => {
    let cancelled = false;
    const loadQrs = async () => {
      const next: Record<string, string> = {};
      for (const c of activePreview) {
        try {
          next[c.id] = await generateQrDataUrl(buildVerifyCertificateUrl(c.id), 140);
        } catch {
          // ignore QR errors
        }
      }
      if (!cancelled) setQrMap(next);
    };
    void loadQrs();
    return () => {
      cancelled = true;
    };
  }, [activePreview]);

  const handleIssueBatch = async () => {
    const picked = computedSiswa.filter((s) => selectedMasterIds.includes(s.id));
    if (picked.length === 0) {
      setFeedback({ type: 'error', text: 'Pilih minimal 1 siswa untuk diterbitkan sertifikatnya.' });
      return;
    }
    setIssuing(true);
    setFeedback(null);
    try {
      const issued = await issueSertifikatPklBatch({
        adminUid: actorUid,
        adminName: actorName,
        prefixNomor: prefixNomor.trim() || DEFAULT_KOP_SURAT.prefixNomorSertifikat,
        startSequence,
        tanggalTerbit,
        periodeLabel,
        penandatanganNama: kop.kepalaSekolah,
        penandatanganJabatan: `Kepala ${kop.namaSekolah}`,
        items: picked.map((s) => ({
          siswaUid: s.siswaUid || '',
          masterSiswaId: s.id,
          siswaName: s.namaSiswa,
          kelas: s.kelas,
          jurusan: s.programKeahlian,
          perusahaanName: s.namaPerusahaan || 'Mitra Industri PKL',
          nilaiAkhir: s.nilaiAkhir,
          predikat: computePredikat(s.nilaiAkhir),
        })),
      });
      setPreviewCerts(issued);
      setSelectedMasterIds([]);
      setStartSequence((n) => n + issued.length);
      setFeedback({
        type: 'success',
        text: `${issued.length} sertifikat PKL resmi dengan QR Code validasi berhasil diterbitkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menerbitkan sertifikat PKL.',
      });
    } finally {
      setIssuing(false);
    }
  };

  const handleCheckCert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupId.trim()) return;
    setCheckingLookup(true);
    try {
      const res = await verifySertifikatById(lookupId.trim());
      setLookupResult(res || 'not_found');
    } finally {
      setCheckingLookup(false);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`rounded-2xl border p-4 flex items-start justify-between gap-3 text-xs print:hidden ${
            feedback.type === 'success' ? 'pv-success-box' : 'pv-danger-box'
          }`}
        >
          <span className="font-medium">{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {isAdmin && (
        <div className="pv-surface border rounded-2xl p-5 space-y-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b pv-divider">
            <div>
              <h2 className="font-display text-base font-bold pv-heading flex items-center gap-2">
                <Award className="w-5 h-5 pv-accent-text" />
                <span>Penerbitan Sertifikat PKL (Satuan &amp; Massal)</span>
              </h2>
              <p className="text-xs pv-text-muted mt-0.5">
                Penomoran otomatis, Kop Surat &amp; TTD Digital, serta QR Code validasi keaslian sertifikat.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={activePreview.length === 0}
                onClick={() => window.print()}
                className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Printer className="w-4 h-4" />
                <span>Cetak Pratinjau ({activePreview.length})</span>
              </button>
              <button
                type="button"
                disabled={issuing || selectedMasterIds.length === 0}
                onClick={() => void handleIssueBatch()}
                className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <QrCode className="w-4 h-4" />
                <span>
                  {issuing
                    ? 'Menerbitkan...'
                    : `Terbitkan Sertifikat (${selectedMasterIds.length})`}
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold pv-heading mb-1">Prefix Nomor Sertifikat</label>
              <input
                type="text"
                value={prefixNomor}
                onChange={(e) => {
                  certPrefixDirtyRef.current = true;
                  setPrefixNomor(e.target.value);
                }}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border pv-input font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Nomor Urut Awal</label>
              <input
                type="number"
                min={1}
                value={startSequence}
                onChange={(e) => {
                  seqDirtyRef.current = true;
                  setStartSequence(Math.max(1, Number(e.target.value) || 1));
                }}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border pv-input font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Tanggal Terbit</label>
              <input
                type="date"
                value={tanggalTerbit}
                onChange={(e) => setTanggalTerbit(e.target.value)}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border pv-input font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Label Periode PKL</label>
              <input
                type="text"
                value={periodeLabel}
                onChange={(e) => {
                  certPeriodeDirtyRef.current = true;
                  setPeriodeLabel(e.target.value);
                }}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border pv-input"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl pv-surface-subtle border space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold pv-heading">
                Pilih Peserta PKL (Disarankan status Lulus KKM {settings.nilaiKkm})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMasterIds(
                      computedSiswa.filter((s) => s.statusKelulusan === 'LULUS').map((s) => s.id)
                    )
                  }
                  className="px-2.5 py-1 rounded-lg pv-btn-ghost text-[11px] font-semibold cursor-pointer"
                >
                  Pilih Semua Lulus KKM
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedMasterIds([])}
                  className="px-2.5 py-1 rounded-lg pv-btn-ghost text-[11px] cursor-pointer"
                >
                  Reset
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto">
              {computedSiswa.map((s) => {
                const checked = selectedMasterIds.includes(s.id);
                return (
                  <label
                    key={s.id}
                    className={`p-2.5 rounded-lg border flex items-start gap-2 cursor-pointer ${
                      checked ? 'pv-accent-soft border-[var(--pv-accent-text)]' : 'pv-surface'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedMasterIds((prev) =>
                          prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id]
                        )
                      }
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold pv-heading truncate">{s.namaSiswa}</div>
                      <div className="text-[11px] pv-text-muted truncate">
                        {s.kelas} · Nilai {s.nilaiAkhir} ({s.statusKelulusan})
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Printable Certificate Cards (Safe React JSX + QR DataURL) */}
      {activePreview.length > 0 && (
        <div className="space-y-6">
          {activePreview.map((cert) => (
            <div
              key={cert.id}
              className="bg-white text-slate-900 border-[6px] border-double border-emerald-700 rounded-xl p-6 sm:p-8 shadow-sm max-w-[900px] mx-auto font-serif break-after-page print:shadow-none print:max-w-none"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-slate-900 pb-3 mb-4">
                <div className="flex items-center gap-3">
                  {isSafeImageDataUrl(kop.logoDataUrl) ? (
                    <img
                      src={kop.logoDataUrl}
                      alt="Logo Sekolah"
                      className="w-14 h-14 object-contain"
                    />
                  ) : (
                    <div className="w-14 h-14 border-2 border-emerald-700 rounded-xl flex items-center justify-center font-bold text-base text-emerald-800">
                      PV
                    </div>
                  )}
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      {kop.subJudul}
                    </div>
                    <div className="text-base font-extrabold text-slate-950">{kop.namaSekolah}</div>
                    <div className="text-[10px] text-slate-600">{kop.alamatSekolah}</div>
                  </div>
                </div>
                <div className="text-right font-mono text-[11px] text-slate-700">
                  <div>NOMOR SERTIFIKAT</div>
                  <div className="font-bold text-slate-950">{cert.certNumber}</div>
                </div>
              </div>

              <div className="text-center my-4 space-y-1.5">
                <div className="text-xl sm:text-2xl font-extrabold tracking-widest text-emerald-950">
                  SERTIFIKAT PRAKTIK KERJA LAPANGAN
                </div>
                <div className="text-xs text-slate-600">
                  Diberikan sebagai pengakuan resmi atas penyelesaian Program Praktik Kerja Lapangan (PKL) kepada:
                </div>
                <div className="text-xl sm:text-2xl font-extrabold underline text-slate-950 pt-2">
                  {cert.siswaName}
                </div>
                <div className="text-xs text-slate-700">
                  Kelas <strong>{cert.kelas}</strong> · Kompetensi Keahlian{' '}
                  <strong>{cert.jurusan}</strong>
                </div>
              </div>

              <p className="text-center text-xs sm:text-[13px] max-w-2xl mx-auto leading-relaxed mb-4">
                Telah melaksanakan Praktik Kerja Lapangan (PKL) di{' '}
                <strong>{cert.perusahaanName}</strong> pada periode{' '}
                <strong>{cert.periodeLabel}</strong> dan dinyatakan <strong>LULUS</strong> dengan hasil evaluasi:
              </p>

              <div className="flex justify-center gap-6 mb-5">
                <div className="border border-slate-300 rounded-lg px-5 py-2 text-center">
                  <div className="text-[10px] uppercase text-slate-500 font-sans">Nilai Akhir</div>
                  <div className="text-xl font-extrabold font-mono text-emerald-700">
                    {cert.nilaiAkhir}
                  </div>
                </div>
                <div className="border border-slate-300 rounded-lg px-5 py-2 text-center">
                  <div className="text-[10px] uppercase text-slate-500 font-sans">Predikat</div>
                  <div className="text-lg font-extrabold text-slate-900">{cert.predikat}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-4 pt-2">
                <div className="flex items-center gap-3 font-sans">
                  {qrMap[cert.id] ? (
                    <img
                      src={qrMap[cert.id]}
                      alt={`QR Validasi ${cert.certNumber}`}
                      className="w-24 h-24 border border-slate-300 p-1 bg-white"
                    />
                  ) : (
                    <div className="w-24 h-24 border border-slate-300 flex items-center justify-center text-[10px] text-slate-400">
                      QR...
                    </div>
                  )}
                  <div className="text-[10px] text-slate-600 max-w-[180px] leading-snug">
                    <div className="font-bold text-slate-900">QR Validasi Keaslian</div>
                    <div className="font-mono break-all">ID: {cert.id}</div>
                    <div>
                      Status:{' '}
                      <strong
                        className={
                          cert.status === 'valid' ? 'text-emerald-700' : 'text-rose-700'
                        }
                      >
                        {cert.status === 'valid' ? 'SAH & TERDAFTAR' : 'DICABUT'}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="text-center min-w-[220px] text-xs space-y-0.5">
                  <div>
                    {kop.kotaTerbit}, {formatTanggalIndonesia(cert.tanggalTerbit)}
                  </div>
                  <div>{cert.penandatanganJabatan}</div>
                  {isSafeImageDataUrl(kop.ttdDataUrl) ? (
                    <img
                      src={kop.ttdDataUrl}
                      alt="TTD Digital"
                      className="h-14 object-contain mx-auto my-1"
                    />
                  ) : (
                    <div className="h-12" />
                  )}
                  <div className="font-bold underline">{cert.penandatanganNama}</div>
                  <div className="text-[11px]">NIP. {kop.nipKepalaSekolah}</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Issued Certificate Ledger & Verification Lookup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 print:hidden">
        <div className="lg:col-span-8 pv-surface border rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b pv-divider flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold pv-heading">
                Buku Induk Sertifikat Terbit ({sertifikatList.length})
              </h3>
              <p className="text-xs pv-text-muted">
                Klik sertifikat untuk menampilkan pratinjau cetak &amp; QR Code validasi.
              </p>
            </div>
          </div>

          <div className="pv-divide max-h-[380px] overflow-y-auto">
            {sertifikatList.length === 0 ? (
              <div className="p-6 text-center text-xs pv-text-muted">
                Belum ada sertifikat PKL yang diterbitkan.
              </div>
            ) : (
              sertifikatList.map((c) => (
                <div
                  key={c.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[11px] pv-accent-text font-semibold">
                      {c.certNumber} · ID: {c.id}
                    </div>
                    <div className="font-semibold pv-heading mt-0.5">{c.siswaName}</div>
                    <div className="text-[11px] pv-text-muted">
                      {c.kelas} · {c.perusahaanName} · Nilai {c.nilaiAkhir} ({c.predikat})
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewCerts([c])}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost text-xs font-semibold cursor-pointer"
                    >
                      Pratinjau &amp; Cetak
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          void updateSertifikatStatus({
                            certId: c.id,
                            status: c.status === 'valid' ? 'dicabut' : 'valid',
                            adminUid: actorUid,
                            adminName: actorName,
                          })
                        }
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                          c.status === 'valid' ? 'pv-accent-soft' : 'pv-danger-box'
                        }`}
                      >
                        {c.status === 'valid' ? 'Valid (Cabut?)' : 'Dicabut (Aktifkan?)'}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-4 pv-surface border rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 pv-accent-text" />
            <h3 className="font-display text-sm font-bold pv-heading">
              Cek Keaslian Sertifikat
            </h3>
          </div>
          <p className="text-xs pv-text-muted">
            Masukkan ID Ledger sertifikat (contoh: <span className="font-mono">cert_...</span>) untuk memeriksa status keabsahan di database.
          </p>
          <form onSubmit={handleCheckCert} className="space-y-2.5 text-xs">
            <input
              type="text"
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value)}
              placeholder="Masukkan ID Sertifikat..."
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
            />
            <button
              type="submit"
              disabled={checkingLookup}
              className="w-full min-h-[40px] px-4 py-2 rounded-xl pv-btn-primary font-semibold cursor-pointer"
            >
              {checkingLookup ? 'Memeriksa...' : 'Verifikasi Sertifikat'}
            </button>
          </form>

          {lookupResult === 'not_found' && (
            <div className="p-3 rounded-xl pv-danger-box border text-xs">
              Sertifikat dengan ID tersebut tidak ditemukan dalam database PantauVokasi.
            </div>
          )}
          {lookupResult && lookupResult !== 'not_found' && (
            <div
              className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                lookupResult.status === 'valid' ? 'pv-accent-soft' : 'pv-danger-box'
              }`}
            >
              <div className="font-bold uppercase">
                Status: {lookupResult.status === 'valid' ? 'SAH & TERVERIFIKASI' : 'DICABUT'}
              </div>
              <div>No: {lookupResult.certNumber}</div>
              <div>Nama: {lookupResult.siswaName}</div>
              <div>DU/DI: {lookupResult.perusahaanName}</div>
              <div>
                Nilai: {lookupResult.nilaiAkhir} ({lookupResult.predikat})
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// 4. PENGATURAN SISTEM, KOP SURAT, GELOMBANG, BOBOT ASPEK & HAK AKSES ADMIN
// ============================================================================
interface PengaturanSistemAdminViewProps {
  actorUid: string;
  actorName: string;
  settings: PklSettings;
  users: UserAuth[];
  masterSiswa: MasterSiswaPKL[];
  siswaProfiles: SiswaProfile[];
  onNavigate: (menu: MenuId) => void;
}

export function PengaturanSistemAdminView({
  actorUid,
  actorName,
  settings,
  users,
  masterSiswa,
  siswaProfiles,
  onNavigate,
}: PengaturanSistemAdminViewProps) {
  const [subTab, setSubTab] = useState<
    'tahun_gelombang' | 'kop_surat' | 'bobot_nilai' | 'hak_akses' | 'cadangan'
  >('tahun_gelombang');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [saving, setSaving] = useState(false);

  // Tahun Ajaran & Gelombang
  const [tahunAjaran, setTahunAjaran] = useState(settings.tahunAjaran || '2026/2027');
  const [gelombangList, setGelombangList] = useState<GelombangPkl[]>(
    settings.gelombangList && settings.gelombangList.length > 0
      ? settings.gelombangList
      : DEFAULT_GELOMBANG_LIST
  );

  // Kop Surat & TTD Digital
  const [kop, setKop] = useState<KopSuratSettings>({
    ...DEFAULT_KOP_SURAT,
    ...(settings.kopSurat || {}),
  });

  // Bobot & Aspek Nilai
  const [bobotDudi, setBobotDudi] = useState(settings.bobotDudi);
  const [nilaiKkm, setNilaiKkm] = useState(settings.nilaiKkm);
  const [aspekNilai, setAspekNilai] = useState<AspekNilaiBobot>({
    ...DEFAULT_ASPEK_NILAI,
    ...(settings.aspekNilai || {}),
  });

  useEffect(() => {
    setTahunAjaran(settings.tahunAjaran || '2026/2027');
    setGelombangList(
      settings.gelombangList && settings.gelombangList.length > 0
        ? settings.gelombangList
        : DEFAULT_GELOMBANG_LIST
    );
    setKop({
      ...DEFAULT_KOP_SURAT,
      ...(settings.kopSurat || {}),
    });
    setBobotDudi(settings.bobotDudi);
    setNilaiKkm(settings.nilaiKkm);
    setAspekNilai({
      ...DEFAULT_ASPEK_NILAI,
      ...(settings.aspekNilai || {}),
    });
  }, [settings]);

  // Hak Akses filters & actions
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'semua' | UserRole>('semua');
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [provisioningSiswa, setProvisioningSiswa] = useState(false);

  const aspekTotal =
    aspekNilai.disiplin +
    aspekNilai.kompetensi +
    aspekNilai.kerjasama +
    aspekNilai.inisiatif +
    aspekNilai.laporan;

  const unlinkedMasterCount = useMemo(
    () => masterSiswa.filter((s) => !s.siswaUid).length,
    [masterSiswa]
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'semua' && u.role !== roleFilter) return false;
      if (!q) return true;
      return (
        (u.displayName || '').toLowerCase().includes(q) ||
        (u.email || '').toLowerCase().includes(q) ||
        getUserRoleLabel(u.role).toLowerCase().includes(q)
      );
    });
  }, [users, userSearch, roleFilter]);

  const handleSaveSettingsBundle = async (sectionLabel: string) => {
    if (aspekTotal !== 100) {
      setFeedback({
        type: 'error',
        text: `Total bobot 5 aspek nilai harus tepat 100% (saat ini ${aspekTotal}%).`,
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await savePklSettings(actorUid, actorName, {
        bobotDudi,
        bobotSekolah: 100 - bobotDudi,
        nilaiKkm,
        kapasitasSiswa: MAX_SISWA_CAPACITY,
        kapasitasDudi: MAX_DUDI_CAPACITY,
        programKeahlianList: settings.programKeahlianList,
        tahunAjaran: tahunAjaran.trim() || '2026/2027',
        gelombangList,
        aspekNilai,
        kopSurat: kop,
      });
      setFeedback({
        type: 'success',
        text: `${sectionLabel} berhasil disimpan dan disinkronkan secara real-time.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan sistem.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAsset = async (
    e: ChangeEvent<HTMLInputElement>,
    field: 'logoDataUrl' | 'logoProvinsiDataUrl' | 'ttdDataUrl'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedback(null);
    const labelMap: Record<'logoDataUrl' | 'logoProvinsiDataUrl' | 'ttdDataUrl', string> = {
      logoDataUrl: 'Logo Sekolah Resmi',
      logoProvinsiDataUrl: 'Logo Resmi Provinsi',
      ttdDataUrl: 'Tanda Tangan Digital / Stempel',
    };
    try {
      const res = await compressImageAssetToDataUrl(file, {
        maxWidth: field === 'ttdDataUrl' ? 480 : 360,
        maxBytes: 85 * 1024,
        preserveAlpha: true,
      });
      setKop((prev) => ({ ...prev, [field]: res.dataUrl }));
      setFeedback({
        type: 'success',
        text: `${labelMap[field]} terkompres (${Math.round(res.byteSize / 1024)} KB). Klik "Simpan Identitas & Kop Surat" untuk menyimpan permanen.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses gambar.',
      });
    }
  };

  const handleResetPassword = async (u: UserAuth) => {
    setBusyUid(u.uid);
    setFeedback(null);
    try {
      const msg = await adminRequestPasswordReset({
        adminUid: actorUid,
        adminName: actorName,
        targetUser: u,
      });
      setFeedback({ type: 'success', text: msg });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memproses reset kata sandi.',
      });
    } finally {
      setBusyUid(null);
    }
  };

  const handleAutoProvisionSiswa = async () => {
    setProvisioningSiswa(true);
    setFeedback(null);
    try {
      const { createdCount } = await adminAutoCreateSiswaAccounts({
        adminUid: actorUid,
        adminName: actorName,
        masterSiswa,
        existingSiswaProfiles: siswaProfiles,
      });
      setFeedback({
        type: 'success',
        text:
          createdCount > 0
            ? `Berhasil membuat & menautkan otomatis ${createdCount} akun Siswa PKL.`
            : 'Seluruh siswa di Master Data sudah memiliki akun tertaut.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat akun siswa otomatis.',
      });
    } finally {
      setProvisioningSiswa(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pv-surface border rounded-2xl p-4 flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: 'tahun_gelombang', label: 'Tahun Ajaran & Gelombang', icon: Calendar },
            { id: 'kop_surat', label: 'Kop Surat & TTD Digital', icon: FileText },
            { id: 'bobot_nilai', label: 'Bobot & Aspek Nilai', icon: Settings2 },
            { id: 'hak_akses', label: 'Hak Akses & Akun (RBAC)', icon: Lock },
            { id: 'cadangan', label: 'Cadangan & Rapor Excel', icon: Database },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                subTab === tab.id ? 'pv-btn-primary' : 'pv-btn-ghost'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          className={`rounded-2xl border p-4 flex items-start justify-between gap-3 text-xs ${
            feedback.type === 'success' ? 'pv-success-box' : 'pv-danger-box'
          }`}
        >
          <span className="font-medium break-words">{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SUBTAB 1: TAHUN AJARAN & GELOMBANG */}
      {subTab === 'tahun_gelombang' && (
        <div className="pv-surface border rounded-2xl p-5 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b pv-divider">
            <div>
              <h2 className="font-display text-base font-bold pv-heading">
                Pengaturan Tahun Ajaran &amp; Gelombang PKL
              </h2>
              <p className="text-xs pv-text-muted">
                Atur periode aktif (Gelombang 1, Gelombang 2, dst.) beserta tanggal mulai dan selesai pelaksanaan.
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveSettingsBundle('Tahun Ajaran & Gelombang PKL')}
              className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-primary font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : 'Simpan Periode & Gelombang'}
            </button>
          </div>

          <div className="max-w-xs">
            <label className="block font-semibold pv-heading mb-1">Tahun Ajaran Aktif</label>
            <input
              type="text"
              value={tahunAjaran}
              onChange={(e) => setTahunAjaran(e.target.value)}
              placeholder="2026/2027"
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
            />
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold pv-heading">Daftar Gelombang PKL</span>
              <button
                type="button"
                onClick={() =>
                  setGelombangList((prev) => [
                    ...prev,
                    {
                      id: `gel_${Date.now().toString(36)}`,
                      nama: `Gelombang ${prev.length + 1}`,
                      tanggalMulai: todayLocalISO(),
                      tanggalSelesai: todayLocalISO(new Date(Date.now() + 150 * 86400000)),
                      aktif: false,
                    },
                  ])
                }
                className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Gelombang</span>
              </button>
            </div>

            {gelombangList.map((g, idx) => (
              <div
                key={g.id}
                className="p-4 rounded-xl pv-surface-subtle border grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
              >
                <div className="sm:col-span-4">
                  <label className="block font-medium pv-text-secondary mb-1">Nama Gelombang</label>
                  <input
                    type="text"
                    value={g.nama}
                    onChange={(e) =>
                      setGelombangList((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, nama: e.target.value } : row))
                      )
                    }
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border pv-input"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-medium pv-text-secondary mb-1">Tanggal Mulai</label>
                  <input
                    type="date"
                    value={g.tanggalMulai}
                    onChange={(e) =>
                      setGelombangList((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, tanggalMulai: e.target.value } : row
                        )
                      )
                    }
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border pv-input font-mono"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-medium pv-text-secondary mb-1">Tanggal Selesai</label>
                  <input
                    type="date"
                    value={g.tanggalSelesai}
                    onChange={(e) =>
                      setGelombangList((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, tanggalSelesai: e.target.value } : row
                        )
                      )
                    }
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border pv-input font-mono"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold">
                    <input
                      type="checkbox"
                      checked={g.aktif}
                      onChange={(e) =>
                        setGelombangList((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, aktif: e.target.checked } : row
                          )
                        )
                      }
                    />
                    <span>Aktif</span>
                  </label>
                  {gelombangList.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setGelombangList((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Hapus gelombang"
                      className="p-2 rounded-lg pv-btn-ghost text-[var(--pv-danger-text)] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUBTAB 2: KOP SURAT & IDENTITAS SEKOLAH */}
      {subTab === 'kop_surat' && (
        <div className="pv-surface border rounded-2xl p-5 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b pv-divider">
            <div>
              <h2 className="font-display text-base font-bold pv-heading">
                Kop Surat, Identitas Sekolah &amp; TTD Digital
              </h2>
              <p className="text-xs pv-text-muted">
                Digunakan otomatis pada Surat Permohonan, Surat Pengantar, Surat Tugas Guru, dan Sertifikat PKL.
              </p>
            </div>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveSettingsBundle('Identitas Sekolah & Kop Surat')}
              className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-primary font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : 'Simpan Identitas & Kop Surat'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block font-semibold pv-heading mb-1">Nama Sekolah</label>
              <input
                type="text"
                value={kop.namaSekolah}
                onChange={(e) => setKop((p) => ({ ...p, namaSekolah: e.target.value }))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">
                Sub-Judul Kop (Dinas / Yayasan)
              </label>
              <input
                type="text"
                value={kop.subJudul}
                onChange={(e) => setKop((p) => ({ ...p, subJudul: e.target.value }))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Alamat Sekolah</label>
              <input
                type="text"
                value={kop.alamatSekolah}
                onChange={(e) => setKop((p) => ({ ...p, alamatSekolah: e.target.value }))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Kontak &amp; Email Resmi</label>
              <input
                type="text"
                value={kop.kontakSekolah}
                onChange={(e) => setKop((p) => ({ ...p, kontakSekolah: e.target.value }))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Kota Penerbitan</label>
              <input
                type="text"
                value={kop.kotaTerbit}
                onChange={(e) => setKop((p) => ({ ...p, kotaTerbit: e.target.value }))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Prefix Nomor Surat / Sertifikat</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={kop.prefixNomorSurat}
                  onChange={(e) => setKop((p) => ({ ...p, prefixNomorSurat: e.target.value }))}
                  placeholder="Prefix Surat"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                />
                <input
                  type="text"
                  value={kop.prefixNomorSertifikat}
                  onChange={(e) => setKop((p) => ({ ...p, prefixNomorSertifikat: e.target.value }))}
                  placeholder="Prefix Sertifikat"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Nama Kepala Sekolah</label>
              <input
                type="text"
                value={kop.kepalaSekolah}
                onChange={(e) => setKop((p) => ({ ...p, kepalaSekolah: e.target.value }))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">NIP Kepala Sekolah</label>
              <input
                type="text"
                value={kop.nipKepalaSekolah}
                onChange={(e) => setKop((p) => ({ ...p, nipKepalaSekolah: e.target.value }))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Nama Ketua Pokja PKL</label>
              <input
                type="text"
                value={kop.ketuaPokjaPkl}
                onChange={(e) => setKop((p) => ({ ...p, ketuaPokjaPkl: e.target.value }))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">NIP Ketua Pokja PKL</label>
              <input
                type="text"
                value={kop.nipKetuaPokja}
                onChange={(e) => setKop((p) => ({ ...p, nipKetuaPokja: e.target.value }))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
            <div className="p-4 rounded-xl pv-surface-subtle border space-y-3">
              <div>
                <div className="font-semibold pv-heading">Logo Resmi Provinsi</div>
                <p className="text-[11px] pv-text-muted">
                  Tampil di sisi kiri Kop Surat Administrasi PKL.
                </p>
              </div>
              <div className="flex items-center gap-3">
                {isSafeImageDataUrl(kop.logoProvinsiDataUrl) ? (
                  <img
                    src={kop.logoProvinsiDataUrl}
                    alt="Logo Resmi Provinsi"
                    className="w-16 h-16 rounded-xl bg-white border object-contain p-1"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl pv-surface border flex items-center justify-center pv-text-muted">
                    Kosong
                  </div>
                )}
                <div className="space-y-1.5">
                  <label className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Unggah Logo Provinsi</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleUploadAsset(e, 'logoProvinsiDataUrl')}
                      className="sr-only"
                    />
                  </label>
                  {kop.logoProvinsiDataUrl && (
                    <button
                      type="button"
                      onClick={() => setKop((p) => ({ ...p, logoProvinsiDataUrl: '' }))}
                      className="block text-[11px] text-[var(--pv-danger-text)] cursor-pointer"
                    >
                      Hapus Logo Provinsi
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl pv-surface-subtle border space-y-3">
              <div>
                <div className="font-semibold pv-heading">Logo Sekolah Resmi</div>
                <p className="text-[11px] pv-text-muted">
                  Tampil di sisi kanan Kop Surat &amp; sinkron otomatis ke Cover Login.
                </p>
              </div>
              <div className="flex items-center gap-3">
                {isSafeImageDataUrl(kop.logoDataUrl) ? (
                  <img
                    src={kop.logoDataUrl}
                    alt="Logo Sekolah"
                    className="w-16 h-16 rounded-xl bg-white border object-contain p-1"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl pv-surface border flex items-center justify-center pv-text-muted">
                    Kosong
                  </div>
                )}
                <div className="space-y-1.5">
                  <label className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Unggah Logo Sekolah</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleUploadAsset(e, 'logoDataUrl')}
                      className="sr-only"
                    />
                  </label>
                  {kop.logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setKop((p) => ({ ...p, logoDataUrl: '' }))}
                      className="block text-[11px] text-[var(--pv-danger-text)] cursor-pointer"
                    >
                      Hapus Logo Sekolah
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl pv-surface-subtle border space-y-3">
              <div>
                <div className="font-semibold pv-heading">Tanda Tangan Digital / Stempel</div>
                <p className="text-[11px] pv-text-muted">
                  Ditampilkan proporsional di depan teks tanda tangan surat.
                </p>
              </div>
              <div className="flex items-center gap-3">
                {isSafeImageDataUrl(kop.ttdDataUrl) ? (
                  <img
                    src={kop.ttdDataUrl}
                    alt="TTD Digital"
                    className="w-24 h-16 rounded-xl bg-white border object-contain p-1"
                  />
                ) : (
                  <div className="w-24 h-16 rounded-xl pv-surface border flex items-center justify-center pv-text-muted">
                    Kosong
                  </div>
                )}
                <div className="space-y-1.5">
                  <label className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Unggah TTD</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleUploadAsset(e, 'ttdDataUrl')}
                      className="sr-only"
                    />
                  </label>
                  {kop.ttdDataUrl && (
                    <button
                      type="button"
                      onClick={() => setKop((p) => ({ ...p, ttdDataUrl: '' }))}
                      className="block text-[11px] text-[var(--pv-danger-text)] cursor-pointer"
                    >
                      Hapus TTD
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: KONFIGURASI BOBOT & ASPEK NILAI */}
      {subTab === 'bobot_nilai' && (
        <div className="pv-surface border rounded-2xl p-5 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b pv-divider">
            <div>
              <h2 className="font-display text-base font-bold pv-heading">
                Konfigurasi Bobot &amp; Aspek Penilaian PKL
              </h2>
              <p className="text-xs pv-text-muted">
                Sesuaikan komposisi nilai DU/DI vs Sekolah, KKM kelulusan, dan bobot 5 aspek penilaian.
              </p>
            </div>
            <button
              type="button"
              disabled={saving || aspekTotal !== 100}
              onClick={() => void handleSaveSettingsBundle('Konfigurasi Bobot & Aspek Nilai')}
              className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-primary font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Bobot Penilaian'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block font-semibold pv-heading mb-1">Bobot Nilai DU/DI (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={bobotDudi}
                onChange={(e) => setBobotDudi(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">Bobot Nilai Sekolah (%)</label>
              <input
                type="number"
                disabled
                value={100 - bobotDudi}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold pv-heading mb-1">KKM Kelulusan PKL</label>
              <input
                type="number"
                min={0}
                max={100}
                value={nilaiKkm}
                onChange={(e) => setNilaiKkm(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
              />
            </div>
          </div>

          <div className="p-4 rounded-xl pv-surface-subtle border space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold pv-heading">Komposisi 5 Aspek Penilaian</span>
              <span
                className={`font-mono font-bold ${
                  aspekTotal === 100 ? 'pv-accent-text' : 'text-[var(--pv-danger-text)]'
                }`}
              >
                Total: {aspekTotal}% {aspekTotal === 100 ? '(Valid)' : '(Harus 100%)'}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {(
                [
                  { key: 'disiplin', label: 'Disiplin (%)' },
                  { key: 'kompetensi', label: 'Kompetensi (%)' },
                  { key: 'kerjasama', label: 'Kerjasama (%)' },
                  { key: 'inisiatif', label: 'Inisiatif (%)' },
                  { key: 'laporan', label: 'Laporan PKL (%)' },
                ] as const
              ).map((f) => (
                <div key={f.key}>
                  <label className="block font-medium pv-text-secondary mb-1">{f.label}</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={aspekNilai[f.key]}
                    onChange={(e) =>
                      setAspekNilai((prev) => ({
                        ...prev,
                        [f.key]: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border pv-input font-mono"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 4: MANAJEMEN PENGGUNA, RESET SANDI & MATRIKS RBAC */}
      {subTab === 'hak_akses' && (
        <div className="space-y-6 text-xs">
          <div className="pv-surface border rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold pv-heading flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 pv-accent-text" />
                  <span>Manajemen Pengguna, Hak Akses &amp; Reset Kata Sandi</span>
                </h2>
                <p className="text-xs pv-text-muted">
                  Kelola akses 4 peran (Admin Sekolah, Guru Pembimbing, Pembimbing DU/DI, Siswa PKL), tangguhkan akun, atau kirim tautan reset sandi.
                </p>
              </div>
              <button
                type="button"
                disabled={provisioningSiswa || unlinkedMasterCount === 0}
                onClick={() => void handleAutoProvisionSiswa()}
                className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-accent font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                <span>
                  {provisioningSiswa
                    ? 'Membuat Akun...'
                    : `Buat Akun Siswa Otomatis (${unlinkedMasterCount})`}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  role: 'Admin / Koordinator PKL',
                  akses: 'Akses penuh master data, ploting, persetujuan DUDI, surat, sertifikat & audit.',
                },
                {
                  role: 'Guru Pembimbing',
                  akses: 'Review jurnal, monitoring absensi, catatan kunjungan & Nilai Sekolah siswa bimbingan.',
                },
                {
                  role: 'Pembimbing Industri / DUDI',
                  akses: 'Verifikasi kehadiran, review jurnal & input Nilai DU/DI siswa di perusahaannya (PII disensor).',
                },
                {
                  role: 'Siswa PKL',
                  akses: 'Presensi swafoto+GPS, jurnal harian, ajukan DUDI mandiri & unduh sertifikat pribadi.',
                },
              ].map((m) => (
                <div key={m.role} className="p-3.5 rounded-xl pv-surface-subtle border space-y-1">
                  <div className="font-bold pv-heading">{m.role}</div>
                  <p className="text-[11px] pv-text-secondary leading-relaxed">{m.akses}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="pv-surface border rounded-2xl overflow-hidden">
            <div className="p-4 border-b pv-divider flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-3.5 h-3.5 pv-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Cari nama atau email akun..."
                  className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border pv-input"
                />
              </div>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'semua' | UserRole)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border pv-input"
              >
                <option value="semua">Semua Peran ({users.length})</option>
                <option value="admin">Admin Sekolah</option>
                <option value="guru">Guru Pembimbing</option>
                <option value="dudi">Pembimbing DU/DI</option>
                <option value="siswa">Siswa PKL</option>
              </select>
            </div>

            <div className="pv-divide max-h-[420px] overflow-y-auto">
              {filteredUsers.map((u) => (
                <div
                  key={u.uid}
                  className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold pv-heading">{u.displayName}</div>
                    <div className="text-[11px] pv-text-muted break-all">
                      {u.email} · Peran:{' '}
                      <strong className="uppercase pv-heading">{getUserRoleLabel(u.role)}</strong>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyUid === u.uid}
                      onClick={() => void handleResetPassword(u)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <KeyRound className="w-3.5 h-3.5 pv-accent-text" />
                      <span>Reset Kata Sandi</span>
                    </button>
                    {u.role !== 'admin' ? (
                      <button
                        type="button"
                        onClick={() =>
                          void adminToggleUserActive({
                            targetUser: u,
                            isActive: !u.isActive,
                            adminUid: actorUid,
                            adminName: actorName,
                          })
                        }
                        className={`min-h-[36px] px-3 py-1.5 rounded-lg font-semibold border cursor-pointer ${
                          u.isActive ? 'pv-accent-soft border-transparent' : 'pv-danger-box'
                        }`}
                      >
                        {u.isActive ? 'Aktif' : 'Ditangguhkan'}
                      </button>
                    ) : (
                      <span className="px-2.5 py-1 rounded-lg pv-surface-subtle border font-semibold pv-heading inline-flex items-center gap-1">
                        <Lock className="w-3 h-3 pv-accent-text" />
                        Admin
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 5: CADANGAN & RAPOR EXCEL */}
      {subTab === 'cadangan' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
          <div className="pv-surface border rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold pv-heading">
              Ekspor Nilai Akhir untuk Rapor Sekolah (.xlsx)
            </h3>
            <p className="pv-text-secondary leading-relaxed">
              Unduh rekapitulasi nilai gabungan (DU/DI + Sekolah, predikat, status KKM, &amp; status sertifikat) dalam format siap input operator kurikulum.
            </p>
            <button
              type="button"
              onClick={() => {
                const computed = enrichMasterSiswa(masterSiswa, settings);
                const fname = exportRekapNilaiRaporExcel({ siswaRows: computed, settings });
                setFeedback({ type: 'success', text: `File "${fname}" berhasil diunduh.` });
                void logExportAudit({
                  actorUid,
                  actorName,
                  actorRole: 'admin',
                  action: 'EXPORT_RAPOR_EXCEL',
                  summary: `Mengekspor nilai akhir PKL siap rapor kurikulum (${computed.length} siswa).`,
                });
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-accent font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Ekspor Nilai Rapor (.xlsx)</span>
            </button>
          </div>

          <div className="pv-surface border rounded-2xl p-5 space-y-3">
            <h3 className="font-display text-sm font-bold pv-heading">
              Cadangan Terenkripsi AES-256-GCM &amp; Reset Akhir Periode
            </h3>
            <p className="pv-text-secondary leading-relaxed">
              Kelola pencadangan terenkripsi kata sandi, pemulihan database, serta reset transaksi akhir angkatan pada Pusat Data &amp; Excel.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('master_pkl')}
              className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-primary font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Database className="w-4 h-4" />
              <span>Buka Pusat Data &amp; Cadangan</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// 5. MODAL VERIFIKASI KEASLIAN SERTIFIKAT (?verify=<certId>)
// ============================================================================
interface CertificateVerificationModalProps {
  certId: string | null;
  isAuthenticated: boolean;
  onClose: () => void;
}

export function CertificateVerificationModal({
  certId,
  isAuthenticated,
  onClose,
}: CertificateVerificationModalProps) {
  const [loading, setLoading] = useState(false);
  const [cert, setCert] = useState<SertifikatPkl | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!certId || !isAuthenticated) {
      setCert(null);
      setChecked(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    verifySertifikatById(certId)
      .then((res) => {
        if (!cancelled) {
          setCert(res);
          setChecked(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [certId, isAuthenticated]);

  if (!certId) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md pv-surface-elevated border rounded-2xl p-5 space-y-4 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3 border-b pv-divider">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 pv-accent-text" />
            <h2 className="font-display text-sm font-bold pv-heading">
              Validasi Keaslian Sertifikat PKL
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog verifikasi"
            className="p-1.5 rounded-lg pv-btn-ghost cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="font-mono text-[11px] pv-text-muted break-all">ID Ledger: {certId}</div>

        {!isAuthenticated ? (
          <div className="p-3.5 rounded-xl pv-warn-box border space-y-1.5">
            <div className="font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" />
              <span>Masuk Diperlukan untuk Verifikasi Ledger</span>
            </div>
            <p className="leading-relaxed">
              Silakan masuk dengan akun PantauVokasi Anda terlebih dahulu; hasil validasi sertifikat ini akan dimuat otomatis.
            </p>
          </div>
        ) : loading ? (
          <div className="p-4 text-center pv-text-muted">Memeriksa keabsahan sertifikat...</div>
        ) : checked && !cert ? (
          <div className="p-4 rounded-xl pv-danger-box border flex items-start gap-2">
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <strong>Tidak Ditemukan:</strong> Sertifikat tidak terdaftar pada buku induk PantauVokasi.
            </div>
          </div>
        ) : cert ? (
          <div
            className={`p-4 rounded-xl border space-y-1.5 ${
              cert.status === 'valid' ? 'pv-accent-soft' : 'pv-danger-box'
            }`}
          >
            <div className="font-bold flex items-center gap-1.5 text-sm">
              {cert.status === 'valid' ? (
                <ShieldCheck className="w-4 h-4" />
              ) : (
                <ShieldAlert className="w-4 h-4" />
              )}
              <span>{cert.status === 'valid' ? 'SERTIFIKAT SAH & VALID' : 'SERTIFIKAT DICABUT'}</span>
            </div>
            <div>
              Nomor: <strong className="font-mono">{cert.certNumber}</strong>
            </div>
            <div>
              Siswa: <strong>{cert.siswaName}</strong> ({cert.kelas})
            </div>
            <div>Jurusan: {cert.jurusan}</div>
            <div>DU/DI: {cert.perusahaanName}</div>
            <div>
              Nilai Akhir: <strong>{cert.nilaiAkhir}</strong> ({cert.predikat})
            </div>
            <div>Tanggal Terbit: {formatTanggalIndonesia(cert.tanggalTerbit)}</div>
          </div>
        ) : null}

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 py-1.5 rounded-xl pv-btn-primary font-semibold cursor-pointer"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
