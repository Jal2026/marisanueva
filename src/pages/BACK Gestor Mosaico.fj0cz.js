// =====================================================
// PAGE CODE — BACK Gestor Mosaico v1.0.0 — 28/11/2026
// Gestor del mosaico → custom element mg-gestor v1.0.0
// -----------------------------------------------------
// Archivo:   src/pages/BACK Gestor Mosaico.fj0cz.js
// Elemento:  Custom Element · ID: gestor · Tag: mg-gestor
//            Source: Velo file → public/custom-elements/mg-gestor.js
// Backend:   backend/mosaicoGestor.web.js (solo administradores)
// Datos:     CMS "Trabajos Web v3" (TrabajosWebV3)
// =====================================================

import { obtenerFotos, guardarCambios } from 'backend/mosaicoGestor.web';

const TAG = '[BACK Gestor Mosaico v1.0.0]';
const EL = '#gestor';

$w.onReady(async function () {
  const el = $w(EL);

  el.on('mgGuardar', async (event) => {
    const cambios = (event.detail && event.detail.cambios) || [];
    try {
      const r = await guardarCambios(cambios);
      await cargar(el);
      estado(el, 'ok', `Guardado: ${r.actualizadas} foto${r.actualizadas === 1 ? '' : 's'} actualizada${r.actualizadas === 1 ? '' : 's'}.`);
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
    const fotos = await obtenerFotos();
    el.setAttribute('fotos', JSON.stringify(fotos));
  } catch (err) {
    console.error(TAG, 'Error cargando fotos:', err);
    estado(el, 'error', 'No se pudieron cargar las fotos. Entra con una cuenta de administrador del sitio.');
  }
}

// t fuerza el cambio de atributo aunque el mensaje se repita
function estado(el, tipo, texto) {
  el.setAttribute('estado', JSON.stringify({ tipo, texto, t: Date.now() }));
}
