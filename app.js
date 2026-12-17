/**
 * ============================================================================
 * LÓGICA PRINCIPAL DE LA APLICACIÓN - QR EVENT CHECK-IN PRO (app.js)
 * ============================================================================
 * Estructura del código:
 * 1. CONFIGURACIÓN & FIREBASE: URL de Apps Script y sincronización en tiempo real.
 * 2. CONTROL DE LICENCIAS: Verificación multidispositivo y candado de activación.
 * 3. SINTETIZADOR DE SONIDOS: Feedback auditivo al escanear (Éxito / Duplicado / Error).
 * 4. HERRAMIENTAS PRO & BRANDING: Cambio dinámico de colores, logos y título del evento.
 * 5. LECTOR DE EXCEL & LÍMITES: Carga de lista de invitados con límites dinámicos de plan.
 * 6. TABLA Y BÚSQUEDA: Filtros de asistieron/pendientes y barra de búsqueda en tiempo real.
 * 7. ESCÁNER DE CÁMARA QR: Motor de cámara nativa con aceleración por hardware.
 * 8. GENERADOR MASIVO DE BOLETOS QR: Creación y descarga en archivo comprimido (.ZIP).
 * 9. FUSIÓN MULTIPUERTA OFFLINE: Consolidador de Excels de múltiples puertas.
 */

// ----------------------------------------------------------------------------
// 1. CONFIGURACIÓN Y SERVIDORES (GOOGLE SHEETS Y FIREBASE)
// ----------------------------------------------------------------------------

// URL del Web App de Google Apps Script para validar licencias en la nube
const GOOGLE_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbw7LhIVbvb1H9fc0YgeuWjZWGzb3rBikUa52pE8zu7K8JKA1BQgDSFj9c5kZ3XBiijFog/exec";

// Configuración de la base de datos en tiempo real de Firebase (Realtime Database)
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

/**
 * Sanitizar claves para Firebase (reemplaza caracteres no permitidos en JSON)
 */
