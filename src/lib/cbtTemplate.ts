import * as XLSX from 'xlsx';
import { parseSpreadsheetFile, pickRowField } from './exportUtils';
import type { MatchPair, QuizQuestion, QuizQuestionType } from '../types/lms';

export const QUIZ_TYPE_LABELS: Record<QuizQuestionType, string> = {
  pg: 'Pilihan Ganda',
  mcma: 'MCMA (Multi Jawaban)',
  uraian: 'Uraian Singkat',
  menjodohkan: 'Menjodohkan',
};

export const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E'] as const;

export function getQuestionType(q: QuizQuestion): QuizQuestionType {
  if (q.type === 'mcma' || q.type === 'uraian' || q.type === 'menjodohkan' || q.type === 'pg') {
    return q.type;
  }
  return 'pg';
}

export function createEmptyQuestion(type: QuizQuestionType, index: number): QuizQuestion {
  const id = `q_${Date.now().toString(36)}_${index}_${Math.random().toString(36).slice(2, 5)}`;
  if (type === 'mcma') {
    return {
      id,
      type: 'mcma',
      prompt: '',
      options: ['', '', '', ''],
      correctIndices: [0],
    };
  }
  if (type === 'uraian') {
    return {
      id,
      type: 'uraian',
      prompt: '',
      shortAnswerKey: '',
    };
  }
  if (type === 'menjodohkan') {
    return {
      id,
      type: 'menjodohkan',
      prompt: 'Jodohkan pernyataan di kolom kiri dengan pasangan yang tepat di kolom kanan.',
      matchPairs: [
        { left: '', right: '' },
        { left: '', right: '' },
        { left: '', right: '' },
      ],
    };
  }
  return {
    id,
    type: 'pg',
    prompt: '',
    options: ['', '', '', ''],
    correctIndex: 0,
  };
}

/** Deterministic PRNG (Mulberry32) seeded by string so student shuffle order stays stable during session */
function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function shuffleArraySeeded<T>(items: T[], seedStr: string): T[] {
  const arr = [...items];
  let state = hashSeed(seedStr) || 1;
  const rand = () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function shuffleArrayRandom<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

const TEMPLATE_HEADERS = [
  'No',
  'Jenis Soal',
  'Pertanyaan',
  'Opsi A',
  'Opsi B',
  'Opsi C',
  'Opsi D',
  'Opsi E',
  'Kunci Jawaban',
];

export function downloadCbtTemplateExcel(): void {
  const exampleRows: Array<Array<string | number>> = [
    [
      1,
      'PG',
      'Hasil dari 2 + 3 × 4 adalah...',
      '10',
      '14',
      '20',
      '24',
      '',
      'B',
    ],
    [
      2,
      'MCMA',
      'Manakah di antara berikut yang merupakan bilangan prima?',
      '2',
      '4',
      '7',
      '9',
      '11',
      'A, C, E',
    ],
    [
      3,
      'URAIAN',
      'Tuliskan rumus luas segitiga beserta keterangan simbolnya!',
      '',
      '',
      '',
      '',
      '',
      'L = 1/2 × a × t (a = alas, t = tinggi)',
    ],
    [
      4,
      'MENJODOHKAN',
      'Jodohkan pulau dengan ibu kota provinsi yang terletak di dalamnya.',
      'Jawa Barat = Bandung',
      'Jawa Timur = Surabaya',
      'Bali = Denpasar',
      'Sumatera Utara = Medan',
      '',
      '',
    ],
  ];

  const guideRows: Array<Array<string>> = [
    ['PETUNJUK PENGISIAN TEMPLATE SOAL CBT'],
    [''],
    ['Jenis Soal', 'Kode yang Ditulis', 'Cara Mengisi Kolom Opsi A–E', 'Cara Mengisi Kunci Jawaban'],
    [
      'Pilihan Ganda',
      'PG',
      'Isi minimal 2 opsi (Opsi A s.d. D, Opsi E opsional).',
      'Satu huruf jawaban benar: A / B / C / D / E',
    ],
    [
      'MCMA (Pilihan Jamak)',
      'MCMA',
      'Isi minimal 2 opsi (Opsi A s.d. D, Opsi E opsional).',
      'Pisahkan huruf jawaban benar dengan koma, contoh: A, C, E',
    ],
    [
      'Uraian Singkat',
      'URAIAN',
      'Biarkan kolom Opsi A–E kosong.',
      'Isi jawaban acuan untuk memudahkan koreksi guru (opsional).',
    ],
    [
      'Menjodohkan',
      'MENJODOHKAN',
      'Isi tiap opsi dengan format: Pernyataan = Pasangan (contoh: Jawa Barat = Bandung).',
      'Biarkan kosong (pasangan sudah dibaca dari format Pernyataan = Pasangan).',
    ],
    [''],
    ['Catatan:', 'Hapus baris contoh pada sheet "Template Soal CBT" lalu isi dengan soal Anda.'],
    ['Format File:', 'Dapat diunggah kembali dalam format .xlsx atau .csv.'],
  ];

  const wb = XLSX.utils.book_new();
  const wsMain = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS, ...exampleRows]);
  wsMain['!cols'] = [
    { wch: 6 },
    { wch: 15 },
    { wch: 48 },
    { wch: 24 },
    { wch: 24 },
    { wch: 24 },
    { wch: 24 },
    { wch: 18 },
    { wch: 30 },
  ];

  const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 24 }, { wch: 18 }, { wch: 52 }, { wch: 46 }];

  XLSX.utils.book_append_sheet(wb, wsMain, 'Template Soal CBT');
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Petunjuk Pengisian');
  XLSX.writeFile(wb, 'template-soal-cbt.xlsx');
}

