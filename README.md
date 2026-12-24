# 🛠️ InventarioChoco — Manual de instalación

Sistema de inventario y ventas multi-tienda (catálogo compartido, stock y
ventas por tienda, kardex, traspasos entre sucursales, dashboard y punto
de venta). Funciona en **Windows** y **Linux** con la base de datos en
**local (SQLite)** o en la **nube (Turso)** compartida entre varias PCs.

---

## 📋 Requisitos

| Programa | Versión mínima | Dónde se usa |
|---|---|---|
| **Python** | 3.10 o superior (probado en 3.12) | Backend |
| **Node.js** (con npm) | 18 o superior (LTS 20/22 recomendado) | Frontend |
| **Git** | cualquiera | Para clonar el proyecto |

> Solo necesitas credenciales de **Turso** si vas a usar la base de datos
> en la nube (modo 2 de más abajo).

---

## 🧭 Cómo funciona (2 minutos)

- El **backend** (Python + Flask) corre en el puerto **5000** y expone la API.
- El **frontend** (React + Vite) se compila una vez (`npm run build`) y el
  propio Flask lo sirve: entras a **`http://localhost:5000`** y ya está todo.
- La **base de datos** se elige sola según exista o no el archivo
  `backend/.env`:
  - **Sin `.env`** → modo LOCAL: usa `backend/database/inventario.db`
    (SQLite, se crea sola la primera vez).
  - **Con `.env`** → modo NUBE: usa la base de datos de Turso que ya
    tienes creada (varias PCs comparten la misma información en tiempo real).
- Todas las fechas y horas se registran en **hora de Bolivia (UTC-4)**.

---

## 🪟 Instalación en WINDOWS

### 1. Instalar los programas

1. **Python**: descarga de <https://www.python.org/downloads/> — durante la
   instalación **marca "Add python.exe to PATH"**.
2. **Node.js LTS**: descarga de <https://nodejs.org> (siguiente, siguiente).
3. **Git**: descarga de <https://git-scm.com>.

Abre **PowerShell** y verifica:

```powershell
python --version    # debe mostrar 3.10 o más
node --version      # debe mostrar v18 o más
git --version
```

### 2. Descargar el proyecto

```powershell
git clone https://github.com/ivan-el-Terrible/InventarioChoco.git
cd InventarioChoco
```

### 3. Instalar las dependencias del backend

```powershell
python -m venv venv
.\venv\Scripts\activate        # activa el entorno virtual (opcional pero recomendado)
pip install -r requirements.txt
```

> Si no quieres usar entorno virtual, solo corre el `pip install` (con
> Python abierto como esté en tu PATH).

### 4. Elegir la base de datos (IMPORTANTE — ver sección "Base de datos")

- **Modo LOCAL**: no hagas nada más.
- **Modo NUBE**: crea el archivo `backend/.env` (ver sección más abajo).

### 5. Compilar el frontend

```powershell
cd frontend
npm install
npm run build         # genera la carpeta dist/ que Flask sirve
cd ..
```

### 6. Arrancar el sistema

```powershell
cd backend
python app.py
```

Verás:

```
InventarioChoco: http://localhost:5000 (tambien http://127.0.0.1:5000)
```

Abre **`http://localhost:5000`** en el navegador. ¡Listo!

---

## 🐧 Instalación en LINUX

### 1. Instalar los programas