function sanitizeFirebaseKey(val) {
    if (!val) return "default";
    return String(val).replace(/[\.\#\$\[\]]/g, "_");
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

function sanitizeExcelCell(val) {
    if (val === null || val === undefined) return "";
    if (typeof val === "number" || typeof val === "boolean") return val;
    const str = String(val);
    if (str.length > 1 && /^[=+\-@\t\r]/.test(str)) {
        return "'" + str;
    }
    return str;
}

// Inicializar Firebase si las credenciales son válidas
const isFirebaseActive = typeof firebase !== 'undefined' && firebaseConfig.databaseURL && !firebaseConfig.databaseURL.includes("TU_PROYECTO");
let dbRef = null;

if (isFirebaseActive) {
    firebase.initializeApp(firebaseConfig);
}

/**
 * Enviar un registro de asistencia en tiempo real a Firebase Realtime Database
 */
function syncCheckInToFirebase(guestId, attended, time, door = "Puerta 1", attendanceStr = "") {
    if (!isFirebaseActive) return;
    const licenseKey = secureGetKey("pro-active-license-key");
    if (!licenseKey) return;
    const cleanKey = sanitizeFirebaseKey(licenseKey);
    const cleanEvent = sanitizeFirebaseKey(activeSheetName || "Evento");
    const cleanGuestId = sanitizeFirebaseKey(guestId);
    
    firebase.database().ref(`licencias/${cleanKey}/eventos/${cleanEvent}/asistencias/${cleanGuestId}`).set({
        attended: attended,
        attendTime: time,
        attendanceStr: attendanceStr || (attended ? (time ? `Sí (${time})` : "Sí") : ""),
        door: door
    });
}

// Global state variables
let guestData = []; // Array of guest objects
let originalWorkbook = null; 
let activeSheetName = ""; 
let html5QrScanner = null; 
let cameraList = []; 
let isScannerActive = false; 
let currentFilter = "all"; 
let originalColumnsOrder = []; 
let activeEventToken = "";
let activeEventOrgSecret = "";
let rsvpDbRef = null;
let rsvpGuestRefs = [];
let activeSavedEventId = "";

// Merge variables
let mergeFilesData = []; // Array of parsed excel workbooks/rows for merging

// DOM Elements
const dropZone = document.getElementById("drop-zone");
const excelFileInput = document.getElementById("excel-file-input");
const fileInfo = document.getElementById("file-info");
const fileNameDisplay = document.getElementById("file-name-display");
const resetFileBtn = document.getElementById("reset-file-btn");
const fileStatusIndicator = document.getElementById("file-status-indicator");

const statTotal = document.getElementById("stat-total");
const statAttended = document.getElementById("stat-attended");
const statPending = document.getElementById("stat-pending");
const progressFill = document.getElementById("progress-fill");
const progressPercentage = document.getElementById("progress-percentage");

const cameraSelect = document.getElementById("camera-select");
const toggleCameraBtn = document.getElementById("toggle-camera-btn");
const scannerOverlay = document.getElementById("scanner-overlay");

const resultCard = document.getElementById("result-card");
const resultPlaceholder = document.getElementById("result-placeholder");
const resultDetails = document.getElementById("result-details");
const resultIcon = document.getElementById("result-icon");
const resultTitle = document.getElementById("result-title");
const resultName = document.getElementById("result-name");
const resultId = document.getElementById("result-id");
const resultQty = document.getElementById("result-qty");
const resultTime = document.getElementById("result-time");
const resultStatusIconWrapper = document.getElementById("result-status-icon-wrapper");

const searchInput = document.getElementById("search-input");
const filterButtons = document.querySelectorAll(".btn-filter");
const guestTableBody = document.getElementById("guest-table-body");
const downloadExcelBtn = document.getElementById("download-excel-btn");

// PRO Tab & Branding elements
const tabButtons = document.querySelectorAll(".tab-btn");
const tabContents = document.querySelectorAll(".tab-content");

const themeColorPicker = document.getElementById("theme-color-picker");
const themeColorCode = document.getElementById("theme-color-code");
const logoFileInput = document.getElementById("logo-file-input");
const logoFileName = document.getElementById("logo-file-name");
const appTitleInput = document.getElementById("app-title-input");
const saveBrandingBtn = document.getElementById("save-branding-btn");
const resetBrandingBtn = document.getElementById("reset-branding-btn");

const customLogoImg = document.getElementById("custom-logo");
const defaultLogoIcon = document.getElementById("default-logo-icon");
const appTitleDisplay = document.getElementById("app-title-display");
const appDescDisplay = document.getElementById("app-desc-display");
const themeColorMeta = document.getElementById("theme-color-meta");

const EVENT_PALETTES = {
    terracotta: { name: "Gala Terracota", accent: "#DE6443", secondary: "#BA6E5B", hover: "#C94E2D", bgMain: "#1A1412", bgCard: "#271E1C", bgHover: "#362925" },
    gold:       { name: "Oro Champagne", accent: "#C5A059", secondary: "#A47B2C", hover: "#9A7432", bgMain: "#141311", bgCard: "#201E1A", bgHover: "#2C2923" },
    emerald:    { name: "Esmeralda Hacienda", accent: "#2E9E6B", secondary: "#52B788", hover: "#217A51", bgMain: "#0E1A15", bgCard: "#162821", bgHover: "#20382F" },
    rose:       { name: "Romance Cuarzo", accent: "#D96B82", secondary: "#B3546A", hover: "#B85066", bgMain: "#1B1316", bgCard: "#291D22", bgHover: "#38282E" },
    royal:      { name: "Azul Medianoche", accent: "#4A80E8", secondary: "#60A5FA", hover: "#3366CC", bgMain: "#0F1624", bgCard: "#182338", bgHover: "#23324F" },
    lavender:   { name: "Lavanda Imperial", accent: "#9B6B9E", secondary: "#B88BB8", hover: "#7E5181", bgMain: "#17131A", bgCard: "#241E29", bgHover: "#332A3A" }
};

let activeVipModalGuest = null;
const quickPaletteBtn = document.getElementById("quick-palette-btn");
const quickPaletteBar = document.getElementById("quick-palette-bar");
const closeQuickPaletteBtn = document.getElementById("close-quick-palette-btn");
const quickColorPicker = document.getElementById("quick-color-picker");

// PRO QR Generator elements
const generateQrsBtn = document.getElementById("generate-qrs-btn");
const qrGenStatusBox = document.getElementById("qr-gen-status-box");
const qrGenMsg = document.getElementById("qr-gen-msg");
const qrProgressContainer = document.getElementById("qr-progress-container");
const qrProgressFill = document.getElementById("qr-progress-fill");
const qrProgressLbl = document.getElementById("qr-progress-lbl");

// PRO Merge elements
const mergeDropZone = document.getElementById("merge-drop-zone");
const mergeFilesInput = document.getElementById("merge-files-input");
const mergedFilesListWrapper = document.getElementById("merged-files-list-wrapper");
const mergedFilesList = document.getElementById("merged-files-list");
const processMergeBtn = document.getElementById("process-merge-btn");
const resetMergeBtn = document.getElementById("reset-merge-btn");

// License Lock DOM Elements
const licenseLockScreen = document.getElementById("license-lock-screen");
const activationKeyInput = document.getElementById("activation-key-input");
const activateAppBtn = document.getElementById("activate-app-btn");
const activationErrorMsg = document.getElementById("activation-error-msg");
const errorText = document.getElementById("error-text");
const syncStatusIndicator = document.getElementById("sync-status-indicator");

// New Feature State & DOM Elements
let isVoiceEnabled = localStorage.getItem("pro-voice-enabled") !== "false";
let currentLang = localStorage.getItem("pro-lang") || "es";
let isLightTheme = localStorage.getItem("pro-theme") === "light";
let isTorchOn = false;
let activeVideoTrack = null;
let checkinTimestamps = []; // { time, qty, hour }
let lastScannedCode = "";
let lastScannedTime = 0;

const themeToggleBtn = document.getElementById("theme-toggle-btn");
const themeIcon = document.getElementById("theme-icon");
const themeBtnText = document.getElementById("theme-btn-text");

const voiceToggleBtn = document.getElementById("voice-toggle-btn");
const voiceIcon = document.getElementById("voice-icon");
const voiceBtnText = document.getElementById("voice-btn-text");

const langToggleBtn = document.getElementById("lang-toggle-btn");
const langBtnText = document.getElementById("lang-btn-text");

const torchBtn = document.getElementById("torch-btn");

const flowRateDisplay = document.getElementById("flow-rate-display");
const flowRateText = document.getElementById("flow-rate-text");
const openReportBtn = document.getElementById("open-report-btn");

const resultVipBanner = document.getElementById("result-vip-banner");
const resultTableBox = document.getElementById("result-table-box");
const resultTable = document.getElementById("result-table");
const resultNotesRow = document.getElementById("result-notes-row");
const resultNotes = document.getElementById("result-notes");
const partialCheckinBox = document.getElementById("partial-checkin-box");
const partialButtonsGroup = document.getElementById("partial-buttons-group");

const individualQrModal = document.getElementById("individual-qr-modal");
const closeIndivQrModalBtn = document.getElementById("close-indiv-qr-modal-btn");
const indivQrCodeBox = document.getElementById("indiv-qr-code-box");
const indivGuestName = document.getElementById("indiv-guest-name");
const indivGuestId = document.getElementById("indiv-guest-id");
const indivGuestQty = document.getElementById("indiv-guest-qty");
const indivGuestTable = document.getElementById("indiv-guest-table");
const indivWaBtn = document.getElementById("indiv-wa-btn");
const indivDownloadBtn = document.getElementById("indiv-download-btn");

const executiveReportModal = document.getElementById("executive-report-modal");
const closeRepModalBtn = document.getElementById("close-rep-modal-btn");
const repEventTitle = document.getElementById("rep-event-title");
const repTotalGuests = document.getElementById("rep-total-guests");
const repTotalAttended = document.getElementById("rep-total-attended");
const repTotalPending = document.getElementById("rep-total-pending");
const repPercentage = document.getElementById("rep-percentage");
const repPeakHour = document.getElementById("rep-peak-hour");
const repPeakRate = document.getElementById("rep-peak-rate");
const repTablesBreakdown = document.getElementById("rep-tables-breakdown");
const printRepBtn = document.getElementById("print-rep-btn");

// Dictionary for Internationalization (ES / EN)
const i18n = {
    es: {
        scannerTab: "Escáner",
        toolsTab: "Herramientas Pro",
        guideBtn: "Guía de Uso",
        eventColorBtn: "Color Evento",
        loadDbTitle: "Cargar Base de Datos",
        loadDbDesc: "Carga tu Excel original de invitados para iniciar el control de asistencia.",
        dropLabel: "Arrastra tu Excel aquí o haz clic para seleccionar",
        downloadTplBtn: "Descargar Plantilla Excel de Ejemplo",
        statsTitle: "Estadísticas en Tiempo Real",
        statGuests: "Invitados",
        statAttended: "Asistieron",
        statPending: "Pendientes",
        progressLbl: "Progreso del evento",
        reportBtn: "Reporte Ejecutivo",
        downloadExcelBtn: "Descargar Excel Actualizado",
        downloadHint: "Descarga para actualizar los registros de esta puerta de acceso.",
        scannerTitle: "Escáner QR",
        startScannerBtn: "Iniciar Escáner",
        stopScannerBtn: "Detener Escáner",
        waitingScan: "Esperando escaneo de código QR...",
        vipBadge: "INVITADO VIP / ESPECIAL",
        metaPasses: "Pases:",
        metaTime: "Hora:",
        partialLabel: "¿Entrada parcial?",
        guestListTitle: "Lista Completa de Invitados",
        filterAll: "Todos",
        filterAttended: "Asistieron",
        filterPending: "Pendientes",
        thGuest: "Invitado",
        thPasses: "Pases",
        thQr: "Código QR",
        thAttendance: "Asistencia",
        thActions: "Acciones",
        emptyTable: "Carga un archivo Excel para ver la lista de invitados.",
        walkinBtn: "+ En Puerta"
    },
    en: {
        scannerTab: "Scanner",
        toolsTab: "Pro Tools",
        guideBtn: "User Guide",
        eventColorBtn: "Event Color",
        loadDbTitle: "Load Database",
        loadDbDesc: "Load your original Excel guest list to start attendance check-in.",
        dropLabel: "Drag and drop your Excel here or click to select",
        downloadTplBtn: "Download Sample Excel Template",
        statsTitle: "Real-Time Statistics",
        statGuests: "Guests",
        statAttended: "Attended",
        statPending: "Pending",
        progressLbl: "Event progress",
        reportBtn: "Executive Report",
        downloadExcelBtn: "Download Updated Excel",
        downloadHint: "Download to update records for this entrance gate.",
        scannerTitle: "QR Scanner",
        startScannerBtn: "Start Scanner",
        stopScannerBtn: "Stop Scanner",
        waitingScan: "Waiting for QR code scan...",
        vipBadge: "VIP / SPECIAL GUEST",
        metaPasses: "Passes:",
        metaTime: "Time:",
        partialLabel: "Partial check-in?",
        guestListTitle: "Complete Guest List",
        filterAll: "All",
        filterAttended: "Attended",
        filterPending: "Pending",
        thGuest: "Guest",
        thPasses: "Passes",
        thQr: "QR Code",
        thAttendance: "Attendance",
        thActions: "Actions",
        emptyTable: "Load an Excel file to view the guest list.",
        walkinBtn: "+ Walk-In"
    }
};

// Initialization
document.addEventListener("DOMContentLoaded", () => {
    checkAppActivation();
    setupFirebaseSyncIndicator();
    setupBrandingHandlers();
    loadSavedBranding();
    setupTabs();
    setupFileLoaders();
    setupSearchAndFilters();
    setupCameraOptions();
    setupMergeHandlers();
    setupGuideModal();
    
    downloadExcelBtn.addEventListener("click", exportUpdatedExcel);
    generateQrsBtn.addEventListener("click", generateBulkQrsZip);
    
    const downloadTemplateBtn = document.getElementById("download-template-btn");
    if (downloadTemplateBtn) {
        downloadTemplateBtn.addEventListener("click", downloadSampleTemplate);
    }
    
    setupNewFeatureControls();
    setupRsvpAndMultiEventControls();
    restoreLocalSessionIfExists();
});

function setupGuideModal() {
    const openGuideBtn = document.getElementById("open-guide-btn");
    const guideModal = document.getElementById("guide-modal");
    const closeGuideModalBtn = document.getElementById("close-guide-modal-btn");
    const guideModalOkBtn = document.getElementById("guide-modal-ok-btn");

    if (openGuideBtn && guideModal) {
        openGuideBtn.addEventListener("click", () => guideModal.classList.remove("hidden"));
        if (closeGuideModalBtn) closeGuideModalBtn.addEventListener("click", () => guideModal.classList.add("hidden"));
        if (guideModalOkBtn) guideModalOkBtn.addEventListener("click", () => guideModal.classList.add("hidden"));
    }
}

/**
 * GENERADOR DE PLANTILLA EXCEL DE EJEMPLO
 * Crea un archivo .xlsx limpio con las columnas correctas e invitados ficticios.
 */
function downloadSampleTemplate() {
    const sampleData = [
        { "ID": "101", "Invitado": "Familia Pérez Garza", "Cantidad": 4, "Mesa": "Mesa 1", "VIP": "VIP", "Teléfono": "5512345678", "Email": "perez@ejemplo.com", "Notas": "", "QR": "INV-101", "RSVP": "Pendiente", "PasesConfirmados": "", "Restricciones": "", "EnvioEstado": "Pendiente", "Asistencia": "" },
        { "ID": "102", "Invitado": "María Rodríguez", "Cantidad": 2, "Mesa": "Mesa 1", "VIP": "VIP", "Teléfono": "5587654321", "Email": "maria@ejemplo.com", "Notas": "", "QR": "INV-102", "RSVP": "Pendiente", "PasesConfirmados": "", "Restricciones": "", "EnvioEstado": "Pendiente", "Asistencia": "" },
        { "ID": "103", "Invitado": "Carlos López", "Cantidad": 3, "Mesa": "Mesa 2", "VIP": "No", "Teléfono": "5533221100", "Email": "carlos@ejemplo.com", "Notas": "", "QR": "INV-103", "RSVP": "Pendiente", "PasesConfirmados": "", "Restricciones": "", "EnvioEstado": "Pendiente", "Asistencia": "" },
        { "ID": "104", "Invitado": "Ana Martínez", "Cantidad": 2, "Mesa": "Mesa 2", "VIP": "No", "Teléfono": "5544556677", "Email": "ana@ejemplo.com", "Notas": "Alergia mariscos", "QR": "INV-104", "RSVP": "Pendiente", "PasesConfirmados": "", "Restricciones": "Alergia a Mariscos", "EnvioEstado": "Pendiente", "Asistencia": "" },
        { "ID": "105", "Invitado": "Luis García", "Cantidad": 1, "Mesa": "Mesa 3", "VIP": "No", "Teléfono": "5599887766", "Email": "luis@ejemplo.com", "Notas": "", "QR": "INV-105", "RSVP": "Pendiente", "PasesConfirmados": "", "Restricciones": "", "EnvioEstado": "Pendiente", "Asistencia": "" }
    ];

    const worksheet = XLSX.utils.json_to_sheet(sampleData, { header: ["ID", "Invitado", "Cantidad", "Mesa", "VIP", "Teléfono", "Email", "Notas", "QR", "RSVP", "PasesConfirmados", "Restricciones", "EnvioEstado", "Asistencia"] });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Invitados");
    XLSX.writeFile(workbook, "Plantilla_Invitados_AccesoQR_v9.xlsx");
}

function setupFirebaseSyncIndicator() {
    if (!syncStatusIndicator) return;
    if (!isFirebaseActive) {
        syncStatusIndicator.className = "sync-status-indicator offline";
        syncStatusIndicator.innerHTML = `<span class="dot"></span> Sincro: Desactivada`;
        return;
    }
    
    const connectedRef = firebase.database().ref(".info/connected");
    connectedRef.on("value", (snap) => {
        if (snap.val() === true) {
            syncStatusIndicator.className = "sync-status-indicator online";
            syncStatusIndicator.innerHTML = `<span class="dot"></span> Sincro: En Línea`;
        } else {
            syncStatusIndicator.className = "sync-status-indicator offline";
            syncStatusIndicator.innerHTML = `<span class="dot"></span> Sincro: Offline (Esperando red)`;
        }
    });
}

// ----------------------------------------------------------------------------
// 2. MÓDULO DE SEGURIDAD, CIFRADO Y CONTROL DE ACTIVACIÓN
// ----------------------------------------------------------------------------

const SEC_SALT = "AQR_SEC_2026_PRO_v2!";
let expectedCaptchaAnswer = 0;
let pageLoadTimestamp = Date.now();
let failedActivationAttempts = 0;
let lockoutTimerInterval = null;

/**
 * Guardar datos cifrados/ofuscados en localStorage
 */
function secureSaveKey(key, value) {
    try {
        const payload = JSON.stringify({ v: value, s: SEC_SALT, t: Date.now() });
        const encoded = btoa(encodeURIComponent(payload));
        localStorage.setItem(key, encoded);
    } catch(e) {
        localStorage.setItem(key, String(value));
    }
}

/**
 * Leer datos cifrados/ofuscados de localStorage
 */
function secureGetKey(key) {
    try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const decoded = decodeURIComponent(atob(raw));
        const parsed = JSON.parse(decoded);
        return parsed.v;
    } catch(e) {
        return localStorage.getItem(key);
    }
}

/**
 * Generar desafío matemático Anti-Bot
 */
function generateMathCaptcha() {
    const num1 = Math.floor(Math.random() * 8) + 2;
    const num2 = Math.floor(Math.random() * 8) + 1;
    expectedCaptchaAnswer = num1 + num2;
    const captchaElem = document.getElementById("captcha-question");
    if (captchaElem) {
        captchaElem.textContent = `¿Cuánto es ${num1} + ${num2}?`;
    }
    const answerInput = document.getElementById("captcha-answer-input");
    if (answerInput) answerInput.value = "";
}

/**
 * Control del temporizador de bloqueo por fuerza bruta
 */
function startLockoutTimer(seconds) {
    const lockoutUntil = Date.now() + (seconds * 1000);
    localStorage.setItem("pro-lockout-until", String(lockoutUntil));
    
    activateAppBtn.setAttribute("disabled", "true");
    activationKeyInput.setAttribute("disabled", "true");
    
    if (lockoutTimerInterval) clearInterval(lockoutTimerInterval);
    
    let remaining = seconds;
    showActivationError(`🔒 Bloqueo de Seguridad: Demasiados intentos fallidos. Reintente en ${remaining} segundos.`);
    
    lockoutTimerInterval = setInterval(() => {
        remaining--;
        if (remaining <= 0) {
            clearInterval(lockoutTimerInterval);
            localStorage.removeItem("pro-lockout-until");
            activateAppBtn.removeAttribute("disabled");
            activationKeyInput.removeAttribute("disabled");
            activateAppBtn.innerHTML = 'Activar Aplicación <i class="ti ti-key"></i>';
            activationErrorMsg.classList.add("hidden");
            failedActivationAttempts = 0;
            generateMathCaptcha();
        } else {
            showActivationError(`🔒 Bloqueo de Seguridad: Demasiados intentos fallidos. Reintente en ${remaining} segundos.`);
        }
    }, 1000);
}

// Lógica de Activación y Licencias
function checkAppActivation() {
    generateMathCaptcha();
    
    // Verificar si hay un bloqueo temporal por fuerza bruta activo
    const lockoutUntil = parseInt(localStorage.getItem("pro-lockout-until") || "0", 10);
    if (Date.now() < lockoutUntil) {
        const remainingSec = Math.ceil((lockoutUntil - Date.now()) / 1000);
        startLockoutTimer(remainingSec);
    }

    const isActivated = secureGetKey("pro-license-validated");
    if (isActivated === "true") {
        const cachedExpires = secureGetKey("pro-license-expires-at");
        const cachedPlan = secureGetKey("pro-license-plan-type") || "Licencia PRO";
        if (cachedExpires && isLicenseExpiredLocally(cachedExpires)) {
            licenseLockScreen.classList.remove("hidden");
            activateAppBtn.addEventListener("click", handleActivationSubmit);
            showActivationError(`Tu licencia (${cachedPlan}) venció el ${cachedExpires}. Renuévala para continuar creando eventos.`);
        } else {
            licenseLockScreen.classList.add("hidden");
            updateLicenseExpiryBanner(cachedPlan, cachedExpires, null);
            revalidateLicenseInBackground();
        }
    } else {
        licenseLockScreen.classList.remove("hidden");
        activateAppBtn.addEventListener("click", handleActivationSubmit);
    }
}

function isLicenseExpiredLocally(expiresAtIso) {
    if (!expiresAtIso) return false;
    const m = String(expiresAtIso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    const expEnd = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10), 23, 59, 59, 999);
    const graceMs = 24 * 60 * 60 * 1000;
    return Date.now() > (expEnd.getTime() + graceMs);
}

function updateLicenseExpiryBanner(planType, expiresAtIso, serverDaysRemaining) {
    const banner = document.getElementById("license-expiry-banner");
    const textEl = document.getElementById("license-expiry-text");
    if (!banner || !textEl) return;
    if (!expiresAtIso) {
        banner.classList.add("hidden");
        return;
    }
    let days = typeof serverDaysRemaining === "number" ? serverDaysRemaining : null;
    if (days === null) {
        const m = String(expiresAtIso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (m) {
            const expEnd = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10), 23, 59, 59, 999);
            days = Math.ceil((expEnd.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
        }
    }
    if (days !== null && days <= 5) {
        const safePlan = escapeHtml(planType || "PRO");
        const safeExp = escapeHtml(expiresAtIso);
        const msg = days <= 0
            ? `Tu plan <strong>${safePlan}</strong> está en periodo de gracia (venció el ${safeExp}). Renuévala para no perder acceso.`
            : `Tu plan <strong>${safePlan}</strong> vence en <strong>${days} ${days === 1 ? "día" : "días"}</strong> (${safeExp}).`;
        textEl.innerHTML = `<i class="ti ti-clock-exclamation" style="color: var(--warning);"></i> ${msg}`;
        banner.classList.remove("hidden");
    } else {
        banner.classList.add("hidden");
    }
}

function revalidateLicenseInBackground() {
    if (!navigator.onLine) return;
    const key = secureGetKey("pro-active-license-key");
    const deviceId = secureGetKey("pro-device-id");
    if (!key || key === "TEST-123-KEY" || !deviceId || !GOOGLE_SCRIPT_URL.startsWith("http")) return;

    const secureObj = { key: key, device: deviceId, ts: Date.now(), nonce: Math.random().toString(36).substring(2, 10) };
    const encodedPayload = btoa(unescape(encodeURIComponent(JSON.stringify(secureObj))));
    const url = `${GOOGLE_SCRIPT_URL}?payload=${encodeURIComponent(encodedPayload)}&key=${encodeURIComponent(key)}&device=${encodeURIComponent(deviceId)}`;

    fetch(url)
        .then(r => r.json())
        .then(data => {
            if (data.success) {
                if (data.planType) secureSaveKey("pro-license-plan-type", String(data.planType));
                if (data.expiresAt) secureSaveKey("pro-license-expires-at", String(data.expiresAt));
                updateLicenseExpiryBanner(data.planType, data.expiresAt, data.daysRemaining);
            } else if (data.expired) {
                if (data.expiresAt) secureSaveKey("pro-license-expires-at", String(data.expiresAt));
                secureSaveKey("pro-license-validated", "false");
                licenseLockScreen.classList.remove("hidden");
                showActivationError(data.message || "Tu licencia por periodo ha expirado. Renuévala para continuar.");
            }
        })
        .catch(() => {
            // Silencioso si falla red o modo offline en hacienda
        });
}

function handleActivationSubmit() {
    // 1. Verificación Honeypot (Trampa de Bots)
    const hpValue = document.getElementById("sec-hp-field") ? document.getElementById("sec-hp-field").value : "";
    if (hpValue !== "") {
        console.warn("Seguridad: Intento de bot detectado vía Honeypot.");
        showActivationError("Acceso rechazado por filtros de seguridad.");
        return;
    }

    // 2. Verificación de tiempo de interacción humana (< 800ms indica script automatizado)
    if (Date.now() - pageLoadTimestamp < 800) {
        showActivationError("Acceso automatizado detectado. Por favor interactúa manualmente.");
        return;
    }

    // 3. Verificación de Desafío Anti-Bot (Captcha Matemático)
    const userAnswer = parseInt(document.getElementById("captcha-answer-input") ? document.getElementById("captcha-answer-input").value : "0", 10);
    if (isNaN(userAnswer) || userAnswer !== expectedCaptchaAnswer) {
        showActivationError("La respuesta a la verificación humana es incorrecta. Inténtalo de nuevo.");
        generateMathCaptcha();
        return;
    }

    const key = activationKeyInput.value.trim();
    if (!key) {
        showActivationError("Por favor ingresa una clave de licencia.");
        return;
    }

    // Generar o recuperar ID de dispositivo único y persistente
    let deviceId = secureGetKey("pro-device-id");
    if (!deviceId) {
        deviceId = "dev_" + Math.random().toString(36).substr(2, 9) + "_" + Date.now();
        secureSaveKey("pro-device-id", deviceId);
    }

    // Si no ha configurado la URL aún
    if (GOOGLE_SCRIPT_URL === "INSERTA_AQUI_TU_URL_DE_GOOGLE_APPS_SCRIPT") {
        showActivationError("El servidor de licencias no está configurado.");
        return;
    }

    activateAppBtn.setAttribute("disabled", "true");
    activateAppBtn.textContent = "Cifrando y Validando...";
    activationErrorMsg.classList.add("hidden");

    // Construcción de Payload Cifrado en Base64 (UTF-8 seguro)
    const secureObj = {
        key: key,
        device: deviceId,
        ts: Date.now(),
        nonce: Math.random().toString(36).substring(2, 10)
    };
    const encodedPayload = btoa(unescape(encodeURIComponent(JSON.stringify(secureObj))));

    const fetchUrl = `${GOOGLE_SCRIPT_URL}?payload=${encodeURIComponent(encodedPayload)}&key=${encodeURIComponent(key)}&device=${encodeURIComponent(deviceId)}`;

    fetch(fetchUrl)
        .then(response => response.json())
        .then(data => {
            activateAppBtn.removeAttribute("disabled");
            activateAppBtn.innerHTML = 'Activar Aplicación <i class="ti ti-key"></i>';

            if (data.success) {
                failedActivationAttempts = 0;
                secureSaveKey("pro-license-validated", "true");
                secureSaveKey("pro-active-license-key", key);
                if (data.client) {
                    secureSaveKey("pro-license-client", data.client);
                }
                if (data.guestLimit) {
                    secureSaveKey("pro-license-guest-limit", String(data.guestLimit));
                } else {
                    secureSaveKey("pro-license-guest-limit", "9999");
                }
                if (typeof data.allowQrGen !== "undefined") {
                    secureSaveKey("pro-license-allow-qr-gen", String(data.allowQrGen));
                } else {
                    secureSaveKey("pro-license-allow-qr-gen", "true");
                }
                if (data.planType) {
                    secureSaveKey("pro-license-plan-type", String(data.planType));
                }
                if (data.expiresAt) {
                    secureSaveKey("pro-license-expires-at", String(data.expiresAt));
                } else {
                    localStorage.removeItem("pro-license-expires-at");
                }
                updateLicenseExpiryBanner(data.planType, data.expiresAt, data.daysRemaining);
                licenseLockScreen.classList.add("hidden");
                playSound('success');
                alert("🔒 Conexión Cifrada Exitosa. ¡Aplicación autenticada y activada!");
            } else {
                failedActivationAttempts++;
                generateMathCaptcha();
                playSound('error');

                if (failedActivationAttempts >= 3) {
                    startLockoutTimer(30);
                } else {
                    showActivationError(data.message || `Error al validar la licencia. Intentos restantes: ${3 - failedActivationAttempts}`);
                }
            }
        })
        .catch(err => {
            console.error("Security Error:", err);
            activateAppBtn.removeAttribute("disabled");
            activateAppBtn.innerHTML = 'Activar Aplicación <i class="ti ti-key"></i>';
            showActivationError("Error de conexión segura con el servidor. Verifica tu internet e inténtalo de nuevo.");
            playSound('error');
            generateMathCaptcha();
        });
}

function showActivationError(msg) {
    errorText.textContent = msg;
    activationErrorMsg.classList.remove("hidden");
}

// Sound feedback synthesizer
function playSound(type) {
    try {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        const ctx = new AudioContext();
        
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        
        if (type === 'success') {
            osc.frequency.setValueAtTime(880, ctx.currentTime);
            gain.gain.setValueAtTime(0.1, ctx.currentTime);
            osc.start();
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
            osc.stop(ctx.currentTime + 0.15);
        } else if (type === 'warning') {
            osc.frequency.setValueAtTime(587.33, ctx.currentTime);
            gain.gain.setValueAtTime(0.1, ctx.currentTime);
            osc.start();
            gain.gain.setValueAtTime(0.1, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
            
            setTimeout(() => {
                const ctx2 = new AudioContext();
                const osc2 = ctx2.createOscillator();
                const gain2 = ctx2.createGain();
                osc2.connect(gain2);
                gain2.connect(ctx2.destination);
                osc2.frequency.setValueAtTime(587.33, ctx2.currentTime);
                gain2.gain.setValueAtTime(0.1, ctx2.currentTime);
                osc2.start();
                gain2.gain.exponentialRampToValueAtTime(0.001, ctx2.currentTime + 0.12);
                osc2.stop(ctx2.currentTime + 0.12);
            }, 180);

            osc.stop(ctx.currentTime + 0.12);
        } else if (type === 'error') {
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(150, ctx.currentTime);
            gain.gain.setValueAtTime(0.15, ctx.currentTime);
            osc.start();
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
            osc.stop(ctx.currentTime + 0.4);
        } else if (type === 'vip') {
            // Fanfarria triunfal VIP (Arpegio ascendente C5 -> E5 -> G5 -> C6)
            const notes = [523.25, 659.25, 783.99, 1046.50];
            notes.forEach((freq, idx) => {
                setTimeout(() => {
                    try {
                        const vCtx = new (window.AudioContext || window.webkitAudioContext)();
                        const vOsc = vCtx.createOscillator();
                        const vGain = vCtx.createGain();
                        vOsc.type = 'triangle';
                        vOsc.connect(vGain);
                        vGain.connect(vCtx.destination);
                        vOsc.frequency.setValueAtTime(freq, vCtx.currentTime);
                        vGain.gain.setValueAtTime(0.15, vCtx.currentTime);
                        vOsc.start();
                        vGain.gain.exponentialRampToValueAtTime(0.001, vCtx.currentTime + 0.3);
                        vOsc.stop(vCtx.currentTime + 0.3);
                    } catch(err) {}
                }, idx * 110);
            });
        }
    } catch (e) {
        console.warn("Audio feedback error:", e);
    }
}

// Tabs Switcher
function setupTabs() {
    tabButtons.forEach(btn => {
        btn.addEventListener("click", () => {
            tabButtons.forEach(b => b.classList.remove("active"));
            tabContents.forEach(c => c.classList.remove("active"));
            
            btn.classList.add("active");
            document.getElementById(btn.dataset.tab).classList.add("active");
        });
    });
}

// Branding & Customization Lógica
function normalizeHex(hex) {
    if (!hex || typeof hex !== "string") return "#DE6443";
    let clean = hex.trim().replace(/^#/, "");
    if (clean.length === 3) {
        clean = clean.split("").map(c => c + c).join("");
    }
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "#DE6443";
    return "#" + clean.toUpperCase();
}

function hexToRgb(hex) {
    const norm = normalizeHex(hex).slice(1);
    return {
        r: parseInt(norm.slice(0, 2), 16),
        g: parseInt(norm.slice(2, 4), 16),
        b: parseInt(norm.slice(4, 6), 16)
    };
}

function adjustHexBrightness(hex, percent) {
    const { r, g, b } = hexToRgb(hex);
    const factor = percent / 100;
    const adj = (ch) => {
        const val = factor >= 0 ? ch + (255 - ch) * factor : ch * (1 + factor);
        return Math.max(0, Math.min(255, Math.round(val)));
    };
    const toHex = (n) => n.toString(16).padStart(2, "0").toUpperCase();
    return `#${toHex(adj(r))}${toHex(adj(g))}${toHex(adj(b))}`;
}

function hexToRgba(hex, alpha) {
    const { r, g, b } = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getContrastForeground(hex) {
    const { r, g, b } = hexToRgb(hex);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance > 0.62 ? "#1A1412" : "#FFFFFF";
}

function renderPalettePresetButtons() {
    const containers = [
        document.getElementById("pro-palette-presets"),
        document.getElementById("quick-palette-presets")
    ].filter(Boolean);

    const buttonsHtml = Object.entries(EVENT_PALETTES).map(([key, pal]) => `
        <button type="button" class="palette-preset-btn" data-palette="${key}" title="${pal.name} (${pal.accent})">
            <span class="palette-swatch" style="background: linear-gradient(135deg, ${pal.accent}, ${pal.secondary});"></span>
            <span>${pal.name}</span>
        </button>
    `).join("");

    containers.forEach(container => {
        container.innerHTML = buttonsHtml;
        container.querySelectorAll(".palette-preset-btn").forEach(btn => {
            btn.addEventListener("click", () => {
                const key = btn.dataset.palette;
                const pal = EVENT_PALETTES[key];
                if (!pal) return;
                localStorage.setItem("pro-event-palette", key);
                localStorage.setItem("pro-accent-color", pal.accent);
                applyAccentColor(pal.accent, key);
            });
        });
    });
}

function setupBrandingHandlers() {
    renderPalettePresetButtons();

    const handleLiveCustomColor = (e) => {
        const color = normalizeHex(e.target.value);
        localStorage.setItem("pro-event-palette", "custom");
        localStorage.setItem("pro-accent-color", color);
        applyAccentColor(color, "custom");
    };

    if (themeColorPicker) {
        themeColorPicker.addEventListener("input", handleLiveCustomColor);
    }
    if (quickColorPicker) {
        quickColorPicker.addEventListener("input", handleLiveCustomColor);
    }

    if (quickPaletteBtn && quickPaletteBar) {
        const toggleQuickBar = (forceOpen = null) => {
            const shouldOpen = forceOpen !== null ? forceOpen : quickPaletteBar.classList.contains("hidden");
            quickPaletteBar.classList.toggle("hidden", !shouldOpen);
            quickPaletteBtn.setAttribute("aria-expanded", String(shouldOpen));
        };

        quickPaletteBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            toggleQuickBar();
        });

        if (closeQuickPaletteBtn) {
            closeQuickPaletteBtn.addEventListener("click", () => toggleQuickBar(false));
        }

        document.addEventListener("click", (e) => {
            if (!quickPaletteBar.classList.contains("hidden") &&
                !quickPaletteBar.contains(e.target) &&
                !quickPaletteBtn.contains(e.target)) {
                toggleQuickBar(false);
            }
        });
    }

    logoFileInput.addEventListener("change", (e) => {
        if (e.target.files.length) {
            const file = e.target.files[0];
            logoFileName.textContent = file.name;
        }
    });

    saveBrandingBtn.addEventListener("click", () => {
        const color = normalizeHex(themeColorPicker.value);
        const title = appTitleInput.value.trim();
        const logoFile = logoFileInput.files[0];

        // Save Color & Title (preserve preset key if already active for matching accent)
        const currentPalette = localStorage.getItem("pro-event-palette");
        const matchedKey = currentPalette && EVENT_PALETTES[currentPalette] && EVENT_PALETTES[currentPalette].accent === color
            ? currentPalette
            : "custom";
        localStorage.setItem("pro-event-palette", matchedKey);
        localStorage.setItem("pro-accent-color", color);
        if (title) {
            localStorage.setItem("pro-app-title", title);
        }

        // Apply theme color
        applyAccentColor(color, matchedKey);
        if (title) {
            appTitleDisplay.textContent = title;
        }

        // Handle logo conversion to Base64 (solo formatos rasterizados seguros; bloquea SVG con scripts)
        if (logoFile) {
            if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(logoFile.type)) {
                alert("Por seguridad, utiliza un logotipo en formato PNG, JPG o WebP.");
                return;
            }
            const reader = new FileReader();
            reader.onload = function(e) {
                const base64Logo = e.target.result;
                if (isSafeImageLogoUrl(base64Logo)) {
                    localStorage.setItem("pro-app-logo", base64Logo);
                    applyLogo(base64Logo);
                }
            };
            reader.readAsDataURL(logoFile);
        }

        alert("¡Personalización de marca guardada con éxito!");
    });

    resetBrandingBtn.addEventListener("click", () => {
        localStorage.removeItem("pro-accent-color");
        localStorage.removeItem("pro-event-palette");
        localStorage.removeItem("pro-app-title");
        localStorage.removeItem("pro-app-logo");
        
        // Reset defaults
        applyAccentColor("#DE6443", "terracotta");
        
        appTitleDisplay.textContent = "QR Event Check-In PRO";
        appTitleInput.value = "";
        
        logoFileInput.value = "";
        logoFileName.textContent = "Por defecto (Icono QR)";
        
        customLogoImg.classList.add("hidden");
        defaultLogoIcon.classList.remove("hidden");

        alert("Diseño restablecido a valores predeterminados.");
    });
}

function loadSavedBranding() {
    const savedPalette = localStorage.getItem("pro-event-palette");
    const savedColor = localStorage.getItem("pro-accent-color");
    const savedTitle = localStorage.getItem("pro-app-title");
    const savedLogo = localStorage.getItem("pro-app-logo");

    if (savedPalette && EVENT_PALETTES[savedPalette]) {
        const pal = EVENT_PALETTES[savedPalette];
        applyAccentColor(savedColor || pal.accent, savedPalette);
    } else if (savedColor) {
        applyAccentColor(savedColor, savedPalette || "custom");
    } else {
        applyAccentColor("#DE6443", "terracotta");
    }
    
    if (savedTitle) {
        appTitleDisplay.textContent = savedTitle;
        appTitleInput.value = savedTitle;
    }

    if (savedLogo) {
        applyLogo(savedLogo);
    }
}

function applyAccentColor(color, paletteKey = null) {
    const normalized = normalizeHex(color);
    let resolvedKey = paletteKey;
    if (!resolvedKey || resolvedKey === "custom") {
        const match = Object.entries(EVENT_PALETTES).find(([, pal]) => pal.accent.toUpperCase() === normalized);
        if (match && paletteKey !== "custom") resolvedKey = match[0];
    }

    const palette = (resolvedKey && EVENT_PALETTES[resolvedKey]) ? EVENT_PALETTES[resolvedKey] : null;
    const secondary = palette ? palette.secondary : adjustHexBrightness(normalized, 18);
    const hover = palette ? palette.hover : adjustHexBrightness(normalized, -18);
    const bgMain = palette ? palette.bgMain : "#1A1412";
    const bgCard = palette ? palette.bgCard : "#271E1C";
    const bgHover = palette ? palette.bgHover : "#362925";
    const fg = getContrastForeground(normalized);

    const root = document.documentElement.style;
    root.setProperty('--accent', normalized);
    root.setProperty('--accent-secondary', secondary);
    root.setProperty('--accent-hover', hover);
    root.setProperty('--accent-fg', fg);
    root.setProperty('--accent-gradient', `linear-gradient(135deg, ${normalized} 0%, ${secondary} 100%)`);
    root.setProperty('--accent-glow', hexToRgba(normalized, 0.25));
    root.setProperty('--border', hexToRgba(normalized, 0.22));
    root.setProperty('--border-highlight', hexToRgba(normalized, 0.45));
    root.setProperty('--bg-main', bgMain);
    root.setProperty('--bg-card', bgCard);
    root.setProperty('--bg-card-hover', bgHover);
    root.setProperty('--shadow-premium', `0 14px 35px -10px rgba(0, 0, 0, 0.65), 0 0 25px -5px ${hexToRgba(normalized, 0.18)}`);

    if (themeColorMeta) themeColorMeta.setAttribute("content", normalized);
    if (themeColorPicker) themeColorPicker.value = normalized;
    if (quickColorPicker) quickColorPicker.value = normalized;
    if (themeColorCode) themeColorCode.textContent = normalized;

    document.querySelectorAll(".palette-preset-btn").forEach(btn => {
        btn.classList.toggle("active", Boolean(palette && btn.dataset.palette === resolvedKey));
    });

    if (activeVipModalGuest && individualQrModal && !individualQrModal.classList.contains("hidden")) {
        const vipCanvas = document.getElementById("vip-pass-canvas");
        if (vipCanvas) renderVipPassToCanvas(vipCanvas, activeVipModalGuest);
    }
}

function applyLogo(base64Logo) {
    if (!isSafeImageLogoUrl(base64Logo)) return;
    customLogoImg.src = base64Logo;
    customLogoImg.classList.remove("hidden");
    defaultLogoIcon.classList.add("hidden");
}

// File Drag & Drop Setup
function setupFileLoaders() {
    dropZone.addEventListener("click", () => excelFileInput.click());
    
    dropZone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropZone.classList.add("dragover");
    });
    
    dropZone.addEventListener("dragleave", () => {
        dropZone.classList.remove("dragover");
    });
    
    dropZone.addEventListener("drop", (e) => {
        e.preventDefault();
        dropZone.classList.remove("dragover");
        if (e.dataTransfer.files.length) {
            handleExcelFile(e.dataTransfer.files[0]);
        }
    });
    
    excelFileInput.addEventListener("change", (e) => {
        if (e.target.files.length) {
            handleExcelFile(e.target.files[0]);
        }
    });

    resetFileBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        resetAppState();
    });
}