export function exportQuizQuestionsToExcel(questions: QuizQuestion[], quizTitle: string): void {
  const rows = questions.map((q, idx) => {
    const type = getQuestionType(q);
    if (type === 'menjodohkan') {
      const pairs = q.matchPairs ?? [];
      return [
        idx + 1,
        'MENJODOHKAN',
        q.prompt,
        pairs[0] ? `${pairs[0].left} = ${pairs[0].right}` : '',
        pairs[1] ? `${pairs[1].left} = ${pairs[1].right}` : '',
        pairs[2] ? `${pairs[2].left} = ${pairs[2].right}` : '',
        pairs[3] ? `${pairs[3].left} = ${pairs[3].right}` : '',
        pairs[4] ? `${pairs[4].left} = ${pairs[4].right}` : '',
        '',
      ];
    }
    if (type === 'uraian') {
      return [idx + 1, 'URAIAN', q.prompt, '', '', '', '', '', q.shortAnswerKey ?? ''];
    }
    const opts = q.options ?? [];
    const key =
      type === 'mcma'
        ? (q.correctIndices ?? []).map((i) => OPTION_LETTERS[i]).filter(Boolean).join(', ')
        : OPTION_LETTERS[q.correctIndex ?? 0] ?? 'A';
    return [
      idx + 1,
      type === 'mcma' ? 'MCMA' : 'PG',
      q.prompt,
      opts[0] ?? '',
      opts[1] ?? '',
      opts[2] ?? '',
      opts[3] ?? '',
      opts[4] ?? '',
      key,
    ];
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS, ...rows]);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 15 },
    { wch: 48 },
    { wch: 24 },
    { wch: 24 },
    { wch: 24 },
    { wch: 24 },
    { wch: 18 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Daftar Soal CBT');
  const slug = (quizTitle || 'kuis-cbt')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  XLSX.writeFile(wb, `soal-cbt-${slug || 'kuis'}.xlsx`);
}

function normalizeQuizType(raw: string): QuizQuestionType | null {
  const clean = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  if (!clean) return 'pg';
  if (clean.includes('mcma') || clean.includes('kompleks') || clean.includes('jamak') || clean.includes('multi')) {
    return 'mcma';
  }
  if (clean.includes('uraian') || clean.includes('esai') || clean.includes('essay') || clean.includes('isian') || clean.includes('singkat')) {
    return 'uraian';
  }
  if (clean.includes('jodoh') || clean.includes('match')) {
    return 'menjodohkan';
  }
  if (clean.includes('pg') || clean.includes('pilihan ganda') || clean.includes('ganda') || clean.includes('choice')) {
    return 'pg';
  }
  return null;
}

function letterToOptionIndex(raw: string): number {
  const ch = raw.trim().toUpperCase().slice(0, 1);
  return OPTION_LETTERS.indexOf(ch as (typeof OPTION_LETTERS)[number]);
}

function parseMatchPairCell(raw: string): MatchPair | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const sep = trimmed.includes('=') ? '=' : trimmed.includes('::') ? '::' : trimmed.includes('|') ? '|' : '';
  if (!sep) return null;
  const parts = trimmed.split(sep);
  const left = (parts[0] ?? '').trim();
  const right = parts.slice(1).join(sep).trim();
  if (!left || !right) return null;
  return { left, right };
}

