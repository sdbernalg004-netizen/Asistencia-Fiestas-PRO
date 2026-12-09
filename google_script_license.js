/**
 * ============================================================================
 * SERVIDOR DE LICENCIAS POR PERIODOS Y ENVÍO RSVP - ACCESOQR PRO (v9.0)
 * ============================================================================
 * Desplegar en Google Apps Script vinculado a tu Hoja de Cálculo de Licencias.
 *
 * COLUMNAS DE GOOGLE SHEETS:
 *   Col A (0): Clave Licencia       (Ej. AQR-2026-XXXX)
 *   Col B (1): Cliente              (Nombre del comprador o agencia)
 *   Col C (2): Estado               ("activa" para habilitar; cualquier otro valor suspende)
 *   Col D (3): Dispositivos         (Auto-completado con IDs separados por coma)
 *   Col E (4): Límite Dispositivos  (Ej. 1, 2, 4)
 *   Col F (5): Límite Invitados     (Ej. 300, 600, 9999)
 *   Col G (6): Generar QR           ("SI" o "NO")
 *   Col H (7): TipoPlan             ("Mensual", "Trimestral", "Anual", "Evento Unico", "Vitalicia")
 *   Col I (8): FechaExpiracion      (YYYY-MM-DD o fecha de Sheets; vacío si es vitalicia)
 *   Col J (9): ReferenciaPago       (Opcional: ID de suscripción o nota de Stripe)
 *
 * MEDIDAS DE SEGURIDAD:
 *   1. Rate Limiting anti-fuerza bruta (máx. 5 intentos por 10 minutos).
 *   2. Payload Base64 UTF-8 + verificación de Timestamp (anti-replay 15 min).
 *   3. Control de concurrencia con LockService.
 *   4. Periodo de gracia automático de 24 horas tras FechaExpiracion para no
 *      interrumpir eventos nocturnos.
 *   5. Acción autenticada `send_rsvp_emails` para envío masivo de invitaciones RSVP.
 */

function doGet(e) {
  return handleLicenseRequest(e);
}

