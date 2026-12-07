import { Permissions, webMethod } from 'wix-web-module';
import { mediaManager } from 'wix-media-backend';
import * as XLSX from 'xlsx';
import https from 'https';
import http from 'http';
import zlib from 'zlib';

const TAG = '[egaelFileParser]';
const UPLOAD_FOLDER = '/egael-temp';
const MAX_TEXT_PREVIEW_CHARS = 12000;
const MAX_SHEET_PREVIEW_ROWS = 40;
const MAX_SHEET_PREVIEW_COLS = 20;
const FILE_READY_RETRIES = 10;
const FILE_READY_DELAY_MS = 1500;

export const createUploadUrl = webMethod(Permissions.Anyone, async (fileName, mimeType = '') => {
  try {
    const safeName = sanitizeFileName(fileName || 'archivo');
    const ext = getExtension(safeName);
    const resolvedMime = mimeType || guessMimeType(ext);
    const mediaType = guessMediaType(resolvedMime, ext);

    const response = await mediaManager.getUploadUrl(UPLOAD_FOLDER, {
      mediaOptions: {
        mimeType: resolvedMime,
        mediaType
      },
      metadataOptions: {
        isPrivate: true,
        context: {
          source: 'egael-parser-prototype',
          originalFileName: safeName
        }
      }
    });

    const uploadUrl = response?.uploadUrl || response?.upload_url || response?.url || null;
    if (!uploadUrl) throw new Error('No se recibió uploadUrl desde Media Manager.');

    console.log(`${TAG} uploadUrl generada para ${safeName}`);

    return {
      ok: true,
      uploadUrl,
      safeName,
      mimeType: resolvedMime,
      mediaType
    };
  } catch (error) {
    console.error(`${TAG} createUploadUrl error:`, error);
    throw new Error(error?.message || 'Error creando uploadUrl');
  }
});

export const parseUploadedFile = webMethod(Permissions.Anyone, async (fileUrl, originalFileName = '') => {
  try {
    if (!fileUrl) throw new Error('fileUrl requerido');

    const initialFileInfo = await safeGetFileInfo(fileUrl);
    const resolvedName = originalFileName || initialFileInfo?.originalFileName || getFileNameFromWixUrl(fileUrl) || 'archivo';
    const ext = getExtension(resolvedName);
    const mimeType = String(initialFileInfo?.mimeType || guessMimeType(ext) || '').toLowerCase();

    const resultBase = {
      ok: true,
      file: {
        fileUrl,
        originalFileName: resolvedName,
        mimeType,
        sizeInBytes: initialFileInfo?.sizeInBytes || null,
        mediaType: initialFileInfo?.mediaType || null,
        isPrivate: initialFileInfo?.isPrivate ?? null
      },
      warnings: []
    };

    const ready = await waitForFileReadyAndDownload(fileUrl);

    if (isSpreadsheet(ext, mimeType)) {
      const parsed = parseSpreadsheetBuffer(ready.buffer);
      return {
        ...resultBase,
        kind: 'spreadsheet',
        extractor: 'xlsx',
        sheetCount: parsed.sheetCount,
        sheets: parsed.sheets,
        textPreview: cutText(parsed.textPreview, MAX_TEXT_PREVIEW_CHARS)
      };
    }

    if (isPdf(ext, mimeType)) {
      const parsed = extractPdfTextHeuristic(ready.buffer);
      return {
        ...resultBase,
        kind: 'pdf',
        extractor: parsed.extractor,
        warnings: [...resultBase.warnings, ...parsed.warnings],
        textPreview: cutText(parsed.text, MAX_TEXT_PREVIEW_CHARS)
      };
    }

    if (isTextLike(ext, mimeType)) {
      const text = normalizePlainText(ready.buffer.toString('utf8'));
      return {
        ...resultBase,
        kind: 'text',
        extractor: 'utf8-buffer',
        textPreview: cutText(text, MAX_TEXT_PREVIEW_CHARS)
      };
    }

    return {
      ...resultBase,
      ok: false,
      kind: 'unsupported',
      warnings: [`Tipo no soportado en este prototipo: ${mimeType || ext || 'desconocido'}`],
      textPreview: ''
    };
  } catch (error) {
    console.error(`${TAG} parseUploadedFile error:`, error);
    throw new Error(error?.message || 'Error parseando archivo');
  }
});

