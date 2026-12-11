import type {
  MasterSiswaComputed,
  MasterSiswaPKL,
  MasterStatusPkl,
  MitraDudi,
  MitraDudiComputed,
  PklSettings,
  ProgramKeahlianItem,
  RekapProgramRow,
  StatusLaporanPkl,
  StatusSertifikatPkl,
  StatusSidangPkl,
} from '../types/pkl';
import { todayLocalISO } from './pklService';

export const MAX_SISWA_CAPACITY = 1000;
export const MAX_DUDI_CAPACITY = 250;

export const MASTER_STATUS_PKL_OPTIONS: MasterStatusPkl[] = [
  'Persiapan',
  'Sedang Berjalan',
  'Selesai',
  'Mengundurkan Diri / Pindah',
];

export const STATUS_LAPORAN_OPTIONS: StatusLaporanPkl[] = [
  'Belum Mengumpulkan',
  'Revisi',
  'Sudah ACC',
];

export const STATUS_SIDANG_OPTIONS: StatusSidangPkl[] = [
  'Belum Sidang',
  'Sudah Sidang',
];

export const STATUS_SERTIFIKAT_OPTIONS: StatusSertifikatPkl[] = [
  'Belum Terbit',
  'Proses Cetak',
  'Sudah Diterima Siswa',
];

export const DEFAULT_PROGRAM_KEAHLIAN: ProgramKeahlianItem[] = [
  {
    kode: 'TKR',
    nama: 'TKR (Teknik Kendaraan Ringan)',
    subJurusan: [
      'Teknik Kendaraan Ringan Otomotif',
      'Sistem Kelistrikan & Injeksi',
      'Perawatan Chassis & Pemindah Tenaga',
    ],
  },
  {
    kode: 'DKV',
    nama: 'DKV (Desain Komunikasi Visual)',
    subJurusan: [
      'Desain Grafis & Branding',
      'Animasi & Motion Graphic',
      'Fotografi & Videografi Komersial',
    ],
  },
  {
    kode: 'TPM',
    nama: 'TPM (Teknik Pemesinan)',
    subJurusan: [
      'Pemesinan CNC & CAD/CAM',
      'Bubut & Frais Presisi',
      'Fabrikasi & Manufaktur Logam',
    ],
  },
  {
    kode: 'GP',
    nama: 'GP (Geologi Pertambangan)',
    subJurusan: [
      'Eksplorasi Sumber Daya Mineral',
      'Pemetaan Geologi & Survei Tambang',
      'Geoteknik & Analisis Batuan',
    ],
  },
  {
    kode: 'TITL',
    nama: 'TITL (Teknik Instalasi Tenaga Listrik)',
    subJurusan: [
      'Instalasi Penerangan & Tenaga',
      'Otomasi Industri & PLC',
      'Perawatan Panel Distribusi',
    ],
  },
  {
    kode: 'PSPT',
    nama: 'PSPT (Produksi & Siaran Program Televisi)',
    subJurusan: [
      'Penyutradaraan & Tata Kamera',
      'Editing Video & Pascaproduksi',
      'Penyiaran & Manajemen Produksi',
    ],
  },
  {
    kode: 'Farmasi Industri',
    nama: 'Farmasi Industri',
    subJurusan: [
      'Produksi Sediaan Farmasi',
      'Quality Control & Lab Farmasi',
      'Pengemasan & CPOB Industri',
    ],
  },
  {
    kode: 'DPIB',
    nama: 'DPIB (Desain Pemodelan & Informasi Bangunan)',
    subJurusan: [
      'Arsitektur CAD & BIM 3D',
      'Estimasi Biaya Konstruksi (RAB)',
      'Desain Interior & Struktur Bangunan',
    ],
  },
  {
    kode: 'Logistik',
    nama: 'Logistik',
    subJurusan: [
      'Manajemen Pergudangan (WMS)',
      'Distribusi & Rantai Pasok',
      'Administrasi Ekspor-Impor & Kargo',
    ],
  },
  {
    kode: 'Teknik Elektronika',
    nama: 'Teknik Elektronika',
    subJurusan: [
      'Teknik Elektronika Industri',
      'Sistem Mikrokontroler & IoT',
      'Instrumentasi & Otomasi Robotik',
    ],
  },
];

export const DEFAULT_ASPEK_NILAI = {
  disiplin: 20,
  kompetensi: 30,
  kerjasama: 15,
  inisiatif: 15,
  laporan: 20,
};

