// ═══════════════════════════════════════════════════════════════
// BACKEND supplierQuotes.web.js v1.1
// Estudio de Interiorismo Marisa Gutiérrez
// Presupuestos de proveedores — Archivo independiente
// v1.1: obtenerPartidasProveedorParaPresupuesto graba budgetId
//       en usedInQuotes para vincular proveedor↔cliente
// ═══════════════════════════════════════════════════════════════
// Field keys reales Wix (verificados por test):
//   totalFina (no totalFinal), date (no importDate)
// ═══════════════════════════════════════════════════════════════

import { Permissions, webMethod } from 'wix-web-module';
import wixData from 'wix-data';

const TAG = '[SupplierQuotes v1.1]';
const COL_SUPPLIER = 'SupplierQuotes';

// ═══════════════════════════════════════════════════════════════
// HELPER: Generar ID proveedor auto (PROV-001, PROV-002...)
// ═══════════════════════════════════════════════════════════════

async function generarIdProveedor() {
  const r = await wixData.query(COL_SUPPLIER)
    .descending('date')
    .limit(1)
    .find({ suppressAuth: true });

  if (r.items.length === 0) return 'PROV-001';

  const last = r.items[0].supplierId || 'PROV-000';
  const num = parseInt(last.replace('PROV-', '')) || 0;
  return `PROV-${String(num + 1).padStart(3, '0')}`;
}

// ═══════════════════════════════════════════════════════════════
// GUARDAR PRESUPUESTO PROVEEDOR
// ═══════════════════════════════════════════════════════════════

