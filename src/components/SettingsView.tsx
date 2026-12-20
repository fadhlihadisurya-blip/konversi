import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Power,
  Trash2,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react';
import { isUsernameSyntheticEmail } from '../firebase';
import {
  changeOwnPassword,
  provisionWorkspaceMember,
  removeWorkspaceMember,
  sanitizeUsername,
  saveGradeLockPassword,
  subscribeWorkspaceMembers,
  toggleWorkspaceMemberActive,
  updateOwnProfileName,
  updateOwnSubjectAndClasses,
} from '../services/firestoreSync';
import {
  ClassRoom,
  TEACHER_SUBJECT_ROLES,
  UserAccountProfile,
  WorkspaceMember,
} from '../types/academic';

interface SettingsViewProps {
  currentUser: User;
  userProfile: UserAccountProfile | null;
  classes: ClassRoom[];
  onProfileUpdated: (patch: Partial<UserAccountProfile>) => void;
  lockPasswordConfigured?: boolean;
}

const CUSTOM_SUBJECT_VALUE = '__CUSTOM__';

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  userProfile,
  classes,
  onProfileUpdated,
  lockPasswordConfigured = false,
}) => {
  const currentDisplayName =
    userProfile?.displayName || currentUser.displayName || '';
  const rawSubject =
    userProfile?.subjectRole && userProfile.subjectRole !== 'Superadmin'
      ? userProfile.subjectRole
      : '';
  const isCollaborator = Boolean(userProfile?.workspaceOwnerId);
  const isEmailPasswordOwner =
    !isUsernameSyntheticEmail(currentUser.email) && !isCollaborator;
  const sharedSubject = rawSubject || 'Matematika';

  const [displayName, setDisplayName] = useState(currentDisplayName);
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameSuccess, setNameSuccess] = useState<string | null>(null);

  const isPresetSubject = (TEACHER_SUBJECT_ROLES as string[]).includes(
    rawSubject
  );
  const [selectedPreset, setSelectedPreset] = useState<string>(
    rawSubject
      ? isPresetSubject
        ? rawSubject
        : CUSTOM_SUBJECT_VALUE
      : 'Matematika'
  );
  const [customSubject, setCustomSubject] = useState(
    !isPresetSubject && rawSubject ? rawSubject : ''
  );
  const [subjectSaving, setSubjectSaving] = useState(false);
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [subjectSuccess, setSubjectSuccess] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [memberName, setMemberName] = useState('');
  const [memberUsername, setMemberUsername] = useState('');
  const [memberPassword, setMemberPassword] = useState('');
  const [showMemberPassword, setShowMemberPassword] = useState(false);
  const [memberSaving, setMemberSaving] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [memberSuccess, setMemberSuccess] = useState<string | null>(null);
  const [memberActionUid, setMemberActionUid] = useState<string | null>(null);
  const [memberActionError, setMemberActionError] = useState<string | null>(
    null
  );
  const [pendingDeleteMember, setPendingDeleteMember] =
    useState<WorkspaceMember | null>(null);

  const [lockPw, setLockPw] = useState('');
  const [lockPwConfirm, setLockPwConfirm] = useState('');
  const [showLockPw, setShowLockPw] = useState(false);
  const [lockPwSaving, setLockPwSaving] = useState(false);
  const [lockPwError, setLockPwError] = useState<string | null>(null);
  const [lockPwSuccess, setLockPwSuccess] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(userProfile?.displayName || currentUser.displayName || '');
  }, [userProfile?.displayName, currentUser.displayName]);

  useEffect(() => {
    const subj =
      userProfile?.subjectRole && userProfile.subjectRole !== 'Superadmin'
        ? userProfile.subjectRole
        : '';
    if (!subj) return;
    if ((TEACHER_SUBJECT_ROLES as string[]).includes(subj)) {
      setSelectedPreset(subj);
      setCustomSubject('');
    } else {
      setSelectedPreset(CUSTOM_SUBJECT_VALUE);
      setCustomSubject(subj);
    }
  }, [userProfile?.subjectRole]);

  useEffect(() => {
    if (!isEmailPasswordOwner) {
      setMembers([]);
      setMembersLoading(false);
      return;
    }
    setMembersLoading(true);
    const unsub = subscribeWorkspaceMembers(currentUser.uid, (list) => {
      setMembers(list);
      setMembersLoading(false);
    });
    return () => unsub();
  }, [isEmailPasswordOwner, currentUser.uid]);

  useEffect(() => {
    if (!pendingDeleteMember) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !memberActionUid) {
        setPendingDeleteMember(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingDeleteMember, memberActionUid]);

  const loginIdentifier = userProfile
    ? isUsernameSyntheticEmail(userProfile.email)
      ? userProfile.username || userProfile.email.split('@')[0]
      : userProfile.email
    : currentUser.email || '';

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameError(null);
    setNameSuccess(null);

    const trimmed = displayName.trim();
    if (!trimmed) {
      setNameError('Nama tidak boleh kosong.');
      return;
    }
    if (trimmed.length > 120) {
      setNameError('Nama maksimal 120 karakter.');
      return;
    }

    setNameSaving(true);
    try {
      const saved = await updateOwnProfileName(currentUser, trimmed);
      onProfileUpdated({ displayName: saved });
      setNameSuccess(`Tersimpan sebagai "${saved}".`);
    } catch (error) {
      setNameError(
        error instanceof Error
          ? error.message
          : 'Gagal memperbarui nama akun.'
      );
    } finally {
      setNameSaving(false);
    }
  };

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubjectError(null);
    setSubjectSuccess(null);

    const resolvedSubject =
      selectedPreset === CUSTOM_SUBJECT_VALUE
        ? customSubject.trim()
        : selectedPreset;

    if (!resolvedSubject) {
      setSubjectError('Masukkan nama mata pelajaran.');
      return;
    }
    if (resolvedSubject.toLowerCase() === 'superadmin') {
      setSubjectError('Gunakan nama mata pelajaran yang valid.');
      return;
    }
    if (resolvedSubject.length > 100) {
      setSubjectError('Maksimal 100 karakter.');
      return;
    }

    setSubjectSaving(true);
    try {
      const savedSubject = await updateOwnSubjectAndClasses(
        currentUser.uid,
        userProfile?.role ?? 'guru',
        resolvedSubject,
        classes.map((c) => c.id)
      );
      onProfileUpdated({ subjectRole: savedSubject });
      setSubjectSuccess(
        classes.length > 0
          ? `Disinkronkan ke ${classes.length} kelas.`
          : `Mata pelajaran diperbarui.`
      );
    } catch (error) {
      setSubjectError(
        error instanceof Error
          ? error.message
          : 'Gagal memperbarui mata pelajaran.'
      );
    } finally {
      setSubjectSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Masukkan password saat ini.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('Password baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Konfirmasi password tidak cocok.');
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError('Password baru harus berbeda.');
      return;
    }

    setPasswordSaving(true);
    try {
      await changeOwnPassword(currentUser, currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess('Password berhasil diperbarui.');
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (
        msg.includes('auth/wrong-password') ||
        msg.includes('auth/invalid-credential')
      ) {
        setPasswordError('Password saat ini salah.');
      } else if (msg.includes('auth/weak-password')) {
        setPasswordError('Password baru terlalu lemah (minimal 6 karakter).');
      } else if (msg.includes('auth/too-many-requests')) {
        setPasswordError('Terlalu banyak percobaan. Coba sebentar lagi.');
      } else if (msg.includes('auth/requires-recent-login')) {
        setPasswordError('Silakan keluar lalu masuk kembali terlebih dahulu.');
      } else {
        setPasswordError(`Gagal mengubah password: ${msg}`);
      }
    } finally {
      setPasswordSaving(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setMemberError(null);
    setMemberSuccess(null);
    setMemberActionError(null);

    const cleanName = memberName.trim();
    if (!cleanName) {
      setMemberError('Nama tidak boleh kosong.');
      return;
    }
    if (cleanName.length > 120) {
      setMemberError('Nama maksimal 120 karakter.');
      return;
    }

    const rawUser = memberUsername.trim();
    const cleanUser = sanitizeUsername(rawUser);
    if (!rawUser || cleanUser.length < 3 || cleanUser.length > 64) {
      setMemberError('Username 3–64 karakter (huruf kecil, angka, ., _, -).');
      return;
    }
    if (!/^[a-z0-9._-]+$/.test(cleanUser)) {
      setMemberError('Username hanya boleh berisi huruf kecil, angka, ., _, -.');
      return;
    }
    if (members.some((m) => m.username === cleanUser)) {
      setMemberError(`Username "${cleanUser}" sudah terdaftar.`);
      return;
    }
    if (memberPassword.length < 6) {
      setMemberError('Password minimal 6 karakter.');
      return;
    }

    setMemberSaving(true);
    try {
      const created = await provisionWorkspaceMember({
        ownerUid: currentUser.uid,
        ownerSubjectRole: sharedSubject,
        displayName: cleanName,
        username: cleanUser,
        password: memberPassword,
      });
      setMemberName('');
      setMemberUsername('');
      setMemberPassword('');
      setShowMemberPassword(false);
      setMemberSuccess(
        `Akun "${created.displayName}" (${created.username}) ditambahkan.`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('auth/email-already-in-use')) {
        setMemberError(`Username "${cleanUser}" sudah dipakai akun lain.`);
      } else if (msg.includes('auth/operation-not-allowed')) {
        setMemberError('Login Email/Password belum aktif di autentikasi.');
      } else if (msg.includes('auth/weak-password')) {
        setMemberError('Password terlalu lemah (minimal 6 karakter).');
      } else if (msg.includes('auth/invalid-email')) {
        setMemberError('Format username tidak valid.');
      } else if (msg.includes('auth/too-many-requests')) {
        setMemberError('Terlalu banyak percobaan. Coba sebentar lagi.');
      } else {
        setMemberError(`Gagal menambahkan akun: ${msg}`);
      }
    } finally {
      setMemberSaving(false);
    }
  };

  const handleToggleMemberActive = async (member: WorkspaceMember) => {
    setMemberActionError(null);
    setMemberSuccess(null);
    setMemberActionUid(member.uid);
    const nextActive = !member.active;
    try {
      await toggleWorkspaceMemberActive(
        currentUser.uid,
        member.uid,
        nextActive
      );
    } catch (error) {
      setMemberActionError(
        error instanceof Error
          ? error.message
          : 'Gagal mengubah status akses akun.'
      );
    } finally {
      setMemberActionUid(null);
    }
  };

  const handleConfirmDeleteMember = async () => {
    if (!pendingDeleteMember) return;
    setMemberActionError(null);
    setMemberSuccess(null);
    setMemberActionUid(pendingDeleteMember.uid);
    try {
      await removeWorkspaceMember(currentUser.uid, pendingDeleteMember.uid);
      setMemberSuccess(`Akses "${pendingDeleteMember.displayName}" dicabut.`);
      setPendingDeleteMember(null);
    } catch (error) {
      setMemberActionError(
        error instanceof Error
          ? error.message
          : 'Gagal mencabut akses akun.'
      );
    } finally {
      setMemberActionUid(null);
    }
  };

  const handleSaveLockPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setLockPwError(null);
    setLockPwSuccess(null);

    if (lockPw.length < 4) {
      setLockPwError('Password kunci minimal 4 karakter.');
      return;
    }
    if (lockPw !== lockPwConfirm) {
      setLockPwError('Konfirmasi password kunci tidak cocok.');
      return;
    }

    setLockPwSaving(true);
    try {
      await saveGradeLockPassword(currentUser.uid, lockPw);
      setLockPw('');
      setLockPwConfirm('');
      setShowLockPw(false);
      setLockPwSuccess('Password kunci perubahan nilai tersimpan.');
    } catch (error) {
      setLockPwError(
        error instanceof Error
          ? error.message
          : 'Gagal menyimpan password kunci.'
      );
    } finally {
      setLockPwSaving(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-1.5 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15';

  const passwordSection = (
    <form onSubmit={handleChangePassword} className="space-y-3">
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4 text-brand-700" />
        <h2 className="text-sm font-semibold text-slate-900">Ubah Password</h2>
      </div>

      <div>
        <label
          htmlFor="setting-current-password"
          className="mb-1 block text-[11px] font-medium text-slate-600"
        >
          Password Saat Ini
        </label>
        <div className="relative">
          <input
            id="setting-current-password"
            type={showCurrentPw ? 'text' : 'password'}
            value={currentPassword}
            onChange={(e) => {
              setCurrentPassword(e.target.value);
              setPasswordError(null);
              setPasswordSuccess(null);
            }}
            placeholder="Password saat ini"
            autoComplete="current-password"
            className={`${inputCls} pr-9`}
          />
          <button
            type="button"
            onClick={() => setShowCurrentPw((v) => !v)}
            className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-400 hover:text-slate-700"
            aria-label={
              showCurrentPw ? 'Sembunyikan password' : 'Lihat password'
            }
          >
            {showCurrentPw ? (
              <EyeOff className="h-3.5 w-3.5" />
            ) : (
              <Eye className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div>
          <label
            htmlFor="setting-new-password"
            className="mb-1 block text-[11px] font-medium text-slate-600"
          >
            Password Baru
          </label>
          <div className="relative">
            <input
              id="setting-new-password"
              type={showNewPw ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                setPasswordError(null);
                setPasswordSuccess(null);
              }}
              placeholder="Min. 6 karakter"
              autoComplete="new-password"
              className={`${inputCls} pr-9`}
            />
            <button
              type="button"
              onClick={() => setShowNewPw((v) => !v)}
              className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-400 hover:text-slate-700"
              aria-label={
                showNewPw ? 'Sembunyikan password baru' : 'Lihat password baru'
              }
            >
              {showNewPw ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="setting-confirm-password"
            className="mb-1 block text-[11px] font-medium text-slate-600"
          >
            Konfirmasi
          </label>
          <div className="relative">
            <input
              id="setting-confirm-password"
              type={showConfirmPw ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setPasswordError(null);
                setPasswordSuccess(null);
              }}
              placeholder="Ulangi password"
              autoComplete="new-password"
              className={`${inputCls} pr-9`}
            />
            <button
              type="button"
              onClick={() => setShowConfirmPw((v) => !v)}
              className="absolute inset-y-0 right-0 flex items-center px-2.5 text-slate-400 hover:text-slate-700"
              aria-label={
                showConfirmPw
                  ? 'Sembunyikan konfirmasi password'
                  : 'Lihat konfirmasi password'
              }
            >
              {showConfirmPw ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>

      {passwordError && (
        <div className="flex items-center gap-1.5 text-xs text-red-600">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{passwordError}</span>
        </div>
      )}
      {passwordSuccess && (
        <div className="flex items-center gap-1.5 text-xs text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{passwordSuccess}</span>
        </div>
      )}

      <div className="flex justify-end pt-0.5">
        <button
          type="submit"
          disabled={passwordSaving}
          className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
        >
          {passwordSaving ? 'Menyimpan...' : 'Simpan Password'}
        </button>
      </div>
    </form>
  );

  const nameSection = (
    <form onSubmit={handleSaveName} className="space-y-2.5">
      <div className="flex items-center gap-2">
        <UserCog className="h-4 w-4 text-brand-700" />
        <h2 className="text-sm font-semibold text-slate-900">Ubah Nama</h2>
      </div>
      <div className="flex items-center gap-2">
        <input
          id="setting-display-name"
          type="text"
          maxLength={120}
          value={displayName}
          onChange={(e) => {
            setDisplayName(e.target.value);
            setNameError(null);
            setNameSuccess(null);
          }}
          placeholder="Nama lengkap"
          aria-label="Nama lengkap"
          className={inputCls}
        />
        <button
          type="submit"
          disabled={nameSaving}
          className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
        >
          {nameSaving ? '...' : 'Simpan'}
        </button>
      </div>
      {nameError && (
        <div className="flex items-center gap-1.5 text-xs text-red-600">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{nameError}</span>
        </div>
      )}
      {nameSuccess && (
        <div className="flex items-center gap-1.5 text-xs text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{nameSuccess}</span>
        </div>
      )}
    </form>
  );

  const subjectSection = (
    <form onSubmit={handleSaveSubject} className="space-y-2.5">
      <div className="flex items-center gap-2">
        <BookOpen className="h-4 w-4 text-brand-700" />
        <h2 className="text-sm font-semibold text-slate-900">Mata Pelajaran</h2>
      </div>
      <div className="flex items-center gap-2">
        <select
          id="setting-subject-select"
          value={selectedPreset}
          onChange={(e) => {
            setSelectedPreset(e.target.value);
            setSubjectError(null);
            setSubjectSuccess(null);
          }}
          aria-label="Mata pelajaran"
          className={inputCls}
        >
          {TEACHER_SUBJECT_ROLES.map((subj) => (
            <option key={subj} value={subj}>
              {subj}
            </option>
          ))}
          <option value={CUSTOM_SUBJECT_VALUE}>Lainnya (tulis manual)...</option>
        </select>
        <button
          type="submit"
          disabled={subjectSaving}
          className="rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
        >
          {subjectSaving ? '...' : 'Simpan'}
        </button>
      </div>
      {selectedPreset === CUSTOM_SUBJECT_VALUE && (
        <input
          id="setting-custom-subject"
          type="text"
          maxLength={100}
          value={customSubject}
          onChange={(e) => {
            setCustomSubject(e.target.value);
            setSubjectError(null);
            setSubjectSuccess(null);
          }}
          placeholder="Nama mata pelajaran manual"
          aria-label="Nama mata pelajaran manual"
          className={inputCls}
        />
      )}
      {subjectError && (
        <div className="flex items-center gap-1.5 text-xs text-red-600">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{subjectError}</span>
        </div>
      )}
      {subjectSuccess && (
        <div className="flex items-center gap-1.5 text-xs text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{subjectSuccess}</span>
        </div>
      )}
    </form>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200/80 pb-3">
        <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
          Setting Akun
        </h1>
        <span className="text-xs text-slate-500">
          Login:{' '}
          <span className="font-mono font-medium text-slate-800">
            {loginIdentifier}
          </span>
        </span>
      </div>

      {/* Guru pendamping: hanya Ubah Nama & Ubah Password */}
      {isCollaborator ? (
        <div className="mx-auto grid max-w-3xl grid-cols-1 gap-4 md:grid-cols-2">
          <section className="rounded-xl border border-slate-200/80 bg-white p-5">
            {nameSection}
          </section>
          <section className="rounded-xl border border-slate-200/80 bg-white p-5">
            {passwordSection}
          </section>
        </div>
      ) : isEmailPasswordOwner ? (
        /* Akun utama Email/Password: semua pengaturan terlihat ringkas dalam satu layar */
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
          <section className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-white lg:col-span-5">
            <div className="p-4 sm:p-5">{nameSection}</div>
            <div className="p-4 sm:p-5">{subjectSection}</div>
            <div className="p-4 sm:p-5">{passwordSection}</div>
          </section>

          <div className="space-y-4 lg:col-span-7">
            <section className="rounded-xl border border-slate-200/80 bg-white p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-brand-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Akun Pengelola Mapel
                </h2>
                <span className="text-xs text-slate-400">· {sharedSubject}</span>
              </div>
              <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
                {members.length} akun
              </span>
            </div>

            <form
              onSubmit={handleAddMember}
              className="mt-3.5 grid grid-cols-1 gap-2 rounded-lg border border-slate-200/80 bg-[#F8FAFC] p-3 sm:grid-cols-12"
            >
              <input
                id="member-display-name"
                type="text"
                maxLength={120}
                value={memberName}
                onChange={(e) => {
                  setMemberName(e.target.value);
                  setMemberError(null);
                  setMemberSuccess(null);
                }}
                placeholder="Nama lengkap"
                aria-label="Nama guru pendamping"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15 sm:col-span-4"
              />
              <input
                id="member-username"
                type="text"
                maxLength={64}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                value={memberUsername}
                onChange={(e) => {
                  setMemberUsername(e.target.value);
                  setMemberError(null);
                  setMemberSuccess(null);
                }}
                placeholder="Username"
                aria-label="Username login"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15 sm:col-span-3"
              />
              <div className="relative sm:col-span-3">
                <input
                  id="member-password"
                  type={showMemberPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={memberPassword}
                  onChange={(e) => {
                    setMemberPassword(e.target.value);
                    setMemberError(null);
                    setMemberSuccess(null);
                  }}
                  placeholder="Password"
                  aria-label="Password akun baru"
                  className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pr-8 pl-2.5 text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15"
                />
                <button
                  type="button"
                  onClick={() => setShowMemberPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex items-center px-2 text-slate-400 hover:text-slate-700"
                  aria-label={
                    showMemberPassword
                      ? 'Sembunyikan password akun baru'
                      : 'Lihat password akun baru'
                  }
                >
                  {showMemberPassword ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
              <button
                type="submit"
                disabled={memberSaving}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-brand-700 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0 sm:col-span-2"
              >
                <UserPlus className="h-3.5 w-3.5" />
                {memberSaving ? '...' : 'Tambah'}
              </button>
            </form>

            {(memberError || memberSuccess || memberActionError) && (
              <div className="mt-2.5 space-y-1">
                {memberError && (
                  <div className="flex items-center gap-1.5 text-xs text-red-600">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{memberError}</span>
                  </div>
                )}
                {memberActionError && (
                  <div className="flex items-center gap-1.5 text-xs text-red-600">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{memberActionError}</span>
                  </div>
                )}
                {memberSuccess && (
                  <div className="flex items-center gap-1.5 text-xs text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{memberSuccess}</span>
                  </div>
                )}
              </div>
            )}

            <div className="mt-3.5">
              {membersLoading ? (
                <div className="flex h-32 items-center justify-center rounded-lg border border-slate-200/80 bg-[#F8FAFC] text-xs text-slate-500">
                  Memuat daftar akun...
                </div>
              ) : members.length === 0 ? (
                <div className="flex h-32 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-[#F8FAFC] px-4 text-center">
                  <p className="text-xs font-medium text-slate-600">
                    Belum ada guru pendamping pada mapel {sharedSubject}.
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Isi nama, username, dan password di atas untuk berbagi akses.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200/80 bg-[#F8FAFC] text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-3 py-2 whitespace-nowrap">Nama</th>
                        <th className="px-3 py-2 whitespace-nowrap">Username</th>
                        <th className="px-3 py-2 whitespace-nowrap">Status</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {members.map((member) => {
                        const isBusy = memberActionUid === member.uid;
                        return (
                          <tr
                            key={member.uid}
                            className="transition-colors hover:bg-slate-50/70"
                          >
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {member.displayName}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">
                              {member.username}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                                  member.active
                                    ? 'text-emerald-700'
                                    : 'text-slate-500'
                                }`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    member.active
                                      ? 'bg-emerald-500'
                                      : 'bg-slate-300'
                                  }`}
                                />
                                {member.active ? 'Aktif' : 'Nonaktif'}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    handleToggleMemberActive(member)
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
                                  title={
                                    member.active
                                      ? 'Nonaktifkan akses login'
                                      : 'Aktifkan kembali akses login'
                                  }
                                >
                                  <Power className="h-3 w-3" />
                                  {member.active ? 'Nonaktif' : 'Aktifkan'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setPendingDeleteMember(member)}
                                  className="inline-flex items-center justify-center rounded-md border border-red-200 bg-white p-1 text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 shrink-0"
                                  title="Cabut akses akun"
                                  aria-label={`Hapus akses ${member.displayName}`}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <p className="mt-3 text-[11px] text-slate-400">
              Password diamankan sistem autentikasi (tidak disimpan di
              Firestore). Rekan guru login dengan username &amp; password untuk
              mengelola mapel {sharedSubject}.
            </p>
            </section>

            {/* Password Kunci Perubahan Nilai */}
            <section className="rounded-xl border border-slate-200/80 bg-white p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-brand-700" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    Password Kunci Nilai
                  </h2>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    lockPasswordConfigured
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      lockPasswordConfigured ? 'bg-emerald-500' : 'bg-amber-400'
                    }`}
                  />
                  {lockPasswordConfigured ? 'Sudah diatur' : 'Belum diatur'}
                </span>
              </div>

              <form
                onSubmit={handleSaveLockPassword}
                className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-12"
              >
                <div className="relative sm:col-span-5">
                  <input
                    id="setting-lock-password"
                    type={showLockPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={lockPw}
                    onChange={(e) => {
                      setLockPw(e.target.value);
                      setLockPwError(null);
                      setLockPwSuccess(null);
                    }}
                    placeholder={
                      lockPasswordConfigured
                        ? 'Password kunci baru (min. 4)'
                        : 'Atur password kunci (min. 4)'
                    }
                    aria-label="Password kunci perubahan nilai"
                    className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] py-1.5 pr-8 pl-2.5 text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowLockPw((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-2 text-slate-400 hover:text-slate-700"
                    aria-label={
                      showLockPw
                        ? 'Sembunyikan password kunci'
                        : 'Lihat password kunci'
                    }
                  >
                    {showLockPw ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                <input
                  id="setting-lock-password-confirm"
                  type={showLockPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={lockPwConfirm}
                  onChange={(e) => {
                    setLockPwConfirm(e.target.value);
                    setLockPwError(null);
                    setLockPwSuccess(null);
                  }}
                  placeholder="Konfirmasi password"
                  aria-label="Konfirmasi password kunci perubahan nilai"
                  className="rounded-lg border border-slate-200 bg-[#F8FAFC] px-2.5 py-1.5 text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15 sm:col-span-5"
                />
                <button
                  type="submit"
                  disabled={lockPwSaving}
                  className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0 sm:col-span-2"
                >
                  {lockPwSaving ? '...' : 'Simpan'}
                </button>
              </form>

              {(lockPwError || lockPwSuccess) && (
                <div className="mt-2">
                  {lockPwError && (
                    <div className="flex items-center gap-1.5 text-xs text-red-600">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{lockPwError}</span>
                    </div>
                  )}
                  {lockPwSuccess && (
                    <div className="flex items-center gap-1.5 text-xs text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>{lockPwSuccess}</span>
                    </div>
                  )}
                </div>
              )}

              <p className="mt-2 text-[11px] text-slate-400">
                Digunakan untuk membuka kembali perubahan nilai di Buku Nilai.
                Disimpan sebagai hash teracak (bukan teks biasa).
              </p>
            </section>
          </div>
        </div>
      ) : (
        /* Akun guru biasa (username login, bukan pendamping) */
        <section className="mx-auto max-w-2xl divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-white">
          <div className="p-4 sm:p-5">{nameSection}</div>
          <div className="p-4 sm:p-5">{subjectSection}</div>
          <div className="p-4 sm:p-5">{passwordSection}</div>
        </section>
      )}

      {/* Modal Konfirmasi Cabut Akses */}
      {pendingDeleteMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
          onClick={() => {
            if (!memberActionUid) setPendingDeleteMember(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-member-title"
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="delete-member-title"
              className="text-base font-semibold text-slate-900"
            >
              Cabut Akses Pengelola?
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Akun{' '}
              <span className="font-semibold text-slate-900">
                {pendingDeleteMember.displayName}
              </span>{' '}
              (<span className="font-mono">{pendingDeleteMember.username}</span>
              ) akan langsung kehilangan akses ke mapel{' '}
              <span className="font-medium">{sharedSubject}</span>. Data nilai
              dan kelas tetap aman.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(memberActionUid)}
                onClick={() => setPendingDeleteMember(null)}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={Boolean(memberActionUid)}
                onClick={handleConfirmDeleteMember}
                className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-50"
              >
                {memberActionUid ? 'Mencabut...' : 'Ya, Cabut Akses'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
