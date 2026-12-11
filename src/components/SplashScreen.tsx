import { useEffect, useRef, useState } from 'react';

interface SplashScreenProps {
  onComplete: () => void;
}

const TOTAL_SPLASH_MS = 9000;
const FADE_OUT_AT_MS = 8100;

export function SplashScreen({ onComplete }: SplashScreenProps) {
  const [exiting, setExiting] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => {
      setExiting(true);
    }, FADE_OUT_AT_MS);

    const doneTimer = window.setTimeout(() => {
      onCompleteRef.current();
    }, TOTAL_SPLASH_MS);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExiting(true);
        window.setTimeout(() => onCompleteRef.current(), 220);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  return (
    <main
      role="status"
      aria-label="Memuat Aplikasi PantauVokasi"
      className={`pv-splash-screen pv-cover-backdrop safe-top safe-bottom safe-x ${
        exiting ? 'is-exiting' : ''
      }`}
    >
      {/* Tombol aksesibilitas keyboard (tidak mengganggu komposisi visual) */}
      <button
        type="button"
        onClick={() => onCompleteRef.current()}
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:px-3 focus:py-1.5 focus:rounded-lg focus:bg-[#0d9488] focus:text-white focus:text-xs focus:font-semibold"
      >
        Lewati Splash Screen
      </button>

      {/* Lapisan Latar Belakang Gradasi & Cahaya */}
      <div className="absolute inset-0 pointer-events-none z-0 overflow-hidden" aria-hidden="true">
        <div className="pv-splash-orb" />
        <div className="pv-splash-beam-left" />
        <div className="pv-splash-beam-right" />
        <div className="pv-splash-floor-glow" />
        <svg
          className="absolute inset-0 w-full h-full opacity-25"
          viewBox="0 0 1440 810"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
        >
          <path d="M110 210 H360 L410 260 H540" stroke="#5EEAD4" strokeWidth="1.5" strokeDasharray="4 4" />
          <path d="M1330 220 H1080 L1030 270 H900" stroke="#38BDF8" strokeWidth="1.5" strokeDasharray="4 4" />
          <path d="M240 160 V320" stroke="#5EEAD4" strokeWidth="1.2" strokeOpacity="0.65" />
          <path d="M1200 150 V310" stroke="#38BDF8" strokeWidth="1.2" strokeOpacity="0.65" />
          <circle cx="540" cy="260" r="4" fill="#2DD4BF" />
          <circle cx="900" cy="270" r="4" fill="#38BDF8" />
        </svg>
      </div>

      {/* Elemen UI Mengambang (Floating UI) */}
      <div className="absolute inset-0 pointer-events-none z-[2]" aria-hidden="true">
        {/* Kartu Daftar Centang Transparan (Kiri Atas) */}
        <div className="pv-splash-float-tilt top-[3.2%] left-[3.5%] sm:top-[7%] sm:left-[7%] w-[78px] sm:w-[114px] lg:w-[136px] p-2 sm:p-2.5 rounded-xl sm:rounded-2xl">
          <div className="flex items-center gap-1.5">
            <span className="w-3.5 h-3.5 rounded bg-gradient-to-br from-[#F8A5A5] to-[#E97878] inline-flex items-center justify-center shrink-0">
              <svg width="8" height="8" viewBox="0 0 12 12" fill="none">
                <path d="M2.5 6.3L5 8.8L9.5 3.4" stroke="#FFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="h-[5px] rounded-full bg-white/30 flex-1" />
          </div>
          <div className="flex items-center gap-1.5 mt-1.5">
            <span className="w-3.5 h-3.5 rounded bg-gradient-to-br from-[#9DD3FA] to-[#6BB3E8] inline-flex items-center justify-center shrink-0">
              <svg width="8" height="8" viewBox="0 0 12 12" fill="none">
                <path d="M2.5 6.3L5 8.8L9.5 3.4" stroke="#FFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="h-[5px] rounded-full bg-white/30 w-3/5" />
          </div>
          <div className="flex items-center gap-1.5 mt-1.5">
            <span className="w-3.5 h-3.5 rounded bg-gradient-to-br from-[#9AE6C7] to-[#59CBA2] inline-flex items-center justify-center shrink-0">
              <svg width="8" height="8" viewBox="0 0 12 12" fill="none">
                <path d="M2.5 6.3L5 8.8L9.5 3.4" stroke="#FFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="h-[5px] rounded-full bg-white/30 flex-1" />
          </div>
        </div>

        {/* Lencana Bulat Bergerigi Hijau Mint dengan Centang Putih */}
        <div className="pv-splash-float top-[13.5%] left-[5%] sm:top-[18.5%] sm:left-[18%] w-[44px] h-[44px] sm:w-[68px] sm:h-[68px] lg:w-[82px] lg:h-[82px] drop-shadow-[0_12px_20px_rgba(74,155,168,0.24)]">
          <svg viewBox="0 0 100 100" fill="none">
            <defs>
              <linearGradient id="pvScallopGrad" x1="12" y1="12" x2="88" y2="88" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#8DE6CA" />
                <stop offset="55%" stopColor="#60C5B6" />
                <stop offset="100%" stopColor="#4A8BC2" />
              </linearGradient>
            </defs>
            <path
              d="M50 5 L58 10 L67 7 L73 15 L82 15 L84 24 L93 27 L91 36 L98 43 L93 51 L97 60 L90 66 L91 75 L82 78 L80 87 L71 87 L66 95 L57 91 L50 97 L43 91 L34 95 L29 87 L20 87 L18 78 L9 75 L10 66 L3 60 L7 51 L2 43 L9 36 L7 27 L16 24 L18 15 L27 15 L33 7 L42 10 Z"
              fill="url(#pvScallopGrad)"
            />
            <circle cx="50" cy="51" r="27" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="2.5" />
            <path d="M36 52 L45.5 61.5 L65 41" stroke="#FFFFFF" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>

        {/* Kapsul Progress Bar Bergaris Miring Pojok Kanan Atas */}
        <div className="pv-splash-progress-capsule top-[3.5%] right-[3.5%] sm:top-[8%] sm:right-[6.5%] w-[118px] sm:w-[176px] lg:w-[215px] h-[24px] sm:h-[32px] lg:h-[36px] p-1 rounded-full flex items-center">
          <div className="relative flex-1 h-full rounded-full bg-white/15 overflow-hidden mr-1.5">
            <div className="pv-splash-progress-fill" />
          </div>
          <div className="w-[18px] h-[18px] sm:w-[26px] sm:h-[26px] lg:w-[30px] lg:h-[30px] rounded-full bg-gradient-to-br from-[#5EEAD4] to-[#0D9488] shadow-xs flex items-center justify-center shrink-0">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <path d="M3.5 8.4L6.6 11.4L12.6 4.8" stroke="#FFFFFF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
        </div>

        {/* Lencana Bulat Hijau Mint Kanan Atas */}
        <div className="pv-splash-float top-[13%] right-[6%] sm:top-[18%] sm:right-[19%] w-[40px] h-[40px] sm:w-[56px] sm:h-[56px] lg:w-[66px] lg:h-[66px] drop-shadow-[0_12px_22px_rgba(74,200,165,0.25)]">
          <svg viewBox="0 0 72 72" fill="none">
            <defs>
              <linearGradient id="pvMintCircleGrad" x1="8" y1="8" x2="64" y2="64" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#B1F2D9" />
                <stop offset="100%" stopColor="#64D2B4" />
              </linearGradient>
            </defs>
            <circle cx="36" cy="36" r="32" fill="url(#pvMintCircleGrad)" />
            <circle cx="36" cy="36" r="27" fill="none" stroke="rgba(255,255,255,0.48)" strokeWidth="2" />
            <path d="M23 36.5L32 45.5L49 27.5" stroke="#FFFFFF" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>

        {/* Kilau Bintang 4 Titik */}
        <div className="pv-splash-float top-[23%] right-[17%] w-5 drop-shadow-[0_0_8px_rgba(94,234,212,0.6)]">
          <svg viewBox="0 0 24 24" fill="none">
            <path d="M12 1L14.6 9.4L23 12L14.6 14.6L12 23L9.4 14.6L1 12L9.4 9.4L12 1Z" fill="#5EEAD4" />
          </svg>
        </div>
        <div className="pv-splash-float top-[29%] left-[29%] w-4 drop-shadow-[0_0_8px_rgba(255,255,255,0.65)]">
          <svg viewBox="0 0 24 24" fill="none">
            <path d="M12 2L14 10L22 12L14 14L12 22L10 14L2 12L10 10L12 2Z" fill="#FFFFFF" />
          </svg>
        </div>
      </div>

      {/* BAGIAN TENGAH ATAS: LOGO + PANTAU VOKASI + SLOGAN */}
      <header className="relative z-[4] flex flex-col items-center text-center mt-1 sm:mt-2 shrink-0">
        <div className="pv-splash-logo w-[clamp(78px,13vh,132px)] aspect-[395/500] flex items-center justify-center">
          <img
            src="/assets/aistudio/PantauVokasi_3D_transparent.png"
            alt="Logo PantauVokasi"
            className="w-full h-full object-contain select-none"
            draggable={false}
          />
        </div>

        <h1 className="pv-splash-wordmark font-display mt-1.5 font-extrabold tracking-tight leading-[1.08] text-[clamp(26px,4.2vw,48px)] drop-shadow-[0_4px_16px_rgba(4,16,33,0.65)]">
          <span className="pv-cover-heading">Pantau</span>
          <span className="pv-cover-accent">Vokasi</span>
        </h1>
        <p className="pv-splash-slogan font-display mt-1 font-bold tracking-tight text-[clamp(12.5px,1.7vw,19px)] pv-cover-tagline drop-shadow-[0_2px_10px_rgba(4,16,33,0.65)]">
          Sinergi, Pantau Akurat, Vokasi Hebat
        </p>
      </header>

      {/* BAGIAN TENGAH BAWAH: ILUSTRASI PROMOSI 3D PANTAU VOKASI */}
      <section
        className="pv-splash-hero relative z-[3] w-full max-w-[min(1080px,94vw)] flex-1 min-h-0 flex items-center justify-center py-1"
        aria-label="Ilustrasi Promosi PantauVokasi"
      >
        <img
          src="/assets/aistudio/Promosi_PantauVokasi_3D.png"
          alt="Ilustrasi Promosi Aplikasi PantauVokasi"
          className="pv-splash-promo-img w-full max-w-[min(1040px,92vw)] max-h-[clamp(170px,40vh,400px)] h-auto object-contain select-none drop-shadow-[0_20px_38px_rgba(20,184,166,0.22)]"
          draggable={false}
        />
      </section>

      {/* TEKS BAWAH (TAMPIL TERAKHIR SEBAGAI KLIMAKS) */}
      <footer className="pv-splash-bottom relative z-[4] w-full text-center pt-1 pb-1 sm:pb-2 shrink-0">
        <p className="font-display font-black tracking-tight leading-[1.15] text-[clamp(19px,3.1vw,40px)] pv-cover-heading drop-shadow-[0_4px_18px_rgba(4,16,33,0.75)] text-balance">
          Solusi Pemantauan Magang SMK Terintegrasi
        </p>
      </footer>
    </main>
  );
}
