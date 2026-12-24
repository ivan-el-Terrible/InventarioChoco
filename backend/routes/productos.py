# Logica de productos: en la nube el stock y los precios viven en inventario.
from auth import roles_permitidos

from flask import Blueprint, request, jsonify, session
from database.database import (
    get_db, tienda_actual, tienda_param, tiendas_activas, invalidar_cache_tiendas,
    HORA_BOLIVIA, DESFASE_BOLIVIA
)

# La purga automatica conserva las ventas 3 meses: mientras exista una
# venta que referencie al producto, las claves foraneas (siempre activas)
# impiden su borrado fisico. Se reutiliza la misma constante.
from routes.mantenimiento import MESES_PODA


productos_bp = Blueprint("productos", __name__)


def _tienda_del_admin(data):
    """Tienda elegida por el admin en el JSON (None = la por defecto)."""
    if session.get("rol") != "admin":
        return None
    valor = (data or {}).get("id_tienda")
    try:
        return int(valor) if valor else None
    except (TypeError, ValueError):
        return None

# Columnas de productos + stock/precios de la tienda actual.
# Se mantienen los nombres antiguos (codOrigi, tipo, ...) para no romper el frontend.
CONSULTA_PRODUCTOS = """
    SELECT
        p.id,
        p.cod_origen AS codOrigi,
        p.cod_origen,
        p.codigo,
        p.nombre,
        p.categoria AS tipo,
        p.categoria,
        p.descripcion,
        p.marca,
        p.unidad,
        p.proveedor,
        p.telefono_proveedor,
        p.activo,
        COALESCE(i.stock, 0) AS stock,
        COALESCE(i.precio_compra, 0) AS precio_compra,
        COALESCE(i.costo_promedio, 0) AS costo_promedio,
        COALESCE(i.precio_venta, 0) AS precio_venta,
        NULL AS id_proveedor
    FROM productos p
    LEFT JOIN inventario i
        ON i.id_producto = p.id AND i.id_tienda = ?
"""


@productos_bp.route("/tiendas", methods=["GET"])
@roles_permitidos("admin")
def obtener_tiendas():
    """Lista las tiendas para los selectores (la principal va primero).

    Usa el cache de 60 s: el selector se pide en cada pagina y sin cache
    cada visita cuesta una ida y vuelta a Turso (~0.2 s).
    """
    db = get_db()
    try:
        return jsonify(tiendas_activas(db))
    finally:
        db.close()


@productos_bp.route("/tiendas", methods=["POST"])
@roles_permitidos("admin")
def crear_tienda():
    """Crea una tienda para poder ver su inventario con el selector."""
    data = request.get_json(silent=True) or {}
    nombre = str(data.get("nombre") or "").strip()
    direccion = str(data.get("direccion") or "").strip() or None
    if not nombre:
        return jsonify({"error": "El nombre de la tienda es obligatorio"}), 400

    db = get_db()
    try:
        db.execute(
            "INSERT INTO tiendas (nombre, direccion) VALUES (?, ?)",
            (nombre, direccion)
        )
        db.commit()
        invalidar_cache_tiendas()
        return jsonify({"mensaje": "Tienda creada correctamente"}), 201
    except Exception:
        db.rollback()
        return jsonify({"error": "Ya existe una tienda con ese nombre"}), 400
    finally:
        db.close()


@productos_bp.route("/tiendas/<int:id_tienda>", methods=["PATCH"])
@roles_permitidos("admin")
def actualizar_tienda(id_tienda):
    """Edita nombre/dirección de una tienda existente."""
    data = request.get_json(silent=True) or {}
    nombre = str(data.get("nombre") or "").strip()
    direccion = str(data.get("direccion") or "").strip() or None

    if not nombre:
        return jsonify({"error": "El nombre de la tienda es obligatorio"}), 400

    db = get_db()
    try:
        existe = db.execute(
            "SELECT id FROM tiendas WHERE id = ?", (id_tienda,)
        ).fetchone()
        if existe is None:
            return jsonify({"error": "La tienda no existe"}), 404

        db.execute(
            "UPDATE tiendas SET nombre = ?, direccion = ? WHERE id = ?",
            (nombre, direccion, id_tienda)
        )
        db.commit()
        invalidar_cache_tiendas()
        return jsonify({"mensaje": "Tienda actualizada correctamente"})
    except Exception:
        db.rollback()
        return jsonify({"error": "Ya existe una tienda con ese nombre"}), 400
    finally:
        db.close()


@productos_bp.route("/productos/<int:id_producto>/proveedor", methods=["PATCH"])
@roles_permitidos("admin")
def actualizar_proveedor(id_producto):
    """Edita proveedor/teléfono del producto (tabla productos)."""
    data = request.get_json(silent=True) or {}
    proveedor = str(data.get("proveedor") or "").strip() or None
    telefono = str(data.get("telefono_proveedor") or "").strip() or None

    db = get_db()
    try:
        existe = db.execute(
            "SELECT id FROM productos WHERE id = ?", (id_producto,)
        ).fetchone()
        if existe is None:
            return jsonify({"error": "El producto no existe"}), 404

        db.execute(
            """
            UPDATE productos
            SET proveedor = ?, telefono_proveedor = ?
            WHERE id = ?
            """,
            (proveedor, telefono, id_producto)
        )
        db.commit()
        return jsonify({"mensaje": "Proveedor actualizado correctamente"})
    except Exception:
        db.rollback()
        return jsonify({"error": "No se pudo actualizar el proveedor"}), 500
    finally:
        db.close()