export const DEFAULT_KOP_SURAT = {
  namaSekolah: 'SMK VOKASI UNGGUL NUSANTARA',
  subJudul: 'PEMERINTAH PROVINSI JAWA BARAT · DINAS PENDIDIKAN',
  alamatSekolah: 'Jl. Pendidikan Vokasi No. 108, Bandung, Jawa Barat 40123',
  kontakSekolah: 'Telp. (022) 7201-889 · Email: pokjapkl@smkvokasi.sch.id',
  kotaTerbit: 'Bandung',
  kepalaSekolah: 'Drs. Ahmad Hidayat, M.Pd.',
  nipKepalaSekolah: '196905121995121003',
  ketuaPokjaPkl: 'Hendra Wijaya, S.Kom., M.T.',
  nipKetuaPokja: '198403182010011009',
  prefixNomorSurat: '421.5/PKL-SMK/2026',
  prefixNomorSertifikat: 'SERT/PKL-VOK/2026',
  logoDataUrl: '',
  logoProvinsiDataUrl: '',
  ttdDataUrl: '',
};

export const DEFAULT_GELOMBANG_LIST = [
  {
    id: 'gel_1',
    nama: 'Gelombang 1 (Semester Ganjil)',
    tanggalMulai: '2026-07-15',
    tanggalSelesai: '2026-12-15',
    aktif: true,
  },
  {
    id: 'gel_2',
    nama: 'Gelombang 2 (Semester Genap)',
    tanggalMulai: '2027-01-05',
    tanggalSelesai: '2027-06-05',
    aktif: false,
  },
];

export const DEFAULT_PKL_SETTINGS: PklSettings = {
  updatedByUid: 'system',
  bobotDudi: 60,
  bobotSekolah: 40,
  nilaiKkm: 75,
  kapasitasSiswa: MAX_SISWA_CAPACITY,
  kapasitasDudi: MAX_DUDI_CAPACITY,
  programKeahlianList: DEFAULT_PROGRAM_KEAHLIAN,
  tahunAjaran: '2026/2027',
  gelombangList: DEFAULT_GELOMBANG_LIST,
  aspekNilai: DEFAULT_ASPEK_NILAI,
  kopSurat: DEFAULT_KOP_SURAT,
};

