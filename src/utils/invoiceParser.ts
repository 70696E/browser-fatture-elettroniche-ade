export interface InvoiceLine {
  numero: string;
  descrizione: string;
  quantita: string;
  prezzoUnitario: number;
  prezzoTotale: number;
  aliquotaIVA: string;
  natura?: string;
}

export interface VatSummaryItem {
  aliquotaIVA: string;
  natura: string;
  naturaLabel: string;
  imponibile: number;
  imposta: number;
  esigibilita: string;
  esigibilitaLabel: string;
  riferimentoNormativo: string;
  speseAccessorie: number;
  arrotondamento: number;
}

export interface PaymentDetailItem {
  condizioni: string;
  condizioniLabel: string;
  modalita: string;
  modalitaLabel: string;
  dataScadenza: string;
  importo: number;
  beneficiario: string;
  istitutoFinanziario: string;
  iban: string;
  bic: string;
  abi: string;
  cab: string;
  codicePagamento: string;
}

export interface WithholdingItem {
  tipo: string;
  tipoLabel: string;
  importo: number;
  aliquota: string;
  causale: string;
}

export interface CassaItem {
  tipo: string;
  tipoLabel: string;
  aliquota: string;
  importoContributo: number;
  imponibileCassa: number;
  aliquotaIVA: string;
  ritenuta: string;
  natura: string;
}

export interface ReferenceDocItem {
  tipoRif: string;
  idDocumento: string;
  data: string;
  numItem: string;
  codiceCUP: string;
  codiceCIG: string;
  codiceCommessa: string;
}

export interface AttachmentItem {
  nome: string;
  formato: string;
  descrizione: string;
  base64: string;
}

export interface PartyInfo {
  nome: string;
  piva: string;
  codiceFiscale: string;
  regimeFiscale: string;
  regimeFiscaleLabel: string;
  indirizzo: string;
}

export interface TransmissionInfo {
  idTrasmittente: string;
  progressivoInvio: string;
  formatoTrasmissione: string;
  codiceDestinatario: string;
  pecDestinatario: string;
}

export interface InvoiceRecord {
  id: string;
  fileName: string;
  path: string;
  anno: string;
  data: string;
  direzione: 'Inviata' | 'Ricevuta' | 'Altro';
  tipoCode: string;
  tipoLabel: string;
  numero: string;
  divisa: string;
  controparte: string;
  piva: string;
  cedente: PartyInfo;
  cessionario: PartyInfo;
  imponibile: number;
  iva: number;
  totale: number;
  causali: string;
  linee: InvoiceLine[];
  riepilogoIva: VatSummaryItem[];
  pagamenti: PaymentDetailItem[];
  ritenute: WithholdingItem[];
  casse: CassaItem[];
  bollo: { bolloVirtuale: string; importoBollo: number } | null;
  scontiGlobali: { tipo: string; percentuale: string; importo: string }[];
  riferimenti: ReferenceDocItem[];
  trasmissione: TransmissionInfo;
  allegati: AttachmentItem[];
  duplicates: string[];
  xmlClean: string;
}

export interface ScanLogEntry {
  type: 'ok' | 'dup' | 'error';
  path: string;
  message: string;
}

export interface ScanSummary {
  totalFiles: number;
  loadedUnique: number;
  duplicates: number;
  nonInvoiceIgnored: number;
  metadataIgnored: number;
  xmlErrors: number;
}

export const TIPO_DOC_MAP: Record<string, string> = {
  TD01: 'Fattura',
  TD02: 'Acconto su fattura',
  TD03: 'Acconto su parcella',
  TD04: 'Nota di credito',
  TD05: 'Nota di debito',
  TD06: 'Parcella',
  TD16: 'Integrazione reverse charge interno',
  TD17: 'Integrazione/autofattura servizi estero',
  TD18: 'Integrazione acquisto beni intra-UE',
  TD19: 'Integrazione/autofattura beni art.17',
  TD20: 'Autofattura regolarizzazione',
  TD21: 'Autofattura splafonamento',
  TD22: 'Estrazione beni da deposito IVA',
  TD23: 'Estrazione beni deposito IVA con versamento',
  TD24: 'Fattura differita art.21 c.4 lett.a',
  TD25: 'Fattura differita art.21 c.4 lett.b',
  TD26: 'Cessione beni ammortizzabili',
  TD27: 'Fattura per autoconsumo',
  TD28: 'Acquisti da San Marino con IVA',
};

