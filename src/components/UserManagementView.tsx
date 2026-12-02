import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Power,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { isUsernameSyntheticEmail } from '../firebase';
import {
  deleteUserProfileDoc,
  provisionTeacherAccount,
  sanitizeUsername,
  subscribeAllUsers,
  toggleUserActiveStatus,
  updateUserSubjectRole,
} from '../services/firestoreSync';
import {
  TEACHER_SUBJECT_ROLES,
  TeacherSubjectRole,
  UserAccountProfile,
} from '../types/academic';

interface UserManagementViewProps {
  currentUid: string;
}

export const UserManagementView: React.FC<UserManagementViewProps> = ({
  currentUid,
}) => {
  const [users, setUsers] = useState<UserAccountProfile[]>([]);
  const [mode, setMode] = useState<'username' | 'email'>('username');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [subjectRole, setSubjectRole] =
    useState<TeacherSubjectRole>('Fisika');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeAllUsers((list) => {
      setUsers(list);
    });
    return () => unsub();
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (mode === 'username') {
      const cleanUser = sanitizeUsername(username);
      if (cleanUser.length < 3 || cleanUser.length > 40) {
        setErrorMsg(
          'Username harus 3–40 karakter (huruf kecil, angka, titik, garis bawah, atau tanda hubung).'
        );
        return;
      }
      if (users.some((u) => u.username === cleanUser)) {
        setErrorMsg(`Username "${cleanUser}" sudah digunakan.`);
        return;
      }
    } else {
      const trimmedEmail = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setErrorMsg('Format email tidak valid.');
        return;
      }
      if (users.some((u) => u.email.toLowerCase() === trimmedEmail)) {
        setErrorMsg(`Email "${trimmedEmail}" sudah terdaftar.`);
        return;
      }
    }

    if (password.length < 6) {
      setErrorMsg('Password minimal 6 karakter.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await provisionTeacherAccount({
        mode,
        username,
        email,
        displayName,
        subjectRole,
        password,
      });
      setUsername('');
      setEmail('');
      setDisplayName('');
      setPassword('');
      setSuccessMsg(
        mode === 'username'
          ? `Akun Guru ${created.subjectRole} "${created.username}" berhasil dibuat dan siap digunakan login.`
          : `Akun Guru ${created.subjectRole} "${created.email}" berhasil dibuat.`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('email-already-in-use')) {
        setErrorMsg(
          'Username atau email tersebut sudah terdaftar di Firebase Auth.'
        );
      } else if (msg.includes('operation-not-allowed')) {
        setErrorMsg(
          'Metode sign-in Email/Password belum diaktifkan di Firebase Console.'
        );
      } else if (msg.includes('weak-password')) {
        setErrorMsg('Password terlalu lemah (minimal 6 karakter).');
      } else {
        setErrorMsg(`Gagal membuat akun: ${msg}`);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChangeSubjectRole = async (
    u: UserAccountProfile,
    nextSubjectRole: TeacherSubjectRole
  ) => {
    if (u.role === 'superadmin') return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await updateUserSubjectRole(u.uid, nextSubjectRole);
      setSuccessMsg(
        `Role ${u.displayName || u.username} diubah menjadi Guru ${nextSubjectRole}.`
      );
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error));
    }
  };

  const handleToggleActive = async (u: UserAccountProfile) => {
    if (u.uid === currentUid) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await toggleUserActiveStatus(u.uid, !u.active);
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error));
    }
  };

  const handleDeleteUser = async (u: UserAccountProfile) => {
    if (u.uid === currentUid || u.role === 'superadmin') return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await deleteUserProfileDoc(u.uid);
      setSuccessMsg(
        `Akses aplikasi untuk "${u.username || u.email}" telah dihapus.`
      );
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Manajemen Akun
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Buat akun guru dan tentukan rolenya sebagai Guru Fisika, Kimia,
            Biologi, atau Matematika.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
          <ShieldCheck className="h-4 w-4 text-brand-700" />
          <span>Superadmin</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Form Tambah Akun Guru */}
        <section className="rounded-xl border border-slate-200/80 bg-white p-6 lg:col-span-4">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <UserPlus className="h-4 w-4 text-brand-700" />
            Buat Akun Guru
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Akun guru dapat login menggunakan username (atau email jika
            didaftarkan dengan email).
          </p>

          <div className="mt-4 grid grid-cols-2 rounded-lg border border-slate-200/80 bg-[#F1F4F8] p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setMode('username');
                setErrorMsg(null);
              }}
              className={`rounded-md py-1.5 transition-colors ${
                mode === 'username'
                  ? 'bg-white text-brand-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Username + Password
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('email');
                setErrorMsg(null);
              }}
              className={`rounded-md py-1.5 transition-colors ${
                mode === 'email'
                  ? 'bg-white text-brand-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Email + Password
            </button>
          </div>

          <form onSubmit={handleCreateUser} className="mt-4 space-y-4">
            {mode === 'username' ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Username Login
                </label>
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="contoh: budi.fisika"
                  autoComplete="off"
                  className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Huruf kecil, angka, titik (.), garis bawah (_), atau strip (-).
                </p>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Email Guru
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="contoh: guru@sekolah.sch.id"
                  autoComplete="off"
                  className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Nama Lengkap Guru
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Contoh: Budi Santoso, S.Pd."
                className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="teacher-subject-role"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Role Mata Pelajaran
              </label>
              <select
                id="teacher-subject-role"
                value={subjectRole}
                onChange={(e) =>
                  setSubjectRole(e.target.value as TeacherSubjectRole)
                }
                className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
              >
                {TEACHER_SUBJECT_ROLES.map((subj) => (
                  <option key={subj} value={subj}>
                    Guru {subj}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-slate-200 bg-[#F8FAFC] py-2 pr-10 pl-3 text-sm text-slate-900 outline-none transition-colors focus:border-brand-700 focus:bg-white focus:ring-2 focus:ring-brand-700/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-700"
                  aria-label={
                    showPassword ? 'Sembunyikan password' : 'Lihat password'
                  }
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200/80 bg-red-50 px-3 py-2 text-xs text-red-700">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {successMsg && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-lg bg-brand-700 px-4 py-2.5 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {isSubmitting ? 'Membuat Akun...' : 'Buat Akun Guru'}
            </button>
          </form>
        </section>

        {/* Daftar Akun Terdaftar */}
        <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white lg:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-200/80 px-6 py-4">
            <h2 className="text-base font-semibold text-slate-900">
              Daftar Akun ({users.length})
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200/80 bg-[#F7F9FB] text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">Username / Email</th>
                  <th className="px-4 py-3">Nama</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const isSynthetic = isUsernameSyntheticEmail(u.email);
                  const loginDisplay = isSynthetic
                    ? u.username || u.email.split('@')[0]
                    : u.email;
                  const isSelf = u.uid === currentUid;

                  return (
                    <tr key={u.uid} className="transition-colors hover:bg-[#F7FAFD]">
                      <td className="px-4 py-3 font-mono text-xs text-slate-800">
                        <div>{loginDisplay}</div>
                        <div className="mt-0.5 font-sans text-[11px] text-slate-400">
                          {isSynthetic ? 'Username / Password' : 'Email / Password'}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {u.displayName || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {u.role === 'superadmin' ? (
                          <span className="font-semibold text-brand-700">
                            Superadmin
                          </span>
                        ) : (
                          <select
                            aria-label={`Ubah role untuk ${u.displayName || loginDisplay}`}
                            value={u.subjectRole || 'Matematika'}
                            onChange={(e) =>
                              handleChangeSubjectRole(
                                u,
                                e.target.value as TeacherSubjectRole
                              )
                            }
                            className="rounded-md border border-slate-200 bg-[#F8FAFC] px-2 py-1 text-xs font-medium text-slate-800 outline-none transition-colors focus:border-brand-700 focus:bg-white"
                          >
                            {!(TEACHER_SUBJECT_ROLES as string[]).includes(
                              u.subjectRole
                            ) &&
                              u.subjectRole &&
                              u.subjectRole !== 'Superadmin' && (
                                <option value={u.subjectRole}>
                                  Guru {u.subjectRole}
                                </option>
                              )}
                            {TEACHER_SUBJECT_ROLES.map((subj) => (
                              <option key={subj} value={subj}>
                                Guru {subj}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs font-medium">
                        {u.active ? (
                          <span className="text-emerald-700">Aktif</span>
                        ) : (
                          <span className="text-red-600">Nonaktif</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {isSelf || u.role === 'superadmin' ? (
                          <span className="text-xs text-slate-400">
                            {isSelf ? 'Akun Anda' : 'Superadmin'}
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleActive(u)}
                              title={
                                u.active
                                  ? 'Nonaktifkan akses akun'
                                  : 'Aktifkan kembali akses akun'
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                            >
                              <Power className="h-3.5 w-3.5" />
                              {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u)}
                              title="Hapus akses aplikasi akun ini"
                              className="inline-flex items-center rounded-md border border-red-200/80 bg-white p-1.5 text-red-600 transition-colors hover:bg-red-50"
                              aria-label={`Hapus akun ${loginDisplay}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
