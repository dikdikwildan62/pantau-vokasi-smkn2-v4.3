# Panduan Deploy PantauVokasi ke Vercel (`*.vercel.app`)

Aplikasi PantauVokasi sudah dilengkapi konfigurasi siap pakai untuk Vercel:
- `vercel.json` — Konfigurasi build Vite (`dist/`), rewrite SPA, dan routing `/api/*` ke Vercel Serverless Function.
- `api/index.ts` — Serverless entry point untuk endpoint backend (`/api/health`, `/api/admin-gate/*`, `/api/onboarding/*`).
- `src/server/apiApp.ts` — Modul Express API yang dipakai bersama oleh server lokal (`server.ts`) dan Vercel (`api/index.ts`).

---

## Langkah Deploy ke Vercel

### 1. Push Kode ke GitHub / GitLab / Bitbucket
Pastikan seluruh perubahan terbaru sudah di-commit dan di-push ke repositori Git Anda (atau deploy langsung via Vercel CLI `vercel --prod`).

### 2. Import Project di Dashboard Vercel
1. Buka [https://vercel.com/new](https://vercel.com/new) dan pilih repositori aplikasi ini.
2. Pastikan pengaturan Build terdeteksi otomatis dari `vercel.json`:
   - **Framework Preset**: `Vite`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`

### 3. Tambahkan Environment Variables di Vercel (Wajib untuk Admin Gate)
Masuk ke **Project Settings -> Environment Variables** di Vercel, lalu tambahkan untuk **Production** (dan Preview jika perlu):

| Nama Variabel | Keterangan | Contoh |
| --- | --- | --- |
| `ADMIN_GATE_USERNAME` | Username Gerbang Keamanan Admin Sekolah | `admin_pkl` |
| `ADMIN_GATE_PASSWORD` | Password kuat Gerbang Admin Sekolah | `GantiPasswordKuat!` |
| `ADMIN_GATE_SESSION_SECRET` | Kunci rahasia HMAC (min. 32 karakter acak) agar Kaptcha & sesi Admin valid di serverless | *(buat string acak 64 hex)* |

> **Catatan Penting**: Karena Vercel Serverless bersifat *stateless*, pengisian ketiga variabel di atas sangat penting agar verifikasi Kaptcha dan login Admin Sekolah selalu konsisten di setiap request. Jangan gunakan awalan `VITE_` pada variabel rahasia tersebut.

### 4. Daftarkan Domain `*.vercel.app` di Firebase Authentication (Wajib untuk Login Google)
Agar fitur **Masuk dengan Akun Google** tidak ditolak oleh Firebase (`auth/unauthorized-domain`) saat diakses lewat Vercel:
1. Buka **Firebase Console** -> pilih project `gen-lang-client-0672990497`.
2. Masuk ke **Authentication -> Settings -> Authorized domains**.
3. Klik **Add domain**, lalu masukkan domain Vercel Anda (misalnya `nama-proyek-anda.vercel.app`).

### 5. Deploy & Verifikasi
1. Klik **Deploy** (atau **Redeploy** setelah menambah Environment Variables).
2. Setelah selesai, buka URL `https://nama-proyek-anda.vercel.app/api/health` di browser.
3. Pastikan respons JSON menunjukkan `"ok": true`, `"statelessGateReady": true`, dan `"sessionSecretConfigured": true`.