function handleExcelFile(file) {
    const reader = new FileReader();
    reader.onload = function(e) {
        try {
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });
            
            originalWorkbook = workbook;
            activeSheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[activeSheetName];
            const jsonData = XLSX.utils.sheet_to_json(worksheet, { defval: "" });
            
            if (jsonData.length === 0) {
                alert("El archivo Excel está vacío.");
                return;
            }
            
            // Validar Límite Dinámico de Invitados según la licencia contratada
            const limitRaw = secureGetKey("pro-license-guest-limit");
            const guestLimit = limitRaw ? parseInt(limitRaw, 10) : 9999;
            if (jsonData.length > guestLimit) {
                alert(`⚠️ LÍMITE DE LICENCIA ALCANZADO\n\nTu licencia actual permite hasta ${guestLimit} invitados por evento. El archivo que estás intentando cargar contiene ${jsonData.length} invitados.\n\nPara ampliar tu capacidad a 600 o más invitados, por favor contacta a soporte o actualiza tu plan en nuestro sitio web.`);
                return;
            }
            
            const firstRowKeys = Object.keys(jsonData[0]);
            originalColumnsOrder = firstRowKeys;

            const previousTokenMap = {};
            const previousRsvpMap = {};
            if (Array.isArray(guestData)) {
                guestData.forEach(prev => {
                    if (prev && prev.id) {
                        if (prev.guestToken) previousTokenMap[String(prev.id)] = prev.guestToken;
                        previousRsvpMap[String(prev.id)] = prev;
                    }
                });
            }

            guestData = jsonData.map((row, index) => {
                const gid = String(row["ID"] || row["id"] || index + 1).trim();
                const prevRec = previousRsvpMap[gid] || null;
                const rawName = String(row["Invitado"] || row["invitado"] || row["Nombre"] || row["nombre"] || "Sin Nombre").trim();
                const tableVal = String(row["Mesa"] || row["mesa"] || row["Table"] || row["table"] || row["Zona"] || row["zona"] || "-").trim();
                const vipVal = String(row["VIP"] || row["vip"] || row["Categoría"] || row["Categoria"] || row["Tipo"] || "").trim().toUpperCase();
                const isVip = (vipVal === "SI" || vipVal === "SÍ" || vipVal === "TRUE" || vipVal === "VIP" || rawName.toUpperCase().includes("(VIP)"));
                const phoneVal = String(row["Telefono"] || row["telefono"] || row["Teléfono"] || row["Celular"] || row["celular"] || row["Phone"] || "").trim();
                const emailVal = String(row["Email"] || row["email"] || row["Correo"] || row["correo"] || "").trim();
                const notesVal = String(row["Notas"] || row["notas"] || row["Observaciones"] || "").trim();
                const restrVal = String(row["Restricciones"] || row["restricciones"] || row["Dieta"] || row["dieta"] || row["Alergias"] || (prevRec ? prevRec.restricciones : "") || "").trim();
                const rsvpVal = String(row["RSVP"] || row["rsvp"] || row["Confirmacion"] || row["Confirmación"] || (prevRec ? prevRec.rsvpStatus : "") || "Pendiente").trim();
                const confPassesRaw = parseInt(row["PasesConfirmados"] || row["pasesConfirmados"] || row["Pases Confirmados"] || "", 10);
                const envioVal = String(row["EnvioEstado"] || row["envioEstado"] || (prevRec ? prevRec.envioEstado : "") || "Pendiente").trim();
                const assignedQty = parseInt(row["Cantidad"] || row["cantidad"] || row["Pases"] || row["pases"] || 1, 10) || 1;
                const existingToken = String(row["GuestToken"] || "").trim() || previousTokenMap[gid] || generateSecureToken(12);

                return {
                    id: gid,
                    name: rawName,
                    quantity: assignedQty,
                    table: tableVal,
                    isVip: isVip,
                    phone: phoneVal,
                    email: emailVal,
                    notes: notesVal,
                    rsvpStatus: rsvpVal || "Pendiente",
                    pasesConfirmados: !isNaN(confPassesRaw) ? confPassesRaw : (prevRec && prevRec.pasesConfirmados ? prevRec.pasesConfirmados : (rsvpVal.toLowerCase() === "confirmado" ? assignedQty : 0)),
                    restricciones: restrVal,
                    envioEstado: envioVal || "Pendiente",
                    guestToken: existingToken,
                    qrValue: String(row["QR"] || row["qr"] || row["Codigo"] || "").trim(),
                    attendance: String(row["Asistencia"] || row["asistencia"] || "").trim(),
                    door: String(row["Puerta"] || row["puerta"] || "").trim(),
                    rawRow: row
                };
            });

            if (!activeSavedEventId) activeSavedEventId = "evt_" + Date.now();
            activateLoadedGuestSession(file.name);
            saveLocalSession(file.name);
            playSound('success');
            
        } catch (err) {
            console.error(err);
            alert("Error al leer el archivo Excel. Asegúrate de que sea un archivo de Excel válido.");
        }
    };
    reader.readAsArrayBuffer(file);
}

/**
 * Activa la interfaz, sincronización Firebase y controles tras cargar o restaurar una sesión
 */
