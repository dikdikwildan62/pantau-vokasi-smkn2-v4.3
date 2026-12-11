import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Building2,
  CheckCircle2,
  Crosshair,
  MapPin,
  Search,
  ShieldAlert,
  Wifi,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  calculateHaversineMeters,
  fetchIpApproximateLocation,
  isValidCoordinates,
  parseCoordinateInput,
  searchPlacesNominatim,
  type PlaceSearchResult,
} from '../lib/presensiUtils';

interface InFrameLocationPickerModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (fix: {
    lat: number;
    lng: number;
    accuracy: number;
    label?: string;
  }) => void;
  initialCoords?: { lat: number; lng: number } | null;
  targetDudi?: {
    namaPerusahaan: string;
    lat: number;
    lng: number;
    radiusMeter: number;
  } | null;
}

const DEFAULT_INDONESIA_CENTER = { lat: -6.917464, lng: 107.619123 };

function createPinDivIcon(kind: 'student' | 'dudi'): L.DivIcon {
  if (kind === 'dudi') {
    return L.divIcon({
      className: 'pv-leaflet-div-icon',
      html: `<div style="width:28px;height:28px;border-radius:9999px;background:#0f766e;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:11px;">DU</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
  }
  return L.divIcon({
    className: 'pv-leaflet-div-icon',
    html: `<div style="width:24px;height:24px;border-radius:9999px;background:#0284c7;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(2,132,199,0.5);"></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

export function InFrameLocationPickerModal({
  open,
  onClose,
  onConfirm,
  initialCoords,
  targetDudi,
}: InFrameLocationPickerModalProps) {
  const startCenter = useMemo(() => {
    if (initialCoords && isValidCoordinates(initialCoords.lat, initialCoords.lng)) {
      return initialCoords;
    }
    if (targetDudi && isValidCoordinates(targetDudi.lat, targetDudi.lng)) {
      return { lat: targetDudi.lat, lng: targetDudi.lng };
    }
    return DEFAULT_INDONESIA_CENTER;
  }, [initialCoords, targetDudi]);

  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lng: number }>(
    startCenter
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searchError, setSearchError] = useState('');
  const [detectingIp, setDetectingIp] = useState(false);
  const [ipHint, setIpHint] = useState('');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const studentMarkerRef = useRef<L.Marker | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelectedCoords(startCenter);
    setSearchResults([]);
    setSearchError('');
    setIpHint('');
  }, [open, startCenter]);

  const updateStudentPosition = useCallback(
    (lat: number, lng: number, panMap: boolean = false, zoomLevel?: number) => {
      const cleanLat = Number(lat.toFixed(6));
      const cleanLng = Number(lng.toFixed(6));
      setSelectedCoords({ lat: cleanLat, lng: cleanLng });
      if (studentMarkerRef.current) {
        studentMarkerRef.current.setLatLng([cleanLat, cleanLng]);
      }
      if (panMap && mapRef.current) {
        mapRef.current.setView(
          [cleanLat, cleanLng],
          zoomLevel ?? Math.max(mapRef.current.getZoom(), 16),
          { animate: true }
        );
      }
    },
    []
  );

  // Initialize Leaflet map inside modal cleanly
  useEffect(() => {
    if (!open || !mapContainerRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [startCenter.lat, startCenter.lng],
      zoom: targetDudi || initialCoords ? 16 : 12,
      zoomControl: true,
    });
    mapRef.current = map;

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    if (targetDudi && isValidCoordinates(targetDudi.lat, targetDudi.lng)) {
      L.circle([targetDudi.lat, targetDudi.lng], {
        radius: targetDudi.radiusMeter,
        color: '#0d9488',
        fillColor: '#14b8a6',
        fillOpacity: 0.14,
        weight: 2,
      }).addTo(map);

      L.marker([targetDudi.lat, targetDudi.lng], {
        icon: createPinDivIcon('dudi'),
        interactive: false,
      })
        .addTo(map)
        .bindTooltip(targetDudi.namaPerusahaan, { direction: 'top', offset: [0, -12] });
    }

    const studentMarker = L.marker([startCenter.lat, startCenter.lng], {
      icon: createPinDivIcon('student'),
      draggable: true,
    }).addTo(map);
    studentMarkerRef.current = studentMarker;

    studentMarker.on('dragend', () => {
      const pos = studentMarker.getLatLng();
      updateStudentPosition(pos.lat, pos.lng, false);
    });

    map.on('click', (ev: L.LeafletMouseEvent) => {
      updateStudentPosition(ev.latlng.lat, ev.latlng.lng, false);
    });

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 180);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      studentMarkerRef.current = null;
    };
  }, [open, startCenter, targetDudi, initialCoords, updateStudentPosition]);

  const handleDetectIpArea = useCallback(async () => {
    setDetectingIp(true);
    setSearchError('');
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setSearchError('Sesi login tidak aktif untuk mendeteksi jaringan.');
        return;
      }
      const approx = await fetchIpApproximateLocation(token);
      if (!approx) {
        setSearchError(
          'Lokasi jaringan belum terdeteksi otomatis. Gunakan kolom pencarian alamat atau klik langsung di peta.'
        );
        return;
      }
      updateStudentPosition(approx.lat, approx.lng, true, 15);
      const areaLabel = [approx.city, approx.region].filter(Boolean).join(', ');
      setIpHint(
        areaLabel
          ? `Pusat peta diarahkan ke area jaringan (${areaLabel}). Geser/klik pin biru ke titik tepat Anda berada.`
          : 'Pusat peta diarahkan ke area jaringan IP. Geser/klik pin biru ke titik tepat Anda berada.'
      );
    } finally {
      setDetectingIp(false);
    }
  }, [updateStudentPosition]);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchQuery.trim();
    if (!raw) return;
    setSearchError('');
    setSearchResults([]);

    // 1. Direct coordinate or Google Maps URL parse (works offline & instant)
    const parsed = parseCoordinateInput(raw);
    if (parsed) {
      updateStudentPosition(parsed.lat, parsed.lng, true, 17);
      setIpHint(`Koordinat terbaca langsung: ${parsed.lat.toFixed(6)}, ${parsed.lng.toFixed(6)}`);
      return;
    }

    if (raw.length < 2) {
      setSearchError('Masukkan minimal 2 karakter alamat atau tempel koordinat lat, lng.');
      return;
    }

    setSearching(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) {
        setSearchError('Sesi otentikasi tidak tersedia untuk mencari alamat.');
        return;
      }
      const rows = await searchPlacesNominatim(token, raw);
      if (rows.length === 0) {
        setSearchError(
          'Alamat tidak ditemukan. Coba kata kunci nama jalan/kecamatan lebih umum atau klik langsung pada peta.'
        );
      } else {
        setSearchResults(rows);
      }
    } catch (err) {
      setSearchError(
        err instanceof Error ? err.message : 'Gagal mencari alamat di peta.'
      );
    } finally {
      setSearching(false);
    }
  };

  const distanceToDudi = useMemo(() => {
    if (!targetDudi || !isValidCoordinates(targetDudi.lat, targetDudi.lng)) {
      return null;
    }
    return calculateHaversineMeters(
      selectedCoords.lat,
      selectedCoords.lng,
      targetDudi.lat,
      targetDudi.lng
    );
  }, [selectedCoords, targetDudi]);

  const withinRadius =
    distanceToDudi !== null && targetDudi
      ? distanceToDudi <= targetDudi.radiusMeter
      : true;

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="inframe-location-picker-title"
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl pv-surface-elevated border rounded-2xl overflow-hidden flex flex-col max-h-[92dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b pv-divider flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3
              id="inframe-location-picker-title"
              className="font-display text-sm sm:text-base font-bold pv-heading"
            >
              Tentukan Titik Lokasi di Dalam Halaman
            </h3>
            <p className="text-[11px] pv-text-muted">
              Klik peta, geser pin biru, cari alamat, atau tempel tautan/koordinat Google Maps tanpa membuka tab baru.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pemilih lokasi"
            className="p-2 rounded-xl pv-btn-ghost cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto">
          {/* Search Bar / Coordinate Parser */}
          <form onSubmit={(e) => void handleSearchSubmit(e)} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 pv-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama jalan / lokasi, atau tempel koordinat (-6.9175, 107.6191) / link Maps"
                className="w-full min-h-[42px] pl-9 pr-3 py-2 text-xs rounded-xl border pv-input"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="submit"
                disabled={searching}
                className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{searching ? 'Mencari...' : 'Cari / Terapkan'}</span>
              </button>
              <button
                type="button"
                disabled={detectingIp}
                onClick={() => void handleDetectIpArea()}
                className="min-h-[42px] px-3 py-2 rounded-xl pv-btn-ghost border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                title="Arahkan peta ke area jaringan IP saat ini"
              >
                <Wifi className="w-3.5 h-3.5 pv-accent-text" />
                <span>{detectingIp ? 'Mendeteksi...' : 'Area Jaringan'}</span>
              </button>
              {targetDudi && isValidCoordinates(targetDudi.lat, targetDudi.lng) && (
                <button
                  type="button"
                  onClick={() =>
                    updateStudentPosition(targetDudi.lat, targetDudi.lng, true, 17)
                  }
                  className="min-h-[42px] px-3 py-2 rounded-xl pv-btn-ghost border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  title="Arahkan peta ke titik DU/DI"
                >
                  <Building2 className="w-3.5 h-3.5 pv-accent-text" />
                  <span>Area DU/DI</span>
                </button>
              )}
            </div>
          </form>

          {/* Search dropdown results */}
          {searchResults.length > 0 && (
            <div className="rounded-xl border pv-surface divide-y divide-black/10 dark:divide-white/10 max-h-40 overflow-y-auto">
              {searchResults.map((item, idx) => (
                <button
                  key={`${item.lat}_${item.lng}_${idx}`}
                  type="button"
                  onClick={() => {
                    updateStudentPosition(item.lat, item.lng, true, 17);
                    setSearchResults([]);
                    setIpHint(`Dipilih: ${item.displayName}`);
                  }}
                  className="w-full text-left px-3.5 py-2.5 text-xs hover:bg-black/5 dark:hover:bg-white/5 flex items-start gap-2 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 pv-accent-text shrink-0 mt-0.5" />
                  <span className="pv-heading line-clamp-2">{item.displayName}</span>
                </button>
              ))}
            </div>
          )}

          {searchError && (
            <div className="p-2.5 rounded-xl pv-danger-box border text-xs font-medium">
              {searchError}
            </div>
          )}

          {ipHint && (
            <div className="p-2.5 rounded-xl pv-info-box border text-xs font-medium">
              {ipHint}
            </div>
          )}

          {/* Interactive Leaflet Map Canvas */}
          <div className="relative rounded-2xl overflow-hidden border">
            <div ref={mapContainerRef} className="w-full h-64 sm:h-72 z-0" />
            <div className="px-3 py-2 pv-surface-subtle border-t flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-mono tabular-nums pv-heading font-semibold inline-flex items-center gap-1.5">
                <Crosshair className="w-3.5 h-3.5 pv-accent-text shrink-0" />
                <span>
                  Pin Anda: {selectedCoords.lat.toFixed(6)}, {selectedCoords.lng.toFixed(6)}
                </span>
              </span>
              {targetDudi && distanceToDudi !== null && (
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    withinRadius ? 'pv-accent-text' : 'text-[var(--pv-warn-accent)]'
                  }`}
                >
                  {withinRadius ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    Jarak ke DU/DI: {distanceToDudi} m (batas {targetDudi.radiusMeter} m)
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="pt-2 border-t pv-divider flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] pv-text-muted">
              Pin biru = lokasi Anda · Lingkaran hijau = area DU/DI.
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-ghost text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  onConfirm({
                    lat: selectedCoords.lat,
                    lng: selectedCoords.lng,
                    accuracy: 25,
                    label: 'Lokasi dipilih lewat Peta In-Frame',
                  });
                  onClose();
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Gunakan Titik Lokasi Ini</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
