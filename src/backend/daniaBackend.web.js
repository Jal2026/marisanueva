// =====================================================
// DANIA — Backend Principal (Wix Velo)
// =====================================================
// Archivo: backend/daniaBackend.web.js
// Version: 1.1.0 — Field IDs corregidos
// Secret: DANIA_API_KEY (Wix Secrets Manager)
//
// Colecciones CMS:
//   DaniaConfig, UserSessions, DaniaMessages
//   (lectura) Budgets, SupplierQuotes, InteriorismoPricing
// =====================================================
import { webMethod, Permissions } from 'wix-web-module';
import { fetch } from 'wix-fetch';
import wixData from 'wix-data';
import { contacts } from 'wix-crm-backend';
import { elevate } from 'wix-auth';
import { getSecret } from 'wix-secrets-backend';

const TAG = '[DANIA v1.1]';
const AUTH = { suppressAuth: true };

// =====================================================
// HELPERS — Config
// =====================================================
async function getActiveConfig() {
  const result = await wixData.query('DaniaConfig')
    .eq('estado', 'publicado')
    .descending('fechaPublicacion')
    .limit(1)
    .find(AUTH);
  return result.items.length > 0 ? result.items[0] : null;
}

// =====================================================
// HELPERS — Datos de negocio
// =====================================================
async function getContactos() {
  try {
    const elevatedQuery = elevate(contacts.queryContacts);
    const result = await elevatedQuery().limit(200).find();
    return (result.items || []).map(function(c) {
      var info = c.info || {};
      var name = '';
      if (info.name) name = ((info.name.first || '') + ' ' + (info.name.last || '')).trim();
      var email = (info.emails && info.emails.length > 0) ? info.emails[0].email : '';
      var phone = (info.phones && info.phones.length > 0) ? info.phones[0].phone : '';
      var empresa = info.company || '';
      var nif = (info.extendedFields && info.extendedFields['invoices.vatId']) || '';
      return { nombre: name, email: email, telefono: phone, empresa: empresa, nif: nif };
    });
  } catch (e) {
    console.error(TAG + ' Error contactos:', e.message);
    return [];
  }
}

async function getPresupuestos() {
  try {
    const result = await wixData.query('Budgets')
      .ne('tipoDocumento', 'Proforma')
      .descending('creationDate')
      .limit(200)
      .find(AUTH);
    return (result.items || []).map(function(b) {
      var partidas = [];
      try { partidas = typeof b.items === 'string' ? JSON.parse(b.items) : (b.items || []); } catch (e) { }
      return {
        id: b._id, titulo: b.title || '', idPresupuesto: b.idpresupuesto || '',
        version: b.versin || 1,
        cliente: b.contactName || '', empresa: b.company || '', email: b.contactEmail || '',
        estado: b.status || '', totalSinIva: b.totalWithoutVat || 0, totalConIva: b.totalWithVat || 0,
        descuento: b.discount || 0, descuentoPct: b.discountPct || 0,
        fechaCreacion: b.creationDate || b._createdDate,
        fechaValidez: b.validityDate || '', notas: b.notes || '',
        numPartidas: partidas.length, partidas: partidas
      };
    });
  } catch (e) {
    console.error(TAG + ' Error presupuestos:', e.message);
    return [];
  }
}

async function getProformas() {
  try {
    const result = await wixData.query('Budgets')
      .eq('tipoDocumento', 'Proforma')
      .descending('_createdDate')
      .limit(200)
      .find(AUTH);
    return (result.items || []).map(function(b) {
      var partidas = [];
      try { partidas = typeof b.items === 'string' ? JSON.parse(b.items) : (b.items || []); } catch (e) { }
      return {
        id: b._id, titulo: b.title || '', idProforma: b.idProforma || '',
        cliente: b.contactName || '', empresa: b.company || '',
        estado: b.status || '', totalSinIva: b.totalWithoutVat || 0, totalConIva: b.totalWithVat || 0,
        fechaCreacion: b._createdDate,
        numPartidas: partidas.length, partidas: partidas,
        presupuestoOrigenId: b.presupuestoOrigenId || ''
      };
    });
  } catch (e) {
    console.error(TAG + ' Error proformas:', e.message);
    return [];
  }
}

