import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  GraduationCap,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { JURUSAN_KOMPETENSI_PKL } from '../lib/kompetensiPkl';
import {
  downloadDudiTemplateExcel,
  downloadGuruTemplateExcel,
  exportDudiInstrukturExcel,
  exportGuruPembimbingExcel,
  parseDudiExcelUpload,
  parseGuruExcelUpload,
  type DudiExcelImportPreview,
  type GuruExcelImportPreview,
} from '../lib/pembimbingExcel';
import {
  adminCreateManagedEntity,
  adminDeleteDudiProfile,
  adminDeleteGuruProfile,
  adminUpdateDudiProfile,
  adminUpdateGuruProfile,
  syncDudiInstrukturFromExcel,
  syncGuruPembimbingFromExcel,
  upsertMitraDudi,
} from '../lib/pklService';
import { PembimbingExcelModal } from './PembimbingExcelModal';
import type {
  DudiProfile,
  GuruProfile,
  KuotaJurusanItem,
  MasterSiswaPKL,
  MitraDudi,
  PenempatanPKL,
  PklSettings,
  UserAuth,
} from '../types/pkl';

function normalizeKey(val: string | undefined): string {
  return (val || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function buildFallbackEmail(fullName: string, domain: string): string {
  const slug =
    fullName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '') || 'pengguna';
  const suffix = Math.floor(1000 + Math.random() * 9000);
  return `${slug.slice(0, 28)}.${suffix}@${domain}`;
}

interface GuruSummary {
  profile: GuruProfile;
  contact: string;
  email: string;
  companies: string[];
  studentCount: number;
  activeCount: number;
}

interface GuruPembimbingViewProps {
  actorUid: string;
  actorName: string;
  guruProfiles: GuruProfile[];
  users: UserAuth[];
  placements: PenempatanPKL[];
  masterSiswa: MasterSiswaPKL[];
  onSeedData: () => Promise<void>;
  seeding: boolean;
}

export function GuruPembimbingView({
  actorUid,
  actorName,
  guruProfiles,
  users,
  placements,
  masterSiswa,
  onSeedData,
  seeding,
}: GuruPembimbingViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [bidangFilter, setBidangFilter] = useState('semua');
  const [showForm, setShowForm] = useState(false);
  const [editTarget, setEditTarget] = useState<GuruProfile | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Form states
  const [fullName, setFullName] = useState('');
  const [nip, setNip] = useState('');
  const [jabatan, setJabatan] = useState('Guru Pembimbing PKL');
  const [bidangKeahlian, setBidangKeahlian] = useState('');
  const [noKontak, setNoKontak] = useState('');
  const [kuotaMaksimal, setKuotaMaksimal] = useState(15);
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showExcelModal, setShowExcelModal] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const bidangOptions = useMemo(() => {
    const set = new Set<string>();
    guruProfiles.forEach((g) => {
      if (g.bidangKeahlian.trim()) set.add(g.bidangKeahlian.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id-ID'));
  }, [guruProfiles]);

  const enrichedGurus = useMemo<GuruSummary[]>(() => {
    const userByUid = new Map<string, UserAuth>();
    users.forEach((u) => userByUid.set(u.uid, u));

    return guruProfiles.map((profile) => {
      const nameNorm = normalizeKey(profile.fullName);
      const matchedPlacements = placements.filter(
        (p) => p.guruUid === profile.uid || (nameNorm && normalizeKey(p.guruName) === nameNorm)
      );
      const matchedMaster = masterSiswa.filter(
        (m) =>
          m.guruUid === profile.uid || (nameNorm && normalizeKey(m.guruPembimbing) === nameNorm)
      );

      const companySet = new Set<string>();
      matchedPlacements.forEach((p) => {
        if (p.perusahaanName.trim()) companySet.add(p.perusahaanName.trim());
      });
      matchedMaster.forEach((m) => {
        if (m.namaPerusahaan.trim()) companySet.add(m.namaPerusahaan.trim());
      });

      const studentKeys = new Set<string>();
      matchedPlacements.forEach((p) => {
        studentKeys.add(p.siswaUid || normalizeKey(p.siswaName));
      });
      matchedMaster.forEach((m) => {
        studentKeys.add(m.siswaUid || normalizeKey(m.namaSiswa));
      });

      const activeCount = matchedPlacements.filter((p) => p.status === 'aktif').length;
      const linkedUser = userByUid.get(profile.uid);
      const userEmail = linkedUser?.email || '';
      const contact = (profile.noKontak || '').trim() || userEmail || 'Belum diisi';

      return {
        profile,
        contact,
        email: userEmail,
        companies: Array.from(companySet),
        studentCount: studentKeys.size,
        activeCount,
      };
    });
  }, [guruProfiles, placements, masterSiswa, users]);

  const filteredGurus = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enrichedGurus.filter((item) => {
      if (bidangFilter !== 'semua' && item.profile.bidangKeahlian !== bidangFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.profile.fullName.toLowerCase().includes(q) ||
        item.profile.nip.toLowerCase().includes(q) ||
        item.profile.jabatan.toLowerCase().includes(q) ||
        item.profile.bidangKeahlian.toLowerCase().includes(q) ||
        item.contact.toLowerCase().includes(q) ||
        item.companies.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [enrichedGurus, searchTerm, bidangFilter]);

  const totalBimbingan = useMemo(
    () => enrichedGurus.reduce((sum, g) => sum + g.studentCount, 0),
    [enrichedGurus]
  );

  const openCreateForm = () => {
    setEditTarget(null);
    setFullName('');
    setNip('');
    setJabatan('Guru Pembimbing PKL');
    setBidangKeahlian('Rekayasa Perangkat Lunak');
    setNoKontak('');
    setKuotaMaksimal(15);
    setEmail('');
    setFeedback(null);
    setShowForm(true);
  };

  const openEditForm = (item: GuruSummary) => {
    setEditTarget(item.profile);
    setFullName(item.profile.fullName);
    setNip(item.profile.nip);
    setJabatan(item.profile.jabatan);
    setBidangKeahlian(item.profile.bidangKeahlian);
    setNoKontak(item.profile.noKontak || '');
    setKuotaMaksimal(item.profile.kuotaMaksimal ?? 15);
    setEmail(item.email);
    setFeedback(null);
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditTarget(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !nip.trim()) {
      setFeedback({ type: 'error', text: 'Nama Guru Pembimbing dan NIP wajib diisi.' });
      return;
    }

    const safeKuota = Math.min(100, Math.max(1, Math.round(Number(kuotaMaksimal) || 15)));
    setSaving(true);
    setFeedback(null);
    try {
      if (editTarget) {
        await adminUpdateGuruProfile({
          adminUid: actorUid,
          adminName: actorName,
          profile: editTarget,
          fullName: fullName.trim(),
          nip: nip.trim(),
          bidangKeahlian: bidangKeahlian.trim() || 'Teknologi Informasi',
          jabatan: jabatan.trim() || 'Guru Pembimbing PKL',
          noKontak: noKontak.trim(),
          kuotaMaksimal: safeKuota,
        });
        setFeedback({
          type: 'success',
          text: `Data guru pembimbing "${fullName.trim()}" berhasil diperbarui.`,
        });
      } else {
        const resolvedEmail =
          email.trim() || buildFallbackEmail(fullName.trim(), 'guru.smkvokasi.sch.id');
        await adminCreateManagedEntity({
          adminUid: actorUid,
          adminName: actorName,
          role: 'guru',
          email: resolvedEmail,
          fullName: fullName.trim(),
          guruData: {
            nip: nip.trim(),
            bidangKeahlian: bidangKeahlian.trim() || 'Teknologi Informasi',
            jabatan: jabatan.trim() || 'Guru Pembimbing PKL',
            noKontak: noKontak.trim(),
            kuotaMaksimal: safeKuota,
          },
        });
        setFeedback({
          type: 'success',
          text: `Guru pembimbing "${fullName.trim()}" berhasil ditambahkan dan tersinkron ke direktori verifikasi.`,
        });
      }
      closeForm();
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menyimpan data guru pembimbing. Periksa kembali isian atau koneksi database.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (profile: GuruProfile) => {
    setDeletingId(profile.id);
    setFeedback(null);
    try {
      await adminDeleteGuruProfile({
        adminUid: actorUid,
        adminName: actorName,
        profile,
      });
      setConfirmDeleteId(null);
      setFeedback({
        type: 'success',
        text: `Data guru pembimbing "${profile.fullName}" telah dihapus.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menghapus data guru pembimbing.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleDownloadGuruTemplate = () => {
    const filename = downloadGuruTemplateExcel();
    setFeedback({
      type: 'success',
      text: `Template Excel Guru Pembimbing (${filename}) berhasil diunduh.`,
    });
  };

  const handleExportGuruExcel = () => {
    if (filteredGurus.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Tidak ada data guru pembimbing yang sedang tampil untuk diekspor.',
      });
      return;
    }
    const filename = exportGuruPembimbingExcel(
      filteredGurus.map((item) => ({
        fullName: item.profile.fullName,
        nip: item.profile.nip,
        bidangKeahlian: item.profile.bidangKeahlian,
        noKontak: item.profile.noKontak || '',
        email: item.email,
        jabatan: item.profile.jabatan,
        kuotaMaksimal: item.profile.kuotaMaksimal ?? 15,
        studentCount: item.studentCount,
        companies: item.companies,
      }))
    );
    setFeedback({
      type: 'success',
      text: `Berhasil mengekspor ${filteredGurus.length} data guru pembimbing ke file ${filename}.`,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header Summary & Primary Action */}
      <div className="pv-surface border rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-5 h-5 pv-accent-text shrink-0" />
            <h2 className="font-display text-base sm:text-lg font-bold pv-heading">
              Direktori Guru Pembimbing PKL
            </h2>
          </div>
          <p className="text-xs pv-text-secondary mt-1">
            <span className="font-mono font-semibold tabular-nums pv-heading">
              {guruProfiles.length}
            </span>{' '}
            guru pembimbing terdaftar ·{' '}
            <span className="font-mono font-semibold tabular-nums pv-heading">
              {totalBimbingan}
            </span>{' '}
            relasi siswa bimbingan aktif
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {guruProfiles.length === 0 && (
            <button
              type="button"
              onClick={() => void onSeedData()}
              disabled={seeding}
              className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
            >
              <Database className="w-3.5 h-3.5 pv-accent-text" />
              <span>{seeding ? 'Memuat...' : 'Muat Data Contoh'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => (showForm && !editTarget ? closeForm() : openCreateForm())}
            className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            {showForm && !editTarget ? (
              <>
                <X className="w-4 h-4" />
                <span>Tutup Formulir</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4 text-[var(--pv-accent-icon-on-primary)]" />
                <span>Tambah Guru Pembimbing</span>
              </>
            )}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success' ? 'pv-info-box border-sky-200' : 'pv-danger-box'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="font-medium break-words">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Tutup pemberitahuan"
            className="p-1 rounded-lg opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Create / Edit Form Panel */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="pv-surface border rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b pv-divider">
            <h3 className="font-display text-sm font-bold pv-heading">
              {editTarget ? `Edit Guru Pembimbing: ${editTarget.fullName}` : 'Tambah Guru Pembimbing Baru'}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              aria-label="Tutup formulir"
              className="p-1.5 rounded-lg pv-text-muted hover:bg-[var(--pv-surface-subtle)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Nama Lengkap Guru <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Contoh: Drs. Hendra Wijaya, M.Pd."
                className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>

            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                NIP / NUPTK <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={nip}
                onChange={(e) => setNip(e.target.value)}
                placeholder="Contoh: 198204122010011008"
                className="w-full min-h-[40px] px-3 py-2 text-xs font-mono tabular-nums rounded-xl pv-input border"
              />
            </div>

            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Jabatan Pembimbingan <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={jabatan}
                onChange={(e) => setJabatan(e.target.value)}
                placeholder="Contoh: Koordinator PKL RPL / Guru Pembimbing"
                className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>

            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Bidang Keahlian / Jurusan
              </label>
              <input
                type="text"
                required
                value={bidangKeahlian}
                onChange={(e) => setBidangKeahlian(e.target.value)}
                placeholder="Contoh: Rekayasa Perangkat Lunak"
                className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>

            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Nomor Kontak / WhatsApp
              </label>
              <input
                type="text"
                value={noKontak}
                onChange={(e) => setNoKontak(e.target.value)}
                placeholder="Contoh: 0812-2040-1101"
                className="w-full min-h-[40px] px-3 py-2 text-xs font-mono tabular-nums rounded-xl pv-input border"
              />
            </div>

            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Kuota Maksimal Siswa Bimbingan
              </label>
              <input
                type="number"
                min={1}
                max={100}
                required
                value={kuotaMaksimal}
                onChange={(e) => setKuotaMaksimal(Math.min(100, Math.max(1, Number(e.target.value) || 1)))}
                className="w-full min-h-[40px] px-3 py-2 text-xs font-mono tabular-nums rounded-xl pv-input border"
              />
            </div>

            {!editTarget && (
              <div>
                <label className="block text-xs font-medium pv-text-secondary mb-1">
                  Email Akun Guru (Opsional)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Otomatis jika dikosongkan"
                  className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={closeForm}
              className="min-h-[38px] px-4 py-2 rounded-xl pv-btn-ghost text-xs font-medium cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[38px] px-4 py-2 rounded-xl pv-btn-accent text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : editTarget ? 'Simpan Perubahan' : 'Simpan Guru Pembimbing'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Directory Table Card */}
      <div className="pv-surface border rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b pv-divider flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
            <div className="relative flex-1 w-full sm:max-w-xs">
              <Search className="w-4 h-4 pv-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari nama guru, NIP, DUDI binaan, kontak..."
                className="w-full min-h-[40px] pl-9 pr-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>

            {bidangOptions.length > 0 && (
              <select
                value={bidangFilter}
                onChange={(e) => setBidangFilter(e.target.value)}
                aria-label="Filter bidang keahlian"
                className="w-full sm:w-auto min-h-[40px] px-3 py-2 text-xs font-medium pv-input border rounded-xl"
              >
                <option value="semua">Semua Bidang Keahlian</option>
                {bidangOptions.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadGuruTemplate}
              className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Download Template</span>
            </button>
            <button
              type="button"
              onClick={() => setShowExcelModal(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-accent text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span>Import / Sync Excel</span>
            </button>
            <button
              type="button"
              onClick={handleExportGuruExcel}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span>Export Excel</span>
            </button>
          </div>
        </div>

        {/* Mobile Cards (< md) */}
        <div className="md:hidden pv-divide">
          {filteredGurus.length === 0 ? (
            <div className="p-6 text-center text-xs pv-text-muted space-y-2">
              <p>
                {guruProfiles.length === 0
                  ? 'Belum ada data guru pembimbing PKL di database.'
                  : 'Tidak ada data guru pembimbing yang sesuai pencarian.'}
              </p>
            </div>
          ) : (
            filteredGurus.map((item) => {
              const g = item.profile;
              const isConfirming = confirmDeleteId === g.id;
              return (
                <div key={g.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold pv-heading break-words">{g.fullName}</div>
                      <div className="text-[11px] pv-text-muted break-words">
                        {g.jabatan} · {g.bidangKeahlian}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          item.studentCount >= (g.kuotaMaksimal ?? 15)
                            ? 'text-[var(--pv-warn-accent)]'
                            : 'pv-accent-text'
                        }`}
                      >
                        {item.studentCount} / {g.kuotaMaksimal ?? 15}
                      </span>{' '}
                      <span className="text-[11px] pv-text-muted">siswa</span>
                    </div>
                  </div>

                  <div className="space-y-1 pv-text-secondary">
                    <div className="font-mono tabular-nums text-[11px]">
                      <span className="font-sans pv-text-muted">NIP:</span> {g.nip}
                    </div>
                    <div className="break-words">
                      <span className="pv-text-muted">Instansi/DUDI:</span>{' '}
                      {item.companies.length > 0
                        ? item.companies.join(', ')
                        : 'Belum ada penempatan DUDI'}
                    </div>
                    <div className="flex items-center gap-1.5 font-mono tabular-nums text-[11px]">
                      <Phone className="w-3 h-3 pv-text-muted shrink-0" />
                      <span className="break-all">{item.contact}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost text-xs font-medium cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === g.id}
                          onClick={() => void handleDelete(g)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {deletingId === g.id ? 'Menghapus...' : 'Konfirmasi Hapus'}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditForm(item)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5 pv-accent-text" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(g.id)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost text-xs font-medium text-[var(--pv-danger-text)] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Tablet/Desktop Table (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="pv-surface-subtle pv-text-muted border-b pv-divider">
              <tr>
                <th className="py-3 px-4 font-semibold">Nama Guru</th>
                <th className="py-3 px-4 font-semibold">NIP / Jabatan</th>
                <th className="py-3 px-4 font-semibold">Instansi / Perusahaan DUDI</th>
                <th className="py-3 px-4 font-semibold">Nomor Kontak</th>
                <th className="py-3 px-4 font-semibold text-right">Siswa Bimbingan</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="pv-divide">
              {filteredGurus.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center pv-text-muted">
                    {guruProfiles.length === 0
                      ? 'Belum ada data guru pembimbing PKL. Klik "Muat Data Contoh" atau "Tambah Guru Pembimbing".'
                      : 'Tidak ada data guru pembimbing yang sesuai filter pencarian.'}
                  </td>
                </tr>
              ) : (
                filteredGurus.map((item) => {
                  const g = item.profile;
                  const isConfirming = confirmDeleteId === g.id;
                  return (
                    <tr
                      key={g.id}
                      className="hover:bg-[var(--pv-surface-subtle)] transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-semibold pv-heading">{g.fullName}</div>
                        <div className="text-[11px] pv-text-muted">{g.bidangKeahlian}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-mono tabular-nums font-medium pv-text">{g.nip}</div>
                        <div className="text-[11px] pv-text-muted">{g.jabatan}</div>
                      </td>
                      <td className="py-3.5 px-4 pv-text-secondary max-w-[240px]">
                        {item.companies.length > 0 ? (
                          <div className="break-words">
                            <span className="font-medium pv-text">{item.companies[0]}</span>
                            {item.companies.length > 1 && (
                              <div className="text-[11px] pv-text-muted">
                                +{item.companies.length - 1} mitra lainnya (
                                {item.companies.slice(1).join(', ')})
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="pv-text-muted">Belum ada penempatan DUDI</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-mono tabular-nums pv-text-secondary break-all">
                          {item.contact}
                        </div>
                        {g.noKontak && item.email && (
                          <div className="text-[11px] pv-text-muted truncate max-w-[190px]">
                            {item.email}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div
                          className={`font-mono font-bold tabular-nums text-sm ${
                            item.studentCount >= (g.kuotaMaksimal ?? 15)
                              ? 'text-[var(--pv-warn-accent)]'
                              : 'pv-heading'
                          }`}
                        >
                          {item.studentCount}{' '}
                          <span className="text-xs font-normal pv-text-muted">
                            / {g.kuotaMaksimal ?? 15}
                          </span>
                        </div>
                        <div className="text-[11px] pv-text-muted tabular-nums">
                          {item.activeCount} aktif
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {isConfirming ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[32px] px-2.5 py-1 rounded-lg pv-btn-ghost text-[11px] font-medium cursor-pointer"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === g.id}
                              onClick={() => void handleDelete(g)}
                              className="min-h-[32px] px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                            >
                              {deletingId === g.id ? '...' : 'Hapus'}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditForm(item)}
                              title={`Edit ${g.fullName}`}
                              aria-label={`Edit ${g.fullName}`}
                              className="p-2 rounded-lg pv-btn-ghost pv-accent-text cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(g.id)}
                              title={`Hapus ${g.fullName}`}
                              aria-label={`Hapus ${g.fullName}`}
                              className="p-2 rounded-lg pv-btn-ghost pv-text-muted hover:text-[var(--pv-danger-text)] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PembimbingExcelModal
        mode="guru"
        isOpen={showExcelModal}
        onClose={() => setShowExcelModal(false)}
        onDownloadTemplate={handleDownloadGuruTemplate}
        onParseFile={(file) =>
          parseGuruExcelUpload({
            file,
            existingGurus: guruProfiles,
            existingUsers: users,
          })
        }
        onConfirmSync={(preview) =>
          syncGuruPembimbingFromExcel({
            adminUid: actorUid,
            adminName: actorName,
            rows: (preview as GuruExcelImportPreview).rows,
            existingGurus: guruProfiles,
            existingUsers: users,
          })
        }
        onSyncCompleted={(summary) =>
          setFeedback({
            type: 'success',
            text: `Berhasil sinkronisasi: ${summary.insertedCount} data baru ditambahkan, ${summary.updatedCount} data diperbarui, ${summary.failedCount} data gagal`,
          })
        }
      />
    </div>
  );
}

interface DudiSummary {
  profile: DudiProfile;
  contact: string;
  email: string;
  alamatLengkap: string;
  kuotaSiswa?: number;
  kuotaJurusanList?: KuotaJurusanItem[];
  studentCount: number;
  activeCount: number;
}

interface PembimbingDudiViewProps {
  actorUid: string;
  actorName: string;
  dudiProfiles: DudiProfile[];
  users: UserAuth[];
  placements: PenempatanPKL[];
  masterSiswa: MasterSiswaPKL[];
  mitraDudi: MitraDudi[];
  settings?: PklSettings;
  onSeedData: () => Promise<void>;
  seeding: boolean;
}

export function PembimbingDudiView({
  actorUid,
  actorName,
  dudiProfiles,
  users,
  placements,
  masterSiswa,
  mitraDudi,
  settings,
  onSeedData,
  seeding,
}: PembimbingDudiViewProps) {
  const [subTab, setSubTab] = useState<'direktori' | 'kuota_mitra'>('direktori');
  const [searchTerm, setSearchTerm] = useState('');
  const [kotaFilter, setKotaFilter] = useState('semua');
  const [showForm, setShowForm] = useState(false);
  const [editTarget, setEditTarget] = useState<DudiProfile | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Mitra Kuota per Jurusan inline editor states
  const [editingMitraId, setEditingMitraId] = useState<string | null>(null);
  const [draftTotalKuota, setDraftTotalKuota] = useState(5);
  const [draftKuotaJurusan, setDraftKuotaJurusan] = useState<KuotaJurusanItem[]>([]);
  const [newJurusanChoice, setNewJurusanChoice] = useState('');
  const [newJurusanKuota, setNewJurusanKuota] = useState(2);
  const [savingMitraKuota, setSavingMitraKuota] = useState(false);

  // Form states
  const [namaPembimbing, setNamaPembimbing] = useState('');
  const [jabatan, setJabatan] = useState('Supervisor Industri');
  const [namaPerusahaan, setNamaPerusahaan] = useState('');
  const [bidangUsaha, setBidangUsaha] = useState('');
  const [kota, setKota] = useState('Bandung');
  const [noKontak, setNoKontak] = useState('');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [showExcelModal, setShowExcelModal] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const jurusanOptions = useMemo(() => {
    const set = new Set<string>();
    (settings?.programKeahlianList || []).forEach((p) => {
      if (p.nama.trim()) set.add(p.nama.trim());
    });
    JURUSAN_KOMPETENSI_PKL.forEach((j) => set.add(j.namaJurusan));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id-ID'));
  }, [settings?.programKeahlianList]);

  const kotaOptions = useMemo(() => {
    const set = new Set<string>();
    dudiProfiles.forEach((d) => {
      if (d.kota.trim()) set.add(d.kota.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id-ID'));
  }, [dudiProfiles]);

  const enrichedDudis = useMemo<DudiSummary[]>(() => {
    const userByUid = new Map<string, UserAuth>();
    users.forEach((u) => userByUid.set(u.uid, u));

    const mitraByCompany = new Map<string, MitraDudi>();
    mitraDudi.forEach((m) => {
      const key = normalizeKey(m.namaPerusahaan);
      if (key && !mitraByCompany.has(key)) mitraByCompany.set(key, m);
    });

    return dudiProfiles.map((profile) => {
      const companyNorm = normalizeKey(profile.namaPerusahaan);
      const mentorNorm = normalizeKey(profile.namaPembimbing);

      const matchedPlacements = placements.filter(
        (p) =>
          p.dudiUid === profile.uid ||
          (companyNorm &&
            normalizeKey(p.perusahaanName) === companyNorm &&
            (!mentorNorm || normalizeKey(p.dudiName) === mentorNorm))
      );

      const matchedMaster = masterSiswa.filter(
        (m) =>
          m.dudiUid === profile.uid ||
          (companyNorm && normalizeKey(m.namaPerusahaan) === companyNorm) ||
          (mentorNorm && normalizeKey(m.instrukturLapangan) === mentorNorm)
      );

      const studentKeys = new Set<string>();
      matchedPlacements.forEach((p) => {
        studentKeys.add(p.siswaUid || normalizeKey(p.siswaName));
      });
      matchedMaster.forEach((m) => {
        studentKeys.add(m.siswaUid || normalizeKey(m.namaSiswa));
      });

      const activeCount = matchedPlacements.filter((p) => p.status === 'aktif').length;
      const linkedUser = userByUid.get(profile.uid);
      const userEmail = linkedUser?.email || '';
      const matchedMitra = companyNorm ? mitraByCompany.get(companyNorm) : undefined;
      const contact =
        (profile.noKontak || '').trim() ||
        (matchedMitra?.noTelpPic || '').trim() ||
        userEmail ||
        'Belum diisi';

      return {
        profile,
        contact,
        email: userEmail,
        alamatLengkap: matchedMitra?.alamatLengkap || '',
        kuotaSiswa: matchedMitra?.kuotaSiswa,
        kuotaJurusanList: matchedMitra?.kuotaJurusanList,
        studentCount: studentKeys.size,
        activeCount,
      };
    });
  }, [dudiProfiles, placements, masterSiswa, mitraDudi, users]);

  const filteredDudis = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return enrichedDudis.filter((item) => {
      if (kotaFilter !== 'semua' && item.profile.kota !== kotaFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.profile.namaPembimbing.toLowerCase().includes(q) ||
        item.profile.jabatan.toLowerCase().includes(q) ||
        item.profile.namaPerusahaan.toLowerCase().includes(q) ||
        item.profile.bidangUsaha.toLowerCase().includes(q) ||
        item.profile.kota.toLowerCase().includes(q) ||
        item.contact.toLowerCase().includes(q)
      );
    });
  }, [enrichedDudis, searchTerm, kotaFilter]);

  const totalMagang = useMemo(
    () => enrichedDudis.reduce((sum, d) => sum + d.studentCount, 0),
    [enrichedDudis]
  );

  const openCreateForm = () => {
    setEditTarget(null);
    setNamaPembimbing('');
    setJabatan('Supervisor Industri');
    setNamaPerusahaan('');
    setBidangUsaha('Teknologi Informasi');
    setKota('Bandung');
    setNoKontak('');
    setEmail('');
    setFeedback(null);
    setShowForm(true);
  };

  const openEditForm = (item: DudiSummary) => {
    setEditTarget(item.profile);
    setNamaPembimbing(item.profile.namaPembimbing);
    setJabatan(item.profile.jabatan);
    setNamaPerusahaan(item.profile.namaPerusahaan);
    setBidangUsaha(item.profile.bidangUsaha);
    setKota(item.profile.kota);
    setNoKontak(item.profile.noKontak || '');
    setEmail(item.email);
    setFeedback(null);
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditTarget(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!namaPembimbing.trim() || !namaPerusahaan.trim()) {
      setFeedback({
        type: 'error',
        text: 'Nama Pembimbing Industri dan Nama Perusahaan DUDI wajib diisi.',
      });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      if (editTarget) {
        await adminUpdateDudiProfile({
          adminUid: actorUid,
          adminName: actorName,
          profile: editTarget,
          namaPembimbing: namaPembimbing.trim(),
          jabatan: jabatan.trim() || 'Supervisor Industri',
          namaPerusahaan: namaPerusahaan.trim(),
          bidangUsaha: bidangUsaha.trim() || 'Teknologi & Industri',
          kota: kota.trim() || 'Bandung',
          noKontak: noKontak.trim(),
        });
        setFeedback({
          type: 'success',
          text: `Data pembimbing industri "${namaPembimbing.trim()}" berhasil diperbarui.`,
        });
      } else {
        const resolvedEmail =
          email.trim() || buildFallbackEmail(namaPembimbing.trim(), 'dudi.smkvokasi.sch.id');
        await adminCreateManagedEntity({
          adminUid: actorUid,
          adminName: actorName,
          role: 'dudi',
          email: resolvedEmail,
          fullName: namaPembimbing.trim(),
          dudiData: {
            namaPerusahaan: namaPerusahaan.trim(),
            bidangUsaha: bidangUsaha.trim() || 'Teknologi & Industri',
            jabatan: jabatan.trim() || 'Supervisor Industri',
            kota: kota.trim() || 'Bandung',
            noKontak: noKontak.trim(),
          },
        });
        setFeedback({
          type: 'success',
          text: `Pembimbing industri "${namaPembimbing.trim()}" (${namaPerusahaan.trim()}) berhasil ditambahkan.`,
        });
      }
      closeForm();
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menyimpan data pembimbing industri/DUDI.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (profile: DudiProfile) => {
    setDeletingId(profile.id);
    setFeedback(null);
    try {
      await adminDeleteDudiProfile({
        adminUid: actorUid,
        adminName: actorName,
        profile,
      });
      setConfirmDeleteId(null);
      setFeedback({
        type: 'success',
        text: `Data pembimbing industri "${profile.namaPembimbing}" telah dihapus.`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menghapus data pembimbing industri/DUDI.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const handleDownloadDudiTemplate = () => {
    const filename = downloadDudiTemplateExcel();
    setFeedback({
      type: 'success',
      text: `Template Excel Mitra DU/DI & Instruktur (${filename}) berhasil diunduh.`,
    });
  };

  const handleExportDudiExcel = () => {
    if (filteredDudis.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Tidak ada data mitra DU/DI & instruktur yang sedang tampil untuk diekspor.',
      });
      return;
    }
    const filename = exportDudiInstrukturExcel(
      filteredDudis.map((item) => ({
        namaPembimbing: item.profile.namaPembimbing,
        jabatan: item.profile.jabatan,
        namaPerusahaan: item.profile.namaPerusahaan,
        bidangUsaha: item.profile.bidangUsaha,
        alamatLengkap: item.alamatLengkap,
        kota: item.profile.kota,
        noKontak: item.profile.noKontak || '',
        email: item.email,
        kuotaSiswa: item.kuotaSiswa,
        kuotaJurusanList: item.kuotaJurusanList,
        studentCount: item.studentCount,
      }))
    );
    setFeedback({
      type: 'success',
      text: `Berhasil mengekspor ${filteredDudis.length} data mitra DU/DI & instruktur ke file ${filename}.`,
    });
  };

  const startEditMitraKuota = (m: MitraDudi) => {
    setEditingMitraId(m.id);
    setDraftTotalKuota(m.kuotaSiswa || 4);
    setDraftKuotaJurusan(
      (m.kuotaJurusanList || []).map((k) => ({ jurusan: k.jurusan, kuota: k.kuota }))
    );
    setNewJurusanChoice(jurusanOptions[0] || '');
    setNewJurusanKuota(2);
    setFeedback(null);
  };

  const handleAddJurusanKuota = () => {
    const jur = newJurusanChoice.trim();
    if (!jur) return;
    const safeNum = Math.max(1, Math.min(100, Math.round(Number(newJurusanKuota) || 1)));
    setDraftKuotaJurusan((prev) => {
      const idx = prev.findIndex((item) => item.jurusan.toLowerCase() === jur.toLowerCase());
      if (idx >= 0) {
        return prev.map((item, i) => (i === idx ? { ...item, kuota: safeNum } : item));
      }
      return [...prev, { jurusan: jur, kuota: safeNum }];
    });
  };

  const handleSaveMitraKuota = async (m: MitraDudi) => {
    if (savingMitraKuota) return;
    setSavingMitraKuota(true);
    setFeedback(null);
    try {
      const safeTotal = Math.max(1, Math.min(200, Math.round(Number(draftTotalKuota) || 1)));
      await upsertMitraDudi({
        existingId: m.id,
        adminUid: actorUid,
        adminName: actorName,
        data: {
          noUrut: m.noUrut,
          kodeDudi: m.kodeDudi,
          namaPerusahaan: m.namaPerusahaan,
          programKeahlianRelevan: m.programKeahlianRelevan,
          alamatLengkap: m.alamatLengkap,
          kotaKabupaten: m.kotaKabupaten,
          namaPimpinanHrd: m.namaPimpinanHrd,
          noTelpPic: m.noTelpPic,
          kuotaSiswa: safeTotal,
          kuotaJurusanList: draftKuotaJurusan,
          latitude: m.latitude ?? null,
          longitude: m.longitude ?? null,
          radiusToleransiMeter: m.radiusToleransiMeter ?? 250,
          dudiUid: m.dudiUid || '',
        },
      });
      setEditingMitraId(null);
      setFeedback({
        type: 'success',
        text: `Kuota penerimaan ${m.namaPerusahaan} berhasil diperbarui (${safeTotal} kursi).`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'Gagal menyimpan kuota penerimaan mitra DU/DI.',
      });
    } finally {
      setSavingMitraKuota(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Summary & Primary Action */}
      <div className="pv-surface border rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Building2 className="w-5 h-5 pv-accent-text shrink-0" />
              <h2 className="font-display text-base sm:text-lg font-bold pv-heading">
                Database Mitra DU/DI &amp; Instruktur Industri
              </h2>
            </div>
            <p className="text-xs pv-text-secondary mt-1">
              <span className="font-mono font-semibold tabular-nums pv-heading">
                {dudiProfiles.length}
              </span>{' '}
              pembimbing industri ·{' '}
              <span className="font-mono font-semibold tabular-nums pv-heading">
                {mitraDudi.length}
              </span>{' '}
              mitra perusahaan ·{' '}
              <span className="font-mono font-semibold tabular-nums pv-heading">
                {totalMagang}
              </span>{' '}
              peserta magang
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {dudiProfiles.length === 0 && (
              <button
                type="button"
                onClick={() => void onSeedData()}
                disabled={seeding}
                className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-60"
              >
                <Database className="w-3.5 h-3.5 pv-accent-text" />
                <span>{seeding ? 'Memuat...' : 'Muat Data Contoh'}</span>
              </button>
            )}
            {subTab === 'direktori' && (
              <button
                type="button"
                onClick={() => (showForm && !editTarget ? closeForm() : openCreateForm())}
                className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                {showForm && !editTarget ? (
                  <>
                    <X className="w-4 h-4" />
                    <span>Tutup Formulir</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4 text-[var(--pv-accent-icon-on-primary)]" />
                    <span>Tambah Pembimbing DUDI</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 pv-surface-subtle border rounded-xl w-full sm:w-fit">
          <button
            type="button"
            onClick={() => setSubTab('direktori')}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              subTab === 'direktori'
                ? 'pv-btn-primary shadow-xs'
                : 'pv-text-secondary hover:text-[var(--pv-text-heading)]'
            }`}
          >
            Direktori Pembimbing Industri ({dudiProfiles.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('kuota_mitra')}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              subTab === 'kuota_mitra'
                ? 'pv-btn-primary shadow-xs'
                : 'pv-text-secondary hover:text-[var(--pv-text-heading)]'
            }`}
          >
            Kuota Penerimaan Mitra &amp; Jurusan ({mitraDudi.length})
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            feedback.type === 'success' ? 'pv-info-box border-sky-200' : 'pv-danger-box'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="font-medium break-words">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Tutup pemberitahuan"
            className="p-1 rounded-lg opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Kuota Penerimaan Mitra DU/DI per Jurusan */}
      {subTab === 'kuota_mitra' && (
        <div className="pv-surface border rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b pv-divider flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm sm:text-base font-bold pv-heading">
                Pengaturan Kuota Penerimaan Mitra DU/DI per Jurusan
              </h3>
              <p className="text-xs pv-text-muted mt-0.5">
                Tentukan daya tampung total dan alokasi spesifik per kompetensi keahlian agar tidak melebihi kuota perusahaan saat ploting siswa.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownloadDudiTemplate}
                className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Download Template</span>
              </button>
              <button
                type="button"
                onClick={() => setShowExcelModal(true)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-accent text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span>Import / Sync Excel</span>
              </button>
              <button
                type="button"
                onClick={handleExportDudiExcel}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                <span>Export Excel</span>
              </button>
            </div>
          </div>
          <div className="pv-divide">
            {mitraDudi.length === 0 ? (
              <div className="p-8 text-center text-xs pv-text-muted">
                Belum ada data perusahaan mitra DU/DI terdaftar. Tambahkan lewat Pusat Data &amp; Excel atau Muat Data Contoh.
              </div>
            ) : (
              mitraDudi.map((m) => {
                const companyNorm = normalizeKey(m.namaPerusahaan);
                const occupiedCount = placements.filter(
                  (p) =>
                    p.status !== 'ditangguhkan' &&
                    ((m.dudiUid && p.dudiUid === m.dudiUid) ||
                      normalizeKey(p.perusahaanName) === companyNorm)
                ).length;
                const isEditing = editingMitraId === m.id;
                return (
                  <div key={m.id} className="p-4 sm:p-5 space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-sm pv-heading break-words">
                          {m.namaPerusahaan}
                        </div>
                        <div className="text-[11px] pv-text-muted break-words">
                          {m.kodeDudi} · {m.kotaKabupaten} · HRD/PIC: {m.namaPimpinanHrd}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`px-2.5 py-1 rounded-lg font-mono text-[11px] font-semibold border ${
                            occupiedCount >= (m.kuotaSiswa || 0)
                              ? 'pv-warn-box'
                              : 'pv-accent-soft border-transparent'
                          }`}
                        >
                          Terisi {occupiedCount} / {m.kuotaSiswa} kursi
                        </span>
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => startEditMitraKuota(m)}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5 pv-accent-text" />
                            <span>Atur Kuota</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {!isEditing ? (
                      <div className="flex flex-wrap gap-2">
                        {(m.kuotaJurusanList || []).length > 0 ? (
                          (m.kuotaJurusanList || []).map((kj) => (
                            <span
                              key={kj.jurusan}
                              className="px-2.5 py-1 rounded-lg pv-surface-subtle border text-[11px] pv-text"
                            >
                              {kj.jurusan}:{' '}
                              <span className="font-mono font-bold pv-heading">{kj.kuota}</span> siswa
                            </span>
                          ))
                        ) : (
                          <span className="text-[11px] pv-text-muted">
                            Bidang relevan: {m.programKeahlianRelevan || 'Umum'} (belum dirinci per jurusan)
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="p-4 rounded-xl pv-surface-subtle border space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                          <div>
                            <label className="block text-[11px] font-medium pv-text-secondary mb-1">
                              Kuota Total Perusahaan
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={200}
                              value={draftTotalKuota}
                              onChange={(e) =>
                                setDraftTotalKuota(Math.max(1, Math.min(200, Number(e.target.value) || 1)))
                              }
                              className="w-full min-h-[38px] px-3 py-1.5 text-xs font-mono rounded-xl pv-input border"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium pv-text-secondary mb-1">
                              Tambah / Perbarui Jurusan
                            </label>
                            <select
                              value={newJurusanChoice}
                              onChange={(e) => setNewJurusanChoice(e.target.value)}
                              className="w-full min-h-[38px] px-3 py-1.5 text-xs rounded-xl pv-input border"
                            >
                              {jurusanOptions.map((jur) => (
                                <option key={jur} value={jur}>
                                  {jur}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex items-end gap-2">
                            <div className="w-24">
                              <label className="block text-[11px] font-medium pv-text-secondary mb-1">
                                Kuota
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={100}
                                value={newJurusanKuota}
                                onChange={(e) =>
                                  setNewJurusanKuota(
                                    Math.max(1, Math.min(100, Number(e.target.value) || 1))
                                  )
                                }
                                className="w-full min-h-[38px] px-2.5 py-1.5 text-xs font-mono rounded-xl pv-input border"
                              />
                            </div>
                            <button
                              type="button"
                              onClick={handleAddJurusanKuota}
                              className="min-h-[38px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Tambah</span>
                            </button>
                          </div>
                        </div>

                        {draftKuotaJurusan.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {draftKuotaJurusan.map((kj) => (
                              <span
                                key={kj.jurusan}
                                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg pv-surface border text-[11px]"
                              >
                                <span className="font-medium pv-heading">
                                  {kj.jurusan}: {kj.kuota}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraftKuotaJurusan((prev) =>
                                      prev.filter((item) => item.jurusan !== kj.jurusan)
                                    )
                                  }
                                  aria-label={`Hapus kuota ${kj.jurusan}`}
                                  className="pv-text-muted hover:text-[var(--pv-danger-text)] cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => setEditingMitraId(null)}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs font-medium cursor-pointer"
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            disabled={savingMitraKuota}
                            onClick={() => void handleSaveMitraKuota(m)}
                            className="min-h-[36px] px-4 py-1.5 rounded-xl pv-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
                          >
                            {savingMitraKuota ? 'Menyimpan...' : 'Simpan Kuota Mitra'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Create / Edit Form Panel */}
      {subTab === 'direktori' && showForm && (
        <form
          onSubmit={handleSubmit}
          className="pv-surface border rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b pv-divider">
            <h3 className="font-display text-sm font-bold pv-heading">
              {editTarget
                ? `Edit Pembimbing Industri: ${editTarget.namaPembimbing}`
                : 'Tambah Pembimbing Industri / DUDI Baru'}
            </h3>
            <button
              type="button"
              onClick={closeForm}
              aria-label="Tutup formulir"
              className="p-1.5 rounded-lg pv-text-muted hover:bg-[var(--pv-surface-subtle)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Nama Pembimbing Industri <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={namaPembimbing}
                onChange={(e) => setNamaPembimbing(e.target.value)}
                placeholder="Contoh: Rina Kurniawati, S.Kom."
                className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>

            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Jabatan di Perusahaan <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={jabatan}
                onChange={(e) => setJabatan(e.target.value)}
                placeholder="Contoh: Engineering Lead / HRD PIC"
                className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>

            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Instansi / Perusahaan DUDI <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={namaPerusahaan}
                onChange={(e) => setNamaPerusahaan(e.target.value)}
                placeholder="Contoh: PT Nusantara Digital Solusi"
                className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>

            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Bidang Usaha
              </label>
              <input
                type="text"
                required
                value={bidangUsaha}
                onChange={(e) => setBidangUsaha(e.target.value)}
                placeholder="Contoh: Pengembangan Perangkat Lunak"
                className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>

            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Kota / Kabupaten
              </label>
              <input
                type="text"
                required
                value={kota}
                onChange={(e) => setKota(e.target.value)}
                placeholder="Contoh: Bandung"
                className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>

            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Nomor Kontak / WhatsApp PIC
              </label>
              <input
                type="text"
                value={noKontak}
                onChange={(e) => setNoKontak(e.target.value)}
                placeholder="Contoh: 0812-9011-2201"
                className="w-full min-h-[40px] px-3 py-2 text-xs font-mono tabular-nums rounded-xl pv-input border"
              />
            </div>

            {!editTarget && (
              <div>
                <label className="block text-xs font-medium pv-text-secondary mb-1">
                  Email Pembimbing DUDI (Opsional)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Otomatis jika dikosongkan"
                  className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
                />
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={closeForm}
              className="min-h-[38px] px-4 py-2 rounded-xl pv-btn-ghost text-xs font-medium cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[38px] px-4 py-2 rounded-xl pv-btn-accent text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : editTarget ? 'Simpan Perubahan' : 'Simpan Pembimbing DUDI'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Directory Table Card */}
      {subTab === 'direktori' && (
      <div className="pv-surface border rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b pv-divider flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
            <div className="relative flex-1 w-full sm:max-w-xs">
              <Search className="w-4 h-4 pv-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari pembimbing, perusahaan DUDI, kota, kontak..."
                className="w-full min-h-[40px] pl-9 pr-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>

            {kotaOptions.length > 0 && (
              <select
                value={kotaFilter}
                onChange={(e) => setKotaFilter(e.target.value)}
                aria-label="Filter kota DUDI"
                className="w-full sm:w-auto min-h-[40px] px-3 py-2 text-xs font-medium pv-input border rounded-xl"
              >
                <option value="semua">Semua Kota Lokasi</option>
                {kotaOptions.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadDudiTemplate}
              className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>Download Template</span>
            </button>
            <button
              type="button"
              onClick={() => setShowExcelModal(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-accent text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span>Import / Sync Excel</span>
            </button>
            <button
              type="button"
              onClick={handleExportDudiExcel}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span>Export Excel</span>
            </button>
          </div>
        </div>

        {/* Mobile Cards (< md) */}
        <div className="md:hidden pv-divide">
          {filteredDudis.length === 0 ? (
            <div className="p-6 text-center text-xs pv-text-muted">
              {dudiProfiles.length === 0
                ? 'Belum ada data pembimbing industri/DUDI di database.'
                : 'Tidak ada data pembimbing industri yang sesuai pencarian.'}
            </div>
          ) : (
            filteredDudis.map((item) => {
              const d = item.profile;
              const isConfirming = confirmDeleteId === d.id;
              return (
                <div key={d.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold pv-heading break-words">
                        {d.namaPembimbing}
                      </div>
                      <div className="text-[11px] pv-text-muted break-words">{d.jabatan}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-mono font-bold tabular-nums pv-accent-text">
                        {item.studentCount}
                      </span>{' '}
                      <span className="text-[11px] pv-text-muted">siswa</span>
                    </div>
                  </div>

                  <div className="space-y-1 pv-text-secondary">
                    <div className="break-words">
                      <span className="pv-text-muted">Perusahaan:</span>{' '}
                      <span className="font-medium pv-text">{d.namaPerusahaan}</span>
                    </div>
                    <div className="text-[11px] pv-text-muted break-words">
                      {d.bidangUsaha} · {d.kota}
                    </div>
                    <div className="flex items-center gap-1.5 font-mono tabular-nums text-[11px]">
                      <Phone className="w-3 h-3 pv-text-muted shrink-0" />
                      <span className="break-all">{item.contact}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                    {isConfirming ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost text-xs font-medium cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === d.id}
                          onClick={() => void handleDelete(d)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {deletingId === d.id ? 'Menghapus...' : 'Konfirmasi Hapus'}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditForm(item)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5 pv-accent-text" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(d.id)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-ghost text-xs font-medium text-[var(--pv-danger-text)] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Tablet/Desktop Table (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="pv-surface-subtle pv-text-muted border-b pv-divider">
              <tr>
                <th className="py-3 px-4 font-semibold">Nama Pembimbing & Jabatan</th>
                <th className="py-3 px-4 font-semibold">Instansi / Perusahaan DUDI</th>
                <th className="py-3 px-4 font-semibold">Nomor Kontak</th>
                <th className="py-3 px-4 font-semibold text-right">Siswa Bimbingan</th>
                <th className="py-3 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="pv-divide">
              {filteredDudis.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center pv-text-muted">
                    {dudiProfiles.length === 0
                      ? 'Belum ada data pembimbing industri/DUDI. Klik "Muat Data Contoh" atau "Tambah Pembimbing DUDI".'
                      : 'Tidak ada data pembimbing industri/DUDI yang sesuai filter pencarian.'}
                  </td>
                </tr>
              ) : (
                filteredDudis.map((item) => {
                  const d = item.profile;
                  const isConfirming = confirmDeleteId === d.id;
                  return (
                    <tr
                      key={d.id}
                      className="hover:bg-[var(--pv-surface-subtle)] transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-semibold pv-heading flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 pv-accent-text shrink-0" />
                          <span>{d.namaPembimbing}</span>
                        </div>
                        <div className="text-[11px] pv-text-muted">{d.jabatan}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-medium pv-text">{d.namaPerusahaan}</div>
                        <div className="text-[11px] pv-text-muted">
                          {d.bidangUsaha} · {d.kota}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-mono tabular-nums pv-text-secondary break-all">
                          {item.contact}
                        </div>
                        {item.email && item.contact !== item.email && (
                          <div className="text-[11px] pv-text-muted truncate max-w-[190px]">
                            {item.email}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="font-mono font-bold tabular-nums text-sm pv-heading inline-flex items-center justify-end gap-1">
                          <Users className="w-3.5 h-3.5 pv-text-muted" />
                          <span>{item.studentCount}</span>
                        </div>
                        <div className="text-[11px] pv-text-muted tabular-nums">
                          {item.kuotaSiswa
                            ? `${item.activeCount} aktif · kuota ${item.kuotaSiswa}`
                            : `${item.activeCount} aktif`}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {isConfirming ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[32px] px-2.5 py-1 rounded-lg pv-btn-ghost text-[11px] font-medium cursor-pointer"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === d.id}
                              onClick={() => void handleDelete(d)}
                              className="min-h-[32px] px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
                            >
                              {deletingId === d.id ? '...' : 'Hapus'}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEditForm(item)}
                              title={`Edit ${d.namaPembimbing}`}
                              aria-label={`Edit ${d.namaPembimbing}`}
                              className="p-2 rounded-lg pv-btn-ghost pv-accent-text cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(d.id)}
                              title={`Hapus ${d.namaPembimbing}`}
                              aria-label={`Hapus ${d.namaPembimbing}`}
                              className="p-2 rounded-lg pv-btn-ghost pv-text-muted hover:text-[var(--pv-danger-text)] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      <PembimbingExcelModal
        mode="dudi"
        isOpen={showExcelModal}
        onClose={() => setShowExcelModal(false)}
        onDownloadTemplate={handleDownloadDudiTemplate}
        onParseFile={(file) =>
          parseDudiExcelUpload({
            file,
            existingDudis: dudiProfiles,
            existingMitraDudi: mitraDudi,
            existingUsers: users,
          })
        }
        onConfirmSync={(preview) =>
          syncDudiInstrukturFromExcel({
            adminUid: actorUid,
            adminName: actorName,
            rows: (preview as DudiExcelImportPreview).rows,
            existingDudis: dudiProfiles,
            existingMitraDudi: mitraDudi,
            existingUsers: users,
          })
        }
        onSyncCompleted={(summary) =>
          setFeedback({
            type: 'success',
            text: `Berhasil sinkronisasi: ${summary.insertedCount} data baru ditambahkan, ${summary.updatedCount} data diperbarui, ${summary.failedCount} data gagal`,
          })
        }
      />
    </div>
  );
}