const REGIME_FISCALE_MAP: Record<string, string> = {
  RF01: 'Ordinario',
  RF02: 'Contribuenti minimi (art.1 c.96-117 L.244/07)',
  RF04: 'Agricoltura e attività connesse e pesca',
  RF05: 'Vendita sali e tabacchi',
  RF06: 'Commercio fiammiferi',
  RF07: 'Editoria',
  RF08: 'Gestione servizi telefonia pubblica',
  RF09: 'Rivendita documenti trasporto pubblico',
  RF10: 'Intrattenimenti, giochi e altre attività',
  RF11: 'Agenzie viaggi e turismo',
  RF12: 'Agriturismo',
  RF13: 'Vendite a domicilio',
  RF14: 'Rivendita beni usati, arte, antiquariato',
  RF15: 'Agenzie vendite all’asta',
  RF16: 'IVA per cassa P.A.',
  RF17: 'IVA per cassa',
  RF18: 'Altro',
  RF19: 'Regime forfettario (art.1 c.54-89 L.190/14)',
};

const NATURA_MAP: Record<string, string> = {
  N1: 'Escluse ex art.15',
  N2: 'Non soggette',
  'N2.1': 'Non soggette ad IVA (artt. da 7 a 7-septies)',
  'N2.2': 'Non soggette - altri casi',
  N3: 'Non imponibili',
  'N3.1': 'Non imponibili - esportazioni',
  'N3.2': 'Non imponibili - cessioni intracomunitarie',
  'N3.3': 'Non imponibili - cessioni verso San Marino',
  'N3.4': 'Non imponibili - operazioni assimilate alle esportazioni',
  'N3.5': 'Non imponibili - a seguito dichiarazioni d’intento',
  'N3.6': 'Non imponibili - altre operazioni',
  N4: 'Esenti',
  N5: 'Regime del margine / IVA non esposta',
  N6: 'Inversione contabile (reverse charge)',
  'N6.1': 'Inversione contabile - rottami e cascami',
  'N6.2': 'Inversione contabile - oro e argento',
  'N6.3': 'Inversione contabile - subappalto edilizia',
  'N6.4': 'Inversione contabile - cessione fabbricati',
  'N6.5': 'Inversione contabile - telefoni cellulari',
  'N6.6': 'Inversione contabile - prodotti elettronici',
  'N6.7': 'Inversione contabile - comparto edile',
  'N6.8': 'Inversione contabile - settore energetico',
  'N6.9': 'Inversione contabile - altri casi',
  N7: 'IVA assolta in altro Stato UE',
};

const ESIGIBILITA_MAP: Record<string, string> = {
  I: 'Immediata',
  D: 'Differita',
  S: 'Scissione dei pagamenti (Split Payment)',
};

const CONDIZIONI_PAGAMENTO_MAP: Record<string, string> = {
  TP01: 'Pagamento a rate',
  TP02: 'Pagamento completo',
  TP03: 'Anticipo',
};

const MODALITA_PAGAMENTO_MAP: Record<string, string> = {
  MP01: 'Contanti',
  MP02: 'Assegno',
  MP03: 'Assegno circolare',
  MP04: 'Contanti presso Tesoreria',
  MP05: 'Bonifico',
  MP06: 'Vaglia cambiario',
  MP07: 'Bollettino bancario',
  MP08: 'Carta di pagamento',
  MP09: 'RID',
  MP10: 'RID utenze',
  MP11: 'RID veloce',
  MP12: 'RIBA',
  MP13: 'MAV',
  MP14: 'Quietanza erario',
  MP15: 'Giroconto su conti di contabilità speciale',
  MP16: 'Domiciliazione bancaria',
  MP17: 'Domiciliazione postale',
  MP18: 'Bollettino di c/c postale',
  MP19: 'SEPA Direct Debit',
  MP20: 'SEPA Direct Debit CORE',
  MP21: 'SEPA Direct Debit B2B',
  MP22: 'Trattenuta su somme già riscosse',
  MP23: 'PagoPA',
};

const TIPO_RITENUTA_MAP: Record<string, string> = {
  RT01: 'Ritenuta persone fisiche',
  RT02: 'Ritenuta persone giuridiche',
  RT03: 'Contributo INPS',
  RT04: 'Contributo ENASARCO',
  RT05: 'Contributo ENPAM',
  RT06: 'Altro contributo previdenziale',
};