function doPost(e) {
  return handleLicenseRequest(e);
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
    .replace(/"/g, "&quot;");
}

function buildRsvpEmailHtml_(guest, eventMeta) {
  var eventTitle = escapeHtml_(eventMeta.title || "Nuestro Evento");
  var eventDate = escapeHtml_(eventMeta.date || "");
  var accent = /^#[0-9A-Fa-f]{6}$/.test(String(eventMeta.accent || "")) ? eventMeta.accent : "#DE6443";
  var guestName = escapeHtml_(guest.name || "Invitado Especial");
  var passes = parseInt(guest.quantity, 10) || 1;
  var passesLabel = passes === 1 ? "1 pase asignado" : passes + " pases asignados";
  var rsvpUrl = String(guest.rsvpUrl || "").trim();

  return (
    '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#1A1412;font-family:Arial,Helvetica,sans-serif;color:#F5EDE6;">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#1A1412;padding:32px 16px;">' +
    '<tr><td align="center">' +
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#271E1C;border-radius:16px;overflow:hidden;border:1px solid rgba(255,255,255,0.12);">' +
    '<tr><td style="height:6px;background:' + accent + ';"></td></tr>' +
    '<tr><td style="padding:32px 28px;text-align:center;">' +
    '<p style="margin:0 0 8px;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:' + accent + ';font-weight:700;">INVITACIÓN &amp; CONFIRMACIÓN DE ASISTENCIA</p>' +
    '<h1 style="margin:0 0 8px;font-size:26px;color:#F5EDE6;font-family:Georgia,serif;">' + eventTitle + '</h1>' +
    (eventDate ? '<p style="margin:0 0 22px;font-size:14px;color:#D4C5BC;">' + eventDate + '</p>' : '<div style="height:14px;"></div>') +
    '<div style="background:#1A1412;border:1px solid rgba(255,255,255,0.08);border-radius:12px;padding:20px;margin:0 0 24px;text-align:left;">' +
    '<p style="margin:0 0 8px;font-size:16px;color:#F5EDE6;">Hola <strong>' + guestName + '</strong>,</p>' +
    '<p style="margin:0 0 10px;font-size:14px;line-height:1.6;color:#D4C5BC;">Nos encantará contar con tu presencia. Hemos reservado <strong style="color:#F5EDE6;">' + passesLabel + '</strong> para ti.</p>' +
    '<p style="margin:0;font-size:14px;line-height:1.6;color:#D4C5BC;">Confirma cuántos lugares utilizarás e indícanos si tienes alguna <strong style="color:#F5EDE6;">restricción alimenticia o alergia</strong>. Al confirmar recibirás tu <strong style="color:#F5EDE6;">Pase VIP con código QR</strong> al instante.</p>' +
    '</div>' +
    '<a href="' + escapeHtml_(rsvpUrl) + '" style="display:inline-block;background:' + accent + ';color:#FFFFFF;text-decoration:none;font-weight:700;font-size:15px;padding:14px 28px;border-radius:999px;">Confirmar Asistencia y Obtener Pase VIP</a>' +
    '<p style="margin:22px 0 0;font-size:12px;color:#A89890;">Si el botón no abre, copia este enlace en tu navegador:<br><span style="color:#D4C5BC;word-break:break-all;">' + escapeHtml_(rsvpUrl) + '</span></p>' +
    '</td></tr></table></td></tr></table></body></html>'
  );
}

function handleSendRsvpEmails_(params) {
  var recipients = params.recipients || [];
  var eventMeta = params.eventMeta || {};
  if (!Array.isArray(recipients) || recipients.length === 0) {
    return { success: false, message: "No se recibieron destinatarios para enviar." };
  }

  var remaining = MailApp.getRemainingDailyQuota();
  if (remaining <= 0) {
    return {
      success: false,
      message: "Se alcanzó el límite diario de correos de tu cuenta de Google (" + remaining + " restantes). Intenta mañana o usa la cola rápida de WhatsApp."
    };
  }

  var sentIds = [];
  var failed = [];
  var maxBatch = Math.min(recipients.length, 25, remaining);

  for (var i = 0; i < maxBatch; i++) {
    var g = recipients[i];
    var email = String(g.email || "").trim();
    if (!email || email.indexOf("@") === -1) {
      failed.push({ id: g.id, reason: "Correo inválido" });
      continue;
    }
    try {
      var subject = "Confirmación de Asistencia y Pase VIP — " + (eventMeta.title || "Evento");
      var htmlBody = buildRsvpEmailHtml_(g, eventMeta);
      var plainBody =
        "Hola " + (g.name || "Invitado") + ",\n\n" +
        "Confirma tu asistencia, cantidad de pases y restricciones alimenticias para " + (eventMeta.title || "el evento") + " en el siguiente enlace:\n" +
        (g.rsvpUrl || "") + "\n\nAl confirmar recibirás tu Pase VIP con código QR de inmediato.";

      MailApp.sendEmail({
        to: email,
        subject: subject,
        body: plainBody,
        htmlBody: htmlBody,
        name: eventMeta.title || "AccesoQR PRO"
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
    message: "Se enviaron " + sentIds.length + " invitaciones por correo."
  };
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

    var licenseKey = String(params.key || "").trim();
    var deviceId = String(params.device || "").trim();
    var action = String(params.action || "validate").trim();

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
    var cache = CacheService.getScriptCache();
    var attemptsKey = "sec_att_" + deviceId.replace(/[^a-zA-Z0-9_-]/g, "");
    var failedAttempts = parseInt(cache.get(attemptsKey) || "0", 10);

    if (failedAttempts >= 5) {
      return output.setContent(JSON.stringify({
        success: false,
        message: "Protección Anti-Fuerza Bruta Activa: Demasiados intentos fallidos desde este dispositivo. Espera 10 minutos."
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
      cache.put(attemptsKey, String(failedAttempts), 600);
      return output.setContent(JSON.stringify({
        success: false,
        message: "La clave de licencia ingresada no es válida. Intentos restantes: " + (5 - failedAttempts) + "."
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
      var graceMs = 24 * 60 * 60 * 1000; // 24 horas de cortesía para no cortar eventos de madrugada
      var diffDays = Math.ceil((expDate.getTime() - nowMs) / (24 * 60 * 60 * 1000));
      daysRemaining = diffDays;
      if (nowMs > expDate.getTime() + graceMs) {
        isExpired = true;
      }
    }

    if (currentStatus !== "activa") {
      return output.setContent(JSON.stringify({
        success: false,
        expired: false,
        message: "Esta licencia se encuentra suspendida o inactiva por administración."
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
      activeDevices.push(deviceId);
      sheet.getRange(licenseRowIndex + 1, 4).setValue(activeDevices.join(","));
    }

    // Acción autenticada: Envío masivo de invitaciones RSVP por correo
    if (action === "send_rsvp_emails") {
      var emailResult = handleSendRsvpEmails_(params);
      return output.setContent(JSON.stringify(emailResult));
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

  } catch (error) {
    return output.setContent(JSON.stringify({
      success: false,
      message: "Error de conexión segura: " + error.toString()
    }));
  }
}
