import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { InstitutionSetting } from '../types/lms';

export interface ExportColumn<T> {
  header: string;
  accessor: (row: T, index: number) => string | number;
}

export function exportToExcel<T>(
  rows: T[],
  columns: ExportColumn<T>[],
  sheetName: string,
  fileName: string
): void {
  const headers = columns.map((c) => c.header);
  const body = rows.map((row, idx) => columns.map((c) => c.accessor(row, idx)));
  const worksheet = XLSX.utils.aoa_to_sheet([headers, ...body]);

  // Auto-fit column widths gracefully
  worksheet['!cols'] = columns.map((col, colIdx) => {
    const maxCell = Math.max(
      col.header.length,
      ...body.map((r) => String(r[colIdx] ?? '').length)
    );
    return { wch: Math.min(Math.max(maxCell + 4, 12), 42) };
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  XLSX.writeFile(workbook, `${fileName}.xlsx`);
}

async function loadImageAsDataUrl(src: string): Promise<string | null> {
  if (!src) return null;
  if (src.startsWith('data:image/')) return src;
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read image'));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function exportToPdf<T>(
  rows: T[],
  columns: ExportColumn<T>[],
  reportTitle: string,
  fileName: string,
  institution: InstitutionSetting
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  const [dinasImg, schoolImg] = await Promise.all([
    loadImageAsDataUrl(institution.dinasLogoData),
    loadImageAsDataUrl(institution.schoolLogoData),
  ]);

  // Official Letterhead (Kop Surat)
  if (dinasImg) {
    try {
      doc.addImage(dinasImg, 'JPEG', 14, 10, 20, 20);
    } catch {
      // Ignore unsupported image format fallback
    }
  }
  if (schoolImg) {
    try {
      doc.addImage(schoolImg, 'JPEG', pageWidth - 34, 10, 20, 20);
    } catch {
      // Ignore unsupported image format fallback
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(institution.title1 || 'PEMERINTAH PROVINSI', pageWidth / 2, 13.5, { align: 'center' });

  doc.setFontSize(10.5);
  doc.text(institution.title2 || 'DINAS PENDIDIKAN PROVINSI', pageWidth / 2, 18.5, { align: 'center' });

  doc.setFontSize(13);
  doc.text(institution.title3 || 'NAMA SEKOLAH', pageWidth / 2, 24, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(institution.title4 || '', pageWidth / 2, 29, { align: 'center' });

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.7);
  doc.line(14, 33, pageWidth - 14, 33);
  doc.setLineWidth(0.2);
  doc.line(14, 34.2, pageWidth - 14, 34.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(reportTitle, 14, 42);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Dicetak: ${new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })} · Total Data: ${rows.length}`,
    14,
    47
  );
  doc.setTextColor(15, 23, 42);

  autoTable(doc, {
    startY: 51,
    head: [columns.map((c) => c.header)],
    body: rows.map((row, idx) => columns.map((c) => String(c.accessor(row, idx) ?? ''))),
    theme: 'grid',
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
    },
    headStyles: {
      fillColor: [29, 78, 216],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 14, right: 14 },
  });

  doc.save(`${fileName}.pdf`);
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function compactHeaderKey(raw: string): string {
  return normalizeHeaderKey(raw).replace(/[^a-z0-9]/g, '');
}

export function pickRowField(
  row: Record<string, string>,
  aliases: string[]
): string {
  for (const alias of aliases) {
    const exact = row[normalizeHeaderKey(alias)];
    if (exact !== undefined && exact !== '') return exact;
  }
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const target = compactHeaderKey(alias);
    for (const [k, v] of entries) {
      if (v !== '' && compactHeaderKey(k) === target) {
        return v;
      }
    }
  }
  return '';
}

function parseCsvToGrid(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter =
    tabCount > commaCount && tabCount > semiCount
      ? '\t'
      : semiCount > commaCount
        ? ';'
        : ',';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell);
      currentCell = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
}

export async function parseSpreadsheetFile(
  file: File
): Promise<Record<string, string>[]> {
  let grid: unknown[][] = [];

  if (file.name.toLowerCase().endsWith('.csv')) {
    const text = await file.text();
    grid = parseCsvToGrid(text);
  } else {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheet = workbook.SheetNames[0];
    if (!firstSheet) return [];
    const worksheet = workbook.Sheets[firstSheet];
    grid = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
      header: 1,
      defval: '',
    });
  }

  // Locate header row: prefer first row within top 10 rows having >= 2 non-empty cells
  let headerRowIndex = -1;
  for (let i = 0; i < Math.min(grid.length, 10); i += 1) {
    const nonEmptyCount = (grid[i] || []).filter(
      (cell) => String(cell ?? '').trim() !== ''
    ).length;
    if (nonEmptyCount >= 2) {
      headerRowIndex = i;
      break;
    }
  }
  if (headerRowIndex === -1) return [];

  const headers = (grid[headerRowIndex] || []).map((h, idx) => {
    const norm = normalizeHeaderKey(String(h ?? ''));
    return norm || `__col_${idx}`;
  });

  const result: Record<string, string>[] = [];
  for (let r = headerRowIndex + 1; r < grid.length; r += 1) {
    const rawRow = grid[r] || [];
    const normalized: Record<string, string> = {};
    let hasValue = false;

    for (let c = 0; c < headers.length; c += 1) {
      const val = String(rawRow[c] ?? '').trim();
      if (val !== '') hasValue = true;
      const key = headers[c];
      if (!key.startsWith('__col_') || val !== '') {
        normalized[key] = val;
      }
    }

    if (hasValue) {
      result.push(normalized);
    }
  }

  return result;
}

export async function compressImageToDataUrl(
  file: File,
  maxDimension = 256,
  quality = 0.84
): Promise<string> {
  return await new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      URL.revokeObjectURL(objectUrl);
      resolve(dataUrl);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Gagal memproses gambar.'));
    };
    img.src = objectUrl;
  });
}
