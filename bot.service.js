const { chromium } = require('playwright');
const botEvents = require('./event.bus.js');
const DatabaseService = require('./database.service.js'); 

const URL_DE_REPORTE = 'https://oficina.tendenciasab.com/register-pay';
const URL_LOGIN = 'https://oficina.tendenciasab.com/login';

// Gestor de Sesiones
const sessions = {
  'heidy': {
    browser: null, page: null, isReady: false, isBusy: false, facturaId: null, campaña: null 
  },
  'carolina': {
    browser: null, page: null, isReady: false, isBusy: false, facturaId: null, campaña: null 
  }
};

// ====================================================================
// FUNCIONES INTERNAS DEL BOT (NO SE EXPORTAN)
// ====================================================================

/**
 * Inicia o valida la sesión de Playwright. 
 * (Pone isReady=false al re-loguear, lo cual es clave)
 */
async function getSession(user) {
  const session = sessions[user];
  if (!session) throw new Error(`Usuario "${user}" no existe.`);
  
  const config = await DatabaseService.getUserConfig(user);
  if (!config || !config.bot_user || !config.bot_pass) {
    throw new Error(`Configuración para "${user}" no encontrada en la BD. Por favor, configúrela en el panel de admin.`);
  }

  // 1. CHEQUEO DE SALUD
  let forceRelogin = false;
  if (session.page && !session.page.isClosed()) {
    try {
      if (session.page.url().includes('register-pay')) {
        console.log(`[${user}] Sesión existente validada.`);
        return { page: session.page, config: config }; // Estado OK
      } else {
        console.log(`[${user}] Sesión en URL incorrecta (${session.page.url()}). Forzando re-login.`);
        forceRelogin = true;
      }
    } catch (e) {
      console.log(`[${user}] Chequeo de salud falló: ${e.message}. Forzando re-login.`);
      forceRelogin = true;
    }
  } else {
    forceRelogin = true; // No hay página, forzamos re-login
  }

  if (forceRelogin) {
    console.log(`[${user}] Procediendo a re-iniciar sesión...`);
    // ¡Importante! Invalidamos el estado "listo"
    session.isReady = false; 
    session.facturaId = null;
    session.campaña = null;
        
    try {
      if (session.browser) await session.browser.close(); 
    } catch (err) { /* ignorable */ }
  } else {
    return { page: session.page, config: config }; 
  }

  // 2. CREACIÓN DE SESIÓN (Solo se ejecuta si forceRelogin es true)
  console.log(`[${user}] Creando nueva sesión...`);
  session.browser = await chromium.launch({ headless: true }); // MODO DEBUG
  const context = await session.browser.newContext();
  session.page = await context.newPage();

  // FASE 1: LOGIN
  console.log(`[${user}] Iniciando sesión con usuario: ${config.bot_user}`);
  await session.page.goto(URL_LOGIN, { waitUntil: 'networkidle' });
  await session.page.locator('input[placeholder="Nombre de usuario"]').fill(config.bot_user);
  await session.page.locator('input[placeholder="Contraseña"]').fill(config.bot_pass);
  await session.page.click('button[type="submit"]');
  
  try {
    await session.page.waitForURL('**/home', { timeout: 30000 });
  } catch (loginError) {
    console.error(`[${user}] ¡FALLO DE LOGIN!`);
    await session.page.screenshot({ path: 'error_login.png' });
    throw new Error('Fallo de login: No se pudo verificar la URL /home. Revisa credenciales.');
  }
  
  console.log(`[${user}] Login exitoso.`);

  // FASE 2: NAVEGAR A REPORTES
  console.log(`[${user}] Navegando a ${URL_DE_REPORTE}`);
  try {
    await session.page.goto(URL_DE_REPORTE, { waitUntil: 'networkidle' });
  } catch (navError) {
    console.error(`[${user}] ¡FALLO CRÍTICO! No se pudo navegar a /register-pay.`);
    await session.page.screenshot({ path: 'error_post_login_nav.png' });
    throw new Error(`Fallo post-login: El servidor impidió el acceso a /register-pay.`);
  }
  
  console.log(`[${user}] Nueva sesión lista.`);
  return { page: session.page, config: config };
}


