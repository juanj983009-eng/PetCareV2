/**
 * PetCare Enterprise — Internacionalización compartida (ES / EN)
 * - Español ("es") por defecto, persistido en localStorage ("petcare.lang").
 * - Traducción sin recarga de ruta, filtros ni formularios.
 * - Formato de fechas y números adaptado al idioma activo conservando la zona horaria de la sede.
 */

const STORAGE_KEY = "petcare.lang";
const SUPPORTED_LANGS = new Set(["es", "en"]);

/**
 * Diccionario compartido ES -> EN para textos de interfaz, menús, botones,
 * estados, modales, validaciones y notificaciones generadas por el frontend.
 * No traduce nombres propios de pacientes, clínicas ni contenido clínico registrado.
 */
export const TEXT_MAP = Object.freeze({
  // Barra superior, menú lateral y cuenta
  "Saltar al contenido": "Skip to content",
  "Menú": "Menu",
  "Abrir menú de navegación": "Open navigation menu",
  "Cerrar menú de navegación": "Close navigation menu",
  "Buscar en la clínica...": "Search clinic...",
  "Utiliza los filtros de cada módulo para búsquedas específicas": "Use each module's filters for specific searches",
  "Avisos internos": "Internal notices",
  "Menú de cuenta": "Account menu",
  "Usuario": "User",
  "Clínica veterinaria": "Veterinary clinic",
  "Inicio": "Home",
  "Clínica": "Clinical",
  "Gestión": "Management",
  "Agenda": "Schedule",
  "Pacientes": "Patients",
  "Propietarios": "Owners",
  "Administración": "Administration",
  "Inventario": "Inventory",
  "Cerrar sesión": "Sign out",
  "Cerrar": "Close",
  "Volver": "Back",
  "Cancelar": "Cancel",
  "Guardar": "Save",
  "Buscar": "Search",
  "Limpiar": "Clear",
  "Filtros": "Filters",
  "Acciones": "Actions",
  "Acciones ▾": "Actions ▾",
  "Estado": "Status",
  "Fecha": "Date",
  "Sucursal": "Branch",
  "Sede": "Branch",
  "Veterinario": "Veterinarian",
  "Paciente": "Patient",
  "Propietario": "Owner",
  "Tipo": "Type",
  "Horario": "Time",
  "Nombre": "Name",
  "Correo": "Email",
  "Teléfono": "Phone",
  "Notas": "Notes",
  "Motivo": "Reason",

  // Inicio (Dashboard)
  "Bienvenida a la atención clínica": "Welcome to clinical care",
  "Consulta las actividades y atenciones programadas para hoy desde un solo lugar.": "Review today's scheduled activities and clinical visits from one place.",
  "Nueva cita": "New appointment",
  "Registrar paciente": "Register patient",
  "Registrar propietario": "Register owner",
  "Gestionar personal": "Manage staff",
  "Personal y permisos": "Staff & permissions",
  "Ver agenda": "View schedule",
  "Ver inventario": "View inventory",
  "Citas de hoy": "Today's appointments",
  "En espera": "Waiting",
  "En atención": "In attention",
  "Finalizadas": "Finished",
  "Confirmadas": "Confirmed",
  "Programadas": "Scheduled",
  "No asistió": "No-show",
  "Alertas operativas": "Operational alerts",
  "Stock bajo": "Low stock",
  "Stock crítico": "Critical stock",
  "Sin stock": "Out of stock",
  "Próximos a vencer": "Expiring soon",
  "Vencidos": "Expired",
  "Reintentar": "Retry",

  // Agenda
  "Agenda de citas": "Appointment schedule",
  "Hoy": "Today",
  "Día": "Day",
  "Semana": "Week",
  "Lista": "List",
  "Todas las sucursales": "All branches",
  "Todos los veterinarios": "All veterinarians",
  "Todos los estados": "All statuses",
  "Programada": "Scheduled",
  "Confirmada": "Confirmed",
  "Finalizada": "Finished",
  "Cancelada": "Cancelled",
  "Confirmar": "Confirm",
  "Registrar llegada": "Check in",
  "Iniciar atención": "Start visit",
  "Retomar consulta": "Resume consultation",
  "Ver consulta": "View consultation",
  "Reprogramar": "Reschedule",
  "Reprogramar cita": "Reschedule appointment",
  "Cancelar cita": "Cancel appointment",
  "Marcar como no asistió": "Mark as no-show",
  "Corregir registro de llegada": "Correct arrival record",
  "Ver perfil": "View profile",
  "Ver perfil clínico": "View clinical profile",
  "Guardar reprogramación": "Save reschedule",
  "Confirmar cancelación": "Confirm cancellation",
  "Confirmar corrección": "Confirm correction",
  "Motivo de cancelación": "Cancellation reason",
  "Motivo de corrección": "Correction reason",
  "Mínimo 3 caracteres": "Minimum 3 characters",
  "Ej. Se registró la llegada en la cita equivocada.": "E.g. Arrival was recorded on the wrong appointment.",
  "La cita volverá a su estado anterior. El registro de llegada quedará en el historial.": "The appointment will return to its previous status. The arrival record will remain in history.",
  "Escribe un motivo de entre 3 y 500 caracteres": "Enter a reason between 3 and 500 characters",
  "Cita reprogramada correctamente": "Appointment rescheduled successfully",
  "Nueva cita Programada creada correctamente. La inasistencia original conserva su historial.": "New Scheduled appointment created successfully. The original no-show keeps its history.",
  "Cita cancelada correctamente y horario liberado.": "Appointment cancelled and time slot released.",
  "Cita confirmada correctamente.": "Appointment confirmed successfully.",
  "Inasistencia registrada correctamente.": "No-show recorded successfully.",
  "Llegada registrada: paciente en espera.": "Arrival recorded: patient is waiting.",
  "No hay citas para los criterios seleccionados": "No appointments match the selected criteria",
  "Esta cita tiene una llegada registrada. Si fue un error, corrige la llegada antes de reprogramarla.": "This appointment has a recorded arrival. If it was a mistake, correct the arrival before rescheduling.",
  "Se creará una nueva cita Programada. La cita original conservará su estado No asistió y su historial.": "A new Scheduled appointment will be created. The original appointment will keep its No-show status and history.",
  "La fecha de esta cita ya pasó. Reprográmala para atender al paciente.": "This appointment date has passed. Reschedule it to see the patient.",
  "La fecha de esta cita ya pasó. Si la llegada se registró por error, corrígela antes de reprogramarla.": "This appointment date has passed. If the arrival was recorded by mistake, correct it before rescheduling.",
  "Horario vencido · Sin llegada registrada": "Overdue slot · No arrival recorded",
  "Espera pendiente de resolver": "Pending waiting visit",
  "Atención abierta": "Open visit",
  "Sin acciones disponibles para este estado.": "No actions available for this status.",

  // Pacientes y Perfil clínico
  "Directorio de pacientes": "Patient directory",
  "Editar paciente": "Edit patient",
  "Resumen": "Summary",
  "Vacunas": "Vaccines",
  "Desparasitación": "Deworming",
  "Procedimientos": "Procedures",
  "Tratamientos": "Treatments",
  "Documentos": "Documents",
  "Historial": "History",
  "Alergias": "Allergies",
  "+ Registrar alergia": "+ Register allergy",
  "Activo": "Active",
  "Inactivo": "Inactive",
  "Datos del paciente actualizados correctamente.": "Patient details updated successfully.",
  "Paciente registrado correctamente.": "Patient registered successfully.",
  "Alergia clínica registrada correctamente.": "Clinical allergy recorded successfully.",
  "Alergia clínica actualizada correctamente.": "Clinical allergy updated successfully.",

  // Propietarios
  "Directorio de propietarios": "Owner directory",
  "Datos del propietario actualizados correctamente.": "Owner details updated successfully.",

  // Administración (Usuarios y Roles)
  "Usuarios": "Users",
  "Roles y permisos": "Roles & permissions",
  "Nuevo usuario": "New user",
  "Usuario registrado correctamente.": "User registered successfully.",
  "Usuario actualizado correctamente.": "User updated successfully.",
  "Usuario activado.": "User activated.",
  "Usuario desactivado.": "User deactivated.",

  // Inventario
  "Existencias en sede": "Branch stock",
  "Catálogo de productos": "Product catalog",
  "Registrar entrada": "Record stock entry",
  "Nuevo producto": "New product",

  // Evaluación clínica
  "Evaluación clínica": "Clinical evaluation",
  "Diagnósticos": "Diagnoses",
  "Prescripciones": "Prescriptions",
  "Adendas clínicas": "Clinical addendums",
  "Registrar adenda clínica": "Record clinical addendum",
  "Finalizar consulta": "Finalize consultation",
  "Evaluación clínica guardada correctamente en borrador.": "Clinical evaluation saved as draft.",
  "Consulta finalizada correctamente. El expediente clínico se encuentra en modo de solo lectura.": "Consultation finalized. The clinical record is now read-only.",
  "Adenda clínica registrada correctamente sin alterar la consulta original.": "Clinical addendum recorded without altering the original consultation.",

  // Avisos internos
  "Recordatorios por sede": "Reminders by branch",
  "Sincronizar": "Sync",
  "Sincronizando…": "Syncing…",
  "Pendiente": "Pending",
  "Vencido": "Overdue",
  "Atendido": "Acknowledged",
  "Anulado": "Voided",
  "Atender": "Acknowledge",
  "Sin avisos internos registrados para tus sucursales.": "No internal notices recorded for your branches.",
  "Cerrar notificación": "Close notification",
  "Detalles técnicos": "Technical details",

  // Mi cuenta
  "Mi cuenta": "My account",
  "Perfil": "Profile",
  "Editar perfil": "Edit profile",
  "Apellido": "Last name",
  "Guardar cambios": "Save changes",
  "Acceso a la clínica": "Clinic access",
  "Roles activos": "Active roles",
  "Sin sede asignada": "No branch assigned",
  "Sin roles asignados": "No roles assigned",
  "Preferencias": "Preferences",
  "Idioma de la interfaz": "Interface language",
  "Español": "Spanish",
  "English": "English",
  "La preferencia se guarda en este navegador y se aplica sin salir de la pantalla actual.": "Your preference is saved in this browser and applies without leaving the current screen.",
  "Seguridad": "Security",
  "Contraseña actual": "Current password",
  "Nueva contraseña": "New password",
  "Mínimo 12 caracteres": "Minimum 12 characters",
  "Confirmar nueva contraseña": "Confirm new password",
  "Después de guardar, tendrás que iniciar sesión de nuevo": "After saving, you will need to sign in again",
  "Actualizar contraseña": "Update password",
  "Actividad de seguridad": "Security activity",
  "Cargando actividad reciente…": "Loading recent activity…",
  "Aún no hay eventos registrados para tu cuenta.": "No events recorded for your account yet.",
  "No se pudo cargar la actividad de seguridad.": "Could not load security activity.",
  "Inicio de sesión exitoso": "Successful sign-in",
  "Perfil actualizado": "Profile updated",
  "Contraseña actualizada": "Password updated",
  "Verificación en dos pasos activada": "Two-factor authentication enabled",
  "Verificación en dos pasos desactivada": "Two-factor authentication disabled",
  "Evento de seguridad": "Security event",
  "Perfil actualizado correctamente.": "Profile updated successfully.",
  "Contraseña actualizada. Inicia sesión nuevamente con tu nueva contraseña.": "Password updated. Sign in again with your new password.",
  "El nombre es obligatorio.": "First name is required.",
  "El apellido es obligatorio.": "Last name is required.",
  "Ingresa tu contraseña actual.": "Enter your current password.",
  "La nueva contraseña debe tener entre 12 y 200 caracteres.": "New password must be between 12 and 200 characters.",
  "La confirmación no coincide con la nueva contraseña.": "Confirmation does not match the new password.",
  "Revisa los campos indicados.": "Review the highlighted fields.",
  "Verificación en dos pasos (TOTP)": "Two-factor authentication (TOTP)",
  "Protege tu acceso con una app autenticadora.": "Protect your sign-in with an authenticator app.",
  "Activada": "Enabled",
  "Desactivada": "Disabled",
  "Contraseña actual para activar": "Current password to enable",
  "Configurar app autenticadora": "Set up authenticator app",
  "1. Agrega esta clave en tu app autenticadora": "1. Add this key in your authenticator app",
  "Copiar clave": "Copy key",
  "2. Ingresa el código de 6 dígitos": "2. Enter the 6-digit code",
  "Activar 2FA": "Enable 2FA",
  "Guarda tus códigos de recuperación de un solo uso": "Save your one-time recovery codes",
  "Cada código sirve una sola vez si pierdes acceso a tu app autenticadora. No volverán a mostrarse.": "Each code works once if you lose access to your authenticator app. They will not be shown again.",
  "Contraseña actual para desactivar": "Current password to disable",
  "Desactivar 2FA": "Disable 2FA",
  "Códigos de recuperación disponibles: {count}": "Remaining recovery codes: {count}",
  "Clave copiada al portapapeles.": "Key copied to clipboard.",
  "Ingresa el código de 6 dígitos.": "Enter the 6-digit code.",
  "Código de verificación (2FA)": "Verification code (2FA)",
  "Ingresa el código de 6 dígitos de tu app autenticadora o un código de recuperación.": "Enter the 6-digit code from your authenticator app or a recovery code.",
  "Verificar e ingresar": "Verify and sign in",
  "Contraseña": "Password",
  "Actualiza tu contraseña de acceso con tu clave actual.": "Update your sign-in password using your current password.",
  "Actualiza tu contraseña de acceso a PetCare.": "Update your PetCare sign-in password.",
  "Cambiar contraseña": "Change password",
  "Verificación en dos pasos": "Two-factor authentication",
  "Desactivar": "Disable",
  "Desactivar verificación en dos pasos": "Disable two-factor authentication",
  "Confirma tu contraseña actual para desactivar el segundo factor.": "Confirm your current password to disable two-factor authentication.",
  "Continuar": "Continue",
  "Listo": "Done",
  "Agrega esta clave en tu app autenticadora": "Add this key in your authenticator app",
  "Ingresa el código de 6 dígitos": "Enter the 6-digit code",
  "Paso 1 de 3 · Confirma tu identidad": "Step 1 of 3 · Confirm your identity",
  "Paso 2 de 3 · Vincula tu app autenticadora": "Step 2 of 3 · Link your authenticator app",
  "Paso 3 de 3 · Guarda tus códigos de recuperación": "Step 3 of 3 · Save your recovery codes",
  "Ingresar clave manualmente": "Enter key manually",
  "Código de 6 dígitos": "6-digit code",
  "Activar verificación": "Enable verification",
  "Códigos de recuperación": "Recovery codes",
  "Son de un solo uso y se muestran en este momento. Guárdalos en un lugar seguro por si pierdes acceso a tu app.": "They are one-time use and shown only now. Save them in a safe place in case you lose access to your app.",
  "Copiar códigos": "Copy codes",
  "Códigos copiados al portapapeles.": "Codes copied to clipboard.",
  "Inicio de sesión": "Sign in",
  "Ver más actividad": "Show more activity",
  "Ver menos": "Show less",
  "Cambiar portada": "Change cover",
  "Quitar portada": "Remove cover",
  "Elige una portada de PetCare": "Choose a PetCare cover",
  "Guardar portada": "Save cover",
  "Azul PetCare": "PetCare Blue",
  "Océano clínico": "Clinical Ocean",
  "Lima fresca": "Fresh Lime",
  "Aurora suave": "Soft Aurora",
  "Portada actualizada correctamente.": "Cover updated successfully.",
  "No se pudo actualizar la portada.": "Could not update cover.",
  "Mis atenciones": "My appointments",
  "Período de atenciones": "Appointment period",
  "Hoy": "Today",
  "Esta semana": "This week",
  "Ver mi agenda": "View my schedule",
  "Cargando tus atenciones…": "Loading your appointments…",
  "No tienes atenciones pendientes para este período": "You have no pending appointments for this period",
  "No se pudieron cargar tus atenciones.": "Could not load your appointments.",
  "En espera": "Waiting",
  "En atención": "In consultation",
  "Consulta general": "General consultation",
  "Vacunación": "Vaccination",
  "Control": "Follow-up",
  "Urgencia": "Urgency",
  "Cirugía": "Surgery",
  "Desparasitación": "Deworming",
  "Pendientes": "Pending",
  "Finalizadas": "Finished",
  "Resumen de mis atenciones": "Summary of my appointments",
  "Calendario": "Calendar",
  "Mes anterior": "Previous month",
  "Mes siguiente": "Next month",
  "No tienes atenciones para este día": "You have no appointments for this day",
  "Escanea este código con tu app autenticadora": "Scan this code with your authenticator app",
  "Código QR para app autenticadora": "QR code for authenticator app"
});

