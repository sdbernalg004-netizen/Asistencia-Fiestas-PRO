/**
 * ============================================================================
 * PORTAL PÚBLICO RSVP v10.0: DIETAS + PASE VIP + CALENDARIO + MAPA + AUTO-EMAIL
 * ============================================================================
 */

const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbw7LhIVbvb1H9fc0YgeuWjZWGzb3rBikUa52pE8zu7K8JKA1BQgDSFj9c5kZ3XBiijFog/exec";

const firebaseConfig = {
    apiKey: "AIzaSyBgUmpivXlg8-6-pYaJOfReTLmWYeZ8GQ8",
    authDomain: "acceso-qr-pro.firebaseapp.com",
    databaseURL: "https://acceso-qr-pro-default-rtdb.firebaseio.com",
    projectId: "acceso-qr-pro",
    storageBucket: "acceso-qr-pro.firebasestorage.app",
    messagingSenderId: "912113755513",
    appId: "1:912113755513:web:8dcf14636a5438bf28fba8",
    measurementId: "G-WQXM1XX8NW"
};

const EVENT_PALETTES = {
    terracotta: { accent: "#DE6443", secondary: "#BA6E5B", bgMain: "#1A1412", bgCard: "#271E1C" },
    gold:       { accent: "#C5A059", secondary: "#A47B2C", bgMain: "#141311", bgCard: "#201E1A" },
    emerald:    { accent: "#2E9E6B", secondary: "#52B788", bgMain: "#0E1A15", bgCard: "#162821" },
    rose:       { accent: "#D96B82", secondary: "#B3546A", bgMain: "#1B1316", bgCard: "#291D22" },
    royal:      { accent: "#4A80E8", secondary: "#60A5FA", bgMain: "#0F1624", bgCard: "#182338" },
    lavender:   { accent: "#9B6B9E", secondary: "#B88BB8", bgMain: "#17131A", bgCard: "#241E29" }
};

if (typeof firebase !== "undefined" && !firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}

let eventToken = "";
let guestToken = "";
let eventMeta = {};
let guestRecord = null;
let willAttend = true;
let confirmedQty = 1;
let maxQty = 1;
let selectedDiets = new Set(["Sin restricciones"]);
let rsvpClosed = false;