@productos_bp.route("/productos", methods=["GET"])
@roles_permitidos("admin", "vendedor")
def obtener_productos():

    db = get_db()

    try:
        id_tienda = tienda_actual(db, session.get("id_tienda"))

        # El administrador puede elegir de qué tienda ver los productos.
        if session.get("rol") == "admin":
            solicitada = request.args.get("id_tienda", type=int)
            if solicitada:
                id_tienda = solicitada

        productos = db.execute(
            CONSULTA_PRODUCTOS + " ORDER BY p.id DESC", (id_tienda,)
        ).fetchall()

        es_admin = session.get("rol") == "admin"

        resultado = []

        for producto in productos:
            datos = dict(producto)

            if not es_admin:
                datos.pop("precio_compra", None)
                datos.pop("costo_promedio", None)
                datos.pop("proveedor", None)
                datos.pop("telefono_proveedor", None)

            resultado.append(datos)

        return jsonify(resultado), 200

    finally:
        db.close()


@productos_bp.route("/productos/exportar", methods=["GET"])
@roles_permitidos("admin")
def exportar_productos():
    """Lista completa de productos con el stock de TODAS las tiendas.

    El boton de Excel del frontend hace UN solo pedido (antes hacia uno por
    tienda); cada ida y vuelta a Turso cuesta ~200 ms.
    Los precios salen de la tienda elegida (?id_tienda=, por defecto la
    principal) y el stock viene por tienda en `stock_por_tienda`.
    """
    db = get_db()
    try:
        id_tienda_precios = tienda_param(
            db,
            session.get("rol"),
            session.get("id_tienda"),
            request.args.get("id_tienda", type=int)
        )

        tiendas = tiendas_activas(db)

        filas = db.execute("""
            SELECT
                p.id,
                p.cod_origen,
                p.codigo,
                p.nombre,
                p.categoria,
                p.descripcion,
                p.marca,
                p.unidad,
                p.proveedor,
                p.telefono_proveedor,
                i.id_tienda AS id_tienda_stock,
                i.stock,
                ip.precio_compra,
                ip.costo_promedio,
                ip.precio_venta
            FROM productos p
            LEFT JOIN inventario i
                ON i.id_producto = p.id
            LEFT JOIN inventario ip
                ON ip.id_producto = p.id AND ip.id_tienda = ?
            ORDER BY p.id
        """, (id_tienda_precios,)).fetchall()

        productos = []
        por_id = {}
        for fila in filas:
            datos = por_id.get(fila["id"])
            if datos is None:
                datos = {
                    "id": fila["id"],
                    "cod_origen": fila["cod_origen"],
                    "codigo": fila["codigo"],
                    "nombre": fila["nombre"],
                    "categoria": fila["categoria"],
                    "descripcion": fila["descripcion"],
                    "marca": fila["marca"],
                    "unidad": fila["unidad"],
                    "proveedor": fila["proveedor"],
                    "telefono_proveedor": fila["telefono_proveedor"],
                    "precio_compra": 0.0,
                    "costo_promedio": 0.0,
                    "precio_venta": 0.0,
                    "stock_por_tienda": {}
                }
                por_id[fila["id"]] = datos
                productos.append(datos)

            if fila["id_tienda_stock"] is not None:
                datos["stock_por_tienda"][str(fila["id_tienda_stock"])] = int(
                    fila["stock"] or 0
                )
            if fila["precio_venta"] is not None:
                datos["precio_compra"] = float(fila["precio_compra"] or 0)
                datos["costo_promedio"] = float(fila["costo_promedio"] or 0)
                datos["precio_venta"] = float(fila["precio_venta"] or 0)

        return jsonify({
            "tiendas": [
                {"id": t["id"], "nombre": t["nombre"]} for t in tiendas
            ],
            "id_tienda_precios": id_tienda_precios,
            "productos": productos
        }), 200

    finally:
        db.close()




