// =====================================================
// BACKEND marisaBilling.web.js v2.7.3
// Estudio de Interiorismo Marisa Gutiérrez
// =====================================================
// v2.7.3: Imágenes + comentarios en Word. Imágenes como Paragraph
//         fuera de la tabla de partidas (sin alterar estructura tabla).
//         Aspect ratio real desde headers PNG/JPEG.
// v2.6.1: Drive upload via REST API (fix cuota service account)
// v2.6: + Subida automática de Word (.docx) a Google Drive
// v2.5: + generarWordProforma (.docx real via backend, paquete docx)
// v2.4: + generarWordPresupuesto (.docx real via backend)
// v2.3: Descuentos en % (partida y general).
// =====================================================

import { Permissions, webMethod } from 'wix-web-module';
import { invoices } from 'wix-billing-backend';
import { priceQuotes } from 'wix-billing-backend';
import { contacts } from 'wix-crm-backend';
import { triggeredEmails } from 'wix-crm-backend';
import { elevate } from 'wix-auth';
import { mediaManager } from 'wix-media-backend';
import wixData from 'wix-data';
import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';
import docx from 'docx';
const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
        WidthType, AlignmentType, BorderStyle, Footer, ImageRun,
        ShadingType, VerticalAlign } = docx;

// ── v2.6.1: Google Drive upload via REST API ──
import { getSecret } from 'wix-secrets-backend';
import jwt from 'jsonwebtoken';
const DRIVE_DOCS_FOLDER_ID = '1jtZdEoyU0HiT7uLWmhRJUvAW65-Vdfk6';

const TAG = '[MarisaBilling v2.7.3]';
const COL_BUDGETS = 'Budgets';
const COL_INVOICES = 'Invoices';
const COL_INTERIORISMO_PRICING = 'InteriorismoPricing';
const IVA_RATE = 21;
const LOGO_URL = 'https://static.wixstatic.com/media/420ca1_56f5ba9ee7af40faaddce98ee59c3bf3~mv2.png';
const EMPRESA_DATOS = {
  nombre: 'CEFFYL REAL ESTATE S.L.',
  cif: 'CIF: B72957673',
  direccion: 'C/ La Reguera, 23',
  cp: '05430 La Adrada (Ávila)',
  telefono: '+34 607 370 692',
  email: 'administracion.ceffyl.real.estate@gmail.com'
};

// ═══════════════════════════════════════════════════════════════
// HELPERS DE DESCUENTO — v2.7.3: tipo imagen + comentario
// ═══════════════════════════════════════════════════════════════

function normalizarPartida(p) {
  if (p.tipo === 'imagen') {
    return { tipo: 'imagen', url: p.url || '', caption: p.caption || '', _skip: true };
  }

  const precio = Number(p.precio || 0);
  const cantidad = Number(p.cantidad || 1);

  let descuentoPct = 0;
  let descuentoEur = 0;

  if (p.descuentoPct !== undefined && p.descuentoPct !== null && p.descuentoPct !== '') {
    descuentoPct = Math.max(0, Math.min(100, Number(p.descuentoPct) || 0));
    descuentoEur = Math.round((precio * descuentoPct / 100) * 100) / 100;
  } else if (p.descuentoPartida !== undefined && p.descuentoPartida !== null && p.descuentoPartida !== '') {
    descuentoEur = Math.max(0, Number(p.descuentoPartida) || 0);
    descuentoPct = precio > 0 ? Math.round((descuentoEur / precio) * 10000) / 100 : 0;
  }

  const precioNeto = Math.max(0, precio - descuentoEur);
  const subtotal = Math.round(precioNeto * cantidad * 100) / 100;

  return {
    tipo: p.tipo || 'partida',
    concepto: (p.concepto || '').trim(),
    descripcion: (p.descripcion || '').trim(),
    cantidad,
    precio: Math.round(precio * 100) / 100,
    descuentoPct,
    descuentoPartida: descuentoEur,
    precioNeto: Math.round(precioNeto * 100) / 100,
    subtotal,
    comentario: (p.comentario || '').trim()
  };
}

function calcularTotales(partidasNorm, descuentoGeneralEur, descuentoGeneralPct) {
  const soloPartidas = partidasNorm.filter(p => !p._skip && p.tipo !== 'imagen');
  let sumaBruta = 0;
  let sumaDescPartidas = 0;
  soloPartidas.forEach(p => {
    sumaBruta += p.precio * p.cantidad;
    sumaDescPartidas += p.descuentoPartida * p.cantidad;
  });
  sumaBruta = Math.round(sumaBruta * 100) / 100;
  sumaDescPartidas = Math.round(sumaDescPartidas * 100) / 100;

  const subtotal = Math.max(0, Math.round((sumaBruta - sumaDescPartidas) * 100) / 100);

  let descGeneralEur = 0;
  let descGeneralPct = 0;

  if (descuentoGeneralPct !== undefined && descuentoGeneralPct !== null && descuentoGeneralPct !== '') {
    descGeneralPct = Math.max(0, Math.min(100, Number(descuentoGeneralPct) || 0));
    descGeneralEur = Math.round((subtotal * descGeneralPct / 100) * 100) / 100;
  } else if (descuentoGeneralEur !== undefined && descuentoGeneralEur !== null && descuentoGeneralEur !== '') {
    descGeneralEur = Math.max(0, Math.min(subtotal, Number(descuentoGeneralEur) || 0));
    descGeneralPct = subtotal > 0 ? Math.round((descGeneralEur / subtotal) * 10000) / 100 : 0;
  }

  const baseImponible = Math.max(0, Math.round((subtotal - descGeneralEur) * 100) / 100);
  const iva = Math.round(baseImponible * 0.21 * 100) / 100;
  const total = Math.round((baseImponible + iva) * 100) / 100;

  return { sumaBruta, sumaDescPartidas, subtotal, descGeneralEur, descGeneralPct, baseImponible, iva, total };
}

// ═══════════════════════════════════════════════════════════════
// HELPER — Leer dimensiones reales de imagen (PNG/JPEG)
// ═══════════════════════════════════════════════════════════════

function getImageDimensions(buf) {
  try {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
      var w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
      if (w > 0 && h > 0) return { width: w, height: h };
    }
    if (buf[0] === 0xFF && buf[1] === 0xD8) {
      var offset = 2;
      while (offset < buf.length - 8) {
        if (buf[offset] !== 0xFF) break;
        var marker = buf[offset + 1];
        if (marker === 0xC0 || marker === 0xC2) {
          var h2 = buf.readUInt16BE(offset + 5), w2 = buf.readUInt16BE(offset + 7);
          if (w2 > 0 && h2 > 0) return { width: w2, height: h2 };
        }
        offset += 2 + buf.readUInt16BE(offset + 2);
      }
    }
  } catch (e) {}
  return null;
}

// ═══════════════════════════════════════════════════════════════
// HELPER WORD — Construir sección de partidas con imágenes y comentarios
// Devuelve array de elementos (Table | Paragraph) para insertar en children[]
// Las imágenes van como Paragraph independiente FUERA de la tabla.
// Los comentarios van como Paragraph con fondo amarillo FUERA de la tabla.
// Así la tabla de partidas mantiene siempre 6 columnas exactas sin alterar.
// ═══════════════════════════════════════════════════════════════

async function buildWordPartidasSection(partidasNorm, colW, thinBorders, cellPad, wTr, wP, DARK, GRAY, ACCENT) {
  var elements = [];
  var currentRows = [];
  var rowIdx = 0;
  var CW = colW[0] + colW[1] + colW[2] + colW[3] + colW[4] + colW[5];
  var isFirstSegment = true;

  var hdrBorder = { style: BorderStyle.SINGLE, size: 1, color: ACCENT };
  var hdrBorders = { top: hdrBorder, bottom: hdrBorder, left: hdrBorder, right: hdrBorder };
  var hdrShading = { type: ShadingType.CLEAR, fill: ACCENT, color: 'auto' };

  function makeHeaderRow() {
    function hdrCell(text, i, align) {
      return new TableCell({
        borders: hdrBorders, shading: hdrShading,
        width: { size: colW[i], type: WidthType.DXA },
        margins: { top: 80, bottom: 80, left: 100, right: 100 },
        verticalAlign: VerticalAlign.CENTER,
        children: [wP([wTr(text, { size: 20, bold: true, color: 'FFFFFF' })], { alignment: align || AlignmentType.LEFT })]
      });
    }
    return new TableRow({ tableHeader: true, children: [
      hdrCell('Concepto', 0), hdrCell('Descripción', 1),
      hdrCell('Ud.', 2, AlignmentType.CENTER), hdrCell('Precio', 3, AlignmentType.RIGHT),
      hdrCell('Dto.', 4, AlignmentType.CENTER), hdrCell('Subtotal', 5, AlignmentType.RIGHT)
    ]});
  }

  function flushTable() {
    if (currentRows.length === 0) return;
    var rows = isFirstSegment ? [makeHeaderRow(), ...currentRows] : currentRows;
    elements.push(new Table({
      width: { size: CW, type: WidthType.DXA },
      columnWidths: colW,
      rows: rows
    }));
    currentRows = [];
    isFirstSegment = false;
  }

  for (var pi = 0; pi < partidasNorm.length; pi++) {
    var pp = partidasNorm[pi];

if (pp.tipo === 'imagen') {
      flushTable();
      try {
        var imgResp = await fetch(pp.url);
        if (imgResp.ok) {
          var imgBuf = Buffer.from(await imgResp.arrayBuffer());
          // FIX v2.7.4: detectar tipo desde magic bytes — sin esto, docx guarda la imagen
          // como ".undefined" y Word reporta "Propiedades de tabla N..." al abrir.
          var imgType = 'png';
          if (imgBuf[0] === 0xFF && imgBuf[1] === 0xD8) imgType = 'jpg';
          else if (imgBuf[0] === 0x47 && imgBuf[1] === 0x49 && imgBuf[2] === 0x46) imgType = 'gif';
          else if (imgBuf[0] === 0x42 && imgBuf[1] === 0x4D) imgType = 'bmp';
          var targetWidth = Math.round(498 * 0.65);
          var dims = getImageDimensions(imgBuf);
          var targetHeight = dims && dims.width > 0 && dims.height > 0
            ? Math.round(targetWidth * (dims.height / dims.width))
            : Math.round(targetWidth * 0.75);
          elements.push(wP([new ImageRun({
            data: imgBuf,
            type: imgType,
            transformation: { width: targetWidth, height: targetHeight }
          })], { alignment: AlignmentType.CENTER, spacing: { before: 160, after: 160 } }));
        }
      } catch (imgErr) { console.warn(TAG + ' ⚠️ No se pudo cargar imagen: ' + pp.url); }
      continue;
    }


    if (pp._skip) continue;

    var bg = rowIdx % 2 === 0 ? 'F7F8F9' : 'FFFFFF';
    var rowShading = { type: ShadingType.CLEAR, fill: bg, color: 'auto' };
    function dCell(text, idx, align, bold) {
      return new TableCell({
        borders: thinBorders, shading: rowShading,
        width: { size: colW[idx], type: WidthType.DXA }, margins: cellPad,
        verticalAlign: VerticalAlign.CENTER,
        children: [wP([wTr(text, { size: 20, bold: !!bold, color: DARK })], { alignment: align || AlignmentType.LEFT })]
      });
    }
    var dtoText = pp.descuentoPct > 0 ? pp.descuentoPct.toFixed(2).replace('.', ',') + '%' : '\u2014';
    currentRows.push(new TableRow({ children: [
      dCell(pp.concepto || '', 0, AlignmentType.LEFT, true),
      dCell(pp.descripcion || '', 1),
      dCell(String(pp.cantidad), 2, AlignmentType.CENTER),
      dCell(eurFmt(pp.precio), 3, AlignmentType.RIGHT),
      dCell(dtoText, 4, AlignmentType.CENTER),
      dCell(eurFmt(pp.subtotal), 5, AlignmentType.RIGHT)
    ]}));
    rowIdx++;

if (pp.comentario) {
      flushTable();
      var comentBg = { type: ShadingType.CLEAR, fill: 'E8F0FA', color: 'auto' };
      var comentNoBorder = { style: BorderStyle.NIL, size: 0, color: 'FFFFFF' };
      var comentBorders = { top: comentNoBorder, bottom: comentNoBorder, left: comentNoBorder, right: comentNoBorder };
      var comentColIconW = 400;
      var comentColTextW = CW - comentColIconW;
      elements.push(new Table({
        width: { size: CW, type: WidthType.DXA },
        columnWidths: [comentColIconW, comentColTextW],
        rows: [new TableRow({ children: [
          new TableCell({
            borders: comentBorders, shading: comentBg,
            width: { size: comentColIconW, type: WidthType.DXA },
            margins: { top: 80, bottom: 80, left: 120, right: 60 },
            verticalAlign: VerticalAlign.TOP,
            children: [wP([wTr('💬', { size: 18 })])]
          }),
          new TableCell({
            borders: comentBorders, shading: comentBg,
            width: { size: comentColTextW, type: WidthType.DXA },
            margins: { top: 80, bottom: 80, left: 0, right: 120 },
            verticalAlign: VerticalAlign.TOP,
            children: [wP([wTr(pp.comentario, { size: 18, italics: true, color: GRAY })], { alignment: AlignmentType.JUSTIFIED })]
          })
        ]})]
      }));
    }
  }

  flushTable();
  return elements;
}
// ═══════════════════════════════════════════════════════════════
// v2.6.1: HELPER — Subir archivo a Google Drive via REST API
// ═══════════════════════════════════════════════════════════════