async function waitForFileReadyAndDownload(fileUrl) {
  let lastError = null;

  for (let attempt = 1; attempt <= FILE_READY_RETRIES; attempt += 1) {
    try {
      const fileInfo = await safeGetFileInfo(fileUrl);
      const downloadUrl = await mediaManager.getDownloadUrl(fileUrl);
      if (!downloadUrl) throw new Error('Wix aún no devolvió downloadUrl.');

      const buffer = await downloadToBuffer(downloadUrl);
      if (!buffer || !buffer.length) throw new Error('El archivo descargado llegó vacío.');

      console.log(`${TAG} archivo listo en intento ${attempt}: ${fileInfo?.originalFileName || fileUrl}`);
      return { fileInfo, downloadUrl, buffer };
    } catch (error) {
      lastError = error;
      console.log(`${TAG} intento ${attempt}/${FILE_READY_RETRIES} todavía no listo: ${error?.message || error}`);
      if (attempt < FILE_READY_RETRIES) await sleep(FILE_READY_DELAY_MS);
    }
  }

  throw new Error(`El archivo se subió pero Wix no lo dejó listo a tiempo. Último error: ${lastError?.message || lastError}`);
}

async function safeGetFileInfo(fileUrl) {
  try {
    return await mediaManager.getFileInfo(fileUrl);
  } catch (_) {
    return null;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function downloadToBuffer(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) {
      reject(new Error('Demasiadas redirecciones al descargar el archivo.'));
      return;
    }

    const client = url.startsWith('https:') ? https : http;
    const req = client.get(url, (res) => {
      const status = res.statusCode || 0;

      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        const nextUrl = new URL(res.headers.location, url).toString();
        res.resume();
        resolve(downloadToBuffer(nextUrl, redirects + 1));
        return;
      }

      if (status < 200 || status >= 300) {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          reject(new Error(`Descarga fallida. HTTP ${status}. ${Buffer.concat(chunks).toString('utf8').slice(0, 300)}`));
        });
        return;
      }

      const chunks = [];
      res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });

    req.on('error', reject);
    req.end();
  });
}

function getExtension(fileName = '') {
  const clean = String(fileName).split('?')[0].split('#')[0];
  const idx = clean.lastIndexOf('.');
  return idx >= 0 ? clean.slice(idx + 1).toLowerCase() : '';
}

function sanitizeFileName(name = '') {
  return String(name).trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').slice(0, 180) || 'archivo';
}

function getFileNameFromWixUrl(fileUrl = '') {
  const parts = String(fileUrl).split('/');
  return decodeURIComponent(parts[parts.length - 1] || '');
}

function guessMimeType(ext = '') {
  switch (ext) {
    case 'pdf': return 'application/pdf';
    case 'xlsx': return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'xls': return 'application/vnd.ms-excel';
    case 'xlsm': return 'application/vnd.ms-excel.sheet.macroEnabled.12';
    case 'xlsb': return 'application/vnd.ms-excel.sheet.binary.macroEnabled.12';
    case 'csv': return 'text/csv';
    case 'txt': return 'text/plain';
    case 'json': return 'application/json';
    default: return 'application/octet-stream';
  }
}

function guessMediaType(mimeType = '', ext = '') {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return 'image';
  return 'document';
}

function isSpreadsheet(ext = '', mimeType = '') {
  return ['xlsx', 'xls', 'xlsm', 'xlsb', 'csv'].includes(ext) || /excel|spreadsheet|sheet|csv/.test(mimeType);
}

