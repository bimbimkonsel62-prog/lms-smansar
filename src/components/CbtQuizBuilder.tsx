import React, { useRef, useState } from 'react';
import {
  Download,
  Upload,
  Shuffle,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Copy,
  AlertCircle,
  CheckCircle2,
  FileText,
  ListChecks,
  CheckSquare,
  AlignLeft,
  ArrowLeftRight,
} from 'lucide-react';
import {
  OPTION_LETTERS,
  QUIZ_TYPE_LABELS,
  countQuestionsByType,
  createEmptyQuestion,
  getQuestionType,
  shuffleArrayRandom,
} from '../lib/cbtTemplate';
import {
  downloadCbtTemplateDocx,
  exportQuizQuestionsToDocx,
  parseCbtDocumentFile,
} from '../lib/cbtDocx';
import {
  LMS_PARTICIPATION_REWARD_POINTS,
  type QuizQuestion,
  type QuizQuestionType,
} from '../types/lms';

interface CbtQuizBuilderProps {
  quizTitle: string;
  questions: QuizQuestion[];
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  onChangeQuestions: (next: QuizQuestion[]) => void;
  onChangeShuffleQuestions: (next: boolean) => void;
  onChangeShuffleOptions: (next: boolean) => void;
}

export function CbtQuizBuilder({
  quizTitle,
  questions,
  shuffleQuestions,
  shuffleOptions,
  onChangeQuestions,
  onChangeShuffleQuestions,
  onChangeShuffleOptions,
}: CbtQuizBuilderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('append');
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<{
    kind: 'ok' | 'warn' | 'err';
    text: string;
    details?: string[];
  } | null>(null);

  const counts = countQuestionsByType(questions);

  const [downloadingTpl, setDownloadingTpl] = useState(false);
  const [exportingDoc, setExportingDoc] = useState(false);

  const handleDownloadTemplate = async () => {
    setDownloadingTpl(true);
    setImportMessage(null);
    try {
      await downloadCbtTemplateDocx();
    } catch (err) {
      setImportMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Gagal membuat template dokumen (.docx).',
      });
    } finally {
      setDownloadingTpl(false);
    }
  };

  const handleExportDoc = async () => {
    setExportingDoc(true);
    setImportMessage(null);
    try {
      await exportQuizQuestionsToDocx(questions, quizTitle);
    } catch (err) {
      setImportMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengekspor dokumen soal (.docx).',
      });
    } finally {
      setExportingDoc(false);
    }
  };

  const handleUploadFile = async (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    setImportMessage(null);
    try {
      const { questions: parsed, errors } = await parseCbtDocumentFile(file);
      if (parsed.length === 0) {
        setImportMessage({
          kind: 'err',
          text: 'Tidak ada soal valid yang terbaca dari dokumen. Pastikan menggunakan Template Dokumen Soal CBT (.docx).',
          details: errors.slice(0, 6),
        });
        return;
      }

      if (importMode === 'replace') {
        onChangeQuestions(parsed);
      } else {
        const cleanedExisting = questions.filter((q) => q.prompt.trim().length > 0);
        onChangeQuestions([...cleanedExisting, ...parsed]);
      }

      const parsedCounts = countQuestionsByType(parsed);
      setImportMessage({
        kind: errors.length > 0 ? 'warn' : 'ok',
        text: `Berhasil mengimpor ${parsed.length} soal dari dokumen (PG: ${parsedCounts.pg}, MCMA: ${parsedCounts.mcma}, Uraian: ${parsedCounts.uraian}, Menjodohkan: ${parsedCounts.menjodohkan}).`,
        details: errors.length > 0 ? errors.slice(0, 6) : undefined,
      });
    } catch (err) {
      setImportMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Gagal membaca file dokumen soal.',
      });
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const updateQuestion = (idx: number, updater: (prev: QuizQuestion) => QuizQuestion) => {
    const next = [...questions];
    next[idx] = updater(next[idx]);
    onChangeQuestions(next);
  };

  const changeQuestionType = (idx: number, nextType: QuizQuestionType) => {
    updateQuestion(idx, (prev) => {
      const basePrompt = prev.prompt;
      const baseId = prev.id;
      if (nextType === 'uraian') {
        return { id: baseId, type: 'uraian', prompt: basePrompt, shortAnswerKey: '' };
      }
      if (nextType === 'menjodohkan') {
        return {
          id: baseId,
          type: 'menjodohkan',
          prompt: basePrompt,
          matchPairs: [
            { left: '', right: '' },
            { left: '', right: '' },
            { left: '', right: '' },
          ],
        };
      }
      const opts =
        prev.options && prev.options.length >= 2 ? prev.options : ['', '', '', ''];
      if (nextType === 'mcma') {
        return {
          id: baseId,
          type: 'mcma',
          prompt: basePrompt,
          options: opts,
          correctIndices: [0],
        };
      }
      return {
        id: baseId,
        type: 'pg',
        prompt: basePrompt,
        options: opts,
        correctIndex: 0,
      };
    });
  };

  const moveQuestion = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= questions.length) return;
    const next = [...questions];
    const tmp = next[idx];
    next[idx] = next[target];
    next[target] = tmp;
    onChangeQuestions(next);
  };

  const duplicateQuestion = (idx: number) => {
    const src = questions[idx];
    const clone: QuizQuestion = {
      ...src,
      id: `q_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      options: src.options ? [...src.options] : undefined,
      correctIndices: src.correctIndices ? [...src.correctIndices] : undefined,
      matchPairs: src.matchPairs ? src.matchPairs.map((p) => ({ ...p })) : undefined,
    };
    const next = [...questions];
    next.splice(idx + 1, 0, clone);
    onChangeQuestions(next);
  };

  const toggleMcmaCorrect = (qIdx: number, optIdx: number) => {
    updateQuestion(qIdx, (prev) => {
      const current = new Set(prev.correctIndices ?? []);
      if (current.has(optIdx)) {
        if (current.size > 1) current.delete(optIdx);
      } else {
        current.add(optIdx);
      }
      return {
        ...prev,
        correctIndices: Array.from(current).sort((a, b) => a - b),
      };
    });
  };

  return (
    <div className="space-y-4 pt-3 border-t border-slate-200">
      {/* Header & Info */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-slate-900">
            Bank & Daftar Soal Kuis CBT Interaktif
          </h4>
          <p className="text-xs text-slate-500">
            Mendukung <strong>Pilihan Ganda</strong>, <strong>MCMA</strong>, <strong>Uraian Singkat</strong>, dan <strong>Menjodohkan</strong>. Poin akhir dijumlahkan otomatis dari keaktifan LMS (+{LMS_PARTICIPATION_REWARD_POINTS}/sesi), 1 poin per jawaban benar, dan poin tambahan guru.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-600">
          <span className="px-2 py-1 rounded-lg bg-slate-100 border border-slate-200 font-semibold">
            Total: {questions.length}
          </span>
          <span className="px-2 py-1 rounded-lg bg-blue-50 border border-blue-200 text-blue-700">
            PG: {counts.pg}
          </span>
          <span className="px-2 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700">
            MCMA: {counts.mcma}
          </span>
          <span className="px-2 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
            Uraian: {counts.uraian}
          </span>
          <span className="px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700">
            Menjodohkan: {counts.menjodohkan}
          </span>
        </div>
      </div>

      {/* CBT Upload / Template / Shuffle Toolbar */}
      <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloadingTpl}
              onClick={() => void handleDownloadTemplate()}
              className="btn-3d-secondary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5 text-blue-700" />
              <span>{downloadingTpl ? 'Menyiapkan...' : 'Unduh Template Dokumen (.docx)'}</span>
            </button>

            <select
              aria-label="Mode Unggah Soal"
              value={importMode}
              onChange={(e) => setImportMode(e.target.value as 'replace' | 'append')}
              className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
            >
              <option value="append">Mode: Tambahkan ke Daftar</option>
              <option value="replace">Mode: Ganti Semua Soal</option>
            </select>

            <input
              ref={fileInputRef}
              type="file"
              accept=".docx,.txt,.xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => void handleUploadFile(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={importing}
              onClick={() => fileInputRef.current?.click()}
              className="btn-3d-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{importing ? 'Membaca Dokumen...' : 'Unggah Dokumen Soal (.docx)'}</span>
            </button>

            {questions.length > 0 && (
              <button
                type="button"
                disabled={exportingDoc}
                onClick={() => void handleExportDoc()}
                className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                <FileText className="w-3.5 h-3.5 text-blue-700" />
                <span>{exportingDoc ? 'Menyimpan...' : 'Ekspor Dokumen (.docx)'}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={questions.length < 2}
            onClick={() => onChangeQuestions(shuffleArrayRandom(questions))}
            className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            title="Acak urutan soal saat ini"
          >
            <Shuffle className="w-3.5 h-3.5 text-blue-700" />
            <span>Acak Sekarang</span>
          </button>
        </div>

        {/* Shuffle Options */}
        <div className="flex flex-wrap items-center gap-5 pt-2.5 border-t border-slate-200 text-xs font-semibold text-slate-700">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={shuffleQuestions}
              onChange={(e) => onChangeShuffleQuestions(e.target.checked)}
              className="accent-blue-600"
            />
            <span>Acak Urutan Soal untuk Setiap Siswa</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={shuffleOptions}
              onChange={(e) => onChangeShuffleOptions(e.target.checked)}
              className="accent-blue-600"
            />
            <span>Acak Urutan Opsi Jawaban (PG, MCMA & Pasangan)</span>
          </label>
        </div>

        {importMessage && (
          <div
            className={`p-3 rounded-xl border text-xs space-y-1 ${
              importMessage.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : importMessage.kind === 'warn'
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-start gap-2 font-semibold">
              {importMessage.kind === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{importMessage.text}</span>
            </div>
            {importMessage.details && importMessage.details.length > 0 && (
              <ul className="list-disc pl-6 space-y-0.5 text-[11px] font-normal">
                {importMessage.details.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Add Question Buttons (4 CBT types) */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-slate-600 mr-1">Tambah Manual:</span>
        {(
          [
            { type: 'pg' as QuizQuestionType, label: 'Pilihan Ganda', icon: ListChecks },
            { type: 'mcma' as QuizQuestionType, label: 'MCMA', icon: CheckSquare },
            { type: 'uraian' as QuizQuestionType, label: 'Uraian Singkat', icon: AlignLeft },
            { type: 'menjodohkan' as QuizQuestionType, label: 'Menjodohkan', icon: ArrowLeftRight },
          ] as const
        ).map((btn) => {
          const Icon = btn.icon;
          return (
            <button
              key={btn.type}
              type="button"
              onClick={() =>
                onChangeQuestions([...questions, createEmptyQuestion(btn.type, questions.length + 1)])
              }
              className="btn-3d-secondary px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-blue-700" />
              <Icon className="w-3.5 h-3.5 text-slate-500" />
              <span>{btn.label}</span>
            </button>
          );
        })}
      </div>

      {/* Questions List */}
      <div className="space-y-3.5 max-h-[620px] overflow-y-auto pr-1">
        {questions.length === 0 ? (
          <div className="p-8 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center text-xs text-slate-500">
            Belum ada soal. Klik salah satu tombol <strong>Tambah Manual</strong> atau unggah dokumen Word (<strong>.docx</strong>) sesuai <strong>Template Dokumen Soal CBT</strong>.
          </div>
        ) : (
          questions.map((q, qIdx) => {
            const qType = getQuestionType(q);
            const opts = q.options ?? ['', '', '', ''];
            const pairs = q.matchPairs ?? [
              { left: '', right: '' },
              { left: '', right: '' },
            ];
            return (
              <div
                key={q.id}
                className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3"
              >
                {/* Card Top Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-900 font-mono">
                      Soal {qIdx + 1}
                    </span>
                    <select
                      aria-label={`Jenis Soal ${qIdx + 1}`}
                      value={qType}
                      onChange={(e) =>
                        changeQuestionType(qIdx, e.target.value as QuizQuestionType)
                      }
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-blue-700"
                    >
                      {(Object.keys(QUIZ_TYPE_LABELS) as QuizQuestionType[]).map((t) => (
                        <option key={t} value={t}>
                          {QUIZ_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={qIdx === 0}
                      onClick={() => moveQuestion(qIdx, -1)}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                      title="Pindahkan ke atas"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={qIdx === questions.length - 1}
                      onClick={() => moveQuestion(qIdx, 1)}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                      title="Pindahkan ke bawah"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateQuestion(qIdx)}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      title="Duplikat soal"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    {questions.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeQuestions(questions.filter((_, idx) => idx !== qIdx))
                        }
                        className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100"
                        title="Hapus soal"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Question Prompt */}
                <textarea
                  rows={2}
                  required
                  value={q.prompt}
                  onChange={(e) =>
                    updateQuestion(qIdx, (prev) => ({ ...prev, prompt: e.target.value }))
                  }
                  placeholder="Tuliskan pertanyaan atau instruksi soal di sini..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm focus:ring-2 focus:ring-blue-600 focus:outline-none"
                />

                {/* Type-specific Editor */}
                {(qType === 'pg' || qType === 'mcma') && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        {qType === 'pg'
                          ? 'Pilih satu lingkaran sebagai kunci jawaban benar.'
                          : 'Centang semua kotak jawaban benar (lebih dari satu).'}
                      </span>
                      {opts.length < 5 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(qIdx, (prev) => ({
                              ...prev,
                              options: [...(prev.options ?? ['', '', '', '']), ''],
                            }))
                          }
                          className="text-blue-700 font-semibold hover:underline"
                        >
                          + Tambah Opsi E
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {opts.map((optVal, optIdx) => {
                        const letter = OPTION_LETTERS[optIdx] ?? String(optIdx + 1);
                        const isChecked =
                          qType === 'pg'
                            ? (q.correctIndex ?? 0) === optIdx
                            : (q.correctIndices ?? []).includes(optIdx);
                        return (
                          <div key={letter} className="flex items-center gap-2">
                            {qType === 'pg' ? (
                              <input
                                type="radio"
                                name={`correct_${q.id}`}
                                checked={isChecked}
                                onChange={() =>
                                  updateQuestion(qIdx, (prev) => ({
                                    ...prev,
                                    correctIndex: optIdx,
                                  }))
                                }
                                title="Tandai sebagai kunci jawaban benar"
                                className="accent-emerald-600"
                              />
                            ) : (
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => toggleMcmaCorrect(qIdx, optIdx)}
                                title="Centang jika termasuk kunci jawaban benar"
                                className="accent-emerald-600"
                              />
                            )}
                            <span
                              className={`text-xs font-mono font-bold ${
                                isChecked ? 'text-emerald-700' : 'text-slate-600'
                              }`}
                            >
                              {letter}.
                            </span>
                            <input
                              type="text"
                              required={optIdx < 2}
                              value={optVal}
                              onChange={(e) =>
                                updateQuestion(qIdx, (prev) => {
                                  const nextOpts = [...(prev.options ?? ['', '', '', ''])];
                                  nextOpts[optIdx] = e.target.value;
                                  return { ...prev, options: nextOpts };
                                })
                              }
                              placeholder={`Pilihan ${letter}`}
                              className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                            />
                            {opts.length > 4 && optIdx === 4 && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateQuestion(qIdx, (prev) => ({
                                    ...prev,
                                    options: (prev.options ?? []).slice(0, 4),
                                    correctIndex:
                                      (prev.correctIndex ?? 0) >= 4 ? 0 : prev.correctIndex,
                                    correctIndices: (prev.correctIndices ?? []).filter((i) => i < 4),
                                  }))
                                }
                                className="text-rose-500 hover:text-rose-700"
                                title="Hapus Opsi E"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {qType === 'uraian' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Kunci / Jawaban Acuan Singkat (Opsional, untuk referensi koreksi guru)
                    </label>
                    <input
                      type="text"
                      value={q.shortAnswerKey ?? ''}
                      onChange={(e) =>
                        updateQuestion(qIdx, (prev) => ({
                          ...prev,
                          shortAnswerKey: e.target.value,
                        }))
                      }
                      placeholder="Contoh: L = 1/2 × alas × tinggi"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                    />
                  </div>
                )}

                {qType === 'menjodohkan' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-slate-600">
                      <span className="font-semibold">
                        Pasangan Pernyataan (Kiri) ↔ Jawaban Benar (Kanan)
                      </span>
                      {pairs.length < 10 && (
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(qIdx, (prev) => ({
                              ...prev,
                              matchPairs: [...(prev.matchPairs ?? []), { left: '', right: '' }],
                            }))
                          }
                          className="text-blue-700 font-semibold hover:underline"
                        >
                          + Tambah Pasangan
                        </button>
                      )}
                    </div>
                    <div className="space-y-2">
                      {pairs.map((pair, pIdx) => (
                        <div key={pIdx} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <span className="text-xs font-mono text-slate-500 w-5 shrink-0">
                            {pIdx + 1}.
                          </span>
                          <input
                            type="text"
                            required
                            value={pair.left}
                            onChange={(e) =>
                              updateQuestion(qIdx, (prev) => {
                                const nextPairs = (prev.matchPairs ?? []).map((it, i) =>
                                  i === pIdx ? { ...it, left: e.target.value } : it
                                );
                                return { ...prev, matchPairs: nextPairs };
                              })
                            }
                            placeholder={`Pernyataan kiri ${pIdx + 1}`}
                            className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                          />
                          <ArrowLeftRight className="w-3.5 h-3.5 text-slate-400 shrink-0 hidden sm:block" />
                          <input
                            type="text"
                            required
                            value={pair.right}
                            onChange={(e) =>
                              updateQuestion(qIdx, (prev) => {
                                const nextPairs = (prev.matchPairs ?? []).map((it, i) =>
                                  i === pIdx ? { ...it, right: e.target.value } : it
                                );
                                return { ...prev, matchPairs: nextPairs };
                              })
                            }
                            placeholder={`Pasangan kanan ${pIdx + 1}`}
                            className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                          />
                          {pairs.length > 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(qIdx, (prev) => ({
                                  ...prev,
                                  matchPairs: (prev.matchPairs ?? []).filter((_, i) => i !== pIdx),
                                }))
                              }
                              className="p-1 text-rose-500 hover:text-rose-700 self-end sm:self-center"
                              title="Hapus pasangan"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