async function getPresupuestosProveedores() {
  try {
    const result = await wixData.query('SupplierQuotes')
      .descending('date')
      .limit(200)
      .find(AUTH);
    return (result.items || []).map(function(q) {
      var partidas = [];
      try { partidas = typeof q.items === 'string' ? JSON.parse(q.items) : (q.items || []); } catch (e) { }
      return {
        id: q._id, supplierId: q.supplierId || '', proveedor: q.supplierName || '',
        cif: q.supplierCif || '', telefono: q.supplierPhone || '', email: q.supplierEmail || '',
        contacto: q.supplierContact || '', referencia: q.quoteRef || '',
        estado: q.status || '', totalBase: q.totalBase || 0, totalIva: q.totalIva || 0,
        totalFinal: q.totalFina || 0,
        fecha: q.date || q._createdDate,
        usedInQuotes: q.usedInQuotes || '',
        numPartidas: partidas.length, partidas: partidas
      };
    });
  } catch (e) {
    console.error(TAG + ' Error proveedores:', e.message);
    return [];
  }
}

async function getTarifasInteriorismo() {
  try {
    const result = await wixData.query('InteriorismoPricing')
      .eq('activo', true)
      .ascending('orden')
      .find(AUTH);
    return (result.items || []).map(function(t) {
      return {
        tipo: t.tipoCalculo || '', m2Desde: t.m2Desde || 0, m2Hasta: t.m2Hasta || 0,
        precioFijo: t.precioFijo || 0, descripcion: t.title || ''
      };
    });
  } catch (e) {
    console.error(TAG + ' Error tarifas:', e.message);
    return [];
  }
}

