import React, { useState } from 'react';
import {
  Users,
  GraduationCap,
  Layers,
  BookOpen,
  School,
  Building2,
  ShieldCheck,
  Database,
  Upload,
  CheckCircle2,
  X,
  UserCog,
  Trash2,
  AlertTriangle,
  KeyRound,
  Lock,
  Sparkles,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  UserCheck,
} from 'lucide-react';
import {
  DEFAULT_GURU_PASSWORD,
  DEFAULT_SISWA_PASSWORD,
  generateReadablePassword,
  supabaseApi,
} from '../lib/supabaseApi';
import {
  compressImageToDataUrl,
  exportToExcel,
  exportToPdf,
  pickRowField,
} from '../lib/exportUtils';
import {
  clampText,
  cleanNip,
  cleanNis,
  sanitizeId,
  type Classroom,
  type EducationLevel,
  type GenderCode,
  type InstitutionSetting,
  type Student,
  type Subject,
  type Teacher,
  type UserAccount,
  type UserRole,
} from '../types/lms';
import { MasterDataTable, type ImportMode } from './MasterDataTable';

export type AdminSection =
  | 'overview'
  | 'students'
  | 'teachers'
  | 'levels'
  | 'subjects'
  | 'classes'
  | 'institution'
  | 'users';

interface AdminMasterModuleProps {
  activeSection: AdminSection;
  onNavigateSection: (section: AdminSection) => void;
  currentUid: string;
  institution: InstitutionSetting;
  students: Student[];
  teachers: Teacher[];
  levels: EducationLevel[];
  subjects: Subject[];
  classes: Classroom[];
  usersList: UserAccount[];
  onDataChanged: () => Promise<void>;
  onSwitchPreviewRole: (role: UserRole, code?: string) => void;
}

