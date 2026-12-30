import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  PageOrientation,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import mammoth from 'mammoth';
import {
  OPTION_LETTERS,
  getQuestionType,
  parseCbtRecordRows,
  parseCbtSpreadsheet,
} from './cbtTemplate';
import type { MatchPair, QuizQuestion, QuizQuestionType } from '../types/lms';

const DOC_HEADERS = [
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

const COL_WIDTH_PCT = [4, 11, 23, 10, 10, 10, 10, 9, 13];

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const CELL_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
};

function makeCell(
  text: string,
  widthPct: number,
  opts?: { bold?: boolean; fill?: string; color?: string; center?: boolean }
): TableCell {
  return new TableCell({
    width: { size: widthPct, type: WidthType.PERCENTAGE },
    borders: CELL_BORDERS,
    shading: opts?.fill
      ? { type: ShadingType.CLEAR, color: 'auto', fill: opts.fill }
      : undefined,
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
    children: [
      new Paragraph({
        alignment: opts?.center ? AlignmentType.CENTER : AlignmentType.LEFT,
        children: [
          new TextRun({
            text,
            bold: opts?.bold ?? false,
            color: opts?.color ?? '1E293B',
            size: 18, // 9pt
            font: 'Calibri',
          }),
        ],
      }),
    ],
  });
}

