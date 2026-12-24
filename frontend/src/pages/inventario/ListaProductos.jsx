import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Plus, Search, AlertTriangle, Eye, Edit, Package, DollarSign, Store, X, Pencil, Printer, FileSpreadsheet, Trash2, ArrowLeftRight, Filter } from 'lucide-react';
import FormProducto from './FormProducto';
import Kardex from './Kardex';
import useAutoRefetch from '../../hooks/useAutoRefetch';
import { imprimirDocumento, escapar } from '../../utils/impresion';
import { generarExcel } from '../../utils/excel';

export default function ListaProductos({ usuario }) {

  const esAdmin = usuario?.rol === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const busquedaURL = searchParams.get('buscar') ?? '';
  const [productos, setProductos] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [errorProductos, setErrorProductos] = useState('');
  const [tiendas, setTiendas] = useState([]);
  const [tiendaSeleccionada, setTiendaSeleccionada] = useState('');
  const [busqueda, setBusqueda] = useState('');
  // Filtro por estado de stock: todos, con stock, bajo (1 a 5) o agotados.
  const [filtroStock, setFiltroStock] = useState('todos');
  const [modalAbierto, setModalAbierto] = useState(false);
  const [modalTienda, setModalTienda] = useState(false);
  const [tiendaEditId, setTiendaEditId] = useState(null);
  const [guardandoTienda, setGuardandoTienda] = useState(false);
  const [errorTienda, setErrorTienda] = useState('');
  const [formTienda, setFormTienda] = useState({ nombre: '', direccion: '' });
  const [productoSeleccionadoKardex, setProductoSeleccionadoKardex] = useState(null);
  const [productoEditar, setProductoEditar] = useState(null);
  const [nuevoPrecioVenta, setNuevoPrecioVenta] = useState('');
  // Datos del catalogo editables en el modal (valen para TODAS las
  // tiendas): codigos, nombre, categoria y proveedor.
  const [formEditar, setFormEditar] = useState({
    nombre: '', categoria: '', proveedor: '', telefono: '',
    codigo: '', codOrigen: ''
  });
  const [guardandoPrecio, setGuardandoPrecio] = useState(false);
  const [errorPrecio, setErrorPrecio] = useState('');
  const [exportando, setExportando] = useState(false);
  const [errorExcel, setErrorExcel] = useState('');
  // Modal de eliminacion: { producto, estado, cargando }
  const [modalEliminar, setModalEliminar] = useState(null);
  const [eliminando, setEliminando] = useState(false);
  const [errorEliminar, setErrorEliminar] = useState('');
  // Modal de traspaso: { producto, tiendas, cargando }
  const [modalTraspaso, setModalTraspaso] = useState(null);
  const [traspasoDestino, setTraspasoDestino] = useState('');
  const [traspasoCantidad, setTraspasoCantidad] = useState('');
  const [guardandoTraspaso, setGuardandoTraspaso] = useState(false);
  const [errorTraspaso, setErrorTraspaso] = useState('');
  // Modal "stock en las demás tiendas": clic en la insignia de stock de
  // cada fila (la pastilla "0 unidades" roja o la verde). Solo consulta
  // para todos los roles; el traspaso está en el botón ⇄ de Acciones.
  const [modalPedir, setModalPedir] = useState(null);
  const [errorPedir, setErrorPedir] = useState('');
  const [avisoExito, setAvisoExito] = useState('');

  // silencioso = true evita el parpadeo de "Cargando" en la auto-actualización.
  const cargarProductos = useCallback(async (silencioso = false) => {
    if (!silencioso) setCargando(true);
    setErrorProductos('');
    try {
      const urlTienda = esAdmin && tiendaSeleccionada
        ? `/productos?id_tienda=${encodeURIComponent(tiendaSeleccionada)}`
        : '/productos';
      const respuesta = await fetch(urlTienda, {
        method: 'GET',
        credentials: 'include'
      });
      if (!respuesta.ok) {
        throw new Error(respuesta.status === 401
          ? 'Tu sesión ha caducado. Vuelve a iniciar sesión.'
          : 'No se pudieron obtener los productos');
      }
      const datos = await respuesta.json();
      if (!Array.isArray(datos)) throw new Error('La respuesta de productos no es válida.');
      setProductos(datos.map((p) => ({
        id: p.id,
        codOrigen: p.cod_origen ?? p.codOrigi ?? '',
        codigo: p.codigo ?? '',
        nombre: p.nombre ?? '',
        categoria: p.categoria ?? p.tipo ?? '',
        costo: p.precio_compra == null ? null : Number(p.precio_compra),
        costoPromedio: p.costo_promedio == null ? null : Number(p.costo_promedio),
        precio: Number(p.precio_venta ?? 0),
        stock: Number(p.stock ?? 0),
        minStock: 5,
        marca: p.marca ?? '',
        unidad: p.unidad ?? '',
        descripcion: p.descripcion ?? '',
        proveedor: p.proveedor ?? '',
        telefonoProveedor: p.telefono_proveedor ?? '',
        id_proveedor: p.id_proveedor ?? null
      })));
      return true;
    } catch (error) {
      console.error('Error al cargar productos:', error);
      if (!silencioso) setErrorProductos(error.message);
      return false;
    } finally {
      if (!silencioso) setCargando(false);
    }
  }, [esAdmin, tiendaSeleccionada]);

  useEffect(() => {
    cargarProductos();
  }, [cargarProductos]);

  // El administrador elige la tienda de la que quiere ver los productos.
  // Solo se listan las tiendas de la BD: al cargar, queda la principal.
  useEffect(() => {
    if (!esAdmin) return;
    let activo = true;
    (async () => {
      try {
        const respuesta = await fetch('/tiendas', { credentials: 'include' });
        if (!respuesta.ok) return;
        const datos = await respuesta.json();
        if (activo && Array.isArray(datos)) {
          setTiendas(datos);
          setTiendaSeleccionada((actual) => {
            const visible = actual && datos.some((t) => String(t.id) === String(actual));
            return visible ? actual : (datos.length ? String(datos[0].id) : actual);
          });
        }
      } catch {
        /* sin tiendas: se queda con la tienda por defecto de la sesión */
      }
    })();
    return () => { activo = false; };
  }, [esAdmin]);

  // Precios y stock actualizados sin recargar. Con ~3000 productos se
  // espacia a 30 s para no recargar el catalogo entero tan seguido.
  useAutoRefetch(() => { cargarProductos(true); }, 30000);

  const abrirModalTienda = () => {
    setTiendaEditId(null);
    setFormTienda({ nombre: '', direccion: '' });
    setErrorTienda('');
    setModalTienda(true);
  };

  // Editar la tienda que está elegida en el selector (poner dirección, etc.).
  const abrirEdicionTienda = () => {
    const t = tiendas.find((x) => String(x.id) === String(tiendaSeleccionada));
    if (!t) return;
    setTiendaEditId(t.id);
    setFormTienda({ nombre: t.nombre, direccion: t.direccion || '' });
    setErrorTienda('');
    setModalTienda(true);
  };

  const guardarTienda = async (e) => {
    e.preventDefault();
    if (guardandoTienda) return;
    if (!formTienda.nombre.trim()) {
      setErrorTienda('El nombre de la tienda es obligatorio.');
      return;
    }

    setGuardandoTienda(true);
    setErrorTienda('');
    try {
      const url = tiendaEditId ? `/tiendas/${tiendaEditId}` : '/tiendas';
      const respuesta = await fetch(url, {
        method: tiendaEditId ? 'PATCH' : 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: formTienda.nombre.trim(),
          direccion: formTienda.direccion.trim() || null
        })
      });
      const resultado = await respuesta.json();
      if (!respuesta.ok) throw new Error(resultado.error || 'No se pudo guardar la tienda');

      // Se refresca la lista del selector con los cambios.
      const nueva = await fetch('/tiendas', { credentials: 'include' });
      const lista = await nueva.json();
      if (nueva.ok && Array.isArray(lista)) setTiendas(lista);

      setModalTienda(false);
    } catch (error) {
      setErrorTienda(error.message);
    } finally {
      setGuardandoTienda(false);
    }
  };
  useEffect(() => {
  setBusqueda(busquedaURL);
}, [busquedaURL]);

  const guardarProducto = async () => {
    await cargarProductos();
  };

  // Guarda los cambios del modal: primero los datos del catalogo
  // (nombre, categoria, proveedor) y luego el precio de venta de la
  // tienda que se esta viendo.
  const guardarCambiosProducto = async () => {
    if (!esAdmin || !productoEditar || guardandoPrecio) return;
    const precio = Number(nuevoPrecioVenta);
    if (nuevoPrecioVenta.trim() === '' || !Number.isFinite(precio) || precio < 0) {
      setErrorPrecio('Introduce un precio de venta válido.');
      return;
    }
    if (!formEditar.nombre.trim()) {
      setErrorPrecio('El nombre del producto es obligatorio.');
      return;
    }
    setGuardandoPrecio(true);
    setErrorPrecio('');
    try {
      // 1) Datos del catálogo (valen para todas las tiendas).
      const respuestaDatos = await fetch(
        `/productos/${productoEditar.id}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            cod_origen: formEditar.codOrigen.trim() || null,
            codigo: formEditar.codigo.trim() || null,
            nombre: formEditar.nombre.trim(),
            categoria: formEditar.categoria.trim() || null,
            proveedor: formEditar.proveedor.trim() || null,
            telefono_proveedor: formEditar.telefono.trim() || null
          })
        }
      );
      const resultadoDatos = await respuestaDatos.json();
      if (!respuestaDatos.ok) {
        throw new Error(resultadoDatos.error || 'No se pudieron guardar los datos del producto.');
      }

      // 2) Precio de venta (solo de la tienda elegida).
      const respuesta = await fetch(
        `/productos/${productoEditar.id}/precio-venta`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ precio_venta: precio })
        }
      );
      const resultado = await respuesta.json();
      if (!respuesta.ok) {
        throw new Error(resultado.error || 'No se pudo actualizar el precio de venta.');
      }

      const actualizado = await cargarProductos();
      if (!actualizado) {
        setErrorPrecio('Los cambios se guardaron, pero no se pudo actualizar la lista. Recarga la página.');
        return;
      }
      setProductoEditar(null);
      setNuevoPrecioVenta('');
    } catch (error) {
      setErrorPrecio(error.message || 'Error al guardar los cambios.');
    } finally {
      setGuardandoPrecio(false);
    }
  };

  // Doble clic en una fila: abrir EntradaStock con el producto ya elegido
  // para incrementar su cantidad (solo administrador).
  const irAEntradaStock = (p) => {
    if (!esAdmin) return;
    navigate(`/inventario/entradas?producto=${encodeURIComponent(p.id)}`);
  };

  // Aviso de eliminacion: el backend dice si el producto cumple las reglas
  // (stock 0 en TODAS las tiendas hace mas de 1 mes y sin ventas que lo
  // referencien) y el admin decide con esa informacion.
  const abrirEliminar = async (p) => {
    if (!esAdmin) return;
    setErrorEliminar('');
    setModalEliminar({ producto: p, estado: null, cargando: true });
    try {
      const respuesta = await fetch(
        `/productos/${p.id}/estado-eliminacion`,
        { credentials: 'include' }
      );
      const datos = await respuesta.json();
      if (!respuesta.ok) {
        throw new Error(datos.error || 'No se pudo verificar el producto.');
      }
      setModalEliminar({ producto: p, estado: datos, cargando: false });
    } catch (error) {
      setModalEliminar({ producto: p, estado: null, cargando: false });
      setErrorEliminar(error.message);
    }
  };

  const confirmarEliminar = async () => {
    if (!modalEliminar || eliminando) return;
    setEliminando(true);
    setErrorEliminar('');
    try {
      const respuesta = await fetch(
        `/productos/${modalEliminar.producto.id}`,
        { method: 'DELETE', credentials: 'include' }
      );
      const datos = await respuesta.json();
      if (!respuesta.ok) {
        // El stock pudo cambiar desde que se abrio el aviso: se muestran
        // los bloqueos que reporta el servidor.
        const bloqueos = Array.isArray(datos.bloqueos)
          ? ' ' + datos.bloqueos.map((b) => b.mensaje).join(' ')
          : '';
        throw new Error((datos.error || 'No se pudo eliminar el producto.') + bloqueos);
      }
      const nombre = datos.nombre ?? modalEliminar.producto.nombre;
      setModalEliminar(null);
      setAvisoExito(`Producto "${nombre}" eliminado correctamente.`);
      await cargarProductos();
    } catch (error) {
      setErrorEliminar(error.message);
    } finally {
      setEliminando(false);
    }
  };

  // Traspaso entre tiendas: carga el stock del producto en cada tienda
  // para elegir destino y cantidad (solo admin, el origen es la tienda
  // que se esta viendo).
  const abrirTraspaso = async (p) => {
    if (!esAdmin) return;
    setErrorTraspaso('');
    setTraspasoDestino('');
    setTraspasoCantidad('');
    setModalTraspaso({ producto: p, tiendas: null, cargando: true });
    try {
      const respuesta = await fetch(`/productos/${p.id}/tiendas`, {
        credentials: 'include'
      });
      const datos = await respuesta.json();
      if (!respuesta.ok) {
        throw new Error(datos.error || 'No se pudo cargar el stock por tienda.');
      }
      setModalTraspaso({ producto: p, tiendas: datos.tiendas || [], cargando: false });
    } catch (error) {
      setModalTraspaso({ producto: p, tiendas: null, cargando: false });
      setErrorTraspaso(error.message);
    }
  };

  const confirmarTraspaso = async () => {
    if (!modalTraspaso || guardandoTraspaso) return;
    const cantidad = Number(traspasoCantidad);
    if (!traspasoDestino) {
      setErrorTraspaso('Elige la tienda de destino.');
      return;
    }
    if (traspasoCantidad.trim() === '' || !Number.isInteger(cantidad) || cantidad <= 0) {
      setErrorTraspaso('La cantidad debe ser un entero mayor a cero.');
      return;
    }
    if (cantidad > modalTraspaso.producto.stock) {
      setErrorTraspaso(
        `La cantidad no puede superar el stock del origen (${modalTraspaso.producto.stock}).`
      );
      return;
    }
    setGuardandoTraspaso(true);
    setErrorTraspaso('');
    try {
      const respuesta = await fetch(
        `/productos/${modalTraspaso.producto.id}/traspaso`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id_tienda_origen: tiendaSeleccionada,
            id_tienda_destino: traspasoDestino,
            cantidad
          })
        }
      );
      const datos = await respuesta.json();
      if (!respuesta.ok) {
        throw new Error(datos.error || 'No se pudo registrar el traspaso.');
      }
      setModalTraspaso(null);
      setAvisoExito(
        `Traspaso de ${datos.cantidad} unidad(es) de "${datos.nombre}" a ${datos.destino} registrado.`
      );
      await cargarProductos(true);
    } catch (error) {
      setErrorTraspaso(error.message);
    } finally {
      setGuardandoTraspaso(false);
    }
  };

  // El aviso de exito desaparece solo pasados unos segundos.
  useEffect(() => {
    if (!avisoExito) return;
    const temporizador = setTimeout(() => setAvisoExito(''), 6000);
    return () => clearTimeout(temporizador);
  }, [avisoExito]);

  // El panel se abre con un clic en la INSIGNIA de stock de cada fila
  // (el "0 unidades" rojo o el verde): muestra el stock en las demas
  // tiendas, ordenadas de mayor a menor. Solo consulta: el traspaso se
  // hace con el boton (⇄) de la columna Acciones.
  const abrirPedir = async (p) => {
    setErrorPedir('');
    setModalPedir({ producto: p, tiendas: null, cargando: true });
    try {
      const respuesta = await fetch(`/productos/${p.id}/tiendas`, {
        credentials: 'include'
      });
      const datos = await respuesta.json();
      if (!respuesta.ok) {
        throw new Error(datos.error || 'No se pudo cargar el stock por tienda.');
      }
      setModalPedir({ producto: p, tiendas: datos.tiendas || [], cargando: false });
    } catch (error) {
      setModalPedir({ producto: p, tiendas: null, cargando: false });
      setErrorPedir(error.message);
    }
  };

  const textoBusqueda = busqueda.toLowerCase().trim();
  const productosFiltrados = productos.filter((p) => {
    const coincideBusqueda =
      p.nombre.toLowerCase().includes(textoBusqueda) ||
      p.codigo.toLowerCase().includes(textoBusqueda) ||
      p.codOrigen.toLowerCase().includes(textoBusqueda) ||
      p.categoria.toLowerCase().includes(textoBusqueda) ||
      p.marca.toLowerCase().includes(textoBusqueda) ||
      p.proveedor.toLowerCase().includes(textoBusqueda);

    // Estado de stock elegido en el filtro del encabezado.
    if (filtroStock === 'con' && !(p.stock > 0)) return false;
    if (filtroStock === 'bajo' && !(p.stock > 0 && p.stock <= p.minStock)) return false;
    if (filtroStock === 'sin' && p.stock !== 0) return false;

    return coincideBusqueda;
  });

  // Nombre de la tienda que se está viendo (para impresión y Excel).
  const nombreTiendaActual = () => {
    if (!esAdmin) return usuario?.tienda || 'Mi tienda';
    const t = tiendas.find((x) => String(x.id) === String(tiendaSeleccionada));
    return (t && t.nombre) || (tiendas[0] && tiendas[0].nombre) || 'Mi tienda';
  };

  // Tienda "actual" para el panel de stock por tienda: la elegida por el
  // admin o la asignada al vendedor (sus filas no se repiten en la lista).
  const idTiendaVista = esAdmin
    ? String(tiendaSeleccionada)
    : String(usuario?.id_tienda ?? '');

  // Imprime la lista de productos (con todos los detalles) de la tienda actual.
  const imprimirLista = () => {
    const filas = productosFiltrados.map((p) => `
      <tr>
        <td>${escapar(p.id)}</td>
        <td>${escapar(p.codOrigen || '—')}</td>
        <td>${escapar(p.codigo || '—')}</td>
        <td>${escapar(p.nombre)}${p.descripcion ? `<br><small>${escapar(p.descripcion)}</small>` : ''}</td>
        <td>${escapar(p.categoria || '—')}</td>
        <td>${escapar(p.marca || '—')}</td>
        <td>${escapar(p.unidad || '—')}</td>
        <td>${escapar(p.proveedor || '—')}${p.telefonoProveedor ? `<br><small>${escapar(p.telefonoProveedor)}</small>` : ''}</td>
        <td class="num">$${(p.costo ?? 0).toFixed(2)}</td>
        <td class="num">$${(p.costoPromedio ?? 0).toFixed(2)}</td>
        <td class="num">$${p.precio.toFixed(2)}</td>
        <td class="ctr">${p.stock}</td>
      </tr>`).join('');

    const totalValor = productosFiltrados
      .reduce((acc, p) => acc + ((p.costoPromedio ?? 0) * p.stock), 0);

    imprimirDocumento({
      titulo: 'Lista de productos',
      subtitulo: `Tienda: ${nombreTiendaActual()}`,
      encabezado: `Fecha de impresión: ${new Date().toLocaleString('es-BO')} · ${productosFiltrados.length} producto(s)`,
      tabla: `
        <table>
          <thead>
            <tr>
              <th>ID producto</th>
              <th>Cod. Origen</th>
              <th>Código</th>
              <th>Producto</th>
              <th>Categoría</th>
              <th>Marca</th>
              <th>Unidad</th>
              <th>Proveedor</th>
              <th class="num">P. Compra</th>
              <th class="num">C. Promedio</th>
              <th class="num">P. Venta</th>
              <th class="ctr">Stock</th>
            </tr>
          </thead>
          <tbody>${filas}</tbody>
          <tfoot>
            <tr class="total">
              <td colspan="8">Totales</td>
              <td class="num">—</td>
              <td class="num">$${totalValor.toFixed(2)}</td>
              <td class="num">—</td>
              <td class="ctr">${productosFiltrados.reduce((acc, p) => acc + p.stock, 0)}</td>
            </tr>
          </tfoot>
        </table>`,
      pie: 'InventarioChoco · Documento generado desde el módulo de inventario.'
    });
  };

  // Exporta a Excel la lista completa de productos con el stock por tienda.
  // UN solo pedido al backend (/productos/exportar) para que sea rapido y el
  // archivo se descargue con el mismo click.
  const exportarExcel = async () => {
    if (exportando) return;
    setExportando(true);
    setErrorExcel('');
    try {
      const query = tiendaSeleccionada
        ? `?id_tienda=${encodeURIComponent(tiendaSeleccionada)}`
        : '';
      const respuesta = await fetch(`/productos/exportar${query}`, {
        credentials: 'include'
      });
      if (!respuesta.ok) {
        throw new Error(respuesta.status === 401
          ? 'Tu sesión ha caducado. Vuelve a iniciar sesión.'
          : 'No se pudo obtener la lista para el Excel.');
      }
      const datos = await respuesta.json();

      const listaTiendas = datos.tiendas || [];
      const filas = (datos.productos || []).map((p) => {
        const fila = {
          'ID PRODUCTO': p.id,
          'Cod. Origen': p.cod_origen || '',
          'Código': p.codigo || '',
          'Producto': p.nombre || '',
          'Descripción': p.descripcion || '',
          'Categoría': p.categoria || '',
          'Marca': p.marca || '',
          'Unidad': p.unidad || '',
          'Proveedor': p.proveedor || '',
          'Tel. Proveedor': p.telefono_proveedor || '',
          'P. Compra ($)': Number((p.precio_compra ?? 0).toFixed(2)),
          'C. Promedio ($)': Number((p.costo_promedio ?? 0).toFixed(2)),
          'P. Venta ($)': Number((p.precio_venta ?? 0).toFixed(2))
        };
        let total = 0;
        listaTiendas.forEach((t) => {
          const stock = Number((p.stock_por_tienda || {})[String(t.id)] ?? 0);
          total += stock;
          fila[`Stock - ${t.nombre}`] = stock;
        });
        fila['Stock Total'] = total;
        return fila;
      });

      await generarExcel(
        `lista_productos_${nombreTiendaActual().replace(/\s+/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`,
        [{ nombre: 'Productos', filas }]
      );
    } catch (error) {
      console.error('Error al exportar a Excel:', error);
      setErrorExcel(error.message || 'No se pudo exportar la lista a Excel.');
    } finally {
      setExportando(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 bg-[#0F172A] min-h-screen text-slate-100">
      {/* Encabezado fijo: se mantiene visible al hacer scroll, pegado
          justo DEBAJO del header de la app (nada se superpone) */}
      <div className="sticky top-16 z-30 -mx-4 mb-6 flex flex-col gap-4 border-b border-slate-700/60 bg-[#0F172A] px-4 py-4 sm:-mx-6 sm:px-6 sm:flex-row sm:justify-between sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-100">INVENTARIO DE PRODUCTOS</h1>
          <p className="text-slate-400 text-sm">
            {esAdmin
              ? 'Administra tus productos · Doble clic en un producto para registrar entrada de stock'
              : 'Consulta los productos disponibles, precios de venta y existencias.'}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
          {esAdmin && (
            <div className="flex flex-wrap items-center gap-3">
              <Store size={19} className="text-blue-400" />
              <label htmlFor="tienda-productos">Tienda:</label>
              <select
                id="tienda-productos"
                value={tiendaSeleccionada}
                onChange={(e) => setTiendaSeleccionada(e.target.value)}
                className="rounded-lg border border-slate-600 bg-[#1E293B] px-4 py-2 text-white"
              >
                {!tiendas.length && <option value="">Tiendas...</option>}
                {tiendas.map((t) => (
                  <option key={t.id} value={t.id} title={t.direccion || ''}>
                    {t.nombre}
                  </option>
                ))}
              </select>
              <button
                type="button"
                title="Añadir tienda"
                aria-label="Añadir tienda"
                onClick={abrirModalTienda}
                className="p-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
              >
                <Plus size={15} />
              </button>
              {tiendaSeleccionada && (
                <button
                  type="button"
                  title="Editar la tienda seleccionada (nombre y dirección)"
                  aria-label="Editar tienda seleccionada"
                  onClick={abrirEdicionTienda}
                  className="p-1.5 bg-slate-600 hover:bg-slate-500 text-white rounded-lg transition-colors"
                >
                  <Pencil size={15} />
                </button>
              )}
            </div>
          )}
        {esAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={imprimirLista}
              disabled={productosFiltrados.length === 0}
              title="Imprimir la lista de productos de la tienda seleccionada"
              className="flex items-center gap-2 bg-slate-600 hover:bg-slate-500 text-white px-4 py-2 rounded-lg font-medium transition-all shadow-md disabled:opacity-50"
            >
              <Printer size={17} /> Imprimir lista
            </button>
            <button
              type="button"
              onClick={exportarExcel}
              disabled={exportando}
              title="Exportar a Excel la lista completa con el stock por tienda"
              className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg font-medium transition-all shadow-md disabled:opacity-60"
            >
              <FileSpreadsheet size={17} /> {exportando ? 'Generando...' : 'Excel'}
            </button>
            <button
              type="button"
              onClick={() => setModalAbierto(true)}
              className="flex items-center gap-2 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-lg font-medium transition-all shadow-md"
            >
              <Plus size={18} /> Agregar nuevo
            </button>
          </div>
        )}
        </div>
      </div>

      {/* Métricas */}
      <div className={`mb-5 grid gap-4 ${esAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <div className="flex items-center gap-3 rounded-xl border border-slate-700 bg-[#1E293B] p-5">
          <Package className="text-blue-400" size={28} />
          <div>
            <p className="text-sm text-slate-400">Total Artículos</p>
            <p className="text-2xl font-bold">{productos.length} Productos</p>
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-slate-700 bg-[#1E293B] p-5">
          <AlertTriangle className="text-amber-400" size={28} />
          <div>
            <p className="text-sm text-slate-400">Bajo Stock</p>
            <p className="text-2xl font-bold">
              {productos.filter((p) => p.stock <= p.minStock).length} Alertas
            </p>
          </div>
        </div>
        {esAdmin && (
          <div className="flex items-center gap-3 rounded-xl border border-slate-700 bg-[#1E293B] p-5">
            <DollarSign className="text-emerald-400" size={28} />
            <div>
              <p className="text-sm text-slate-400">Valor Inventario (Costo)</p>
              <p className="text-2xl font-bold">
                ${productos.reduce((acc, p) => acc + ((p.costoPromedio ?? 0) * p.stock), 0).toFixed(2)}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Buscador + filtro por estado de stock */}
      <div className="mb-5 rounded-xl border border-slate-700 bg-[#1E293B] p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 text-slate-400" size={18} />
            <input
              type="text"
              placeholder="Buscar por nombre o código o cod_origen..."
              value={busqueda}
              onChange={(e) => {
                  const valor = e.target.value;
                  setBusqueda(valor);

                  setSearchParams(
                    valor.trim() ? { buscar: valor } : {},
                    { replace: true } );
                }}
              className="w-full rounded-lg border border-slate-500 bg-[#0F172A] py-2 pl-10 pr-4 text-sm text-white outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter size={17} className="text-slate-400" aria-hidden="true" />
            <label htmlFor="filtro-stock" className="whitespace-nowrap text-sm text-slate-300">
              Stock:
            </label>
            <select
              id="filtro-stock"
              value={filtroStock}
              onChange={(e) => setFiltroStock(e.target.value)}
              title="Filtra por el estado del stock de la tienda que estás viendo"
              className="w-full rounded-lg border border-slate-500 bg-[#0F172A] px-3 py-2 text-sm text-white outline-none focus:ring-2 focus:ring-blue-500 sm:w-auto"
            >
              <option value="todos">Todos</option>
              <option value="con">Con stock</option>
              <option value="bajo">Stock bajo (1 a 5 unidades)</option>
              <option value="sin">Sin stock (agotados)</option>
            </select>
          </div>
        </div>
      </div>

      {cargando && (
        <p className="mb-4 text-sm text-blue-300">Cargando productos desde la base de datos...</p>
      )}
      {errorProductos && (
        <p className="mb-4 rounded-lg border border-rose-800 bg-rose-950 p-3 text-sm text-rose-200">
          {errorProductos}
        </p>
      )}
      {errorExcel && (
        <p className="mb-4 rounded-lg border border-rose-800 bg-rose-950 p-3 text-sm text-rose-200">
          {errorExcel}
        </p>
      )}
      {avisoExito && (
        <p className="mb-4 rounded-lg border border-emerald-700 bg-emerald-950 p-3 text-sm text-emerald-200">
          {avisoExito}
        </p>
      )}

      {/* Tabla de productos: solo las filas hacen scroll, el encabezado fijo */}
      <div className="overflow-auto max-h-[70vh] rounded-xl border border-slate-700 bg-[#1E293B]">
        <table className="w-full text-left text-sm">
          <thead className="text-slate-200">
            <tr className="uppercase">
              <th className="sticky top-0 z-10 whitespace-nowrap bg-[#334155] px-2 py-2 text-[11px]">ID</th>
              <th title="Código y código de origen (OEM)" className="sticky top-0 z-10 whitespace-nowrap bg-[#334155] px-2 py-2 text-[11px]">Código</th>
              <th className="sticky top-0 z-10 bg-[#334155] px-2 py-2 text-[11px]">Producto</th>
              <th className="sticky top-0 z-10 whitespace-nowrap bg-[#334155] px-2 py-2 text-[11px]">Categoría</th>
              <th title="Marca y unidad de venta" className="sticky top-0 z-10 whitespace-nowrap bg-[#334155] px-2 py-2 text-[11px]">Marca</th>
              {esAdmin && <th className="sticky top-0 z-10 whitespace-nowrap bg-[#334155] px-2 py-2 text-[11px]">Proveedor</th>}
              {esAdmin && <th title="Último precio de compra y costo promedio" className="sticky top-0 z-10 whitespace-nowrap bg-[#334155] px-2 py-2 text-[11px] text-right">Costo</th>}
              <th className="sticky top-0 z-10 whitespace-nowrap bg-[#334155] px-2 py-2 text-[11px] text-right">P. Venta</th>
              <th className="sticky top-0 z-10 whitespace-nowrap bg-[#334155] px-2 py-2 text-[11px] text-center">Stock</th>
              {esAdmin && <th className="sticky top-0 z-10 whitespace-nowrap bg-[#334155] px-2 py-2 text-[11px] text-center">Acciones</th>}
            </tr>
          </thead>
          <tbody>
            {productosFiltrados.map((p) => {
              const esBajoStock = p.stock <= p.minStock;
              return (
                <tr
                  key={p.id}
                  onDoubleClick={() => irAEntradaStock(p)}
                  title={esAdmin ? 'Doble clic para registrar una entrada de stock · Clic en el stock: ver las demás tiendas' : undefined}
                  className={`border-t border-slate-700 hover:bg-slate-700/30 ${esAdmin ? 'cursor-pointer' : ''}`}
                >
                  <td className="px-2 py-2 text-xs font-bold text-slate-400">{p.id}</td>
                  <td className="px-2 py-2">
                    <div className="max-w-[110px] truncate text-xs font-bold text-slate-300" title={p.codigo || undefined}>
                      {p.codigo || '—'}
                    </div>
                    <div className="max-w-[110px] truncate text-[11px] font-normal text-slate-400" title={p.codOrigen || undefined}>
                      {p.codOrigen || ''}
                    </div>
                  </td>
                  <td className="px-2 py-2 font-semibold">
                    <div className="max-w-[280px] truncate" title={p.nombre}>
                      {p.nombre}
                    </div>
                    {p.descripcion && (
                      <div
                        className="max-w-[280px] truncate text-xs font-normal text-slate-400"
                        title={p.descripcion}
                      >
                        {p.descripcion}
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-2 text-slate-300">
                    <div className="max-w-[100px] truncate" title={p.categoria || undefined}>
                      {p.categoria || '—'}
                    </div>
                  </td>
                  <td className="px-2 py-2 text-slate-300">
                    <div className="max-w-[90px] truncate" title={p.marca || undefined}>
                      {p.marca || '—'}
                    </div>
                    <div className="whitespace-nowrap text-[11px] text-slate-400">
                      {p.unidad || ''}
                    </div>
                  </td>
                  {esAdmin && (
                    <td className="px-2 py-2 text-slate-300">
                      <div className="max-w-[110px] truncate" title={p.proveedor || undefined}>
                        {p.proveedor || '—'}
                      </div>
                      {p.telefonoProveedor && (
                        <div className="text-xs text-slate-400">{p.telefonoProveedor}</div>
                      )}
                    </td>
                  )}
                  {esAdmin && (
                    <td className="whitespace-nowrap px-2 py-2 text-right">
                      <div className="text-xs text-slate-300" title="Último precio de compra">
                        ${(p.costo ?? 0).toFixed(2)}
                      </div>
                      <div className="text-xs font-semibold text-blue-400" title="Costo promedio">
                        ${(p.costoPromedio ?? 0).toFixed(2)}
                      </div>
                    </td>
                  )}
                  <td className="whitespace-nowrap px-2 py-2 text-right text-xs font-semibold">
                    ${p.precio.toFixed(2)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-center">
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); abrirPedir(p); }}
                      title={esAdmin
                        ? 'Clic: ver en qué tiendas hay más stock y pedir traspasos'
                        : 'Clic: ver el stock en las demás tiendas'}
                      className={`inline-flex cursor-pointer rounded-full px-1.5 py-0.5 text-[10px] font-bold transition-all hover:brightness-125 ${
                        esBajoStock
                          ? 'bg-red-900 text-red-200'
                          : 'bg-emerald-900 text-emerald-200'
                      }`}
                    >
                      {p.stock} unidades
                    </button>
                  </td>
                  {esAdmin && (
                    <td className="px-2 py-2">
                      <div className="flex items-center justify-center gap-0.5">
                        <button
                          type="button"
                          title="Ver Kardex"
                          aria-label={`Ver Kardex de ${p.nombre}`}
                          onClick={() => setProductoSeleccionadoKardex(p)}
                          className="rounded-lg p-1 text-blue-400 transition-colors hover:bg-slate-700"
                        >
                          <Eye size={18} />
                        </button>
                        <button
                          type="button"
                          title="Editar producto (nombre, categoría, proveedor y precio)"
                          aria-label={`Editar producto ${p.nombre}`}
                          onClick={() => {
                            setProductoEditar(p);
                            setNuevoPrecioVenta(String(p.precio));
                            setFormEditar({
                              nombre: p.nombre,
                              categoria: p.categoria,
                              proveedor: p.proveedor,
                              telefono: p.telefonoProveedor,
                              codigo: p.codigo,
                              codOrigen: p.codOrigen
                            });
                            setErrorPrecio('');
                          }}
                          className="rounded-lg p-1 text-amber-400 transition-colors hover:bg-slate-700"
                        >
                          <Edit size={18} />
                        </button>
                        <button
                          type="button"
                          title={p.stock > 0 ? 'Traspasar a otra tienda' : 'Sin stock para traspasar'}
                          aria-label={`Traspasar ${p.nombre} a otra tienda`}
                          disabled={p.stock <= 0}
                          onClick={() => abrirTraspaso(p)}
                          className="rounded-lg p-1 text-cyan-400 transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <ArrowLeftRight size={18} />
                        </button>
                        <button
                          type="button"
                          title="Eliminar producto (verifica si se puede)"
                          aria-label={`Eliminar ${p.nombre}`}
                          onClick={() => abrirEliminar(p)}
                          className="rounded-lg p-1 text-rose-400 transition-colors hover:bg-slate-700"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
                {!cargando && !errorProductos && productosFiltrados.length === 0 && (
              <tr>
                <td colSpan={esAdmin ? 10 : 7} className="p-8 text-center text-slate-400">
                  No se encontraron productos.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Modal: crear tienda (nombre + dirección) */}
      {esAdmin && modalTienda && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-600 bg-[#25364B] p-6 shadow-2xl">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xl font-bold text-white">
                <Store size={18} className="text-blue-400" />
                {tiendaEditId ? 'Editar tienda' : 'Nueva tienda'}
              </h2>
              <button
                type="button"
                onClick={() => setModalTienda(false)}
                aria-label="Cerrar"
                className="text-slate-400 hover:text-white"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={guardarTienda} className="space-y-4">
              <div>
                <label htmlFor="tienda-nombre" className="mb-1 block text-sm text-slate-200">
                  Nombre de la tienda *
                </label>
                <input
                  id="tienda-nombre"
                  type="text"
                  required
                  autoFocus
                  placeholder="Ej: Tienda Centro"
                  value={formTienda.nombre}
                  onChange={(e) => setFormTienda({ ...formTienda, nombre: e.target.value })}
                  className="w-full rounded-lg border border-slate-500 bg-[#0F172A] p-3 text-white outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label htmlFor="tienda-direccion" className="mb-1 block text-sm text-slate-200">
                  Dirección
                </label>
                <input
                  id="tienda-direccion"
                  type="text"
                  placeholder="Ej: Av. Principal #123, Santa Cruz"
                  value={formTienda.direccion}
                  onChange={(e) => setFormTienda({ ...formTienda, direccion: e.target.value })}
                  className="w-full rounded-lg border border-slate-500 bg-[#0F172A] p-3 text-white outline-none focus:ring-2 focus:ring-blue-500"
                />
                <p className="mt-1 text-xs text-slate-400">
                  Opcional. Queda guardada en la base de datos junto a la tienda.
                </p>
              </div>

              {errorTienda && (
                <p className="rounded-lg border border-rose-800 bg-rose-950 p-3 text-sm text-rose-200">
                  {errorTienda}
                </p>
              )}

              <div className="flex justify-end gap-3 border-t border-slate-600 pt-4">
                <button
                  type="button"
                  onClick={() => setModalTienda(false)}
                  className="rounded-lg bg-slate-600 px-4 py-2 text-white hover:bg-slate-500"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoTienda}
                  className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-500 disabled:opacity-60"
                >
                  {guardandoTienda
                    ? 'Guardando...'
                    : tiendaEditId ? 'Guardar cambios' : 'Crear tienda'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: editar producto (catálogo + precio de venta de la tienda) */}
      {esAdmin && productoEditar && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-600 bg-[#25364B] p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-white mb-4">Editar producto</h2>
            <p className="text-slate-200 mb-3">
              ID {productoEditar.id} · <strong>{productoEditar.nombre}</strong>
            </p>

            {/* Datos de referencia (solo lectura) */}
            <div className="bg-[#0F172A] p-3 rounded-lg mb-4 text-sm border border-slate-700 space-y-1">
              <p className="text-slate-300">
                Se vende por: <strong>{productoEditar.unidad || 'unidad'}</strong>
                <span className="text-slate-500 text-xs"> (unidad, juego, par...)</span>
              </p>
              <p className="text-slate-300">Último costo: ${(productoEditar.costo ?? 0).toFixed(2)}</p>
              <p className="text-emerald-400">
                Costo promedio: ${(productoEditar.costoPromedio ?? 0).toFixed(2)}
              </p>
            </div>

            <form
              onSubmit={(e) => { e.preventDefault(); guardarCambiosProducto(); }}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="editar-codigo" className="mb-1 block text-sm text-slate-200">
                    Código / SKU
                  </label>
                  <input
                    id="editar-codigo"
                    type="text"
                    value={formEditar.codigo}
                    onChange={(e) => setFormEditar({ ...formEditar, codigo: e.target.value })}
                    placeholder="Ej: PROD-004"
                    className="w-full rounded-lg border border-slate-500 bg-[#0F172A] p-3 text-white"
                  />
                </div>
                <div>
                  <label htmlFor="editar-codorigen" className="mb-1 block text-sm text-slate-200">
                    Código de origen (OEM)
                  </label>
                  <input
                    id="editar-codorigen"
                    type="text"
                    value={formEditar.codOrigen}
                    onChange={(e) => setFormEditar({ ...formEditar, codOrigen: e.target.value })}
                    placeholder="Ej: 20998367"
                    className="w-full rounded-lg border border-slate-500 bg-[#0F172A] p-3 text-white"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="editar-nombre" className="mb-1 block text-sm text-slate-200">
                  Nombre *
                </label>
                <input
                  id="editar-nombre"
                  type="text"
                  required
                  value={formEditar.nombre}
                  onChange={(e) => setFormEditar({ ...formEditar, nombre: e.target.value })}
                  className="w-full rounded-lg border border-slate-500 bg-[#0F172A] p-3 text-white"
                />
              </div>

              <div>
                <label htmlFor="editar-categoria" className="mb-1 block text-sm text-slate-200">
                  Categoría
                </label>
                <input
                  id="editar-categoria"
                  type="text"
                  placeholder="Ej: Filtros, Frenos, Motor..."
                  value={formEditar.categoria}
                  onChange={(e) => setFormEditar({ ...formEditar, categoria: e.target.value })}
                  className="w-full rounded-lg border border-slate-500 bg-[#0F172A] p-3 text-white"
                />
              </div>

              <div>
                <label htmlFor="editar-proveedor" className="mb-1 block text-sm text-slate-200">
                  Proveedor
                </label>
                <input
                  id="editar-proveedor"
                  type="text"
                  value={formEditar.proveedor}
                  onChange={(e) => setFormEditar({ ...formEditar, proveedor: e.target.value })}
                  className="w-full rounded-lg border border-slate-500 bg-[#0F172A] p-3 text-white"
                />
              </div>

              <div>
                <label htmlFor="editar-telefono" className="mb-1 block text-sm text-slate-200">
                  Teléfono del proveedor
                </label>
                <input
                  id="editar-telefono"
                  type="text"
                  value={formEditar.telefono}
                  onChange={(e) => setFormEditar({ ...formEditar, telefono: e.target.value })}
                  className="w-full rounded-lg border border-slate-500 bg-[#0F172A] p-3 text-white"
                />
              </div>

              <div className="border-t border-slate-600 pt-3">
                <label htmlFor="nuevo-precio-venta" className="block text-sm text-slate-200 mb-2">
                  Precio de venta (para todas las sucursales)
                </label>
                <input
                  id="nuevo-precio-venta"
                  type="number"
                  min="0"
                  step="0.01"
                  value={nuevoPrecioVenta}
                  onChange={(e) => setNuevoPrecioVenta(e.target.value)}
                  className="w-full rounded-lg border border-slate-500 bg-[#0F172A] p-3 text-white"
                />
                <p className="mt-1 text-xs text-slate-400">
                  El precio se aplica igual en todas las sucursales al mismo tiempo;
                  el nombre, la categoría y el proveedor también valen para todas.
                </p>
              </div>

              {errorPrecio && <p className="text-rose-400 text-sm">{errorPrecio}</p>}

              <div className="flex justify-end gap-3 pt-1">
                <button
                  type="button"
                  disabled={guardandoPrecio}
                  onClick={() => setProductoEditar(null)}
                  className="rounded-lg bg-slate-600 px-4 py-2 text-white disabled:opacity-50 hover:bg-slate-500"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={guardandoPrecio}
                  className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white disabled:opacity-50 hover:bg-blue-500"
                >
                  {guardandoPrecio ? 'Guardando...' : 'Guardar cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Kardex por producto (de la tienda que se está viendo) */}
      {esAdmin && productoSeleccionadoKardex && (
        <Kardex
          producto={productoSeleccionadoKardex}
          idTienda={tiendaSeleccionada}
          tiendaNombre={nombreTiendaActual()}
          onClose={() => setProductoSeleccionadoKardex(null)}
        />
      )}

      {/* Modal: eliminar producto (con aviso de si se puede o no) */}
      {esAdmin && modalEliminar && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-600 bg-[#25364B] p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-white mb-4">Eliminar producto</h2>
            <p className="text-slate-200 mb-4">
              Producto: <strong>{modalEliminar.producto.nombre}</strong>
            </p>

            {modalEliminar.cargando && (
              <p className="rounded-lg border border-slate-600 bg-[#0F172A] p-3 text-sm text-slate-300">
                Verificando si el producto puede eliminarse...
              </p>
            )}

            {!modalEliminar.cargando && modalEliminar.estado && (
              modalEliminar.estado.puede_eliminar ? (
                <div className="space-y-3">
                  <p className="rounded-lg border border-emerald-700 bg-emerald-950 p-3 text-sm text-emerald-200">
                    Este producto <strong>puede eliminarse</strong>: su stock está en 0
                    en todas las tiendas desde hace más de 1 mes y ya no quedan ventas
                    que lo referencien.
                  </p>
                  <p className="text-xs text-slate-400">
                    El borrado es definitivo: también se eliminan su historial de
                    kardex y sus filas de inventario.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="rounded-lg border border-amber-700 bg-amber-950 p-3 text-sm text-amber-200">
                    Este producto <strong>no</strong> se puede eliminar todavía:
                  </p>
                  <ul className="list-disc space-y-2 pl-5 text-sm text-slate-300">
                    {modalEliminar.estado.bloqueos.map((b, i) => (
                      <li key={i}>{b.mensaje}</li>
                    ))}
                  </ul>
                  {modalEliminar.estado.fecha_eliminable && (
                    <p className="text-xs text-slate-400">
                      Fecha estimada en que podrá eliminarse:{' '}
                      {modalEliminar.estado.fecha_eliminable}
                    </p>
                  )}
                  <div className="rounded-lg border border-slate-700 bg-[#0F172A] p-3 text-xs text-slate-400">
                    Stock por tienda:{' '}
                    {modalEliminar.estado.tiendas
                      .map((t) => `${t.tienda}: ${Number(t.stock)}`)
                      .join(' · ')}
                  </div>
                </div>
              )
            )}

            {errorEliminar && (
              <p className="mt-3 rounded-lg border border-rose-800 bg-rose-950 p-3 text-sm text-rose-200">
                {errorEliminar}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-3 border-t border-slate-600 pt-4">
              <button
                type="button"
                onClick={() => setModalEliminar(null)}
                className="rounded-lg bg-slate-600 px-4 py-2 text-white hover:bg-slate-500"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={eliminando || !modalEliminar.estado?.puede_eliminar}
                onClick={confirmarEliminar}
                className="rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {eliminando ? 'Eliminando...' : 'Eliminar definitivamente'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: stock del producto en las demás tiendas (clic en la
          insignia de stock). Solo consulta para todos los roles: el
          traspaso se hace con el botón ⇄ de la columna Acciones. */}
      {modalPedir && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-600 bg-[#25364B] p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-white mb-2">
              Stock en las demás tiendas
            </h2>
            <p className="text-slate-200">
              Producto: <strong>{modalPedir.producto.nombre}</strong>
            </p>
            <p className="text-sm text-slate-400 mb-4">
              Tienda actual: <strong>{nombreTiendaActual()}</strong> · Stock actual:{' '}
              <span className={`font-bold ${
                modalPedir.producto.stock > 0 ? 'text-amber-300' : 'text-rose-300'
              }`}>
                {modalPedir.producto.stock}
              </span>{' '}
              unidades
            </p>

            {modalPedir.cargando && (
              <p className="rounded-lg border border-slate-600 bg-[#0F172A] p-3 text-sm text-slate-300">
                Cargando el stock de las demás tiendas...
              </p>
            )}

            {!modalPedir.cargando && (
              <>
                <p className="mb-2 text-sm text-slate-300">
                  Stock del producto en las demás tiendas:
                </p>

                <div className="space-y-2">
                  {(modalPedir.tiendas || [])
                    .filter((t) => String(t.id_tienda) !== idTiendaVista)
                    .sort((a, b) => Number(b.stock) - Number(a.stock))
                    .map((t) => {
                      const tieneStock = Number(t.stock) > 0;
                      return (
                        <div
                          key={t.id_tienda}
                          className="flex w-full items-center justify-between rounded-lg border border-slate-700 p-3"
                        >
                          <span className="font-semibold">{t.nombre}</span>
                          <span className={tieneStock ? 'font-bold text-slate-100' : 'text-slate-400'}>
                            {Number(t.stock)} en stock
                          </span>
                        </div>
                      );
                    })}
                </div>

                {Array.isArray(modalPedir.tiendas)
                  && !errorPedir
                  && modalPedir.tiendas.filter(
                    (t) => String(t.id_tienda) !== idTiendaVista
                  ).length === 0 && (
                  <p className="rounded-lg border border-slate-600 bg-[#0F172A] p-3 text-sm text-slate-400">
                    No hay otras tiendas registradas.
                  </p>
                )}

                {Array.isArray(modalPedir.tiendas)
                  && !errorPedir
                  && modalPedir.tiendas.some(
                    (t) => String(t.id_tienda) !== idTiendaVista
                  ) && !modalPedir.tiendas.some(
                    (t) => String(t.id_tienda) !== idTiendaVista && Number(t.stock) > 0
                  ) && (
                  <p className="mt-2 rounded-lg border border-slate-600 bg-[#0F172A] p-3 text-sm text-slate-400">
                    Ninguna de las demás tiendas tiene existencias de este producto.
                    {esAdmin
                      && ' Para reponer, registra una entrada de stock con doble clic en el producto.'}
                  </p>
                )}

                {errorPedir && (
                  <p className="mt-3 rounded-lg border border-rose-800 bg-rose-950 p-3 text-sm text-rose-200">
                    {errorPedir}
                  </p>
                )}

                <div className="mt-5 flex flex-wrap items-center justify-end gap-3 border-t border-slate-600 pt-4">
                  <p className="mr-auto text-xs text-slate-400">
                    {esAdmin
                      ? 'Para mover unidades entre tiendas usa el traspaso (⇄) en la columna Acciones.'
                      : 'Solo consulta: llama a la otra tienda o envía al cliente allá.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setModalPedir(null)}
                    className="rounded-lg bg-slate-600 px-4 py-2 text-white hover:bg-slate-500"
                  >
                    Cerrar
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Modal: traspasar producto a otra tienda (no cuenta como venta) */}
      {esAdmin && modalTraspaso && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-600 bg-[#25364B] p-6 shadow-2xl">
            <h2 className="text-xl font-bold text-white mb-4">Traspasar producto</h2>
            <p className="text-slate-200 mb-3">
              Producto: <strong>{modalTraspaso.producto.nombre}</strong>
            </p>
            <p className="text-xs text-slate-400 mb-4">
              El traspaso mueve unidades entre tiendas: se refleja en el kardex pero
              no cuenta como venta (no suma al dashboard ni a ventas por producto).
            </p>

            <div className="bg-[#0F172A] p-3 rounded-lg mb-4 text-sm border border-slate-700 space-y-1">
              <p className="text-slate-300">
                Origen: <strong>{nombreTiendaActual()}</strong> · Stock:{' '}
                <strong>{modalTraspaso.producto.stock}</strong> unidades
              </p>
              {!modalTraspaso.cargando && Array.isArray(modalTraspaso.tiendas) && (
                <p className="text-xs text-slate-400">
                  Stock en las demás tiendas:{' '}
                  {modalTraspaso.tiendas
                    .filter((t) => String(t.id_tienda) !== String(tiendaSeleccionada))
                    .map((t) => `${t.nombre}: ${Number(t.stock)}`)
                    .join(' · ') || '—'}
                </p>
              )}
            </div>

            <label htmlFor="traspaso-destino" className="block text-sm text-slate-200 mb-2">
              Tienda de destino
            </label>
            <select
              id="traspaso-destino"
              value={traspasoDestino}
              onChange={(e) => setTraspasoDestino(e.target.value)}
              className="w-full rounded-lg border border-slate-500 bg-[#0F172A] p-3 text-white mb-4"
            >
              <option value="">Selecciona la tienda destino...</option>
              {(modalTraspaso.tiendas || [])
                .filter((t) => String(t.id_tienda) !== String(tiendaSeleccionada))
                .map((t) => (
                  <option key={t.id_tienda} value={t.id_tienda}>
                    {t.nombre} — {Number(t.stock)} en stock
                  </option>
                ))}
            </select>

            <label htmlFor="traspaso-cantidad" className="block text-sm text-slate-200 mb-2">
              Cantidad a traspasar
            </label>
            <input
              id="traspaso-cantidad"
              type="number"
              min="1"
              step="1"
              max={modalTraspaso.producto.stock}
              value={traspasoCantidad}
              onChange={(e) => setTraspasoCantidad(e.target.value)}
              className="w-full rounded-lg border border-slate-500 bg-[#0F172A] p-3 text-white mb-4"
            />

            {errorTraspaso && <p className="text-rose-400 text-sm mb-3">{errorTraspaso}</p>}

            <div className="flex justify-end gap-3">
              <button
                type="button"
                disabled={guardandoTraspaso}
                onClick={() => setModalTraspaso(null)}
                className="rounded-lg bg-slate-600 px-4 py-2 text-white disabled:opacity-50 hover:bg-slate-500"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={guardandoTraspaso || modalTraspaso.cargando}
                onClick={confirmarTraspaso}
                className="rounded-lg bg-cyan-600 px-4 py-2 font-semibold text-white disabled:opacity-50 hover:bg-cyan-500"
              >
                {guardandoTraspaso ? 'Traspasando...' : 'Traspasar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {esAdmin && modalAbierto && (
        <FormProducto
          idTienda={tiendaSeleccionada}
          onClose={() => setModalAbierto(false)}
          onGuardar={guardarProducto}
        />
      )}
    </div>
  );
}
