import { useEffect, useState } from 'react';
import { ArrowRight, GraduationCap, ShieldCheck } from 'lucide-react';
import { isSafeImageDataUrl } from '../lib/presensiUtils';
import { ThemeSwitcher } from './ThemeSwitcher';

const DEFAULT_SCHOOL_LOGO =
  '/assets/aistudio/LOGO_SMKN2GARUT_BARU-removebg-preview__1__fac0ef89.png';

interface WelcomeCoverScreenProps {
  onEnterApp: () => void;
  isAuthenticated?: boolean;
  schoolName?: string;
  schoolLogoUrl?: string;
}

function SchoolCoverLogo({
  schoolName,
  schoolLogoUrl,
}: {
  schoolName: string;
  schoolLogoUrl?: string;
}) {
  const resolvedLogoSrc = isSafeImageDataUrl(schoolLogoUrl)
    ? schoolLogoUrl
    : DEFAULT_SCHOOL_LOGO;
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    setLogoError(false);
  }, [resolvedLogoSrc]);

  return (
    <div className="w-12 h-12 sm:w-14 sm:h-14 lg:w-16 lg:h-16 rounded-2xl bg-white/95 p-1.5 shadow-sm ring-1 ring-white/30 flex items-center justify-center shrink-0">
      {!logoError ? (
        <img
          src={resolvedLogoSrc}
          alt={`Logo ${schoolName}`}
          referrerPolicy="no-referrer"
          onError={() => setLogoError(true)}
          className="w-full h-full object-contain object-center"
        />
      ) : (
        <GraduationCap className="w-7 h-7 text-[#0a2540]" />
      )}
    </div>
  );
}

