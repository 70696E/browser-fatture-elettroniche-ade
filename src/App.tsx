import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Paperclip,
  Printer,
  RotateCcw,
  Search,
  Settings2,
  Upload,
  X,
} from 'lucide-react';
import {
  buildInvoiceDedupeKey,
  isSdiMetadataFile,
  isSupportedInvoiceExtension,
  parseInvoiceFile,
  TIPO_DOC_MAP,
  type InvoiceRecord,
  type ScanLogEntry,
  type ScanSummary,
} from './utils/invoiceParser';
import {
  buildPdfFilename,
  DEFAULT_FILENAME_OPTIONS,
  makeUniqueFilename,
  type FilenameOptions,
} from './utils/filenameBuilder';
import { generateInvoicePdf } from './utils/pdfGenerator';
import { buildZipArchive } from './utils/zipBuilder';

type SortCol = 'data' | 'direzione' | 'tipoCode' | 'numero' | 'controparte' | 'piva' | 'imponibile' | 'iva' | 'totale';

function formatCurrency(val: number, currency = 'EUR'): string {
  return new Intl.NumberFormat('it-IT', {
    style: 'currency',
    currency: currency || 'EUR',
  }).format(val || 0);
}

function formatDate(iso: string): string {
  if (!iso || iso.length < 10) return iso || '-';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function collectFilesFromDataTransfer(items: DataTransferItemList): Promise<File[]> {
  const collected: File[] = [];

  const readEntry = async (entry: FileSystemEntry, prefix = ''): Promise<void> => {
    if (entry.isFile) {
      await new Promise<void>((resolve) => {
        (entry as FileSystemFileEntry).file(
          (f) => {
            const path = prefix ? `${prefix}/${f.name}` : f.name;
            try {
              Object.defineProperty(f, 'webkitRelativePath', { value: path, configurable: true });
            } catch {
              // ignore readonly in strict environments
            }
            collected.push(f);
            resolve();
          },
          () => resolve()
        );
      });
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      const readAllBatches = async (): Promise<void> => {
        const entries = await new Promise<FileSystemEntry[]>((resolve) => {
          reader.readEntries(
            (res) => resolve(res),
            () => resolve([])
          );
        });
        if (entries.length === 0) return;
        for (const child of entries) {
          await readEntry(child, nextPrefix);
        }
        await readAllBatches();
      };
      await readAllBatches();
    }
  };

  const entries: FileSystemEntry[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const webkitEntry = item.webkitGetAsEntry?.();
    if (webkitEntry) {
      entries.push(webkitEntry);
    } else {
      const f = item.getAsFile();
      if (f) collected.push(f);
    }
  }

  for (const e of entries) {
    await readEntry(e, '');
  }
  return collected;
}

export default function App() {
  const [allInvoices, setAllInvoices] = useState<InvoiceRecord[]>([]);
  const [scanSummary, setScanSummary] = useState<ScanSummary | null>(null);
  const [scanLogs, setScanLogs] = useState<ScanLogEntry[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [logFilter, setLogFilter] = useState<'all' | 'dup' | 'error'>('all');
  const [isDragging, setIsDragging] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [dirFilter, setDirFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Sorting
  const [sortCol, setSortCol] = useState<SortCol>('data');
  const [sortAsc, setSortAsc] = useState(false);

  // Gmail-style selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const lastClickedIdxRef = useRef<number | null>(null);
  const headerCheckboxRef = useRef<HTMLInputElement | null>(null);

  // PDF & Metadata Options
  const [includeMetadata, setIncludeMetadata] = useState(true);
  const [showExportSettings, setShowExportSettings] = useState(false);
  const [showVatBreakdown, setShowVatBreakdown] = useState(false);
  const [filenameOpts, setFilenameOpts] = useState<FilenameOptions>(() => {
    try {
      const saved = localStorage.getItem('fatturapa_filename_opts_v1');
      if (saved) return { ...DEFAULT_FILENAME_OPTIONS, ...JSON.parse(saved) };
    } catch {
      // ignore storage errors
    }
    return DEFAULT_FILENAME_OPTIONS;
  });

  // Preview Modal
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceRecord | null>(null);
  const [exportProgress, setExportProgress] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('fatturapa_filename_opts_v1', JSON.stringify(filenameOpts));
    } catch {
      // ignore
    }
  }, [filenameOpts]);

  const handleFileList = async (filesInput: FileList | File[] | null) => {
    const files = Array.from(filesInput || []);
    if (files.length === 0) return;

    setIsScanning(true);
    setSelectedIds(new Set());
    lastClickedIdxRef.current = null;

    const parsed: InvoiceRecord[] = [];
    const seenKeys = new Map<string, InvoiceRecord>();
    const logs: ScanLogEntry[] = [];

    let countOk = 0;
    let countDup = 0;
    let countNonInvoice = 0;
    let countMeta = 0;
    let countErrors = 0;

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const lowerName = file.name.toLowerCase();

      if (isSdiMetadataFile(lowerName)) {
        countMeta++;
        continue;
      }

      if (!isSupportedInvoiceExtension(lowerName)) {
        countNonInvoice++;
        continue;
      }

      try {
        const result = await parseInvoiceFile(file);
        if (result.invoice) {
          const inv = result.invoice;
          const key = buildInvoiceDedupeKey(inv);
          const existing = seenKeys.get(key);
          if (existing) {
            countDup++;
            existing.duplicates.push(relPath);
            logs.push({
              type: 'dup',
              path: relPath,
              message: `Duplicato di ${existing.path} (${inv.controparte}, n. ${inv.numero})`,
            });
          } else {
            seenKeys.set(key, inv);
            parsed.push(inv);
            countOk++;
            logs.push({
              type: 'ok',
              path: relPath,
              message: `${inv.direzione} · ${inv.controparte} · n. ${inv.numero} (${formatCurrency(inv.totale)})`,
            });
          }
        } else {
          countErrors++;
          logs.push({
            type: 'error',
            path: relPath,
            message: result.reason,
          });
        }
      } catch (err) {
        countErrors++;
        logs.push({
          type: 'error',
          path: relPath,
          message: err instanceof Error ? err.message : 'Errore lettura file',
        });
      }
    }

    setAllInvoices(parsed);
    setScanLogs(logs);
    setScanSummary({
      totalFiles: files.length,
      loadedUnique: countOk,
      duplicates: countDup,
      nonInvoiceIgnored: countNonInvoice,
      metadataIgnored: countMeta,
      xmlErrors: countErrors,
    });
    setIsScanning(false);
    if (countErrors > 0 && countOk === 0) {
      setShowLog(true);
    }
  };

  const availableYears = useMemo(
    () => Array.from(new Set(allInvoices.map((i) => i.anno))).sort().reverse(),
    [allInvoices]
  );

  const availableTypes = useMemo(
    () => Array.from(new Set(allInvoices.map((i) => i.tipoCode))).sort(),
    [allInvoices]
  );

  const filteredInvoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = allInvoices.filter((inv) => {
      if (yearFilter && inv.anno !== yearFilter) return false;
      if (dirFilter && inv.direzione !== dirFilter) return false;
      if (typeFilter && inv.tipoCode !== typeFilter) return false;
      if (dateFrom && inv.data && inv.data < dateFrom) return false;
      if (dateTo && inv.data && inv.data > dateTo) return false;
      if (q) {
        const cigCup = inv.riferimenti.map((r) => `${r.codiceCIG} ${r.codiceCUP} ${r.idDocumento}`).join(' ');
        const ibans = inv.pagamenti.map((p) => p.iban).join(' ');
        const hay = `${inv.controparte} ${inv.piva} ${inv.numero} ${inv.causali} ${inv.fileName} ${cigCup} ${ibans}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const vA = a[sortCol];
      const vB = b[sortCol];
      if (typeof vA === 'string' && typeof vB === 'string') {
        return sortAsc ? vA.localeCompare(vB) : vB.localeCompare(vA);
      }
      return sortAsc ? (vA as number) - (vB as number) : (vB as number) - (vA as number);
    });
  }, [allInvoices, searchQuery, yearFilter, dirFilter, typeFilter, dateFrom, dateTo, sortCol, sortAsc]);

  // Keep header checkbox indeterminate state synced
  const visibleSelectedCount = useMemo(
    () => filteredInvoices.filter((inv) => selectedIds.has(inv.id)).length,
    [filteredInvoices, selectedIds]
  );

  useEffect(() => {
    if (!headerCheckboxRef.current) return;
    headerCheckboxRef.current.indeterminate =
      visibleSelectedCount > 0 && visibleSelectedCount < filteredInvoices.length;
  }, [visibleSelectedCount, filteredInvoices.length]);

  const kpis = useMemo(() => {
    let totInv = 0;
    let totRic = 0;
    let totImp = 0;
    let totIva = 0;
    filteredInvoices.forEach((inv) => {
      if (inv.direzione === 'Inviata') totInv += inv.totale;
      else if (inv.direzione === 'Ricevuta') totRic += inv.totale;
      totImp += inv.imponibile;
      totIva += inv.iva;
    });
    return { totInv, totRic, totImp, totIva };
  }, [filteredInvoices]);

  const selectedInvoices = useMemo(
    () => filteredInvoices.filter((inv) => selectedIds.has(inv.id)),
    [filteredInvoices, selectedIds]
  );

  const selectedTotal = useMemo(
    () => selectedInvoices.reduce((acc, inv) => acc + inv.totale, 0),
    [selectedInvoices]
  );

  const vatBreakdown = useMemo(() => {
    const source = selectedInvoices.length > 0 ? selectedInvoices : filteredInvoices;
    const map = new Map<string, { aliquota: string; natura: string; direzione: string; imponibile: number; imposta: number; count: number }>();
    source.forEach((inv) => {
      const sign = inv.tipoCode === 'TD04' ? -1 : 1;
      inv.riepilogoIva.forEach((r) => {
        const key = `${inv.direzione}|${r.aliquotaIVA}|${r.natura || ''}`;
        const prev = map.get(key) || {
          aliquota: r.aliquotaIVA,
          natura: r.natura,
          direzione: inv.direzione,
          imponibile: 0,
          imposta: 0,
          count: 0,
        };
        prev.imponibile += r.imponibile * sign;
        prev.imposta += r.imposta * sign;
        prev.count += 1;
        map.set(key, prev);
      });
    });
    return Array.from(map.values()).sort((a, b) => a.direzione.localeCompare(b.direzione) || parseFloat(b.aliquota) - parseFloat(a.aliquota));
  }, [selectedInvoices, filteredInvoices]);

  const sampleFilenamePreview = useMemo(() => {
    const target = selectedInvoices[0] || filteredInvoices[0] || allInvoices[0];
    if (!target) {
      return buildPdfFilename(
        {
          id: 'sample',
          fileName: 'sample.xml',
          path: 'sample.xml',
          anno: '2026',
          data: '2026-03-15',
          direzione: 'Ricevuta',
          tipoCode: 'TD01',
          tipoLabel: 'Fattura',
          numero: '123/2026',
          divisa: 'EUR',
          controparte: 'Fornitore Esempio Srl',
          piva: '01234567890',
          cedente: {
            nome: 'Azienda Fornitrice Molto Lunga Servizi Generali Italia Srl',
            piva: '01234567890',
            codiceFiscale: '',
            regimeFiscale: 'RF01',
            regimeFiscaleLabel: 'Ordinario',
            indirizzo: '',
          },
          cessionario: {
            nome: "UNIVERSITA' DEL SOCIALE SOCIETA' COOPERATIVA SOCIALE",
            piva: '09876543210',
            codiceFiscale: '',
            regimeFiscale: '',
            regimeFiscaleLabel: '',
            indirizzo: '',
          },
          imponibile: 1000,
          iva: 220,
          totale: 1220,
          causali: '',
          linee: [],
          riepilogoIva: [],
          pagamenti: [],
          ritenute: [],
          casse: [],
          bollo: null,
          scontiGlobali: [],
          riferimenti: [],
          trasmissione: {
            idTrasmittente: '',
            progressivoInvio: '',
            formatoTrasmissione: '',
            codiceDestinatario: '',
            pecDestinatario: '',
          },
          allegati: [],
          duplicates: [],
          xmlClean: '',
        },
        filenameOpts
      );
    }
    return buildPdfFilename(target, filenameOpts);
  }, [selectedInvoices, filteredInvoices, allInvoices, filenameOpts]);

  const handleSort = (col: SortCol) => {
    if (sortCol === col) {
      setSortAsc(!sortAsc);
    } else {
      setSortCol(col);
      setSortAsc(true);
    }
  };

  const handleToggleAllVisible = () => {
    if (filteredInvoices.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (visibleSelectedCount === filteredInvoices.length) {
        filteredInvoices.forEach((inv) => next.delete(inv.id));
      } else {
        filteredInvoices.forEach((inv) => next.add(inv.id));
      }
      return next;
    });
    lastClickedIdxRef.current = null;
  };

  const handleInvertSelection = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredInvoices.forEach((inv) => {
        if (next.has(inv.id)) next.delete(inv.id);
        else next.add(inv.id);
      });
      return next;
    });
  };

  const handleRowCheckboxClick = (
    idx: number,
    invId: string,
    e: React.MouseEvent<HTMLInputElement>
  ) => {
    const isShift = e.shiftKey;
    const willCheck = !selectedIds.has(invId);

    if (isShift && lastClickedIdxRef.current !== null) {
      window.getSelection()?.removeAllRanges();
      const start = Math.min(lastClickedIdxRef.current, idx);
      const end = Math.max(lastClickedIdxRef.current, idx);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (let i = start; i <= end; i++) {
          const target = filteredInvoices[i];
          if (target) {
            if (willCheck) next.add(target.id);
            else next.delete(target.id);
          }
        }
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (willCheck) next.add(invId);
        else next.delete(invId);
        return next;
      });
    }
    lastClickedIdxRef.current = idx;
  };

  const exportSinglePdf = (inv: InvoiceRecord) => {
    const pdfBytes = generateInvoicePdf(inv, { includeMetadata });
    const filename = buildPdfFilename(inv, filenameOpts);
    triggerDownload(new Blob([pdfBytes], { type: 'application/pdf' }), filename);
  };

  const exportMultiplePdfsZip = async (invoicesToExport: InvoiceRecord[]) => {
    if (invoicesToExport.length === 0) return;
    if (invoicesToExport.length === 1) {
      exportSinglePdf(invoicesToExport[0]);
      return;
    }
    setExportProgress(`Generazione ZIP di ${invoicesToExport.length} PDF...`);
    await new Promise((r) => setTimeout(r, 20));
    const usedNames = new Set<string>();
    const entries = invoicesToExport.map((inv) => {
      const rawName = buildPdfFilename(inv, filenameOpts);
      const uniqueName = makeUniqueFilename(rawName, usedNames);
      const data = generateInvoicePdf(inv, { includeMetadata });
      return { name: uniqueName, data };
    });
    const zipBytes = buildZipArchive(entries);
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    triggerDownload(
      new Blob([zipBytes], { type: 'application/zip' }),
      `${stamp}_Fatture_PDF_${entries.length}_documenti.zip`
    );
    setExportProgress(null);
  };

  const exportMultiplePdfsIndividually = async (invoicesToExport: InvoiceRecord[]) => {
    if (invoicesToExport.length === 0) return;
    const usedNames = new Set<string>();
    for (let i = 0; i < invoicesToExport.length; i++) {
      setExportProgress(`Download PDF ${i + 1} di ${invoicesToExport.length}...`);
      const inv = invoicesToExport[i];
      const name = makeUniqueFilename(buildPdfFilename(inv, filenameOpts), usedNames);
      const bytes = generateInvoicePdf(inv, { includeMetadata });
      triggerDownload(new Blob([bytes], { type: 'application/pdf' }), name);
      if (i < invoicesToExport.length - 1) {
        await new Promise((r) => setTimeout(r, 240));
      }
    }
    setExportProgress(null);
  };

  const exportCsv = (invoicesToExport: InvoiceRecord[]) => {
    if (invoicesToExport.length === 0) return;
    const headers = [
      'Data',
      'Direzione',
      'Tipo',
      'Numero',
      'Mittente',
      'Destinatario',
      'PIVA_CF_Controparte',
      'Imponibile',
      'IVA',
      'Totale',
      'Modalita_Pagamento',
      'IBAN',
      'CIG_CUP',
      'Causale',
      'Nome_PDF_Previsto',
      'File_Sorgente',
    ];
    const csvEscape = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    const rows = invoicesToExport.map((i) => {
      const payMod = i.pagamenti.map((p) => p.modalitaLabel || p.modalita).join(' | ');
      const ibans = i.pagamenti.map((p) => p.iban).filter(Boolean).join(' | ');
      const cigCup = i.riferimenti
        .map((r) => [r.codiceCIG ? `CIG:${r.codiceCIG}` : '', r.codiceCUP ? `CUP:${r.codiceCUP}` : ''].filter(Boolean).join(' '))
        .filter(Boolean)
        .join(' | ');
      return [
        i.data,
        i.direzione,
        i.tipoCode,
        csvEscape(i.numero),
        csvEscape(i.cedente.nome),
        csvEscape(i.cessionario.nome),
        csvEscape(i.piva),
        i.imponibile.toFixed(2).replace('.', ','),
        i.iva.toFixed(2).replace('.', ','),
        i.totale.toFixed(2).replace('.', ','),
        csvEscape(payMod),
        csvEscape(ibans),
        csvEscape(cigCup),
        csvEscape(i.causali),
        csvEscape(buildPdfFilename(i, filenameOpts)),
        csvEscape(i.path),
      ].join(';');
    });
    const csvContent = '\uFEFF' + [headers.join(';')].concat(rows).join('\n');
    triggerDownload(
      new Blob([csvContent], { type: 'text/csv;charset=utf-8;' }),
      `riepilogo_fatture_${new Date().toISOString().slice(0, 10)}.csv`
    );
  };

  const downloadAttachment = (att: { nome: string; base64: string }) => {
    try {
      const bin = atob(att.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      triggerDownload(new Blob([bytes]), att.nome);
    } catch {
      // ignore invalid base64
    }
  };

  const visibleLogs = useMemo(() => {
    if (logFilter === 'all') return scanLogs;
    return scanLogs.filter((l) => l.type === logFilter);
  }, [scanLogs, logFilter]);

  return (
    <div
      className="min-h-screen bg-slate-50 text-slate-900"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer?.items) {
          const files = await collectFilesFromDataTransfer(e.dataTransfer.items);
          handleFileList(files);
        } else if (e.dataTransfer?.files) {
          handleFileList(e.dataTransfer.files);
        }
      }}
    >
      {isDragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-blue-950/30 backdrop-blur-[1px] pointer-events-none">
          <div className="rounded-xl border-2 border-dashed border-blue-600 bg-white px-8 py-6 text-center shadow-lg">
            <Upload className="mx-auto mb-2 h-8 w-8 text-blue-700" />
            <p className="text-base font-semibold text-slate-900">Rilascia qui la cartella o i file XML / P7M</p>
            <p className="text-sm text-slate-500">Elaborazione locale nel browser, nessun caricamento esterno</p>
          </div>
        </div>
      )}

      <div className="mx-auto max-w-[1400px] px-5 py-6">
        {/* Top Bar */}
        <header className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-6 py-4">
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Archivio Fatture Elettroniche
            </h1>
            <p className="mt-0.5 text-sm text-slate-500">
              Elaborazione locale XML e P7M · selezione multipla stile Gmail · export PDF con metadati
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0">
              <FolderOpen className="h-4 w-4" />
              Seleziona Cartella
              <input
                type="file"
                className="sr-only"
                {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                multiple
                onChange={(e) => handleFileList(e.target.files)}
              />
            </label>

            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0">
              <FileText className="h-4 w-4 text-slate-600" />
              Seleziona File
              <input
                type="file"
                className="sr-only"
                multiple
                onChange={(e) => handleFileList(e.target.files)}
              />
            </label>

            <button
              type="button"
              onClick={() => setShowExportSettings((v) => !v)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                showExportSettings
                  ? 'border-blue-300 bg-blue-50 text-blue-800'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Settings2 className="h-4 w-4" />
              Opzioni PDF e Nomi
            </button>

            <button
              type="button"
              disabled={filteredInvoices.length === 0}
              onClick={() => exportCsv(selectedInvoices.length > 0 ? selectedInvoices : filteredInvoices)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-4 w-4 text-slate-600" />
              Esporta CSV
            </button>

            <a
              href="/visualizzatore_fatture.html"
              download="visualizzatore_fatture.html"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-900 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
              title="Scarica questo strumento come singolo file HTML autonomo da mettere nella cartella delle fatture"
            >
              <Download className="h-4 w-4" />
              Scarica HTML Singolo
            </a>
          </div>
        </header>

        {/* Export & Filename Configuration Drawer */}
        {showExportSettings && (
          <section className="mb-5 rounded-xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Configurazione Stampa, Metadati e Nome File PDF
                </h2>
                <p className="text-xs text-slate-500">
                  Impostazioni salvate automaticamente nel browser per tutte le esportazioni singole e multiple.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={includeMetadata}
                  onChange={(e) => setIncludeMetadata(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                Includi metadati al fondo (IVA, pagamento, IBAN, CIG/CUP, SdI)
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Ordine parti nel nome file
                </label>
                <select
                  value={filenameOpts.order}
                  onChange={(e) =>
                    setFilenameOpts((p) => ({
                      ...p,
                      order: e.target.value as 'parties-first' | 'doc-first',
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
                >
                  <option value="parties-first">
                    YYYYMMDD - da Mittente per Destinatario - Tipo Num (Importo)
                  </option>
                  <option value="doc-first">
                    YYYYMMDD - Tipo Num - da Mittente per Destinatario (Importo)
                  </option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Lunghezza max ragione sociale ({filenameOpts.maxPartyLength} car.)
                </label>
                <input
                  type="range"
                  min={14}
                  max={55}
                  value={filenameOpts.maxPartyLength}
                  onChange={(e) =>
                    setFilenameOpts((p) => ({
                      ...p,
                      maxPartyLength: Number(e.target.value) || 28,
                    }))
                  }
                  className="mt-2 w-full accent-blue-700"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Valuta nel nome file
                </label>
                <select
                  value={filenameOpts.currencyStyle}
                  onChange={(e) =>
                    setFilenameOpts((p) => ({
                      ...p,
                      currencyStyle: e.target.value as 'EUR' | 'symbol',
                    }))
                  }
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
                >
                  <option value="EUR">EUR (es. 1.220,00 EUR — massima compatibilità)</option>
                  <option value="symbol">€ (es. 1.220,00 €)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Abbreviazioni personalizzate (testo=alias)
                </label>
                <input
                  type="text"
                  value={filenameOpts.customAliases}
                  onChange={(e) =>
                    setFilenameOpts((p) => ({ ...p, customAliases: e.target.value }))
                  }
                  placeholder="universita del sociale=UdS; altro=Sigla"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800"
                />
              </div>
            </div>

            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-600">
              <span className="font-semibold text-slate-800">Anteprima nome PDF: </span>
              <span className="font-mono text-slate-900">{sampleFilenamePreview}</span>
            </div>
          </section>
        )}

        {/* Scan Summary Panel */}
        <section className="mb-5 rounded-xl border border-slate-200 bg-white px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-slate-700">
              {isScanning ? (
                <span className="font-semibold text-blue-800">Scansione cartella in corso...</span>
              ) : scanSummary ? (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums">
                  <span className="font-semibold text-slate-900">
                    Scansionati {scanSummary.totalFiles} file:
                  </span>
                  <span className="font-medium text-emerald-700">
                    {scanSummary.loadedUnique} fatture uniche caricate
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-amber-700">
                    {scanSummary.duplicates} duplicati esclusi
                  </span>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-slate-600">
                    {scanSummary.nonInvoiceIgnored} altri file non XML/P7M trovati (ignorati)
                  </span>
                  {scanSummary.metadataIgnored > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="text-slate-500">
                        {scanSummary.metadataIgnored} metadati SdI ignorati
                      </span>
                    </>
                  )}
                  {scanSummary.xmlErrors > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="font-medium text-red-700">
                        {scanSummary.xmlErrors} XML/P7M non leggibili
                      </span>
                    </>
                  )}
                </div>
              ) : (
                <span className="text-slate-600">
                  Seleziona una cartella (scansione ricorsiva automatica) oppure trascina i file XML/P7M in questa finestra.
                </span>
              )}
            </div>

            {scanSummary && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowVatBreakdown((v) => !v)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    showVatBreakdown
                      ? 'border-blue-300 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Riepilogo IVA
                </button>
                <button
                  type="button"
                  disabled={scanLogs.length === 0}
                  onClick={() => {
                    setLogFilter((prev) => (prev === 'dup' ? 'all' : 'dup'));
                    setShowLog(true);
                  }}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-45 ${
                    logFilter === 'dup' && showLog
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  Duplicati ({scanSummary.duplicates})
                </button>
                <button
                  type="button"
                  onClick={() => setShowLog((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Log fatture ({scanLogs.length})
                  {showLog ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
              </div>
            )}
          </div>

          {showLog && scanLogs.length > 0 && (
            <div className="mt-3 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-xs">
              <div className="mb-2 flex items-center gap-2 border-b border-slate-200 pb-2 font-sans">
                <button
                  type="button"
                  onClick={() => setLogFilter('all')}
                  className={`rounded px-2 py-0.5 text-xs font-medium ${logFilter === 'all' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-200'}`}
                >
                  Tutti ({scanLogs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLogFilter('dup')}
                  className={`rounded px-2 py-0.5 text-xs font-medium ${logFilter === 'dup' ? 'bg-amber-700 text-white' : 'text-slate-600 hover:bg-slate-200'}`}
                >
                  Duplicati ({scanSummary?.duplicates || 0})
                </button>
                <button
                  type="button"
                  onClick={() => setLogFilter('error')}
                  className={`rounded px-2 py-0.5 text-xs font-medium ${logFilter === 'error' ? 'bg-red-700 text-white' : 'text-slate-600 hover:bg-slate-200'}`}
                >
                  Errori XML/P7M ({scanSummary?.xmlErrors || 0})
                </button>
              </div>
              {visibleLogs.length === 0 ? (
                <p className="text-slate-500">Nessuna voce per questo filtro.</p>
              ) : (
                <ul className="space-y-1">
                  {visibleLogs.map((entry, idx) => (
                    <li
                      key={`${entry.path}-${idx}`}
                      className={
                        entry.type === 'ok'
                          ? 'text-emerald-800'
                          : entry.type === 'dup'
                          ? 'text-amber-800'
                          : 'text-red-700'
                      }
                    >
                      [{entry.type === 'ok' ? 'OK' : entry.type === 'dup' ? 'DUPLICATO' : 'ERRORE'}] {entry.path} — {entry.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {showVatBreakdown && vatBreakdown.length > 0 && (
            <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-600">
                  Riepilogo Imponibile e IVA ({selectedInvoices.length > 0 ? `${selectedInvoices.length} selezionate` : `${filteredInvoices.length} filtrate`})
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 pr-3">Direzione</th>
                      <th className="py-1.5 pr-3">Aliquota</th>
                      <th className="py-1.5 pr-3">Natura</th>
                      <th className="py-1.5 pr-3 text-right">Righe</th>
                      <th className="py-1.5 pr-3 text-right">Imponibile</th>
                      <th className="py-1.5 text-right">IVA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 tabular-nums">
                    {vatBreakdown.map((v, i) => (
                      <tr key={i}>
                        <td className="py-1.5 pr-3 font-medium text-slate-800">{v.direzione}</td>
                        <td className="py-1.5 pr-3">{v.aliquota}%</td>
                        <td className="py-1.5 pr-3 text-slate-600">{v.natura || '-'}</td>
                        <td className="py-1.5 pr-3 text-right">{v.count}</td>
                        <td className="py-1.5 pr-3 text-right font-medium">{formatCurrency(v.imponibile)}</td>
                        <td className="py-1.5 text-right font-medium">{formatCurrency(v.imposta)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        {/* KPI Grid */}
        <section className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
            <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Documenti Mostrati
            </span>
            <strong className="mt-1 block text-2xl font-bold tabular-nums text-slate-900">
              {filteredInvoices.length}
            </strong>
            <span className="mt-0.5 block text-xs text-slate-500 tabular-nums">
              {allInvoices.length} fatture uniche · {selectedIds.size} selezionate
            </span>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
            <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Totale Fatture Inviate
            </span>
            <strong className="mt-1 block text-2xl font-bold tabular-nums text-blue-700">
              {formatCurrency(kpis.totInv)}
            </strong>
            <span className="mt-0.5 block text-xs text-slate-500">Esclusi duplicati</span>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
            <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Totale Fatture Ricevute
            </span>
            <strong className="mt-1 block text-2xl font-bold tabular-nums text-emerald-700">
              {formatCurrency(kpis.totRic)}
            </strong>
            <span className="mt-0.5 block text-xs text-slate-500">Esclusi duplicati</span>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-5 py-4">
            <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
              Saldo (Inviate - Ricevute)
            </span>
            <strong className="mt-1 block text-2xl font-bold tabular-nums text-slate-900">
              {formatCurrency(kpis.totInv - kpis.totRic)}
            </strong>
            <span className="mt-0.5 block text-xs text-slate-500 tabular-nums">
              Imponibile {formatCurrency(kpis.totImp)} · IVA {formatCurrency(kpis.totIva)}
            </span>
          </div>
        </section>

        {/* Filters */}
        <section className="mb-4 rounded-xl border border-slate-200 bg-white p-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
            <div className="md:col-span-4">
              <label htmlFor="searchInput" className="mb-1 block text-xs font-semibold text-slate-600">
                Cerca (Controparte, P.IVA/CF, Numero, Causale, CIG/CUP, IBAN)
              </label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="searchInput"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Es. Wind Tre, UdS, FT-2026, IBAN..."
                  className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="yearFilter" className="mb-1 block text-xs font-semibold text-slate-600">
                Anno
              </label>
              <select
                id="yearFilter"
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Tutti gli anni</option>
                {availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="dirFilter" className="mb-1 block text-xs font-semibold text-slate-600">
                Direzione
              </label>
              <select
                id="dirFilter"
                value={dirFilter}
                onChange={(e) => setDirFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Tutte</option>
                <option value="Inviata">Inviate</option>
                <option value="Ricevuta">Ricevute</option>
                <option value="Altro">Non specificata</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="typeFilter" className="mb-1 block text-xs font-semibold text-slate-600">
                Tipo Documento
              </label>
              <select
                id="typeFilter"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">Tutti i tipi</option>
                {availableTypes.map((t) => (
                  <option key={t} value={t}>
                    {t} - {TIPO_DOC_MAP[t] || t}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2 md:col-span-2">
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setYearFilter('');
                  setDirFilter('');
                  setTypeFilter('');
                  setDateFrom('');
                  setDateTo('');
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Azzera
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5 text-slate-600">
                <span className="font-semibold">Dal:</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-800"
                />
              </label>
              <label className="flex items-center gap-1.5 text-slate-600">
                <span className="font-semibold">Al:</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="rounded border border-slate-200 px-2 py-1 text-xs text-slate-800"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={includeMetadata}
                  onChange={(e) => setIncludeMetadata(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                />
                Metadati al fondo nei PDF
              </label>
              {filteredInvoices.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportMultiplePdfsZip(filteredInvoices)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  Esporta tutti i filtrati in PDF ({filteredInvoices.length})
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Gmail-style Selection Action Bar */}
        {selectedInvoices.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="inline-flex items-center gap-1.5 font-bold text-blue-900 tabular-nums">
                <CheckSquare className="h-4 w-4 text-blue-700" />
                {selectedInvoices.length} {selectedInvoices.length === 1 ? 'fattura selezionata' : 'fatture selezionate'}
              </span>
              <span aria-hidden="true" className="text-blue-300">·</span>
              <span className="font-medium text-blue-900 tabular-nums">
                Totale: {formatCurrency(selectedTotal)}
              </span>
              <button
                type="button"
                onClick={handleInvertSelection}
                className="text-xs font-semibold text-blue-800 underline hover:text-blue-950"
              >
                Inverti selezione
              </button>
              <button
                type="button"
                onClick={() => {
                  setSelectedIds(new Set());
                  lastClickedIdxRef.current = null;
                }}
                className="text-xs font-semibold text-slate-600 underline hover:text-slate-900"
              >
                Deseleziona tutto
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {exportProgress && (
                <span className="text-xs font-medium text-blue-800">{exportProgress}</span>
              )}
              <button
                type="button"
                onClick={() => exportMultiplePdfsZip(selectedInvoices)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <Download className="h-3.5 w-3.5" />
                {selectedInvoices.length === 1 ? 'Esporta PDF' : `Esporta ${selectedInvoices.length} PDF (.zip)`}
              </button>
              {selectedInvoices.length > 1 && (
                <button
                  type="button"
                  onClick={() => exportMultiplePdfsIndividually(selectedInvoices)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-semibold text-blue-900 hover:bg-blue-100"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Scarica PDF singoli
                </button>
              )}
              <button
                type="button"
                onClick={() => exportCsv(selectedInvoices)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                CSV selezionate
              </button>
            </div>
          </div>
        )}

        {/* Invoices Table */}
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100/80 text-xs font-semibold text-slate-600">
                <th className="w-11 px-3 py-3 text-center select-none">
                  <input
                    ref={headerCheckboxRef}
                    type="checkbox"
                    aria-label="Seleziona o deseleziona tutte le fatture filtrate"
                    checked={
                      filteredInvoices.length > 0 && visibleSelectedCount === filteredInvoices.length
                    }
                    onChange={handleToggleAllVisible}
                    className="h-4 w-4 cursor-pointer rounded border-slate-300 text-blue-700"
                  />
                </th>
                <th
                  onClick={() => handleSort('data')}
                  className="cursor-pointer whitespace-nowrap px-3 py-3 hover:text-slate-900"
                >
                  Data {sortCol === 'data' ? (sortAsc ? '↑' : '↓') : '↕'}
                </th>
                <th
                  onClick={() => handleSort('direzione')}
                  className="cursor-pointer whitespace-nowrap px-3 py-3 hover:text-slate-900"
                >
                  Direzione {sortCol === 'direzione' ? (sortAsc ? '↑' : '↓') : '↕'}
                </th>
                <th
                  onClick={() => handleSort('tipoCode')}
                  className="cursor-pointer whitespace-nowrap px-3 py-3 hover:text-slate-900"
                >
                  Tipo {sortCol === 'tipoCode' ? (sortAsc ? '↑' : '↓') : '↕'}
                </th>
                <th
                  onClick={() => handleSort('numero')}
                  className="cursor-pointer whitespace-nowrap px-3 py-3 hover:text-slate-900"
                >
                  Numero {sortCol === 'numero' ? (sortAsc ? '↑' : '↓') : '↕'}
                </th>
                <th
                  onClick={() => handleSort('controparte')}
                  className="cursor-pointer whitespace-nowrap px-3 py-3 hover:text-slate-900"
                >
                  Cliente / Fornitore {sortCol === 'controparte' ? (sortAsc ? '↑' : '↓') : '↕'}
                </th>
                <th className="whitespace-nowrap px-3 py-3">P.IVA / C.F.</th>
                <th
                  onClick={() => handleSort('imponibile')}
                  className="cursor-pointer whitespace-nowrap px-3 py-3 text-right hover:text-slate-900"
                >
                  Imponibile {sortCol === 'imponibile' ? (sortAsc ? '↑' : '↓') : '↕'}
                </th>
                <th
                  onClick={() => handleSort('iva')}
                  className="cursor-pointer whitespace-nowrap px-3 py-3 text-right hover:text-slate-900"
                >
                  IVA {sortCol === 'iva' ? (sortAsc ? '↑' : '↓') : '↕'}
                </th>
                <th
                  onClick={() => handleSort('totale')}
                  className="cursor-pointer whitespace-nowrap px-3 py-3 text-right hover:text-slate-900"
                >
                  Totale {sortCol === 'totale' ? (sortAsc ? '↑' : '↓') : '↕'}
                </th>
                <th className="whitespace-nowrap px-3 py-3 text-right">Azioni</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-6 py-14 text-center text-sm text-slate-500">
                    {allInvoices.length === 0 ? (
                      <>
                        Clicca su <strong className="text-slate-800">Seleziona Cartella</strong> o{' '}
                        <strong className="text-slate-800">Seleziona File</strong>, oppure trascina la cartella delle fatture qui sopra.
                        <span className="mt-1 block text-xs text-slate-400">
                          Suggerimento: usa Shift+Click sulle caselle di controllo per selezionare rapidamente un intervallo di fatture, come su Gmail.
                        </span>
                      </>
                    ) : (
                      'Nessuna fattura corrisponde ai filtri attuali.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv, idx) => {
                  const isChecked = selectedIds.has(inv.id);
                  return (
                    <tr
                      key={inv.id}
                      className={`transition-colors ${
                        isChecked ? 'bg-blue-50/70 hover:bg-blue-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="px-3 py-2.5 text-center select-none">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}}
                          onClick={(e) => handleRowCheckboxClick(idx, inv.id, e)}
                          title="Clicca o usa Maiusc+Click per selezionare un intervallo"
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 text-blue-700"
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs tabular-nums text-slate-700">
                        {formatDate(inv.data)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs font-semibold">
                        <span
                          className={
                            inv.direzione === 'Inviata'
                              ? 'text-blue-700'
                              : inv.direzione === 'Ricevuta'
                              ? 'text-emerald-700'
                              : 'text-slate-600'
                          }
                        >
                          {inv.direzione}
                        </span>
                      </td>
                      <td
                        className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-slate-700"
                        title={inv.tipoLabel}
                      >
                        {inv.tipoCode}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{inv.numero}</span>
                          {inv.duplicates.length > 0 && (
                            <span
                              className="text-xs font-medium text-amber-700"
                              title={`Copie duplicate: ${inv.duplicates.join(', ')}`}
                            >
                              · {inv.duplicates.length} {inv.duplicates.length === 1 ? 'copia' : 'copie'}
                            </span>
                          )}
                          {inv.allegati.length > 0 && (
                            <span
                              className="inline-flex items-center text-slate-400"
                              title={`${inv.allegati.length} allegati nel tracciato XML`}
                            >
                              <Paperclip className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="max-w-[280px] truncate px-3 py-2.5 text-slate-800" title={inv.controparte}>
                        {inv.controparte}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-slate-600">
                        {inv.piva || '-'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">
                        {formatCurrency(inv.imponibile, inv.divisa)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">
                        {formatCurrency(inv.iva, inv.divisa)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                        {formatCurrency(inv.totale, inv.divisa)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPreviewInvoice(inv)}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            Apri
                          </button>
                          <button
                            type="button"
                            onClick={() => exportSinglePdf(inv)}
                            title={`Esporta PDF: ${buildPdfFilename(inv, filenameOpts)}`}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                          >
                            PDF
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </section>
      </div>

      {/* Modal Preview & Print */}
      {previewInvoice && (
        <div
          id="invoice-print-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewInvoice(null);
          }}
        >
          <div
            id="invoice-print-card"
            className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
          >
            {/* Modal Header */}
            <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
              <div className="min-w-0">
                <h2 className="truncate text-base font-bold text-slate-900">
                  {previewInvoice.tipoLabel} n. {previewInvoice.numero} del {formatDate(previewInvoice.data)}
                </h2>
                <p className="truncate font-mono text-xs text-slate-500">
                  Nome PDF: {buildPdfFilename(previewInvoice, filenameOpts)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={includeMetadata}
                    onChange={(e) => setIncludeMetadata(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700"
                  />
                  Metadati al fondo
                </label>

                <button
                  type="button"
                  onClick={() => exportSinglePdf(previewInvoice)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  Scarica PDF
                </button>

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Stampa
                </button>

                <button
                  type="button"
                  onClick={() =>
                    triggerDownload(
                      new Blob([previewInvoice.xmlClean], { type: 'application/xml;charset=utf-8' }),
                      previewInvoice.fileName.replace(/\.p7m$/i, '')
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  XML
                </button>

                <button
                  type="button"
                  onClick={() => setPreviewInvoice(null)}
                  className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                  aria-label="Chiudi anteprima"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="overflow-y-auto p-6 text-sm">
              {/* Printable Title Header */}
              <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-blue-700 pb-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {previewInvoice.tipoLabel} n. {previewInvoice.numero}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Data documento: {formatDate(previewInvoice.data)} · Direzione: {previewInvoice.direzione} · Divisa: {previewInvoice.divisa}
                  </p>
                </div>
                <strong className="font-mono text-lg font-bold tabular-nums text-blue-800">
                  {formatCurrency(previewInvoice.totale, previewInvoice.divisa)}
                </strong>
              </div>

              <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">
                    Cedente / Prestatore (Mittente)
                  </h4>
                  <p className="font-semibold text-slate-900">{previewInvoice.cedente.nome}</p>
                  <p className="text-xs text-slate-700">P.IVA / C.F.: {previewInvoice.cedente.piva || '-'}</p>
                  {previewInvoice.cedente.regimeFiscaleLabel && (
                    <p className="text-xs text-slate-600">
                      Regime: {previewInvoice.cedente.regimeFiscale} - {previewInvoice.cedente.regimeFiscaleLabel}
                    </p>
                  )}
                  <p className="mt-1 text-xs text-slate-500">{previewInvoice.cedente.indirizzo}</p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                  <h4 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500">
                    Cessionario / Committente (Destinatario)
                  </h4>
                  <p className="font-semibold text-slate-900">{previewInvoice.cessionario.nome}</p>
                  <p className="text-xs text-slate-700">P.IVA / C.F.: {previewInvoice.cessionario.piva || '-'}</p>
                  <p className="mt-1 text-xs text-slate-500">{previewInvoice.cessionario.indirizzo}</p>
                </div>
              </div>

              {previewInvoice.causali && (
                <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
                  <strong className="text-slate-900">Causale: </strong>
                  {previewInvoice.causali}
                </div>
              )}

              {previewInvoice.allegati.length > 0 && (
                <div className="no-print mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs">
                  <span className="font-semibold text-slate-700">Allegati nel file XML:</span>
                  {previewInvoice.allegati.map((att, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => downloadAttachment(att)}
                      className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
                    >
                      <Paperclip className="h-3 w-3" />
                      {att.nome}
                    </button>
                  ))}
                </div>
              )}

              {/* Line Items */}
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border border-slate-200 bg-slate-100 text-slate-600">
                      <th className="border border-slate-200 px-2.5 py-2 text-left">#</th>
                      <th className="border border-slate-200 px-2.5 py-2 text-left">Descrizione</th>
                      <th className="border border-slate-200 px-2.5 py-2 text-right">Q.tà</th>
                      <th className="border border-slate-200 px-2.5 py-2 text-right">Prezzo Unit.</th>
                      <th className="border border-slate-200 px-2.5 py-2 text-right">IVA</th>
                      <th className="border border-slate-200 px-2.5 py-2 text-right">Totale</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {previewInvoice.linee.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="border border-slate-200 px-3 py-4 text-center text-slate-500">
                          Nessuna riga di dettaglio presente
                        </td>
                      </tr>
                    ) : (
                      previewInvoice.linee.map((l, idx) => (
                        <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50/70' : ''}>
                          <td className="border border-slate-200 px-2.5 py-2 text-slate-500">{l.numero || idx + 1}</td>
                          <td className="border border-slate-200 px-2.5 py-2 text-slate-900">{l.descrizione}</td>
                          <td className="border border-slate-200 px-2.5 py-2 text-right font-mono">{l.quantita}</td>
                          <td className="border border-slate-200 px-2.5 py-2 text-right font-mono">
                            {formatCurrency(l.prezzoUnitario, previewInvoice.divisa)}
                          </td>
                          <td className="border border-slate-200 px-2.5 py-2 text-right font-mono">
                            {l.aliquotaIVA}%{l.natura ? ` (${l.natura})` : ''}
                          </td>
                          <td className="border border-slate-200 px-2.5 py-2 text-right font-mono font-semibold">
                            {formatCurrency(l.prezzoTotale, previewInvoice.divisa)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Totals */}
              <div className="mt-4 flex justify-end">
                <table className="w-72 border-collapse text-xs tabular-nums">
                  <tbody>
                    <tr className="border-b border-slate-200">
                      <td className="py-1.5 text-slate-600">Imponibile:</td>
                      <td className="py-1.5 text-right font-mono font-semibold text-slate-900">
                        {formatCurrency(previewInvoice.imponibile, previewInvoice.divisa)}
                      </td>
                    </tr>
                    <tr className="border-b border-slate-200">
                      <td className="py-1.5 text-slate-600">Imposta (IVA):</td>
                      <td className="py-1.5 text-right font-mono font-semibold text-slate-900">
                        {formatCurrency(previewInvoice.iva, previewInvoice.divisa)}
                      </td>
                    </tr>
                    {previewInvoice.bollo && previewInvoice.bollo.importoBollo > 0 && (
                      <tr className="border-b border-slate-200">
                        <td className="py-1.5 text-slate-600">Imposta di bollo:</td>
                        <td className="py-1.5 text-right font-mono font-semibold text-slate-900">
                          {formatCurrency(previewInvoice.bollo.importoBollo, previewInvoice.divisa)}
                        </td>
                      </tr>
                    )}
                    {previewInvoice.ritenute.length > 0 && (
                      <tr className="border-b border-slate-200">
                        <td className="py-1.5 text-slate-600">Ritenuta d’acconto:</td>
                        <td className="py-1.5 text-right font-mono font-semibold text-slate-900">
                          {formatCurrency(
                            previewInvoice.ritenute.reduce((s, r) => s + r.importo, 0),
                            previewInvoice.divisa
                          )}
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td className="pt-2 text-sm font-bold text-slate-900">Totale Documento:</td>
                      <td className="pt-2 text-right font-mono text-sm font-bold text-blue-800">
                        {formatCurrency(previewInvoice.totale, previewInvoice.divisa)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Metadata Footer Section (toggled by includeMetadata) */}
              {includeMetadata && (
                <div className="mt-6 border-t-2 border-slate-200 pt-4 text-xs">
                  <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-700">
                    Metadati Estratti dal Tracciato FatturaPA
                  </h4>

                  <div className="space-y-3">
                    {/* 1. IVA */}
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="mb-1.5 font-bold text-blue-900">1. Riepilogo Aliquote IVA ed Esigibilità</p>
                      {previewInvoice.riepilogoIva.length === 0 ? (
                        <p className="text-slate-500">Nessun riepilogo IVA presente.</p>
                      ) : (
                        <ul className="space-y-1 text-slate-700">
                          {previewInvoice.riepilogoIva.map((v, idx) => (
                            <li key={idx}>
                              Aliquota <strong>{v.aliquotaIVA}%</strong> — Imponibile:{' '}
                              <span className="font-mono">{formatCurrency(v.imponibile, previewInvoice.divisa)}</span>,
                              Imposta:{' '}
                              <span className="font-mono">{formatCurrency(v.imposta, previewInvoice.divisa)}</span>
                              {v.natura && ` · Natura: ${v.natura} (${v.naturaLabel})`}
                              {v.esigibilita && ` · Esigibilità: ${v.esigibilita} (${v.esigibilitaLabel})`}
                              {v.riferimentoNormativo && ` · Rif. normativo: ${v.riferimentoNormativo}`}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* 2. Pagamento */}
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="mb-1.5 font-bold text-blue-900">2. Condizioni e Modalità di Pagamento</p>
                      {previewInvoice.pagamenti.length === 0 ? (
                        <p className="text-slate-500">Nessun dato di pagamento specificato nel tracciato XML.</p>
                      ) : (
                        <ul className="space-y-1 text-slate-700">
                          {previewInvoice.pagamenti.map((p, idx) => (
                            <li key={idx}>
                              Modalità: <strong>{p.modalitaLabel || p.modalita}</strong>
                              {p.condizioniLabel && ` · Condizioni: ${p.condizioniLabel}`}
                              {' · '}Importo: <span className="font-mono">{formatCurrency(p.importo, previewInvoice.divisa)}</span>
                              {p.dataScadenza && ` · Scadenza: ${formatDate(p.dataScadenza)}`}
                              {p.iban && ` · IBAN: ${p.iban}`}
                              {p.bic && ` · BIC: ${p.bic}`}
                              {p.istitutoFinanziario && ` · Istituto: ${p.istitutoFinanziario}`}
                              {p.beneficiario && ` · Beneficiario: ${p.beneficiario}`}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    {/* 3. Ritenute / Cassa / Bollo / Sconti */}
                    {(previewInvoice.ritenute.length > 0 ||
                      previewInvoice.casse.length > 0 ||
                      previewInvoice.bollo ||
                      previewInvoice.scontiGlobali.length > 0) && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <p className="mb-1.5 font-bold text-blue-900">
                          3. Ritenute, Cassa Previdenziale, Bollo e Sconti
                        </p>
                        <ul className="space-y-1 text-slate-700">
                          {previewInvoice.ritenute.map((r, idx) => (
                            <li key={`r-${idx}`}>
                              Ritenuta {r.tipoLabel} ({r.aliquota}%):{' '}
                              <span className="font-mono">{formatCurrency(r.importo, previewInvoice.divisa)}</span>
                              {r.causale && ` · Causale ${r.causale}`}
                            </li>
                          ))}
                          {previewInvoice.casse.map((c, idx) => (
                            <li key={`c-${idx}`}>
                              Cassa Previdenziale {c.tipo} ({c.aliquota}%): contributo{' '}
                              <span className="font-mono">{formatCurrency(c.importoContributo, previewInvoice.divisa)}</span>
                              {' '}su <span className="font-mono">{formatCurrency(c.imponibileCassa, previewInvoice.divisa)}</span> (IVA {c.aliquotaIVA}%)
                            </li>
                          ))}
                          {previewInvoice.bollo && (
                            <li>
                              Bollo virtuale: {previewInvoice.bollo.bolloVirtuale || 'SI'} · Importo{' '}
                              <span className="font-mono">{formatCurrency(previewInvoice.bollo.importoBollo, previewInvoice.divisa)}</span>
                            </li>
                          )}
                          {previewInvoice.scontiGlobali.map((s, idx) => (
                            <li key={`s-${idx}`}>
                              {s.tipo}: {s.percentuale ? `${s.percentuale}%` : ''}{' '}
                              {s.importo ? formatCurrency(parseFloat(s.importo), previewInvoice.divisa) : ''}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* 4. Riferimenti */}
                    {previewInvoice.riferimenti.length > 0 && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <p className="mb-1.5 font-bold text-blue-900">4. Ordini, Contratti, DDT, CIG e CUP</p>
                        <ul className="space-y-1 text-slate-700">
                          {previewInvoice.riferimenti.map((r, idx) => (
                            <li key={idx}>
                              <strong>{r.tipoRif}</strong>
                              {r.idDocumento && ` N. ${r.idDocumento}`}
                              {r.data && ` del ${formatDate(r.data)}`}
                              {r.codiceCIG && ` · CIG: ${r.codiceCIG}`}
                              {r.codiceCUP && ` · CUP: ${r.codiceCUP}`}
                              {r.codiceCommessa && ` · Commessa: ${r.codiceCommessa}`}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* 5. Trasmissione & File */}
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="mb-1.5 font-bold text-blue-900">5. Trasmissione SdI e File Sorgente</p>
                      <ul className="space-y-1 text-slate-700">
                        <li>
                          Formato: {previewInvoice.trasmissione.formatoTrasmissione || '-'} · Progressivo invio:{' '}
                          {previewInvoice.trasmissione.progressivoInvio || '-'} · ID Trasmittente:{' '}
                          {previewInvoice.trasmissione.idTrasmittente || '-'}
                        </li>
                        <li>
                          Codice Destinatario SdI: {previewInvoice.trasmissione.codiceDestinatario || '-'}
                          {previewInvoice.trasmissione.pecDestinatario &&
                            ` · PEC: ${previewInvoice.trasmissione.pecDestinatario}`}
                        </li>
                        <li className="font-mono text-[11px] text-slate-600">
                          File: {previewInvoice.path}
                        </li>
                        {previewInvoice.duplicates.length > 0 && (
                          <li className="text-amber-800">
                            Copie duplicate rilevate: {previewInvoice.duplicates.join(', ')}
                          </li>
                        )}
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