function isPdf(ext = '', mimeType = '') {
  return ext === 'pdf' || mimeType === 'application/pdf';
}

function isTextLike(ext = '', mimeType = '') {
  return ['txt', 'json', 'md', 'xml', 'html', 'htm'].includes(ext) || mimeType.startsWith('text/');
}

function parseSpreadsheetBuffer(buffer) {
  const workbook = XLSX.read(buffer, {
    cellDates: true,
    raw: false
  });

  const sheets = workbook.SheetNames.map((sheetName) => {
    const ws = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json(ws, {
      header: 1,
      defval: '',
      raw: false,
      blankrows: false
    });

    const previewRows = rows.slice(0, MAX_SHEET_PREVIEW_ROWS).map((row) => (
      Array.isArray(row)
        ? row.slice(0, MAX_SHEET_PREVIEW_COLS).map(cellToString)
        : [cellToString(row)]
    ));

    return {
      name: sheetName,
      rowCount: rows.length,
      previewRows
    };
  });

  const textPreview = sheets.map((sheet) => {
    const lines = sheet.previewRows.map((row) => row.join(' | '));
    return `### ${sheet.name} (${sheet.rowCount} filas)\n${lines.join('\n')}`;
  }).join('\n\n');

  return {
    sheetCount: sheets.length,
    sheets,
    textPreview
  };
}

function cellToString(value) {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch (_) {
      return String(value);
    }
  }
  return String(value);
}

function extractPdfTextHeuristic(buffer) {
  const warnings = [];
  const extractor = 'pdf-heuristic-v4';
  const raw = buffer.toString('latin1');
  const fragments = [];

  const direct = extractTextOperators(raw);
  if (direct) fragments.push(direct);

  const streamRegex = /stream\r?\n([\s\S]*?)endstream/g;
  let match;
  let streamCount = 0;

  while ((match = streamRegex.exec(raw)) !== null) {
    streamCount += 1;
    const rawChunk = match[1];
    if (!rawChunk) continue;

    const rawChunkText = extractTextOperators(rawChunk);
    if (rawChunkText) fragments.push(rawChunkText);

    const chunkBuffer = Buffer.from(rawChunk, 'latin1');

    try {
      const inflated = zlib.inflateSync(chunkBuffer);
      const text = extractTextOperators(inflated.toString('latin1'));
      if (text) fragments.push(text);
    } catch (_) {}

    try {
      const inflatedRaw = zlib.inflateRawSync(chunkBuffer);
      const text = extractTextOperators(inflatedRaw.toString('latin1'));
      if (text) fragments.push(text);
    } catch (_) {}
  }

  const text = rebuildPdfPreviewText(fragments.join('\n'));

  if (!text) {
    warnings.push('No se ha podido extraer texto legible del PDF. Puede ser escaneado, vectorizado o usar una estructura que este prototipo no resuelve.');
  }

  if (streamCount === 0) {
    warnings.push('No se detectaron streams PDF estándar. El archivo puede estar protegido o tener una estructura no habitual.');
  }

  return { extractor, warnings, text };
}

function extractTextOperators(content = '') {
  const out = [];
  const btEtRegex = /BT([\s\S]*?)ET/g;
  let foundTextObject = false;
  let match;

  while ((match = btEtRegex.exec(content)) !== null) {
    foundTextObject = true;
    const block = match[1];
    const blockText = extractTextFromBlock(block);
    if (blockText) out.push(blockText);
  }

  if (!foundTextObject) {
    const looseText = extractTextFromBlock(content);
    if (looseText) out.push(looseText);
  }

  return out.join('\n');
}