export function isSdiMetadataFile(lowerName: string): boolean {
  return (
    /_mt_\d*\.xml$/i.test(lowerName) ||
    /_metadato\.xml$/i.test(lowerName) ||
    /_rc_\d*\.xml$/i.test(lowerName) ||
    /_ns_\d*\.xml$/i.test(lowerName) ||
    /_mc_\d*\.xml$/i.test(lowerName) ||
    /_at_\d*\.xml$/i.test(lowerName) ||
    /_dt_\d*\.xml$/i.test(lowerName) ||
    /_ne_\d*\.xml$/i.test(lowerName)
  );
}

export function isSupportedInvoiceExtension(lowerName: string): boolean {
  return lowerName.endsWith('.xml') || lowerName.endsWith('.p7m');
}

function stripControlChars(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 9 || code === 10 || code === 13 || code >= 32) {
      out += str[i];
    }
  }
  return out;
}

/**
 * Extracts concatenated payload from DER/BER CAdES-BES (.p7m) files when OCTET STRINGs
 * are chunked (constructed tag 0x24 or primitive 0x04 inside PKCS#7 SignedData).
 */
function extractAsn1OctetPayload(bytes: Uint8Array): Uint8Array | null {
  // Search for OID 1.2.840.113549.1.7.1 (pkcs7-data: 06 09 2A 86 48 86 F7 0D 01 07 01)
  const oid = [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01];
  let oidPos = -1;
  for (let i = 0; i <= bytes.length - oid.length; i++) {
    let match = true;
    for (let j = 0; j < oid.length; j++) {
      if (bytes[i + j] !== oid[j]) {
        match = false;
        break;
      }
    }
    if (match) {
      oidPos = i + oid.length;
      break;
    }
  }
  if (oidPos === -1) return null;

  // After pkcs7-data OID, expect context-specific [0] explicit (0xA0) wrapping OCTET STRING (0x04 or 0x24)
  let cursor = oidPos;
  if (cursor >= bytes.length || bytes[cursor] !== 0xa0) return null;

  const readLen = (pos: number): { len: number; next: number; indef: boolean } | null => {
    if (pos >= bytes.length) return null;
    const first = bytes[pos];
    if (first === 0x80) return { len: -1, next: pos + 1, indef: true };
    if ((first & 0x80) === 0) return { len: first, next: pos + 1, indef: false };
    const numBytes = first & 0x7f;
    if (numBytes === 0 || numBytes > 4 || pos + 1 + numBytes > bytes.length) return null;
    let val = 0;
    for (let k = 0; k < numBytes; k++) {
      val = (val << 8) | bytes[pos + 1 + k];
    }
    return { len: val, next: pos + 1 + numBytes, indef: false };
  };

  const ctxLen = readLen(cursor + 1);
  if (!ctxLen) return null;
  cursor = ctxLen.next;

  const chunks: Uint8Array[] = [];
  const collectOctets = (pos: number, limit: number): number => {
    let p = pos;
    while (p < limit && p < bytes.length) {
      const tag = bytes[p];
      if (tag === 0x00 && p + 1 < bytes.length && bytes[p + 1] === 0x00) {
        return p + 2;
      }
      const l = readLen(p + 1);
      if (!l) break;
      if (tag === 0x04 && !l.indef) {
        const end = Math.min(l.next + l.len, bytes.length);
        chunks.push(bytes.subarray(l.next, end));
        return end;
      } else if (tag === 0x24) {
        const innerLimit = l.indef ? bytes.length : Math.min(l.next + l.len, bytes.length);
        let inner = l.next;
        while (inner < innerLimit) {
          if (l.indef && bytes[inner] === 0x00 && bytes[inner + 1] === 0x00) {
            return inner + 2;
          }
          const nextPos = collectOctets(inner, innerLimit);
          if (nextPos <= inner) break;
          inner = nextPos;
        }
        return inner;
      } else {
        break;
      }
    }
    return p;
  };

  collectOctets(cursor, bytes.length);
  if (chunks.length === 0) return null;
  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const combined = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }
  return combined;
}

function decodeBase64Bytes(text: string): Uint8Array | null {
  const clean = text.replace(/[^A-Za-z0-9+/=]/g, '');
  if (clean.length < 100 || clean.length % 4 !== 0) return null;
  try {
    const bin = atob(clean);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      arr[i] = bin.charCodeAt(i);
    }
    return arr;
  } catch {
    return null;
  }
}

