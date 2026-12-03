# Security Specification & Payload TDD — eRapor Sekolah & Pesantren v2

## 1. Data Invariants
1. **Default-Deny Baseline**: Every unspecified path under `/databases/{database}/documents` is rejected (`allow read, write: if false`).
2. **Verified Identity Gate**: All authenticated reads/writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Privilege & Role Integrity**:
   - Only Bootstrap Admin (`gushamam1981@gmail.com`, verified) or existing Admins in `/admins/{uid}` / `/role_assignments/{emailKey}` can manage `/app_config/settings`, `/admin_secrets/sheets`, `/admins/{uid}`, `/role_assignments/{emailKey}`, and `/subjects/{subjectId}`.
   - Self-registration of `/user_profiles/{uid}` is strictly bound to `UID == request.auth.uid`, `EMAIL.lower() == request.auth.token.email.lower()`, and `ROLE` matching the Admin-approved `/role_assignments/{emailKey}` (or `ADMIN` only for Bootstrap Admin). Users cannot modify their own `ROLE` or `ACTIVE` status.
4. **PII & Secret Isolation**:
   - `/admin_secrets/{secretId}` (Apps Script Webhook URL & Sync Key) is accessible strictly to `ADMIN`.
   - `/user_profiles/{uid}` is readable only by the profile owner (`isOwner(uid)`) or `ADMIN`.
5. **Temporal Integrity & Immutability**:
   - `createdAt` must equal `request.time` on `create` and remain immutable (`incoming().createdAt == existing().createdAt`) on `update`.
   - `updatedAt` must equal `request.time` on both `create` and `update`.
   - Primary ID fields (`STUDENT_ID`, `CLASS_ID`, `SUBJECT_ID`, `SCORE_ID`, `YEAR_ID`, etc.) must match path IDs and match `^[a-zA-Z0-9_-]+$` (`<= 128` chars).
6. **Audit Log Immutability**:
   - `/audit_logs/{logId}` entries can only be created with `USER_ID == request.auth.uid` and `createdAt == request.time`, and can never be updated or deleted by clients.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)
1. **Unauthenticated Student Read**: Anonymous client attempts `getDocs(collection(db, 'students'))`.
2. **Unverified Email Admin Spoof**: Signed-in user with `email: 'gushamam1981@gmail.com'` and `email_verified: false` writes `/app_config/settings`.
3. **Self-Assigned Admin Escalation**: Signed-in `GURU` creates `/user_profiles/{uid}` with `ROLE: 'ADMIN'` despite `/role_assignments` specifying `'GURU'`.
4. **Role Self-Update Bypass**: Signed-in `WALI_KELAS` updates own `/user_profiles/{uid}` changing `ROLE` to `'ADMIN'` or `ACTIVE` to `true`.
5. **Shadow / Ghost Field Injection**: Staff creates `/students/STU-999` including an undeclared ghost field `isVerified: true` (rejected by `keys().hasOnly(...)`).
6. **ID Poisoning Attack**: Staff writes `/classes/{1500-char-junk-id}` or path mismatch `CLASS_ID != classId` (rejected by `isValidId`).
7. **Timestamp Forgery**: Staff creates `/scores/SCR-1` with client-forged `createdAt: '2020-01-01'` instead of `serverTimestamp()` (`request.time`).
8. **Immortal `createdAt` Tampering**: Staff updates `/students/STU-1` while altering `createdAt`.
9. **Secret Exfiltration**: Non-admin `GURU` or `WALI_KELAS` attempts `getDoc(doc(db, 'admin_secrets', 'sheets'))`.
10. **Cross-User Profile PII Read**: Non-admin `GURU` attempts `getDoc(doc(db, 'user_profiles', 'other-uid'))`.
11. **Audit Log Tampering**: Any user (even Admin) attempts `updateDoc` or `deleteDoc` on `/audit_logs/{logId}`.
12. **Score Value Poisoning**: `GURU` writes `/scores/SCR-1` with `PTS: 999` or string `"invalid"` or `PHOTO` > 700KB on `/students/STU-1`.
