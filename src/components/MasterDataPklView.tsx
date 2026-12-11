import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Crosshair,
  Database,
  Download,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Lock,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { InFrameLocationPickerModal } from './InFrameLocationPickerModal';
import {
  acquireResilientPosition,
  buildSafeGoogleMapsUrl,
  DEFAULT_RADIUS_TOLERANSI_METER,
  isValidCoordinates,
} from '../lib/presensiUtils';
import {
  downloadTemplateExcel,
  exportBackupDatabaseExcel,
  exportLaporanExcel,
  MAX_UPLOAD_BYTES,
  parseAndValidateExcelUpload,
  type ExcelImportPreview,
} from '../lib/pklExcel';
import {
  computeNilaiAkhirMaster,
  computePersentaseKehadiran,
  computeRekapPerProgram,
  computeSisaHariMagang,
  computeStatusKelulusan,
  enrichMasterSiswa,
  enrichMitraDudi,
  MASTER_STATUS_PKL_OPTIONS,
  MAX_DUDI_CAPACITY,
  MAX_SISWA_CAPACITY,
  STATUS_LAPORAN_OPTIONS,
  STATUS_SERTIFIKAT_OPTIONS,
  STATUS_SIDANG_OPTIONS,
} from '../lib/pklMaster';
import {
  adminAutoCreateSiswaAccounts,
  commitExcelImport,
  deleteMasterSiswaPkl,
  deleteMitraDudi,
  dudiUpdateMasterSiswaPkl,
  guruUpdateMasterSiswaPkl,
  logExportAudit,
  resetPeriodeSiswaPklDatabase,
  restoreEncryptedDatabaseBackup,
  savePklSettings,
  seedSampleMasterDatabase,
  todayLocalISO,
  upsertMasterSiswaPkl,
  upsertMitraDudi,
} from '../lib/pklService';
import {
  createEncryptedDatabaseBackup,
  decryptEncryptedDatabaseBackup,
  formatMasterPiiFields,
} from '../lib/security';
import type {
  MasterSiswaComputed,
  MasterSiswaPKL,
  MasterStatusPkl,
  MitraDudi,
  MitraDudiComputed,
  PklSettings,
  ProgramKeahlianItem,
  SiswaProfile,
  StatusLaporanPkl,
  StatusSertifikatPkl,
  StatusSidangPkl,
  UserRole,
} from '../types/pkl';

type MasterSubTab = 'siswa' | 'dudi' | 'rekap' | 'excel' | 'settings';

interface MasterDataPklViewProps {
  actorUid: string;
  actorName: string;
  actorEmail: string;
  effectiveRole: UserRole;
  actualRole: UserRole;
  masterSiswa: MasterSiswaPKL[];
  mitraDudi: MitraDudi[];
  settings: PklSettings;
  siswaProfiles?: SiswaProfile[];
}

type SiswaFormState = Omit<
  MasterSiswaPKL,
  'id' | 'adminUid' | 'createdAt' | 'updatedAt'
>;

type DudiFormState = Omit<
  MitraDudi,
  'id' | 'adminUid' | 'createdAt' | 'updatedAt'
>;

function createEmptySiswaForm(
  nextUrut: number,
  programs: ProgramKeahlianItem[]
): SiswaFormState {
  const firstProg = programs[0];
  const today = todayLocalISO();
  const sixMonthsLater = todayLocalISO(new Date(Date.now() + 180 * 86400000));
  return {
    noUrut: Math.max(1, nextUrut),
    nisNisn: '',
    namaSiswa: '',
    kelas: '',
    programKeahlian: firstProg?.nama || '',
    konsentrasi: firstProg?.subJurusan[0] || '',
    noHpSiswa: '',
    kontakOrtu: '',
    namaPerusahaan: '',
    alamatDudi: '',
    kontakHrdDudi: '',
    guruPembimbing: '',
    instrukturLapangan: '',
    tanggalMulai: today,
    tanggalSelesai: sixMonthsLater,
    statusPkl: 'Persiapan',
    hadir: 0,
    sakit: 0,
    izin: 0,
    alpa: 0,
    tglMonitoringTerakhir: today,
    catatanMasalah: '',
    statusLaporan: 'Belum Mengumpulkan',
    statusSidang: 'Belum Sidang',
    nilaiDudi: 0,
    nilaiSekolah: 0,
    statusSertifikat: 'Belum Terbit',
    siswaUid: '',
    guruUid: '',
    dudiUid: '',
  };
}

function createEmptyDudiForm(
  nextUrut: number,
  programs: ProgramKeahlianItem[]
): DudiFormState {
  return {
    noUrut: Math.max(1, nextUrut),
    kodeDudi: `DU-${String(nextUrut).padStart(3, '0')}`,
    namaPerusahaan: '',
    programKeahlianRelevan: programs[0]?.nama || '',
    alamatLengkap: '',
    kotaKabupaten: '',
    namaPimpinanHrd: '',
    noTelpPic: '',
    kuotaSiswa: 10,
    latitude: null,
    longitude: null,
    radiusToleransiMeter: DEFAULT_RADIUS_TOLERANSI_METER,
    dudiUid: '',
  };
}

function formatStatusTone(status: MasterStatusPkl): string {
  switch (status) {
    case 'Sedang Berjalan':
      return 'pv-accent-text font-semibold';
    case 'Selesai':
      return 'text-[var(--pv-info-text)] font-semibold';
    case 'Persiapan':
      return 'pv-text-secondary font-semibold';
    case 'Mengundurkan Diri / Pindah':
      return 'text-[var(--pv-danger-text)] font-semibold';
  }
}