"""ahora agregaremos los productos """
@productos_bp.route("/productos", methods=["POST"])
@roles_permitidos("admin")
def crear_producto():

    data = request.get_json(silent=True) or {}

    if not isinstance(data, dict):
        return jsonify({"error": "Envía un objeto JSON válido"}), 400

    nombre = str(data.get("nombre") or "").strip()
    if not nombre:
        return jsonify({"error": "El nombre del producto es obligatorio"}), 400

    try:
        stock_inicial = float(data.get("stock", 0))
        precio_compra = float(data.get("precio_compra", 0) or 0)
        precio_venta = float(data.get("precio_venta", 0) or 0)
    except (TypeError, ValueError):
        return jsonify({
            "error": "El stock y los precios deben ser números válidos"
        }), 400

    if not stock_inicial.is_integer() or stock_inicial <= 0:
        return jsonify({
            "error": "El stock inicial debe ser un número entero mayor a 0"
        }), 400

    if not (0 <= precio_compra < float("inf")) or not (0 <= precio_venta < float("inf")):
        return jsonify({"error": "Los precios deben ser válidos y no negativos"}), 400

    db = get_db()

    try:
        # El admin puede elegir la tienda donde crear el producto.
        id_tienda = tienda_param(
            db,
            session.get("rol"),
            session.get("id_tienda"),
            _tienda_del_admin(data)
        )

        # Acepta los nombres nuevos (cod_origen, categoria) y los antiguos.
        cod_origen = data.get("cod_origen", data.get("codOrigi"))
        categoria = data.get("categoria", data.get("tipo"))

        cursor = db.execute(f"""
            INSERT INTO productos (
                cod_origen,
                codigo,
                nombre,
                categoria,
                descripcion,
                marca,
                unidad,
                proveedor,
                telefono_proveedor,
                fecha
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, {HORA_BOLIVIA})
            """, (
            _texto(cod_origen),
            _texto(data.get("codigo")),
            nombre,
            _texto(categoria),
            _texto(data.get("descripcion")),
            _texto(data.get("marca")),
            _texto(data.get("unidad")),
            _texto(data.get("proveedor")),
            _texto(data.get("telefono_proveedor"))
        ))

        producto_id = cursor.lastrowid

        # Si el precio de venta vino en 0, se hereda el precio de venta de la
        # tienda principal de un producto existente con el mismo código.
        if precio_venta <= 0:
            precio_venta = _precio_venta_producto_existente(
                db, cod_origen, data.get("codigo"), id_excluir=producto_id
            )

        # Stock y precios iniciales de la tienda actual.
        db.execute(f"""
            INSERT INTO inventario
                (id_tienda, id_producto, stock, precio_compra,
                 costo_promedio, precio_venta, actualizado_en)
            VALUES (?, ?, ?, ?, ?, ?, {HORA_BOLIVIA})
        """, (id_tienda, producto_id, stock_inicial, precio_compra,
              precio_compra, precio_venta))

        db.execute(f"""
            INSERT INTO kardex (
                id_tienda,
                id_producto,
                id_usuario,
                tipo_movimiento,
                motivo,
                referencia_id,
                cantidad,
                stock_anterior,
                stock_nuevo,
                costo_unitario,
                costo_promedio_anterior,
                costo_promedio_nuevo,
                fecha
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, {HORA_BOLIVIA})
            """, (
                id_tienda,
                producto_id,
                session.get("usuario_id"),
                "compra",
                "stock_inicial",
                None,
                stock_inicial,
                0,
                stock_inicial,
                precio_compra,
                0,
                precio_compra
        ))
        db.commit()



        return jsonify({
            "mensaje": "Producto creado correctamente",
            "id": producto_id
        }), 201

    except Exception as e:

        db.rollback()

        return jsonify({
            "error": str(e)
        }), 400

    finally:
        db.close()

        # =========================================
# AUMENTAR STOCK DE UN PRODUCTO EXISTENTE
# =========================================

@productos_bp.route("/productos/<int:id_producto>/entrada", methods=["POST"])
@roles_permitidos("admin")
def registrar_entrada(id_producto):

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({"error": "Debes enviar datos JSON válidos"}), 400

    try:
        cantidad = float(data.get("cantidad"))
        costo_unitario = float(data.get("costo_unitario"))

        if not cantidad.is_integer() or cantidad <= 0:
            return jsonify({
                "error": "La cantidad debe ser un entero mayor a cero"
            }), 400

        if not (0 <= costo_unitario < float("inf")):
            return jsonify({
                "error": "El costo unitario debe ser válido y no negativo"
            }), 400

    except (TypeError, ValueError, OverflowError):
        return jsonify({
            "error": "Cantidad o costo unitario inválidos"
        }), 400

    db = get_db()

    try:
        # La entrada se registra en la tienda elegida por el admin.
        id_tienda = tienda_param(
            db,
            session.get("rol"),
            session.get("id_tienda"),
            _tienda_del_admin(data)
        )
        db.execute("BEGIN IMMEDIATE")

        producto = db.execute("""
            SELECT id, nombre
            FROM productos
            WHERE id = ?
        """, (id_producto,)).fetchone()

        if producto is None:
            db.rollback()
            return jsonify({"error": "Producto no encontrado"}), 404

        inventario = db.execute("""
            SELECT stock, precio_compra, costo_promedio, precio_venta
            FROM inventario
            WHERE id_tienda = ? AND id_producto = ?
        """, (id_tienda, id_producto)).fetchone()

        if inventario is None:
            # Primera entrada de este producto en esta tienda.
            stock_anterior = 0.0
            costo_promedio_anterior = 0.0
        else:
            stock_anterior = float(inventario["stock"])
            costo_promedio_anterior = float(inventario["costo_promedio"] or 0)

        stock_nuevo = stock_anterior + cantidad

        if stock_anterior == 0:
            costo_promedio_nuevo = costo_unitario
        else:
            costo_promedio_nuevo = (
                (stock_anterior * costo_promedio_anterior)
                + (cantidad * costo_unitario)
            ) / stock_nuevo

        # El precio de venta se hereda de la tienda principal (o de otra
        # tienda que ya lo tenga) en vez de quedar en 0.
        precio_venta = _precio_venta_referencia(db, id_producto, id_tienda)

        if inventario is None:
            db.execute(f"""
                INSERT INTO inventario
                    (id_tienda, id_producto, stock, precio_compra,
                     costo_promedio, precio_venta, actualizado_en)
                VALUES (?, ?, ?, ?, ?, ?, {HORA_BOLIVIA})
            """, (id_tienda, id_producto, stock_nuevo, costo_unitario,
                  costo_promedio_nuevo, precio_venta))
        else:
            # Actualizar las existencias y el último costo de compra.
            # Si el precio de venta sigue en 0, se completa con el de la
            # tienda principal para que nunca aparezca en 0.
            precio_actual = float(inventario["precio_venta"] or 0)
            if precio_actual <= 0 and precio_venta > 0:
                db.execute(f"""
                    UPDATE inventario
                    SET stock = ?,
                        precio_compra = ?,
                        costo_promedio = ?,
                        precio_venta = ?,
                        actualizado_en = {HORA_BOLIVIA}
                    WHERE id_tienda = ? AND id_producto = ?
                """, (
                    stock_nuevo,
                    costo_unitario,
                    costo_promedio_nuevo,
                    precio_venta,
                    id_tienda,
                    id_producto
                ))
            else:
                db.execute(f"""
                    UPDATE inventario
                    SET stock = ?,
                        precio_compra = ?,
                        costo_promedio = ?,
                        actualizado_en = {HORA_BOLIVIA}
                    WHERE id_tienda = ? AND id_producto = ?
                """, (
                    stock_nuevo,
                    costo_unitario,
                    costo_promedio_nuevo,
                    id_tienda,
                    id_producto
                ))

        # Registrar movimiento de entrada en Kardex
        cursor = db.execute(f"""
            INSERT INTO kardex (
                id_tienda,
                id_producto,
                id_usuario,
                tipo_movimiento,
                motivo,
                referencia_id,
                cantidad,
                stock_anterior,
                stock_nuevo,
                costo_unitario,
                costo_promedio_anterior,
                costo_promedio_nuevo,
                fecha
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, {HORA_BOLIVIA})
        """, (
            id_tienda,
            id_producto,
            session.get("usuario_id"),
            "compra",
            str(data.get("motivo") or "compra").strip() or "compra",
            None,
            cantidad,
            stock_anterior,
            stock_nuevo,
            costo_unitario,
            costo_promedio_anterior,
            costo_promedio_nuevo
        ))

        # Costo compartido entre tiendas: si la entrada se registro en la
        # TIENDA PRINCIPAL, el nuevo costo (promedio y ultimo) se refleja
        # en las demas tiendas. Todos los productos se compran al mismo
        # proveedor, asi cada sucursal valua su stock y su ganancia con
        # el costo real de la compra. Las EXISTENCIAS de las otras
        # tiendas no se tocan, solo su costo.
        principal = db.execute(
            "SELECT id FROM tiendas WHERE activo = 1 ORDER BY id LIMIT 1"
        ).fetchone()
        if principal is not None and int(principal["id"]) == int(id_tienda):
            db.execute(f"""
                UPDATE inventario
                SET costo_promedio = ?,
                    precio_compra = ?,
                    actualizado_en = {HORA_BOLIVIA}
                WHERE id_producto = ? AND id_tienda <> ?
            """, (costo_promedio_nuevo, costo_unitario, id_producto, id_tienda))

        db.commit()

        return jsonify({
            "mensaje": "Entrada registrada correctamente",
            "id_kardex": cursor.lastrowid,
            "id_producto": id_producto,
            "stock_anterior": stock_anterior,
            "cantidad": cantidad,
            "stock_nuevo": stock_nuevo,
            "costo_promedio": round(costo_promedio_nuevo, 4),
            "costo_unitario": costo_unitario
        }), 201

    except Exception as e:
        db.rollback()
        print("ERROR AL REGISTRAR ENTRADA:", repr(e))
        return jsonify({
            "error": "No se pudo registrar la entrada"
        }), 500

    finally:
        db.close()



