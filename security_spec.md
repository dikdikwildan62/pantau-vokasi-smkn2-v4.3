# PantauVokasi Security Specification

## 1. Data Invariants
1. **Single Auth Identity & Role Integrity**: Every user document in `/users/{uid}` is keyed by Firebase Auth `uid` with verified Google email (`email_verified == true`). Self-registered users can select `'siswa'`, `'guru'`, `'dudi'`, or `'admin'`; entering the `'admin'` dashboard additionally requires server-side Username, Password, HMAC session verification, and single-use Captcha validation.
2. **PII Isolation & Automatic Masking**: Email addresses live exclusively in `/users/{uid}` and `/admins/{uid}` and are readable only by the document owner or verified admin. Student personal data (`nisNisn`, `noHpSiswa`, `kontakOrtu`) is automatically masked in non-admin / DUDI / public views and only unmasked for `Admin Sekolah`, the assigned `Guru Pembimbing`, or the student themselves.
3. **Placement & Master DB Binding Integrity**: Every operational record (`absensi`, `jurnal_harian`, `kunjungan_lapangan`, `penilaian_pkl`, `notifications`, `chat_messages`) MUST reference an existing `/penempatan_pkl/{penempatanId}` document at creation time (`exists(...)`), and enforce strict participant UID binding (`siswaUid`, `guruUid`, `dudiUid` via `placementMatches(...)`). `database_pkl` supports optional relational UID bindings (`siswaUid`, `guruUid`, `dudiUid`) for strict server-side role scoping. Real-time notifications cover `penempatan_baru`, `jurnal_baru`, `jurnal_revisi`, `jurnal_disetujui`, `absensi_baru`, `kunjungan_baru`, `nilai_masuk`, and `chat_baru`.
4. **Role-Partitioned Field Mutations**:
   - **Admin Sekolah**: Full CRUD on `database_pkl`, `mitra_dudi`, `pkl_settings`, `penilaian_pkl`, `penempatan_pkl`, and encrypted backup/restore.
   - **Guru Pembimbing Sekolah**: Read/update monitoring, attendance verification, journal review, report/defense status, and **Nilai Sekolah** (`nilaiSekolah` / `nilaiLaporan`) ONLY on assigned students; blocked from `nilaiDudi`, master DB deletion, or weight/KKM changes.
   - **Instruktur Lapangan (DU/DI)**: Read/update attendance verification, journal review, monitoring follow-ups, and **Nilai DU/DI** (`nilaiDudi` / industry scores) ONLY on company-assigned students; blocked from `nilaiSekolah`, other companies' students, or master DB deletion.
   - **Siswa PKL**: Read-only on own internship record & grades; write limited to own check-in/out and draft/revision journals (`menunggu` / `perlu_revisi`).
5. **Terminal State Locking**: Once a `jurnal_harian` document reaches `statusReview == 'disetujui'` or `penilaian_pkl` reaches `statusFinal == 'final'`, non-admin users cannot modify or revert it.
6. **Immutable Audit Trail, Sanitization & Encrypted Backup**: All `createdAt`/`updatedAt` timestamps must match `request.time` and all mutable documents enforce `updatedBy == request.auth.uid` (`enforcesAuditStamp()`). `security_audit_logs` is append-only (covers grade updates, deletions, settings, Excel import/export, and backup/restore). Excel uploads are capped at **5 MB** (`.xlsx`/`.csv` only) with formula/HTML/operator-key neutralization, and backups use PBKDF2-SHA256 + AES-256-GCM encryption.

## 2. Attack Payloads Blocked by Security Rules & Validators (All Denied)
1. **Unverified Admin Elevation**: Unverified user (`email_verified: false`) or mismatched UID attempting to create `/users/{uid}` or `/admins/{uid}`.
2. **Shadow Field Injection**: Creating `/jurnal_harian/{id}` or `/database_pkl/{id}` with extra ghost fields.
3. **Cross-Role Score Tampering**: Guru modifying `nilaiDudi`, or DUDI modifying `nilaiSekolah`/`nilaiLaporan`.
4. **PII Blanket Scraping**: Non-admin calling `get` or `list` on `/users`, `/database_pkl`, or `/penempatan_pkl` without participant/admin scope.
5. **Unfiltered List Query**: Non-admin calling `list` on `/jurnal_harian`, `/database_pkl`, or `/penilaian_pkl` without filtering by their `siswaUid`, `guruUid`, or `dudiUid`.
6. **ID Poisoning**: Creating a document with oversized or path-traversal IDs (`../hack`).
7. **Timestamp Forgery**: Submitting `createdAt` backdated instead of `request.time`.
8. **Orphaned Operational Write**: Creating an `/absensi/{id}` referencing a non-existent `penempatanId`.
9. **Unauthorized Journal Approval**: A student updating their own `/jurnal_harian/{id}` to `statusReview: "disetujui"`.
10. **Terminal State Bypass**: A mentor modifying a `penilaian_pkl` record after `statusFinal == "final"`.
11. **Spreadsheet Formula & Operator Injection**: Uploading `=CMD`, `=HYPERLINK`, `<script>`, `__proto__`, or `$gt` keys inside `.xlsx`/`.csv` files.
12. **Audit Log Tampering**: Any user attempting `update` or `delete` on `/security_audit_logs/{id}`.
13. **Master Record Spoofing / Duplicate Claim**: A student or teacher submitting self-edited NISN/NIP/Jurusan or claiming a `/master_role_registry/{masterId}` already bound to another `uid`.
14. **Registry Enumeration**: Any non-admin user attempting `list` on `/master_role_registry`. Role-scoped onboarding autocomplete strictly reads from the PII-free split collection `/onboarding_directory/{masterId}` (only `role`, `fullName`, `fullNameLower`, and `subtitle`) and `/users_directory/{uid}`, never exposing `identifierNumber` (NISN/NIP), `claimedUid`, or contact fields.