/**
 * Fases 3 y 4: Selecciona Campaña y Factura.
 * (Sin cambios)
 */
async function setFactura(page, campaña, facturaId) {
    console.log(`[setFactura] Seleccionando campaña: ${campaña}`);
    const campaignDropdown = page.locator('ol[ng-model="vm.form.campaign"]');
    
    await campaignDropdown.locator('button.dropdown-toggle').click();
    const menu = campaignDropdown.locator('ul.dropdown-menu.inner');
    try {
        await menu.waitFor({ state: 'visible', timeout: 5000 }); 
    } catch (e) {
        throw new Error('El menú de campañas no apareció.');
    }
    
    const campaignNames = (await menu.locator('li.nya-bs-option > a').allTextContents()).map(c => c.trim());
    console.log('--- CAMPAÑAS DISPONIBLES ---');
    console.log(JSON.stringify(campaignNames, null, 2));
    console.log(`--- BUSCANDO TEXTO EXACTO: "${campaña}" ---`);
    
    const campaignLink = campaignDropdown.locator(`a:text-is("${campaña}")`);
    
    if (!(await campaignLink.isVisible())) {
        throw new Error(`El texto de la campaña "${campaña}" no se encontró. Revisa los logs.`);
    }
    
    await campaignLink.click();
    console.log(`[setFactura] Campaña "${campaña}" seleccionada.`);

    console.log('[setFactura] Esperando tabla de facturas...');
    const firstDataRow = page.locator('td[ng-click="vm.selectInvoice(invoice)"]').first();
    await firstDataRow.waitFor({ state: 'visible', timeout: 30000 });
    
    console.log(`[setFactura] Buscando y haciendo clic en factura: ${facturaId}`);
    const facturaCell = page.locator(`td:text-is("${facturaId}")`);
    
    if (!(await facturaCell.isVisible())) {
        throw new Error(`La factura ${facturaId} no fue encontrada en la lista.`);
    }
    
    await facturaCell.click();
    console.log(`[setFactura] Factura ${facturaId} clickeada.`);

    console.log(`[setFactura] Esperando que el dropdown de BANCO se habilite...`);
    try {
        const bankDropdownBtn = page.locator('ol[ng-model="vm.form.bank"] button.dropdown-toggle:not([disabled])');
        await bankDropdownBtn.waitFor({ state: 'visible', timeout: 15000 });
    } catch (e) {
        console.error('[setFactura] ¡FALLO! El dropdown de Banco nunca se habilitó.');
        throw new Error('El dropdown de Banco no se activó después de seleccionar la factura.');
    }
    
    console.log(`[setFactura] ¡Dropdown de Banco HABILITADO! Bot está 100% listo.`);
    return true; 
}


/**
 * Fases 5-8: Rellena, Envía y Verifica el pago.
 * (Sin cambios)
 */
