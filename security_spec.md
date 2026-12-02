# Security Specification — Skala Akademik

## 1. Data Invariants
1. **Strict Ownership & Verification Gate**: All academic data lives under `/users/{userId}`. Access requires `request.auth != null`, `request.auth.uid == userId`, and either `request.auth.token.email_verified == true` OR an active superadmin-provisioned username account (`email` matching `^[a-z0-9._-]+@akun\.skala-akademik\.local$` with existing `/users/{userId}` where `provisionedBy == 'superadmin'` and `active == true`).
2. **Superadmin Email Spoofing Protection**: Superadmin identity (`isSuperAdmin()`) strictly requires `request.auth.token.email_verified == true` alongside either the verified bootstrapped superadmin email (`fadhlihadisurya@gmail.com`) or membership in `/admins/{request.auth.uid}`. Unverified tokens matching the superadmin email string are always denied.
3. **Anti Self-Assigned Role Escalation**: Non-superadmin users can never set `role: 'superadmin'`, `provisionedBy: 'superadmin'`, or `active: false` on create, nor alter `role`, `provisionedBy`, or `active` on update, nor write to `/admins/{adminId}`.
4. **PII Isolation**: User emails and usernames in `/users/{userId}` are readable only by the owner or a verified superadmin. Regular users can never `list` `/users`.
5. **Referential & Temporal Integrity**: A `Student` requires an existing (or same-batch `existsAfter`) `ClassRoom` under `/users/{userId}/classes/{classId}`. All `createdAt`/`updatedAt` timestamps must equal `request.time`, and `ownerId`/`uid`/`createdAt` are immutable.

## 2. The "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)
1. **Unauthenticated read/write**: Reading or writing `/users/userA/classes/c1` without `request.auth`.
2. **Email spoofing on superadmin**: Authenticated user with `email: "fadhlihadisurya@gmail.com"` and `email_verified: false` attempting to list `/users` or write `/admins/spoof`.
3. **Self-assigned superadmin privilege escalation**: Regular user creating `/users/userB` with `role: "superadmin"` or `provisionedBy: "superadmin"`.
4. **Cross-user PII read/list**: `userB` attempting `get(/users/userA)` or `list(/users)`.
5. **Deactivated username-account write**: User with `@akun.skala-akademik.local` attempting to write when `users/{uid}.active == false`.
6. **Unauthorized admin table write**: Non-superadmin attempting to create `/admins/userB`.
7. **Shadow / Ghost field injection**: `userA` creating `/users/userA/classes/c1` with extra key `isAdmin: true`.
8. **ID poisoning**: Creating `/users/userA/classes/bad$id..` or >128 char ID.
9. **Client-forged timestamp**: Creating a student with client-supplied string/timestamp `createdAt` instead of `request.time`.
10. **Immutable ownerId/role mutation**: Regular user updating `/users/userA` with `{ role: "superadmin" }` or `{ provisionedBy: "superadmin" }`.
11. **Orphaned student write**: Creating `/users/userA/students/s1` with `classId: "non_existent"`.
12. **Ghost score key injection**: Updating `Student.scores` with `{ "HACKED": 100 }`.
