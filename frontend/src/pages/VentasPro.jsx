import React, { useEffect, useState } from 'react';
import { 
  Search, 
  ShoppingCart, 
  Trash2, 
  Plus, 
  Minus, 
  CreditCard, 
  Banknote, 
  QrCode, 
  CheckCircle, 
  Receipt,
  Pencil,
  Check,
  X
} from 'lucide-react';
import useAutoRefetch from '../hooks/useAutoRefetch';

// Precio con la rebaja del 5% (redondeado al centavo, igual que el backend).
const precioConRebaja = (precioLista) => Math.round(precioLista * 0.95 * 100) / 100;

// Precio FINAL que se cobra por articulo: el ajustado por el vendedor o,
// si no lo ajusto, la lista (con factura) o la lista con la rebaja del
// 5% (sin factura).
const precioEfectivo = (item, conFactura) =>
  item.precioEditado ?? (conFactura ? item.precioLista : precioConRebaja(item.precioLista));

// Piso de edicion segun la seleccion: con factura nunca menor a la
// lista; sin factura nunca menor a la lista con la rebaja del 5%.
const pisoDeEdicion = (item, conFactura) =>
  conFactura ? item.precioLista : precioConRebaja(item.precioLista);

export default function VentasPro({ usuario }) {
  const [productos, setProductos] = useState([]);
  const [cargandoProductos, setCargandoProductos] = useState(true);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [nombreCliente, setNombreCliente] = useState('Consumidor final');
  const [ventaRegistrada, setVentaRegistrada] = useState(null);

  // silencioso = true evita el parpadeo de "Cargando" en la auto-actualización.
  const cargarProductos = async (silencioso = false) => {
    if (!silencioso) setCargandoProductos(true);
    try {
      const respuesta = await fetch('/ventas/productos', {
        credentials: 'include',
      });
      const datos = await respuesta.json();
      if (!respuesta.ok) throw new Error(datos.error || 'No se pudieron cargar los productos');
      const lista = datos.map((p) => ({
        id: p.id,
        codOrigen: p.codOrigi ?? '',
        codigo: p.codigo ?? '',
        nombre: p.nombre ?? '',
        precio: Number(p.precio_venta ?? 0),
        stock: Number(p.stock ?? 0),
      }));
      setProductos(lista);
      // Si el admin cambió un precio mientras el carrito está abierto,
      // el carrito se actualiza solo con el precio vigente. Un precio
      // EDITADO por el vendedor se conserva, pero nunca por debajo del
      // piso de la selección actual (lista o lista con rebaja del 5%).
      setCarrito((anterior) => anterior.map((item) => {
        const actual = lista.find((p) => p.id === item.id);
        if (!actual) return item;
        const precioLista = actual.precio;
        let precioEditado = item.precioEditado;
        if (precioEditado != null
            && precioEditado < pisoDeEdicion({ precioLista }, conFactura)) {
          precioEditado = pisoDeEdicion({ precioLista }, conFactura);
        }
        return { ...item, stock: actual.stock, precioLista, precioEditado };
      }));
      setError('');
    } catch (err) {
      if (!silencioso) setError(err.message);
    } finally {
      if (!silencioso) setCargandoProductos(false);
    }
  };

  useEffect(() => {
    cargarProductos();
  }, []);

  // Precios y stock se refrescan solos: la página del vendedor siempre
  // muestra lo último sin tener que recargar. Con ~3000 productos se
  // espacia a 30 s para no saturar la conexión con Turso.
  useAutoRefetch(() => { cargarProductos(true); }, 30000);

  const [busqueda, setBusqueda] = useState('');
  const [carrito, setCarrito] = useState([]);
  const [metodoPago, setMetodoPago] = useState('efectivo');
  const [montoPagado, setMontoPagado] = useState('');
  const [ventaExitosa, setVentaExitosa] = useState(false);
  const [conFactura, setConFactura] = useState(true);
  // Edicion del precio de un articulo del carrito: el valor editado es
  // el precio FINAL que se cobra. Piso: con factura la lista; sin
  // factura la lista con la rebaja del 5%.
  const [editandoPrecioId, setEditandoPrecioId] = useState(null);
  const [precioInput, setPrecioInput] = useState('');
  const [precioOriginalEdicion, setPrecioOriginalEdicion] = useState(null);
  const [errorPrecioEdicion, setErrorPrecioEdicion] = useState('');

  // Filtrar productos y ordenar: primero los que tienen MAS stock y al
  // final los que no tienen (agotados). Entre cantidades iguales se
  // ordena alfabeticamente para que la lista no "salte" entre refrescos.
  const productosFiltrados = productos
    .filter(p =>
      p.nombre.toLowerCase().includes(busqueda.toLowerCase()) ||
      p.codigo.toLowerCase().includes(busqueda.toLowerCase()) ||
      p.codOrigen.toLowerCase().includes(busqueda.toLowerCase())
    )
    .sort((a, b) => {
      if (a.stock !== b.stock) return b.stock - a.stock;
      return a.nombre.localeCompare(b.nombre, 'es');
    });

  // Agregar producto al carrito
  const agregarAlCarrito = (producto) => {
    if (producto.stock <= 0) {
      alert('Producto agotado');
      return;
    }

    const existe = carrito.find(item => item.id === producto.id);
    if (existe) {
      if (existe.cantidad >= producto.stock) {
        alert('No hay suficiente stock disponible');
        return;
      }
      setCarrito(carrito.map(item =>
        item.id === producto.id ? { ...item, cantidad: item.cantidad + 1 } : item
      ));
    } else {
      // precioLista = precio oficial del catalogo; precioEditado = precio
      // FINAL ajustado por el vendedor (null = precio por defecto).
      setCarrito([...carrito, {
        ...producto,
        precioLista: producto.precio,
        precioEditado: null,
        cantidad: 1
      }]);
    }
  };

  // Modificar cantidades en el carrito
  const cambiarCantidad = (id, cambio) => {
    setCarrito(carrito.map(item => {
      if (item.id === id) {
            const nuevaCant = item.cantidad + cambio;
            if (nuevaCant <= 0) return null;
            if (nuevaCant > item.stock) {
            alert('Límite de stock alcanzado');
            return item;
            }
            return { ...item, cantidad: nuevaCant };
        }
    return item;
    } ).filter(Boolean) );
  };

  // Eliminar producto del carrito
  const eliminarDelCarrito = (id) => {
    setCarrito(carrito.filter(item => item.id !== id));
  };

  // Edicion del precio de un articulo: se abre al hacer clic en el
  // precio del carrito (que siempre muestra el precio de venta/base).
  // El valor editado es el PRECIO FINAL que se cobra. Piso: con factura
  // la lista; sin factura la lista -5%.
  const abrirEdicionPrecio = (item) => {
    setErrorPrecioEdicion('');
    const precioActual = item.precioEditado ?? item.precioLista;
    setPrecioOriginalEdicion(precioActual);
    setPrecioInput(String(precioActual));
    setEditandoPrecioId(item.id);
  };

  const guardarPrecioItem = (item) => {
    const precio = Number(precioInput);
    if (precioInput.trim() === '' || !Number.isFinite(precio) || precio < 0) {
      setErrorPrecioEdicion('Introduce un precio válido.');
      return;
    }
    if (precio === precioOriginalEdicion) {
      // No cambió el número: el artículo queda tal como estaba.
      cancelarEdicionPrecio();
      return;
    }
    const piso = pisoDeEdicion(item, conFactura);
    if (precio < piso) {
      setErrorPrecioEdicion(`No debe de ser menor a $${piso.toFixed(2)}.`);
      return;
    }
    setCarrito(carrito.map((it) =>
      it.id === item.id ? { ...it, precioEditado: precio } : it
    ));
    setEditandoPrecioId(null);
    setErrorPrecioEdicion('');
  };

  const cancelarEdicionPrecio = () => {
    setEditandoPrecioId(null);
    setErrorPrecioEdicion('');
  };

  // Al cambiar con/sin factura, los precios editados deben seguir
  // cumpliendo el piso de la nueva seleccion (lista o lista -5%).
  const elegirFactura = (nuevoConFactura) => {
    setConFactura(nuevoConFactura);
    setCarrito((anterior) => anterior.map((item) => {
      if (item.precioEditado == null) return item;
      const piso = pisoDeEdicion(item, nuevoConFactura);
      if (item.precioEditado >= piso) return item;
      return { ...item, precioEditado: piso };
    }));
  };

  // Cálculos de venta: el precio de venta ya ES el precio con factura.
  // Con factura: la lista (o el precio final ajustado). Sin factura: la
  // lista con la rebaja del 5%, o el precio final ajustado (que nunca
  // puede quedar por debajo de la lista con rebaja).
  const subtotal = carrito.reduce(
    (acc, item) => acc + (item.precioEditado ?? item.precioLista) * item.cantidad,
    0
  );

  const totalSinFactura = carrito.reduce(
    (acc, item) => acc + precioEfectivo(item, false) * item.cantidad,
    0
  );
  const descuentoSinFactura = Math.max(0, subtotal - totalSinFactura);

  const totalActual = conFactura ? subtotal : totalSinFactura;

  const monto = Number(montoPagado);

  const cambio = metodoPago === 'efectivo' &&
    montoPagado !== '' &&
    Number.isFinite(monto)
      ? Math.max(0, monto - totalActual)
    : 0;

  const procesarVenta = async (e, emitirFactura) => {
    e.preventDefault();
    // Con factura se cobra el precio de venta (o el ajustado); sin
    // factura ese mismo precio con la rebaja del 5%.
    const totalAPagar = emitirFactura ? subtotal : totalSinFactura;
    if (guardando) return;
    if (carrito.length === 0) {
      setError('El carrito está vacío');
      return;
    }
    if (!nombreCliente.trim()) {
      setError('Indica el nombre del cliente');
      return;
    }
    if ( metodoPago === 'efectivo' && ( montoPagado === '' || !Number.isFinite(monto) || monto < totalAPagar  ) ) {
        setError('El monto pagado es insuficiente');
        return;
    }
    setError('');
    setGuardando(true);
    try {
      const respuesta = await fetch('/ventas', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre_cliente: nombreCliente.trim(),
          forma_pago: metodoPago,
          con_factura: emitirFactura,
          detalles: carrito.map((item) => ({
            id_producto: item.id,
            cantidad: item.cantidad,
            // Precio FINAL cobrado cuando el vendedor lo ajusto. Si no
            // viene, el backend aplica la lista (con factura) o la lista
            // con la rebaja del 5% (sin factura).
            precio_venta: item.precioEditado,
          })),
        }),
      });
      const datos = await respuesta.json();
      if (!respuesta.ok) throw new Error(datos.error || 'No se pudo registrar la venta');
      setConFactura(emitirFactura);
      setVentaRegistrada({
        id: datos.id_venta,
        total: Number(datos.total),
        metodoPago,
        cambio: metodoPago === 'efectivo'
                                ? Math.max(0, monto - totalAPagar)
                                : 0,
        emitirFactura,
      });
      setVentaExitosa(true);
      await cargarProductos();
    } catch (err) {
      setError(err.message);
    } finally {
      setGuardando(false);
    }
  };

  const nuevaVenta = () => {
    setCarrito([]);
    setMontoPagado('');
    setVentaExitosa(false);
    setVentaRegistrada(null);
    setBusqueda('');
    setError('');
    setNombreCliente('Consumidor final');
    cancelarEdicionPrecio();
    cargarProductos();
  };



  /*de aqui para abajo es el codigo de la pagina de ventas, es decir el html y css de la pagina de ventas */

  return (
    <div className="relative flex flex-col lg:flex-row bg-slate-900 lg:h-[calc(100vh-4rem)] lg:overflow-hidden">

      {/* Mensajes de estado */}
      {error && (
        <div role="alert" className="absolute top-2 left-1/2 -translate-x-1/2 z-40 bg-red-100 border border-red-300 text-red-800 px-4 py-2 rounded-lg shadow-lg max-w-lg">
          {error}
        </div>
      )}
      {/* SECCIÓN IZQUIERDA: Catálogo de Productos */}
      <div className="p-4 sm:p-6 lg:flex-1 flex flex-col lg:overflow-hidden">
        
        {/* Cabecera y Buscador */}
        <div className="mb-6 flex flex-wrap justify-between items-center gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-100">Punto de Venta</h1>
            <p className="text-slate-200 text-xs">Selecciona o busca productos para agregar a la nota de venta</p>
            {usuario?.tienda && (
              <p className="mt-1 inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-0.5 text-xs font-bold text-blue-300">
                Tu tienda: {usuario.tienda}
              </p>
            )}
          </div>
          <div className="relative w-full sm:w-72">
            <Search className=" absolute left-3 top-2.5 text-slate-400" size={18} />
            <input
              type="text"
              placeholder="Busca por codOrigen, código o nombre..." /*este es el buscador de productos */
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-slate-300 border border-slate-100 rounded-xl text-sm text-slate-900 font-semibold placeholder:font-normal placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
            />
          </div>
        </div>

        {/* Grid de Tarjetas de Productos: en móvil crece con la página y en
            escritorio desliza dentro de su panel */}
        <div className="lg:flex-1 lg:overflow-y-auto lg:pr-2">
          <div className="bg-slate-300 rounded-xl border border-slate-200 overflow-x-auto">

            <table className="w-full text-left">
              <thead className="bg-slate-800 border-b border-slate-200">
                <tr>
                  <th title="Código y código de origen (OEM)" className="px-3 py-2 text-xs font-semibold text-slate-100">
                    Código
                  </th>
                  <th className="px-3 py-2 text-xs font-semibold text-slate-100">
                    Producto
                  </th>
                  <th className="px-3 py-2 text-xs font-semibold text-slate-100">
                    Precio
                  </th>
                  <th className="px-3 py-2 text-xs font-semibold text-slate-100 text-right">
                    Stock
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-100">
                {productosFiltrados.map((p) => (
                  <tr
                    key={p.id}
                    onClick={() => agregarAlCarrito(p)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="px-3 py-2">
                      <div className="text-sm font-mono font-bold text-slate-900">
                        {p.codigo || '—'}
                      </div>
                      <div className="text-[11px] font-mono text-slate-600">
                        {p.codOrigen || ''}
                      </div>
                    </td>

                    <td className="px-3 py-2">
                      <span
                        className="block max-w-[240px] truncate text-sm font-semibold text-slate-900"
                        title={p.nombre}
                      >
                        {p.nombre}
                      </span>
                    </td>

                    <td className="px-3 py-2">
                      <span className="whitespace-nowrap text-sm font-bold text-slate-900">
                        ${p.precio.toFixed(2)}
                      </span>
                    </td>

                    <td className="px-3 py-2 text-right">
                      <span
                      /** condicion para que cuando el stock este bajo 5 me muestre en rojo */
                        className={`text-[12px] px-2 py-1 rounded-md font-bold ${
                          p.stock > 5
                            ? "bg-slate-100 text-black"
                            : "bg-amber-100 text-red-600"
                        }`}
                      >
                        {p.stock} pzas
                      </span>
                    </td>
                  </tr>
                ))}
                {cargandoProductos && <tr><td colSpan={4} className="p-4 text-center">Cargando productos...</td></tr>}
                {!cargandoProductos && productosFiltrados.length === 0 && <tr><td colSpan={4} className="p-4 text-center">No hay productos para mostrar.</td></tr>}
              </tbody>
            </table>

          </div>
        </div>
      </div>

      {/* SECCIÓN DERECHA: Carrito y Cobro (más ancha, sin scroll interno) */}
      <div className="w-full lg:w-[26rem] bg-slate-00 border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col shadow-lg">
        
        {/* Encabezado del Carrito */}
        <div className="p-3 border-b border-slate-200 flex items-center gap-2 bg-slate-500 shrink-0">
          <ShoppingCart className="text-red-500" size={25} />
          <h2 className="font-bold text-slate-100">Orden de Venta</h2>
          <span className="ml-auto bg-blue-100 text-blue-700 text-xs font-bold px-2 py-0.5 rounded-full">
            {carrito.reduce((acc, item) => acc + item.cantidad, 0)} ítems
          </span>
        </div>

        {/* Lista de Ítems en Carrito: en móvil se limita para que el cobro
            quede a la vista; en escritorio desliza dentro del panel */}
        <div className="max-h-[45vh] overflow-y-auto p-4 space-y-3 divide-y divide-slate-100 lg:max-h-none lg:flex-1 lg:min-h-0">
          {carrito.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-400 text-center p-6">
              <ShoppingCart size={48} className="mb-2 stroke-1 text-red-500" />
              <p className="text-sm text-slate-300">El carrito está vacío</p>
              <p className="text-xs text-slate-400 mt-1">Haz clic en los productos para agregarlos</p>
            </div>
          ) : (
            carrito.map((item) => (
              <div key={item.id} className="pt-3 first:pt-0 flex justify-between items-center">
                <div className="flex-1 min-w-0 pr-2">
                  <h4 className="text-sm font-semibold text-slate-100 truncate">{item.nombre}</h4>

                  {editandoPrecioId === item.id ? (
                    <form
                      onSubmit={(e) => { e.preventDefault(); guardarPrecioItem(item); }}
                      className="mt-1 flex flex-wrap items-center gap-1"
                    >
                      <input
                        type="number"
                        step="0.01"
                        min={pisoDeEdicion(item, conFactura)}
                        value={precioInput}
                        onChange={(e) => setPrecioInput(e.target.value)}
                        autoFocus
                        aria-label={`Precio de venta de ${item.nombre}`}
                        title={`No debe de ser menor a $${pisoDeEdicion(item, conFactura).toFixed(2)}`}
                        className="w-24 rounded-md border border-blue-500 bg-slate-200 px-2 py-1 text-xs font-bold text-black outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="submit"
                        aria-label="Guardar precio"
                        className="rounded-md bg-blue-600 p-1 text-white hover:bg-blue-500"
                      >
                        <Check size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={cancelarEdicionPrecio}
                        aria-label="Cancelar edición de precio"
                        className="rounded-md bg-slate-600 p-1 text-white hover:bg-slate-500"
                      >
                        <X size={13} />
                      </button>
                      {errorPrecioEdicion && (
                        <p className="w-full text-[11px] font-semibold text-red-600">
                          {errorPrecioEdicion}
                        </p>
                      )}
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => abrirEdicionPrecio(item)}
                      title="Editar el precio de esta venta"
                      className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-100 underline decoration-dotted hover:text-blue-300"
                    >
                      <span>${(item.precioEditado ?? item.precioLista).toFixed(2)} c/u</span>
                      <Pencil size={11} />
                      {item.precioEditado != null && (
                        <span className="font-bold text-amber-300">(editado)</span>
                      )}
                    </button>
                  )}
                </div>
                
                {/* Controles de Cantidad */}
                <div className="flex items-center gap-2">
                  <div className="flex items-center border border-blue-500 rounded-lg bg-slate-200 h-7">
                    <button
                      onClick={() => cambiarCantidad(item.id, -1)}
                      className="px-1.5 h-full hover:bg-slate-400 text-slate-900 rounded-l-lg"
                    >
                      <Minus size={14} />
                    </button>
                    <span className="px-1 text-xs font-bold text-black leading-none">{item.cantidad}</span>
                    <button
                      onClick={() => cambiarCantidad(item.id, 1)}
                      className="px-1.5 h-full hover:bg-slate-400 text-slate-900 rounded-r-lg"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                  
                  <button
                    onClick={() => eliminarDelCarrito(item.id)}
                    className="p-1 text-slate-300 hover:text-rose-500 transition-colors"
                  >
                    <Trash2 size={20} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Cliente: gris "plomo" con el valor por defecto, oscuro al escribir */}
        <div className="px-4 pt-2 pb-1 bg-slate-300 shrink-0">
          <label className="block text-xs font-bold text-slate-700 mb-1">Nombre del cliente</label>
          <input
            value={nombreCliente}
            onChange={(e) => setNombreCliente(e.target.value)}
            className={`w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm ${
              nombreCliente.trim() === 'Consumidor final'
                ? 'text-slate-500'
                : 'text-slate-900 font-semibold'
            }`}
            placeholder="Nombre del cliente"
          />
        </div>

        {/* Totales y Métodos de Pago: SIEMPRE visibles, sin scroll interno.
            Solo la lista de artículos arriba se desliza cuando hay muchos. */}
        <div className="px-4 py-2.5 border-t border-slate-100 bg-slate-300 space-y-2 shrink-0">
          
          <div className="space-y-0.5 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>Subtotal (precio de venta):</span>
              <span>Bs {subtotal.toFixed(2)}</span>
            </div>

            <div className="flex justify-between">
              <span>Rebaja sin factura (5%):</span>
              <span className="font-semibold text-emerald-700">
                -Bs {descuentoSinFactura.toFixed(2)}
              </span>
            </div>

            <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-900">
              <span>Total con factura:</span>
              <span className="text-blue-600">${subtotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold text-slate-900 pt-1 border-t border-slate-900">
              <span>Total sin factura:</span>
              <span className="text-red-600">${totalSinFactura.toFixed(2)}</span>
            </div>
          </div>

          {/* Selección de cobro: con o sin factura (define el piso del
              precio editable y cuánto se cobra) */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => elegirFactura(false)}
              className={`p-1.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 ${
                !conFactura ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              Cobrar sin factura
            </button>
            <button
              type="button"
              onClick={() => elegirFactura(true)}
              className={`p-1.5 rounded-lg border text-xs font-bold flex items-center justify-center gap-1 ${
                conFactura ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              Cobrar con factura
            </button>
          </div>
          <div className="flex justify-between text-sm font-bold text-slate-900">
            <span>Total a cobrar:</span>
            <span className={conFactura ? 'text-blue-600' : 'text-red-600'}>
              ${totalActual.toFixed(2)}
            </span>
          </div>

          {/* Selección Método de Pago */}
          <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-900">
            <button
              onClick={() => setMetodoPago('efectivo')}
              className={`p-1.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-0.5 ${
                metodoPago === 'efectivo' ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              <Banknote size={16} /> Efectivo
            </button>
            <button
              onClick={() => setMetodoPago('tarjeta')}
              className={`p-1.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-0.5 ${
                metodoPago === 'tarjeta' ? 'bg-red-600 border-blue-600 text-white' : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              <CreditCard size={16} /> Tarjeta
            </button>
            <button
              onClick={() => setMetodoPago('qr')}
              className={`p-1.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-0.5 ${
                metodoPago === 'qr' ? 'bg-red-600 border-blue-600 text-white' : 'bg-white border-slate-300 text-slate-700'
              }`}
            >
              <QrCode size={16} /> QR / Transf.
            </button>
          </div>

          {/* Cálculo de Cambio si es en Efectivo */}
          {metodoPago === 'efectivo' && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Monto Entregado</label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={montoPagado}
                  onChange={(e) => setMontoPagado(e.target.value)}
                  className="w-full p-1.5 border border-slate-300 rounded-lg text-sm font-bold text-slate-800 outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">Cambio a Devolver</label>
                <div className="p-1.5 bg-emerald-50 border border-emerald-200 rounded-lg text-sm font-bold text-emerald-700">
                  ${cambio.toFixed(2)}
                </div>
              </div>
            </div>
          )}

          {/* Botón Completar Venta */}
          <button
            onClick={(e) => procesarVenta(e, conFactura)}
            disabled={carrito.length === 0 || guardando}
            className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold transition-all shadow-md flex items-center justify-center gap-2"
          >
            <Receipt size={18} />
            {conFactura ? 'Registrar venta (con factura)' : 'Registrar venta (sin factura)'}
          </button>
        </div>
      </div>


      {/* Modal de Confirmación / Recibo de Venta */}
      {ventaExitosa && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl shadow-2xl p-6 w-full max-w-sm text-center">
            <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-3">
              <CheckCircle size={32} />
            </div>
            <h3 className="text-lg font-bold text-slate-800">¡Venta Registrada!</h3>
            <p className="text-xs text-slate-500 mt-1">El stock ha sido descontado del inventario automáticamente.</p>
            
            <p className="text-xs text-slate-600 mt-2">Venta #{ventaRegistrada?.id}. {conFactura ? 'La factura fiscal aún debe emitirse por separado.' : 'Venta sin factura.'}</p>
            <div className="my-4 p-3 bg-slate-50 rounded-lg text-left text-xs space-y-1 border border-slate-200">
              <div className="flex justify-between text-slate-600"><span>Monto Total:</span> <strong className="text-slate-800">${Number(ventaRegistrada?.total ?? totalActual).toFixed(2)}</strong></div>
              <div className="flex justify-between text-slate-600"><span>Método de Pago:</span> <strong className="uppercase text-slate-800">{ventaRegistrada?.metodoPago}</strong></div>
              {metodoPago === 'efectivo' && (
                <div className="flex justify-between text-slate-600"><span>Cambio Entregado:</span> <strong className="text-emerald-600">${Number(ventaRegistrada?.cambio ?? cambio).toFixed(2)}</strong></div>
              )}
            </div>

            <button
              onClick={nuevaVenta}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-sm transition-colors"
            >
              Aceptar y Nueva Venta
            </button>
          </div>
        </div>
      )}

    </div>
  );
}