function activateLoadedGuestSession(fileName = "Sesión Restaurada.xlsx") {
    fileNameDisplay.textContent = fileName;
    dropZone.classList.add("hidden");
    fileInfo.classList.remove("hidden");
    fileStatusIndicator.classList.add("loaded");
    fileStatusIndicator.innerHTML = `<span class="dot"></span> Archivo cargado: ${escapeHtml(fileName)}`;
    
    searchInput.removeAttribute("disabled");
    toggleCameraBtn.removeAttribute("disabled");
    downloadExcelBtn.removeAttribute("disabled");
    const openWalkinBtn = document.getElementById("open-walkin-modal-btn");
    if (openWalkinBtn) openWalkinBtn.removeAttribute("disabled");
    const publishRsvpBtn = document.getElementById("publish-rsvp-btn");
    if (publishRsvpBtn) publishRsvpBtn.removeAttribute("disabled");
    refreshRsvpUiState();
    
    // Enable or Disable QR Generator PRO based on Plan
    const allowQrGen = secureGetKey("pro-license-allow-qr-gen") !== "false";
    if (allowQrGen) {
        generateQrsBtn.removeAttribute("disabled");
        qrGenMsg.innerHTML = `<i class="ti ti-circle-check text-success"></i> Lista cargada con <strong>${guestData.length}</strong> invitados listos para generar QRs o Pases VIP.`;
    } else {
        generateQrsBtn.setAttribute("disabled", "true");
        qrGenMsg.innerHTML = `<i class="ti ti-lock text-warning"></i> Tu plan contratado es <strong>Solo Escáner</strong>. Para generar códigos QR en masa, actualiza a la Licencia Completa o PRO.`;
    }
    
    // Sincronización en tiempo real Firebase
    if (isFirebaseActive && activeSheetName) {
        const licenseKey = secureGetKey("pro-active-license-key");
        if (!licenseKey) return;
        const cleanKey = sanitizeFirebaseKey(licenseKey);
        const cleanEvent = sanitizeFirebaseKey(activeSheetName);
        
        if (dbRef) {
            dbRef.off();
        }
        
        dbRef = firebase.database().ref(`licencias/${cleanKey}/eventos/${cleanEvent}/asistencias`);
        dbRef.on('value', (snapshot) => {
            const val = snapshot.val();
            if (val) {
                let updated = false;
                guestData.forEach(guest => {
                    const cleanGuestId = sanitizeFirebaseKey(guest.id);
                    if (val[cleanGuestId] && val[cleanGuestId].attended) {
                        const expectedAttendance = val[cleanGuestId].attendanceStr 
                            || (val[cleanGuestId].attendTime ? `Sí (${val[cleanGuestId].attendTime})` : "Sí");
                        if (guest.attendance !== expectedAttendance) {
                            guest.attendance = expectedAttendance;
                            guest.rawRow["Asistencia"] = expectedAttendance;
                            if (val[cleanGuestId].door) {
                                guest.door = val[cleanGuestId].door;
                                guest.rawRow["Puerta"] = val[cleanGuestId].door;
                            }
                            updated = true;
                        }
                    } else if (val[cleanGuestId] && val[cleanGuestId].attended === false) {
                        if (guest.attendance) {
                            guest.attendance = "";
                            guest.rawRow["Asistencia"] = "";
                            updated = true;
                        }
                    }
                });
                if (updated) {
                    saveLocalSession();
                    updateDashboard();
                    renderGuestTable();
                }
            }
        });
    }

    updateDashboard();
    renderGuestTable();
}

/**
 * Respaldo automático en localStorage contra recargas accidentales (F5) en eventos Offline
 */
function saveLocalSession(fileName) {
    try {
        if (!guestData || guestData.length === 0) return;
        const currentFileName = fileName || (fileNameDisplay ? fileNameDisplay.textContent : "Invitados.xlsx");
        const rsvpDateInput = document.getElementById("rsvp-event-date-input");
        const rsvpLocationInput = document.getElementById("rsvp-event-location-input");
        const rsvpDeadlineInput = document.getElementById("rsvp-deadline-input");
        const sessionPayload = {
            id: activeSavedEventId || ("evt_" + Date.now()),
            title: (appTitleDisplay && appTitleDisplay.textContent) ? appTitleDisplay.textContent : currentFileName,
            fileName: currentFileName,
            activeSheetName: activeSheetName || "Invitados",
            originalColumnsOrder: originalColumnsOrder,
            guestData: guestData,
            checkinTimestamps: checkinTimestamps,
            eventToken: activeEventToken || "",
            eventOrgSecret: activeEventOrgSecret || "",
            eventDate: rsvpDateInput ? rsvpDateInput.value.trim() : "",
            eventLocation: rsvpLocationInput ? rsvpLocationInput.value.trim() : "",
            eventDeadline: rsvpDeadlineInput ? rsvpDeadlineInput.value.trim() : "",
            palette: localStorage.getItem("pro-event-palette") || "terracotta",
            accentColor: localStorage.getItem("pro-accent-color") || "#DE6443",
            savedAt: Date.now()
        };
        activeSavedEventId = sessionPayload.id;
        localStorage.setItem("pro-offline-session-backup", JSON.stringify(sessionPayload));
        saveEventToMultiHistory(sessionPayload);
    } catch (e) {
        console.warn("No se pudo guardar el respaldo local:", e);
    }
}

function restoreLocalSessionIfExists() {
    try {
        renderSavedEventsDropdown();
        const raw = localStorage.getItem("pro-offline-session-backup");
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.guestData) && parsed.guestData.length > 0) {
            guestData = parsed.guestData;
            activeSheetName = parsed.activeSheetName || "Invitados";
            originalColumnsOrder = parsed.originalColumnsOrder || ["ID", "Invitado", "Cantidad", "Mesa", "VIP", "Teléfono", "Email", "Notas", "QR", "RSVP", "PasesConfirmados", "Restricciones", "EnvioEstado", "Asistencia"];
            checkinTimestamps = Array.isArray(parsed.checkinTimestamps) ? parsed.checkinTimestamps : [];
            activeEventToken = parsed.eventToken || "";
            activeEventOrgSecret = parsed.eventOrgSecret || "";
            activeSavedEventId = parsed.id || ("evt_" + Date.now());
            const rsvpDateInput = document.getElementById("rsvp-event-date-input");
            const rsvpLocationInput = document.getElementById("rsvp-event-location-input");
            const rsvpDeadlineInput = document.getElementById("rsvp-deadline-input");
            if (rsvpDateInput && parsed.eventDate) rsvpDateInput.value = parsed.eventDate;
            if (rsvpLocationInput && parsed.eventLocation) rsvpLocationInput.value = parsed.eventLocation;
            if (rsvpDeadlineInput && parsed.eventDeadline) rsvpDeadlineInput.value = parsed.eventDeadline;
            activateLoadedGuestSession(parsed.fileName || "Sesión Recuperada.xlsx");
            if (activeEventToken) {
                attachRsvpLiveListener(activeEventToken);
            }
            updateFlowRate();
            renderSavedEventsDropdown();
        }
    } catch (e) {
        console.warn("Error al restaurar sesión local:", e);
    }
}

function resetAppState() {
    if (dbRef) {
        dbRef.off();
        dbRef = null;
    }
    detachAllRsvpListeners();
    stopScanner();
    guestData = [];
    originalWorkbook = null;
    activeSheetName = "";
    originalColumnsOrder = [];
    checkinTimestamps = [];
    activeEventToken = "";
    activeEventOrgSecret = "";
    localStorage.removeItem("pro-offline-session-backup");
    
    dropZone.classList.remove("hidden");
    fileInfo.classList.add("hidden");
    fileStatusIndicator.classList.remove("loaded");
    fileStatusIndicator.innerHTML = `<span class="dot"></span> Sin archivo cargado`;
    
    searchInput.setAttribute("disabled", "true");
    searchInput.value = "";
    toggleCameraBtn.setAttribute("disabled", "true");
    downloadExcelBtn.setAttribute("disabled", "true");
    const openWalkinBtn = document.getElementById("open-walkin-modal-btn");
    if (openWalkinBtn) openWalkinBtn.setAttribute("disabled", "true");
    
    // Disable QR Gen PRO
    generateQrsBtn.setAttribute("disabled", "true");
    qrGenMsg.textContent = "Debes cargar la base de datos Excel primero para generar los códigos QR.";
    qrProgressContainer.classList.add("hidden");
    qrProgressLbl.classList.add("hidden");
    
    updateDashboard();
    
    guestTableBody.innerHTML = `
        <tr>
            <td colspan="6" class="table-empty">
                <i class="ti ti-file-excel-off"></i>
                Carga un archivo Excel para ver la lista de invitados.
            </td>
        </tr>
    `;
    
    toggleCameraBtn.innerHTML = `<i class="ti ti-camera"></i> Iniciar Escáner`;
    toggleCameraBtn.className = "btn-secondary";
    scannerOverlay.classList.add("hidden");
    
    resetResultDisplay();
}

/**
 * Auxiliar para obtener cuántos pases reales han ingresado de un invitado (soporta ingresos parciales)
 */
