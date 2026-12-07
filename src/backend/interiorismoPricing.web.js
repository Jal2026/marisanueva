// =====================================================
// BACKEND interiorismoPricing.web.js v1.1
// Estudio de Interiorismo Marisa Gutiérrez
// =====================================================
// CRUD completo para colección InteriorismoPricing
// Independiente de marisaBilling.web.js
// Field keys CMS: keyTipotitle, tipoCalculo, m2Desde,
//   m2Hasta, precioFijo, precioPorM2, minimoFacturable,
//   orden, activo
// Valores tipoCalculo en CMS: 'tramo', 'm2', 'presupuesto'
// =====================================================

import { Permissions, webMethod } from 'wix-web-module';
import wixData from 'wix-data';

const TAG = '[InteriorismoPricing]';
const COL = 'InteriorismoPricing';

// ═══════════════════════════════════════════════════════════════
// OBTENER TARIFAS (READ)
// ═══════════════════════════════════════════════════════════════

export const obtenerTarifas = webMethod(Permissions.Anyone, async () => {
  try {
    const res = await wixData.query(COL)
      .ascending('orden')
      .limit(50)
      .find({ suppressAuth: true });

    const tramos = res.items.map(item => ({
      _id: item._id,
      title: item.keyTipotitle || '',
      tipoCalculo: item.tipoCalculo || '',
      m2Desde: item.m2Desde || 0,
      m2Hasta: item.m2Hasta || null,
      precioFijo: item.precioFijo || 0,
      precioPorM2: item.precioPorM2 || 0,
      minimoFacturable: item.minimoFacturable || 0,
      orden: item.orden || 0,
      activo: item.activo !== false
    }));

    console.log(`${TAG} ${tramos.length} tramos cargados`);
    return { ok: true, tramos };
  } catch (err) {
    console.error(`${TAG} Error obtenerTarifas:`, err);
    return { ok: false, error: err.message };
  }
});

// ═══════════════════════════════════════════════════════════════
// GUARDAR TARIFA (CREATE / UPDATE)
// ═══════════════════════════════════════════════════════════════

export const guardarTarifa = webMethod(Permissions.Anyone, async (tarifa) => {
  try {
    const isNew = !tarifa._id;
    const item = {
      keyTipotitle: tarifa.title || '',
      tipoCalculo: tarifa.tipoCalculo || 'tramo',
      m2Desde: Number(tarifa.m2Desde || 0),
      m2Hasta: tarifa.m2Hasta !== null && tarifa.m2Hasta !== '' ? Number(tarifa.m2Hasta) : null,
      precioFijo: Number(tarifa.precioFijo || 0),
      precioPorM2: Number(tarifa.precioPorM2 || 0),
      minimoFacturable: Number(tarifa.minimoFacturable || 0),
      orden: Number(tarifa.orden || 0),
      activo: tarifa.activo !== false
    };

    let saved;
    if (isNew) {
      saved = await wixData.insert(COL, item, { suppressAuth: true });
      console.log(`${TAG} ✅ Tramo creado: ${saved._id}`);
    } else {
      item._id = tarifa._id;
      saved = await wixData.update(COL, item, { suppressAuth: true });
      console.log(`${TAG} ✅ Tramo actualizado: ${saved._id}`);
    }

    return { ok: true, item: saved };
  } catch (err) {
    console.error(`${TAG} Error guardarTarifa:`, err);
    return { ok: false, error: err.message };
  }
});

// ═══════════════════════════════════════════════════════════════
// BORRAR TARIFA (DELETE)
// ═══════════════════════════════════════════════════════════════

export const borrarTarifa = webMethod(Permissions.Anyone, async ({ itemId }) => {
  try {
    await wixData.remove(COL, itemId, { suppressAuth: true });
    console.log(`${TAG} ✅ Tramo borrado: ${itemId}`);
    return { ok: true };
  } catch (err) {
    console.error(`${TAG} Error borrarTarifa:`, err);
    return { ok: false, error: err.message };
  }
});