export function parseCbtRecordRows(
  rows: Array<Record<string, string>>
): { questions: QuizQuestion[]; errors: string[] } {
  const questions: QuizQuestion[] = [];
  const errors: string[] = [];

  rows.forEach((row, rowIdx) => {
    const lineNo = rowIdx + 2;
    const rawType = pickRowField(row, ['Jenis Soal', 'Tipe Soal', 'Jenis', 'Tipe', 'Type']);
    const type = normalizeQuizType(rawType);
    const prompt = pickRowField(row, ['Pertanyaan', 'Soal', 'Prompt', 'Question']);
    const keyRaw = pickRowField(row, ['Kunci Jawaban', 'Kunci', 'Jawaban', 'Answer']);

    if (!type) {
      errors.push(`Baris ${lineNo}: jenis soal "${rawType}" tidak dikenali (gunakan PG / MCMA / URAIAN / MENJODOHKAN).`);
      return;
    }
    if (!prompt) {
      errors.push(`Baris ${lineNo}: pertanyaan masih kosong.`);
      return;
    }

    const optCells = [
      pickRowField(row, ['Opsi A', 'Pilihan A', 'A']),
      pickRowField(row, ['Opsi B', 'Pilihan B', 'B']),
      pickRowField(row, ['Opsi C', 'Pilihan C', 'C']),
      pickRowField(row, ['Opsi D', 'Pilihan D', 'D']),
      pickRowField(row, ['Opsi E', 'Pilihan E', 'E']),
    ];

    const id = `imp_${Date.now().toString(36)}_${rowIdx}_${Math.random().toString(36).slice(2, 5)}`;

    if (type === 'uraian') {
      questions.push({
        id,
        type: 'uraian',
        prompt,
        shortAnswerKey: keyRaw,
      });
      return;
    }

    if (type === 'menjodohkan') {
      const pairs: MatchPair[] = [];
      for (const cell of optCells) {
        const parsed = parseMatchPairCell(cell);
        if (parsed) pairs.push(parsed);
      }
      if (pairs.length < 2 && keyRaw) {
        for (const chunk of keyRaw.split(';')) {
          const parsed = parseMatchPairCell(chunk);
          if (parsed) pairs.push(parsed);
        }
      }
      if (pairs.length < 2) {
        errors.push(`Baris ${lineNo}: soal Menjodohkan minimal memiliki 2 pasangan dengan format "Pernyataan = Pasangan".`);
        return;
      }
      questions.push({
        id,
        type: 'menjodohkan',
        prompt,
        matchPairs: pairs,
      });
      return;
    }

    // PG or MCMA
    const cleanOptions = optCells.filter((v, idx) => idx < 4 || v !== '');
    if (cleanOptions.filter((v) => v.trim() !== '').length < 2) {
      errors.push(`Baris ${lineNo}: soal ${type.toUpperCase()} minimal membutuhkan 2 opsi jawaban.`);
      return;
    }

    if (type === 'mcma') {
      const indices = Array.from(
        new Set(
          keyRaw
            .split(/[,;/\s]+/)
            .map((tok) => letterToOptionIndex(tok))
            .filter((i) => i >= 0 && i < cleanOptions.length)
        )
      ).sort((a, b) => a - b);

      questions.push({
        id,
        type: 'mcma',
        prompt,
        options: cleanOptions,
        correctIndices: indices.length > 0 ? indices : [0],
      });
      return;
    }

    // PG
    const idx = letterToOptionIndex(keyRaw);
    questions.push({
      id,
      type: 'pg',
      prompt,
      options: cleanOptions,
      correctIndex: idx >= 0 && idx < cleanOptions.length ? idx : 0,
    });
  });

  return { questions, errors };
}

export async function parseCbtSpreadsheet(
  file: File
): Promise<{ questions: QuizQuestion[]; errors: string[] }> {
  const rows = await parseSpreadsheetFile(file);
  return parseCbtRecordRows(rows);
}

export function countQuestionsByType(questions: QuizQuestion[]): Record<QuizQuestionType, number> {
  const counts: Record<QuizQuestionType, number> = {
    pg: 0,
    mcma: 0,
    uraian: 0,
    menjodohkan: 0,
  };
  for (const q of questions) {
    counts[getQuestionType(q)] += 1;
  }
  return counts;
}
