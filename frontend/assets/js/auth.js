import { createHomeOverview } from "./home-overview.js?v=directory-icons-20261029";
import * as apiClient from "./api-client.js";
import { createAuthController } from "./auth-controller.js";
import { applyApiError, clearApiErrors } from "./form-errors.js";
import { showToast } from "./notifications-toast.js";
import { formatDate, getLanguage, getLocale, setLanguage, tr } from "./i18n.js";
import { createQrSvgElement } from "./qr-code.js";
import { createUsersController } from "./users-controller.js?v=users-page-6-20261029";
import { createRolesController } from "./roles-controller.js?v=roles-reference-20261026-01";
import { createOwnersController } from "./owners-controller.js?v=owners-list-all-20261029";
import { createPatientsController } from "./patients-controller.js?v=allergy-dialog-1";
import { createAppointmentsController } from "./appointments-controller.js";
import { createConsultationEvaluationController } from "./consultation-evaluation-controller.js?v=images-20261026-01";
import { createProductsController } from "./products-controller.js";
import { createInternalNotificationsController } from "./internal-notifications-controller.js";
import { createNavigationRouter } from "./navigation-router.js";
import { initCustomControls } from "./custom-controls.js";
import { initI18n } from "./i18n.js";

initCustomControls({ document });
initI18n({ document });

let productsController = null;
let authController = null;
let navigationRouter = null;
const internalNotificationsController = createInternalNotificationsController({ document, client: apiClient });

function setNavigationNotice(message) {
  const notice = document.querySelector("#dashboard-navigation-notice");
  if (!notice) return;
  if (message) {
    notice.textContent = message;
    notice.hidden = false;
  } else {
    notice.textContent = "";
    notice.hidden = true;
  }
}

const homeOverview = createHomeOverview({
  document,
  client: apiClient,
  onOpenBranchInventory: (branchId, status) => {
    const navBtn = document.querySelector("#products-nav-button");
    const view = document.querySelector("#products-view");
    if (navBtn && view) authController?.activateModuleNav(navBtn, view);
    productsController?.openWithBranchAndStatus(branchId, status);
    if (status === "ALERTA_STOCK") {
      authController?.markActiveSubNav(document.querySelector("#subnav-inventory-alerts"));
    } else if (status === "PROXIMO_A_VENCER" || status === "VENCIDO") {
      authController?.markActiveSubNav(document.querySelector("#subnav-inventory-expirations"));
    } else {
      authController?.markActiveSubNav(navBtn);
    }
    navigationRouter?.syncHash({ module: "inventory", tab: "branch-stocks" });
  }
});

const usersController = createUsersController({
  document,
  client: apiClient,
  errors: { applyApiError, clearApiErrors }
});
const rolesController = createRolesController({ document, client: apiClient });
const ownersController = createOwnersController({ document, client: apiClient });
productsController = createProductsController({
  document,
  client: apiClient,
  onTabChanged: (tab) => {
    const prodView = document.querySelector("#products-view");
    if (prodView && !prodView.hidden && !navigationRouter?.isApplying()) {
      navigationRouter?.syncHash({ module: "inventory", tab });
    }
  }
});
let appointmentsController = null;
const consultationEvaluationController = createConsultationEvaluationController({
  document,
  client: apiClient,
  onBackToAppointments: () => {
    const appNavBtn = document.querySelector("#appointments-nav-button");
    const appView = document.querySelector("#appointments-view");
    if (appNavBtn && appView) authController?.activateModuleNav(appNavBtn, appView);
    appointmentsController?.openAppointmentsView();
    navigationRouter?.syncHash({ module: "appointments" });
  }
});
const patientsController = createPatientsController({
  document,
  client: apiClient,
  onCreateAppointment: (patient) => appointmentsController?.openCreateAppointmentDialog(patient),
  onViewConsultation: (consultationId, patientProfile) => {
    const evalView = document.querySelector("#consultation-evaluation-view");
    const patNavBtn = document.querySelector("#patients-nav-button");
    if (patNavBtn && evalView) authController?.activateModuleNav(patNavBtn, evalView);
    consultationEvaluationController?.openEvaluation(consultationId, {
      readOnly: true,
      patientProfile,
      onBack: () => patientsController.returnToProfile()
    });
    if (consultationId) {
      navigationRouter?.syncHash({
        module: "evaluation",
        consultationId: String(consultationId),
        readOnly: true,
        patientId: patientProfile?.id ? String(patientProfile.id) : null
      });
    }
  },
  onProfileOpened: (patientId, tab) => {
    if (!navigationRouter?.isApplying()) {
      navigationRouter?.syncHash({ module: "patient-profile", patientId, tab });
    }
  },
  onProfileTabChanged: (patientId, tab) => {
    if (!navigationRouter?.isApplying()) {
      navigationRouter?.syncHash({ module: "patient-profile", patientId, tab });
    }
  },
  onDirectoryOpened: () => {
    if (!navigationRouter?.isApplying()) {
      navigationRouter?.syncHash({ module: "patients" });
    }
  }
});
appointmentsController = createAppointmentsController({
  document,
  client: apiClient,
  onViewPatientProfile: (patientId) => {
    const patNavBtn = document.querySelector("#patients-nav-button");
    const patProfileView = document.querySelector("#patient-profile-view");
    if (patNavBtn && patProfileView) {
      authController?.activateModuleNav(patNavBtn, patProfileView);
    }
    patientsController.openPatientProfile(patientId);
  },
  onAppointmentCreated: (_created, message) => patientsController.showProfileNotice(message),
  onStartConsultation: (consultation) => {
    const appNavBtn = document.querySelector("#appointments-nav-button");
    const evalView = document.querySelector("#consultation-evaluation-view");
    if (appNavBtn && evalView) authController?.activateModuleNav(appNavBtn, evalView);
    consultationEvaluationController.openEvaluation(consultation?.id);
    if (consultation?.id) {
      navigationRouter?.syncHash({
        module: "evaluation",
        consultationId: String(consultation.id),
        readOnly: false
      });
    }
  }
});

authController = createAuthController({
  document,
  window,
  client: apiClient,
  errors: { applyApiError, clearApiErrors },
  lifecycle: {
    authenticated: (identity) => {
      usersController.sessionReady(identity);
      homeOverview.sessionReady(identity);
      rolesController.sessionReady(identity);
      ownersController.sessionReady(identity);
      patientsController.sessionReady(identity);
      appointmentsController.sessionReady(identity);
      consultationEvaluationController.sessionReady(identity);
      productsController.sessionReady(identity);
      internalNotificationsController.sessionReady(identity);
    },
    restoreRoute: () => navigationRouter?.restoreFromCurrentHash(),
    adminTabChanged: (tab) => {
      if (tab === "roles") {
        rolesController.open();
      } else if (tab === "users") {
        usersController.open?.();
      }
      const adminView = document.querySelector("#admin-view");
      if (adminView && !adminView.hidden && !navigationRouter?.isApplying()) {
        navigationRouter?.syncHash({ module: "admin", tab });
      }
    },
    ended: () => {
      setNavigationNotice(null);
      document.querySelector("#account-profile-dialog[open]")?.close();
      usersController.sessionEnded();
      homeOverview.sessionEnded();
      rolesController.sessionEnded();
      ownersController.sessionEnded();
      patientsController.sessionEnded();
      appointmentsController.sessionEnded();
      consultationEvaluationController.sessionEnded();
      productsController.sessionEnded();
      internalNotificationsController.sessionEnded();
    }
  }
});

navigationRouter = createNavigationRouter({
  window,
  getIdentity: () => authController?.snapshot()?.identity || null,
  handlers: {
    clearNotice: () => setNavigationNotice(null),
    openHome: ({ notice } = {}) => {
      authController.openDashboardHome();
      setNavigationNotice(notice || null);
    },
    openAccount: () => openAccountView(),
    openAppointments: () => {
      const btn = document.querySelector("#appointments-nav-button");
      const view = document.querySelector("#appointments-view");
      if (btn && view) authController.activateModuleNav(btn, view);
      appointmentsController.open?.();
    },
    openPatients: () => {
      const btn = document.querySelector("#patients-nav-button");
      const view = document.querySelector("#patients-view");
      if (btn && view) authController.activateModuleNav(btn, view);
      patientsController.openDirectory();
    },
    openPatientProfile: (patientId, { tab } = {}) => {
      const btn = document.querySelector("#patients-nav-button");
      const view = document.querySelector("#patient-profile-view");
      if (btn && view) authController.activateModuleNav(btn, view);
      patientsController.openPatientProfile(patientId, { skipRouteUpdate: true, tab });
    },
    openOwners: () => {
      const btn = document.querySelector("#owners-nav-button");
      const view = document.querySelector("#owners-view");
      if (btn && view) authController.activateModuleNav(btn, view);
      ownersController.openDirectory();
    },
    openAdmin: (tab) => {
      const btn = document.querySelector("#admin-nav-button");
      const view = document.querySelector("#admin-view");
      if (btn && view) authController.activateModuleNav(btn, view);
      const identity = authController?.snapshot()?.identity;
      const authorities = new Set(identity?.authorities || []);
      const resolvedTab = tab || (authorities.has("USER_READ") ? "users" : "roles");
      authController.switchAdminTab(resolvedTab);
    },
    openInventory: (tab) => {
      const btn = document.querySelector("#products-nav-button");
      const view = document.querySelector("#products-view");
      if (btn && view) authController.activateModuleNav(btn, view);
      productsController.open();
      if (tab) {
        productsController.switchTab(tab);
      }
    },
    openEvaluation: (consultationId, { readOnly = false, patientId = null } = {}) => {
      const navBtn = document.querySelector(readOnly ? "#patients-nav-button" : "#appointments-nav-button");
      const view = document.querySelector("#consultation-evaluation-view");
      if (navBtn && view) authController.activateModuleNav(navBtn, view);
      consultationEvaluationController.openEvaluation(consultationId, {
        readOnly,
        onBack: readOnly && patientId
          ? () => {
            const patBtn = document.querySelector("#patients-nav-button");
            const profView = document.querySelector("#patient-profile-view");
            if (patBtn && profView) authController.activateModuleNav(patBtn, profView);
            patientsController.openPatientProfile(patientId);
          }
          : undefined
      });
    }
  }
});