export function MasterDataPklView({
  actorUid,
  actorName,
  actorEmail,
  effectiveRole,
  actualRole,
  masterSiswa,
  mitraDudi,
  settings,
  siswaProfiles = [],
}: MasterDataPklViewProps) {
  const isAdmin = effectiveRole === 'admin';
  const isGuru = effectiveRole === 'guru';
  const isDudi = effectiveRole === 'dudi';
  const isSiswa = effectiveRole === 'siswa';

  const [subTab, setSubTab] = useState<MasterSubTab>('siswa');
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [autoCreatingAccounts, setAutoCreatingAccounts] = useState(false);

  useEffect(() => {
    if (!isAdmin && (subTab === 'excel' || subTab === 'settings')) {
      setSubTab('siswa');
    } else if ((isGuru || isSiswa) && subTab === 'dudi') {
      setSubTab('siswa');
    } else if (isSiswa && subTab !== 'siswa') {
      setSubTab('siswa');
    }
  }, [isAdmin, isGuru, isSiswa, subTab]);

  // Derived enriched collections (recalculated instantly when settings change)
  const computedSiswa = useMemo<MasterSiswaComputed[]>(
    () => enrichMasterSiswa(masterSiswa, settings),
    [masterSiswa, settings]
  );
  const computedDudi = useMemo<MitraDudiComputed[]>(
    () => enrichMitraDudi(mitraDudi, masterSiswa),
    [mitraDudi, masterSiswa]
  );
  const rekapRows = useMemo(
    () => computeRekapPerProgram(computedSiswa, settings.programKeahlianList),
    [computedSiswa, settings.programKeahlianList]
  );

  // Summary metrics
  const totalSiswa = computedSiswa.length;
  const sedangBerjalan = computedSiswa.filter(
    (s) => s.statusPkl === 'Sedang Berjalan'
  ).length;
  const selesaiCount = computedSiswa.filter(
    (s) => s.statusPkl === 'Selesai'
  ).length;
  const sisaKapasitas = Math.max(0, settings.kapasitasSiswa - totalSiswa);

  // Student filters
  const [searchSiswa, setSearchSiswa] = useState('');
  const [filterProgram, setFilterProgram] = useState('ALL');
  const [filterKonsentrasi, setFilterKonsentrasi] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterPerusahaan, setFilterPerusahaan] = useState('ALL');

  const availableFilterKonsentrasi = useMemo(() => {
    if (filterProgram === 'ALL') {
      const set = new Set<string>();
      settings.programKeahlianList.forEach((p) =>
        p.subJurusan.forEach((sub) => set.add(sub))
      );
      computedSiswa.forEach((s) => {
        if (s.konsentrasi) set.add(s.konsentrasi);
      });
      return Array.from(set);
    }
    const prog = settings.programKeahlianList.find(
      (p) => p.nama === filterProgram || p.kode === filterProgram
    );
    const set = new Set<string>(prog ? prog.subJurusan : []);
    computedSiswa
      .filter((s) => s.programKeahlian === filterProgram && s.konsentrasi)
      .forEach((s) => set.add(s.konsentrasi));
    return Array.from(set);
  }, [filterProgram, settings.programKeahlianList, computedSiswa]);

  const perusahaanFilterOptions = useMemo(() => {
    const set = new Set<string>();
    mitraDudi.forEach((d) => {
      if (d.namaPerusahaan) set.add(d.namaPerusahaan);
    });
    masterSiswa.forEach((s) => {
      if (s.namaPerusahaan) set.add(s.namaPerusahaan);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [mitraDudi, masterSiswa]);

  const filteredSiswa = useMemo(() => {
    const q = searchSiswa.trim().toLowerCase();
    return computedSiswa.filter((s) => {
      if (filterProgram !== 'ALL' && s.programKeahlian !== filterProgram) {
        return false;
      }
      if (filterKonsentrasi !== 'ALL' && s.konsentrasi !== filterKonsentrasi) {
        return false;
      }
      if (filterStatus !== 'ALL' && s.statusPkl !== filterStatus) {
        return false;
      }
      if (
        filterPerusahaan !== 'ALL' &&
        s.namaPerusahaan !== filterPerusahaan
      ) {
        return false;
      }
      if (!q) return true;
      const pii = formatMasterPiiFields(
        s,
        effectiveRole,
        actualRole === 'admin' && isSiswa ? s.siswaUid || actorUid : actorUid,
        isGuru
      );
      return (
        s.namaSiswa.toLowerCase().includes(q) ||
        pii.nisNisn.toLowerCase().includes(q) ||
        s.kelas.toLowerCase().includes(q) ||
        s.namaPerusahaan.toLowerCase().includes(q) ||
        s.guruPembimbing.toLowerCase().includes(q)
      );
    });
  }, [
    computedSiswa,
    searchSiswa,
    filterProgram,
    filterKonsentrasi,
    filterStatus,
    filterPerusahaan,
    effectiveRole,
    actualRole,
    isSiswa,
    isGuru,
    actorUid,
  ]);

  // Student CRUD state
  const [siswaModalOpen, setSiswaModalOpen] = useState(false);
  const [editingSiswaId, setEditingSiswaId] = useState<string | null>(null);
  const [siswaForm, setSiswaForm] = useState<SiswaFormState>(() =>
    createEmptySiswaForm(1, settings.programKeahlianList)
  );
  const [savingSiswa, setSavingSiswa] = useState(false);
  const [confirmDeleteSiswaId, setConfirmDeleteSiswaId] = useState<string | null>(
    null
  );

  // DUDI filters & CRUD state
  const [searchDudi, setSearchDudi] = useState('');
  const [filterDudiProgram, setFilterDudiProgram] = useState('ALL');
  const [dudiModalOpen, setDudiModalOpen] = useState(false);
  const [editingDudiId, setEditingDudiId] = useState<string | null>(null);
  const [dudiForm, setDudiForm] = useState<DudiFormState>(() =>
    createEmptyDudiForm(1, settings.programKeahlianList)
  );
  const [savingDudi, setSavingDudi] = useState(false);
  const [capturingGps, setCapturingGps] = useState(false);
  const [dudiGpsStatus, setDudiGpsStatus] = useState<string>('');
  const [dudiMapPickerOpen, setDudiMapPickerOpen] = useState(false);
  const [confirmDeleteDudiId, setConfirmDeleteDudiId] = useState<string | null>(
    null
  );

  const filteredDudi = useMemo(() => {
    const q = searchDudi.trim().toLowerCase();
    return computedDudi.filter((d) => {
      if (
        filterDudiProgram !== 'ALL' &&
        !d.programKeahlianRelevan
          .toLowerCase()
          .includes(filterDudiProgram.toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      return (
        d.kodeDudi.toLowerCase().includes(q) ||
        d.namaPerusahaan.toLowerCase().includes(q) ||
        d.kotaKabupaten.toLowerCase().includes(q) ||
        d.namaPimpinanHrd.toLowerCase().includes(q)
      );
    });
  }, [computedDudi, searchDudi, filterDudiProgram]);

  // Excel sync state
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const [confirmReplaceBackupSafeguard, setConfirmReplaceBackupSafeguard] =
    useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<ExcelImportPreview | null>(
    null
  );
  const [parsingExcel, setParsingExcel] = useState(false);
  const [committingExcel, setCommittingExcel] = useState(false);

  // Encrypted backup & recovery state (Admin only)
  const [backupPassword, setBackupPassword] = useState('');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [restoreReplaceAll, setRestoreReplaceAll] = useState(false);
  const [confirmRestoreReplace, setConfirmRestoreReplace] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);

  // End-of-period maintenance & 2-stage reset modal state (Admin only)
  const [resetModalStage, setResetModalStage] = useState<null | 1 | 2>(null);
  const [resettingDatabase, setResettingDatabase] = useState(false);

  // Settings & Master Jurusan draft state
  const [draftBobotDudi, setDraftBobotDudi] = useState(settings.bobotDudi);
  const [draftKkm, setDraftKkm] = useState(settings.nilaiKkm);
  const [draftPrograms, setDraftPrograms] = useState<ProgramKeahlianItem[]>(
    settings.programKeahlianList
  );
  const [savingSettings, setSavingSettings] = useState(false);
  const [newProgKode, setNewProgKode] = useState('');
  const [newProgNama, setNewProgNama] = useState('');
  const [newProgSubs, setNewProgSubs] = useState('');
  const [subInputs, setSubInputs] = useState<Record<number, string>>({});

  useEffect(() => {
    setDraftBobotDudi(settings.bobotDudi);
    setDraftKkm(settings.nilaiKkm);
    setDraftPrograms(settings.programKeahlianList);
  }, [settings]);

  // Re-run Excel preview validation whenever import mode changes with an active file
  useEffect(() => {
    if (!selectedFile) return;
    let cancelled = false;
    setParsingExcel(true);
    void parseAndValidateExcelUpload({
      file: selectedFile,
      adminUid: actorUid,
      existingSiswa: masterSiswa,
      existingDudi: mitraDudi,
      mode: importMode,
      settings,
    })
      .then((res) => {
        if (!cancelled) setImportPreview(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setBanner({
            type: 'error',
            text:
              err instanceof Error
                ? err.message
                : 'Gagal membaca berkas Excel.',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setParsingExcel(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedFile, importMode, actorUid, masterSiswa, mitraDudi, settings]);

  const activeFormProgramSubs = useMemo(() => {
    const match = settings.programKeahlianList.find(
      (p) =>
        p.nama === siswaForm.programKeahlian ||
        p.kode === siswaForm.programKeahlian
    );
    const list = match ? [...match.subJurusan] : [];
    if (siswaForm.konsentrasi && !list.includes(siswaForm.konsentrasi)) {
      list.unshift(siswaForm.konsentrasi);
    }
    return list;
  }, [settings.programKeahlianList, siswaForm.programKeahlian, siswaForm.konsentrasi]);

  const formLiveSisaHari = computeSisaHariMagang(siswaForm.tanggalSelesai);
  const formLiveKehadiran = computePersentaseKehadiran(
    siswaForm.hadir,
    siswaForm.sakit,
    siswaForm.izin,
    siswaForm.alpa
  );
  const formLiveNilaiAkhir = computeNilaiAkhirMaster(
    siswaForm.nilaiDudi,
    siswaForm.nilaiSekolah,
    settings
  );
  const formLiveKelulusan = computeStatusKelulusan(
    formLiveNilaiAkhir,
    settings.nilaiKkm
  );

  const handleSeedMaster = async () => {
    if (seeding) return;
    setSeeding(true);
    setBanner(null);
    try {
      const res = await seedSampleMasterDatabase(
        actorUid,
        actorName,
        mitraDudi,
        masterSiswa
      );
      setBanner({
        type: 'success',
        text: `Berhasil memuat ${res.addedSiswa} contoh siswa PKL (10 Program Keahlian) dan ${res.addedDudi} mitra DU/DI.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menginisialisasi data contoh PKL.',
      });
    } finally {
      setSeeding(false);
    }
  };

  const unlinkedSiswaCount = useMemo(
    () => masterSiswa.filter((s) => !s.siswaUid).length,
    [masterSiswa]
  );

  const handleAutoCreateSiswaAccounts = async () => {
    if (!isAdmin || autoCreatingAccounts) return;
    setAutoCreatingAccounts(true);
    setBanner(null);
    try {
      const { createdCount } = await adminAutoCreateSiswaAccounts({
        adminUid: actorUid,
        adminName: actorName,
        masterSiswa,
        existingSiswaProfiles: siswaProfiles,
      });
      setBanner({
        type: 'success',
        text:
          createdCount > 0
            ? `Berhasil membuat & menautkan otomatis ${createdCount} akun Siswa PKL dari Master Data.`
            : 'Seluruh siswa pada Master Data sudah memiliki akun tertaut.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal membuat akun siswa secara otomatis.',
      });
    } finally {
      setAutoCreatingAccounts(false);
    }
  };

  const openCreateSiswa = () => {
    setEditingSiswaId(null);
    setSiswaForm(
      createEmptySiswaForm(masterSiswa.length + 1, settings.programKeahlianList)
    );
    setSiswaModalOpen(true);
  };

  const openEditSiswa = (row: MasterSiswaPKL) => {
    setEditingSiswaId(row.id);
    const pii = formatMasterPiiFields(row, effectiveRole, actorUid, isGuru);
    setSiswaForm({
      noUrut: row.noUrut,
      nisNisn: isDudi ? pii.nisNisn : row.nisNisn,
      namaSiswa: row.namaSiswa,
      kelas: row.kelas,
      programKeahlian: row.programKeahlian,
      konsentrasi: row.konsentrasi,
      noHpSiswa: isDudi ? pii.noHpSiswa : row.noHpSiswa,
      kontakOrtu: isDudi ? pii.kontakOrtu : row.kontakOrtu,
      namaPerusahaan: row.namaPerusahaan,
      alamatDudi: row.alamatDudi,
      kontakHrdDudi: row.kontakHrdDudi,
      guruPembimbing: row.guruPembimbing,
      instrukturLapangan: row.instrukturLapangan,
      tanggalMulai: row.tanggalMulai,
      tanggalSelesai: row.tanggalSelesai,
      statusPkl: row.statusPkl,
      hadir: row.hadir,
      sakit: row.sakit,
      izin: row.izin,
      alpa: row.alpa,
      tglMonitoringTerakhir: row.tglMonitoringTerakhir,
      catatanMasalah: row.catatanMasalah,
      statusLaporan: row.statusLaporan,
      statusSidang: row.statusSidang,
      nilaiDudi: row.nilaiDudi,
      nilaiSekolah: row.nilaiSekolah,
      statusSertifikat: row.statusSertifikat,
      siswaUid: row.siswaUid || '',
      guruUid: row.guruUid || '',
      dudiUid: row.dudiUid || '',
    });
    setSiswaModalOpen(true);
  };

  const handleSelectProgramInForm = (programNama: string) => {
    const found = settings.programKeahlianList.find((p) => p.nama === programNama);
    setSiswaForm((prev) => ({
      ...prev,
      programKeahlian: programNama,
      konsentrasi: found?.subJurusan[0] || '',
    }));
  };

  const handleSelectPerusahaanInForm = (companyName: string) => {
    const matchedDudi = mitraDudi.find(
      (d) => d.namaPerusahaan.toLowerCase() === companyName.toLowerCase()
    );
    if (!matchedDudi) {
      setSiswaForm((prev) => ({ ...prev, namaPerusahaan: companyName }));
      return;
    }
    setSiswaForm((prev) => ({
      ...prev,
      namaPerusahaan: matchedDudi.namaPerusahaan,
      alamatDudi: `${matchedDudi.alamatLengkap}${matchedDudi.kotaKabupaten ? `, ${matchedDudi.kotaKabupaten}` : ''}`,
      kontakHrdDudi: `${matchedDudi.namaPimpinanHrd}${matchedDudi.noTelpPic ? ` · ${matchedDudi.noTelpPic}` : ''}`,
      instrukturLapangan:
        prev.instrukturLapangan || matchedDudi.namaPimpinanHrd,
      dudiUid: matchedDudi.dudiUid || prev.dudiUid || '',
    }));
  };

  const handleSaveSiswa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSiswa || isSiswa) return;

    if (isGuru) {
      if (!editingSiswaId) return;
      setSavingSiswa(true);
      setBanner(null);
      try {
        await guruUpdateMasterSiswaPkl({
          recordId: editingSiswaId,
          guruUid: actorUid,
          guruName: actorName,
          siswaName: siswaForm.namaSiswa,
          payload: {
            hadir: siswaForm.hadir,
            sakit: siswaForm.sakit,
            izin: siswaForm.izin,
            alpa: siswaForm.alpa,
            tglMonitoringTerakhir: siswaForm.tglMonitoringTerakhir,
            catatanMasalah: siswaForm.catatanMasalah,
            statusLaporan: siswaForm.statusLaporan,
            statusSidang: siswaForm.statusSidang,
            nilaiSekolah: siswaForm.nilaiSekolah,
          },
        });
        setSiswaModalOpen(false);
        setBanner({
          type: 'success',
          text: `Monitoring, laporan, dan Nilai Sekolah untuk ${siswaForm.namaSiswa} berhasil diperbarui.`,
        });
      } catch (err) {
        setBanner({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Gagal menyimpan pembaruan Guru Pembimbing.',
        });
      } finally {
        setSavingSiswa(false);
      }
      return;
    }

    if (isDudi) {
      if (!editingSiswaId) return;
      setSavingSiswa(true);
      setBanner(null);
      try {
        await dudiUpdateMasterSiswaPkl({
          recordId: editingSiswaId,
          dudiUid: actorUid,
          dudiName: actorName,
          siswaName: siswaForm.namaSiswa,
          payload: {
            hadir: siswaForm.hadir,
            sakit: siswaForm.sakit,
            izin: siswaForm.izin,
            alpa: siswaForm.alpa,
            tglMonitoringTerakhir: siswaForm.tglMonitoringTerakhir,
            catatanMasalah: siswaForm.catatanMasalah,
            nilaiDudi: siswaForm.nilaiDudi,
          },
        });
        setSiswaModalOpen(false);
        setBanner({
          type: 'success',
          text: `Validasi kehadiran & Nilai DU/DI untuk ${siswaForm.namaSiswa} berhasil diperbarui.`,
        });
      } catch (err) {
        setBanner({
          type: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Gagal menyimpan pembaruan Pembimbing DU/DI.',
        });
      } finally {
        setSavingSiswa(false);
      }
      return;
    }

    if (!isAdmin) return;
    if (!siswaForm.nisNisn.trim() || !siswaForm.namaSiswa.trim()) {
      setBanner({
        type: 'error',
        text: 'NIS/NISN dan Nama Lengkap Siswa wajib diisi.',
      });
      return;
    }
    // Duplicate NIS check
    const nisLower = siswaForm.nisNisn.trim().toLowerCase();
    const dup = masterSiswa.find(
      (s) =>
        s.nisNisn.trim().toLowerCase() === nisLower && s.id !== editingSiswaId
    );
    if (dup) {
      setBanner({
        type: 'error',
        text: `NIS/NISN "${siswaForm.nisNisn}" sudah terdaftar atas nama ${dup.namaSiswa}.`,
      });
      return;
    }

    setSavingSiswa(true);
    setBanner(null);
    try {
      await upsertMasterSiswaPkl({
        existingId: editingSiswaId || undefined,
        adminUid: actorUid,
        adminName: actorName,
        currentTotalCount: masterSiswa.length,
        data: siswaForm,
      });
      setSiswaModalOpen(false);
      setBanner({
        type: 'success',
        text: editingSiswaId
          ? `Data siswa ${siswaForm.namaSiswa} berhasil diperbarui.`
          : `Data siswa ${siswaForm.namaSiswa} berhasil ditambahkan ke Database PKL.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan data siswa PKL.',
      });
    } finally {
      setSavingSiswa(false);
    }
  };

  const handleDeleteSiswa = async (row: MasterSiswaPKL) => {
    if (!isAdmin) return;
    try {
      await deleteMasterSiswaPkl(row.id, actorUid, actorName, row.namaSiswa);
      setConfirmDeleteSiswaId(null);
      setBanner({
        type: 'success',
        text: `Data ${row.namaSiswa} (${row.nisNisn}) telah dihapus.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Gagal menghapus data siswa.',
      });
    }
  };

  const openCreateDudi = () => {
    setEditingDudiId(null);
    setDudiGpsStatus('');
    setDudiForm(
      createEmptyDudiForm(mitraDudi.length + 1, settings.programKeahlianList)
    );
    setDudiModalOpen(true);
  };

  const openEditDudi = (row: MitraDudi) => {
    setEditingDudiId(row.id);
    setDudiGpsStatus('');
    setDudiForm({
      noUrut: row.noUrut,
      kodeDudi: row.kodeDudi,
      namaPerusahaan: row.namaPerusahaan,
      programKeahlianRelevan: row.programKeahlianRelevan,
      alamatLengkap: row.alamatLengkap,
      kotaKabupaten: row.kotaKabupaten,
      namaPimpinanHrd: row.namaPimpinanHrd,
      noTelpPic: row.noTelpPic,
      kuotaSiswa: row.kuotaSiswa,
      latitude: typeof row.latitude === 'number' ? row.latitude : null,
      longitude: typeof row.longitude === 'number' ? row.longitude : null,
      radiusToleransiMeter:
        typeof row.radiusToleransiMeter === 'number'
          ? row.radiusToleransiMeter
          : DEFAULT_RADIUS_TOLERANSI_METER,
      dudiUid: row.dudiUid || '',
    });
    setDudiModalOpen(true);
  };

  const handleCaptureCurrentDudiGps = async () => {
    setCapturingGps(true);
    setDudiGpsStatus('Mengambil titik koordinat GPS & lokasi perangkat...');
    const result = await acquireResilientPosition({
      onPhaseChange: (phaseText) => setDudiGpsStatus(phaseText),
      onUpgradeFix: (betterFix) => {
        setDudiForm((p) => ({
          ...p,
          latitude: betterFix.lat,
          longitude: betterFix.lng,
          radiusToleransiMeter:
            p.radiusToleransiMeter || DEFAULT_RADIUS_TOLERANSI_METER,
        }));
        setDudiGpsStatus(
          `Titik lokasi diperbarui dengan GPS presisi (akurasi ±${betterFix.accuracy} m).`
        );
      },
    });
    if (result.ok === true) {
      setDudiForm((p) => ({
        ...p,
        latitude: result.fix.lat,
        longitude: result.fix.lng,
        radiusToleransiMeter:
          p.radiusToleransiMeter || DEFAULT_RADIUS_TOLERANSI_METER,
      }));
      setDudiGpsStatus(
        `Titik lokasi berhasil diambil (${result.fix.mode === 'gps' ? 'GPS Presisi' : 'Lokasi Jaringan'}, akurasi ±${result.fix.accuracy} m).`
      );
    } else {
      setDudiGpsStatus(`${result.diagnostics.title}: ${result.diagnostics.hint}`);
    }
    setCapturingGps(false);
  };

  const handleSaveDudi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingDudi) return;
    if (!dudiForm.kodeDudi.trim() || !dudiForm.namaPerusahaan.trim()) {
      setBanner({
        type: 'error',
        text: 'Kode DU/DI dan Nama Perusahaan wajib diisi.',
      });
      return;
    }
    const codeLower = dudiForm.kodeDudi.trim().toLowerCase();
    const dup = mitraDudi.find(
      (d) =>
        d.kodeDudi.trim().toLowerCase() === codeLower && d.id !== editingDudiId
    );
    if (dup) {
      setBanner({
        type: 'error',
        text: `Kode DU/DI "${dudiForm.kodeDudi}" sudah digunakan oleh ${dup.namaPerusahaan}.`,
      });
      return;
    }

    setSavingDudi(true);
    setBanner(null);
    try {
      await upsertMitraDudi({
        existingId: editingDudiId || undefined,
        adminUid: actorUid,
        adminName: actorName,
        currentTotalCount: mitraDudi.length,
        data: dudiForm,
      });
      setDudiModalOpen(false);
      setBanner({
        type: 'success',
        text: editingDudiId
          ? `Data mitra ${dudiForm.namaPerusahaan} berhasil diperbarui.`
          : `Mitra ${dudiForm.namaPerusahaan} berhasil ditambahkan.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan data mitra DU/DI.',
      });
    } finally {
      setSavingDudi(false);
    }
  };

  const handleDeleteDudi = async (row: MitraDudi) => {
    try {
      await deleteMitraDudi(row.id, actorUid, actorName, row.namaPerusahaan);
      setConfirmDeleteDudiId(null);
      setBanner({
        type: 'success',
        text: `Mitra ${row.namaPerusahaan} (${row.kodeDudi}) telah dihapus.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'Gagal menghapus mitra DU/DI.',
      });
    }
  };

  const handleExcelFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    setBanner(null);
    setConfirmReplaceBackupSafeguard(false);
    if (file) {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      if (ext !== 'xlsx' && ext !== 'csv') {
        setSelectedFile(null);
        setImportPreview(null);
        setBanner({
          type: 'error',
          text: 'Format file ditolak. Hanya file Excel .xlsx atau .csv yang diperbolehkan.',
        });
        return;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        setSelectedFile(null);
        setImportPreview(null);
        setBanner({
          type: 'error',
          text: 'Ukuran file melebihi batas maksimal 5 MB.',
        });
        return;
      }
    }
    setSelectedFile(file);
    if (!file) setImportPreview(null);
  };

  const handleCommitExcel = async () => {
    if (!isAdmin || !importPreview || committingExcel) return;
    if (importMode === 'replace' && !confirmReplaceBackupSafeguard) {
      setBanner({
        type: 'error',
        text: 'Centang konfirmasi cadangan database sebelum menjalankan mode Timpa / Sinkronkan Database.',
      });
      return;
    }
    setCommittingExcel(true);
    setBanner(null);
    try {
      const res = await commitExcelImport({
        adminUid: actorUid,
        adminName: actorName,
        mode: importMode,
        preview: importPreview,
        existingSiswa: masterSiswa,
        existingDudi: mitraDudi,
      });
      setBanner({
        type: 'success',
        text: `Sinkronisasi Excel selesai: +${res.insertedSiswa} siswa baru, ${res.updatedSiswa} siswa diperbarui, +${res.insertedDudi} DU/DI baru, ${res.updatedDudi} DU/DI diperbarui.`,
      });
      setSelectedFile(null);
      setImportPreview(null);
      setConfirmReplaceBackupSafeguard(false);
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan hasil impor Excel.',
      });
    } finally {
      setCommittingExcel(false);
    }
  };

  const handleDownloadEncryptedBackup = async () => {
    if (!isAdmin || creatingBackup) return;
    if (backupPassword.length < 6) {
      setBanner({
        type: 'error',
        text: 'Kata sandi cadangan minimal terdiri dari 6 karakter.',
      });
      return;
    }
    setCreatingBackup(true);
    setBanner(null);
    try {
      const { jsonString } = await createEncryptedDatabaseBackup({
        password: backupPassword,
        exportedBy: actorName,
        masterSiswa,
        mitraDudi,
        settings,
      });
      const blob = new Blob([jsonString], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `PantauVokasi_Backup_${todayLocalISO()}.pvbackup.json`;
      link.click();
      URL.revokeObjectURL(url);

      await logExportAudit({
        actorUid,
        actorName,
        actorRole: 'admin',
        action: 'BACKUP_DATABASE_ENCRYPTED',
        summary: `Membuat cadangan terenkripsi AES-256-GCM (${masterSiswa.length} siswa, ${mitraDudi.length} DU/DI).`,
      });

      setBackupPassword('');
      setBanner({
        type: 'success',
        text: `Berkas cadangan terenkripsi (${masterSiswa.length} siswa & ${mitraDudi.length} DU/DI) berhasil dibuat dan diunduh. Simpan kata sandinya dengan aman.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal membuat berkas cadangan terenkripsi.',
      });
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleRestoreEncryptedBackup = async () => {
    if (!isAdmin || restoringBackup || !restoreFile) return;
    if (!restorePassword) {
      setBanner({
        type: 'error',
        text: 'Masukkan kata sandi pembuka berkas cadangan.',
      });
      return;
    }
    if (restoreReplaceAll && !confirmRestoreReplace) {
      setBanner({
        type: 'error',
        text: 'Centang konfirmasi penggantian seluruh data sebelum memulihkan cadangan dalam mode Timpa Total.',
      });
      return;
    }
    if (restoreFile.size > MAX_UPLOAD_BYTES) {
      setBanner({
        type: 'error',
        text: 'Ukuran berkas cadangan melebihi batas maksimal 5 MB.',
      });
      return;
    }

    setRestoringBackup(true);
    setBanner(null);
    try {
      const rawText = await restoreFile.text();
      const decrypted = await decryptEncryptedDatabaseBackup(
        rawText,
        restorePassword
      );
      const res = await restoreEncryptedDatabaseBackup({
        adminUid: actorUid,
        adminName: actorName,
        backup: decrypted,
        existingSiswa: masterSiswa,
        existingDudi: mitraDudi,
        replaceExisting: restoreReplaceAll,
      });
      setRestoreFile(null);
      setRestorePassword('');
      setConfirmRestoreReplace(false);
      setBanner({
        type: 'success',
        text: `Pemulihan cadangan terenkripsi berhasil: ${res.restoredSiswa} siswa PKL, ${res.restoredDudi} mitra DU/DI, serta pengaturan bobot & KKM telah dipulihkan.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal mendekripsi atau memulihkan cadangan database.',
      });
    } finally {
      setRestoringBackup(false);
    }
  };

  const handleExportMasterExcel = (
    rowsToExport: MasterSiswaComputed[],
    label?: string
  ) => {
    exportLaporanExcel({
      siswaRows: rowsToExport,
      dudiRows: computedDudi,
      settings,
      filterLabel: label,
      maskPii: isDudi,
    });
    void logExportAudit({
      actorUid,
      actorName,
      actorRole: effectiveRole,
      action: 'EXPORT_EXCEL_MASTER_PKL',
      summary: `Mengekspor Excel (${rowsToExport.length} siswa${isDudi ? ', data pribadi disensor' : ''}).`,
    });
  };

  const handleBackupFullExcel = (advanceToStage2 = false) => {
    if (!isAdmin || actualRole !== 'admin') return;
    try {
      const filename = exportBackupDatabaseExcel({
        siswaRows: computedSiswa,
        dudiRows: computedDudi,
        settings,
      });
      void logExportAudit({
        actorUid,
        actorName,
        actorRole: 'admin',
        action: 'BACKUP_DATABASE_EXCEL',
        summary: `Mengunduh cadangan penuh Excel (${filename}): ${computedSiswa.length} siswa PKL, ${computedDudi.length} Mitra DU/DI, & Parameter KKM.`,
      });
      setBanner({
        type: 'success',
        text: `File cadangan database (${filename}) berhasil diunduh (${computedSiswa.length} siswa PKL, ${computedDudi.length} Mitra DU/DI, & Parameter KKM).`,
      });
      if (advanceToStage2) {
        setResetModalStage(2);
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal membuat file cadangan Excel database PKL.',
      });
    }
  };

  const handleExecutePeriodReset = async () => {
    if (!isAdmin || actualRole !== 'admin' || resettingDatabase) return;
    setResettingDatabase(true);
    setBanner(null);
    try {
      await resetPeriodeSiswaPklDatabase({
        adminUid: actorUid,
        adminName: actorName,
        adminEmail: actorEmail,
        existingSiswa: masterSiswa,
      });
      setResetModalStage(null);
      setSearchSiswa('');
      setFilterProgram('ALL');
      setFilterKonsentrasi('ALL');
      setFilterStatus('ALL');
      setFilterPerusahaan('ALL');
      setBanner({
        type: 'success',
        text: 'Data siswa PKL berhasil di-reset ke default. Data Mitra DU/DI dan Program Keahlian tetap tersimpan.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal mereset database siswa PKL. Silakan coba kembali.',
      });
    } finally {
      setResettingDatabase(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSettings) return;
    setSavingSettings(true);
    setBanner(null);
    try {
      await savePklSettings(actorUid, actorName, {
        bobotDudi: draftBobotDudi,
        bobotSekolah: 100 - draftBobotDudi,
        nilaiKkm: draftKkm,
        kapasitasSiswa: MAX_SISWA_CAPACITY,
        kapasitasDudi: MAX_DUDI_CAPACITY,
        programKeahlianList: draftPrograms,
        tahunAjaran: settings.tahunAjaran,
        gelombangList: settings.gelombangList,
        aspekNilai: settings.aspekNilai,
        kopSurat: settings.kopSurat,
      });
      setBanner({
        type: 'success',
        text: `Parameter penilaian (DU/DI ${draftBobotDudi}% · Sekolah ${100 - draftBobotDudi}% · KKM ${draftKkm}) & ${draftPrograms.length} Program Keahlian berhasil disimpan. Nilai akhir seluruh siswa otomatis diperbarui.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal menyimpan parameter pengaturan.',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddCustomProgram = () => {
    const kode = newProgKode.trim();
    const nama = newProgNama.trim();
    if (!kode || !nama) {
      setBanner({
        type: 'error',
        text: 'Kode dan Nama Program Keahlian baru wajib diisi.',
      });
      return;
    }
    if (draftPrograms.length >= 40) {
      setBanner({
        type: 'error',
        text: 'Maksimal 40 Program Keahlian dapat didaftarkan.',
      });
      return;
    }
    const subs = newProgSubs
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setDraftPrograms((prev) => [
      ...prev,
      {
        kode,
        nama,
        subJurusan: subs.length > 0 ? subs : [nama],
      },
    ]);
    setNewProgKode('');
    setNewProgNama('');
    setNewProgSubs('');
  };

  const handleAddSubJurusan = (progIndex: number) => {
    const val = (subInputs[progIndex] || '').trim();
    if (!val) return;
    setDraftPrograms((prev) =>
      prev.map((p, i) =>
        i === progIndex && !p.subJurusan.includes(val)
          ? { ...p, subJurusan: [...p.subJurusan, val] }
          : p
      )
    );
    setSubInputs((prev) => ({ ...prev, [progIndex]: '' }));
  };

  const handleRemoveSubJurusan = (progIndex: number, subName: string) => {
    setDraftPrograms((prev) =>
      prev.map((p, i) =>
        i === progIndex
          ? { ...p, subJurusan: p.subJurusan.filter((s) => s !== subName) }
          : p
      )
    );
  };

  const handleRemoveProgram = (progIndex: number) => {
    if (draftPrograms.length <= 1) return;
    setDraftPrograms((prev) => prev.filter((_, i) => i !== progIndex));
  };

  const activeFilterDescription = [
    filterProgram !== 'ALL' ? `Jurusan: ${filterProgram}` : '',
    filterKonsentrasi !== 'ALL' ? `Konsentrasi: ${filterKonsentrasi}` : '',
    filterStatus !== 'ALL' ? `Status: ${filterStatus}` : '',
    filterPerusahaan !== 'ALL' ? `DU/DI: ${filterPerusahaan}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const actionableImportCount = importPreview
    ? importPreview.siswaRows.filter(
        (r) => r.action === 'insert' || r.action === 'update'
      ).length +
      importPreview.dudiRows.filter(
        (r) => r.action === 'insert' || r.action === 'update'
      ).length
    : 0;

  return (
    <div className="space-y-6">
      {/* Real-time KPI Capacity Strip */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(175px,1fr))] gap-3 sm:gap-4">
        <div className="pv-surface border rounded-2xl p-4">
          <div className="text-xs pv-text-muted">Total Siswa PKL</div>
          <div className="mt-1 font-mono text-2xl font-bold pv-heading tabular-nums">
            {totalSiswa.toLocaleString('id-ID')}
          </div>
          <div className="mt-1 text-[11px] pv-text-muted font-mono tabular-nums">
            Kapasitas {settings.kapasitasSiswa.toLocaleString('id-ID')} siswa
          </div>
        </div>
        <div className="pv-surface border rounded-2xl p-4">
          <div className="text-xs pv-text-muted">Sedang Berjalan</div>
          <div className="mt-1 font-mono text-2xl font-bold pv-accent-text tabular-nums">
            {sedangBerjalan.toLocaleString('id-ID')}
          </div>
          <div className="mt-1 text-[11px] pv-text-muted font-mono tabular-nums">
            {mitraDudi.length}/{settings.kapasitasDudi} mitra DU/DI terdaftar
          </div>
        </div>
        <div className="pv-surface border rounded-2xl p-4">
          <div className="text-xs pv-text-muted">Selesai PKL</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[var(--pv-info-text)] tabular-nums">
            {selesaiCount.toLocaleString('id-ID')}
          </div>
          <div className="mt-1 text-[11px] pv-text-muted font-mono tabular-nums">
            KKM {settings.nilaiKkm} ({settings.bobotDudi}% DU/DI · {settings.bobotSekolah}% Sek)
          </div>
        </div>
        <div className="pv-surface border rounded-2xl p-4">
          <div className="text-xs pv-text-muted">Tahun Ajaran &amp; Gelombang</div>
          <div className="mt-1 font-mono text-lg font-bold pv-heading tabular-nums">
            {settings.tahunAjaran || '2026/2027'}
          </div>
          <div className="mt-1 text-[11px] pv-text-muted tabular-nums">
            {(settings.gelombangList?.find((g) => g.aktif) || settings.gelombangList?.[0])?.nama ||
              `Sisa ${sisaKapasitas.toLocaleString('id-ID')} slot`}
          </div>
        </div>
      </div>

      {/* Status Notification Banner */}
      {banner && (
        <div
          className={`rounded-2xl border p-4 flex items-start justify-between gap-3 text-xs ${
            banner.type === 'success' ? 'pv-success-box' : 'pv-danger-box'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {banner.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed break-words">{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            aria-label="Tutup pemberitahuan"
            className="p-1 rounded-lg hover:opacity-75 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Empty Seed Callout (Admin Only) */}
      {isAdmin && masterSiswa.length === 0 && (
        <div className="rounded-2xl border pv-surface p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Sparkles className="w-5 h-5 pv-accent-text shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-sm font-bold pv-heading">
                Database Master PKL (1.000 Siswa &amp; 250 Mitra DU/DI) Siap Diisi
              </h2>
              <p className="mt-0.5 text-xs pv-text-secondary">
                Muat 10 contoh siswa lengkap (mewakili TKR, DKV, TPM, GP, TITL, PSPT, Farmasi Industri, DPIB, Logistik, dan Teknik Elektronika) atau langsung impor file Excel (.xlsx/.csv).
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedMaster()}
            className="min-h-[44px] px-4 py-2.5 rounded-xl pv-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {seeding ? 'Memuat Contoh...' : 'Muat 10 Contoh Data PKL'}
          </button>
        </div>
      )}

      {/* Privacy Notice Banner for DU/DI */}
      {isDudi && (
        <div className="rounded-2xl border pv-info-box p-3.5 sm:p-4 flex items-start gap-2.5 text-xs">
          <EyeOff className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <span className="font-semibold">Perlindungan Data Pribadi Aktif:</span>{' '}
            NIS/NISN, nomor HP siswa, dan kontak orang tua/wali disensor otomatis pada akun industri. Anda hanya melihat siswa yang ditempatkan di perusahaan Anda serta hanya dapat memvalidasi kehadiran, catatan monitoring, dan mengisi <span className="font-semibold">Nilai DU/DI</span>.
          </div>
        </div>
      )}

      {/* Guru Scope Notice */}
      {isGuru && (
        <div className="rounded-2xl border pv-surface-subtle p-3.5 sm:p-4 flex items-start gap-2.5 text-xs pv-text-secondary">
          <ShieldCheck className="w-4 h-4 pv-accent-text shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <span className="font-semibold pv-heading">Hak Akses Guru Pembimbing:</span>{' '}
            Menampilkan siswa bimbingan Anda secara penuh. Anda dapat memperbarui kehadiran, monitoring, status laporan/sidang, dan <span className="font-semibold">Nilai Sekolah</span> (Nilai DU/DI dan penghapusan data induk dikunci).
          </div>
        </div>
      )}

      {/* DEDICATED STUDENT SELF-VIEW (Siswa PKL) */}
      {isSiswa && (
        <div className="space-y-4">
          {computedSiswa.length === 0 ? (
            <div className="pv-surface border rounded-2xl p-6 text-center text-xs pv-text-muted">
              Data penempatan PKL Anda belum ditautkan ke Database Utama PKL. Hubungi Guru Pembimbing atau Admin Sekolah.
            </div>
          ) : (
            computedSiswa.map((s) => {
              const ownViewerUid =
                actualRole === 'admin' ? s.siswaUid || actorUid : actorUid;
              const pii = formatMasterPiiFields(
                s,
                'siswa',
                ownViewerUid,
                false
              );
              return (
                <div
                  key={s.id}
                  className="pv-surface border rounded-2xl p-5 space-y-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b pv-divider">
                    <div className="min-w-0">
                      <div className="font-mono text-xs pv-text-muted">
                        NIS/NISN {pii.nisNisn} · {s.kelas}
                      </div>
                      <h2 className="font-display text-lg font-bold pv-heading mt-0.5">
                        {s.namaSiswa}
                      </h2>
                      <p className="text-xs pv-text-secondary mt-0.5">
                        {s.programKeahlian}
                        {s.konsentrasi ? ` · ${s.konsentrasi}` : ''}
                      </p>
                    </div>
                    <span
                      className={`text-xs px-3 py-1.5 rounded-xl pv-surface-subtle border ${formatStatusTone(s.statusPkl)}`}
                    >
                      {s.statusPkl}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    <div className="p-4 rounded-xl pv-surface-subtle border space-y-1.5">
                      <div className="font-semibold pv-heading">
                        Penempatan DU/DI &amp; Pembimbingan
                      </div>
                      <div>
                        <span className="pv-text-muted">Perusahaan:</span>{' '}
                        <span className="font-semibold pv-heading">
                          {s.namaPerusahaan || '-'}
                        </span>
                      </div>
                      <div className="pv-text-secondary">
                        Alamat: {s.alamatDudi || '-'}
                      </div>
                      <div className="pv-text-secondary">
                        Kontak HRD/PIC: {s.kontakHrdDudi || '-'}
                      </div>
                      <div>
                        Guru Pembimbing:{' '}
                        <span className="font-medium pv-heading">
                          {s.guruPembimbing || '-'}
                        </span>
                      </div>
                      <div>
                        Instruktur Lapangan: {s.instrukturLapangan || '-'}
                      </div>
                      <div className="font-mono tabular-nums pt-1">
                        Periode: {s.tanggalMulai || '-'} s.d.{' '}
                        {s.tanggalSelesai || '-'} (Sisa{' '}
                        {s.sisaHariMagang === null
                          ? '-'
                          : `${s.sisaHariMagang} hari`}
                        )
                      </div>
                    </div>

                    <div className="p-4 rounded-xl pv-surface-subtle border space-y-1.5">
                      <div className="font-semibold pv-heading">
                        Data Pribadi &amp; Status Evaluasi Saya
                      </div>
                      <div className="font-mono tabular-nums">
                        No. HP / WA: {pii.noHpSiswa}
                      </div>
                      <div>Orang Tua / Wali: {pii.kontakOrtu}</div>
                      <div>
                        Status Laporan:{' '}
                        <span className="font-semibold pv-heading">
                          {s.statusLaporan}
                        </span>
                      </div>
                      <div>
                        Status Sidang:{' '}
                        <span className="font-semibold pv-heading">
                          {s.statusSidang}
                        </span>
                      </div>
                      <div>
                        Status Sertifikat PKL:{' '}
                        <span className="font-semibold pv-accent-text">
                          {s.statusSertifikat}
                        </span>
                      </div>
                      <div className="pv-text-muted pt-1">
                        Monitoring terakhir: {s.tglMonitoringTerakhir || '-'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono tabular-nums">
                    <div className="p-3 rounded-xl pv-surface-subtle border">
                      <div className="font-sans text-[11px] pv-text-muted">
                        Kehadiran
                      </div>
                      <div className="text-base font-bold pv-accent-text">
                        {s.persentaseKehadiran}%
                      </div>
                      <div className="text-[11px] pv-text-muted">
                        H:{s.hadir} S:{s.sakit} I:{s.izin} A:{s.alpa}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl pv-surface-subtle border">
                      <div className="font-sans text-[11px] pv-text-muted">
                        Nilai DU/DI
                      </div>
                      <div className="text-base font-bold pv-heading">
                        {s.nilaiDudi}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl pv-surface-subtle border">
                      <div className="font-sans text-[11px] pv-text-muted">
                        Nilai Sekolah
                      </div>
                      <div className="text-base font-bold pv-heading">
                        {s.nilaiSekolah}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl pv-surface-subtle border">
                      <div className="font-sans text-[11px] pv-text-muted">
                        Nilai Akhir
                      </div>
                      <div className="text-base font-bold pv-heading">
                        {s.nilaiAkhir}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl pv-surface-subtle border">
                      <div className="font-sans text-[11px] pv-text-muted">
                        Kelulusan KKM ({settings.nilaiKkm})
                      </div>
                      <div
                        className={`text-sm font-sans font-bold mt-0.5 ${
                          s.statusKelulusan === 'LULUS'
                            ? 'pv-accent-text'
                            : 'text-[var(--pv-warn-accent)]'
                        }`}
                      >
                        {s.statusKelulusan}
                      </div>
                    </div>
                  </div>

                  {s.catatanMasalah && (
                    <div className="p-3.5 rounded-xl pv-warn-box border text-xs">
                      <span className="font-semibold">Catatan Pembimbing:</span>{' '}
                      {s.catatanMasalah}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Quick Excel & Sub-Tab Controls (Admin, Guru, DUDI) */}
      {!isSiswa && (
        <div className="pv-surface border rounded-2xl p-4 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: 'siswa' as const,
                    label: `Database PKL (${totalSiswa})`,
                    icon: Database,
                    visible: true,
                  },
                  {
                    id: 'dudi' as const,
                    label: `Mitra DU/DI (${mitraDudi.length})`,
                    icon: Building2,
                    visible: isAdmin || isDudi,
                  },
                  {
                    id: 'rekap' as const,
                    label: 'Rekapitulasi Program',
                    icon: FileSpreadsheet,
                    visible: isAdmin || isGuru || isDudi,
                  },
                  {
                    id: 'excel' as const,
                    label: 'Import / Sync Excel',
                    icon: Upload,
                    visible: isAdmin,
                  },
                  {
                    id: 'settings' as const,
                    label: 'Pengaturan, Jurusan & Backup',
                    icon: Settings2,
                    visible: isAdmin,
                  },
                ]
              )
                .filter((t) => t.visible)
                .map((t) => {
                  const Icon = t.icon;
                  const active = subTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSubTab(t.id)}
                      className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                        active ? 'pv-btn-primary' : 'pv-btn-ghost'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    downloadTemplateExcel(settings);
                    void logExportAudit({
                      actorUid,
                      actorName,
                      actorRole: 'admin',
                      action: 'EXPORT_TEMPLATE_EXCEL',
                      summary: 'Mengunduh Template Excel 5-Sheet PantauVokasi.',
                    });
                  }}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-ghost text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 pv-accent-text shrink-0" />
                  <span>Download Template (.xlsx)</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  handleExportMasterExcel(
                    filteredSiswa,
                    activeFilterDescription || undefined
                  )
                }
                className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-accent text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Export Rekap ({filteredSiswa.length} Siswa)
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 1: DATABASE PKL (30 ATRIBUT / 31 KOLOM) */}
      {!isSiswa && subTab === 'siswa' && (
        <div className="space-y-4">
          <div className="pv-surface border rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 pv-text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchSiswa}
                  onChange={(e) => setSearchSiswa(e.target.value)}
                  placeholder={
                    isDudi
                      ? 'Cari nama siswa, kelas, atau guru...'
                      : 'Cari NIS/NISN, nama siswa, kelas, perusahaan, atau guru...'
                  }
                  className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-xs rounded-xl border pv-input"
                />
              </div>
              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={autoCreatingAccounts || unlinkedSiswaCount === 0}
                    onClick={() => void handleAutoCreateSiswaAccounts()}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl pv-btn-accent text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <UserPlus className="w-4 h-4 shrink-0" />
                    <span>
                      {autoCreatingAccounts
                        ? 'Membuat Akun...'
                        : `Buat Akun Siswa Otomatis (${unlinkedSiswaCount})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={openCreateSiswa}
                    className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>Tambah Siswa PKL</span>
                  </button>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[11px] pv-text-muted mb-1">
                  Program Keahlian (Filter Utama)
                </label>
                <select
                  value={filterProgram}
                  onChange={(e) => {
                    setFilterProgram(e.target.value);
                    setFilterKonsentrasi('ALL');
                  }}
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border pv-input"
                >
                  <option value="ALL">Semua Program Keahlian</option>
                  {settings.programKeahlianList.map((p) => (
                    <option key={p.kode} value={p.nama}>
                      {p.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] pv-text-muted mb-1">
                  Konsentrasi / Sub-Jurusan
                </label>
                <select
                  value={filterKonsentrasi}
                  onChange={(e) => setFilterKonsentrasi(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border pv-input"
                >
                  <option value="ALL">Semua Konsentrasi</option>
                  {availableFilterKonsentrasi.map((sub) => (
                    <option key={sub} value={sub}>
                      {sub}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] pv-text-muted mb-1">
                  Status PKL
                </label>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border pv-input"
                >
                  <option value="ALL">Semua Status PKL</option>
                  {MASTER_STATUS_PKL_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] pv-text-muted mb-1">
                  Mitra Perusahaan / DU/DI
                </label>
                <select
                  value={filterPerusahaan}
                  onChange={(e) => setFilterPerusahaan(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 text-xs rounded-xl border pv-input"
                >
                  <option value="ALL">Semua Perusahaan</option>
                  {perusahaanFilterOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {(searchSiswa ||
              filterProgram !== 'ALL' ||
              filterKonsentrasi !== 'ALL' ||
              filterStatus !== 'ALL' ||
              filterPerusahaan !== 'ALL') && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs pv-text-muted">
                <span>
                  Menampilkan{' '}
                  <strong className="pv-heading font-mono tabular-nums">
                    {filteredSiswa.length}
                  </strong>{' '}
                  dari{' '}
                  <strong className="pv-heading font-mono tabular-nums">
                    {totalSiswa}
                  </strong>{' '}
                  siswa
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchSiswa('');
                    setFilterProgram('ALL');
                    setFilterKonsentrasi('ALL');
                    setFilterStatus('ALL');
                    setFilterPerusahaan('ALL');
                  }}
                  className="inline-flex items-center gap-1 font-semibold pv-accent-text hover:underline cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Filter</span>
                </button>
              </div>
            )}
          </div>

          {/* Mobile Card View (< md) */}
          <div className="md:hidden space-y-3">
            {filteredSiswa.length === 0 ? (
              <div className="pv-surface border rounded-2xl p-6 text-center text-xs pv-text-muted">
                Belum ada data siswa PKL yang sesuai filter.
              </div>
            ) : (
              filteredSiswa.map((s) => {
                const pii = formatMasterPiiFields(
                  s,
                  effectiveRole,
                  actorUid,
                  isGuru
                );
                return (
                  <div
                    key={s.id}
                    className="pv-surface border rounded-2xl p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-mono text-[11px] pv-text-muted tabular-nums">
                          #{s.noUrut} · NIS/NISN {pii.nisNisn}
                        </div>
                        <h3 className="font-display text-sm font-bold pv-heading break-words">
                          {s.namaSiswa}
                        </h3>
                        <div className="text-xs pv-text-secondary break-words">
                          {s.kelas} · {s.programKeahlian}
                        </div>
                        {s.konsentrasi && (
                          <div className="text-[11px] pv-text-muted break-words">
                            {s.konsentrasi}
                          </div>
                        )}
                      </div>
                      <span className={`text-xs shrink-0 ${formatStatusTone(s.statusPkl)}`}>
                        {s.statusPkl}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl pv-surface-subtle border text-xs space-y-1">
                      <div className="font-semibold pv-heading break-words">
                        {s.namaPerusahaan || 'Belum ditempatkan'}
                      </div>
                      <div className="text-[11px] pv-text-muted break-words">
                        Guru: {s.guruPembimbing || '-'} · Instruktur:{' '}
                        {s.instrukturLapangan || '-'}
                      </div>
                      <div className="text-[11px] font-mono pv-text-muted tabular-nums">
                        {s.tanggalMulai || '-'} s.d. {s.tanggalSelesai || '-'} (
                        {s.sisaHariMagang === null
                          ? '-'
                          : `${s.sisaHariMagang} hari`}
                        )
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                      <div className="p-2 rounded-lg pv-surface-subtle border">
                        <div className="text-[10px] font-sans pv-text-muted">Hadir</div>
                        <div className="font-bold pv-heading">
                          {s.persentaseKehadiran}%
                        </div>
                      </div>
                      <div className="p-2 rounded-lg pv-surface-subtle border">
                        <div className="text-[10px] font-sans pv-text-muted">Nilai Akhir</div>
                        <div className="font-bold pv-heading">{s.nilaiAkhir}</div>
                      </div>
                      <div className="p-2 rounded-lg pv-surface-subtle border">
                        <div className="text-[10px] font-sans pv-text-muted">KKM</div>
                        <div
                          className={`font-bold font-sans ${
                            s.statusKelulusan === 'LULUS'
                              ? 'pv-accent-text'
                              : 'text-[var(--pv-warn-accent)]'
                          }`}
                        >
                          {s.statusKelulusan}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] pv-text-muted">
                        Laporan: {s.statusLaporan} · Sertifikat: {s.statusSertifikat}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditSiswa(s)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>{isAdmin ? 'Edit' : 'Nilai / Pantau'}</span>
                        </button>
                        {isAdmin && (
                          confirmDeleteSiswaId === s.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleDeleteSiswa(s)}
                                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
                              >
                                Ya, Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteSiswaId(null)}
                                className="min-h-[38px] px-2.5 py-1.5 rounded-xl pv-btn-ghost text-xs cursor-pointer"
                              >
                                Batal
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSiswaId(s.id)}
                              aria-label={`Hapus ${s.namaSiswa}`}
                              className="min-h-[38px] px-2.5 py-1.5 rounded-xl pv-btn-ghost text-[var(--pv-danger-text)] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop & Tablet Full 31-Column Scrollable Table */}
          <div className="hidden md:block pv-surface border rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="pv-surface-subtle pv-text-muted border-b pv-divider whitespace-nowrap">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">No</th>
                    <th className="py-2.5 px-3 font-semibold">NIS / NISN</th>
                    <th className="py-2.5 px-3 font-semibold">Nama Lengkap Siswa</th>
                    <th className="py-2.5 px-3 font-semibold">Kelas</th>
                    <th className="py-2.5 px-3 font-semibold">Program Keahlian</th>
                    <th className="py-2.5 px-3 font-semibold">Konsentrasi / Sub-Jurusan</th>
                    <th className="py-2.5 px-3 font-semibold">HP / WA Siswa</th>
                    <th className="py-2.5 px-3 font-semibold">Orang Tua / Wali</th>
                    <th className="py-2.5 px-3 font-semibold">Perusahaan / DU/DI</th>
                    <th className="py-2.5 px-3 font-semibold">Alamat DU/DI</th>
                    <th className="py-2.5 px-3 font-semibold">Kontak HRD / PIC</th>
                    <th className="py-2.5 px-3 font-semibold">Guru Pembimbing</th>
                    <th className="py-2.5 px-3 font-semibold">Instruktur Lapangan</th>
                    <th className="py-2.5 px-3 font-semibold">Tgl Mulai</th>
                    <th className="py-2.5 px-3 font-semibold">Tgl Selesai</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Sisa Hari</th>
                    <th className="py-2.5 px-3 font-semibold">Status PKL</th>
                    <th className="py-2.5 px-3 font-semibold text-right">H</th>
                    <th className="py-2.5 px-3 font-semibold text-right">S</th>
                    <th className="py-2.5 px-3 font-semibold text-right">I</th>
                    <th className="py-2.5 px-3 font-semibold text-right">A</th>
                    <th className="py-2.5 px-3 font-semibold text-right">% Hadir</th>
                    <th className="py-2.5 px-3 font-semibold">Tgl Monitoring</th>
                    <th className="py-2.5 px-3 font-semibold">Catatan Masalah / Kendala</th>
                    <th className="py-2.5 px-3 font-semibold">Laporan</th>
                    <th className="py-2.5 px-3 font-semibold">Sidang</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Nilai DU/DI</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Nilai Sek</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Nilai Akhir</th>
                    <th className="py-2.5 px-3 font-semibold">Status KKM</th>
                    <th className="py-2.5 px-3 font-semibold">Sertifikat PKL</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="pv-divide">
                  {filteredSiswa.length === 0 ? (
                    <tr>
                      <td colSpan={32} className="p-8 text-center pv-text-muted">
                        Belum ada data siswa PKL yang sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    filteredSiswa.map((s) => {
                      const pii = formatMasterPiiFields(
                        s,
                        effectiveRole,
                        actorUid,
                        isGuru
                      );
                      return (
                        <tr
                          key={s.id}
                          className="hover:bg-[var(--pv-surface-subtle)] transition-colors align-top"
                        >
                          <td className="py-2.5 px-3 font-mono tabular-nums pv-text-muted">
                            {s.noUrut}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums pv-text whitespace-nowrap">
                            {pii.nisNisn}
                          </td>
                          <td className="py-2.5 px-3 font-semibold pv-heading whitespace-nowrap">
                            {s.namaSiswa}
                          </td>
                          <td className="py-2.5 px-3 pv-text whitespace-nowrap">
                            {s.kelas}
                          </td>
                          <td className="py-2.5 px-3 pv-text min-w-[180px]">
                            {s.programKeahlian}
                          </td>
                          <td className="py-2.5 px-3 pv-text-secondary min-w-[180px]">
                            {s.konsentrasi || '-'}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap pv-text-secondary">
                            {pii.noHpSiswa}
                          </td>
                          <td className="py-2.5 px-3 min-w-[170px] pv-text-secondary">
                            {pii.kontakOrtu}
                          </td>
                          <td className="py-2.5 px-3 font-medium pv-heading min-w-[180px]">
                            {s.namaPerusahaan || '-'}
                          </td>
                        <td className="py-2.5 px-3 pv-text-muted min-w-[200px]">
                          {s.alamatDudi || '-'}
                        </td>
                        <td className="py-2.5 px-3 pv-text-secondary min-w-[170px]">
                          {s.kontakHrdDudi || '-'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap pv-text">
                          {s.guruPembimbing || '-'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap pv-text-secondary">
                          {s.instrukturLapangan || '-'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap pv-text-muted">
                          {s.tanggalMulai || '-'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap pv-text-muted">
                          {s.tanggalSelesai || '-'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right whitespace-nowrap pv-heading font-semibold">
                          {s.sisaHariMagang === null ? '-' : `${s.sisaHariMagang} hr`}
                        </td>
                        <td
                          className={`py-2.5 px-3 whitespace-nowrap ${formatStatusTone(s.statusPkl)}`}
                        >
                          {s.statusPkl}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          {s.hadir}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          {s.sakit}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          {s.izin}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          {s.alpa}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold pv-accent-text">
                          {s.persentaseKehadiran}%
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap pv-text-muted">
                          {s.tglMonitoringTerakhir || '-'}
                        </td>
                        <td className="py-2.5 px-3 pv-text-secondary min-w-[200px]">
                          {s.catatanMasalah || '-'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {s.statusLaporan}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {s.statusSidang}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          {s.nilaiDudi}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          {s.nilaiSekolah}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right font-bold pv-heading">
                          {s.nilaiAkhir}
                        </td>
                        <td
                          className={`py-2.5 px-3 whitespace-nowrap font-bold ${
                            s.statusKelulusan === 'LULUS'
                              ? 'pv-accent-text'
                              : 'text-[var(--pv-warn-accent)]'
                          }`}
                        >
                          {s.statusKelulusan}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {s.statusSertifikat}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditSiswa(s)}
                              className="px-2.5 py-1 rounded-lg pv-btn-ghost text-xs font-semibold cursor-pointer"
                            >
                              {isAdmin ? 'Edit' : 'Nilai / Pantau'}
                            </button>
                            {isAdmin && (
                              confirmDeleteSiswaId === s.id ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteSiswa(s)}
                                    className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                                  >
                                    Hapus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteSiswaId(null)}
                                    className="px-2 py-1 rounded-lg pv-btn-ghost text-xs cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteSiswaId(s.id)}
                                  className="px-2 py-1 rounded-lg pv-btn-ghost text-xs text-[var(--pv-danger-text)] cursor-pointer"
                                >
                                  Hapus
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MITRA DU/DI (250 MITRA) */}
      {!isSiswa && (isAdmin || isDudi) && subTab === 'dudi' && (
        <div className="space-y-4">
          <div className="pv-surface border rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-col sm:flex-row flex-1 gap-2.5 min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 pv-text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchDudi}
                  onChange={(e) => setSearchDudi(e.target.value)}
                  placeholder="Cari kode DU/DI, nama perusahaan, kota, atau HRD..."
                  className="w-full min-h-[42px] pl-10 pr-3.5 py-2 text-xs rounded-xl border pv-input"
                />
              </div>
              <select
                value={filterDudiProgram}
                onChange={(e) => setFilterDudiProgram(e.target.value)}
                className="w-full sm:w-64 min-h-[42px] px-3 py-2 text-xs rounded-xl border pv-input"
              >
                <option value="ALL">Semua Program Relevan</option>
                {settings.programKeahlianList.map((p) => (
                  <option key={p.kode} value={p.kode}>
                    {p.nama}
                  </option>
                ))}
              </select>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={openCreateDudi}
                className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Tambah Mitra DU/DI</span>
              </button>
            )}
          </div>

          <div className="md:hidden space-y-3">
            {filteredDudi.length === 0 ? (
              <div className="pv-surface border rounded-2xl p-6 text-center text-xs pv-text-muted">
                Belum ada data mitra DU/DI terdaftar.
              </div>
            ) : (
              filteredDudi.map((d) => (
                <div
                  key={d.id}
                  className="pv-surface border rounded-2xl p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] pv-accent-text font-semibold">
                        #{d.noUrut} · {d.kodeDudi}
                      </div>
                      <h3 className="font-display text-sm font-bold pv-heading break-words">
                        {d.namaPerusahaan}
                      </h3>
                      <div className="text-xs pv-text-secondary break-words">
                        {d.programKeahlianRelevan}
                      </div>
                    </div>
                    <div className="text-right font-mono text-xs tabular-nums shrink-0">
                      <div className="font-bold pv-heading">
                        Sisa {d.sisaKuota}
                      </div>
                      <div className="pv-text-muted">
                        {d.terisi}/{d.kuotaSiswa} terisi
                      </div>
                    </div>
                  </div>
                  <div className="text-xs pv-text-muted break-words">
                    {d.alamatLengkap} · {d.kotaKabupaten}
                  </div>
                  <div className="text-xs pv-text-secondary break-words">
                    PIC/HRD: {d.namaPimpinanHrd} ({d.noTelpPic || '-'})
                  </div>
                  <div className="text-[11px] font-mono pv-text-muted flex flex-wrap items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 pv-accent-text shrink-0" />
                    {isValidCoordinates(d.latitude, d.longitude) ? (
                      <>
                        <span>
                          {Number(d.latitude).toFixed(5)}, {Number(d.longitude).toFixed(5)} · Radius{' '}
                          {d.radiusToleransiMeter || DEFAULT_RADIUS_TOLERANSI_METER} m
                        </span>
                        {buildSafeGoogleMapsUrl(d.latitude, d.longitude) && (
                          <a
                            href={buildSafeGoogleMapsUrl(d.latitude, d.longitude) || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="pv-accent-text font-sans font-semibold underline"
                          >
                            Peta
                          </a>
                        )}
                      </>
                    ) : (
                      <span>Koordinat GPS belum diatur</span>
                    )}
                  </div>
                  {isAdmin && (
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => openEditDudi(d)}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs font-semibold cursor-pointer"
                      >
                        Edit
                      </button>
                      {confirmDeleteDudiId === d.id ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleDeleteDudi(d)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-red-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Ya, Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDudiId(null)}
                            className="min-h-[38px] px-2.5 py-1.5 rounded-xl pv-btn-ghost text-xs cursor-pointer"
                          >
                            Batal
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteDudiId(d.id)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs text-[var(--pv-danger-text)] cursor-pointer"
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="hidden md:block pv-surface border rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="pv-surface-subtle pv-text-muted border-b pv-divider whitespace-nowrap">
                  <tr>
                    <th className="py-2.5 px-3 font-semibold">No</th>
                    <th className="py-2.5 px-3 font-semibold">Kode DU/DI</th>
                    <th className="py-2.5 px-3 font-semibold">Nama Perusahaan / Instansi</th>
                    <th className="py-2.5 px-3 font-semibold">Program Keahlian Relevan</th>
                    <th className="py-2.5 px-3 font-semibold">Alamat Lengkap</th>
                    <th className="py-2.5 px-3 font-semibold">Kota / Kab</th>
                    <th className="py-2.5 px-3 font-semibold">Geofence GPS</th>
                    <th className="py-2.5 px-3 font-semibold">Pimpinan / HRD</th>
                    <th className="py-2.5 px-3 font-semibold">Telp PIC</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Kuota</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Terisi</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Sisa Kuota</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="pv-divide">
                  {filteredDudi.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="p-8 text-center pv-text-muted">
                        Belum ada data mitra DU/DI yang terdaftar.
                      </td>
                    </tr>
                  ) : (
                    filteredDudi.map((d) => (
                      <tr
                        key={d.id}
                        className="hover:bg-[var(--pv-surface-subtle)] transition-colors align-top"
                      >
                        <td className="py-2.5 px-3 font-mono tabular-nums pv-text-muted">
                          {d.noUrut}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold pv-accent-text whitespace-nowrap">
                          {d.kodeDudi}
                        </td>
                        <td className="py-2.5 px-3 font-semibold pv-heading min-w-[180px]">
                          {d.namaPerusahaan}
                        </td>
                        <td className="py-2.5 px-3 pv-text min-w-[170px]">
                          {d.programKeahlianRelevan}
                        </td>
                        <td className="py-2.5 px-3 pv-text-secondary min-w-[200px]">
                          {d.alamatLengkap || '-'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap pv-text">
                          {d.kotaKabupaten || '-'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] tabular-nums">
                          {isValidCoordinates(d.latitude, d.longitude) ? (
                            <div className="space-y-0.5">
                              <div className="pv-text">
                                {Number(d.latitude).toFixed(5)}, {Number(d.longitude).toFixed(5)}
                              </div>
                              <div className="pv-text-muted flex items-center gap-1.5">
                                <span>Radius {d.radiusToleransiMeter || DEFAULT_RADIUS_TOLERANSI_METER} m</span>
                                {buildSafeGoogleMapsUrl(d.latitude, d.longitude) && (
                                  <a
                                    href={buildSafeGoogleMapsUrl(d.latitude, d.longitude) || '#'}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="pv-accent-text font-sans font-semibold underline"
                                  >
                                    Maps
                                  </a>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="pv-text-muted font-sans">Belum diatur</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap pv-text">
                          {d.namaPimpinanHrd || '-'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap pv-text-secondary">
                          {d.noTelpPic || '-'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right">
                          {d.kuotaSiswa}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right pv-accent-text font-semibold">
                          {d.terisi}
                        </td>
                        <td
                          className={`py-2.5 px-3 font-mono tabular-nums text-right font-bold ${
                            d.sisaKuota <= 0
                              ? 'text-[var(--pv-warn-accent)]'
                              : 'pv-heading'
                          }`}
                        >
                          {d.sisaKuota}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap text-right">
                          {isAdmin ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openEditDudi(d)}
                                className="px-2.5 py-1 rounded-lg pv-btn-ghost text-xs font-semibold cursor-pointer"
                              >
                                Edit
                              </button>
                              {confirmDeleteDudiId === d.id ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteDudi(d)}
                                    className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                                  >
                                    Hapus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteDudiId(null)}
                                    className="px-2 py-1 rounded-lg pv-btn-ghost text-xs cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteDudiId(d.id)}
                                  className="px-2 py-1 rounded-lg pv-btn-ghost text-xs text-[var(--pv-danger-text)] cursor-pointer"
                                >
                                  Hapus
                                </button>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] pv-text-muted">Mitra Terdaftar</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: REKAPITULASI PER PROGRAM KEAHLIAN */}
      {!isSiswa && subTab === 'rekap' && (
        <div className="pv-surface border rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-4 border-b pv-divider flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold pv-heading">
                Tabel Rekapitulasi per Program Keahlian
              </h2>
              <p className="text-xs pv-text-muted">
                Dihitung otomatis secara real-time dari {totalSiswa} siswa PKL aktif &amp; alumni (KKM {settings.nilaiKkm})
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                handleExportMasterExcel(
                  computedSiswa,
                  'Rekapitulasi Lengkap Program Keahlian'
                )
              }
              className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Rekap (.xlsx)</span>
            </button>
          </div>

          <div className="md:hidden pv-divide">
            {rekapRows.map((r) => (
              <div key={r.programKeahlian} className="p-4 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold pv-heading">{r.programKeahlian}</div>
                  <span className="font-mono font-bold pv-accent-text tabular-nums shrink-0">
                    {r.totalSiswa} Siswa
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-[11px] pv-text-secondary">
                  <div>Persiapan: {r.persiapan}</div>
                  <div>Berjalan: {r.sedangBerjalan}</div>
                  <div>Selesai: {r.selesai}</div>
                  <div>ACC: {r.laporanAcc}</div>
                  <div>Sidang: {r.sudahSidang}</div>
                  <div>Lulus: {r.lulusKkm}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="pv-surface-subtle pv-text-muted border-b pv-divider">
                <tr>
                  <th className="py-3 px-4 font-semibold">Program Keahlian</th>
                  <th className="py-3 px-4 font-semibold text-right">Total Siswa</th>
                  <th className="py-3 px-4 font-semibold text-right">Persiapan</th>
                  <th className="py-3 px-4 font-semibold text-right">Sedang Berjalan</th>
                  <th className="py-3 px-4 font-semibold text-right">Selesai</th>
                  <th className="py-3 px-4 font-semibold text-right">Laporan ACC</th>
                  <th className="py-3 px-4 font-semibold text-right">Sudah Sidang</th>
                  <th className="py-3 px-4 font-semibold text-right">Lulus KKM</th>
                </tr>
              </thead>
              <tbody className="pv-divide">
                {rekapRows.map((r) => (
                  <tr
                    key={r.programKeahlian}
                    className="hover:bg-[var(--pv-surface-subtle)] transition-colors"
                  >
                    <td className="py-3 px-4 font-semibold pv-heading">
                      {r.programKeahlian}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold pv-heading tabular-nums">
                      {r.totalSiswa}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums pv-text-secondary">
                      {r.persiapan}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums pv-accent-text font-semibold">
                      {r.sedangBerjalan}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[var(--pv-info-text)] font-semibold">
                      {r.selesai}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {r.laporanAcc}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {r.sudahSidang}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold pv-heading">
                      {r.lulusKkm}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="pv-surface-subtle border-t pv-divider font-bold pv-heading">
                <tr>
                  <td className="py-3 px-4">Total Keseluruhan</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {rekapRows.reduce((a, b) => a + b.totalSiswa, 0)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {rekapRows.reduce((a, b) => a + b.persiapan, 0)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {rekapRows.reduce((a, b) => a + b.sedangBerjalan, 0)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {rekapRows.reduce((a, b) => a + b.selesai, 0)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {rekapRows.reduce((a, b) => a + b.laporanAcc, 0)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {rekapRows.reduce((a, b) => a + b.sudahSidang, 0)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {rekapRows.reduce((a, b) => a + b.lulusKkm, 0)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: IMPORT & SINKRONISASI EXCEL (.XLSX / .CSV) */}
      {isAdmin && subTab === 'excel' && (
        <div className="space-y-4">
          <div className="pv-surface border rounded-2xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b pv-divider">
              <div>
                <h2 className="font-display text-base font-bold pv-heading">
                  Upload &amp; Sinkronisasi Database Excel (.xlsx / .csv)
                </h2>
                <p className="text-xs pv-text-muted mt-0.5">
                  Mendukung impor massal hingga 1.000 siswa PKL dan 250 mitra DU/DI beserta validasi keamanan isi sel, duplikasi &amp; format tanggal.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  downloadTemplateExcel(settings);
                  void logExportAudit({
                    actorUid,
                    actorName,
                    actorRole: 'admin',
                    action: 'EXPORT_TEMPLATE_EXCEL',
                    summary: 'Mengunduh Template Excel 5-Sheet PantauVokasi.',
                  });
                }}
                className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 pv-accent-text" />
                <span>Unduh Template 5-Sheet</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="block text-xs font-semibold pv-heading">
                  1. Pilih Mode Sinkronisasi
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setImportMode('append');
                      setConfirmReplaceBackupSafeguard(false);
                    }}
                    className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      importMode === 'append'
                        ? 'pv-accent-soft border-[var(--pv-accent-text)]'
                        : 'pv-surface-subtle'
                    }`}
                  >
                    <div className="text-xs font-bold pv-heading">
                      Tambah Data Baru
                    </div>
                    <p className="mt-1 text-[11px] pv-text-secondary">
                      Menambahkan baris baru; NIS/NISN atau Kode DU/DI yang sudah ada otomatis dilewati.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setImportMode('replace');
                      setConfirmReplaceBackupSafeguard(false);
                    }}
                    className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      importMode === 'replace'
                        ? 'pv-accent-soft border-[var(--pv-accent-text)]'
                        : 'pv-surface-subtle'
                    }`}
                  >
                    <div className="text-xs font-bold pv-heading">
                      Timpa / Sinkronkan Database
                    </div>
                    <p className="mt-1 text-[11px] pv-text-secondary">
                      Memperbarui data yang cocok berdasarkan NIS/NISN atau Kode DU/DI sekaligus menambah data baru.
                    </p>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold pv-heading">
                  2. Unggah Berkas Excel (.xlsx / .csv)
                </label>
                <label className="block p-4 rounded-xl border-2 border-dashed pv-divider pv-surface-subtle hover:border-[var(--pv-accent-text)] transition-colors cursor-pointer">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl pv-surface border flex items-center justify-center shrink-0">
                      <Upload className="w-5 h-5 pv-accent-text" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold pv-heading truncate">
                        {selectedFile
                          ? selectedFile.name
                          : 'Pilih file Template_Database_PKL (.xlsx / .csv)'}
                      </div>
                      <div className="text-[11px] pv-text-muted">
                        Maksimal ukuran 5 MB · Hanya format .xlsx atau .csv
                      </div>
                    </div>
                  </div>
                  <input
                    type="file"
                    accept=".xlsx,.csv"
                    onChange={handleExcelFileChange}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            {parsingExcel && (
              <div className="p-4 rounded-xl pv-surface-subtle border text-xs pv-text-muted">
                Memeriksa struktur kolom, tanggal, dan duplikasi data...
              </div>
            )}

            {importPreview && !parsingExcel && (
              <div className="space-y-4 pt-2 border-t pv-divider">
                {importPreview.globalErrors.length > 0 && (
                  <div className="p-4 rounded-xl border pv-danger-box space-y-1 text-xs">
                    {importPreview.globalErrors.map((err, i) => (
                      <div key={i}>• {err}</div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="p-3 rounded-xl pv-surface-subtle border">
                    <div className="pv-text-muted">Siswa Siap Simpan</div>
                    <div className="mt-1 font-mono text-lg font-bold pv-accent-text tabular-nums">
                      {
                        importPreview.siswaRows.filter(
                          (r) => r.action === 'insert' || r.action === 'update'
                        ).length
                      }
                    </div>
                  </div>
                  <div className="p-3 rounded-xl pv-surface-subtle border">
                    <div className="pv-text-muted">DU/DI Siap Simpan</div>
                    <div className="mt-1 font-mono text-lg font-bold pv-accent-text tabular-nums">
                      {
                        importPreview.dudiRows.filter(
                          (r) => r.action === 'insert' || r.action === 'update'
                        ).length
                      }
                    </div>
                  </div>
                  <div className="p-3 rounded-xl pv-surface-subtle border">
                    <div className="pv-text-muted">Duplikat Dilewati</div>
                    <div className="mt-1 font-mono text-lg font-bold pv-heading tabular-nums">
                      {importPreview.siswaRows.filter((r) => r.action === 'skip_duplicate')
                        .length +
                        importPreview.dudiRows.filter(
                          (r) => r.action === 'skip_duplicate'
                        ).length}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl pv-surface-subtle border">
                    <div className="pv-text-muted">Error Validasi</div>
                    <div className="mt-1 font-mono text-lg font-bold text-[var(--pv-danger-text)] tabular-nums">
                      {importPreview.siswaRows.filter((r) => r.action === 'invalid')
                        .length +
                        importPreview.dudiRows.filter((r) => r.action === 'invalid')
                          .length}
                    </div>
                  </div>
                </div>

                {(importPreview.dudiRows.length > 0 ||
                  importPreview.siswaRows.length > 0) && (
                  <div className="border pv-divider rounded-xl overflow-hidden">
                    <div className="overflow-x-auto max-h-[340px]">
                      <table className="w-full text-left text-xs">
                        <thead className="pv-surface-subtle pv-text-muted border-b pv-divider sticky top-0">
                          <tr>
                            <th className="py-2 px-3 font-semibold">Tipe</th>
                            <th className="py-2 px-3 font-semibold">Baris</th>
                            <th className="py-2 px-3 font-semibold">ID (NISN / Kode)</th>
                            <th className="py-2 px-3 font-semibold">Nama</th>
                            <th className="py-2 px-3 font-semibold">Status Aksi</th>
                            <th className="py-2 px-3 font-semibold">Catatan Validasi</th>
                          </tr>
                        </thead>
                        <tbody className="pv-divide">
                          {importPreview.dudiRows.slice(0, 50).map((r) => (
                            <tr key={`d_${r.rowNumber}`}>
                              <td className="py-2 px-3 font-semibold">DU/DI</td>
                              <td className="py-2 px-3 font-mono tabular-nums">
                                {r.rowNumber}
                              </td>
                              <td className="py-2 px-3 font-mono">
                                {r.data.kodeDudi || '-'}
                              </td>
                              <td className="py-2 px-3 pv-heading font-medium">
                                {r.data.namaPerusahaan || '-'}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap font-semibold">
                                {r.action === 'insert' && (
                                  <span className="pv-accent-text">Tambah Baru</span>
                                )}
                                {r.action === 'update' && (
                                  <span className="text-[var(--pv-info-text)]">Perbarui</span>
                                )}
                                {r.action === 'skip_duplicate' && (
                                  <span className="text-[var(--pv-warn-accent)]">Lewati Duplikat</span>
                                )}
                                {r.action === 'invalid' && (
                                  <span className="text-[var(--pv-danger-text)]">Perlu Perbaikan</span>
                                )}
                              </td>
                              <td className="py-2 px-3 pv-text-secondary">
                                {r.issues.length > 0 ? r.issues.join(' · ') : 'Valid'}
                              </td>
                            </tr>
                          ))}
                          {importPreview.siswaRows.slice(0, 100).map((r) => (
                            <tr key={`s_${r.rowNumber}`}>
                              <td className="py-2 px-3 font-semibold">Siswa PKL</td>
                              <td className="py-2 px-3 font-mono tabular-nums">
                                {r.rowNumber}
                              </td>
                              <td className="py-2 px-3 font-mono">
                                {r.data.nisNisn || '-'}
                              </td>
                              <td className="py-2 px-3 pv-heading font-medium">
                                {r.data.namaSiswa || '-'}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap font-semibold">
                                {r.action === 'insert' && (
                                  <span className="pv-accent-text">Tambah Baru</span>
                                )}
                                {r.action === 'update' && (
                                  <span className="text-[var(--pv-info-text)]">Perbarui</span>
                                )}
                                {r.action === 'skip_duplicate' && (
                                  <span className="text-[var(--pv-warn-accent)]">Lewati Duplikat</span>
                                )}
                                {r.action === 'invalid' && (
                                  <span className="text-[var(--pv-danger-text)]">Perlu Perbaikan</span>
                                )}
                              </td>
                              <td className="py-2 px-3 pv-text-secondary">
                                {r.issues.length > 0 ? r.issues.join(' · ') : 'Valid'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {importMode === 'replace' && (
                  <div className="p-4 rounded-xl border pv-warn-box space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold">
                        Pengaman Mode Timpa Database:
                      </span>
                      <button
                        type="button"
                        onClick={() => setSubTab('settings')}
                        className="underline font-semibold cursor-pointer"
                      >
                        Buat Cadangan Terenkripsi Terlebih Dahulu
                      </button>
                    </div>
                    <label className="flex items-start gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={confirmReplaceBackupSafeguard}
                        onChange={(e) =>
                          setConfirmReplaceBackupSafeguard(e.target.checked)
                        }
                        className="mt-0.5"
                      />
                      <span>
                        Saya sudah membuat cadangan database terenkripsi atau yakin memperbarui data yang cocok dari berkas ini.
                      </span>
                    </label>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFile(null);
                      setImportPreview(null);
                      setConfirmReplaceBackupSafeguard(false);
                    }}
                    className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-ghost text-xs font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={
                      actionableImportCount === 0 ||
                      importPreview.globalErrors.length > 0 ||
                      committingExcel ||
                      (importMode === 'replace' && !confirmReplaceBackupSafeguard)
                    }
                    onClick={() => void handleCommitExcel()}
                    className="min-h-[42px] px-5 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {committingExcel
                        ? 'Menyimpan ke Database...'
                        : `Simpan ${actionableImportCount} Baris Valid ke Database`}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: PENGATURAN PARAMETER DINAMIS, MASTER JURUSAN & BACKUP TERENKRIPSI */}
      {isAdmin && subTab === 'settings' && (
        <div className="space-y-6">
        <form onSubmit={(e) => void handleSaveSettings(e)} className="space-y-6">
          <div className="pv-surface border rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b pv-divider">
              <div>
                <h2 className="font-display text-base font-bold pv-heading">
                  Parameter Bobot Nilai &amp; KKM Kelulusan
                </h2>
                <p className="text-xs pv-text-muted">
                  Perubahan bobot atau KKM langsung memperbarui Nilai Akhir dan Status Kelulusan seluruh {totalSiswa} siswa PKL secara otomatis.
                </p>
              </div>
              <button
                type="submit"
                disabled={savingSettings}
                className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-4 h-4" />
                <span>
                  {savingSettings ? 'Menyimpan...' : 'Simpan Parameter & Jurusan'}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold pv-heading mb-1">
                  Bobot Nilai DU/DI (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={draftBobotDudi}
                  onChange={(e) => {
                    const v = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                    setDraftBobotDudi(v);
                  }}
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm font-mono rounded-xl border pv-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold pv-heading mb-1">
                  Bobot Nilai Sekolah (%)
                </label>
                <input
                  type="number"
                  disabled
                  value={100 - draftBobotDudi}
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm font-mono rounded-xl border pv-input"
                />
                <p className="mt-1 text-[11px] pv-text-muted">
                  Otomatis melengkapi total bobot 100%
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold pv-heading mb-1">
                  Nilai KKM Kelulusan (0–100)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={draftKkm}
                  onChange={(e) =>
                    setDraftKkm(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                  }
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm font-mono rounded-xl border pv-input"
                />
              </div>
            </div>
          </div>

          <div className="pv-surface border rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-base font-bold pv-heading">
                Master Program Keahlian &amp; Sub-Jurusan ({draftPrograms.length})
              </h2>
              <p className="text-xs pv-text-muted">
                Kelola 10 Program Keahlian bawaan atau tambahkan slot jurusan baru secara mandiri.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {draftPrograms.map((prog, idx) => (
                <div
                  key={`${prog.kode}_${idx}`}
                  className="p-4 rounded-xl pv-surface-subtle border space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono text-[11px] font-bold pv-accent-text">
                        {prog.kode}
                      </span>
                      <div className="text-sm font-bold pv-heading break-words">
                        {prog.nama}
                      </div>
                    </div>
                    {draftPrograms.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveProgram(idx)}
                        aria-label={`Hapus ${prog.nama}`}
                        className="p-1.5 rounded-lg pv-btn-ghost text-[var(--pv-danger-text)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="space-y-1">
                    {prog.subJurusan.map((sub) => (
                      <div
                        key={sub}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg pv-surface border text-xs"
                      >
                        <span className="pv-text truncate">{sub}</span>
                        {prog.subJurusan.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSubJurusan(idx, sub)}
                            className="pv-text-muted hover:text-[var(--pv-danger-text)] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      value={subInputs[idx] || ''}
                      onChange={(e) =>
                        setSubInputs((prev) => ({
                          ...prev,
                          [idx]: e.target.value,
                        }))
                      }
                      placeholder="Tambah sub-jurusan..."
                      className="flex-1 min-h-[36px] px-2.5 py-1 text-xs rounded-lg border pv-input"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddSubJurusan(idx)}
                      className="min-h-[36px] px-3 py-1 rounded-lg pv-btn-ghost text-xs font-semibold cursor-pointer"
                    >
                      Tambah
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-4 rounded-xl border pv-divider pv-surface-subtle space-y-3">
              <h3 className="text-xs font-bold pv-heading">
                Slot Tambahan: Program Keahlian Baru
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  value={newProgKode}
                  onChange={(e) => setNewProgKode(e.target.value)}
                  placeholder="Kode (cth: TJKT)"
                  className="min-h-[40px] px-3 py-2 text-xs rounded-xl border pv-input"
                />
                <input
                  type="text"
                  value={newProgNama}
                  onChange={(e) => setNewProgNama(e.target.value)}
                  placeholder="Nama Program Keahlian"
                  className="min-h-[40px] px-3 py-2 text-xs rounded-xl border pv-input"
                />
                <input
                  type="text"
                  value={newProgSubs}
                  onChange={(e) => setNewProgSubs(e.target.value)}
                  placeholder="Sub-jurusan (pisah koma)"
                  className="min-h-[40px] px-3 py-2 text-xs rounded-xl border pv-input"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleAddCustomProgram}
                  className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-accent text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Tambahkan ke Daftar</span>
                </button>
              </div>
            </div>
          </div>
        </form>

        {/* CADANGAN & PEMULIHAN DATABASE TERENKRIPSI */}
        <div className="pv-surface border rounded-2xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b pv-divider">
            <div>
              <h2 className="font-display text-base font-bold pv-heading flex items-center gap-2">
                <KeyRound className="w-4 h-4 pv-accent-text" />
                <span>Cadangan &amp; Pemulihan Database Terenkripsi</span>
              </h2>
              <p className="text-xs pv-text-muted mt-0.5">
                Melindungi data sensitif siswa, mitra DU/DI, dan pengaturan KKM dalam berkas .pvbackup.json terenkripsi AES-256-GCM sebelum impor massal atau arsip berkala.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl pv-surface-subtle border space-y-3">
              <div className="text-xs font-bold pv-heading flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 pv-accent-text" />
                <span>1. Cadangkan Database Terenkripsi</span>
              </div>
              <p className="text-[11px] pv-text-secondary">
                Menyimpan {totalSiswa} siswa PKL, {mitraDudi.length} mitra DU/DI, dan pengaturan bobot/jurusan dalam berkas terkunci kata sandi.
              </p>
              <div>
                <label className="block text-[11px] font-semibold pv-heading mb-1">
                  Kata Sandi Pengunci Cadangan (Min. 6 karakter)
                </label>
                <input
                  type="password"
                  value={backupPassword}
                  onChange={(e) => setBackupPassword(e.target.value)}
                  placeholder="Masukkan kata sandi cadangan..."
                  className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl border pv-input"
                />
              </div>
              <button
                type="button"
                disabled={creatingBackup || backupPassword.length < 6}
                onClick={() => void handleDownloadEncryptedBackup()}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>
                  {creatingBackup
                    ? 'Mengenkripsi Cadangan...'
                    : 'Unduh Cadangan Terenkripsi (.pvbackup.json)'}
                </span>
              </button>
            </div>

            <div className="p-4 rounded-xl pv-surface-subtle border space-y-3">
              <div className="text-xs font-bold pv-heading flex items-center gap-1.5">
                <RotateCcw className="w-3.5 h-3.5 pv-accent-text" />
                <span>2. Pulihkan Cadangan Terenkripsi</span>
              </div>
              <div className="space-y-2.5">
                <label className="block p-3 rounded-xl border border-dashed pv-divider pv-surface cursor-pointer text-xs">
                  <span className="font-semibold pv-heading block truncate">
                    {restoreFile
                      ? restoreFile.name
                      : 'Pilih file cadangan (.pvbackup.json)'}
                  </span>
                  <span className="text-[11px] pv-text-muted">
                    Maksimal 5 MB · Terverifikasi checksum SHA-256
                  </span>
                  <input
                    type="file"
                    accept=".pvbackup.json,.json"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setRestoreFile(f);
                      setConfirmRestoreReplace(false);
                    }}
                    className="sr-only"
                  />
                </label>

                <input
                  type="password"
                  value={restorePassword}
                  onChange={(e) => setRestorePassword(e.target.value)}
                  placeholder="Kata sandi pembuka cadangan..."
                  className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl border pv-input"
                />

                <div className="flex flex-wrap gap-3 text-[11px] pv-text-secondary">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="restoreMode"
                      checked={!restoreReplaceAll}
                      onChange={() => {
                        setRestoreReplaceAll(false);
                        setConfirmRestoreReplace(false);
                      }}
                    />
                    <span>Gabungkan dengan data saat ini</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--pv-danger-text)] font-medium">
                    <input
                      type="radio"
                      name="restoreMode"
                      checked={restoreReplaceAll}
                      onChange={() => {
                        setRestoreReplaceAll(true);
                        setConfirmRestoreReplace(false);
                      }}
                    />
                    <span>Timpa seluruh data saat ini</span>
                  </label>
                </div>

                {restoreReplaceAll && (
                  <label className="flex items-start gap-2 p-2.5 rounded-lg pv-warn-box border text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmRestoreReplace}
                      onChange={(e) =>
                        setConfirmRestoreReplace(e.target.checked)
                      }
                      className="mt-0.5"
                    />
                    <span>
                      Saya yakin mengganti seluruh data siswa &amp; mitra DU/DI saat ini dengan isi cadangan.
                    </span>
                  </label>
                )}

                <button
                  type="button"
                  disabled={
                    restoringBackup ||
                    !restoreFile ||
                    !restorePassword ||
                    (restoreReplaceAll && !confirmRestoreReplace)
                  }
                  onClick={() => void handleRestoreEncryptedBackup()}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl pv-btn-accent text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>
                    {restoringBackup
                      ? 'Mendekripsi & Memulihkan...'
                      : 'Dekripsi & Pulihkan Database'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
        </div>
      )}

      {/* PEMELIHARAAN DATABASE AKHIR PERIODE PKL (KHUSUS ADMIN SEKOLAH) */}
      {isAdmin && actualRole === 'admin' && !isSiswa && (
        <section
          aria-labelledby="heading-pemeliharaan-db"
          className="pv-surface border rounded-2xl p-5 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b pv-divider">
            <div className="min-w-0">
              <h2
                id="heading-pemeliharaan-db"
                className="font-display text-base font-bold pv-heading flex items-center gap-2"
              >
                <ShieldCheck className="w-5 h-5 pv-accent-text shrink-0" />
                <span>Pemeliharaan Database Akhir Periode PKL</span>
              </h2>
              <p className="text-xs pv-text-muted mt-1">
                Unduh cadangan penuh Excel (.xlsx) atau kosongkan transaksi siswa PKL untuk persiapan angkatan berikutnya dengan konfirmasi pengaman berlapis.
              </p>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums pv-text-secondary shrink-0">
              <span className="px-2.5 py-1 rounded-lg pv-surface-subtle border">
                {totalSiswa.toLocaleString('id-ID')} Siswa
              </span>
              <span className="px-2.5 py-1 rounded-lg pv-surface-subtle border">
                {mitraDudi.length.toLocaleString('id-ID')} DU/DI
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
            {/* Aksi 1: Backup Data */}
            <div className="p-4 rounded-xl pv-surface-subtle border flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="text-xs font-bold pv-heading flex items-center gap-1.5">
                  <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Cadangan Database Lengkap (.xlsx)</span>
                </div>
                <p className="text-xs pv-text-secondary leading-relaxed">
                  Mengunduh seluruh isi database terkini (Data Siswa PKL, Data Mitra DU/DI, dan Pengaturan Parameter/Bobot KKM) ke satu berkas Excel bertanggal (<span className="font-mono">Backup_PantauVokasi_{todayLocalISO()}.xlsx</span>).
                </p>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => handleBackupFullExcel(false)}
                  className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Backup Data</span>
                </button>
              </div>
            </div>

            {/* Aksi 2: Reset Data */}
            <div className="p-4 rounded-xl pv-danger-box border flex flex-col justify-between gap-3">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Reset Data Transaksi Siswa PKL</span>
                  </div>
                  <button
                    type="button"
                    disabled={resettingDatabase}
                    onClick={() => setResetModalStage(1)}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>Reset Data</span>
                  </button>
                </div>
                <p className="text-xs leading-relaxed">
                  Keterangan: Fitur Reset Data digunakan untuk mengosongkan seluruh data transaksi siswa PKL ke pengaturan default awal setelah kegiatan PKL tahun berjalan selesai. Data Mitra DU/DI, Daftar Program Keahlian, dan Parameter KKM akan tetap dipertahankan untuk angkatan berikutnya.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* MODAL FORM: TAMBAH / EDIT SISWA PKL (30 ATRIBUT) */}
      {siswaModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setSiswaModalOpen(false)}
        >
          <div
            className="w-full max-w-4xl max-h-[92dvh] pv-surface-elevated border rounded-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b pv-divider flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="font-display text-base font-bold pv-heading">
                  {!editingSiswaId
                    ? 'Tambah Data Siswa PKL Baru'
                    : isAdmin
                      ? 'Edit Data Siswa PKL (30 Atribut)'
                      : isGuru
                        ? 'Pembaruan Guru Pembimbing (Monitoring & Nilai Sekolah)'
                        : 'Validasi Pembimbing DU/DI (Kehadiran & Nilai Industri)'}
                </h2>
                <p className="text-[11px] pv-text-muted">
                  {isAdmin
                    ? 'Alamat DU/DI, kontak HRD, sisa hari magang, % kehadiran, nilai akhir, & status KKM dihitung otomatis.'
                    : isGuru
                      ? 'Anda hanya dapat mengubah kehadiran, monitoring, status laporan/sidang, dan Nilai Sekolah.'
                      : 'Anda hanya dapat memvalidasi kehadiran, catatan monitoring, dan Nilai DU/DI. Data pribadi siswa disensor.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSiswaModalOpen(false)}
                className="p-2 rounded-xl pv-text-muted hover:bg-[var(--pv-surface-subtle)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveSiswa(e)}
              className="flex-1 overflow-y-auto p-5 space-y-5 text-xs"
            >
              {/* Section 1: Identitas & Keahlian */}
              <div className="space-y-3">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider pv-accent-text">
                  1. Identitas &amp; Program Keahlian
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold pv-heading mb-1">No Urut</label>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      disabled={!isAdmin}
                      value={siswaForm.noUrut}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          noUrut: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      NIS / NISN *
                    </label>
                    <input
                      type="text"
                      required
                      disabled={!isAdmin}
                      value={siswaForm.nisNisn}
                      onChange={(e) =>
                        setSiswaForm((p) => ({ ...p, nisNisn: e.target.value }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono disabled:opacity-60"
                      placeholder="Contoh: 0084519011"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">Kelas *</label>
                    <input
                      type="text"
                      required
                      disabled={!isAdmin}
                      value={siswaForm.kelas}
                      onChange={(e) =>
                        setSiswaForm((p) => ({ ...p, kelas: e.target.value }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                      placeholder="Contoh: XII TKR 1"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold pv-heading mb-1">
                      Nama Lengkap Siswa *
                    </label>
                    <input
                      type="text"
                      required
                      disabled={!isAdmin}
                      value={siswaForm.namaSiswa}
                      onChange={(e) =>
                        setSiswaForm((p) => ({ ...p, namaSiswa: e.target.value }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      No. HP / WhatsApp Siswa
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={siswaForm.noHpSiswa}
                      onChange={(e) =>
                        setSiswaForm((p) => ({ ...p, noHpSiswa: e.target.value }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Program Keahlian *
                    </label>
                    <select
                      disabled={!isAdmin}
                      value={siswaForm.programKeahlian}
                      onChange={(e) => handleSelectProgramInForm(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    >
                      {settings.programKeahlianList.map((p) => (
                        <option key={p.kode} value={p.nama}>
                          {p.nama}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Konsentrasi / Sub-Jurusan
                    </label>
                    <select
                      disabled={!isAdmin}
                      value={siswaForm.konsentrasi}
                      onChange={(e) =>
                        setSiswaForm((p) => ({ ...p, konsentrasi: e.target.value }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    >
                      <option value="">-- Pilih Konsentrasi --</option>
                      {activeFormProgramSubs.map((sub) => (
                        <option key={sub} value={sub}>
                          {sub}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Nama &amp; No. HP Orang Tua / Wali
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={siswaForm.kontakOrtu}
                      onChange={(e) =>
                        setSiswaForm((p) => ({ ...p, kontakOrtu: e.target.value }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Penempatan DU/DI (Auto-fill) */}
              <div className="space-y-3 pt-3 border-t pv-divider">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider pv-accent-text">
                  2. Penempatan DU/DI (Relasi Otomatis)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Pilih Mitra Perusahaan / Instansi
                    </label>
                    <select
                      disabled={!isAdmin}
                      value={
                        mitraDudi.some(
                          (d) => d.namaPerusahaan === siswaForm.namaPerusahaan
                        )
                          ? siswaForm.namaPerusahaan
                          : '__custom__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          handleSelectPerusahaanInForm(e.target.value);
                        }
                      }}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    >
                      <option value="__custom__">-- Ketik Manual / Pilih Mitra --</option>
                      {mitraDudi.map((d) => (
                        <option key={d.id} value={d.namaPerusahaan}>
                          {d.kodeDudi} · {d.namaPerusahaan}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Nama Perusahaan / Instansi
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={siswaForm.namaPerusahaan}
                      onChange={(e) =>
                        handleSelectPerusahaanInForm(e.target.value)
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Alamat DU/DI
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={siswaForm.alamatDudi}
                      onChange={(e) =>
                        setSiswaForm((p) => ({ ...p, alamatDudi: e.target.value }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Kontak HRD / PIC DU/DI
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={siswaForm.kontakHrdDudi}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          kontakHrdDudi: e.target.value,
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Pembimbingan & Periode */}
              <div className="space-y-3 pt-3 border-t pv-divider">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider pv-accent-text">
                  3. Pembimbingan &amp; Periode Magang
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Guru Pembimbing Sekolah
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={siswaForm.guruPembimbing}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          guruPembimbing: e.target.value,
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Instruktur Lapangan (DU/DI)
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={siswaForm.instrukturLapangan}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          instrukturLapangan: e.target.value,
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Status PKL
                    </label>
                    <select
                      disabled={!isAdmin}
                      value={siswaForm.statusPkl}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          statusPkl: e.target.value as MasterStatusPkl,
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    >
                      {MASTER_STATUS_PKL_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Tanggal Mulai
                    </label>
                    <input
                      type="date"
                      disabled={!isAdmin}
                      value={siswaForm.tanggalMulai}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          tanggalMulai: e.target.value,
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Tanggal Selesai
                    </label>
                    <input
                      type="date"
                      disabled={!isAdmin}
                      value={siswaForm.tanggalSelesai}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          tanggalSelesai: e.target.value,
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono disabled:opacity-60"
                    />
                  </div>
                  <div className="p-2.5 rounded-xl pv-surface-subtle border flex flex-col justify-center">
                    <span className="text-[11px] pv-text-muted">
                      Sisa Hari Magang (Otomatis)
                    </span>
                    <span className="font-mono font-bold pv-heading tabular-nums">
                      {formLiveSisaHari === null
                        ? '-'
                        : `${formLiveSisaHari} hari`}
                    </span>
                  </div>
                </div>
                {isAdmin && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="block font-semibold pv-text-muted mb-1">
                        UID Akun Siswa (Opsional RBAC)
                      </label>
                      <input
                        type="text"
                        value={siswaForm.siswaUid || ''}
                        onChange={(e) =>
                          setSiswaForm((p) => ({
                            ...p,
                            siswaUid: e.target.value,
                          }))
                        }
                        placeholder="UID Firebase siswa"
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border pv-input font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold pv-text-muted mb-1">
                        UID Guru Pembimbing (Opsional RBAC)
                      </label>
                      <input
                        type="text"
                        value={siswaForm.guruUid || ''}
                        onChange={(e) =>
                          setSiswaForm((p) => ({
                            ...p,
                            guruUid: e.target.value,
                          }))
                        }
                        placeholder="UID Firebase guru"
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border pv-input font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold pv-text-muted mb-1">
                        UID Pembimbing DU/DI (Opsional RBAC)
                      </label>
                      <input
                        type="text"
                        value={siswaForm.dudiUid || ''}
                        onChange={(e) =>
                          setSiswaForm((p) => ({
                            ...p,
                            dudiUid: e.target.value,
                          }))
                        }
                        placeholder="UID Firebase DUDI"
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border pv-input font-mono"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Section 4: Rekap Kehadiran & Monitoring */}
              <div className="space-y-3 pt-3 border-t pv-divider">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider pv-accent-text">
                  4. Rekap Kehadiran &amp; Monitoring
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                  <div>
                    <label className="block font-semibold pv-heading mb-1">Hadir</label>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={siswaForm.hadir}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          hadir: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">Sakit</label>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={siswaForm.sakit}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          sakit: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">Izin</label>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={siswaForm.izin}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          izin: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">Alpa</label>
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      value={siswaForm.alpa}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          alpa: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                    />
                  </div>
                  <div className="p-2.5 rounded-xl pv-surface-subtle border flex flex-col justify-center">
                    <span className="text-[11px] pv-text-muted">% Kehadiran</span>
                    <span className="font-mono font-bold pv-accent-text tabular-nums">
                      {formLiveKehadiran}%
                    </span>
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Tgl Monitoring
                    </label>
                    <input
                      type="date"
                      value={siswaForm.tglMonitoringTerakhir}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          tglMonitoringTerakhir: e.target.value,
                        }))
                      }
                      className="w-full min-h-[40px] px-2.5 py-2 rounded-xl border pv-input font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold pv-heading mb-1">
                    Catatan Masalah / Kendala
                  </label>
                  <textarea
                    rows={2}
                    value={siswaForm.catatanMasalah}
                    onChange={(e) =>
                      setSiswaForm((p) => ({
                        ...p,
                        catatanMasalah: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border pv-input"
                  />
                </div>
              </div>

              {/* Section 5: Evaluasi, Laporan & Nilai */}
              <div className="space-y-3 pt-3 border-t pv-divider">
                <h3 className="font-display text-xs font-bold uppercase tracking-wider pv-accent-text">
                  5. Evaluasi, Laporan &amp; Nilai Akhir
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Status Laporan PKL
                    </label>
                    <select
                      disabled={isDudi}
                      value={siswaForm.statusLaporan}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          statusLaporan: e.target.value as StatusLaporanPkl,
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    >
                      {STATUS_LAPORAN_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Status Sidang / Presentasi
                    </label>
                    <select
                      disabled={isDudi}
                      value={siswaForm.statusSidang}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          statusSidang: e.target.value as StatusSidangPkl,
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    >
                      {STATUS_SIDANG_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Status Sertifikat PKL
                    </label>
                    <select
                      disabled={!isAdmin}
                      value={siswaForm.statusSertifikat}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          statusSertifikat: e.target.value as StatusSertifikatPkl,
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input disabled:opacity-60"
                    >
                      {STATUS_SERTIFIKAT_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Nilai DU/DI (Bobot {settings.bobotDudi}%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      disabled={isGuru}
                      value={siswaForm.nilaiDudi}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          nilaiDudi: Math.min(
                            100,
                            Math.max(0, Number(e.target.value) || 0)
                          ),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Nilai Sekolah (Bobot {settings.bobotSekolah}%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      disabled={isDudi}
                      value={siswaForm.nilaiSekolah}
                      onChange={(e) =>
                        setSiswaForm((p) => ({
                          ...p,
                          nilaiSekolah: Math.min(
                            100,
                            Math.max(0, Number(e.target.value) || 0)
                          ),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono disabled:opacity-60"
                    />
                  </div>
                  <div className="p-2.5 rounded-xl pv-surface-subtle border flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[11px] pv-text-muted">Nilai Akhir</div>
                      <div className="font-mono text-base font-bold pv-heading tabular-nums">
                        {formLiveNilaiAkhir}
                      </div>
                    </div>
                    <div
                      className={`text-xs font-bold ${
                        formLiveKelulusan === 'LULUS'
                          ? 'pv-accent-text'
                          : 'text-[var(--pv-warn-accent)]'
                      }`}
                    >
                      {formLiveKelulusan}
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t pv-divider flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setSiswaModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-ghost text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingSiswa}
                  className="min-h-[42px] px-5 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {savingSiswa ? 'Menyimpan...' : 'Simpan Data Siswa'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL FORM: TAMBAH / EDIT MITRA DU/DI */}
      {dudiModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setDudiModalOpen(false)}
        >
          <div
            className="w-full max-w-2xl max-h-[90dvh] pv-surface-elevated border rounded-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b pv-divider flex items-center justify-between gap-3 shrink-0">
              <h2 className="font-display text-base font-bold pv-heading">
                {editingDudiId
                  ? 'Edit Data Mitra DU/DI'
                  : 'Tambah Mitra DU/DI Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setDudiModalOpen(false)}
                className="p-2 rounded-xl pv-text-muted hover:bg-[var(--pv-surface-subtle)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveDudi(e)}
              className="flex-1 overflow-y-auto p-5 space-y-4 text-xs"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold pv-heading mb-1">No Urut</label>
                  <input
                    type="number"
                    min={1}
                    max={5000}
                    value={dudiForm.noUrut}
                    onChange={(e) =>
                      setDudiForm((p) => ({
                        ...p,
                        noUrut: Math.max(1, Number(e.target.value) || 1),
                      }))
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold pv-heading mb-1">
                    Kode DU/DI *
                  </label>
                  <input
                    type="text"
                    required
                    value={dudiForm.kodeDudi}
                    onChange={(e) =>
                      setDudiForm((p) => ({ ...p, kodeDudi: e.target.value }))
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                    placeholder="Contoh: DU-011"
                  />
                </div>
                <div>
                  <label className="block font-semibold pv-heading mb-1">
                    Kuota Siswa
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={dudiForm.kuotaSiswa}
                    onChange={(e) =>
                      setDudiForm((p) => ({
                        ...p,
                        kuotaSiswa: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold pv-heading mb-1">
                  Nama Perusahaan / Instansi *
                </label>
                <input
                  type="text"
                  required
                  value={dudiForm.namaPerusahaan}
                  onChange={(e) =>
                    setDudiForm((p) => ({
                      ...p,
                      namaPerusahaan: e.target.value,
                    }))
                  }
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
                />
              </div>

              <div>
                <label className="block font-semibold pv-heading mb-1">
                  Program Keahlian Relevan
                </label>
                <select
                  value={dudiForm.programKeahlianRelevan}
                  onChange={(e) =>
                    setDudiForm((p) => ({
                      ...p,
                      programKeahlianRelevan: e.target.value,
                    }))
                  }
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
                >
                  {settings.programKeahlianList.map((p) => (
                    <option key={p.kode} value={p.nama}>
                      {p.nama}
                    </option>
                  ))}
                  <option value="Lintas Program Keahlian">
                    Lintas Program Keahlian
                  </option>
                </select>
              </div>

              <div>
                <label className="block font-semibold pv-heading mb-1">
                  Alamat Lengkap
                </label>
                <input
                  type="text"
                  value={dudiForm.alamatLengkap}
                  onChange={(e) =>
                    setDudiForm((p) => ({
                      ...p,
                      alamatLengkap: e.target.value,
                    }))
                  }
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold pv-heading mb-1">
                    Kota / Kabupaten
                  </label>
                  <input
                    type="text"
                    value={dudiForm.kotaKabupaten}
                    onChange={(e) =>
                      setDudiForm((p) => ({
                        ...p,
                        kotaKabupaten: e.target.value,
                      }))
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
                  />
                </div>
                <div>
                  <label className="block font-semibold pv-heading mb-1">
                    Nama Pimpinan / HRD
                  </label>
                  <input
                    type="text"
                    value={dudiForm.namaPimpinanHrd}
                    onChange={(e) =>
                      setDudiForm((p) => ({
                        ...p,
                        namaPimpinanHrd: e.target.value,
                      }))
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
                  />
                </div>
                <div>
                  <label className="block font-semibold pv-heading mb-1">
                    No. HP / Telp PIC
                  </label>
                  <input
                    type="text"
                    value={dudiForm.noTelpPic}
                    onChange={(e) =>
                      setDudiForm((p) => ({ ...p, noTelpPic: e.target.value }))
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl pv-surface-subtle border space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold pv-heading flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 pv-accent-text shrink-0" />
                      <span>Titik Koordinat GPS &amp; Geofencing Presensi</span>
                    </div>
                    <p className="text-[11px] pv-text-muted mt-0.5">
                      Digunakan untuk mengunci radius jarak saat siswa melakukan Absen Masuk &amp; Pulang.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setDudiMapPickerOpen(true)}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl pv-btn-ghost border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Crosshair className="w-3.5 h-3.5 pv-accent-text shrink-0" />
                      <span>Pilih di Peta</span>
                    </button>
                    <button
                      type="button"
                      disabled={capturingGps}
                      onClick={handleCaptureCurrentDudiGps}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>{capturingGps ? 'Mengambil GPS...' : 'Ambil Titik Lokasi Saat Ini'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Latitude (-90 s.d. 90)
                    </label>
                    <input
                      type="number"
                      step="0.000001"
                      min={-90}
                      max={90}
                      value={dudiForm.latitude ?? ''}
                      onChange={(e) =>
                        setDudiForm((p) => ({
                          ...p,
                          latitude:
                            e.target.value === '' ? null : Number(e.target.value),
                        }))
                      }
                      placeholder="-7.216540"
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Longitude (-180 s.d. 180)
                    </label>
                    <input
                      type="number"
                      step="0.000001"
                      min={-180}
                      max={180}
                      value={dudiForm.longitude ?? ''}
                      onChange={(e) =>
                        setDudiForm((p) => ({
                          ...p,
                          longitude:
                            e.target.value === '' ? null : Number(e.target.value),
                        }))
                      }
                      placeholder="107.901230"
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold pv-heading mb-1">
                      Radius Toleransi (meter)
                    </label>
                    <input
                      type="number"
                      min={10}
                      max={5000}
                      value={dudiForm.radiusToleransiMeter ?? DEFAULT_RADIUS_TOLERANSI_METER}
                      onChange={(e) =>
                        setDudiForm((p) => ({
                          ...p,
                          radiusToleransiMeter: Math.min(
                            5000,
                            Math.max(10, Number(e.target.value) || DEFAULT_RADIUS_TOLERANSI_METER)
                          ),
                        }))
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input font-mono"
                    />
                  </div>
                </div>

                {(dudiGpsStatus || buildSafeGoogleMapsUrl(dudiForm.latitude, dudiForm.longitude)) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="pv-text-secondary">{dudiGpsStatus}</span>
                    {buildSafeGoogleMapsUrl(dudiForm.latitude, dudiForm.longitude) && (
                      <a
                        href={buildSafeGoogleMapsUrl(dudiForm.latitude, dudiForm.longitude) || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="pv-accent-text font-semibold underline"
                      >
                        Buka Pratinjau di Google Maps
                      </a>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold pv-text-muted mb-1">
                  UID Akun Pembimbing DU/DI (Opsional RBAC)
                </label>
                <input
                  type="text"
                  value={dudiForm.dudiUid || ''}
                  onChange={(e) =>
                    setDudiForm((p) => ({ ...p, dudiUid: e.target.value }))
                  }
                  placeholder="UID Firebase akun pembimbing industri"
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border pv-input font-mono"
                />
              </div>

              <div className="pt-3 border-t pv-divider flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setDudiModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-ghost text-xs font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingDudi}
                  className="min-h-[42px] px-5 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingDudi ? 'Menyimpan...' : 'Simpan Mitra DU/DI'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL KONFIRMASI BERLAPIS 2 TAHAP: RESET DATA AKHIR PERIODE PKL */}
      {isAdmin && actualRole === 'admin' && resetModalStage === 1 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-reset-stage-1-title"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setResetModalStage(null)}
        >
          <div
            className="w-full max-w-lg pv-surface-elevated border rounded-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b pv-divider flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl pv-warn-box border flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <h3
                  id="modal-reset-stage-1-title"
                  className="font-display text-sm sm:text-base font-bold pv-heading"
                >
                  Tahap 1: Peringatan &amp; Anjuran Backup Data
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setResetModalStage(null)}
                aria-label="Tutup dialog"
                className="p-1.5 rounded-lg pv-btn-ghost cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-4 rounded-xl pv-warn-box border leading-relaxed font-medium">
                Peringatan! Seluruh data siswa, kehadiran, dan penilaian PKL pada periode ini akan dihapus permanen untuk persiapan angkatan baru. Harap lakukan Backup Data terlebih dahulu sebelum melanjutkan.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-3 rounded-xl pv-danger-box border space-y-1">
                  <div className="font-bold">Akan Dikosongkan:</div>
                  <div className="leading-relaxed">
                    • {totalSiswa.toLocaleString('id-ID')} Data Siswa PKL, kehadiran, monitoring, laporan, sidang, sertifikat, &amp; nilai.
                  </div>
                </div>
                <div className="p-3 rounded-xl pv-accent-soft border space-y-1">
                  <div className="font-bold">Tetap Dipertahankan:</div>
                  <div className="leading-relaxed">
                    • {mitraDudi.length.toLocaleString('id-ID')} Mitra DU/DI (Terisi kembali ke 0), {settings.programKeahlianList.length} Program Keahlian, &amp; Parameter KKM.
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t pv-divider flex flex-col sm:flex-row sm:items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResetModalStage(null)}
                  className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-ghost text-xs font-semibold cursor-pointer order-3 sm:order-1"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => setResetModalStage(2)}
                  className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-ghost text-xs font-semibold cursor-pointer order-2"
                >
                  Lanjut Tanpa Backup
                </button>
                <button
                  type="button"
                  onClick={() => handleBackupFullExcel(true)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm cursor-pointer order-1 sm:order-3"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>Backup Data Sekarang</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isAdmin && actualRole === 'admin' && resetModalStage === 2 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-reset-stage-2-title"
          className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => {
            if (!resettingDatabase) setResetModalStage(null);
          }}
        >
          <div
            className="w-full max-w-md pv-surface-elevated border rounded-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b pv-divider flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl pv-danger-box border flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <h3
                  id="modal-reset-stage-2-title"
                  className="font-display text-sm sm:text-base font-bold pv-heading"
                >
                  Tahap 2: Konfirmasi Akhir Reset Data
                </h3>
              </div>
              <button
                type="button"
                disabled={resettingDatabase}
                onClick={() => setResetModalStage(null)}
                aria-label="Tutup dialog"
                className="p-1.5 rounded-lg pv-btn-ghost disabled:opacity-50 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <p className="text-sm font-bold pv-heading leading-relaxed">
                Apakah benar Anda akan mereset data?
              </p>
              <p className="text-xs pv-text-secondary leading-relaxed">
                Proses ini akan menghapus permanen seluruh data transaksi siswa PKL pada periode aktif dan mengembalikan kapasitas siswa menjadi {settings.kapasitasSiswa.toLocaleString('id-ID')}. Data Mitra DU/DI, Daftar Program Keahlian, dan Parameter KKM tidak akan dihapus.
              </p>

              <div className="pt-2 border-t pv-divider flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={resettingDatabase}
                  onClick={() => setResetModalStage(null)}
                  className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-ghost text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={resettingDatabase}
                  onClick={() => void handleExecutePeriodReset()}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm disabled:opacity-60 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>{resettingDatabase ? 'Mereset Data...' : 'Ya'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <InFrameLocationPickerModal
        open={dudiMapPickerOpen}
        onClose={() => setDudiMapPickerOpen(false)}
        initialCoords={
          isValidCoordinates(dudiForm.latitude, dudiForm.longitude)
            ? {
                lat: Number(dudiForm.latitude),
                lng: Number(dudiForm.longitude),
              }
            : null
        }
        onConfirm={(picked) => {
          setDudiForm((p) => ({
            ...p,
            latitude: picked.lat,
            longitude: picked.lng,
            radiusToleransiMeter:
              p.radiusToleransiMeter || DEFAULT_RADIUS_TOLERANSI_METER,
          }));
          setDudiGpsStatus(
            `Titik lokasi DU/DI dipilih di peta (${picked.lat.toFixed(6)}, ${picked.lng.toFixed(6)}).`
          );
        }}
      />
    </div>
  );
}
