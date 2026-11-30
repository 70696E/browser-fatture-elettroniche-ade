import type { InvoiceRecord } from './invoiceParser';

export interface PdfGenerationOptions {
  includeMetadata: boolean;
}

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 38;
const MARGIN_TOP = 42;
const MARGIN_BOTTOM = 44;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const WINANSI_SPECIAL: Record<number, number> = {
  0x20ac: 0x80, // €
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84,
  0x2026: 0x85, // …
  0x2020: 0x86,
  0x2021: 0x87,
  0x02c6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c,
  0x017d: 0x8e,
  0x2018: 0x91, // ‘
  0x2019: 0x92, // ’
  0x201c: 0x93, // “
  0x201d: 0x94, // ”
  0x2022: 0x95, // •
  0x2013: 0x96, // –
  0x2014: 0x97, // —
  0x02dc: 0x98,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c,
  0x017e: 0x9e,
  0x0178: 0x9f,
};

function toWinAnsiCodes(str: string): number[] {
  const codes: number[] = [];
  const text = String(str || '');
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 32 && c <= 126) {
      codes.push(c);
    } else if (c >= 0xa0 && c <= 0xff) {
      codes.push(c);
    } else if (WINANSI_SPECIAL[c] !== undefined) {
      codes.push(WINANSI_SPECIAL[c]);
    } else if (c === 9 || c === 10 || c === 13) {
      codes.push(32);
    } else {
      const folded = text[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (folded && folded.charCodeAt(0) >= 32 && folded.charCodeAt(0) <= 126) {
        codes.push(folded.charCodeAt(0));
      } else {
        codes.push(63); // '?'
      }
    }
  }
  return codes;
}

function pdfEscapeString(str: string): string {
  const codes = toWinAnsiCodes(str);
  let out = '';
  for (let i = 0; i < codes.length; i++) {
    const b = codes[i];
    if (b === 40 || b === 41 || b === 92) {
      out += '\\' + String.fromCharCode(b);
    } else if (b >= 32 && b <= 126) {
      out += String.fromCharCode(b);
    } else {
      out += '\\' + b.toString(8).padStart(3, '0');
    }
  }
  return out;
}

function charWidthRatio(ch: string, bold: boolean): number {
  const code = ch.charCodeAt(0);
  if (ch === ' ') return 0.278;
  if ('iljtfrI!|.,:;()\'"`[]'.includes(ch)) return bold ? 0.31 : 0.28;
  if ('mwMW@%€'.includes(ch)) return bold ? 0.88 : 0.83;
  if (code >= 48 && code <= 57) return 0.556; // digits
  if (code >= 65 && code <= 90) return bold ? 0.72 : 0.68; // uppercase
  return bold ? 0.56 : 0.53;
}

function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    w += charWidthRatio(text[i], bold);
  }
  return w * fontSize;
}