function normalizeHex(hex) {
    if (!hex || typeof hex !== "string") return "#DE6443";
    let clean = hex.trim().replace(/^#/, "");
    if (clean.length === 3) clean = clean.split("").map(c => c + c).join("");
    return /^[0-9a-fA-F]{6}$/.test(clean) ? "#" + clean.toUpperCase() : "#DE6443";
}

function escapeHtml(str) {
    return String(str === null || str === undefined ? "" : str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function isSafeImageLogoUrl(url) {
    if (!url || typeof url !== "string") return false;
    const trimmed = url.trim();
    if (/^https:\/\/[^\s"'<>]+$/i.test(trimmed)) return true;
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(trimmed)) return true;
    return false;
}

function hexToRgb(hex) {
    const n = normalizeHex(hex).slice(1);
    return {
        r: parseInt(n.slice(0, 2), 16),
        g: parseInt(n.slice(2, 4), 16),
        b: parseInt(n.slice(4, 6), 16)
    };
}

function adjustHexBrightness(hex, percent) {
    const { r, g, b } = hexToRgb(hex);
    const f = percent / 100;
    const adj = (ch) => Math.max(0, Math.min(255, Math.round(f >= 0 ? ch + (255 - ch) * f : ch * (1 + f))));
    const h = (n) => n.toString(16).padStart(2, "0").toUpperCase();
    return `#${h(adj(r))}${h(adj(g))}${h(adj(b))}`;
}

function hexToRgba(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getContrastFg(hex) {
    const { r, g, b } = hexToRgb(hex);
    return ((0.299 * r + 0.587 * g + 0.114 * b) / 255) > 0.62 ? "#1A1412" : "#FFFFFF";
}

function resolveMapsUrl(locationStr) {
    if (!locationStr) return "";
    const trimmed = locationStr.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`;
}

function isDeadlinePassed(deadlineIso) {
    if (!deadlineIso) return false;
    const m = String(deadlineIso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    const end = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10), 23, 59, 59, 999);
    return Date.now() > end.getTime();
}

function buildCalendarDates() {
    const now = new Date();
    let target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14, 18, 0, 0);
    const isoInDate = String(eventMeta.date || "").match(/(\d{4})-(\d{2})-(\d{2})/);
    const hourInDate = String(eventMeta.date || "").match(/(\d{1,2}):(\d{2})/);
    const startHour = hourInDate ? Math.min(23, parseInt(hourInDate[1], 10)) : 18;
    const startMin = hourInDate ? Math.min(59, parseInt(hourInDate[2], 10)) : 0;
    if (isoInDate) {
        target = new Date(parseInt(isoInDate[1], 10), parseInt(isoInDate[2], 10) - 1, parseInt(isoInDate[3], 10), startHour, startMin, 0);
    }
    const end = new Date(target.getTime() + 5 * 60 * 60 * 1000);
    const pad2 = (n) => String(n).padStart(2, "0");
    const fmtLocal = (d) => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(d.getHours())}${pad2(d.getMinutes())}00`;
    return { startLocal: fmtLocal(target), endLocal: fmtLocal(end) };
}

function buildGoogleCalendarUrl() {
    const { startLocal, endLocal } = buildCalendarDates();
    const title = eventMeta.title || "Evento Especial";
    const details = `Pase VIP confirmado (${confirmedQty} ${confirmedQty > 1 ? "personas" : "persona"}) — Mesa: ${guestRecord.table || "General"}. Enlace a tu Pase QR: ${window.location.href}`;
    const loc = eventMeta.location || "";
    return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${startLocal}/${endLocal}&ctz=America/Mexico_City&details=${encodeURIComponent(details)}&location=${encodeURIComponent(loc)}`;
}

function downloadIcsFile() {
    const { startLocal, endLocal } = buildCalendarDates();
    const title = (eventMeta.title || "Evento Especial").replace(/[\r\n]/g, " ");
    const loc = (eventMeta.location || "").replace(/[\r\n]/g, " ");
    const desc = `Pase VIP confirmado (${confirmedQty} lugares) - Mesa: ${guestRecord.table || "General"}. Pase QR: ${window.location.href}`;
    const ics = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//AccesoQR PRO//RSVP v10//ES",
        "BEGIN:VEVENT",
        `UID:${eventToken}-${guestToken}@accesoqr.pro`,
        `DTSTAMP:${startLocal}Z`,
        `DTSTART:${startLocal}`,
        `DTEND:${endLocal}`,
        `SUMMARY:${title}`,
        `LOCATION:${loc}`,
        `DESCRIPTION:${desc}`,
        "END:VEVENT",
        "END:VCALENDAR"
    ].join("\r\n");

    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `Evento_${title.replace(/[^a-zA-Z0-9]/g, "_")}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

function applyEventBranding(meta) {
    const pal = (meta.palette && EVENT_PALETTES[meta.palette]) ? EVENT_PALETTES[meta.palette] : null;
    const accent = normalizeHex(meta.accentColor || (pal ? pal.accent : "#DE6443"));
    const secondary = pal ? pal.secondary : adjustHexBrightness(accent, 18);
    const bgMain = pal ? pal.bgMain : "#1A1412";
    const bgCard = pal ? pal.bgCard : "#271E1C";

    const root = document.documentElement.style;
    root.setProperty("--accent", accent);
    root.setProperty("--accent-secondary", secondary);
    root.setProperty("--accent-fg", getContrastFg(accent));
    root.setProperty("--accent-glow", hexToRgba(accent, 0.22));
    root.setProperty("--border", hexToRgba(accent, 0.28));
    root.setProperty("--bg-main", bgMain);
    root.setProperty("--bg-card", bgCard);

    const metaTheme = document.getElementById("rsvp-theme-color");
    if (metaTheme) metaTheme.setAttribute("content", bgMain);

    document.getElementById("rsvp-event-title").textContent = meta.title || "Evento Especial";
    document.title = `RSVP — ${meta.title || "AccesoQR PRO"}`;

    if (meta.date) {
        const dateEl = document.getElementById("rsvp-event-date");
        dateEl.textContent = meta.date;
        dateEl.classList.remove("hidden");
    }

    if (meta.location) {
        const mapsUrl = resolveMapsUrl(meta.location);
        const locLink = document.getElementById("rsvp-event-location-link");
        const locText = document.getElementById("rsvp-event-location-text");
        const mapsBtn = document.getElementById("btn-maps-open");
        if (locLink && locText) {
            locLink.href = mapsUrl;
            locText.textContent = /^https?:\/\//i.test(meta.location) ? "Ver ubicación en Google Maps" : meta.location;
            locLink.classList.remove("hidden");
        }
        if (mapsBtn) {
            mapsBtn.href = mapsUrl;
            mapsBtn.classList.remove("hidden");
        }
    }

    if (meta.deadline) {
        rsvpClosed = isDeadlinePassed(meta.deadline);
        const banner = document.getElementById("rsvp-deadline-banner");
        const safeDeadline = escapeHtml(meta.deadline);
        if (banner) {
            banner.innerHTML = rsvpClosed
                ? `<i class="ti ti-lock"></i> El periodo de confirmación cerró el <strong>${safeDeadline}</strong>.`
                : `<i class="ti ti-calendar-time"></i> Fecha límite para confirmar asistencia: <strong>${safeDeadline}</strong>`;
            banner.classList.remove("hidden");
        }
    }

    if (meta.logo && isSafeImageLogoUrl(meta.logo)) {
        const logoEl = document.getElementById("rsvp-event-logo");
        logoEl.src = meta.logo;
        logoEl.classList.remove("hidden");
    }
}

async function ensureFonts() {
    if (document.fonts && document.fonts.load) {
        try {
            await Promise.all([
                document.fonts.load("bold 18px Urbanist"),
                document.fonts.load("700 28px Lora"),
                document.fonts.load("800 20px Urbanist")
            ]);
        } catch (e) {}
    }
}

function renderPassCanvas(canvas, guest, meta) {
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    const pal = (meta.palette && EVENT_PALETTES[meta.palette]) ? EVENT_PALETTES[meta.palette] : null;
    const accent = normalizeHex(meta.accentColor || (pal ? pal.accent : "#DE6443"));
    const secondary = pal ? pal.secondary : adjustHexBrightness(accent, 20);
    const deep = adjustHexBrightness(accent, -25);
    const bgStart = pal ? pal.bgMain : "#1A1412";
    const bgEnd = pal ? pal.bgCard : "#271E1C";

    ctx.clearRect(0, 0, w, h);

    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, bgStart);
    bgGrad.addColorStop(1, bgEnd);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    const topGrad = ctx.createLinearGradient(0, 0, w, 0);
    topGrad.addColorStop(0, deep);
    topGrad.addColorStop(0.5, accent);
    topGrad.addColorStop(1, secondary);
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, w, 16);

    ctx.strokeStyle = guest.isVip ? accent : "rgba(212, 197, 188, 0.24)";
    ctx.lineWidth = 2;
    ctx.strokeRect(22, 32, w - 44, h - 54);

    ctx.fillStyle = guest.isVip ? accent : "#D4C5BC";
    ctx.font = "bold 18px 'Urbanist', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(guest.isVip ? "★ PASE DE ACCESO VIP ★" : "PASE DE ACCESO CONFIRMADO", w / 2, 76);

    const title = meta.title || "Evento Especial";
    ctx.fillStyle = "#F5EDE6";
    ctx.font = "700 28px 'Lora', serif";
    ctx.fillText(title.length > 32 ? title.substring(0, 32) + "..." : title, w / 2, 118);

    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.16)";
    ctx.beginPath();
    ctx.moveTo(45, 145);
    ctx.lineTo(w - 45, 145);
    ctx.stroke();
    ctx.restore();

    const qrBoxSize = 310;
    const qrBoxX = (w - qrBoxSize) / 2;
    const qrBoxY = 175;
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 18);
    else ctx.rect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);
    ctx.fill();

    try {
        const qr = qrcode(0, "H");
        qr.addData(guest.qrValue || guest.id);
        qr.make();
        const count = qr.getModuleCount();
        const pad = 24;
        const tile = (qrBoxSize - pad * 2) / count;
        ctx.fillStyle = "#0F172A";
        for (let r = 0; r < count; r++) {
            for (let c = 0; c < count; c++) {
                if (qr.isDark(r, c)) {
                    ctx.fillRect(Math.floor(qrBoxX + pad + c * tile), Math.floor(qrBoxY + pad + r * tile), Math.ceil(tile), Math.ceil(tile));
                }
            }
        }
    } catch (err) {
        console.error("QR Canvas Error:", err);
    }

    ctx.fillStyle = "#A89890";
    ctx.font = "600 15px 'Urbanist', sans-serif";
    ctx.fillText("INVITADO / FAMILIA", w / 2, 530);

    ctx.fillStyle = "#F5EDE6";
    ctx.font = "700 30px 'Lora', serif";
    const gName = guest.name || "Invitado";
    ctx.fillText(gName.length > 28 ? gName.substring(0, 28) + "..." : gName, w / 2, 568);

    const qty = guest.pasesConfirmados || guest.quantity || 1;
    const metaItems = [
        { label: "PASES VÁLIDOS", val: `${qty} ${qty > 1 ? "Personas" : "Persona"}` },
        { label: "MESA / ZONA", val: (guest.table && guest.table !== "-") ? guest.table : "General" },
        { label: "CÓDIGO ID", val: guest.qrValue || guest.id }
    ];

    const boxY = 605, boxH = 95, boxW = 155, gap = 16;
    const startX = (w - (boxW * 3 + gap * 2)) / 2;

    metaItems.forEach((item, idx) => {
        const bx = startX + idx * (boxW + gap);
        ctx.fillStyle = "rgba(255, 255, 255, 0.06)";
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, boxY, boxW, boxH, 12);
        else ctx.rect(bx, boxY, boxW, boxH);
        ctx.fill();

        ctx.fillStyle = "#D4C5BC";
        ctx.font = "bold 12px 'Urbanist', sans-serif";
        ctx.fillText(item.label, bx + boxW / 2, boxY + 32);

        ctx.fillStyle = idx === 1 ? accent : "#F5EDE6";
        ctx.font = "800 20px 'Urbanist', sans-serif";
        const shortVal = String(item.val).length > 13 ? String(item.val).substring(0, 13) : String(item.val);
        ctx.fillText(shortVal, bx + boxW / 2, boxY + 66);
    });

    ctx.fillStyle = "#A89890";
    ctx.font = "500 14px 'Urbanist', sans-serif";
    ctx.fillText("Presenta este pase digital en la entrada con el brillo al máximo.", w / 2, 755);
}

