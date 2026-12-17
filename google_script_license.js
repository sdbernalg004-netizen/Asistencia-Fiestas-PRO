/**
 * ============================================================================
 * SERVIDOR INTEGRAL ACCESOQR PRO v10.0 (LICENCIAS + STRIPE AUTO + RSVP MAILER)
 * ============================================================================
 * Desplegar en Google Apps Script vinculado a tu Hoja de Cálculo de Licencias.
 *
 * COLUMNAS DE GOOGLE SHEETS:
 *   Col A (0):  Clave Licencia       (Ej. AQR-2026-8F4K)
 *   Col B (1):  Cliente              (Nombre del comprador o agencia)
 *   Col C (2):  Estado               ("activa", "vencida", "suspendida")
 *   Col D (3):  Dispositivos         (IDs autorizados separados por coma)
 *   Col E (4):  Límite Dispositivos  (1, 2, 4...)
 *   Col F (5):  Límite Invitados     (300, 600, 9999)
 *   Col G (6):  Generar QR           ("SI" o "NO")
 *   Col H (7):  TipoPlan             ("Mensual", "Trimestral", "Anual", "Evento 300", etc.)
 *   Col I (8):  FechaExpiracion      (YYYY-MM-DD; vacío si es vitalicia)
 *   Col J (9):  ReferenciaPago       ("cs_live_...|sub_..." para idempotencia y renovación)
 *   Col K (10): EmailCliente         (Correo del comprador para upgrades y avisos)
 *
 * ACTIVACIÓN DEL PILOTO AUTOMÁTICO DE STRIPE (UNA SOLA VEZ):
 *   1. En Apps Script -> Configuración del Proyecto (icono engrane) -> Propiedades de secuencia de comandos:
 *      Agrega la propiedad:  STRIPE_SECRET_KEY  =  rk_live_... (o sk_live_...)
 *   2. En el editor de Apps Script, selecciona la función `installAutomaticTriggers`
 *      arriba y pulsa "Ejecutar" una vez. ¡Listo! Las claves se emiten, envían,
 *      renuevan y vencen 100% solas las 24 horas.
 */

var ACCESOQR_PRICE_MAP = {
  // Planes por Periodo (Suscripciones Recurrentes MXN)
  "price_1Ukn80Fi9hHlmt3lE8AHA61h": { planType: "Mensual", deviceLimit: 4, guestLimit: 9999, allowQrGen: "SI", durationDays: 31 },
  "price_1Ukn80Fi9hHlmt3lp8qvPqfa": { planType: "Trimestral", deviceLimit: 4, guestLimit: 9999, allowQrGen: "SI", durationDays: 92 },
  "price_1Ukn81Fi9hHlmt3lrgZQVPUj": { planType: "Anual", deviceLimit: 4, guestLimit: 9999, allowQrGen: "SI", durationDays: 366 },
  // Planes por Evento Único
  "price_1Tw3lIFi9hHlmt3lqZP37FPX": { planType: "Boda Íntima (Solo Escáner)", deviceLimit: 1, guestLimit: 300, allowQrGen: "NO", durationDays: 60 },
  "price_1Tw5GMFi9hHlmt3lDVR4m173": { planType: "Boda Íntima Completo", deviceLimit: 2, guestLimit: 300, allowQrGen: "SI", durationDays: 90 },
  "price_1Tw5DkFi9hHlmt3lKdhtOe8a": { planType: "Gran Boda (Solo Escáner)", deviceLimit: 2, guestLimit: 600, allowQrGen: "NO", durationDays: 90 },
  "price_1Tw5H7Fi9hHlmt3ltV1KcQEO": { planType: "Gran Boda Completo", deviceLimit: 2, guestLimit: 600, allowQrGen: "SI", durationDays: 120 },
  "price_1TvNk7Fi9hHlmt3lkLhVHddP": { planType: "Licencia PRO Anual", deviceLimit: 4, guestLimit: 9999, allowQrGen: "SI", durationDays: 366 },
  // Addon Celular Extra
  "price_1Tw6F0Fi9hHlmt3liEi4WUCp": { planType: "ADDON_DEVICE", addDevices: 1 }
};

function doGet(e) {
  return handleLicenseRequest(e);
}

function doPost(e) {
  return handleLicenseRequest(e);
}

/**
 * Ejecuta esta función UNA SOLA VEZ desde el editor de Apps Script para activar
 * el sincronizador automático de pagos y renovaciones de Stripe cada 15 minutos.
 */
function installAutomaticTriggers() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "syncStripePaymentsAndSubscriptions") {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger("syncStripePaymentsAndSubscriptions")
    .timeBased()
    .everyMinutes(15)
    .create();
}

/**
 * Ejecuta esta función UNA SOLA VEZ desde el editor de Apps Script ("autorizarCorreo" -> Ejecutar)
 * para forzar la ventana de autorización de envío de correos (MailApp) y verificar tu cuota diaria.
 */