// =====================================================
// HELPERS — Contexto de datos
// =====================================================
async function buildDataContext() {
  const contactos = await getContactos();
  const presupuestos = await getPresupuestos();
  const proformas = await getProformas();
  const proveedores = await getPresupuestosProveedores();
  const tarifas = await getTarifasInteriorismo();

  var ctx = '\n\n=== DATOS DEL NEGOCIO (en tiempo real) ===\n';

  ctx += '\n--- CONTACTOS (' + contactos.length + ') ---\n';
  for (var i = 0; i < contactos.length; i++) {
    var c = contactos[i];
    if (!c.nombre && !c.empresa) continue;
    ctx += (c.nombre || '(sin nombre)');
    if (c.empresa) ctx += ' | Empresa: ' + c.empresa;
    if (c.email) ctx += ' | Email: ' + c.email;
    if (c.telefono) ctx += ' | Tel: ' + c.telefono;
    if (c.nif) ctx += ' | NIF: ' + c.nif;
    ctx += '\n';
  }

  ctx += '\n--- PRESUPUESTOS A CLIENTES (' + presupuestos.length + ') ---\n';
  for (var i = 0; i < presupuestos.length; i++) {
    var p = presupuestos[i];
    ctx += (p.idPresupuesto || p.id) + ' v' + p.version + ' | ' + p.titulo + ' | Cliente: ' + p.cliente;
    if (p.empresa) ctx += ' (' + p.empresa + ')';
    ctx += ' | Estado: ' + p.estado + ' | Base: ' + p.totalSinIva + '\u20ac | Total: ' + p.totalConIva + '\u20ac';
    if (p.descuentoPct) ctx += ' | Dto: ' + p.descuentoPct + '%';
    ctx += ' | Fecha: ' + (p.fechaCreacion ? new Date(p.fechaCreacion).toLocaleDateString('es-ES') : '');
    ctx += ' | Partidas: ' + p.numPartidas;
    ctx += '\n';
    if (p.partidas && p.partidas.length > 0) {
      for (var j = 0; j < p.partidas.length; j++) {
        var pt = p.partidas[j];
        ctx += '  \u2192 ' + (pt.concepto || '') + ': ' + (pt.descripcion || '').substring(0, 80);
        ctx += ' | Cant: ' + (pt.cantidad || 1) + ' | Precio: ' + (pt.precio || pt.precioUnitario || 0) + '\u20ac';
        if (pt.descuentoPct) ctx += ' | Dto: ' + pt.descuentoPct + '%';
        ctx += '\n';
      }
    }
  }

  ctx += '\n--- PROFORMAS (' + proformas.length + ') ---\n';
  for (var i = 0; i < proformas.length; i++) {
    var f = proformas[i];
    ctx += (f.idProforma || f.id) + ' | ' + f.titulo + ' | Cliente: ' + f.cliente;
    if (f.empresa) ctx += ' (' + f.empresa + ')';
    ctx += ' | Estado: ' + f.estado + ' | Total: ' + f.totalConIva + '\u20ac';
    ctx += ' | Fecha: ' + (f.fechaCreacion ? new Date(f.fechaCreacion).toLocaleDateString('es-ES') : '');
    ctx += ' | Partidas: ' + f.numPartidas;
    if (f.presupuestoOrigenId) ctx += ' | Origen: ' + f.presupuestoOrigenId;
    ctx += '\n';
    if (f.partidas && f.partidas.length > 0) {
      for (var j = 0; j < f.partidas.length; j++) {
        var pt = f.partidas[j];
        ctx += '  \u2192 ' + (pt.concepto || '') + ': ' + (pt.descripcion || '').substring(0, 80);
        ctx += ' | Cant: ' + (pt.cantidad || 1) + ' | Precio: ' + (pt.precio || pt.precioUnitario || 0) + '\u20ac';
        ctx += '\n';
      }
    }
  }

  ctx += '\n--- PRESUPUESTOS DE PROVEEDORES (' + proveedores.length + ') ---\n';
  for (var i = 0; i < proveedores.length; i++) {
    var q = proveedores[i];
    ctx += q.supplierId + ' | ' + q.proveedor;
    if (q.cif) ctx += ' | CIF: ' + q.cif;
    ctx += ' | Estado: ' + q.estado + ' | Base: ' + q.totalBase + '\u20ac | Total: ' + q.totalFinal + '\u20ac';
    ctx += ' | Fecha: ' + (q.fecha ? new Date(q.fecha).toLocaleDateString('es-ES') : '');
    if (q.referencia) ctx += ' | Ref: ' + q.referencia;
    ctx += ' | Partidas: ' + q.numPartidas;
    ctx += '\n';
    if (q.partidas && q.partidas.length > 0) {
      for (var j = 0; j < q.partidas.length; j++) {
        var pt = q.partidas[j];
        ctx += '  \u2192 ' + (pt.concepto || '') + ': ' + (pt.descripcion || '').substring(0, 80);
        ctx += ' | Cant: ' + (pt.cantidad || 1) + ' | Precio: ' + (pt.precioUnitario || 0) + '\u20ac';
        if (pt.descuento) ctx += ' | Dto: ' + pt.descuento + '%';
        ctx += '\n';
      }
    }
  }

  ctx += '\n--- TARIFAS INTERIORISMO (' + tarifas.length + ' tramos activos) ---\n';
  for (var i = 0; i < tarifas.length; i++) {
    var t = tarifas[i];
    ctx += t.descripcion + ' | Tipo: ' + t.tipo + ' | ' + t.m2Desde + '-' + t.m2Hasta + ' m\u00b2 | Precio: ' + t.precioFijo + '\u20ac\n';
  }

  ctx += '\n=== FIN DATOS ===';
  return ctx;
}