function buildQuestionTable(rowsData: string[][]): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    children: DOC_HEADERS.map((h, i) =>
      makeCell(h, COL_WIDTH_PCT[i], {
        bold: true,
        fill: '1D4ED8',
        color: 'FFFFFF',
        center: i === 0 || i === 1,
      })
    ),
  });

  const bodyRows = rowsData.map(
    (cells, rIdx) =>
      new TableRow({
        children: DOC_HEADERS.map((_, cIdx) =>
          makeCell(cells[cIdx] ?? '', COL_WIDTH_PCT[cIdx], {
            bold: cIdx === 0 || cIdx === 1,
            fill: rIdx % 2 === 1 ? 'F8FAFC' : undefined,
            center: cIdx === 0 || cIdx === 1,
          })
        ),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

function questionToDocRow(q: QuizQuestion, idx: number): string[] {
  const type = getQuestionType(q);
  if (type === 'menjodohkan') {
    const pairs = q.matchPairs ?? [];
    return [
      String(idx + 1),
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
    return [String(idx + 1), 'URAIAN', q.prompt, '', '', '', '', '', q.shortAnswerKey ?? ''];
  }
  const opts = q.options ?? [];
  const key =
    type === 'mcma'
      ? (q.correctIndices ?? [])
          .map((i) => OPTION_LETTERS[i])
          .filter(Boolean)
          .join(', ')
      : OPTION_LETTERS[q.correctIndex ?? 0] ?? 'A';
  return [
    String(idx + 1),
    type === 'mcma' ? 'MCMA' : 'PG',
    q.prompt,
    opts[0] ?? '',
    opts[1] ?? '',
    opts[2] ?? '',
    opts[3] ?? '',
    opts[4] ?? '',
    key,
  ];
}

function makeDocDocument(
  headingText: string,
  subtitleText: string,
  rowsData: string[][],
  includeGuide: boolean
): Document {
  const guideChildren: Paragraph[] = includeGuide
    ? [
        new Paragraph({
          spacing: { before: 120, after: 80 },
          children: [
            new TextRun({
              text: 'Petunjuk Pengisian:',
              bold: true,
              size: 20,
              color: '0F172A',
              font: 'Calibri',
            }),
          ],
        }),
        ...[
          '• Pilihan Ganda (PG): Isi minimal 2 opsi (Opsi A–E opsional). Kunci diisi satu huruf benar, contoh: B',
          '• MCMA (Multi Jawaban): Isi minimal 2 opsi. Kunci dipisahkan koma untuk semua jawaban benar, contoh: A, C, E',
          '• Uraian Singkat (URAIAN): Biarkan Opsi A–E kosong. Isi kunci jawaban acuan (gunakan | jika ada beberapa variasi benar, contoh: Bandung | Kota Bandung).',
          '• Menjodohkan (MENJODOHKAN): Isi Opsi A–E dengan format Pernyataan = Pasangan (contoh: Jawa Barat = Bandung). Kolom kunci boleh kosong.',
          '• Poin Kuis otomatis dihitung dari jumlah jawaban benar (1 poin per jawaban/pasangan yang sesuai kunci).',
          '• Tambahkan atau hapus baris pada tabel sesuai jumlah soal, lalu simpan file (.docx) dan unggah kembali ke menu Kuis CBT.',
        ].map(
          (line) =>
            new Paragraph({
              spacing: { after: 40 },
              children: [
                new TextRun({
                  text: line,
                  size: 18,
                  color: '334155',
                  font: 'Calibri',
                }),
              ],
            })
        ),
        new Paragraph({ spacing: { after: 120 }, children: [] }),
      ]
    : [new Paragraph({ spacing: { after: 120 }, children: [] })];

  return new Document({
    sections: [
      {
        properties: {
          page: {
            size: {
              orientation: PageOrientation.LANDSCAPE,
            },
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        children: [
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { after: 60 },
            children: [
              new TextRun({
                text: headingText,
                bold: true,
                size: 28,
                color: '1E3A8A',
                font: 'Calibri',
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: subtitleText,
                italics: true,
                size: 18,
                color: '475569',
                font: 'Calibri',
              }),
            ],
          }),
          ...guideChildren,
          buildQuestionTable(rowsData),
        ],
      },
    ],
  });
}

export async function downloadCbtTemplateDocx(): Promise<void> {
  const exampleRows: string[][] = [
    ['1', 'PG', 'Hasil dari 2 + 3 × 4 adalah...', '10', '14', '20', '24', '', 'B'],
    [
      '2',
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
      '3',
      'URAIAN',
      'Apa ibu kota Provinsi Jawa Barat?',
      '',
      '',
      '',
      '',
      '',
      'Bandung | Kota Bandung',
    ],
    [
      '4',
      'MENJODOHKAN',
      'Jodohkan pulau/provinsi dengan ibu kota yang tepat.',
      'Jawa Barat = Bandung',
      'Jawa Timur = Surabaya',
      'Bali = Denpasar',
      'Sumatera Utara = Medan',
      '',
      '',
    ],
  ];

  const doc = makeDocDocument(
    'TEMPLATE SOAL KUIS CBT INTERAKTIF',
    'Ganti baris contoh di bawah dengan soal Anda (PG, MCMA, Uraian Singkat, atau Menjodohkan), lalu simpan dalam format .docx untuk diunggah kembali.',
    exampleRows,
    true
  );

  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, 'template-soal-cbt.docx');
}

export async function exportQuizQuestionsToDocx(
  questions: QuizQuestion[],
  quizTitle: string
): Promise<void> {
  const rows = questions.map((q, idx) => questionToDocRow(q, idx));
  const doc = makeDocDocument(
    quizTitle ? `DAFTAR SOAL CBT: ${quizTitle.toUpperCase()}` : 'DAFTAR SOAL KUIS CBT',
    `Total ${questions.length} soal · Format tabel siap diedit di Microsoft Word / Google Docs dan diunggah kembali (.docx).`,
    rows,
    false
  );
  const slug = (quizTitle || 'kuis-cbt')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, `soal-cbt-${slug || 'kuis'}.docx`);
}

function normalizeHeaderKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function parsePlainTextQuestions(text: string): { questions: QuizQuestion[]; errors: string[] } {
  const questions: QuizQuestion[] = [];
  const errors: string[] = [];

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // Split into question blocks starting with e.g. "1." or "1)" or "Soal 1:"
  const blocks: string[][] = [];
  let current: string[] = [];
  const startRegex = /^(?:soal\s*)?\d+\s*[.):-]\s*/i;

  for (const line of lines) {
    if (startRegex.test(line)) {
      if (current.length > 0) blocks.push(current);
      current = [line.replace(startRegex, '').trim()];
    } else if (current.length > 0) {
      current.push(line);
    }
  }
  if (current.length > 0) blocks.push(current);

  blocks.forEach((block, bIdx) => {
    const first = block[0] ?? '';
    let qType: QuizQuestionType = 'pg';
    let promptText = first;

    const tagMatch = first.match(/^\[(PG|MCMA|URAIAN|ESAI|ESSAY|MENJODOHKAN)\]\s*/i);
    if (tagMatch) {
      const tag = tagMatch[1].toUpperCase();
      if (tag === 'MCMA') qType = 'mcma';
      else if (tag === 'URAIAN' || tag === 'ESAI' || tag === 'ESSAY') qType = 'uraian';
      else if (tag === 'MENJODOHKAN') qType = 'menjodohkan';
      else qType = 'pg';
      promptText = first.slice(tagMatch[0].length).trim();
    }

    const opts: string[] = [];
    const pairs: MatchPair[] = [];
    let keyRaw = '';
    const extraPromptLines: string[] = [];

    for (let i = 1; i < block.length; i += 1) {
      const line = block[i];
      const keyMatch = line.match(/^(?:kunci|jawaban|kunci jawaban)\s*[:=]\s*(.+)$/i);
      if (keyMatch) {
        keyRaw = keyMatch[1].trim();
        continue;
      }
      const optMatch = line.match(/^([A-Ea-e])\s*[.)]\s*(.+)$/);
      if (optMatch) {
        const idx = OPTION_LETTERS.indexOf(optMatch[1].toUpperCase() as (typeof OPTION_LETTERS)[number]);
        const body = optMatch[2].trim();
        if (qType === 'menjodohkan') {
          const sep = body.includes('=') ? '=' : body.includes('::') ? '::' : '';
          if (sep) {
            const parts = body.split(sep);
            const left = (parts[0] ?? '').trim();
            const right = parts.slice(1).join(sep).trim();
            if (left && right) pairs.push({ left, right });
          }
        } else if (idx >= 0) {
          opts[idx] = body;
        }
        continue;
      }
      if (qType === 'menjodohkan' && line.includes('=')) {
        const parts = line.split('=');
        const left = (parts[0] ?? '').trim();
        const right = parts.slice(1).join('=').trim();
        if (left && right) pairs.push({ left, right });
        continue;
      }
      extraPromptLines.push(line);
    }

    const fullPrompt = [promptText, ...extraPromptLines].filter(Boolean).join(' ').trim();
    if (!fullPrompt) {
      errors.push(`Soal #${bIdx + 1}: teks pertanyaan kosong.`);
      return;
    }

    const id = `doc_${Date.now().toString(36)}_${bIdx}_${Math.random().toString(36).slice(2, 5)}`;

    if (qType === 'uraian') {
      questions.push({ id, type: 'uraian', prompt: fullPrompt, shortAnswerKey: keyRaw });
      return;
    }
    if (qType === 'menjodohkan') {
      if (pairs.length < 2) {
        errors.push(`Soal #${bIdx + 1} (Menjodohkan): minimal 2 pasangan "Kiri = Kanan".`);
        return;
      }
      questions.push({ id, type: 'menjodohkan', prompt: fullPrompt, matchPairs: pairs });
      return;
    }

    const cleanOpts = opts.map((o) => o ?? '');
    if (cleanOpts.filter((v) => v.trim()).length < 2) {
      // Fallback: if no options and not explicitly PG/MCMA, treat as Uraian Singkat
      if (!tagMatch) {
        questions.push({ id, type: 'uraian', prompt: fullPrompt, shortAnswerKey: keyRaw });
        return;
      }
      errors.push(`Soal #${bIdx + 1}: minimal membutuhkan 2 opsi jawaban (A–E).`);
      return;
    }

    const finalOpts = cleanOpts.length < 4 ? [...cleanOpts, ...Array(4 - cleanOpts.length).fill('')] : cleanOpts.slice(0, 5);
    const keyTokens = keyRaw
      .split(/[,;/\s]+/)
      .map((t) => OPTION_LETTERS.indexOf(t.trim().toUpperCase().slice(0, 1) as (typeof OPTION_LETTERS)[number]))
      .filter((i) => i >= 0 && i < finalOpts.length);

    if (qType === 'mcma' || (!tagMatch && keyTokens.length > 1)) {
      questions.push({
        id,
        type: 'mcma',
        prompt: fullPrompt,
        options: finalOpts,
        correctIndices: keyTokens.length > 0 ? Array.from(new Set(keyTokens)).sort((a, b) => a - b) : [0],
      });
      return;
    }

    questions.push({
      id,
      type: 'pg',
      prompt: fullPrompt,
      options: finalOpts,
      correctIndex: keyTokens[0] ?? 0,
    });
  });

  return { questions, errors };
}

