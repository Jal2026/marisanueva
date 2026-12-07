// =====================================================
// PAGE CODE — Backoffice | Presupuestos Proveedores
// Página: Backoffice | Presupuestos Proveedores
// Widget: #htmlProveedores
// Backend: supplierQuotes.web.js
// =====================================================

import {
  guardarPresupuestoProveedor, listarPresupuestosProveedor,
  obtenerPresupuestoProveedor, borrarPresupuestoProveedor,
  actualizarEstadoProveedor, actualizarPresupuestoProveedor,
  obtenerPartidasProveedorParaPresupuesto
} from 'backend/supplierQuotes.web';

const TAG = '[Proveedores]';

function send(type, data = {}) {
  $w('#htmlProveedores').postMessage({ type, ...data });
}

$w.onReady(function () {

  $w('#htmlProveedores').onMessage(async (event) => {
    try {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ready') { console.log(`${TAG} Widget Proveedores listo`); return; }

      // ─── GUARDAR PRESUPUESTO PROVEEDOR ───
      if (msg.type === 'saveSupplierQuote') {
        console.log(`${TAG} 📦 Guardar presupuesto proveedor`);
        const res = await guardarPresupuestoProveedor({
          proveedor: msg.proveedor,
          presupuesto: msg.presupuesto,
          partidas: msg.partidas
        });
        send(res?.ok ? 'supplierQuoteSaved' : 'supplierQuoteError', { payload: res });
        return;
      }

      // ─── LISTAR PRESUPUESTOS PROVEEDOR ───
      if (msg.type === 'listSupplierQuotes') {
        const res = await listarPresupuestosProveedor({
          filtroEstado: msg.filtroEstado || '',
          filtroNombre: msg.filtroNombre || ''
        });
        send(res?.ok ? 'supplierQuotesList' : 'supplierQuoteError', { payload: res });
        return;
      }

      // ─── OBTENER PRESUPUESTO PROVEEDOR ───
      if (msg.type === 'getSupplierQuote') {
        const res = await obtenerPresupuestoProveedor({ cmsId: msg.cmsId });
        send(res?.ok ? 'supplierQuoteLoaded' : 'supplierQuoteError', { payload: res });
        return;
      }

      // ─── ACTUALIZAR PRESUPUESTO PROVEEDOR (editar) ───
      if (msg.type === 'updateSupplierQuote') {
        console.log(`${TAG} ✏️ Actualizar presupuesto proveedor: ${msg.cmsId}`);
        const res = await actualizarPresupuestoProveedor({
          cmsId: msg.cmsId,
          proveedor: msg.proveedor,
          presupuesto: msg.presupuesto,
          partidas: msg.partidas
        });
        send(res?.ok ? 'supplierQuoteUpdated' : 'supplierQuoteError', { payload: res });
        return;
      }

      // ─── BORRAR PRESUPUESTO PROVEEDOR ───
      if (msg.type === 'deleteSupplierQuote') {
        const res = await borrarPresupuestoProveedor({ cmsId: msg.cmsId });
        send(res?.ok ? 'supplierQuoteDeleted' : 'supplierQuoteError', { payload: res });
        return;
      }

      // ─── ACTUALIZAR ESTADO ───
      if (msg.type === 'updateSupplierStatus') {
        const res = await actualizarEstadoProveedor({
          cmsId: msg.cmsId,
          nuevoEstado: msg.nuevoEstado
        });
        send(res?.ok ? 'supplierStatusUpdated' : 'supplierQuoteError', { payload: res });
        return;
      }

      // ─── OBTENER PARTIDAS CON MARGEN ───
      if (msg.type === 'getSupplierItemsForQuote') {
        const res = await obtenerPartidasProveedorParaPresupuesto({
          cmsId: msg.cmsId,
          margenPct: msg.margenPct || 0
        });
        send(res?.ok ? 'supplierItemsReady' : 'supplierQuoteError', { payload: res });
        return;
      }

      console.warn(`${TAG} ⚠️ Tipo desconocido: ${msg.type}`);

    } catch (error) {
      console.error(`${TAG} ❌ Error:`, error);
      send('supplierQuoteError', { payload: { error: error.message } });
    }
  });

  console.log(`${TAG} ✅ v1.0 listo`);

});
