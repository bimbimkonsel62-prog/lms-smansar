import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  FileSpreadsheet,
  FileText,
  Upload,
  Pencil,
  Trash2,
  ChevronLeft,
  ChevronRight,
  X,
  CheckCircle2,
  AlertTriangle,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import type { InstitutionSetting } from '../types/lms';
import {
  exportToExcel,
  exportToPdf,
  parseSpreadsheetFile,
  type ExportColumn,
} from '../lib/exportUtils';

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  mono?: boolean;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T, index: number) => React.ReactNode;
  exportValue: (row: T, index: number) => string | number;
  searchValue: (row: T) => string;
}

export type ImportMode = 'overwrite_matching' | 'replace_all' | 'append_skip';

interface MasterDataTableProps<T> {
  title: string;
  subtitle: string;
  rows: T[];
  columns: TableColumn<T>[];
  getRowId: (row: T) => string;
  institution: InstitutionSetting;
  exportFileName: string;
  templateHeaders?: string[];
  onAddClick?: () => void;
  onEditClick?: (row: T) => void;
  onDeleteClick?: (row: T) => Promise<void> | void;
  onImportRows?: (
    parsedRows: Record<string, string>[],
    mode: ImportMode
  ) => Promise<{ inserted: number; updated: number; skipped: number }>;
  emptyActionLabel?: string;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
  onToggleSelectAll?: (pageIds: string[]) => void;
}