function extractTextFromBlock(block = '') {
  const out = [];
  const arrayRegex = /\[(.*?)\]\s*TJ/gs;
  let match;

  while ((match = arrayRegex.exec(block)) !== null) {
    const arr = match[1];
    const parts = [];
    const tokenRegex = /(\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]+>|-?\d+(?:\.\d+)?)/g;
    let tokenMatch;

    while ((tokenMatch = tokenRegex.exec(arr)) !== null) {
      const token = tokenMatch[1];

      if (/^-?\d+(?:\.\d+)?$/.test(token)) {
        const n = Number(token);
        if (Number.isFinite(n) && n < -120) parts.push(' ');
        continue;
      }

      const decoded = decodePdfToken(token);
      if (decoded) parts.push(decoded);
    }

    if (parts.length) out.push(parts.join(''));
  }

  const simpleRegex = /(\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]+>)\s*(?:Tj|'|")/g;
  while ((match = simpleRegex.exec(block)) !== null) {
    const decoded = decodePdfToken(match[1]);
    if (decoded) out.push(decoded);
  }

  return out.join('\n');
}

function decodePdfToken(token = '') {
  if (!token) return '';
  if (token.startsWith('(') && token.endsWith(')')) return decodePdfLiteralString(token.slice(1, -1));
  if (token.startsWith('<') && token.endsWith('>')) return decodePdfHexString(token.slice(1, -1));
  return '';
}

function decodePdfLiteralString(input = '') {
  let out = '';

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (ch !== '\\') {
      out += ch;
      continue;
    }

    const next = input[i + 1];
    if (next === undefined) break;

    if (next === '\n' || next === '\r') {
      if (next === '\r' && input[i + 2] === '\n') i += 1;
      i += 1;
      continue;
    }

    switch (next) {
      case 'n': out += '\n'; i += 1; break;
      case 'r': out += '\r'; i += 1; break;
      case 't': out += '\t'; i += 1; break;
      case 'b': out += '\b'; i += 1; break;
      case 'f': out += '\f'; i += 1; break;
      case '(':
      case ')':
      case '\\':
        out += next;
        i += 1;
        break;
      default:
        if (/[0-7]/.test(next)) {
          let octal = next;
          if (/[0-7]/.test(input[i + 2] || '')) octal += input[i + 2];
          if (/[0-7]/.test(input[i + 3] || '')) octal += input[i + 3];
          out += String.fromCharCode(parseInt(octal, 8));
          i += octal.length;
        } else {
          out += next;
          i += 1;
        }
    }
  }

  return out;
}

function decodePdfHexString(input = '') {
  const hex = input.replace(/[^0-9A-Fa-f]/g, '');
  if (!hex) return '';

  const normalized = hex.length % 2 === 0 ? hex : `${hex}0`;
  const bytes = [];
  for (let i = 0; i < normalized.length; i += 2) {
    bytes.push(parseInt(normalized.slice(i, i + 2), 16));
  }

  return decodeBufferSmart(Buffer.from(bytes));
}

function decodeBufferSmart(buf) {
  if (!buf || !buf.length) return '';

  if (buf.length >= 2 && buf[0] === 0xFE && buf[1] === 0xFF) {
    return decodeUtf16Be(buf.subarray(2));
  }

  if (buf.length >= 2 && buf[0] === 0xFF && buf[1] === 0xFE) {
    return buf.subarray(2).toString('utf16le');
  }

  const utf8 = buf.toString('utf8').replace(/\uFFFD/g, '');
  if (utf8 && /[A-Za-zÁÉÍÓÚáéíóúÑñ0-9]/.test(utf8)) return utf8;
  return buf.toString('latin1');
}

function decodeUtf16Be(buf) {
  const swapped = Buffer.allocUnsafe(buf.length);
  for (let i = 0; i < buf.length; i += 2) {
    swapped[i] = buf[i + 1] ?? 0;
    swapped[i + 1] = buf[i] ?? 0;
  }
  return swapped.toString('utf16le');
}