function getAttendedPassesCount(guest) {
    if (!guest.attendance || guest.attendance.trim() === "") return 0;
    const partialMatch = guest.attendance.match(/Parcial\s*\((\d+)\/(\d+)/i);
    if (partialMatch) {
        return parseInt(partialMatch[1], 10) || 1;
    }
    return guest.quantity || 1;
}

function updateDashboard() {
    const total = guestData.length;
    const attended = guestData.filter(g => g.attendance && g.attendance.toLowerCase().trim() !== "").length;
    const pending = total - attended;
    const percentage = total > 0 ? Math.round((attended / total) * 100) : 0;
    
    // Cálculo de personas / pases reales (sillas/platillos)
    const totalPasses = guestData.reduce((sum, g) => sum + (g.quantity || 1), 0);
    const attendedPasses = guestData.reduce((sum, g) => sum + getAttendedPassesCount(g), 0);
    const pendingPasses = Math.max(0, totalPasses - attendedPasses);

    statTotal.textContent = total;
    statAttended.textContent = attended;
    statPending.textContent = pending;

    const statTotalPassesEl = document.getElementById("stat-total-passes");
    const statAttendedPassesEl = document.getElementById("stat-attended-passes");
    const statPendingPassesEl = document.getElementById("stat-pending-passes");
    if (statTotalPassesEl) statTotalPassesEl.textContent = `${totalPasses} ${currentLang === 'en' ? 'passes' : 'pases'}`;
    if (statAttendedPassesEl) statAttendedPassesEl.textContent = `${attendedPasses} ${currentLang === 'en' ? 'people' : 'personas'}`;
    if (statPendingPassesEl) statPendingPassesEl.textContent = `${pendingPasses} ${currentLang === 'en' ? 'people' : 'personas'}`;
    
    progressFill.style.width = `${percentage}%`;
    progressPercentage.textContent = `${percentage}%`;
}

function renderGuestTable() {
    if (guestData.length === 0) return;
    
    const searchTerm = searchInput.value.toLowerCase().trim();
    
    let filteredList = guestData.filter(guest => {
        const matchesSearch = 
            guest.name.toLowerCase().includes(searchTerm) || 
            guest.id.toLowerCase().includes(searchTerm) || 
            (guest.table && guest.table.toLowerCase().includes(searchTerm)) ||
            (guest.phone && guest.phone.includes(searchTerm)) ||
            guest.qrValue.toLowerCase().includes(searchTerm);
            
        const isAttended = guest.attendance && guest.attendance.toLowerCase().trim() !== "";
        if (currentFilter === "attended") return matchesSearch && isAttended;
        if (currentFilter === "pending") return matchesSearch && !isAttended;
        return matchesSearch;
    });

    if (filteredList.length === 0) {
        guestTableBody.innerHTML = `
            <tr>
                <td colspan="7" class="table-empty">
                    <i class="ti ti-search-off"></i>
                    ${currentLang === 'en' ? 'No guests found.' : 'No se encontraron invitados.'}
                </td>
            </tr>
        `;
        return;
    }

    guestTableBody.innerHTML = filteredList.map(guest => {
        const hasAttended = guest.attendance && guest.attendance.toLowerCase().trim() !== "";
        const safeAtt = escapeHtml(guest.attendance);
        const encId = encodeURIComponent(String(guest.id));
        const safeId = escapeHtml(guest.id);
        const safeName = escapeHtml(guest.name);
        const safeQty = escapeHtml(guest.quantity);
        const safeTable = escapeHtml(guest.table);
        const safeQr = escapeHtml(guest.qrValue || guest.id);
        const safeDiet = escapeHtml(guest.restricciones);
        const safeConf = escapeHtml(guest.pasesConfirmados || guest.quantity);

        const statusBadge = hasAttended 
            ? `<span class="badge success"><i class="ti ti-check"></i> ${safeAtt}</span>` 
            : `<span class="badge pending">${currentLang === 'en' ? 'Pending' : 'Pendiente'}</span>`;
            
        const actionButton = hasAttended
            ? `<button class="btn-action btn-secondary" onclick="toggleAttendance(decodeURIComponent('${encId}'), true)"><i class="ti ti-rotate-clockwise"></i> ${currentLang === 'en' ? 'Revert' : 'Revertir'}</button>`
            : `<button class="btn-action btn-checkin" onclick="toggleAttendance(decodeURIComponent('${encId}'), false)"><i class="ti ti-circle-check"></i> ${currentLang === 'en' ? 'Check-in' : 'Registrar'}</button>`;

        const vipBadgeHtml = guest.isVip ? `<span class="vip-badge-tag"><i class="ti ti-crown"></i> VIP</span> ` : "";
        const tableBadgeHtml = (guest.table && guest.table !== "-") 
            ? `<span class="badge-vip-table"><i class="ti ti-armchair"></i> ${safeTable}</span>` 
            : `<span style="color:var(--text-secondary)">-</span>`;

        let rsvpMetaHtml = "";
        if (guest.rsvpStatus === "Confirmado") {
            rsvpMetaHtml += `<span style="display:inline-block;margin-top:3px;margin-right:6px;font-size:0.72rem;color:var(--success);font-weight:700;"><i class="ti ti-mail-check"></i> RSVP: ${safeConf} conf.</span>`;
        } else if (guest.rsvpStatus === "Declinado") {
            rsvpMetaHtml += `<span style="display:inline-block;margin-top:3px;margin-right:6px;font-size:0.72rem;color:var(--danger);font-weight:700;"><i class="ti ti-mail-x"></i> Declinó</span>`;
        }
        if (guest.restricciones && guest.restricciones !== "Sin restricciones") {
            rsvpMetaHtml += `<span style="display:inline-block;margin-top:3px;font-size:0.72rem;color:var(--accent);font-weight:600;"><i class="ti ti-tools-kitchen-2"></i> ${safeDiet}</span>`;
        }

        return `
            <tr>
                <td><strong>${safeId}</strong></td>
                <td>${vipBadgeHtml}<strong>${safeName}</strong>${rsvpMetaHtml ? `<div>${rsvpMetaHtml}</div>` : ""}</td>
                <td>${safeQty}</td>
                <td>${tableBadgeHtml}</td>
                <td><code>${safeQr}</code></td>
                <td>${statusBadge}</td>
                <td>
                    <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                        ${actionButton}
                        <button class="btn-whatsapp" title="Enviar pase por WhatsApp" onclick="sharePassWhatsApp(decodeURIComponent('${encId}'))"><i class="ti ti-brand-whatsapp"></i></button>
                        <button class="btn-qr-view" title="Ver / Descargar Código QR" onclick="openIndividualQrModal(decodeURIComponent('${encId}'))"><i class="ti ti-qrcode"></i></button>
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

function getCurrentDoorName() {
    const doorInput = document.getElementById("door-name-input");
    return (doorInput && doorInput.value.trim()) ? doorInput.value.trim() : "Puerta 1";
}

function toggleAttendance(id, revert = false) {
    const guest = guestData.find(g => g.id === id);
    if (!guest) return;

    if (revert) {
        const guestIndex = guestData.findIndex(g => g.id === id);
        guestData[guestIndex].attendance = "";
        guestData[guestIndex].door = "";
        guestData[guestIndex].rawRow["Asistencia"] = "";
        syncCheckInToFirebase(id, false, "", getCurrentDoorName(), "");
        saveLocalSession();
        updateDashboard();
        renderGuestTable();
        resetResultDisplay();
    } else {
        if (String(guest.rsvpStatus || "").toLowerCase() === "declinado") {
            displayDeclinedGuestWarning(guest);
            return;
        }
        processCheckIn(guest, getEffectiveGuestMaxPasses(guest), "Manual");
    }
}

function getEffectiveGuestMaxPasses(guest) {
    if (!guest) return 1;
    const assigned = Math.max(1, parseInt(guest.quantity, 10) || 1);
    if (String(guest.rsvpStatus || "").toLowerCase() === "confirmado") {
        const conf = parseInt(guest.pasesConfirmados, 10);
        if (!isNaN(conf) && conf > 0) return Math.min(assigned, conf);
    }
    return assigned;
}

function buildCombinedNotesAndDiet(guest) {
    if (!guest) return "";
    const parts = [];
    const diet = String(guest.restricciones || "").trim();
    if (diet && diet.toLowerCase() !== "sin restricciones") {
        parts.push(`Dieta/Alergias: ${diet}`);
    }
    const notes = String(guest.notes || "").trim();
    if (notes && notes !== diet) {
        parts.push(notes);
    }
    return parts.join(" • ");
}

function displayDeclinedGuestWarning(guest) {
    playSound("warning");
    const combinedNotes = buildCombinedNotesAndDiet(guest);
    displayResult(
        "warning",
        currentLang === "en" ? "⚠️ Guest Declined RSVP" : "⚠️ Invitado Declinó en RSVP",
        guest.name,
        guest.id,
        `0 confirmados (de ${guest.quantity} asignados)`,
        "RSVP: Declinado",
        guest.table,
        combinedNotes || "Este código marcó 'No asistiré'. Autoriza abajo solo si coordinación lo aprueba.",
        null
    );
    if (partialCheckinBox && partialButtonsGroup) {
        partialCheckinBox.classList.remove("hidden");
        let btns = "";
        const maxQ = Math.max(1, parseInt(guest.quantity, 10) || 1);
        const encId = encodeURIComponent(String(guest.id));
        for (let i = 1; i <= maxQ; i++) {
            btns += `<button class="partial-btn" onclick="forceCheckInDeclined(decodeURIComponent('${encId}'), ${i})">Autorizar ${i} pase${i > 1 ? "s" : ""}</button>`;
        }
        partialButtonsGroup.innerHTML = btns;
    }
}

function forceCheckInDeclined(id, qty) {
    const guest = guestData.find(g => g.id === id);
    if (!guest) return;
    processCheckIn(guest, qty, "Excepción RSVP");
}

function processCheckInById(id, qty) {
    const guest = guestData.find(g => g.id === id);
    if (guest) {
        processCheckIn(guest, qty, "Parcial");
    }
}

function processCheckIn(guest, qtyToCheckIn = null, source = "Escáner") {
    const guestIndex = guestData.findIndex(g => g.id === guest.id);
    if (guestIndex === -1) return;

    const effectiveMax = getEffectiveGuestMaxPasses(guest);
    const actualQty = qtyToCheckIn === null ? effectiveMax : qtyToCheckIn;
    const isFullCheckIn = actualQty >= effectiveMax;
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const doorName = getCurrentDoorName();

    let attendanceStr = "";
    if (isFullCheckIn && effectiveMax === guest.quantity && actualQty === guest.quantity) {
        attendanceStr = `Sí (${time})`;
    } else {
        attendanceStr = `Parcial (${actualQty}/${effectiveMax} conf. a las ${time})`;
    }

    guestData[guestIndex].attendance = attendanceStr;
    guestData[guestIndex].door = doorName;
    guestData[guestIndex].rawRow["Asistencia"] = attendanceStr;
    guestData[guestIndex].rawRow["Puerta"] = doorName;

    // Registrar métrica de tiempo para velocidad
    checkinTimestamps.push({
        time: Date.now(),
        qty: actualQty,
        hour: time.split(":")[0] + ":00"
    });
    updateFlowRate();

    // Sincronizar en tiempo real a Firebase y guardar respaldo local
    syncCheckInToFirebase(guest.id, true, time, `${doorName} (${source})`, attendanceStr);
    saveLocalSession();

    updateDashboard();
    renderGuestTable();

    const passesLabel = effectiveMax < guest.quantity
        ? `${actualQty}/${effectiveMax} confirmados (${guest.quantity} asig.)`
        : (isFullCheckIn ? String(actualQty) : `${actualQty}/${effectiveMax}`);

    // Mostrar tarjeta de resultado completa con dieta/alergias
    displayResult(
        guest.isVip ? 'vip' : 'success',
        guest.isVip ? (currentLang === 'en' ? '👑 Welcome VIP Guest!' : '👑 ¡Bienvenido Invitado VIP!') : (currentLang === 'en' ? 'Successful Check-in!' : '¡Registro Exitoso!'),
        guest.name,
        guest.id,
        passesLabel,
        attendanceStr,
        guest.table,
        buildCombinedNotesAndDiet(guest),
        guest
    );

    // Audio & Voz Concierge
    playSound(guest.isVip ? 'vip' : 'success');
    speakWelcome(guest, actualQty);
}

function setupSearchAndFilters() {
    searchInput.addEventListener("input", renderGuestTable);
    
    filterButtons.forEach(btn => {
        btn.addEventListener("click", () => {
            filterButtons.forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            currentFilter = btn.dataset.filter;
            renderGuestTable();
        });
    });
}

// Camera controls
function setupCameraOptions() {
    Html5Qrcode.getCameras().then(devices => {
        if (devices && devices.length) {
            cameraList = devices;
            cameraSelect.innerHTML = devices.map((device, idx) => 
                `<option value="${escapeHtml(device.id)}">${escapeHtml(device.label || `Cámara ${idx + 1}`)}</option>`
            ).join('');
            
            toggleCameraBtn.addEventListener("click", toggleScanner);
        } else {
            cameraSelect.innerHTML = `<option value="">Cámaras no disponibles</option>`;
        }
    }).catch(err => {
        console.error("Camera list error:", err);
        cameraSelect.innerHTML = `<option value="">Error de permisos</option>`;
    });
}

function toggleScanner() {
    if (isScannerActive) {
        stopScanner();
    } else {
        startScanner();
    }
}

function startScanner() {
    const cameraId = cameraSelect.value;
    if (!cameraId) {
        alert("Por favor selecciona una cámara.");
        return;
    }

    resetResultDisplay();
    isScannerActive = true;
    
    toggleCameraBtn.innerHTML = `<i class="ti ti-camera-off"></i> ${currentLang === 'en' ? 'Stop Scanner' : 'Detener Escáner'}`;
    toggleCameraBtn.className = "btn-secondary btn-danger-hover";
    scannerOverlay.classList.remove("hidden");

    html5QrScanner = new Html5Qrcode("qr-reader");
    html5QrScanner.start(
        cameraId, 
        {
            fps: 10,
            qrbox: (width, height) => {
                const size = Math.min(width, height) * 0.7;
                return { width: size, height: size };
            }
        },
        onQrCodeSuccess,
        onQrCodeError
    ).then(() => {
        // Detectar si el dispositivo y cámara soportan Linterna / Flash
        setTimeout(() => {
            const videoElem = document.querySelector("#qr-reader video");
            if (videoElem && videoElem.srcObject) {
                const tracks = videoElem.srcObject.getVideoTracks();
                if (tracks && tracks.length > 0) {
                    activeVideoTrack = tracks[0];
                    const caps = activeVideoTrack.getCapabilities ? activeVideoTrack.getCapabilities() : {};
                    if (caps.torch && torchBtn) {
                        torchBtn.classList.remove("hidden");
                    }
                }
            }
        }, 800);
    }).catch(err => {
        console.error(err);
        stopScanner();
        alert("No se pudo acceder a la cámara.");
    });
}

function stopScanner() {
    isScannerActive = false;
    toggleCameraBtn.innerHTML = `<i class="ti ti-camera"></i> ${currentLang === 'en' ? 'Start Scanner' : 'Iniciar Escáner'}`;
    toggleCameraBtn.className = "btn-secondary";
    scannerOverlay.classList.add("hidden");

    if (torchBtn) {
        torchBtn.classList.add("hidden");
        torchBtn.classList.remove("active");
        isTorchOn = false;
    }
    activeVideoTrack = null;

    if (html5QrScanner) {
        html5QrScanner.stop().then(() => {
            html5QrScanner = null;
        }).catch(err => console.error(err));
    }
}

function onQrCodeSuccess(decodedText) {
    let qrVal = decodedText.trim();
    const now = Date.now();

    // Cooldown anti-rebote (2.8 segundos para el mismo código QR)
    // Evita que la cámara a 10fps dispare "Asistencia Ya Registrada" 100ms después de un escaneo exitoso
    if (qrVal === lastScannedCode && (now - lastScannedTime) < 2800) {
        return;
    }
    lastScannedCode = qrVal;
    lastScannedTime = now;
    
    let guest = guestData.find(g => 
        (g.qrValue && g.qrValue.toLowerCase() === qrVal.toLowerCase()) || 
        g.id.toLowerCase() === qrVal.toLowerCase()
    );

    if (!guest) {
        try {
            const url = new URL(decodedText);
            const idParam = url.searchParams.get("id");
            if (idParam) {
                guest = guestData.find(g => g.id.toLowerCase() === idParam.toLowerCase().trim());
            }
        } catch(e) {}
    }

    if (!guest) {
        displayResult('danger', currentLang === 'en' ? 'Guest Not Found' : 'Invitado No Encontrado', `${currentLang === 'en' ? 'The QR code' : 'El código QR'} "${qrVal}" ${currentLang === 'en' ? 'is not registered.' : 'no está registrado.'}`, qrVal);
        playSound('error');
        return;
    }

    const hasAttended = guest.attendance && guest.attendance.toLowerCase().trim() !== "";
    if (hasAttended && !guest.attendance.includes("Parcial")) {
        displayResult('warning', currentLang === 'en' ? 'Already Checked-In' : 'Asistencia Ya Registrada', guest.name, guest.id, getEffectiveGuestMaxPasses(guest), guest.attendance, guest.table, buildCombinedNotesAndDiet(guest), guest);
        playSound('warning');
    } else if (!hasAttended && String(guest.rsvpStatus || "").toLowerCase() === "declinado") {
        displayDeclinedGuestWarning(guest);
    } else {
        processCheckIn(guest, getEffectiveGuestMaxPasses(guest), "Escáner");
    }
}

function onQrCodeError(errorMessage) {}

function resetResultDisplay() {
    resultCard.className = "card result-card";
    resultPlaceholder.classList.remove("hidden");
    resultDetails.classList.add("hidden");
}

function displayResult(type, title, name, id = "-", qty = "-", time = "-", table = "-", notes = "", guestObj = null) {
    resultPlaceholder.classList.add("hidden");
    resultDetails.classList.remove("hidden");
    resultCard.className = "card result-card " + type;
    
    resultTitle.textContent = title;
    resultName.textContent = name;
    resultId.textContent = id;
    resultQty.textContent = qty;
    resultTime.textContent = time;

    if (resultTable) resultTable.textContent = table || "-";
    
    if (resultNotesRow) {
        if (notes && notes.trim() !== "") {
            resultNotes.textContent = notes;
            resultNotesRow.classList.remove("hidden");
        } else {
            resultNotesRow.classList.add("hidden");
        }
    }

    if (resultVipBanner) {
        if (type === 'vip' || (guestObj && guestObj.isVip)) {
            resultVipBanner.classList.remove("hidden");
        } else {
            resultVipBanner.classList.add("hidden");
        }
    }

    if (partialCheckinBox && partialButtonsGroup) {
        const effMax = guestObj ? getEffectiveGuestMaxPasses(guestObj) : 1;
        if (guestObj && effMax > 1 && (!guestObj.attendance || guestObj.attendance.includes("Parcial"))) {
            partialCheckinBox.classList.remove("hidden");
            let btnsHtml = "";
            const encId = encodeURIComponent(String(guestObj.id));
            for (let i = 1; i < effMax; i++) {
                btnsHtml += `<button class="partial-btn" onclick="processCheckInById(decodeURIComponent('${encId}'), ${i})">${i} pase${i > 1 ? 's' : ''}</button>`;
            }
            partialButtonsGroup.innerHTML = btnsHtml;
        } else {
            partialCheckinBox.classList.add("hidden");
        }
    }

    resultStatusIconWrapper.className = "result-status-icon-wrapper";
    if (type === 'vip') {
        resultIcon.className = "ti ti-crown";
    } else if (type === 'success') {
        resultIcon.className = "ti ti-circle-check";
    } else if (type === 'warning') {
        resultIcon.className = "ti ti-alert-triangle";
    } else {
        resultIcon.className = "ti ti-circle-x";
    }
}

function exportUpdatedExcel() {
    if (guestData.length === 0) return;

    const exportColumns = [...originalColumnsOrder];
    ["Email", "RSVP", "PasesConfirmados", "Restricciones", "EnvioEstado", "Asistencia", "Puerta", "GuestToken", "EnlaceRSVP"].forEach(col => {
        if (!exportColumns.some(k => k.toLowerCase() === col.toLowerCase())) {
            exportColumns.push(col);
        }
    });

    const outputRows = guestData.map(guest => {
        const row = { ...guest.rawRow };
        const idKey = Object.keys(row).find(k => k.toLowerCase() === "id") || "ID";
        const nameKey = Object.keys(row).find(k => k.toLowerCase() === "invitado") || "Invitado";
        const qtyKey = Object.keys(row).find(k => k.toLowerCase() === "cantidad") || "Cantidad";
        const tableKey = Object.keys(row).find(k => k.toLowerCase() === "mesa") || "Mesa";
        const qrKey = Object.keys(row).find(k => k.toLowerCase() === "qr") || "QR";
        const emailKey = Object.keys(row).find(k => k.toLowerCase() === "email" || k.toLowerCase() === "correo") || "Email";
        const rsvpKey = Object.keys(row).find(k => k.toLowerCase() === "rsvp") || "RSVP";
        const confKey = Object.keys(row).find(k => k.toLowerCase() === "pasesconfirmados") || "PasesConfirmados";
        const dietKey = Object.keys(row).find(k => k.toLowerCase() === "restricciones") || "Restricciones";
        const sentKey = Object.keys(row).find(k => k.toLowerCase() === "envioestado") || "EnvioEstado";
        const attendanceKey = Object.keys(row).find(k => k.toLowerCase() === "asistencia") || "Asistencia";
        const doorKey = Object.keys(row).find(k => k.toLowerCase() === "puerta") || "Puerta";

        row[idKey] = sanitizeExcelCell(guest.id);
        row[nameKey] = sanitizeExcelCell(guest.name);
        row[qtyKey] = guest.quantity;
        if (guest.table && guest.table !== "-") row[tableKey] = sanitizeExcelCell(guest.table);
        row[qrKey] = sanitizeExcelCell(guest.qrValue || guest.id);
        row[emailKey] = sanitizeExcelCell(guest.email || "");
        row[rsvpKey] = sanitizeExcelCell(guest.rsvpStatus || "Pendiente");
        row[confKey] = guest.pasesConfirmados || "";
        row[dietKey] = sanitizeExcelCell(guest.restricciones || "");
        row[sentKey] = sanitizeExcelCell(guest.envioEstado || "Pendiente");
        row[attendanceKey] = sanitizeExcelCell(guest.attendance);
        row[doorKey] = sanitizeExcelCell(guest.door || "");
        row["GuestToken"] = sanitizeExcelCell(guest.guestToken || "");
        row["EnlaceRSVP"] = activeEventToken && guest.guestToken ? buildGuestRsvpUrl(activeEventToken, guest.guestToken) : "";
        Object.keys(row).forEach(k => { row[k] = sanitizeExcelCell(row[k]); });
        return row;
    });

    try {
        const newWorksheet = XLSX.utils.json_to_sheet(outputRows, { header: exportColumns });
        const newWorkbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(newWorkbook, newWorksheet, activeSheetName || "Invitados");
        XLSX.writeFile(newWorkbook, "Asistencia_y_RSVP_PRO.xlsx");
        playSound('success');
    } catch(err) {
        console.error(err);
        alert("Error al exportar.");
    }
}

// PRO FEATURE: QR Generator & Bulk ZIP Downloader (Soporta Pases VIP con Diseño o QRs simples)
async function generateBulkQrsZip() {
    if (guestData.length === 0) return;

    generateQrsBtn.setAttribute("disabled", "true");
    qrProgressContainer.classList.remove("hidden");
    qrProgressLbl.classList.remove("hidden");

    const zipModeSelect = document.getElementById("qr-zip-mode-select");
    const zipMode = zipModeSelect ? zipModeSelect.value : "vip-card";

    if (zipMode === "vip-card") {
        await ensureFontsLoaded();
    }

    const zip = new JSZip();
    let currentIdx = 0;
    const totalGuests = guestData.length;
    const offscreenCanvas = document.createElement("canvas");
    offscreenCanvas.width = 600;
    offscreenCanvas.height = 820;

    // Use intervals to prevent thread blocking so browser doesn't freeze
    const interval = setInterval(() => {
        if (currentIdx >= totalGuests) {
            clearInterval(interval);
            
            // Finalize and download ZIP
            qrGenMsg.textContent = "Empaquetando boletos en archivo ZIP...";
            zip.generateAsync({ type: "blob" }).then(function(content) {
                const link = document.createElement("a");
                link.href = URL.createObjectURL(content);
                link.download = zipMode === "vip-card" ? "pases_vip_evento.zip" : "boletos_qr_evento.zip";
                link.click();
                
                // Reset UI
                generateQrsBtn.removeAttribute("disabled");
                qrGenMsg.innerHTML = `<i class="ti ti-circle-check text-success"></i> ¡Descarga completa! Se generaron <strong>${totalGuests}</strong> ${zipMode === "vip-card" ? "Pases VIP Digitales" : "códigos QR"} en el archivo ZIP.`;
                qrProgressContainer.classList.add("hidden");
                qrProgressLbl.classList.add("hidden");
                playSound('success');
            }).catch(err => {
                console.error("ZIP Generation error:", err);
                alert("Error al generar el archivo ZIP.");
                generateQrsBtn.removeAttribute("disabled");
            });
            return;
        }

        // Process guest QR or VIP Card
        const guest = guestData[currentIdx];
        const qrContent = guest.qrValue || guest.id;
        
        try {
            let base64Data = "";
            const cleanName = guest.name.replace(/[^a-z0-9]/gi, '_');
            let filename = "";

            if (zipMode === "vip-card") {
                renderVipPassToCanvas(offscreenCanvas, guest);
                const dataUrl = offscreenCanvas.toDataURL("image/png");
                base64Data = dataUrl.split(',')[1];
                filename = `Pase_VIP_${guest.id}_${cleanName}.png`;
            } else {
                const qr = qrcode(0, 'H');
                qr.addData(qrContent);
                qr.make();
                const imgDataUri = qr.createDataURL(8, 2);
                base64Data = imgDataUri.split(',')[1];
                filename = `QR_${guest.id}_${cleanName}.png`;
            }
            
            zip.file(filename, base64Data, { base64: true });
        } catch(e) {
            console.error("Individual QR creation error:", e);
        }

        currentIdx++;
        
        // Update progress bar
        const progressPercent = Math.round((currentIdx / totalGuests) * 100);
        qrProgressFill.style.width = `${progressPercent}%`;
        qrProgressLbl.textContent = `Generando: ${currentIdx} / ${totalGuests}`;
    }, 25);
}

// PRO FEATURE: Multi-door Excel Merging
function setupMergeHandlers() {
    mergeDropZone.addEventListener("click", () => mergeFilesInput.click());
    
    mergeDropZone.addEventListener("dragover", (e) => {
        e.preventDefault();
        mergeDropZone.classList.add("dragover");
    });
    
    mergeDropZone.addEventListener("dragleave", () => {
        mergeDropZone.classList.remove("dragover");
    });
    
    mergeDropZone.addEventListener("drop", (e) => {
        e.preventDefault();
        mergeDropZone.classList.remove("dragover");
        if (e.dataTransfer.files.length) {
            handleMergeFilesSelection(e.dataTransfer.files);
        }
    });
    
    mergeFilesInput.addEventListener("change", (e) => {
        if (e.target.files.length) {
            handleMergeFilesSelection(e.target.files);
        }
    });

    processMergeBtn.addEventListener("click", processExcelMerging);
    
    resetMergeBtn.addEventListener("click", () => {
        mergeFilesData = [];
        mergedFilesListWrapper.classList.add("hidden");
        mergeDropZone.classList.remove("hidden");
        mergeFilesInput.value = "";
    });
}

function handleMergeFilesSelection(filesList) {
    let filesLoaded = 0;
    const totalFiles = filesList.length;
    mergeFilesData = [];
    mergedFilesList.innerHTML = "";

    Array.from(filesList).forEach(file => {
        const reader = new FileReader();
        reader.onload = function(e) {
            try {
                const data = new Uint8Array(e.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const sheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[sheetName];
                const rows = XLSX.utils.sheet_to_json(worksheet, { defval: "" });
                
                mergeFilesData.push({
                    fileName: file.name,
                    rows: rows,
                    sheetName: sheetName,
                    columnsOrder: Object.keys(rows[0] || {})
                });

                // Display file badge in UI list
                const sizeKB = Math.round(file.size / 1024);
                mergedFilesList.innerHTML += `
                    <li>
                        <span><i class="ti ti-file-check text-success"></i> <strong>${escapeHtml(file.name)}</strong> (${rows.length} filas)</span>
                        <span class="logo-file-name">${sizeKB} KB</span>
                    </li>
                `;

                filesLoaded++;
                if (filesLoaded === totalFiles) {
                    mergeDropZone.classList.add("hidden");
                    mergedFilesListWrapper.classList.remove("hidden");
                    playSound('success');
                }
            } catch(err) {
                console.error(err);
                alert(`Error al cargar el archivo: ${file.name}`);
            }
        };
        reader.readAsArrayBuffer(file);
    });
}

function processExcelMerging() {
    if (mergeFilesData.length < 2) {
        alert("Por favor carga al menos 2 archivos de Excel para realizar la fusión.");
        return;
    }

    try {
        // Use the first file loaded as the template base structure
        const baseFile = mergeFilesData[0];
        const mergedRows = JSON.parse(JSON.stringify(baseFile.rows)); // Deep copy
        
        // Find the keys/columns for ID and Assistance
        const firstRow = mergedRows[0] || {};
        const idKey = Object.keys(firstRow).find(k => k.toLowerCase() === "id") || "ID";
        const attendanceKey = Object.keys(firstRow).find(k => k.toLowerCase() === "asistencia") || "Asistencia";

        // Mapeamos todas las filas de los archivos secundarios indexándolas por su ID
        const logsMap = {}; // id -> list of assistance strings

        mergeFilesData.forEach(fileObj => {
            fileObj.rows.forEach(row => {
                const idVal = String(row[idKey] || "").trim();
                const attVal = String(row[attendanceKey] || "").trim();
                
                if (idVal && attVal && attVal.toLowerCase() !== "") {
                    if (!logsMap[idVal]) {
                        logsMap[idVal] = [];
                    }
                    logsMap[idVal].push(attVal);
                }
            });
        });

        // Fusionamos los datos de asistencia en nuestra lista base
        let updatedCount = 0;
        mergedRows.forEach(row => {
            const idVal = String(row[idKey] || "").trim();
            const originalAtt = String(row[attendanceKey] || "").trim();
            
            if (idVal && logsMap[idVal] && logsMap[idVal].length > 0) {
                // If template did not have attendance, or we found new logs
                // We pick the first attendance log we found (or earliest one)
                // Let's filter unique values
                const uniqueLogs = [...new Set(logsMap[idVal])];
                row[attendanceKey] = uniqueLogs.join(" | "); // Combine logs in case of double scan or pick first
                updatedCount++;
            } else {
                row[attendanceKey] = originalAtt; // Keep original (usually empty)
            }
        });

        // Write workbook and download
        const newWorksheet = XLSX.utils.json_to_sheet(mergedRows, { header: baseFile.columnsOrder });
        const newWorkbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(newWorkbook, newWorksheet, baseFile.sheetName);
        
        XLSX.writeFile(newWorkbook, "Reporte_FUSIONADO.xlsx");
        
        playSound('success');
        alert(`¡Fusión completa! Se consolidó la asistencia de ${updatedCount} invitados.`);
        
    } catch(err) {
        console.error("Merge execution error:", err);
        alert("Ocurrió un error inesperado al fusionar las bases de datos.");
    }
}

// ============================================================================
// NUEVAS MEJORAS DE ALTO IMPACTO (CONTROLES, IDIOMA, VOZ, WHATSAPP Y REPORTES)
// ============================================================================

function setupNewFeatureControls() {
    // 1. Inicializar Tema (☀️ Modo Día / 🌙 Modo Noche)
    if (isLightTheme) {
        document.body.classList.add("light-theme");
        if (themeIcon) themeIcon.className = "ti ti-moon";
        if (themeBtnText) themeBtnText.textContent = "Modo Noche";
    }

    if (themeToggleBtn) {
        themeToggleBtn.addEventListener("click", () => {
            isLightTheme = !isLightTheme;
            if (isLightTheme) {
                document.body.classList.add("light-theme");
                if (themeIcon) themeIcon.className = "ti ti-moon";
                if (themeBtnText) themeBtnText.textContent = currentLang === 'en' ? "Dark Mode" : "Modo Noche";
                localStorage.setItem("pro-theme", "light");
            } else {
                document.body.classList.remove("light-theme");
                if (themeIcon) themeIcon.className = "ti ti-sun";
                if (themeBtnText) themeBtnText.textContent = currentLang === 'en' ? "Sunlight Mode" : "Modo Día";
                localStorage.setItem("pro-theme", "dark");
            }
        });
    }

    // 2. Inicializar Voz de Bienvenida Concierge
    if (voiceBtnText) {
        voiceBtnText.textContent = isVoiceEnabled 
            ? (currentLang === 'en' ? "Voice: ON" : "Voz: Sí") 
            : (currentLang === 'en' ? "Voice: OFF" : "Voz: No");
    }
    if (voiceIcon) {
        voiceIcon.className = isVoiceEnabled ? "ti ti-volume" : "ti ti-volume-off";
    }

    if (voiceToggleBtn) {
        voiceToggleBtn.addEventListener("click", () => {
            isVoiceEnabled = !isVoiceEnabled;
            localStorage.setItem("pro-voice-enabled", isVoiceEnabled);
            if (voiceBtnText) {
                voiceBtnText.textContent = isVoiceEnabled 
                    ? (currentLang === 'en' ? "Voice: ON" : "Voz: Sí") 
                    : (currentLang === 'en' ? "Voice: OFF" : "Voz: No");
            }
            if (voiceIcon) {
                voiceIcon.className = isVoiceEnabled ? "ti ti-volume" : "ti ti-volume-off";
            }
        });
    }

    // 3. Inicializar Selector de Idioma (ES / EN)
    if (langBtnText) {
        langBtnText.textContent = currentLang === 'en' ? "ES" : "EN";
    }
    if (langToggleBtn) {
        langToggleBtn.addEventListener("click", () => {
            currentLang = currentLang === 'es' ? 'en' : 'es';
            localStorage.setItem("pro-lang", currentLang);
            if (langBtnText) {
                langBtnText.textContent = currentLang === 'en' ? "ES" : "EN";
            }
            applyLanguage();
        });
    }
    applyLanguage();

    // 4. Linterna / Flash
    if (torchBtn) {
        torchBtn.addEventListener("click", () => {
            if (!activeVideoTrack) return;
            try {
                isTorchOn = !isTorchOn;
                activeVideoTrack.applyConstraints({
                    advanced: [{ torch: isTorchOn }]
                }).then(() => {
                    if (isTorchOn) {
                        torchBtn.classList.add("active");
                        torchBtn.innerHTML = '<i class="ti ti-bolt-off"></i>';
                    } else {
                        torchBtn.classList.remove("active");
                        torchBtn.innerHTML = '<i class="ti ti-bolt"></i>';
                    }
                }).catch(err => {
                    console.warn("Torch constraint error:", err);
                });
            } catch(e) {
                console.warn("Torch failed:", e);
            }
        });
    }

    // 5. Modal Reporte Ejecutivo
    if (openReportBtn) {
        openReportBtn.addEventListener("click", openExecutiveReport);
    }
    if (closeRepModalBtn && executiveReportModal) {
        closeRepModalBtn.addEventListener("click", () => executiveReportModal.classList.add("hidden"));
    }
    if (printRepBtn) {
        printRepBtn.addEventListener("click", () => window.print());
    }

    // 6. Modal QR Individual
    if (closeIndivQrModalBtn && individualQrModal) {
        closeIndivQrModalBtn.addEventListener("click", () => individualQrModal.classList.add("hidden"));
    }

    // 7. Identificador de Puerta persistente
    const doorInput = document.getElementById("door-name-input");
    if (doorInput) {
        const savedDoor = localStorage.getItem("pro-door-name");
        if (savedDoor) doorInput.value = savedDoor;
        doorInput.addEventListener("input", () => {
            localStorage.setItem("pro-door-name", doorInput.value.trim() || "Puerta 1");
        });
    }

    // 8. Modal de Registro Rápido en Puerta (Walk-in Check-in)
    setupWalkInModal();
}

function setupWalkInModal() {
    const openWalkinBtn = document.getElementById("open-walkin-modal-btn");
    const walkinModal = document.getElementById("walkin-guest-modal");
    const closeWalkinBtn = document.getElementById("close-walkin-modal-btn");
    const cancelWalkinBtn = document.getElementById("cancel-walkin-btn");
    const saveWalkinBtn = document.getElementById("save-walkin-btn");

    if (!openWalkinBtn || !walkinModal) return;

    const closeModal = () => walkinModal.classList.add("hidden");
    openWalkinBtn.addEventListener("click", () => {
        document.getElementById("walkin-name-input").value = "";
        document.getElementById("walkin-qty-input").value = "1";
        document.getElementById("walkin-table-input").value = "";
        document.getElementById("walkin-vip-select").value = "No";
        document.getElementById("walkin-notes-input").value = "";
        walkinModal.classList.remove("hidden");
    });

    if (closeWalkinBtn) closeWalkinBtn.addEventListener("click", closeModal);
    if (cancelWalkinBtn) cancelWalkinBtn.addEventListener("click", closeModal);

    if (saveWalkinBtn) {
        saveWalkinBtn.addEventListener("click", () => {
            const nameVal = document.getElementById("walkin-name-input").value.trim();
            if (!nameVal) {
                alert("Por favor ingresa el nombre del invitado o familia.");
                return;
            }
            const qtyVal = Math.max(1, parseInt(document.getElementById("walkin-qty-input").value, 10) || 1);
            const tableVal = document.getElementById("walkin-table-input").value.trim() || "-";
            const vipVal = document.getElementById("walkin-vip-select").value;
            const notesVal = document.getElementById("walkin-notes-input").value.trim() || "Registrado en puerta";

            const newId = "EXT-" + (guestData.length + 1);
            const newQr = "WALKIN-" + (guestData.length + 1);

            const newGuest = {
                id: newId,
                name: nameVal,
                quantity: qtyVal,
                table: tableVal,
                isVip: vipVal === "VIP",
                phone: "",
                notes: notesVal,
                qrValue: newQr,
                attendance: "",
                door: getCurrentDoorName(),
                rawRow: {
                    "ID": newId,
                    "Invitado": nameVal,
                    "Cantidad": qtyVal,
                    "Mesa": tableVal,
                    "VIP": vipVal,
                    "Teléfono": "",
                    "Notas": notesVal,
                    "QR": newQr,
                    "Asistencia": ""
                }
            };

            guestData.unshift(newGuest);
            closeModal();
            processCheckIn(newGuest, qtyVal, "En Puerta");
        });
    }
}

function applyLanguage() {
    const langData = i18n[currentLang] || i18n.es;
    
    document.querySelectorAll("[data-i18n]").forEach(el => {
        const key = el.getAttribute("data-i18n");
        if (langData[key]) {
            el.textContent = langData[key];
        }
    });

    if (searchInput) {
        searchInput.placeholder = currentLang === 'en' 
            ? "Search by name, ID, table..." 
            : "Buscar por nombre, ID, mesa...";
    }

    if (themeBtnText) {
        themeBtnText.textContent = isLightTheme 
            ? (currentLang === 'en' ? "Dark Mode" : "Modo Noche") 
            : (currentLang === 'en' ? "Sunlight Mode" : "Modo Día");
    }

    if (voiceBtnText) {
        voiceBtnText.textContent = isVoiceEnabled 
            ? (currentLang === 'en' ? "Voice: ON" : "Voz: Sí") 
            : (currentLang === 'en' ? "Voice: OFF" : "Voz: No");
    }

    updateDashboard();
    renderGuestTable();
}

function speakWelcome(guest, qty) {
    if (!isVoiceEnabled || !('speechSynthesis' in window)) return;
    try {
        window.speechSynthesis.cancel();
        
        let text = "";
        const tableText = (guest.table && guest.table !== "-") 
            ? (currentLang === 'en' ? `, Table ${guest.table}` : `, Mesa ${guest.table}`) 
            : "";
        const passesText = (qty && qty > 1) 
            ? (currentLang === 'en' ? `, ${qty} guests` : `, ${qty} personas`) 
            : "";

        if (currentLang === 'en') {
            if (guest.isVip) {
                text = `Welcome ${guest.name}, VIP guest!${tableText}`;
            } else {
                text = `Welcome ${guest.name}!${tableText}${passesText}`;
            }
        } else {
            if (guest.isVip) {
                text = `¡Bienvenido ${guest.name}, invitado de honor!${tableText}`;
            } else {
                text = `¡Bienvenido ${guest.name}!${tableText}${passesText}`;
            }
        }

        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.0;
        utterance.pitch = 1.0;
        utterance.lang = currentLang === 'en' ? 'en-US' : 'es-MX';
        window.speechSynthesis.speak(utterance);
    } catch(e) {
        console.warn("TTS error:", e);
    }
}

function sharePassWhatsApp(guestId) {
    const guest = guestData.find(g => g.id === guestId);
    if (!guest) return;
    
    const eventName = appTitleDisplay ? appTitleDisplay.textContent : "AccesoQR PRO";
    const tableInfo = (guest.table && guest.table !== "-") ? `\n📍 Mesa: *${guest.table}*` : "";
    const passesInfo = `\n🎟️ Pases válidos: *${guest.quantity}*`;
    const vipInfo = guest.isVip ? `\n👑 Categoría: *INVITADO VIP*` : "";
    const codeInfo = `\n🔑 Código de acceso: *${guest.qrValue || guest.id}*`;
    
    let text = `¡Hola *${guest.name}*! ✨\nTe compartimos tu pase de acceso oficial para *${eventName}*:${vipInfo}${passesInfo}${tableInfo}${codeInfo}\n\nPresenta tu código QR en la recepción del evento para tu acceso rápido. ¡Te esperamos!`;
    
    let cleanPhone = (guest.phone || "").replace(/\D/g, "");
    let waUrl = "";
    if (cleanPhone.length >= 10) {
        if (cleanPhone.length === 10) cleanPhone = "52" + cleanPhone;
        waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
    } else {
        waUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
    }
    
    window.open(waUrl, "_blank");
}

/**
 * Garantiza que las fuentes 'Lora' y 'Urbanist' estén cargadas antes de dibujar en Canvas
 */
async function ensureFontsLoaded() {
    if (document.fonts && document.fonts.load) {
        try {
            await Promise.all([
                document.fonts.load("bold 18px Urbanist"),
                document.fonts.load("700 28px Lora"),
                document.fonts.load("700 30px Lora"),
                document.fonts.load("800 20px Urbanist")
            ]);
        } catch (e) {
            // Silencioso en modo offline
        }
    }
}

/**
 * Renderiza un Pase VIP Digital elegante con diseño en un elemento <canvas> (600x820)
 */
function renderVipPassToCanvas(canvas, guest) {
    if (!canvas || !guest) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;

    const paletteKey = localStorage.getItem("pro-event-palette");
    const palette = (paletteKey && EVENT_PALETTES[paletteKey]) ? EVENT_PALETTES[paletteKey] : null;
    const accentColor = normalizeHex(localStorage.getItem("pro-accent-color") || (palette ? palette.accent : "#DE6443"));
    const secondaryColor = palette ? palette.secondary : adjustHexBrightness(accentColor, 20);
    const deepColor = adjustHexBrightness(accentColor, -25);
    const bgStart = palette ? palette.bgMain : "#1A1412";
    const bgEnd = palette ? palette.bgCard : "#271E1C";
    const eventTitle = (appTitleDisplay && appTitleDisplay.textContent) ? appTitleDisplay.textContent : "QR Event Check-In PRO";

    ctx.clearRect(0, 0, w, h);

    // 1. Fondo principal acorde a la paleta del evento
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, bgStart);
    bgGrad.addColorStop(1, bgEnd);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // 2. Franja superior decorativa dinámica
    const topGrad = ctx.createLinearGradient(0, 0, w, 0);
    topGrad.addColorStop(0, deepColor);
    topGrad.addColorStop(0.5, accentColor);
    topGrad.addColorStop(1, secondaryColor);
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, w, 16);

    // 3. Marco interior refinado con filete de autor
    ctx.strokeStyle = guest.isVip ? accentColor : "rgba(212, 197, 188, 0.2)";
    ctx.lineWidth = 2;
    ctx.strokeRect(22, 32, w - 44, h - 54);

    // 4. Etiqueta superior del pase
    ctx.fillStyle = guest.isVip ? accentColor : "#D4C5BC";
    ctx.font = "bold 18px 'Urbanist', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(guest.isVip ? "★ PASE DE ACCESO VIP ★" : "PASE DE ACCESO PERSONAL", w / 2, 76);

    // 5. Nombre del Evento
    ctx.fillStyle = "#F5EDE6";
    ctx.font = "700 28px 'Lora', serif";
    ctx.fillText(eventTitle.length > 32 ? eventTitle.substring(0, 32) + "..." : eventTitle, w / 2, 118);

    // Línea divisoria punteada tipo boleto
    ctx.save();
    ctx.setLineDash([8, 6]);
    ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
    ctx.beginPath();
    ctx.moveTo(45, 145);
    ctx.lineTo(w - 45, 145);
    ctx.stroke();
    ctx.restore();

    // 6. Recuadro blanco para el código QR de alto contraste
    const qrBoxSize = 310;
    const qrBoxX = (w - qrBoxSize) / 2;
    const qrBoxY = 175;

    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    if (ctx.roundRect) {
        ctx.roundRect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 18);
    } else {
        ctx.rect(qrBoxX, qrBoxY, qrBoxSize, qrBoxSize);
    }
    ctx.fill();

    // Dibujar módulos del QR directamente en el Canvas (100% síncrono y nítido)
    try {
        const qr = qrcode(0, 'H');
        qr.addData(guest.qrValue || guest.id);
        qr.make();
        const moduleCount = qr.getModuleCount();
        const padding = 24;
        const availSize = qrBoxSize - (padding * 2);
        const tileW = availSize / moduleCount;

        ctx.fillStyle = "#0F172A";
        for (let r = 0; r < moduleCount; r++) {
            for (let c = 0; c < moduleCount; c++) {
                if (qr.isDark(r, c)) {
                    const x = qrBoxX + padding + (c * tileW);
                    const y = qrBoxY + padding + (r * tileW);
                    ctx.fillRect(Math.floor(x), Math.floor(y), Math.ceil(tileW), Math.ceil(tileW));
                }
            }
        }
    } catch (e) {
        console.error("Error dibujando QR en canvas:", e);
    }

    // 7. Nombre del Invitado
    ctx.fillStyle = "#A89890";
    ctx.font = "600 15px 'Urbanist', sans-serif";
    ctx.fillText("INVITADO / FAMILIA", w / 2, 530);

    ctx.fillStyle = "#F5EDE6";
    ctx.font = "700 30px 'Lora', serif";
    const displayName = guest.name.length > 28 ? guest.name.substring(0, 28) + "..." : guest.name;
    ctx.fillText(displayName, w / 2, 568);

    // 8. Cajas de Metadatos (Pases, Mesa, Código ID)
    const boxY = 605;
    const boxH = 95;
    const boxW = 155;
    const gap = 16;
    const startX = (w - (boxW * 3 + gap * 2)) / 2;

    const metaItems = [
        { label: "PASES VÁLIDOS", val: `${guest.quantity} ${guest.quantity > 1 ? 'Personas' : 'Persona'}` },
        { label: "MESA / ZONA", val: (guest.table && guest.table !== "-") ? guest.table : "General" },
        { label: "CÓDIGO ID", val: guest.qrValue || guest.id }
    ];

    metaItems.forEach((item, idx) => {
        const bx = startX + idx * (boxW + gap);
        ctx.fillStyle = "rgba(255, 255, 255, 0.05)";
        ctx.beginPath();
        if (ctx.roundRect) {
            ctx.roundRect(bx, boxY, boxW, boxH, 12);
        } else {
            ctx.rect(bx, boxY, boxW, boxH);
        }
        ctx.fill();

        ctx.fillStyle = "#D4C5BC";
        ctx.font = "bold 12px 'Urbanist', sans-serif";
        ctx.fillText(item.label, bx + boxW / 2, boxY + 32);

        ctx.fillStyle = guest.isVip && idx === 1 ? accentColor : "#F5EDE6";
        ctx.font = "800 20px 'Urbanist', sans-serif";
        const shortVal = String(item.val).length > 13 ? String(item.val).substring(0, 13) : String(item.val);
        ctx.fillText(shortVal, bx + boxW / 2, boxY + 66);
    });

    // 9. Pie del boleto
    ctx.fillStyle = "#A89890";
    ctx.font = "500 14px 'Urbanist', sans-serif";
    ctx.fillText("Presenta este pase digital en la entrada con el brillo de tu pantalla al máximo.", w / 2, 755);
}

async function openIndividualQrModal(guestId) {
    const guest = guestData.find(g => g.id === guestId);
    if (!guest) return;

    activeVipModalGuest = guest;
    indivGuestName.textContent = guest.name;
    indivGuestId.textContent = guest.id;
    indivGuestQty.textContent = guest.quantity;
    indivGuestTable.textContent = guest.table || "-";

    await ensureFontsLoaded();

    const vipCanvas = document.getElementById("vip-pass-canvas");
    if (vipCanvas) {
        renderVipPassToCanvas(vipCanvas, guest);
    }

    indivWaBtn.onclick = () => sharePassWhatsApp(guest.id);
    indivDownloadBtn.onclick = () => downloadIndividualQrImage(guest);

    individualQrModal.classList.remove("hidden");
}

function downloadIndividualQrImage(guest) {
    const vipCanvas = document.getElementById("vip-pass-canvas");
    if (!vipCanvas) return;
    const a = document.createElement("a");
    a.href = vipCanvas.toDataURL("image/png");
    a.download = `Pase_VIP_${guest.id}_${guest.name.replace(/\s+/g, '_')}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

function updateFlowRate() {
    const fiveMinutesAgo = Date.now() - (5 * 60 * 1000);
    const recentCheckins = checkinTimestamps.filter(c => c.time >= fiveMinutesAgo);
    const totalRecentGuests = recentCheckins.reduce((acc, curr) => acc + (curr.qty || 1), 0);
    const ratePerMin = Math.round((totalRecentGuests / 5) * 10) / 10;
    
    if (flowRateText) {
        flowRateText.textContent = `Flujo: ${ratePerMin} pers/min`;
    }
}

function openExecutiveReport() {
    const total = guestData.length;
    const attended = guestData.filter(g => g.attendance && g.attendance.toLowerCase().trim() !== "").length;
    const pending = total - attended;
    const percentage = total > 0 ? Math.round((attended / total) * 100) : 0;

    const totalPasses = guestData.reduce((sum, g) => sum + (g.quantity || 1), 0);
    const attendedPasses = guestData.reduce((sum, g) => sum + getAttendedPassesCount(g), 0);
    const pendingPasses = Math.max(0, totalPasses - attendedPasses);

    repEventTitle.textContent = "Evento: " + (appTitleDisplay ? appTitleDisplay.textContent : "AccesoQR PRO");
    repTotalGuests.innerHTML = `${total} <small style="display:block;font-size:0.7rem;font-weight:500;opacity:0.8;">(${totalPasses} pases)</small>`;
    repTotalAttended.innerHTML = `${attended} <small style="display:block;font-size:0.7rem;font-weight:500;opacity:0.8;">(${attendedPasses} pers.)</small>`;
    repTotalPending.innerHTML = `${pending} <small style="display:block;font-size:0.7rem;font-weight:500;opacity:0.8;">(${pendingPasses} pers.)</small>`;
    repPercentage.textContent = `${percentage}%`;

    // Calcular hora pico
    const hourCounts = {};
    checkinTimestamps.forEach(item => {
        if (item.hour) {
            hourCounts[item.hour] = (hourCounts[item.hour] || 0) + (item.qty || 1);
        }
    });

    let peakHour = "--:--";
    let peakCount = 0;
    Object.keys(hourCounts).forEach(h => {
        if (hourCounts[h] > peakCount) {
            peakCount = hourCounts[h];
            peakHour = h;
        }
    });

    repPeakHour.textContent = peakHour !== "--:--" ? peakHour : (attended > 0 ? "Registro continuo" : "--:--");
    repPeakRate.textContent = `${peakCount > 0 ? peakCount : attendedPasses} asistentes`;

    // Desglose por mesas (soportando entradas parciales reales)
    const tableStats = {};
    guestData.forEach(g => {
        const t = (g.table && g.table !== "-") ? g.table : "Sin Mesa";
        if (!tableStats[t]) {
            tableStats[t] = { total: 0, attended: 0 };
        }
        tableStats[t].total += (g.quantity || 1);
        tableStats[t].attended += getAttendedPassesCount(g);
    });

    const tablesHtml = Object.keys(tableStats).map(t => {
        const item = tableStats[t];
        const pct = item.total > 0 ? Math.round((item.attended / item.total) * 100) : 0;
        return `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.08);">
                <span><strong>${escapeHtml(t)}</strong></span>
                <span>${item.attended} / ${item.total} pases (${pct}%)</span>
            </div>
        `;
    }).join("");

    repTablesBreakdown.innerHTML = tablesHtml || `<span style="color:var(--text-secondary)">No hay datos de mesas cargados.</span>`;

    // Desglose de Catering y Restricciones Alimenticias (RSVP)
    const repCateringSummary = document.getElementById("rep-catering-summary");
    const repCateringBreakdown = document.getElementById("rep-catering-breakdown");
    if (repCateringSummary && repCateringBreakdown) {
        const confGuests = guestData.filter(g => g.rsvpStatus === "Confirmado");
        const declGuests = guestData.filter(g => g.rsvpStatus === "Declinado");
        const confPlates = confGuests.reduce((sum, g) => sum + (parseInt(g.pasesConfirmados, 10) || g.quantity || 1), 0);

        const dietCounts = {};
        const dietRows = [];
        guestData.forEach(g => {
            const rawDiet = String(g.restricciones || "").trim();
            if (rawDiet && rawDiet.toLowerCase() !== "sin restricciones") {
                rawDiet.split(/[,—;]/).map(s => s.trim()).filter(Boolean).forEach(tag => {
                    dietCounts[tag] = (dietCounts[tag] || 0) + 1;
                });
                dietRows.push(`
                    <div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,0.08);">
                        <span><strong>${escapeHtml(g.name)}</strong> <small style="color:var(--text-secondary);">(${escapeHtml(g.table || "Sin Mesa")})</small></span>
                        <span style="color:var(--accent);font-weight:600;text-align:right;">${escapeHtml(rawDiet)}</span>
                    </div>
                `);
            }
        });

        const tagsSummary = Object.entries(dietCounts).map(([k, v]) => `<strong>${escapeHtml(k)}:</strong> ${v}`).join(" • ");
        repCateringSummary.innerHTML =
            `RSVP Confirmados: <strong style="color:var(--success);">${confGuests.length}</strong> (${confPlates} platillos) • Declinados: <strong style="color:var(--danger);">${declGuests.length}</strong>` +
            (tagsSummary ? `<br>Totales de dieta: ${tagsSummary}` : "");
        repCateringBreakdown.innerHTML = dietRows.length
            ? dietRows.join("")
            : `<span style="color:var(--text-secondary);">Sin restricciones alimenticias registradas aún.</span>`;
    }

    executiveReportModal.classList.remove("hidden");
}

// ============================================================================
// MÓDULO v9.0: PORTAL RSVP + ENVÍO AUTOMATIZADO + GESTOR MULTI-EVENTO
// ============================================================================

function generateSecureToken(length = 10) {
    const chars = "abcdefghjkmnpqrstuvwxyz23456789";
    let res = "";
    if (typeof window !== "undefined" && window.crypto && window.crypto.getRandomValues) {
        const arr = new Uint32Array(length);
        window.crypto.getRandomValues(arr);
        for (let i = 0; i < length; i++) {
            res += chars.charAt(arr[i] % chars.length);
        }
        return res;
    }
    for (let i = 0; i < length; i++) {
        res += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return res;
}

function buildGuestRsvpUrl(evtToken, gstToken) {
    const base = window.location.origin.startsWith("http")
        ? window.location.href.substring(0, window.location.href.lastIndexOf("/") + 1)
        : "https://sdbernalg004-netizen.github.io/Asistencia-Fiestas-PRO/";
    return `${base}rsvp.html?e=${encodeURIComponent(evtToken)}&g=${encodeURIComponent(gstToken)}`;
}

function setupRsvpAndMultiEventControls() {
    const publishBtn = document.getElementById("publish-rsvp-btn");
    const sendEmailBtn = document.getElementById("send-rsvp-emails-btn");
    const sendRemindersBtn = document.getElementById("send-rsvp-reminders-btn");
    const openWaQueueBtn = document.getElementById("open-wa-queue-btn");
    const exportLinksBtn = document.getElementById("copy-rsvp-links-csv-btn");
    const closeWaQueueBtn = document.getElementById("close-wa-queue-btn");
    const waQueueModal = document.getElementById("wa-queue-modal");
    const savedEventsSelect = document.getElementById("saved-events-select");

    if (publishBtn) publishBtn.addEventListener("click", publishEventForRsvp);
    if (sendEmailBtn) sendEmailBtn.addEventListener("click", () => sendRsvpEmailsBatch(false));
    if (sendRemindersBtn) sendRemindersBtn.addEventListener("click", () => sendRsvpEmailsBatch(true));
    if (openWaQueueBtn) openWaQueueBtn.addEventListener("click", openWaQueueModal);
    if (exportLinksBtn) exportLinksBtn.addEventListener("click", exportUpdatedExcel);
    if (closeWaQueueBtn && waQueueModal) {
        closeWaQueueBtn.addEventListener("click", () => waQueueModal.classList.add("hidden"));
    }
    if (savedEventsSelect) {
        savedEventsSelect.addEventListener("change", (e) => {
            if (e.target.value) loadSavedEventById(e.target.value);
        });
    }
    renderSavedEventsDropdown();
}

function refreshRsvpUiState() {
    const publishMsg = document.getElementById("rsvp-publish-msg");
    const statsBox = document.getElementById("rsvp-stats-summary");
    const sendEmailBtn = document.getElementById("send-rsvp-emails-btn");
    const sendRemindersBtn = document.getElementById("send-rsvp-reminders-btn");
    const openWaQueueBtn = document.getElementById("open-wa-queue-btn");
    const exportLinksBtn = document.getElementById("copy-rsvp-links-csv-btn");

    if (!publishMsg) return;
    if (!activeEventToken || guestData.length === 0) {
        if (statsBox) statsBox.classList.add("hidden");
        if (sendEmailBtn) sendEmailBtn.setAttribute("disabled", "true");
        if (sendRemindersBtn) sendRemindersBtn.setAttribute("disabled", "true");
        if (openWaQueueBtn) openWaQueueBtn.setAttribute("disabled", "true");
        if (exportLinksBtn) exportLinksBtn.setAttribute("disabled", "true");
        return;
    }

    const yesCnt = guestData.filter(g => g.rsvpStatus === "Confirmado").length;
    const noCnt = guestData.filter(g => g.rsvpStatus === "Declinado").length;
    const pendingCnt = guestData.length - yesCnt - noCnt;
    const dietCnt = guestData.filter(g => g.restricciones && g.restricciones.toLowerCase() !== "sin restricciones").length;

    const elYes = document.getElementById("rsvp-cnt-yes");
    const elNo = document.getElementById("rsvp-cnt-no");
    const elPend = document.getElementById("rsvp-cnt-pending");
    const elDiet = document.getElementById("rsvp-cnt-diet");
    if (elYes) elYes.textContent = String(yesCnt);
    if (elNo) elNo.textContent = String(noCnt);
    if (elPend) elPend.textContent = String(pendingCnt);
    if (elDiet) elDiet.textContent = String(dietCnt);

    const deadlineInput = document.getElementById("rsvp-deadline-input");
    const deadlineTag = (deadlineInput && deadlineInput.value) ? ` • Cierre RSVP: <strong>${escapeHtml(deadlineInput.value)}</strong>` : "";
    publishMsg.innerHTML = `<i class="ti ti-circle-check text-success"></i> <strong>Portal RSVP Activo</strong> (ID: <code>${escapeHtml(activeEventToken)}</code>)${deadlineTag} — Merge seguro y escucha en tiempo real activos.`;
    if (statsBox) statsBox.classList.remove("hidden");
    if (sendEmailBtn) sendEmailBtn.removeAttribute("disabled");
    if (sendRemindersBtn) sendRemindersBtn.removeAttribute("disabled");
    if (openWaQueueBtn) openWaQueueBtn.removeAttribute("disabled");
    if (exportLinksBtn) exportLinksBtn.removeAttribute("disabled");
}

async function publishEventForRsvp() {
    if (!isFirebaseActive) {
        alert("Firebase no está disponible para publicar el portal RSVP.");
        return;
    }
    if (!guestData.length) {
        alert("Primero carga tu lista de invitados en Excel.");
        return;
    }

    const btn = document.getElementById("publish-rsvp-btn");
    if (btn) {
        btn.setAttribute("disabled", "true");
        btn.innerHTML = '<i class="ti ti-loader-2"></i> Sincronizando sin perder respuestas...';
    }

    try {
        if (!activeEventToken) {
            activeEventToken = "evt_" + generateSecureToken(12);
        }
        if (!activeEventOrgSecret) {
            activeEventOrgSecret = generateSecureToken(24);
        }

        const rsvpDateInput = document.getElementById("rsvp-event-date-input");
        const rsvpLocationInput = document.getElementById("rsvp-event-location-input");
        const rsvpDeadlineInput = document.getElementById("rsvp-deadline-input");

        const metaPayload = {
            title: (appTitleDisplay && appTitleDisplay.textContent) ? appTitleDisplay.textContent : "Evento Especial",
            date: rsvpDateInput ? rsvpDateInput.value.trim() : "",
            location: rsvpLocationInput ? rsvpLocationInput.value.trim() : "",
            deadline: rsvpDeadlineInput ? rsvpDeadlineInput.value.trim() : "",
            palette: localStorage.getItem("pro-event-palette") || "terracotta",
            accentColor: localStorage.getItem("pro-accent-color") || "#DE6443",
            logo: localStorage.getItem("pro-app-logo") || "",
            updatedAt: Date.now()
        };

        const db = firebase.database();
        try { await db.ref(`rsvp_secrets/${activeEventToken}`).set(activeEventOrgSecret); } catch (e) {}
        try { await db.ref(`rsvp_org_sessions/${activeEventToken}`).set({ secret: activeEventOrgSecret, expiresAt: Date.now() + 60000 }); } catch (e) {}
        await db.ref(`rsvp_publico/${activeEventToken}/meta`).set(metaPayload);

        // Merge seguro por invitado: jamás sobrescribe confirmaciones existentes en la nube
        const batchSize = 25;
        for (let i = 0; i < guestData.length; i += batchSize) {
            const slice = guestData.slice(i, i + batchSize);
            await Promise.all(slice.map(async (g) => {
                if (!g.guestToken) g.guestToken = generateSecureToken(12);
                const guestRef = db.ref(`rsvp_publico/${activeEventToken}/invitados/${g.guestToken}`);
                let existing = null;
                try {
                    const snap = await guestRef.once("value");
                    existing = snap.val();
                } catch (e) {}

                const hasRemoteResponse = existing && (existing.rsvpStatus === "Confirmado" || existing.rsvpStatus === "Declinado");
                if (hasRemoteResponse) {
                    g.rsvpStatus = existing.rsvpStatus;
                    g.pasesConfirmados = parseInt(existing.pasesConfirmados, 10) || 0;
                    g.restricciones = existing.restriccionResumen || (Array.isArray(existing.restricciones) ? existing.restricciones.join(", ") : g.restricciones);
                }

                const mergedGuest = {
                    id: g.id,
                    name: g.name,
                    quantity: g.quantity || 1,
                    table: g.table || "-",
                    isVip: Boolean(g.isVip),
                    email: g.email || (existing && existing.email ? existing.email : ""),
                    qrValue: g.qrValue || g.id,
                    rsvpStatus: hasRemoteResponse ? existing.rsvpStatus : (g.rsvpStatus || "Pendiente"),
                    pasesConfirmados: hasRemoteResponse ? (parseInt(existing.pasesConfirmados, 10) || 0) : (g.pasesConfirmados || 0),
                    restricciones: hasRemoteResponse && Array.isArray(existing.restricciones) ? existing.restricciones : [],
                    notasDieta: hasRemoteResponse && existing.notasDieta ? existing.notasDieta : "",
                    restriccionResumen: hasRemoteResponse ? (existing.restriccionResumen || "") : (g.restricciones || ""),
                    updatedAt: hasRemoteResponse && existing.updatedAt ? existing.updatedAt : Date.now()
                };
                await guestRef.set(mergedGuest);
            }));
        }

        attachRsvpLiveListener(activeEventToken);
        saveLocalSession();
        renderGuestTable();
        refreshRsvpUiState();
        playSound("success");
        alert(`¡Portal RSVP publicado y sincronizado con éxito!\n\nLas respuestas existentes fueron preservadas. Ya puedes enviar invitaciones o recordatorios automáticos.`);
    } catch (err) {
        console.error("Error publicando RSVP:", err);
        alert("Error al publicar el evento en la nube. Verifica tu conexión a internet.");
    } finally {
        if (isFirebaseActive && activeEventToken && activeEventOrgSecret) {
            try {
                await firebase.database().ref(`rsvp_org_sessions/${activeEventToken}`).set({
                    secret: activeEventOrgSecret,
                    expiresAt: 0
                });
            } catch (e) {}
        }
        if (btn) {
            btn.removeAttribute("disabled");
            btn.innerHTML = '<i class="ti ti-cloud-upload"></i> Publicar / Sincronizar Portal RSVP Seguro';
        }
    }
}

function detachAllRsvpListeners() {
    if (rsvpDbRef) {
        rsvpDbRef.off();
        rsvpDbRef = null;
    }
    if (Array.isArray(rsvpGuestRefs) && rsvpGuestRefs.length > 0) {
        rsvpGuestRefs.forEach(ref => {
            try { ref.off(); } catch (e) {}
        });
        rsvpGuestRefs = [];
    }
}

function attachRsvpLiveListener(evtToken) {
    if (!isFirebaseActive || !evtToken) return;
    detachAllRsvpListeners();
    const db = firebase.database();

    // Escucha multiplexada por token individual (compatible con reglas de seguridad que bloquean listado masivo)
    let debounceTimer = null;
    guestData.forEach(g => {
        if (!g.guestToken) return;
        const ref = db.ref(`rsvp_publico/${evtToken}/invitados/${g.guestToken}`);
        rsvpGuestRefs.push(ref);
        ref.on("value", (snap) => {
            const remote = snap.val();
            if (!remote) return;
            const newStatus = remote.rsvpStatus || "Pendiente";
            const newConf = parseInt(remote.pasesConfirmados, 10) || 0;
            const newDiet = remote.restriccionResumen || (Array.isArray(remote.restricciones) ? remote.restricciones.join(", ") : "");
            if (g.rsvpStatus !== newStatus || g.pasesConfirmados !== newConf || g.restricciones !== newDiet) {
                g.rsvpStatus = newStatus;
                g.pasesConfirmados = newConf;
                g.restricciones = newDiet;
                if (remote.email && !g.email) g.email = remote.email;
                clearTimeout(debounceTimer);
                debounceTimer = setTimeout(() => {
                    saveLocalSession();
                    renderGuestTable();
                    refreshRsvpUiState();
                }, 180);
            }
        });
    });
}

async function sendRsvpEmailsBatch(isReminderMode = false) {
    if (!activeEventToken) {
        alert("Primero publica el evento para RSVP.");
        return;
    }
    const key = secureGetKey("pro-active-license-key");
    const deviceId = secureGetKey("pro-device-id") || "web_device";
    if (!key || key === "TEST-123-KEY") {
        alert("El envío automático de correos requiere una licencia activa validada en Google Apps Script.");
        return;
    }

    const targets = isReminderMode
        ? guestData.filter(g => g.email && g.email.includes("@") && (!g.rsvpStatus || g.rsvpStatus === "Pendiente"))
        : guestData.filter(g => g.email && g.email.includes("@") && g.envioEstado !== "Enviado");

    if (targets.length === 0) {
        alert(isReminderMode
            ? "¡Excelente! No quedan invitados con correo en estado 'Pendiente' de confirmar."
            : "No hay invitados pendientes de primer envío con correo electrónico válido.");
        return;
    }

    const promptText = isReminderMode
        ? `Se enviará un RECORDATORIO amable de confirmación a ${targets.length} invitados que aún no responden su RSVP. ¿Deseas continuar?`
        : `Se enviarán ${targets.length} invitaciones RSVP por correo electrónico de forma automática. ¿Deseas continuar?`;

    if (!confirm(promptText)) return;

    const btn = document.getElementById(isReminderMode ? "send-rsvp-reminders-btn" : "send-rsvp-emails-btn");
    const originalHtml = btn ? btn.innerHTML : "";
    if (btn) {
        btn.setAttribute("disabled", "true");
        btn.innerHTML = '<i class="ti ti-loader-2"></i> Enviando lote automático...';
    }

    const rsvpDateInput = document.getElementById("rsvp-event-date-input");
    const rsvpLocationInput = document.getElementById("rsvp-event-location-input");
    const rsvpDeadlineInput = document.getElementById("rsvp-deadline-input");
    const eventMeta = {
        title: (appTitleDisplay && appTitleDisplay.textContent) ? appTitleDisplay.textContent : "Evento Especial",
        date: rsvpDateInput ? rsvpDateInput.value.trim() : "",
        location: rsvpLocationInput ? rsvpLocationInput.value.trim() : "",
        deadline: rsvpDeadlineInput ? rsvpDeadlineInput.value.trim() : "",
        accent: localStorage.getItem("pro-accent-color") || "#DE6443",
        isReminder: Boolean(isReminderMode)
    };

    let totalSent = 0;
    try {
        for (let i = 0; i < targets.length; i += 20) {
            const chunk = targets.slice(i, i + 20).map(g => ({
                id: g.id,
                name: g.name,
                email: g.email,
                quantity: g.quantity || 1,
                rsvpUrl: buildGuestRsvpUrl(activeEventToken, g.guestToken)
            }));

            const resp = await fetch(GOOGLE_SCRIPT_URL, {
                method: "POST",
                headers: { "Content-Type": "text/plain;charset=utf-8" },
                body: JSON.stringify({
                    action: isReminderMode ? "send_rsvp_reminders" : "send_rsvp_emails",
                    key: key,
                    device: deviceId,
                    ts: Date.now(),
                    eventMeta: eventMeta,
                    recipients: chunk
                })
            });
            const result = await resp.json();
            if (!result.success) {
                throw new Error(result.message || "Error en servidor de correo");
            }
            const sentSet = new Set(result.sentIds || []);
            guestData.forEach(g => {
                if (sentSet.has(String(g.id))) {
                    g.envioEstado = isReminderMode ? "Recordatorio Enviado" : "Enviado";
                }
            });
            totalSent += result.sentCount || 0;
        }

        saveLocalSession();
        renderGuestTable();
        playSound("success");
        alert(`¡Envío completado! Se enviaron ${totalSent} ${isReminderMode ? "recordatorios" : "invitaciones"} RSVP con éxito.`);
    } catch (err) {
        console.error("Error enviando correos RSVP:", err);
        alert("No se pudo completar el envío automático: " + err.message);
    } finally {
        if (btn) {
            btn.removeAttribute("disabled");
            btn.innerHTML = originalHtml;
        }
    }
}

function openWaQueueModal() {
    const modal = document.getElementById("wa-queue-modal");
    const listEl = document.getElementById("wa-queue-list");
    if (!modal || !listEl || !activeEventToken) return;

    const eventTitle = (appTitleDisplay && appTitleDisplay.textContent) ? appTitleDisplay.textContent : "nuestro evento";
    listEl.innerHTML = guestData.map(g => {
        const isSent = g.envioEstado === "Enviado";
        const phoneClean = String(g.phone || "").replace(/\D/g, "");
        const rsvpUrl = buildGuestRsvpUrl(activeEventToken, g.guestToken);
        const msg = `¡Hola ${g.name}! Te compartimos tu invitación para *${eventTitle}* (${g.quantity} ${g.quantity > 1 ? "pases asignados" : "pase asignado"}). Confirma tu asistencia, restricciones alimenticias y descarga tu Pase VIP aquí: ${rsvpUrl}`;
        const waHref = phoneClean
            ? `https://wa.me/${phoneClean.length === 10 ? "52" + phoneClean : phoneClean}?text=${encodeURIComponent(msg)}`
            : `https://wa.me/?text=${encodeURIComponent(msg)}`;
        const encId = encodeURIComponent(String(g.id));
        return `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;background:rgba(0,0,0,0.22);border:1px solid var(--border);border-radius:10px;padding:10px 12px;">
                <div>
                    <strong style="display:block;font-size:0.9rem;">${escapeHtml(g.name)}</strong>
                    <span style="font-size:0.76rem;color:var(--text-secondary);">${escapeHtml(g.quantity)} pases • ${escapeHtml(g.phone || "Sin teléfono")} • ${isSent ? '<span style="color:var(--success);font-weight:700;">Enviado</span>' : 'Pendiente'}</span>
                </div>
                <a href="${escapeHtml(waHref)}" target="_blank" rel="noopener noreferrer" onclick="markGuestInvitationSent(decodeURIComponent('${encId}'))" class="btn-whatsapp" style="text-decoration:none;padding:7px 12px;font-size:0.8rem;">
                    <i class="ti ti-brand-whatsapp"></i> ${isSent ? "Reenviar" : "Enviar"}
                </a>
            </div>
        `;
    }).join("");

    modal.classList.remove("hidden");
}

function markGuestInvitationSent(guestId) {
    const g = guestData.find(item => String(item.id) === String(guestId));
    if (!g) return;
    g.envioEstado = "Enviado";
    saveLocalSession();
    setTimeout(openWaQueueModal, 250);
}

function saveEventToMultiHistory(snapshot) {
    try {
        const raw = localStorage.getItem("pro-saved-events-v9");
        let list = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(list)) list = [];
        list = list.filter(ev => ev.id !== snapshot.id);
        list.unshift(snapshot);
        if (list.length > 10) list = list.slice(0, 10);
        localStorage.setItem("pro-saved-events-v9", JSON.stringify(list));
        renderSavedEventsDropdown();
    } catch (e) {
        console.warn("No se pudo actualizar historial multi-evento:", e);
    }
}

function renderSavedEventsDropdown() {
    const sel = document.getElementById("saved-events-select");
    if (!sel) return;
    let list = [];
    try {
        const raw = localStorage.getItem("pro-saved-events-v9");
        list = raw ? JSON.parse(raw) : [];
    } catch (e) {}

    if (!Array.isArray(list) || list.length === 0) {
        sel.innerHTML = `<option value="">Mis Eventos (Actual)</option>`;
        return;
    }

    sel.innerHTML = list.map(ev => {
        const selected = ev.id === activeSavedEventId ? "selected" : "";
        const label = `${ev.title || ev.fileName} (${(ev.guestData || []).length})`;
        return `<option value="${escapeHtml(ev.id)}" ${selected}>${escapeHtml(label)}</option>`;
    }).join("");
}

function loadSavedEventById(eventId) {
    try {
        const raw = localStorage.getItem("pro-saved-events-v9");
        const list = raw ? JSON.parse(raw) : [];
        const target = list.find(ev => ev.id === eventId);
        if (!target) return;

        guestData = target.guestData || [];
        activeSheetName = target.activeSheetName || "Invitados";
        originalColumnsOrder = target.originalColumnsOrder || [];
        checkinTimestamps = target.checkinTimestamps || [];
        activeEventToken = target.eventToken || "";
        activeEventOrgSecret = target.eventOrgSecret || "";
        activeSavedEventId = target.id;

        if (target.title && appTitleDisplay) {
            appTitleDisplay.textContent = target.title;
            if (appTitleInput) appTitleInput.value = target.title;
        }
        const rsvpDateInput = document.getElementById("rsvp-event-date-input");
        const rsvpLocationInput = document.getElementById("rsvp-event-location-input");
        const rsvpDeadlineInput = document.getElementById("rsvp-deadline-input");
        if (rsvpDateInput) rsvpDateInput.value = target.eventDate || "";
        if (rsvpLocationInput) rsvpLocationInput.value = target.eventLocation || "";
        if (rsvpDeadlineInput) rsvpDeadlineInput.value = target.eventDeadline || "";
        if (target.accentColor) {
            localStorage.setItem("pro-event-palette", target.palette || "terracotta");
            localStorage.setItem("pro-accent-color", target.accentColor);
            applyAccentColor(target.accentColor, target.palette || "terracotta");
        }

        localStorage.setItem("pro-offline-session-backup", JSON.stringify(target));
        activateLoadedGuestSession(target.fileName || "Evento Guardado.xlsx");
        if (activeEventToken) attachRsvpLiveListener(activeEventToken);
        refreshRsvpUiState();
    } catch (e) {
        console.warn("Error cargando evento guardado:", e);
    }
}

