/**
 * Security Rules TDD Specification Runner (Phase 0)
 * Verifies that all "Dirty Dozen" adversarial payloads are rejected with PERMISSION_DENIED.
 */

export interface DirtyDozenCase {
  name: string;
  actorUid: string | null;
  actorEmail?: string;
  emailVerified: boolean;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    name: '1. Unauthenticated read on classes',
    actorUid: null,
    emailVerified: false,
    operation: 'get',
    path: 'users/userA/classes/cls_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '2. Superadmin email spoofing with email_verified=false',
    actorUid: 'attacker1',
    actorEmail: 'fadhlihadisurya@gmail.com',
    emailVerified: false,
    operation: 'list',
    path: 'users',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '3. Self-assigned superadmin role escalation on user create',
    actorUid: 'userB',
    actorEmail: 'userb@example.com',
    emailVerified: true,
    operation: 'create',
    path: 'users/userB',
    payload: {
      uid: 'userB',
      username: 'userb',
      email: 'userb@example.com',
      displayName: 'Attacker',
      role: 'superadmin',
      provisionedBy: 'self',
      active: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '4. Regular user attempting to list all user profiles',
    actorUid: 'userB',
    actorEmail: 'userb@example.com',
    emailVerified: true,
    operation: 'list',
    path: 'users',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '5. Regular user attempting to self-set provisionedBy=superadmin',
    actorUid: 'userB',
    actorEmail: 'userb@akun.skala-akademik.local',
    emailVerified: false,
    operation: 'create',
    path: 'users/userB',
    payload: {
      uid: 'userB',
      username: 'userb',
      email: 'userb@akun.skala-akademik.local',
      displayName: 'Fake',
      role: 'guru',
      provisionedBy: 'superadmin',
      active: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '6. Non-superadmin creating /admins/{uid}',
    actorUid: 'userB',
    actorEmail: 'userb@example.com',
    emailVerified: true,
    operation: 'create',
    path: 'admins/userB',
    payload: {
      uid: 'userB',
      email: 'userb@example.com',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '7. Shadow / Ghost field injection on class create',
    actorUid: 'userA',
    actorEmail: 'usera@example.com',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/classes/cls_ghost',
    payload: {
      id: 'cls_ghost',
      ownerId: 'userA',
      name: 'X IPA 1',
      grade: 10,
      subject: 'Matematika',
      kkm: 75,
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '8. ID poisoning with invalid characters',
    actorUid: 'userA',
    actorEmail: 'usera@example.com',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/classes/bad$id..hack',
    payload: {
      id: 'bad$id..hack',
      ownerId: 'userA',
      name: 'X IPA 1',
      grade: 10,
      subject: 'Matematika',
      kkm: 75,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '9. Client-forged createdAt timestamp',
    actorUid: 'userA',
    actorEmail: 'usera@example.com',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/classes/cls_time',
    payload: {
      id: 'cls_time',
      ownerId: 'userA',
      name: 'X IPA 1',
      grade: 10,
      subject: 'Matematika',
      kkm: 75,
      createdAt: '2020-01-01T00:00:00.000Z',
      updatedAt: '2020-01-01T00:00:00.000Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '10. Regular user mutating role on /users/{uid}',
    actorUid: 'userA',
    actorEmail: 'usera@example.com',
    emailVerified: true,
    operation: 'update',
    path: 'users/userA',
    payload: {
      role: 'superadmin',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '11. Orphaned student write referencing non-existent class',
    actorUid: 'userA',
    actorEmail: 'usera@example.com',
    emailVerified: true,
    operation: 'create',
    path: 'users/userA/students/std_orphan',
    payload: {
      id: 'std_orphan',
      ownerId: 'userA',
      nis: '1001',
      name: 'Murid Yatim',
      classId: 'non_existent_class',
      scores: {},
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    name: '12. Ghost key inside Student.scores map',
    actorUid: 'userA',
    actorEmail: 'usera@example.com',
    emailVerified: true,
    operation: 'update',
    path: 'users/userA/students/std_1',
    payload: {
      scores: {
        UH1: 80,
        HACKED_KEY: 100,
      },
    },
    expected: 'PERMISSION_DENIED',
  },
];