// =====================================================
// HELPERS — System prompt
// =====================================================
function buildSystemPrompt(config, dataContext) {
  var prompt = config.promptBase || '';

  var tones = {
    'formal': '\nTONO: Formal y profesional.',
    'pedag\u00f3gico': '\nTONO: Cercano y claro, con ejemplos cuando sea \u00fatil.',
    't\u00e9cnico': '\nTONO: T\u00e9cnico y directo.'
  };
  prompt += tones[config.tono] || tones['formal'];

  var details = {
    'breve': '\nNIVEL DE DETALLE: Respuestas breves y directas, m\u00e1ximo 150 palabras.',
    'medio': '\nNIVEL DE DETALLE: Respuestas de extensi\u00f3n media, 200-350 palabras.',
    'extenso': '\nNIVEL DE DETALLE: Respuestas extensas y detalladas, hasta 500 palabras.'
  };
  prompt += details[config.nivelDetalle] || details['medio'];

  var langs = {
    'es': '\nIDIOMA: Responde siempre en espa\u00f1ol.',
    'en': '\nIDIOMA: Responde siempre en ingl\u00e9s.',
    'biling\u00fce': '\nIDIOMA: Responde en espa\u00f1ol con t\u00e9rminos t\u00e9cnicos en ingl\u00e9s entre par\u00e9ntesis.'
  };
  prompt += langs[config.idiomaSalida] || langs['es'];

  if (config.grSinAsesoria) prompt += '\nGUARDRAIL: No das asesor\u00eda legal ni fiscal. Solo informaci\u00f3n basada en los datos del negocio.';
  if (config.grCitarFuentes) prompt += '\nGUARDRAIL: Indica siempre de qu\u00e9 colecci\u00f3n de datos proviene la informaci\u00f3n (Presupuestos, Proveedores, Contactos, etc.).';
  if (config.grDisclaimer) prompt += '\nGUARDRAIL: Recuerda que los datos son en tiempo real pero pueden haber sido actualizados recientemente.';
  if (config.grAnonimizar) prompt += '\nGUARDRAIL: No compartas datos sensibles de clientes fuera de contexto.';

  if (config.instruccionesExtra && config.instruccionesExtra.trim()) {
    prompt += '\n\nINSTRUCCIONES ADICIONALES:\n' + config.instruccionesExtra.trim();
  }

  prompt += dataContext;

  prompt += '\n\nBasas tus respuestas en los datos reales del negocio proporcionados arriba. Si la pregunta no tiene relaci\u00f3n con los datos disponibles, responde con normalidad usando tu conocimiento general, pero siempre manteniendo el tono y las instrucciones definidas.';
  prompt += '\n\nFORMATO: Usa HTML b\u00e1sico (<p>, <strong>, <em>) para estructurar la respuesta.';

  return prompt;
}

// =====================================================
// HELPERS — Anthropic API
// =====================================================
async function callAnthropic(systemPrompt, messages) {
  var apiKey = await getSecret('DANIA_API_KEY');
  var response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 1000,
      system: systemPrompt,
      messages: messages
    })
  });
  return await response.json();
}

// =====================================================
// HELPERS — Sesiones y mensajes
// =====================================================
async function getConversationHistory(sessionId) {
  const result = await wixData.query('DaniaMessages')
    .eq('sesionRef', sessionId)
    .ascending('orden')
    .limit(50)
    .find(AUTH);
  return (result.items || []).map(function(m) {
    return { role: m.rol === 'user' ? 'user' : 'assistant', content: m.contenido };
  });
}

async function getMessageCount(sessionId) {
  const result = await wixData.query('DaniaMessages')
    .eq('sesionRef', sessionId)
    .limit(1)
    .find(AUTH);
  return result.totalCount || 0;
}

function parseSources(text) {
  var match = text.match(/\[FUENTES:\s*(.+?)\]/m);
  if (!match) return '';
  return match[1].split('|').map(function(s) { return s.trim(); }).join(' | ');
}

