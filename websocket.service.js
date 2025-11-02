const { WebSocketServer } = require('ws');
const botEvents = require('./event.bus.js'); // Importa el "megáfono"
const BotService = require('./bot.service.js'); // Importa el bot para pedir el estado actual

let wss; // Aquí guardaremos nuestro servidor WebSocket

function initialize(httpServer) {
    // 1. Creamos el servidor WebSocket y lo "adjuntamos" al servidor HTTP existente
    wss = new WebSocketServer({ server: httpServer });

    // 2. ¿Qué hacer cuando un dashboard (cliente) se conecta?
    wss.on('connection', (ws) => {
        console.log('[WebSocket] Cliente conectado al dashboard.');
        
        // 2a. Apenas se conecta, le enviamos el estado ACTUAL
        try {
            const currentState = BotService.getSessionsStatus();
            ws.send(JSON.stringify(currentState));
        } catch (e) {
            console.error('[WebSocket] Error al enviar estado inicial:', e.message);
        }

        // 2b. ¿Qué hacer si el cliente se desconecta?
        ws.on('close', () => {
            console.log('[WebSocket] Cliente desconectado.');
        });
        
        // 2c. ¿Qué hacer si el cliente envía un mensaje? (Por ahora, nada)
        ws.on('message', (message) => {
            console.log(`[WebSocket] Mensaje recibido: ${message}`);
        });
    });

    // 3. ¡Lo más importante! Escuchamos el "megáfono" (event.bus.js)
    // Cuando el bot "grite" 'statusChange', llamamos a broadcast.
    botEvents.on('statusChange', (newState) => {
        console.log('[WebSocket] Estado del bot cambió. Transmitiendo a todos los clientes...');
        broadcast(newState);
    });

    console.log('[WebSocket] Servicio inicializado y escuchando al bot.');
}

// Función que envía un mensaje a TODOS los clientes conectados
function broadcast(data) {
    if (!wss) return; // No hacer nada si el servidor no está listo

    const jsonData = JSON.stringify(data);
    wss.clients.forEach((client) => {
        // Verificamos si la conexión está abierta antes de enviar
        if (client.readyState === client.OPEN) {
            client.send(jsonData);
        }
    });
}

module.exports = { initialize };