import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  School,
  Trash2,
  Upload,
  UserCog,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { isUsernameSyntheticEmail } from '../firebase';
import {
  changeOwnPassword,
  provisionWorkspaceMember,
  removeWorkspaceMember,
  sanitizeUsername,
  saveAcademicPeriodDoc,
  saveGradeLockPassword,
  saveSchoolBrandingDoc,
  saveSubjectLockDoc,
  subscribeWorkspaceMembers,
  updateOwnProfileName,
  updateOwnSubjectOnly,
  updateWorkspaceMember,
} from '../services/firestoreSync';
import {
  ACADEMIC_YEAR_OPTIONS,
  AcademicPeriodEntry,
  AcademicSemester,
  ClassRoom,
  compareAcademicPeriods,
  DEFAULT_ACADEMIC_SEMESTER,
  DEFAULT_ACADEMIC_YEAR,
  DEFAULT_SUBJECT,
  getNextAcademicPeriod,
  SchoolBranding,
  TEACHER_SUBJECT_ROLES,
  UserAccountProfile,
  WorkspaceMember,
  WorkspaceMemberRole,
} from '../types/academic';

interface SettingsViewProps {
  currentUser: User;
  userProfile: UserAccountProfile | null;
  classes: ClassRoom[];
  onProfileUpdated: (patch: Partial<UserAccountProfile>) => void;
  lockPasswordConfigured?: boolean;
  workspaceUid?: string;
  subjectLocked?: boolean;
  onSubjectLockUpdated?: (locked: boolean) => void;
  academicYear?: string;
  semester?: AcademicSemester;
  academicPeriodLocked?: boolean;
  academicPeriods?: AcademicPeriodEntry[];
  onAcademicPeriodUpdated?: (period: {
    academicYear: string;
    semester: AcademicSemester;
    academicPeriodLocked: boolean;
    academicPeriods?: AcademicPeriodEntry[];
  }) => void;
  schoolBranding?: SchoolBranding;
  onSchoolBrandingUpdated?: (branding: SchoolBranding) => void;
}

const CUSTOM_SUBJECT_VALUE = '__CUSTOM__';

const ALLOWED_LOGO_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
]);