const originalSpanishByNode = new WeakMap();
const originalAttrByElement = new WeakMap();

let currentLang = readInitialLanguage();

function readInitialLanguage() {
  try {
    const saved = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (saved && SUPPORTED_LANGS.has(saved)) {
      return saved;
    }
  } catch (_) {}
  return "es";
}

export function getLanguage() {
  return currentLang;
}

export function getLocale(lang = currentLang) {
  return lang === "en" ? "en-US" : "es-PE";
}

export function tr(spanishText, vars = null) {
  const raw = String(spanishText ?? "");
  const mapped = currentLang === "en" ? (TEXT_MAP[raw] || raw) : raw;
  if (!vars) return mapped;
  return mapped.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

export function formatNumber(value, options = {}) {
  const num = Number(value);
  if (!Number.isFinite(num)) return "—";
  try {
    return new Intl.NumberFormat(getLocale(), options).format(num);
  } catch {
    return String(num);
  }
}

export function formatDate(value, options = {}) {
  if (!value) return "—";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  try {
    return new Intl.DateTimeFormat(getLocale(), options).format(d);
  } catch {
    return d.toISOString();
  }
}

function translateSingleString(raw, lang) {
  if (!raw) return raw;
  const trimmed = raw.trim();
  if (!trimmed || !TEXT_MAP[trimmed]) return raw;
  const target = lang === "en" ? TEXT_MAP[trimmed] : trimmed;
  return raw.replace(trimmed, target);
}

function shouldSkipElement(el) {
  if (!el || el.nodeType !== 1) return true;
  const tag = el.tagName;
  if (tag === "SCRIPT" || tag === "STYLE" || tag === "TEXTAREA" || tag === "OPTION") {
    // OPTION text is safe only if it matches TEXT_MAP; input values must never be touched
  }
  if (tag === "SCRIPT" || tag === "STYLE") return true;
  if (el.hasAttribute("data-i18n-skip") || el.closest?.("[data-i18n-skip]")) return true;
  return false;
}

export function applyDomTranslations(document = globalThis.document, lang = currentLang) {
  if (!document?.documentElement) return;
  document.documentElement.lang = lang;

  const langBtn = document.querySelector("#topbar-lang-toggle");
  if (langBtn) {
    const codeSpan = langBtn.querySelector(".pc-topbar-lang-code") || langBtn;
    codeSpan.textContent = lang === "en" ? "EN" : "ES";
    const actionLabel = lang === "en" ? "Switch to Spanish" : "Cambiar a inglés";
    langBtn.setAttribute("aria-label", actionLabel);
    langBtn.setAttribute("title", actionLabel);
    langBtn.dataset.lang = lang;
  }

  const root = document.body;
  if (!root || typeof document.createTreeWalker !== "function") return;

  const walker = document.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  let node;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || shouldSkipElement(parent)) continue;
    if (parent.closest?.("#topbar-lang-toggle")) continue;

    let original = originalSpanishByNode.get(node);
    if (original === undefined) {
      const text = node.nodeValue || "";
      if (!text.trim() || !TEXT_MAP[text.trim()]) continue;
      original = text;
      originalSpanishByNode.set(node, original);
    }
    const nextValue = translateSingleString(original, lang);
    if (node.nodeValue !== nextValue) {
      node.nodeValue = nextValue;
    }
  }

  const attrNames = ["placeholder", "aria-label", "title"];
  root.querySelectorAll("[placeholder], [aria-label], [title]").forEach((el) => {
    if (el.id === "topbar-lang-toggle" || shouldSkipElement(el)) return;
    let savedAttrs = originalAttrByElement.get(el);
    if (!savedAttrs) {
      savedAttrs = {};
      for (const attr of attrNames) {
        const val = el.getAttribute(attr);
        if (val && TEXT_MAP[val.trim()]) {
          savedAttrs[attr] = val;
        }
      }
      if (Object.keys(savedAttrs).length === 0) return;
      originalAttrByElement.set(el, savedAttrs);
    }
    for (const [attr, origVal] of Object.entries(savedAttrs)) {
      const nextVal = translateSingleString(origVal, lang);
      if (el.getAttribute(attr) !== nextVal) {
        el.setAttribute(attr, nextVal);
      }
    }
  });
}

export function setLanguage(nextLang, { document = globalThis.document, persist = true } = {}) {
  const normalized = SUPPORTED_LANGS.has(nextLang) ? nextLang : "es";
  currentLang = normalized;
  if (persist) {
    try {
      globalThis.localStorage?.setItem(STORAGE_KEY, normalized);
    } catch (_) {}
  }
  applyDomTranslations(document, normalized);
  if (document?.dispatchEvent && typeof CustomEvent === "function") {
    document.dispatchEvent(new CustomEvent("petcare:language-change", {
      detail: { lang: normalized, locale: getLocale(normalized) }
    }));
  }
  return normalized;
}

export function toggleLanguage(options = {}) {
  return setLanguage(currentLang === "es" ? "en" : "es", options);
}

export function initI18n({ document = globalThis.document } = {}) {
  currentLang = readInitialLanguage();
  applyDomTranslations(document, currentLang);

  const langBtn = document?.querySelector?.("#topbar-lang-toggle");
  if (langBtn && !langBtn.dataset.i18nBound) {
    langBtn.dataset.i18nBound = "true";
    langBtn.addEventListener("click", () => {
      toggleLanguage({ document, persist: true });
    });
  }
  return currentLang;
}