function rebuildPdfPreviewText(text = '') {
  let t = String(text || '');
  t = stripControlChars(t);
  t = normalizeUnicodeSafe(t);
  t = replaceCommonLigatures(t);
  t = normalizePlainText(t);

  let lines = t.split('\n').map((line) => line.trim()).filter(Boolean);
  lines = lines.filter((line) => !isSuspiciousGarbageLine(line));
  lines = trimGarbageTail(lines);
  lines = stitchBrokenBulletLines(lines);
  lines = mergeBrokenParagraphLines(lines);

  t = lines.join('\n');
  t = insertSmartBoundaries(t);
  t = fixSpanishGluedParticles(t);
  t = cleanupSpacing(t);
  t = normalizeParagraphSpacing(t);
  t = pruneSuspiciousTailText(t);

  return t.trim();
}

function stripControlChars(text = '') {
  return String(text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '');
}

function normalizeUnicodeSafe(text = '') {
  try {
    return String(text).normalize('NFKC');
  } catch (_) {
    return String(text);
  }
}

function replaceCommonLigatures(text = '') {
  return String(text)
    .replace(/ﬁ/g, 'fi')
    .replace(/ﬂ/g, 'fl')
    .replace(/ﬀ/g, 'ff')
    .replace(/ﬃ/g, 'ffi')
    .replace(/ﬄ/g, 'ffl')
    .replace(/[•◦▪]/g, '•')
    .replace(/[–—]/g, '-');
}