async function resizeSchoolLogoToDataUrl(file: File): Promise<string> {
  if (!ALLOWED_LOGO_MIME_TYPES.has(file.type)) {
    throw new Error('Pilih gambar berformat PNG, JPG, atau WebP.');
  }
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('Ukuran file logo maksimal 2 MB.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Gagal membaca file gambar.'));
      }
    };
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('File gambar tidak dapat diproses.'));
    el.src = rawDataUrl;
  });

  const maxDim = 160;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round((img.width || maxDim) * scale));
  const height = Math.max(1, Math.round((img.height || maxDim) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung pemrosesan gambar.');
  }
  ctx.drawImage(img, 0, 0, width, height);

  let dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length > 190000) {
    dataUrl = canvas.toDataURL('image/webp', 0.85);
  }
  if (dataUrl.length > 190000) {
    dataUrl = canvas.toDataURL('image/webp', 0.65);
  }
  if (dataUrl.length > 200000) {
    throw new Error(
      'Logo terlalu besar setelah dikompres. Gunakan gambar yang lebih sederhana.'
    );
  }
  return dataUrl;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  currentUser,
  userProfile,
  onProfileUpdated,
  lockPasswordConfigured = false,
  workspaceUid,
  subjectLocked: propSubjectLocked,
  onSubjectLockUpdated,
  academicYear: propAcademicYear,
  semester: propSemester,
  academicPeriodLocked: propPeriodLocked,
  academicPeriods: propAcademicPeriods,
  onAcademicPeriodUpdated,
  schoolBranding,
  onSchoolBrandingUpdated,
}) => {
  const currentDisplayName =
    userProfile?.displayName || currentUser.displayName || '';
  const rawSubject =
    userProfile?.subjectRole && userProfile.subjectRole !== 'Superadmin'
      ? userProfile.subjectRole
      : '';
  const isCollaborator = Boolean(userProfile?.workspaceOwnerId);
  const isSupervisorCollaborator =
    isCollaborator && userProfile?.memberRole === 'supervisor';
  const isGuruCollaborator = isCollaborator && !isSupervisorCollaborator;
  const isEmailPasswordOwner =
    !isUsernameSyntheticEmail(currentUser.email) && !isCollaborator;
  const sharedSubject = rawSubject || DEFAULT_SUBJECT;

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
      : DEFAULT_SUBJECT
  );
  const [customSubject, setCustomSubject] = useState(
    !isPresetSubject && rawSubject ? rawSubject : ''
  );
  const [subjectLocked, setSubjectLocked] = useState<boolean>(
    Boolean(propSubjectLocked)
  );
  const [subjectSaving, setSubjectSaving] = useState(false);
  const [subjectError, setSubjectError] = useState<string | null>(null);
  const [subjectSuccess, setSubjectSuccess] = useState<string | null>(null);

  const initialYear = propAcademicYear || DEFAULT_ACADEMIC_YEAR;
  const initialSemester: AcademicSemester =
    propSemester === 'Genap' ? 'Genap' : DEFAULT_ACADEMIC_SEMESTER;
  const initialPeriodLocked = Boolean(propPeriodLocked);

  const [selectedYear, setSelectedYear] = useState<string>(initialYear);
  const [selectedSemester, setSelectedSemester] =
    useState<AcademicSemester>(initialSemester);
  const [periodLocked, setPeriodLocked] = useState<boolean>(initialPeriodLocked);
  const [periodSaving, setPeriodSaving] = useState(false);
  const [periodError, setPeriodError] = useState<string | null>(null);
  const [periodSuccess, setPeriodSuccess] = useState<string | null>(null);
  const [showAddPeriodForm, setShowAddPeriodForm] = useState(false);
  const [newPeriodYear, setNewPeriodYear] = useState<string>(initialYear);
  const [newPeriodSemester, setNewPeriodSemester] =
    useState<AcademicSemester>('Genap');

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
  const [memberSubject, setMemberSubject] = useState<string>(
    isPresetSubject ? rawSubject : DEFAULT_SUBJECT
  );
  const [memberRole, setMemberRole] = useState<WorkspaceMemberRole>('guru');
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
  const [editingMember, setEditingMember] = useState<WorkspaceMember | null>(
    null
  );
  const [editMemberName, setEditMemberName] = useState('');
  const [editMemberSubject, setEditMemberSubject] =
    useState<string>(DEFAULT_SUBJECT);
  const [editMemberRole, setEditMemberRole] =
    useState<WorkspaceMemberRole>('guru');
  const [editMemberError, setEditMemberError] = useState<string | null>(null);

  const [lockPw, setLockPw] = useState('');
  const [lockPwConfirm, setLockPwConfirm] = useState('');
  const [showLockPw, setShowLockPw] = useState(false);
  const [lockPwSaving, setLockPwSaving] = useState(false);
  const [lockPwError, setLockPwError] = useState<string | null>(null);
  const [lockPwSuccess, setLockPwSuccess] = useState<string | null>(null);

  const [schoolName, setSchoolName] = useState(
    schoolBranding?.schoolName ?? ''
  );
  const [schoolMotto, setSchoolMotto] = useState(
    schoolBranding?.schoolMotto ?? ''
  );
  const [schoolLogo, setSchoolLogo] = useState(
    schoolBranding?.schoolLogo ?? ''
  );
  const [brandingSaving, setBrandingSaving] = useState(false);
  const [brandingError, setBrandingError] = useState<string | null>(null);
  const [brandingSuccess, setBrandingSuccess] = useState<string | null>(null);

  useEffect(() => {
    setSchoolName(schoolBranding?.schoolName ?? '');
    setSchoolMotto(schoolBranding?.schoolMotto ?? '');
    setSchoolLogo(schoolBranding?.schoolLogo ?? '');
  }, [
    schoolBranding?.schoolName,
    schoolBranding?.schoolMotto,
    schoolBranding?.schoolLogo,
  ]);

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
    setSubjectLocked(Boolean(propSubjectLocked));
  }, [propSubjectLocked]);

  useEffect(() => {
    setSelectedYear(propAcademicYear || DEFAULT_ACADEMIC_YEAR);
  }, [propAcademicYear]);

  useEffect(() => {
    setSelectedSemester(
      propSemester === 'Genap' ? 'Genap' : DEFAULT_ACADEMIC_SEMESTER
    );
  }, [propSemester]);

  useEffect(() => {
    setPeriodLocked(Boolean(propPeriodLocked));
  }, [propPeriodLocked]);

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
    if (!pendingDeleteMember && !editingMember) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !memberActionUid) {
        setPendingDeleteMember(null);
        setEditingMember(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingDeleteMember, editingMember, memberActionUid]);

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

  const targetWorkspaceUid =
    workspaceUid || userProfile?.workspaceOwnerId || currentUser.uid;

  const applySubjectChange = async (resolvedSubject: string) => {
    if (subjectLocked) return;
    const clean = resolvedSubject.trim();
    setSubjectError(null);
    setSubjectSuccess(null);

    if (!clean) {
      setSubjectError('Masukkan nama mata pelajaran.');
      return;
    }
    if (clean.toLowerCase() === 'superadmin') {
      setSubjectError('Gunakan nama mata pelajaran yang valid.');
      return;
    }
    if (clean.length > 100) {
      setSubjectError('Maksimal 100 karakter.');
      return;
    }

    setSubjectSaving(true);
    try {
      const savedSubject = await updateOwnSubjectOnly(
        currentUser.uid,
        userProfile?.role ?? 'guru',
        clean,
        userProfile?.workspaceOwnerId
      );
      onProfileUpdated({ subjectRole: savedSubject });
      setSubjectSuccess(`Menampilkan data mapel ${savedSubject}.`);
    } catch (error) {
      setSubjectError(
        error instanceof Error
          ? error.message
          : 'Gagal mengganti mata pelajaran.'
      );
    } finally {
      setSubjectSaving(false);
    }
  };

  const handleToggleSubjectLock = async () => {
    setSubjectError(null);
    setSubjectSuccess(null);
    const nextLocked = !subjectLocked;
    setSubjectSaving(true);
    try {
      const saved = await saveSubjectLockDoc(targetWorkspaceUid, nextLocked);
      setSubjectLocked(saved);
      onSubjectLockUpdated?.(saved);
      setSubjectSuccess(
        saved
          ? `Dikunci: mapel ${sharedSubject}.`
          : `Kunci dibuka. Mata pelajaran dapat diubah.`
      );
    } catch (error) {
      setSubjectError(
        error instanceof Error
          ? error.message
          : 'Gagal memperbarui kunci mata pelajaran.'
      );
    } finally {
      setSubjectSaving(false);
    }
  };

  const registeredPeriods: AcademicPeriodEntry[] = (
    propAcademicPeriods && propAcademicPeriods.length > 0
      ? [...propAcademicPeriods]
      : [{ academicYear: DEFAULT_ACADEMIC_YEAR, semester: DEFAULT_ACADEMIC_SEMESTER }]
  ).sort(compareAcademicPeriods);

  const yearOptionsSet = new Set<string>([
    ...ACADEMIC_YEAR_OPTIONS,
    ...registeredPeriods.map((p) => p.academicYear),
    selectedYear,
  ]);
  const yearOptions = Array.from(yearOptionsSet).sort((a, b) => {
    const ya = Number(a.split('/')[0]) || 0;
    const yb = Number(b.split('/')[0]) || 0;
    return ya - yb;
  });

  const switchAcademicPeriod = async (
    nextYear: string,
    nextSemester: AcademicSemester,
    extraPeriods?: AcademicPeriodEntry[],
    successMsg?: string
  ) => {
    if (periodLocked) return;
    setPeriodError(null);
    setPeriodSuccess(null);
    setSelectedYear(nextYear);
    setSelectedSemester(nextSemester);
    setPeriodSaving(true);
    try {
      const saved = await saveAcademicPeriodDoc(targetWorkspaceUid, {
        academicYear: nextYear,
        semester: nextSemester,
        academicPeriodLocked: false,
        academicPeriods: extraPeriods ?? registeredPeriods,
      });
      setSelectedYear(saved.academicYear);
      setSelectedSemester(saved.semester);
      setPeriodLocked(saved.academicPeriodLocked);
      onAcademicPeriodUpdated?.(saved);
      setPeriodSuccess(
        successMsg ?? `Aktif: TA ${saved.academicYear} ${saved.semester}.`
      );
    } catch (error) {
      setSelectedYear(propAcademicYear || DEFAULT_ACADEMIC_YEAR);
      setSelectedSemester(
        propSemester === 'Genap' ? 'Genap' : DEFAULT_ACADEMIC_SEMESTER
      );
      setPeriodError(
        error instanceof Error
          ? error.message
          : 'Gagal mengganti tahun ajaran & semester.'
      );
    } finally {
      setPeriodSaving(false);
    }
  };

  const handleAddAcademicPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (periodLocked) return;
    setPeriodError(null);
    setPeriodSuccess(null);
    const trimmedYear = newPeriodYear.trim();
    if (!/^\d{4}\/\d{4}$/.test(trimmedYear)) {
      setPeriodError('Format tahun ajaran harus YYYY/YYYY (contoh: 2027/2028).');
      return;
    }
    const merged: AcademicPeriodEntry[] = [
      ...registeredPeriods,
      { academicYear: trimmedYear, semester: newPeriodSemester },
    ];
    await switchAcademicPeriod(
      trimmedYear,
      newPeriodSemester,
      merged,
      `TA ${trimmedYear} ${newPeriodSemester} ditambahkan & diaktifkan.`
    );
    setShowAddPeriodForm(false);
  };

  const handleTogglePeriodLock = async () => {
    setPeriodError(null);
    setPeriodSuccess(null);
    const nextLocked = !periodLocked;
    setPeriodSaving(true);
    try {
      const saved = await saveAcademicPeriodDoc(targetWorkspaceUid, {
        academicYear: selectedYear,
        semester: selectedSemester,
        academicPeriodLocked: nextLocked,
        academicPeriods: registeredPeriods,
      });
      setSelectedYear(saved.academicYear);
      setSelectedSemester(saved.semester);
      setPeriodLocked(saved.academicPeriodLocked);
      if (saved.academicPeriodLocked) {
        setShowAddPeriodForm(false);
      }
      onAcademicPeriodUpdated?.(saved);
      setPeriodSuccess(
        saved.academicPeriodLocked
          ? `Dikunci: TA ${saved.academicYear} ${saved.semester}.`
          : `Kunci dibuka. Tahun ajaran & semester dapat diubah.`
      );
    } catch (error) {
      setPeriodError(
        error instanceof Error
          ? error.message
          : 'Gagal memperbarui kunci tahun ajaran & semester.'
      );
    } finally {
      setPeriodSaving(false);
    }
  };

  const handleLogoFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBrandingError(null);
    setBrandingSuccess(null);
    try {
      const dataUrl = await resizeSchoolLogoToDataUrl(file);
      setSchoolLogo(dataUrl);
    } catch (error) {
      setBrandingError(
        error instanceof Error ? error.message : 'Gagal memuat logo sekolah.'
      );
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isEmailPasswordOwner) return;
    setBrandingError(null);
    setBrandingSuccess(null);
    setBrandingSaving(true);
    try {
      const saved = await saveSchoolBrandingDoc(currentUser.uid, {
        schoolName,
        schoolMotto,
        schoolLogo,
      });
      setSchoolName(saved.schoolName);
      setSchoolMotto(saved.schoolMotto);
      setSchoolLogo(saved.schoolLogo);
      onSchoolBrandingUpdated?.(saved);
      setBrandingSuccess('Identitas sekolah berhasil disimpan.');
    } catch (error) {
      setBrandingError(
        error instanceof Error
          ? error.message
          : 'Gagal menyimpan identitas sekolah.'
      );
    } finally {
      setBrandingSaving(false);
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
        subjectRole: memberSubject || DEFAULT_SUBJECT,
        memberRole,
        displayName: cleanName,
        username: cleanUser,
        password: memberPassword,
      });
      setMemberName('');
      setMemberUsername('');
      setMemberPassword('');
      setMemberRole('guru');
      setShowMemberPassword(false);
      setMemberSuccess(
        `Akun "${created.displayName}" (${created.username}) sebagai ${
          created.memberRole === 'supervisor' ? 'Supervisor' : 'Guru'
        } mapel ${created.subjectRole} ditambahkan.`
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

  const openEditMember = (member: WorkspaceMember) => {
    setEditMemberError(null);
    setEditMemberName(member.displayName);
    setEditMemberSubject(member.subjectRole || DEFAULT_SUBJECT);
    setEditMemberRole(member.memberRole === 'supervisor' ? 'supervisor' : 'guru');
    setEditingMember(member);
  };

  const handleSaveEditMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    setEditMemberError(null);
    setMemberActionError(null);
    setMemberSuccess(null);

    const cleanName = editMemberName.trim();
    if (!cleanName) {
      setEditMemberError('Nama tidak boleh kosong.');
      return;
    }
    if (cleanName.length > 120) {
      setEditMemberError('Nama maksimal 120 karakter.');
      return;
    }
    const cleanSubject = editMemberSubject.trim();
    if (!cleanSubject || cleanSubject.toLowerCase() === 'superadmin') {
      setEditMemberError('Pilih mata pelajaran yang valid.');
      return;
    }

    setMemberActionUid(editingMember.uid);
    try {
      await updateWorkspaceMember(currentUser.uid, editingMember.uid, {
        displayName: cleanName,
        subjectRole: cleanSubject,
        memberRole: editMemberRole,
        active: editingMember.active,
      });
      setMemberSuccess(
        `Akun "${cleanName}" diperbarui (${
          editMemberRole === 'supervisor' ? 'Supervisor' : 'Guru'
        }, mapel ${cleanSubject}).`
      );
      setEditingMember(null);
    } catch (error) {
      setEditMemberError(
        error instanceof Error
          ? error.message
          : 'Gagal memperbarui akun pengelola.'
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

  const subjectPickerSection = (
    <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-brand-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              Mata Pelajaran
            </h2>
          </div>
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-medium ${
              subjectLocked ? 'text-amber-700' : 'text-slate-400'
            }`}
          >
            {subjectLocked ? (
              <>
                <Lock className="h-3 w-3" />
                Terkunci
              </>
            ) : (
              <>
                <LockOpen className="h-3 w-3" />
                Terbuka
              </>
            )}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <select
            id="setting-subject-select"
            value={selectedPreset}
            onChange={(e) => {
              const val = e.target.value;
              setSelectedPreset(val);
              setSubjectError(null);
              setSubjectSuccess(null);
              if (val !== CUSTOM_SUBJECT_VALUE) {
                void applySubjectChange(val);
              }
            }}
            disabled={subjectLocked || subjectSaving}
            aria-label="Mata pelajaran"
            className={`${inputCls} disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500`}
          >
            {TEACHER_SUBJECT_ROLES.map((subj) => (
              <option key={subj} value={subj}>
                {subj}
              </option>
            ))}
            <option value={CUSTOM_SUBJECT_VALUE}>Lainnya (tulis manual)...</option>
          </select>
          <button
            type="button"
            onClick={() => void handleToggleSubjectLock()}
            disabled={subjectSaving}
            aria-pressed={subjectLocked}
            title={
              subjectLocked
                ? 'Buka kunci mata pelajaran'
                : 'Kunci mata pelajaran'
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 ${
              subjectLocked
                ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                : 'border-slate-200 bg-white text-slate-700 hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700'
            }`}
          >
            {subjectLocked ? (
              <>
                <LockOpen className="h-3.5 w-3.5" />
                Buka Kunci
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5" />
                Kunci
              </>
            )}
          </button>
        </div>
        {selectedPreset === CUSTOM_SUBJECT_VALUE && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void applySubjectChange(customSubject);
            }}
            className="flex items-center gap-2"
          >
            <input
              id="setting-custom-subject"
              type="text"
              maxLength={100}
              value={customSubject}
              disabled={subjectLocked || subjectSaving}
              onChange={(e) => {
                setCustomSubject(e.target.value);
                setSubjectError(null);
                setSubjectSuccess(null);
              }}
              placeholder="Nama mata pelajaran manual"
              aria-label="Nama mata pelajaran manual"
              className={`${inputCls} disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500`}
            />
            <button
              type="submit"
              disabled={subjectLocked || subjectSaving || !customSubject.trim()}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
            >
              Terapkan
            </button>
          </form>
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
      </div>
  );

  const academicPeriodSection = (
    <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-brand-700" />
            <h3 className="text-xs font-semibold text-slate-800">
              Tahun Ajaran &amp; Semester
            </h3>
          </div>
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-medium ${
              periodLocked ? 'text-amber-700' : 'text-slate-400'
            }`}
          >
            {periodLocked ? (
              <>
                <Lock className="h-3 w-3" />
                Terkunci
              </>
            ) : (
              <>
                <LockOpen className="h-3 w-3" />
                Terbuka
              </>
            )}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <label
              htmlFor="setting-academic-year"
              className="block text-[11px] font-medium text-slate-500"
            >
              Tahun Ajaran
            </label>
            <select
              id="setting-academic-year"
              value={selectedYear}
              onChange={(e) => {
                void switchAcademicPeriod(e.target.value, selectedSemester);
              }}
              disabled={periodLocked || periodSaving}
              aria-label="Tahun ajaran"
              className={`${inputCls} disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500`}
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label
              htmlFor="setting-semester"
              className="block text-[11px] font-medium text-slate-500"
            >
              Semester
            </label>
            <select
              id="setting-semester"
              value={selectedSemester}
              onChange={(e) => {
                void switchAcademicPeriod(
                  selectedYear,
                  e.target.value as AcademicSemester
                );
              }}
              disabled={periodLocked || periodSaving}
              aria-label="Semester"
              className={`${inputCls} disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500`}
            >
              <option value="Ganjil">Ganjil</option>
              <option value="Genap">Genap</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => {
              setPeriodError(null);
              setPeriodSuccess(null);
              const nextPeriod = getNextAcademicPeriod(
                selectedYear,
                selectedSemester
              );
              setNewPeriodYear(nextPeriod.academicYear);
              setNewPeriodSemester(nextPeriod.semester);
              setShowAddPeriodForm((prev) => !prev);
            }}
            disabled={periodLocked || periodSaving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Tambah TA
          </button>
          <button
            type="button"
            onClick={() => void handleTogglePeriodLock()}
            disabled={periodSaving}
            aria-pressed={periodLocked}
            title={
              periodLocked
                ? 'Buka kunci tahun ajaran & semester'
                : 'Kunci tahun ajaran & semester'
            }
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 ${
              periodLocked
                ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                : 'border-slate-200 bg-white text-slate-700 hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700'
            }`}
          >
            {periodLocked ? (
              <>
                <LockOpen className="h-3.5 w-3.5" />
                Buka Kunci
              </>
            ) : (
              <>
                <Lock className="h-3.5 w-3.5" />
                Kunci
              </>
            )}
          </button>
        </div>

        {showAddPeriodForm && !periodLocked && (
          <form
            onSubmit={handleAddAcademicPeriod}
            className="space-y-2 rounded-lg border border-slate-200/80 bg-[#F8FAFC] p-2.5"
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                maxLength={9}
                value={newPeriodYear}
                onChange={(e) => {
                  setNewPeriodYear(e.target.value);
                  setPeriodError(null);
                }}
                placeholder="2027/2028"
                aria-label="Tahun ajaran baru"
                className={inputCls}
              />
              <select
                value={newPeriodSemester}
                onChange={(e) =>
                  setNewPeriodSemester(e.target.value as AcademicSemester)
                }
                aria-label="Semester baru"
                className={inputCls}
              >
                <option value="Ganjil">Ganjil</option>
                <option value="Genap">Genap</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={periodSaving}
                className="rounded-lg bg-brand-700 px-3 py-1 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {periodSaving ? '...' : 'Tambahkan'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddPeriodForm(false);
                  setPeriodError(null);
                }}
                disabled={periodSaving}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50"
              >
                Batal
              </button>
            </div>
          </form>
        )}

        {registeredPeriods.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
            <span>TA terdaftar:</span>
            {registeredPeriods.map((p, idx) => {
              const isCurrent =
                p.academicYear === selectedYear && p.semester === selectedSemester;
              return (
                <React.Fragment key={`${p.academicYear}_${p.semester}`}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <button
                    type="button"
                    disabled={periodLocked || periodSaving || isCurrent}
                    onClick={() =>
                      void switchAcademicPeriod(p.academicYear, p.semester)
                    }
                    className={`transition-colors disabled:cursor-default ${
                      isCurrent
                        ? 'font-semibold text-brand-700'
                        : 'text-slate-600 underline decoration-slate-300 hover:text-brand-700 disabled:no-underline disabled:opacity-60'
                    }`}
                  >
                    {p.academicYear} {p.semester}
                  </button>
                </React.Fragment>
              );
            })}
          </div>
        )}

        {periodError && (
          <div className="flex items-center gap-1.5 text-xs text-red-600">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span>{periodError}</span>
          </div>
        )}
        {periodSuccess && (
          <div className="flex items-center gap-1.5 text-xs text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{periodSuccess}</span>
          </div>
        )}
      </div>
  );

  const subjectSection = (
    <div className="space-y-4">
      {subjectPickerSection}
      <div className="border-t border-slate-100 pt-3.5">
        {academicPeriodSection}
      </div>
    </div>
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
      {isGuruCollaborator ? (
        <div className="mx-auto grid max-w-3xl grid-cols-1 gap-4 md:grid-cols-2">
          <section className="rounded-xl border border-slate-200/80 bg-white p-5">
            {nameSection}
          </section>
          <section className="rounded-xl border border-slate-200/80 bg-white p-5">
            {passwordSection}
          </section>
        </div>
      ) : isSupervisorCollaborator ? (
        /* Supervisor: Ubah Nama, Mata Pelajaran, & Ubah Password */
        <section className="mx-auto max-w-2xl divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-white">
          <div className="p-4 sm:p-5">{nameSection}</div>
          <div className="p-4 sm:p-5">{subjectPickerSection}</div>
          <div className="p-4 sm:p-5">{passwordSection}</div>
        </section>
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
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <School className="h-4 w-4 text-brand-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Identitas Sekolah
                </h2>
              </div>

              <form onSubmit={handleSaveBranding} className="mt-3.5 space-y-3.5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-[#F8FAFC]">
                    {schoolLogo ? (
                      <img
                        src={schoolLogo}
                        alt="Pratinjau logo sekolah"
                        className="h-full w-full object-contain p-1"
                      />
                    ) : (
                      <School className="h-6 w-6 text-slate-300" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <p className="text-xs font-medium text-slate-700">
                      Logo Sekolah
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor="school-logo-input"
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
                      >
                        <Upload className="h-3.5 w-3.5 text-slate-500" />
                        <span>{schoolLogo ? 'Ganti Logo' : 'Unggah Logo'}</span>
                        <input
                          id="school-logo-input"
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleLogoFileChange}
                          className="sr-only"
                        />
                      </label>
                      {schoolLogo && (
                        <button
                          type="button"
                          onClick={() => {
                            setSchoolLogo('');
                            setBrandingError(null);
                            setBrandingSuccess(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100"
                        >
                          <X className="h-3.5 w-3.5" />
                          <span>Hapus</span>
                        </button>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      PNG, JPG, atau WebP (maks. 2 MB). Otomatis diperkecil untuk
                      tampilan header.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="school-name-input"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Nama Sekolah
                    </label>
                    <input
                      id="school-name-input"
                      type="text"
                      maxLength={100}
                      value={schoolName}
                      onChange={(e) => {
                        setSchoolName(e.target.value);
                        setBrandingError(null);
                        setBrandingSuccess(null);
                      }}
                      placeholder="Contoh: SMA Negeri 1 Harapan"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="school-motto-input"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Moto Sekolah
                    </label>
                    <input
                      id="school-motto-input"
                      type="text"
                      maxLength={160}
                      value={schoolMotto}
                      onChange={(e) => {
                        setSchoolMotto(e.target.value);
                        setBrandingError(null);
                        setBrandingSuccess(null);
                      }}
                      placeholder="Contoh: Berilmu, Berakhlak, Berprestasi"
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15"
                    />
                  </div>
                </div>

                {brandingError && (
                  <p className="flex items-start gap-1.5 text-xs text-rose-600">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{brandingError}</span>
                  </p>
                )}
                {brandingSuccess && (
                  <p className="flex items-start gap-1.5 text-xs text-emerald-700">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{brandingSuccess}</span>
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={brandingSaving}
                    className="inline-flex items-center justify-center rounded-lg bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {brandingSaving ? 'Menyimpan...' : 'Simpan Identitas'}
                  </button>
                </div>
              </form>
            </section>

            <section className="rounded-xl border border-slate-200/80 bg-white p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-brand-700" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Akun Pengelola Mapel
                </h2>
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
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15 sm:col-span-6"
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
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15 sm:col-span-6"
              />
              <div className="relative sm:col-span-4">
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
              <select
                id="member-subject"
                value={memberSubject}
                onChange={(e) => {
                  setMemberSubject(e.target.value);
                  setMemberError(null);
                  setMemberSuccess(null);
                }}
                aria-label="Mata pelajaran pengelola"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15 sm:col-span-3"
              >
                {TEACHER_SUBJECT_ROLES.map((subj) => (
                  <option key={subj} value={subj}>
                    {subj}
                  </option>
                ))}
              </select>
              <select
                id="member-role"
                value={memberRole}
                onChange={(e) => {
                  setMemberRole(e.target.value as WorkspaceMemberRole);
                  setMemberError(null);
                  setMemberSuccess(null);
                }}
                aria-label="Role pengelola"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none transition-colors focus:border-brand-700 focus:ring-2 focus:ring-brand-700/15 sm:col-span-3"
              >
                <option value="guru">Guru</option>
                <option value="supervisor">Supervisor</option>
              </select>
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
                    Belum ada akun pengelola mapel.
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    Isi nama, username, password, dan mata pelajaran di atas
                    untuk berbagi akses.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200/80">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200/80 bg-[#F8FAFC] text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-3 py-2 whitespace-nowrap">Nama</th>
                        <th className="px-3 py-2 whitespace-nowrap">Username</th>
                        <th className="px-3 py-2 whitespace-nowrap">
                          Mata Pelajaran
                        </th>
                        <th className="px-3 py-2 whitespace-nowrap">Role</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">
                          Aksi
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {members.map((member) => {
                        const isBusy = memberActionUid === member.uid;
                        const roleLabel =
                          member.memberRole === 'supervisor'
                            ? 'Supervisor'
                            : 'Guru';
                        return (
                          <tr
                            key={member.uid}
                            className={`transition-colors hover:bg-slate-50/70 ${
                              member.active ? '' : 'opacity-65'
                            }`}
                          >
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {member.displayName}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-700 whitespace-nowrap">
                              {member.username}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span className="font-medium text-slate-700">
                                {member.subjectRole || DEFAULT_SUBJECT}
                              </span>
                              {!member.active && (
                                <span className="ml-1.5 text-[10px] text-slate-400">
                                  (nonaktif)
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap text-slate-700">
                              <span
                                className={
                                  member.memberRole === 'supervisor'
                                    ? 'font-semibold text-brand-700'
                                    : 'font-medium text-slate-600'
                                }
                              >
                                {roleLabel}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => openEditMember(member)}
                                  className="inline-flex items-center justify-center rounded-md border border-slate-200 bg-white p-1 text-slate-600 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-50 shrink-0"
                                  title="Edit nama, mata pelajaran & role"
                                  aria-label={`Edit akun ${member.displayName}`}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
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
              Firestore). Setiap rekan guru membuka data nilai sesuai mata
              pelajaran yang ditentukan di atas.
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

      {/* Modal Edit Akun Pengelola Mapel */}
      {editingMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]"
          onClick={() => {
            if (!memberActionUid) setEditingMember(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-member-title"
            onSubmit={handleSaveEditMember}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <div>
              <h3
                id="edit-member-title"
                className="text-base font-semibold text-slate-900"
              >
                Edit Pengelola Mapel
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                Username:{' '}
                <span className="font-mono font-medium text-slate-700">
                  {editingMember.username}
                </span>
              </p>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="edit-member-name"
                  className="block text-[11px] font-medium text-slate-600"
                >
                  Nama Lengkap
                </label>
                <input
                  id="edit-member-name"
                  type="text"
                  maxLength={120}
                  value={editMemberName}
                  onChange={(e) => {
                    setEditMemberName(e.target.value);
                    setEditMemberError(null);
                  }}
                  className={inputCls}
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-member-subject"
                  className="block text-[11px] font-medium text-slate-600"
                >
                  Mata Pelajaran
                </label>
                <select
                  id="edit-member-subject"
                  value={editMemberSubject}
                  onChange={(e) => {
                    setEditMemberSubject(e.target.value);
                    setEditMemberError(null);
                  }}
                  className={inputCls}
                >
                  {TEACHER_SUBJECT_ROLES.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                  {!(TEACHER_SUBJECT_ROLES as string[]).includes(
                    editMemberSubject
                  ) &&
                    editMemberSubject && (
                      <option value={editMemberSubject}>
                        {editMemberSubject}
                      </option>
                    )}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="edit-member-role"
                  className="block text-[11px] font-medium text-slate-600"
                >
                  Role
                </label>
                <select
                  id="edit-member-role"
                  value={editMemberRole}
                  onChange={(e) => {
                    setEditMemberRole(e.target.value as WorkspaceMemberRole);
                    setEditMemberError(null);
                  }}
                  className={inputCls}
                >
                  <option value="guru">Guru</option>
                  <option value="supervisor">Supervisor</option>
                </select>
              </div>

              <div className="space-y-1.5 rounded-lg border border-slate-200/80 bg-[#F8FAFC] p-3">
                <span className="block text-[11px] font-medium text-slate-600">
                  Reset Password
                </span>
                <button
                  type="button"
                  disabled
                  title="Memerlukan backend server untuk mereset password akun lain"
                  className="inline-flex w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-400"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Reset Password</span>
                </button>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Reset password akun lain belum aktif dari browser karena
                  membutuhkan akses server autentikasi.
                </p>
              </div>
            </div>

            {editMemberError && (
              <div className="flex items-center gap-1.5 text-xs text-red-600">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                <span>{editMemberError}</span>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={Boolean(memberActionUid)}
                onClick={() => setEditingMember(null)}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={Boolean(memberActionUid)}
                className="rounded-lg bg-brand-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-brand-800 disabled:opacity-50"
              >
                {memberActionUid ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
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
              <span className="font-medium">
                {pendingDeleteMember.subjectRole || DEFAULT_SUBJECT}
              </span>
              . Data nilai dan kelas tetap aman.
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
