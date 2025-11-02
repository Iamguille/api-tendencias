const EventEmitter = require('events');
// Creamos una única instancia de "megáfono" (Bus de Eventos)
// y la exportamos para que todos los demás archivos importen la MISMA instancia.
const botEvents = new EventEmitter();

module.exports = botEvents;