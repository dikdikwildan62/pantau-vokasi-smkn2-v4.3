import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';

interface BrandLogoProps {
  compact?: boolean;
  darkSurface?: boolean;
}

export function BrandLogo({ compact = false, darkSurface = false }: BrandLogoProps) {
  const [imgError, setImgError] = useState(false);

  return (
    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
      <div
        className={`relative overflow-hidden rounded-xl border shrink-0 flex items-center justify-center ${
          compact ? 'w-9 h-9 sm:w-10 sm:h-10 p-0.5' : 'w-10 h-10 sm:w-12 sm:h-12 p-1'
        } ${
          darkSurface
            ? 'border-white/20 bg-white'
            : 'border-[var(--pv-border)] bg-white shadow-xs'
        }`}
      >
        {!imgError ? (
          <img
            src="/assets/aistudio/PantauVokasi_3D_Baru_9496daaf.jpg"
            alt="Logo PantauVokasi"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-contain object-center"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-[#0a2540] to-[#0d9488] flex items-center justify-center text-white">
            <ShieldCheck className="w-5 h-5" />
          </div>
        )}
      </div>

      <div className="flex flex-col leading-none min-w-0">
        <span
          className={`font-display font-bold tracking-tight truncate ${
            compact ? 'text-sm sm:text-base' : 'text-base sm:text-lg'
          } ${darkSurface ? 'text-white' : 'pv-heading'}`}
        >
          Pantau
          <span className={darkSurface ? 'text-teal-400' : 'pv-accent-text'}>
            Vokasi
          </span>
        </span>
        {!compact && (
          <span
            className={`hidden sm:block text-[11px] font-medium mt-0.5 truncate ${
              darkSurface ? 'text-slate-300' : 'pv-text-muted'
            }`}
          >
            Sinergi, Pantau Tepat, Vokasi Hebat.
          </span>
        )}
      </div>
    </div>
  );
}
