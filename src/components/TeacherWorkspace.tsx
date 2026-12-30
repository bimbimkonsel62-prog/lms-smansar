import React, { useEffect, useMemo, useState } from 'react';
import {
  School,
  BookOpen,
  Video,
  FileText,
  HelpCircle,
  Plus,
  Trash2,
  CheckCircle2,
  CalendarCheck,
  Award,
  Users,
  Clock,
  FileSpreadsheet,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  MessageSquareText,
  Calendar,
  AlertTriangle,
  Settings2,
  TrendingUp,
  X,
  CheckSquare,
  Square,
  Lock,
} from 'lucide-react';
import { supabaseApi } from '../lib/supabaseApi';
import { exportToExcel, exportToPdf } from '../lib/exportUtils';
import { countQuestionsByType, createEmptyQuestion } from '../lib/cbtTemplate';
import { CbtQuizBuilder } from './CbtQuizBuilder';
import {
  LMS_PARTICIPATION_REWARD_POINTS,
  clampText,
  formatIndonesianDate,
  formatIndonesianDateTime,
  getTodayDateInput,
  isContentExpired,
  parseClassCodes,
  sanitizeId,
  serializeClassCodes,
  type AttendanceRecord,
  type AttendanceStatus,
  type Classroom,
  type ContentType,
  type InstitutionSetting,
  type LearningContent,
  type QuizQuestion,
  type Student,
  type Subject,
  type Submission,
  type Teacher,
} from '../types/lms';
import { MasterDataTable } from './MasterDataTable';

export type TeacherSection = 'overview' | 'contents' | 'attendance' | 'grading';

interface TeacherWorkspaceProps {
  activeSection: TeacherSection;
  onNavigateSection: (sec: TeacherSection) => void;
  currentUid: string;
  teacher: Teacher;
  institution: InstitutionSetting;
  classes: Classroom[];
  subjects: Subject[];
  students: Student[];
  contents: LearningContent[];
  submissions: Submission[];
  attendance: AttendanceRecord[];
  selectedClassCode: string | null;
  classStudentCounts?: Record<string, number>;
  onSelectClass: (classCode: string | null) => void;
  onDataChanged: () => Promise<void>;
}

const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  article: 'Artikel',
  video: 'Video',
  pdf: 'Dokumen PDF',
  quiz: 'Kuis Interaktif',
};

function getContentCountLabel(item: LearningContent): string {
  if (item.type === 'quiz') {
    const count = item.quizQuestions?.length ?? 0;
    const shuffleTag = item.shuffleQuestions ? ' · Soal Acak' : '';
    return `Kuis CBT (${count} Soal${shuffleTag})`;
  }
  return CONTENT_TYPE_LABELS[item.type];
}