# ==========================================
# ACTUALIZAR PRECIO DE VENTA
# ==========================================

@productos_bp.route("/productos/<int:id_producto>/precio-venta", methods=["PATCH"])
@roles_permitidos("admin")
def actualizar_precio_venta(id_producto):

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({
            "error": "Debes enviar datos JSON válidos"
        }), 400

    try:
        precio_venta = float(data.get("precio_venta"))

        if not (0 <= precio_venta < float("inf")):
            return jsonify({
                "error": "El precio de venta debe ser válido y no negativo"
            }), 400

    except (TypeError, ValueError, OverflowError):
        return jsonify({"error": "Precio de venta inválido"}), 400

    db = get_db()

    try:
        producto = db.execute("""
            SELECT id, nombre
            FROM productos
            WHERE id = ?
        """, (id_producto,)).fetchone()

        if producto is None:
            return jsonify({"error": "Producto no encontrado"}), 404

        # Precio de referencia (la primera tienda que ya lo tenia).
        fila = db.execute("""
            SELECT precio_venta
            FROM inventario
            WHERE id_producto = ?
            ORDER BY id_tienda
            LIMIT 1
        """, (id_producto,)).fetchone()
        precio_anterior = (
            0.0 if fila is None else float(fila["precio_venta"] or 0)
        )

        # 1) Actualizar TODAS las filas de inventario del producto
        #    (cualquier tienda, activa o no).
        db.execute(f"""
            UPDATE inventario
            SET precio_venta = ?,
                actualizado_en = {HORA_BOLIVIA}
            WHERE id_producto = ?
        """, (precio_venta, id_producto))

        # 2) Tiendas activas donde el producto aun no tiene fila: se crea
        #    con stock 0 para que el precio se vea igual en todas.
        existentes = {
            int(f["id_tienda"]) for f in db.execute(
                "SELECT id_tienda FROM inventario WHERE id_producto = ?",
                (id_producto,)
            ).fetchall()
        }
        tiendas_nuevas = 0
        for tienda in tiendas_activas(db):
            id_tienda = int(tienda["id"])
            if id_tienda in existentes:
                continue
            db.execute(f"""
                INSERT INTO inventario
                    (id_tienda, id_producto, stock, precio_compra,
                     costo_promedio, precio_venta, actualizado_en)
                VALUES (?, ?, 0, 0, 0, ?, {HORA_BOLIVIA})
            """, (id_tienda, id_producto, precio_venta))
            tiendas_nuevas += 1

        db.commit()

        return jsonify({
            "mensaje": "Precio de venta actualizado en todas las tiendas",
            "id_producto": id_producto,
            "nombre": producto["nombre"],
            "precio_anterior": precio_anterior,
            "precio_nuevo": precio_venta,
            "tiendas_actualizadas": len(existentes),
            "tiendas_nuevas": tiendas_nuevas
        }), 200

    except Exception as e:
        db.rollback()
        print("ERROR AL ACTUALIZAR PRECIO:", repr(e))

        return jsonify({
            "error": "No se pudo actualizar el precio de venta"
        }), 500

    finally:
        db.close()