async function getDriveAccessToken() {
  const credsJson = await getSecret('velo-google-drive-credentials');
  const creds = JSON.parse(credsJson);
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: creds.client_email,
    scope: 'https://www.googleapis.com/auth/drive.file',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  };
  const token = jwt.sign(payload, creds.private_key, { algorithm: 'RS256' });
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + token
  });
  const data = await resp.json();
  return data.access_token;
}

async function subirADrive(downloadUrl, fileName, descripcion) {
  try {
    const fileResp = await fetch(downloadUrl);
    if (!fileResp.ok) throw new Error('No se pudo descargar el archivo de Wix Media');
    const fileBuffer = Buffer.from(await fileResp.arrayBuffer());
    const accessToken = await getDriveAccessToken();
    const boundary = '===DriveUpload' + Date.now() + '===';
    const metadata = JSON.stringify({
      name: fileName,
      description: descripcion || '',
      parents: [DRIVE_DOCS_FOLDER_ID]
    });
    const CRLF = '\r\n';
    const bodyParts = [
      '--' + boundary + CRLF,
      'Content-Type: application/json; charset=UTF-8' + CRLF + CRLF,
      metadata + CRLF,
      '--' + boundary + CRLF,
      'Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document' + CRLF + CRLF
    ];
    const bodyPrefix = Buffer.from(bodyParts.join(''));
    const bodySuffix = Buffer.from(CRLF + '--' + boundary + '--');
    const fullBody = Buffer.concat([bodyPrefix, fileBuffer, bodySuffix]);
    const uploadResp = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true', {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + accessToken,
        'Content-Type': 'multipart/related; boundary=' + boundary,
        'Content-Length': String(fullBody.length)
      },
      body: fullBody
    });
    const result = await uploadResp.json();
    if (!uploadResp.ok) throw new Error(result.error?.message || JSON.stringify(result));
    console.log(`${TAG} ☁️ Drive OK: ${result.name} (${result.id})`);
    return result;
  } catch (driveErr) {
    console.warn(`${TAG} ⚠️ Drive falló (no bloquea): ${driveErr.message}`);
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════
// TEST PING
// ═══════════════════════════════════════════════════════════════

export const testPing = webMethod(Permissions.Anyone, async () => {
  return { ok: true, message: 'MarisaBilling v2.7.3 — Imágenes fuera de tabla + comentarios', timestamp: new Date().toISOString() };
});

// ═══════════════════════════════════════════════════════════════
// OBTENER TARIFAS INTERIORISMO
// ═══════════════════════════════════════════════════════════════

export const obtenerTarifasInteriorismo = webMethod(Permissions.Anyone, async () => {
  const TAG_F = '[obtenerTarifasInteriorismo]';
  try {
    const res = await wixData.query(COL_INTERIORISMO_PRICING)
      .eq('activo', true)
      .ascending('orden')
      .find({ suppressAuth: true });

    const tramos = res.items.map(item => ({
      title: item.keyTipotitle || item.title || '',
      tipoCalculo: item.tipoCalculo,
      m2Desde: item.m2Desde || 0,
      m2Hasta: item.m2Hasta || null,
      precioFijo: item.precioFijo || 0,
      precioPorM2: item.precioPorM2 || 0,
      minimoFacturable: item.minimoFacturable || 0,
      orden: item.orden || 0
    }));

    return { ok: true, tramos };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ═══════════════════════════════════════════════════════════════
// HELPERS GENERALES
// ═══════════════════════════════════════════════════════════════

function limpiarTelefono(tel) {
  const limpio = (tel || '').replace(/[\s\-\(\)]/g, '');
  if (!limpio) return '';
  return limpio.startsWith('+') ? limpio : '+34' + limpio;
}

async function generarIdPresupuesto() {
  try {
    const result = await wixData.query(COL_BUDGETS)
      .isNotEmpty('idpresupuesto')
      .descending('_createdDate')
      .limit(50)
      .find({ suppressAuth: true });
    let maxNum = 0;
    for (const item of result.items) {
      const id = item.idpresupuesto || '';
      const num = parseInt(id.replace('P-', ''), 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
    }
    return 'P-' + String(maxNum + 1).padStart(3, '0');
  } catch (e) {
    return 'P-' + Date.now().toString().slice(-4);
  }
}

function eurFmt(n) {
  return Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

function pctFmt(n) {
  return Number(n || 0).toFixed(2).replace('.', ',') + ' %';
}

async function fetchLogoBuffer() {
  try {
    const response = await fetch(LOGO_URL);
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  } catch (e) {
    console.warn(`${TAG} ⚠️ No se pudo cargar logo: ${e.message}`);
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════
// BUSCAR CONTACTOS
// ═══════════════════════════════════════════════════════════════

export const buscarContactos = webMethod(Permissions.Anyone, async ({ termino }) => {
  try {
    const t = (termino || '').toLowerCase().trim();
    if (!t || t.length < 2) return { ok: true, contactos: [] };

    const elevatedQuery = elevate(contacts.queryContacts);
    const result = await elevatedQuery().limit(100).find();

    const filtrados = (result?.items || [])
      .filter(c => {
        const n = c?.info?.name || {};
        const nombre = `${n.first || ''} ${n.last || ''}`.toLowerCase();
        const emails = (c?.info?.emails || []).map(e => (e.email || '').toLowerCase());
        const phones = (c?.info?.phones || []).map(p => (p.phone || '').toLowerCase());
        const empresa = (c?.info?.company || '').toLowerCase();
        return nombre.includes(t) || emails.some(e => e.includes(t)) ||
               phones.some(p => p.includes(t)) || empresa.includes(t);
      })
      .slice(0, 10)
      .map(c => {
        const n = c?.info?.name || {};
        const ef = c?.info?.extendedFields || {};
        return {
          contactId: c._id,
          nombre: String(n.first || '').trim(),
          apellido: String(n.last || '').trim(),
          nombreCompleto: `${n.first || ''} ${n.last || ''}`.trim(),
          email: (c?.info?.emails || [])[0]?.email || '',
          telefono: (c?.info?.phones || [])[0]?.phone || '',
          empresa: c?.info?.company || '',
          direccion: ((c?.info?.addresses || [])[0]?.address?.streetAddress?.name) || ((c?.info?.addresses || [])[0]?.address?.formatted) || '',
          nif: ef['invoices.vatId'] || '',
          personaContacto: ef['custom.persona-de-contacto'] || '',
          notas: ef['custom.notas'] || ''
        };
      });

    return { ok: true, contactos: filtrados };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

// ═══════════════════════════════════════════════════════════════
// CREAR CONTACTO
// ═══════════════════════════════════════════════════════════════

export const crearContacto = webMethod(Permissions.Anyone,
  async ({ nombre, apellido, email, telefono, empresa, nif, personaContacto, notas, direccion }) => {
    try {
      if (!nombre) return { ok: false, error: 'Nombre es requerido' };

      const contactInfo = {
        name: { first: String(nombre).trim(), last: String(apellido || '').trim() },
        emails: email ? [{ email: String(email).trim() }] : [],
        phones: limpiarTelefono(telefono) ? [{ phone: limpiarTelefono(telefono) }] : [],
        extendedFields: {}
      };

      if (empresa) contactInfo.company = String(empresa).trim();
      if (direccion) {
        const dirStr = String(direccion).trim();
        contactInfo.addresses = [{ tag: 'HOME', address: { streetAddress: { name: dirStr }, formatted: dirStr } }];
      }
      if (nif) contactInfo.extendedFields['invoices.vatId'] = String(nif).trim();
      if (personaContacto) contactInfo.extendedFields['custom.persona-de-contacto'] = String(personaContacto).trim();
      if (notas) contactInfo.extendedFields['custom.notas'] = String(notas).trim();

      const elevatedCreate = elevate(contacts.createContact);
      const newContact = await elevatedCreate(contactInfo, { allowDuplicates: true, suppressAuth: true });
      const contactId = newContact?._id || newContact?.id;

      return {
        ok: true, contactId,
        cliente: {
          contactId, nombre: String(nombre).trim(), apellido: String(apellido || '').trim(),
          nombreCompleto: `${nombre} ${apellido || ''}`.trim(), email: email || '',
          telefono: telefono || '', empresa: empresa || '', nif: nif || '',
          personaContacto: personaContacto || '', notas: notas || '', direccion: direccion || ''
        }
      };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// ACTUALIZAR CONTACTO
// ═══════════════════════════════════════════════════════════════

export const actualizarContacto = webMethod(Permissions.Anyone,
  async ({ contactId, nombre, apellido, email, telefono, empresa, nif, personaContacto, notas, direccion }) => {
    try {
      if (!contactId) return { ok: false, error: 'contactId requerido' };

      const elevatedGet = elevate(contacts.getContact);
      const existing = await elevatedGet(contactId);
      const revision = existing?.revision;
      if (!revision) return { ok: false, error: 'No se pudo obtener la revisión del contacto' };

      const contactInfo = {
        name: { first: String(nombre || '').trim(), last: String(apellido || '').trim() },
        emails: email ? [{ email: String(email).trim() }] : [],
        phones: limpiarTelefono(telefono) ? [{ phone: limpiarTelefono(telefono) }] : [],
        extendedFields: {}
      };
      if (empresa) contactInfo.company = String(empresa).trim();
      if (direccion) {
        const dirStr = String(direccion).trim();
        contactInfo.addresses = [{ tag: 'HOME', address: { streetAddress: { name: dirStr }, formatted: dirStr } }];
      }
      if (nif) contactInfo.extendedFields['invoices.vatId'] = String(nif).trim();
      if (personaContacto) contactInfo.extendedFields['custom.persona-de-contacto'] = String(personaContacto).trim();
      if (notas !== undefined) contactInfo.extendedFields['custom.notas'] = String(notas || '').trim();

      const elevatedUpdate = elevate(contacts.updateContact);
      await elevatedUpdate({ contactId, revision }, contactInfo, { allowDuplicates: true, suppressAuth: true });

      return {
        ok: true, contactId,
        cliente: {
          contactId, nombre: String(nombre || '').trim(), apellido: String(apellido || '').trim(),
          nombreCompleto: `${nombre || ''} ${apellido || ''}`.trim(), email: email || '',
          telefono: telefono || '', empresa: empresa || '', nif: nif || '',
          personaContacto: personaContacto || '', notas: notas || '', direccion: direccion || ''
        }
      };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// GENERAR PRESUPUESTO — v2.7.3: filtra imágenes de lineItems
// ═══════════════════════════════════════════════════════════════

export const generarPresupuesto = webMethod(Permissions.Anyone,
  async ({ contactId, email, contactName, contactPhone,
           empresa, direccion, nif,
           titulo, partidas, descuento, descuentoGeneralPct,
           notas, validezDias, idPresupuestoBase }) => {
    try {
      console.log(`${TAG} 📋 generarPresupuesto: "${titulo}" | partidas=${(partidas || []).length}`);
      if (!partidas || partidas.length === 0) return { ok: false, error: 'NO_ITEMS' };
      const emailP = email || '';
      const partidasNorm = (partidas || []).map(normalizarPartida);
      const soloPartidas = partidasNorm.filter(p => !p._skip && p.tipo !== 'imagen');
      const lineItems = soloPartidas.map(p => ({
        name: (p.concepto || 'Partida').trim(),
        description: (p.descripcion || '').trim(),
        price: p.precioNeto,
        quantity: p.cantidad,
        taxes: [{ name: 'IVA', rate: IVA_RATE, code: 'IVA' }]
      }));
      const totales = calcularTotales(partidasNorm, descuento, descuentoGeneralPct);
      let nameParts = (contactName || '').split(' ');
      let firstName = nameParts[0] || '';
      let lastName = nameParts.slice(1).join(' ') || '';
      if (!firstName && contactId) {
        try {
          const cd = await (elevate(contacts.getContact))(contactId);
          firstName = cd?.info?.name?.first || '';
          lastName = cd?.info?.name?.last || '';
        } catch (e) { /* skip */ }
      }
      const now = new Date();
      const diasV = validezDias || 30;
      const dueDate = new Date(now);
      dueDate.setDate(dueDate.getDate() + diasV);
      const quoteFields = {
        title: titulo || `Presupuesto Interiorismo ${now.toLocaleDateString('es-ES')}`,
        customer: {
          contactId: contactId || undefined, email: emailP,
          phone: contactPhone || '', firstName, lastName,
          fullName: `${firstName} ${lastName}`.trim(), company: empresa || ''
        },
        currency: 'EUR', locale: { language: 'es' }, lineItems,
        dates: { issueDate: now, validThroughDate: dueDate },
        metadata: {
          notes: notas || `Presupuesto sin compromiso. Válido por ${diasV} días.`,
          source: 'MARISA_INTERIORISMO',
          sourceRefId: `presupuesto-${now.toISOString().substring(0, 10)}-${Date.now()}`
        }
      };
      if (totales.descGeneralEur > 0) {
        quoteFields.discount = { value: totales.descGeneralEur, type: 'Fixed' };
      }
      const elevatedCreate = elevate(priceQuotes.createPriceQuote);
      const result = await elevatedCreate(quoteFields);
      const quoteId = result?.id?.id || result?.id || result?._id || null;
      const quoteVersion = result?.id?.version || 1;
      let idPresupuesto, version;
      if (idPresupuestoBase) {
        idPresupuesto = idPresupuestoBase;
        const vr = await wixData.query(COL_BUDGETS)
          .eq('idpresupuesto', idPresupuestoBase).descending('versin').limit(1)
          .find({ suppressAuth: true });
        version = (vr.items.length > 0 ? (vr.items[0].versin || 1) : 0) + 1;
      } else {
        idPresupuesto = await generarIdPresupuesto();
        version = 1;
      }
      try {
        await wixData.insert(COL_BUDGETS, {
          title: quoteFields.title, quoteId,
          contactId: contactId || '', contactName: `${firstName} ${lastName}`.trim(),
          contactEmail: emailP, contactPhone: contactPhone || '',
          company: empresa || '', nif: nif || '',
          totalWithoutVat: totales.baseImponible,
          totalWithVat: totales.total,
          discount: totales.descGeneralEur,
          discountPct: totales.descGeneralPct,
          status: 'Borrador',
          creationDate: now, validityDate: dueDate,
          notes: notas || '', items: JSON.stringify(partidasNorm),
          idpresupuesto: idPresupuesto, versin: version
        }, { suppressAuth: true });
      } catch (cmsErr) {
        console.warn(`${TAG} ⚠️ CMS: ${cmsErr.message}`);
      }
      return {
        ok: true, quoteId, quoteVersion, idPresupuesto, version,
        totalConIVA: totales.total, totalSinIVA: totales.baseImponible,
        descuentoGeneralEur: totales.descGeneralEur, descuentoGeneralPct: totales.descGeneralPct
      };
    } catch (error) {
      console.error(`${TAG} ❌ generarPresupuesto:`, error);
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// GENERAR WORD PRESUPUESTO — v2.7.3: imágenes fuera de tabla
// ═══════════════════════════════════════════════════════════════

export const generarWordPresupuesto = webMethod(Permissions.Anyone,
  async ({ contactName, email, telefono, empresa, nif, personaContacto, direccion,
           titulo, partidas, descuento, descuentoGeneralPct, notas, validezDias,
           idPresupuesto, version }) => {
    try {
      console.log(`${TAG} 📝 generarWordPresupuesto: "${titulo}"`);
      const partidasNorm = (partidas || []).map(normalizarPartida);
      const totales = calcularTotales(partidasNorm, descuento, descuentoGeneralPct);
const WORD_LOGO_URL = 'https://static.wixstatic.com/media/420ca1_8a54eb79d828446cbc938dd7e971743c~mv2.png';
var logoResponse = await fetch(WORD_LOGO_URL);
var logoBuffer = logoResponse.ok ? Buffer.from(await logoResponse.arrayBuffer()) : null;
      const FONT = 'Aptos';
      const ACCENT = '3D4F63';
      const GRAY = '666666';
      const DARK = '333333';
      const RED = 'C00000';
      const BORDER_COLOR = 'BFBFBF';
      const CW = 9638;

      function px(n) { return n; }

      function wTr(text, opts) {
        opts = opts || {};
        return new TextRun({
          text: String(text),
          font: FONT,
          size: opts.size || 20,
          bold: !!opts.bold,
          italics: !!opts.italics,
          color: opts.color || DARK
        });
      }

      function wP(runs, opts) {
        return new Paragraph({
          children: Array.isArray(runs) ? runs : [runs],
          spacing: { after: 0 },
          ...(opts || {})
        });
      }

      const noBorder = { style: BorderStyle.NIL, size: 0, color: 'FFFFFF' };
      const noBorders = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder };
      const thinBorder = { style: BorderStyle.SINGLE, size: 1, color: BORDER_COLOR };
      const thinBorders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };
      const cellPad = { top: 40, bottom: 40, left: 120, right: 120 };

      // ── CABECERA (idéntica a v2.6.1) ──
      const logoChildren = [];
      if (logoBuffer) {
        try {
          logoChildren.push(wP([new ImageRun({ data: logoBuffer, type: 'png', transformation: { width: px(180), height: px(54) } })]));
        } catch (imgErr) {
          logoChildren.push(wP([wTr(EMPRESA_DATOS.nombre, { size: 24, bold: true, color: ACCENT })]));
        }
      } else {
        logoChildren.push(wP([wTr(EMPRESA_DATOS.nombre, { size: 24, bold: true, color: ACCENT })]));
      }

      const empresaLines = [
        { text: EMPRESA_DATOS.nombre, bold: true },
        { text: EMPRESA_DATOS.cif },
        { text: EMPRESA_DATOS.direccion },
        { text: EMPRESA_DATOS.cp },
        { text: 'Tel: ' + EMPRESA_DATOS.telefono },
        { text: EMPRESA_DATOS.email }
      ];
      const empresaParagraphs = empresaLines.map(function(l) {
        return wP([wTr(l.text, { size: 20, bold: !!l.bold, color: DARK })], { alignment: AlignmentType.RIGHT, spacing: { after: 0, line: 260 } });
      });

      var colLogoW = Math.round(CW * 0.50);
      var colEmpW = CW - colLogoW;

      const headerTable = new Table({
        width: { size: CW, type: WidthType.DXA },
        columnWidths: [colLogoW, colEmpW],
        rows: [new TableRow({ children: [
          new TableCell({ borders: noBorders, width: { size: colLogoW, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP, children: logoChildren }),
          new TableCell({ borders: noBorders, width: { size: colEmpW, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP, children: empresaParagraphs })
        ]})]
      });

      // ── TÍTULO + FECHA (idéntica a v2.6.1) ──
      var fecha = new Date().toLocaleDateString('es-ES');
      var numP = idPresupuesto ? (idPresupuesto + ' v' + (version || 1)) : 'PRESUPUESTO';

      var colTitW = Math.round(CW * 0.60);
      var colFecW = CW - colTitW;

      var titleChildren = [wP([wTr(numP, { size: 40, bold: true, color: ACCENT })])];
      if (titulo) titleChildren.push(wP([wTr(titulo, { size: 22, color: DARK })], { spacing: { before: 120 } }));

      const titleTable = new Table({
        width: { size: CW, type: WidthType.DXA },
        columnWidths: [colTitW, colFecW],
        rows: [new TableRow({ children: [
          new TableCell({ borders: noBorders, width: { size: colTitW, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP, children: titleChildren }),
          new TableCell({ borders: noBorders, width: { size: colFecW, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP, children: [
            wP([wTr('Fecha: ', { size: 20 }), wTr(fecha, { size: 20, bold: true })], { alignment: AlignmentType.RIGHT }),
          ]})
        ]})]
      });

      // ── BLOQUE CLIENTE (idéntico a v2.6.1) ──
      var clienteChildren = [
        wP([wTr('CLIENTE', { size: 22, bold: true, color: ACCENT })], { spacing: { before: 200, after: 100 } })
      ];
      var lineH = { after: 20, line: 260 };
      if (empresa) clienteChildren.push(wP([wTr(empresa, { size: 20 })], { spacing: lineH }));
      else if (contactName) clienteChildren.push(wP([wTr(contactName, { size: 20 })], { spacing: lineH }));
      if (nif) clienteChildren.push(wP([wTr('NIF/CIF: ' + nif, { size: 20 })], { spacing: lineH }));
      if (direccion) clienteChildren.push(wP([wTr(direccion, { size: 20 })], { spacing: lineH }));
      if (personaContacto) clienteChildren.push(wP([wTr('A la atención de: ' + personaContacto, { size: 20 })], { spacing: lineH }));

      // ── SECCIÓN PARTIDAS (v2.7.3: buildWordPartidasSection) ──
      var colW = [
        Math.round(CW * 0.18), Math.round(CW * 0.30), Math.round(CW * 0.08),
        Math.round(CW * 0.14), Math.round(CW * 0.12), 0
      ];
      colW[5] = CW - colW[0] - colW[1] - colW[2] - colW[3] - colW[4];

      var partidasElements = await buildWordPartidasSection(
        partidasNorm, colW, thinBorders, cellPad, wTr, wP, DARK, GRAY, ACCENT
      );

      // ── TABLA RESUMEN (idéntica a v2.6.1) ──
      var resW = Math.round(CW * 0.55);
      var resLabelW = Math.round(resW * 0.65);
      var resValueW = resW - resLabelW;

      function resRow(label, value, opts) {
        opts = opts || {};
        var isTotal = !!opts.total;
        var topBdr = isTotal ? { style: BorderStyle.SINGLE, size: 3, color: ACCENT } : thinBorder;
        var cellBorders = { top: topBdr, bottom: thinBorder, left: thinBorder, right: thinBorder };
        return new TableRow({ children: [
          new TableCell({ borders: cellBorders, width: { size: resLabelW, type: WidthType.DXA },
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            children: [wP([wTr(label, { size: 20, bold: !!opts.bold || isTotal, color: isTotal ? ACCENT : DARK })], { alignment: AlignmentType.RIGHT })]
          }),
          new TableCell({ borders: cellBorders, width: { size: resValueW, type: WidthType.DXA },
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            children: [wP([wTr(value, { size: isTotal ? 22 : 20, bold: !!opts.bold || isTotal, color: isTotal ? ACCENT : (opts.valColor || DARK) })], { alignment: AlignmentType.RIGHT })]
          })
        ]});
      }

      var resumenRows = [];
      resumenRows.push(resRow('Suma total (sin descuentos)', eurFmt(totales.sumaBruta)));
      if (totales.sumaDescPartidas > 0) resumenRows.push(resRow('Descuentos en partidas', '-' + eurFmt(totales.sumaDescPartidas), { valColor: RED }));
      resumenRows.push(resRow('Subtotal', eurFmt(totales.subtotal), { bold: true }));
      if (totales.descGeneralEur > 0) {
        resumenRows.push(resRow('Descuento general', pctFmt(totales.descGeneralPct)));
        resumenRows.push(resRow('Importe descuento general', '-' + eurFmt(totales.descGeneralEur), { valColor: RED }));
      }
      resumenRows.push(resRow('Base imponible', eurFmt(totales.baseImponible)));
      resumenRows.push(resRow('IVA (' + IVA_RATE + '%)', eurFmt(totales.iva)));
      resumenRows.push(resRow('TOTAL A PAGAR', eurFmt(totales.total), { total: true }));

      const resumenTable = new Table({
        alignment: AlignmentType.RIGHT,
        width: { size: resW, type: WidthType.DXA },
        columnWidths: [resLabelW, resValueW],
        rows: resumenRows
      });

      // ── NOTAS ──
      var notasChildren = [];
      if (notas) {
        notasChildren.push(wP([wTr('NOTAS / CONDICIONES:', { size: 20, bold: true, color: ACCENT })], { spacing: { before: 360, after: 80 } }));
        String(notas).split('\n').forEach(function(linea) {
          notasChildren.push(wP([wTr(linea, { size: 20, color: GRAY })], { spacing: { after: 20, line: 260 } }));
        });
      }

      // ── FOOTER ──
      var footerText = 'CEFFYL REAL ESTATE S.L. - Sociedad inscrita en el Registro Mercantil de Madrid, Tomo 44589, Folio 110, Sección 8, Hoja M-785433, Inscripción 1ª.';
      var docFooter = new Footer({
        children: [wP([wTr(footerText, { size: 18, color: '595959' })], { alignment: AlignmentType.CENTER })]
      });

      // ── DOCUMENTO (v2.7.3: partidasElements en vez de [partidasTable]) ──
      var wordDoc = new Document({
        styles: { default: { document: { run: { font: FONT, size: 20 } } } },
        sections: [{
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: { top: 1418, bottom: 1418, left: 1134, right: 1134 }
            }
          },
          footers: { default: docFooter },
          children: [
            headerTable,
            wP([], { spacing: { after: 200 } }),
            titleTable,
            ...clienteChildren,
            wP([], { spacing: { after: 200 } }),
            ...partidasElements,
            wP([], { spacing: { after: 200 } }),
            resumenTable,
            ...notasChildren
          ]
        }]
      });

      // ── Empaquetar y subir ──
      var packerResult = await Packer.toBuffer(wordDoc);
      var buffer = Buffer.from(packerResult);

      var fileName = 'Presupuesto_' + (contactName || 'cliente').replace(/[^\w\-]/g, '_') + '_' + new Date().toISOString().slice(0, 10) + '.docx';

      var uploadResult = await mediaManager.upload('/presupuestos/word', buffer, fileName, {
        mediaOptions: { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', mediaType: 'document' },
        metadataOptions: { isPrivate: false, isVisitorUpload: false }
      });

      var fileUrl = uploadResult.fileUrl || '';
      var downloadUrl = '';
      if (fileUrl) {
        await new Promise(function(r) { setTimeout(r, 1500); });
        try { downloadUrl = await mediaManager.getDownloadUrl(fileUrl); } catch (e) { downloadUrl = fileUrl; }
      }

      // ── v2.6: Subir copia a Google Drive ──
      var finalUrl = downloadUrl || fileUrl;
      if (finalUrl) {
        await subirADrive(finalUrl, fileName, 'Presupuesto ' + (idPresupuesto || '') + ' - ' + (contactName || ''));
      }

      console.log(TAG + ' ✅ Word generado: ' + fileName);
      return { ok: true, url: finalUrl, fileName: fileName };

    } catch (error) {
      console.error(TAG + ' ❌ generarWordPresupuesto:', error);
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// GENERAR WORD PROFORMA — v2.7.3: imágenes fuera de tabla
// ═══════════════════════════════════════════════════════════════

export const generarWordProforma = webMethod(Permissions.Anyone,
  async ({ contactName, email, telefono, empresa, nif, direccion,
           titulo, partidas, descuento, descuentoGeneralPct, notas, validezDias,
           idProforma }) => {
    try {
      console.log(`${TAG} 📝 generarWordProforma: "${titulo}"`);
      const partidasNorm = (partidas || []).map(normalizarPartida);
      const totales = calcularTotales(partidasNorm, descuento, descuentoGeneralPct);

      const WORD_LOGO_URL = 'https://static.wixstatic.com/media/420ca1_8a54eb79d828446cbc938dd7e971743c~mv2.png';
      var logoResponse = await fetch(WORD_LOGO_URL);
      var logoBuffer = logoResponse.ok ? Buffer.from(await logoResponse.arrayBuffer()) : null;

      const FONT = 'Aptos';
      const ACCENT = '3D4F63';
      const GRAY = '666666';
      const DARK = '333333';
      const RED = 'C00000';
      const BORDER_COLOR = 'BFBFBF';
      const CW = 9638;

      function px(n) { return n; }

      function wTr(text, opts) {
        opts = opts || {};
        return new TextRun({
          text: String(text),
          font: FONT,
          size: opts.size || 20,
          bold: !!opts.bold,
          italics: !!opts.italics,
          color: opts.color || DARK
        });
      }

      function wP(runs, opts) {
        return new Paragraph({
          children: Array.isArray(runs) ? runs : [runs],
          spacing: { after: 0 },
          ...(opts || {})
        });
      }

      const noBorder = { style: BorderStyle.NIL, size: 0, color: 'FFFFFF' };
      const noBorders = { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder };
      const thinBorder = { style: BorderStyle.SINGLE, size: 1, color: BORDER_COLOR };
      const thinBorders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };
      const cellPad = { top: 40, bottom: 40, left: 120, right: 120 };

      // ── CABECERA ──
      const logoChildren = [];
      if (logoBuffer) {
        try {
          logoChildren.push(wP([new ImageRun({ data: logoBuffer, type: 'png', transformation: { width: px(180), height: px(54) } })]));
        } catch (imgErr) {
          logoChildren.push(wP([wTr(EMPRESA_DATOS.nombre, { size: 24, bold: true, color: ACCENT })]));
        }
      } else {
        logoChildren.push(wP([wTr(EMPRESA_DATOS.nombre, { size: 24, bold: true, color: ACCENT })]));
      }

      const empresaLines = [
        { text: EMPRESA_DATOS.nombre, bold: true },
        { text: EMPRESA_DATOS.cif },
        { text: EMPRESA_DATOS.direccion },
        { text: EMPRESA_DATOS.cp },
        { text: 'Tel: ' + EMPRESA_DATOS.telefono },
        { text: EMPRESA_DATOS.email }
      ];
      const empresaParagraphs = empresaLines.map(function(l) {
        return wP([wTr(l.text, { size: 20, bold: !!l.bold, color: DARK })], { alignment: AlignmentType.RIGHT, spacing: { after: 0, line: 260 } });
      });

      var colLogoW = Math.round(CW * 0.50);
      var colEmpW = CW - colLogoW;

      const headerTable = new Table({
        width: { size: CW, type: WidthType.DXA },
        columnWidths: [colLogoW, colEmpW],
        rows: [new TableRow({ children: [
          new TableCell({ borders: noBorders, width: { size: colLogoW, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP, children: logoChildren }),
          new TableCell({ borders: noBorders, width: { size: colEmpW, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP, children: empresaParagraphs })
        ]})]
      });

      // ── TÍTULO + FECHA ──
      var fecha = new Date().toLocaleDateString('es-ES');
      var fechaValidez = new Date(Date.now() + (validezDias || 30) * 86400000).toLocaleDateString('es-ES');
      var numProforma = idProforma ? idProforma : 'FACTURA PROFORMA';

      var colTitW = Math.round(CW * 0.60);
      var colFecW = CW - colTitW;

      var titleChildren = [wP([wTr(numProforma, { size: 40, bold: true, color: ACCENT })])];
      titleChildren.push(wP([wTr('Factura Proforma', { size: 22, color: DARK })], { spacing: { before: 120 } }));
      if (titulo) titleChildren.push(wP([wTr(titulo, { size: 22, color: DARK })], { spacing: { before: 60 } }));

      const titleTable = new Table({
        width: { size: CW, type: WidthType.DXA },
        columnWidths: [colTitW, colFecW],
        rows: [new TableRow({ children: [
          new TableCell({ borders: noBorders, width: { size: colTitW, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP, children: titleChildren }),
          new TableCell({ borders: noBorders, width: { size: colFecW, type: WidthType.DXA }, verticalAlign: VerticalAlign.TOP, children: [
            wP([wTr('Fecha: ', { size: 20 }), wTr(fecha, { size: 20, bold: true })], { alignment: AlignmentType.RIGHT }),
            wP([wTr('Validez: ', { size: 20 }), wTr(fechaValidez, { size: 20, bold: true })], { alignment: AlignmentType.RIGHT })
          ]})
        ]})]
      });

      // ── BLOQUE CLIENTE ──
      var clienteChildren = [
        wP([wTr('CLIENTE', { size: 22, bold: true, color: ACCENT })], { spacing: { before: 200, after: 100 } })
      ];
      var lineH = { after: 20, line: 260 };
      if (contactName) clienteChildren.push(wP([wTr(contactName, { size: 20 })], { spacing: lineH }));
      if (empresa && empresa !== contactName) clienteChildren.push(wP([wTr(empresa, { size: 20 })], { spacing: lineH }));
      if (nif) clienteChildren.push(wP([wTr('NIF/CIF: ' + nif, { size: 20 })], { spacing: lineH }));
      if (direccion) clienteChildren.push(wP([wTr(direccion, { size: 20 })], { spacing: lineH }));

      // ── SECCIÓN PARTIDAS (v2.7.3) ──
      var colW = [
        Math.round(CW * 0.18), Math.round(CW * 0.30), Math.round(CW * 0.08),
        Math.round(CW * 0.14), Math.round(CW * 0.12), 0
      ];
      colW[5] = CW - colW[0] - colW[1] - colW[2] - colW[3] - colW[4];

      var partidasElements = await buildWordPartidasSection(
        partidasNorm, colW, thinBorders, cellPad, wTr, wP, DARK, GRAY, ACCENT
      );

      // ── TABLA RESUMEN ──
      var resW = Math.round(CW * 0.55);
      var resLabelW = Math.round(resW * 0.65);
      var resValueW = resW - resLabelW;

      function resRow(label, value, opts) {
        opts = opts || {};
        var isTotal = !!opts.total;
        var topBdr = isTotal ? { style: BorderStyle.SINGLE, size: 3, color: ACCENT } : thinBorder;
        var cellBorders = { top: topBdr, bottom: thinBorder, left: thinBorder, right: thinBorder };
        return new TableRow({ children: [
          new TableCell({ borders: cellBorders, width: { size: resLabelW, type: WidthType.DXA },
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            children: [wP([wTr(label, { size: 20, bold: !!opts.bold || isTotal, color: isTotal ? ACCENT : DARK })], { alignment: AlignmentType.RIGHT })]
          }),
          new TableCell({ borders: cellBorders, width: { size: resValueW, type: WidthType.DXA },
            margins: { top: 60, bottom: 60, left: 100, right: 100 },
            children: [wP([wTr(value, { size: isTotal ? 22 : 20, bold: !!opts.bold || isTotal, color: isTotal ? ACCENT : (opts.valColor || DARK) })], { alignment: AlignmentType.RIGHT })]
          })
        ]});
      }

      var resumenRows = [];
      resumenRows.push(resRow('Suma total (sin descuentos)', eurFmt(totales.sumaBruta)));
      if (totales.sumaDescPartidas > 0) resumenRows.push(resRow('Descuentos en partidas', '-' + eurFmt(totales.sumaDescPartidas), { valColor: RED }));
      resumenRows.push(resRow('Subtotal', eurFmt(totales.subtotal), { bold: true }));
      if (totales.descGeneralEur > 0) {
        resumenRows.push(resRow('Descuento general', pctFmt(totales.descGeneralPct)));
        resumenRows.push(resRow('Importe descuento general', '-' + eurFmt(totales.descGeneralEur), { valColor: RED }));
      }
      resumenRows.push(resRow('Base imponible', eurFmt(totales.baseImponible)));
      resumenRows.push(resRow('IVA (' + IVA_RATE + '%)', eurFmt(totales.iva)));
      resumenRows.push(resRow('TOTAL A PAGAR', eurFmt(totales.total), { total: true }));

      const resumenTable = new Table({
        alignment: AlignmentType.RIGHT,
        width: { size: resW, type: WidthType.DXA },
        columnWidths: [resLabelW, resValueW],
        rows: resumenRows
      });

      // ── NOTAS ──
      var notasChildren = [];
      if (notas) {
        notasChildren.push(wP([wTr('NOTAS / CONDICIONES:', { size: 20, bold: true, color: ACCENT })], { spacing: { before: 360, after: 80 } }));
        String(notas).split('\n').forEach(function(linea) {
          notasChildren.push(wP([wTr(linea, { size: 20, color: GRAY })], { spacing: { after: 20, line: 260 } }));
        });
      }

      // ── FOOTER + DOCUMENTO ──
      var footerText = 'CEFFYL REAL ESTATE S.L. - Sociedad inscrita en el Registro Mercantil de Madrid, Tomo 44589, Folio 110, Sección 8, Hoja M-785433, Inscripción 1ª.';
      var docFooter = new Footer({
        children: [wP([wTr(footerText, { size: 18, color: '595959' })], { alignment: AlignmentType.CENTER })]
      });

      var wordDoc = new Document({
        styles: { default: { document: { run: { font: FONT, size: 20 } } } },
        sections: [{
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: { top: 1418, bottom: 1418, left: 1134, right: 1134 }
            }
          },
          footers: { default: docFooter },
          children: [
            headerTable,
            wP([], { spacing: { after: 200 } }),
            titleTable,
            ...clienteChildren,
            wP([], { spacing: { after: 200 } }),
            ...partidasElements,
            wP([], { spacing: { after: 200 } }),
            resumenTable,
            ...notasChildren
          ]
        }]
      });

      // ── Empaquetar y subir ──
      var packerResult = await Packer.toBuffer(wordDoc);
      var buffer = Buffer.from(packerResult);

      var filePrefix = idProforma ? idProforma : 'Proforma';
      var fileName = filePrefix + '_' + (contactName || 'cliente').replace(/[^\w\-]/g, '_') + '_' + new Date().toISOString().slice(0, 10) + '.docx';

      var uploadResult = await mediaManager.upload('/proformas/word', buffer, fileName, {
        mediaOptions: { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', mediaType: 'document' },
        metadataOptions: { isPrivate: false, isVisitorUpload: false }
      });

      var fileUrl = uploadResult.fileUrl || '';
      var downloadUrl = '';
      if (fileUrl) {
        await new Promise(function(r) { setTimeout(r, 1500); });
        try { downloadUrl = await mediaManager.getDownloadUrl(fileUrl); } catch (e) { downloadUrl = fileUrl; }
      }

      var finalUrl = downloadUrl || fileUrl;
      if (finalUrl) {
        await subirADrive(finalUrl, fileName, 'Proforma ' + (idProforma || '') + ' - ' + (contactName || ''));
      }

      console.log(TAG + ' ✅ Word Proforma generado: ' + fileName);
      return { ok: true, url: finalUrl, fileName: fileName };

    } catch (error) {
      console.error(TAG + ' ❌ generarWordProforma:', error);
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// ENVIAR PRESUPUESTO (Triggered Email con PDF propio)
// ═══════════════════════════════════════════════════════════════

const TRIGGERED_EMAIL_ID = 'VCT5CQs';

export const enviarPresupuesto = webMethod(Permissions.Anyone,
  async ({ quoteId, quoteVersion, contactId, contactName, email, telefono,
           empresa, nif, personaContacto, direccion,
           titulo, partidas, descuento, descuentoGeneralPct,
           notas, validezDias, idPresupuesto, version }) => {
    try {
      if (!contactId) return { ok: false, error: 'Se necesita contactId para enviar email' };

      const pdfResult = await generarPDF({
        contactName, email, telefono, empresa, nif, personaContacto, direccion,
        titulo, partidas, descuento, descuentoGeneralPct,
        notas, validezDias, idPresupuesto, version
      });
      if (!pdfResult?.ok || !pdfResult.url) {
        return { ok: false, error: 'Error generando PDF: ' + (pdfResult?.error || 'sin URL') };
      }

      const fecha = new Date().toLocaleDateString('es-ES');
      const diasV = validezDias || 30;
      const fechaValidez = new Date(Date.now() + diasV * 86400000).toLocaleDateString('es-ES');
      const numPresupuesto = (idPresupuesto || 'P') + ' v' + (version || 1);

      const elevatedEmail = elevate(triggeredEmails.emailContact);
      await elevatedEmail(TRIGGERED_EMAIL_ID, contactId, {
        variables: {
          titulo: titulo || 'Presupuesto Interiorismo',
          idnumero: numPresupuesto,
          fecha: fecha,
          tiempovalidez: fechaValidez,
          Nombre: contactName || '',
          pdfUrl: pdfResult.url
        }
      });

      try {
        const r = await wixData.query(COL_BUDGETS).eq('quoteId', quoteId).find({ suppressAuth: true });
        if (r.items.length > 0) {
          r.items[0].status = 'Enviado';
          await wixData.update(COL_BUDGETS, r.items[0], { suppressAuth: true });
        }
      } catch (e) { /* skip */ }

      return { ok: true, pdfUrl: pdfResult.url };
    } catch (error) {
      console.error(`${TAG} ❌ enviarPresupuesto:`, error);
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// CONVERTIR PRESUPUESTO EN FACTURA
// ═══════════════════════════════════════════════════════════════

export const convertirAFactura = webMethod(Permissions.Anyone,
  async ({ quoteId }) => {
    try {
      const r = await wixData.query(COL_BUDGETS).eq('quoteId', quoteId).find({ suppressAuth: true });
      if (r.items.length === 0) return { ok: false, error: 'QUOTE_NOT_FOUND' };

      const p = r.items[0];
      const partidas = JSON.parse(p.items || '[]');

      const inv = await generarFacturaDirecta({
        contactId: p.contactId, email: p.contactEmail,
        contactName: p.contactName, contactPhone: p.contactPhone,
        empresa: p.company, partidas, totalConIVA: p.totalWithVat,
        descuento: p.discount, descuentoGeneralPct: p.discountPct,
        titulo: `Factura — ${p.title}`, notas: p.notes, quoteId
      });

      if (inv.ok) {
        p.status = 'Facturado'; p.invoiceId = inv.invoiceId;
        await wixData.update(COL_BUDGETS, p, { suppressAuth: true });
      }

      return inv;
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// GENERAR FACTURA DIRECTA — v2.7.3: filtra imágenes
// ═══════════════════════════════════════════════════════════════

export const generarFacturaDirecta = webMethod(Permissions.Anyone,
  async ({ contactId, email, contactName, contactPhone,
           empresa, partidas, totalConIVA, descuento, descuentoGeneralPct,
           titulo, notas, metodoPago, quoteId }) => {
    try {
      let emailF = (email && email.trim()) || 'estudio@marisagutierrez.com';

      const partidasNorm = (partidas || []).filter(p => p.tipo !== 'imagen').filter(p => Number(p.precio || 0) > 0).map(normalizarPartida);
      if (partidasNorm.length === 0) return { ok: false, error: 'NO_ITEMS' };

      const lineItems = partidasNorm.map(p => ({
        name: (p.concepto || 'Servicio').trim(),
        description: (p.descripcion || '').trim(),
        price: p.precioNeto, quantity: p.cantidad,
        taxes: [{ name: 'IVA', rate: IVA_RATE, code: 'IVA' }]
      }));

      let np = (contactName || '').split(' ');
      let fn = np[0] || '', ln = np.slice(1).join(' ') || '';
      if (!fn && contactId) {
        try { const cd = await (elevate(contacts.getContact))(contactId); fn = cd?.info?.name?.first || ''; ln = cd?.info?.name?.last || ''; } catch (e) { }
      }

      const totales = calcularTotales(partidasNorm, descuento, descuentoGeneralPct);

      const invoiceFields = {
        title: titulo || `Servicios Interiorismo ${new Date().toLocaleDateString('es-ES')}`,
        customer: {
          contactId: contactId || undefined, email: emailF,
          phone: contactPhone || '', firstName: fn, lastName: ln,
          fullName: `${fn} ${ln}`.trim(), company: empresa || ''
        },
        currency: 'EUR', lineItems,
        dates: { issueDate: new Date(), dueDate: new Date() },
        metadata: {
          notes: notas || 'Gracias por confiar en Estudio Marisa Gutiérrez',
          source: 'MARISA_INTERIORISMO',
          sourceRefId: quoteId ? `factura-quote-${quoteId}` : `factura-${Date.now()}`
        }
      };

      if (totales.descGeneralEur > 0) {
        invoiceFields.discount = { value: totales.descGeneralEur, type: 'Fixed' };
      }

      const elevatedCreateInv = elevate(invoices.createInvoice);
      const result = await elevatedCreateInv(invoiceFields);
      const invoiceId = result?.id?.id || result?.id || result?._id || null;

      if (metodoPago && totales.total > 0) {
        try { const elevatedPay = elevate(invoices.addPayment); await elevatedPay(result.id, { type: 'Offline', amount: totales.total, date: new Date() }); } catch (e) { }
      }

      let previewUrl = null;
      try { const elevatedPreview = elevate(invoices.createInvoicePreviewUrl); previewUrl = await elevatedPreview(result.id); } catch (e) { }

      try {
        await wixData.insert(COL_INVOICES, {
          title: invoiceFields.title, invoiceId, quoteId: quoteId || '',
          contactId: contactId || '', contactName: `${fn} ${ln}`.trim(),
          contactEmail: emailF, contactPhone: contactPhone || '',
          company: empresa || '', nif: '',
          totalWithoutVat: totales.baseImponible,
          totalWithVat: totalConIVA || totales.total,
          discount: totales.descGeneralEur,
          paymentMethod: metodoPago || '',
          status: metodoPago ? 'Pagada' : 'Emitida',
          issueDate: new Date(), paymentDate: metodoPago ? new Date() : null,
          notes: notas || '', items: JSON.stringify(partidasNorm),
          previewUrl: previewUrl || '', originQuote: !!quoteId
        }, { suppressAuth: true });
      } catch (e) { }

      return { ok: true, invoiceId, previewUrl };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// LISTAR / OBTENER / BORRAR / ACTUALIZAR PRESUPUESTOS
// ═══════════════════════════════════════════════════════════════

export const listarPresupuestos = webMethod(Permissions.Anyone,
  async ({ estado, fechaDesde, fechaHasta, busqueda }) => {
    try {
      let query = wixData.query(COL_BUDGETS);
      if (estado && estado !== 'todos') query = query.eq('status', estado);
      if (fechaDesde) query = query.ge('creationDate', new Date(fechaDesde));
      if (fechaHasta) { const fh = new Date(fechaHasta); fh.setHours(23, 59, 59, 999); query = query.le('creationDate', fh); }
      if (busqueda) query = query.contains('contactName', busqueda);

      const result = await query.descending('creationDate').limit(50).find({ suppressAuth: true });
      const presupuestos = (result.items || []).map(item => ({
        _id: item._id, idPresupuesto: item.idpresupuesto || '', version: item.versin || 1,
        quoteId: item.quoteId, titulo: item.title,
        contactId: item.contactId || '', contactName: item.contactName,
        contactEmail: item.contactEmail, contactPhone: item.contactPhone,
        empresa: item.company, nif: item.nif,
        totalSinIva: item.totalWithoutVat, totalConIva: item.totalWithVat,
        descuento: item.discount, descuentoPct: item.discountPct || 0,
        estado: item.status,
        fechaCreacion: item.creationDate, fechaValidez: item.validityDate,
        notas: item.notes, partidas: item.items, invoiceId: item.invoiceId || null
      }));

      return { ok: true, presupuestos };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

export const obtenerPresupuesto = webMethod(Permissions.Anyone,
  async ({ cmsId }) => {
    try {
      const item = await wixData.get(COL_BUDGETS, cmsId, { suppressAuth: true });
      if (!item) return { ok: false, error: 'NOT_FOUND' };

      return {
        ok: true,
        presupuesto: {
          _id: item._id, idPresupuesto: item.idpresupuesto || '', version: item.versin || 1,
          quoteId: item.quoteId, titulo: item.title,
          contactId: item.contactId, contactName: item.contactName,
          contactEmail: item.contactEmail, contactPhone: item.contactPhone,
          empresa: item.company, nif: item.nif,
          totalSinIva: item.totalWithoutVat, totalConIva: item.totalWithVat,
          descuento: item.discount, descuentoPct: item.discountPct || 0,
          estado: item.status, notas: item.notes, partidas: item.items,
          fechaCreacion: item.creationDate, fechaValidez: item.validityDate
        }
      };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

export const borrarPresupuesto = webMethod(Permissions.Anyone,
  async ({ cmsId }) => {
    try {
      await wixData.remove(COL_BUDGETS, cmsId, { suppressAuth: true });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

export const actualizarEstadoPresupuesto = webMethod(Permissions.Anyone,
  async ({ cmsId, nuevoEstado }) => {
    try {
      const item = await wixData.get(COL_BUDGETS, cmsId, { suppressAuth: true });
      if (!item) return { ok: false, error: 'NOT_FOUND' };
      item.status = nuevoEstado;
      await wixData.update(COL_BUDGETS, item, { suppressAuth: true });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

export const actualizarPresupuesto = webMethod(Permissions.Anyone,
  async ({ cmsId, titulo, partidas, descuento, descuentoGeneralPct,
           notas, validezDias,
           contactName, contactEmail, contactPhone, empresa, nif }) => {
    try {
      const item = await wixData.get(COL_BUDGETS, cmsId, { suppressAuth: true });
      if (!item) return { ok: false, error: 'NOT_FOUND' };

      const partidasNorm = (partidas || []).map(normalizarPartida);
      const totales = calcularTotales(partidasNorm, descuento, descuentoGeneralPct);

      if (titulo !== undefined) item.title = titulo;
      if (contactName !== undefined) item.contactName = contactName;
      if (contactEmail !== undefined) item.contactEmail = contactEmail;
      if (contactPhone !== undefined) item.contactPhone = contactPhone;
      if (empresa !== undefined) item.company = empresa;
      if (nif !== undefined) item.nif = nif;

      item.items = JSON.stringify(partidasNorm);
      item.discount = totales.descGeneralEur;
      item.discountPct = totales.descGeneralPct;
      item.notes = notas || '';
      item.totalWithVat = totales.total;
      item.totalWithoutVat = totales.baseImponible;
      item.versin = (item.versin || 1) + 1;

      if (validezDias) {
        const vd = new Date(item.creationDate || new Date());
        vd.setDate(vd.getDate() + Number(validezDias));
        item.validityDate = vd;
      }

      await wixData.update(COL_BUDGETS, item, { suppressAuth: true });

      return {
        ok: true, cmsId, idPresupuesto: item.idpresupuesto, version: item.versin,
        totalConIVA: item.totalWithVat, totalSinIVA: item.totalWithoutVat,
        descuentoGeneralEur: totales.descGeneralEur, descuentoGeneralPct: totales.descGeneralPct
      };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

export const duplicarPresupuesto = webMethod(Permissions.Anyone,
  async ({ cmsId, nuevoContactId, nuevoContactName, nuevoEmail, nuevoPhone, nuevaEmpresa, nuevoNif }) => {
    try {
      const original = await wixData.get(COL_BUDGETS, cmsId, { suppressAuth: true });
      if (!original) return { ok: false, error: 'NOT_FOUND' };

      const partidas = JSON.parse(original.items || '[]');
      return await generarPresupuesto({
        contactId: nuevoContactId || '', email: nuevoEmail || '',
        contactName: nuevoContactName || '', contactPhone: nuevoPhone || '',
        empresa: nuevaEmpresa || '', nif: nuevoNif || '',
        titulo: original.title, partidas,
        descuento: original.discount, descuentoGeneralPct: original.discountPct,
        notas: original.notes, validezDias: 30
      });
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// GENERAR PDF — filtra imágenes (no se incluyen en PDF)
// ═══════════════════════════════════════════════════════════════

export const generarPDF = webMethod(Permissions.Anyone,
  async ({ contactName, email, telefono, empresa, nif, personaContacto, direccion,
           titulo, partidas, descuento, descuentoGeneralPct,
           notas, validezDias, idPresupuesto, version }) => {
    try {
      const logoBuffer = await fetchLogoBuffer();
      const doc = new PDFDocument({ size: 'A4', margin: 50 });
      const chunks = [];
      doc.on('data', chunk => chunks.push(chunk));
      const pdfReady = new Promise((resolve, reject) => {
        doc.on('end', () => resolve(Buffer.concat(chunks)));
        doc.on('error', reject);
      });

      const partidasNorm = (partidas || []).filter(p => p.tipo !== 'imagen').map(normalizarPartida).filter(p => !p._skip);
      const totales = calcularTotales(partidasNorm, descuento, descuentoGeneralPct);

      if (logoBuffer) { doc.image(logoBuffer, 50, 30, { width: 90 }); }

      doc.fontSize(8).fillColor('#666666');
      doc.text(EMPRESA_DATOS.nombre, 300, 35, { width: 250, align: 'right' });
      doc.text(EMPRESA_DATOS.cif, 300, 47, { width: 250, align: 'right' });
      doc.text(EMPRESA_DATOS.direccion, 300, 59, { width: 250, align: 'right' });
      doc.text(EMPRESA_DATOS.cp, 300, 71, { width: 250, align: 'right' });
      doc.text('Tel: ' + EMPRESA_DATOS.telefono, 300, 83, { width: 250, align: 'right' });
      doc.text(EMPRESA_DATOS.email, 300, 95, { width: 250, align: 'right' });

      doc.moveTo(50, 130).lineTo(545, 130).strokeColor('#3d4f63').lineWidth(1).stroke();

      const numP = idPresupuesto ? (idPresupuesto + ' v' + (version || 1)) : 'PRESUPUESTO';
      doc.fontSize(16).fillColor('#3d4f63').text(numP, 50, 145);

      const fecha = new Date().toLocaleDateString('es-ES');
      const fechaValidez = new Date(Date.now() + (validezDias || 30) * 86400000).toLocaleDateString('es-ES');
      doc.fontSize(9).fillColor('#333333');
      doc.text('Fecha: ' + fecha, 400, 145, { width: 150, align: 'right' });
      doc.text('Validez: ' + fechaValidez, 400, 157, { width: 150, align: 'right' });

      if (titulo) { doc.fontSize(11).fillColor('#1a1d23').text(titulo, 50, 185, { width: 500 }); }

      var yC = titulo ? 210 : 190;
      doc.fontSize(9).fillColor('#3d4f63').text('CLIENTE', 50, yC);
      yC += 14;
      doc.fontSize(9).fillColor('#333333');
      if (empresa) { doc.text(empresa, 50, yC); yC += 12; }
      else if (contactName) { doc.text(contactName, 50, yC); yC += 12; }
      if (nif) { doc.text('NIF/CIF: ' + nif, 50, yC); yC += 12; }
      if (direccion) { doc.text(direccion, 50, yC); yC += 12; }
      if (personaContacto) { doc.text('A la atención de: ' + personaContacto, 50, yC); yC += 12; }

      var yT = yC + 15;
      doc.rect(50, yT, 495, 18).fill('#3d4f63');
      doc.fontSize(8).fillColor('#ffffff');
      doc.text('Concepto', 55, yT + 5, { width: 130 });
      doc.text('Descripción', 190, yT + 5, { width: 110 });
      doc.text('Ud.', 305, yT + 5, { width: 25, align: 'center' });
      doc.text('Precio', 335, yT + 5, { width: 70, align: 'right' });
      doc.text('Dto.', 410, yT + 5, { width: 55, align: 'right' });
      doc.text('Subtotal', 470, yT + 5, { width: 75, align: 'right' });
      yT += 18;

      partidasNorm.forEach(function(p, i) {
        var bg = i % 2 === 0 ? '#f7f8f9' : '#ffffff';
        doc.rect(50, yT, 495, 16).fill(bg);
        doc.fontSize(8).fillColor('#333333');
        doc.text((p.concepto || '').substring(0, 35), 55, yT + 4, { width: 130 });
        doc.text((p.descripcion || '').substring(0, 30), 190, yT + 4, { width: 110 });
        doc.text(String(p.cantidad), 305, yT + 4, { width: 25, align: 'center' });
        doc.text(eurFmt(p.precio), 335, yT + 4, { width: 70, align: 'right' });
        doc.text(p.descuentoPct > 0 ? pctFmt(p.descuentoPct) : '', 410, yT + 4, { width: 55, align: 'right' });
        doc.text(eurFmt(p.subtotal), 470, yT + 4, { width: 75, align: 'right' });
        yT += 16;
        if (yT > 720) { doc.addPage(); yT = 50; }
      });

      yT += 14;
      var labelX = 340, labelW = 130, valueX = 470, valueW = 75, lh = 11;

      doc.fontSize(9).fillColor('#666666');
      doc.text('Suma total (sin descuentos)', labelX, yT, { width: labelW, align: 'right' });
      doc.text(eurFmt(totales.sumaBruta), valueX, yT, { width: valueW, align: 'right' });
      yT += lh;

      if (totales.sumaDescPartidas > 0) {
        doc.fillColor('#666666');
        doc.text('Descuentos en partidas', labelX, yT, { width: labelW, align: 'right' });
        doc.fillColor('#c04040');
        doc.text('-' + eurFmt(totales.sumaDescPartidas), valueX, yT, { width: valueW, align: 'right' });
        yT += lh;
      }

      doc.fillColor('#333333').font('Helvetica-Bold');
      doc.text('Subtotal', labelX, yT, { width: labelW, align: 'right' });
      doc.text(eurFmt(totales.subtotal), valueX, yT, { width: valueW, align: 'right' });
      doc.font('Helvetica');
      yT += lh + 1;

      if (totales.descGeneralEur > 0) {
        doc.fillColor('#666666');
        doc.text('Descuento general', labelX, yT, { width: labelW, align: 'right' });
        doc.text(pctFmt(totales.descGeneralPct), valueX, yT, { width: valueW, align: 'right' });
        yT += lh;
        doc.text('Importe descuento general', labelX, yT, { width: labelW, align: 'right' });
        doc.fillColor('#c04040');
        doc.text('-' + eurFmt(totales.descGeneralEur), valueX, yT, { width: valueW, align: 'right' });
        yT += lh;
      }

      doc.fillColor('#333333');
      doc.text('Base imponible', labelX, yT, { width: labelW, align: 'right' });
      doc.text(eurFmt(totales.baseImponible), valueX, yT, { width: valueW, align: 'right' });
      yT += lh;
      doc.text('IVA (' + IVA_RATE + '%)', labelX, yT, { width: labelW, align: 'right' });
      doc.text(eurFmt(totales.iva), valueX, yT, { width: valueW, align: 'right' });
      yT += lh + 3;

      doc.moveTo(labelX, yT).lineTo(545, yT).strokeColor('#3d4f63').lineWidth(1).stroke();
      yT += 4;
      doc.fontSize(11).fillColor('#3d4f63').font('Helvetica-Bold');
      doc.text('TOTAL A PAGAR', labelX, yT, { width: labelW, align: 'right' });
      doc.text(eurFmt(totales.total), valueX, yT, { width: valueW, align: 'right' });
      doc.font('Helvetica');

      if (notas) {
        yT += 30;
        if (yT > 700) { doc.addPage(); yT = 50; }
        doc.fontSize(8).fillColor('#3d4f63').text('NOTAS / CONDICIONES', 50, yT);
        yT += 12;
        doc.fontSize(8).fillColor('#666666').text(notas, 50, yT, { width: 495 });
      }

      doc.end();
      var pdfBuffer = await pdfReady;
      var fileName = 'Presupuesto_' + (idPresupuesto || 'P').replace(/\//g, '-') + '_v' + (version || 1) + '.pdf';

      var uploadResult = await mediaManager.upload('/presupuestos/pdf', pdfBuffer, fileName, {
        mediaOptions: { mimeType: 'application/pdf', mediaType: 'document' },
        metadataOptions: { isPrivate: false, isVisitorUpload: false }
      });

      var fileUrl = uploadResult.fileUrl || '';
      var downloadUrl = '';
      if (fileUrl) {
        try { downloadUrl = await mediaManager.getDownloadUrl(fileUrl); } catch (e) { downloadUrl = fileUrl; }
      }

      return { ok: true, url: downloadUrl || fileUrl, fileName: fileName };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

export const generarPDFDesdeCMS = webMethod(Permissions.Anyone,
  async ({ cmsId }) => {
    try {
      var item = await wixData.get(COL_BUDGETS, cmsId, { suppressAuth: true });
      if (!item) return { ok: false, error: 'NOT_FOUND' };
      var partidas = JSON.parse(item.items || '[]');
      return await generarPDF({
        contactName: item.contactName, email: item.contactEmail,
        telefono: item.contactPhone, empresa: item.company,
        nif: item.nif, direccion: '', personaContacto: '',
        titulo: item.title, partidas: partidas,
        descuento: item.discount, descuentoGeneralPct: item.discountPct,
        notas: item.notes, validezDias: 30,
        idPresupuesto: item.idpresupuesto, version: item.versin
      });
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// GENERAR EXCEL — filtra imágenes
// ═══════════════════════════════════════════════════════════════

export const generarExcel = webMethod(Permissions.Anyone,
  async ({ contactName, empresa, titulo, partidas, descuento, descuentoGeneralPct,
           notas, idPresupuesto, version }) => {
    try {
      var wb = new ExcelJS.Workbook();
      wb.creator = 'Estudio Marisa Gutiérrez';
      wb.created = new Date();
      var ws = wb.addWorksheet('Presupuesto');

      var partidasNorm = (partidas || []).filter(p => p.tipo !== 'imagen').map(normalizarPartida).filter(p => !p._skip);
      var totales = calcularTotales(partidasNorm, descuento, descuentoGeneralPct);

      ws.columns = [
        { header: '', width: 5 }, { header: '', width: 30 }, { header: '', width: 35 },
        { header: '', width: 8 }, { header: '', width: 14 }, { header: '', width: 12 },
        { header: '', width: 14 }
      ];

      var titleRow = ws.addRow(['', 'PRESUPUESTO']);
      titleRow.getCell(2).font = { size: 16, bold: true, color: { argb: 'FF3D4F63' } };
      ws.addRow(['', EMPRESA_DATOS.nombre]);
      ws.addRow(['', EMPRESA_DATOS.direccion]);
      ws.addRow(['', 'Tel: ' + EMPRESA_DATOS.telefono + ' | ' + EMPRESA_DATOS.email]);
      ws.addRow([]);

      var numP = idPresupuesto ? (idPresupuesto + ' v' + (version || 1)) : '';
      if (numP) ws.addRow(['', 'Nº: ' + numP]);
      ws.addRow(['', 'Fecha: ' + new Date().toLocaleDateString('es-ES')]);
      if (titulo) ws.addRow(['', 'Título: ' + titulo]);
      ws.addRow([]);

      ws.addRow(['', 'CLIENTE']);
      if (contactName) ws.addRow(['', contactName]);
      if (empresa) ws.addRow(['', empresa]);
      ws.addRow([]);

      var headerRow = ws.addRow(['', 'Concepto', 'Descripción', 'Ud.', 'Precio (sin IVA)', 'Dto. (%)', 'Subtotal']);
      headerRow.eachCell(function(cell, colNumber) {
        if (colNumber >= 2) {
          cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 9 };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3D4F63' } };
          cell.alignment = { horizontal: colNumber >= 4 ? 'right' : 'left' };
        }
      });

      partidasNorm.forEach(function(p) {
        var row = ws.addRow(['', p.concepto || '', p.descripcion || '', p.cantidad, p.precio, p.descuentoPct, p.subtotal]);
        row.getCell(4).alignment = { horizontal: 'right' };
        [5, 7].forEach(function(col) {
          row.getCell(col).numFmt = '#,##0.00 €';
          row.getCell(col).alignment = { horizontal: 'right' };
        });
        row.getCell(6).numFmt = '0.00" %"';
        row.getCell(6).alignment = { horizontal: 'right' };
      });

      ws.addRow([]);

      function addTotal(label, value, isPct, isBold) {
        var r = ws.addRow(['', '', '', '', '', label, value]);
        if (isPct) { r.getCell(7).numFmt = '0.00" %"'; }
        else { r.getCell(7).numFmt = '#,##0.00 €'; }
        r.getCell(7).alignment = { horizontal: 'right' };
        r.getCell(6).alignment = { horizontal: 'right' };
        if (isBold) { r.getCell(6).font = { bold: true }; r.getCell(7).font = { bold: true }; }
        return r;
      }

      addTotal('Suma total (sin descuentos):', totales.sumaBruta);
      if (totales.sumaDescPartidas > 0) addTotal('Descuentos en partidas:', -totales.sumaDescPartidas);
      addTotal('Subtotal:', totales.subtotal, false, true);
      if (totales.descGeneralEur > 0) {
        addTotal('Descuento general:', totales.descGeneralPct, true);
        addTotal('Importe descuento general:', -totales.descGeneralEur);
      }
      addTotal('Base imponible:', totales.baseImponible);
      addTotal('IVA (' + IVA_RATE + '%):', totales.iva);
      var totalRow = addTotal('TOTAL A PAGAR:', totales.total);
      totalRow.getCell(6).font = { bold: true, size: 11 };
      totalRow.getCell(7).font = { bold: true, size: 11 };

      if (notas) { ws.addRow([]); ws.addRow(['', 'NOTAS:']); ws.addRow(['', notas]); }

      var excelBuffer = await wb.xlsx.writeBuffer();
      var fileName = 'Presupuesto_' + (idPresupuesto || 'P').replace(/\//g, '-') + '_v' + (version || 1) + '.xlsx';

      var uploadResult = await mediaManager.upload('/presupuestos/excel', Buffer.from(excelBuffer), fileName, {
        mediaOptions: { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
        metadataOptions: { isPrivate: false, isVisitorUpload: false }
      });

      var fileUrl = uploadResult.fileUrl || '';
      var downloadUrl = '';
      if (fileUrl) {
        try { downloadUrl = await mediaManager.getDownloadUrl(fileUrl); } catch (e) { downloadUrl = fileUrl; }
      }

      return { ok: true, url: downloadUrl || fileUrl, fileName: fileName };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

export const generarExcelDesdeCMS = webMethod(Permissions.Anyone,
  async ({ cmsId }) => {
    try {
      var item = await wixData.get(COL_BUDGETS, cmsId, { suppressAuth: true });
      if (!item) return { ok: false, error: 'NOT_FOUND' };
      var partidas = JSON.parse(item.items || '[]');
      return await generarExcel({
        contactName: item.contactName, empresa: item.company,
        titulo: item.title, partidas: partidas,
        descuento: item.discount, descuentoGeneralPct: item.discountPct,
        notas: item.notes, idPresupuesto: item.idpresupuesto, version: item.versin
      });
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// PROFORMAS — v2.7.3: filtra imágenes en cálculos
// ═══════════════════════════════════════════════════════════════

async function generarIdProforma() {
  try {
    const r = await wixData.query(COL_BUDGETS)
      .eq('tipoDocumento', 'Proforma')
      .descending('idProforma')
      .limit(1)
      .find({ suppressAuth: true });
    if (r.items.length === 0) return 'FP20261002';
    const ultimo = r.items[0].idProforma || 'FP20261001';
    const num = parseInt(ultimo.replace(/^FP/, ''), 10) || 20261001;
    return 'FP' + (num + 1);
  } catch (e) {
    return 'FP' + Date.now();
  }
}

export const generarProforma = webMethod(Permissions.Anyone,
  async ({ contactId, email, contactName, contactPhone, empresa, direccion, nif,
           titulo, partidas, descuento, descuentoGeneralPct, notas, validezDias,
           presupuestoOrigenId }) => {
    try {
      if (!partidas || partidas.length === 0) return { ok: false, error: 'NO_ITEMS' };

      const soloPartidas = (partidas || []).filter(p => p.tipo !== 'imagen');
      let sumaBruta = 0, sumaDesc = 0;
      soloPartidas.forEach(p => {
        const cant = Number(p.cantidad || 1);
        const precio = Number(p.precio || 0);
        const dtoPct = Number(p.descuentoPct || 0);
        sumaBruta += precio * cant;
        sumaDesc += (precio * dtoPct / 100) * cant;
      });
      const subtotal = Math.max(0, sumaBruta - sumaDesc);
      const descGenPct = Number(descuentoGeneralPct || 0);
      const descGenEur = subtotal * descGenPct / 100;
      const baseNeta = Math.max(0, subtotal - descGenEur);
      const totalConIVA = Math.round(baseNeta * 1.21 * 100) / 100;

      const idProforma = await generarIdProforma();
      const now = new Date();
      const dueDate = new Date(now); dueDate.setDate(dueDate.getDate() + (validezDias || 30));

      const nameParts = (contactName || '').split(' ');
      const firstName = nameParts[0] || '';
      const lastName = nameParts.slice(1).join(' ') || '';

      const registro = {
        title: titulo || `Proforma ${now.toLocaleDateString('es-ES')}`,
        tipoDocumento: 'Proforma',
        idProforma,
        contactId: contactId || '',
        contactName: `${firstName} ${lastName}`.trim(),
        contactEmail: email || '',
        contactPhone: contactPhone || '',
        company: empresa || '',
        nif: nif || '',
        totalWithoutVat: Math.round(baseNeta * 100) / 100,
        totalWithVat: totalConIVA,
        discount: Number(descuento || 0),
        status: 'Borrador',
        creationDate: now,
        validityDate: dueDate,
        notes: notas || '',
        items: JSON.stringify(partidas),
        presupuestoOrigenId: presupuestoOrigenId || ''
      };

      const saved = await wixData.insert(COL_BUDGETS, registro, { suppressAuth: true });

      if (presupuestoOrigenId) {
        try {
          const pres = await wixData.get(COL_BUDGETS, presupuestoOrigenId, { suppressAuth: true });
          if (pres) {
            pres.idProforma = idProforma;
            await wixData.update(COL_BUDGETS, pres, { suppressAuth: true });
          }
        } catch (e) { }
      }

      return { ok: true, idProforma, cmsId: saved._id, totalConIVA };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

export const listarProformas = webMethod(Permissions.Anyone,
  async ({ estado, busqueda } = {}) => {
    try {
      let q = wixData.query(COL_BUDGETS).eq('tipoDocumento', 'Proforma');
      if (estado && estado !== 'todos') q = q.eq('status', estado);
      if (busqueda) q = q.contains('contactName', busqueda);
      const r = await q.descending('_createdDate').limit(100).find({ suppressAuth: true });
      const proformas = r.items.map(i => ({
        _id: i._id,
        idProforma: i.idProforma || '',
        titulo: i.title || '',
        contactName: i.contactName || '',
        empresa: i.company || '',
        totalConIva: i.totalWithVat || 0,
        estado: i.status || 'Borrador',
        fechaCreacion: i._createdDate,
        presupuestoOrigenId: i.presupuestoOrigenId || ''
      }));
      return { ok: true, proformas };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }
);