function setupSubnavigation() {
  const get = (id) => document.querySelector(`#${id}`);
  const homeSummaryBtn = get("dashboard-nav-button");

  get("home-new-appointment-button")?.addEventListener("click", () => {
    appointmentsController.openCreateAppointmentDialog();
  });

  homeSummaryBtn?.addEventListener("click", () => {
    setNavigationNotice(null);
    authController.openDashboardHome();
    navigationRouter?.syncHash({ module: "home" });
  });

  function openAccountView() {
    const accountView = get("account-view");
    if (!accountView) return;
    authController.activateModuleNav(null, accountView);
    accountView.classList.remove("is-entering");
    void accountView.offsetWidth;
    accountView.classList.add("is-entering");
    myAppointmentsMode = "today";
    myAppointmentsSelectedDate = null;
    myAppointmentsCalYear = null;
    myAppointmentsCalMonth = null;
    myAppointmentsMonthCache.clear();
    loadAccountSecurityActivity();
    loadTwoFactorStatus();
    loadAccountMyAppointments();
  }

  get("account-profile-link")?.addEventListener("click", () => {
    const accountToggle = get("account-toggle");
    const accountPanel = get("account-panel");
    if (accountPanel) accountPanel.hidden = true;
    if (accountToggle) accountToggle.setAttribute("aria-expanded", "false");
    openAccountView();
    navigationRouter?.syncHash({ module: "account" });
    get("account-view-title")?.focus({ preventScroll: true });
  });

  const activityListEl = get("account-security-activity-list");
  const activityRetryBtn = get("account-activity-retry-btn");
  const activityMoreWrap = get("account-activity-more-wrap");
  const activityMoreBtn = get("account-activity-more-btn");
  activityRetryBtn?.addEventListener("click", () => loadAccountSecurityActivity());
  let cachedSecurityActivity = null;
  let securityActivityStatus = "idle"; // idle | loading | loaded | error
  let securityActivityExpanded = false;

  activityMoreBtn?.addEventListener("click", () => {
    securityActivityExpanded = !securityActivityExpanded;
    renderAccountSecurityActivity();
  });

  function getSecurityActivityMeta(eventType, fallbackLabel) {
    switch (eventType) {
      case "LOGIN_SUCCESS":
        return {
          label: tr("Inicio de sesión"),
          iconClass: "pc-account-activity-icon--login",
          svg: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>`
        };
      case "OWN_PASSWORD_CHANGED":
        return {
          label: tr("Contraseña actualizada"),
          iconClass: "pc-account-activity-icon--password",
          svg: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`
        };
      case "OWN_PROFILE_UPDATED":
        return {
          label: tr("Perfil actualizado"),
          iconClass: "pc-account-activity-icon--profile",
          svg: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`
        };
      case "TWO_FACTOR_ENABLED":
        return {
          label: tr("Verificación en dos pasos activada"),
          iconClass: "pc-account-activity-icon--2fa-on",
          svg: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`
        };
      case "TWO_FACTOR_DISABLED":
        return {
          label: tr("Verificación en dos pasos desactivada"),
          iconClass: "pc-account-activity-icon--2fa-off",
          svg: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m14.5 9.5-5 5"/><path d="m9.5 9.5 5 5"/></svg>`
        };
      default:
        return {
          label: tr(fallbackLabel || eventType || "Evento de seguridad"),
          iconClass: "pc-account-activity-icon--profile",
          svg: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`
        };
    }
  }

  function getLocalDayKey(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function getLocalMinuteKey(dateObj) {
    return `${getLocalDayKey(dateObj)} ${String(dateObj.getHours()).padStart(2, "0")}:${String(dateObj.getMinutes()).padStart(2, "0")}`;
  }

  function renderAccountSecurityActivity() {
    if (!activityListEl) return;
    if (activityRetryBtn) activityRetryBtn.hidden = securityActivityStatus !== "error";

    if (securityActivityStatus === "loading") {
      if (activityMoreWrap) activityMoreWrap.hidden = true;
      activityListEl.innerHTML = `<div class="text-secondary small">${tr("Cargando actividad reciente…")}</div>`;
      return;
    }
    if (securityActivityStatus === "error") {
      if (activityMoreWrap) activityMoreWrap.hidden = true;
      activityListEl.innerHTML = `<div class="text-danger small">${tr("No se pudo cargar la actividad de seguridad.")}</div>`;
      return;
    }
    const allEvents = Array.isArray(cachedSecurityActivity) ? cachedSecurityActivity : [];
    if (allEvents.length === 0) {
      if (activityMoreWrap) activityMoreWrap.hidden = true;
      activityListEl.innerHTML = `<div class="text-secondary small">${tr("Aún no hay eventos registrados para tu cuenta.")}</div>`;
      return;
    }

    const sorted = [...allEvents].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());
    const visible = sorted.slice(0, securityActivityExpanded ? 10 : 3);

    const minuteCounts = new Map();
    for (const evt of visible) {
      const dt = new Date(evt.occurredAt);
      if (!Number.isNaN(dt.getTime())) {
        const mk = getLocalMinuteKey(dt);
        minuteCounts.set(mk, (minuteCounts.get(mk) || 0) + 1);
      }
    }

    const groups = new Map();
    for (const evt of visible) {
      const dt = new Date(evt.occurredAt);
      const dayKey = Number.isNaN(dt.getTime()) ? "unknown" : getLocalDayKey(dt);
      if (!groups.has(dayKey)) {
        groups.set(dayKey, {
          dayLabel: Number.isNaN(dt.getTime()) ? "—" : formatDate(dt, { dateStyle: "medium" }),
          items: []
        });
      }
      groups.get(dayKey).items.push({ evt, dt });
    }

    activityListEl.replaceChildren(...Array.from(groups.values()).map((group) => {
      const groupEl = document.createElement("div");
      groupEl.className = "pc-account-activity-group";

      const dayHeading = document.createElement("div");
      dayHeading.className = "pc-account-activity-day";
      dayHeading.textContent = group.dayLabel;

      const rowsEl = document.createElement("div");
      rowsEl.className = "pc-account-activity-rows";

      for (const { evt, dt } of group.items) {
        const meta = getSecurityActivityMeta(evt.eventType, evt.label);
        const row = document.createElement("div");
        const isExtra = securityActivityExpanded && sorted.indexOf(evt) >= 3;
        row.className = `pc-account-activity-row${isExtra ? " pc-account-activity-row--extra" : ""}`;

        const lead = document.createElement("div");
        lead.className = "pc-account-activity-lead";

        const icon = document.createElement("span");
        icon.className = `pc-account-activity-icon ${meta.iconClass}`;
        icon.innerHTML = meta.svg;

        const label = document.createElement("span");
        label.className = "pc-account-activity-label";
        label.textContent = meta.label;

        lead.append(icon, label);

        const time = document.createElement("span");
        time.className = "pc-account-activity-date";
        if (Number.isNaN(dt.getTime())) {
          time.textContent = "—";
        } else {
          const sameMinuteCollision = (minuteCounts.get(getLocalMinuteKey(dt)) || 0) > 1;
          time.textContent = formatDate(dt, sameMinuteCollision ? { timeStyle: "medium" } : { timeStyle: "short" });
        }

        row.append(lead, time);
        rowsEl.appendChild(row);
      }

      groupEl.append(dayHeading, rowsEl);
      return groupEl;
    }));

    if (activityMoreWrap && activityMoreBtn) {
      const hasMore = sorted.length > 3;
      activityMoreWrap.hidden = !hasMore;
      activityMoreBtn.textContent = securityActivityExpanded ? tr("Ver menos") : tr("Ver más actividad");
    }
  }

  async function loadAccountSecurityActivity() {
    if (!activityListEl) return;
    securityActivityExpanded = false;
    securityActivityStatus = "loading";
    renderAccountSecurityActivity();
    try {
      const events = await apiClient.requestJson("/api/v1/auth/security-activity");
      cachedSecurityActivity = Array.isArray(events) ? events : [];
      securityActivityStatus = "loaded";
      renderAccountSecurityActivity();
    } catch {
      securityActivityStatus = "error";
      renderAccountSecurityActivity();
    }
  }

  function syncAccountLanguageButtons(lang = getLanguage()) {
    const langToggle = get("account-lang-toggle");
    if (langToggle) {
      langToggle.dataset.activeLang = lang === "en" ? "en" : "es";
    }
    for (const btn of [get("account-lang-es"), get("account-lang-en")]) {
      if (!btn) continue;
      const active = btn.dataset.lang === lang;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    }
  }

  get("account-lang-es")?.addEventListener("click", () => {
    setLanguage("es", { document, persist: true });
  });
  get("account-lang-en")?.addEventListener("click", () => {
    setLanguage("en", { document, persist: true });
  });
  document.addEventListener("petcare:language-change", (evt) => {
    syncAccountLanguageButtons(evt?.detail?.lang || getLanguage());
    if (securityActivityStatus !== "idle") {
      renderAccountSecurityActivity();
    }
    if (myAppointmentsStatus !== "idle") {
      renderAccountMyAppointments();
      renderMyAppointmentsCalendar();
    }
  });
  syncAccountLanguageButtons(getLanguage());

  const myAppointmentsCard = get("account-my-appointments-card");
  const myAppointmentsList = get("account-my-appointments-list");
  const myAppointmentsTodayBtn = get("account-my-appointments-today-btn");
  const myAppointmentsWeekBtn = get("account-my-appointments-week-btn");
  const myAppointmentsRetryBtn = get("account-my-appointments-retry-btn");
  const myAppointmentsLinkBtn = get("account-my-appointments-link-btn");
  const myApptsPeriodLabelEl = get("account-my-appts-period-label");
  const myApptsPendingEl = get("account-my-appts-kpi-pending");
  const myApptsAttentionEl = get("account-my-appts-kpi-attention");
  const myApptsFinishedEl = get("account-my-appts-kpi-finished");
  const myApptsCalMonthEl = get("account-my-appts-cal-month");
  const myApptsCalTodayBtn = get("account-my-appts-cal-today");
  const myApptsCalPrevBtn = get("account-my-appts-cal-prev");
  const myApptsCalNextBtn = get("account-my-appts-cal-next");
  const myApptsCalWeekdaysEl = get("account-my-appts-cal-weekdays");
  const myApptsCalGridEl = get("account-my-appts-cal-grid");
  const myApptsCalLegendEl = get("account-my-appts-cal-legend");

  const PENDING_ONLY_STATUSES = new Set(["PROGRAMADA", "CONFIRMADA", "EN_ESPERA"]);
  const PENDING_APPOINTMENT_STATUSES = new Set(["PROGRAMADA", "CONFIRMADA", "EN_ESPERA", "EN_ATENCION"]);
  const APPT_TYPE_LABELS = {
    CONSULTA_GENERAL: "Consulta general",
    VACUNACION: "Vacunación",
    CONTROL: "Control",
    URGENCIA: "Urgencia",
    CIRUGIA: "Cirugía",
    DESPARASITACION: "Desparasitación"
  };
  const APPT_STATUS_LABELS = {
    PROGRAMADA: { label: "Programada", cls: "badge pc-status-badge pc-status-programada" },
    CONFIRMADA: { label: "Confirmada", cls: "badge pc-status-badge pc-status-confirmada" },
    EN_ESPERA: { label: "En espera", cls: "badge pc-status-badge pc-status-en-espera" },
    EN_ATENCION: { label: "En atención", cls: "badge pc-status-badge pc-status-en-atencion" }
  };

  let myAppointmentsMode = "today"; // "today" | "week" | "day"
  let myAppointmentsSelectedDate = null;
  let myAppointmentsTodayIso = null;
  let myAppointmentsStatus = "idle";
  let cachedMyAppointments = [];
  let cachedMyApptCounts = { pending: "—", attention: "—", finished: "—" };
  let myAppointmentsTimeZone = "America/Lima";
  let myAppointmentsBranchKey = null;
  let myAppointmentsGeneration = 0;
  let myAppointmentsCalYear = null;
  let myAppointmentsCalMonth = null; // 0-11
  let myAppointmentsCalGen = 0;
  const myAppointmentsMonthCache = new Map(); // "YYYY-MM" -> Map<"YYYY-MM-DD", count>

  function isVeterinarianAgendaEligible(identity) {
    if (!identity?.userId) return false;
    const authorities = new Set(identity.authorities || []);
    if (!authorities.has("APPOINTMENT_READ")) return false;
    const roles = Array.isArray(identity.profile?.roles) ? identity.profile.roles : [];
    return roles.some((role) => {
      const normalized = String(role || "").trim().toUpperCase();
      return normalized === "VETERINARIO" || normalized === "VETERINARIA" || normalized.includes("VETERINAR");
    });
  }

  function isoDateInTimeZone(dateObj, timeZone) {
    try {
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
          timeZone: timeZone || "America/Lima",
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        }).formatToParts(dateObj).map((p) => [p.type, p.value])
      );
      return `${parts.year}-${parts.month}-${parts.day}`;
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }

  function computeWeekBounds(isoDate) {
    const [y, m, d] = isoDate.split("-").map(Number);
    const anchor = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const dayOfWeek = anchor.getUTCDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(anchor.getTime());
    monday.setUTCDate(anchor.getUTCDate() + diffToMonday);
    const sunday = new Date(monday.getTime());
    sunday.setUTCDate(monday.getUTCDate() + 6);
    const fmt = (dt) => dt.toISOString().slice(0, 10);
    return { startDate: fmt(monday), endDate: fmt(sunday) };
  }

  function formatApptTime(isoInstant, timeZone) {
    try {
      return new Intl.DateTimeFormat(getLocale(), {
        timeZone: timeZone || "America/Lima",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(new Date(isoInstant));
    } catch {
      return "—";
    }
  }

  function formatApptDay(isoInstant, timeZone) {
    try {
      return new Intl.DateTimeFormat(getLocale(), {
        timeZone: timeZone || "America/Lima",
        weekday: "short",
        day: "numeric",
        month: "short"
      }).format(new Date(isoInstant));
    } catch {
      return "";
    }
  }

  function syncMyAppointmentsPeriodButtons() {
    const isToday = myAppointmentsMode === "today";
    const isWeek = myAppointmentsMode === "week";
    if (myAppointmentsTodayBtn) {
      myAppointmentsTodayBtn.classList.toggle("is-active", isToday);
      myAppointmentsTodayBtn.setAttribute("aria-pressed", String(isToday));
    }
    if (myAppointmentsWeekBtn) {
      myAppointmentsWeekBtn.classList.toggle("is-active", isWeek);
      myAppointmentsWeekBtn.setAttribute("aria-pressed", String(isWeek));
    }
  }

  function formatShortDate(isoDate) {
    if (!isoDate) return "";
    const [y, m, d] = isoDate.split("-").map(Number);
    try {
      return new Intl.DateTimeFormat(getLocale(), {
        timeZone: "UTC",
        day: "numeric",
        month: "short"
      }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
    } catch {
      return isoDate;
    }
  }

  function formatAccessibleDate(isoDate) {
    const [y, m, d] = isoDate.split("-").map(Number);
    try {
      return new Intl.DateTimeFormat(getLocale(), {
        timeZone: "UTC",
        dateStyle: "long"
      }).format(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)));
    } catch {
      return isoDate;
    }
  }

  function updateMyAppointmentsPeriodLabel() {
    if (!myApptsPeriodLabelEl) return;
    if (!myAppointmentsTodayIso) {
      myApptsPeriodLabelEl.textContent = "";
      return;
    }
    if (myAppointmentsMode === "today") {
      myApptsPeriodLabelEl.textContent = `${tr("Hoy")} · ${formatShortDate(myAppointmentsTodayIso)}`;
    } else if (myAppointmentsMode === "week") {
      const { startDate, endDate } = computeWeekBounds(myAppointmentsTodayIso);
      myApptsPeriodLabelEl.textContent = `${tr("Esta semana")} · ${formatShortDate(startDate)} – ${formatShortDate(endDate)}`;
    } else if (myAppointmentsSelectedDate) {
      myApptsPeriodLabelEl.textContent = formatShortDate(myAppointmentsSelectedDate);
    }
  }

  function renderAccountMyAppointments() {
    updateMyAppointmentsPeriodLabel();
    if (myApptsPendingEl) myApptsPendingEl.textContent = String(cachedMyApptCounts.pending);
    if (myApptsAttentionEl) myApptsAttentionEl.textContent = String(cachedMyApptCounts.attention);
    if (myApptsFinishedEl) myApptsFinishedEl.textContent = String(cachedMyApptCounts.finished);
    if (!myAppointmentsList) return;
    if (myAppointmentsRetryBtn) {
      myAppointmentsRetryBtn.hidden = myAppointmentsStatus !== "error";
    }
    if (myAppointmentsStatus === "loading") {
      myAppointmentsList.innerHTML = `<div class="text-secondary small">${tr("Cargando tus atenciones…")}</div>`;
      return;
    }
    if (myAppointmentsStatus === "error") {
      myAppointmentsList.innerHTML = `<div class="text-danger small">${tr("No se pudieron cargar tus atenciones.")}</div>`;
      return;
    }
    if (!Array.isArray(cachedMyAppointments) || cachedMyAppointments.length === 0) {
      const emptyMsg = myAppointmentsMode === "day"
        ? tr("No tienes atenciones para este día")
        : tr("No tienes atenciones pendientes para este período");
      myAppointmentsList.innerHTML = `<div class="text-secondary small">${emptyMsg}</div>`;
      return;
    }

    myAppointmentsList.replaceChildren(...cachedMyAppointments.map((appt) => {
      const row = document.createElement("div");
      row.className = "pc-account-my-appt-row";

      const main = document.createElement("div");
      main.className = "pc-account-my-appt-main";

      const top = document.createElement("div");
      top.className = "pc-account-my-appt-top";

      if (myAppointmentsMode === "week") {
        const dayEl = document.createElement("span");
        dayEl.className = "pc-account-my-appt-day";
        dayEl.textContent = formatApptDay(appt.startsAt, myAppointmentsTimeZone);
        top.appendChild(dayEl);
      }

      const timeEl = document.createElement("span");
      timeEl.className = "pc-account-my-appt-time";
      timeEl.textContent = formatApptTime(appt.startsAt, myAppointmentsTimeZone);

      const patientEl = document.createElement("span");
      patientEl.className = "pc-account-my-appt-patient";
      patientEl.textContent = appt.patientName || "—";

      top.append(timeEl, patientEl);

      const typeEl = document.createElement("div");
      typeEl.className = "pc-account-my-appt-type";
      typeEl.textContent = tr(APPT_TYPE_LABELS[appt.appointmentType] || appt.appointmentType || "—");

      main.append(top, typeEl);

      const statusMeta = APPT_STATUS_LABELS[appt.status] || { label: appt.status || "—", cls: "badge pc-status-badge" };
      const statusEl = document.createElement("span");
      statusEl.className = statusMeta.cls;
      statusEl.textContent = tr(statusMeta.label);

      row.append(main, statusEl);
      return row;
    }));
  }

  function monthKey(year, month) {
    return `${year}-${String(month + 1).padStart(2, "0")}`;
  }

  function renderMyAppointmentsCalendar(focusDateIso = null) {
    if (!myApptsCalGridEl || myAppointmentsCalYear === null || myAppointmentsCalMonth === null) return;

    if (myApptsCalMonthEl) {
      try {
        const formatted = new Intl.DateTimeFormat(getLocale(), {
          timeZone: "UTC",
          month: "long",
          year: "numeric"
        }).format(new Date(Date.UTC(myAppointmentsCalYear, myAppointmentsCalMonth, 1, 12, 0, 0)));
        myApptsCalMonthEl.textContent = formatted ? formatted.charAt(0).toUpperCase() + formatted.slice(1) : "";
      } catch {
        myApptsCalMonthEl.textContent = monthKey(myAppointmentsCalYear, myAppointmentsCalMonth);
      }
    }

    if (myApptsCalWeekdaysEl) {
      const labels = getLanguage() === "en"
        ? ["M", "T", "W", "T", "F", "S", "S"]
        : ["L", "M", "X", "J", "V", "S", "D"];
      myApptsCalWeekdaysEl.replaceChildren(...labels.map((lbl) => {
        const span = document.createElement("span");
        span.className = "pc-account-cal-weekday";
        span.textContent = lbl;
        return span;
      }));
    }

    const firstOfMonth = new Date(Date.UTC(myAppointmentsCalYear, myAppointmentsCalMonth, 1, 12, 0, 0));
    const dow = firstOfMonth.getUTCDay(); // 0=Sun..6=Sat
    const offset = dow === 0 ? 6 : dow - 1; // Mon=0..Sun=6
    const gridStart = new Date(firstOfMonth.getTime());
    gridStart.setUTCDate(1 - offset);

    const activeMonthKey = monthKey(myAppointmentsCalYear, myAppointmentsCalMonth);
    const countsMap = myAppointmentsMonthCache.get(activeMonthKey) || new Map();

    const activeFocusTarget = focusDateIso
      || (myAppointmentsSelectedDate && myAppointmentsSelectedDate.startsWith(activeMonthKey) ? myAppointmentsSelectedDate : null)
      || (myAppointmentsTodayIso && myAppointmentsTodayIso.startsWith(activeMonthKey) ? myAppointmentsTodayIso : null)
      || `${activeMonthKey}-01`;

    const buttons = [];
    let hasMarkedDays = false;
    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(gridStart.getTime());
      cellDate.setUTCDate(gridStart.getUTCDate() + i);
      const iso = cellDate.toISOString().slice(0, 10);
      const inMonth = cellDate.getUTCMonth() === myAppointmentsCalMonth;
      const isToday = iso === myAppointmentsTodayIso;
      const isSelected = myAppointmentsMode !== "week" && iso === myAppointmentsSelectedDate;
      const count = countsMap.get(iso) || 0;
      if (count > 0) hasMarkedDays = true;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pc-account-cal-day";
      if (!inMonth) btn.classList.add("is-outside");
      if (isToday) btn.classList.add("is-today");
      if (isSelected) btn.classList.add("is-selected");
      if (count > 0) btn.classList.add("has-appts");
      btn.dataset.calDate = iso;
      btn.textContent = String(cellDate.getUTCDate());
      btn.setAttribute("role", "gridcell");
      btn.setAttribute("aria-selected", String(isSelected));
      btn.tabIndex = iso === activeFocusTarget ? 0 : -1;

      const dateText = formatAccessibleDate(iso);
      const todayPart = isToday ? `, ${tr("Hoy")}` : "";
      const countPart = count > 0
        ? `, ${count} ${count === 1 ? (getLanguage() === "en" ? "appointment" : "cita") : (getLanguage() === "en" ? "appointments" : "citas")}`
        : "";
      btn.setAttribute("aria-label", `${dateText}${todayPart}${countPart}`);
      buttons.push(btn);
    }
    myApptsCalGridEl.replaceChildren(...buttons);
    if (myApptsCalLegendEl) {
      myApptsCalLegendEl.hidden = !hasMarkedDays;
    }

    if (focusDateIso) {
      myApptsCalGridEl.querySelector(`[data-cal-date="${focusDateIso}"]`)?.focus({ preventScroll: true });
    }
  }

  async function loadAccountMyAppointmentsMonth(year, month, { focusDateIso = null } = {}) {
    const identity = authController?.snapshot()?.identity;
    if (!isVeterinarianAgendaEligible(identity)) return;

    const key = monthKey(year, month);
    const firstDay = `${key}-01`;
    const lastDate = new Date(Date.UTC(year, month + 1, 0, 12, 0, 0));
    const lastDay = lastDate.toISOString().slice(0, 10);
    const reqGen = ++myAppointmentsCalGen;

    try {
      const tz = await resolveBranchTimeZone(identity);
      if (reqGen !== myAppointmentsCalGen) return;
      const allItems = [];
      let pageNum = 0;
      let totalPages = 1;
      while (pageNum < totalPages) {
        const query = new URLSearchParams({
          startDate: firstDay,
          endDate: lastDay,
          veterinarianId: identity.userId,
          direction: "asc",
          page: String(pageNum),
          size: "50"
        });
        const response = await apiClient.requestJson(`/api/v1/appointments?${query.toString()}`);
        if (reqGen !== myAppointmentsCalGen) return;
        const pageItems = Array.isArray(response?.content) ? response.content : [];
        allItems.push(...pageItems);
        totalPages = Number.isFinite(response?.totalPages) && response.totalPages > 0 ? response.totalPages : 1;
        pageNum += 1;
      }

      const dayCounts = new Map();
      for (const item of allItems) {
        if (item.veterinarianId !== identity.userId) continue;
        const localDate = isoDateInTimeZone(new Date(item.startsAt), tz);
        dayCounts.set(localDate, (dayCounts.get(localDate) || 0) + 1);
      }
      myAppointmentsMonthCache.set(key, dayCounts);
      renderMyAppointmentsCalendar(focusDateIso);
    } catch {
      if (reqGen === myAppointmentsCalGen) {
        renderMyAppointmentsCalendar(focusDateIso);
      }
    }
  }

  async function resolveBranchTimeZone(identity) {
    const branchKey = `${identity.tenantId || ""}:${identity.branchId || ""}`;
    if (myAppointmentsBranchKey === branchKey && myAppointmentsTimeZone) {
      return myAppointmentsTimeZone;
    }
    try {
      const options = await apiClient.requestJson("/api/v1/appointments/options");
      const branches = Array.isArray(options?.branches) ? options.branches : [];
      const matched = branches.find((b) => b.id === identity.branchId) || branches[0];
      myAppointmentsTimeZone = matched?.timeZone || "America/Lima";
      myAppointmentsBranchKey = branchKey;
    } catch {
      myAppointmentsTimeZone = "America/Lima";
    }
    return myAppointmentsTimeZone;
  }

  function initReferenceCalendar(identity) {
    if (!myApptsCalGridEl) return;
    const tz = myAppointmentsTimeZone || "America/Lima";
    const todayIso = isoDateInTimeZone(new Date(), tz);
    myAppointmentsTodayIso = todayIso;
    if (!myAppointmentsSelectedDate) {
      myAppointmentsSelectedDate = todayIso;
    }
    if (myAppointmentsCalYear === null || myAppointmentsCalMonth === null) {
      const [ty, tm] = todayIso.split("-").map(Number);
      myAppointmentsCalYear = ty;
      myAppointmentsCalMonth = tm - 1;
    }
    renderMyAppointmentsCalendar();
  }

  async function loadAccountMyAppointments() {
    if (!myAppointmentsCard) return;
    const identity = authController?.snapshot()?.identity;
    if (!isVeterinarianAgendaEligible(identity)) {
      myAppointmentsCard.hidden = true;
      myAppointmentsStatus = "idle";
      cachedMyAppointments = [];
      initReferenceCalendar(identity);
      return;
    }

    myAppointmentsCard.hidden = false;
    syncMyAppointmentsPeriodButtons();
    const requestId = ++myAppointmentsGeneration;
    myAppointmentsStatus = "loading";
    cachedMyApptCounts = { pending: "—", attention: "—", finished: "—" };
    renderAccountMyAppointments();

    try {
      const tz = await resolveBranchTimeZone(identity);
      if (requestId !== myAppointmentsGeneration) return;
      const todayIso = isoDateInTimeZone(new Date(), tz);
      myAppointmentsTodayIso = todayIso;
      if (myAppointmentsMode === "today") {
        myAppointmentsSelectedDate = todayIso;
      } else if (myAppointmentsMode === "week") {
        myAppointmentsSelectedDate = null;
      }
      if (myAppointmentsCalYear === null || myAppointmentsCalMonth === null) {
        const [ty, tm] = todayIso.split("-").map(Number);
        myAppointmentsCalYear = ty;
        myAppointmentsCalMonth = tm - 1;
      }
      renderMyAppointmentsCalendar();
      if (!myAppointmentsMonthCache.has(monthKey(myAppointmentsCalYear, myAppointmentsCalMonth))) {
        loadAccountMyAppointmentsMonth(myAppointmentsCalYear, myAppointmentsCalMonth);
      }

      const { startDate, endDate } = myAppointmentsMode === "week"
        ? computeWeekBounds(todayIso)
        : {
          startDate: myAppointmentsSelectedDate || todayIso,
          endDate: myAppointmentsSelectedDate || todayIso
        };

      const allItems = [];
      let pageNum = 0;
      let totalPages = 1;
      while (pageNum < totalPages) {
        const query = new URLSearchParams({
          startDate,
          endDate,
          veterinarianId: identity.userId,
          direction: "asc",
          page: String(pageNum),
          size: "50"
        });
        const response = await apiClient.requestJson(`/api/v1/appointments?${query.toString()}`);
        if (requestId !== myAppointmentsGeneration) return;
        const pageItems = Array.isArray(response?.content) ? response.content : [];
        allItems.push(...pageItems);
        totalPages = Number.isFinite(response?.totalPages) && response.totalPages > 0 ? response.totalPages : 1;
        pageNum += 1;
      }

      const ownItems = allItems.filter((item) => item.veterinarianId === identity.userId);
      let pending = 0;
      let attention = 0;
      let finished = 0;
      for (const item of ownItems) {
        if (PENDING_ONLY_STATUSES.has(item.status)) pending += 1;
        else if (item.status === "EN_ATENCION") attention += 1;
        else if (item.status === "FINALIZADA") finished += 1;
      }
      cachedMyApptCounts = { pending, attention, finished };
      cachedMyAppointments = ownItems
        .filter((item) => PENDING_APPOINTMENT_STATUSES.has(item.status))
        .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
        .slice(0, 3);
      myAppointmentsStatus = "ready";
      renderAccountMyAppointments();
    } catch {
      if (requestId !== myAppointmentsGeneration) return;
      cachedMyApptCounts = { pending: "—", attention: "—", finished: "—" };
      myAppointmentsStatus = "error";
      renderAccountMyAppointments();
    }
  }

  function shiftCalendarMonth(delta, { focusDateIso = null } = {}) {
    if (myAppointmentsCalYear === null || myAppointmentsCalMonth === null) return;
    const next = new Date(Date.UTC(myAppointmentsCalYear, myAppointmentsCalMonth + delta, 1, 12, 0, 0));
    myAppointmentsCalYear = next.getUTCFullYear();
    myAppointmentsCalMonth = next.getUTCMonth();
    renderMyAppointmentsCalendar(focusDateIso);
    if (myApptsCalGridEl) {
      myApptsCalGridEl.classList.remove("is-month-switching");
      void myApptsCalGridEl.offsetWidth;
      myApptsCalGridEl.classList.add("is-month-switching");
    }
    const identity = authController?.snapshot()?.identity;
    if (isVeterinarianAgendaEligible(identity)) {
      loadAccountMyAppointmentsMonth(myAppointmentsCalYear, myAppointmentsCalMonth, { focusDateIso });
    }
  }

  function selectCalendarDate(isoDate) {
    if (!isoDate) return;
    const [y, m] = isoDate.split("-").map(Number);
    const identity = authController?.snapshot()?.identity;
    const eligible = isVeterinarianAgendaEligible(identity);
    myAppointmentsSelectedDate = isoDate;
    myAppointmentsMode = isoDate === myAppointmentsTodayIso ? "today" : "day";
    if (myAppointmentsCalYear !== y || myAppointmentsCalMonth !== m - 1) {
      myAppointmentsCalYear = y;
      myAppointmentsCalMonth = m - 1;
      if (eligible) {
        loadAccountMyAppointmentsMonth(myAppointmentsCalYear, myAppointmentsCalMonth);
      } else {
        renderMyAppointmentsCalendar();
      }
    } else {
      renderMyAppointmentsCalendar();
    }
    if (eligible) {
      syncMyAppointmentsPeriodButtons();
      loadAccountMyAppointments();
    }
  }

  myApptsCalTodayBtn?.addEventListener("click", () => {
    if (!myAppointmentsTodayIso) return;
    selectCalendarDate(myAppointmentsTodayIso);
  });
  myApptsCalPrevBtn?.addEventListener("click", () => shiftCalendarMonth(-1));
  myApptsCalNextBtn?.addEventListener("click", () => shiftCalendarMonth(1));

  myApptsCalGridEl?.addEventListener("click", (evt) => {
    const btn = evt.target.closest("[data-cal-date]");
    if (!btn) return;
    selectCalendarDate(btn.dataset.calDate);
  });

  myApptsCalGridEl?.addEventListener("keydown", (evt) => {
    const btn = evt.target.closest("[data-cal-date]");
    if (!btn) return;
    const currentIso = btn.dataset.calDate;
    let deltaDays = 0;
    if (evt.key === "ArrowLeft") deltaDays = -1;
    else if (evt.key === "ArrowRight") deltaDays = 1;
    else if (evt.key === "ArrowUp") deltaDays = -7;
    else if (evt.key === "ArrowDown") deltaDays = 7;
    else if (evt.key === "Home") {
      const [y, m, d] = currentIso.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
      const dow = dt.getUTCDay();
      deltaDays = dow === 0 ? -6 : 1 - dow;
    } else if (evt.key === "End") {
      const [y, m, d] = currentIso.split("-").map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
      const dow = dt.getUTCDay();
      deltaDays = dow === 0 ? 0 : 7 - dow;
    } else {
      return;
    }
    evt.preventDefault();
    const [y, m, d] = currentIso.split("-").map(Number);
    const target = new Date(Date.UTC(y, m - 1, d + deltaDays, 12, 0, 0));
    const targetIso = target.toISOString().slice(0, 10);
    const ty = target.getUTCFullYear();
    const tm = target.getUTCMonth();
    if (ty !== myAppointmentsCalYear || tm !== myAppointmentsCalMonth) {
      myAppointmentsCalYear = ty;
      myAppointmentsCalMonth = tm;
      renderMyAppointmentsCalendar(targetIso);
      if (isVeterinarianAgendaEligible(authController?.snapshot()?.identity)) {
        loadAccountMyAppointmentsMonth(ty, tm, { focusDateIso: targetIso });
      }
    } else {
      renderMyAppointmentsCalendar(targetIso);
    }
  });

  myAppointmentsTodayBtn?.addEventListener("click", () => {
    if (myAppointmentsMode === "today" && myAppointmentsSelectedDate === myAppointmentsTodayIso) return;
    myAppointmentsMode = "today";
    myAppointmentsSelectedDate = myAppointmentsTodayIso;
    if (myAppointmentsTodayIso) {
      const [ty, tm] = myAppointmentsTodayIso.split("-").map(Number);
      if (myAppointmentsCalYear !== ty || myAppointmentsCalMonth !== tm - 1) {
        myAppointmentsCalYear = ty;
        myAppointmentsCalMonth = tm - 1;
        loadAccountMyAppointmentsMonth(ty, tm - 1);
      }
    }
    syncMyAppointmentsPeriodButtons();
    loadAccountMyAppointments();
  });

  myAppointmentsWeekBtn?.addEventListener("click", () => {
    if (myAppointmentsMode === "week") return;
    myAppointmentsMode = "week";
    myAppointmentsSelectedDate = null;
    if (myAppointmentsTodayIso) {
      const [ty, tm] = myAppointmentsTodayIso.split("-").map(Number);
      if (myAppointmentsCalYear !== ty || myAppointmentsCalMonth !== tm - 1) {
        myAppointmentsCalYear = ty;
        myAppointmentsCalMonth = tm - 1;
        loadAccountMyAppointmentsMonth(ty, tm - 1);
      }
    }
    syncMyAppointmentsPeriodButtons();
    loadAccountMyAppointments();
  });

  myAppointmentsRetryBtn?.addEventListener("click", loadAccountMyAppointments);

  myAppointmentsLinkBtn?.addEventListener("click", () => {
    const identity = authController?.snapshot()?.identity;
    const btn = document.querySelector("#appointments-nav-button");
    const view = document.querySelector("#appointments-view");
    if (btn && view) authController.activateModuleNav(btn, view);
    navigationRouter?.syncHash({ module: "appointments" });
    appointmentsController.openAppointmentsView({
      status: null,
      veterinarianId: identity?.userId || "",
      period: myAppointmentsMode === "week" ? "week" : "today",
      date: myAppointmentsMode === "day" ? myAppointmentsSelectedDate : undefined
    });
  });

  const accountProfileDialog = get("account-profile-dialog");
  const accountProfileForm = get("account-profile-form");
  const accountProfileErr = get("account-profile-form-error");
  const editProfileBtn = get("account-edit-profile-btn");
  const cancelProfileBtn = get("account-profile-cancel-btn");
  const saveProfileBtn = get("account-profile-save-btn");

  function openAccountProfileEditor() {
    if (!accountProfileForm || !accountProfileDialog || accountProfileDialog.open) return;
    clearApiErrors(accountProfileForm, accountProfileErr);
    const viewEl = get("account-view");
    const firstInput = get("account-first-name");
    const lastInput = get("account-last-name");
    const profile = authController?.snapshot()?.identity?.profile;
    if (firstInput) firstInput.value = viewEl?.dataset.firstName || profile?.firstName || "";
    if (lastInput) lastInput.value = viewEl?.dataset.lastName || profile?.lastName || "";
    accountProfileDialog.showModal();
    firstInput?.focus({ preventScroll: true });
  }

  function closeAccountProfileEditor() {
    clearApiErrors(accountProfileForm, accountProfileErr);
    if (accountProfileDialog?.open) accountProfileDialog.close();
    editProfileBtn?.focus({ preventScroll: true });
  }

  editProfileBtn?.addEventListener("click", openAccountProfileEditor);
  cancelProfileBtn?.addEventListener("click", closeAccountProfileEditor);
  get("close-account-profile-circle")?.addEventListener("click", closeAccountProfileEditor);
  accountProfileDialog?.addEventListener("cancel", (evt) => {
    evt.preventDefault();
    closeAccountProfileEditor();
  });

  const coverBanner = get("account-cover-banner");
  const coverCustomImg = get("account-cover-custom-img");
  const coverPicker = get("account-cover-picker");
  const coverPickerBtn = get("account-cover-picker-btn");
  const coverResetBtn = get("account-cover-reset-btn");
  const coverUploadBtn = get("account-cover-upload-btn");
  const coverFileInput = get("account-cover-file-input");
  const coverFileHint = get("account-cover-file-hint");
  const coverPickerErr = get("account-cover-picker-error");
  const coverCancelBtn = get("account-cover-cancel-btn");
  const coverSaveBtn = get("account-cover-save-btn");
  let previewCoverPreset = null;
  let pendingCoverFile = null;
  let previewCoverObjectUrl = null;
  let savedCoverSrcSnapshot = null;

  function clearCoverPickerError() {
    if (!coverPickerErr) return;
    coverPickerErr.textContent = "";
    coverPickerErr.hidden = true;
  }

  function showCoverPickerError(message) {
    if (!coverPickerErr) return;
    coverPickerErr.textContent = message;
    coverPickerErr.hidden = false;
  }

  function revokePreviewCoverObjectUrl() {
    if (previewCoverObjectUrl) {
      URL.revokeObjectURL(previewCoverObjectUrl);
      previewCoverObjectUrl = null;
    }
  }

  function syncCoverSwatches(activePreset) {
    coverPicker?.querySelectorAll("[data-cover-option]").forEach((btn) => {
      const selected = Boolean(activePreset) && btn.dataset.coverOption === activePreset;
      btn.classList.toggle("is-selected", selected);
      btn.setAttribute("aria-pressed", String(selected));
    });
  }

  function closeCoverPicker({ revert = true } = {}) {
    const accountViewEl = get("account-view");
    revokePreviewCoverObjectUrl();
    pendingCoverFile = null;
    if (coverFileInput) coverFileInput.value = "";
    if (coverFileHint) {
      coverFileHint.textContent = "";
      coverFileHint.hidden = true;
    }
    clearCoverPickerError();
    if (revert) {
      const savedPreset = accountViewEl?.dataset.coverPreset || "azul-petcare";
      const hasCustomCover = accountViewEl?.dataset.hasCustomCover === "true";
      if (coverBanner) coverBanner.dataset.cover = savedPreset;
      if (accountViewEl) accountViewEl.dataset.cover = savedPreset;
      if (coverCustomImg) {
        if (hasCustomCover && savedCoverSrcSnapshot) {
          coverCustomImg.src = savedCoverSrcSnapshot;
          coverCustomImg.hidden = false;
        } else {
          coverCustomImg.removeAttribute("src");
          coverCustomImg.hidden = true;
        }
      }
    }
    savedCoverSrcSnapshot = null;
    previewCoverPreset = null;
    if (coverPicker) coverPicker.hidden = true;
  }

  coverPickerBtn?.addEventListener("click", () => {
    if (!coverPicker) return;
    if (!coverPicker.hidden) {
      closeCoverPicker({ revert: true });
      return;
    }
    const accountViewEl = get("account-view");
    const current = accountViewEl?.dataset.coverPreset || "azul-petcare";
    const hasCustomCover = accountViewEl?.dataset.hasCustomCover === "true";
    savedCoverSrcSnapshot = coverCustomImg && !coverCustomImg.hidden ? coverCustomImg.getAttribute("src") : null;
    previewCoverPreset = current;
    pendingCoverFile = null;
    clearCoverPickerError();
    syncCoverSwatches(hasCustomCover ? null : current);
    coverPicker.hidden = false;
  });

  coverUploadBtn?.addEventListener("click", () => {
    clearCoverPickerError();
    coverFileInput?.click();
  });

  coverFileInput?.addEventListener("change", () => {
    clearCoverPickerError();
    const file = coverFileInput.files?.[0];
    if (!file) return;
    pendingCoverFile = file;
    revokePreviewCoverObjectUrl();
    previewCoverObjectUrl = URL.createObjectURL(file);
    if (coverCustomImg) {
      coverCustomImg.src = previewCoverObjectUrl;
      coverCustomImg.hidden = false;
    }
    if (coverFileHint) {
      coverFileHint.textContent = `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`;
      coverFileHint.hidden = false;
    }
    syncCoverSwatches(null);
  });

  coverPicker?.addEventListener("click", (evt) => {
    const btn = evt.target.closest("[data-cover-option]");
    if (!btn) return;
    clearCoverPickerError();
    pendingCoverFile = null;
    revokePreviewCoverObjectUrl();
    if (coverFileInput) coverFileInput.value = "";
    if (coverFileHint) {
      coverFileHint.textContent = "";
      coverFileHint.hidden = true;
    }
    if (coverCustomImg) {
      coverCustomImg.removeAttribute("src");
      coverCustomImg.hidden = true;
    }
    const preset = btn.dataset.coverOption || "azul-petcare";
    previewCoverPreset = preset;
    if (coverBanner) coverBanner.dataset.cover = preset;
    const accountViewEl = get("account-view");
    if (accountViewEl) accountViewEl.dataset.cover = preset;
    syncCoverSwatches(preset);
  });

  coverCancelBtn?.addEventListener("click", () => closeCoverPicker({ revert: true }));

  async function saveCoverPreset(preset) {
    if (coverSaveBtn) coverSaveBtn.disabled = true;
    if (coverResetBtn) coverResetBtn.disabled = true;
    if (coverUploadBtn) coverUploadBtn.disabled = true;
    clearCoverPickerError();
    try {
      const updated = await apiClient.requestJson("/api/v1/auth/profile/cover", {
        method: "PUT",
        body: { coverPreset: preset }
      });
      if (updated?.profile) {
        homeOverview.sessionReady(updated);
      }
      closeCoverPicker({ revert: false });
      showToast({ variant: "success", message: tr("Portada actualizada correctamente."), document });
    } catch (error) {
      showCoverPickerError(error?.message || tr("No se pudo actualizar la portada."));
    } finally {
      if (coverSaveBtn) coverSaveBtn.disabled = false;
      if (coverResetBtn) coverResetBtn.disabled = false;
      if (coverUploadBtn) coverUploadBtn.disabled = false;
    }
  }

  async function saveCustomCoverFile(file) {
    if (coverSaveBtn) coverSaveBtn.disabled = true;
    if (coverResetBtn) coverResetBtn.disabled = true;
    if (coverUploadBtn) coverUploadBtn.disabled = true;
    clearCoverPickerError();
    try {
      const formData = new FormData();
      formData.append("file", file);
      const updated = await apiClient.requestJson("/api/v1/auth/profile/cover/image", {
        method: "PUT",
        body: formData
      });
      if (updated?.profile) {
        homeOverview.sessionReady(updated);
      }
      closeCoverPicker({ revert: false });
      showToast({ variant: "success", message: tr("Portada personalizada actualizada."), document });
    } catch (error) {
      const msg = error?.fieldErrors?.[0]?.message || error?.message || tr("No se pudo subir la imagen de portada.");
      showCoverPickerError(msg);
    } finally {
      if (coverSaveBtn) coverSaveBtn.disabled = false;
      if (coverResetBtn) coverResetBtn.disabled = false;
      if (coverUploadBtn) coverUploadBtn.disabled = false;
    }
  }

  coverSaveBtn?.addEventListener("click", () => {
    if (pendingCoverFile) {
      saveCustomCoverFile(pendingCoverFile);
      return;
    }
    const target = previewCoverPreset || get("account-view")?.dataset.coverPreset || "azul-petcare";
    saveCoverPreset(target);
  });

  coverResetBtn?.addEventListener("click", async () => {
    if (coverResetBtn) coverResetBtn.disabled = true;
    try {
      const updated = await apiClient.requestJson("/api/v1/auth/profile/cover", {
        method: "DELETE"
      });
      if (updated?.profile) {
        homeOverview.sessionReady(updated);
      }
      closeCoverPicker({ revert: false });
      showToast({ variant: "success", message: tr("Se restauró la portada predeterminada."), document });
    } catch {
      showToast({ variant: "danger", message: tr("No se pudo quitar la portada."), document });
    } finally {
      if (coverResetBtn) coverResetBtn.disabled = false;
    }
  });

  const avatarDialog = get("account-avatar-dialog");
  const avatarPickerBtn = get("account-avatar-picker-btn");
  const avatarForm = get("account-avatar-form");
  const avatarFileInput = get("account-avatar-file-input");
  const avatarChooseBtn = get("account-avatar-choose-btn");
  const avatarRemoveBtn = get("account-avatar-remove-btn");
  const avatarCancelBtn = get("account-avatar-cancel-btn");
  const avatarSaveBtn = get("account-avatar-save-btn");
  const avatarPreviewImg = get("account-avatar-preview-img");
  const avatarPreviewInitials = get("account-avatar-preview-initials");
  const avatarFileName = get("account-avatar-file-name");
  const avatarFormErr = get("account-avatar-form-error");
  let pendingAvatarFile = null;
  let previewAvatarObjectUrl = null;

  function clearAvatarError() {
    if (!avatarFormErr) return;
    avatarFormErr.textContent = "";
    avatarFormErr.hidden = true;
  }

  function showAvatarError(message) {
    if (!avatarFormErr) return;
    avatarFormErr.textContent = message;
    avatarFormErr.hidden = false;
  }

  function revokePreviewAvatarUrl() {
    if (previewAvatarObjectUrl) {
      URL.revokeObjectURL(previewAvatarObjectUrl);
      previewAvatarObjectUrl = null;
    }
  }

  function openAvatarDialog() {
    if (!avatarDialog || avatarDialog.open) return;
    clearAvatarError();
    revokePreviewAvatarUrl();
    pendingAvatarFile = null;
    if (avatarFileInput) avatarFileInput.value = "";
    if (avatarSaveBtn) avatarSaveBtn.disabled = true;
    if (avatarFileName) avatarFileName.textContent = tr("JPEG, PNG o WebP · Máx. 5 MB");

    const accountViewEl = get("account-view");
    const hasAvatar = accountViewEl?.dataset.hasAvatar === "true";
    const currentInitials = get("account-view-avatar")?.textContent || "PC";
    const currentImgSrc = get("account-view-avatar-img")?.getAttribute("src");
    if (avatarPreviewInitials) avatarPreviewInitials.textContent = currentInitials;
    if (avatarPreviewImg && avatarPreviewInitials) {
      if (hasAvatar && currentImgSrc) {
        avatarPreviewImg.src = currentImgSrc;
        avatarPreviewImg.hidden = false;
        avatarPreviewInitials.hidden = true;
      } else {
        avatarPreviewImg.removeAttribute("src");
        avatarPreviewImg.hidden = true;
        avatarPreviewInitials.hidden = false;
      }
    }
    if (avatarRemoveBtn) avatarRemoveBtn.hidden = !hasAvatar;
    avatarDialog.showModal();
    avatarChooseBtn?.focus({ preventScroll: true });
  }

  function closeAvatarDialog() {
    clearAvatarError();
    revokePreviewAvatarUrl();
    pendingAvatarFile = null;
    if (avatarFileInput) avatarFileInput.value = "";
    if (avatarDialog?.open) avatarDialog.close();
    avatarPickerBtn?.focus({ preventScroll: true });
  }

  avatarPickerBtn?.addEventListener("click", openAvatarDialog);
  avatarCancelBtn?.addEventListener("click", closeAvatarDialog);
  get("close-account-avatar-circle")?.addEventListener("click", closeAvatarDialog);
  avatarDialog?.addEventListener("cancel", (evt) => {
    evt.preventDefault();
    closeAvatarDialog();
  });

  avatarChooseBtn?.addEventListener("click", () => {
    clearAvatarError();
    avatarFileInput?.click();
  });

  avatarFileInput?.addEventListener("change", () => {
    clearAvatarError();
    const file = avatarFileInput.files?.[0];
    if (!file) return;
    pendingAvatarFile = file;
    revokePreviewAvatarUrl();
    previewAvatarObjectUrl = URL.createObjectURL(file);
    if (avatarPreviewImg && avatarPreviewInitials) {
      avatarPreviewImg.src = previewAvatarObjectUrl;
      avatarPreviewImg.hidden = false;
      avatarPreviewInitials.hidden = true;
    }
    if (avatarFileName) {
      avatarFileName.textContent = `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB)`;
    }
    if (avatarSaveBtn) avatarSaveBtn.disabled = false;
  });

  avatarForm?.addEventListener("submit", async (evt) => {
    evt.preventDefault();
    if (!pendingAvatarFile) return;
    clearAvatarError();
    if (avatarSaveBtn) avatarSaveBtn.disabled = true;
    if (avatarRemoveBtn) avatarRemoveBtn.disabled = true;
    try {
      const formData = new FormData();
      formData.append("file", pendingAvatarFile);
      const updated = await apiClient.requestJson("/api/v1/auth/profile/avatar", {
        method: "PUT",
        body: formData
      });
      if (updated?.profile) {
        homeOverview.sessionReady(updated);
      }
      closeAvatarDialog();
      showToast({ variant: "success", message: tr("Foto de perfil actualizada."), document });
    } catch (error) {
      const msg = error?.fieldErrors?.[0]?.message || error?.message || tr("No se pudo actualizar la foto de perfil.");
      showAvatarError(msg);
      if (avatarSaveBtn) avatarSaveBtn.disabled = false;
    } finally {
      if (avatarRemoveBtn) avatarRemoveBtn.disabled = false;
    }
  });

  avatarRemoveBtn?.addEventListener("click", async () => {
    clearAvatarError();
    if (avatarRemoveBtn) avatarRemoveBtn.disabled = true;
    if (avatarSaveBtn) avatarSaveBtn.disabled = true;
    try {
      const updated = await apiClient.requestJson("/api/v1/auth/profile/avatar", {
        method: "DELETE"
      });
      if (updated?.profile) {
        homeOverview.sessionReady(updated);
      }
      closeAvatarDialog();
      showToast({ variant: "success", message: tr("Se quitó tu foto de perfil."), document });
    } catch (error) {
      showAvatarError(error?.message || tr("No se pudo quitar la foto de perfil."));
    } finally {
      if (avatarRemoveBtn) avatarRemoveBtn.disabled = false;
    }
  });

  accountProfileForm?.addEventListener("submit", async (evt) => {
    evt.preventDefault();
    clearApiErrors(accountProfileForm, accountProfileErr);
    const firstName = get("account-first-name")?.value.trim() || "";
    const lastName = get("account-last-name")?.value.trim() || "";

    if (!firstName || !lastName) {
      const fieldErrors = [];
      if (!firstName) fieldErrors.push({ field: "firstName", message: tr("El nombre es obligatorio.") });
      if (!lastName) fieldErrors.push({ field: "lastName", message: tr("El apellido es obligatorio.") });
      applyApiError(accountProfileForm, { message: tr("Revisa los campos indicados."), fieldErrors }, accountProfileErr);
      return;
    }

    if (saveProfileBtn) saveProfileBtn.disabled = true;
    try {
      const updated = await apiClient.requestJson("/api/v1/auth/profile", {
        method: "PUT",
        body: { firstName, lastName }
      });
      if (updated?.profile) {
        homeOverview.sessionReady(updated);
      }
      closeAccountProfileEditor();
      loadAccountSecurityActivity();
      showToast({ variant: "success", message: tr("Perfil actualizado correctamente."), document });
    } catch (error) {
      applyApiError(accountProfileForm, error, accountProfileErr);
    } finally {
      if (saveProfileBtn) saveProfileBtn.disabled = false;
    }
  });

  const passwordDialog = get("account-password-dialog");
  const openPasswordModalBtn = get("account-open-password-modal-btn");
  const accountPasswordForm = get("account-password-form");
  const accountPasswordErr = get("account-password-form-error");
  const savePasswordBtn = get("account-password-save-btn");

  function closePasswordDialog() {
    if (!passwordDialog) return;
    clearApiErrors(accountPasswordForm, accountPasswordErr);
    accountPasswordForm?.reset();
    if (passwordDialog.open) passwordDialog.close();
    openPasswordModalBtn?.focus({ preventScroll: true });
  }

  openPasswordModalBtn?.addEventListener("click", () => {
    if (!passwordDialog) return;
    clearApiErrors(accountPasswordForm, accountPasswordErr);
    accountPasswordForm?.reset();
    if (typeof passwordDialog.showModal === "function" && !passwordDialog.open) {
      passwordDialog.showModal();
    }
    get("account-current-password")?.focus({ preventScroll: true });
  });
  get("account-password-cancel-btn")?.addEventListener("click", closePasswordDialog);
  get("close-account-password-circle")?.addEventListener("click", closePasswordDialog);
  passwordDialog?.addEventListener("cancel", (evt) => {
    evt.preventDefault();
    closePasswordDialog();
  });

  accountPasswordForm?.addEventListener("submit", async (evt) => {
    evt.preventDefault();
    clearApiErrors(accountPasswordForm, accountPasswordErr);

    const currentPassword = get("account-current-password")?.value || "";
    const newPassword = get("account-new-password")?.value || "";
    const confirmPassword = get("account-confirm-password")?.value || "";

    const fieldErrors = [];
    if (!currentPassword.trim()) {
      fieldErrors.push({ field: "currentPassword", message: tr("Ingresa tu contraseña actual.") });
    }
    if (!newPassword.trim() || newPassword.length < 12 || newPassword.length > 200) {
      fieldErrors.push({ field: "newPassword", message: tr("La nueva contraseña debe tener entre 12 y 200 caracteres.") });
    }
    if (!confirmPassword.trim() || confirmPassword !== newPassword) {
      fieldErrors.push({ field: "confirmPassword", message: tr("La confirmación no coincide con la nueva contraseña.") });
    }
    if (fieldErrors.length > 0) {
      applyApiError(accountPasswordForm, { message: tr("Revisa los campos indicados."), fieldErrors }, accountPasswordErr);
      return;
    }

    if (savePasswordBtn) savePasswordBtn.disabled = true;
    try {
      await apiClient.requestJson("/api/v1/auth/change-password", {
        method: "POST",
        body: { currentPassword, newPassword, confirmPassword }
      });
      accountPasswordForm.reset();
      if (passwordDialog?.open) passwordDialog.close();
      showToast({
        variant: "success",
        message: tr("Contraseña actualizada. Inicia sesión nuevamente con tu nueva contraseña."),
        document
      });
      get("logout-button")?.click();
    } catch (error) {
      applyApiError(accountPasswordForm, error, accountPasswordErr);
    } finally {
      if (savePasswordBtn) savePasswordBtn.disabled = false;
    }
  });

  const twoFaBadge = get("account-2fa-status-badge");
  const openTwoFaSetupBtn = get("account-open-2fa-setup-btn");
  const openTwoFaDisableBtn = get("account-open-2fa-disable-btn");
  const twoFaSetupDialog = get("account-2fa-setup-dialog");
  const twoFaDisableDialog = get("account-2fa-disable-dialog");
  const twoFaSetupSubtitle = get("account-2fa-setup-subtitle");
  const twoFaError = get("account-2fa-error");
  const twoFaDisableError = get("account-2fa-disable-error");
  const twoFaSetupForm = get("account-2fa-setup-form");
  const twoFaConfirmForm = get("account-2fa-confirm-form");
  const twoFaDisableForm = get("account-2fa-disable-form");
  const twoFaRecoveryBox = get("account-2fa-recovery-box");
  const twoFaRecoveryList = get("account-2fa-recovery-list");
  const twoFaRecoveryRemaining = get("account-2fa-recovery-remaining");
  const twoFaSecretEl = get("account-2fa-secret");

  function setTwoFaSetupStep(step) {
    if (twoFaSetupForm) twoFaSetupForm.hidden = step !== 1;
    if (twoFaConfirmForm) twoFaConfirmForm.hidden = step !== 2;
    if (twoFaRecoveryBox) twoFaRecoveryBox.hidden = step !== 3;
    if (twoFaSetupSubtitle) {
      twoFaSetupSubtitle.textContent = step === 1
        ? tr("Paso 1 de 3 · Confirma tu identidad")
        : step === 2
          ? tr("Paso 2 de 3 · Vincula tu app autenticadora")
          : tr("Paso 3 de 3 · Guarda tus códigos de recuperación");
    }
  }

  function renderTwoFactorUi(status) {
    const enabled = Boolean(status?.enabled);
    const twoFaSection = get("account-2fa-section");
    if (twoFaSection) {
      twoFaSection.classList.toggle("is-2fa-enabled", enabled);
    }
    if (twoFaBadge) {
      twoFaBadge.textContent = enabled ? tr("Activada") : tr("Desactivada");
      twoFaBadge.className = enabled ? "pc-account-badge pc-account-badge--on" : "pc-account-badge pc-account-badge--off";
    }
    if (openTwoFaSetupBtn) openTwoFaSetupBtn.hidden = enabled;
    if (openTwoFaDisableBtn) openTwoFaDisableBtn.hidden = !enabled;
    if (twoFaRecoveryRemaining) {
      const count = Number(status?.remainingRecoveryCodes ?? 0);
      twoFaRecoveryRemaining.hidden = !enabled;
      twoFaRecoveryRemaining.textContent = enabled
        ? tr("Códigos de recuperación disponibles: {count}", { count })
        : "";
    }
  }

  async function loadTwoFactorStatus() {
    if (!twoFaBadge) return;
    try {
      const status = await apiClient.requestJson("/api/v1/auth/2fa/status");
      renderTwoFactorUi(status);
    } catch {
      // Keep default badge if unavailable
    }
  }

  function clearTwoFaSensitiveDom() {
    const qrEl = get("account-2fa-qr");
    const manualDetails = get("account-2fa-manual-details");
    if (qrEl) qrEl.replaceChildren();
    if (twoFaSecretEl) twoFaSecretEl.textContent = "";
    if (manualDetails) manualDetails.open = false;
  }

  function closeTwoFaSetupDialog() {
    if (!twoFaSetupDialog) return;
    clearApiErrors(twoFaSetupForm, twoFaError);
    clearApiErrors(twoFaConfirmForm, twoFaError);
    twoFaSetupForm?.reset();
    twoFaConfirmForm?.reset();
    clearTwoFaSensitiveDom();
    if (twoFaRecoveryList) twoFaRecoveryList.replaceChildren();
    if (twoFaSetupDialog.open) twoFaSetupDialog.close();
    const targetBtn = openTwoFaDisableBtn && !openTwoFaDisableBtn.hidden ? openTwoFaDisableBtn : openTwoFaSetupBtn;
    targetBtn?.focus({ preventScroll: true });
  }

  function closeTwoFaDisableDialog() {
    if (!twoFaDisableDialog) return;
    clearApiErrors(twoFaDisableForm, twoFaDisableError);
    twoFaDisableForm?.reset();
    if (twoFaDisableDialog.open) twoFaDisableDialog.close();
    const targetBtn = openTwoFaSetupBtn && !openTwoFaSetupBtn.hidden ? openTwoFaSetupBtn : openTwoFaDisableBtn;
    targetBtn?.focus({ preventScroll: true });
  }

    openTwoFaSetupBtn?.addEventListener("click", () => {
    if (!twoFaSetupDialog) return;
    clearApiErrors(twoFaSetupForm, twoFaError);
    clearApiErrors(twoFaConfirmForm, twoFaError);
    twoFaSetupForm?.reset();
    twoFaConfirmForm?.reset();
    clearTwoFaSensitiveDom();
    setTwoFaSetupStep(1);
    if (typeof twoFaSetupDialog.showModal === "function" && !twoFaSetupDialog.open) {
      twoFaSetupDialog.showModal();
    }
    get("account-2fa-setup-password")?.focus({ preventScroll: true });
  });

  openTwoFaDisableBtn?.addEventListener("click", () => {
    if (!twoFaDisableDialog) return;
    clearApiErrors(twoFaDisableForm, twoFaDisableError);
    twoFaDisableForm?.reset();
    if (typeof twoFaDisableDialog.showModal === "function" && !twoFaDisableDialog.open) {
      twoFaDisableDialog.showModal();
    }
    get("account-2fa-disable-password")?.focus({ preventScroll: true });
  });

  get("account-2fa-step1-cancel-btn")?.addEventListener("click", closeTwoFaSetupDialog);
  get("account-2fa-cancel-btn")?.addEventListener("click", closeTwoFaSetupDialog);
  get("account-2fa-done-btn")?.addEventListener("click", closeTwoFaSetupDialog);
  get("close-account-2fa-setup-circle")?.addEventListener("click", closeTwoFaSetupDialog);
  twoFaSetupDialog?.addEventListener("cancel", (evt) => {
    evt.preventDefault();
    closeTwoFaSetupDialog();
  });

  get("account-2fa-disable-cancel-btn")?.addEventListener("click", closeTwoFaDisableDialog);
  get("close-account-2fa-disable-circle")?.addEventListener("click", closeTwoFaDisableDialog);
  twoFaDisableDialog?.addEventListener("cancel", (evt) => {
    evt.preventDefault();
    closeTwoFaDisableDialog();
  });

  get("account-2fa-copy-secret-btn")?.addEventListener("click", async () => {
    const secret = twoFaSecretEl?.textContent?.trim();
    if (!secret) return;
    try {
      await navigator.clipboard?.writeText(secret);
      showToast({ variant: "success", message: tr("Clave copiada al portapapeles."), document });
    } catch {
      // Clipboard optional
    }
  });

  get("account-2fa-copy-codes-btn")?.addEventListener("click", async () => {
    if (!twoFaRecoveryList) return;
    const codesText = Array.from(twoFaRecoveryList.querySelectorAll(".pc-account-2fa-code-pill"))
      .map((el) => el.textContent?.trim())
      .filter(Boolean)
      .join("\n");
    if (!codesText) return;
    try {
      await navigator.clipboard?.writeText(codesText);
      showToast({ variant: "success", message: tr("Códigos copiados al portapapeles."), document });
    } catch {
      // Clipboard optional
    }
  });

  twoFaSetupForm?.addEventListener("submit", async (evt) => {
    evt.preventDefault();
    clearApiErrors(twoFaSetupForm, twoFaError);
    const currentPassword = get("account-2fa-setup-password")?.value || "";
    if (!currentPassword.trim()) {
      applyApiError(twoFaSetupForm, {
        message: tr("Revisa los campos indicados."),
        fieldErrors: [{ field: "currentPassword", message: tr("Ingresa tu contraseña actual.") }]
      }, twoFaError);
      return;
    }
    const btn = get("account-2fa-setup-btn");
    if (btn) btn.disabled = true;
    try {
      const res = await apiClient.requestJson("/api/v1/auth/2fa/setup", {
        method: "POST",
        body: { currentPassword }
      });
      const qrEl = get("account-2fa-qr");
      const manualDetails = get("account-2fa-manual-details");
      if (manualDetails) manualDetails.open = false;
      if (twoFaSecretEl) twoFaSecretEl.textContent = res.secret || "";
      if (qrEl) {
        if (res.otpauthUri) {
          qrEl.replaceChildren(createQrSvgElement(res.otpauthUri, { document, quietZone: 4 }));
        } else {
          qrEl.replaceChildren();
        }
      }
      twoFaSetupForm.reset();
      twoFaConfirmForm?.reset();
      setTwoFaSetupStep(2);
      get("account-2fa-confirm-code")?.focus({ preventScroll: true });
    } catch (error) {
      applyApiError(twoFaSetupForm, error, twoFaError);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  twoFaConfirmForm?.addEventListener("submit", async (evt) => {
    evt.preventDefault();
    clearApiErrors(twoFaConfirmForm, twoFaError);
    const code = get("account-2fa-confirm-code")?.value.trim() || "";
    if (!code) {
      applyApiError(twoFaConfirmForm, {
        message: tr("Revisa los campos indicados."),
        fieldErrors: [{ field: "code", message: tr("Ingresa el código de 6 dígitos.") }]
      }, twoFaError);
      return;
    }
    const btn = get("account-2fa-confirm-btn");
    if (btn) btn.disabled = true;
    try {
      const res = await apiClient.requestJson("/api/v1/auth/2fa/confirm", {
        method: "POST",
        body: { code }
      });
      const codes = Array.isArray(res?.recoveryCodes) ? res.recoveryCodes : [];
      if (twoFaRecoveryList) {
        twoFaRecoveryList.replaceChildren(...codes.map((c) => {
          const pill = document.createElement("span");
          pill.className = "pc-account-2fa-code-pill";
          pill.textContent = c;
          return pill;
        }));
      }
      twoFaConfirmForm.reset();
      clearTwoFaSensitiveDom();
      await loadTwoFactorStatus();
      loadAccountSecurityActivity();
      setTwoFaSetupStep(3);
      get("account-2fa-done-btn")?.focus({ preventScroll: true });
      showToast({ variant: "success", message: tr("Verificación en dos pasos activada."), document });
    } catch (error) {
      applyApiError(twoFaConfirmForm, error, twoFaError);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  twoFaDisableForm?.addEventListener("submit", async (evt) => {
    evt.preventDefault();
    clearApiErrors(twoFaDisableForm, twoFaDisableError);
    const currentPassword = get("account-2fa-disable-password")?.value || "";
    if (!currentPassword.trim()) {
      applyApiError(twoFaDisableForm, {
        message: tr("Revisa los campos indicados."),
        fieldErrors: [{ field: "currentPassword", message: tr("Ingresa tu contraseña actual.") }]
      }, twoFaDisableError);
      return;
    }
    const btn = get("account-2fa-disable-btn");
    if (btn) btn.disabled = true;
    try {
      await apiClient.requestJson("/api/v1/auth/2fa/disable", {
        method: "POST",
        body: { currentPassword }
      });
      await loadTwoFactorStatus();
      loadAccountSecurityActivity();
      closeTwoFaDisableDialog();
      showToast({ variant: "success", message: tr("Verificación en dos pasos desactivada."), document });
    } catch (error) {
      applyApiError(twoFaDisableForm, error, twoFaDisableError);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  const appNavBtn = get("appointments-nav-button");
  const appView = get("appointments-view");

  appNavBtn?.addEventListener("click", () => {
    authController.activateModuleNav(appNavBtn, appView);
    appointmentsController.open?.();
    navigationRouter?.syncHash({ module: "appointments" });
  });

  const patNavBtn = get("patients-nav-button");
  const patView = get("patients-view");

  patNavBtn?.addEventListener("click", () => {
    authController.activateModuleNav(patNavBtn, patView);
    patientsController.openDirectory();
  });

  const ownNavBtn = get("owners-nav-button");
  const ownView = get("owners-view");

  ownNavBtn?.addEventListener("click", () => {
    authController.activateModuleNav(ownNavBtn, ownView);
    ownersController.openDirectory();
    navigationRouter?.syncHash({ module: "owners" });
  });

  const adminNavBtn = get("admin-nav-button");
  const adminView = get("admin-view");

  adminNavBtn?.addEventListener("click", () => {
    authController.activateModuleNav(adminNavBtn, adminView);
    const identity = authController?.snapshot()?.identity;
    const authorities = new Set(identity?.authorities || []);
    const defaultTab = authorities.has("USER_READ") ? "users" : "roles";
    authController.switchAdminTab(defaultTab);
    navigationRouter?.syncHash({ module: "admin", tab: defaultTab });
  });

  const prodNavBtn = get("products-nav-button");
  const prodView = get("products-view");

  prodNavBtn?.addEventListener("click", () => {
    authController.activateModuleNav(prodNavBtn, prodView);
    productsController.open();
    const identity = authController?.snapshot()?.identity;
    const authorities = new Set(identity?.authorities || []);
    const defaultTab = authorities.has("INVENTORY_READ") ? "branch-stocks" : "products-catalog";
    productsController.switchTab(defaultTab);
  });

  get("home-open-agenda")?.addEventListener("click", () => {
    authController.activateModuleNav(appNavBtn, appView);
    appointmentsController.open?.();
    navigationRouter?.syncHash({ module: "appointments" });
  });
  get("home-activity-open-agenda")?.addEventListener("click", () => {
    authController.activateModuleNav(appNavBtn, appView);
    appointmentsController.open?.();
    navigationRouter?.syncHash({ module: "appointments" });
  });
  return openAccountView;
}

const openAccountView = setupSubnavigation();

window.lucide?.createIcons?.();

authController.start();