async function submitPayment(page, datosPago) {
    const { banco, tipoTx, referencia, fecha, montoBs } = datosPago;
    console.log(`[submitPayment] Iniciando reporte para ref: ${referencia}`);
    const typingDelay = 120; 

    console.log(`[submitPayment] Rellenando formulario en secuencia...`);
    
    const bankDropdownBtn = page.locator('ol[ng-model="vm.form.bank"] button.dropdown-toggle:not([disabled])');
    await bankDropdownBtn.waitFor({ state: 'visible', timeout: 5000 });
    await bankDropdownBtn.click();
    await page.locator('ol[ng-model="vm.form.bank"]').locator(`a:text-is("${banco}")`).click();
    console.log(`[submitPayment] Banco seleccionado: ${banco}`);
    
    const typeDropdownBtn = page.locator('ol[ng-model="vm.form.type"] button.dropdown-toggle:not([disabled])');
    await typeDropdownBtn.waitFor({ state: 'visible', timeout: 5000 }); 
    await typeDropdownBtn.click();
    await page.locator('ol[ng-model="vm.form.type"]').locator(`a:text-is("${tipoTx}")`).click();
    console.log(`[submitPayment] Tipo seleccionado: ${tipoTx}`);
    
    const refInput = page.locator('input[placeholder="Referencia de pago"]:not([disabled])');
    await refInput.waitFor({ state: 'visible', timeout: 5000 }); 
    await refInput.fill('');
    await refInput.pressSequentially(referencia, { delay: typingDelay }); 
    console.log(`[submitPayment] Referencia escrita.`);
    
    const dateInput = page.locator('input[placeholder="DD/MM/YYYY"]:not([disabled])');
    await dateInput.waitFor({ state: 'visible', timeout: 5000 }); 
    await dateInput.fill('');
    await dateInput.pressSequentially(fecha, { delay: typingDelay });
    console.log(`[submitPayment] Fecha escrita.`);
    
    const amountInput = page.locator('input[placeholder="Cantidad"]:not([disabled])');
    await amountInput.waitFor({ state: 'visible', timeout: 5000 }); 
    await amountInput.fill('');
    await amountInput.pressSequentially(montoBs, { delay: typingDelay });
    console.log(`[submitPayment] Monto escrito.`);
    
    await amountInput.press('Tab');
    console.log(`[submitPayment] Formulario rellenado.`);

    const submitButton = page.locator('button[type="submit"]:text("Incluir"):not([disabled])');
    await submitButton.waitFor({ state: 'visible', timeout: 10000 }); 
    
    console.log(`[submitPayment] Enviando reporte...`);
    await submitButton.click();
    
    const confirmModalButton = page.locator('button.confirm:text-is("Si, deseo incluir!")');
    await confirmModalButton.waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(500); 
    await confirmModalButton.click();
    
    console.log(`[submitPayment] Esperando resultado final...`);
    const successLocator = page.locator('div.sweet-alert.visible .sa-icon.sa-success');
    const errorLocator = page.locator('div.sweet-alert.visible .sa-icon.sa-error');

    await Promise.race([
        successLocator.waitFor({ state: 'visible', timeout: 15000 }),
        errorLocator.waitFor({ state: 'visible', timeout: 15000 })
    ]);

    if (await errorLocator.isVisible()) {
        const errorMsg = await page.locator('div.sweet-alert.visible > p').textContent();
        console.log(`[submitPayment] ❌ ¡ERROR! Mensaje: "${errorMsg}"`);
        await page.locator('div.sweet-alert.visible button.confirm:text-is("OK")').click();
        throw new Error(errorMsg);
    }
    
    if (await successLocator.isVisible()) {
        const successMsg = await page.locator('div.sweet-alert.visible > p').textContent();
        console.log(`[submitPayment] ✅ ¡ÉXITO! Mensaje: "${successMsg}"`);
        await page.locator('div.sweet-alert.visible button.confirm:text-is("OK")').click();
    } else {
        throw new Error('Timeout: No se recibió un modal de éxito ni de error.');
    }

    console.log(`[submitPayment] Verificando pago en tabla (Ref: ${referencia})...`);
    const newRowRefSpan = page.locator(`#DataTables_Table_0 tbody span:text-is("${referencia}")`);
    await newRowRefSpan.waitFor({ state: 'visible', timeout: 30000 });
    console.log(`[submitPayment] ¡Referencia encontrada en la tabla!`);

    const newRow = newRowRefSpan.locator('xpath=../..'); 
    const montoUSDCell = newRow.locator('td').nth(5);
    const montoUSD = (await montoUSDCell.textContent()).trim();
    
    console.log(`[submitPayment] Verificación exitosa. Monto USD: ${montoUSD}`);
    
    return {
        mensajeExito: "Operación realizada con éxito",
        montoUSD: montoUSD
    };
}


// ====================================================================
// FUNCIONES PÚBLICAS (SE EXPORTAN)
// ====================================================================

/**
 * Obtiene el estado de las sesiones (Sin cambios)
 */
function getSessionsStatus() {
  return JSON.parse(JSON.stringify(sessions));
}

/**
 * Prepara el bot para un usuario (Sin cambios)
 */
