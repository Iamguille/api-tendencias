const { server } = require('./server.js'); // Importa el servidor configurado
const { initializeDatabase } = require('./database.service.js'); // ¡NUEVO!
const PORT = process.env.PORT || 3000;

/**
 * Función principal de inicio
 */
async function startServer() {
    try {
        // 1. Inicializa la Base de Datos y espera a que esté lista
        await initializeDatabase();
        
        // 2. Inicia el servidor web
        server.listen(PORT, '0.0.0.0', () => {
            console.log(`
  ======================================================
  🚀 Servidor del Bot API (Fase 2: Conectado a BD)
  🚀 Escuchando en el puerto ${PORT}
  
  Dashboard disponible en: http://localhost:${PORT}/panel
  ======================================================
  `);
        });

    } catch (err) {
        console.error('Error fatal durante el inicio:', err.message);
        process.exit(1); // Salir si la BD no puede iniciarse
    }
}

// Ejecutar la función de inicio
startServer();