function autorizarCorreo() {
  var quota = MailApp.getRemainingDailyQuota();
  Logger.log("Permiso de correo activo. Cuota diaria disponible: " + quota);
}

function parseExpirationDate_(rawVal) {
  if (rawVal === null || rawVal === undefined || rawVal === "") return null;
  if (Object.prototype.toString.call(rawVal) === "[object Date]" && !isNaN(rawVal.getTime())) {
    return new Date(rawVal.getFullYear(), rawVal.getMonth(), rawVal.getDate(), 23, 59, 59, 999);
  }
  var str = String(rawVal).trim();
  if (!str) return null;
  var isoMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return new Date(parseInt(isoMatch[1], 10), parseInt(isoMatch[2], 10) - 1, parseInt(isoMatch[3], 10), 23, 59, 59, 999);
  }
  var parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), 23, 59, 59, 999);
  }
  return null;
}

function formatIsoDate_(d) {
  if (!d) return null;
  var y = d.getFullYear();
  var m = String(d.getMonth() + 1);
  if (m.length < 2) m = "0" + m;
  var day = String(d.getDate());
  if (day.length < 2) day = "0" + day;
  return y + "-" + m + "-" + day;
}

function escapeHtml_(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

var ALLOWED_RSVP_URL_PREFIX = "https://sdbernalg004-netizen.github.io/Asistencia-Fiestas-PRO/rsvp.html?";
var FIREBASE_RTDB_BASE_URL = "https://acceso-qr-pro-default-rtdb.firebaseio.com";

function sanitizeEmailHeader_(str) {
  return String(str || "").replace(/[\r\n]+/g, " ").trim().substring(0, 140);
}

function isValidEmailAddress_(email) {
  var s = String(email || "").trim();
  return s.length <= 160 && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(s);
}

function isAllowedRsvpUrl_(url) {
  var s = String(url || "").trim();
  return s.indexOf(ALLOWED_RSVP_URL_PREFIX) === 0 &&
    /^https:\/\/sdbernalg004-netizen\.github\.io\/Asistencia-Fiestas-PRO\/rsvp\.html\?e=[A-Za-z0-9_-]{8,36}&g=[A-Za-z0-9_-]{8,36}$/.test(s);
}

function generateLicenseKeyCode_() {
  var chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  var seg1 = "";
  var seg2 = "";
  for (var i = 0; i < 4; i++) {
    seg1 += chars.charAt(Math.floor(Math.random() * chars.length));
    seg2 += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  var year = new Date().getFullYear();
  return "AQR-" + year + "-" + seg1 + seg2;
}

function getStripeApiKey_() {
  try {
    return PropertiesService.getScriptProperties().getProperty("STRIPE_SECRET_KEY") || "";
  } catch (e) {
    return "";
  }
}

function stripeGet_(path, stripeKey) {
  var url = "https://api.stripe.com/v1" + path;
  var resp = UrlFetchApp.fetch(url, {
    method: "get",
    headers: { "Authorization": "Bearer " + stripeKey },
    muteHttpExceptions: true
  });
  var code = resp.getResponseCode();
  var body = JSON.parse(resp.getContentText() || "{}");
  if (code < 200 || code >= 300) {
    throw new Error((body.error && body.error.message) ? body.error.message : ("Stripe HTTP " + code));
  }
  return body;
}

function sendLicenseWelcomeEmail_(email, clientName, licenseKey, planType, expiresIso, deviceLimit, guestLimit) {
  if (!email || email.indexOf("@") === -1) return;
  try {
    if (MailApp.getRemainingDailyQuota() <= 0) return;
    var appUrl = "https://sdbernalg004-netizen.github.io/Asistencia-Fiestas-PRO/";
    var capLabel = guestLimit >= 9999 ? "Eventos e invitados ilimitados" : ("Hasta " + guestLimit + " invitados");
    var expLabel = expiresIso ? expiresIso : "Vitalicia";
    var html =
      '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#1A1412;font-family:Arial,sans-serif;color:#F5EDE6;">' +
      '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#1A1412;padding:32px 16px;"><tr><td align="center">' +
      '<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#271E1C;border-radius:16px;overflow:hidden;border:1px solid rgba(222,100,67,0.35);">' +
      '<tr><td style="height:6px;background:#DE6443;"></td></tr>' +
      '<tr><td style="padding:32px 28px;text-align:center;">' +
      '<p style="margin:0 0 8px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#DE6443;font-weight:700;">ACCESOQR PRO • ACTIVACIÓN AUTOMÁTICA</p>' +
      '<h1 style="margin:0 0 12px;font-size:24px;color:#F5EDE6;font-family:Georgia,serif;">¡Gracias por tu compra, ' + escapeHtml_(clientName || "Organizador") + '!</h1>' +
      '<p style="margin:0 0 20px;font-size:14px;color:#D4C5BC;">Aquí tienes tu clave oficial para desbloquear tus herramientas de inmediato:</p>' +
      '<div style="background:#1A1412;border:2px dashed #DE6443;border-radius:12px;padding:18px;margin:0 0 22px;">' +
      '<span style="display:block;font-size:11px;color:#A89890;text-transform:uppercase;letter-spacing:1.5px;margin-bottom:6px;">TU CLAVE DE ACTIVACIÓN</span>' +
      '<strong style="font-size:24px;letter-spacing:2px;color:#DE6443;font-family:monospace;">' + escapeHtml_(licenseKey) + '</strong>' +
      '</div>' +
      '<div style="text-align:left;background:rgba(0,0,0,0.22);border-radius:10px;padding:14px 18px;margin-bottom:24px;font-size:13px;color:#D4C5BC;line-height:1.7;">' +
      '• <strong>Plan activo:</strong> ' + escapeHtml_(planType) + '<br>' +
      '• <strong>Capacidad:</strong> ' + escapeHtml_(capLabel) + '<br>' +
      '• <strong>Dispositivos simultáneos:</strong> ' + deviceLimit + '<br>' +
      '• <strong>Vigencia actual:</strong> ' + escapeHtml_(expLabel) +
      '</div>' +
      '<a href="' + appUrl + '" style="display:inline-block;background:#DE6443;color:#FFFFFF;text-decoration:none;font-weight:700;font-size:15px;padding:14px 28px;border-radius:999px;">Abrir AccesoQR PRO y Activar</a>' +
      '</td></tr></table></td></tr></table></body></html>';

    MailApp.sendEmail({
      to: email,
      subject: "Tu Clave de Activación AccesoQR PRO — " + licenseKey,
      body: "Hola " + (clientName || "") + ",\n\nTu clave de activación AccesoQR PRO (" + planType + ") es: " + licenseKey + "\nVigencia: " + expLabel + "\n\nAbre la aplicación aquí: " + appUrl,
      htmlBody: html,
      name: "AccesoQR PRO"
    });
  } catch (e) {}
}

/**
 * Procesa una Checkout Session de Stripe de forma idempotente (ignora otros productos ajenos a AccesoQR).
 */
function provisionStripeCheckoutSession_(session, sheet) {
  if (!session || session.payment_status !== "paid") {
    return { success: false, message: "El pago aún no figura como liquidado en Stripe." };
  }

  var lineItems = (session.line_items && session.line_items.data) ? session.line_items.data : [];
  var matchedPlan = null;
  for (var i = 0; i < lineItems.length; i++) {
    var priceId = lineItems[i].price && lineItems[i].price.id ? lineItems[i].price.id : "";
    if (ACCESOQR_PRICE_MAP[priceId]) {
      matchedPlan = ACCESOQR_PRICE_MAP[priceId];
      break;
    }
  }

  // Ignorar sesiones de otros sistemas en la misma cuenta de Stripe (ej. CENEVAL / Gestión Escolar)
  if (!matchedPlan) {
    return { success: false, ignoredOtherProduct: true, message: "Sesión perteneciente a otro producto." };
  }

  var sessionId = String(session.id);
  var subObj = session.subscription;
  var subId = "";
  var periodEndDate = null;
  if (subObj) {
    subId = typeof subObj === "string" ? subObj : String(subObj.id || "");
    if (typeof subObj === "object" && subObj.current_period_end) {
      periodEndDate = new Date(subObj.current_period_end * 1000);
    }
  }

  var custDetails = session.customer_details || {};
  var customerEmail = String(custDetails.email || session.customer_email || "").trim().toLowerCase();
  var customerName = String(custDetails.name || customerEmail || "Cliente Stripe").trim();

  var data = sheet.getDataRange().getValues();

  // 1. Verificación de Idempotencia: ¿Ya se procesó este sessionId?
  for (var r = 1; r < data.length; r++) {
    var refCol = String(data[r][9] || "");
    if (refCol.indexOf(sessionId) !== -1) {
      return {
        success: true,
        alreadyIssued: true,
        licenseKey: String(data[r][0]),
        client: String(data[r][1]),
        deviceLimit: parseInt(data[r][4], 10) || 1,
        guestLimit: parseInt(data[r][5], 10) || 9999,
        planType: String(data[r][7] || ""),
        expiresAt: formatIsoDate_(parseExpirationDate_(data[r][8])),
        email: String(data[r][10] || customerEmail)
      };
    }
  }

  // 2. Caso Addon Celular Extra (+1 dispositivo a la licencia activa del cliente)
  if (matchedPlan.planType === "ADDON_DEVICE") {
    for (var k = data.length - 1; k >= 1; k--) {
      var rowEmail = String(data[k][10] || "").trim().toLowerCase();
      var rowStatus = String(data[k][2] || "").trim().toLowerCase();
      if (customerEmail && rowEmail === customerEmail && rowStatus === "activa") {
        var newLim = (parseInt(data[k][4], 10) || 1) + (matchedPlan.addDevices || 1);
        var prevRef = String(data[k][9] || "");
        sheet.getRange(k + 1, 5).setValue(newLim);
        sheet.getRange(k + 1, 10).setValue(prevRef ? (prevRef + "," + sessionId) : sessionId);
        return {
          success: true,
          addonApplied: true,
          licenseKey: String(data[k][0]),
          deviceLimit: newLim,
          planType: String(data[k][7] || "Licencia PRO") + " (+1 Celular Extra)",
          expiresAt: formatIsoDate_(parseExpirationDate_(data[k][8])),
          email: customerEmail
        };
      }
    }
  }

  // 3. Emitir Nueva Licencia
  var newKey = generateLicenseKeyCode_();
  var expDate = periodEndDate;
  if (!expDate && matchedPlan.durationDays) {
    expDate = new Date(Date.now() + matchedPlan.durationDays * 24 * 60 * 60 * 1000);
  }
  var expiresIso = formatIsoDate_(expDate) || "";
  var refVal = subId ? (sessionId + "|" + subId) : sessionId;

  sheet.appendRow([
    newKey,
    customerName,
    "activa",
    "",
    matchedPlan.deviceLimit || 1,
    matchedPlan.guestLimit || 9999,
    matchedPlan.allowQrGen || "SI",
    matchedPlan.planType || "Licencia PRO",
    expiresIso,
    refVal,
    customerEmail
  ]);

  sendLicenseWelcomeEmail_(
    customerEmail,
    customerName,
    newKey,
    matchedPlan.planType,
    expiresIso,
    matchedPlan.deviceLimit || 1,
    matchedPlan.guestLimit || 9999
  );

  return {
    success: true,
    licenseKey: newKey,
    client: customerName,
    deviceLimit: matchedPlan.deviceLimit || 1,
    guestLimit: matchedPlan.guestLimit || 9999,
    planType: matchedPlan.planType,
    expiresAt: expiresIso,
    email: customerEmail
  };
}

function handleClaimStripeLicense_(sessionId) {
  var stripeKey = getStripeApiKey_();
  if (!stripeKey) {
    return {
      success: false,
      manualFallback: true,
      message: "Configura STRIPE_SECRET_KEY en Propiedades del Script para entrega instantánea en pantalla."
    };
  }
  if (!sessionId || sessionId.indexOf("cs_") !== 0) {
    return { success: false, message: "ID de sesión de pago inválido." };
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var session = stripeGet_("/checkout/sessions/" + encodeURIComponent(sessionId) + "?expand[]=line_items&expand[]=subscription", stripeKey);
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    return provisionStripeCheckoutSession_(session, sheet);
  } finally {
    lock.releaseLock();
  }
}

/**
 * Cron automático cada 15 minutos:
 *  1) Emite claves de sesiones pagadas si el cliente cerró el navegador antes de gracias.html.
 *  2) Sincroniza renovaciones y cancelaciones de suscripciones Mensual/Trimestral/Anual.
 */
function syncStripePaymentsAndSubscriptions() {
  var stripeKey = getStripeApiKey_();
  if (!stripeKey) return;

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;

  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();

    // A) Revisar últimas 20 sesiones pagadas
    var sessionsList = stripeGet_("/checkout/sessions?limit=20&status=complete&expand[]=data.line_items&expand[]=data.subscription", stripeKey);
    var sessions = sessionsList.data || [];
    for (var i = 0; i < sessions.length; i++) {
      if (sessions[i].payment_status === "paid") {
        provisionStripeCheckoutSession_(sessions[i], sheet);
      }
    }

    // B) Sincronizar vigencia de suscripciones recurrentes existentes (sub_...)
    var data = sheet.getDataRange().getValues();
    for (var r = 1; r < data.length; r++) {
      var refStr = String(data[r][9] || "");
      var subMatch = refStr.match(/sub_[A-Za-z0-9_]+/);
      if (!subMatch) continue;

      try {
        var sub = stripeGet_("/subscriptions/" + subMatch[0], stripeKey);
        var currentStatus = String(data[r][2] || "").trim().toLowerCase();
        if (sub.status === "active" || sub.status === "trialing") {
          var newExpIso = formatIsoDate_(new Date(sub.current_period_end * 1000));
          var oldExpIso = formatIsoDate_(parseExpirationDate_(data[r][8]));
          if (newExpIso && newExpIso !== oldExpIso) {
            sheet.getRange(r + 1, 9).setValue(newExpIso);
          }
          if (currentStatus === "vencida") {
            sheet.getRange(r + 1, 3).setValue("activa");
          }
        } else if (sub.status === "canceled" || sub.status === "unpaid" || sub.status === "incomplete_expired") {
          if (currentStatus === "activa") {
            sheet.getRange(r + 1, 3).setValue("vencida");
          }
        }
      } catch (subErr) {}
    }
  } finally {
    lock.releaseLock();
  }
}

function buildRsvpEmailHtml_(guest, eventMeta, isReminder) {
  var eventTitle = escapeHtml_(eventMeta.title || "Nuestro Evento");
  var eventDate = escapeHtml_(eventMeta.date || "");
  var eventLocation = escapeHtml_(eventMeta.location || "");
  var deadline = escapeHtml_(eventMeta.deadline || "");
  var accent = /^#[0-9A-Fa-f]{6}$/.test(String(eventMeta.accent || "")) ? eventMeta.accent : "#DE6443";
  var guestName = escapeHtml_(guest.name || "Invitado Especial");
  var passes = parseInt(guest.quantity, 10) || 1;
  var passesLabel = passes === 1 ? "1 pase asignado" : passes + " pases asignados";
  var rsvpUrl = String(guest.rsvpUrl || "").trim();
  var headerTag = isReminder ? "RECORDATORIO AMABLE DE CONFIRMACIÓN" : "INVITACIÓN &amp; CONFIRMACIÓN DE ASISTENCIA";

  return (
    '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#1A1412;font-family:Arial,Helvetica,sans-serif;color:#F5EDE6;">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#1A1412;padding:32px 16px;">' +
    '<tr><td align="center">' +
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#271E1C;border-radius:16px;overflow:hidden;border:1px solid rgba(255,255,255,0.12);">' +
    '<tr><td style="height:6px;background:' + accent + ';"></td></tr>' +
    '<tr><td style="padding:32px 28px;text-align:center;">' +
    '<p style="margin:0 0 8px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:' + accent + ';font-weight:700;">' + headerTag + '</p>' +
    '<h1 style="margin:0 0 8px;font-size:26px;color:#F5EDE6;font-family:Georgia,serif;">' + eventTitle + '</h1>' +
    (eventDate ? '<p style="margin:0 0 6px;font-size:14px;color:#D4C5BC;">' + eventDate + '</p>' : '') +
    (eventLocation ? '<p style="margin:0 0 18px;font-size:13px;color:#A89890;">Ubicación: ' + eventLocation + '</p>' : '<div style="height:14px;"></div>') +
    '<div style="background:#1A1412;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:20px;margin:0 0 24px;text-align:left;">' +
    '<p style="margin:0 0 8px;font-size:16px;color:#F5EDE6;">Hola <strong>' + guestName + '</strong>,</p>' +
    '<p style="margin:0 0 10px;font-size:14px;line-height:1.6;color:#D4C5BC;">' +
    (isReminder
      ? 'Aún tenemos reservados <strong style="color:#F5EDE6;">' + passesLabel + '</strong> para ti y nos ayudará muchísimo contar con tu confirmación.'
      : 'Nos encantará contar con tu presencia. Hemos reservado <strong style="color:#F5EDE6;">' + passesLabel + '</strong> para ti.') +
    '</p>' +
    '<p style="margin:0;font-size:14px;line-height:1.6;color:#D4C5BC;">Confirma cuántos lugares utilizarás e indícanos si tienes alguna <strong style="color:#F5EDE6;">restricción alimenticia o alergia</strong>. Al confirmar recibirás tu <strong style="color:#F5EDE6;">Pase VIP con código QR</strong> al instante.' +
    (deadline ? ' <br><span style="color:' + accent + ';font-weight:700;">Fecha límite: ' + deadline + '</span>' : '') +
    '</p></div>' +
    '<a href="' + escapeHtml_(rsvpUrl) + '" style="display:inline-block;background:' + accent + ';color:#FFFFFF;text-decoration:none;font-weight:700;font-size:15px;padding:14px 28px;border-radius:999px;">Confirmar Asistencia y Obtener Pase VIP</a>' +
    '<p style="margin:22px 0 0;font-size:12px;color:#A89890;">Enlace directo:<br><span style="color:#D4C5BC;word-break:break-all;">' + escapeHtml_(rsvpUrl) + '</span></p>' +
    '</td></tr></table></td></tr></table></body></html>'
  );
}

function handleSendRsvpEmails_(params, isReminder) {
  var recipients = params.recipients || [];
  var eventMeta = params.eventMeta || {};
  if (!Array.isArray(recipients) || recipients.length === 0) {
    return { success: false, message: "No se recibieron destinatarios para enviar." };
  }

  var remaining = MailApp.getRemainingDailyQuota();
  if (remaining <= 0) {
    return {
      success: false,
      message: "Se alcanzó el límite diario de correos de tu cuenta de Google. Intenta mañana o usa la cola rápida de WhatsApp."
    };
  }

  var sentIds = [];
  var failed = [];
  var maxBatch = Math.min(recipients.length, 25, remaining);

  for (var i = 0; i < maxBatch; i++) {
    var g = recipients[i];
    var email = String(g.email || "").trim();
    var rsvpUrlCandidate = String(g.rsvpUrl || "").trim();
    if (!isValidEmailAddress_(email)) {
      failed.push({ id: g.id, reason: "Correo inválido" });
      continue;
    }
    if (!isAllowedRsvpUrl_(rsvpUrlCandidate)) {
      failed.push({ id: g.id, reason: "Enlace RSVP fuera del dominio oficial permitido" });
      continue;
    }
    try {
      var safeTitleHdr = sanitizeEmailHeader_(eventMeta.title || "Evento");
      var prefix = isReminder ? "Recordatorio de Confirmación — " : "Confirmación de Asistencia y Pase VIP — ";
      var subject = prefix + safeTitleHdr;
      var htmlBody = buildRsvpEmailHtml_(g, eventMeta, isReminder);
      var plainBody =
        "Hola " + (g.name || "Invitado") + ",\n\n" +
        "Confirma tu asistencia, cantidad de pases y restricciones alimenticias para " + safeTitleHdr + " aquí:\n" +
        rsvpUrlCandidate + "\n\nAl confirmar recibirás tu Pase VIP con código QR de inmediato.";

      MailApp.sendEmail({
        to: email,
        subject: subject,
        body: plainBody,
        htmlBody: htmlBody,
        name: safeTitleHdr || "AccesoQR PRO"
      });
      sentIds.push(String(g.id));
    } catch (mailErr) {
      failed.push({ id: g.id, reason: String(mailErr) });
    }
  }

  return {
    success: true,
    sentIds: sentIds,
    sentCount: sentIds.length,
    failed: failed,
    remainingQuota: MailApp.getRemainingDailyQuota(),
    message: "Se enviaron " + sentIds.length + " correos."
  };
}

function handleSendGuestVipConfirmation_(params) {
  var email = String(params.email || "").trim();
  var eventToken = String(params.eventToken || "").trim();
  var guestToken = String(params.guestToken || "").trim();

  if (!isValidEmailAddress_(email)) {
    return { success: false, message: "Correo no válido." };
  }
  if (!/^evt_[A-Za-z0-9_-]{8,32}$/.test(eventToken) || !/^[A-Za-z0-9_-]{8,32}$/.test(guestToken)) {
    return { success: false, message: "Tokens de invitación inválidos." };
  }
  if (MailApp.getRemainingDailyQuota() <= 0) {
    return { success: false, message: "Cuota diaria agotada." };
  }

  // Protección anti-abuso / anti-spam por invitado y global por hora
  var cache = CacheService.getScriptCache();
  var guestMailKey = "vip_mail_" + eventToken + "_" + guestToken;
  var guestSentCount = parseInt(cache.get(guestMailKey) || "0", 10);
  if (guestSentCount >= 2) {
    return { success: false, message: "Ya se enviaron las copias de respaldo permitidas para esta invitación." };
  }
  var globalMailKey = "vip_mail_global_hr";
  var globalSentCount = parseInt(cache.get(globalMailKey) || "0", 10);
  if (globalSentCount >= 40) {
    return { success: false, message: "Límite horario preventivo alcanzado. Descarga tu pase directo en pantalla." };
  }

  // Verificar contra Firebase Realtime Database que la invitación existe y está Confirmada
  var metaResp = UrlFetchApp.fetch(FIREBASE_RTDB_BASE_URL + "/rsvp_publico/" + encodeURIComponent(eventToken) + "/meta.json", { muteHttpExceptions: true });
  var guestResp = UrlFetchApp.fetch(FIREBASE_RTDB_BASE_URL + "/rsvp_publico/" + encodeURIComponent(eventToken) + "/invitados/" + encodeURIComponent(guestToken) + ".json", { muteHttpExceptions: true });
  if (metaResp.getResponseCode() !== 200 || guestResp.getResponseCode() !== 200) {
    return { success: false, message: "No se pudo verificar la invitación." };
  }
  var fbMeta = JSON.parse(metaResp.getContentText() || "null");
  var fbGuest = JSON.parse(guestResp.getContentText() || "null");
  if (!fbMeta || !fbGuest || fbGuest.rsvpStatus !== "Confirmado") {
    return { success: false, message: "La invitación no figura como confirmada." };
  }

  // El correo debe coincidir con el registrado en el nodo del invitado en Firebase
  var fbEmail = String(fbGuest.email || "").trim().toLowerCase();
  if (!fbEmail || fbEmail !== email.toLowerCase()) {
    return { success: false, message: "El destinatario no coincide con el correo confirmado en la invitación." };
  }

  var accent = /^#[0-9A-Fa-f]{6}$/.test(String(fbMeta.accentColor || "")) ? fbMeta.accentColor : "#DE6443";
  var rawTitle = sanitizeEmailHeader_(fbMeta.title || "Evento Especial");
  var title = escapeHtml_(rawTitle);
  var guestName = escapeHtml_(fbGuest.name || "Invitado");
  var qty = parseInt(fbGuest.pasesConfirmados, 10) || 1;
  var table = escapeHtml_(fbGuest.table || "General");
  var qrCode = escapeHtml_(fbGuest.qrValue || fbGuest.id || "");
  var diet = escapeHtml_(fbGuest.restriccionResumen || "Sin restricciones");
  // Enlace construido estrictamente en el servidor (imposible inyectar dominios de phishing)
  var canonicalPassUrl = ALLOWED_RSVP_URL_PREFIX + "e=" + encodeURIComponent(eventToken) + "&g=" + encodeURIComponent(guestToken);
  var passUrl = escapeHtml_(canonicalPassUrl);

  var html =
    '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#1A1412;font-family:Arial,sans-serif;color:#F5EDE6;">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#1A1412;padding:28px 14px;"><tr><td align="center">' +
    '<table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;width:100%;background:#271E1C;border-radius:16px;overflow:hidden;border:1px solid rgba(255,255,255,0.12);">' +
    '<tr><td style="height:6px;background:' + accent + ';"></td></tr>' +
    '<tr><td style="padding:28px 24px;text-align:center;">' +
    '<p style="margin:0 0 6px;font-size:12px;letter-spacing:2px;color:#34D399;font-weight:700;">¡ASISTENCIA CONFIRMADA!</p>' +
    '<h1 style="margin:0 0 14px;font-size:24px;color:#F5EDE6;font-family:Georgia,serif;">' + title + '</h1>' +
    '<div style="background:#1A1412;border-radius:12px;padding:16px 18px;text-align:left;font-size:14px;color:#D4C5BC;line-height:1.7;margin-bottom:22px;">' +
    '• <strong>Invitado:</strong> ' + guestName + '<br>' +
    '• <strong>Lugares confirmados:</strong> ' + qty + '<br>' +
    '• <strong>Mesa / Zona:</strong> ' + table + '<br>' +
    '• <strong>Código ID:</strong> ' + qrCode + '<br>' +
    '• <strong>Dieta / Alergias:</strong> ' + diet +
    '</div>' +
    '<a href="' + passUrl + '" style="display:inline-block;background:' + accent + ';color:#FFFFFF;text-decoration:none;font-weight:700;font-size:14px;padding:13px 24px;border-radius:999px;">Ver y Descargar mi Pase VIP QR</a>' +
    '</td></tr></table></td></tr></table></body></html>';

  MailApp.sendEmail({
    to: email,
    subject: "Tu Pase VIP Confirmado — " + rawTitle,
    body: "Hola " + (fbGuest.name || "") + ", tu asistencia (" + qty + " lugares, Mesa " + (fbGuest.table || "General") + ") quedó confirmada. Abre tu Pase VIP QR en cualquier momento aquí: " + canonicalPassUrl,
    htmlBody: html,
    name: rawTitle || "AccesoQR PRO"
  });

  cache.put(guestMailKey, String(guestSentCount + 1), 21600);
  cache.put(globalMailKey, String(globalSentCount + 1), 3600);

  return { success: true };
}

function handleLicenseRequest(e) {
  var output = ContentService.createTextOutput();
  output.setMimeType(ContentService.MimeType.JSON);

  try {
    var params = (e && e.parameter) ? e.parameter : {};

    if (e && e.postData && e.postData.contents) {
      try {
        var postParams = JSON.parse(e.postData.contents);
        params = Object.assign({}, params, postParams);
      } catch (err) {}
    }

    if (params.payload) {
      try {
        var decodedPayloadStr = Utilities.newBlob(Utilities.base64Decode(params.payload)).getDataAsString("UTF-8");
        if (decodedPayloadStr.indexOf("%7B") === 0 || decodedPayloadStr.indexOf("%") !== -1) {
          try {
            decodedPayloadStr = decodeURIComponent(decodedPayloadStr);
          } catch (uriErr) {}
        }
        var decodedObj = JSON.parse(decodedPayloadStr);
        params = Object.assign({}, params, decodedObj);
      } catch (decErr) {}
    }

    var action = String(params.action || "validate").trim();

    // Acciones públicas controladas (no requieren clave previa del organizador):
    if (action === "claim_stripe_license") {
      return output.setContent(JSON.stringify(handleClaimStripeLicense_(String(params.session_id || "").trim())));
    }
    if (action === "send_guest_vip_confirmation") {
      return output.setContent(JSON.stringify(handleSendGuestVipConfirmation_(params)));
    }

    var licenseKey = String(params.key || "").trim();
    var deviceId = String(params.device || "").trim();

    if (!licenseKey || !deviceId) {
      return output.setContent(JSON.stringify({
        success: false,
        message: "Solicitud rechazada: Parámetros de seguridad insuficientes."
      }));
    }

    if (params.ts) {
      var reqTs = parseInt(params.ts, 10);
      if (!isNaN(reqTs) && Math.abs(Date.now() - reqTs) > 15 * 60 * 1000) {
        return output.setContent(JSON.stringify({
          success: false,
          message: "La solicitud de activación expiró. Verifica la hora de tu dispositivo e intenta nuevamente."
        }));
      }
    }

    var lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      var cache = CacheService.getScriptCache();
      var attemptsKey = "sec_att_" + deviceId.replace(/[^a-zA-Z0-9_-]/g, "").substring(0, 64);
      var globalFailKey = "sec_global_fail_10m";
      var failedAttempts = parseInt(cache.get(attemptsKey) || "0", 10);
      var globalFailed = parseInt(cache.get(globalFailKey) || "0", 10);

      if (failedAttempts >= 5 || globalFailed >= 25) {
        return output.setContent(JSON.stringify({
          success: false,
          message: "Protección Anti-Fuerza Bruta Activa: Demasiados intentos fallidos. Espera 10 minutos."
        }));
      }

      var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
      var data = sheet.getDataRange().getValues();
      var licenseRowIndex = -1;

      for (var i = 1; i < data.length; i++) {
        if (String(data[i][0]).trim() === licenseKey) {
          licenseRowIndex = i;
          break;
        }
      }

      if (licenseRowIndex === -1) {
        failedAttempts++;
        globalFailed++;
        cache.put(attemptsKey, String(failedAttempts), 600);
        cache.put(globalFailKey, String(globalFailed), 600);
        return output.setContent(JSON.stringify({
          success: false,
          message: "La clave de licencia ingresada no es válida. Intentos restantes: " + Math.max(0, 5 - failedAttempts) + "."
        }));
      }

      cache.remove(attemptsKey);

      var row = data[licenseRowIndex];
      var clientName = String(row[1] || "").trim();
      var currentStatus = String(row[2] || "").trim().toLowerCase();
      var devicesString = String(row[3] || "").trim();
      var deviceLimit = parseInt(row[4], 10);
      if (isNaN(deviceLimit) || deviceLimit <= 0) deviceLimit = 1;

      var guestLimit = parseInt(row[5], 10);
      if (isNaN(guestLimit) || guestLimit <= 0) guestLimit = 9999;

      var allowQrGenRaw = String(row[6] !== undefined && row[6] !== "" ? row[6] : "SI").trim().toUpperCase();
      var allowQrGen = (allowQrGenRaw !== "NO" && allowQrGenRaw !== "FALSE");

      var planType = String(row[7] || "Licencia PRO").trim();
      var expDate = parseExpirationDate_(row[8]);
      var expiresAtIso = formatIsoDate_(expDate);
      var daysRemaining = null;
      var isExpired = false;

      if (expDate) {
        var nowMs = Date.now();
        var graceMs = 24 * 60 * 60 * 1000;
        var diffDays = Math.ceil((expDate.getTime() - nowMs) / (24 * 60 * 60 * 1000));
        daysRemaining = diffDays;
        if (nowMs > expDate.getTime() + graceMs) {
          isExpired = true;
        }
      }

      if (currentStatus !== "activa") {
        return output.setContent(JSON.stringify({
          success: false,
          expired: currentStatus === "vencida",
          message: "Esta licencia se encuentra " + (currentStatus || "inactiva") + ". Renuévala para continuar."
        }));
      }

      if (isExpired) {
        return output.setContent(JSON.stringify({
          success: false,
          expired: true,
          planType: planType,
          expiresAt: expiresAtIso,
          daysRemaining: 0,
          message: "Tu licencia (" + planType + ") venció el " + expiresAtIso + ". Renuévala para continuar creando y gestionando eventos."
        }));
      }

      var activeDevices = [];
      if (devicesString !== "") {
        activeDevices = devicesString.split(",").map(function(item) {
          return item.trim();
        }).filter(function(item) {
          return item !== "";
        });
      }

      var isRegisteredDevice = activeDevices.indexOf(deviceId) !== -1;

      if (!isRegisteredDevice) {
        if (activeDevices.length >= deviceLimit) {
          return output.setContent(JSON.stringify({
            success: false,
            message: "Límite de dispositivos alcanzado (" + activeDevices.length + "/" + deviceLimit + "). Contacta a soporte para ampliar tu plan."
          }));
        }
        activeDevices.push(deviceId.substring(0, 64));
        sheet.getRange(licenseRowIndex + 1, 4).setValue(activeDevices.join(","));
      }

      if (action === "send_rsvp_emails") {
        return output.setContent(JSON.stringify(handleSendRsvpEmails_(params, false)));
      }
      if (action === "send_rsvp_reminders") {
        return output.setContent(JSON.stringify(handleSendRsvpEmails_(params, true)));
      }

      return output.setContent(JSON.stringify({
        success: true,
        expired: false,
        message: isRegisteredDevice
          ? "Conexión Cifrada Exitosa (Dispositivo autenticado)."
          : "Licencia activada con éxito (" + activeDevices.length + "/" + deviceLimit + " dispositivos registrados).",
        client: clientName,
        guestLimit: guestLimit,
        allowQrGen: allowQrGen,
        planType: planType,
        expiresAt: expiresAtIso,
        daysRemaining: daysRemaining,
        secured: true
      }));
    } finally {
      lock.releaseLock();
    }

  } catch (error) {
    return output.setContent(JSON.stringify({
      success: false,
      message: "Error de conexión segura: " + error.toString()
    }));
  }
}