export function MasterDataTable<T>({
  title,
  subtitle,
  rows,
  columns,
  getRowId,
  institution,
  exportFileName,
  templateHeaders,
  onAddClick,
  onEditClick,
  onDeleteClick,
  onImportRows,
  emptyActionLabel = 'Tambah Data Pertama',
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
}: MasterDataTableProps<T>) {
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Import modal state
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>('overwrite_matching');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [confirmDeleteRow, setConfirmDeleteRow] = useState<T | null>(null);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      columns.some((col) => col.searchValue(row).toLowerCase().includes(q))
    );
  }, [rows, columns, search]);

  const sortedRows = useMemo(() => {
    if (!sortKey) return filteredRows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col) return filteredRows;

    const getVal = (row: T) =>
      col.sortValue ? col.sortValue(row) : col.searchValue(row);

    return [...filteredRows].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') {
        cmp = va - vb;
      } else {
        cmp = String(va).localeCompare(String(vb), 'id', {
          numeric: true,
          sensitivity: 'base',
        });
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filteredRows, columns, sortKey, sortDir]);

  const handleToggleSort = (colKey: string) => {
    if (sortKey !== colKey) {
      setSortKey(colKey);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortKey(null);
      setSortDir('asc');
    }
    setPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePage = Math.min(page, totalPages);

  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, safePage, pageSize]);

  const exportColumns: ExportColumn<T>[] = useMemo(
    () => [
      { header: 'No', accessor: (_row, idx) => idx + 1 },
      ...columns.map((col) => ({
        header: col.header,
        accessor: col.exportValue,
      })),
    ],
    [columns]
  );

  const handleExportExcel = () => {
    exportToExcel(sortedRows, exportColumns, title, exportFileName);
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      await exportToPdf(
        sortedRows,
        exportColumns,
        title,
        exportFileName,
        institution
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFile || !onImportRows) return;
    setImporting(true);
    setImportMessage(null);
    try {
      const parsed = await parseSpreadsheetFile(importFile);
      if (parsed.length === 0) {
        setImportMessage({
          type: 'error',
          text: 'File kosong atau format kolom tidak terbaca.',
        });
        return;
      }
      const result = await onImportRows(parsed, importMode);
      setImportMessage({
        type: 'success',
        text: `Impor selesai: ${result.inserted} ditambahkan, ${result.updated} ditimpa, ${result.skipped} dilewati.`,
      });
      setImportFile(null);
    } catch (err) {
      setImportMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengimpor file.',
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="surface-3d rounded-2xl overflow-hidden">
      {/* Toolbar Header */}
      <div className="p-5 border-b border-slate-200 bg-white flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari data..."
              className="pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs text-slate-900 w-48 sm:w-56 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
            />
          </div>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={filteredRows.length === 0}
            className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>Ekspor Excel</span>
          </button>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={filteredRows.length === 0 || exportingPdf}
            className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
          >
            <FileText className="w-4 h-4 text-red-600" />
            <span>{exportingPdf ? 'Membuat PDF...' : 'Ekspor PDF'}</span>
          </button>

          {onImportRows && (
            <button
              type="button"
              onClick={() => {
                setImportMessage(null);
                setImportOpen(true);
              }}
              className="btn-3d-secondary px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-4 h-4 text-blue-700" />
              <span>Impor / Timpa</span>
            </button>
          )}

          {onAddClick && (
            <button
              type="button"
              onClick={onAddClick}
              className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Data</span>
            </button>
          )}
        </div>
      </div>

      {/* Table Viewport with Vertical Scrollbar & Sticky Header */}
      {filteredRows.length === 0 ? (
        <div className="p-12 text-center bg-white">
          <p className="text-sm font-semibold text-slate-800">
            {rows.length === 0
              ? 'Belum ada data tersimpan pada tabel ini.'
              : 'Tidak ada data yang sesuai dengan kata kunci pencarian.'}
          </p>
          <p className="text-xs text-slate-500 mt-1 mb-5">
            {rows.length === 0
              ? 'Tambahkan data satu per satu atau unggah file Excel/CSV secara massal.'
              : 'Coba ubah atau hapus kata kunci pencarian Anda.'}
          </p>
          {rows.length === 0 && onAddClick && (
            <button
              type="button"
              onClick={onAddClick}
              className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{emptyActionLabel}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 shadow-xs">
              <tr>
                {selectedIds && onToggleSelectAll && (
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua baris pada halaman ini"
                      checked={
                        paginatedRows.length > 0 &&
                        paginatedRows.every((r) => selectedIds.has(getRowId(r)))
                      }
                      onChange={() =>
                        onToggleSelectAll(paginatedRows.map((r) => getRowId(r)))
                      }
                    />
                  </th>
                )}
                <th className="py-3 px-4 text-xs font-semibold text-slate-600 w-14 tabular-nums">
                  No
                </th>
                {columns.map((col) => {
                  const isSortable = col.sortable !== false;
                  const isActive = sortKey === col.key;
                  const alignClass =
                    col.align === 'right'
                      ? 'justify-end text-right'
                      : col.align === 'center'
                        ? 'justify-center text-center'
                        : 'justify-start text-left';
                  return (
                    <th
                      key={col.key}
                      className="py-2.5 px-4 text-xs font-semibold text-slate-600 whitespace-nowrap"
                    >
                      {isSortable ? (
                        <button
                          type="button"
                          onClick={() => handleToggleSort(col.key)}
                          title={`Urutkan ${col.header} (Ascending / Descending)`}
                          className={`w-full inline-flex items-center gap-1.5 hover:text-blue-700 transition-colors ${alignClass} ${
                            isActive ? 'text-blue-700 font-bold' : ''
                          }`}
                        >
                          <span>{col.header}</span>
                          {isActive ? (
                            sortDir === 'asc' ? (
                              <ArrowUp className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <ArrowDown className="w-3.5 h-3.5 shrink-0" />
                            )
                          ) : (
                            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          )}
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  );
                })}
                {(onEditClick || onDeleteClick) && (
                  <th className="py-3 px-4 text-xs font-semibold text-slate-600 text-right whitespace-nowrap">
                    Aksi
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {paginatedRows.map((row, idx) => {
                const rowId = getRowId(row);
                const rowNumber = (safePage - 1) * pageSize + idx + 1;
                return (
                  <tr
                    key={rowId}
                    className={`hover:bg-blue-50/40 transition-colors ${
                      selectedIds?.has(rowId) ? 'bg-blue-50/60' : ''
                    }`}
                  >
                    {selectedIds && onToggleSelect && (
                      <td className="py-2.5 px-4">
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${rowId}`}
                          checked={selectedIds.has(rowId)}
                          onChange={() => onToggleSelect(rowId)}
                        />
                      </td>
                    )}
                    <td className="py-2.5 px-4 text-xs text-slate-500 font-mono tabular-nums">
                      {rowNumber}
                    </td>
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`py-2.5 px-4 text-slate-800 ${
                          col.mono ? 'font-mono text-xs tabular-nums' : 'text-sm'
                        } ${
                          col.align === 'right'
                            ? 'text-right'
                            : col.align === 'center'
                              ? 'text-center'
                              : 'text-left'
                        }`}
                      >
                        {col.render(row, rowNumber - 1)}
                      </td>
                    ))}
                    {(onEditClick || onDeleteClick) && (
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {onEditClick && (
                            <button
                              type="button"
                              onClick={() => onEditClick(row)}
                              title="Edit Data"
                              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-blue-700 hover:border-blue-300 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {onDeleteClick && (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteRow(row)}
                              title="Hapus Data"
                              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:text-red-600 hover:border-red-300 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination Footer */}
      <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex items-center gap-3">
          <span className="tabular-nums">
            Menampilkan{' '}
            <strong className="text-slate-900">
              {filteredRows.length === 0 ? 0 : (safePage - 1) * pageSize + 1}
            </strong>
            {' - '}
            <strong className="text-slate-900">
              {Math.min(safePage * pageSize, filteredRows.length)}
            </strong>{' '}
            dari <strong className="text-slate-900">{filteredRows.length}</strong> data
          </span>

          <select
            aria-label="Baris per halaman"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-slate-800 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value={10}>10 / hal</option>
            <option value={25}>25 / hal</option>
            <option value={50}>50 / hal</option>
            <option value={100}>100 / hal</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span>Sebelumnya</span>
          </button>

          <span className="px-3 py-1.5 font-mono text-xs font-semibold text-slate-800 tabular-nums">
            {safePage} / {totalPages}
          </span>

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>Berikutnya</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {confirmDeleteRow && onDeleteClick && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="surface-3d rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-600">
              <div className="w-10 h-10 rounded-xl bg-red-50 border border-red-200 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Konfirmasi Hapus Data
                </h3>
                <p className="text-xs text-slate-500">
                  Kode / ID: <span className="font-mono">{getRowId(confirmDeleteRow)}</span>
                </p>
              </div>
            </div>
            <p className="text-sm text-slate-600">
              Data yang dihapus akan langsung hilang dari database cloud. Lanjutkan menghapus data ini?
            </p>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteRow(null)}
                className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = confirmDeleteRow;
                  setConfirmDeleteRow(null);
                  await onDeleteClick(target);
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors whitespace-nowrap"
              >
                Ya, Hapus Data
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Import with Overwrite Mode Modal */}
      {importOpen && onImportRows && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="surface-3d rounded-2xl max-w-lg w-full p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Unggah / Impor {title}
                </h3>
                <p className="text-xs text-slate-500">
                  Format file: Excel (.xlsx / .xls) atau CSV
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {templateHeaders && templateHeaders.length > 0 && (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                <p className="font-semibold mb-1">Nama Kolom Header yang Didukung:</p>
                <p className="font-mono text-slate-600">{templateHeaders.join(', ')}</p>
              </div>
            )}

            <form onSubmit={handleImportSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-2">
                  Pilih Mode Pembaruan Data
                </label>
                <div className="space-y-2">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white cursor-pointer hover:border-blue-400">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'overwrite_matching'}
                      onChange={() => setImportMode('overwrite_matching')}
                      className="mt-0.5"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-slate-900 block">
                        Mode Timpa (Perbarui Kode yang Sama)
                      </span>
                      <span className="text-slate-500">
                        Menimpa data lama jika NIS/NIP/Kode cocok, dan menambahkan data baru.
                      </span>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white cursor-pointer hover:border-blue-400">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'replace_all'}
                      onChange={() => setImportMode('replace_all')}
                      className="mt-0.5"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-slate-900 block">
                        Mode Timpa Penuh (Ganti Semua Isi Tabel)
                      </span>
                      <span className="text-slate-500">
                        Menghapus seluruh isi tabel lama lalu menimpanya dengan isi file unggahan.
                      </span>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 bg-white cursor-pointer hover:border-blue-400">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importMode === 'append_skip'}
                      onChange={() => setImportMode('append_skip')}
                      className="mt-0.5"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-slate-900 block">
                        Mode Tambah Saja (Lewati Kode Sudah Ada)
                      </span>
                      <span className="text-slate-500">
                        Hanya menyisipkan baris baru tanpa mengubah data lama.
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Pilih File (.xlsx, .xls, .csv)
                </label>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  required
                  onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border file:border-slate-300 file:text-xs file:font-semibold file:bg-white file:text-slate-800 hover:file:bg-slate-50"
                />
              </div>

              {importMessage && (
                <div
                  className={`flex items-start gap-2 p-3 rounded-xl text-xs border ${
                    importMessage.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{importMessage.text}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="btn-3d-secondary px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={!importFile || importing}
                  className="btn-3d-primary px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap disabled:opacity-50"
                >
                  {importing ? 'Memproses...' : 'Mulai Impor Data'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