export function AdminMasterModule({
  activeSection,
  onNavigateSection,
  currentUid,
  institution,
  students,
  teachers,
  levels,
  subjects,
  classes,
  usersList,
  onDataChanged,
  onSwitchPreviewRole,
}: AdminMasterModuleProps) {
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Institution Form State
  const [instForm, setInstForm] = useState<InstitutionSetting>(institution);
  const [savingInst, setSavingInst] = useState(false);

  // Keep instForm synced when switching to institution section
  React.useEffect(() => {
    setInstForm(institution);
  }, [institution, activeSection]);

  // Student "Tentukan Kelas" & bulk keluar cleanup state
  const [studentClassFilter, setStudentClassFilter] = useState<string>('ALL');
  const [selectedStudentNis, setSelectedStudentNis] = useState<Set<string>>(new Set());
  const [bulkTargetClass, setBulkTargetClass] = useState<string>('');
  const [confirmBulkDeleteStudents, setConfirmBulkDeleteStudents] = useState(false);

  // Modal Form States for 5 tabular masters
  const [studentModal, setStudentModal] = useState<{
    open: boolean;
    nis: string;
    name: string;
    gender: GenderCode;
    classCode: string;
    overwrite: boolean;
  }>({ open: false, nis: '', name: '', gender: 'L', classCode: '', overwrite: true });

  // Credential Provisioning States (Admin Password & Guru/Siswa Username-Password)
  const [adminNewPassword, setAdminNewPassword] = useState('');
  const [savingAdminPass, setSavingAdminPass] = useState(false);
  const [adminPassNotice, setAdminPassNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [provRole, setProvRole] = useState<'guru' | 'siswa'>('guru');
  const [provSelectedCodes, setProvSelectedCodes] = useState<Set<string>>(new Set());
  const [provClassFilter, setProvClassFilter] = useState<string>('ALL');
  const [provSearch, setProvSearch] = useState('');
  const [provPassword, setProvPassword] = useState(DEFAULT_GURU_PASSWORD);
  const [savingProv, setSavingProv] = useState(false);
  const [provNotice, setProvNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Bulk Generate Passwords for All Guru & Siswa
  type BulkGenTarget = 'ALL_BOTH' | 'ALL_GURU' | 'ALL_SISWA' | 'CLASS_SISWA';
  type BulkPassMode = 'STANDARD' | 'RANDOM';
  interface GeneratedCredentialRow {
    role: 'Guru' | 'Siswa';
    username: string;
    name: string;
    groupInfo: string;
    password: string;
    status: string;
  }
  const [bulkGenTarget, setBulkGenTarget] = useState<BulkGenTarget>('ALL_BOTH');
  const [bulkGenClassCode, setBulkGenClassCode] = useState<string>('');
  const [bulkPassMode, setBulkPassMode] = useState<BulkPassMode>('STANDARD');
  const [bulkGuruPassword, setBulkGuruPassword] = useState<string>(DEFAULT_GURU_PASSWORD);
  const [bulkSiswaPassword, setBulkSiswaPassword] = useState<string>(DEFAULT_SISWA_PASSWORD);
  const [bulkGenRunning, setBulkGenRunning] = useState(false);
  const [syncingTeachers, setSyncingTeachers] = useState(false);
  const [bulkGenProgress, setBulkGenProgress] = useState<{
    done: number;
    total: number;
    currentName: string;
  }>({ done: 0, total: 0, currentName: '' });
  const [bulkGenError, setBulkGenError] = useState<string | null>(null);
  const [generatedCredentials, setGeneratedCredentials] = useState<GeneratedCredentialRow[]>([]);

  const [teacherModal, setTeacherModal] = useState<{
    open: boolean;
    nip: string;
    name: string;
    title: string;
    accessPin: string;
    loginPassword: string;
    overwrite: boolean;
  }>({
    open: false,
    nip: '',
    name: '',
    title: '',
    accessPin: '',
    loginPassword: '',
    overwrite: true,
  });

  const [levelModal, setLevelModal] = useState<{
    open: boolean;
    code: string;
    name: string;
    overwrite: boolean;
  }>({ open: false, code: '', name: '', overwrite: true });

  const [subjectModal, setSubjectModal] = useState<{
    open: boolean;
    code: string;
    name: string;
    overwrite: boolean;
  }>({ open: false, code: '', name: '', overwrite: true });

  const [classModal, setClassModal] = useState<{
    open: boolean;
    code: string;
    name: string;
    levelCode: string;
    overwrite: boolean;
  }>({ open: false, code: '', name: '', levelCode: '', overwrite: true });

  const showToast = (msg: string) => {
    setStatusBanner(msg);
    setTimeout(() => setStatusBanner(null), 4500);
  };

  // Explicit Starter Data Generator (Admin Action via Supabase)
  const handleSeedStarterData = async () => {
    setSeeding(true);
    try {
      await supabaseApi.seedStarterData();
      await onDataChanged();
      showToast('Data contoh awal berhasil dimuat ke database Supabase.');
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Gagal memuat data contoh sekolah.'
      );
    } finally {
      setSeeding(false);
    }
  };

  // --- Save Handlers for 5 Master Tables ---
  const saveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const nis = sanitizeId(studentModal.nis);
    if (!nis) return;
    const exists = students.some((s) => s.nis === nis);
    if (exists && !studentModal.overwrite) {
      showToast(`NIS ${nis} sudah ada. Aktifkan Mode Timpa untuk memperbarui.`);
      return;
    }
    const cls = classes.find((c) => c.code === studentModal.classCode);
    try {
      await supabaseApi.saveStudent({
        nis,
        name: clampText(studentModal.name, 120),
        gender: studentModal.gender,
        classCode: cls?.code || 'UMUM',
        className: cls?.name || 'Belum Ditentukan / Keluar',
      });
      await onDataChanged();
      setStudentModal((s) => ({ ...s, open: false }));
      showToast(`Data siswa ${nis} berhasil disimpan.`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Gagal menyimpan data siswa.');
    }
  };

  const saveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    const nip = cleanNip(teacherModal.nip);
    if (!nip) return;
    const exists = teachers.some((t) => t.nip === nip);
    if (exists && !teacherModal.overwrite) {
      showToast(`NIP ${nip} sudah ada. Aktifkan Mode Timpa untuk memperbarui.`);
      return;
    }
    const cleanName = clampText(teacherModal.name, 120);
    const desiredPass = teacherModal.loginPassword.trim();
    if (desiredPass && desiredPass.length < 6) {
      showToast('Password login guru minimal 6 karakter.');
      return;
    }
    try {
      await supabaseApi.saveTeacher({
        nip,
        name: cleanName,
        title: clampText(teacherModal.title, 64),
        accessPin: clampText(teacherModal.accessPin, 32),
        ...(desiredPass ? { loginPassword: desiredPass } : {}),
      });
      await onDataChanged();
      const extraMsg = desiredPass ? ` Akun login (Username: ${nip}) siap digunakan.` : '';
      setTeacherModal((t) => ({ ...t, open: false }));
      showToast(`Data guru ${nip} berhasil disimpan.${extraMsg}`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Gagal menyimpan data guru.');
    }
  };

  const handleSaveAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adminNewPassword.length < 6) {
      setAdminPassNotice({ type: 'error', text: 'Password Admin minimal 6 karakter.' });
      return;
    }
    setSavingAdminPass(true);
    setAdminPassNotice(null);
    try {
      await supabaseApi.setAdminPassword(adminNewPassword);
      await onDataChanged();
      setAdminNewPassword('');
      setAdminPassNotice({
        type: 'success',
        text: 'Password Admin tersimpan di Supabase! Kini Anda dapat login langsung memakai Username "admin" dan password tersebut.',
      });
    } catch (err) {
      setAdminPassNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan password Admin.',
      });
    } finally {
      setSavingAdminPass(false);
    }
  };

  const handleProvisionAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedCodes = Array.from(provSelectedCodes);
    if (selectedCodes.length === 0) {
      setProvNotice({
        type: 'error',
        text:
          provRole === 'guru'
            ? 'Centang minimal satu Guru atau gunakan "Pilih Semua" terlebih dahulu.'
            : 'Centang minimal satu Siswa atau gunakan "Pilih Semua" terlebih dahulu.',
      });
      return;
    }
    if (provPassword.length < 6) {
      setProvNotice({ type: 'error', text: 'Password minimal 6 karakter.' });
      return;
    }
    setSavingProv(true);
    setProvNotice(null);

    const payloadItems = selectedCodes.map((code) => {
      const displayName =
        provRole === 'guru'
          ? teachers.find((t) => t.nip === code)?.name || code
          : students.find((s) => s.nis === code)?.name || code;
      return {
        role: provRole,
        code,
        displayName,
        password: provPassword,
      };
    });

    try {
      let insertedTotal = 0;
      let alreadyActiveTotal = 0;
      const chunkSize = 400;
      for (let i = 0; i < payloadItems.length; i += chunkSize) {
        const chunk = payloadItems.slice(i, i + chunkSize);
        const res = await supabaseApi.bulkProvisionUsers(chunk);
        insertedTotal += res.insertedCount;
        alreadyActiveTotal += res.results.filter((r) => r.status === 'Sudah Terdaftar').length;
      }

      await onDataChanged();
      setProvSelectedCodes(new Set());
      setProvPassword(
        provRole === 'guru' ? DEFAULT_GURU_PASSWORD : DEFAULT_SISWA_PASSWORD
      );

      const roleLabel = provRole === 'guru' ? 'Guru' : 'Siswa';
      if (insertedTotal > 0) {
        const skippedMsg =
          alreadyActiveTotal > 0 ? ` (${alreadyActiveTotal} sudah aktif sebelumnya)` : '';
        setProvNotice({
          type: 'success',
          text: `${insertedTotal} akun login ${roleLabel} berhasil diaktifkan sekaligus${skippedMsg}. Pengguna wajib mengubah password secara mandiri saat login pertama kali.`,
        });
        showToast(`${insertedTotal} akun login ${roleLabel} berhasil diaktifkan.`);
      } else {
        setProvNotice({
          type: 'success',
          text: `Seluruh ${alreadyActiveTotal} akun ${roleLabel} yang dipilih sudah aktif sebelumnya.`,
        });
      }
    } catch (err) {
      setProvNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengaktifkan akun.',
      });
    } finally {
      setSavingProv(false);
    }
  };

  const saveLevel = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = sanitizeId(levelModal.code);
    if (!code) return;
    const exists = levels.some((l) => l.code === code);
    if (exists && !levelModal.overwrite) {
      showToast(`Kode Jenjang ${code} sudah ada. Aktifkan Mode Timpa untuk memperbarui.`);
      return;
    }
    try {
      await supabaseApi.saveLevel({
        code,
        name: clampText(levelModal.name, 100),
      });
      await onDataChanged();
      setLevelModal((l) => ({ ...l, open: false }));
      showToast(`Master jenjang ${code} berhasil disimpan.`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Gagal menyimpan jenjang.');
    }
  };

  const saveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = sanitizeId(subjectModal.code);
    if (!code) return;
    const exists = subjects.some((s) => s.code === code);
    if (exists && !subjectModal.overwrite) {
      showToast(`Kode Mapel ${code} sudah ada. Aktifkan Mode Timpa untuk memperbarui.`);
      return;
    }
    try {
      await supabaseApi.saveSubject({
        code,
        name: clampText(subjectModal.name, 120),
      });
      await onDataChanged();
      setSubjectModal((s) => ({ ...s, open: false }));
      showToast(`Mata pelajaran ${code} berhasil disimpan.`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Gagal menyimpan mapel.');
    }
  };

  const saveClassroom = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = sanitizeId(classModal.code);
    if (!code) return;
    const exists = classes.some((c) => c.code === code);
    if (exists && !classModal.overwrite) {
      showToast(`Kode Kelas ${code} sudah ada. Aktifkan Mode Timpa untuk memperbarui.`);
      return;
    }
    const lvl = levels.find((l) => l.code === classModal.levelCode);
    try {
      await supabaseApi.saveClass({
        code,
        name: clampText(classModal.name, 100),
        levelCode: lvl?.code || sanitizeId(classModal.levelCode) || 'UMUM',
        levelName: lvl?.name || classModal.levelCode || 'Umum',
      });
      await onDataChanged();
      setClassModal((c) => ({ ...c, open: false }));
      showToast(`Master kelas ${code} berhasil disimpan.`);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Gagal menyimpan kelas.');
    }
  };

  const parseGenderCode = (raw: string): GenderCode => {
    const val = raw.trim().toUpperCase();
    if (
      val === 'P' ||
      val === 'F' ||
      val === 'W' ||
      val === 'PR' ||
      val.includes('PEREMPUAN') ||
      val.includes('WANITA') ||
      val.includes('PUTRI') ||
      val.includes('FEMALE')
    ) {
      return 'P';
    }
    return 'L';
  };

  const resolveClassroomFromInput = (
    rawInput: string
  ): { classCode: string; className: string } => {
    const raw = rawInput.trim();
    const lower = raw.toLowerCase();
    if (
      !raw ||
      lower.includes('belum ditentukan') ||
      lower === 'keluar' ||
      lower === 'unassigned' ||
      sanitizeId(raw).toUpperCase() === 'UMUM'
    ) {
      return { classCode: 'UMUM', className: 'Belum Ditentukan / Keluar' };
    }

    const parenMatch = raw.match(/\(([^)]+)\)\s*$/);
    const parenCode = parenMatch ? sanitizeId(parenMatch[1]).slice(0, 32) : '';
    const prefixName = parenMatch ? raw.replace(/\(([^)]+)\)\s*$/, '').trim() : raw;
    const normAlnum = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

    if (parenCode) {
      const byParenCode = classes.find(
        (c) => c.code.toUpperCase() === parenCode.toUpperCase()
      );
      if (byParenCode) {
        return { classCode: byParenCode.code, className: byParenCode.name };
      }
      if (parenCode.toUpperCase() === 'UMUM') {
        return { classCode: 'UMUM', className: 'Belum Ditentukan / Keluar' };
      }
    }

    const sanitizedFull = sanitizeId(raw).slice(0, 32);
    const byExactCode = classes.find(
      (c) =>
        c.code.toUpperCase() === sanitizedFull.toUpperCase() ||
        c.code.toLowerCase() === lower
    );
    if (byExactCode) {
      return { classCode: byExactCode.code, className: byExactCode.name };
    }

    const byName = classes.find(
      (c) =>
        c.name.trim().toLowerCase() === lower ||
        c.name.trim().toLowerCase() === prefixName.toLowerCase()
    );
    if (byName) {
      return { classCode: byName.code, className: byName.name };
    }

    const targetNorm = normAlnum(prefixName || raw);
    const byFuzzy = classes.find(
      (c) =>
        normAlnum(c.code) === normAlnum(raw) ||
        normAlnum(c.name) === targetNorm ||
        (parenCode && normAlnum(c.code) === normAlnum(parenCode))
    );
    if (byFuzzy) {
      return { classCode: byFuzzy.code, className: byFuzzy.name };
    }

    const fallbackCode = (parenCode || sanitizedFull || 'UMUM').slice(0, 32);
    const fallbackName = clampText(prefixName || fallbackCode, 100);
    return {
      classCode: fallbackCode,
      className: fallbackName || 'Belum Ditentukan / Keluar',
    };
  };

  const resolveLevelFromInput = (
    rawInput: string
  ): { levelCode: string; levelName: string } => {
    const raw = rawInput.trim();
    const lower = raw.toLowerCase();
    if (!raw || sanitizeId(raw).toUpperCase() === 'UMUM') {
      return { levelCode: 'UMUM', levelName: 'Umum' };
    }

    const parenMatch = raw.match(/\(([^)]+)\)\s*$/);
    const parenCode = parenMatch ? sanitizeId(parenMatch[1]).slice(0, 32) : '';
    const prefixName = parenMatch ? raw.replace(/\(([^)]+)\)\s*$/, '').trim() : raw;

    if (parenCode) {
      const byParenCode = levels.find(
        (l) => l.code.toUpperCase() === parenCode.toUpperCase()
      );
      if (byParenCode) {
        return { levelCode: byParenCode.code, levelName: byParenCode.name };
      }
    }

    const sanitizedFull = sanitizeId(raw).slice(0, 32);
    const byExactCode = levels.find(
      (l) =>
        l.code.toUpperCase() === sanitizedFull.toUpperCase() ||
        l.code.toLowerCase() === lower
    );
    if (byExactCode) {
      return { levelCode: byExactCode.code, levelName: byExactCode.name };
    }

    const byName = levels.find(
      (l) =>
        l.name.trim().toLowerCase() === lower ||
        l.name.trim().toLowerCase() === prefixName.toLowerCase()
    );
    if (byName) {
      return { levelCode: byName.code, levelName: byName.name };
    }

    const fallbackCode = (parenCode || sanitizedFull || 'UMUM').slice(0, 32);
    return {
      levelCode: fallbackCode,
      levelName: clampText(prefixName || fallbackCode, 100) || 'Umum',
    };
  };

  // --- Generic Batch Importer supporting Mode Timpa via Supabase ---
  const runBatchImport = async <T extends Record<string, unknown>>(
    collectionName: 'levels' | 'subjects' | 'classes' | 'teachers' | 'students',
    _existingIds: Set<string>,
    incomingEntries: Array<{ id: string; payload: T }>,
    mode: ImportMode
  ) => {
    // Deduplicate incoming rows by primary ID (latest row wins)
    const dedupMap = new Map<string, { id: string; payload: T }>();
    for (const entry of incomingEntries) {
      dedupMap.set(entry.id, entry);
    }
    const uniqueEntries = Array.from(dedupMap.values());

    if (uniqueEntries.length === 0) {
      throw new Error(
        'Tidak ada baris valid yang terbaca. Pastikan kolom header sesuai (misalnya NIS, Nama Siswa, Jenis Kelamin, Tentukan Kelas) dan data wajib terisi.'
      );
    }

    let inserted = 0;
    let updated = 0;
    let skipped = 0;

    const chunkSize = 400;
    for (let i = 0; i < uniqueEntries.length; i += chunkSize) {
      const chunk = uniqueEntries.slice(i, i + chunkSize);
      const chunkMode =
        i > 0 && mode === 'replace_all' ? 'overwrite_matching' : mode;
      const res = await supabaseApi.importMaster({
        collection: collectionName,
        mode: chunkMode,
        items: chunk.map((entry) => ({ id: entry.id, ...entry.payload })),
      });
      inserted += res.inserted;
      updated += res.updated;
      skipped += res.skipped;
    }

    await onDataChanged();
    return { inserted, updated, skipped };
  };

  const saveInstitution = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingInst(true);
    try {
      await supabaseApi.saveInstitution({
        title1: clampText(instForm.title1, 160),
        title2: clampText(instForm.title2, 160),
        title3: clampText(instForm.title3, 240),
        title4: clampText(instForm.title4 || '', 240),
        schoolLogoData: instForm.schoolLogoData,
        dinasLogoData: instForm.dinasLogoData,
      });
      await onDataChanged();
      showToast('Identitas instansi dan logo berhasil diperbarui.');
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : 'Gagal menyimpan pengaturan instansi.'
      );
    } finally {
      setSavingInst(false);
    }
  };

  const handleLogoUpload = async (
    file: File | undefined,
    field: 'schoolLogoData' | 'dinasLogoData'
  ) => {
    if (!file) return;
    const dataUrl = await compressImageToDataUrl(file, 260, 0.85);
    setInstForm((prev) => ({ ...prev, [field]: dataUrl }));
  };

  return (
    <div className="space-y-6">
      {statusBanner && (
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusBanner}</span>
        </div>
      )}

      {activeSection === 'overview' && (
        <div className="space-y-6">
          {/* 3D KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { label: 'Total Siswa', val: students.length, icon: Users, sec: 'students' as AdminSection },
              { label: 'Total Guru', val: teachers.length, icon: GraduationCap, sec: 'teachers' as AdminSection },
              { label: 'Jenjang', val: levels.length, icon: Layers, sec: 'levels' as AdminSection },
              { label: 'Mata Pelajaran', val: subjects.length, icon: BookOpen, sec: 'subjects' as AdminSection },
              { label: 'Kelas Aktif', val: classes.length, icon: School, sec: 'classes' as AdminSection },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onNavigateSection(item.sec)}
                  className="surface-3d surface-3d-interactive rounded-2xl p-5 text-left"
                >
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-xs font-semibold text-slate-500">
                      {item.label}
                    </span>
                    <Icon className="w-4 h-4 text-blue-700" />
                  </div>
                  <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                    {item.val}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Quick Role Preview & Starter Seed Card */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="surface-3d rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700">
                  <Database className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Inisialisasi Data Awal Sekolah
                  </h3>
                  <p className="text-xs text-slate-500">
                    Muat contoh master jenjang, mapel, kelas, guru, dan siswa ke database cloud.
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Gunakan tombol ini apabila database masih kosong untuk langsung menguji fitur ekspor Excel/PDF, alur login Guru memilih kelas ampu, dan beranda Siswa.
              </p>
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleSeedStarterData()}
                className="btn-3d-primary px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Database className="w-4 h-4" />
                <span>{seeding ? 'Memuat Data...' : 'Muat Data Contoh Sekolah'}</span>
              </button>
            </div>

            <div className="surface-3d rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Simulasi Ruang Kerja Guru & Siswa
                  </h3>
                  <p className="text-xs text-slate-500">
                    Uji tampilan & alur hak akses Guru atau Siswa secara langsung dari akun Admin.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={teachers.length === 0}
                  onClick={() => onSwitchPreviewRole('guru', teachers[0]?.nip)}
                  className="btn-3d-secondary px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
                >
                  <GraduationCap className="w-4 h-4 text-blue-700" />
                  <span>Masuk Mode Guru</span>
                </button>
                <button
                  type="button"
                  disabled={students.length === 0}
                  onClick={() => onSwitchPreviewRole('siswa', students[0]?.nis)}
                  className="btn-3d-secondary px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
                >
                  <Users className="w-4 h-4 text-emerald-600" />
                  <span>Masuk Mode Siswa</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 1. Master Data Siswa */}
      {activeSection === 'students' && (() => {
        const activeClassCodes = new Set(classes.map((c) => c.code));
        const filteredStudentsByClass = students.filter((st) => {
          if (studentClassFilter === 'ALL') return true;
          if (studentClassFilter === 'UNASSIGNED') {
            return !st.classCode || st.classCode === 'UMUM' || !activeClassCodes.has(st.classCode);
          }
          return st.classCode === studentClassFilter;
        });

        const unassignedCount = students.filter(
          (st) => !st.classCode || st.classCode === 'UMUM' || !activeClassCodes.has(st.classCode)
        ).length;

        const handleInlineAssignClass = async (student: Student, nextClassCode: string) => {
          const cls = classes.find((c) => c.code === nextClassCode);
          try {
            await supabaseApi.saveStudent({
              ...student,
              classCode: cls?.code || 'UMUM',
              className: cls?.name || 'Belum Ditentukan / Keluar',
            });
            await onDataChanged();
            showToast(
              cls
                ? `Kelas ${student.name} ditetapkan ke ${cls.name}.`
                : `${student.name} ditandai belum memiliki kelas / keluar.`
            );
          } catch (error) {
            showToast(error instanceof Error ? error.message : 'Gagal memperbarui kelas siswa.');
          }
        };

        const handleBulkAssignClass = async () => {
          if (selectedStudentNis.size === 0 || !bulkTargetClass) return;
          const cls = classes.find((c) => c.code === bulkTargetClass);
          try {
            const nisList = Array.from(selectedStudentNis);
            await supabaseApi.bulkAssignStudentClass({
              nisList,
              classCode: cls?.code || 'UMUM',
              className: cls?.name || 'Belum Ditentukan / Keluar',
            });
            await onDataChanged();
            showToast(
              `${selectedStudentNis.size} siswa berhasil ditetapkan ke ${
                cls ? cls.name : 'Belum Ditentukan / Keluar'
              }.`
            );
            setSelectedStudentNis(new Set());
          } catch (error) {
            showToast(error instanceof Error ? error.message : 'Gagal menetapkan kelas massal.');
          }
        };

        const handleBulkDeleteStudents = async () => {
          if (selectedStudentNis.size === 0) return;
          try {
            const nisList = Array.from(selectedStudentNis);
            await supabaseApi.bulkDeleteStudents(nisList);
            await onDataChanged();
            showToast(`${selectedStudentNis.size} data siswa keluar berhasil dihapus.`);
            setSelectedStudentNis(new Set());
            setConfirmBulkDeleteStudents(false);
          } catch (error) {
            showToast(error instanceof Error ? error.message : 'Gagal menghapus siswa keluar.');
          }
        };

        return (
          <div className="space-y-4">
            {/* Tentukan Kelas & Verifikasi Siswa Keluar Bar */}
            <div className="surface-3d rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Tentukan Kelas & Verifikasi Siswa Aktif
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pilih kelas untuk memeriksa daftar siswa secara spesifik, memindahkan kelas, atau menghapus siswa yang sudah keluar.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Filter Tentukan Kelas"
                  value={studentClassFilter}
                  onChange={(e) => {
                    setStudentClassFilter(e.target.value);
                    setSelectedStudentNis(new Set());
                  }}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="ALL">Semua Kelas ({students.length} Siswa)</option>
                  {classes.map((c) => {
                    const cnt = students.filter((s) => s.classCode === c.code).length;
                    return (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.code}) — {cnt} Siswa
                      </option>
                    );
                  })}
                  <option value="UNASSIGNED">
                    Belum Ada Kelas / Keluar ({unassignedCount})
                  </option>
                </select>
              </div>
            </div>

            {/* Bulk Selection Toolbar */}
            {selectedStudentNis.size > 0 && (
              <div className="surface-3d rounded-2xl p-4 bg-blue-50/60 border-blue-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="text-xs font-semibold text-slate-900 tabular-nums">
                  <strong>{selectedStudentNis.size}</strong> siswa dipilih
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Pilih kelas tujuan"
                    value={bulkTargetClass}
                    onChange={(e) => setBulkTargetClass(e.target.value)}
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800"
                  >
                    <option value="">-- Tentukan Kelas Tujuan --</option>
                    {classes.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                    <option value="UMUM">Belum Ditentukan / Keluar</option>
                  </select>
                  <button
                    type="button"
                    disabled={!bulkTargetClass}
                    onClick={() => void handleBulkAssignClass()}
                    className="btn-3d-primary px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                  >
                    Tetapkan Kelas
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDeleteStudents(true)}
                    className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus Siswa Keluar ({selectedStudentNis.size})</span>
                  </button>
                </div>
              </div>
            )}

            <MasterDataTable<Student>
              title="Master Data Siswa"
              subtitle="Kelola NIS, Nama Lengkap, Jenis Kelamin, Penentuan Kelas, dan penghapusan siswa keluar."
              rows={filteredStudentsByClass}
              getRowId={(r) => r.nis}
              institution={institution}
              exportFileName={
                studentClassFilter === 'ALL'
                  ? 'master-data-siswa'
                  : `master-data-siswa-${studentClassFilter}`
              }
              templateHeaders={['NIS', 'Nama Siswa', 'Jenis Kelamin', 'Tentukan Kelas']}
              selectedIds={selectedStudentNis}
              onToggleSelect={(nis) => {
                setSelectedStudentNis((prev) => {
                  const next = new Set(prev);
                  if (next.has(nis)) next.delete(nis);
                  else next.add(nis);
                  return next;
                });
              }}
              onToggleSelectAll={(pageNisList) => {
                setSelectedStudentNis((prev) => {
                  const allSelected = pageNisList.every((id) => prev.has(id));
                  const next = new Set(prev);
                  if (allSelected) {
                    pageNisList.forEach((id) => next.delete(id));
                  } else {
                    pageNisList.forEach((id) => next.add(id));
                  }
                  return next;
                });
              }}
              columns={[
                {
                  key: 'nis',
                  header: 'NIS',
                  mono: true,
                  render: (r) => r.nis,
                  exportValue: (r) => r.nis,
                  searchValue: (r) => r.nis,
                },
                {
                  key: 'name',
                  header: 'Nama Siswa',
                  render: (r) => <span className="font-semibold text-slate-900">{r.name}</span>,
                  exportValue: (r) => r.name,
                  searchValue: (r) => r.name,
                },
                {
                  key: 'gender',
                  header: 'Jenis Kelamin',
                  render: (r) => (r.gender === 'L' ? 'Laki-laki' : 'Perempuan'),
                  exportValue: (r) => (r.gender === 'L' ? 'Laki-laki' : 'Perempuan'),
                  searchValue: (r) => (r.gender === 'L' ? 'Laki-laki L' : 'Perempuan P'),
                },
                {
                  key: 'className',
                  header: 'Tentukan Kelas',
                  sortValue: (r) => `${r.className} ${r.classCode}`,
                  render: (r) => (
                    <select
                      aria-label={`Tentukan kelas untuk ${r.name}`}
                      value={activeClassCodes.has(r.classCode) ? r.classCode : 'UMUM'}
                      onChange={(e) => void handleInlineAssignClass(r, e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    >
                      <option value="UMUM">-- Belum Ditentukan / Keluar --</option>
                      {classes.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  ),
                  exportValue: (r) => `${r.className} (${r.classCode})`,
                  searchValue: (r) => `${r.classCode} ${r.className}`,
                },
              ]}
              onAddClick={() =>
                setStudentModal({
                  open: true,
                  nis: '',
                  name: '',
                  gender: 'L',
                  classCode:
                    studentClassFilter !== 'ALL' && studentClassFilter !== 'UNASSIGNED'
                      ? studentClassFilter
                      : classes[0]?.code ?? '',
                  overwrite: true,
                })
              }
              onEditClick={(row) =>
                setStudentModal({
                  open: true,
                  nis: row.nis,
                  name: row.name,
                  gender: row.gender,
                  classCode: row.classCode,
                  overwrite: true,
                })
              }
              onDeleteClick={async (row) => {
                await supabaseApi.deleteStudent(row.nis);
                await onDataChanged();
                setSelectedStudentNis((prev) => {
                  const next = new Set(prev);
                  next.delete(row.nis);
                  return next;
                });
                showToast(`Siswa ${row.name} berhasil dihapus.`);
              }}
              onImportRows={async (parsedRows, mode) => {
                const entries = parsedRows
                  .map((r) => {
                    const nis = sanitizeId(
                      pickRowField(r, ['nis', 'no induk', 'nomor induk', 'kode'])
                    );
                    const name = clampText(
                      pickRowField(r, ['nama siswa', 'nama lengkap', 'nama', 'name']),
                      120
                    );
                    if (!nis || !name) return null;

                    const rawGender = pickRowField(r, [
                      'jenis kelamin',
                      'jenis_kelamin',
                      'jenis_kelamin (l/p)',
                      'jenis kelamin (l/p)',
                      'jk',
                      'gender',
                      'kelamin',
                    ]);
                    const gender = parseGenderCode(rawGender);

                    const rawClass = pickRowField(r, [
                      'tentukan kelas',
                      'tentukan_kelas',
                      'kelas',
                      'kode kelas',
                      'kode_kelas',
                      'nama kelas',
                      'nama_kelas',
                      'rombel',
                      'classcode',
                      'class',
                    ]);
                    const resolvedClass = resolveClassroomFromInput(rawClass);

                    return {
                      id: nis,
                      payload: {
                        nis,
                        name,
                        gender,
                        classCode: resolvedClass.classCode,
                        className: resolvedClass.className,
                      },
                    };
                  })
                  .filter((x): x is NonNullable<typeof x> => x !== null);
                const res = await runBatchImport(
                  'students',
                  new Set(students.map((s) => s.nis)),
                  entries,
                  mode
                );
                setStudentClassFilter('ALL');
                setSelectedStudentNis(new Set());
                return res;
              }}
            />

            {/* Bulk Delete Confirmation Modal */}
            {confirmBulkDeleteStudents && (
              <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
                <div className="surface-3d rounded-2xl max-w-md w-full p-6 space-y-4">
                  <div className="flex items-center gap-3 text-red-600">
                    <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        Hapus Siswa Keluar ({selectedStudentNis.size} Siswa)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Data siswa yang dihapus akan dikeluarkan dari database cloud.
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-slate-600">
                    Pastikan daftar siswa yang dipilih benar-benar sudah keluar. Lanjutkan menghapus {selectedStudentNis.size} data siswa ini?
                  </p>
                  <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDeleteStudents(false)}
                      className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBulkDeleteStudents()}
                      className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors"
                    >
                      Ya, Hapus Terpilih
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* 2. Master Nama Guru */}
      {activeSection === 'teachers' && (
        <MasterDataTable<Teacher>
          title="Master Nama Guru"
          subtitle="Kelola NIP, Nama Guru, Gelar Akademik, dan PIN Verifikasi Guru."
          rows={teachers}
          getRowId={(r) => r.nip}
          institution={institution}
          exportFileName="master-nama-guru"
          templateHeaders={['nip', 'nama', 'gelar', 'pin']}
          columns={[
            {
              key: 'nip',
              header: 'NIP',
              mono: true,
              render: (r) => r.nip,
              exportValue: (r) => r.nip,
              searchValue: (r) => r.nip,
            },
            {
              key: 'name',
              header: 'Nama Guru',
              render: (r) => <span className="font-semibold text-slate-900">{r.name}</span>,
              exportValue: (r) => r.name,
              searchValue: (r) => r.name,
            },
            {
              key: 'title',
              header: 'Gelar',
              render: (r) => r.title || '-',
              exportValue: (r) => r.title || '-',
              searchValue: (r) => r.title,
            },
            {
              key: 'pin',
              header: 'Status PIN',
              render: (r) => (r.accessPin ? 'Terpasang' : 'Tanpa PIN'),
              exportValue: (r) => (r.accessPin ? 'Terpasang' : 'Tanpa PIN'),
              searchValue: (r) => (r.accessPin ? 'terpasang' : 'tanpa pin'),
            },
          ]}
          onAddClick={() =>
            setTeacherModal({
              open: true,
              nip: '',
              name: '',
              title: '',
              accessPin: '1234',
              loginPassword: '',
              overwrite: true,
            })
          }
          onEditClick={(row) =>
            setTeacherModal({
              open: true,
              nip: row.nip,
              name: row.name,
              title: row.title,
              accessPin: row.accessPin ?? '',
              loginPassword: '',
              overwrite: true,
            })
          }
          onDeleteClick={async (row) => {
            await supabaseApi.deleteTeacher(row.nip);
            await onDataChanged();
            showToast(`Guru ${row.name} dihapus.`);
          }}
          onImportRows={async (parsedRows, mode) => {
            const teacherMap = new Map(teachers.map((t) => [cleanNip(t.nip), t]));
            const entries = parsedRows
              .map((r) => {
                const nip = cleanNip(pickRowField(r, ['nip', 'kode']));
                const name = clampText(
                  pickRowField(r, ['nama guru', 'nama lengkap', 'nama', 'name']),
                  120
                );
                if (!nip || !name) return null;
                const rawPin = pickRowField(r, ['pin', 'kode pin', 'accesspin']);
                const statusPin = pickRowField(r, ['status pin']).toLowerCase();
                const existingTeacher = teacherMap.get(nip);
                const resolvedPin = rawPin
                  ? clampText(rawPin, 32)
                  : existingTeacher?.accessPin ??
                    (statusPin.includes('terpasang') ? '1234' : '');
                return {
                  id: nip,
                  payload: {
                    nip,
                    name,
                    title: clampText(pickRowField(r, ['gelar', 'title']), 64),
                    accessPin: resolvedPin,
                  },
                };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null);
            return runBatchImport(
              'teachers',
              new Set(teachers.map((t) => t.nip)),
              entries,
              mode
            );
          }}
        />
      )}

      {/* 3. Master Jenjang */}
      {activeSection === 'levels' && (
        <MasterDataTable<EducationLevel>
          title="Master Jenjang Pendidikan"
          subtitle="Kelola Kode Jenjang dan Nama Jenjang."
          rows={levels}
          getRowId={(r) => r.code}
          institution={institution}
          exportFileName="master-jenjang"
          templateHeaders={['kode_jenjang', 'nama_jenjang']}
          columns={[
            {
              key: 'code',
              header: 'Kode Jenjang',
              mono: true,
              render: (r) => r.code,
              exportValue: (r) => r.code,
              searchValue: (r) => r.code,
            },
            {
              key: 'name',
              header: 'Nama Jenjang',
              render: (r) => <span className="font-semibold text-slate-900">{r.name}</span>,
              exportValue: (r) => r.name,
              searchValue: (r) => r.name,
            },
          ]}
          onAddClick={() =>
            setLevelModal({ open: true, code: '', name: '', overwrite: true })
          }
          onEditClick={(row) =>
            setLevelModal({ open: true, code: row.code, name: row.name, overwrite: true })
          }
          onDeleteClick={async (row) => {
            await supabaseApi.deleteLevel(row.code);
            await onDataChanged();
            showToast(`Jenjang ${row.name} dihapus.`);
          }}
          onImportRows={async (parsedRows, mode) => {
            const entries = parsedRows
              .map((r) => {
                const code = sanitizeId(
                  pickRowField(r, ['kode jenjang', 'kode_jenjang', 'kode', 'code'])
                ).slice(0, 32);
                const name = clampText(
                  pickRowField(r, ['nama jenjang', 'nama_jenjang', 'nama', 'name']),
                  100
                );
                if (!code || !name) return null;
                return { id: code, payload: { code, name } };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null);
            return runBatchImport(
              'levels',
              new Set(levels.map((l) => l.code)),
              entries,
              mode
            );
          }}
        />
      )}

      {/* 4. Master Mata Pelajaran */}
      {activeSection === 'subjects' && (
        <MasterDataTable<Subject>
          title="Master Mata Pelajaran"
          subtitle="Kelola Kode Mata Pelajaran dan Nama Mata Pelajaran."
          rows={subjects}
          getRowId={(r) => r.code}
          institution={institution}
          exportFileName="master-mata-pelajaran"
          templateHeaders={['kode_mapel', 'nama_mapel']}
          columns={[
            {
              key: 'code',
              header: 'Kode Mapel',
              mono: true,
              render: (r) => r.code,
              exportValue: (r) => r.code,
              searchValue: (r) => r.code,
            },
            {
              key: 'name',
              header: 'Nama Mata Pelajaran',
              render: (r) => <span className="font-semibold text-slate-900">{r.name}</span>,
              exportValue: (r) => r.name,
              searchValue: (r) => r.name,
            },
          ]}
          onAddClick={() =>
            setSubjectModal({ open: true, code: '', name: '', overwrite: true })
          }
          onEditClick={(row) =>
            setSubjectModal({ open: true, code: row.code, name: row.name, overwrite: true })
          }
          onDeleteClick={async (row) => {
            await supabaseApi.deleteSubject(row.code);
            await onDataChanged();
            showToast(`Mapel ${row.name} dihapus.`);
          }}
          onImportRows={async (parsedRows, mode) => {
            const entries = parsedRows
              .map((r) => {
                const code = sanitizeId(
                  pickRowField(r, ['kode mapel', 'kode_mapel', 'kode', 'code'])
                ).slice(0, 32);
                const name = clampText(
                  pickRowField(r, [
                    'nama mata pelajaran',
                    'nama mapel',
                    'nama_mapel',
                    'nama',
                    'name',
                  ]),
                  120
                );
                if (!code || !name) return null;
                return { id: code, payload: { code, name } };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null);
            return runBatchImport(
              'subjects',
              new Set(subjects.map((s) => s.code)),
              entries,
              mode
            );
          }}
        />
      )}

      {/* 5. Master Kelas */}
      {activeSection === 'classes' && (
        <MasterDataTable<Classroom>
          title="Master Kelas"
          subtitle="Kelola Kode Kelas, Nama Kelas, dan Jenjang Pendidikan."
          rows={classes}
          getRowId={(r) => r.code}
          institution={institution}
          exportFileName="master-kelas"
          templateHeaders={['kode_kelas', 'nama_kelas', 'kode_jenjang']}
          columns={[
            {
              key: 'code',
              header: 'Kode Kelas',
              mono: true,
              render: (r) => r.code,
              exportValue: (r) => r.code,
              searchValue: (r) => r.code,
            },
            {
              key: 'name',
              header: 'Nama Kelas',
              render: (r) => <span className="font-semibold text-slate-900">{r.name}</span>,
              exportValue: (r) => r.name,
              searchValue: (r) => r.name,
            },
            {
              key: 'level',
              header: 'Jenjang',
              render: (r) => `${r.levelName} (${r.levelCode})`,
              exportValue: (r) => `${r.levelName} (${r.levelCode})`,
              searchValue: (r) => `${r.levelCode} ${r.levelName}`,
            },
          ]}
          onAddClick={() =>
            setClassModal({
              open: true,
              code: '',
              name: '',
              levelCode: levels[0]?.code ?? '',
              overwrite: true,
            })
          }
          onEditClick={(row) =>
            setClassModal({
              open: true,
              code: row.code,
              name: row.name,
              levelCode: row.levelCode,
              overwrite: true,
            })
          }
          onDeleteClick={async (row) => {
            await supabaseApi.deleteClass(row.code);
            await onDataChanged();
            showToast(`Kelas ${row.name} dihapus.`);
          }}
          onImportRows={async (parsedRows, mode) => {
            const entries = parsedRows
              .map((r) => {
                const code = sanitizeId(
                  pickRowField(r, ['kode kelas', 'kode_kelas', 'kode', 'code'])
                ).slice(0, 32);
                const name = clampText(
                  pickRowField(r, ['nama kelas', 'nama_kelas', 'nama', 'name']),
                  100
                );
                const rawLevel = pickRowField(r, [
                  'jenjang',
                  'kode jenjang',
                  'kode_jenjang',
                  'levelcode',
                  'tingkat',
                ]);
                if (!code || !name) return null;
                const resolvedLevel = resolveLevelFromInput(rawLevel);
                return {
                  id: code,
                  payload: {
                    code,
                    name,
                    levelCode: resolvedLevel.levelCode,
                    levelName: resolvedLevel.levelName,
                  },
                };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null);
            return runBatchImport(
              'classes',
              new Set(classes.map((c) => c.code)),
              entries,
              mode
            );
          }}
        />
      )}

      {/* 6. Master Instansi & Logo */}
      {activeSection === 'institution' && (
        <div className="surface-3d rounded-2xl p-6 space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-200">
            <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Master Identitas Instansi & Logo
              </h2>
              <p className="text-xs text-slate-500">
                Logo Dinas, Logo Sekolah, serta Judul 1 (Nama Provinsi), Judul 2 (Nama Dinas Provinsi), Judul 3 (Nama Sekolah), dan Judul 4 (Alamat) otomatis tampil pada header LMS dan kop surat ekspor PDF.
              </p>
            </div>
          </div>

          {/* Live Kop Surat Preview */}
          <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200">
            <p className="text-xs font-semibold text-slate-500 mb-3">
              Pratinjau Kop Surat & Header Aplikasi
            </p>
            <div className="bg-white rounded-xl border border-slate-200 p-4 flex items-center justify-between gap-4">
              <img
                src={instForm.dinasLogoData}
                alt="Pratinjau Logo Dinas"
                referrerPolicy="no-referrer"
                className="w-16 h-16 object-contain rounded-lg border border-slate-200 p-1 shrink-0"
              />
              <div className="text-center min-w-0 flex-1 space-y-0.5">
                <p className="text-xs font-semibold text-slate-600 truncate">
                  {instForm.title1 || 'Nama Provinsi'}
                </p>
                <p className="text-xs font-bold text-slate-800 truncate">
                  {instForm.title2 || 'Nama Dinas Provinsi'}
                </p>
                <p className="text-base font-bold text-slate-900 truncate">
                  {instForm.title3 || 'Nama Sekolah'}
                </p>
                <p className="text-xs text-slate-500 truncate">
                  {instForm.title4 || 'Alamat Instansi / Sekolah'}
                </p>
              </div>
              <img
                src={instForm.schoolLogoData}
                alt="Pratinjau Logo Sekolah"
                referrerPolicy="no-referrer"
                className="w-16 h-16 object-contain rounded-lg border border-slate-200 p-1 shrink-0"
              />
            </div>
          </div>

          <form onSubmit={saveInstitution} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                <label className="block text-xs font-semibold text-slate-800">
                  Unggah Logo Dinas
                </label>
                <div className="flex items-center gap-4">
                  <img
                    src={instForm.dinasLogoData}
                    alt="Logo Dinas"
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-xl object-contain border border-slate-200 p-1 bg-slate-50"
                  />
                  <label className="btn-3d-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap">
                    <Upload className="w-4 h-4 text-blue-700" />
                    <span>Pilih Gambar</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleLogoUpload(e.target.files?.[0], 'dinasLogoData')}
                    />
                  </label>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                <label className="block text-xs font-semibold text-slate-800">
                  Unggah Logo Sekolah
                </label>
                <div className="flex items-center gap-4">
                  <img
                    src={instForm.schoolLogoData}
                    alt="Logo Sekolah"
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-xl object-contain border border-slate-200 p-1 bg-slate-50"
                  />
                  <label className="btn-3d-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap">
                    <Upload className="w-4 h-4 text-blue-700" />
                    <span>Pilih Gambar</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleLogoUpload(e.target.files?.[0], 'schoolLogoData')}
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Judul 1 — Nama Provinsi
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={instForm.title1}
                  onChange={(e) => setInstForm({ ...instForm, title1: e.target.value })}
                  placeholder="Contoh: PEMERINTAH PROVINSI JAWA TENGAH"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Judul 2 — Nama Dinas Provinsi
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={instForm.title2}
                  onChange={(e) => setInstForm({ ...instForm, title2: e.target.value })}
                  placeholder="Contoh: DINAS PENDIDIKAN DAN KEBUDAYAAN"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Judul 3 — Nama Sekolah
                </label>
                <input
                  type="text"
                  required
                  maxLength={240}
                  value={instForm.title3}
                  onChange={(e) => setInstForm({ ...instForm, title3: e.target.value })}
                  placeholder="Contoh: SMA NEGERI 1 NUSANTARA"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Judul 4 — Alamat Instansi / Sekolah
                </label>
                <input
                  type="text"
                  required
                  maxLength={240}
                  value={instForm.title4 ?? ''}
                  onChange={(e) => setInstForm({ ...instForm, title4: e.target.value })}
                  placeholder="Contoh: Jl. Pendidikan Raya No. 1 · Telp. (024) 123456 · Kode Pos 50132"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingInst}
                className="btn-3d-primary px-6 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap"
              >
                {savingInst ? 'Menyimpan...' : 'Simpan & Timpa Pengaturan Instansi'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* User Access Management */}
      {activeSection === 'users' && (() => {
        const activeGuruNips = new Set(
          usersList
            .filter((u) => u.role === 'guru')
            .map((u) => cleanNip(u.linkedNip || (u.username || u.uid).replace(/^guru_/i, '')))
            .filter(Boolean)
        );
        const activeSiswaNis = new Set(
          usersList
            .filter((u) => u.role === 'siswa')
            .map((u) => cleanNis(u.linkedNis || (u.username || u.uid).replace(/^siswa_/i, '')))
            .filter(Boolean)
        );

        const pendingTeachers = teachers.filter((t) => !activeGuruNips.has(cleanNip(t.nip)));
        const pendingStudentsAll = students.filter((s) => !activeSiswaNis.has(cleanNis(s.nis)));
        const pendingStudentsInClass = bulkGenClassCode
          ? pendingStudentsAll.filter((s) => s.classCode === bulkGenClassCode)
          : [];

        const buildTargetQueue = () => {
          const queue: Array<{
            role: 'guru' | 'siswa';
            code: string;
            name: string;
            groupInfo: string;
          }> = [];
          if (bulkGenTarget === 'ALL_GURU' || bulkGenTarget === 'ALL_BOTH') {
            pendingTeachers.forEach((t) =>
              queue.push({
                role: 'guru',
                code: cleanNip(t.nip),
                name: t.name,
                groupInfo: t.title || 'Guru',
              })
            );
          }
          if (bulkGenTarget === 'ALL_SISWA' || bulkGenTarget === 'ALL_BOTH') {
            pendingStudentsAll.forEach((s) =>
              queue.push({
                role: 'siswa',
                code: cleanNis(s.nis),
                name: s.name,
                groupInfo: s.className || s.classCode || 'Siswa',
              })
            );
          }
          if (bulkGenTarget === 'CLASS_SISWA') {
            pendingStudentsInClass.forEach((s) =>
              queue.push({
                role: 'siswa',
                code: s.nis,
                name: s.name,
                groupInfo: s.className || s.classCode || 'Siswa',
              })
            );
          }
          return queue;
        };

        const targetQueue = buildTargetQueue();

        const handleBulkGeneratePasswords = async () => {
          if (targetQueue.length === 0) return;
          if (bulkPassMode === 'STANDARD') {
            const needsGuru = targetQueue.some((t) => t.role === 'guru');
            const needsSiswa = targetQueue.some((t) => t.role === 'siswa');
            if (needsGuru && bulkGuruPassword.length < 6) {
              setBulkGenError('Password standar Guru minimal 6 karakter.');
              return;
            }
            if (needsSiswa && bulkSiswaPassword.length < 6) {
              setBulkGenError('Password standar Siswa minimal 6 karakter.');
              return;
            }
          }

          setBulkGenRunning(true);
          setBulkGenError(null);
          setBulkGenProgress({ done: 0, total: targetQueue.length, currentName: 'Menyiapkan akun...' });

          const groupByUsername = new Map(
            targetQueue.map((item) => [`${item.role}_${item.code.toLowerCase()}`, item.groupInfo])
          );
          const allPayload = targetQueue.map((item) => ({
            role: item.role,
            code: item.code,
            displayName: item.name,
            password:
              bulkPassMode === 'STANDARD'
                ? item.role === 'guru'
                  ? bulkGuruPassword
                  : bulkSiswaPassword
                : generateReadablePassword(8),
          }));

          const collectedResults: GeneratedCredentialRow[] = [];
          try {
            const chunkSize = 400;
            for (let i = 0; i < allPayload.length; i += chunkSize) {
              const chunk = allPayload.slice(i, i + chunkSize);
              setBulkGenProgress({
                done: i,
                total: allPayload.length,
                currentName: `Menyimpan ${chunk.length} akun ke Supabase PostgreSQL...`,
              });
              const res = await supabaseApi.bulkProvisionUsers(chunk);
              res.results.forEach((r) => {
                const key = `${r.role === 'Guru' ? 'guru' : 'siswa'}_${r.username.toLowerCase()}`;
                collectedResults.push({
                  role: r.role,
                  username: r.username,
                  name: r.name,
                  groupInfo: groupByUsername.get(key) || r.role,
                  password: r.password,
                  status: r.status,
                });
              });
              setGeneratedCredentials([...collectedResults]);
              setBulkGenProgress({
                done: collectedResults.length,
                total: allPayload.length,
                currentName: '',
              });
            }
            await onDataChanged();
            showToast(
              `Berhasil membuat ${collectedResults.length} akun di Supabase PostgreSQL (tanpa rate-limit). Segera unduh Excel/PDF daftar password awal di bawah.`
            );
          } catch (err) {
            setBulkGenError(
              err instanceof Error ? err.message : 'Gagal membuat akun massal di Supabase.'
            );
          } finally {
            setBulkGenRunning(false);
          }
        };

        const credExportColumns = [
          { header: 'No', accessor: (_r: GeneratedCredentialRow, idx: number) => idx + 1 },
          { header: 'Peran', accessor: (r: GeneratedCredentialRow) => r.role },
          { header: 'Username (NIP/NIS)', accessor: (r: GeneratedCredentialRow) => r.username },
          { header: 'Nama Lengkap', accessor: (r: GeneratedCredentialRow) => r.name },
          { header: 'Kelas / Gelar', accessor: (r: GeneratedCredentialRow) => r.groupInfo },
          { header: 'Password Sementara', accessor: (r: GeneratedCredentialRow) => r.password },
          { header: 'Keterangan', accessor: (r: GeneratedCredentialRow) => r.status },
        ];

        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Admin Password Setup */}
              <form
                onSubmit={handleSaveAdminPassword}
                className="surface-3d rounded-2xl p-6 space-y-4"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Password Login Admin (Username: admin)
                    </h3>
                    <p className="text-xs text-slate-500">
                      Atur password agar Admin dapat login langsung memakai username &quot;admin&quot; tanpa popup Google setiap kali masuk.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Password Baru Admin (min. 6 karakter)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={adminNewPassword}
                    onChange={(e) => setAdminNewPassword(e.target.value)}
                    placeholder="Masukkan password admin"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>

                {adminPassNotice && (
                  <div
                    className={`p-3 rounded-xl text-xs border ${
                      adminPassNotice.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    {adminPassNotice.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={savingAdminPass}
                  className="btn-3d-primary px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                >
                  {savingAdminPass ? 'Menyimpan...' : 'Simpan Password Admin'}
                </button>
              </form>

              {/* Provision Guru / Siswa Login Credentials (Multi-Select + Pilih Semua) */}
              {(() => {
                const q = provSearch.trim().toLowerCase();
                const allCandidates =
                  provRole === 'guru'
                    ? teachers.map((t) => ({
                        code: t.nip,
                        name: t.name,
                        meta: t.title || 'Guru',
                        isActive: activeGuruNips.has(t.nip),
                      }))
                    : students
                        .filter((s) =>
                          provClassFilter === 'ALL' ? true : s.classCode === provClassFilter
                        )
                        .map((s) => ({
                          code: s.nis,
                          name: s.name,
                          meta: s.className || s.classCode || 'Siswa',
                          isActive: activeSiswaNis.has(s.nis),
                        }));

                const visibleCandidates = q
                  ? allCandidates.filter(
                      (c) =>
                        c.name.toLowerCase().includes(q) ||
                        c.code.toLowerCase().includes(q) ||
                        c.meta.toLowerCase().includes(q)
                    )
                  : allCandidates;

                const selectableCandidates = visibleCandidates.filter((c) => !c.isActive);
                const selectedInViewCount = selectableCandidates.filter((c) =>
                  provSelectedCodes.has(c.code)
                ).length;
                const allVisibleSelected =
                  selectableCandidates.length > 0 &&
                  selectedInViewCount === selectableCandidates.length;

                const handleToggleSelectAllProv = (checked: boolean) => {
                  setProvSelectedCodes((prev) => {
                    const next = new Set(prev);
                    if (checked) {
                      selectableCandidates.forEach((c) => next.add(c.code));
                    } else {
                      selectableCandidates.forEach((c) => next.delete(c.code));
                    }
                    return next;
                  });
                };

                const handleToggleSingleProv = (code: string) => {
                  setProvSelectedCodes((prev) => {
                    const next = new Set(prev);
                    if (next.has(code)) next.delete(code);
                    else next.add(code);
                    return next;
                  });
                };

                return (
                  <form
                    onSubmit={handleProvisionAccount}
                    className="surface-3d rounded-2xl p-6 space-y-4"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                        <KeyRound className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          Aktifkan Akun Login Guru / Siswa
                        </h3>
                        <p className="text-xs text-slate-500">
                          Centang satu, beberapa, atau <strong>Pilih Semua</strong> untuk langsung mengaktifkan akun login sekaligus.
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Peran
                        </label>
                        <select
                          value={provRole}
                          onChange={(e) => {
                            const nextRole = e.target.value as 'guru' | 'siswa';
                            setProvRole(nextRole);
                            setProvSelectedCodes(new Set());
                            setProvClassFilter('ALL');
                            setProvSearch('');
                            setProvNotice(null);
                            if (
                              !provPassword ||
                              provPassword === DEFAULT_GURU_PASSWORD ||
                              provPassword === DEFAULT_SISWA_PASSWORD
                            ) {
                              setProvPassword(
                                nextRole === 'guru'
                                  ? DEFAULT_GURU_PASSWORD
                                  : DEFAULT_SISWA_PASSWORD
                              );
                            }
                          }}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                        >
                          <option value="guru">Guru (Username = NIP)</option>
                          <option value="siswa">Siswa (Username = NIS)</option>
                        </select>
                      </div>

                      {provRole === 'siswa' ? (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Filter Kelas
                          </label>
                          <select
                            value={provClassFilter}
                            onChange={(e) => {
                              setProvClassFilter(e.target.value);
                              setProvSelectedCodes(new Set());
                            }}
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800"
                          >
                            <option value="ALL">Semua Kelas ({students.length})</option>
                            {classes.map((c) => {
                              const cnt = students.filter((s) => s.classCode === c.code).length;
                              return (
                                <option key={c.code} value={c.code}>
                                  {c.name} ({cnt})
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      ) : (
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">
                            Cari Nama / NIP
                          </label>
                          <input
                            type="text"
                            value={provSearch}
                            onChange={(e) => setProvSearch(e.target.value)}
                            placeholder="Ketik nama atau NIP..."
                            className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 focus:ring-2 focus:ring-blue-600 focus:outline-none"
                          />
                        </div>
                      )}
                    </div>

                    {provRole === 'siswa' && (
                      <input
                        type="text"
                        value={provSearch}
                        onChange={(e) => setProvSearch(e.target.value)}
                        placeholder="Cari nama atau NIS siswa..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 focus:ring-2 focus:ring-blue-600 focus:outline-none"
                      />
                    )}

                    {/* Multi-select checklist with Pilih Semua */}
                    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200">
                        <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={allVisibleSelected}
                            disabled={selectableCandidates.length === 0 || savingProv}
                            onChange={(e) => handleToggleSelectAllProv(e.target.checked)}
                            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                          />
                          <span>
                            Pilih Semua {provRole === 'guru' ? 'Guru' : 'Siswa'} Belum Aktif (
                            {selectableCandidates.length})
                          </span>
                        </label>
                        <span className="text-[11px] font-semibold text-blue-700 tabular-nums whitespace-nowrap">
                          {provSelectedCodes.size} dipilih
                        </span>
                      </div>

                      <div className="max-h-52 overflow-y-auto divide-y divide-slate-100">
                        {visibleCandidates.length === 0 ? (
                          <p className="p-3 text-xs text-slate-500 text-center">
                            Tidak ada data {provRole === 'guru' ? 'guru' : 'siswa'} yang sesuai.
                          </p>
                        ) : (
                          visibleCandidates.map((item) => (
                            <label
                              key={item.code}
                              className={`flex items-center justify-between gap-3 px-3 py-2 text-xs transition-colors ${
                                item.isActive
                                  ? 'bg-slate-50/70 text-slate-400 cursor-not-allowed'
                                  : 'hover:bg-blue-50/50 cursor-pointer'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  disabled={item.isActive || savingProv}
                                  checked={item.isActive || provSelectedCodes.has(item.code)}
                                  onChange={() => handleToggleSingleProv(item.code)}
                                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 shrink-0"
                                />
                                <div className="min-w-0">
                                  <p
                                    className={`font-semibold truncate ${
                                      item.isActive ? 'text-slate-400' : 'text-slate-800'
                                    }`}
                                  >
                                    {item.name}
                                  </p>
                                  <p className="text-[11px] font-mono text-slate-500 truncate">
                                    {item.code} · {item.meta}
                                  </p>
                                </div>
                              </div>
                              {item.isActive && (
                                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full shrink-0">
                                  Aktif
                                </span>
                              )}
                            </label>
                          ))
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Password Sementara (Standar:{' '}
                        <span className="font-mono text-blue-700">
                          {provRole === 'guru'
                            ? DEFAULT_GURU_PASSWORD
                            : DEFAULT_SISWA_PASSWORD}
                        </span>
                        )
                      </label>
                      <input
                        type="text"
                        required
                        minLength={6}
                        value={provPassword}
                        onChange={(e) => setProvPassword(e.target.value)}
                        placeholder={
                          provRole === 'guru'
                            ? DEFAULT_GURU_PASSWORD
                            : DEFAULT_SISWA_PASSWORD
                        }
                        className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                      />
                    </div>

                    {provNotice && (
                      <div
                        className={`p-3 rounded-xl text-xs border ${
                          provNotice.type === 'success'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : 'bg-red-50 border-red-200 text-red-700'
                        }`}
                      >
                        {provNotice.text}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={savingProv || provSelectedCodes.size === 0}
                      className="btn-3d-primary px-4 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                    >
                      {savingProv
                        ? `Mengaktifkan ${provSelectedCodes.size} Akun...`
                        : provSelectedCodes.size > 0
                          ? `Aktifkan Akun Login (${provSelectedCodes.size})`
                          : 'Aktifkan Akun Login'}
                    </button>
                  </form>
                );
              })()}
            </div>

            {/* Mass Password Generator for All Guru & Siswa */}
            <div className="surface-3d rounded-2xl p-6 space-y-5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      Generate Password Massal Seluruh Guru & Siswa
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Membuat akun login Username (NIP/NIS) dengan password standar (<span className="font-mono font-semibold text-slate-700">{DEFAULT_GURU_PASSWORD}</span> untuk Guru dan <span className="font-mono font-semibold text-slate-700">{DEFAULT_SISWA_PASSWORD}</span> untuk Siswa) atau acak. Saat Guru/Siswa masuk pertama kali, sistem langsung mewajibkan mereka mengubah password secara mandiri.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    aria-label="Target Generate Password"
                    value={bulkGenTarget}
                    disabled={bulkGenRunning}
                    onChange={(e) => setBulkGenTarget(e.target.value as BulkGenTarget)}
                    className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                  >
                    <option value="ALL_BOTH">
                      Semua Guru & Siswa ({pendingTeachers.length + pendingStudentsAll.length})
                    </option>
                    <option value="ALL_GURU">
                      Semua Guru Saja ({pendingTeachers.length})
                    </option>
                    <option value="ALL_SISWA">
                      Semua Siswa Saja ({pendingStudentsAll.length})
                    </option>
                    <option value="CLASS_SISWA">Siswa per Kelas Tertentu</option>
                  </select>

                  {bulkGenTarget === 'CLASS_SISWA' && (
                    <select
                      aria-label="Pilih Kelas Target"
                      value={bulkGenClassCode}
                      disabled={bulkGenRunning}
                      onChange={(e) => setBulkGenClassCode(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs text-slate-800"
                    >
                      <option value="">-- Pilih Kelas --</option>
                      {classes.map((c) => {
                        const cnt = pendingStudentsAll.filter((s) => s.classCode === c.code).length;
                        return (
                          <option key={c.code} value={c.code}>
                            {c.name} ({cnt} belum aktif)
                          </option>
                        );
                      })}
                    </select>
                  )}

                  <button
                    type="button"
                    disabled={bulkGenRunning || targetQueue.length === 0}
                    onClick={() => void handleBulkGeneratePasswords()}
                    className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {bulkGenRunning
                        ? 'Memproses ke Supabase...'
                        : `Generate ${targetQueue.length} Akun`}
                    </span>
                  </button>
                </div>
              </div>

              {/* Default Password Configuration Bar */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                    Pola Password Awal
                  </label>
                  <select
                    value={bulkPassMode}
                    disabled={bulkGenRunning}
                    onChange={(e) => setBulkPassMode(e.target.value as BulkPassMode)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                  >
                    <option value="STANDARD">
                      Password Standar ({DEFAULT_GURU_PASSWORD} / {DEFAULT_SISWA_PASSWORD})
                    </option>
                    <option value="RANDOM">Password Acak Unik per Akun</option>
                  </select>
                </div>

                {bulkPassMode === 'STANDARD' ? (
                  <>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Password Awal Guru (Username = NIP)
                      </label>
                      <input
                        type="text"
                        disabled={bulkGenRunning}
                        minLength={6}
                        value={bulkGuruPassword}
                        onChange={(e) => setBulkGuruPassword(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        Password Awal Siswa (Username = NIS)
                      </label>
                      <input
                        type="text"
                        disabled={bulkGenRunning}
                        minLength={6}
                        value={bulkSiswaPassword}
                        onChange={(e) => setBulkSiswaPassword(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold text-slate-900"
                      />
                    </div>
                  </>
                ) : (
                  <div className="md:col-span-2 flex items-center text-xs text-slate-600 bg-white px-3.5 py-2 rounded-lg border border-slate-200">
                    Setiap Guru dan Siswa akan mendapatkan kombinasi password acak 8 karakter yang berbeda-beda dan dapat diunduh lewat Excel / PDF.
                  </div>
                )}
              </div>

              {bulkGenRunning && (
                <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-blue-900 tabular-nums">
                    <span>Memproses: {bulkGenProgress.currentName || '...'}</span>
                    <span>
                      {bulkGenProgress.done} / {bulkGenProgress.total}
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-blue-100 overflow-hidden">
                    <div
                      className="h-full bg-blue-600 transition-all duration-200"
                      style={{
                        width: `${
                          bulkGenProgress.total > 0
                            ? Math.round((bulkGenProgress.done / bulkGenProgress.total) * 100)
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {bulkGenError && (
                <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {bulkGenError}
                </div>
              )}

              {generatedCredentials.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-slate-900">
                        Daftar Username & Password Awal ({generatedCredentials.length} Akun)
                      </p>
                      <p className="text-[11px] text-amber-700">
                        Segera unduh Excel atau PDF sebelum berpindah halaman karena password sementara tidak disimpan di database demi keamanan.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          exportToExcel(
                            generatedCredentials,
                            credExportColumns,
                            'Akun Login LMS',
                            'daftar-akun-password-lms'
                          )
                        }
                        className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                        <span>Unduh Excel</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void exportToPdf(
                            generatedCredentials,
                            credExportColumns,
                            'Daftar Akun & Password Awal Guru / Siswa',
                            'daftar-akun-password-lms',
                            institution
                          )
                        }
                        className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <FileText className="w-4 h-4 text-red-600" />
                        <span>Unduh PDF</span>
                      </button>
                    </div>
                  </div>

                  <div className="overflow-x-auto max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                        <tr>
                          <th className="py-2.5 px-3 font-semibold text-slate-600">No</th>
                          <th className="py-2.5 px-3 font-semibold text-slate-600">Peran</th>
                          <th className="py-2.5 px-3 font-semibold text-slate-600">Username (NIP/NIS)</th>
                          <th className="py-2.5 px-3 font-semibold text-slate-600">Nama</th>
                          <th className="py-2.5 px-3 font-semibold text-slate-600">Kelas / Gelar</th>
                          <th className="py-2.5 px-3 font-semibold text-slate-600">Password Awal</th>
                          <th className="py-2.5 px-3 font-semibold text-slate-600">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {generatedCredentials.map((item, idx) => (
                          <tr key={`${item.role}_${item.username}_${idx}`} className="hover:bg-slate-50">
                            <td className="py-2 px-3 font-mono text-slate-500 tabular-nums">{idx + 1}</td>
                            <td className="py-2 px-3 font-semibold text-slate-800">{item.role}</td>
                            <td className="py-2 px-3 font-mono font-semibold text-blue-700">{item.username}</td>
                            <td className="py-2 px-3 text-slate-900">{item.name}</td>
                            <td className="py-2 px-3 text-slate-600">{item.groupInfo}</td>
                            <td className="py-2 px-3 font-mono font-bold text-slate-900 select-all">
                              {item.password}
                            </td>
                            <td className="py-2 px-3 text-slate-600">{item.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Sync Action Card */}
            <div className="surface-3d rounded-2xl p-4 bg-gradient-to-r from-blue-50/90 via-slate-50 to-indigo-50/90 border border-blue-200/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xs">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-100/80 border border-blue-200 flex items-center justify-center text-blue-700 shrink-0 mt-0.5">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <span>Sinkronisasi NIP & Akun Guru dari Master Guru</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 bg-blue-100 text-blue-800 rounded-full font-semibold">
                      Format Bersih Tanpa Garis Bawah
                    </span>
                  </h4>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Perbarui NIP guru tanpa spasi/garis bawah, samakan nama pengguna langsung dari Data Master Guru, dan bersihkan akun login ganda otomatis.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={syncingTeachers}
                onClick={async () => {
                  try {
                    setSyncingTeachers(true);
                    const res = await supabaseApi.syncTeachers();
                    await onDataChanged();
                    showToast(
                      `Sinkronisasi berhasil: ${res.cleanedTeachers} NIP Guru dinormalkan, ${res.deduplicatedUsers} akun duplikat dibersihkan, ${res.updatedUsers} akun login disinkronkan dari Master Guru.`
                    );
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Gagal menyinkronkan data guru.');
                  } finally {
                    setSyncingTeachers(false);
                  }
                }}
                className="btn-3d-primary px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 shrink-0 disabled:opacity-50 whitespace-nowrap shadow-sm"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingTeachers ? 'animate-spin' : ''}`} />
                <span>{syncingTeachers ? 'Menyinkronkan...' : 'Sinkronkan Data Guru Sekarang'}</span>
              </button>
            </div>

            {(() => {
              const teacherMapByNip = new Map<string, Teacher>();
              teachers.forEach((t) => {
                teacherMapByNip.set(cleanNip(t.nip), t);
              });

              // Deduplicate and synchronize usersList from Master Guru
              const seenGuruNips = new Set<string>();
              const seenSiswaNis = new Set<string>();
              const cleanUsersList: UserAccount[] = [];

              for (const u of usersList) {
                if (u.role === 'admin') {
                  cleanUsersList.push(u);
                } else if (u.role === 'guru') {
                  const canonNip = cleanNip(u.linkedNip || (u.username || u.uid).replace(/^guru_/i, ''));
                  if (!canonNip) continue;
                  if (seenGuruNips.has(canonNip)) continue;
                  seenGuruNips.add(canonNip);
                  const t = teacherMapByNip.get(canonNip);
                  cleanUsersList.push({
                    ...u,
                    displayName: t?.name || u.displayName,
                    linkedNip: canonNip,
                  });
                } else if (u.role === 'siswa') {
                  const canonNis = cleanNis(u.linkedNis || (u.username || u.uid).replace(/^siswa_/i, ''));
                  if (!canonNis) continue;
                  if (seenSiswaNis.has(canonNis)) continue;
                  seenSiswaNis.add(canonNis);
                  cleanUsersList.push({
                    ...u,
                    linkedNis: canonNis,
                  });
                }
              }

              return (
                <MasterDataTable<UserAccount>
                  title="Manajemen Akses Pengguna Terdaftar"
                  subtitle="Kelola peran pengguna (Admin, Guru, Siswa) yang telah memiliki akun login LMS. NIP Guru disinkronkan langsung dari Master Guru tanpa spasi atau garis bawah."
                  rows={cleanUsersList}
                  getRowId={(r) => r.uid}
                  institution={institution}
                  exportFileName="daftar-pengguna-lms"
                  columns={[
                    {
                      key: 'displayName',
                      header: 'Nama Pengguna',
                      render: (r) => {
                        const teacher = r.role === 'guru' ? teacherMapByNip.get(cleanNip(r.linkedNip)) : null;
                        const finalName = teacher?.name || r.displayName;
                        return <span className="font-semibold text-slate-900">{finalName}</span>;
                      },
                      exportValue: (r) => {
                        const teacher = r.role === 'guru' ? teacherMapByNip.get(cleanNip(r.linkedNip)) : null;
                        return teacher?.name || r.displayName;
                      },
                      searchValue: (r) => {
                        const teacher = r.role === 'guru' ? teacherMapByNip.get(cleanNip(r.linkedNip)) : null;
                        return `${teacher?.name || ''} ${r.displayName}`;
                      },
                    },
                    {
                      key: 'email',
                      header: 'Username / Email Login',
                      render: (r) =>
                        r.role === 'guru'
                          ? `${cleanNip(r.linkedNip || (r.username || r.uid).replace(/^guru_/i, ''))} (NIP Guru)`
                          : r.linkedNis
                            ? `${cleanNis(r.linkedNis || (r.username || r.uid).replace(/^siswa_/i, ''))} (NIS Siswa)`
                            : r.email,
                      exportValue: (r) =>
                        r.role === 'guru'
                          ? cleanNip(r.linkedNip || (r.username || r.uid).replace(/^guru_/i, ''))
                          : r.linkedNis
                            ? cleanNis(r.linkedNis || (r.username || r.uid).replace(/^siswa_/i, ''))
                            : r.email,
                      searchValue: (r) => `${r.email} ${cleanNip(r.linkedNip)} ${cleanNis(r.linkedNis)}`,
                    },
                    {
                      key: 'role',
                      header: 'Peran',
                      render: (r) => (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 capitalize">
                          <UserCog className="w-3.5 h-3.5 text-blue-700" />
                          {r.role}
                        </span>
                      ),
                      exportValue: (r) => r.role,
                      searchValue: (r) => r.role,
                    },
                    {
                      key: 'ref',
                      header: 'NIP / NIS Terhubung',
                      mono: true,
                      render: (r) =>
                        r.role === 'guru'
                          ? cleanNip(r.linkedNip || (r.username || r.uid).replace(/^guru_/i, '')) || '-'
                          : cleanNis(r.linkedNis || (r.username || r.uid).replace(/^siswa_/i, '')) || '-',
                      exportValue: (r) =>
                        r.role === 'guru'
                          ? cleanNip(r.linkedNip || (r.username || r.uid).replace(/^guru_/i, '')) || '-'
                          : cleanNis(r.linkedNis || (r.username || r.uid).replace(/^siswa_/i, '')) || '-',
                      searchValue: (r) => `${cleanNip(r.linkedNip)} ${cleanNis(r.linkedNis)}`,
                    },
                    {
                      key: 'passwordStatus',
                      header: 'Status Password',
                      render: (r) =>
                        r.mustChangePassword ? (
                          <span className="text-xs font-semibold text-amber-700">
                            Wajib Ganti Saat Login
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-emerald-700">
                            Sudah Mandiri
                          </span>
                        ),
                      exportValue: (r) =>
                        r.mustChangePassword ? 'Wajib Ganti Saat Login' : 'Sudah Mandiri',
                      searchValue: (r) =>
                        r.mustChangePassword ? 'wajib ganti' : 'sudah mandiri',
                    },
                  ]}
                  onDeleteClick={async (row) => {
                    if (row.uid === currentUid) {
                      showToast('Akun yang sedang aktif tidak dapat dihapus.');
                      return;
                    }
                    await supabaseApi.deleteUser(row.uid);
                    await onDataChanged();
                    showToast(`Akses pengguna ${row.displayName} dihapus.`);
                  }}
                />
              );
            })()}
          </div>
        );
      })()}

      {/* --- Modals for Single Entry (with Mode Timpa) --- */}
      {studentModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="surface-3d rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Form Master Siswa</h3>
              <button
                type="button"
                onClick={() => setStudentModal((s) => ({ ...s, open: false }))}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={saveStudent} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NIS</label>
                <input
                  type="text"
                  required
                  value={studentModal.nis}
                  onChange={(e) => setStudentModal({ ...studentModal, nis: e.target.value })}
                  placeholder="Contoh: 2026001"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={studentModal.name}
                  onChange={(e) => setStudentModal({ ...studentModal, name: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Kelamin</label>
                  <select
                    value={studentModal.gender}
                    onChange={(e) =>
                      setStudentModal({ ...studentModal, gender: e.target.value as GenderCode })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas</label>
                  <select
                    value={studentModal.classCode}
                    onChange={(e) =>
                      setStudentModal({ ...studentModal, classCode: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    <option value="UMUM">-- Belum Ditentukan / Keluar --</option>
                    {classes.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={studentModal.overwrite}
                  onChange={(e) => setStudentModal({ ...studentModal, overwrite: e.target.checked })}
                />
                <span>Mode Timpa (Perbarui otomatis jika NIS sudah ada)</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStudentModal((s) => ({ ...s, open: false }))}
                  className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  Batal
                </button>
                <button type="submit" className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold">
                  Simpan Siswa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {teacherModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="surface-3d rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Form Master Guru</h3>
              <button
                type="button"
                onClick={() => setTeacherModal((t) => ({ ...t, open: false }))}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={saveTeacher} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NIP</label>
                <input
                  type="text"
                  required
                  value={teacherModal.nip}
                  onChange={(e) => setTeacherModal({ ...teacherModal, nip: e.target.value })}
                  placeholder="Contoh: 19850412201001"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Guru</label>
                <input
                  type="text"
                  required
                  value={teacherModal.name}
                  onChange={(e) => setTeacherModal({ ...teacherModal, name: e.target.value })}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Gelar</label>
                  <input
                    type="text"
                    value={teacherModal.title}
                    onChange={(e) => setTeacherModal({ ...teacherModal, title: e.target.value })}
                    placeholder="S.Pd., M.Pd."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">PIN Akses</label>
                  <input
                    type="text"
                    value={teacherModal.accessPin}
                    onChange={(e) => setTeacherModal({ ...teacherModal, accessPin: e.target.value })}
                    placeholder="Opsional"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password Akun Login Guru (Opsional, min. 6 karakter)
                </label>
                <input
                  type="password"
                  value={teacherModal.loginPassword}
                  onChange={(e) =>
                    setTeacherModal({ ...teacherModal, loginPassword: e.target.value })
                  }
                  placeholder={`Contoh: ${DEFAULT_GURU_PASSWORD}`}
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={teacherModal.overwrite}
                  onChange={(e) => setTeacherModal({ ...teacherModal, overwrite: e.target.checked })}
                />
                <span>Mode Timpa (Perbarui otomatis jika NIP sudah ada)</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTeacherModal((t) => ({ ...t, open: false }))}
                  className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  Batal
                </button>
                <button type="submit" className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold">
                  Simpan Guru
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {levelModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="surface-3d rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Form Master Jenjang</h3>
              <button
                type="button"
                onClick={() => setLevelModal((l) => ({ ...l, open: false }))}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={saveLevel} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Jenjang</label>
                <input
                  type="text"
                  required
                  value={levelModal.code}
                  onChange={(e) => setLevelModal({ ...levelModal, code: e.target.value })}
                  placeholder="Contoh: SMA-X"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Jenjang</label>
                <input
                  type="text"
                  required
                  value={levelModal.name}
                  onChange={(e) => setLevelModal({ ...levelModal, name: e.target.value })}
                  placeholder="Contoh: Kelas X (Fase E)"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={levelModal.overwrite}
                  onChange={(e) => setLevelModal({ ...levelModal, overwrite: e.target.checked })}
                />
                <span>Mode Timpa (Perbarui otomatis jika Kode Jenjang sudah ada)</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLevelModal((l) => ({ ...l, open: false }))}
                  className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  Batal
                </button>
                <button type="submit" className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold">
                  Simpan Jenjang
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {subjectModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="surface-3d rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Form Master Mata Pelajaran</h3>
              <button
                type="button"
                onClick={() => setSubjectModal((s) => ({ ...s, open: false }))}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={saveSubject} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Mapel</label>
                <input
                  type="text"
                  required
                  value={subjectModal.code}
                  onChange={(e) => setSubjectModal({ ...subjectModal, code: e.target.value })}
                  placeholder="Contoh: MAT-01"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Mata Pelajaran</label>
                <input
                  type="text"
                  required
                  value={subjectModal.name}
                  onChange={(e) => setSubjectModal({ ...subjectModal, name: e.target.value })}
                  placeholder="Contoh: Matematika Lanjut"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={subjectModal.overwrite}
                  onChange={(e) => setSubjectModal({ ...subjectModal, overwrite: e.target.checked })}
                />
                <span>Mode Timpa (Perbarui otomatis jika Kode Mapel sudah ada)</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSubjectModal((s) => ({ ...s, open: false }))}
                  className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  Batal
                </button>
                <button type="submit" className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold">
                  Simpan Mapel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {classModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="surface-3d rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Form Master Kelas</h3>
              <button
                type="button"
                onClick={() => setClassModal((c) => ({ ...c, open: false }))}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={saveClassroom} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Kelas</label>
                <input
                  type="text"
                  required
                  value={classModal.code}
                  onChange={(e) => setClassModal({ ...classModal, code: e.target.value })}
                  placeholder="Contoh: X-IPA-1"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Kelas</label>
                <input
                  type="text"
                  required
                  value={classModal.name}
                  onChange={(e) => setClassModal({ ...classModal, name: e.target.value })}
                  placeholder="Contoh: X Merdeka 1"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jenjang</label>
                <select
                  required
                  value={classModal.levelCode}
                  onChange={(e) => setClassModal({ ...classModal, levelCode: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                >
                  <option value="">-- Pilih Jenjang --</option>
                  {levels.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name} ({l.code})
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={classModal.overwrite}
                  onChange={(e) => setClassModal({ ...classModal, overwrite: e.target.checked })}
                />
                <span>Mode Timpa (Perbarui otomatis jika Kode Kelas sudah ada)</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setClassModal((c) => ({ ...c, open: false }))}
                  className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  Batal
                </button>
                <button type="submit" className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold">
                  Simpan Kelas
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