export const guardarPresupuestoProveedor = webMethod(Permissions.Anyone,
  async ({ proveedor, presupuesto, partidas }) => {
    try {
      console.log(`${TAG} 📦 guardarPresupuestoProveedor: "${proveedor?.nombre}"`);

      if (!partidas || partidas.length === 0) {
        return { ok: false, error: 'NO_ITEMS' };
      }

      const supplierId = await generarIdProveedor();
      const now = new Date();

      // Parsear fecha del presupuesto
      let quoteDate = now;
      if (presupuesto?.fecha) {
        const parts = presupuesto.fecha.split('/');
        if (parts.length === 3) {
          quoteDate = new Date(parts[2], parts[1] - 1, parts[0]);
        }
      }

      // Recalcular totales desde partidas
      let totalBase = 0;
      let totalIva = 0;
      partidas.forEach(p => {
        const precioUnit = Number(p.precioUnitario) || 0;
        const cant = Number(p.cantidad) || 1;
        const dtoPct = Number(p.descuento) || 0;
        const bruto = precioUnit * cant;
        const baseNeta = Math.max(0, bruto - (bruto * dtoPct / 100));
        const iva = baseNeta * (Number(p.iva) || 21) / 100;
        totalBase += baseNeta;
        totalIva += iva;
      });

      const record = {
        title: `${supplierId} - ${(proveedor?.nombre || 'Sin nombre').substring(0, 50)}`,
        supplierId,
        supplierName: proveedor?.nombre || '',
        supplierCif: proveedor?.cif || '',
        supplierAddress: proveedor?.direccion || '',
        supplierPhone: proveedor?.telefono || '',
        supplierEmail: proveedor?.email || '',
        supplierContact: proveedor?.personaContacto || '',
        quoteRef: presupuesto?.numero || '',
        quoteDate,
        validityDate: '',
        paymentTerms: '',
        notes: '',
        items: JSON.stringify(partidas),
        totalBase: Math.round(totalBase * 100) / 100,
        totalIva: Math.round(totalIva * 100) / 100,
        totalFina: Math.round((totalBase + totalIva) * 100) / 100,
        status: 'Pendiente',
        date: now,
        usedInQuotes: ''
      };

      const saved = await wixData.insert(COL_SUPPLIER, record, { suppressAuth: true });
      console.log(`${TAG} ✅ Proveedor guardado: ${supplierId}`);

      return {
        ok: true,
        supplierId,
        cmsId: saved._id,
        totalBase: record.totalBase,
        totalIva: record.totalIva,
        totalFina: record.totalFina
      };

    } catch (error) {
      console.error(`${TAG} ❌ guardarPresupuestoProveedor:`, error);
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// LISTAR PRESUPUESTOS PROVEEDOR
// ═══════════════════════════════════════════════════════════════

export const listarPresupuestosProveedor = webMethod(Permissions.Anyone,
  async ({ filtroEstado, filtroNombre }) => {
    try {
      let q = wixData.query(COL_SUPPLIER).descending('date');

      if (filtroEstado) q = q.eq('status', filtroEstado);
      if (filtroNombre) q = q.contains('supplierName', filtroNombre);

      const r = await q.limit(100).find({ suppressAuth: true });
      return { ok: true, items: r.items, total: r.totalCount };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// OBTENER UN PRESUPUESTO PROVEEDOR
// ═══════════════════════════════════════════════════════════════

export const obtenerPresupuestoProveedor = webMethod(Permissions.Anyone,
  async ({ cmsId }) => {
    try {
      const item = await wixData.get(COL_SUPPLIER, cmsId, { suppressAuth: true });
      return { ok: true, item };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// ACTUALIZAR ESTADO
// ═══════════════════════════════════════════════════════════════

export const actualizarEstadoProveedor = webMethod(Permissions.Anyone,
  async ({ cmsId, nuevoEstado }) => {
    try {
      const item = await wixData.get(COL_SUPPLIER, cmsId, { suppressAuth: true });
      item.status = nuevoEstado;
      await wixData.update(COL_SUPPLIER, item, { suppressAuth: true });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// ACTUALIZAR PRESUPUESTO PROVEEDOR (editar existente)
// ═══════════════════════════════════════════════════════════════

export const actualizarPresupuestoProveedor = webMethod(Permissions.Anyone,
  async ({ cmsId, proveedor, presupuesto, partidas }) => {
    try {
      console.log(`${TAG} ✏️ actualizarPresupuestoProveedor: ${cmsId}`);

      if (!partidas || partidas.length === 0) {
        return { ok: false, error: 'NO_ITEMS' };
      }

      const item = await wixData.get(COL_SUPPLIER, cmsId, { suppressAuth: true });
      if (!item) return { ok: false, error: 'NOT_FOUND' };

      // Parsear fecha
      let quoteDate = item.quoteDate;
      if (presupuesto?.fecha) {
        const parts = presupuesto.fecha.split('/');
        if (parts.length === 3) {
          quoteDate = new Date(parts[2], parts[1] - 1, parts[0]);
        }
      }

      // Recalcular totales
      let totalBase = 0;
      let totalIva = 0;
      partidas.forEach(p => {
        const precioUnit = Number(p.precioUnitario) || 0;
        const cant = Number(p.cantidad) || 1;
        const dtoPct = Number(p.descuento) || 0;
        const bruto = precioUnit * cant;
        const baseNeta = Math.max(0, bruto - (bruto * dtoPct / 100));
        const iva = baseNeta * (Number(p.iva) || 21) / 100;
        totalBase += baseNeta;
        totalIva += iva;
      });

      // Actualizar campos
      item.title = `${item.supplierId} - ${(proveedor?.nombre || 'Sin nombre').substring(0, 50)}`;
      item.supplierName = proveedor?.nombre || '';
      item.supplierCif = proveedor?.cif || '';
      item.supplierAddress = proveedor?.direccion || '';
      item.supplierPhone = proveedor?.telefono || '';
      item.supplierEmail = proveedor?.email || '';
      item.supplierContact = proveedor?.personaContacto || '';
      item.quoteRef = presupuesto?.numero || '';
      item.quoteDate = quoteDate;
      item.items = JSON.stringify(partidas);
      item.totalBase = Math.round(totalBase * 100) / 100;
      item.totalIva = Math.round(totalIva * 100) / 100;
      item.totalFina = Math.round((totalBase + totalIva) * 100) / 100;

      await wixData.update(COL_SUPPLIER, item, { suppressAuth: true });
      console.log(`${TAG} ✅ Proveedor actualizado: ${item.supplierId}`);

      return {
        ok: true,
        supplierId: item.supplierId,
        cmsId: item._id,
        totalBase: item.totalBase,
        totalIva: item.totalIva,
        totalFina: item.totalFina
      };

    } catch (error) {
      console.error(`${TAG} ❌ actualizarPresupuestoProveedor:`, error);
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// BORRAR PRESUPUESTO PROVEEDOR
// ═══════════════════════════════════════════════════════════════

export const borrarPresupuestoProveedor = webMethod(Permissions.Anyone,
  async ({ cmsId }) => {
    try {
      await wixData.remove(COL_SUPPLIER, cmsId, { suppressAuth: true });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);

// ═══════════════════════════════════════════════════════════════
// OBTENER PARTIDAS PARA PRESUPUESTO CLIENTE (con margen)
// v1.1: + budgetId → graba en usedInQuotes para vincular
// Convierte: precio sin IVA → aplica dto% → aplica margen%
// Devuelve precio BASE (sin IVA) — el widget de presupuestos
// calcula el IVA por su cuenta
// ═══════════════════════════════════════════════════════════════

export const obtenerPartidasProveedorParaPresupuesto = webMethod(Permissions.Anyone,
  async ({ cmsId, margenPct, budgetId }) => {
    try {
      const item = await wixData.get(COL_SUPPLIER, cmsId, { suppressAuth: true });
      const partidas = JSON.parse(item.items || '[]');
      const margen = Number(margenPct) || 0;

      const partidasConMargen = partidas.map(p => {
        const precioUnit = Number(p.precioUnitario) || 0;
        const dtoPct = Number(p.descuento) || 0;
        const precioNeto = precioUnit - (precioUnit * dtoPct / 100);
        const conMargen = precioNeto * (1 + margen / 100);

        return {
          concepto: p.concepto || '',
          descripcion: p.descripcion || '',
          cantidad: Number(p.cantidad) || 1,
          precio: Math.round(conMargen * 100) / 100,
          descuentoPartida: 0
        };
      });

      // Marcar como usado + vincular con presupuesto cliente
      item.status = 'Usado';
      if (budgetId) {
        item.usedInQuotes = budgetId;
        console.log(`${TAG} 🔗 ${item.supplierId} vinculado a budget: ${budgetId}`);
      }
      await wixData.update(COL_SUPPLIER, item, { suppressAuth: true });

      return { ok: true, partidas: partidasConMargen, supplierName: item.supplierName };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
);