export function parseLocalDate(isoDate: string): Date | null {
  const clean = (isoDate || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clean);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(year, month - 1, day);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

export function computeSisaHariMagang(
  tanggalSelesai: string,
  refDate: Date = new Date()
): number | null {
  const end = parseLocalDate(tanggalSelesai);
  if (!end) return null;
  const todayMidnight = new Date(
    refDate.getFullYear(),
    refDate.getMonth(),
    refDate.getDate()
  );
  return Math.round((end.getTime() - todayMidnight.getTime()) / 86400000);
}

export function computePersentaseKehadiran(
  hadir: number,
  sakit: number,
  izin: number,
  alpa: number
): number {
  const h = Math.max(0, Number(hadir) || 0);
  const s = Math.max(0, Number(sakit) || 0);
  const i = Math.max(0, Number(izin) || 0);
  const a = Math.max(0, Number(alpa) || 0);
  const total = h + s + i + a;
  if (total === 0) return 0;
  return Number(((h / total) * 100).toFixed(1));
}

export function computeNilaiAkhirMaster(
  nilaiDudi: number,
  nilaiSekolah: number,
  settings: Pick<PklSettings, 'bobotDudi' | 'bobotSekolah'>
): number {
  const d = Math.min(100, Math.max(0, Number(nilaiDudi) || 0));
  const s = Math.min(100, Math.max(0, Number(nilaiSekolah) || 0));
  const bd = Number(settings.bobotDudi) || 0;
  const bs = Number(settings.bobotSekolah) || 0;
  return Number((((d * bd) + (s * bs)) / 100).toFixed(1));
}

export function computeStatusKelulusan(
  nilaiAkhir: number,
  nilaiKkm: number
): 'LULUS' | 'BELUM LULUS' {
  return nilaiAkhir >= nilaiKkm ? 'LULUS' : 'BELUM LULUS';
}

export function enrichMasterSiswa(
  rows: MasterSiswaPKL[],
  settings: PklSettings
): MasterSiswaComputed[] {
  const now = new Date();
  return rows.map((row) => {
    const sisaHariMagang = computeSisaHariMagang(row.tanggalSelesai, now);
    const persentaseKehadiran = computePersentaseKehadiran(
      row.hadir,
      row.sakit,
      row.izin,
      row.alpa
    );
    const nilaiAkhir = computeNilaiAkhirMaster(row.nilaiDudi, row.nilaiSekolah, settings);
    const statusKelulusan = computeStatusKelulusan(nilaiAkhir, settings.nilaiKkm);
    return {
      ...row,
      sisaHariMagang,
      persentaseKehadiran,
      nilaiAkhir,
      statusKelulusan,
    };
  });
}

export function enrichMitraDudi(
  dudiList: MitraDudi[],
  siswaList: MasterSiswaPKL[]
): MitraDudiComputed[] {
  const activeCountByCompany = new Map<string, number>();
  for (const s of siswaList) {
    if (s.statusPkl !== 'Sedang Berjalan') continue;
    const key = (s.namaPerusahaan || '').trim().toLowerCase();
    if (!key) continue;
    activeCountByCompany.set(key, (activeCountByCompany.get(key) || 0) + 1);
  }
  return dudiList.map((d) => {
    const key = (d.namaPerusahaan || '').trim().toLowerCase();
    const terisi = activeCountByCompany.get(key) || 0;
    const sisaKuota = d.kuotaSiswa - terisi;
    return {
      ...d,
      terisi,
      sisaKuota,
    };
  });
}

export function computeRekapPerProgram(
  siswaRows: MasterSiswaComputed[],
  programs: ProgramKeahlianItem[]
): RekapProgramRow[] {
  const map = new Map<string, RekapProgramRow>();

  for (const prog of programs) {
    map.set(prog.nama.toLowerCase(), {
      programKeahlian: prog.nama,
      kode: prog.kode,
      totalSiswa: 0,
      persiapan: 0,
      sedangBerjalan: 0,
      selesai: 0,
      laporanAcc: 0,
      sudahSidang: 0,
      lulusKkm: 0,
    });
  }

  for (const row of siswaRows) {
    const rawName = (row.programKeahlian || 'Lainnya').trim();
    const key = rawName.toLowerCase();
    let bucket = map.get(key);
    if (!bucket) {
      // Also try matching by prefix/kode if user typed e.g. "TKR"
      const matched = programs.find(
        (p) =>
          p.kode.toLowerCase() === key ||
          p.nama.toLowerCase().startsWith(`${key} `)
      );
      if (matched) {
        bucket = map.get(matched.nama.toLowerCase());
      }
    }
    if (!bucket) {
      bucket = {
        programKeahlian: rawName,
        kode: rawName.slice(0, 8).toUpperCase(),
        totalSiswa: 0,
        persiapan: 0,
        sedangBerjalan: 0,
        selesai: 0,
        laporanAcc: 0,
        sudahSidang: 0,
        lulusKkm: 0,
      };
      map.set(key, bucket);
    }

    bucket.totalSiswa += 1;
    if (row.statusPkl === 'Persiapan') bucket.persiapan += 1;
    if (row.statusPkl === 'Sedang Berjalan') bucket.sedangBerjalan += 1;
    if (row.statusPkl === 'Selesai') bucket.selesai += 1;
    if (row.statusLaporan === 'Sudah ACC') bucket.laporanAcc += 1;
    if (row.statusSidang === 'Sudah Sidang') bucket.sudahSidang += 1;
    if (row.statusKelulusan === 'LULUS') bucket.lulusKkm += 1;
  }

  return Array.from(map.values());
}

export function buildSampleMitraDudi(adminUid: string): Omit<MitraDudi, 'id' | 'createdAt' | 'updatedAt'>[] {
  return [
    {
      adminUid,
      dudiUid: 'dudi_astra_02',
      noUrut: 1,
      kodeDudi: 'DU-001',
      namaPerusahaan: 'PT Autotronic Presisi Mandiri',
      programKeahlianRelevan: 'TKR (Teknik Kendaraan Ringan)',
      alamatLengkap: 'Jl. Jababeka Raya Blok F-12, Cikarang',
      kotaKabupaten: 'Kab. Bekasi',
      namaPimpinanHrd: 'Dimas Hartono',
      noTelpPic: '0812-2100-4401',
      kuotaSiswa: 16,
      latitude: -6.288942,
      longitude: 107.145631,
      radiusToleransiMeter: 100,
    },
    {
      adminUid,
      dudiUid: '',
      noUrut: 2,
      kodeDudi: 'DU-002',
      namaPerusahaan: 'Studio Kreasi Nusantara',
      programKeahlianRelevan: 'DKV (Desain Komunikasi Visual)',
      alamatLengkap: 'Jl. Riau No. 114, Citarum',
      kotaKabupaten: 'Kota Bandung',
      namaPimpinanHrd: 'Nadia Putri',
      noTelpPic: '0813-2201-7788',
      kuotaSiswa: 10,
      latitude: -6.907342,
      longitude: 107.619415,
      radiusToleransiMeter: 100,
    },
    {
      adminUid,
      dudiUid: '',
      noUrut: 3,
      kodeDudi: 'DU-003',
      namaPerusahaan: 'PT Presisi Logam Dirgantara',
      programKeahlianRelevan: 'TPM (Teknik Pemesinan)',
      alamatLengkap: 'Kawasan Industri KIIC Lot C-5',
      kotaKabupaten: 'Kab. Karawang',
      namaPimpinanHrd: 'Agus Santoso',
      noTelpPic: '0815-7700-3321',
      kuotaSiswa: 14,
      latitude: -6.345218,
      longitude: 107.281411,
      radiusToleransiMeter: 100,
    },
    {
      adminUid,
      dudiUid: '',
      noUrut: 4,
      kodeDudi: 'DU-004',
      namaPerusahaan: 'PT GeoMineral Nusantara',
      programKeahlianRelevan: 'GP (Geologi Pertambangan)',
      alamatLengkap: 'Jl. Soekarno-Hatta KM 12',
      kotaKabupaten: 'Kota Balikpapan',
      namaPimpinanHrd: 'Ir. Bagus Prakoso',
      noTelpPic: '0811-5400-8890',
      kuotaSiswa: 8,
      latitude: -1.169542,
      longitude: 116.866912,
      radiusToleransiMeter: 100,
    },
    {
      adminUid,
      dudiUid: '',
      noUrut: 5,
      kodeDudi: 'DU-005',
      namaPerusahaan: 'PT Daya Energi Panelindo',
      programKeahlianRelevan: 'TITL (Teknik Instalasi Tenaga Listrik)',
      alamatLengkap: 'Jl. Raya Bogor KM 28, Cimanggis',
      kotaKabupaten: 'Kota Depok',
      namaPimpinanHrd: 'Rahmat Hidayat',
      noTelpPic: '0812-8900-1120',
      kuotaSiswa: 12,
      latitude: -6.369421,
      longitude: 106.866312,
      radiusToleransiMeter: 100,
    },
    {
      adminUid,
      dudiUid: '',
      noUrut: 6,
      kodeDudi: 'DU-006',
      namaPerusahaan: 'Lensa Cipta Broadcast TV',
      programKeahlianRelevan: 'PSPT (Produksi & Siaran Program Televisi)',
      alamatLengkap: 'Jl. Asia Afrika No. 65',
      kotaKabupaten: 'Kota Bandung',
      namaPimpinanHrd: 'Salsa Kirana',
      noTelpPic: '0818-0922-5541',
      kuotaSiswa: 8,
      latitude: -6.921145,
      longitude: 107.609812,
      radiusToleransiMeter: 100,
    },
    {
      adminUid,
      dudiUid: '',
      noUrut: 7,
      kodeDudi: 'DU-007',
      namaPerusahaan: 'PT Farma Medika Sentosa',
      programKeahlianRelevan: 'Farmasi Industri',
      alamatLengkap: 'Kawasan Industri Padalarang Kav. 9',
      kotaKabupaten: 'Kab. Bandung Barat',
      namaPimpinanHrd: 'Apt. Rina Kusuma',
      noTelpPic: '0812-2345-9910',
      kuotaSiswa: 12,
      latitude: -6.842711,
      longitude: 107.479214,
      radiusToleransiMeter: 100,
    },
    {
      adminUid,
      dudiUid: '',
      noUrut: 8,
      kodeDudi: 'DU-008',
      namaPerusahaan: 'CV Karya Konstruksi BIM',
      programKeahlianRelevan: 'DPIB (Desain Pemodelan & Informasi Bangunan)',
      alamatLengkap: 'Jl. Setiabudi No. 201',
      kotaKabupaten: 'Kota Bandung',
      namaPimpinanHrd: 'Arif Budiman, S.T.',
      noTelpPic: '0817-6620-3100',
      kuotaSiswa: 10,
      latitude: -6.863912,
      longitude: 107.594128,
      radiusToleransiMeter: 100,
    },
    {
      adminUid,
      dudiUid: '',
      noUrut: 9,
      kodeDudi: 'DU-009',
      namaPerusahaan: 'PT TransCargo Rantai Pasok',
      programKeahlianRelevan: 'Logistik',
      alamatLengkap: 'Jl. Yos Sudarso Kav. 88, Tanjung Priok',
      kotaKabupaten: 'Jakarta Utara',
      namaPimpinanHrd: 'Bima Wijaya',
      noTelpPic: '0812-9004-7112',
      kuotaSiswa: 15,
      latitude: -6.122845,
      longitude: 106.892412,
      radiusToleransiMeter: 100,
    },
    {
      adminUid,
      dudiUid: '',
      noUrut: 10,
      kodeDudi: 'DU-010',
      namaPerusahaan: 'PT MikroKontrol Otomasi',
      programKeahlianRelevan: 'Teknik Elektronika',
      alamatLengkap: 'Jl. Mohammad Toha No. 310',
      kotaKabupaten: 'Kota Bandung',
      namaPimpinanHrd: 'Teguh Prasetyo',
      noTelpPic: '0813-9110-6500',
      kuotaSiswa: 12,
      latitude: -6.952418,
      longitude: 107.611942,
      radiusToleransiMeter: 100,
    },
    {
      adminUid,
      dudiUid: 'dudi_telkom_01',
      noUrut: 11,
      kodeDudi: 'DU-011',
      namaPerusahaan: 'PT NusaTech Digital Solusi',
      programKeahlianRelevan: 'Teknik Elektronika',
      alamatLengkap: 'Jl. Japati No. 14, Coblong',
      kotaKabupaten: 'Kota Bandung',
      namaPimpinanHrd: 'Raka Permana',
      noTelpPic: '0812-2040-8811',
      kuotaSiswa: 12,
      latitude: -6.898142,
      longitude: 107.618911,
      radiusToleransiMeter: 100,
    },
  ];
}

export function buildSampleMasterSiswa(
  adminUid: string,
  refDate: Date = new Date()
): Omit<MasterSiswaPKL, 'id' | 'createdAt' | 'updatedAt'>[] {
  const today = todayLocalISO(refDate);
  const plus45 = todayLocalISO(new Date(refDate.getTime() + 45 * 86400000));
  const plus75 = todayLocalISO(new Date(refDate.getTime() + 75 * 86400000));
  const minus60 = todayLocalISO(new Date(refDate.getTime() - 60 * 86400000));
  const minus5 = todayLocalISO(new Date(refDate.getTime() - 5 * 86400000));

  return [
    {
      adminUid,
      siswaUid: 'siswa_bagas_03',
      guruUid: 'guru_siti_02',
      dudiUid: 'dudi_astra_02',
      noUrut: 1,
      nisNisn: '0084519001',
      namaSiswa: 'Bagas Saputra',
      kelas: 'XII TKR 1',
      programKeahlian: 'TKR (Teknik Kendaraan Ringan)',
      konsentrasi: 'Sistem Kelistrikan & Injeksi',
      noHpSiswa: '0812-3401-1001',
      kontakOrtu: 'Budi Saputra (0812-3401-9001)',
      namaPerusahaan: 'PT Autotronic Presisi Mandiri',
      alamatDudi: 'Jl. Jababeka Raya Blok F-12, Cikarang, Kab. Bekasi',
      kontakHrdDudi: 'Dimas Hartono · 0812-2100-4401',
      guruPembimbing: 'Siti Rahmawati, S.Pd.',
      instrukturLapangan: 'Dimas Hartono',
      tanggalMulai: minus60,
      tanggalSelesai: plus45,
      statusPkl: 'Sedang Berjalan',
      hadir: 44,
      sakit: 1,
      izin: 1,
      alpa: 0,
      tglMonitoringTerakhir: today,
      catatanMasalah: 'Disiplin bengkel sangat baik, menguasai scanner OBD-II.',
      statusLaporan: 'Sudah ACC',
      statusSidang: 'Belum Sidang',
      nilaiDudi: 89,
      nilaiSekolah: 86,
      statusSertifikat: 'Belum Terbit',
    },
    {
      adminUid,
      siswaUid: '',
      guruUid: 'guru_hendra_01',
      dudiUid: '',
      noUrut: 2,
      nisNisn: '0084519002',
      namaSiswa: 'Nabila Azzahra',
      kelas: 'XII DKV 2',
      programKeahlian: 'DKV (Desain Komunikasi Visual)',
      konsentrasi: 'Desain Grafis & Branding',
      noHpSiswa: '0813-4502-2002',
      kontakOrtu: 'Rina Azzahra (0813-4502-9002)',
      namaPerusahaan: 'Studio Kreasi Nusantara',
      alamatDudi: 'Jl. Riau No. 114, Citarum, Kota Bandung',
      kontakHrdDudi: 'Nadia Putri · 0813-2201-7788',
      guruPembimbing: 'Hendra Wijaya, S.Kom., M.T.',
      instrukturLapangan: 'Nadia Putri',
      tanggalMulai: minus60,
      tanggalSelesai: minus5,
      statusPkl: 'Selesai',
      hadir: 52,
      sakit: 0,
      izin: 1,
      alpa: 0,
      tglMonitoringTerakhir: minus5,
      catatanMasalah: 'Portofolio branding selesai tepat waktu.',
      statusLaporan: 'Sudah ACC',
      statusSidang: 'Sudah Sidang',
      nilaiDudi: 92,
      nilaiSekolah: 88,
      statusSertifikat: 'Sudah Diterima Siswa',
    },
    {
      adminUid,
      siswaUid: '',
      guruUid: 'guru_siti_02',
      dudiUid: '',
      noUrut: 3,
      nisNisn: '0084519003',
      namaSiswa: 'Fajar Nugroho',
      kelas: 'XII TPM 1',
      programKeahlian: 'TPM (Teknik Pemesinan)',
      konsentrasi: 'Pemesinan CNC & CAD/CAM',
      noHpSiswa: '0815-6100-3003',
      kontakOrtu: 'Slamet Nugroho (0815-6100-9003)',
      namaPerusahaan: 'PT Presisi Logam Dirgantara',
      alamatDudi: 'Kawasan Industri KIIC Lot C-5, Kab. Karawang',
      kontakHrdDudi: 'Agus Santoso · 0815-7700-3321',
      guruPembimbing: 'Siti Rahmawati, S.Pd.',
      instrukturLapangan: 'Agus Santoso',
      tanggalMulai: minus60,
      tanggalSelesai: plus75,
      statusPkl: 'Sedang Berjalan',
      hadir: 42,
      sakit: 2,
      izin: 0,
      alpa: 0,
      tglMonitoringTerakhir: today,
      catatanMasalah: 'Perlu pendampingan setup koordinat G-Code 3-axis.',
      statusLaporan: 'Revisi',
      statusSidang: 'Belum Sidang',
      nilaiDudi: 84,
      nilaiSekolah: 80,
      statusSertifikat: 'Belum Terbit',
    },
    {
      adminUid,
      siswaUid: '',
      guruUid: '',
      dudiUid: '',
      noUrut: 4,
      nisNisn: '0084519004',
      namaSiswa: 'Rizal Mahendra',
      kelas: 'XII GP 1',
      programKeahlian: 'GP (Geologi Pertambangan)',
      konsentrasi: 'Pemetaan Geologi & Survei Tambang',
      noHpSiswa: '0811-9004-4004',
      kontakOrtu: 'Haryo Mahendra (0811-9004-9004)',
      namaPerusahaan: 'PT GeoMineral Nusantara',
      alamatDudi: 'Jl. Soekarno-Hatta KM 12, Kota Balikpapan',
      kontakHrdDudi: 'Ir. Bagus Prakoso · 0811-5400-8890',
      guruPembimbing: 'Dedi Kurniawan, S.T.',
      instrukturLapangan: 'Ir. Bagus Prakoso',
      tanggalMulai: plus45,
      tanggalSelesai: plus75,
      statusPkl: 'Persiapan',
      hadir: 0,
      sakit: 0,
      izin: 0,
      alpa: 0,
      tglMonitoringTerakhir: today,
      catatanMasalah: 'Menunggu jadwal keberangkatan & kelengkapan APD K3.',
      statusLaporan: 'Belum Mengumpulkan',
      statusSidang: 'Belum Sidang',
      nilaiDudi: 0,
      nilaiSekolah: 0,
      statusSertifikat: 'Belum Terbit',
    },
    {
      adminUid,
      siswaUid: '',
      guruUid: '',
      dudiUid: '',
      noUrut: 5,
      nisNisn: '0084519005',
      namaSiswa: 'Ilham Ramadhan',
      kelas: 'XII TITL 2',
      programKeahlian: 'TITL (Teknik Instalasi Tenaga Listrik)',
      konsentrasi: 'Otomasi Industri & PLC',
      noHpSiswa: '0812-7705-5005',
      kontakOrtu: 'Yusuf Ramadhan (0812-7705-9005)',
      namaPerusahaan: 'PT Daya Energi Panelindo',
      alamatDudi: 'Jl. Raya Bogor KM 28, Cimanggis, Kota Depok',
      kontakHrdDudi: 'Rahmat Hidayat · 0812-8900-1120',
      guruPembimbing: 'Dedi Kurniawan, S.T.',
      instrukturLapangan: 'Rahmat Hidayat',
      tanggalMulai: minus60,
      tanggalSelesai: plus45,
      statusPkl: 'Sedang Berjalan',
      hadir: 43,
      sakit: 0,
      izin: 2,
      alpa: 1,
      tglMonitoringTerakhir: today,
      catatanMasalah: 'Sudah mampu merakit panel MDP 3-fasa.',
      statusLaporan: 'Sudah ACC',
      statusSidang: 'Belum Sidang',
      nilaiDudi: 86,
      nilaiSekolah: 84,
      statusSertifikat: 'Belum Terbit',
    },
    {
      adminUid,
      siswaUid: '',
      guruUid: 'guru_hendra_01',
      dudiUid: '',
      noUrut: 6,
      nisNisn: '0084519006',
      namaSiswa: 'Siti Aisyah',
      kelas: 'XII PSPT 1',
      programKeahlian: 'PSPT (Produksi & Siaran Program Televisi)',
      konsentrasi: 'Editing Video & Pascaproduksi',
      noHpSiswa: '0818-5506-6006',
      kontakOrtu: 'Ahmad Fauzi (0818-5506-9006)',
      namaPerusahaan: 'Lensa Cipta Broadcast TV',
      alamatDudi: 'Jl. Asia Afrika No. 65, Kota Bandung',
      kontakHrdDudi: 'Salsa Kirana · 0818-0922-5541',
      guruPembimbing: 'Hendra Wijaya, S.Kom., M.T.',
      instrukturLapangan: 'Salsa Kirana',
      tanggalMulai: minus60,
      tanggalSelesai: minus5,
      statusPkl: 'Selesai',
      hadir: 50,
      sakit: 1,
      izin: 0,
      alpa: 0,
      tglMonitoringTerakhir: minus5,
      catatanMasalah: 'Siap cetak sertifikat industri.',
      statusLaporan: 'Sudah ACC',
      statusSidang: 'Sudah Sidang',
      nilaiDudi: 90,
      nilaiSekolah: 85,
      statusSertifikat: 'Proses Cetak',
    },
    {
      adminUid,
      siswaUid: '',
      guruUid: '',
      dudiUid: '',
      noUrut: 7,
      nisNisn: '0084519007',
      namaSiswa: 'Putri Melati',
      kelas: 'XII Farmasi 1',
      programKeahlian: 'Farmasi Industri',
      konsentrasi: 'Quality Control & Lab Farmasi',
      noHpSiswa: '0812-6607-7007',
      kontakOrtu: 'Dewi Melati (0812-6607-9007)',
      namaPerusahaan: 'PT Farma Medika Sentosa',
      alamatDudi: 'Kawasan Industri Padalarang Kav. 9, Kab. Bandung Barat',
      kontakHrdDudi: 'Apt. Rina Kusuma · 0812-2345-9910',
      guruPembimbing: 'Dra. Ani Lestari',
      instrukturLapangan: 'Apt. Rina Kusuma',
      tanggalMulai: minus60,
      tanggalSelesai: plus45,
      statusPkl: 'Sedang Berjalan',
      hadir: 45,
      sakit: 0,
      izin: 0,
      alpa: 0,
      tglMonitoringTerakhir: today,
      catatanMasalah: 'Kehadiran 100%, teliti dalam uji disolusi tablet.',
      statusLaporan: 'Sudah ACC',
      statusSidang: 'Belum Sidang',
      nilaiDudi: 91,
      nilaiSekolah: 89,
      statusSertifikat: 'Belum Terbit',
    },
    {
      adminUid,
      siswaUid: '',
      guruUid: '',
      dudiUid: '',
      noUrut: 8,
      nisNisn: '0084519008',
      namaSiswa: 'Kevin Pratama',
      kelas: 'XII DPIB 1',
      programKeahlian: 'DPIB (Desain Pemodelan & Informasi Bangunan)',
      konsentrasi: 'Arsitektur CAD & BIM 3D',
      noHpSiswa: '0817-3308-8008',
      kontakOrtu: 'Tono Pratama (0817-3308-9008)',
      namaPerusahaan: 'CV Karya Konstruksi BIM',
      alamatDudi: 'Jl. Setiabudi No. 201, Kota Bandung',
      kontakHrdDudi: 'Arif Budiman, S.T. · 0817-6620-3100',
      guruPembimbing: 'Dedi Kurniawan, S.T.',
      instrukturLapangan: 'Arif Budiman, S.T.',
      tanggalMulai: minus60,
      tanggalSelesai: plus45,
      statusPkl: 'Sedang Berjalan',
      hadir: 38,
      sakit: 2,
      izin: 2,
      alpa: 2,
      tglMonitoringTerakhir: today,
      catatanMasalah: 'Perlu peningkatan ketepatan pengumpulan gambar kerja Revit.',
      statusLaporan: 'Revisi',
      statusSidang: 'Belum Sidang',
      nilaiDudi: 70,
      nilaiSekolah: 72,
      statusSertifikat: 'Belum Terbit',
    },
    {
      adminUid,
      siswaUid: '',
      guruUid: '',
      dudiUid: '',
      noUrut: 9,
      nisNisn: '0084519009',
      namaSiswa: 'Aldi Setiawan',
      kelas: 'XII Logistik 1',
      programKeahlian: 'Logistik',
      konsentrasi: 'Manajemen Pergudangan (WMS)',
      noHpSiswa: '0812-8809-9009',
      kontakOrtu: 'Hadi Setiawan (0812-8809-9009)',
      namaPerusahaan: 'PT TransCargo Rantai Pasok',
      alamatDudi: 'Jl. Yos Sudarso Kav. 88, Tanjung Priok, Jakarta Utara',
      kontakHrdDudi: 'Bima Wijaya · 0812-9004-7112',
      guruPembimbing: 'Dra. Ani Lestari',
      instrukturLapangan: 'Bima Wijaya',
      tanggalMulai: minus60,
      tanggalSelesai: plus75,
      statusPkl: 'Sedang Berjalan',
      hadir: 44,
      sakit: 1,
      izin: 0,
      alpa: 0,
      tglMonitoringTerakhir: today,
      catatanMasalah: 'Lancar mengoperasikan pemindai barcode inventaris.',
      statusLaporan: 'Belum Mengumpulkan',
      statusSidang: 'Belum Sidang',
      nilaiDudi: 83,
      nilaiSekolah: 81,
      statusSertifikat: 'Belum Terbit',
    },
    {
      adminUid,
      siswaUid: '',
      guruUid: 'guru_hendra_01',
      dudiUid: '',
      noUrut: 10,
      nisNisn: '0084519010',
      namaSiswa: 'Rafli Firmansyah',
      kelas: 'XII Elektronika 1',
      programKeahlian: 'Teknik Elektronika',
      konsentrasi: 'Sistem Mikrokontroler & IoT',
      noHpSiswa: '0813-9910-1010',
      kontakOrtu: 'Eko Firmansyah (0813-9910-9010)',
      namaPerusahaan: 'PT MikroKontrol Otomasi',
      alamatDudi: 'Jl. Mohammad Toha No. 310, Kota Bandung',
      kontakHrdDudi: 'Teguh Prasetyo · 0813-9110-6500',
      guruPembimbing: 'Hendra Wijaya, S.Kom., M.T.',
      instrukturLapangan: 'Teguh Prasetyo',
      tanggalMulai: minus60,
      tanggalSelesai: minus5,
      statusPkl: 'Selesai',
      hadir: 53,
      sakit: 0,
      izin: 0,
      alpa: 0,
      tglMonitoringTerakhir: minus5,
      catatanMasalah: 'Selesai proyek modul sensor suhu industri.',
      statusLaporan: 'Sudah ACC',
      statusSidang: 'Sudah Sidang',
      nilaiDudi: 93,
      nilaiSekolah: 90,
      statusSertifikat: 'Sudah Diterima Siswa',
    },
  ];
}