function showError(msg) {
    document.getElementById("rsvp-loading").classList.add("hidden");
    document.getElementById("rsvp-content").classList.add("hidden");
    document.getElementById("rsvp-error-text").textContent = msg;
    document.getElementById("rsvp-error").classList.remove("hidden");
}

function syncFormUI() {
    document.getElementById("btn-attend-yes").classList.toggle("active-yes", willAttend);
    document.getElementById("btn-attend-no").classList.toggle("active-no", !willAttend);
    document.getElementById("rsvp-yes-details").classList.toggle("hidden", !willAttend);
    document.getElementById("rsvp-qty-val").textContent = String(confirmedQty);
    document.getElementById("btn-submit-rsvp").innerHTML = willAttend
        ? '<i class="ti ti-check"></i> Confirmar y Obtener mi Pase VIP'
        : '<i class="ti ti-send"></i> Enviar Respuesta';

    document.querySelectorAll("#rsvp-diet-chips .diet-chip").forEach(chip => {
        chip.classList.toggle("selected", selectedDiets.has(chip.dataset.diet));
    });
}

async function showConfirmedView() {
    document.getElementById("rsvp-form-view").classList.add("hidden");
    document.getElementById("rsvp-declined-view").classList.add("hidden");
    document.getElementById("rsvp-closed-view").classList.add("hidden");
    document.getElementById("rsvp-confirmed-view").classList.remove("hidden");

    const dietsList = Array.from(selectedDiets).filter(d => d !== "Sin restricciones");
    const dietSummary = dietsList.length ? ` • Dieta: ${dietsList.join(", ")}` : "";
    document.getElementById("rsvp-confirmed-summary").textContent =
        `${guestRecord.name} — ${confirmedQty} ${confirmedQty > 1 ? "pases confirmados" : "pase confirmado"}${dietSummary}`;

    const gcalBtn = document.getElementById("btn-gcal-add");
    if (gcalBtn) gcalBtn.href = buildGoogleCalendarUrl();

    const editBtn = document.getElementById("btn-edit-rsvp-yes");
    if (editBtn) editBtn.classList.toggle("hidden", rsvpClosed);

    await ensureFonts();
    const canvas = document.getElementById("rsvp-vip-canvas");
    renderPassCanvas(canvas, { ...guestRecord, pasesConfirmados: confirmedQty }, eventMeta);
}