async function initializeBot(user) { 
  const session = sessions[user];
  if (!session) throw new Error(`Usuario "${user}" no existe.`);
  if (session.isBusy) {
    throw new Error('Bot ocupado, no se puede re-inicializar ahora.');
  }

  try {
    session.isBusy = true;
    botEvents.emit('statusChange', getSessionsStatus());
    
    console.log(`[Service.init] Solicitud para ${user}...`);
    
    const { page, config } = await getSession(user); 

    if (!config.default_campana || !config.default_factura) {
        throw new Error(`Configuración de campaña/factura por defecto no encontrada para ${user}.`);
    }
    
    await setFactura(page, config.default_campana, config.default_factura);
    
    session.isReady = true; 
    session.facturaId = config.default_factura;
    session.campaña = config.default_campana;
    
    console.log(`[Service.init] Bot para ${user} está LISTO en factura ${session.facturaId}.`);
    return { status: 'exito', mensaje: `Bot listo en factura ${session.facturaId}` };

  } catch (error) {
    session.isReady = false; 
    throw error;
  } finally {
    session.isBusy = false;
    botEvents.emit('statusChange', getSessionsStatus());
  }
}

/**
 * Reporta un pago (¡ACTUALIZADO CON "AUTO-REPARACIÓN"!)
 */
async function reportPayment(user, paymentData) {
  const session = sessions[user];
  if (!session) throw new Error(`Usuario "${user}" no existe.`);

  // 1. Chequeo de estado (filtro rápido)
  if (session.isBusy) {
    const busyError = new Error('Bot ocupado procesando un pago anterior.');
    busyError.code = 'BOT_BUSY';
    throw busyError;
  }
  
  // ¡Quitamos el chequeo de 'isReady' de aquí!
  // Lo haremos *después* de getSession.

  session.isBusy = true;
  botEvents.emit('statusChange', getSessionsStatus());
  console.log(`[Service.report] Lock activado para ${user}.`);

  try {
    // 2. Obtenemos/Validamos la sesión.
    // getSession() re-logueará si es necesario y pondrá isReady=false.
    const { page, config } = await getSession(user); 
    
    // --- ¡AQUÍ ESTÁ TU LÓGICA! ---
    // 3. Verificamos el estado *después* de getSession.
    if (!session.isReady) {
        console.warn(`[Service.report] ¡Sesión expiró! Auto-reparando...`);
        
        // Verificamos si tenemos la config guardada
        if (!config.default_campana || !config.default_factura) {
            throw new Error(`Sesión expiró y no hay configuración por defecto guardada para ${user}.`);
        }
        
        // Ejecutamos la lógica de inicialización (seleccionar factura)
        console.log(`[Service.report] Auto-seleccionando: ${config.default_campana} / ${config.default_factura}`);
        await setFactura(page, config.default_campana, config.default_factura);
        
        // Actualizamos el estado de la sesión
        session.isReady = true; 
        session.facturaId = config.default_factura;
        session.campaña = config.default_campana;
        console.warn(`[Service.report] Auto-reparación completa. Listo en factura ${session.facturaId}.`);
    }
    // --- FIN DE LA LÓGICA DE AUTO-REPARACIÓN ---

    // 4. Si pasamos este chequeo, el bot está 100% listo para pagar.
    const resultado = await submitPayment(page, paymentData);
    
    // 5. Log de éxito
    await DatabaseService.logPayment({
        userId: user,
        campaña: session.campaña, 
        facturaId: session.facturaId, 
        referencia: paymentData.referencia,
        montoBs: paymentData.montoBs,
        montoUSD: resultado.montoUSD,
        status: 'EXITO',
        mensaje: resultado.mensajeExito
    });
    
    console.log(`[Service.report] Pago exitoso para ${user}.`);
    return { status: 'exito', ...resultado };

  } catch (error) {
    console.error(`[Service.report] Error en pago para ${user}: ${error.message}`);
    
    // 6. Log de error
    await DatabaseService.logPayment({
        userId: user,
        campaña: session.campaña,
        facturaId: session.facturaId,
        referencia: paymentData.referencia || 'N/A',
        montoBs: paymentData.montoBs || 'N/A',
        montoUSD: null,
        status: 'ERROR',
        mensaje: error.message
    });
    
    throw error; // Devolvemos el error a server.js
  } finally {
    session.isBusy = false;
    botEvents.emit('statusChange', getSessionsStatus());
    console.log(`[Service.report] Lock liberado para ${user}.`);
  }
}

module.exports = {
  getSessionsStatus,
  initializeBot,
  reportPayment
};