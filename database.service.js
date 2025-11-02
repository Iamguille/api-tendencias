const sqlite3 = require('sqlite3').verbose();
const DB_FILE = './data/bot.db'; // ¡NUEVO! Guardar en una carpeta 'data'

// Conectamos a la base de datos. Se creará el archivo si no existe.
const db = new sqlite3.Database(DB_FILE, (err) => {
    if (err) {
        console.error('Error al abrir la base de datos', err.message);
    } else {
        console.log('[Database] Conectado a la base de datos SQLite.');
    }
});

// --- Funciones de Promesa (dbGet, dbAll, dbRun) ---

function dbGet(query, params = []) {
    return new Promise((resolve, reject) => {
        db.get(query, params, (err, row) => {
            if (err) reject(err);
            resolve(row);
        });
    });
}

function dbAll(query, params = []) {
    return new Promise((resolve, reject) => {
        db.all(query, params, (err, rows) => {
            if (err) reject(err);
            resolve(rows);
        });
    });
}

function dbRun(query, params = []) {
    return new Promise((resolve, reject) => {
        db.run(query, params, function (err) { // Usamos 'function' para tener 'this'
            if (err) reject(err);
            resolve({ lastID: this.lastID, changes: this.changes });
        });
    });
}

// --- Funciones Principales ---

/**
 * Inicializa la base de datos y crea/actualiza las tablas.
 */
async function initializeDatabase() {
    console.log('[Database] Inicializando tablas...');
    
    // Tabla de Usuarios (ACTUALIZADA con nuevas columnas)
    await db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL UNIQUE,
            bot_user TEXT,
            bot_pass TEXT,
            default_campana TEXT, 
            default_factura TEXT 
        );
    `);
    
    // --- Lógica de Migración (Para añadir columnas si la BD ya existe) ---
    try {
        await dbRun('ALTER TABLE users ADD COLUMN default_campana TEXT');
        await dbRun('ALTER TABLE users ADD COLUMN default_factura TEXT');
        console.log('[Database] Columnas de configuración añadidas a la tabla users.');
    } catch (e) {
        if (e.message.includes('duplicate column name')) {
            // Esto es normal si ya corrimos el script.
            console.log('[Database] Columnas de configuración ya existen.');
        } else {
            console.error('[Database] Error al migrar tabla users:', e.message);
        }
    }

    // Tabla de Historial (Sin cambios)
    await db.exec(`
        CREATE TABLE IF NOT EXISTS payment_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            campaña TEXT,
            facturaId TEXT,
            referencia TEXT,
            montoBs TEXT,
            montoUSD TEXT,
            status TEXT NOT NULL, -- 'EXITO' o 'ERROR'
            mensaje TEXT,
            FOREIGN KEY(user_id) REFERENCES users(id)
        );
    `);

    // Datos Iniciales (Semilla - Sin cambios)
    try {
        await dbRun(`
            INSERT OR IGNORE INTO users (username, bot_user, bot_pass) 
            VALUES ('heidy', 'heidymolinas@hotmail.com', 'Heidy123*')
        `);
        // ¡Cambié 'carolina' por 'carolina' para que coincida con tus archivos anteriores!
        await dbRun(`
            INSERT OR IGNORE INTO users (username, bot_user, bot_pass) 
            VALUES ('carolina', 'usuario_de_carolina', 'password_de_carolina')
        `);
        console.log("[Database] Usuarios 'heidy' y 'carolina' asegurados.");
    } catch (err) {
        console.error('[Database] Error al insertar usuarios por defecto:', err.message);
    }
    
    console.log('[Database] Inicialización completada.');
}

/**
 * Obtiene la configuración completa del bot para un usuario. (ACTUALIZADO)
 */
async function getUserConfig(username) {
    console.log(`[Database] Buscando configuración para: ${username}`);
    return await dbGet(
        'SELECT bot_user, bot_pass, default_campana, default_factura FROM users WHERE username = ?',
        [username]
    );
}

/**
 * Actualiza la configuración completa del bot. (ACTUALIZADO)
 */
async function updateUserConfig(username, config) {
    const { bot_user, bot_pass, default_campana, default_factura } = config;
    console.log(`[Database] Actualizando configuración completa para: ${username}`);
    return await dbRun(
        `UPDATE users SET 
            bot_user = ?, 
            bot_pass = ?, 
            default_campana = ?, 
            default_factura = ?
         WHERE username = ?`,
        [bot_user, bot_pass, default_campana, default_factura, username]
    );
}

/**
 * Registra un intento de pago en el historial. (Sin cambios)
 */
async function logPayment(logData) {
    console.log(`[Database] Registrando pago para: ${logData.userId}`);
    const user = await dbGet('SELECT id FROM users WHERE username = ?', [logData.userId]);
    if (!user) {
        console.error(`[Database] No se pudo registrar log: Usuario ${logData.userId} no encontrado.`);
        return;
    }
    const { campaña, facturaId, referencia, montoBs, montoUSD, status, mensaje } = logData;
    await dbRun(
        `INSERT INTO payment_history (user_id, campaña, facturaId, referencia, montoBs, montoUSD, status, mensaje)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [user.id, campaña, facturaId, referencia, montoBs, montoUSD, status, mensaje]
    );
}

/**
 * Obtiene los registros del historial, con búsqueda opcional. (Sin cambios)
 */
async function getPaymentHistory(options = {}) {
    const { limit = 50, searchQuery = null } = options;
    console.log(`[Database] Obteniendo historial (límite ${limit}, búsqueda: ${searchQuery})...`);
    
    const baseQuery = `
        SELECT 
            h.id, u.username, h.timestamp, h.facturaId, h.referencia,
            h.montoUSD, h.status, h.mensaje
         FROM payment_history h
         JOIN users u ON h.user_id = u.id
    `;
    let whereClause = '';
    const params = [];

    if (searchQuery) {
        whereClause = `WHERE (h.facturaId LIKE ? OR h.referencia LIKE ?)`;
        const queryParam = `%${searchQuery}%`;
        params.push(queryParam, queryParam);
    }
    const orderBy = 'ORDER BY h.timestamp DESC';
    const limitClause = 'LIMIT ?';
    params.push(limit);
    
    const finalQuery = [baseQuery, whereClause, orderBy, limitClause].join(' ');
    return await dbAll(finalQuery, params);
}


module.exports = {
    initializeDatabase,
    getUserConfig, // <-- Reemplaza a getUserCredentials
    updateUserConfig, // <-- Reemplaza a updateUserCredentials
    logPayment,
    getPaymentHistory
};