// =====================================================
// 1. CHAT DANIA
// =====================================================
export const chatDania = webMethod(Permissions.Anyone, async ({ message, sessionId, userId, userName }) => {
  var startTime = Date.now();
  try {
    if (!message) return { ok: false, error: 'message requerido' };

    var config = await getActiveConfig();
    if (!config) return { ok: false, error: 'No hay configuraci\u00f3n publicada en DaniaConfig' };

    var dataContext = await buildDataContext();
    var systemPrompt = buildSystemPrompt(config, dataContext);

    var history = [];
    if (sessionId) history = await getConversationHistory(sessionId);
    history.push({ role: 'user', content: message });

    console.log(TAG + ' Chat: ' + message.substring(0, 60) + ' | Prompt: ' + systemPrompt.length + ' chars');
    var data = await callAnthropic(systemPrompt, history);
    var aiText = (data.content && data.content[0] && data.content[0].text) ? data.content[0].text : 'No se pudo generar respuesta.';
    var sources = parseSources(aiText);

    var activeSessionId = sessionId;
    var now = new Date();
    if (!activeSessionId) {
      var newSession = await wixData.insert('UserSessions', {
        title: message.substring(0, 50),
        usuarioId: userId || '',
        usuarioNombre: userName || '',
        estado: 'activa',
        fechaCreacion: now,
        fechaActualizacion: now
      }, AUTH);
      activeSessionId = newSession._id;
    } else {
      try {
        var existing = await wixData.get('UserSessions', activeSessionId, AUTH);
        if (existing) { existing.fechaActualizacion = now; await wixData.update('UserSessions', existing, AUTH); }
      } catch (e) { }
    }

    var msgCount = await getMessageCount(activeSessionId);
    await wixData.insert('DaniaMessages', {
      title: message.substring(0, 50),
      sesionRef: activeSessionId,
      rol: 'user',
      contenido: message,
      fuentes: '',
      configSnapshot: '',
      timestamp: now,
      orden: msgCount + 1
    }, AUTH);

    await wixData.insert('DaniaMessages', {
      title: aiText.substring(0, 50),
      sesionRef: activeSessionId,
      rol: 'assistant',
      contenido: aiText,
      fuentes: sources,
      configSnapshot: config.version || '1.0',
      timestamp: new Date(),
      orden: msgCount + 2
    }, AUTH);

    var elapsed = Date.now() - startTime;
    console.log(TAG + ' \u2705 Respuesta en ' + elapsed + 'ms | Sesi\u00f3n: ' + activeSessionId);

    return { ok: true, sessionId: activeSessionId, response: aiText, sources: sources, timeMs: elapsed };
  } catch (err) {
    console.error(TAG + ' \u274c Error chat:', err.message);
    return { ok: false, error: err.message };
  }
});

// =====================================================
// 2. CARGAR MENSAJES
// =====================================================
export const cargarMensajes = webMethod(Permissions.Anyone, async ({ sessionId }) => {
  try {
    if (!sessionId) return { ok: false, error: 'sessionId requerido' };
    var result = await wixData.query('DaniaMessages')
      .eq('sesionRef', sessionId)
      .ascending('orden')
      .limit(100)
      .find(AUTH);
    var messages = (result.items || []).map(function(m) {
      return { rol: m.rol, contenido: m.contenido, fuentes: m.fuentes, timestamp: m.timestamp };
    });
    return { ok: true, messages: messages };
  } catch (err) { return { ok: false, error: err.message, messages: [] }; }
});

// =====================================================
// 3. LISTAR SESIONES
// =====================================================
export const listarSesiones = webMethod(Permissions.Anyone, async ({ userId }) => {
  try {
    var q = wixData.query('UserSessions').eq('estado', 'activa');
    if (userId) q = q.eq('usuarioId', userId);
    var result = await q.descending('fechaActualizacion').limit(20).find(AUTH);
    var sessions = (result.items || []).map(function(s) {
      return { id: s._id, title: s.title, usuarioNombre: s.usuarioNombre, fechaCreacion: s.fechaCreacion, fechaActualizacion: s.fechaActualizacion };
    });
    return { ok: true, sessions: sessions };
  } catch (err) { return { ok: false, error: err.message, sessions: [] }; }
});

// =====================================================
// 4. CARGAR CONFIG
// =====================================================
export const cargarConfigDania = webMethod(Permissions.Anyone, async () => {
  try {
    var config = await getActiveConfig();
    if (!config) return { ok: false, error: 'No hay configuraci\u00f3n publicada', guardrails: [] };

    var guardrails = [];
    if (config.grSinAsesoria) guardrails.push('Sin asesor\u00eda legal/fiscal');
    if (config.grCitarFuentes) guardrails.push('Cita origen de datos');
    if (config.grDisclaimer) guardrails.push('Datos en tiempo real');
    if (config.grAnonimizar) guardrails.push('Datos sensibles protegidos');

    return { ok: true, guardrails: guardrails, version: config.version || '1.0' };
  } catch (err) { return { ok: false, error: err.message, guardrails: [] }; }
});