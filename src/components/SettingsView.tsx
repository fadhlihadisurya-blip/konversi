import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  UserCog,
} from 'lucide-react';
import { isUsernameSyntheticEmail } from '../firebase';
import {
  changeOwnPassword,
  updateOwnProfileName,
  updateOwnSubjectAndClasses,
} from '../services/firestoreSync';
import {
  ClassRoom,
  TEACHER_SUBJECT_ROLES,
  UserAccountProfile,
} from '../types/academic';

interface SettingsViewProps {
  currentUser: User;
  userProfile: UserAccountProfile | null;
  classes: ClassRoom[];
  onProfileUpdated: (patch: Partial<UserAccountProfile>) => void;
}

const CUSTOM_SUBJECT_VALUE = '__CUSTOM__';

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  userProfile,
  classes,
  onProfileUpdated,
}) => {
  const currentDisplayName =
    userProfile?.displayName || currentUser.displayName || '';
  const rawSubject =
    userProfile?.subjectRole && userProfile.subjectRole !== 'Superadmin'
      ? userProfile.subjectRole
      : '';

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
      setNameSuccess(`Nama akun berhasil diubah menjadi "${saved}".`);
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
      setSubjectError('Masukkan nama mata pelajaran terlebih dahulu.');
      return;
    }
    if (resolvedSubject.toLowerCase() === 'superadmin') {
      setSubjectError('Gunakan nama mata pelajaran yang valid.');
      return;
    }
    if (resolvedSubject.length > 100) {
      setSubjectError('Nama mata pelajaran maksimal 100 karakter.');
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
          ? `Mata pelajaran berhasil diubah menjadi "${savedSubject}" dan disinkronkan ke ${classes.length} kelas.`
          : `Mata pelajaran berhasil diubah menjadi "${savedSubject}".`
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
      setPasswordError('Masukkan password saat ini terlebih dahulu.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('Password baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Konfirmasi password baru tidak cocok.');
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError('Password baru harus berbeda dari password saat ini.');
      return;
    }

    setPasswordSaving(true);
    try {
      await changeOwnPassword(currentUser, currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess('Password akun berhasil diperbarui.');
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
        setPasswordError(
          'Terlalu banyak percobaan. Silakan coba beberapa saat lagi.'
        );
      } else if (msg.includes('auth/requires-recent-login')) {
        setPasswordError(
          'Sesi login perlu diperbarui. Silakan keluar lalu masuk kembali sebelum mengubah password.'
        );
      } else {
        setPasswordError(`Gagal mengubah password: ${msg}`);
      }
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Setting Akun
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Perbarui nama profil, mata pelajaran yang diampu, serta password
            akun Anda.
          </p>
        </div>
        <div className="text-xs text-slate-500">
          Login: <span className="font-mono font-medium text-slate-800">{loginIdentifier}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* 1. Ubah Nama */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-6">
          <div>
            <div className="flex items-center gap-2">
              <UserCog className="h-4 w-4 text-brand-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Ubah Nama
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Nama lengkap ini ditampilkan pada bar navigasi dan daftar akun.
            </p>

            <form
              id="settings-name-form"
              onSubmit={handleSaveName}
              className="mt-5 space-y-4"
            >
              <div>
                <label
                  htmlFor="setting-display-name"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Nama Lengkap
                </label>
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
                  placeholder="Contoh: Budi Santoso, S.Pd."
                  className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                />
              </div>

              {nameError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200/80 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{nameError}</span>
                </div>
              )}

              {nameSuccess && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{nameSuccess}</span>
                </div>
              )}
            </form>
          </div>

          <button
            type="submit"
            form="settings-name-form"
            disabled={nameSaving}
            className="mt-5 w-full rounded-lg bg-brand-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {nameSaving ? 'Menyimpan...' : 'Simpan Nama'}
          </button>
        </section>

        {/* 2. Ubah Mata Pelajaran */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-6">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-brand-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Ubah Mata Pelajaran
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Mata pelajaran otomatis diterapkan saat membuat kelas baru dan
              diperbarui pada kelas yang sudah ada.
            </p>

            <form
              id="settings-subject-form"
              onSubmit={handleSaveSubject}
              className="mt-5 space-y-4"
            >
              <div>
                <label
                  htmlFor="setting-subject-select"
                  className="mb-1.5 block text-xs font-medium text-slate-700"
                >
                  Mata Pelajaran
                </label>
                <select
                  id="setting-subject-select"
                  value={selectedPreset}
                  onChange={(e) => {
                    setSelectedPreset(e.target.value);
                    setSubjectError(null);
                    setSubjectSuccess(null);
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                >
                  {TEACHER_SUBJECT_ROLES.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                  <option value={CUSTOM_SUBJECT_VALUE}>
                    Lainnya (tulis manual)...
                  </option>
                </select>
              </div>

              {selectedPreset === CUSTOM_SUBJECT_VALUE && (
                <div>
                  <label
                    htmlFor="setting-custom-subject"
                    className="mb-1.5 block text-xs font-medium text-slate-700"
                  >
                    Nama Mata Pelajaran
                  </label>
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
                    placeholder="Contoh: Matematika Peminatan"
                    className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                  />
                </div>
              )}

              {subjectError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200/80 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{subjectError}</span>
                </div>
              )}

              {subjectSuccess && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{subjectSuccess}</span>
                </div>
              )}
            </form>
          </div>

          <button
            type="submit"
            form="settings-subject-form"
            disabled={subjectSaving}
            className="mt-5 w-full rounded-lg bg-brand-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {subjectSaving ? 'Menyimpan...' : 'Simpan Mata Pelajaran'}
          </button>
        </section>

        {/* 3. Ubah Password */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-6">
          <div>
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-brand-700" />
              <h2 className="text-base font-semibold text-slate-900">
                Ubah Password
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Verifikasi password saat ini sebelum mengganti dengan password
              baru (minimal 6 karakter).
            </p>

            <form
              id="settings-password-form"
              onSubmit={handleChangePassword}
              className="mt-5 space-y-3.5"
            >
              <div>
                <label
                  htmlFor="setting-current-password"
                  className="mb-1 block text-xs font-medium text-slate-700"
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
                    placeholder="Masukkan password saat ini"
                    autoComplete="current-password"
                    className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] py-2 pr-10 pl-3 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCurrentPw((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                    aria-label={
                      showCurrentPw
                        ? 'Sembunyikan password saat ini'
                        : 'Lihat password saat ini'
                    }
                  >
                    {showCurrentPw ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="setting-new-password"
                  className="mb-1 block text-xs font-medium text-slate-700"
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
                    placeholder="Minimal 6 karakter"
                    autoComplete="new-password"
                    className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] py-2 pr-10 pl-3 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                    aria-label={
                      showNewPw
                        ? 'Sembunyikan password baru'
                        : 'Lihat password baru'
                    }
                  >
                    {showNewPw ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="setting-confirm-password"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Konfirmasi Password Baru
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
                    placeholder="Ulangi password baru"
                    autoComplete="new-password"
                    className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] py-2 pr-10 pl-3 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPw((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                    aria-label={
                      showConfirmPw
                        ? 'Sembunyikan konfirmasi password'
                        : 'Lihat konfirmasi password'
                    }
                  >
                    {showConfirmPw ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {passwordError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200/80 bg-red-50 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{passwordError}</span>
                </div>
              )}

              {passwordSuccess && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{passwordSuccess}</span>
                </div>
              )}
            </form>
          </div>

          <button
            type="submit"
            form="settings-password-form"
            disabled={passwordSaving}
            className="mt-5 w-full rounded-lg bg-brand-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {passwordSaving ? 'Memperbarui...' : 'Ubah Password'}
          </button>
        </section>
      </div>
    </div>
  );
};
