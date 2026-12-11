import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Building2,
  Camera,
  CheckCircle2,
  Clock,
  Crosshair,
  FileText,
  Lock,
  MapPin,
  Navigation,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SwitchCamera,
  Upload,
  Wifi,
  X,
  ZoomIn,
} from 'lucide-react';
import { InFrameLocationPickerModal } from './InFrameLocationPickerModal';
import {
  nowHHMM,
  recordAbsensiCheckIn,
  recordAbsensiCheckOut,
  todayLocalISO,
} from '../lib/pklService';
import {
  acquireResilientPosition,
  buildSafeGoogleMapsUrl,
  calculateHaversineMeters,
  captureWatermarkedSelfie,
  compressProofImageFile,
  DEFAULT_RADIUS_TOLERANSI_METER,
  evaluateAttendanceReminder,
  getNowTimeParts,
  getStatusKehadiranLabel,
  isLateCheckIn,
  isSafeImageDataUrl,
  isValidCoordinates,
  JAM_MASUK_TARGET,
  JAM_PULANG_TARGET,
  startGpsAccuracyWatch,
  type GeolocationDiagnostics,
  type GeolocationFix,
} from '../lib/presensiUtils';
import type {
  AbsensiPKL,
  MasterSiswaPKL,
  MenuId,
  MitraDudi,
  PenempatanPKL,
  UserRole,
} from '../types/pkl';

interface PresensiCameraPanelProps {
  actorUid: string;
  actorName: string;
  effectiveRole: UserRole;
  activePlacement: PenempatanPKL | null;
  latestPlacement?: PenempatanPKL | null;
  todayRecord: AbsensiPKL | undefined;
  mitraDudi: MitraDudi[];
  masterSiswa: MasterSiswaPKL[];
  onNavigate?: (menu: MenuId) => void;
}

type GpsState =
  | { status: 'loading'; phaseText: string }
  | {
      status: 'ready';
      lat: number;
      lng: number;
      accuracy: number;
      mode: 'gps' | 'network' | 'manual_map';
      updatedAt: string;
      isRefining?: boolean;
      refreshWarning?: string;
    }
  | { status: 'error'; diagnostics: GeolocationDiagnostics };

type CameraMode = 'masuk' | 'pulang' | null;