export function TeacherWorkspace({
  activeSection,
  onNavigateSection,
  currentUid,
  teacher,
  institution,
  classes,
  subjects,
  students,
  contents,
  submissions,
  attendance,
  selectedClassCode,
  classStudentCounts = {},
  onSelectClass,
  onDataChanged,
}: TeacherWorkspaceProps) {
  const todayStr = getTodayDateInput();

  // Toast feedback
  const [toast, setToast] = useState<string | null>(null);

  // Multi-class selection state
  const [draftClassCodes, setDraftClassCodes] = useState<string[]>(() =>
    parseClassCodes(selectedClassCode)
  );
  const [showManageClasses, setShowManageClasses] = useState(false);
  const [classFilter, setClassFilter] = useState<string>('ALL');

  // Content upload modal / form state
  const [showContentForm, setShowContentForm] = useState(false);
  const [contentType, setContentType] = useState<ContentType>('article');
  const [title, setTitle] = useState('');
  const [subjectCode, setSubjectCode] = useState(subjects[0]?.code ?? '');
  const [assignedDate, setAssignedDate] = useState(todayStr);
  const [targetClassCodes, setTargetClassCodes] = useState<string[]>(() =>
    parseClassCodes(selectedClassCode)
  );
  const [summary, setSummary] = useState('');
  const [articleBody, setArticleBody] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [fileName, setFileName] = useState('');
  const [isAssignment, setIsAssignment] = useState(true);
  const [maxPoints, setMaxPoints] = useState(100);
  const [dueDate, setDueDate] = useState('');
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([
    createEmptyQuestion('pg', 1),
  ]);
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(true);
  const [savingContent, setSavingContent] = useState(false);
  const [contentToDelete, setContentToDelete] = useState<LearningContent | null>(null);
  const [deletingContent, setDeletingContent] = useState(false);

  // LMS participation controls
  const [attDate, setAttDate] = useState(todayStr);
  const [attSubject, setAttSubject] = useState(subjects[0]?.code ?? '');
  const [attSortKey, setAttSortKey] = useState<'nis' | 'name' | 'class' | 'status' | 'hadir' | null>(null);
  const [attSortDir, setAttSortDir] = useState<'asc' | 'desc'>('asc');

  // Grading controls
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');
  const [rewardDrafts, setRewardDrafts] = useState<
    Record<string, { points: number; feedback: string }>
  >({});

  // --- Derived values & memoized datasets (ALL hooks stay strictly above early return) ---
  const taughtClassCodes = useMemo(
    () => parseClassCodes(selectedClassCode),
    [selectedClassCode]
  );

  const taughtClasses = useMemo(
    () => classes.filter((c) => taughtClassCodes.includes(c.code)),
    [classes, taughtClassCodes]
  );

  const classNameMap = useMemo(() => {
    const map = new Map<string, string>();
    classes.forEach((c) => map.set(c.code, c.name));
    return map;
  }, [classes]);

  useEffect(() => {
    setDraftClassCodes(taughtClassCodes);
    setTargetClassCodes((prev) => {
      const valid = prev.filter((code) => taughtClassCodes.includes(code));
      return valid.length > 0 ? valid : taughtClassCodes;
    });
    if (classFilter !== 'ALL' && !taughtClassCodes.includes(classFilter)) {
      setClassFilter('ALL');
    }
  }, [taughtClassCodes, classFilter]);

  useEffect(() => {
    if (!subjectCode && subjects[0]?.code) {
      setSubjectCode(subjects[0].code);
    }
    if (!attSubject && subjects[0]?.code) {
      setAttSubject(subjects[0].code);
    }
  }, [subjects, subjectCode, attSubject]);

  const activeFilterCodes = useMemo(
    () => (classFilter === 'ALL' ? taughtClassCodes : [classFilter]),
    [classFilter, taughtClassCodes]
  );

  const activeFilterSet = useMemo(() => new Set(activeFilterCodes), [activeFilterCodes]);

  // All data across taught classes (for taught-class cards & recap)
  const taughtStudents = useMemo(
    () => students.filter((s) => taughtClassCodes.includes(s.classCode)),
    [students, taughtClassCodes]
  );
  const taughtContents = useMemo(
    () => contents.filter((c) => taughtClassCodes.includes(c.classCode)),
    [contents, taughtClassCodes]
  );
  const taughtSubmissions = useMemo(
    () => submissions.filter((s) => taughtClassCodes.includes(s.classCode)),
    [submissions, taughtClassCodes]
  );
  const taughtAttendance = useMemo(
    () => attendance.filter((a) => taughtClassCodes.includes(a.classCode)),
    [attendance, taughtClassCodes]
  );

  // Filtered datasets based on the active class filter dropdown
  const filteredStudents = useMemo(
    () => taughtStudents.filter((s) => activeFilterSet.has(s.classCode)),
    [taughtStudents, activeFilterSet]
  );
  const filteredContents = useMemo(
    () => taughtContents.filter((c) => activeFilterSet.has(c.classCode)),
    [taughtContents, activeFilterSet]
  );
  const filteredSubmissions = useMemo(
    () => taughtSubmissions.filter((s) => activeFilterSet.has(s.classCode)),
    [taughtSubmissions, activeFilterSet]
  );
  const filteredAttendance = useMemo(
    () => taughtAttendance.filter((a) => activeFilterSet.has(a.classCode)),
    [taughtAttendance, activeFilterSet]
  );

  // Content list available for grading/response review (tasks, quizzes, OR any content with responses)
  const assignmentContents = useMemo(() => {
    const contentIdsWithSubs = new Set(filteredSubmissions.map((s) => s.contentId));
    return filteredContents.filter(
      (c) => c.isAssignment || c.type === 'quiz' || contentIdsWithSubs.has(c.id)
    );
  }, [filteredContents, filteredSubmissions]);

  useEffect(() => {
    if (
      assignmentContents.length > 0 &&
      !assignmentContents.some((c) => c.id === selectedTaskId)
    ) {
      setSelectedTaskId(assignmentContents[0].id);
    } else if (assignmentContents.length === 0 && selectedTaskId) {
      setSelectedTaskId('');
    }
  }, [assignmentContents, selectedTaskId]);

  const todayAttendanceMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    filteredAttendance
      .filter((a) => a.date === attDate)
      .forEach((a) => map.set(a.studentNis, a));
    return map;
  }, [filteredAttendance, attDate]);

  const selectedTask = useMemo(
    () => assignmentContents.find((c) => c.id === selectedTaskId) ?? null,
    [assignmentContents, selectedTaskId]
  );

  const taskSubmissions = useMemo(
    () => filteredSubmissions.filter((s) => s.contentId === selectedTaskId),
    [filteredSubmissions, selectedTaskId]
  );

  const taskClassStudents = useMemo(() => {
    if (!selectedTask) return [];
    return taughtStudents.filter((s) => s.classCode === selectedTask.classCode);
  }, [selectedTask, taughtStudents]);

  // Class activity recap across ALL taught classes
  const classActivityRecap = useMemo(() => {
    return taughtClasses.map((cls) => {
      const cStudents = taughtStudents.filter((s) => s.classCode === cls.code);
      const cContents = taughtContents.filter((c) => c.classCode === cls.code);
      const cSubs = taughtSubmissions.filter((s) => s.classCode === cls.code);
      const cAtt = taughtAttendance.filter((a) => a.classCode === cls.code);

      const activeNisSet = new Set<string>();
      cSubs.forEach((s) => activeNisSet.add(s.studentNis));
      cAtt.filter((a) => a.status === 'Hadir').forEach((a) => activeNisSet.add(a.studentNis));

      const totalActiveStudents = cStudents.filter((s) => activeNisSet.has(s.nis)).length;
      const activeRate =
        cStudents.length > 0 ? Math.round((totalActiveStudents / cStudents.length) * 100) : 0;

      const totalPoints = cStudents.reduce((sum, st) => {
        const lmsPts =
          cAtt.filter((a) => a.studentNis === st.nis && a.status === 'Hadir').length *
          LMS_PARTICIPATION_REWARD_POINTS;
        const quizPts = cSubs
          .filter((s) => s.studentNis === st.nis)
          .reduce((acc, s) => acc + (s.autoScore || 0), 0);
        const teacherPts = cSubs
          .filter((s) => s.studentNis === st.nis)
          .reduce((acc, s) => acc + (s.rewardPoints || 0), 0);
        return sum + lmsPts + quizPts + teacherPts;
      }, 0);

      const avgPoints = cStudents.length > 0 ? Math.round(totalPoints / cStudents.length) : 0;

      return {
        code: cls.code,
        name: cls.name,
        levelName: cls.levelName,
        totalStudents: cStudents.length || (classStudentCounts[cls.code] ?? 0),
        totalContents: cContents.length,
        totalResponses: cSubs.length,
        activeStudents: totalActiveStudents,
        activeRate,
        avgPoints,
      };
    });
  }, [taughtClasses, taughtStudents, taughtContents, taughtSubmissions, taughtAttendance, classStudentCounts]);

  // Student activity & compliance ranking (filtered by active class filter)
  const studentActivityRows = useMemo(() => {
    const contentCountByClass = new Map<string, number>();
    filteredContents.forEach((c) => {
      contentCountByClass.set(c.classCode, (contentCountByClass.get(c.classCode) ?? 0) + 1);
    });

    return filteredStudents
      .map((st) => {
        const stSubs = filteredSubmissions.filter((s) => s.studentNis === st.nis);
        const stAtt = filteredAttendance.filter(
          (a) => a.studentNis === st.nis && a.status === 'Hadir'
        );
        const totalClassContents = contentCountByClass.get(st.classCode) ?? 0;
        const responseRate =
          totalClassContents > 0
            ? Math.min(100, Math.round((stSubs.length / totalClassContents) * 100))
            : 0;
        const lmsPoints = stAtt.length * LMS_PARTICIPATION_REWARD_POINTS;
        const quizAutoPoints = stSubs.reduce((acc, s) => acc + (s.autoScore || 0), 0);
        const teacherRewardPoints = stSubs.reduce(
          (acc, s) => acc + (s.rewardPoints || 0),
          0
        );
        const totalPoints = lmsPoints + quizAutoPoints + teacherRewardPoints;

        let statusLabel = 'Perlu Bimbingan';
        if (stSubs.length > 0 && (responseRate >= 75 || stSubs.length >= 2)) {
          statusLabel = 'Sangat Aktif';
        } else if (stSubs.length > 0 || stAtt.length > 0) {
          statusLabel = 'Aktif';
        }

        return {
          nis: st.nis,
          name: st.name,
          classCode: st.classCode,
          className: classNameMap.get(st.classCode) || st.className || st.classCode,
          responseCount: stSubs.length,
          totalClassContents,
          responseRate,
          lmsSessions: stAtt.length,
          lmsPoints,
          quizAutoPoints,
          teacherRewardPoints,
          totalPoints,
          statusLabel,
        };
      })
      .sort((a, b) => {
        if (b.responseCount !== a.responseCount) return b.responseCount - a.responseCount;
        if (b.lmsSessions !== a.lmsSessions) return b.lmsSessions - a.lmsSessions;
        return b.totalPoints - a.totalPoints;
      });
  }, [filteredStudents, filteredContents, filteredSubmissions, filteredAttendance, classNameMap]);

  // Recent active responses (sorted newest first)
  const recentResponses = useMemo(() => {
    return [...filteredSubmissions]
      .sort((a, b) => {
        const ta = a.submittedAt ? new Date(String(a.submittedAt)).getTime() : 0;
        const tb = b.submittedAt ? new Date(String(b.submittedAt)).getTime() : 0;
        return tb - ta;
      })
      .slice(0, 12);
  }, [filteredSubmissions]);

  const activeStudentsCount = useMemo(() => {
    const activeNis = new Set<string>();
    filteredSubmissions.forEach((s) => activeNis.add(s.studentNis));
    filteredAttendance.filter((a) => a.status === 'Hadir').forEach((a) => activeNis.add(a.studentNis));
    return filteredStudents.filter((st) => activeNis.has(st.nis)).length;
  }, [filteredStudents, filteredSubmissions, filteredAttendance]);

  const submissionCountByContentId = useMemo(() => {
    const map = new Map<string, number>();
    filteredSubmissions.forEach((s) => {
      map.set(s.contentId, (map.get(s.contentId) ?? 0) + 1);
    });
    return map;
  }, [filteredSubmissions]);

  const showNotice = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  };

  const getStudentCountForClass = (clsCode: string) => {
    if (typeof classStudentCounts[clsCode] === 'number') {
      return classStudentCounts[clsCode];
    }
    return students.filter((s) => s.classCode === clsCode).length;
  };

  const toggleDraftClass = (code: string) => {
    setDraftClassCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleSaveTaughtClasses = () => {
    if (draftClassCodes.length === 0) {
      showNotice('Pilih minimal satu kelas yang Anda ampu.');
      return;
    }
    const serialized = serializeClassCodes(draftClassCodes);
    onSelectClass(serialized);
    setClassFilter('ALL');
    setShowManageClasses(false);
    showNotice(`Daftar kelas yang diampu berhasil disimpan (${draftClassCodes.length} kelas).`);
  };

  const toggleTargetClass = (code: string) => {
    setTargetClassCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  // --- Shared Class Picker Grid (used in initial gate & manage modal) ---
  const renderClassPickerBody = () => {
    const allSelected = classes.length > 0 && draftClassCodes.length === classes.length;
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-slate-600">
            Dipilih:{' '}
            <strong className="text-blue-700 font-mono">{draftClassCodes.length}</strong> dari{' '}
            <span className="font-mono">{classes.length}</span> kelas
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setDraftClassCodes(allSelected ? [] : classes.map((c) => c.code))
              }
              className="btn-3d-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {allSelected ? (
                <CheckSquare className="w-3.5 h-3.5 text-blue-700" />
              ) : (
                <Square className="w-3.5 h-3.5 text-slate-500" />
              )}
              <span>{allSelected ? 'Batalkan Semua' : 'Pilih Semua Kelas'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 max-h-[380px] overflow-y-auto pr-1">
          {classes.map((cls) => {
            const count = getStudentCountForClass(cls.code);
            const checked = draftClassCodes.includes(cls.code);
            return (
              <label
                key={cls.code}
                className={`rounded-2xl p-4 border-2 cursor-pointer transition-all flex flex-col justify-between gap-3 ${
                  checked
                    ? 'bg-blue-50/80 border-blue-600 shadow-sm'
                    : 'bg-white border-slate-200 hover:border-blue-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-mono font-semibold text-blue-700">
                      {cls.code}
                    </p>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">
                      {cls.name}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">{cls.levelName}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDraftClass(cls.code)}
                    className="w-4 h-4 mt-0.5 accent-blue-600 rounded"
                  />
                </div>
                <div className="pt-2.5 border-t border-slate-200/80 flex items-center justify-between text-xs">
                  <span className="text-slate-600 tabular-nums">
                    <strong className="text-slate-900">{count}</strong> Siswa
                  </span>
                  <span className={`font-semibold ${checked ? 'text-blue-700' : 'text-slate-400'}`}>
                    {checked ? 'Diampu' : 'Tidak Dipilih'}
                  </span>
                </div>
              </label>
            );
          })}
        </div>
      </div>
    );
  };

  // --- Step 1 Gate: Teacher selects ONE OR MORE classes they teach ---
  if (taughtClasses.length === 0) {
    return (
      <div className="max-w-5xl mx-auto py-4 space-y-6">
        <div className="surface-3d rounded-3xl p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 shrink-0">
              <School className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-semibold text-blue-700 mb-1">
                Selamat Datang, {teacher.name} {teacher.title}
              </p>
              <h2 className="text-2xl font-bold text-slate-900">
                Tentukan Kelas yang Anda Ampu
              </h2>
              <p className="text-sm text-slate-600 mt-1 max-w-2xl">
                Centang satu atau lebih kelas yang Anda ajar. Setelah disimpan, sistem otomatis menampilkan seluruh nama kelas, anggota kelas (siswa), rekapitulasi keaktifan, dan kontrol materi untuk kelas-kelas tersebut.
              </p>
            </div>
          </div>

          {classes.length === 0 ? (
            <div className="p-8 rounded-2xl bg-slate-50 border border-slate-200 text-center text-sm text-slate-600">
              Belum ada Master Kelas yang terdaftar. Silakan hubungi Admin untuk menambahkan Master Kelas terlebih dahulu.
            </div>
          ) : (
            <>
              {renderClassPickerBody()}
              {toast && (
                <div className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5">
                  {toast}
                </div>
              )}
              <div className="flex justify-end pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={draftClassCodes.length === 0}
                  onClick={handleSaveTaughtClasses}
                  className="btn-3d-primary px-6 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    Simpan & Tampilkan Kelas ({draftClassCodes.length})
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  // Handle PDF file upload (converted to Data URL up to ~250KB)
  const handlePdfUpload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 260 * 1024) {
      showNotice('Ukuran file PDF maksimal 250 KB untuk penyimpanan langsung. Gunakan tautan URL PDF jika lebih besar.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setMediaUrl(String(reader.result));
      setFileName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleCreateContent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (targetClassCodes.length === 0) {
      showNotice('Pilih minimal satu kelas tujuan untuk materi/kuis ini.');
      return;
    }
    setSavingContent(true);
    const subj = subjects.find((s) => s.code === subjectCode) ?? subjects[0];
    const batchBase = `${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;

    try {
      await Promise.all(
        targetClassCodes.map((clsCode) => {
          const id = sanitizeId(`cnt_${batchBase}_${clsCode}`);
          return supabaseApi.saveContent({
            id,
            title: clampText(title, 180),
            type: contentType,
            classCode: clsCode,
            subjectCode: subj?.code ?? 'UMUM',
            subjectName: subj?.name ?? 'Umum',
            teacherNip: teacher.nip,
            teacherName: `${teacher.name} ${teacher.title}`.trim(),
            authorUid: currentUid,
            summary: clampText(summary, 500),
            articleBody: clampText(articleBody, 20000),
            mediaUrl: mediaUrl.trim().slice(0, 390000),
            fileName: clampText(fileName, 160),
            isAssignment: contentType === 'quiz' ? true : isAssignment,
            maxPoints: Number(maxPoints) || 100,
            quizQuestions:
              contentType === 'quiz'
                ? quizQuestions.filter((q) => q.prompt.trim().length > 0).slice(0, 100)
                : [],
            shuffleQuestions: contentType === 'quiz' ? shuffleQuestions : false,
            shuffleOptions: contentType === 'quiz' ? shuffleOptions : false,
            dueDate: dueDate || '',
            assignedDate: assignedDate || todayStr,
          });
        })
      );
      await onDataChanged();
      setShowContentForm(false);
      setTitle('');
      setSummary('');
      setArticleBody('');
      setMediaUrl('');
      setFileName('');
      setDueDate('');
      setAssignedDate(todayStr);
      setQuizQuestions([createEmptyQuestion('pg', 1)]);
      setShuffleQuestions(true);
      setShuffleOptions(true);
      showNotice(
        `Materi / kuis berhasil dipublikasikan ke ${targetClassCodes.length} kelas.`
      );
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Gagal menyimpan materi.');
    } finally {
      setSavingContent(false);
    }
  };

  const handleConfirmDeleteContent = async () => {
    if (!contentToDelete) return;
    setDeletingContent(true);
    try {
      await supabaseApi.deleteContent(contentToDelete.id);
      await onDataChanged();
      showNotice(`Materi "${contentToDelete.title}" berhasil dihapus.`);
      setContentToDelete(null);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Gagal menghapus materi.');
    } finally {
      setDeletingContent(false);
    }
  };

  const handleMarkAttendance = async (
    student: Student,
    status: AttendanceStatus
  ) => {
    const subjCode = sanitizeId(attSubject || subjects[0]?.code || 'UMUM');
    const id = sanitizeId(`${attDate}__${student.classCode}__${student.nis}`);
    try {
      await supabaseApi.markAttendance({
        id,
        date: attDate,
        classCode: student.classCode,
        subjectCode: subjCode,
        studentNis: student.nis,
        studentName: student.name,
        status,
        note: '',
        recordedByUid: currentUid,
        teacherNip: teacher.nip,
      });
      await onDataChanged();
      if (status === 'Hadir') {
        showNotice(
          `Keikutsertaan ${student.name} tercatat (+${LMS_PARTICIPATION_REWARD_POINTS} point reward LMS).`
        );
      } else {
        showNotice(`Status keikutsertaan ${student.name} diperbarui.`);
      }
    } catch (error) {
      showNotice(
        error instanceof Error
          ? error.message
          : 'Gagal menyimpan keikutsertaan pembelajaran LMS.'
      );
    }
  };

  const handleGiveReward = async (sub: Submission) => {
    const draft = rewardDrafts[sub.id] ?? {
      points: sub.rewardPoints,
      feedback: sub.teacherFeedback ?? '',
    };
    try {
      await supabaseApi.giveReward({
        id: sub.id,
        rewardPoints: Math.max(0, Math.min(1000, Number(draft.points) || 0)),
        teacherFeedback: clampText(draft.feedback, 500),
      });
      await onDataChanged();
      showNotice(`Point reward untuk ${sub.studentName} berhasil dikirim ke beranda siswa.`);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : 'Gagal mengirim point reward.');
    }
  };

  const submittedStudentNisSet = new Set(taskSubmissions.map((s) => s.studentNis));
  const pendingStudents = taskClassStudents.filter(
    (st) => !submittedStudentNisSet.has(st.nis)
  );

  const allTaughtTargetsSelected =
    taughtClasses.length > 0 && targetClassCodes.length === taughtClasses.length;

  const activeFilterLabel =
    classFilter === 'ALL'
      ? `Semua Kelas (${taughtClasses.length})`
      : classNameMap.get(classFilter) || classFilter;

  const exportAttendance = (format: 'excel' | 'pdf') => {
    const statusLabel = (st?: AttendanceStatus) =>
      st === 'Hadir' ? 'Ikut Serta' : st === 'Alpha' ? 'Tidak Ikut' : st ?? 'Belum Diisi';
    const ordered = [...filteredStudents].sort((a, b) => {
      if (!attSortKey) return 0;
      let cmp = 0;
      if (attSortKey === 'nis') {
        cmp = a.nis.localeCompare(b.nis, 'id', { numeric: true });
      } else if (attSortKey === 'name') {
        cmp = a.name.localeCompare(b.name, 'id', { sensitivity: 'base' });
      } else if (attSortKey === 'class') {
        cmp = (classNameMap.get(a.classCode) || a.classCode).localeCompare(
          classNameMap.get(b.classCode) || b.classCode,
          'id'
        );
      } else if (attSortKey === 'status') {
        cmp = statusLabel(todayAttendanceMap.get(a.nis)?.status).localeCompare(
          statusLabel(todayAttendanceMap.get(b.nis)?.status),
          'id'
        );
      } else {
        const ha = filteredAttendance.filter((r) => r.studentNis === a.nis && r.status === 'Hadir').length;
        const hb = filteredAttendance.filter((r) => r.studentNis === b.nis && r.status === 'Hadir').length;
        cmp = ha - hb;
      }
      return attSortDir === 'asc' ? cmp : -cmp;
    });
    const rows = ordered.map((st) => {
      const rec = todayAttendanceMap.get(st.nis);
      const totalRec = filteredAttendance.filter((a) => a.studentNis === st.nis);
      const aktifCount = totalRec.filter((a) => a.status === 'Hadir').length;
      const lmsPoints = aktifCount * LMS_PARTICIPATION_REWARD_POINTS;
      const quizPoints = filteredSubmissions
        .filter((s) => s.studentNis === st.nis)
        .reduce((acc, s) => acc + (s.autoScore || 0), 0);
      const teacherPoints = filteredSubmissions
        .filter((s) => s.studentNis === st.nis)
        .reduce((acc, s) => acc + (s.rewardPoints || 0), 0);
      return {
        nis: st.nis,
        name: st.name,
        className: classNameMap.get(st.classCode) || st.classCode,
        statusToday: statusLabel(rec?.status),
        totalAktif: aktifCount,
        totalPertemuan: totalRec.length,
        lmsPoints,
        quizPoints,
        teacherPoints,
        totalAkumulasi: lmsPoints + quizPoints + teacherPoints,
      };
    });
    const slug = classFilter === 'ALL' ? 'semua-kelas' : classFilter;
    if (format === 'excel') {
      exportToExcel(
        rows,
        [
          { header: 'NIS', accessor: (r) => r.nis },
          { header: 'Nama Siswa', accessor: (r) => r.name },
          { header: 'Kelas', accessor: (r) => r.className },
          { header: `Keikutsertaan (${attDate})`, accessor: (r) => r.statusToday },
          { header: 'Total Sesi Ikut Serta', accessor: (r) => r.totalAktif },
          { header: 'Total Sesi Dicatat', accessor: (r) => r.totalPertemuan },
          { header: `Poin Keaktifan LMS (+${LMS_PARTICIPATION_REWARD_POINTS}/sesi)`, accessor: (r) => r.lmsPoints },
          { header: 'Poin Kuis Otomatis', accessor: (r) => r.quizPoints },
          { header: 'Poin dari Guru', accessor: (r) => r.teacherPoints },
          { header: 'Total Akumulasi Poin', accessor: (r) => r.totalAkumulasi },
        ],
        'Keikutsertaan LMS',
        `rekap-keikutsertaan-lms-${slug}-${attDate}`
      );
    } else {
      void exportToPdf(
        rows,
        [
          { header: 'NIS', accessor: (r) => r.nis },
          { header: 'Nama Siswa', accessor: (r) => r.name },
          { header: 'Kelas', accessor: (r) => r.className },
          { header: `Status (${attDate})`, accessor: (r) => r.statusToday },
          { header: 'Sesi Ikut Serta', accessor: (r) => `${r.totalAktif}/${r.totalPertemuan}` },
          { header: 'Poin LMS', accessor: (r) => r.lmsPoints },
          { header: 'Poin Kuis', accessor: (r) => r.quizPoints },
          { header: 'Poin Guru', accessor: (r) => r.teacherPoints },
          { header: 'Total Poin', accessor: (r) => r.totalAkumulasi },
        ],
        `Rekap Keikutsertaan Pembelajaran LMS (${activeFilterLabel} - ${attDate})`,
        `rekap-keikutsertaan-lms-${slug}-${attDate}`,
        institution
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Active Taught Classes Strip + Filter */}
      <div className="surface-3d rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <p className="text-xs font-semibold text-blue-700">
            Kelas yang Diampu ({taughtClasses.length} Kelas) · {teacher.name} {teacher.title}
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {taughtClasses.map((cls) => (
              <span
                key={cls.code}
                className="px-2.5 py-1 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-800"
              >
                {cls.name} ({cls.code})
              </span>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            NIP {teacher.nip} · Menampilkan {filteredStudents.length} siswa dari {activeFilterLabel}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {taughtClasses.length > 1 && (
            <select
              aria-label="Filter Kelas"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
            >
              <option value="ALL">Semua Kelas Diampu ({taughtClasses.length})</option>
              {taughtClasses.map((cls) => (
                <option key={cls.code} value={cls.code}>
                  {cls.name} ({cls.code})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => {
              setDraftClassCodes(taughtClassCodes);
              setShowManageClasses(true);
            }}
            className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Settings2 className="w-4 h-4 text-blue-700" />
            <span>Kelola Kelas yang Diampu</span>
          </button>
        </div>
      </div>

      {toast && (
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* === BERANDA GURU & REKAPITULASI KEAKTIFAN === */}
      {activeSection === 'overview' && (
        <div className="space-y-6">
          {/* 4-Card KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="surface-3d rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-2">
                <span>Kelas yang Diampu</span>
                <School className="w-4 h-4 text-blue-700" />
              </div>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {taughtClasses.length}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Otomatis terhubung ke daftar siswa
              </p>
            </div>
            <div className="surface-3d rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-2">
                <span>Total Siswa Diampu</span>
                <Users className="w-4 h-4 text-blue-700" />
              </div>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {filteredStudents.length}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">{activeFilterLabel}</p>
            </div>
            <div className="surface-3d rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-2">
                <span>Siswa Aktif LMS</span>
                <TrendingUp className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-bold text-emerald-700 font-mono tabular-nums">
                {activeStudentsCount} / {filteredStudents.length}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Aktif merespon materi atau ikut sesi LMS
              </p>
            </div>
            <div className="surface-3d rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-2">
                <span>Respon & Tugas Masuk</span>
                <MessageSquareText className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {filteredSubmissions.length}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Dari {filteredContents.length} materi & kuis
              </p>
            </div>
          </div>

          {/* Taught Classes Cards */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Daftar Kelas yang Diampu
              </h3>
              <button
                type="button"
                onClick={() => onNavigateSection('contents')}
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                Kelola Materi & Kuis →
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {classActivityRecap.map((item) => {
                const isFocused = classFilter === item.code;
                return (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => setClassFilter(isFocused ? 'ALL' : item.code)}
                    className={`surface-3d rounded-2xl p-5 text-left transition-all ${
                      isFocused ? 'ring-2 ring-blue-600 bg-blue-50/40' : 'hover:border-blue-400'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-mono font-semibold text-blue-700">
                          {item.code}
                        </p>
                        <h4 className="text-lg font-bold text-slate-900 mt-0.5">
                          {item.name}
                        </h4>
                        <p className="text-xs text-slate-500">{item.levelName}</p>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-700 font-mono">
                        {item.activeRate}% Aktif
                      </span>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-200 grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="text-slate-500 block">Siswa</span>
                        <strong className="font-mono text-slate-900">{item.totalStudents}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Aktif</span>
                        <strong className="font-mono text-emerald-700">{item.activeStudents}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Respon</span>
                        <strong className="font-mono text-blue-700">{item.totalResponses}</strong>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Feed: Siswa Aktif Mengerjakan & Merespon + Rekap Keaktifan Kelas */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Active Student Responses Feed */}
            <div className="lg:col-span-7 surface-3d rounded-2xl overflow-hidden bg-white">
              <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <MessageSquareText className="w-4 h-4 text-blue-700" />
                    <span>Siswa Aktif Mengerjakan & Merespon</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Otomatis terisi saat siswa mengirim respon materi, tugas, atau kuis.
                  </p>
                </div>
                <span className="text-xs font-mono font-semibold text-blue-700">
                  {recentResponses.length} Terbaru
                </span>
              </div>
              {recentResponses.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Belum ada siswa yang mengirim respon atau tugas pada filter kelas ini.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
                  {recentResponses.map((sub) => (
                    <div key={sub.id} className="p-4 hover:bg-slate-50 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-bold text-sm text-slate-900 truncate">
                            {sub.studentName}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-[11px] font-mono text-slate-700">
                            {classNameMap.get(sub.classCode) || sub.classCode}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-500 font-mono">
                          {sub.submittedAt
                            ? formatIndonesianDateTime(String(sub.submittedAt))
                            : '-'}
                        </span>
                      </div>
                      <p className="text-xs text-blue-700 font-semibold">
                        {sub.contentTitle} · {CONTENT_TYPE_LABELS[sub.contentType] || sub.contentType}
                      </p>
                      {sub.answerNote && (
                        <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 line-clamp-2">
                          “{sub.answerNote}”
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500 pt-0.5">
                        {(sub.contentType === 'quiz' || sub.autoScore > 0) && (
                          <span>
                            Poin Kuis: <strong className="text-indigo-700">+{sub.autoScore}</strong>
                          </span>
                        )}
                        <span>
                          Poin Guru: <strong className="text-blue-700">+{sub.rewardPoints}</strong>
                        </span>
                        <span className="text-emerald-700 font-sans font-semibold">
                          • Keaktifan LMS (+{LMS_PARTICIPATION_REWARD_POINTS} poin/sesi)
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Rekapitulasi Keaktifan Kelas */}
            <div className="lg:col-span-5 surface-3d rounded-2xl overflow-hidden bg-white">
              <div className="p-4 sm:p-5 border-b border-slate-200">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                  <span>Rekapitulasi Keaktifan Kelas</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Perbandingan keaktifan siswa dan respon antar kelas yang diampu.
                </p>
              </div>
              <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="py-3 px-4">Kelas</th>
                      <th className="py-3 px-3 text-right">Aktif</th>
                      <th className="py-3 px-3 text-right">Respon</th>
                      <th className="py-3 px-4 text-right">Rata-rata Poin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {classActivityRecap.map((row) => (
                      <tr key={row.code} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <p className="font-bold text-slate-900">{row.name}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {row.totalStudents} siswa · {row.totalContents} materi
                          </p>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          <span className="font-bold text-emerald-700">
                            {row.activeRate}%
                          </span>
                          <span className="block text-[11px] text-slate-500">
                            {row.activeStudents}/{row.totalStudents}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold text-blue-700 tabular-nums">
                          {row.totalResponses}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 tabular-nums">
                          {row.avgPoints}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Rekapitulasi Siswa Paling Aktif & Patuh Instruksi */}
          <MasterDataTable<(typeof studentActivityRows)[number]>
            title="Rekapitulasi Keaktifan Siswa & Kepatuhan Tugas"
            subtitle="Peringkat siswa yang selalu mengikuti perintah guru berdasarkan jumlah respon materi/tugas, sesi keikutsertaan LMS, dan akumulasi poin."
            rows={studentActivityRows}
            getRowId={(r) => r.nis}
            institution={institution}
            exportFileName={`rekap-keaktifan-siswa-${classFilter === 'ALL' ? 'semua-kelas' : classFilter}`}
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
                key: 'className',
                header: 'Kelas',
                render: (r) => r.className,
                exportValue: (r) => r.className,
                searchValue: (r) => `${r.className} ${r.classCode}`,
              },
              {
                key: 'responseCount',
                header: 'Respon / Tugas',
                render: (r) => (
                  <span className="font-mono tabular-nums font-semibold text-blue-700">
                    {r.responseCount} / {r.totalClassContents} ({r.responseRate}%)
                  </span>
                ),
                exportValue: (r) => `${r.responseCount}/${r.totalClassContents} (${r.responseRate}%)`,
                searchValue: (r) => String(r.responseCount),
              },
              {
                key: 'lmsSessions',
                header: 'Sesi LMS',
                render: (r) => (
                  <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                    {r.lmsSessions} (+{r.lmsPoints})
                  </span>
                ),
                exportValue: (r) => `${r.lmsSessions} sesi (+${r.lmsPoints})`,
                searchValue: (r) => String(r.lmsSessions),
              },
              {
                key: 'totalPoints',
                header: 'Total Akumulasi Poin',
                render: (r) => (
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    {r.totalPoints}
                  </span>
                ),
                exportValue: (r) => String(r.totalPoints),
                searchValue: (r) => String(r.totalPoints),
              },
              {
                key: 'statusLabel',
                header: 'Status Keaktifan',
                render: (r) => (
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${
                      r.statusLabel === 'Sangat Aktif'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : r.statusLabel === 'Aktif'
                          ? 'bg-blue-50 text-blue-700 border border-blue-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                    }`}
                  >
                    {r.statusLabel}
                  </span>
                ),
                exportValue: (r) => r.statusLabel,
                searchValue: (r) => r.statusLabel,
              },
            ]}
          />

          {/* Daftar Anggota Kelas / Siswa yang Diampu */}
          <MasterDataTable<Student>
            title={`Daftar Anggota Kelas / Siswa yang Diampu (${activeFilterLabel})`}
            subtitle="Otomatis menampilkan seluruh siswa dari kelas-kelas yang telah Anda pilih."
            rows={filteredStudents}
            getRowId={(r) => r.nis}
            institution={institution}
            exportFileName={`daftar-siswa-ampu-${classFilter === 'ALL' ? 'semua' : classFilter}`}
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
                key: 'classCode',
                header: 'Kelas',
                render: (r) => (
                  <span className="font-medium text-slate-700">
                    {classNameMap.get(r.classCode) || r.className || r.classCode}
                  </span>
                ),
                exportValue: (r) => classNameMap.get(r.classCode) || r.className || r.classCode,
                searchValue: (r) => `${r.classCode} ${r.className}`,
              },
              {
                key: 'gender',
                header: 'Jenis Kelamin',
                render: (r) => (r.gender === 'L' ? 'Laki-laki' : 'Perempuan'),
                exportValue: (r) => (r.gender === 'L' ? 'Laki-laki' : 'Perempuan'),
                searchValue: (r) => (r.gender === 'L' ? 'Laki-laki' : 'Perempuan'),
              },
            ]}
          />
        </div>
      )}

      {/* === MATERI & KUIS === */}
      {activeSection === 'contents' && (
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                Materi Pembelajaran & Kuis ({activeFilterLabel})
              </h3>
              <p className="text-xs text-slate-500">
                Unggah materi/kuis dengan hari/tanggal, jenis, batas waktu pengerjaan, serta pilih untuk kelas mana saja. Hapus materi kapan saja jika tidak layak ditampilkan.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setTargetClassCodes(classFilter === 'ALL' ? taughtClassCodes : [classFilter]);
                setAssignedDate(todayStr);
                setShowContentForm((v) => !v);
              }}
              className="btn-3d-primary px-4 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap self-start sm:self-auto"
            >
              <Plus className="w-4 h-4" />
              <span>{showContentForm ? 'Tutup Form Unggah' : 'Unggah Materi / Kuis Baru'}</span>
            </button>
          </div>

          {showContentForm && (
            <form
              onSubmit={handleCreateContent}
              className="surface-3d rounded-2xl p-6 space-y-5"
            >
              {/* Jenis Tugas / Materi */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-2">
                  Jenis Tugas / Materi
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    { id: 'article' as ContentType, label: 'Artikel', icon: FileText },
                    { id: 'video' as ContentType, label: 'Video', icon: Video },
                    { id: 'pdf' as ContentType, label: 'Dokumen PDF', icon: BookOpen },
                    { id: 'quiz' as ContentType, label: 'Kuis Interaktif', icon: HelpCircle },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = contentType === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setContentType(opt.id)}
                        className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-blue-50 border-blue-600 text-blue-700'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Judul & Mapel */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Judul Materi / Kuis
                  </label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Contoh: Persamaan Kuadrat & Penerapannya"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mata Pelajaran
                  </label>
                  <select
                    required
                    value={subjectCode}
                    onChange={(e) => setSubjectCode(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  >
                    {subjects.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Hari/Tanggal Pemberian & Batasan Waktu Pengerjaan */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Hari / Tanggal Materi Diberikan
                  </label>
                  <input
                    type="date"
                    required
                    value={assignedDate}
                    onChange={(e) => setAssignedDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-mono bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Ditampilkan sebagai: {formatIndonesianDate(assignedDate)}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Batasan Waktu Tugas Dikerjakan (Tanggal & Jam)
                  </label>
                  <input
                    type="datetime-local"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-mono bg-white focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    {dueDate
                      ? `Otomatis nonaktif (disable) bagi siswa setelah ${formatIndonesianDateTime(dueDate)}`
                      : 'Kosongkan jika tidak ada batas waktu penutupan.'}
                  </p>
                </div>
              </div>

              {/* Target Kelas Multi-Checkbox */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800">
                    Untuk Kelas Berapa Saja? ({targetClassCodes.length} Kelas Dipilih)
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setTargetClassCodes(
                        allTaughtTargetsSelected ? [] : taughtClasses.map((c) => c.code)
                      )
                    }
                    className="text-xs font-semibold text-blue-700 hover:underline inline-flex items-center gap-1"
                  >
                    {allTaughtTargetsSelected ? (
                      <CheckSquare className="w-3.5 h-3.5" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                    <span>{allTaughtTargetsSelected ? 'Kosongkan' : 'Pilih Semua Kelas'}</span>
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {taughtClasses.map((cls) => {
                    const checked = targetClassCodes.includes(cls.code);
                    return (
                      <label
                        key={cls.code}
                        className={`px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer inline-flex items-center gap-2 transition-colors ${
                          checked
                            ? 'bg-blue-600 text-white border-blue-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTargetClass(cls.code)}
                          className="accent-white"
                        />
                        <span>
                          {cls.name} ({cls.code})
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Ringkasan / Instruksi Singkat
                </label>
                <input
                  type="text"
                  required
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Jelaskan tujuan belajar atau instruksi tugas secara singkat..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />
              </div>

              {contentType === 'article' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Isi Artikel Pembelajaran
                  </label>
                  <textarea
                    rows={6}
                    required
                    value={articleBody}
                    onChange={(e) => setArticleBody(e.target.value)}
                    placeholder="Tulis materi artikel pembelajaran lengkap di sini..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                  />
                </div>
              )}

              {contentType === 'video' && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tautan Video (YouTube / URL MP4)
                    </label>
                    <input
                      type="url"
                      required
                      value={mediaUrl}
                      onChange={(e) => setMediaUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Catatan Pendamping Video (Opsional)
                    </label>
                    <textarea
                      rows={3}
                      value={articleBody}
                      onChange={(e) => setArticleBody(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {contentType === 'pdf' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Unggah File PDF (Maks 250 KB)
                    </label>
                    <input
                      type="file"
                      accept="application/pdf"
                      onChange={(e) => void handlePdfUpload(e.target.files?.[0])}
                      className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border file:border-slate-300 file:text-xs file:font-semibold file:bg-white"
                    />
                    {fileName && (
                      <p className="text-xs text-emerald-700 mt-1">
                        File siap: {fileName}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Atau Tempel Tautan URL PDF
                    </label>
                    <input
                      type="text"
                      value={mediaUrl.startsWith('data:') ? '' : mediaUrl}
                      onChange={(e) => {
                        setMediaUrl(e.target.value);
                        setFileName('Dokumen PDF Eksternal');
                      }}
                      placeholder="https://.../modul.pdf"
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {contentType === 'quiz' && (
                <CbtQuizBuilder
                  quizTitle={title}
                  questions={quizQuestions}
                  shuffleQuestions={shuffleQuestions}
                  shuffleOptions={shuffleOptions}
                  onChangeQuestions={setQuizQuestions}
                  onChangeShuffleQuestions={setShuffleQuestions}
                  onChangeShuffleOptions={setShuffleOptions}
                />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 items-center">
                {contentType === 'quiz' ? (
                  <p className="sm:col-span-2 text-xs text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-xl px-3.5 py-2.5">
                    Poin kuis otomatis dihitung dari <strong>jumlah jawaban yang benar</strong> (1 poin per jawaban/pasangan yang sesuai kunci). Guru tetap dapat menambahkan poin reward secara manual setelah siswa mengumpulkan.
                  </p>
                ) : (
                  <>
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={isAssignment}
                        onChange={(e) => setIsAssignment(e.target.checked)}
                      />
                      <span>Tandai sebagai Tugas Wajib (muncul di tab Tugas Siswa)</span>
                    </label>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Maksimal Point Reward Bonus
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        value={maxPoints}
                        onChange={(e) => setMaxPoints(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowContentForm(false)}
                  className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingContent || targetClassCodes.length === 0}
                  className="btn-3d-primary px-5 py-2 rounded-xl text-xs font-semibold disabled:opacity-60"
                >
                  {savingContent
                    ? 'Mengunggah...'
                    : `Publikasikan ke ${targetClassCodes.length} Kelas`}
                </button>
              </div>
            </form>
          )}

          {/* Published Content Cards */}
          {filteredContents.length === 0 ? (
            <div className="surface-3d rounded-2xl p-10 text-center text-sm text-slate-600">
              Belum ada materi atau kuis yang diunggah untuk {activeFilterLabel}.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {filteredContents.map((item) => {
                const expired = isContentExpired(item.dueDate);
                const respCount = submissionCountByContentId.get(item.id) ?? 0;
                const totalInClass = taughtStudents.filter(
                  (s) => s.classCode === item.classCode
                ).length;
                return (
                  <div
                    key={item.id}
                    className={`surface-3d rounded-2xl p-5 flex flex-col justify-between gap-4 ${
                      expired ? 'border-rose-200 bg-rose-50/20' : ''
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-700 font-semibold">
                            {classNameMap.get(item.classCode) || item.classCode}
                          </span>
                          <span className="text-slate-600 font-medium">
                            {item.subjectName} · {getContentCountLabel(item)}
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold inline-flex items-center gap-1 ${
                            expired
                              ? 'bg-rose-100 text-rose-700 border border-rose-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {expired && <Lock className="w-3 h-3" />}
                          <span>{expired ? 'Lewat Batas Waktu' : 'Aktif'}</span>
                        </span>
                      </div>

                      <h4 className="text-base font-bold text-slate-900">
                        {item.title}
                      </h4>
                      <p className="text-xs text-slate-600 line-clamp-2">
                        {item.summary}
                      </p>

                      {item.type === 'quiz' && (item.quizQuestions?.length ?? 0) > 0 && (() => {
                        const tc = countQuestionsByType(item.quizQuestions ?? []);
                        return (
                          <div className="flex flex-wrap gap-1.5 text-[11px] font-mono text-slate-600">
                            {tc.pg > 0 && <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700">PG: {tc.pg}</span>}
                            {tc.mcma > 0 && <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">MCMA: {tc.mcma}</span>}
                            {tc.uraian > 0 && <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800">Uraian: {tc.uraian}</span>}
                            {tc.menjodohkan > 0 && <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700">Menjodohkan: {tc.menjodohkan}</span>}
                          </div>
                        );
                      })()}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-[11px] text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{formatIndonesianDate(item.assignedDate || item.createdAt)}</span>
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 font-mono ${
                            expired ? 'text-rose-700 font-semibold' : ''
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{formatIndonesianDateTime(item.dueDate)}</span>
                        </span>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3 text-xs">
                      <span className="text-slate-600">
                        Respon: <strong className="font-mono text-blue-700">{respCount}/{totalInClass}</strong> siswa ·{' '}
                        {item.type === 'quiz'
                          ? `Kuis (${item.quizQuestions?.length ?? 0} soal · 1 poin/benar)`
                          : item.isAssignment
                            ? `Tugas (maks ${item.maxPoints} poin)`
                            : 'Materi & Respon'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setContentToDelete(item)}
                        className="px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                        title="Hapus Materi"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* === KEIKUTSERTAAN PEMBELAJARAN LMS (+20 POIN) === */}
      {activeSection === 'attendance' && (
        <div className="space-y-6">
          <div className="surface-3d rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                Keikutsertaan dalam Pembelajaran LMS
              </h3>
              <p className="text-xs text-slate-500">
                Catat keikutsertaan siswa dalam LMS ({activeFilterLabel}). Siswa yang aktif merespon materi atau mengerjakan kuis juga otomatis tercatat <strong>Ikut Serta</strong> dan mendapat <strong>+{LMS_PARTICIPATION_REWARD_POINTS} point reward</strong> yang terakumulasi otomatis dengan poin yang Anda inputkan.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono bg-white"
              />
              <select
                value={attSubject}
                onChange={(e) => setAttSubject(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
              >
                {subjects.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => exportAttendance('excel')}
                className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>Ekspor Excel</span>
              </button>
              <button
                type="button"
                onClick={() => exportAttendance('pdf')}
                className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <FileText className="w-4 h-4 text-red-600" />
                <span>Ekspor PDF</span>
              </button>
            </div>
          </div>

          <div className="surface-3d rounded-2xl overflow-hidden bg-white">
            <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
                  <tr>
                    {(
                      [
                        { key: 'nis', label: 'NIS', align: 'left' },
                        { key: 'name', label: 'Nama Siswa', align: 'left' },
                        { key: 'class', label: 'Kelas', align: 'left' },
                        { key: 'status', label: `Keikutsertaan LMS (${attDate})`, align: 'left' },
                        { key: 'hadir', label: 'Poin LMS & Akumulasi', align: 'right' },
                      ] as const
                    ).map((col) => {
                      const active = attSortKey === col.key;
                      return (
                        <th
                          key={col.key}
                          className={`py-3 px-4 text-xs font-semibold text-slate-600 whitespace-nowrap ${
                            col.align === 'right' ? 'text-right' : 'text-left'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (attSortKey !== col.key) {
                                setAttSortKey(col.key);
                                setAttSortDir('asc');
                              } else if (attSortDir === 'asc') {
                                setAttSortDir('desc');
                              } else {
                                setAttSortKey(null);
                                setAttSortDir('asc');
                              }
                            }}
                            className={`inline-flex items-center gap-1.5 hover:text-blue-700 transition-colors ${
                              active ? 'text-blue-700 font-bold' : ''
                            }`}
                          >
                            <span>{col.label}</span>
                            {active ? (
                              attSortDir === 'asc' ? (
                                <ArrowUp className="w-3.5 h-3.5" />
                              ) : (
                                <ArrowDown className="w-3.5 h-3.5" />
                              )
                            ) : (
                              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                            )}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {[...filteredStudents]
                    .sort((a, b) => {
                      if (!attSortKey) return 0;
                      let cmp = 0;
                      if (attSortKey === 'nis') {
                        cmp = a.nis.localeCompare(b.nis, 'id', { numeric: true });
                      } else if (attSortKey === 'name') {
                        cmp = a.name.localeCompare(b.name, 'id', { sensitivity: 'base' });
                      } else if (attSortKey === 'class') {
                        cmp = (classNameMap.get(a.classCode) || a.classCode).localeCompare(
                          classNameMap.get(b.classCode) || b.classCode,
                          'id'
                        );
                      } else if (attSortKey === 'status') {
                        const sa = todayAttendanceMap.get(a.nis)?.status ?? 'Belum Diisi';
                        const sb = todayAttendanceMap.get(b.nis)?.status ?? 'Belum Diisi';
                        cmp = sa.localeCompare(sb, 'id');
                      } else {
                        const ha = filteredAttendance.filter((r) => r.studentNis === a.nis && r.status === 'Hadir').length;
                        const hb = filteredAttendance.filter((r) => r.studentNis === b.nis && r.status === 'Hadir').length;
                        cmp = ha - hb;
                      }
                      return attSortDir === 'asc' ? cmp : -cmp;
                    })
                    .map((st) => {
                      const currentStatus = todayAttendanceMap.get(st.nis)?.status;
                      const studentHistory = filteredAttendance.filter(
                        (a) => a.studentNis === st.nis
                      );
                      const aktifTotal = studentHistory.filter(
                        (a) => a.status === 'Hadir'
                      ).length;
                      const lmsPoints = aktifTotal * LMS_PARTICIPATION_REWARD_POINTS;
                      const quizPoints = filteredSubmissions
                        .filter((s) => s.studentNis === st.nis)
                        .reduce((acc, s) => acc + (s.autoScore || 0), 0);
                      const teacherPoints = filteredSubmissions
                        .filter((s) => s.studentNis === st.nis)
                        .reduce((acc, s) => acc + (s.rewardPoints || 0), 0);
                      const statusButtonLabels: Record<AttendanceStatus, string> = {
                        Hadir: `Ikut Serta (+${LMS_PARTICIPATION_REWARD_POINTS})`,
                        Izin: 'Izin',
                        Sakit: 'Sakit',
                        Alpha: 'Tidak Ikut',
                      };
                      return (
                        <tr key={st.nis} className="hover:bg-slate-50">
                          <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums">
                            {st.nis}
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900">
                            {st.name}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                            {classNameMap.get(st.classCode) || st.classCode}
                          </td>
                          <td className="py-3 px-4">
                            <div className="inline-flex flex-wrap gap-1.5">
                              {(['Hadir', 'Izin', 'Sakit', 'Alpha'] as AttendanceStatus[]).map(
                                (statusOption) => {
                                  const isSelected = currentStatus === statusOption;
                                  const activeStyle =
                                    statusOption === 'Hadir'
                                      ? 'bg-emerald-600 text-white border-emerald-700'
                                      : statusOption === 'Izin'
                                        ? 'bg-blue-600 text-white border-blue-700'
                                        : statusOption === 'Sakit'
                                          ? 'bg-amber-600 text-white border-amber-700'
                                          : 'bg-red-600 text-white border-red-700';
                                  return (
                                    <button
                                      key={statusOption}
                                      type="button"
                                      onClick={() => void handleMarkAttendance(st, statusOption)}
                                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                                        isSelected
                                          ? activeStyle
                                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                                      }`}
                                    >
                                      {statusButtonLabels[statusOption]}
                                    </button>
                                  );
                                }
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                            <div className="font-bold text-emerald-700">
                              +{lmsPoints} Poin LMS ({aktifTotal}/{studentHistory.length} sesi)
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Kuis: +{quizPoints} · Guru: +{teacherPoints} · Total:{' '}
                              <strong className="text-blue-700">
                                {lmsPoints + quizPoints + teacherPoints}
                              </strong>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* === TUGAS, RESPON & POINT REWARD === */}
      {activeSection === 'grading' && (
        <div className="space-y-6">
          <div className="surface-3d rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                Rekapitulasi Tugas, Respon Materi & Point Reward
              </h3>
              <p className="text-xs text-slate-500">
                Pantau siswa yang sudah atau belum merespon/mengerjakan serta kirimkan point reward otomatis ke beranda siswa.
              </p>
            </div>
            <select
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold bg-white min-w-[260px]"
            >
              {assignmentContents.length === 0 ? (
                <option value="">Belum ada tugas/kuis/respon</option>
              ) : (
                assignmentContents.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{classNameMap.get(t.classCode) || t.classCode}] {t.title} ({CONTENT_TYPE_LABELS[t.type]})
                  </option>
                ))
              )}
            </select>
          </div>

          {!selectedTask ? (
            <div className="surface-3d rounded-2xl p-10 text-center text-sm text-slate-600">
              Belum ada tugas, kuis, atau respon materi yang tersedia pada {activeFilterLabel}.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Sudah Mengerjakan / Merespon */}
              <div className="lg:col-span-8 surface-3d rounded-2xl overflow-hidden bg-white">
                <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">
                      Sudah Mengerjakan / Merespon ({taskSubmissions.length} Siswa)
                    </h4>
                    <p className="text-[11px] text-slate-500">
                      Kelas {classNameMap.get(selectedTask.classCode) || selectedTask.classCode} · Batas Waktu:{' '}
                      {formatIndonesianDateTime(selectedTask.dueDate)}
                    </p>
                  </div>
                  <span className="text-xs font-mono text-emerald-700 font-semibold">
                    {selectedTask.type === 'quiz'
                      ? 'Otomatis: 1 poin / jawaban benar'
                      : `Maks Reward: ${selectedTask.maxPoints} poin`}
                  </span>
                </div>
                {taskSubmissions.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Belum ada siswa yang mengumpulkan tugas atau respon untuk materi ini.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
                    {taskSubmissions.map((sub) => {
                      const draft = rewardDrafts[sub.id] ?? {
                        points: sub.rewardPoints,
                        feedback: sub.teacherFeedback ?? '',
                      };
                      return (
                        <div key={sub.id} className="p-4 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-bold text-slate-900">
                                {sub.studentName}
                              </p>
                              <p className="text-xs font-mono text-slate-500">
                                NIS: {sub.studentNis}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {(sub.contentType === 'quiz' || sub.autoScore > 0) && (
                                <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 text-[11px] font-mono font-semibold">
                                  Poin Kuis: +{sub.autoScore} ({sub.autoScore} benar)
                                </span>
                              )}
                              <span className="text-xs font-semibold text-emerald-700">
                                {sub.status === 'graded'
                                  ? `Reward Tersimpan: +${sub.rewardPoints} Poin`
                                  : 'Menunggu Point Reward'}
                              </span>
                            </div>
                          </div>

                          {sub.answerNote && (
                            <p className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-xl p-3 whitespace-pre-line">
                              {sub.answerNote}
                            </p>
                          )}

                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                            <input
                              type="number"
                              min={0}
                              max={1000}
                              value={draft.points}
                              onChange={(e) =>
                                setRewardDrafts((prev) => ({
                                  ...prev,
                                  [sub.id]: {
                                    ...draft,
                                    points: Number(e.target.value),
                                  },
                                }))
                              }
                              placeholder="Point Reward"
                              className="w-full sm:w-32 px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono"
                            />
                            <input
                              type="text"
                              value={draft.feedback}
                              onChange={(e) =>
                                setRewardDrafts((prev) => ({
                                  ...prev,
                                  [sub.id]: {
                                    ...draft,
                                    feedback: e.target.value,
                                  },
                                }))
                              }
                              placeholder="Catatan / apresiasi untuk beranda siswa..."
                              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => void handleGiveReward(sub)}
                              className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                            >
                              <Award className="w-3.5 h-3.5" />
                              <span>Kirim Reward</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Belum Mengerjakan */}
              <div className="lg:col-span-4 surface-3d rounded-2xl overflow-hidden bg-white">
                <div className="p-4 border-b border-slate-200">
                  <h4 className="text-sm font-bold text-slate-900">
                    Belum Mengerjakan ({pendingStudents.length} Siswa)
                  </h4>
                </div>
                {pendingStudents.length === 0 ? (
                  <div className="p-8 text-center text-xs text-emerald-700 font-semibold">
                    Seluruh siswa di kelas ini sudah merespon / mengerjakan.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
                    {pendingStudents.map((st) => (
                      <li key={st.nis} className="p-3.5 flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-slate-900">{st.name}</p>
                          <p className="text-xs font-mono text-slate-500">{st.nis}</p>
                        </div>
                        <span className="text-xs text-amber-700 font-medium">
                          Belum Respon
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* === Modal: Kelola Kelas yang Diampu === */}
      {showManageClasses && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="surface-3d rounded-3xl max-w-4xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Kelola Kelas yang Diampu
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Pilih atau ubah kelas mana saja yang Anda ajar. Seluruh data anggota siswa, materi, dan rekap keaktifan akan menyesuaikan otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowManageClasses(false)}
                className="p-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {renderClassPickerBody()}

            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setShowManageClasses(false)}
                className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={draftClassCodes.length === 0}
                onClick={handleSaveTaughtClasses}
                className="btn-3d-primary px-5 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
              >
                Simpan Kelas ({draftClassCodes.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === Modal: Konfirmasi Hapus Materi (No window.confirm in iframe) === */}
      {contentToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="surface-3d rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Hapus Materi / Kuis?
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Materi <strong>“{contentToDelete.title}”</strong> untuk kelas{' '}
                  <strong>{classNameMap.get(contentToDelete.classCode) || contentToDelete.classCode}</strong>{' '}
                  akan dihapus secara permanen dan tidak lagi tampil di beranda siswa.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={deletingContent}
                onClick={() => setContentToDelete(null)}
                className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingContent}
                onClick={() => void handleConfirmDeleteContent()}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-60 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingContent ? 'Menghapus...' : 'Ya, Hapus Materi'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