export function WelcomeCoverScreen({
  onEnterApp,
  isAuthenticated = false,
  schoolName,
  schoolLogoUrl,
}: WelcomeCoverScreenProps) {
  const [heroImgError, setHeroImgError] = useState(false);
  const resolvedSchoolName = (schoolName || '').trim() || 'SMKN 2 Garut';

  return (
    <div className="min-h-[100dvh] w-full pv-cover-backdrop flex flex-col justify-between overflow-x-clip">
      {/* 1. HEADER & IDENTITAS SEKOLAH */}
      <header className="w-full border-b pv-cover-bar safe-top safe-x z-20">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 py-3 sm:py-3.5 flex items-center justify-between gap-3 sm:gap-6">
          {/* Pojok Kiri Atas: Logo & Identitas Sekolah yang Jelas dan Proporsional */}
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <SchoolCoverLogo
              schoolName={resolvedSchoolName}
              schoolLogoUrl={schoolLogoUrl}
            />
            <div className="min-w-0 leading-snug">
              <div className="font-display text-lg sm:text-xl lg:text-2xl font-extrabold pv-cover-heading tracking-tight truncate">
                {resolvedSchoolName}
              </div>
              <div className="text-xs sm:text-sm lg:text-base font-semibold pv-cover-accent truncate">
                Unit Hubungan Industri dan Pokja PKL
              </div>
            </div>
          </div>

          {/* Pojok Kanan Atas: Pengalih Tema Ringkas */}
          <div className="shrink-0">
            <ThemeSwitcher />
          </div>
        </div>
      </header>

      {/* 2. KONTEN UTAMA: HERO ILLUSTRATION (KIRI) & SAMBUTAN CTA (KANAN) */}
      <main className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 py-5 sm:py-7 safe-x flex items-center relative z-10">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 lg:gap-10 items-center">
          {/* Sisi Kiri: Hero Illustration */}
          <section
            aria-label="Ilustrasi Infografis PantauVokasi"
            className="lg:col-span-7 order-2 lg:order-1 min-w-0"
          >
            <div className="pv-cover-frame rounded-3xl p-2 sm:p-2.5 lg:p-3">
              <div className="relative w-full aspect-video rounded-2xl overflow-hidden border border-white/20 bg-slate-900">
                {!heroImgError ? (
                  <img
                    src="/assets/aistudio/Cover_PantauVokkasi_b783b704.jpg"
                    alt="Hero Illustration PantauVokasi: Sinergi, Pantau Tepat, Vokasi Hebat"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgError(true)}
                    className="w-full h-full object-cover object-center block"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0a2540] via-[#0e5a6f] to-[#0d9488] flex flex-col items-center justify-center p-6 text-center text-white gap-3">
                    <ShieldCheck className="w-14 h-14 text-teal-200" />
                    <div className="font-display text-xl font-bold">PantauVokasi</div>
                    <p className="text-xs text-slate-200 max-w-sm">
                      Sinergi, Pantau Tepat, Vokasi Hebat — {resolvedSchoolName}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Sisi Kanan: Judul, Tagline, Deskripsi Singkat & Tombol Masuk Utama */}
          <section
            aria-label="Sambutan Aplikasi PantauVokasi"
            className="lg:col-span-5 order-1 lg:order-2 min-w-0 space-y-4 sm:space-y-5 text-center lg:text-left"
          >
            <div className="space-y-2">
              <div className="text-xs sm:text-sm font-semibold pv-cover-tagline tracking-wide">
                Portal Manajemen Praktik Kerja Lapangan
              </div>
              <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-extrabold pv-cover-heading tracking-tight leading-[1.06] text-balance">
                Pantau<span className="pv-cover-accent">Vokasi</span>
              </h1>
              <p className="font-display text-lg sm:text-xl lg:text-2xl font-bold pv-cover-accent tracking-tight text-balance">
                Sinergi, Pantau Tepat, Vokasi Hebat
              </p>
            </div>

            <p className="text-sm sm:text-base lg:text-lg pv-cover-body leading-relaxed max-w-xl mx-auto lg:mx-0">
              Sistem Informasi Terintegrasi Pemantauan &amp; Evaluasi Praktik Kerja Lapangan (PKL) SMK.
            </p>

            {/* Tombol Aksi Utama (Call-to-Action) */}
            <div className="pt-1 flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-3">
              <button
                type="button"
                onClick={onEnterApp}
                aria-label={isAuthenticated ? 'Masuk ke Dasbor PantauVokasi' : 'Masuk ke Aplikasi PantauVokasi'}
                className="group w-full sm:w-auto min-h-[54px] px-8 sm:px-10 py-3.5 rounded-2xl pv-cta-cover font-display text-sm sm:text-base font-extrabold inline-flex items-center justify-center gap-3 whitespace-nowrap cursor-pointer"
              >
                <span>Masuk ke Aplikasi</span>
                <ArrowRight className="w-5 h-5 transition-transform duration-200 group-hover:translate-x-1 shrink-0" />
              </button>
            </div>

            {/* Ringkasan Kapasitas & Ekosistem tanpa pill box agar proporsional */}
            <div className="pt-4 border-t pv-cover-divider grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-3 sm:gap-4 text-left">
              <div>
                <div className="font-display text-lg sm:text-xl font-extrabold pv-cover-heading tabular-nums leading-tight">
                  1.000+ Siswa
                </div>
                <div className="text-xs pv-cover-muted">Kapasitas Database PKL</div>
              </div>
              <div>
                <div className="font-display text-lg sm:text-xl font-extrabold pv-cover-heading tabular-nums leading-tight">
                  250 Mitra
                </div>
                <div className="text-xs pv-cover-muted">Jejaring DU/DI Terpadu</div>
              </div>
              <div>
                <div className="font-display text-sm sm:text-base font-bold pv-cover-heading leading-tight">
                  4 Peran Akses
                </div>
                <div className="text-xs pv-cover-muted">Admin, Guru, DU/DI, Siswa</div>
              </div>
              <div>
                <div className="font-display text-sm sm:text-base font-bold pv-cover-heading leading-tight">
                  Sinkron Excel
                </div>
                <div className="text-xs pv-cover-muted">Laporan, Absensi &amp; Nilai</div>
              </div>
            </div>
          </section>
        </div>
      </main>

      {/* 3. FOOTER / KREDIT PENGEMBANG */}
      <footer className="w-full border-t pv-cover-bar safe-bottom safe-x z-10">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-10 py-3 sm:py-3.5 text-center">
          <p className="text-xs sm:text-sm font-semibold pv-cover-heading tracking-tight">
            Pengembang Aplikasi: Didik Wildansyah, S.Pd., M.Pd. © 2026
          </p>
        </div>
      </footer>
    </div>
  );
}