function wrapText(text: string, maxWidth: number, fontSize: number, bold = false): string[] {
  const clean = String(text || '').replace(/\r/g, '').trim();
  if (!clean) return [];
  const paragraphs = clean.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (estimateTextWidth(candidate, fontSize, bold) <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          current = '';
        }
        // Handle single very long word (e.g., IBAN or URL)
        if (estimateTextWidth(word, fontSize, bold) > maxWidth) {
          let chunk = '';
          for (let i = 0; i < word.length; i++) {
            const nextChunk = chunk + word[i];
            if (estimateTextWidth(nextChunk, fontSize, bold) > maxWidth && chunk) {
              lines.push(chunk);
              chunk = word[i];
            } else {
              chunk = nextChunk;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }

  return lines;
}

function formatEur(val: number, currency = 'EUR'): string {
  const num = new Intl.NumberFormat('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val || 0);
  const sym = !currency || currency === 'EUR' ? '€' : currency;
  return `${sym} ${num}`;
}

function formatDateIt(iso: string): string {
  if (!iso || iso.length < 10) return iso || '-';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

class PdfCanvas {
  pages: string[] = [];
  current = '';
  y = PAGE_H - MARGIN_TOP;
  invoice: InvoiceRecord;

  constructor(invoice: InvoiceRecord) {
    this.invoice = invoice;
    this.startPage(false);
  }

  private startPage(isContinuation: boolean): void {
    this.current = '';
    this.y = PAGE_H - MARGIN_TOP;
    if (isContinuation) {
      this.drawText(
        `${this.invoice.tipoLabel} n. ${this.invoice.numero} del ${formatDateIt(this.invoice.data)} (continua)`,
        MARGIN_X,
        this.y,
        8.5,
        true,
        [0.39, 0.45, 0.55]
      );
      this.y -= 10;
      this.drawLine(MARGIN_X, this.y, PAGE_W - MARGIN_X, this.y, [0.88, 0.9, 0.94], 0.6);
      this.y -= 14;
    }
  }

  ensureSpace(neededHeight: number): void {
    if (this.y - neededHeight < MARGIN_BOTTOM) {
      this.pages.push(this.current);
      this.startPage(true);
    }
  }

  drawText(
    text: string,
    x: number,
    y: number,
    size: number,
    bold = false,
    color: [number, number, number] = [0.06, 0.09, 0.16],
    align: 'left' | 'right' = 'left'
  ): void {
    const fontKey = bold ? 'F2' : 'F1';
    const drawX = align === 'right' ? x - estimateTextWidth(text, size, bold) : x;
    this.current += `BT /${fontKey} ${size.toFixed(2)} Tf ${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} rg 1 0 0 1 ${drawX.toFixed(2)} ${y.toFixed(2)} Tm (${pdfEscapeString(text)}) Tj ET\n`;
  }

  drawRect(
    x: number,
    yTop: number,
    w: number,
    h: number,
    fill?: [number, number, number],
    stroke?: [number, number, number],
    lineWidth = 0.6
  ): void {
    const yBottom = yTop - h;
    if (fill && stroke) {
      this.current += `${fill[0].toFixed(3)} ${fill[1].toFixed(3)} ${fill[2].toFixed(3)} rg ${stroke[0].toFixed(3)} ${stroke[1].toFixed(3)} ${stroke[2].toFixed(3)} RG ${lineWidth.toFixed(2)} w ${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re B\n`;
    } else if (fill) {
      this.current += `${fill[0].toFixed(3)} ${fill[1].toFixed(3)} ${fill[2].toFixed(3)} rg ${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f\n`;
    } else if (stroke) {
      this.current += `${stroke[0].toFixed(3)} ${stroke[1].toFixed(3)} ${stroke[2].toFixed(3)} RG ${lineWidth.toFixed(2)} w ${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S\n`;
    }
  }

  drawLine(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: [number, number, number] = [0.88, 0.9, 0.94],
    lineWidth = 0.6
  ): void {
    this.current += `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} RG ${lineWidth.toFixed(2)} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S\n`;
  }

  finalize(): string[] {
    if (this.current) {
      this.pages.push(this.current);
    }
    const total = this.pages.length;
    return this.pages.map((content, idx) => {
      const footerY = 22;
      let extra = `${0.88} ${0.9} ${0.94} RG 0.5 w ${MARGIN_X} ${footerY + 10} m ${PAGE_W - MARGIN_X} ${footerY + 10} l S\n`;
      const leftFooter = `Documento ${this.invoice.tipoCode} n. ${this.invoice.numero} del ${formatDateIt(this.invoice.data)}`;
      const rightFooter = `Pagina ${idx + 1} di ${total}`;
      extra += `BT /F1 8 Tf 0.39 0.45 0.55 rg 1 0 0 1 ${MARGIN_X} ${footerY} Tm (${pdfEscapeString(leftFooter)}) Tj ET\n`;
      const rx = PAGE_W - MARGIN_X - estimateTextWidth(rightFooter, 8, false);
      extra += `BT /F1 8 Tf 0.39 0.45 0.55 rg 1 0 0 1 ${rx.toFixed(2)} ${footerY} Tm (${pdfEscapeString(rightFooter)}) Tj ET\n`;
      return content + extra;
    });
  }
}

function stringToWinAnsiBytes(str: string): Uint8Array<ArrayBuffer> {
  const arr = new Uint8Array(new ArrayBuffer(str.length));
  for (let i = 0; i < str.length; i++) {
    arr[i] = str.charCodeAt(i) & 0xff;
  }
  return arr;
}

export function generateInvoicePdf(inv: InvoiceRecord, opts: PdfGenerationOptions): Uint8Array<ArrayBuffer> {
  const c = new PdfCanvas(inv);

  // Header Banner
  const titleText = `${inv.tipoLabel || inv.tipoCode} n. ${inv.numero || '-'}`;
  const dateText = `Data documento: ${formatDateIt(inv.data)}  |  Direzione: ${inv.direzione}  |  Divisa: ${inv.divisa}`;
  c.drawText(titleText, MARGIN_X, c.y - 2, 15, true, [0.06, 0.09, 0.16]);
  c.drawText(formatEur(inv.totale, inv.divisa), PAGE_W - MARGIN_X, c.y - 2, 14, true, [0.12, 0.25, 0.69], 'right');
  c.y -= 18;
  c.drawText(dateText, MARGIN_X, c.y, 9, false, [0.39, 0.45, 0.55]);
  c.y -= 10;
  c.drawLine(MARGIN_X, c.y, PAGE_W - MARGIN_X, c.y, [0.12, 0.25, 0.69], 1.2);
  c.y -= 14;

  // Cedente & Cessionario boxes
  const boxGap = 12;
  const boxW = (CONTENT_W - boxGap) / 2;
  const cedNameLines = wrapText(inv.cedente.nome || '-', boxW - 18, 9.5, true);
  const cedAddrLines = wrapText(inv.cedente.indirizzo || '-', boxW - 18, 8.2, false);
  const cesNameLines = wrapText(inv.cessionario.nome || '-', boxW - 18, 9.5, true);
  const cesAddrLines = wrapText(inv.cessionario.indirizzo || '-', boxW - 18, 8.2, false);

  const cedExtra = inv.cedente.regimeFiscaleLabel ? 11 : 0;
  const boxH =
    Math.max(
      26 + cedNameLines.length * 12 + 12 + cedAddrLines.length * 10 + cedExtra,
      26 + cesNameLines.length * 12 + 12 + cesAddrLines.length * 10
    ) + 10;

  c.ensureSpace(boxH + 8);
  const topBoxY = c.y;
  c.drawRect(MARGIN_X, topBoxY, boxW, boxH, [0.98, 0.985, 0.992], [0.85, 0.88, 0.92], 0.6);
  c.drawRect(MARGIN_X + boxW + boxGap, topBoxY, boxW, boxH, [0.98, 0.985, 0.992], [0.85, 0.88, 0.92], 0.6);

  // Left box (Cedente)
  let ly = topBoxY - 14;
  c.drawText('CEDENTE / PRESTATORE (MITTENTE)', MARGIN_X + 9, ly, 7.2, true, [0.39, 0.45, 0.55]);
  ly -= 13;
  for (const line of cedNameLines) {
    c.drawText(line, MARGIN_X + 9, ly, 9.5, true);
    ly -= 12;
  }
  c.drawText(`P.IVA / C.F.: ${inv.cedente.piva || '-'}`, MARGIN_X + 9, ly, 8.3, false);
  ly -= 11;
  if (inv.cedente.regimeFiscaleLabel) {
    const regLine = wrapText(`Regime: ${inv.cedente.regimeFiscale} - ${inv.cedente.regimeFiscaleLabel}`, boxW - 18, 8, false)[0] || '';
    c.drawText(regLine, MARGIN_X + 9, ly, 8, false, [0.3, 0.35, 0.43]);
    ly -= 11;
  }
  for (const line of cedAddrLines) {
    c.drawText(line, MARGIN_X + 9, ly, 8.2, false, [0.39, 0.45, 0.55]);
    ly -= 10;
  }

  // Right box (Cessionario)
  let ry = topBoxY - 14;
  const rx0 = MARGIN_X + boxW + boxGap + 9;
  c.drawText('CESSIONARIO / COMMITTENTE (DESTINATARIO)', rx0, ry, 7.2, true, [0.39, 0.45, 0.55]);
  ry -= 13;
  for (const line of cesNameLines) {
    c.drawText(line, rx0, ry, 9.5, true);
    ry -= 12;
  }
  c.drawText(`P.IVA / C.F.: ${inv.cessionario.piva || '-'}`, rx0, ry, 8.3, false);
  ry -= 11;
  for (const line of cesAddrLines) {
    c.drawText(line, rx0, ry, 8.2, false, [0.39, 0.45, 0.55]);
    ry -= 10;
  }

  c.y = topBoxY - boxH - 12;

  // Causale if present
  if (inv.causali) {
    const causLines = wrapText(`Causale: ${inv.causali}`, CONTENT_W - 16, 8.5, false);
    const ch = causLines.length * 11 + 10;
    c.ensureSpace(ch + 6);
    c.drawRect(MARGIN_X, c.y, CONTENT_W, ch, [0.97, 0.98, 0.99], [0.88, 0.9, 0.94], 0.5);
    let cy = c.y - 13;
    for (const cl of causLines) {
      c.drawText(cl, MARGIN_X + 8, cy, 8.5, false, [0.2, 0.25, 0.33]);
      cy -= 11;
    }
    c.y -= ch + 10;
  }

  // Line items table
  const colW = {
    num: 26,
    desc: 235,
    qty: 48,
    unit: 72,
    iva: 46,
    tot: CONTENT_W - (26 + 235 + 48 + 72 + 46),
  };

  const drawTableHeader = () => {
    c.ensureSpace(24);
    c.drawRect(MARGIN_X, c.y, CONTENT_W, 20, [0.94, 0.96, 0.98], [0.82, 0.85, 0.9], 0.6);
    const ty = c.y - 13;
    let cx = MARGIN_X;
    c.drawText('#', cx + 5, ty, 8, true, [0.3, 0.36, 0.46]);
    cx += colW.num;
    c.drawText('Descrizione', cx + 5, ty, 8, true, [0.3, 0.36, 0.46]);
    cx += colW.desc;
    c.drawText('Q.ta', cx + colW.qty - 5, ty, 8, true, [0.3, 0.36, 0.46], 'right');
    cx += colW.qty;
    c.drawText('Prezzo Unit.', cx + colW.unit - 5, ty, 8, true, [0.3, 0.36, 0.46], 'right');
    cx += colW.unit;
    c.drawText('IVA %', cx + colW.iva - 5, ty, 8, true, [0.3, 0.36, 0.46], 'right');
    cx += colW.iva;
    c.drawText('Totale', cx + colW.tot - 5, ty, 8, true, [0.3, 0.36, 0.46], 'right');
    c.y -= 20;
  };

  drawTableHeader();

  if (inv.linee.length === 0) {
    c.ensureSpace(22);
    c.drawRect(MARGIN_X, c.y, CONTENT_W, 22, undefined, [0.88, 0.9, 0.94], 0.5);
    c.drawText('Nessuna riga di dettaglio presente nel tracciato XML.', MARGIN_X + 8, c.y - 14, 8.5, false, [0.45, 0.5, 0.58]);
    c.y -= 22;
  } else {
    inv.linee.forEach((line, idx) => {
      const descLines = wrapText(line.descrizione || '-', colW.desc - 10, 8.2, false);
      const lineCount = Math.max(1, descLines.length);
      const rowH = lineCount * 10.5 + 9;
      if (c.y - rowH < MARGIN_BOTTOM) {
        c.ensureSpace(rowH + 22);
        drawTableHeader();
      }
      const bg: [number, number, number] | undefined = idx % 2 === 1 ? [0.985, 0.99, 0.995] : undefined;
      c.drawRect(MARGIN_X, c.y, CONTENT_W, rowH, bg, [0.88, 0.9, 0.94], 0.4);

      const topTextY = c.y - 12;
      let cx = MARGIN_X;
      c.drawText(line.numero || String(idx + 1), cx + 5, topTextY, 8.2, false, [0.35, 0.4, 0.5]);
      cx += colW.num;
      descLines.forEach((dl, di) => {
        c.drawText(dl, cx + 5, topTextY - di * 10.5, 8.2, false);
      });
      cx += colW.desc;
      c.drawText(line.quantita || '1', cx + colW.qty - 5, topTextY, 8.2, false, [0.2, 0.25, 0.33], 'right');
      cx += colW.qty;
      c.drawText(formatEur(line.prezzoUnitario, inv.divisa), cx + colW.unit - 5, topTextY, 8.2, false, [0.2, 0.25, 0.33], 'right');
      cx += colW.unit;
      const ivaTxt = line.natura ? `${line.aliquotaIVA}% (${line.natura})` : `${line.aliquotaIVA}%`;
      c.drawText(ivaTxt, cx + colW.iva - 5, topTextY, 8.2, false, [0.2, 0.25, 0.33], 'right');
      cx += colW.iva;
      c.drawText(formatEur(line.prezzoTotale, inv.divisa), cx + colW.tot - 5, topTextY, 8.2, true, [0.06, 0.09, 0.16], 'right');

      c.y -= rowH;
    });
  }

  c.y -= 12;

  // Totals box on the right
  const totRows: Array<{ label: string; value: string; bold?: boolean }> = [
    { label: 'Imponibile totale:', value: formatEur(inv.imponibile, inv.divisa) },
    { label: 'Imposta (IVA):', value: formatEur(inv.iva, inv.divisa) },
  ];
  if (inv.bollo && inv.bollo.importoBollo > 0) {
    totRows.push({ label: 'Imposta di bollo:', value: formatEur(inv.bollo.importoBollo, inv.divisa) });
  }
  if (inv.ritenute.length > 0) {
    const totRit = inv.ritenute.reduce((s, r) => s + r.importo, 0);
    totRows.push({ label: 'Ritenuta d’acconto:', value: formatEur(totRit, inv.divisa) });
  }
  totRows.push({ label: 'TOTALE DOCUMENTO:', value: formatEur(inv.totale, inv.divisa), bold: true });

  const totW = 240;
  const totX = PAGE_W - MARGIN_X - totW;
  const totH = totRows.length * 18 + 8;
  c.ensureSpace(totH + 10);
  c.drawRect(totX, c.y, totW, totH, [0.98, 0.985, 0.992], [0.82, 0.85, 0.9], 0.6);
  let ty = c.y - 14;
  totRows.forEach((tr, i) => {
    if (i === totRows.length - 1) {
      c.drawLine(totX + 8, ty + 11, totX + totW - 8, ty + 11, [0.75, 0.8, 0.88], 0.8);
    }
    c.drawText(tr.label, totX + 10, ty, tr.bold ? 9.5 : 8.5, Boolean(tr.bold), tr.bold ? [0.06, 0.09, 0.16] : [0.35, 0.4, 0.5]);
    c.drawText(tr.value, totX + totW - 10, ty, tr.bold ? 10 : 8.5, true, tr.bold ? [0.12, 0.25, 0.69] : [0.06, 0.09, 0.16], 'right');
    ty -= 18;
  });
  c.y -= totH + 16;

  // Optional Rich Metadata Footer Section
  if (opts.includeMetadata) {
    const drawSectionTitle = (title: string) => {
      c.ensureSpace(26);
      c.drawRect(MARGIN_X, c.y, CONTENT_W, 18, [0.93, 0.95, 0.98], [0.82, 0.85, 0.9], 0.5);
      c.drawText(title, MARGIN_X + 8, c.y - 12.5, 8.2, true, [0.12, 0.25, 0.69]);
      c.y -= 22;
    };

    const drawMetaLines = (items: string[]) => {
      for (const item of items) {
        const lines = wrapText(item, CONTENT_W - 14, 8, false);
        const h = lines.length * 10.5 + 3;
        c.ensureSpace(h);
        for (const l of lines) {
          c.drawText(l, MARGIN_X + 6, c.y, 8, false, [0.18, 0.22, 0.3]);
          c.y -= 10.5;
        }
        c.y -= 2.5;
      }
      c.y -= 6;
    };

    c.ensureSpace(34);
    c.drawLine(MARGIN_X, c.y + 4, PAGE_W - MARGIN_X, c.y + 4, [0.75, 0.8, 0.88], 0.8);
    c.drawText('METADATI ESTRATTI DAL TRACCIATO FATTURAPA', MARGIN_X, c.y - 9, 9.5, true, [0.15, 0.2, 0.3]);
    c.y -= 20;

    // 1. Riepilogo IVA
    drawSectionTitle('1. Riepilogo Aliquote IVA ed Esigibilità');
    if (inv.riepilogoIva.length === 0) {
      drawMetaLines(['Nessun blocco DatiRiepilogo presente.']);
    } else {
      const vatLines = inv.riepilogoIva.map((v) => {
        const nat = v.natura ? ` | Natura: ${v.natura} (${v.naturaLabel})` : '';
        const esig = v.esigibilita ? ` | Esigibilità: ${v.esigibilita} (${v.esigibilitaLabel})` : '';
        const norm = v.riferimentoNormativo ? ` | Rif. normativo: ${v.riferimentoNormativo}` : '';
        return `• Aliquota ${v.aliquotaIVA}% — Imponibile: ${formatEur(v.imponibile, inv.divisa)}, Imposta: ${formatEur(v.imposta, inv.divisa)}${nat}${esig}${norm}`;
      });
      drawMetaLines(vatLines);
    }

    // 2. Dati Pagamento
    drawSectionTitle('2. Condizioni e Modalità di Pagamento');
    if (inv.pagamenti.length === 0) {
      drawMetaLines(['Nessun dato di pagamento specificato nel tracciato XML.']);
    } else {
      const payLines = inv.pagamenti.map((p) => {
        const parts = [
          `Modalità: ${p.modalita || '-'} (${p.modalitaLabel || '-'})`,
          p.condizioni ? `Condizioni: ${p.condizioniLabel}` : '',
          `Importo: ${formatEur(p.importo, inv.divisa)}`,
          p.dataScadenza ? `Scadenza: ${formatDateIt(p.dataScadenza)}` : '',
          p.iban ? `IBAN: ${p.iban}` : '',
          p.bic ? `BIC: ${p.bic}` : '',
          p.istitutoFinanziario ? `Istituto: ${p.istitutoFinanziario}` : '',
          p.beneficiario ? `Beneficiario: ${p.beneficiario}` : '',
          p.codicePagamento ? `Cod. Pagamento: ${p.codicePagamento}` : '',
        ].filter(Boolean);
        return `• ${parts.join(' | ')}`;
      });
      drawMetaLines(payLines);
    }

    // 3. Ritenute, Cassa, Bollo, Sconti
    const fiscalExtras: string[] = [];
    inv.ritenute.forEach((r) => {
      fiscalExtras.push(
        `• Ritenuta: ${r.tipo} (${r.tipoLabel}) — Aliquota ${r.aliquota || '-'}%, Importo ${formatEur(r.importo, inv.divisa)}${r.causale ? `, Causale ${r.causale}` : ''}`
      );
    });
    inv.casse.forEach((cs) => {
      fiscalExtras.push(
        `• Cassa Previdenziale: ${cs.tipo} (${cs.aliquota}%) — Contributo ${formatEur(cs.importoContributo, inv.divisa)} su ${formatEur(cs.imponibileCassa, inv.divisa)}, IVA ${cs.aliquotaIVA}%`
      );
    });
    if (inv.bollo) {
      fiscalExtras.push(
        `• Bollo virtuale: ${inv.bollo.bolloVirtuale || 'SI'} — Importo ${formatEur(inv.bollo.importoBollo, inv.divisa)}`
      );
    }
    inv.scontiGlobali.forEach((sc) => {
      fiscalExtras.push(
        `• ${sc.tipo} documento: ${sc.percentuale ? `${sc.percentuale}%` : ''} ${sc.importo ? formatEur(parseFloat(sc.importo), inv.divisa) : ''}`.trim()
      );
    });
    if (fiscalExtras.length > 0) {
      drawSectionTitle('3. Ritenute, Cassa Previdenziale, Bollo e Sconti');
      drawMetaLines(fiscalExtras);
    }

    // 4. Riferimenti (Ordini, Contratti, DDT, CIG, CUP)
    if (inv.riferimenti.length > 0) {
      drawSectionTitle('4. Riferimenti (Ordini, Contratti, DDT, CIG / CUP)');
      const refLines = inv.riferimenti.map((r) => {
        const parts = [
          r.tipoRif,
          r.idDocumento ? `N. ${r.idDocumento}` : '',
          r.data ? `del ${formatDateIt(r.data)}` : '',
          r.codiceCIG ? `CIG: ${r.codiceCIG}` : '',
          r.codiceCUP ? `CUP: ${r.codiceCUP}` : '',
          r.codiceCommessa ? `Commessa: ${r.codiceCommessa}` : '',
        ].filter(Boolean);
        return `• ${parts.join(' | ')}`;
      });
      drawMetaLines(refLines);
    }

    // 5. Dati Trasmissione SdI e File
    drawSectionTitle('5. Trasmissione SdI e Origine File');
    const tr = inv.trasmissione;
    const trLines = [
      `• Formato: ${tr.formatoTrasmissione || '-'} | Progressivo invio: ${tr.progressivoInvio || '-'} | ID Trasmittente: ${tr.idTrasmittente || '-'}`,
      `• Codice Destinatario SdI: ${tr.codiceDestinatario || '-'}${tr.pecDestinatario ? ` | PEC Destinatario: ${tr.pecDestinatario}` : ''}`,
      `• File sorgente: ${inv.path}`,
    ];
    if (inv.allegati.length > 0) {
      trLines.push(`• Allegati XML presenti: ${inv.allegati.map((a) => a.nome).join(', ')}`);
    }
    if (inv.duplicates.length > 0) {
      trLines.push(`• Copie duplicate rilevate e consolidate: ${inv.duplicates.join(', ')}`);
    }
    drawMetaLines(trLines);
  }

  // Build PDF 1.4 object stream
  const pageContents = c.finalize();
  const objects: string[] = [];

  // 1: Catalog, 2: Pages, 3: Font Regular, 4: Font Bold
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const pageObjNums: number[] = [];
  const nextObjStart = 5;
  for (let i = 0; i < pageContents.length; i++) {
    pageObjNums.push(nextObjStart + i * 2);
  }

  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>\nendobj\n`
  );
  objects.push(
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n'
  );
  objects.push(
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n'
  );

  pageContents.forEach((streamStr, idx) => {
    const pageId = nextObjStart + idx * 2;
    const contentId = pageId + 1;
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
    objects.push(
      `${contentId} 0 obj\n<< /Length ${streamStr.length} >>\nstream\n${streamStr}endstream\nendobj\n`
    );
  });

  let pdfStr = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdfStr.length);
    pdfStr += obj;
  }

  const xrefOffset = pdfStr.length;
  pdfStr += `xref\n0 ${objects.length + 1}\n`;
  pdfStr += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdfStr += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdfStr += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return stringToWinAnsiBytes(pdfStr);
}