# ==========================================
# EDITAR LOS DATOS DEL CATALOGO (admin)
# ==========================================

@productos_bp.route("/productos/<int:id_producto>", methods=["PATCH"])
@roles_permitidos("admin")
def actualizar_producto(id_producto):
    """Edita codigos (origen y SKU), nombre, categoria y proveedor.

    Estos datos son del CATALOGO (tabla productos, compartidos por todas
    las tiendas). El precio de venta NO va aqui: se cambia con
    PATCH /productos/<id>/precio-venta, que lo aplica a todas las
    tiendas a la vez.
    """
    data = request.get_json(silent=True) or {}

    db = get_db()
    try:
        producto = db.execute(
            "SELECT id, nombre FROM productos WHERE id = ?", (id_producto,)
        ).fetchone()
        if producto is None:
            return jsonify({"error": "Producto no encontrado"}), 404

        # Solo se actualizan las columnas permitidas y que vinieron en el
        # pedido (los nombres de columna salen de esta lista, nunca del
        # usuario, y los valores van como parametros).
        campos = {}

        if "cod_origen" in data:
            campos["cod_origen"] = _texto(data.get("cod_origen"))

        if "codigo" in data:
            campos["codigo"] = _texto(data.get("codigo"))

        if "nombre" in data:
            nombre = str(data.get("nombre") or "").strip()
            if not nombre:
                return jsonify({
                    "error": "El nombre del producto es obligatorio"
                }), 400
            campos["nombre"] = nombre

        if "categoria" in data:
            campos["categoria"] = _texto(data.get("categoria"))

        if "proveedor" in data:
            campos["proveedor"] = _texto(data.get("proveedor"))

        if "telefono_proveedor" in data:
            campos["telefono_proveedor"] = _texto(
                data.get("telefono_proveedor")
            )

        if not campos:
            return jsonify({"error": "No hay datos para actualizar"}), 400

        asignaciones = ", ".join(f"{columna} = ?" for columna in campos)
        db.execute(
            f"UPDATE productos SET {asignaciones} WHERE id = ?",
            (*campos.values(), id_producto)
        )
        db.commit()

        return jsonify({
            "mensaje": "Producto actualizado correctamente",
            "id_producto": id_producto,
            "campos": sorted(campos)
        }), 200
    except Exception:
        db.rollback()
        return jsonify({"error": "No se pudo actualizar el producto"}), 500
    finally:
        db.close()


def _precio_venta_referencia(db, id_producto, id_tienda):
    """Precio de venta de la tienda principal (o de otra tienda que ya lo tenga).

    Se usa cuando el producto entra por primera vez a una tienda: en vez de
    guardar 0 se hereda el precio que ya está usando la tienda principal.
    """
    principal = db.execute(
        "SELECT id FROM tiendas WHERE activo = 1 ORDER BY id LIMIT 1"
    ).fetchone()

    candidatos = []
    if principal is not None:
        candidatos.append(int(principal["id"]))
    candidatos += [
        int(f["id_tienda"]) for f in db.execute(
            """
            SELECT DISTINCT id_tienda
            FROM inventario
            WHERE id_producto = ? AND COALESCE(precio_venta, 0) > 0
            ORDER BY id_tienda
            """,
            (id_producto,)
        ).fetchall()
    ]

    for id_ref in candidatos:
        if id_ref == id_tienda:
            continue
        fila = db.execute(
            "SELECT precio_venta FROM inventario "
            "WHERE id_producto = ? AND id_tienda = ?",
            (id_producto, id_ref)
        ).fetchone()
        if fila is not None and float(fila["precio_venta"] or 0) > 0:
            return float(fila["precio_venta"])
    return 0.0


def _precio_venta_producto_existente(db, cod_origen, codigo, id_excluir=None):
    """Precio de venta de la tienda principal para un producto ya existente.

    Busca por código original o código SKU (distinto de `id_excluir`) y
    devuelve su precio de venta en la primera tienda activa.
    """
    condiciones = []
    parametros = []
    if cod_origen:
        condiciones.append("p.cod_origen = ?")
        parametros.append(cod_origen)
    if codigo:
        condiciones.append("p.codigo = ?")
        parametros.append(codigo)
    if not condiciones:
        return 0.0

    # La coincidencia va entre parentesis; excluir el producto recien creado
    # se hace con AND (nunca con OR, o coincidiria con todos).
    coincidencia = f"({' OR '.join(condiciones)})"
    if id_excluir is not None:
        coincidencia += " AND p.id <> ?"
        parametros.append(id_excluir)

    fila = db.execute(f"""
        SELECT i.precio_venta
        FROM inventario i
        JOIN productos p ON p.id = i.id_producto
        JOIN tiendas t ON t.id = i.id_tienda AND t.activo = 1
        WHERE {coincidencia}
          AND COALESCE(i.precio_venta, 0) > 0
        ORDER BY t.id
        LIMIT 1
    """, parametros).fetchone()
    return float(fila["precio_venta"]) if fila else 0.0


