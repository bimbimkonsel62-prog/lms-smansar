import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FileText,
  HelpCircle,
  Lock,
  MessageSquareText,
  PlayCircle,
  Send,
  Shuffle,
  Sparkles,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { supabaseApi } from '../lib/supabaseApi';
import {
  OPTION_LETTERS,
  QUIZ_TYPE_LABELS,
  getQuestionType,
  shuffleArraySeeded,
} from '../lib/cbtTemplate';
import {
  LMS_PARTICIPATION_REWARD_POINTS,
  clampText,
  formatIndonesianDate,
  formatIndonesianDateTime,
  isContentExpired,
  type AttendanceRecord,
  type CbtAnswerEntry,
  type ContentType,
  type LearningContent,
  type QuizQuestion,
  type QuizQuestionType,
  type Student,
  type Submission,
} from '../types/lms';

const TYPE_LABELS: Record<ContentType, string> = {
  article: 'Artikel',
  video: 'Video',
  pdf: 'Dokumen PDF',
  quiz: 'Kuis CBT',
};

const CBT_TYPE_BADGE_CLASSES: Record<QuizQuestionType, string> = {
  pg: 'bg-blue-50 border-blue-200 text-blue-700',
  mcma: 'bg-indigo-50 border-indigo-200 text-indigo-700',
  uraian: 'bg-amber-50 border-amber-200 text-amber-800',
  menjodohkan: 'bg-emerald-50 border-emerald-200 text-emerald-700',
};

export type StudentSection = 'home' | 'materials' | 'tasks' | 'grades';

interface StudentWorkspaceProps {
  activeSection: StudentSection;
  onNavigateSection: (sec: StudentSection) => void;
  currentUid: string;
  student: Student;
  contents: LearningContent[];
  submissions: Submission[];
  attendance: AttendanceRecord[];
  onDataChanged: () => Promise<void>;
}

function getYouTubeEmbedUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.hostname.includes('youtube.com')) {
      const vid = parsed.searchParams.get('v');
      return vid ? `https://www.youtube.com/embed/${vid}` : null;
    }
    if (parsed.hostname.includes('youtu.be')) {
      const vid = parsed.pathname.slice(1);
      return vid ? `https://www.youtube.com/embed/${vid}` : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function StudentWorkspace({
  activeSection,
  onNavigateSection,
  currentUid: _currentUid,
  student,
  contents,
  submissions,
  attendance,
  onDataChanged,
}: StudentWorkspaceProps) {
  const [selectedMaterial, setSelectedMaterial] = useState<LearningContent | null>(null);
  const [activeTask, setActiveTask] = useState<LearningContent | null>(null);
  const [quizPgAnswers, setQuizPgAnswers] = useState<Record<string, number>>({});
  const [quizMcmaAnswers, setQuizMcmaAnswers] = useState<Record<string, number[]>>({});
  const [quizTextAnswers, setQuizTextAnswers] = useState<Record<string, string>>({});
  const [quizMatchAnswers, setQuizMatchAnswers] = useState<Record<string, Record<number, string>>>(
    {}
  );
  const [answerNote, setAnswerNote] = useState('');
  const [materialResponse, setMaterialResponse] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittingResponse, setSubmittingResponse] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [gradeSortKey, setGradeSortKey] = useState<
    'title' | 'subject' | 'quiz' | 'reward' | 'feedback' | null
  >(null);
  const [gradeSortDir, setGradeSortDir] = useState<'asc' | 'desc'>('asc');

  const classContents = useMemo(
    () => contents.filter((c) => c.classCode === student.classCode),
    [contents, student.classCode]
  );

  const mySubmissions = useMemo(
    () => submissions.filter((s) => s.studentNis === student.nis),
    [submissions, student.nis]
  );

  const myAttendance = useMemo(
    () => attendance.filter((a) => a.studentNis === student.nis),
    [attendance, student.nis]
  );

  const participationSessionsCount = useMemo(
    () => myAttendance.filter((a) => a.status === 'Hadir').length,
    [myAttendance]
  );

  const participationRewardPoints =
    participationSessionsCount * LMS_PARTICIPATION_REWARD_POINTS;

  const quizAutoPoints = useMemo(
    () => mySubmissions.reduce((acc, s) => acc + (s.autoScore || 0), 0),
    [mySubmissions]
  );

  const taskRewardPoints = useMemo(
    () => mySubmissions.reduce((acc, s) => acc + (s.rewardPoints || 0), 0),
    [mySubmissions]
  );

  const totalAccumulatedPoints = participationRewardPoints + quizAutoPoints + taskRewardPoints;

  const tasksList = useMemo(
    () => classContents.filter((c) => c.isAssignment || c.type === 'quiz'),
    [classContents]
  );

  const submissionByContentId = useMemo(() => {
    const map = new Map<string, Submission>();
    mySubmissions.forEach((s) => map.set(s.contentId, s));
    return map;
  }, [mySubmissions]);

  const recentRewards = useMemo(
    () =>
      mySubmissions.filter(
        (s) =>
          (s.autoScore || 0) > 0 ||
          s.rewardPoints > 0 ||
          (s.teacherFeedback && s.teacherFeedback.length > 0)
      ),
    [mySubmissions]
  );

  const displayQuizQuestions = useMemo<QuizQuestion[]>(() => {
    if (!activeTask || activeTask.type !== 'quiz' || !activeTask.quizQuestions) return [];
    if (activeTask.shuffleQuestions) {
      return shuffleArraySeeded(activeTask.quizQuestions, `${activeTask.id}__${student.nis}`);
    }
    return activeTask.quizQuestions;
  }, [activeTask, student.nis]);

  const isQuestionAnswered = (q: QuizQuestion): boolean => {
    const qType = getQuestionType(q);
    if (qType === 'mcma') {
      return (quizMcmaAnswers[q.id]?.length ?? 0) > 0;
    }
    if (qType === 'uraian') {
      return (quizTextAnswers[q.id] ?? '').trim().length > 0;
    }
    if (qType === 'menjodohkan') {
      const pairs = (q.matchPairs ?? []).filter((p) => p.left.trim().length > 0);
      if (pairs.length === 0) return true;
      const chosen = quizMatchAnswers[q.id] ?? {};
      return pairs.every((_, idx) => Boolean(chosen[idx]?.trim()));
    }
    return quizPgAnswers[q.id] !== undefined && quizPgAnswers[q.id] >= 0;
  };

  const answeredQuizCount = useMemo(
    () => displayQuizQuestions.filter((q) => isQuestionAnswered(q)).length,
    [displayQuizQuestions, quizPgAnswers, quizMcmaAnswers, quizTextAnswers, quizMatchAnswers]
  );

  const hydrateQuizState = (task: LearningContent, sub?: Submission) => {
    const nextPg: Record<string, number> = {};
    const nextMcma: Record<string, number[]> = {};
    const nextText: Record<string, string> = {};
    const nextMatch: Record<string, Record<number, string>> = {};

    if (task.type === 'quiz' && task.quizQuestions && Array.isArray(sub?.answers)) {
      const byId = new Map<string, CbtAnswerEntry>();
      sub.answers.forEach((raw, idx) => {
        if (typeof raw === 'number') {
          const targetQ = task.quizQuestions?.[idx];
          if (targetQ && raw >= 0) {
            nextPg[targetQ.id] = raw;
          }
          return;
        }
        if (raw && typeof raw === 'object' && raw.questionId) {
          byId.set(raw.questionId, raw);
        }
      });

      task.quizQuestions.forEach((q) => {
        const entry = byId.get(q.id);
        if (!entry) return;
        const qType = getQuestionType(q);
        if (qType === 'mcma' && Array.isArray(entry.selectedIndices)) {
          nextMcma[q.id] = entry.selectedIndices;
        } else if (qType === 'uraian' && typeof entry.textAnswer === 'string') {
          nextText[q.id] = entry.textAnswer;
        } else if (qType === 'menjodohkan' && entry.matches && typeof entry.matches === 'object') {
          nextMatch[q.id] = { ...entry.matches };
        } else if (typeof entry.selectedIndex === 'number' && entry.selectedIndex >= 0) {
          nextPg[q.id] = entry.selectedIndex;
        }
      });
    }

    setQuizPgAnswers(nextPg);
    setQuizMcmaAnswers(nextMcma);
    setQuizTextAnswers(nextText);
    setQuizMatchAnswers(nextMatch);
    setAnswerNote(task.type === 'quiz' ? '' : (sub?.answerNote ?? ''));
  };

  const openTask = (task: LearningContent, sub?: Submission) => {
    setActiveTask(task);
    hydrateQuizState(task, sub);
  };

  const resetQuizState = () => {
    setActiveTask(null);
    setQuizPgAnswers({});
    setQuizMcmaAnswers({});
    setQuizTextAnswers({});
    setQuizMatchAnswers({});
    setAnswerNote('');
  };

  // Sync saved student response when switching selected material
  useEffect(() => {
    if (!selectedMaterial) {
      setMaterialResponse('');
      return;
    }
    const existing = submissionByContentId.get(selectedMaterial.id);
    setMaterialResponse(existing?.answerNote ?? '');
  }, [selectedMaterial, submissionByContentId]);

  const handleOpenContentFromHome = (item: LearningContent) => {
    const expired = isContentExpired(item.dueDate);
    const sub = submissionByContentId.get(item.id);
    if (expired && !sub) return;
    if (item.type === 'quiz') {
      openTask(item, sub);
      onNavigateSection('tasks');
    } else {
      setSelectedMaterial(item);
      setMaterialResponse(sub?.answerNote ?? '');
      onNavigateSection('materials');
    }
  };

  const handleSendMaterialResponse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMaterial) return;
    if (isContentExpired(selectedMaterial.dueDate)) {
      setToast('Batas waktu materi ini telah berakhir. Respon tidak dapat dikirim lagi.');
      setTimeout(() => setToast(null), 5000);
      return;
    }
    if (!materialResponse.trim()) return;
    setSubmittingResponse(true);
    try {
      await supabaseApi.submitTask({
        contentId: selectedMaterial.id,
        studentNis: student.nis,
        answers: [],
        answerNote: clampText(materialResponse, 3000),
      });
      await onDataChanged();
      setToast(
        `Respon berhasil dikirim ke guru! Keikutsertaan LMS (+${LMS_PARTICIPATION_REWARD_POINTS} poin/sesi) tercatat otomatis.`
      );
      setTimeout(() => setToast(null), 5500);
    } catch (error) {
      setToast(
        error instanceof Error ? error.message : 'Gagal mengirim respon ke guru.'
      );
      setTimeout(() => setToast(null), 5000);
    } finally {
      setSubmittingResponse(false);
    }
  };

  const handleSubmitTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask) return;
    if (isContentExpired(activeTask.dueDate)) {
      setToast('Batas waktu tugas/kuis ini telah berakhir. Pengumpulan sudah ditutup.');
      setTimeout(() => setToast(null), 5000);
      return;
    }

    let answersPayload: Array<number | CbtAnswerEntry> = [];
    let noteToSend = clampText(answerNote, 3000);

    if (activeTask.type === 'quiz' && activeTask.quizQuestions && activeTask.quizQuestions.length > 0) {
      const missingCount = activeTask.quizQuestions.filter((q) => !isQuestionAnswered(q)).length;
      if (missingCount > 0) {
        setToast(
          `Masih ada ${missingCount} soal yang belum dijawab. Lengkapi seluruh soal sebelum mengirim.`
        );
        setTimeout(() => setToast(null), 5000);
        return;
      }

      const summaryLines: string[] = [];
      answersPayload = activeTask.quizQuestions.map((q, idx) => {
        const qType = getQuestionType(q);
        const shortNo = `${idx + 1}.`;

        if (qType === 'mcma') {
          const indices = [...(quizMcmaAnswers[q.id] ?? [])].sort((a, b) => a - b);
          const labels = indices
            .map((i) => {
              const letter = OPTION_LETTERS[i] ?? '?';
              const text = (q.options?.[i] ?? '').slice(0, 40);
              return text ? `${letter} (${text})` : letter;
            })
            .join(', ');
          summaryLines.push(`${shortNo} [MCMA] ${labels || 'Belum dijawab'}`);
          return {
            questionId: q.id,
            type: 'mcma' as const,
            selectedIndices: indices,
          };
        }

        if (qType === 'uraian') {
          const text = clampText(quizTextAnswers[q.id] ?? '', 2000);
          summaryLines.push(`${shortNo} [Uraian] ${text.slice(0, 140) || 'Belum dijawab'}`);
          return {
            questionId: q.id,
            type: 'uraian' as const,
            textAnswer: text,
          };
        }

        if (qType === 'menjodohkan') {
          const pairs = (q.matchPairs ?? []).filter((p) => p.left.trim().length > 0);
          const chosen = quizMatchAnswers[q.id] ?? {};
          const cleanMatches: Record<number, string> = {};
          const pairTexts: string[] = [];
          pairs.forEach((p, pIdx) => {
            const val = clampText(chosen[pIdx] ?? '', 400);
            if (val) {
              cleanMatches[pIdx] = val;
              pairTexts.push(`${p.left.slice(0, 30)} = ${val.slice(0, 30)}`);
            }
          });
          summaryLines.push(
            `${shortNo} [Menjodohkan] ${pairTexts.join('; ') || 'Belum dijawab'}`
          );
          return {
            questionId: q.id,
            type: 'menjodohkan' as const,
            matches: cleanMatches,
          };
        }

        const selIdx = quizPgAnswers[q.id] ?? -1;
        const optLetter = OPTION_LETTERS[selIdx] ?? '?';
        const optText = (q.options?.[selIdx] ?? '').slice(0, 60);
        summaryLines.push(
          `${shortNo} [PG] ${selIdx >= 0 ? `${optLetter}. ${optText}` : 'Belum dijawab'}`
        );
        return {
          questionId: q.id,
          type: 'pg' as const,
          selectedIndex: selIdx,
        };
      });

      noteToSend = clampText(summaryLines.join('\n'), 3000);
    }

    setSubmitting(true);
    try {
      const result = await supabaseApi.submitTask({
        contentId: activeTask.id,
        studentNis: student.nis,
        answers: answersPayload,
        answerNote: noteToSend,
      });
      await onDataChanged();

      if (activeTask.type === 'quiz') {
        const autoPts = result.autoScore ?? 0;
        const gradable = result.totalAutoGradable ?? 0;
        setToast(
          gradable > 0
            ? `Kuis CBT selesai! ${autoPts}/${gradable} jawaban benar (+${autoPts} poin otomatis ditambahkan ke akumulasi nilai) · Keikutsertaan LMS (+${LMS_PARTICIPATION_REWARD_POINTS} poin/sesi).`
            : `Kuis CBT selesai dikirim ke guru! Keikutsertaan LMS (+${LMS_PARTICIPATION_REWARD_POINTS} poin/sesi) tercatat otomatis.`
        );
      } else {
        setToast(
          `Respon tugas berhasil dikirim ke guru (+${LMS_PARTICIPATION_REWARD_POINTS} poin keikutsertaan LMS/sesi).`
        );
      }
      setTimeout(() => setToast(null), 6000);
      resetQuizState();
    } catch (error) {
      setToast(
        error instanceof Error ? error.message : 'Gagal mengumpulkan tugas ke server.'
      );
      setTimeout(() => setToast(null), 5000);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {toast && (
        <div className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Beranda Siswa Ringkas */}
      {activeSection === 'home' && (
        <div className="space-y-6">
          <div className="surface-3d rounded-3xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <p className="text-xs font-semibold text-blue-700 mb-1">
                Beranda Siswa · {student.className} ({student.classCode})
              </p>
              <h2 className="text-2xl font-bold text-slate-900">
                Halo, {student.name}
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                NIS <span className="font-mono">{student.nis}</span> · Pantau materi pelajaran, kerjakan tugas/kuis, dan lihat point reward dari guru Anda.
              </p>
            </div>

            {/* 3D Point Reward Highlight */}
            <div className="px-6 py-4 rounded-2xl bg-gradient-to-br from-blue-600 to-blue-800 text-white shadow-lg flex items-center gap-4 shrink-0">
              <div className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center">
                <Award className="w-7 h-7 text-amber-300" />
              </div>
              <div>
                <p className="text-xs text-blue-100 font-medium">Total Akumulasi Poin</p>
                <p className="text-3xl font-bold font-mono tabular-nums">
                  {totalAccumulatedPoints}
                </p>
                <p className="text-[11px] text-blue-100 font-mono tabular-nums mt-0.5">
                  LMS +{participationRewardPoints} · Kuis +{quizAutoPoints} · Guru +{taskRewardPoints}
                </p>
              </div>
            </div>
          </div>

          {/* Compact 3-Metric Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => onNavigateSection('materials')}
              className="surface-3d surface-3d-interactive rounded-2xl p-5 text-left"
            >
              <p className="text-xs font-semibold text-slate-500">Materi Tersedia</p>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-2">
                {classContents.length}
              </p>
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('tasks')}
              className="surface-3d surface-3d-interactive rounded-2xl p-5 text-left"
            >
              <p className="text-xs font-semibold text-slate-500">Tugas Diselesaikan</p>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-2">
                {mySubmissions.length} / {tasksList.length}
              </p>
            </button>
            <button
              type="button"
              onClick={() => onNavigateSection('grades')}
              className="surface-3d surface-3d-interactive rounded-2xl p-5 text-left"
            >
              <p className="text-xs font-semibold text-slate-500">Poin Kuis & Guru</p>
              <p className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-2">
                +{quizAutoPoints + taskRewardPoints}
              </p>
              <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                Kuis +{quizAutoPoints} · Guru +{taskRewardPoints}
              </p>
            </button>
          </div>

          {/* Pratinjau Materi & Tugas Terbaru dari Guru */}
          <div className="surface-3d rounded-2xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-blue-700" />
                  <span>Pratinjau Materi & Tugas dari Guru</span>
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pelajari materi dan kirim respon Anda sebelum batas waktu berakhir. Materi yang melewati batas waktu otomatis dinonaktifkan.
                </p>
              </div>
              {classContents.length > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigateSection('materials')}
                  className="text-xs font-semibold text-blue-700 hover:underline self-start sm:self-auto"
                >
                  Lihat Semua Materi →
                </button>
              )}
            </div>

            {classContents.length === 0 ? (
              <div className="p-8 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
                Belum ada materi atau tugas yang dibagikan guru untuk kelas Anda saat ini.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {classContents.slice(0, 6).map((item) => {
                  const expired = isContentExpired(item.dueDate);
                  const sub = submissionByContentId.get(item.id);
                  const isLockedDisabled = expired && !sub;
                  return (
                    <div
                      key={item.id}
                      aria-disabled={isLockedDisabled}
                      className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-all ${
                        isLockedDisabled
                          ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                          : 'bg-white border-slate-200 hover:border-blue-400 shadow-xs'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                          <span className="font-semibold text-blue-700 truncate">
                            {item.subjectName} · {TYPE_LABELS[item.type]}
                          </span>
                          {sub ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold whitespace-nowrap">
                              Sudah Direspon
                            </span>
                          ) : expired ? (
                            <span className="px-2 py-0.5 rounded bg-rose-100 border border-rose-200 text-rose-700 font-semibold inline-flex items-center gap-1 whitespace-nowrap">
                              <Lock className="w-3 h-3" />
                              <span>Ditutup</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-700 font-semibold whitespace-nowrap">
                              Aktif
                            </span>
                          )}
                        </div>
                        <h4
                          className={`text-sm font-bold line-clamp-2 ${
                            isLockedDisabled ? 'text-slate-500' : 'text-slate-900'
                          }`}
                        >
                          {item.title}
                        </h4>
                        <p className="text-xs text-slate-600 line-clamp-2">
                          {item.summary}
                        </p>
                        <div className="space-y-1 pt-1 text-[11px] text-slate-500">
                          <p className="flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 shrink-0" />
                            <span>{formatIndonesianDate(item.assignedDate || item.createdAt)}</span>
                          </p>
                          <p
                            className={`flex items-center gap-1.5 font-mono ${
                              expired && !sub ? 'text-rose-700 font-semibold' : ''
                            }`}
                          >
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{formatIndonesianDateTime(item.dueDate)}</span>
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={isLockedDisabled}
                        onClick={() => handleOpenContentFromHome(item)}
                        className={`w-full py-2 px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                          isLockedDisabled
                            ? 'bg-slate-200 text-slate-500 border border-slate-300 cursor-not-allowed'
                            : 'btn-3d-primary'
                        }`}
                      >
                        {isLockedDisabled ? (
                          <>
                            <Lock className="w-3.5 h-3.5" />
                            <span>Batas Waktu Habis</span>
                          </>
                        ) : sub ? (
                          <span>{expired ? 'Lihat Riwayat (Terkunci)' : 'Buka & Lihat Respon'}</span>
                        ) : item.type === 'quiz' ? (
                          <span>Kerjakan Kuis</span>
                        ) : (
                          <span>Pelajari & Beri Respon</span>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Automatic Teacher & LMS Participation Point Rewards Feed */}
          <div className="surface-3d rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-5 h-5 text-amber-600" />
              <h3 className="text-base font-bold text-slate-900">
                Point Reward Keikutsertaan LMS & Kuis
              </h3>
            </div>
            <div className="divide-y divide-slate-100">
              <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Keikutsertaan dalam Pembelajaran LMS
                  </p>
                  <p className="text-xs text-slate-600">
                    {participationSessionsCount} sesi aktif × {LMS_PARTICIPATION_REWARD_POINTS} poin (otomatis terakumulasi dengan poin kuis dan poin dari guru)
                  </p>
                </div>
                <span className="text-sm font-mono font-bold text-emerald-700 tabular-nums shrink-0">
                  +{participationRewardPoints} Poin
                </span>
              </div>
              {recentRewards.length === 0 ? (
                <p className="pt-3 text-xs text-slate-500">
                  Belum ada point reward tambahan dari guru. Selesaikan tugas dan kuis kelas untuk menambah akumulasi poin Anda!
                </p>
              ) : (
                recentRewards.map((r) => (
                  <div
                    key={r.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {r.contentTitle}
                      </p>
                      <p className="text-xs text-slate-600">
                        {r.teacherFeedback ||
                          (r.contentType === 'quiz'
                            ? 'Nilai kuis otomatis ditambahkan berdasarkan jawaban yang sesuai kunci.'
                            : 'Kerja bagus! Terus tingkatkan prestasimu.')}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs font-mono font-bold tabular-nums">
                      {(r.autoScore || 0) > 0 && (
                        <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700">
                          Kuis +{r.autoScore}
                        </span>
                      )}
                      {r.rewardPoints > 0 && (
                        <span className="text-emerald-700">
                          Guru +{r.rewardPoints} Poin
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Materi Belajar */}
      {activeSection === 'materials' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-3">
              <h3 className="text-base font-bold text-slate-900">
                Daftar Materi Kelas ({classContents.length})
              </h3>
              {classContents.length === 0 ? (
                <div className="surface-3d rounded-2xl p-8 text-center text-xs text-slate-500">
                  Belum ada materi yang diunggah guru untuk kelas ini.
                </div>
              ) : (
                classContents.map((m) => {
                  const expired = isContentExpired(m.dueDate);
                  const sub = submissionByContentId.get(m.id);
                  const isLockedDisabled = expired && !sub;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={isLockedDisabled}
                      onClick={() => setSelectedMaterial(m)}
                      className={`w-full text-left p-4 rounded-2xl border transition-all space-y-1.5 ${
                        isLockedDisabled
                          ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
                          : selectedMaterial?.id === m.id
                            ? 'bg-blue-50 border-blue-600 shadow-sm'
                            : 'surface-3d hover:border-blue-400'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                        <span className="text-slate-500 font-medium">
                          {m.subjectName} · {TYPE_LABELS[m.type]}
                        </span>
                        {sub ? (
                          <span className="text-emerald-700 font-semibold">Sudah Direspon</span>
                        ) : expired ? (
                          <span className="text-rose-700 font-semibold inline-flex items-center gap-1">
                            <Lock className="w-3 h-3" />
                            <span>Batas Waktu Habis</span>
                          </span>
                        ) : (
                          <span className="text-blue-700 font-semibold">Aktif</span>
                        )}
                      </div>
                      <h4
                        className={`text-sm font-bold ${
                          isLockedDisabled ? 'text-slate-500' : 'text-slate-900'
                        }`}
                      >
                        {m.title}
                      </h4>
                      <p className="text-xs text-slate-600 line-clamp-2">
                        {m.summary}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {formatIndonesianDate(m.assignedDate || m.createdAt)}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono">
                          <Clock className="w-3 h-3" />
                          {formatIndonesianDateTime(m.dueDate)}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="lg:col-span-7">
              {!selectedMaterial ? (
                <div className="surface-3d rounded-2xl p-12 text-center text-sm text-slate-500">
                  Pilih salah satu materi aktif di sebelah kiri untuk membaca artikel, menonton video, membuka PDF, dan mengirim respon kepada guru.
                </div>
              ) : (() => {
                const matExpired = isContentExpired(selectedMaterial.dueDate);
                const matSub = submissionByContentId.get(selectedMaterial.id);
                const cannotEditResponse = matExpired || matSub?.status === 'graded';
                return (
                  <div className="surface-3d rounded-2xl p-6 space-y-5">
                    <div className="pb-4 border-b border-slate-200 space-y-1.5">
                      <p className="text-xs text-blue-700 font-semibold">
                        {selectedMaterial.subjectName} · Pengampu: {selectedMaterial.teacherName}
                      </p>
                      <h3 className="text-xl font-bold text-slate-900">
                        {selectedMaterial.title}
                      </h3>
                      <p className="text-xs text-slate-600">
                        {selectedMaterial.summary}
                      </p>
                      <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" />
                          Diberikan: {formatIndonesianDate(selectedMaterial.assignedDate || selectedMaterial.createdAt)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 font-mono ${
                            matExpired ? 'text-rose-700 font-semibold' : ''
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          Batas: {formatIndonesianDateTime(selectedMaterial.dueDate)}
                        </span>
                      </div>
                    </div>

                    {selectedMaterial.type === 'article' && (
                      <div className="prose prose-sm max-w-none text-slate-800 whitespace-pre-line leading-relaxed">
                        {selectedMaterial.articleBody}
                      </div>
                    )}

                    {selectedMaterial.type === 'video' && selectedMaterial.mediaUrl && (
                      <div className="space-y-3">
                        {getYouTubeEmbedUrl(selectedMaterial.mediaUrl) ? (
                          <div className="aspect-video rounded-xl overflow-hidden border border-slate-200 bg-black">
                            <iframe
                              src={getYouTubeEmbedUrl(selectedMaterial.mediaUrl)!}
                              title={selectedMaterial.title}
                              className="w-full h-full"
                              allowFullScreen
                            />
                          </div>
                        ) : (
                          <video
                            controls
                            src={selectedMaterial.mediaUrl}
                            className="w-full rounded-xl border border-slate-200"
                          />
                        )}
                        {selectedMaterial.articleBody && (
                          <p className="text-xs text-slate-700 whitespace-pre-line">
                            {selectedMaterial.articleBody}
                          </p>
                        )}
                      </div>
                    )}

                    {selectedMaterial.type === 'pdf' && selectedMaterial.mediaUrl && (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between p-4 rounded-xl bg-slate-50 border border-slate-200">
                          <div className="flex items-center gap-3">
                            <FileText className="w-5 h-5 text-red-600" />
                            <span className="text-xs font-semibold text-slate-800">
                              {selectedMaterial.fileName || 'Dokumen Pembelajaran.pdf'}
                            </span>
                          </div>
                          <a
                            href={selectedMaterial.mediaUrl}
                            download={selectedMaterial.fileName || 'materi.pdf'}
                            target="_blank"
                            rel="noreferrer"
                            className="btn-3d-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Buka / Unduh PDF</span>
                          </a>
                        </div>
                        <iframe
                          src={selectedMaterial.mediaUrl}
                          title={selectedMaterial.title}
                          className="w-full h-96 rounded-xl border border-slate-200"
                        />
                      </div>
                    )}

                    {selectedMaterial.type === 'quiz' ? (
                      <div className="p-5 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between gap-4">
                        <div className="text-xs text-blue-900">
                          Materi ini berbentuk <strong>Kuis Interaktif</strong> ({selectedMaterial.quizQuestions?.length ?? 0} soal).
                        </div>
                        <button
                          type="button"
                          disabled={matExpired && !matSub}
                          onClick={() => {
                            openTask(selectedMaterial, matSub);
                            onNavigateSection('tasks');
                          }}
                          className={`px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap ${
                            matExpired && !matSub
                              ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                              : 'btn-3d-primary'
                          }`}
                        >
                          {matExpired && !matSub ? 'Batas Waktu Habis' : 'Kerjakan Kuis'}
                        </button>
                      </div>
                    ) : (
                      /* Form Respon Siswa Setelah Mempelajari Materi */
                      <form
                        onSubmit={handleSendMaterialResponse}
                        className="pt-4 border-t border-slate-200 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                            <MessageSquareText className="w-4 h-4 text-blue-700" />
                            <span>Respon / Tanggapan Setelah Mempelajari Materi</span>
                          </h4>
                          {matSub && (
                            <span className="text-[11px] font-semibold text-emerald-700">
                              Terkirim · Poin Guru +{matSub.rewardPoints}
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-500">
                          Tuliskan kesimpulan, pemahaman, atau pertanyaan Anda setelah membaca/mempelajari materi ini, lalu klik <strong>Kirim</strong>. Respon Anda langsung tampil di beranda guru dan mencatat keaktifan LMS (+{LMS_PARTICIPATION_REWARD_POINTS} poin/sesi).
                        </p>

                        <textarea
                          rows={4}
                          required
                          disabled={cannotEditResponse}
                          value={materialResponse}
                          onChange={(e) => setMaterialResponse(e.target.value)}
                          placeholder="Tuliskan respon atau kesimpulan Anda tentang materi ini..."
                          className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                        />

                        {matSub?.teacherFeedback && (
                          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                            <strong>Catatan Guru:</strong> {matSub.teacherFeedback}
                          </div>
                        )}

                        {cannotEditResponse ? (
                          <p className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 inline-flex items-center gap-1.5">
                            <Lock className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {matSub?.status === 'graded'
                                ? 'Respon ini sudah dinilai guru dan tidak dapat diubah lagi.'
                                : 'Batas waktu telah berakhir. Respon sudah ditutup.'}
                            </span>
                          </p>
                        ) : (
                          <div className="flex justify-end">
                            <button
                              type="submit"
                              disabled={submittingResponse || !materialResponse.trim()}
                              className="btn-3d-primary px-5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60"
                            >
                              <Send className="w-4 h-4" />
                              <span>
                                {submittingResponse
                                  ? 'Mengirim...'
                                  : matSub
                                    ? 'Perbarui Respon'
                                    : 'Kirim'}
                              </span>
                            </button>
                          </div>
                        )}
                      </form>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Tugas & Kuis Interaktif */}
      {activeSection === 'tasks' && (
        <div className="space-y-6">
          {activeTask ? (() => {
            const activeSub = submissionByContentId.get(activeTask.id);
            const isTaskExpired = isContentExpired(activeTask.dueDate);
            const isTaskReadOnly = isTaskExpired || activeSub?.status === 'graded';
            const totalQuestions = displayQuizQuestions.length;

            return (
              <form onSubmit={handleSubmitTask} className="surface-3d rounded-2xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-blue-700">
                      {activeTask.subjectName} ·{' '}
                      {activeTask.type === 'quiz'
                        ? `Kuis CBT (${totalQuestions} Soal)`
                        : 'Tugas Kelas'}
                    </p>
                    <h3 className="text-lg font-bold text-slate-900">
                      {activeTask.title}
                    </h3>
                    {activeTask.type === 'quiz' && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                        <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 font-semibold font-mono tabular-nums">
                          Terjawab {answeredQuizCount} / {totalQuestions}
                        </span>
                        {activeTask.shuffleQuestions && (
                          <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-700 font-semibold inline-flex items-center gap-1">
                            <Shuffle className="w-3 h-3" />
                            <span>Urutan Soal Diacak</span>
                          </span>
                        )}
                        {activeTask.shuffleOptions && (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold inline-flex items-center gap-1">
                            <Shuffle className="w-3 h-3" />
                            <span>Opsi Diacak</span>
                          </span>
                        )}
                        {isTaskReadOnly && (
                          <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 font-semibold inline-flex items-center gap-1">
                            <Lock className="w-3 h-3" />
                            <span>
                              {activeSub?.status === 'graded'
                                ? 'Sudah Dinilai (Terkunci)'
                                : 'Batas Waktu Habis (Terkunci)'}
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={resetQuizState}
                    className="btn-3d-secondary px-3 py-1.5 rounded-lg text-xs font-semibold self-start sm:self-auto"
                  >
                    Kembali
                  </button>
                </div>

                {activeSub && activeTask.type === 'quiz' && (
                  <div className="p-3.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-900 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>Poin Kuis (Jawaban Benar):</strong> Setiap jawaban yang sesuai kunci otomatis bernilai 1 poin dan masuk ke akumulasi nilai Anda.
                    </span>
                    <span className="font-mono font-bold text-indigo-800">
                      +{activeSub.autoScore || 0} Poin ({activeSub.autoScore || 0} benar)
                    </span>
                  </div>
                )}

                {activeSub?.teacherFeedback && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                    <strong>Catatan Guru (+{activeSub.rewardPoints} Poin):</strong>{' '}
                    {activeSub.teacherFeedback}
                  </div>
                )}

                {activeTask.type === 'quiz' && totalQuestions > 0 ? (
                  <div className="space-y-4">
                    {displayQuizQuestions.map((q, qIdx) => {
                      const qType = getQuestionType(q);
                      const baseOptions = (q.options ?? []).map((text, origIdx) => ({
                        text,
                        origIdx,
                      }));
                      const displayedOptions =
                        activeTask.shuffleOptions && (qType === 'pg' || qType === 'mcma')
                          ? shuffleArraySeeded(
                              baseOptions,
                              `${activeTask.id}__${student.nis}__${q.id}__opts`
                            )
                          : baseOptions;
                      const matchPairs = (q.matchPairs ?? []).filter(
                        (p) => p.left.trim().length > 0
                      );
                      const shuffledRightOptions =
                        qType === 'menjodohkan'
                          ? shuffleArraySeeded(
                              Array.from(
                                new Set(
                                  matchPairs
                                    .map((p) => p.right.trim())
                                    .filter((v) => v.length > 0)
                                )
                              ),
                              `${activeTask.id}__${student.nis}__${q.id}__match`
                            )
                          : [];

                      return (
                        <div
                          key={q.id}
                          className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="text-sm font-semibold text-slate-900 leading-relaxed flex-1 min-w-[200px]">
                              <span className="font-mono text-blue-700 mr-1.5">
                                {qIdx + 1}.
                              </span>
                              {q.prompt}
                            </p>
                            <span
                              className={`px-2 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${CBT_TYPE_BADGE_CLASSES[qType]}`}
                            >
                              {QUIZ_TYPE_LABELS[qType]}
                            </span>
                          </div>

                          {qType === 'pg' && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {displayedOptions.map((opt, displayIdx) => {
                                const selected = quizPgAnswers[q.id] === opt.origIdx;
                                return (
                                  <label
                                    key={`${q.id}_pg_${opt.origIdx}`}
                                    className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs transition-colors ${
                                      isTaskReadOnly ? 'cursor-default opacity-85' : 'cursor-pointer'
                                    } ${
                                      selected
                                        ? 'bg-blue-50 border-blue-600 text-blue-900 font-semibold'
                                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                    }`}
                                  >
                                    <input
                                      type="radio"
                                      name={`quiz_pg_${q.id}`}
                                      disabled={isTaskReadOnly}
                                      checked={selected}
                                      onChange={() =>
                                        setQuizPgAnswers((prev) => ({
                                          ...prev,
                                          [q.id]: opt.origIdx,
                                        }))
                                      }
                                      className="mt-0.5 shrink-0"
                                    />
                                    <span>
                                      <strong className="font-mono mr-1">
                                        {OPTION_LETTERS[displayIdx] ?? displayIdx + 1}.
                                      </strong>
                                      {opt.text}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          )}

                          {qType === 'mcma' && (
                            <div className="space-y-2">
                              <p className="text-[11px] text-indigo-700 font-medium">
                                Pilih satu atau lebih jawaban yang benar.
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {displayedOptions.map((opt, displayIdx) => {
                                  const selectedList = quizMcmaAnswers[q.id] ?? [];
                                  const checked = selectedList.includes(opt.origIdx);
                                  return (
                                    <label
                                      key={`${q.id}_mcma_${opt.origIdx}`}
                                      className={`flex items-start gap-2.5 p-3 rounded-xl border text-xs transition-colors ${
                                        isTaskReadOnly
                                          ? 'cursor-default opacity-85'
                                          : 'cursor-pointer'
                                      } ${
                                        checked
                                          ? 'bg-indigo-50 border-indigo-600 text-indigo-900 font-semibold'
                                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                      }`}
                                    >
                                      <input
                                        type="checkbox"
                                        disabled={isTaskReadOnly}
                                        checked={checked}
                                        onChange={() =>
                                          setQuizMcmaAnswers((prev) => {
                                            const current = prev[q.id] ?? [];
                                            const next = current.includes(opt.origIdx)
                                              ? current.filter((i) => i !== opt.origIdx)
                                              : [...current, opt.origIdx].sort((a, b) => a - b);
                                            return { ...prev, [q.id]: next };
                                          })
                                        }
                                        className="mt-0.5 shrink-0"
                                      />
                                      <span>
                                        <strong className="font-mono mr-1">
                                          {OPTION_LETTERS[displayIdx] ?? displayIdx + 1}.
                                        </strong>
                                        {opt.text}
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {qType === 'uraian' && (
                            <textarea
                              rows={3}
                              disabled={isTaskReadOnly}
                              value={quizTextAnswers[q.id] ?? ''}
                              onChange={(e) =>
                                setQuizTextAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: e.target.value,
                                }))
                              }
                              placeholder="Tuliskan jawaban singkat dan jelas Anda di sini..."
                              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                            />
                          )}

                          {qType === 'menjodohkan' && (
                            <div className="space-y-2.5">
                              <p className="text-[11px] text-emerald-700 font-medium">
                                Pilih pasangan yang paling sesuai pada kolom kanan untuk setiap pernyataan.
                              </p>
                              {matchPairs.map((pair, pIdx) => {
                                const selectedVal = quizMatchAnswers[q.id]?.[pIdx] ?? '';
                                return (
                                  <div
                                    key={`${q.id}_pair_${pIdx}`}
                                    className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-white border border-slate-200"
                                  >
                                    <div className="md:col-span-6 text-xs font-medium text-slate-800 flex items-start gap-2">
                                      <span className="font-mono text-[11px] text-slate-400 shrink-0 mt-0.5">
                                        {pIdx + 1}.
                                      </span>
                                      <span>{pair.left}</span>
                                    </div>
                                    <div className="md:col-span-6">
                                      <select
                                        disabled={isTaskReadOnly}
                                        value={selectedVal}
                                        onChange={(e) =>
                                          setQuizMatchAnswers((prev) => ({
                                            ...prev,
                                            [q.id]: {
                                              ...(prev[q.id] ?? {}),
                                              [pIdx]: e.target.value,
                                            },
                                          }))
                                        }
                                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 focus:ring-2 focus:ring-emerald-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                                      >
                                        <option value="">— Pilih pasangan —</option>
                                        {shuffledRightOptions.map((rightOpt, rIdx) => (
                                          <option key={`${q.id}_r_${rIdx}`} value={rightOpt}>
                                            {rightOpt}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : activeTask.type === 'quiz' ? (
                  <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
                    Belum ada soal yang dimasukkan guru pada kuis ini.
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Jawaban / Ringkasan Tugas Anda
                    </label>
                    <textarea
                      rows={5}
                      required
                      disabled={isTaskReadOnly}
                      value={answerNote}
                      onChange={(e) => setAnswerNote(e.target.value)}
                      placeholder="Tuliskan jawaban atau kesimpulan tugas Anda..."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                  {activeTask.type === 'quiz' ? (
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      Progress: {answeredQuizCount} / {totalQuestions} soal selesai dijawab
                    </p>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    disabled={submitting || isTaskReadOnly}
                    className="btn-3d-primary px-5 py-2.5 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    <Send className="w-4 h-4" />
                    <span>
                      {submitting
                        ? 'Mengirim...'
                        : activeSub && !isTaskReadOnly
                          ? 'Perbarui Jawaban'
                          : 'Kirim Jawaban'}
                    </span>
                  </button>
                </div>
              </form>
            );
          })() : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {tasksList.length === 0 ? (
                <div className="md:col-span-2 surface-3d rounded-2xl p-10 text-center text-sm text-slate-500">
                  Belum ada tugas atau kuis yang diberikan untuk kelas ini.
                </div>
              ) : (
                tasksList.map((task) => {
                  const sub = submissionByContentId.get(task.id);
                  const expired = isContentExpired(task.dueDate);
                  const isLockedDisabled = expired && !sub;
                  return (
                    <div
                      key={task.id}
                      aria-disabled={isLockedDisabled}
                      className={`surface-3d rounded-2xl p-5 flex flex-col justify-between gap-4 ${
                        isLockedDisabled ? 'bg-slate-100 opacity-60 cursor-not-allowed' : ''
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-slate-500">
                            {task.subjectName} · {TYPE_LABELS[task.type]}
                          </span>
                          {expired && !sub && (
                            <span className="px-2 py-0.5 rounded bg-rose-100 border border-rose-200 text-rose-700 font-semibold inline-flex items-center gap-1 text-[11px]">
                              <Lock className="w-3 h-3" />
                              <span>Lewat Batas Waktu</span>
                            </span>
                          )}
                        </div>
                        <h4
                          className={`text-base font-bold ${
                            isLockedDisabled ? 'text-slate-500' : 'text-slate-900'
                          }`}
                        >
                          {task.title}
                        </h4>
                        <p className="text-xs text-slate-600">{task.summary}</p>
                        <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5" />
                            {formatIndonesianDate(task.assignedDate || task.createdAt)}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 font-mono ${
                              expired && !sub ? 'text-rose-700 font-semibold' : ''
                            }`}
                          >
                            <Clock className="w-3.5 h-3.5" />
                            {formatIndonesianDateTime(task.dueDate)}
                          </span>
                          {task.type === 'quiz' && (task.quizQuestions?.length ?? 0) > 0 && (
                            <span className="inline-flex items-center gap-1 text-blue-700 font-semibold">
                              <ClipboardCheck className="w-3.5 h-3.5" />
                              {task.quizQuestions?.length} soal
                              {task.shuffleQuestions ? ' · Acak' : ''}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-3">
                        {sub ? (
                          <div className="text-xs font-semibold text-emerald-700 flex flex-wrap items-center gap-2">
                            <span>Selesai</span>
                            {(task.type === 'quiz' || (sub.autoScore || 0) > 0) && (
                              <span className="font-mono text-indigo-700">
                                · Kuis +{sub.autoScore || 0}
                              </span>
                            )}
                            <span className="font-mono">· Guru +{sub.rewardPoints}</span>
                          </div>
                        ) : expired ? (
                          <span className="text-xs font-semibold text-rose-700">
                            Waktu Habis (Ditutup)
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-amber-700">
                            Belum Dikerjakan
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={isLockedDisabled}
                          onClick={() => openTask(task, sub)}
                          className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap ${
                            isLockedDisabled
                              ? 'bg-slate-200 text-slate-500 border border-slate-300 cursor-not-allowed'
                              : 'btn-3d-primary'
                          }`}
                        >
                          {isLockedDisabled ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : task.type === 'quiz' ? (
                            <HelpCircle className="w-3.5 h-3.5" />
                          ) : task.type === 'video' ? (
                            <PlayCircle className="w-3.5 h-3.5" />
                          ) : (
                            <BookOpen className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {isLockedDisabled
                              ? 'Batas Waktu Habis'
                              : sub
                                ? expired || sub.status === 'graded'
                                  ? 'Lihat Hasil'
                                  : 'Lihat / Ubah'
                                : 'Kerjakan'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}

      {/* Rekap Nilai Pribadi */}
      {activeSection === 'grades' && (
        <div className="space-y-6">
          <div className="surface-3d rounded-2xl overflow-hidden bg-white">
            <div className="p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Rekap Nilai Pribadi & Akumulasi Point Reward
                </h3>
                <p className="text-xs text-slate-500">
                  Akumulasi otomatis dari keaktifan LMS ({participationRewardPoints}), poin kuis otomatis ({quizAutoPoints}), dan poin dari guru ({taskRewardPoints}).
                </p>
              </div>
              <div className="text-left sm:text-right font-mono text-xs tabular-nums">
                <span className="text-slate-500 block">Total Akumulasi Poin</span>
                <strong className="text-lg text-blue-700">{totalAccumulatedPoints} Poin</strong>
              </div>
            </div>
            {mySubmissions.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                Belum ada nilai tugas atau kuis yang tercatat.
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200">
                    <tr>
                      {(
                        [
                          { key: 'title', label: 'Materi / Tugas', align: 'left' },
                          { key: 'subject', label: 'Mapel', align: 'left' },
                          { key: 'quiz', label: 'Poin Kuis (Benar)', align: 'right' },
                          { key: 'reward', label: 'Poin dari Guru', align: 'right' },
                          { key: 'feedback', label: 'Catatan Guru', align: 'left' },
                        ] as const
                      ).map((col) => {
                        const active = gradeSortKey === col.key;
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
                                if (gradeSortKey !== col.key) {
                                  setGradeSortKey(col.key);
                                  setGradeSortDir('asc');
                                } else if (gradeSortDir === 'asc') {
                                  setGradeSortDir('desc');
                                } else {
                                  setGradeSortKey(null);
                                  setGradeSortDir('asc');
                                }
                              }}
                              className={`inline-flex items-center gap-1.5 hover:text-blue-700 transition-colors ${
                                active ? 'text-blue-700 font-bold' : ''
                              }`}
                            >
                              <span>{col.label}</span>
                              {active ? (
                                gradeSortDir === 'asc' ? (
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
                    {[...mySubmissions]
                      .sort((a, b) => {
                        if (!gradeSortKey) return 0;
                        let cmp = 0;
                        if (gradeSortKey === 'title') {
                          cmp = a.contentTitle.localeCompare(b.contentTitle, 'id', {
                            numeric: true,
                            sensitivity: 'base',
                          });
                        } else if (gradeSortKey === 'subject') {
                          cmp = a.subjectName.localeCompare(b.subjectName, 'id', {
                            sensitivity: 'base',
                          });
                        } else if (gradeSortKey === 'quiz') {
                          cmp = (a.autoScore || 0) - (b.autoScore || 0);
                        } else if (gradeSortKey === 'reward') {
                          cmp = (a.rewardPoints || 0) - (b.rewardPoints || 0);
                        } else {
                          cmp = (a.teacherFeedback || '').localeCompare(
                            b.teacherFeedback || '',
                            'id',
                            { sensitivity: 'base' }
                          );
                        }
                        return gradeSortDir === 'asc' ? cmp : -cmp;
                      })
                      .map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {s.contentTitle}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">{s.subjectName}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-indigo-700 tabular-nums">
                          {s.contentType === 'quiz' || (s.autoScore || 0) > 0
                            ? `+${s.autoScore || 0}`
                            : '-'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700 tabular-nums">
                          +{s.rewardPoints}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {s.teacherFeedback || '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="surface-3d rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 bg-white">
            <div className="flex items-center gap-3">
              <ClipboardCheck className="w-5 h-5 text-blue-700" />
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Ringkasan Keikutsertaan Pembelajaran LMS
                </h4>
                <p className="text-xs text-slate-500">
                  Total sesi tercatat: {myAttendance.length} sesi · Setiap sesi Ikut Serta bernilai +{LMS_PARTICIPATION_REWARD_POINTS} poin
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-4 text-xs font-mono tabular-nums">
              <span className="text-emerald-700 font-semibold">
                Ikut Serta: {participationSessionsCount} (+{participationRewardPoints} Poin)
              </span>
              <span className="text-blue-700 font-semibold">
                Izin: {myAttendance.filter((a) => a.status === 'Izin').length}
              </span>
              <span className="text-amber-700 font-semibold">
                Sakit: {myAttendance.filter((a) => a.status === 'Sakit').length}
              </span>
              <span className="text-red-700 font-semibold">
                Tidak Ikut: {myAttendance.filter((a) => a.status === 'Alpha').length}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
