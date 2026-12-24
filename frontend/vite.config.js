import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Configuraci��nd estandar y estable de Vite para React
export default defineConfig({
  plugins: [react()],
  server: {
    // En desarrollo (npm run dev) la app llama al backend con rutas
    // relativas (/productos, /ventas, ...). Sin este proxy esos pedidos
    // caian en el servidor de Vite y nunca llegaban a Flask: la app
    // mostraba "Verifica que Flask este ejecutandose" aunque el backend
    // estuviera corriendo en 127.0.0.1:5000.
    proxy: {
      // OJO: ([/?]|$) permite que la ruta traiga query directo despues
      // del prefijo (p. ej. /productos?id_tienda=2); si no, el pedido no
      // llegaba a Flask y Vite devolvia su index.html.
      '^/(configuracion|sesion|login|logout|productos|tiendas|ventas|devoluciones|kardex|dashboard|gastos|usuarios|mantenimiento|api)([/?]|$)': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        // Navegacion o recarga de pagina (F5): Vite sigue sirviendo SU
        // index.html de desarrollo. Solo se proxya lo que pide el codigo
        // de la app (los fetch usan Accept: */*).
        bypass(req) {
          if ((req.headers.accept || '').includes('text/html')) {
            return '/index.html'
          }
        }
      }
    }
  }
})