def _texto(valor):
    """Convierte un valor del formulario en texto o None."""
    if valor is None:
        return None
    texto = str(valor).strip()
    return texto or None


# ==========================================
# ELIMINAR PRODUCTO (borrado fisico, manual y con aviso)
#
# Solo el admin puede borrar, y solo si:
#   1. Su stock es 0 en TODAS las tiendas hace mas de 1 mes (el reloj
#      parte del ultimo movimiento de stock en cualquier tienda).
#   2. Ya no quedan ventas que lo referencien: las claves foraneas,
#      siempre activas, lo impiden hasta que la purga automatica
#      elimine esas ventas pasados los 3 meses.
# El sistema nunca borra solo: muestra si se puede o no (y por que) y
# el admin decide.
# ==========================================

MESES_SIN_STOCK = 1


def _evaluar_eliminacion(db, producto):
    """(puede, bloqueos, fecha_eliminable) para borrar un producto.

    La misma evaluacion alimenta el aviso (GET estado-eliminacion) y la
    revalidacion dentro de la transaccion del DELETE.
    """
    id_producto = producto["id"]
    bloqueos = []
    fecha_eliminable = None

    # 1) Que no le quede stock en ninguna tienda.
    con_stock = db.execute("""
        SELECT t.nombre AS tienda, i.stock
        FROM inventario i
        INNER JOIN tiendas t ON t.id = i.id_tienda
        WHERE i.id_producto = ? AND i.stock > 0
        ORDER BY i.id_tienda
    """, (id_producto,)).fetchall()
    if con_stock:
        detalle = ", ".join(
            f"{int(fila['stock']):g} en {fila['tienda']}" for fila in con_stock
        )
        bloqueos.append({
            "tipo": "stock",
            "mensaje": (
                f"Tiene stock en: {detalle}. "
                "Debe estar en 0 en todas las tiendas."
            )
        })

    # 2) Mas de 1 mes sin existencias. El reloj parte del ultimo cambio
    #    de stock (kardex). Si el kardex ya fue purgado se usa la ultima
    #    actualizacion del inventario y, por ultimo, la fecha de alta.
    ultimo_movimiento = db.execute(
        "SELECT MAX(fecha) FROM kardex WHERE id_producto = ?",
        (id_producto,)
    ).fetchone()[0]
    ultima_actualizacion = db.execute(
        "SELECT MAX(actualizado_en) FROM inventario WHERE id_producto = ?",
        (id_producto,)
    ).fetchone()[0]
    referencia = (
        ultimo_movimiento or ultima_actualizacion or producto["fecha"]
    )

    corte = db.execute(
        "SELECT datetime('now', ?, ?)",
        (DESFASE_BOLIVIA, f"-{MESES_SIN_STOCK} month")
    ).fetchone()[0]
    if referencia >= corte:
        disponible = db.execute(
            "SELECT datetime(?, ?)",
            (referencia, f"+{MESES_SIN_STOCK} month")
        ).fetchone()[0]
        bloqueos.append({
            "tipo": "tiempo",
            "mensaje": (
                "Su stock lleva en 0 menos de 1 mes "
                f"(ultima actividad: {referencia}). "
                f"Podra eliminarse a partir del {disponible}."
            )
        })
        fecha_eliminable = disponible

    # 3) Ventas que lo referencian: mientras existan, la clave foranea
    #    detalle_ventas.id_producto impide el borrado fisico. La purga
    #    automatica las elimina pasados los 3 meses.
    ultima_venta = db.execute("""
        SELECT MAX(v.fecha)
        FROM ventas v
        INNER JOIN detalle_ventas d ON d.id_venta = v.id
        WHERE d.id_producto = ?
    """, (id_producto,)).fetchone()[0]
    if ultima_venta:
        disponible = db.execute(
            "SELECT datetime(?, ?)", (ultima_venta, f"+{MESES_PODA} months")
        ).fetchone()[0]
        bloqueos.append({
            "tipo": "ventas",
            "mensaje": (
                f"Tiene ventas que lo referencian (la ultima: {ultima_venta}). "
                f"Podra eliminarse a partir del {disponible}, cuando el "
                "mantenimiento haya purgado esas ventas."
            )
        })
        if fecha_eliminable is None or disponible > fecha_eliminable:
            fecha_eliminable = disponible

    return (not bloqueos, bloqueos, fecha_eliminable)


@productos_bp.route(
    "/productos/<int:id_producto>/estado-eliminacion", methods=["GET"]
)
@roles_permitidos("admin")
def estado_eliminacion(id_producto):
    """Aviso de si el producto puede o no eliminarse (y por que)."""
    db = get_db()
    try:
        producto = db.execute(
            "SELECT id, nombre, fecha FROM productos WHERE id = ?",
            (id_producto,)
        ).fetchone()
        if producto is None:
            return jsonify({"error": "Producto no encontrado"}), 404

        puede, bloqueos, fecha_eliminable = _evaluar_eliminacion(
            db, producto
        )

        # Stock del producto en cada tienda, para mostrar el detalle.
        tiendas = db.execute("""
            SELECT t.id AS id_tienda, t.nombre AS tienda,
                   COALESCE(i.stock, 0) AS stock
            FROM tiendas t
            LEFT JOIN inventario i
                ON i.id_tienda = t.id AND i.id_producto = ?
            ORDER BY t.id
        """, (id_producto,)).fetchall()

        return jsonify({
            "id_producto": id_producto,
            "nombre": producto["nombre"],
            "puede_eliminar": puede,
            "bloqueos": bloqueos,
            "fecha_eliminable": fecha_eliminable,
            "tiendas": [dict(fila) for fila in tiendas]
        }), 200
    finally:
        db.close()


