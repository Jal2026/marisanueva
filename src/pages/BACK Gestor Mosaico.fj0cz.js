// =====================================================
// PAGE CODE — BACK Gestor Mosaico v1.1.0 — 28/11/2026
// Gestor del mosaico → custom element mg-gestor v1.1.0
// v1.1.0: descripciones de foto y de trabajo (atributo proyectos)
// -----------------------------------------------------
// Archivo:   src/pages/BACK Gestor Mosaico.fj0cz.js
// Elemento:  Custom Element · ID: gestor · Tag: mg-gestor
//            Source: Velo file → public/custom-elements/mg-gestor.js
// Backend:   backend/mosaicoGestor.web.js (miembros con sesión; página restringida por rol)
// Datos:     CMS "Trabajos Web v3" (TrabajosWebV3) y "Trabajos Web v3 — Proyectos" (TrabajosWebV3Proyectos)
// =====================================================

import { obtenerFotos, obtenerProyectos, guardarCambios } from 'backend/mosaicoGestor.web';

const TAG = '[BACK Gestor Mosaico v1.1.0]';
const EL = '#gestor';

$w.onReady(async function () {
  const el = $w(EL);

  el.on('mgGuardar', async (event) => {
    const cambios = (event.detail && event.detail.cambios) || [];
    const proyectos = (event.detail && Array.isArray(event.detail.proyectos)) ? event.detail.proyectos : null;
    try {
      const r = await guardarCambios(cambios, proyectos);
      await cargar(el);
      const partes = [];
      if (r.actualizadas) partes.push(`${r.actualizadas} foto${r.actualizadas === 1 ? '' : 's'} actualizada${r.actualizadas === 1 ? '' : 's'}`);
      if (r.proyectos) partes.push(`${r.proyectos} descripción${r.proyectos === 1 ? '' : 'es'} de trabajo`);
      estado(el, 'ok', `Guardado: ${partes.join(' · ') || 'sin cambios'}.`);
    } catch (err) {
      console.error(TAG, 'Error guardando:', err);
      estado(el, 'error', `No se ha guardado: ${(err && err.message) || err}`);
    }
  });

  el.on('mgRecargar', async () => {
    await cargar(el);
    estado(el, 'info', 'Datos recargados.');
  });

  await cargar(el);
});

async function cargar(el) {
  try {
    const [fotos, proyectos] = await Promise.all([obtenerFotos(), obtenerProyectos()]);
    el.setAttribute('proyectos', JSON.stringify(proyectos));
    el.setAttribute('fotos', JSON.stringify(fotos));
  } catch (err) {
    console.error(TAG, 'Error cargando fotos:', err);
    estado(el, 'error', 'No se pudieron cargar las fotos. Entra con un miembro que tenga el rol del gestor.');
  }
}

// t fuerza el cambio de atributo aunque el mensaje se repita
function estado(el, tipo, texto) {
  el.setAttribute('estado', JSON.stringify({ tipo, texto, t: Date.now() }));
}
