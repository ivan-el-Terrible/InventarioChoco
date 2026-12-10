# -*- coding: utf-8 -*-
"""Ajusta las fechas YA registradas a la hora de Bolivia (America/La_Paz).

Historico: todos los registros se guardaban en UTC (CURRENT_TIMESTAMP y
datetime('now') de SQLite/Turso devuelven SIEMPRE hora UTC sin importar
la region del servidor), 4 horas adelantadas respecto a Bolivia. Este
script atrasa 4 horas esas fechas viejas para que queden consistentes
con la hora boliviana con la que el sistema registra desde ahora.

Se puede correr UNA sola vez: la ejecucion queda anotada en la tabla
`ajustes` y si se intenta repetir el script se detiene sin tocar nada.

Uso (desde la carpeta del proyecto):
    python backend/database/ajustar_hora_bolivia.py             -> solo previsualiza
    python backend/database/ajustar_hora_bolivia.py --aplicar  -> atrasa las fechas

Funciona igual en modo nube (Turso) y modo local: usa la misma conexion
que la aplicacion (backend/.env).
"""
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent          # backend/database
BASE_DIR = AQUI.parent                          # backend/

# Al correr este archivo, Python pone su propia carpeta al frente de
# sys.path y ahi el archivo database.py se vuelve el modulo "database",
# tapando al paquete backend/database. Se quita esa carpeta para que
# "database.database" resuelva al paquete real (igual que en app.py).
sys.path[:] = [p for p in sys.path
               if not (p and Path(p).absolute() == AQUI)]
sys.path.insert(0, str(BASE_DIR))

from database.database import get_db, HORA_BOLIVIA      # noqa: E402

# Tabla y columna de fecha en cada una (detalle_ventas no tiene fecha:
# la fecha vive en ventas).
TABLAS_FECHA = [
    ('productos', 'fecha'),
    ('inventario', 'actualizado_en'),
    ('ventas', 'fecha'),
    ('kardex', 'fecha'),
    ('gastos', 'fecha'),
    ('usuarios', 'fecha_creacion'),
]

MARCA = 'hora_bolivia_v1'


def ya_aplicado(db):
    """True si el ajuste ya se ejecuto antes (tabla ajustes con la marca)."""
    existe = db.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='ajustes'"
    ).fetchone()
    if existe is None:
        return False
    return db.execute(
        "SELECT 1 FROM ajustes WHERE clave = ?", (MARCA,)
    ).fetchone() is not None


def preview(db):
    """Muestra cuantas filas hay y como quedaria la ultima de cada tabla."""
    print('=' * 62)
    print('  PREVISUALIZACION: fechas que quedarian 4 horas atras')
    print('=' * 62)
    for tabla, columna in TABLAS_FECHA:
        fila = db.execute(
            f"SELECT COUNT(*) AS total, MAX({columna}) AS ultima "
            f"FROM {tabla}"
        ).fetchone()
        total = fila['total'] or 0
        ultima = fila['ultima']
        if ultima:
            despues = db.execute(
                f"SELECT datetime(?, '-4 hours')", (ultima,)
            ).fetchone()[0]
            ejemplo = f'  ultima: {ultima}  ->  {despues}'
        else:
            ejemplo = ''
        print(f'  {tabla}.{columna}: {total} fila(s){ejemplo}')
    print('=' * 62)


def aplicar(db):
    db.execute('BEGIN IMMEDIATE')

    # Se crea la tabla de ajustes antes de tocar nada (misma transaccion).
    db.execute("""
        CREATE TABLE IF NOT EXISTS ajustes (
            clave TEXT PRIMARY KEY,
            aplicado_en TEXT NOT NULL
        )
    """)

    for tabla, columna in TABLAS_FECHA:
        cambios = db.execute(
            f"UPDATE {tabla} "
            f"SET {columna} = datetime({columna}, '-4 hours')"
        ).rowcount
        print(f'  {tabla}.{columna}: {cambios} fila(s) ajustada(s)')

    db.execute(
        f"INSERT INTO ajustes (clave, aplicado_en) VALUES (?, {HORA_BOLIVIA})",
        (MARCA,)
    )
    db.commit()


def main():
    aplicar_cambios = '--aplicar' in sys.argv

    db = get_db()
    try:
        if ya_aplicado(db):
            print('El ajuste de hora Bolivia ya se aplico antes: no se toca nada.')
            return

        preview(db)

        if not aplicar_cambios:
            print('Sin --aplicar no se cambia nada. Si todo luce bien, corre:')
            print('    python backend/database/ajustar_hora_bolivia.py --aplicar')
            return

        print()
        print('Aplicando ajuste (transaccion unica)...')
        aplicar(db)
        print()
        print('Listo: las fechas existentes ahora quedaron en hora de Bolivia')
        print('y el sistema registrara las nuevas con esa misma hora.')
    except Exception as error:
        db.rollback()
        print('ERROR al aplicar el ajuste:', repr(error))
        sys.exit(1)
    finally:
        db.close()


if __name__ == '__main__':
    main()
