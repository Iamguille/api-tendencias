const express = require('express');
const http = require('http');
const path = require('path');
const BotService = require('./bot.service.js');
const WebSocketService = require('./websocket.service.js');
const DatabaseService = require('./database.service.js'); 

const app = express();
app.use(express.json());

// ====================================================================
// ENDPOINTS DE API PÚBLICOS
// ====================================================================

// Endpoint de estado (Sin cambios)
app.get('/api/status', (req, res) => {
  try {
    const status = BotService.getSessionsStatus();
    res.status(200).json(status);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Endpoint para servir el panel (Sin cambios)
app.get('/panel', (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard.html'));
});

// Endpoint de prueba (Sin cambios)
app.get('/', (req, res) => {
  res.send('API del Bot está viva. Visite /panel para ver el dashboard.');
});

// Endpoint /api/init (¡ACTUALIZADO!)
// Ahora solo necesita el "user". El bot se encarga del resto.
app.post('/api/init', async (req, res) => {
  const { user } = req.body; // <-- Ya no se necesita campaña ni facturaId
  if (!user) {
    return res.status(400).send({ status: 'error', mensaje: 'Falta el parámetro: user' });
  }
  try {
    const resultado = await BotService.initializeBot(user); // <-- ¡Simplificado!
    res.status(200).send(resultado);
  } catch (error) {
    // Manejamos errores como "Configuración no encontrada"
    res.status(error.code === 'BOT_BUSY' ? 429 : 500).send({ status: 'error', mensaje: error.message });
  }
});

// Endpoint /api/report (Sin cambios)
app.post('/api/report', async (req, res) => {
  const { user } = req.body;
  if (!user || !req.body.referencia) {
    return res.status(400).send({ status: 'error', mensaje: 'Faltan parámetros.' });
  }
  try {
    const resultado = await BotService.reportPayment(user, req.body);
    res.status(200).send(resultado);
  } catch (error) {
    let statusCode = 400; 
    if (error.code === 'BOT_BUSY') statusCode = 429;
    if (error.code === 'BOT_NOT_READY') statusCode = 400;
    res.status(statusCode).send({ status: 'error', mensaje: error.message });
  }
});

// ====================================================================
// ENDPOINTS DE API DE ADMINISTRACIÓN
// ====================================================================

// Endpoint de historial (Sin cambios)
app.get('/api/admin/history', async (req, res) => {
    try {
        const searchQuery = req.query.search || null;
        const limit = parseInt(req.query.limit) || 50;
        const history = await DatabaseService.getPaymentHistory({ 
            searchQuery: searchQuery, 
            limit: limit 
        });
        res.status(200).json(history);
    } catch (error) {
        console.error('[API /history] Error:', error.message);
        res.status(500).json({ status: 'error', mensaje: error.message });
    }
});

/**
 * Actualiza la configuración completa de un usuario (¡NUEVO/ACTUALIZADO!)
 * Reemplaza al antiguo /api/admin/credentials
 */
app.post('/api/admin/config', async (req, res) => {
    const { username, bot_user, bot_pass, default_campana, default_factura } = req.body;
    
    if (!username || !bot_user || !bot_pass) {
        return res.status(400).send({ status: 'error', mensaje: 'Faltan parámetros: username, bot_user, bot_pass' });
    }

    try {
        // Pasamos el objeto de configuración completo
        await DatabaseService.updateUserConfig(username, {
            bot_user,
            bot_pass,
            default_campana: default_campana || null, // Guardar null si está vacío
            default_factura: default_factura || null
        });
        res.status(200).json({ status: 'exito', mensaje: `Configuración para ${username} actualizada.` });
    } catch (error) {
        console.error('[API /config] Error:', error.message);
        res.status(500).json({ status: 'error', mensaje: error.message });
    }
});


// ====================================================================
// Inicialización de Servicios (Sin cambios)
// ====================================================================
const server = http.createServer(app);

WebSocketService.initialize(server);

// Exportamos el servidor para que index.js pueda iniciarlo
module.exports = { server, app };