function showDeclinedView() {
    document.getElementById("rsvp-form-view").classList.add("hidden");
    document.getElementById("rsvp-confirmed-view").classList.add("hidden");
    document.getElementById("rsvp-closed-view").classList.add("hidden");
    document.getElementById("rsvp-declined-view").classList.remove("hidden");
    const editBtn = document.getElementById("btn-edit-rsvp-no");
    if (editBtn) editBtn.classList.toggle("hidden", rsvpClosed);
}

function showFormView() {
    if (rsvpClosed) {
        document.getElementById("rsvp-form-view").classList.add("hidden");
        document.getElementById("rsvp-confirmed-view").classList.add("hidden");
        document.getElementById("rsvp-declined-view").classList.add("hidden");
        document.getElementById("rsvp-closed-view").classList.remove("hidden");
        return;
    }
    document.getElementById("rsvp-confirmed-view").classList.add("hidden");
    document.getElementById("rsvp-declined-view").classList.add("hidden");
    document.getElementById("rsvp-closed-view").classList.add("hidden");
    document.getElementById("rsvp-form-view").classList.remove("hidden");
    syncFormUI();
}

async function sendGuestEmailBackup(emailAddr, restriccionStr) {
    if (!emailAddr || !emailAddr.includes("@") || !GOOGLE_SCRIPT_URL.startsWith("http")) return;
    try {
        const resp = await fetch(GOOGLE_SCRIPT_URL, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({
                action: "send_guest_vip_confirmation",
                eventToken: eventToken,
                guestToken: guestToken,
                email: emailAddr,
                guestName: guestRecord.name || "Invitado",
                pasesConfirmados: confirmedQty,
                table: guestRecord.table || "General",
                qrCode: guestRecord.qrValue || guestRecord.id,
                restricciones: restriccionStr,
                passUrl: window.location.href,
                eventMeta: {
                    title: eventMeta.title || "Evento Especial",
                    date: eventMeta.date || "",
                    location: eventMeta.location || "",
                    accent: eventMeta.accentColor || "#DE6443"
                }
            })
        });
        const data = await resp.json();
        if (data && data.success) {
            const noteEl = document.getElementById("rsvp-email-sent-note");
            if (noteEl) {
                noteEl.innerHTML = `<i class="ti ti-mail-check"></i> Enviamos una copia de respaldo de tu confirmación y enlace QR a <strong>${escapeHtml(emailAddr)}</strong>.`;
                noteEl.classList.remove("hidden");
            }
        }
    } catch (e) {
        // Silencioso si el servidor Apps Script aún no tiene desplegada la v10
    }
}