function normalizePlainText(text = '') {
  return String(text)
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isSuspiciousGarbageLine(line = '') {
  const s = String(line || '').trim();
  if (!s) return true;

  const hasLetters = /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(s);
  const weirdSymbols = (s.match(/[^\w\sÁÉÍÓÚáéíóúÑñ.,;:()\-/%&]/g) || []).length;
  const weirdRatio = weirdSymbols / Math.max(s.length, 1);

  if (!hasLetters && weirdRatio > 0.2) return true;
  if (s.length >= 10 && !/\s/.test(s) && weirdRatio > 0.12) return true;
  return false;
}

function trimGarbageTail(lines = []) {
  const out = [...lines];
  while (out.length && isSuspiciousGarbageLine(out[out.length - 1])) out.pop();
  return out;
}

function stitchBrokenBulletLines(lines = []) {
  const out = [];
  let pendingBullet = false;

  for (const line of lines) {
    if (/^(x|•)$/i.test(line)) {
      pendingBullet = true;
      continue;
    }

    if (pendingBullet) {
      out.push(`• ${line}`);
      pendingBullet = false;
    } else {
      out.push(line);
    }
  }

  return out;
}

function mergeBrokenParagraphLines(lines = []) {
  const out = [];
  let buffer = '';

  for (const rawLine of lines) {
    const line = String(rawLine || '').trim();
    if (!line) continue;

    const structural = isHeadingLike(line) || isBulletLike(line) || isLikelySectionHeader(line);
    if (structural) {
      if (buffer) {
        out.push(buffer.trim());
        buffer = '';
      }
      out.push(line);
      continue;
    }

    if (!buffer) {
      buffer = line;
      continue;
    }

    if (shouldJoinWithSpace(buffer, line)) {
      buffer = `${buffer} ${line}`.trim();
    } else {
      out.push(buffer.trim());
      buffer = line;
    }
  }

  if (buffer) out.push(buffer.trim());
  return out;
}

function isBulletLike(line = '') {
  return /^\s*•\s+/.test(line);
}

function isLikelySectionHeader(line = '') {
  return /^[IVXLCDM]+\.?\s+/i.test(line) || /^[IVXLCDM]+\.$/i.test(line);
}

function isHeadingLike(line = '') {
  const s = String(line || '').trim();
  if (!s || s.length > 60) return false;
  const lettersOnly = s.replace(/[^A-Za-zÁÉÍÓÚáéíóúÑñ]/g, '');
  const upperOnly = lettersOnly.replace(/[a-záéíóúñ]/g, '');
  return lettersOnly.length >= 4 && upperOnly.length / Math.max(lettersOnly.length, 1) > 0.8;
}

function shouldJoinWithSpace(prev = '', next = '') {
  if (/[.:;!?]$/.test(prev)) return false;
  if (isBulletLike(next) || isHeadingLike(next) || isLikelySectionHeader(next)) return false;
  return true;
}

function insertSmartBoundaries(text = '') {
  return String(text)
    .replace(/([a-záéíóúñ])([A-ZÁÉÍÓÚÑ])/g, '$1 $2')
    .replace(/([0-9])([A-Za-zÁÉÍÓÚáéíóúÑñ])/g, '$1 $2')
    .replace(/([A-Za-zÁÉÍÓÚáéíóúÑñ])([0-9])/g, '$1 $2')
    .replace(/([A-ZÁÉÍÓÚÑ]{2,})([A-ZÁÉÍÓÚÑ][a-záéíóúñ])/g, '$1 $2');
}

function fixSpanishGluedParticles(text = '') {
  return String(text)
    .replace(/([A-Za-zÁÉÍÓÚáéíóúÑñ])de([A-ZÁÉÍÓÚÑ])/g, '$1 de $2')
    .replace(/([A-Za-zÁÉÍÓÚáéíóúÑñ])del([A-ZÁÉÍÓÚÑ])/g, '$1 del $2')
    .replace(/([A-Za-zÁÉÍÓÚáéíóúÑñ])la([A-ZÁÉÍÓÚÑ])/g, '$1 la $2')
    .replace(/([A-Za-zÁÉÍÓÚáéíóúÑñ])los([A-ZÁÉÍÓÚÑ])/g, '$1 los $2')
    .replace(/([A-Za-zÁÉÍÓÚáéíóúÑñ])las([A-ZÁÉÍÓÚÑ])/g, '$1 las $2')
    .replace(/([A-Za-zÁÉÍÓÚáéíóúÑñ])y([A-ZÁÉÍÓÚÑ])/g, '$1 y $2')
    .replace(/([A-Za-zÁÉÍÓÚáéíóúÑñ])en([A-ZÁÉÍÓÚÑ])/g, '$1 en $2')
    .replace(/([A-Za-zÁÉÍÓÚáéíóúÑñ])con([A-ZÁÉÍÓÚÑ])/g, '$1 con $2')
    .replace(/\bdela\b/g, 'de la')
    .replace(/\bdelos\b/g, 'de los')
    .replace(/\bdelas\b/g, 'de las')
    .replace(/\benel\b/g, 'en el')
    .replace(/\benla\b/g, 'en la')
    .replace(/\byla\b/g, 'y la')
    .replace(/\byel\b/g, 'y el')
    .replace(/\bdeun\b/g, 'de un')
    .replace(/\bdeuna\b/g, 'de una');
}

function cleanupSpacing(text = '') {
  return String(text)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/([([\]])\s+/g, '$1')
    .replace(/\s+([)\]])/g, '$1')
    .replace(/\s*-\s*/g, ' - ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

function pruneSuspiciousTailText(text = '') {
  const lines = String(text || '').split('\n').map((line) => line.trim()).filter(Boolean);
  return trimGarbageTail(lines).join('\n');
}

function normalizeParagraphSpacing(text = '') {
  const rawLines = String(text || '').split('\n');
  const out = [];

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (out.length) {
      const prev = out[out.length - 1];
      const prevStructural = isBulletLike(prev) || isHeadingLike(prev) || isLikelySectionHeader(prev);
      const lineStructural = isBulletLike(line) || isHeadingLike(line) || isLikelySectionHeader(line);
      if (prevStructural || lineStructural) {
        if (out[out.length - 1] !== '') out.push('');
      }
    }

    out.push(line);
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function cutText(text = '', max = 12000) {
  const safe = String(text || '');
  if (safe.length <= max) return safe;
  return `${safe.slice(0, max)}\n\n[...texto recortado...]`;
}
