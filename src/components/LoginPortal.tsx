import React, { useState } from 'react';
import {
  ShieldCheck,
  GraduationCap,
  BookOpenCheck,
  LogIn,
  KeyRound,
  UserCheck,
  AlertCircle,
  Loader2,
  Lock,
  Database,
  Copy,
  Download,
  RefreshCw,
  CheckCircle2,
} from 'lucide-react';
import type { InstitutionSetting, UserRole } from '../types/lms';
import {
  DEFAULT_GURU_PASSWORD,
  DEFAULT_SISWA_PASSWORD,
  type AuthStatusResponse,
} from '../lib/supabaseApi';
import { ThreeCanvasHero } from './ThreeCanvasHero';

interface LoginPortalProps {
  institution: InstitutionSetting;
  authStatus: AuthStatusResponse | null;
  authLoading: boolean;
  errorMessage: string | null;
  onRefreshStatus: () => Promise<void>;
  onSetupAdmin: (password: string) => Promise<void>;
  onPasswordSignIn: (
    role: UserRole,
    username: string,
    password: string
  ) => Promise<void>;
  onPasswordActivate: (
    role: 'guru' | 'siswa',
    code: string,
    password: string,
    accessPin?: string
  ) => Promise<void>;
}

export function LoginPortal({
  institution,
  authStatus,
  authLoading,
  errorMessage,
  onRefreshStatus,
  onSetupAdmin,
  onPasswordSignIn,
  onPasswordActivate,
}: LoginPortalProps) {
  const [loginRole, setLoginRole] = useState<UserRole>('admin');
  const [authMode, setAuthMode] = useState<'login' | 'activate'>('login');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmAdminPass, setConfirmAdminPass] = useState('');
  const [activationPin, setActivationPin] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const isDbReady = Boolean(authStatus?.configured && authStatus?.schemaReady);
  const needsAdminClaim =
    isDbReady && loginRole === 'admin' && !authStatus?.adminClaimed;

  const handleRoleTabChange = (nextRole: UserRole) => {
    setLoginRole(nextRole);
    setPassword('');
    setConfirmAdminPass('');
    setActivationPin('');
    setLocalError(null);
    if (nextRole === 'admin') {
      setAuthMode('login');
      setUsername('admin');
    } else {
      setUsername('');
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setSubmitting(true);
    try {
      if (needsAdminClaim) {
        if (password.length < 6) {
          setLocalError('Password Admin minimal 6 karakter.');
          return;
        }
        if (password !== confirmAdminPass) {
          setLocalError('Konfirmasi password Admin tidak cocok.');
          return;
        }
        await onSetupAdmin(password);
      } else if (authMode === 'activate' && loginRole !== 'admin') {
        await onPasswordActivate(
          loginRole,
          username.trim(),
          password,
          activationPin.trim()
        );
      } else {
        await onPasswordSignIn(loginRole, username.trim(), password);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopySql = async () => {
    const sql = authStatus?.schemaSql || '';
    if (!sql) return;
    await navigator.clipboard.writeText(sql).catch(() => {});
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2500);
  };

  const handleDownloadSql = () => {
    const sql = authStatus?.schemaSql || '';
    if (!sql) return;
    const blob = new Blob([sql], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'supabase-schema.sql';
    a.click();
    URL.revokeObjectURL(url);
  };

  const shownError = localError || errorMessage;

  return (
    <div className="min-h-screen bg-slate-900/5 flex flex-col justify-between">
      {/* Institutional Header Banner */}
      <header className="bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 text-white border-b border-blue-800 shadow-xl px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-6">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="bg-white/10 backdrop-blur-md border border-white/20 p-1.5 rounded-2xl shadow-lg flex items-center gap-3 shrink-0">
              <img
                src={institution.dinasLogoData}
                alt="Logo Dinas Pendidikan"
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-xl object-contain bg-white/90 p-0.5 shrink-0"
              />
              <img
                src={institution.schoolLogoData}
                alt="Logo Sekolah"
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-xl object-contain bg-white/90 p-0.5 shrink-0"
              />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-blue-200 truncate">
                {institution.title1} · {institution.title2}
              </p>
              <h1 className="text-lg font-bold text-white tracking-wide truncate">
                {institution.title3}
              </h1>
              <p className="text-xs text-blue-200 truncate">
                {institution.title4}
              </p>
            </div>
          </div>
        </div>
      </header>

      {/* Main Split Portal */}
      <main className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-6xl w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left 3D Spatial Canvas */}
          <div className="lg:col-span-7 bg-gradient-to-br from-white via-slate-50 to-blue-50/60 border border-blue-100/80 shadow-2xl rounded-3xl p-6 flex flex-col justify-between">
            <div className="mb-4">
              <p className="text-xs font-semibold text-blue-700 tracking-wide mb-1">
                Portal Pembelajaran Digital Terpadu · Supabase PostgreSQL
              </p>
              <h2 className="text-2xl lg:text-3xl font-bold text-slate-900 leading-tight max-w-xl">
                Ekosistem Belajar Digital untuk Admin, Guru, dan Siswa
              </h2>
              <p className="text-sm text-slate-600 mt-2 max-w-xl leading-relaxed">
                Kelola data induk akademik, unggah artikel, video, PDF, dan kuis interaktif.
              </p>
            </div>

            <div className="relative flex-1 min-h-[280px] lg:min-h-[340px]">
              <ThreeCanvasHero className="w-full h-full min-h-[280px] lg:min-h-[340px]" />
              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between gap-4 px-4 py-2.5 rounded-xl bg-white/95 backdrop-blur-md border border-blue-100 text-xs text-slate-700 shadow-sm">
                <span>Gerakkan kursor pada objek 3D untuk memutar sudut pandang</span>
                <span className="font-mono font-semibold text-blue-700 shrink-0">3D WebGL</span>
              </div>
            </div>
          </div>

          {/* Right Auth / Supabase Setup Card */}
          <div className="lg:col-span-5 bg-gradient-to-br from-white via-slate-50 to-indigo-50/60 border border-blue-100/80 shadow-2xl rounded-3xl p-7 flex flex-col justify-center">
            {!isDbReady ? (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                    <Database className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">
                      Hubungkan Database Supabase
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Pondasi aplikasi kini menggunakan PostgreSQL Supabase. Selesaikan 3 langkah berikut untuk mulai menggunakan LMS:
                    </p>
                  </div>
                </div>

                <ol className="space-y-2.5 text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-2xl p-4 list-decimal list-inside">
                  <li>
                    Buat proyek gratis di <strong>supabase.com</strong>, lalu buka menu{' '}
                    <strong>Project Settings → API</strong> untuk menyalin{' '}
                    <span className="font-mono text-slate-900">Project URL</span> dan{' '}
                    <span className="font-mono text-slate-900">service_role key</span>.
                  </li>
                  <li>
                    Tambahkan kedua variabel tersebut ke menu <strong>Environment Variables</strong> (Vercel / AI Studio Secrets) dengan nama{' '}
                    <span className="font-mono font-semibold text-blue-700">SUPABASE_URL</span> dan{' '}
                    <span className="font-mono font-semibold text-blue-700">SUPABASE_SERVICE_ROLE_KEY</span>, lalu lakukan <strong>Redeploy</strong>.
                  </li>
                  <li>
                    Buka <strong>SQL Editor</strong> pada Dashboard Supabase Anda, tempel skrip SQL tabel LMS di bawah, lalu klik <strong>Run</strong>.
                  </li>
                </ol>

                {(authStatus?.error || errorMessage) && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{authStatus?.error || errorMessage}</span>
                  </div>
                )}

                {authStatus && !authStatus.configured && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Server aktif, tetapi variabel <strong>SUPABASE_URL</strong> atau{' '}
                      <strong>SUPABASE_SERVICE_ROLE_KEY</strong> belum terbaca di server.
                    </span>
                  </div>
                )}

                {authStatus && authStatus.configured && !authStatus.schemaReady && !authStatus.error && (
                  <div className="flex items-start gap-2 p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Koneksi ke Supabase berhasil! Tinggal jalankan <strong>schema.sql</strong> di SQL Editor Supabase lalu klik <strong>Cek Koneksi</strong>.
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!authStatus?.schemaSql}
                    onClick={() => void handleCopySql()}
                    className="btn-3d-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {copiedSql ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-blue-700" />
                    )}
                    <span>{copiedSql ? 'Skrip SQL Tersalin' : 'Salin Skrip SQL'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!authStatus?.schemaSql}
                    onClick={handleDownloadSql}
                    className="btn-3d-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Unduh schema.sql</span>
                  </button>
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={() => void onRefreshStatus()}
                    className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ml-auto disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${authLoading ? 'animate-spin' : ''}`} />
                    <span>Cek Koneksi</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="flex items-center gap-3.5 pb-4 border-b border-slate-200">
                  <img
                    src={institution.schoolLogoData}
                    alt="Logo Sekolah"
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-xl object-contain border border-slate-200 bg-white p-1 shrink-0 shadow-xs"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold text-blue-700 truncate">
                      {institution.title3}
                    </p>
                    <h3 className="text-base font-bold text-slate-900 truncate">
                      Masuk ke Portal LMS
                    </h3>
                  </div>
                </div>

                <div className="space-y-1">
                  <p className="text-xs text-slate-600">
                    Pilih peran lalu masuk langsung menggunakan Username & Password Anda.
                  </p>
                </div>

                {/* 3 Role Tabs: Admin | Guru | Siswa */}
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
                  {(
                    [
                      { id: 'admin' as UserRole, label: 'Admin', icon: ShieldCheck },
                      { id: 'guru' as UserRole, label: 'Guru', icon: GraduationCap },
                      { id: 'siswa' as UserRole, label: 'Siswa', icon: BookOpenCheck },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = loginRole === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => handleRoleTabChange(tab.id)}
                        className={`py-2 px-2.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-blue-700 shadow-sm border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* First-Time Admin Bootstrap Callout */}
                {needsAdminClaim && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                    Database Supabase baru terhubung! Buat <strong>Password Admin perdana</strong> untuk username{' '}
                    <span className="font-mono font-bold">admin</span> agar akun Administrator langsung terkunci aman.
                  </div>
                )}

                {/* Login vs First-Time Activation Toggle for Guru/Siswa */}
                {loginRole !== 'admin' && (
                  <div className="flex items-center justify-between text-xs bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
                    <span className="text-slate-600 font-medium">
                      {authMode === 'login' ? 'Sudah punya atau pakai password standar?' : 'Aktivasi dengan password pilihan sendiri'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAuthMode((m) => (m === 'login' ? 'activate' : 'login'))
                      }
                      className="font-semibold text-blue-700 hover:underline whitespace-nowrap"
                    >
                      {authMode === 'login' ? 'Aktivasi Akun Baru' : 'Kembali ke Login'}
                    </button>
                  </div>
                )}

                <form onSubmit={handleFormSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {loginRole === 'admin'
                        ? 'Username Admin'
                        : loginRole === 'guru'
                          ? 'Username (NIP Guru)'
                          : 'Username (NIS Siswa)'}
                    </label>
                    <div className="relative">
                      <UserCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        readOnly={needsAdminClaim}
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder={
                          loginRole === 'admin'
                            ? 'admin'
                            : loginRole === 'guru'
                              ? 'Contoh: 19850412201001'
                              : 'Contoh: 2026001'
                        }
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  {authMode === 'activate' && loginRole === 'guru' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        PIN Verifikasi dari Admin (jika ada)
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="password"
                          value={activationPin}
                          onChange={(e) => setActivationPin(e.target.value)}
                          placeholder="Contoh: 1234"
                          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {needsAdminClaim
                        ? 'Buat Password Admin (min. 6 karakter)'
                        : authMode === 'activate' && loginRole !== 'admin'
                          ? 'Buat Password Baru (min. 6 karakter)'
                          : 'Password'}
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={
                          authMode === 'login' && loginRole === 'guru'
                            ? `Password awal: ${DEFAULT_GURU_PASSWORD}`
                            : authMode === 'login' && loginRole === 'siswa'
                              ? `Password awal: ${DEFAULT_SISWA_PASSWORD}`
                              : 'Minimal 6 karakter'
                        }
                        className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    {authMode === 'login' && loginRole !== 'admin' && (
                      <p className="mt-1.5 text-[11px] text-slate-500">
                        Login perdana gunakan password standar:{' '}
                        <span className="font-mono font-semibold text-blue-700">
                          {loginRole === 'guru'
                            ? DEFAULT_GURU_PASSWORD
                            : DEFAULT_SISWA_PASSWORD}
                        </span>{' '}
                        (wajib ubah password pribadi setelah masuk).
                      </p>
                    )}
                  </div>

                  {needsAdminClaim && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Konfirmasi Password Admin
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={confirmAdminPass}
                          onChange={(e) => setConfirmAdminPass(e.target.value)}
                          placeholder="Ulangi password Admin"
                          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    </div>
                  )}

                  {shownError && (
                    <div className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{shownError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={authLoading || submitting}
                    className="btn-3d-primary w-full py-3 px-5 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-60"
                  >
                    {authLoading || submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <LogIn className="w-4 h-4" />
                    )}
                    <span>
                      {needsAdminClaim
                        ? 'Simpan Password & Masuk Admin'
                        : loginRole === 'admin'
                          ? 'Masuk sebagai Admin'
                          : authMode === 'activate'
                            ? `Aktifkan & Masuk (${loginRole === 'guru' ? 'Guru' : 'Siswa'})`
                            : `Masuk sebagai ${loginRole === 'guru' ? 'Guru' : 'Siswa'}`}
                    </span>
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </main>

      <footer className="py-4 px-6 text-center text-xs text-slate-500 border-t border-slate-200 bg-white">
        {institution.title3} · {institution.title4}
      </footer>
    </div>
  );
}
