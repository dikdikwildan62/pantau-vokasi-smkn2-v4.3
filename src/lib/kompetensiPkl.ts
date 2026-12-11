export interface JurusanKompetensiItem {
  id: string;
  kode: string;
  namaJurusan: string;
  aliases: string[];
  kompetensiList: string[];
}

export const JURUSAN_KOMPETENSI_PKL: JurusanKompetensiItem[] = [
  {
    id: 'tkr',
    kode: 'TKR',
    namaJurusan: 'Teknik Kendaraan Ringan (TKR)',
    aliases: ['tkr', 'tkro', 'kendaraan ringan', 'otomotif'],
    kompetensiList: [
      'Perawatan Berkala Mesin',
      'Sistem Rem & Sasis',
      'Sistem Kelistrikan Otomotif',
      'Diagnosis EFI & Manajemen Mesin',
      'Sistem Pemindah Tenaga & Transmisi',
    ],
  },
  {
    id: 'dkv',
    kode: 'DKV',
    namaJurusan: 'Desain Komunikasi Visual (DKV)',
    aliases: ['dkv', 'desain komunikasi visual', 'desain grafis', 'multimedia'],
    kompetensiList: [
      'Desain Grafis & Branding',
      'Fotografi & Videografi Komersial',
      'UI/UX & Media Digital',
      'Pra-Cetak & Produksi Media',
      'Motion Graphic & Konten Kreatif',
    ],
  },
  {
    id: 'tpm',
    kode: 'TPM',
    namaJurusan: 'Teknik Pemesinan dan Manufaktur (TPM)',
    aliases: ['tpm', 'pemesinan', 'manufaktur', 'cnc'],
    kompetensiList: [
      'Pengoperasian Mesin Bubut & Frais',
      'Pemrograman Mesin CNC',
      'Gambar Teknik Manufaktur/CAD',
      'Pengukuran Presisi & Quality Control',
      'Fabrikasi & Perakitan Komponen Logam',
    ],
  },
  {
    id: 'gp',
    kode: 'GP',
    namaJurusan: 'Geologi Pertambangan (GP)',
    aliases: ['gp', 'geologi', 'pertambangan', 'tambang'],
    kompetensiList: [
      'Pemetaan Geologi Lapangan',
      'Pengambilan & Preparasi Sampel Batuan/Mineral',
      'Eksplorasi & Pengeboran',
      'K3 Pertambangan & Lingkungan',
      'Analisis Geoteknik & Survei Tambang',
    ],
  },
  {
    id: 'titl',
    kode: 'TITL',
    namaJurusan: 'Teknik Instalasi Tenaga Listrik (TITL)',
    aliases: ['titl', 'tenaga listrik', 'instalasi listrik', 'listrik'],
    kompetensiList: [
      'Instalasi Penerangan & Tenaga',
      'Pemasangan Panel Listrik',
      'Sistem Kendali Elektromagnetik/PLC',
      'Perawatan & Perbaikan Motor Listrik',
      'Pengukuran & Proteksi Jaringan Distribusi',
    ],
  },
  {
    id: 'pspt',
    kode: 'PSPT',
    namaJurusan: 'Broadcasting dan Perfilman (PSPT)',
    aliases: ['pspt', 'broadcasting', 'perfilman', 'televisi', 'penyiaran'],
    kompetensiList: [
      'Tata Kamera & Pencahayaan',
      'Penulisan Naskah & Penyutradaraan',
      'Tata Suara / Audio Recording',
      'Editing Video & Pasca-Produksi',
      'Manajemen Produksi & Penyiaran',
    ],
  },
  {
    id: 'farmasi_industri',
    kode: 'Farmasi Industri',
    namaJurusan: 'Farmasi Industri',
    aliases: ['farmasi', 'cpob', 'sediaan farmasi'],
    kompetensiList: [
      'Produksi Sediaan Farmasi/CPOB',
      'Pengujian Mutu / Quality Control Laboratorium',
      'Pengemasan & Pelabelan Obat',
      'Pengelolaan Bahan Baku & Gudang Farmasi',
      'Sanitasi, Higiene & Validasi Proses',
    ],
  },
  {
    id: 'dpib',
    kode: 'DPIB',
    namaJurusan: 'Desain Pemodelan dan Informasi Bangunan (DPIB)',
    aliases: ['dpib', 'informasi bangunan', 'pemodelan', 'arsitektur', 'konstruksi'],
    kompetensiList: [
      'Pembuatan Gambar Kerja 2D/3D CAD',
      'Pemodelan BIM',
      'Perhitungan Rencana Anggaran Biaya/RAB',
      'Survei & Pengukuran Tanah',
      'Desain Interior & Struktur Bangunan',
    ],
  },
  {
    id: 'logistik',
    kode: 'Logistik',
    namaJurusan: 'Logistik',
    aliases: ['logistik', 'pergudangan', 'rantai pasok', 'supply chain'],
    kompetensiList: [
      'Manajemen Pergudangan & Inventory',
      'Proses Penerimaan & Pengiriman Barang',
      'Administrasi Dokumen Ekspor-Impor/Distribusi',
      'Keselamatan Kerja & Penanganan Material',
      'Pengendalian Rantai Pasok & Armada',
    ],
  },
  {
    id: 'teknik_elektronika',
    kode: 'Teknik Elektronika',
    namaJurusan: 'Teknik Elektronika',
    aliases: ['elektronika', 'tei', 'mikrokontroler', 'instrumentasi'],
    kompetensiList: [
      'Perakitan & Penyolderan Rangkaian Elektronika',
      'Pemrograman Mikrokontroler/Sistem Tertanam',
      'Pengujian & Kalibrasi Alat Ukur',
      'Perbaikan Perangkat Elektronika Industri',
      'Pemeliharaan Sensor & Otomasi Industri',
    ],
  },
];

export function matchJurusanKompetensi(
  rawJurusan?: string
): JurusanKompetensiItem | null {
  const normalized = (rawJurusan || '').trim().toLowerCase();
  if (!normalized) return null;

  const exact = JURUSAN_KOMPETENSI_PKL.find(
    (item) =>
      item.namaJurusan.toLowerCase() === normalized ||
      item.kode.toLowerCase() === normalized ||
      item.id === normalized
  );
  if (exact) return exact;

  return (
    JURUSAN_KOMPETENSI_PKL.find((item) =>
      item.aliases.some((alias) => normalized.includes(alias))
    ) || null
  );
}

export function getKompetensiListForJurusan(namaJurusan: string): string[] {
  const matched = matchJurusanKompetensi(namaJurusan);
  return matched ? matched.kompetensiList : [];
}
