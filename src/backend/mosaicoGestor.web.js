/* =====================================================================
   mosaicoGestor.web.js — v1.1.0 — 28/11/2026
   Backend del gestor del mosaico (custom element mg-gestor)
   v1.1.0: descripción de cada foto (campo descripcion) y de cada trabajo
           (colección TrabajosWebV3Proyectos); obtenerProyectos()
   ---------------------------------------------------------------------
   Wix:        backend/mosaicoGestor.web.js
   Colección:  "Trabajos Web v3" (TrabajosWebV3) — una ficha por foto
               numero (texto) · imagen (imagen) · trabajo (texto)
               top25 (booleano) · ordenTop (número) · archivoOriginal (texto)
               descripcion (texto)
               "Trabajos Web v3 — Proyectos" (TrabajosWebV3Proyectos) — una ficha por trabajo
               trabajo (texto) · descripcion (texto)
   Permisos:   miembros con sesión iniciada (Permissions.SiteMember); la página está restringida a miembros con rol
   ---------------------------------------------------------------------
   obtenerFotos()            → [{ _id, numero, imagen, trabajo, top25, ordenTop, descripcion }]
   obtenerProyectos()        → [{ trabajo, descripcion }]
   guardarCambios(cambios, proyectos)
                             cambios   = [{ _id, trabajo, top25, ordenTop, descripcion }]
                             proyectos = [{ trabajo, descripcion }] lista completa o null (no tocar)
                             → { actualizadas, top, proyectos }
   ===================================================================== */

import { Permissions, webMethod } from 'wix-web-module';
import wixData from 'wix-data';

const COL = 'TrabajosWebV3';
const COL_PROY = 'TrabajosWebV3Proyectos';
const MAX_TOP = 25;
const SIN_CLASIFICAR = 'SIN CLASIFICAR';
const OPC = { suppressAuth: true };

async function todas(col = COL, orden = 'numero') {
  let res = await wixData.query(col).ascending(orden).limit(1000).find(OPC);
  const out = res.items.slice();
  while (res.hasNext()) {
    res = await res.next();
    out.push(...res.items);
  }
  return out;
}

function texto(v) {
  return typeof v === 'string' ? v.trim() : '';
}

function nombreTrabajo(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  return s || SIN_CLASIFICAR;
}

export const obtenerFotos = webMethod(Permissions.SiteMember, async () => {
  const items = await todas();
  return items.map(i => ({
    _id: i._id,
    numero: typeof i.numero === 'string' ? i.numero : String(i.numero || ''),
    imagen: i.imagen || '',
    trabajo: nombreTrabajo(i.trabajo),
    top25: i.top25 === true,
    ordenTop: typeof i.ordenTop === 'number' ? i.ordenTop : null,
    descripcion: texto(i.descripcion)
  }));
});

export const obtenerProyectos = webMethod(Permissions.SiteMember, async () => {
  const items = await todas(COL_PROY, 'trabajo');
  return items
    .map(i => ({ trabajo: texto(i.trabajo), descripcion: texto(i.descripcion) }))
    .filter(p => p.trabajo && p.trabajo !== SIN_CLASIFICAR);
});

// Deja la colección de proyectos igual que la lista recibida (una ficha por trabajo con descripción)
async function sincronizarProyectos(proyectos) {
  const deseado = new Map();
  for (const p of proyectos) {
    const t = texto(p && p.trabajo);
    const d = texto(p && p.descripcion);
    if (t && t !== SIN_CLASIFICAR && d) deseado.set(t, d);
  }
  const actuales = await todas(COL_PROY, 'trabajo');
  const porTrabajo = new Map(actuales.map(i => [texto(i.trabajo), i]));
  const insertar = [], actualizar = [], borrar = [];
  deseado.forEach((d, t) => {
    const i = porTrabajo.get(t);
    if (!i) insertar.push({ trabajo: t, descripcion: d });
    else if (texto(i.descripcion) !== d) actualizar.push({ ...i, descripcion: d });
  });
  actuales.forEach(i => { if (!deseado.has(texto(i.trabajo))) borrar.push(i._id); });
  if (insertar.length) await wixData.bulkInsert(COL_PROY, insertar, OPC);
  if (actualizar.length) await wixData.bulkUpdate(COL_PROY, actualizar, OPC);
  if (borrar.length) await wixData.bulkRemove(COL_PROY, borrar, OPC);
  return insertar.length + actualizar.length + borrar.length;
}

export const guardarCambios = webMethod(Permissions.SiteMember, async (cambios, proyectos) => {
  const nProy = Array.isArray(proyectos) ? await sincronizarProyectos(proyectos) : 0;
  if (!Array.isArray(cambios) || cambios.length === 0) {
    return { actualizadas: 0, top: null, proyectos: nProy };
  }

  const items = await todas();
  const porId = new Map(items.map(i => [i._id, i]));
  const tocadas = new Map();

  for (const c of cambios) {
    const actual = c && porId.get(c._id);
    if (!actual) throw new Error(`Foto no encontrada: ${c && c._id}`);
    const nuevo = { ...actual };
    if (typeof c.trabajo === 'string') nuevo.trabajo = nombreTrabajo(c.trabajo);
    if (typeof c.top25 === 'boolean') nuevo.top25 = c.top25;
    if (typeof c.descripcion === 'string') nuevo.descripcion = c.descripcion.trim();
    if (nuevo.top25 === true) {
      if (Number.isFinite(c.ordenTop)) nuevo.ordenTop = c.ordenTop;
    } else {
      nuevo.ordenTop = null;
    }
    porId.set(actual._id, nuevo);
    tocadas.set(actual._id, nuevo);
  }

  const top = [...porId.values()].filter(i => i.top25 === true).length;
  if (top > MAX_TOP) {
    throw new Error(`El Top admite ${MAX_TOP} fotos y quedarían ${top}. No se ha guardado nada.`);
  }

  const lista = [...tocadas.values()];
  let actualizadas = 0;
  for (let i = 0; i < lista.length; i += 1000) {
    const r = await wixData.bulkUpdate(COL, lista.slice(i, i + 1000), OPC);
    actualizadas += r.updated || 0;
    if (Array.isArray(r.errors) && r.errors.length) {
      throw new Error(`${r.errors.length} fotos no se pudieron guardar (${actualizadas} sí).`);
    }
  }
  return { actualizadas, top, proyectos: nProy };
});