```bash
# Debian / Ubuntu / Mint
sudo apt update
sudo apt install -y python3 python3-venv python3-pip git

# Node.js 20 (el de apt suele venir viejo, usa NodeSource):
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

> En Fedora/Arch usa `dnf`/`pacman` con sus paquetes equivalentes.

Verifica:

```bash
python3 --version    # 3.10 o más
node --version        # v18 o más
git --version
```

### 2. Descargar el proyecto

```bash
git clone https://github.com/ivan-el-Terrible/InventarioChoco.git
cd InventarioChoco
```

### 3. Instalar las dependencias del backend

```bash
python3 -m venv venv
source venv/bin/activate       # activa el entorno virtual (recomendado)
pip install -r requirements.txt
```

### 4. Elegir la base de datos (ver sección "Base de datos")

- **Modo LOCAL**: no hagas nada más.
- **Modo NUBE**: crea el archivo `backend/.env` (ver más abajo).

### 5. Compilar el frontend

```bash
cd frontend
npm install
npm run build
cd ..
```

### 6. Arrancar el sistema

```bash
cd backend
python3 app.py
```

Abre **`http://localhost:5000`** (o `http://IP-DEL-EQUIPO:5000` desde otra
máquina de tu red si abres el puerto en el firewall).

---

## 🗄️ Elegir la base de datos

### Modo 1 — LOCAL (SQLite en la propia PC)

**No crees ningún archivo `.env`.** La primera vez que arranques, el sistema
crea solo el archivo `backend/database/inventario.db` con todas las tablas.

- ✅ Funciona sin internet.
- ✅ Ideal para probar el sistema o una sola tienda en una sola PC.
- ⚠️ La información vive **solo en esa PC**: lo que registres aquí NO
  aparece en la nube ni en otras PCs.
- 💾 Respaldar / llevar a otra PC: cierra el servidor y copia el archivo
  `backend/database/inventario.db` (es la base completa).

### Modo 2 — NUBE (Turso, base ya creada — varias PCs comparten)

Crea el archivo **`backend/.env`** con las credenciales de tu base de datos
de Turso:

```
TURSO_DATABASE_URL=libsql://iventariochoco-ivan-guido.aws-sa-east-1.turso.io
TURSO_AUTH_TOKEN=eyJhbGciOiJF...PEGA_AQUI_TU_TOKEN...
```

**¿De dónde saco URL y token?** (elige una)

1. **La más fácil**: copia el `backend/.env` de la PC que ya tiene el
   sistema funcionando con la nube.
2. **Panel de Turso**: entra a <https://platform.turso.io> → tu base de
   datos → copia la URL; el token se genera en la sección **Tokens**
   (o con la CLI: `turso db tokens create <nombre-de-la-base>`).

- ✅ Todas las PCs con este mismo `.env` ven **la misma información en
  tiempo real** (productos, stock, ventas, kardex).
- ⚠️ **Nunca subas el `.env` a GitHub** (ya está en `.gitignore`, el token
  es privado: quien lo tenga puede leer tu base).
- ⚠️ Si ya venía usando el modo local y luego pones el `.env`, verás la
  **base de la nube** (que tiene su propia información), no la local.

> **Para cambiar de modo**: borra o renombra `backend/.env` y reinicia el
> servidor (nube → local), o vuelve a crearlo (local → nube).

---

## 🚀 Formas de correrlo

### A) Modo producción (recomendado — 1 sola terminal)

```bash
cd backend
python app.py        # (Windows)  |  python3 app.py  (Linux)
```

Entrar a **`http://localhost:5000`**. El Flask sirve el frontend ya
compilado (`frontend/dist`).

### B) Modo desarrollo (2 terminales — solo si vas a modificar código)

| Terminal 1 (backend) | Terminal 2 (frontend) |
|---|---|
| `cd backend` → `python app.py` | `cd frontend` → `npm run dev` |

Entrar a **`http://localhost:5173`** — Vite recarga la vista sola al guardar
cambios y reenvía las peticiones de la API al backend (puerto 5000) por su
proxy. No necesitas abrir el 5173 si no estás desarrollando.

> ⚠️ **No arranques el servidor dos veces.** Si `python app.py` ya corre en
> una terminal, no lo lances en otra: dos servidores en el mismo puerto
> causan errores raros (uno responde con código viejo). Para detenerlo:
> `Ctrl+C` en su terminal.

---

## 👤 Primer uso en una PC nueva

