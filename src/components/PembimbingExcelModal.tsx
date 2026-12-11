import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type {
  DudiExcelImportPreview,
  GuruExcelImportPreview,
} from '../lib/pembimbingExcel';

type SyncResultSummary = {
  insertedCount: number;
  updatedCount: number;
  failedCount: number;
};

interface PembimbingExcelModalProps {
  mode: 'guru' | 'dudi';
  isOpen: boolean;
  onClose: () => void;
  onDownloadTemplate: () => void;
  onParseFile: (file: File) => Promise<GuruExcelImportPreview | DudiExcelImportPreview>;
  onConfirmSync: (
    preview: GuruExcelImportPreview | DudiExcelImportPreview
  ) => Promise<SyncResultSummary>;
  onSyncCompleted: (summary: SyncResultSummary) => void;
}

export function PembimbingExcelModal({
  mode,
  isOpen,
  onClose,
  onDownloadTemplate,
  onParseFile,
  onConfirmSync,
  onSyncCompleted,
}: PembimbingExcelModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'valid' | 'invalid'>('all');
  const [preview, setPreview] = useState<
    GuruExcelImportPreview | DudiExcelImportPreview | null
  >(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const stats = useMemo(() => {
    if (!preview) return { total: 0, inserts: 0, updates: 0, invalids: 0, valid: 0 };
    const rows = preview.rows;
    const inserts = rows.filter((r) => r.action === 'insert').length;
    const updates = rows.filter((r) => r.action === 'update').length;
    const invalids = rows.filter((r) => r.action === 'invalid').length;
    return {
      total: rows.length,
      inserts,
      updates,
      invalids,
      valid: inserts + updates,
    };
  }, [preview]);

  const filteredRows = useMemo(() => {
    if (!preview) return [];
    if (filterTab === 'valid') {
      return preview.rows.filter((r) => r.action !== 'invalid');
    }
    if (filterTab === 'invalid') {
      return preview.rows.filter((r) => r.action === 'invalid');
    }
    return preview.rows;
  }, [preview, filterTab]);

  if (!isOpen) return null;

  const title =
    mode === 'guru'
      ? 'Import / Sync Excel Data Guru Pembimbing'
      : 'Import / Sync Excel Mitra DU/DI & Instruktur';

  const subtitle =
    mode === 'guru'
      ? 'Pengecekan kunci unik otomatis berdasarkan NIP/NUPTK atau Email Akun Guru.'
      : 'Pengecekan kunci unik otomatis berdasarkan kombinasi Instansi Perusahaan/DUDI + Nama Pembimbing Industri.';

  const resetModalState = () => {
    setPreview(null);
    setParseError(null);
    setFilterTab('all');
    if (inputRef.current) inputRef.current.value = '';
  };

  const handleClose = () => {
    if (syncing || parsing) return;
    resetModalState();
    onClose();
  };

  const processSelectedFile = async (file: File | undefined | null) => {
    if (!file) return;
    setParsing(true);
    setParseError(null);
    setFilterTab('all');
    try {
      const parsed = await onParseFile(file);
      setPreview(parsed);
    } catch {
      setPreview(null);
      setParseError(
        'Terjadi kesalahan saat memproses berkas Excel. Pastikan format .xlsx atau .xls valid.'
      );
    } finally {
      setParsing(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (parsing || syncing) return;
    const file = e.dataTransfer.files?.[0];
    void processSelectedFile(file);
  };

  const handleCommit = async () => {
    if (!preview || stats.valid === 0 || syncing) return;
    setSyncing(true);
    setParseError(null);
    try {
      const result = await onConfirmSync(preview);
      resetModalState();
      onSyncCompleted(result);
      onClose();
    } catch (err) {
      setParseError(
        err instanceof Error && err.message
          ? err.message
          : 'Gagal menyinkronkan data ke database. Periksa kembali koneksi atau izin admin.'
      );
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-950/60 backdrop-blur-[2px]"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pembimbing-excel-modal-title"
    >
      <div
        className="pv-surface-elevated border rounded-2xl w-full max-w-4xl max-h-[90dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 border-b pv-divider flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 pv-accent-text shrink-0" />
              <h3
                id="pembimbing-excel-modal-title"
                className="font-display text-base sm:text-lg font-bold pv-heading truncate"
              >
                {title}
              </h3>
            </div>
            <p className="text-xs pv-text-secondary mt-1">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={syncing || parsing}
            aria-label="Tutup dialog import Excel"
            className="p-1.5 rounded-lg pv-text-muted hover:bg-[var(--pv-surface-subtle)] cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {/* Drag-and-drop Dropzone */}
          <div
            onDragEnter={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragging(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragging(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragging(false);
            }}
            onDrop={handleDrop}
            onClick={() => !parsing && !syncing && inputRef.current?.click()}
            className={`border-2 border-dashed rounded-2xl p-6 text-center transition-colors cursor-pointer ${
              dragging
                ? 'border-[var(--pv-accent)] bg-[var(--pv-accent-soft)]'
                : 'pv-divider hover:border-[var(--pv-accent)] bg-[var(--pv-surface-subtle)]'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                void processSelectedFile(file);
              }}
            />
            <div className="w-11 h-11 rounded-xl pv-surface border mx-auto flex items-center justify-center mb-3">
              {parsing ? (
                <RefreshCw className="w-5 h-5 pv-accent-text animate-spin" />
              ) : (
                <Upload className="w-5 h-5 pv-accent-text" />
              )}
            </div>
            <div className="text-sm font-semibold pv-heading">
              {parsing
                ? 'Membaca dan memvalidasi file Excel...'
                : preview
                  ? `File dipilih: ${preview.fileName}`
                  : 'Seret & lepas file Excel (.xlsx / .xls) di sini'}
            </div>
            <p className="text-xs pv-text-muted mt-1">
              {preview
                ? 'Klik area ini untuk mengganti file lain (maksimal 5 MB).'
                : 'Atau klik untuk memilih file dari komputer Anda (hanya format .xlsx / .xls, maks. 5 MB).'}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onDownloadTemplate();
                }}
                className="min-h-[34px] px-3 py-1.5 rounded-lg pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Template (.xlsx)</span>
              </button>
              {preview && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    resetModalState();
                  }}
                  className="min-h-[34px] px-3 py-1.5 rounded-lg pv-btn-ghost text-xs font-medium cursor-pointer"
                >
                  Reset Pilihan
                </button>
              )}
            </div>
          </div>

          {/* Errors */}
          {parseError && (
            <div className="pv-danger-box border rounded-xl p-3.5 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="font-medium break-words">{parseError}</div>
            </div>
          )}

          {preview && preview.globalErrors.length > 0 && (
            <div className="pv-danger-box border rounded-xl p-3.5 text-xs space-y-1">
              {preview.globalErrors.map((err, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="font-medium">{err}</span>
                </div>
              ))}
            </div>
          )}

          {/* Validation Summary & Preview Table */}
          {preview && preview.rows.length > 0 && (
            <div className="space-y-3">
              {/* Counters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="pv-surface border rounded-xl px-3.5 py-2.5">
                  <div className="text-[11px] pv-text-muted">Total Baris</div>
                  <div className="text-lg font-bold font-mono tabular-nums pv-heading">
                    {stats.total}
                  </div>
                </div>
                <div className="border border-emerald-500/30 bg-emerald-500/10 rounded-xl px-3.5 py-2.5">
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                    Data Baru (Insert)
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                    {stats.inserts}
                  </div>
                </div>
                <div className="border border-sky-500/30 bg-sky-500/10 rounded-xl px-3.5 py-2.5">
                  <div className="text-[11px] text-sky-700 dark:text-sky-300 font-medium">
                    Perbarui (Update)
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-sky-700 dark:text-sky-300">
                    {stats.updates}
                  </div>
                </div>
                <div className="border border-rose-500/30 bg-rose-500/10 rounded-xl px-3.5 py-2.5">
                  <div className="text-[11px] text-rose-700 dark:text-rose-300 font-medium">
                    Bermasalah (Gagal)
                  </div>
                  <div className="text-lg font-bold font-mono tabular-nums text-rose-700 dark:text-rose-300">
                    {stats.invalids}
                  </div>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1 p-1 pv-surface-subtle border rounded-xl">
                  <button
                    type="button"
                    onClick={() => setFilterTab('all')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      filterTab === 'all' ? 'pv-btn-primary' : 'pv-text-secondary'
                    }`}
                  >
                    Semua ({stats.total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterTab('valid')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      filterTab === 'valid' ? 'pv-btn-primary' : 'pv-text-secondary'
                    }`}
                  >
                    Valid ({stats.valid})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterTab('invalid')}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                      filterTab === 'invalid' ? 'pv-btn-primary' : 'pv-text-secondary'
                    }`}
                  >
                    Bermasalah ({stats.invalids})
                  </button>
                </div>

                {stats.invalids > 0 && stats.valid > 0 && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                    Baris bermasalah akan dilewati; hanya {stats.valid} baris valid yang disinkronkan.
                  </p>
                )}
              </div>

              {/* Preview Table */}
              <div className="border pv-divider rounded-xl overflow-hidden">
                <div className="max-h-72 overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="pv-surface-subtle pv-text-muted border-b pv-divider sticky top-0 z-10">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Baris</th>
                        <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Status</th>
                        {mode === 'guru' ? (
                          <>
                            <th className="py-2.5 px-3 font-semibold">Nama & Bidang Keahlian</th>
                            <th className="py-2.5 px-3 font-semibold">NIP / Jabatan</th>
                            <th className="py-2.5 px-3 font-semibold">Kontak & Kuota</th>
                          </>
                        ) : (
                          <>
                            <th className="py-2.5 px-3 font-semibold">Pembimbing & Jabatan</th>
                            <th className="py-2.5 px-3 font-semibold">Perusahaan / Alamat</th>
                            <th className="py-2.5 px-3 font-semibold">Kontak & Kuota Mitra</th>
                          </>
                        )}
                        <th className="py-2.5 px-3 font-semibold">Validasi</th>
                      </tr>
                    </thead>
                    <tbody className="pv-divide">
                      {filteredRows.map((row) => {
                        const isInvalid = row.action === 'invalid';
                        const isUpdate = row.action === 'update';
                        return (
                          <tr
                            key={row.rowNumber}
                            className={
                              isInvalid
                                ? 'bg-rose-500/10'
                                : 'bg-emerald-500/[0.06]'
                            }
                          >
                            <td className="py-2.5 px-3 font-mono tabular-nums pv-text-muted align-top">
                              #{row.rowNumber}
                            </td>
                            <td className="py-2.5 px-3 align-top whitespace-nowrap">
                              {isInvalid ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-600/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                                  <AlertCircle className="w-3 h-3 shrink-0" />
                                  <span>Bermasalah</span>
                                </span>
                              ) : isUpdate ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                  <RefreshCw className="w-3 h-3 shrink-0" />
                                  <span>Perbarui</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                                  <span>Data Baru</span>
                                </span>
                              )}
                            </td>

                            {'nip' in row.data ? (
                              <>
                                <td className="py-2.5 px-3 align-top">
                                  <div className="font-semibold pv-heading">
                                    {row.data.fullName || '-'}
                                  </div>
                                  <div className="text-[11px] pv-text-muted">
                                    {row.data.bidangKeahlian || '-'}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-top">
                                  <div className="font-mono tabular-nums pv-text">
                                    {row.data.nip || '-'}
                                  </div>
                                  <div className="text-[11px] pv-text-muted">
                                    {row.data.jabatan || '-'}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-top">
                                  <div className="font-mono tabular-nums pv-text-secondary">
                                    {row.data.noKontak || row.data.email || 'Otomatis'}
                                  </div>
                                  <div className="text-[11px] pv-text-muted font-mono tabular-nums">
                                    Kuota: {row.data.kuotaMaksimal} siswa
                                  </div>
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="py-2.5 px-3 align-top">
                                  <div className="font-semibold pv-heading">
                                    {row.data.namaPembimbing || '-'}
                                  </div>
                                  <div className="text-[11px] pv-text-muted">
                                    {row.data.jabatan || '-'}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-top max-w-[220px]">
                                  <div className="font-medium pv-text break-words">
                                    {row.data.namaPerusahaan || '-'}
                                  </div>
                                  <div className="text-[11px] pv-text-muted break-words">
                                    {row.data.kota || '-'} · {row.data.alamatLengkap || '-'}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 align-top">
                                  <div className="font-mono tabular-nums pv-text-secondary">
                                    {row.data.noKontak || row.data.email || 'Otomatis'}
                                  </div>
                                  <div className="text-[11px] pv-text-muted font-mono tabular-nums">
                                    Kuota: {row.data.kuotaSiswa}
                                    {row.data.kuotaJurusanList.length > 0
                                      ? ` (${row.data.kuotaJurusanList.length} jurusan)`
                                      : ''}
                                  </div>
                                </td>
                              </>
                            )}

                            <td className="py-2.5 px-3 align-top min-w-[180px]">
                              {isInvalid ? (
                                <div className="text-[11px] font-medium text-rose-700 dark:text-rose-300 space-y-0.5">
                                  {row.issues.map((issue, i) => (
                                    <div key={i}>• {issue}</div>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                                  Siap disinkronkan
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3.5 border-t pv-divider flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] pv-text-muted">
            {preview && preview.rows.length > 0
              ? `Siap memproses ${stats.valid} data valid (${stats.inserts} baru, ${stats.updates} pembaruan).`
              : 'Unggah file template .xlsx atau .xls untuk melihat pratinjau validasi.'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              disabled={syncing || parsing}
              className="min-h-[38px] px-4 py-2 rounded-xl pv-btn-ghost text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void handleCommit()}
              disabled={!preview || stats.valid === 0 || syncing || parsing}
              className="min-h-[38px] px-4 py-2 rounded-xl pv-btn-accent text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              <span>
                {syncing
                  ? 'Menyinkronkan...'
                  : `Sinkronkan ${stats.valid > 0 ? stats.valid : ''} Data Valid`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