function setupControls() {
    document.getElementById("btn-attend-yes").addEventListener("click", () => {
        willAttend = true;
        syncFormUI();
    });

    document.getElementById("btn-attend-no").addEventListener("click", () => {
        willAttend = false;
        syncFormUI();
    });

    document.getElementById("btn-qty-minus").addEventListener("click", () => {
        if (confirmedQty > 1) {
            confirmedQty--;
            syncFormUI();
        }
    });

    document.getElementById("btn-qty-plus").addEventListener("click", () => {
        if (confirmedQty < maxQty) {
            confirmedQty++;
            syncFormUI();
        }
    });

    document.querySelectorAll("#rsvp-diet-chips .diet-chip").forEach(chip => {
        chip.addEventListener("click", () => {
            const val = chip.dataset.diet;
            if (val === "Sin restricciones") {
                selectedDiets = new Set(["Sin restricciones"]);
            } else {
                selectedDiets.delete("Sin restricciones");
                if (selectedDiets.has(val)) selectedDiets.delete(val);
                else selectedDiets.add(val);
                if (selectedDiets.size === 0) selectedDiets.add("Sin restricciones");
            }
            syncFormUI();
        });
    });

    document.getElementById("btn-edit-rsvp-yes").addEventListener("click", showFormView);
    document.getElementById("btn-edit-rsvp-no").addEventListener("click", showFormView);
    document.getElementById("btn-ics-download").addEventListener("click", downloadIcsFile);

    document.getElementById("btn-download-vip-pass").addEventListener("click", () => {
        const canvas = document.getElementById("rsvp-vip-canvas");
        const a = document.createElement("a");
        a.href = canvas.toDataURL("image/png");
        const safeName = (guestRecord.name || "Invitado").replace(/[^a-zA-Z0-9]/g, "_");
        a.download = `Pase_VIP_${safeName}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    });

    document.getElementById("btn-submit-rsvp").addEventListener("click", async () => {
        if (rsvpClosed) {
            alert("El periodo de confirmaciones para este evento ya cerró.");
            return;
        }
        const btn = document.getElementById("btn-submit-rsvp");
        btn.disabled = true;
        btn.innerHTML = '<i class="ti ti-loader-2"></i> Guardando tu confirmación...';

        const notesText = document.getElementById("rsvp-diet-notes").value.trim();
        const emailInput = document.getElementById("rsvp-guest-email");
        const emailAddr = emailInput ? emailInput.value.trim() : "";
        const dietArr = willAttend ? Array.from(selectedDiets).filter(d => d !== "Sin restricciones") : [];
        const restriccionStr = willAttend
            ? [dietArr.join(", "), notesText].filter(Boolean).join(" — ") || "Sin restricciones"
            : "";

        const safeConfirmed = willAttend ? Math.min(maxQty, Math.max(1, confirmedQty)) : 0;

        const updatePayload = {
            rsvpStatus: willAttend ? "Confirmado" : "Declinado",
            pasesConfirmados: safeConfirmed,
            restricciones: dietArr,
            notasDieta: willAttend ? notesText : "",
            restriccionResumen: restriccionStr,
            updatedAt: Date.now()
        };
        if (emailAddr) updatePayload.email = emailAddr;

        try {
            await firebase.database().ref(`rsvp_publico/${eventToken}/invitados/${guestToken}`).update(updatePayload);
            guestRecord = { ...guestRecord, ...updatePayload };
            if (willAttend) {
                await showConfirmedView();
                sendGuestEmailBackup(emailAddr || guestRecord.email, restriccionStr);
            } else {
                showDeclinedView();
            }
        } catch (err) {
            console.error("Error guardando RSVP:", err);
            alert("No se pudo guardar tu confirmación. Verifica tu conexión a internet e inténtalo nuevamente.");
        } finally {
            btn.disabled = false;
            syncFormUI();
        }
    });
}

document.addEventListener("DOMContentLoaded", async () => {
    const params = new URLSearchParams(window.location.search);
    eventToken = (params.get("e") || "").trim();
    guestToken = (params.get("g") || "").trim();

    if (!eventToken || !guestToken) {
        showError("Este enlace de invitación está incompleto. Solicita al organizador que te lo envíe nuevamente.");
        return;
    }

    setupControls();

    try {
        const db = firebase.database();
        const [metaSnap, guestSnap] = await Promise.all([
            db.ref(`rsvp_publico/${eventToken}/meta`).once("value"),
            db.ref(`rsvp_publico/${eventToken}/invitados/${guestToken}`).once("value")
        ]);

        const meta = metaSnap.val();
        const guest = guestSnap.val();

        if (!meta || !guest) {
            showError("No encontramos esta invitación. Es posible que el enlace haya expirado o sido reemplazado.");
            return;
        }

        eventMeta = meta;
        guestRecord = guest;
        applyEventBranding(meta);

        maxQty = Math.max(1, parseInt(guest.quantity, 10) || 1);
        confirmedQty = guest.rsvpStatus === "Confirmado" && guest.pasesConfirmados
            ? Math.min(maxQty, Math.max(1, parseInt(guest.pasesConfirmados, 10)))
            : maxQty;

        document.getElementById("rsvp-guest-name").textContent = guest.name || "Invitado Especial";
        document.getElementById("rsvp-assigned-label").textContent = maxQty === 1 ? "1 pase asignado" : `${maxQty} pases asignados`;
        document.getElementById("rsvp-max-hint").textContent = `Máximo ${maxQty} ${maxQty > 1 ? "personas" : "persona"}`;

        if (Array.isArray(guest.restricciones) && guest.restricciones.length > 0) {
            selectedDiets = new Set(guest.restricciones);
        }
        if (guest.notasDieta) {
            document.getElementById("rsvp-diet-notes").value = guest.notasDieta;
        }
        if (guest.email) {
            const emailInput = document.getElementById("rsvp-guest-email");
            if (emailInput) emailInput.value = guest.email;
        }

        document.getElementById("rsvp-loading").classList.add("hidden");
        document.getElementById("rsvp-content").classList.remove("hidden");

        if (guest.rsvpStatus === "Confirmado") {
            willAttend = true;
            await showConfirmedView();
        } else if (guest.rsvpStatus === "Declinado") {
            willAttend = false;
            showDeclinedView();
        } else {
            willAttend = true;
            showFormView();
        }
    } catch (err) {
        console.error("Error cargando RSVP:", err);
        showError("No se pudo conectar con el servidor del evento. Verifica tu internet e intenta recargar.");
    }
});