export async function parseCbtDocx(
  file: File
): Promise<{ questions: QuizQuestion[]; errors: string[] }> {
  const arrayBuffer = await file.arrayBuffer();
  const htmlResult = await mammoth.convertToHtml({ arrayBuffer });

  // Parse converted HTML safely off-screen using DOMParser (never injected into live DOM)
  const parser = new DOMParser();
  const parsedDoc = parser.parseFromString(htmlResult.value, 'text/html');
  const tables = Array.from(parsedDoc.querySelectorAll('table'));

  if (tables.length > 0) {
    const collectedRows: Array<Record<string, string>> = [];

    for (const table of tables) {
      const trs = Array.from(table.querySelectorAll('tr'));
      if (trs.length < 2) continue;

      const headerCells = Array.from(trs[0].querySelectorAll('th, td')).map((cell) =>
        (cell.textContent ?? '').replace(/\s+/g, ' ').trim()
      );
      const normHeaders = headerCells.map(normalizeHeaderKey);
      const looksLikeTemplate =
        normHeaders.some((h) => h.includes('pertanyaan') || h.includes('soal')) ||
        normHeaders.some((h) => h.includes('jenis'));

      if (!looksLikeTemplate) continue;

      for (let r = 1; r < trs.length; r += 1) {
        const cellTexts = Array.from(trs[r].querySelectorAll('th, td')).map((cell) =>
          (cell.textContent ?? '').replace(/\s+/g, ' ').trim()
        );
        if (cellTexts.every((v) => !v)) continue;

        const rowObj: Record<string, string> = {};
        headerCells.forEach((h, cIdx) => {
          const fallbackHeader = DOC_HEADERS[cIdx] ?? `Kolom ${cIdx + 1}`;
          rowObj[h || fallbackHeader] = cellTexts[cIdx] ?? '';
        });
        collectedRows.push(rowObj);
      }
    }

    if (collectedRows.length > 0) {
      return parseCbtRecordRows(collectedRows);
    }
  }

  // Fallback: extract plain text and parse numbered question blocks
  const textResult = await mammoth.extractRawText({ arrayBuffer });
  return parsePlainTextQuestions(textResult.value);
}

export async function parseCbtDocumentFile(
  file: File
): Promise<{ questions: QuizQuestion[]; errors: string[] }> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.docx')) {
    return parseCbtDocx(file);
  }
  if (lower.endsWith('.txt')) {
    const content = await file.text();
    return parsePlainTextQuestions(content);
  }
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || lower.endsWith('.csv')) {
    return parseCbtSpreadsheet(file);
  }
  throw new Error('Format dokumen belum didukung. Gunakan file Word (.docx) sesuai Template Soal CBT.');
}
