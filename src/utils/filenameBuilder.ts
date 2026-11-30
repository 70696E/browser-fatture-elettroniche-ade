import type { InvoiceRecord } from './invoiceParser';

export interface FilenameOptions {
  maxPartyLength: number;
  order: 'parties-first' | 'doc-first';
  currencyStyle: 'EUR' | 'symbol';
  customAliases: string; // comma/newline separated "pattern=alias"
}

export const DEFAULT_FILENAME_OPTIONS: FilenameOptions = {
  maxPartyLength: 28,
  order: 'parties-first',
  currencyStyle: 'EUR',
  customAliases: 'universita del sociale=UdS',
};

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function sanitizeOsSegment(input: string): string {
  return String(input || '')
    .replace(/[\x00-\x1F\x7F]/g, ' ')
    .replace(/[\/\\]/g, '-')
    .replace(/[<>:"|?*]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/g, '')
    .trim();
}

function stripDiacritics(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function formatPartyForFilename(
  rawName: string,
  maxLen: number,
  customAliases: string
): string {
  const cleaned = sanitizeOsSegment(rawName);
  if (!cleaned) return 'Sconosciuto';

  const normalized = stripDiacritics(cleaned).toLowerCase().replace(/['’`]/g, ' ');

  // Built-in rule: Università del Sociale -> UdS
  if (/\buniversita\s+del\s+sociale\b/i.test(normalized)) {
    return 'UdS';
  }

  // Optional user aliases ("pattern=alias" per line or semicolon)
  if (customAliases) {
    const rules = customAliases
      .split(/[\n;]+/)
      .map((r) => r.trim())
      .filter(Boolean);
    for (const rule of rules) {
      const eqIdx = rule.indexOf('=');
      if (eqIdx === -1) continue;
      const pattern = stripDiacritics(rule.slice(0, eqIdx).trim()).toLowerCase();
      const alias = sanitizeOsSegment(rule.slice(eqIdx + 1).trim());
      if (pattern && alias && normalized.includes(pattern)) {
        return alias;
      }
    }
  }

  const limit = Math.max(12, Math.min(80, maxLen || 28));
  if (cleaned.length <= limit) {
    return cleaned;
  }

  // Smart word-boundary truncation
  const slice = cleaned.slice(0, limit);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(limit * 0.55) ? slice.slice(0, lastSpace) : slice;
  return cut.replace(/[\s,.\-–]+$/g, '').trim() || slice.trim();
}

export function formatAmountForFilename(
  amount: number,
  currencyCode: string,
  style: 'EUR' | 'symbol'
): string {
  const formatted = new Intl.NumberFormat('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount || 0);
  const cur = currencyCode && currencyCode !== 'EUR' ? currencyCode : style === 'symbol' ? '€' : 'EUR';
  return `${formatted} ${cur}`;
}

export function buildPdfFilename(inv: InvoiceRecord, opts: FilenameOptions): string {
  const dateCompact = (inv.data || '').replace(/[^0-9]/g, '').slice(0, 8) || '00000000';
  const mittente = formatPartyForFilename(inv.cedente.nome, opts.maxPartyLength, opts.customAliases);
  const destinatario = formatPartyForFilename(
    inv.cessionario.nome,
    opts.maxPartyLength,
    opts.customAliases
  );

  const tipoDoc = sanitizeOsSegment(inv.tipoLabel || inv.tipoCode || 'Fattura');
  const numero = sanitizeOsSegment(inv.numero || 'SN');
  const importo = sanitizeOsSegment(
    formatAmountForFilename(inv.totale, inv.divisa, opts.currencyStyle)
  );

  const partiesPart = `da ${mittente} per ${destinatario}`;
  const docPart = `${tipoDoc} ${numero}`.trim();

  let stem =
    opts.order === 'doc-first'
      ? `${dateCompact} - ${docPart} - ${partiesPart} (${importo})`
      : `${dateCompact} - ${partiesPart} - ${docPart} (${importo})`;

  stem = sanitizeOsSegment(stem).replace(/\s*-\s*-\s*/g, ' - ');

  // Keep total filename safe for Windows/macOS/Linux (max 150 chars stem)
  if (stem.length > 150) {
    const suffix = ` (${importo})`;
    const maxMain = Math.max(40, 150 - suffix.length);
    stem = stem.slice(0, maxMain).replace(/[\s\-.,]+$/g, '') + suffix;
  }

  if (!stem || WINDOWS_RESERVED.test(stem)) {
    stem = `Fattura_${stem || dateCompact}`;
  }

  return `${stem}.pdf`;
}

export function makeUniqueFilename(name: string, usedNames: Set<string>): string {
  const lower = name.toLowerCase();
  if (!usedNames.has(lower)) {
    usedNames.add(lower);
    return name;
  }
  const dotIdx = name.lastIndexOf('.');
  const base = dotIdx !== -1 ? name.slice(0, dotIdx) : name;
  const ext = dotIdx !== -1 ? name.slice(dotIdx) : '';
  let counter = 2;
  while (usedNames.has(`${base} (${counter})${ext}`.toLowerCase())) {
    counter++;
  }
  const unique = `${base} (${counter})${ext}`;
  usedNames.add(unique.toLowerCase());
  return unique;
}