1. Abre `http://localhost:5000`.
2. **Si la base está vacía** (modo local recién instalado): aparece la
   pantalla **"Configuración inicial"** → crea el primer administrador
   (nombre, correo y contraseña de 8+ caracteres). Al crearlo se genera
   automáticamente la **Tienda Principal**.
3. Inicia sesión con ese administrador. Desde **Administrar Usuarios**
   puedes crear vendedores y asignarlos a sus tiendas.
4. **Si la base es la de la nube** (modo 2): el administrador ya existe —
   inicia sesión directamente con tu cuenta usual; todo lo que veas es la
   información de la nube.

### ¿Cómo verifico en qué modo quedó?

En el navegador abre **`http://localhost:5000/api/estado`**:

- `MODO LOCAL (sin credenciales en la nube): ...inventario.db` → local.
- `Conectado a Turso: libsql://...` → nube.

---

## ☁️ (Opcional) Publicarlo en internet con Vercel

El proyecto ya trae la configuración (`vercel.json` + `api/index.py`):

1. En GitHub, haz merge de la rama de trabajo a **main**.
2. En <https://vercel.com>, importa el repositorio (framework: Other).
3. En **Settings → Environment Variables** agrega:

| Variable | Valor |
|---|---|
| `TURSO_DATABASE_URL` | `libsql://...turso.io` |
| `TURSO_AUTH_TOKEN` | tu token |
| `SKIP_INIT_DB` | `1` |

4. Deploy. Cada push a `main` vuelve a desplegar solo. El despliegue usa
   **siempre la base de la nube** (Turso).

---

## 🔧 Problemas comunes

| Síntoma | Causa / solución |
|---|---|
| `python` no se reconoce (Linux) | Usa `python3`. En Windows reinstala Python marcando "Add to PATH". |
| `pip` no se reconoce | Prueba `python -m pip install -r requirements.txt`. |
| `npm` no se reconoce | Node no está instalado o falta reabrir la terminal. |
| Puerto 5000 ocupado | Ya hay otro servidor corriendo: ciérralo (`Ctrl+C`) antes de arrancar. En Windows: `Get-NetTCPConnection -LocalPort 5000` para ver el PID; en Linux: `lsof -i :5000`. |
| "No se pudo conectar con el servidor" al entrar por `localhost:5173` | El backend no está corriendo (arranca `python app.py` en `backend/`). |
| `Unexpected token '<' ... is not valid JSON` | Estás en `localhost:5173` con una versión vieja del proxy o el backend apagado. Usa una versión actualizada del proyecto y verifica que el backend corra. |
| Errores intermitentes de Turso (`stream not found`, `dns error`) | Corte de red o conexión inactiva: el sistema reconecta y reintenta solo; si persiste, reinicia el servidor. |
| La página abre pero sin estilos / con datos viejos | Falta compilar el frontend: `cd frontend && npm run build`. |
| Los horarios de los registros | Todos se guardan en hora de Bolivia (UTC-4), sin importar la región del servidor de la base. |

---

## 📁 Estructura del proyecto

```
InventarioChoco/
├── backend/
│   ├── app.py                  ← servidor Flask (arranca con python app.py)
│   ├── .env                    ← SOLO modo nube (no se sube a GitHub)
│   ├── routes/                 ← productos, ventas, kardex, dashboard...
│   ├── database/
│   │   ├── database.py         ← conexión (Turso o SQLite local)
│   │   ├── schema.sql           ← estructura de la base (modo local)
│   │   └── inventario.db        ← base local (se crea sola, no se sube)
├── frontend/
│   ├── src/                    ← código React
│   ├── dist/                   ← build para producción (npm run build)
│   └── vite.config.js          ← dev server + proxy al backend
├── api/index.py                ← entrada para Vercel
├── requirements.txt            ← dependencias de Python
└── vercel.json                 ← despliegue en la nube
```