export function PresensiCameraPanel({
  actorUid,
  actorName,
  effectiveRole,
  activePlacement,
  latestPlacement = null,
  todayRecord,
  mitraDudi,
  masterSiswa,
  onNavigate,
}: PresensiCameraPanelProps) {
  const today = todayLocalISO();
  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  const [lokasiNote, setLokasiNote] = useState('Hadir di unit kerja mitra DU/DI');
  const [gpsState, setGpsState] = useState<GpsState>({
    status: 'loading',
    phaseText: 'Mengunci sinyal GPS & lokasi perangkat...',
  });
  const [isRefreshingGps, setIsRefreshingGps] = useState(false);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'denied'
  );
  const notifiedKeyRef = useRef<string>('');
  const gpsAbortRef = useRef<AbortController | null>(null);
  const gpsWatchStopRef = useRef<(() => void) | null>(null);
  const lastValidFixRef = useRef<{
    fix: GeolocationFix;
    updatedAt: string;
    capturedAtMs: number;
  } | null>(null);
  const isMountedRef = useRef(true);

  // Live Camera Inline Studio state (NO <input type="file"> allowed for regular check-in/out)
  const [cameraMode, setCameraMode] = useState<CameraMode>(null);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [cameraError, setCameraError] = useState<string>('');
  const [cameraReady, setCameraReady] = useState(false);
  const [capturedPhoto, setCapturedPhoto] = useState<{
    dataUrl: string;
    byteSize: number;
    format: 'webp' | 'jpeg';
    jam: string;
  } | null>(null);
  const [submittingCamera, setSubmittingCamera] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<{
    url: string;
    title: string;
  } | null>(null);

  // Out-of-radius / Izin / Sakit / Tugas Luar Modal state
  const [absenceModalOpen, setAbsenceModalOpen] = useState(false);
  const [absenceType, setAbsenceType] = useState<'izin' | 'sakit' | 'tugas_luar'>('tugas_luar');
  const [absenceReason, setAbsenceReason] = useState('');
  const [absenceProof, setAbsenceProof] = useState<{
    dataUrl: string;
    byteSize: number;
    format: 'webp' | 'jpeg';
  } | null>(null);
  const [absenceError, setAbsenceError] = useState('');
  const [submittingAbsence, setSubmittingAbsence] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const selfieStudioRef = useRef<HTMLDivElement | null>(null);

  // Update clock every 15 seconds for live WIB display & reminder evaluation
  useEffect(() => {
    const timer = window.setInterval(() => setNowClock(new Date()), 15000);
    return () => window.clearInterval(timer);
  }, []);

  const isPlacementActive = Boolean(
    activePlacement &&
      activePlacement.status === 'aktif' &&
      activePlacement.dudiUid?.trim() &&
      activePlacement.perusahaanName?.trim() &&
      activePlacement.perusahaanName.trim().toLowerCase() !== 'belum ditempatkan'
  );

  // Match assigned Mitra DU/DI & Master Siswa record
  const assignedDudi = useMemo(() => {
    if (!isPlacementActive || !activePlacement) return undefined;
    const byUid = mitraDudi.find(
      (d) => d.dudiUid && activePlacement.dudiUid && d.dudiUid === activePlacement.dudiUid
    );
    if (byUid) return byUid;
    const targetName = activePlacement.perusahaanName.trim().toLowerCase();
    return mitraDudi.find((d) => d.namaPerusahaan.trim().toLowerCase() === targetName);
  }, [isPlacementActive, activePlacement, mitraDudi]);

  const studentMasterRecord = useMemo(() => {
    return masterSiswa.find(
      (s) =>
        (s.siswaUid && s.siswaUid === actorUid) ||
        s.namaSiswa.trim().toLowerCase() === actorName.trim().toLowerCase()
    );
  }, [masterSiswa, actorUid, actorName]);

  const matchedMasterSiswa = useMemo(() => {
    if (!isPlacementActive || !activePlacement) return undefined;
    const byUid = masterSiswa.find(
      (s) => s.siswaUid && activePlacement.siswaUid && s.siswaUid === activePlacement.siswaUid
    );
    if (byUid) return byUid;
    const targetName = activePlacement.siswaName.trim().toLowerCase();
    return masterSiswa.find((s) => s.namaSiswa.trim().toLowerCase() === targetName);
  }, [isPlacementActive, activePlacement, masterSiswa]);

  const dudiCoordsValid = isValidCoordinates(assignedDudi?.latitude, assignedDudi?.longitude);
  const radiusLimit =
    typeof assignedDudi?.radiusToleransiMeter === 'number' &&
    assignedDudi.radiusToleransiMeter >= 10
      ? assignedDudi.radiusToleransiMeter
      : DEFAULT_RADIUS_TOLERANSI_METER;

  const stopGpsSubsystems = useCallback(() => {
    if (gpsAbortRef.current) {
      gpsAbortRef.current.abort();
      gpsAbortRef.current = null;
    }
    if (gpsWatchStopRef.current) {
      gpsWatchStopRef.current();
      gpsWatchStopRef.current = null;
    }
  }, []);

  const applyValidFix = useCallback(
    (fix: GeolocationFix, isRefining: boolean) => {
      if (!isMountedRef.current) return;
      const { hhmmss } = getNowTimeParts();
      lastValidFixRef.current = {
        fix,
        updatedAt: hhmmss,
        capturedAtMs: Date.now(),
      };
      setGpsState({
        status: 'ready',
        lat: fix.lat,
        lng: fix.lng,
        accuracy: fix.accuracy,
        mode: fix.mode,
        updatedAt: hhmmss,
        isRefining,
      });
    },
    []
  );

  const beginAccuracyWatchIfNeeded = useCallback(
    (initialFix: GeolocationFix) => {
      if (gpsWatchStopRef.current) {
        gpsWatchStopRef.current();
        gpsWatchStopRef.current = null;
      }
      if (initialFix.mode === 'gps' && initialFix.accuracy <= 25) {
        return;
      }

      let bestAccuracy = initialFix.accuracy;
      let bestMode = initialFix.mode;

      gpsWatchStopRef.current = startGpsAccuracyWatch((refined) => {
        if (!isMountedRef.current) return;
        const upgradedMode = bestMode === 'network' && refined.mode === 'gps';
        const meaningfullyBetter = refined.accuracy < bestAccuracy * 0.88;
        if (upgradedMode || meaningfullyBetter) {
          bestAccuracy = refined.accuracy;
          bestMode = refined.mode;
          const stillRefining = refined.accuracy > 25;
          applyValidFix(refined, stillRefining);
          if (!stillRefining && gpsWatchStopRef.current) {
            gpsWatchStopRef.current();
            gpsWatchStopRef.current = null;
          }
        }
      }, 35000);
    },
    [applyValidFix]
  );

  const refreshGpsLocation = useCallback(async () => {
    stopGpsSubsystems();
    const controller = new AbortController();
    gpsAbortRef.current = controller;

    const cached = lastValidFixRef.current;
    const hasFreshCache = Boolean(cached && Date.now() - cached.capturedAtMs < 180000);

    setIsRefreshingGps(true);
    if (!hasFreshCache) {
      setGpsState({
        status: 'loading',
        phaseText: 'Mengunci sinyal GPS & lokasi perangkat...',
      });
    }

    const result = await acquireResilientPosition({
      signal: controller.signal,
      onPhaseChange: (phaseText) => {
        if (!isMountedRef.current || controller.signal.aborted) return;
        setGpsState((prev) =>
          prev.status === 'loading' ? { status: 'loading', phaseText } : prev
        );
      },
      onUpgradeFix: (betterFix) => {
        if (!isMountedRef.current || controller.signal.aborted) return;
        applyValidFix(betterFix, betterFix.accuracy > 25);
        beginAccuracyWatchIfNeeded(betterFix);
      },
    });

    if (!isMountedRef.current || controller.signal.aborted) return;
    setIsRefreshingGps(false);

    if (result.ok === true) {
      const shouldRefine = result.fix.mode === 'network' || result.fix.accuracy > 25;
      applyValidFix(result.fix, shouldRefine);
      if (shouldRefine) {
        beginAccuracyWatchIfNeeded(result.fix);
      }
      return;
    }

    const isHardPermissionError =
      result.diagnostics.reason === 'permission_denied' ||
      result.diagnostics.reason === 'policy_blocked' ||
      result.diagnostics.reason === 'insecure_context' ||
      result.diagnostics.reason === 'unsupported';

    if (!isHardPermissionError && hasFreshCache && cached) {
      setGpsState({
        status: 'ready',
        lat: cached.fix.lat,
        lng: cached.fix.lng,
        accuracy: cached.fix.accuracy,
        mode: cached.fix.mode,
        updatedAt: cached.updatedAt,
        isRefining: false,
        refreshWarning:
          'Pembaruan sinyal sempat tertunda; memakai titik koordinat valid terbaru.',
      });
      return;
    }

    setGpsState({
      status: 'error',
      diagnostics: result.diagnostics,
    });
  }, [applyValidFix, beginAccuracyWatchIfNeeded, stopGpsSubsystems]);

  useEffect(() => {
    isMountedRef.current = true;
    if (!isPlacementActive) {
      stopGpsSubsystems();
      setIsRefreshingGps(false);
      return () => {
        isMountedRef.current = false;
        stopGpsSubsystems();
      };
    }

    void refreshGpsLocation();

    let permStatus: PermissionStatus | null = null;
    const handlePermChange = () => {
      if (permStatus?.state === 'granted') {
        void refreshGpsLocation();
      }
    };

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (!isMountedRef.current) return;
          permStatus = status;
          status.addEventListener('change', handlePermChange);
        })
        .catch(() => {});
    }

    return () => {
      isMountedRef.current = false;
      stopGpsSubsystems();
      if (permStatus) {
        permStatus.removeEventListener('change', handlePermChange);
      }
    };
  }, [isPlacementActive, refreshGpsLocation, stopGpsSubsystems]);

  // Compute geofencing distance & lock state
  const geofenceInfo = useMemo(() => {
    if (!dudiCoordsValid || !assignedDudi) {
      return {
        configured: false,
        distanceMeter: null as number | null,
        withinRadius: false,
      };
    }
    if (gpsState.status !== 'ready') {
      return {
        configured: true,
        distanceMeter: null as number | null,
        withinRadius: false,
      };
    }
    const distance = calculateHaversineMeters(
      gpsState.lat,
      gpsState.lng,
      Number(assignedDudi.latitude),
      Number(assignedDudi.longitude)
    );
    return {
      configured: true,
      distanceMeter: distance,
      withinRadius: distance <= radiusLimit,
    };
  }, [dudiCoordsValid, assignedDudi, gpsState, radiusLimit]);

  // Reminder evaluation & browser Notification API dispatch
  const reminder = useMemo(
    () => evaluateAttendanceReminder(todayRecord, nowClock),
    [todayRecord, nowClock]
  );

  useEffect(() => {
    if (
      !isPlacementActive ||
      typeof Notification === 'undefined' ||
      notifPerm !== 'granted' ||
      !reminder.isUrgentWindow ||
      (reminder.kind !== 'masuk' && reminder.kind !== 'pulang')
    ) {
      return;
    }
    const key = `${today}_${reminder.kind}`;
    if (notifiedKeyRef.current === key) return;
    notifiedKeyRef.current = key;
    try {
      new Notification(`PantauVokasi · ${reminder.title}`, {
        body: reminder.message,
      });
    } catch {
      // Ignore environments restricting Notification constructor
    }
  }, [isPlacementActive, notifPerm, reminder, today]);

  const handleRequestNotificationPermission = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const res = await Notification.requestPermission();
      setNotifPerm(res);
    } catch {
      // Ignore permission rejection
    }
  };

  // Live Camera Lifecycle & Cleanup
  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  }, []);

  const startFrontCamera = useCallback(
    async (preferredFacing: 'user' | 'environment' = cameraFacing) => {
      stopCameraStream();
      setCameraError('');
      setCapturedPhoto(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError(
          'Kamera langsung tidak tersedia pada perangkat atau browser ini. Gunakan HTTPS atau perangkat berkamera.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: preferredFacing },
              width: { ideal: 640 },
              height: { ideal: 480 },
            },
            audio: false,
          });
        } catch {
          // Fallback to default camera if facingMode constraint is unsupported on desktop
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (!isMountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'Izin kamera ditolak. Klik ikon gembok/kamera di bilah alamat browser dan izinkan akses kamera untuk mengambil swafoto presensi.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError(
            'Kamera tidak terdeteksi pada perangkat ini. Pastikan webcam atau kamera depan aktif.'
          );
        } else {
          setCameraError(
            'Kamera gagal dibuka. Pastikan tidak sedang dipakai aplikasi lain lalu coba lagi.'
          );
        }
      }
    },
    [cameraFacing, stopCameraStream]
  );

  useEffect(() => {
    if (cameraMode && !capturedPhoto && videoRef.current && streamRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
        void videoRef.current.play().catch(() => {});
      }
    }
  }, [cameraMode, capturedPhoto, cameraReady]);

  useEffect(() => {
    if (!isPlacementActive) {
      stopCameraStream();
      setCameraMode(null);
      setCapturedPhoto(null);
      setCameraError('');
      setAbsenceModalOpen(false);
      setLocationPickerOpen(false);
      return;
    }
    if (cameraMode) {
      void startFrontCamera(cameraFacing);
    } else {
      stopCameraStream();
      setCapturedPhoto(null);
      setCameraError('');
    }
    return () => {
      stopCameraStream();
    };
  }, [isPlacementActive, cameraMode, cameraFacing, startFrontCamera, stopCameraStream]);

  const handleOpenCamera = (mode: 'masuk' | 'pulang') => {
    if (!isPlacementActive) return;
    setFeedback(null);
    if (cameraMode !== mode) {
      setCapturedPhoto(null);
      setCameraError('');
      setCameraMode(mode);
    }
    window.setTimeout(() => {
      selfieStudioRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const handleToggleCameraFacing = () => {
    setCameraFacing((prev) => (prev === 'user' ? 'environment' : 'user'));
  };

  const handleCaptureSelfie = () => {
    if (!videoRef.current || !cameraReady || !activePlacement) return;
    try {
      const { hhmm, hhmmss } = getNowTimeParts();
      const result = captureWatermarkedSelfie(videoRef.current, {
        namaSiswa: activePlacement.siswaName,
        namaPerusahaan: activePlacement.perusahaanName,
        tanggal: today,
        jam: hhmmss,
        lat: gpsState.status === 'ready' ? gpsState.lat : 0,
        lng: gpsState.status === 'ready' ? gpsState.lng : 0,
        jarakMeter: geofenceInfo.distanceMeter,
        tipeLabel: cameraMode === 'pulang' ? 'PULANG' : 'MASUK',
        mirror: cameraFacing === 'user',
      });
      setCapturedPhoto({ ...result, jam: hhmm });
      stopCameraStream();
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'Gagal menangkap swafoto.'
      );
    }
  };

  const handleSubmitSelfieAttendance = async () => {
    if (!activePlacement || !capturedPhoto || !cameraMode || submittingCamera) {
      return;
    }
    if (gpsState.status !== 'ready') {
      setCameraError('Koordinat GPS tidak valid.');
      return;
    }

    setSubmittingCamera(true);
    setCameraError('');
    const finalLokasiNote =
      gpsState.mode === 'manual_map' && !lokasiNote.includes('[Peta In-Frame]')
        ? `${lokasiNote.trim() || 'Hadir di unit kerja mitra DU/DI'} [Peta In-Frame]`.slice(
            0,
            240
          )
        : lokasiNote;
    try {
      if (cameraMode === 'masuk') {
        const statusKehadiran = isLateCheckIn(capturedPhoto.jam)
          ? 'terlambat'
          : 'hadir';
        await recordAbsensiCheckIn({
          placement: activePlacement,
          actorUid,
          actorName,
          actorRole: effectiveRole,
          tanggal: today,
          jamMasuk: capturedPhoto.jam,
          statusKehadiran,
          catatanLokasi: finalLokasiNote,
          fotoMasukUrl: capturedPhoto.dataUrl,
          masukLat: gpsState.lat,
          masukLng: gpsState.lng,
          masukJarakMeter: geofenceInfo.distanceMeter,
          masterSiswaRecord: matchedMasterSiswa,
        });
        setFeedback({
          type: 'success',
          text: `Absen Masuk tercatat pukul ${capturedPhoto.jam} WIB (${getStatusKehadiranLabel(
            statusKehadiran
          )}) · Jarak ${geofenceInfo.distanceMeter ?? '-'} m.`,
        });
      } else if (todayRecord) {
        await recordAbsensiCheckOut(todayRecord.id, capturedPhoto.jam, finalLokasiNote, {
          actorUid,
          fotoPulangUrl: capturedPhoto.dataUrl,
          pulangLat: gpsState.lat,
          pulangLng: gpsState.lng,
          pulangJarakMeter: geofenceInfo.distanceMeter,
        });
        setFeedback({
          type: 'success',
          text: `Absen Pulang tercatat pukul ${capturedPhoto.jam} WIB dengan swafoto & GPS terverifikasi.`,
        });
      }
      setCameraMode(null);
      setCapturedPhoto(null);
    } catch (err) {
      setCameraError(
        err instanceof Error ? err.message : 'Gagal menyimpan presensi ke server.'
      );
    } finally {
      setSubmittingCamera(false);
    }
  };

  const handleProofFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activePlacement) return;
    setAbsenceError('');
    try {
      const { hhmmss } = getNowTimeParts();
      const compressed = await compressProofImageFile(file, {
        namaSiswa: activePlacement.siswaName,
        namaPerusahaan: activePlacement.perusahaanName,
        tanggal: today,
        jam: hhmmss,
        lat: gpsState.status === 'ready' ? gpsState.lat : 0,
        lng: gpsState.status === 'ready' ? gpsState.lng : 0,
        jarakMeter: geofenceInfo.distanceMeter,
        tipeLabel: absenceType.toUpperCase(),
      });
      setAbsenceProof(compressed);
    } catch (err) {
      setAbsenceError(
        err instanceof Error ? err.message : 'Gagal memproses gambar bukti.'
      );
    }
  };

  const handleSubmitAbsence = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlacement || todayRecord || submittingAbsence) return;
    if (absenceReason.trim().length < 5) {
      setAbsenceError('Mohon tuliskan alasan izin/sakit/tugas luar minimal 5 karakter.');
      return;
    }
    setSubmittingAbsence(true);
    setAbsenceError('');
    try {
      const jam = nowHHMM();
      await recordAbsensiCheckIn({
        placement: activePlacement,
        actorUid,
        actorName,
        actorRole: effectiveRole,
        tanggal: today,
        jamMasuk: jam,
        statusKehadiran: absenceType,
        catatanLokasi: `${getStatusKehadiranLabel(absenceType)} · ${absenceReason.trim().slice(0, 140)}`,
        buktiIzinUrl: absenceProof?.dataUrl || '',
        masukLat: gpsState.status === 'ready' ? gpsState.lat : null,
        masukLng: gpsState.status === 'ready' ? gpsState.lng : null,
        masukJarakMeter: geofenceInfo.distanceMeter,
        alasanKetidakhadiran: absenceReason.trim(),
        masterSiswaRecord: matchedMasterSiswa,
      });
      setFeedback({
        type: 'success',
        text: `Pengajuan ${getStatusKehadiranLabel(absenceType)} hari ini berhasil dikirim dan disinkronkan.`,
      });
      setAbsenceModalOpen(false);
      setAbsenceReason('');
      setAbsenceProof(null);
    } catch (err) {
      setAbsenceError(
        err instanceof Error ? err.message : 'Gagal mengirim pengajuan ketidakhadiran.'
      );
    } finally {
      setSubmittingAbsence(false);
    }
  };

  const locationReadyForSubmit =
    gpsState.status === 'ready' &&
    (!geofenceInfo.configured || geofenceInfo.withinRadius);

  const pendingCheckIn = isPlacementActive && !todayRecord;
  const pendingCheckOut =
    isPlacementActive &&
    Boolean(todayRecord) &&
    !todayRecord?.jamPulang &&
    (todayRecord?.statusKehadiran === 'hadir' ||
      todayRecord?.statusKehadiran === 'terlambat');
  const activeSelfieStep: 'masuk' | 'pulang' | null = pendingCheckIn
    ? 'masuk'
    : pendingCheckOut
      ? 'pulang'
      : null;

  const canCheckInRegular = pendingCheckIn && locationReadyForSubmit;
  const canCheckOutRegular = pendingCheckOut && locationReadyForSubmit;

  const { hhmmss } = getNowTimeParts(nowClock);

  if (!isPlacementActive) {
    const placementStatus = latestPlacement?.status;
    const isSuspended = placementStatus === 'ditangguhkan';
    const isCompleted = placementStatus === 'selesai';
    const pendingMasterCompany =
      studentMasterRecord?.namaPerusahaan?.trim() &&
      studentMasterRecord.namaPerusahaan.trim().toLowerCase() !== 'belum ditempatkan'
        ? studentMasterRecord.namaPerusahaan.trim()
        : '';

    const lockTitle = isSuspended
      ? 'Penempatan DU/DI Sedang Ditangguhkan'
      : isCompleted
        ? 'Periode Penempatan PKL Telah Selesai'
        : 'Menunggu Penempatan Industri / DU/DI';

    const lockDescription = isSuspended
      ? `Penempatan PKL Anda di ${latestPlacement?.perusahaanName || 'mitra DU/DI'} saat ini ditangguhkan oleh Admin Sekolah. Fitur presensi akan aktif kembali setelah status penempatan diaktifkan.`
      : isCompleted
        ? `Penempatan PKL Anda di ${latestPlacement?.perusahaanName || 'mitra DU/DI'} telah berstatus selesai. Fitur presensi harian sudah dinonaktifkan.`
        : 'Admin Sekolah belum menetapkan penempatan industri / mitra DU/DI Anda. Sebelum penempatan DU/DI aktif, fitur presensi (GPS, Swafoto Masuk/Pulang, dan Izin) dinonaktifkan sementara.';

    return (
      <div className="space-y-4">
        <div className="pv-surface border rounded-2xl p-4 sm:p-6 space-y-5 min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--pv-warn-accent)]">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Fitur Presensi Dinonaktifkan · {today}</span>
              </div>
              <h2 className="mt-1 font-display text-lg sm:text-xl font-bold pv-heading">
                Absensi Masuk ({JAM_MASUK_TARGET}) &amp; Pulang ({JAM_PULANG_TARGET})
              </h2>
              <p className="mt-1 text-xs pv-text-muted break-words">
                {isSuspended && latestPlacement
                  ? `${latestPlacement.perusahaanName} · Status: Ditangguhkan`
                  : isCompleted && latestPlacement
                    ? `${latestPlacement.perusahaanName} · Status: Selesai`
                    : 'Menunggu penetapan penempatan DU/DI oleh Admin Sekolah'}
              </p>
            </div>
            <div className="text-right font-mono tabular-nums shrink-0">
              <div className="text-lg font-bold pv-heading">{hhmmss}</div>
              <div className="text-[11px] pv-text-muted">WIB · Sen–Jum</div>
            </div>
          </div>

          <div className="rounded-2xl border pv-warn-box p-4 sm:p-5 space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl pv-surface border flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5 text-[var(--pv-warn-accent)]" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <h3 className="font-display text-sm sm:text-base font-bold">
                  {lockTitle}
                </h3>
                <p className="text-xs leading-relaxed opacity-95">
                  {lockDescription}
                </p>
                {pendingMasterCompany && !latestPlacement && (
                  <p className="text-[11px] leading-relaxed opacity-90 pt-0.5">
                    Catatan: Nama perusahaan{' '}
                    <span className="font-semibold">{pendingMasterCompany}</span>{' '}
                    sudah tercatat di data induk, namun ikatan Penempatan PKL aktif oleh Admin Sekolah masih diperlukan untuk membuka fitur presensi.
                  </p>
                )}
              </div>
            </div>

            {onNavigate && !latestPlacement && (
              <div className="pt-1 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigate('pengajuan_dudi')}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl pv-surface border pv-heading text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:border-[var(--pv-accent-text)]"
                >
                  <Building2 className="w-3.5 h-3.5 pv-accent-text" />
                  <span>Ajukan Tempat PKL Mandiri</span>
                </button>
              </div>
            )}
          </div>

          <div
            aria-disabled="true"
            className="grid grid-cols-1 sm:grid-cols-3 gap-3 opacity-45 select-none"
          >
            <button
              type="button"
              disabled
              className="min-h-[48px] px-4 py-3 rounded-xl pv-surface-subtle border pv-text-muted text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-not-allowed"
            >
              <Lock className="w-4 h-4 shrink-0" />
              <span>Absen Masuk (Swafoto)</span>
            </button>

            <button
              type="button"
              disabled
              className="min-h-[48px] px-4 py-3 rounded-xl pv-surface-subtle border pv-text-muted text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-not-allowed"
            >
              <Lock className="w-4 h-4 shrink-0" />
              <span>Absen Pulang (Swafoto)</span>
            </button>

            <button
              type="button"
              disabled
              className="min-h-[48px] px-4 py-3 rounded-xl pv-surface-subtle border pv-text-muted text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-not-allowed"
            >
              <Lock className="w-4 h-4 shrink-0" />
              <span>Izin / Sakit / Tugas Luar</span>
            </button>
          </div>

          <p className="text-[11px] pv-text-muted leading-relaxed">
            Fitur GPS presensi dan kamera swafoto otomatis dibuka segera setelah Admin Sekolah menetapkan penempatan DU/DI Anda dengan status <span className="font-semibold">Aktif</span>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Smart Check-In / Check-Out Reminder Banner */}
      <div
        className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          reminder.isUrgentWindow ? 'pv-warn-box' : 'pv-surface'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl pv-surface-subtle border flex items-center justify-center shrink-0">
            {reminder.isUrgentWindow ? (
              <BellRing className="w-5 h-5 text-[var(--pv-warn-accent)]" />
            ) : (
              <Bell className="w-5 h-5 pv-accent-text" />
            )}
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm font-bold pv-heading">
              {reminder.title}
            </div>
            <p className="text-xs pv-text-secondary mt-0.5 leading-relaxed break-words">
              {reminder.message}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {typeof Notification !== 'undefined' && notifPerm === 'default' && (
            <button
              type="button"
              onClick={() => void handleRequestNotificationPermission()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5 pv-accent-text" />
              <span>Aktifkan Pengingat</span>
            </button>
          )}
          {typeof Notification !== 'undefined' && notifPerm === 'granted' && (
            <span className="text-[11px] font-semibold pv-accent-text whitespace-nowrap">
              Notifikasi Perangkat Aktif
            </span>
          )}
        </div>
      </div>

      {/* Main Presensi Geofence & Camera Card */}
      <div className="pv-surface border rounded-2xl p-4 sm:p-6 space-y-5 min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold pv-accent-text">
              Presensi GPS &amp; Swafoto Langsung · {today}
            </div>
            <h2 className="mt-1 font-display text-lg sm:text-xl font-bold pv-heading">
              Absensi Masuk ({JAM_MASUK_TARGET}) &amp; Pulang ({JAM_PULANG_TARGET})
            </h2>
            <p className="mt-1 text-xs pv-text-muted break-words">
              {activePlacement
                ? `${activePlacement.perusahaanName} · Pembimbing: ${activePlacement.guruName}`
                : 'Menunggu penempatan PKL oleh Admin Sekolah'}
            </p>
          </div>
          <div className="text-right font-mono tabular-nums shrink-0">
            <div className="text-lg font-bold pv-heading">{hhmmss}</div>
            <div className="text-[11px] pv-text-muted">WIB · Sen–Jum</div>
          </div>
        </div>

        {/* Today's Check-in & Check-out Cards with Swafoto Thumbnails */}
        <div className="grid grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl pv-surface-subtle border flex items-start justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-[11px] pv-text-muted">Jam Masuk</div>
              <div className="mt-1 font-mono text-xl font-bold pv-heading tabular-nums">
                {todayRecord?.jamMasuk || '--:--'}
              </div>
              {todayRecord && (
                <div className="mt-1 text-[11px] font-semibold pv-accent-text">
                  {getStatusKehadiranLabel(todayRecord.statusKehadiran)}
                </div>
              )}
            </div>
            {todayRecord && isSafeImageDataUrl(todayRecord.fotoMasukUrl) && (
              <button
                type="button"
                onClick={() =>
                  setLightboxPhoto({
                    url: todayRecord.fotoMasukUrl!,
                    title: `Swafoto Masuk · ${todayRecord.jamMasuk} WIB`,
                  })
                }
                className="relative w-14 h-14 rounded-xl overflow-hidden border shrink-0 group cursor-pointer"
                title="Perbesar swafoto masuk"
              >
                <img
                  src={todayRecord.fotoMasukUrl}
                  alt="Swafoto Masuk Hari Ini"
                  className="w-full h-full object-cover"
                />
                <span className="absolute inset-0 bg-slate-950/35 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
                  <ZoomIn className="w-4 h-4" />
                </span>
              </button>
            )}
          </div>
          <div className="p-3.5 rounded-xl pv-surface-subtle border flex items-start justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-[11px] pv-text-muted">Jam Pulang</div>
              <div className="mt-1 font-mono text-xl font-bold pv-heading tabular-nums">
                {todayRecord?.jamPulang || '--:--'}
              </div>
              {todayRecord?.verifikasiDudi && (
                <div className="mt-1 text-[11px] pv-text-muted capitalize">
                  DU/DI: {todayRecord.verifikasiDudi}
                </div>
              )}
            </div>
            {todayRecord && isSafeImageDataUrl(todayRecord.fotoPulangUrl) && (
              <button
                type="button"
                onClick={() =>
                  setLightboxPhoto({
                    url: todayRecord.fotoPulangUrl!,
                    title: `Swafoto Pulang · ${todayRecord.jamPulang} WIB`,
                  })
                }
                className="relative w-14 h-14 rounded-xl overflow-hidden border shrink-0 group cursor-pointer"
                title="Perbesar swafoto pulang"
              >
                <img
                  src={todayRecord.fotoPulangUrl}
                  alt="Swafoto Pulang Hari Ini"
                  className="w-full h-full object-cover"
                />
                <span className="absolute inset-0 bg-slate-950/35 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white">
                  <ZoomIn className="w-4 h-4" />
                </span>
              </button>
            )}
          </div>
        </div>

        {/* GPS Geofencing Status Box */}
        <div
          className={`rounded-xl border p-3.5 sm:p-4 space-y-2.5 ${
            !activePlacement || !geofenceInfo.configured
              ? 'pv-surface-subtle'
              : gpsState.status === 'error'
                ? 'pv-danger-box'
                : gpsState.status === 'loading'
                  ? 'pv-surface-subtle'
                  : geofenceInfo.withinRadius
                    ? 'pv-accent-soft'
                    : 'pv-warn-box'
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              {gpsState.status === 'ready' && geofenceInfo.configured ? (
                geofenceInfo.withinRadius ? (
                  <CheckCircle2 className="w-5 h-5 pv-accent-text shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-[var(--pv-warn-accent)] shrink-0 mt-0.5" />
                )
              ) : gpsState.status === 'error' && geofenceInfo.configured ? (
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              ) : (
                <MapPin className="w-5 h-5 pv-accent-text shrink-0 mt-0.5" />
              )}

              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`text-xs sm:text-sm font-bold ${
                      gpsState.status === 'error' ? '' : 'pv-heading'
                    }`}
                  >
                    {!activePlacement
                      ? 'Penempatan PKL Belum Aktif'
                      : !geofenceInfo.configured
                        ? 'Koordinat GPS DU/DI Belum Diatur Admin'
                        : gpsState.status === 'loading'
                          ? gpsState.phaseText
                          : gpsState.status === 'error'
                            ? gpsState.diagnostics.title
                            : geofenceInfo.withinRadius
                              ? `Di Lokasi DU/DI — Jarak: ${geofenceInfo.distanceMeter} meter`
                              : `Di Luar Area DU/DI — Jarak: ${geofenceInfo.distanceMeter} meter`}
                  </span>

                  {gpsState.status === 'ready' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md pv-surface border pv-heading text-[10px] font-semibold">
                      {gpsState.mode === 'gps' ? (
                        <MapPin className="w-3 h-3 pv-accent-text" />
                      ) : gpsState.mode === 'manual_map' ? (
                        <Crosshair className="w-3 h-3 pv-accent-text" />
                      ) : (
                        <Wifi className="w-3 h-3 pv-accent-text" />
                      )}
                      <span>
                        {gpsState.mode === 'gps'
                          ? 'GPS Presisi'
                          : gpsState.mode === 'manual_map'
                            ? 'Peta In-Frame'
                            : 'Lokasi Jaringan'}
                      </span>
                    </span>
                  )}
                </div>

                <div
                  className={`text-[11px] font-mono tabular-nums break-words ${
                    gpsState.status === 'error' ? '' : 'pv-text-secondary'
                  }`}
                >
                  {gpsState.status === 'ready' && (
                    <>
                      Posisi Anda: {gpsState.lat.toFixed(6)}, {gpsState.lng.toFixed(6)} (±
                      {gpsState.accuracy} m) · Radius izin: {radiusLimit} m ·{' '}
                      {gpsState.updatedAt} WIB
                      {gpsState.isRefining && (
                        <span className="font-sans ml-1.5 pv-accent-text font-medium">
                          · Mempertajam akurasi GPS...
                        </span>
                      )}
                    </>
                  )}
                  {gpsState.status === 'loading' && (
                    <span className="font-sans">
                      Mengambil koordinat GPS presisi tinggi dengan cadangan lokasi jaringan Wi-Fi/seluler otomatis.
                    </span>
                  )}
                  {gpsState.status === 'error' && (
                    <div className="font-sans space-y-1">
                      <p className="font-medium">{gpsState.diagnostics.message}</p>
                      <p className="opacity-90">{gpsState.diagnostics.hint}</p>
                    </div>
                  )}
                  {!activePlacement && (
                    <span className="font-sans block mt-0.5">
                      Hubungi Admin Sekolah untuk menetapkan penempatan DU/DI Anda sebelum melakukan presensi.
                    </span>
                  )}
                  {activePlacement && !geofenceInfo.configured && (
                    <span className="font-sans block mt-0.5">
                      Koordinat DU/DI belum dikunci Admin Sekolah — presensi swafoto tetap dapat dilakukan dengan mencatat titik lokasi Anda saat ini untuk diverifikasi Pembimbing DU/DI.
                    </span>
                  )}
                </div>

                {gpsState.status === 'ready' && gpsState.refreshWarning && (
                  <div className="text-[11px] font-medium opacity-90">
                    {gpsState.refreshWarning}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {gpsState.status === 'ready' &&
                buildSafeGoogleMapsUrl(gpsState.lat, gpsState.lng) && (
                  <a
                    href={buildSafeGoogleMapsUrl(gpsState.lat, gpsState.lng) || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-3 py-1.5 rounded-lg pv-surface border text-[11px] font-semibold inline-flex items-center gap-1 pv-accent-text"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>Peta Saya</span>
                  </a>
                )}
              {(gpsState.status === 'error' ||
                (gpsState.status === 'ready' &&
                  (gpsState.mode !== 'gps' || !geofenceInfo.withinRadius))) && (
                <button
                  type="button"
                  onClick={() => setLocationPickerOpen(true)}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg pv-btn-primary text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>Tentukan Lokasi di Peta</span>
                </button>
              )}
              <button
                type="button"
                disabled={isRefreshingGps}
                onClick={() => void refreshGpsLocation()}
                className="min-h-[36px] px-3 py-1.5 rounded-lg pv-surface border pv-heading text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    gpsState.status === 'loading' || isRefreshingGps ? 'animate-spin' : ''
                  }`}
                />
                <span>{isRefreshingGps ? 'Memindai...' : 'Perbarui GPS'}</span>
              </button>
            </div>
          </div>

          {geofenceInfo.configured &&
            gpsState.status === 'ready' &&
            !geofenceInfo.withinRadius && (
              <div className="pt-2 border-t border-black/10 dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="flex items-start gap-1.5 font-medium">
                  <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Absen reguler dikunci karena jarak melebihi {radiusLimit} m.{' '}
                    {gpsState.accuracy > radiusLimit
                      ? `Akurasi lokasi saat ini (±${gpsState.accuracy} m) cukup lebar; coba aktifkan GPS presisi di ponsel/luar ruangan lalu klik Perbarui GPS, atau gunakan pengajuan Tugas Luar/Izin.`
                      : 'Gunakan pengajuan Tugas Luar/Izin jika sedang bertugas di luar kantor.'}
                  </span>
                </div>
                {!todayRecord && (
                  <button
                    type="button"
                    onClick={() => {
                      setAbsenceType('tugas_luar');
                      setAbsenceModalOpen(true);
                    }}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl pv-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Ajukan Izin / Tugas Luar
                  </button>
                )}
              </div>
            )}
        </div>

        {/* Inline Live Swafoto Studio directly on Siswa Dashboard */}
        {activePlacement && activeSelfieStep && (
          <div
            ref={selfieStudioRef}
            className="rounded-2xl border pv-surface-subtle p-3.5 sm:p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-lg pv-accent-soft flex items-center justify-center shrink-0">
                  <Camera className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold pv-heading">
                    {activeSelfieStep === 'masuk'
                      ? 'Swafoto Langsung — Absen Masuk'
                      : 'Swafoto Langsung — Absen Pulang'}
                  </div>
                  <div className="text-[11px] pv-text-muted truncate">
                    Ambil swafoto langsung dengan watermark lokasi &amp; jam WIB otomatis
                  </div>
                </div>
              </div>

              {cameraMode && !capturedPhoto && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleCameraFacing}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg pv-surface border pv-heading text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    title="Ganti kamera depan/belakang"
                  >
                    <SwitchCamera className="w-3.5 h-3.5 pv-accent-text" />
                    <span>Ganti Kamera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraMode(null)}
                    aria-label="Tutup kamera"
                    className="min-h-[34px] px-2.5 py-1 rounded-lg pv-surface border pv-heading text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Tutup</span>
                  </button>
                </div>
              )}
            </div>

            {cameraError && (
              <div className="p-3 rounded-xl pv-danger-box border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{cameraError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void startFrontCamera(cameraFacing)}
                  className="min-h-[34px] px-3 py-1 rounded-lg pv-surface border pv-heading text-[11px] font-semibold shrink-0 cursor-pointer"
                >
                  Coba Buka Kamera
                </button>
              </div>
            )}

            {/* Inline Viewfinder / Captured Watermarked Selfie / Idle Prompt */}
            {cameraMode ? (
              <div className="space-y-3">
                <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 aspect-[4/3] max-h-80 w-full flex items-center justify-center">
                  {capturedPhoto && isSafeImageDataUrl(capturedPhoto.dataUrl) ? (
                    <img
                      src={capturedPhoto.dataUrl}
                      alt="Pratinjau Swafoto Presensi dengan Watermark"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <>
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className={`w-full h-full object-cover ${
                          cameraFacing === 'user' ? 'scale-x-[-1]' : ''
                        }`}
                      />
                      {!cameraReady && !cameraError && (
                        <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-300 px-4 text-center">
                          Membuka kamera perangkat untuk swafoto...
                        </div>
                      )}
                      {cameraReady && (
                        <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-slate-950/90 via-slate-950/60 to-transparent px-3 py-2.5 text-[10px] font-mono text-slate-200 pointer-events-none">
                          <div className="font-sans font-bold text-white truncate">
                            {activePlacement.siswaName} · {activePlacement.perusahaanName}
                          </div>
                          <div className="text-emerald-300">
                            {today} {hhmmss} WIB · GPS:{' '}
                            {gpsState.status === 'ready'
                              ? `${gpsState.lat.toFixed(5)}, ${gpsState.lng.toFixed(5)}`
                              : 'Menunggu titik GPS'}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {capturedPhoto ? (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs pv-surface border rounded-xl px-3.5 py-2.5">
                      <span className="pv-text-secondary font-medium">
                        Watermark nama, waktu &amp; GPS terpasang
                      </span>
                      <span className="font-mono font-semibold pv-accent-text tabular-nums">
                        {(capturedPhoto.byteSize / 1024).toFixed(1)} KB ·{' '}
                        {capturedPhoto.format.toUpperCase()} (&lt; 80 KB)
                      </span>
                    </div>

                    {!locationReadyForSubmit && (
                      <div className="p-2.5 rounded-xl pv-warn-box border text-[11px] font-medium">
                        {gpsState.status !== 'ready'
                          ? 'Titik GPS belum siap. Klik Perbarui GPS atau Tentukan Lokasi di Peta sebelum mengirim absen.'
                          : `Anda berada di luar radius DU/DI (${geofenceInfo.distanceMeter} m > ${radiusLimit} m). Gunakan Tentukan Lokasi di Peta atau ajukan Izin / Tugas Luar.`}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={submittingCamera}
                        onClick={() => void startFrontCamera(cameraFacing)}
                        className="min-h-[44px] px-4 py-2.5 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4" />
                        <span>Foto Ulang</span>
                      </button>
                      <button
                        type="button"
                        disabled={submittingCamera || !locationReadyForSubmit}
                        onClick={() => void handleSubmitSelfieAttendance()}
                        className="min-h-[44px] px-4 py-2.5 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>
                          {submittingCamera
                            ? 'Menyimpan...'
                            : activeSelfieStep === 'pulang'
                              ? 'Kirim Absen Pulang'
                              : 'Kirim Absen Masuk'}
                        </span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-end gap-2.5">
                    <button
                      type="button"
                      disabled={!cameraReady}
                      onClick={handleCaptureSelfie}
                      className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      <span>Ambil Swafoto Sekarang</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed pv-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl pv-surface-subtle border flex items-center justify-center shrink-0">
                    <Camera className="w-5 h-5 pv-accent-text" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold pv-heading">
                      Kamera Swafoto Siap Diaktifkan
                    </div>
                    <p className="text-[11px] pv-text-muted">
                      Klik tombol di samping untuk menyalakan kamera dan mengambil swafoto{' '}
                      {activeSelfieStep === 'pulang' ? 'absen pulang' : 'absen masuk'}.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleOpenCamera(activeSelfieStep)}
                  className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Buka Kamera Swafoto</span>
                </button>
              </div>
            )}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium pv-text-secondary mb-1.5">
            Keterangan Lokasi / Unit Kerja Hari Ini
          </label>
          <input
            type="text"
            value={lokasiNote}
            onChange={(e) => setLokasiNote(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl border pv-input"
            placeholder="Contoh: Divisi IT Support / Workshop Engine Bay"
          />
        </div>

        {feedback && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
              feedback.type === 'success' ? 'pv-accent-soft' : 'pv-danger-box'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Tutup pesan"
              className="p-1 rounded-lg hover:opacity-75 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Primary Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            disabled={!canCheckInRegular}
            onClick={() => handleOpenCamera('masuk')}
            className="min-h-[48px] px-4 py-3 rounded-xl pv-btn-primary text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
          >
            <Camera className="w-4 h-4 text-[var(--pv-accent-icon-on-primary)] shrink-0" />
            <span>
              {todayRecord ? 'Sudah Absen Masuk' : 'Absen Masuk (Swafoto)'}
            </span>
          </button>

          <button
            type="button"
            disabled={!canCheckOutRegular}
            onClick={() => handleOpenCamera('pulang')}
            className="min-h-[48px] px-4 py-3 rounded-xl pv-btn-accent text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
          >
            <Clock className="w-4 h-4 shrink-0" />
            <span>
              {todayRecord?.jamPulang ? 'Sudah Absen Pulang' : 'Absen Pulang (Swafoto)'}
            </span>
          </button>

          <button
            type="button"
            disabled={!activePlacement || Boolean(todayRecord)}
            onClick={() => setAbsenceModalOpen(true)}
            className="min-h-[48px] px-4 py-3 rounded-xl pv-btn-ghost text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-45 cursor-pointer"
          >
            <FileText className="w-4 h-4 pv-accent-text shrink-0" />
            <span>Izin / Sakit / Tugas Luar</span>
          </button>
        </div>

        <p className="text-[11px] pv-text-muted leading-relaxed">
          Keamanan Presensi: Absen Masuk &amp; Pulang menggunakan swafoto kamera secara langsung dengan watermark otomatis (Nama, DU/DI, Jam WIB, GPS) terkompresi &lt; 80 KB. Unggah foto galeri dinonaktifkan.
        </p>
      </div>

      {/* Saved Swafoto Zoom Lightbox */}
      {lightboxPhoto && isSafeImageDataUrl(lightboxPhoto.url) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="selfie-lightbox-title"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="w-full max-w-md pv-surface-elevated border rounded-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b pv-divider flex items-center justify-between gap-2">
              <h3
                id="selfie-lightbox-title"
                className="font-display text-sm font-bold pv-heading truncate"
              >
                {lightboxPhoto.title}
              </h3>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                aria-label="Tutup pratinjau swafoto"
                className="p-1.5 rounded-lg pv-btn-ghost cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-950 flex items-center justify-center">
              <img
                src={lightboxPhoto.url}
                alt={lightboxPhoto.title}
                className="max-h-[70dvh] rounded-xl object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: OUT-OF-RADIUS / IZIN / SAKIT / TUGAS LUAR */}
      {absenceModalOpen && activePlacement && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="absence-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setAbsenceModalOpen(false)}
        >
          <div
            className="w-full max-w-md pv-surface-elevated border rounded-2xl overflow-hidden flex flex-col max-h-[90dvh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b pv-divider flex items-center justify-between gap-3">
              <h3
                id="absence-modal-title"
                className="font-display text-sm sm:text-base font-bold pv-heading"
              >
                Pengajuan Izin / Sakit / Tugas Luar
              </h3>
              <button
                type="button"
                onClick={() => setAbsenceModalOpen(false)}
                aria-label="Tutup form"
                className="p-2 rounded-xl pv-btn-ghost cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSubmitAbsence(e)}
              className="p-5 space-y-4 text-xs overflow-y-auto"
            >
              <div>
                <label className="block font-semibold pv-heading mb-1.5">
                  Jenis Pengajuan ({today})
                </label>
                <select
                  value={absenceType}
                  onChange={(e) =>
                    setAbsenceType(
                      e.target.value as 'izin' | 'sakit' | 'tugas_luar'
                    )
                  }
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border pv-input"
                >
                  <option value="tugas_luar">Tugas Luar / Dinas Lapangan</option>
                  <option value="izin">Izin Keperluan Penting</option>
                  <option value="sakit">Sakit (Dengan Surat/Bukti)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold pv-heading mb-1.5">
                  Alasan &amp; Keterangan Lokasi *
                </label>
                <textarea
                  rows={3}
                  required
                  value={absenceReason}
                  onChange={(e) => setAbsenceReason(e.target.value)}
                  placeholder="Jelaskan lokasi penugasan luar, keperluan izin, atau kondisi sakit..."
                  className="w-full px-3 py-2 rounded-xl border pv-input"
                />
              </div>

              <div>
                <label className="block font-semibold pv-heading mb-1.5">
                  Lampiran Surat / Foto Bukti (Opsional, Kompres &lt; 80 KB)
                </label>
                <label className="min-h-[42px] px-3.5 py-2 rounded-xl pv-btn-ghost border inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="w-4 h-4 pv-accent-text" />
                  <span>
                    {absenceProof
                      ? `Bukti Terlampir (${(absenceProof.byteSize / 1024).toFixed(1)} KB)`
                      : 'Pilih Foto Surat / Bukti'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleProofFileChange(e)}
                    className="hidden"
                  />
                </label>
                {absenceProof && isSafeImageDataUrl(absenceProof.dataUrl) && (
                  <img
                    src={absenceProof.dataUrl}
                    alt="Pratinjau Bukti Izin"
                    className="mt-2.5 max-h-40 rounded-xl border object-contain"
                  />
                )}
              </div>

              {absenceError && (
                <div className="p-3 rounded-xl pv-danger-box border">
                  {absenceError}
                </div>
              )}

              <div className="pt-2 border-t pv-divider flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAbsenceModalOpen(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-ghost font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingAbsence}
                  className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-primary font-semibold cursor-pointer disabled:opacity-60"
                >
                  {submittingAbsence ? 'Mengirim...' : 'Kirim Pengajuan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* MODAL 3: IN-FRAME INTERACTIVE LOCATION PICKER (NO NEW TAB NEEDED) */}
      <InFrameLocationPickerModal
        open={locationPickerOpen}
        onClose={() => setLocationPickerOpen(false)}
        initialCoords={
          gpsState.status === 'ready'
            ? { lat: gpsState.lat, lng: gpsState.lng }
            : null
        }
        targetDudi={
          dudiCoordsValid && assignedDudi
            ? {
                namaPerusahaan: assignedDudi.namaPerusahaan,
                lat: Number(assignedDudi.latitude),
                lng: Number(assignedDudi.longitude),
                radiusMeter: radiusLimit,
              }
            : null
        }
        onConfirm={(picked) => {
          stopGpsSubsystems();
          applyValidFix(
            {
              lat: picked.lat,
              lng: picked.lng,
              accuracy: picked.accuracy,
              mode: 'manual_map',
              timestamp: Date.now(),
            },
            false
          );
        }}
      />
    </div>
  );
}