@productos_bp.route("/productos/<int:id_producto>", methods=["DELETE"])
@roles_permitidos("admin")
def eliminar_producto(id_producto):
    """Borrado FISICO del producto (manual, con aviso previo).

    Revalida las reglas dentro de la transaccion: si el stock cambio
    desde que el admin abrio el aviso, se rechaza. Al borrar se
    eliminan tambien sus filas de inventario y su historial de kardex
    (exigido por las claves foraneas y coherente con la purga de 3
    meses que ya descarta ese historial).
    """
    db = get_db()
    try:
        db.execute("BEGIN IMMEDIATE")
        producto = db.execute(
            "SELECT id, nombre, fecha FROM productos WHERE id = ?",
            (id_producto,)
        ).fetchone()
        if producto is None:
            db.rollback()
            return jsonify({"error": "Producto no encontrado"}), 404

        puede, bloqueos, _ = _evaluar_eliminacion(db, producto)
        if not puede:
            db.rollback()
            return jsonify({
                "error": "El producto ya no cumple las reglas de eliminacion",
                "bloqueos": bloqueos
            }), 409

        # Orden respetando las claves foraneas (siempre activas).
        db.execute(
            "DELETE FROM kardex WHERE id_producto = ?", (id_producto,)
        )
        db.execute(
            "DELETE FROM inventario WHERE id_producto = ?", (id_producto,)
        )
        db.execute("DELETE FROM productos WHERE id = ?", (id_producto,))
        db.commit()

        return jsonify({
            "mensaje": "Producto eliminado correctamente",
            "id": id_producto,
            "nombre": producto["nombre"]
        }), 200
    except Exception:
        db.rollback()
        return jsonify({"error": "No se pudo eliminar el producto"}), 500
    finally:
        db.close()


# ==========================================
# TRASPASO DE PRODUCTO ENTRE TIENDAS
# ==========================================

@productos_bp.route(
    "/productos/<int:id_producto>/tiendas", methods=["GET"]
)
@roles_permitidos("admin", "vendedor")
def stock_por_tienda(id_producto):
    """Stock del producto en cada tienda activa.

    El vendedor tambien lo consulta (solo lectura): con el ve donde hay
    existencias para llamar a la otra tienda o enviar al cliente. El
    traspaso en si sigue siendo solo del administrador.
    """
    db = get_db()
    try:
        producto = db.execute(
            "SELECT id, nombre FROM productos WHERE id = ?", (id_producto,)
        ).fetchone()
        if producto is None:
            return jsonify({"error": "Producto no encontrado"}), 404

        filas = db.execute("""
            SELECT t.id AS id_tienda, t.nombre,
                   COALESCE(i.stock, 0) AS stock,
                   COALESCE(i.precio_venta, 0) AS precio_venta
            FROM tiendas t
            LEFT JOIN inventario i
                ON i.id_tienda = t.id AND i.id_producto = ?
            WHERE t.activo = 1
            ORDER BY t.id
        """, (id_producto,)).fetchall()

        return jsonify({
            "id_producto": id_producto,
            "nombre": producto["nombre"],
            "tiendas": [dict(fila) for fila in filas]
        }), 200
    finally:
        db.close()


