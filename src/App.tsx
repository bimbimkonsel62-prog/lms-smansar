import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  BookOpen,
  Building2,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  GraduationCap,
  Home,
  KeyRound,
  Layers,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  School,
  Shield,
  Users,
  UserCog,
  X,
} from 'lucide-react';
import {
  ApiError,
  DEFAULT_GURU_PASSWORD,
  DEFAULT_SISWA_PASSWORD,
  clearSessionToken,
  supabaseApi,
  type AuthStatusResponse,
} from './lib/supabaseApi';
import {
  DEFAULT_INSTITUTION,
  type AttendanceRecord,
  type Classroom,
  type EducationLevel,
  type InstitutionSetting,
  type LearningContent,
  type Student,
  type Subject,
  type Submission,
  type Teacher,
  type UserAccount,
  type UserRole,
} from './types/lms';
import { LoginPortal } from './components/LoginPortal';
import { AdminMasterModule, type AdminSection } from './components/AdminMasterModule';
import { TeacherWorkspace, type TeacherSection } from './components/TeacherWorkspace';
import { StudentWorkspace, type StudentSection } from './components/StudentWorkspace';
import { ThreeCanvasHero } from './components/ThreeCanvasHero';

export function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Admin role simulation preview without losing admin session
  const [previewRole, setPreviewRole] = useState<{
    role: UserRole;
    code?: string;
  } | null>(null);

  // Navigation state
  const [adminSection, setAdminSection] = useState<AdminSection>('overview');
  const [teacherSection, setTeacherSection] = useState<TeacherSection>('overview');
  const [studentSection, setStudentSection] = useState<StudentSection>('home');
  const [teacherClassCode, setTeacherClassCode] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Self-service password change modal & first-login mandatory gate
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [currentPwdInput, setCurrentPwdInput] = useState('');
  const [newPwdInput, setNewPwdInput] = useState('');
  const [confirmPwdInput, setConfirmPwdInput] = useState('');
  const [savingSelfPwd, setSavingSelfPwd] = useState(false);
  const [selfPwdError, setSelfPwdError] = useState<string | null>(null);
  const [selfPwdSuccess, setSelfPwdSuccess] = useState<string | null>(null);

  // LMS Database Entities (Supabase PostgreSQL)
  const [institution, setInstitution] = useState<InstitutionSetting>(DEFAULT_INSTITUTION);
  const [levels, setLevels] = useState<EducationLevel[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classes, setClasses] = useState<Classroom[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [usersList, setUsersList] = useState<UserAccount[]>([]);
  const [contents, setContents] = useState<LearningContent[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [classStudentCounts, setClassStudentCounts] = useState<Record<string, number>>({});

  const loadStatusAndSession = useCallback(async () => {
    setAuthLoading(true);
    try {
      const status = await supabaseApi.getStatus();
      setAuthStatus(status);
      setAuthError(null);
      if (status.institution) {
        setInstitution(status.institution);
      }
      if (status.configured && status.schemaReady) {
        try {
          const me = await supabaseApi.getMe();
          setUserAccount(me.user);
          if (me.user.role === 'guru' && me.user.selectedClassCode) {
            setTeacherClassCode(me.user.selectedClassCode);
          }
        } catch {
          setUserAccount(null);
        }
      } else {
        setUserAccount(null);
      }
    } catch (err) {
      setAuthStatus(null);
      setUserAccount(null);
      setAuthError(
        err instanceof Error
          ? `Gagal menghubungi server API (/api/auth/status): ${err.message}`
          : 'Gagal menghubungi server API (/api/auth/status).'
      );
    } finally {
      setAuthLoading(false);
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    void loadStatusAndSession();
  }, [loadStatusAndSession]);

  const effectiveRole: UserRole | null = previewRole?.role ?? userAccount?.role ?? null;
  const activeNip =
    previewRole?.role === 'guru'
      ? previewRole.code || teachers[0]?.nip || ''
      : userAccount?.linkedNip || '';
  const activeNis =
    previewRole?.role === 'siswa'
      ? previewRole.code || students[0]?.nis || ''
      : userAccount?.linkedNis || '';

  const activeTeacher = useMemo(
    () => teachers.find((t) => t.nip === activeNip) ?? null,
    [teachers, activeNip]
  );

  const activeStudent = useMemo(
    () => students.find((s) => s.nis === activeNis) ?? students[0] ?? null,
    [students, activeNis]
  );

  const fetchBootstrapData = useCallback(async () => {
    if (!userAccount) return;
    try {
      const data = await supabaseApi.getBootstrap({
        previewRole: previewRole?.role,
        previewCode: previewRole?.code,
        classCode: teacherClassCode ?? undefined,
      });
      setInstitution(data.institution);
      setLevels(data.levels);
      setSubjects(data.subjects);
      setClasses(data.classes);
      setTeachers(data.teachers);
      setStudents(data.students);
      setUsersList(data.usersList);
      setContents(data.contents);
      setSubmissions(data.submissions);
      setAttendance(data.attendance);
      setClassStudentCounts(data.classStudentCounts ?? {});
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearSessionToken();
        setPreviewRole(null);
        setTeacherClassCode(null);
        setUserAccount(null);
        setAuthError('Sesi login Anda telah berakhir. Silakan masuk kembali.');
        return;
      }
      console.error('Gagal menyinkronkan data LMS:', err);
    }
  }, [userAccount, previewRole, teacherClassCode]);

  useEffect(() => {
    if (!authReady || !userAccount) return;
    void fetchBootstrapData();
    const timer = setInterval(() => {
      void fetchBootstrapData();
    }, 20000);
    return () => clearInterval(timer);
  }, [authReady, userAccount, fetchBootstrapData]);

  const handleSetupAdmin = async (password: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const user = await supabaseApi.setupAdmin(password);
      setUserAccount(user);
      setAuthStatus((prev) => (prev ? { ...prev, adminClaimed: true } : prev));
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal membuat password Admin.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordSignIn = async (
    role: UserRole,
    username: string,
    password: string
  ) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const user = await supabaseApi.login(role, username, password);
      setUserAccount(user);
      if (user.role === 'guru') {
        setTeacherClassCode(user.selectedClassCode || null);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login gagal.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordActivate = async (
    role: 'guru' | 'siswa',
    code: string,
    password: string,
    accessPin?: string
  ) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const user = await supabaseApi.activate(role, code, password, accessPin);
      setUserAccount(user);
      if (user.role === 'guru') {
        setTeacherClassCode(null);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Aktivasi akun gagal.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSelectTeacherClass = async (classCode: string | null) => {
    setTeacherClassCode(classCode);
    if (userAccount && userAccount.role === 'guru' && !previewRole) {
      await supabaseApi.selectTeacherClass(classCode).catch(() => {});
    }
  };

  const handleSelfPasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSelfPwdError(null);
    setSelfPwdSuccess(null);

    if (newPwdInput.length < 6) {
      setSelfPwdError('Password baru minimal 6 karakter.');
      return;
    }
    if (newPwdInput !== confirmPwdInput) {
      setSelfPwdError('Konfirmasi password baru tidak cocok.');
      return;
    }
    if (!userAccount) return;
    if (
      userAccount.mustChangePassword &&
      (newPwdInput === DEFAULT_GURU_PASSWORD || newPwdInput === DEFAULT_SISWA_PASSWORD)
    ) {
      setSelfPwdError(
        'Harap gunakan password pribadi yang baru, bukan password bawaan (default).'
      );
      return;
    }

    setSavingSelfPwd(true);
    try {
      const res = await supabaseApi.changePassword(
        newPwdInput,
        currentPwdInput.trim() || undefined
      );
      setUserAccount(res.user);
      setCurrentPwdInput('');
      setNewPwdInput('');
      setConfirmPwdInput('');
      setSelfPwdSuccess('Password berhasil diperbarui.');
      setTimeout(() => {
        setPwdModalOpen(false);
        setSelfPwdSuccess(null);
      }, 1000);
    } catch (err) {
      setSelfPwdError(err instanceof Error ? err.message : 'Gagal memperbarui password.');
    } finally {
      setSavingSelfPwd(false);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    setPreviewRole(null);
    setTeacherClassCode(null);
    setUserAccount(null);
    await supabaseApi.logout();
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="surface-3d rounded-2xl px-8 py-6 text-center space-y-2">
          <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm font-semibold text-slate-800">
            Menghubungkan ke Database Supabase LMS...
          </p>
        </div>
      </div>
    );
  }

  if (!userAccount || !effectiveRole) {
    return (
      <LoginPortal
        institution={institution}
        authStatus={authStatus}
        authLoading={authLoading}
        errorMessage={authError}
        onRefreshStatus={loadStatusAndSession}
        onSetupAdmin={handleSetupAdmin}
        onPasswordSignIn={handlePasswordSignIn}
        onPasswordActivate={handlePasswordActivate}
      />
    );
  }

  // Mandatory Self-Service Password Change Gate after first login with default password
  if (
    !previewRole &&
    (effectiveRole === 'guru' || effectiveRole === 'siswa') &&
    userAccount.mustChangePassword
  ) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="surface-3d rounded-3xl max-w-md w-full p-7 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-semibold text-blue-700 capitalize">
                  {effectiveRole} · {userAccount.linkedNip || userAccount.linkedNis}
                </p>
                <h2 className="text-lg font-bold text-slate-900">
                  Ubah Password Secara Mandiri
                </h2>
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Selamat datang, <strong>{userAccount.displayName}</strong>. Anda masuk menggunakan password awal dari Administrator. Demi keamanan, silakan buat password pribadi Anda terlebih dahulu sebelum masuk ke ruang {effectiveRole === 'guru' ? 'Guru' : 'Siswa'}.
          </p>

          <form onSubmit={handleSelfPasswordUpdate} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Password Baru (min. 6 karakter)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPwdInput}
                  onChange={(e) => setNewPwdInput(e.target.value)}
                  placeholder="Buat password baru pribadi"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Konfirmasi Password Baru
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPwdInput}
                  onChange={(e) => setConfirmPwdInput(e.target.value)}
                  placeholder="Ulangi password baru"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
            </div>

            {selfPwdError && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{selfPwdError}</span>
              </div>
            )}

            {selfPwdSuccess && (
              <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{selfPwdSuccess}</span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="btn-3d-secondary px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap"
              >
                Keluar
              </button>
              <button
                type="submit"
                disabled={savingSelfPwd}
                className="btn-3d-primary flex-1 py-2.5 px-4 rounded-xl text-xs font-semibold whitespace-nowrap disabled:opacity-60"
              >
                {savingSelfPwd ? 'Menyimpan...' : 'Simpan Password & Masuk'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const adminNav: Array<{
    id: AdminSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'overview', label: 'Ringkasan LMS', icon: LayoutDashboard },
    { id: 'students', label: 'Master Data Siswa', icon: Users },
    { id: 'teachers', label: 'Master Nama Guru', icon: GraduationCap },
    { id: 'levels', label: 'Master Jenjang', icon: Layers },
    { id: 'subjects', label: 'Master Mapel', icon: BookOpen },
    { id: 'classes', label: 'Master Kelas', icon: School },
    { id: 'institution', label: 'Logo & Instansi', icon: Building2 },
    { id: 'users', label: 'Hak Akses User', icon: UserCog },
  ];

  const teacherNav: Array<{
    id: TeacherSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'overview', label: 'Beranda & Kelas', icon: LayoutDashboard },
    { id: 'contents', label: 'Materi & Kuis', icon: BookOpen },
    { id: 'attendance', label: 'Keikutsertaan Pembelajaran LMS', icon: CalendarCheck },
    { id: 'grading', label: 'Tugas & Point Reward', icon: Award },
  ];

  const studentNav: Array<{
    id: StudentSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'home', label: 'Beranda', icon: Home },
    { id: 'materials', label: 'Materi Belajar', icon: BookOpen },
    { id: 'tasks', label: 'Tugas & Kuis', icon: FileCheck2 },
    { id: 'grades', label: 'Rekap Nilai', icon: ClipboardCheck },
  ];

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      {/* Top Institutional Header Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 py-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Buka Menu Navigasi"
              className="lg:hidden p-2 rounded-xl border border-slate-200 bg-white text-slate-700"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            <img
              src={institution.dinasLogoData}
              alt="Logo Dinas"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-contain border border-slate-200 bg-white p-0.5 shrink-0 hidden sm:block"
            />
            <img
              src={institution.schoolLogoData}
              alt="Logo Sekolah"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-contain border border-slate-200 bg-white p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-500 truncate">
                {institution.title1} · {institution.title2}
              </p>
              <h1 className="text-sm sm:text-base font-bold text-slate-900 truncate">
                {institution.title3}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {previewRole && userAccount.role === 'admin' && (
              <button
                type="button"
                onClick={() => {
                  setPreviewRole(null);
                  setTeacherClassCode(null);
                }}
                className="btn-3d-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Shield className="w-3.5 h-3.5 text-blue-700" />
                <span>Kembali ke Admin</span>
              </button>
            )}

            <div className="hidden md:block text-right pr-2 border-r border-slate-200">
              <p className="text-xs font-bold text-slate-900">
                {effectiveRole === 'guru' && activeTeacher
                  ? `${activeTeacher.name} ${activeTeacher.title}`
                  : effectiveRole === 'siswa' && activeStudent
                    ? activeStudent.name
                    : userAccount.displayName}
              </p>
              <p className="text-[11px] text-slate-500 capitalize">
                Peran: {effectiveRole}
              </p>
            </div>

            {!previewRole && (
              <button
                type="button"
                onClick={() => {
                  setSelfPwdError(null);
                  setSelfPwdSuccess(null);
                  setCurrentPwdInput('');
                  setNewPwdInput('');
                  setConfirmPwdInput('');
                  setPwdModalOpen(true);
                }}
                className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5 text-blue-700" />
                <span className="hidden sm:inline">Ubah Password</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5 text-red-600" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Split Shell: Left Sidebar + Right Main Content */}
      <div className="flex-1 flex relative">
        <aside
          className={`${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          } lg:translate-x-0 fixed lg:static inset-y-0 left-0 z-20 w-68 bg-white border-r border-slate-200 flex flex-col justify-between transition-transform duration-200 pt-16 lg:pt-0 shrink-0`}
        >
          <div className="p-4 space-y-6 overflow-y-auto">
            <div>
              <p className="px-3 text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2">
                {effectiveRole === 'admin'
                  ? 'Menu Administrator'
                  : effectiveRole === 'guru'
                    ? 'Menu Guru Pengampu'
                    : 'Menu Siswa'}
              </p>

              <nav className="space-y-1">
                {effectiveRole === 'admin' &&
                  adminNav.map((item) => {
                    const Icon = item.icon;
                    const active = adminSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setAdminSection(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                          active
                            ? 'btn-3d-primary text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}

                {effectiveRole === 'guru' &&
                  teacherNav.map((item) => {
                    const Icon = item.icon;
                    const active = teacherSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!teacherClassCode && item.id !== 'overview'}
                        onClick={() => {
                          setTeacherSection(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap disabled:opacity-40 ${
                          active
                            ? 'btn-3d-primary text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}

                {effectiveRole === 'siswa' &&
                  studentNav.map((item) => {
                    const Icon = item.icon;
                    const active = studentSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setStudentSection(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                          active
                            ? 'btn-3d-primary text-white'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
              </nav>
            </div>

            {/* Admin Quick Role Switcher in Sidebar */}
            {userAccount.role === 'admin' && (
              <div className="pt-4 border-t border-slate-200 space-y-2">
                <p className="px-3 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Simulasi Peran
                </p>
                {teachers.length > 0 && (
                  <select
                    aria-label="Simulasi Sebagai Guru"
                    value={previewRole?.role === 'guru' ? previewRole.code : ''}
                    onChange={(e) => {
                      if (!e.target.value) {
                        setPreviewRole(null);
                      } else {
                        setTeacherClassCode(null);
                        setTeacherSection('overview');
                        setPreviewRole({ role: 'guru', code: e.target.value });
                      }
                      setMobileMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800"
                  >
                    <option value="">Buka Mode Guru...</option>
                    {teachers.map((t) => (
                      <option key={t.nip} value={t.nip}>
                        {t.name} ({t.nip})
                      </option>
                    ))}
                  </select>
                )}

                {students.length > 0 && (
                  <select
                    aria-label="Simulasi Sebagai Siswa"
                    value={previewRole?.role === 'siswa' ? previewRole.code : ''}
                    onChange={(e) => {
                      if (!e.target.value) {
                        setPreviewRole(null);
                      } else {
                        setStudentSection('home');
                        setPreviewRole({ role: 'siswa', code: e.target.value });
                      }
                      setMobileMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800"
                  >
                    <option value="">Buka Mode Siswa...</option>
                    {students.map((s) => (
                      <option key={s.nis} value={s.nis}>
                        {s.name} ({s.nis})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          {/* Compact 3D Academic Widget in Left Sidebar */}
          <div className="p-4 border-t border-slate-200 hidden lg:block">
            <ThreeCanvasHero compact className="w-full h-36" />
            <p className="text-[11px] text-slate-500 text-center mt-2">
              {institution.title4}
            </p>
          </div>
        </aside>

        {/* Right Main Content Viewport */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">
          <div className="max-w-7xl mx-auto">
            {effectiveRole === 'admin' && (
              <AdminMasterModule
                activeSection={adminSection}
                onNavigateSection={setAdminSection}
                currentUid={userAccount.uid}
                institution={institution}
                students={students}
                teachers={teachers}
                levels={levels}
                subjects={subjects}
                classes={classes}
                usersList={usersList}
                onDataChanged={fetchBootstrapData}
                onSwitchPreviewRole={(role, code) => {
                  if (role === 'guru') {
                    setTeacherClassCode(null);
                    setTeacherSection('overview');
                  } else if (role === 'siswa') {
                    setStudentSection('home');
                  }
                  setPreviewRole({ role, code });
                }}
              />
            )}

            {effectiveRole === 'guru' &&
              (activeTeacher ? (
                <TeacherWorkspace
                  activeSection={teacherSection}
                  onNavigateSection={setTeacherSection}
                  currentUid={userAccount.uid}
                  teacher={activeTeacher}
                  institution={institution}
                  classes={classes}
                  subjects={subjects}
                  students={students}
                  contents={contents}
                  submissions={submissions}
                  attendance={attendance}
                  selectedClassCode={teacherClassCode}
                  classStudentCounts={classStudentCounts}
                  onSelectClass={(code) => void handleSelectTeacherClass(code)}
                  onDataChanged={fetchBootstrapData}
                />
              ) : (
                <div className="surface-3d rounded-2xl p-8 text-center text-sm text-slate-600">
                  Data Guru tidak ditemukan pada Master Guru. Silakan hubungi Administrator.
                </div>
              ))}

            {effectiveRole === 'siswa' &&
              (activeStudent ? (
                <StudentWorkspace
                  activeSection={studentSection}
                  onNavigateSection={setStudentSection}
                  currentUid={userAccount.uid}
                  student={activeStudent}
                  contents={contents}
                  submissions={submissions}
                  attendance={attendance}
                  onDataChanged={fetchBootstrapData}
                />
              ) : (
                <div className="surface-3d rounded-2xl p-8 text-center text-sm text-slate-600">
                  Data Siswa tidak ditemukan pada Master Siswa. Silakan hubungi Administrator.
                </div>
              ))}
          </div>
        </main>
      </div>

      {/* Self-Service Change Password Modal */}
      {pwdModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="surface-3d rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-5 h-5 text-blue-700" />
                <h3 className="text-base font-bold text-slate-900">
                  Ubah Password Akun
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPwdModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSelfPasswordUpdate} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password Saat Ini
                </label>
                <input
                  type="password"
                  required
                  value={currentPwdInput}
                  onChange={(e) => setCurrentPwdInput(e.target.value)}
                  placeholder="Masukkan password saat ini"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password Baru (min. 6 karakter)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPwdInput}
                  onChange={(e) => setNewPwdInput(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Konfirmasi Password Baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPwdInput}
                  onChange={(e) => setConfirmPwdInput(e.target.value)}
                  placeholder="Ulangi password baru"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>

              {selfPwdError && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {selfPwdError}
                </div>
              )}
              {selfPwdSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                  {selfPwdSuccess}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPwdModalOpen(false)}
                  className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingSelfPwd}
                  className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-60"
                >
                  {savingSelfPwd ? 'Menyimpan...' : 'Simpan Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
