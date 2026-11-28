/* =====================================================================
   mosaicoGestor.web.js — v1.0.1 — 28/11/2026
   Backend del gestor del mosaico (custom element mg-gestor)
   ---------------------------------------------------------------------
   Wix:        backend/mosaicoGestor.web.js
   Colección:  "Trabajos Web v3" (TrabajosWebV3) — una ficha por foto
               numero (texto) · imagen (imagen) · trabajo (texto)
               top25 (booleano) · ordenTop (número) · archivoOriginal (texto)
   Permisos:   miembros con sesión iniciada (Permissions.SiteMember); la página está restringida a miembros con rol
   ---------------------------------------------------------------------
   obtenerFotos()            → [{ _id, numero, imagen, trabajo, top25, ordenTop }]
   guardarCambios(cambios)   cambios = [{ _id, trabajo, top25, ordenTop }]
                             → { actualizadas, top }
   ===================================================================== */

import { Permissions, webMethod } from 'wix-web-module';
import wixData from 'wix-data';

const COL = 'TrabajosWebV3';
const MAX_TOP = 25;
const SIN_CLASIFICAR = 'SIN CLASIFICAR';
const OPC = { suppressAuth: true };

async function todas() {
  let res = await wixData.query(COL).ascending('numero').limit(1000).find(OPC);
  const out = res.items.slice();
  while (res.hasNext()) {
    res = await res.next();
    out.push(...res.items);
  }
  return out;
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
    ordenTop: typeof i.ordenTop === 'number' ? i.ordenTop : null
  }));
});

export const guardarCambios = webMethod(Permissions.SiteMember, async (cambios) => {
  if (!Array.isArray(cambios) || cambios.length === 0) {
    return { actualizadas: 0, top: null };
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
  return { actualizadas, top };
});