function extractCleanXmlFromString(source: string): string | null {
  const startMatch = source.match(/<([a-zA-Z0-9_-]+:)?FatturaElettronica\b/i);
  if (!startMatch || startMatch.index === undefined) return null;
  const startIdx = startMatch.index;
  const prefix = startMatch[1] || '';
  const endTagRegex = new RegExp(`</${prefix}FatturaElettronica>`, 'i');
  const endMatch = source.slice(startIdx).match(endTagRegex);
  if (!endMatch || endMatch.index === undefined) return null;
  const endIdx = startIdx + endMatch.index + endMatch[0].length;
  return stripControlChars(source.slice(startIdx, endIdx));
}

function decodeXmlBytes(bytes: Uint8Array): string | null {
  // First check ASN.1 PKCS#7 unwrapping if it looks like DER/BER (starts with 0x30)
  let targetBytes = bytes;
  if (bytes.length > 10 && bytes[0] === 0x30) {
    const unwrapped = extractAsn1OctetPayload(bytes);
    if (unwrapped && unwrapped.length > 50) {
      targetBytes = unwrapped;
    }
  }

  // Check UTF-8 vs ISO-8859-1
  const latin = new TextDecoder('iso-8859-1').decode(targetBytes);
  let xml = extractCleanXmlFromString(latin);

  if (!xml) {
    // Try base64-encoded P7M or XML
    const b64Bytes = decodeBase64Bytes(latin);
    if (b64Bytes) {
      if (b64Bytes[0] === 0x30) {
        const unwrappedB64 = extractAsn1OctetPayload(b64Bytes);
        if (unwrappedB64) {
          targetBytes = unwrappedB64;
        } else {
          targetBytes = b64Bytes;
        }
      } else {
        targetBytes = b64Bytes;
      }
      const b64Latin = new TextDecoder('iso-8859-1').decode(targetBytes);
      xml = extractCleanXmlFromString(b64Latin);
      if (xml && /encoding=["']utf-8["']/i.test(b64Latin.slice(0, 350))) {
        const utf8Try = extractCleanXmlFromString(new TextDecoder('utf-8', { fatal: false }).decode(targetBytes));
        if (utf8Try) xml = utf8Try;
      }
      return xml;
    }
    return null;
  }

  const head = latin.slice(0, 350);
  const isUtf8Declared = /encoding=["']utf-8["']/i.test(head);
  const utf8Candidate = new TextDecoder('utf-8', { fatal: false }).decode(targetBytes);
  if (isUtf8Declared || (!/encoding=["']iso-8859/i.test(head) && utf8Candidate.indexOf('\uFFFD') === -1)) {
    const utf8Slice = extractCleanXmlFromString(utf8Candidate);
    if (utf8Slice) xml = utf8Slice;
  }

  return xml;
}

function localTagName(el: Element): string {
  if (el.localName) return el.localName;
  const n = el.nodeName || el.tagName || '';
  return n.includes(':') ? n.split(':').pop() || n : n;
}

function getText(parent: Element | Document | null | undefined, tagName: string): string {
  if (!parent) return '';
  const target = tagName.toLowerCase();
  const els = parent.getElementsByTagName('*');
  for (let i = 0; i < els.length; i++) {
    if (localTagName(els[i]).toLowerCase() === target) {
      return (els[i].textContent || '').trim();
    }
  }
  return '';
}

function getElements(parent: Element | Document | null | undefined, tagName: string): Element[] {
  if (!parent) return [];
  const target = tagName.toLowerCase();
  const res: Element[] = [];
  const els = parent.getElementsByTagName('*');
  for (let i = 0; i < els.length; i++) {
    if (localTagName(els[i]).toLowerCase() === target) {
      res.push(els[i]);
    }
  }
  return res;
}

function normalizeTipoDocumento(rawVal: string): string {
  const cleaned = String(rawVal || '')
    .replace(/\uFFFD/g, '')
    .replace(/[\x00-\x1F\x7F]/g, '')
    .trim();
  if (!cleaned) return 'TD01';
  const tdMatch = cleaned.match(/^(TD\d{2})\b/i);
  if (tdMatch) return tdMatch[1].toUpperCase();
  return cleaned.toUpperCase();
}

function inferDirection(relativePath: string): 'Inviata' | 'Ricevuta' | 'Altro' {
  const p = (relativePath || '').toLowerCase();
  if (p.includes('inviat') || p.includes('emess') || p.includes('attiv')) return 'Inviata';
  if (p.includes('ricevut') || p.includes('passiv') || p.includes('acquist')) return 'Ricevuta';
  return 'Altro';
}

function formatAddress(partyEl: Element | undefined): string {
  if (!partyEl) return '';
  const ind = getText(partyEl, 'Indirizzo');
  const numCiv = getText(partyEl, 'NumeroCivico');
  const cap = getText(partyEl, 'CAP');
  const comune = getText(partyEl, 'Comune');
  const prov = getText(partyEl, 'Provincia');
  const nazione = getText(partyEl, 'Nazione');
  const street = [ind, numCiv].filter(Boolean).join(' ');
  const city = [cap, comune, prov ? `(${prov})` : ''].filter(Boolean).join(' ');
  return [street, city, nazione && nazione !== 'IT' ? nazione : ''].filter(Boolean).join(', ');
}

export function buildInvoiceDedupeKey(inv: InvoiceRecord): string {
  const party = (inv.piva || inv.controparte || '').toUpperCase().replace(/\s+/g, '');
  const num = (inv.numero || '').toUpperCase().replace(/\s+/g, '');
  return [inv.direzione, party, inv.tipoCode, num, inv.data || '', inv.totale.toFixed(2)].join('|');
}

export async function parseInvoiceFile(
  file: File
): Promise<{ invoice: InvoiceRecord | null; reason: string }> {
  if (file.size === 0) return { invoice: null, reason: 'File vuoto (0 byte)' };

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return { invoice: null, reason: 'Archivio ZIP' };
  }

  const xmlString = decodeXmlBytes(bytes);
  if (!xmlString) {
    return { invoice: null, reason: 'Tag FatturaElettronica non trovato' };
  }

  const parser = new DOMParser();
  let doc = parser.parseFromString(xmlString, 'application/xml');
  if (doc.querySelector('parsererror')) {
    const fixedAmp = xmlString.replace(
      /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g,
      '&amp;'
    );
    doc = parser.parseFromString(fixedAmp, 'application/xml');
    if (doc.querySelector('parsererror')) {
      return { invoice: null, reason: 'XML malformato o firma P7M non decodificabile' };
    }
  }

  const header = getElements(doc, 'FatturaElettronicaHeader')[0];
  const body = getElements(doc, 'FatturaElettronicaBody')[0];
  if (!header || !body) {
    return { invoice: null, reason: 'Mancano Header o Body nel tracciato XML' };
  }

  const cedenteEl = getElements(header, 'CedentePrestatore')[0];
  const cessionarioEl = getElements(header, 'CessionarioCommittente')[0];
  const trasmissioneEl = getElements(header, 'DatiTrasmissione')[0];
  const datiGenDoc = getElements(body, 'DatiGeneraliDocumento')[0];

  const tipoCode = normalizeTipoDocumento(getText(datiGenDoc, 'TipoDocumento'));
  const data = getText(datiGenDoc, 'Data');
  const numero = getText(datiGenDoc, 'Numero');
  const divisa = getText(datiGenDoc, 'Divisa') || 'EUR';
  const causali = getElements(datiGenDoc, 'Causale')
    .map((c) => (c.textContent || '').trim())
    .filter(Boolean)
    .join(' | ');

  const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
  const direzione = inferDirection(relPath);

  const cedName =
    getText(cedenteEl, 'Denominazione') ||
    `${getText(cedenteEl, 'Nome')} ${getText(cedenteEl, 'Cognome')}`.trim();
  const cedPiva = getText(cedenteEl, 'IdCodice') || getText(cedenteEl, 'CodiceFiscale');
  const cedCf = getText(cedenteEl, 'CodiceFiscale');
  const cedRegime = getText(cedenteEl, 'RegimeFiscale');

  const cesName =
    getText(cessionarioEl, 'Denominazione') ||
    `${getText(cessionarioEl, 'Nome')} ${getText(cessionarioEl, 'Cognome')}`.trim();
  const cesPiva = getText(cessionarioEl, 'IdCodice') || getText(cessionarioEl, 'CodiceFiscale');
  const cesCf = getText(cessionarioEl, 'CodiceFiscale');

  const controparte = direzione === 'Inviata' ? cesName || cedName : cedName || cesName;
  const piva = direzione === 'Inviata' ? cesPiva || cedPiva : cedPiva || cesPiva;

  let imponibile = 0;
  let iva = 0;
  const riepiloghiEls = getElements(body, 'DatiRiepilogo');
  const riepilogoIva: VatSummaryItem[] = riepiloghiEls.map((r) => {
    const imp = parseFloat(getText(r, 'ImponibileImporto') || '0') || 0;
    const tax = parseFloat(getText(r, 'Imposta') || '0') || 0;
    const natura = getText(r, 'Natura');
    const esig = getText(r, 'EsigibilitaIVA');
    imponibile += imp;
    iva += tax;
    return {
      aliquotaIVA: getText(r, 'AliquotaIVA') || '0',
      natura,
      naturaLabel: NATURA_MAP[natura] || natura,
      imponibile: imp,
      imposta: tax,
      esigibilita: esig,
      esigibilitaLabel: ESIGIBILITA_MAP[esig] || esig,
      riferimentoNormativo: getText(r, 'RiferimentoNormativo'),
      speseAccessorie: parseFloat(getText(r, 'SpeseAccessorie') || '0') || 0,
      arrotondamento: parseFloat(getText(r, 'Arrotondamento') || '0') || 0,
    };
  });

  const totDocXml = parseFloat(getText(datiGenDoc, 'ImportoTotaleDocumento'));
  const totale = !isNaN(totDocXml) ? totDocXml : imponibile + iva;
  const sign = tipoCode === 'TD04' ? -1 : 1;

  const linee: InvoiceLine[] = getElements(body, 'DettaglioLinee').map((l) => ({
    numero: getText(l, 'NumeroLinea'),
    descrizione: getText(l, 'Descrizione'),
    quantita: getText(l, 'Quantita') || '1',
    prezzoUnitario: parseFloat(getText(l, 'PrezzoUnitario') || '0') || 0,
    prezzoTotale: parseFloat(getText(l, 'PrezzoTotale') || '0') || 0,
    aliquotaIVA: getText(l, 'AliquotaIVA') || '0',
    natura: getText(l, 'Natura'),
  }));

  const pagamenti: PaymentDetailItem[] = [];
  getElements(body, 'DatiPagamento').forEach((dp) => {
    const cond = getText(dp, 'CondizioniPagamento');
    const condLabel = CONDIZIONI_PAGAMENTO_MAP[cond] || cond;
    getElements(dp, 'DettaglioPagamento').forEach((det) => {
      const mod = getText(det, 'ModalitaPagamento');
      pagamenti.push({
        condizioni: cond,
        condizioniLabel: condLabel,
        modalita: mod,
        modalitaLabel: MODALITA_PAGAMENTO_MAP[mod] || mod,
        dataScadenza: getText(det, 'DataScadenzaPagamento'),
        importo: parseFloat(getText(det, 'ImportoPagamento') || '0') || 0,
        beneficiario: getText(det, 'Beneficiario'),
        istitutoFinanziario: getText(det, 'IstitutoFinanziario'),
        iban: getText(det, 'IBAN'),
        bic: getText(det, 'BIC'),
        abi: getText(det, 'ABI'),
        cab: getText(det, 'CAB'),
        codicePagamento: getText(det, 'CodicePagamento'),
      });
    });
  });

  const ritenute: WithholdingItem[] = getElements(datiGenDoc, 'DatiRitenuta').map((r) => {
    const tipo = getText(r, 'TipoRitenuta');
    return {
      tipo,
      tipoLabel: TIPO_RITENUTA_MAP[tipo] || tipo,
      importo: parseFloat(getText(r, 'ImportoRitenuta') || '0') || 0,
      aliquota: getText(r, 'AliquotaRitenuta'),
      causale: getText(r, 'CausalePagamento'),
    };
  });

  const casse: CassaItem[] = getElements(datiGenDoc, 'DatiCassaPrevidenziale').map((c) => ({
    tipo: getText(c, 'TipoCassa'),
    tipoLabel: getText(c, 'TipoCassa'),
    aliquota: getText(c, 'AlCassa'),
    importoContributo: parseFloat(getText(c, 'ImportoContributoCassa') || '0') || 0,
    imponibileCassa: parseFloat(getText(c, 'ImponibileCassa') || '0') || 0,
    aliquotaIVA: getText(c, 'AliquotaIVA'),
    ritenuta: getText(c, 'Ritenuta'),
    natura: getText(c, 'Natura'),
  }));

  const bolloEl = getElements(datiGenDoc, 'DatiBollo')[0];
  const bollo = bolloEl
    ? {
        bolloVirtuale: getText(bolloEl, 'BolloVirtuale'),
        importoBollo: parseFloat(getText(bolloEl, 'ImportoBollo') || '0') || 0,
      }
    : null;

  const scontiGlobali = getElements(datiGenDoc, 'ScontoMaggiorazione').map((s) => ({
    tipo: getText(s, 'Tipo') === 'MG' ? 'Maggiorazione' : 'Sconto',
    percentuale: getText(s, 'Percentuale'),
    importo: getText(s, 'Importo'),
  }));

  const riferimenti: ReferenceDocItem[] = [];
  const refTags: Array<[string, string]> = [
    ['DatiOrdineAcquisto', 'Ordine acquisto'],
    ['DatiContratto', 'Contratto'],
    ['DatiConvenzione', 'Convenzione'],
    ['DatiRicezione', 'Ricezione'],
    ['DatiFattureCollegate', 'Fattura collegata'],
    ['DatiDDT', 'DDT'],
  ];
  const datiGen = getElements(body, 'DatiGenerali')[0];
  refTags.forEach(([tag, label]) => {
    getElements(datiGen, tag).forEach((el) => {
      const idDoc = getText(el, 'IdDocumento') || getText(el, 'NumeroDDT');
      const d = getText(el, 'Data') || getText(el, 'DataDDT');
      const cig = getText(el, 'CodiceCIG');
      const cup = getText(el, 'CodiceCUP');
      const comm = getText(el, 'CodiceCommessaConvenzione');
      if (idDoc || cig || cup || comm) {
        riferimenti.push({
          tipoRif: label,
          idDocumento: idDoc,
          data: d,
          numItem: getText(el, 'NumItem'),
          codiceCUP: cup,
          codiceCIG: cig,
          codiceCommessa: comm,
        });
      }
    });
  });

  const idTrasm = getElements(trasmissioneEl, 'IdTrasmittente')[0];
  const trasmissione: TransmissionInfo = {
    idTrasmittente: idTrasm
      ? `${getText(idTrasm, 'IdPaese')}${getText(idTrasm, 'IdCodice')}`
      : '',
    progressivoInvio: getText(trasmissioneEl, 'ProgressivoInvio'),
    formatoTrasmissione: getText(trasmissioneEl, 'FormatoTrasmissione'),
    codiceDestinatario: getText(trasmissioneEl, 'CodiceDestinatario'),
    pecDestinatario: getText(trasmissioneEl, 'PECDestinatario'),
  };

  const allegati: AttachmentItem[] = getElements(body, 'Allegati')
    .map((a) => ({
      nome: getText(a, 'NomeAttachment') || 'allegato',
      formato: getText(a, 'FormatoAttachment'),
      descrizione: getText(a, 'DescrizioneAttachment'),
      base64: getText(a, 'Attachment').replace(/\s+/g, ''),
    }))
    .filter((a) => a.base64.length > 0);

  const invoice: InvoiceRecord = {
    id: `${relPath}::${numero}::${data}::${totale.toFixed(2)}`,
    fileName: file.name,
    path: relPath,
    anno: data ? data.slice(0, 4) : 'N/D',
    data,
    direzione,
    tipoCode,
    tipoLabel: TIPO_DOC_MAP[tipoCode] || tipoCode,
    numero,
    divisa,
    controparte,
    piva,
    cedente: {
      nome: cedName,
      piva: cedPiva,
      codiceFiscale: cedCf,
      regimeFiscale: cedRegime,
      regimeFiscaleLabel: REGIME_FISCALE_MAP[cedRegime] || cedRegime,
      indirizzo: formatAddress(cedenteEl),
    },
    cessionario: {
      nome: cesName,
      piva: cesPiva,
      codiceFiscale: cesCf,
      regimeFiscale: '',
      regimeFiscaleLabel: '',
      indirizzo: formatAddress(cessionarioEl),
    },
    imponibile: imponibile * sign,
    iva: iva * sign,
    totale: totale * sign,
    causali,
    linee,
    riepilogoIva,
    pagamenti,
    ritenute,
    casse,
    bollo,
    scontiGlobali,
    riferimenti,
    trasmissione,
    allegati,
    duplicates: [],
    xmlClean: xmlString,
  };

  return { invoice, reason: 'OK' };
}