@productos_bp.route("/productos/<int:id_producto>/traspaso", methods=["POST"])
@roles_permitidos("admin")
def registrar_traspaso(id_producto):
    """Mueve unidades de un producto de una tienda a otra.

    NO es una venta: no se tocan ventas/detalle_ventas, por lo que el
    dashboard y las ventas por producto no lo cuentan. El movimiento se
    refleja en el kardex con traspaso_salida en la tienda de origen y
    traspaso_entrada en la de destino, enlazadas por referencia_id.
    """
    data = request.get_json(silent=True) or {}

    try:
        cantidad = float(data.get("cantidad"))
        id_origen = int(data.get("id_tienda_origen"))
        id_destino = int(data.get("id_tienda_destino"))
    except (TypeError, ValueError):
        return jsonify({
            "error": "Envia una cantidad y ambas tiendas validas"
        }), 400

    if not cantidad.is_integer() or cantidad <= 0:
        return jsonify({
            "error": "La cantidad debe ser un entero mayor a cero"
        }), 400

    if id_origen == id_destino:
        return jsonify({
            "error": "La tienda de origen y destino deben ser distintas"
        }), 400

    db = get_db()
    try:
        # Ambas tiendas deben estar activas.
        nombres = {
            int(t["id"]): t["nombre"] for t in tiendas_activas(db)
        }
        if id_origen not in nombres or id_destino not in nombres:
            return jsonify({
                "error": "La tienda no existe o esta inactiva"
            }), 404

        db.execute("BEGIN IMMEDIATE")

        producto = db.execute(
            "SELECT id, nombre FROM productos WHERE id = ?",
            (id_producto,)
        ).fetchone()
        if producto is None:
            db.rollback()
            return jsonify({"error": "Producto no encontrado"}), 404

        inv_origen = db.execute("""
            SELECT stock, precio_compra, costo_promedio, precio_venta
            FROM inventario
            WHERE id_tienda = ? AND id_producto = ?
        """, (id_origen, id_producto)).fetchone()

        if inv_origen is None:
            stock_origen = 0.0
            precio_compra = 0.0
            costo_promedio = 0.0
            precio_venta_origen = 0.0
        else:
            stock_origen = float(inv_origen["stock"])
            precio_compra = float(inv_origen["precio_compra"] or 0)
            costo_promedio = float(inv_origen["costo_promedio"] or 0)
            precio_venta_origen = float(inv_origen["precio_venta"] or 0)

        if stock_origen < cantidad:
            db.rollback()
            return jsonify({
                "error": (
                    f"Stock insuficiente en {nombres[id_origen]}. "
                    f"Disponible: {stock_origen:g}"
                )
            }), 400

        inv_destino = db.execute("""
            SELECT stock, costo_promedio, precio_venta
            FROM inventario
            WHERE id_tienda = ? AND id_producto = ?
        """, (id_destino, id_producto)).fetchone()

        if inv_destino is None:
            stock_destino = 0.0
            costo_destino = 0.0
            precio_destino = 0.0
        else:
            stock_destino = float(inv_destino["stock"])
            costo_destino = float(inv_destino["costo_promedio"] or 0)
            precio_destino = float(inv_destino["precio_venta"] or 0)

        stock_origen_nuevo = stock_origen - cantidad
        stock_destino_nuevo = stock_destino + cantidad

        # El destino hereda el costo promedio del origen (ponderado si ya
        # tenia existencias). Su precio de venta solo se completa si no
        # tenia uno propio.
        if stock_destino <= 0:
            costo_destino_nuevo = costo_promedio
        else:
            costo_destino_nuevo = (
                (stock_destino * costo_destino)
                + (cantidad * costo_promedio)
            ) / stock_destino_nuevo

        # 1) Salida en la tienda de origen.
        db.execute(f"""
            UPDATE inventario
            SET stock = ?, actualizado_en = {HORA_BOLIVIA}
            WHERE id_tienda = ? AND id_producto = ?
        """, (stock_origen_nuevo, id_origen, id_producto))

        # 2) Entrada en la tienda de destino (se crea la fila si el
        #    producto llega por primera vez a esa tienda).
        precio_destino_nuevo = (
            precio_destino if precio_destino > 0 else precio_venta_origen
        )
        if inv_destino is None:
            db.execute(f"""
                INSERT INTO inventario
                    (id_tienda, id_producto, stock, precio_compra,
                     costo_promedio, precio_venta, actualizado_en)
                VALUES (?, ?, ?, ?, ?, ?, {HORA_BOLIVIA})
            """, (id_destino, id_producto, stock_destino_nuevo,
                  precio_compra, costo_destino_nuevo, precio_destino_nuevo))
        else:
            db.execute(f"""
                UPDATE inventario
                SET stock = ?,
                    costo_promedio = ?,
                    precio_venta = ?,
                    actualizado_en = {HORA_BOLIVIA}
                WHERE id_tienda = ? AND id_producto = ?
            """, (stock_destino_nuevo, costo_destino_nuevo,
                  precio_destino_nuevo, id_destino, id_producto))

        # 3) Kardex: salida en el origen y entrada en el destino, las dos
        #    filas enlazadas por referencia_id. Nada pasa por
        #    ventas/detalle_ventas: no cuenta como venta.
        cursor_salida = db.execute(f"""
            INSERT INTO kardex (
                id_tienda, id_producto, id_usuario, tipo_movimiento,
                motivo, referencia_id, cantidad, stock_anterior,
                stock_nuevo, costo_unitario, costo_promedio_anterior,
                costo_promedio_nuevo, fecha
            )
            VALUES (?, ?, ?, 'traspaso_salida', ?, NULL, ?, ?, ?, ?, ?, ?,
                    {HORA_BOLIVIA})
        """, (
            id_origen, id_producto, session.get("usuario_id"),
            f"Traspaso a {nombres[id_destino]}", cantidad,
            stock_origen, stock_origen_nuevo, costo_promedio,
            costo_promedio, costo_promedio
        ))
        id_salida = cursor_salida.lastrowid

        cursor_entrada = db.execute(f"""
            INSERT INTO kardex (
                id_tienda, id_producto, id_usuario, tipo_movimiento,
                motivo, referencia_id, cantidad, stock_anterior,
                stock_nuevo, costo_unitario, costo_promedio_anterior,
                costo_promedio_nuevo, fecha
            )
            VALUES (?, ?, ?, 'traspaso_entrada', ?, ?, ?, ?, ?, ?, ?, ?,
                    {HORA_BOLIVIA})
        """, (
            id_destino, id_producto, session.get("usuario_id"),
            f"Traspaso de {nombres[id_origen]}", id_salida, cantidad,
            stock_destino, stock_destino_nuevo, costo_promedio,
            costo_destino, costo_destino_nuevo
        ))
        id_entrada = cursor_entrada.lastrowid

        # Enlace de vuelta: desde la salida se ve su entrada gemela.
        db.execute(
            "UPDATE kardex SET referencia_id = ? WHERE id = ?",
            (id_entrada, id_salida)
        )

        db.commit()

        return jsonify({
            "mensaje": "Traspaso registrado correctamente",
            "id_producto": id_producto,
            "nombre": producto["nombre"],
            "origen": nombres[id_origen],
            "destino": nombres[id_destino],
            "cantidad": cantidad,
            "stock_origen_nuevo": stock_origen_nuevo,
            "stock_destino_nuevo": stock_destino_nuevo,
            "id_kardex_salida": id_salida,
            "id_kardex_entrada": id_entrada
        }), 201

    except Exception:
        db.rollback()
        return jsonify({"error": "No se pudo registrar el traspaso"}), 500
    finally:
        db.close()
