# 🎟️ AccesoQR PRO — Control de Acceso y Asistencia Offline-First para Eventos

Aplicación Web Progresiva (**PWA**) diseñada para gestionar la recepción y el control de asistencia en bodas, fiestas y eventos sociales mediante escaneo rápido de códigos QR, con funcionamiento **100% offline**, activación de licencias en la nube y soporte para empaquetado Android (**TWA**).

🔗 **Demo abierta (Trial):** [https://sdbernalg004-netizen.github.io/qr-event-attendance-trial/](https://sdbernalg004-netizen.github.io/qr-event-attendance-trial/)  
🔒 **App PRO (con activación de licencia):** [https://sdbernalg004-netizen.github.io/Asistencia-Fiestas-PRO/](https://sdbernalg004-netizen.github.io/Asistencia-Fiestas-PRO/)  
🌐 **Landing Comercial del Producto:** [VENTAS_QR_ASSIST](https://github.com/sdbernalg004-netizen/VENTAS_QR_ASSIST)

---

## 📸 Vista Previa

<div align="center">
  <img src="./screenshot.png" alt="Vista previa de AccesoQR PRO" width="760" />
</div>

---

## 🏗️ Arquitectura Offline-First & Licenciamiento

```mermaid
flowchart LR
    U["Staff en Evento (Móvil / Desktop)"] --> PWA["AccesoQR PRO (PWA / Android TWA)"]
    PWA --> SW["Service Worker (sw.js) + Cache Local"]
    PWA --> QR["Escáner QR + Validación Local"]
    PWA -. "Activación inicial (Online)" .-> GAS["Google Apps Script (Licencias + Anti-Bot)"]
    PWA --> EXP["Registro de Asistencia en Tiempo Real"]
```

---

## 🚀 Características Principales

- **Escaneo QR Ágil:** Validación rápida de pases e invitados directamente desde la cámara del dispositivo móvil o escritorio.
- **Arquitectura Offline-First (`sw.js`):** Service Worker y almacenamiento local diseñados para operar sin conexión a internet en haciendas, jardines y salones con señal limitada.
- **Gestión de Licencias en la Nube:** Integración con **Google Apps Script** (`google_script_license.js`) para verificación segura de activaciones y protección anti-bot en pantalla de bloqueo.
- **Instalable en Móvil (PWA + Android TWA):** Manifiesto completo (`manifest.json`), iconos dedicados y soporte de Digital Asset Links (`.well-known`) para distribución como aplicación Android.

---

## 🛠️ Stack Tecnológico

- **Frontend:** JavaScript (ES6+), HTML5, CSS3, Tabler Icons, Google Fonts (*Lora* & *Urbanist*)
- **Capacidades Web / Móvil:** Progressive Web App (PWA), Service Workers, Web App Manifest, Trusted Web Activity (TWA / Android)
- **Backend de Licencias:** Google Apps Script
- **Despliegue:** GitHub Pages

---

## 📁 Estructura del Proyecto

```text
Asistencia-Fiestas-PRO/
├── index.html                  # Interfaz principal y pantalla de activación
├── app.js                      # Lógica de escaneo QR, estado local y licencias
├── styles.css                  # Estilos responsivos de la aplicación
├── sw.js                       # Service Worker para funcionamiento Offline-First
├── manifest.json               # Manifiesto PWA instalable
├── google_script_license.js    # Servicio de validación de licencias en Apps Script
├── .well-known/                # Validación Digital Asset Links para Android TWA
└── icon-192.png / icon-512.png # Recursos gráficos de la PWA
```

---

## 👤 Autor

**Ing. Sergio David Bernal González**  
Portafolio y CV: [sdbernalg004-netizen.github.io](https://sdbernalg004-netizen.github.io/) · GitHub: [@sdbernalg004-netizen](https://github.com/sdbernalg004-netizen)
