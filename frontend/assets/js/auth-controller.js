import { ApiRequestError } from "./api-client.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createAuthController({ document, window, client, errors, lifecycle = {} }) {
  const elements = findElements(document);
  const optional = findOptionalElements(document);
  let authenticatedIdentity = null;
  let status = "INITIALIZING";
  let submitting = false;
  let validationPromise = null;
  let sessionEpoch = 0;
  const navModules = {
    "dashboard-nav-button": "home",
    "appointments-nav-button": "appointments",
    "patients-nav-button": "patients",
    "owners-nav-button": "owners",
    "admin-nav-button": "administration",
    "users-nav-button": "administration",
    "roles-nav-button": "administration",
    "products-nav-button": "inventory"
  };
  const moduleLabels = { home: "Inicio", appointments: "Agenda", patients: "Pacientes", owners: "Propietarios", administration: "Administración", inventory: "Inventario" };
  const sidebarActions = {
    "create-appointment": { permission: "APPOINTMENT_CREATE", nav: "appointmentsNavButton", target: "#new-appointment-view-button" },
    "create-patient": { permission: "PATIENT_CREATE", nav: "patientsNavButton", target: "#patients-new-patient-button" },
    "create-owner": { permission: "OWNER_CREATE", nav: "ownersNavButton", target: "#new-owner-button" },
    "create-user": { permission: "USER_MANAGE", nav: "usersNavButton", target: "#new-user-button" },
    "assign-roles": { permission: "ROLE_MANAGE", nav: "rolesNavButton", target: "#assign-user-roles-button" },
    "create-product": { permission: "PRODUCT_CREATE", nav: "productsNavButton", target: "#new-product-button" },
    catalog: { permission: "PRODUCT_READ", nav: "productsNavButton", target: "#tab-products-catalog" },
    "stock-entry": { permission: "INVENTORY_ENTRY", nav: "productsNavButton", target: "#new-stock-entry-button" }
  };
  let activeNavModule = "home";

  const removeSessionRejectedHandler = client.setSessionRejectedHandler(handleSessionRejected);
  elements.form.addEventListener("submit", handleLoginSubmit);
  elements.logoutButton.addEventListener("click", logout);
  elements.retryButton.addEventListener("click", handleRetry);
  const handleMobileNavDismiss = () => closeMobileNav(true);
  optional.togglePasswordButton?.addEventListener("click", togglePasswordVisibility);
  optional.mobileNavToggle?.addEventListener("click", toggleMobileNav);
  optional.mobileNavClose?.addEventListener("click", handleMobileNavDismiss);
  optional.mobileNavBackdrop?.addEventListener("click", handleMobileNavDismiss);
  optional.dashboardNavButton?.addEventListener("click", openDashboardHome);
  const moduleNavListeners = [];
  for (const [button, view] of [
    [optional.adminNavButton, optional.adminView || optional.usersView],
    [optional.usersNavButton, optional.usersView],
    [optional.rolesNavButton, optional.rolesView],
    [optional.ownersNavButton, optional.ownersView],
    [optional.patientsNavButton, optional.patientsView],
    [optional.appointmentsNavButton, optional.appointmentsView],
    [optional.productsNavButton, optional.productsView]
  ]) {
    if (button) {
      const h = () => activateModuleNav(button, view);
      button.addEventListener("click", h);
      moduleNavListeners.push([button, h]);
    }
  }
  const backListeners = [];
  for (const backBtn of [
    optional.adminBackButton,
    optional.usersBackButton,
    optional.rolesBackButton,
    optional.ownersBackButton,
    optional.patientsBackButton,
    optional.appointmentsBackButton,
    optional.productsBackButton
  ]) {
    if (backBtn) {
      const h = () => openDashboardHome();
      backBtn.addEventListener("click", h);
      backListeners.push([backBtn, h]);
    }
  }

  optional.tabAdminUsers?.addEventListener("click", () => switchAdminTab("users"));
  optional.tabAdminRoles?.addEventListener("click", () => switchAdminTab("roles"));
  optional.tabAdminUsers?.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      optional.tabAdminRoles?.focus();
      switchAdminTab("roles");
    }
  });
  optional.tabAdminRoles?.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      optional.tabAdminUsers?.focus();
      switchAdminTab("users");
    }
  });
  const homeClickMap = [
    [optional.homeActionAppointments, () => optional.appointmentsNavButton?.click()],
    [optional.homeActionPatients, () => optional.patientsNavButton?.click()],
    [optional.homeActionOwners, () => optional.ownersNavButton?.click()],
    [optional.homeActionUsers, () => {
      if (optional.adminNavButton && !optional.adminNavButton.hidden) {
        optional.adminNavButton.click();
        return;
      }
      const notice = document.querySelector("#dashboard-navigation-notice");
      if (notice) {
        notice.textContent = "No tienes permisos para acceder a Administración.";
        notice.hidden = false;
      }
    }]
  ];
  for (const [el, h] of homeClickMap) {
    if (el) {
      el.addEventListener("click", h);
      backListeners.push([el, h]);
    }
  }
  optional.homeNewOwnerButton?.addEventListener("click", () => {
    if (optional.ownersNavButton && !optional.ownersNavButton.hidden) {
      optional.ownersNavButton.click();
      document.querySelector("#new-owner-button")?.click();
    }
  });
  optional.homeNewPatientButton?.addEventListener("click", () => {
    if (optional.patientsNavButton && !optional.patientsNavButton.hidden) {
      optional.patientsNavButton.click();
      document.querySelector("#patients-new-patient-button")?.click();
    } else if (optional.ownersNavButton && !optional.ownersNavButton.hidden) {
      optional.ownersNavButton.click();
      document.querySelector("#new-patient-button")?.click();
    }
  });
  const handleRailClick = (event) => {
    const arrowBtn = event.target.closest(".pc-nav-arrow-btn, .pc-nav-group-heading");
    if (arrowBtn) {
      event.preventDefault();
      event.stopPropagation();
      const group = arrowBtn.closest("[data-nav-group]");
      if (group) {
        const currentlyExpanded = group.dataset.accordionExpanded === "true";
        const nextExpanded = !currentlyExpanded;
        if (nextExpanded) {
          for (const other of document.querySelectorAll("[data-nav-group]")) {
            if (other !== group) {
              other.dataset.accordionExpanded = "false";
              for (const btn of other.querySelectorAll(".pc-nav-arrow-btn, .pc-nav-group-heading")) {
                btn.setAttribute("aria-expanded", "false");
              }
            }
          }
        }
        group.dataset.accordionExpanded = String(nextExpanded);
        arrowBtn.setAttribute("aria-expanded", String(nextExpanded));
      }
      return;
    }
    const actionButton = event.target.closest("[data-nav-action]");
    if (actionButton) {
      const action = sidebarActions[actionButton.dataset.navAction];
      if (!isSidebarActionAllowed(action)) return;
      const target = document.querySelector(action.target);
      if (!target || target.disabled) return;
      if (optional[action.nav] && !optional[action.nav].hidden) {
        optional[action.nav].click();
      } else if (action === sidebarActions.catalog) {
        activateModuleNav(null, optional.productsView);
      }
      target.click();
      syncInventoryOptions();
      return;
    }
    const btn = event.target.closest(".pc-rail-icon-btn[data-rail-target]");
    if (!btn || btn.hidden) return;
    const target = resolveRailTarget(btn);
    if (target) {
      target.click();
    } else if (btn.dataset.navModule === "inventory") {
      activeNavModule = "inventory";
      activateModuleNav(null, optional.productsView);
    }
  };
  optional.mobileNav?.addEventListener("click", handleRailClick);
  const inventoryTabs = [...document.querySelectorAll("#tab-branch-stocks, #tab-products-catalog, #tab-inventory-movements, #tab-inventory-alerts")];
  for (const tab of inventoryTabs) {
    tab.addEventListener("click", syncInventoryOptions);
    tab.addEventListener("keydown", syncInventoryOptions);
  }
  const Observer = document.defaultView?.MutationObserver;
  const actionStateObserver = Observer ? new Observer(syncSidebarActions) : null;
  for (const action of Object.values(sidebarActions)) {
    const target = document.querySelector(action.target);
    if (target) actionStateObserver?.observe(target, { attributes: true, attributeFilter: ["disabled"] });
  }
  document.addEventListener("keydown", handleKeydown);
  window.addEventListener("pageshow", synchronizeAfterNavigation);
  window.addEventListener("popstate", synchronizeAfterNavigation);

  async function start() {
    if (window.sessionStorage?.getItem("petcare_access_token") && !client.hasAccessToken()) {
      client.setAccessToken(window.sessionStorage.getItem("petcare_access_token"));
    }
    if (client.hasAccessToken()) {
      await restoreSession();
      return;
    }
    showLogin();
  }

  const loginTwoFactorForm = document.querySelector("#login-2fa-form");
  const loginTwoFactorCode = document.querySelector("#login-2fa-code");
  const loginTwoFactorBackBtn = document.querySelector("#login-2fa-back-button");
  const loginTwoFactorSubmitBtn = document.querySelector("#login-2fa-submit-button");
  let pendingTwoFactorChallenge = null;

  function resetTwoFactorStep() {
    pendingTwoFactorChallenge = null;
    if (loginTwoFactorForm) {
      loginTwoFactorForm.reset();
      loginTwoFactorForm.hidden = true;
    }
    if (elements.form) {
      elements.form.hidden = false;
    }
  }

  loginTwoFactorBackBtn?.addEventListener("click", () => {
    errors.clearApiErrors(elements.form, elements.loginErrors);
    resetTwoFactorStep();
  });

  loginTwoFactorForm?.addEventListener("submit", async (evt) => {
    evt.preventDefault();
    if (!pendingTwoFactorChallenge || submitting) return;
    const code = loginTwoFactorCode?.value.trim() || "";
    if (!code) {
      errors.applyApiError(loginTwoFactorForm, { message: "Ingresa el código de verificación." }, elements.loginErrors);
      return;
    }
    errors.clearApiErrors(loginTwoFactorForm, elements.loginErrors);
    submitting = true;
    if (loginTwoFactorSubmitBtn) loginTwoFactorSubmitBtn.disabled = true;
    try {
      const response = await client.requestJson("/api/v1/auth/login/verify-2fa", {
        method: "POST",
        useAccessToken: false,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeToken: pendingTwoFactorChallenge.challengeToken,
          code
        })
      });
      const login = validLoginResponse(response);
      const { clinicSlug, email } = pendingTwoFactorChallenge;
      if (clinicSlug) window.sessionStorage?.setItem("petcare.sessionClinic", String(clinicSlug));
      if (email) window.sessionStorage?.setItem("petcare.sessionEmail", String(email));
      resetTwoFactorStep();
      client.setAccessToken(login.accessToken);
      sessionEpoch += 1;
      await restoreSession();
    } catch (error) {
      errors.applyApiError(loginTwoFactorForm, error, elements.loginErrors);
    } finally {
      submitting = false;
      if (loginTwoFactorSubmitBtn) loginTwoFactorSubmitBtn.disabled = false;
    }
  });

  return Object.freeze({
    start,
    logout,
    restoreSession,
    snapshot: () => Object.freeze({ status, identity: authenticatedIdentity }),
    destroy,
    markActiveSubNav,
    activateModuleNav,
    openDashboardHome,
    switchAdminTab
  });

  async function handleLoginSubmit(event) {
    event.preventDefault();
    if (submitting) {
      return;
    }
    errors.clearApiErrors(elements.form, elements.loginErrors);
    elements.form.classList.add("was-validated");
    if (!elements.form.checkValidity()) {
      elements.form.querySelector(":invalid")?.focus();
      return;
    }

    submitting = true;
    setLoginLoading(true);
    const fields = new FormData(elements.form);
    try {
      const response = await client.requestJson("/api/v1/auth/login", {
        method: "POST",
        useAccessToken: false,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicSlug: fields.get("clinicSlug"),
          email: fields.get("email"),
          password: fields.get("password")
        })
      });
      const clinicSlug = fields.get("clinicSlug");
      const email = fields.get("email");
      if (response?.requiresTwoFactor === true && typeof response?.challengeToken === "string" && response.challengeToken.length > 0) {
        pendingTwoFactorChallenge = {
          challengeToken: response.challengeToken,
          clinicSlug,
          email
        };
        if (elements.form) elements.form.hidden = true;
        if (loginTwoFactorForm) {
          loginTwoFactorForm.reset();
          loginTwoFactorForm.hidden = false;
        }
        loginTwoFactorCode?.focus({ preventScroll: true });
        return;
      }
      const login = validLoginResponse(response);
      if (clinicSlug) {
        window.sessionStorage?.setItem("petcare.sessionClinic", String(clinicSlug));
      }
      if (email) {
        window.sessionStorage?.setItem("petcare.sessionEmail", String(email));
      }
      client.setAccessToken(login.accessToken);
      sessionEpoch += 1;
      await restoreSession();
    } catch (error) {
      if (!client.hasAccessToken()) {
        showLoginError(normalizeError(error));
      } else if (validationPromise === null && status !== "SESSION_EXPIRED") {
        showValidationFailure(normalizeError(error));
      }
    } finally {
      resetPasswordInput();
      submitting = false;
      setLoginLoading(false);
    }
  }

  function restoreSession() {
    if (!client.hasAccessToken()) {
      showLogin();
      return Promise.resolve();
    }
    if (status === "AUTHENTICATED" && authenticatedIdentity !== null) {
      return Promise.resolve();
    }
    if (validationPromise !== null) {
      return validationPromise;
    }

    const validationEpoch = sessionEpoch;
    showSessionValidation();
    const pending = validateSession(validationEpoch);
    validationPromise = pending;
    return pending.finally(() => {
      if (validationPromise === pending) {
        validationPromise = null;
      }
    });
  }

  async function validateSession(validationEpoch) {
    try {
      const session = validSessionResponse(await client.requestJson("/api/v1/auth/session"));
      if (validationEpoch !== sessionEpoch || !client.hasAccessToken()) {
        return;
      }
      authenticatedIdentity = session;
      showDashboard();
    } catch (error) {
      if (validationEpoch !== sessionEpoch) {
        return;
      }
      const err = normalizeError(error);
      if (isUnauthorizedSession(err)) {
        handleSessionRejected(err);
        return;
      }
      if (client.hasAccessToken()) {
        showValidationFailure(err);
      }
    }
  }

  function clearLocalSession() {
    client.clearAccessToken();
    window.sessionStorage?.removeItem("petcare.accessToken");
    window.sessionStorage?.removeItem("petcare_access_token");
    window.sessionStorage?.removeItem("petcare.sessionClinic");
    window.sessionStorage?.removeItem("petcare.sessionEmail");
    if (optional.headerClinicName) optional.headerClinicName.textContent = "PetCare Enterprise";
    if (optional.headerUserIdentity) optional.headerUserIdentity.textContent = "Sesión autenticada";
    if (optional.sidebarSessionStatus) optional.sidebarSessionStatus.hidden = true;
    authenticatedIdentity = null;
  }

  function logout() {
    sessionEpoch += 1;
    validationPromise = null;
    clearLocalSession();
    resetPasswordInput();
    closeMobileNav();
    errors.clearApiErrors(elements.form, elements.loginErrors);
    elements.form.classList.remove("was-validated");
    showLogin();
    lifecycle.ended?.();
    syncRailButtons();
  }

  function handleSessionRejected(error) {
    sessionEpoch += 1;
    validationPromise = null;
    clearLocalSession();
    resetPasswordInput();
    closeMobileNav();
    showLogin(sessionExpiredError(error));
    lifecycle.ended?.();
    syncRailButtons();
  }

  function synchronizeAfterNavigation(event) {
    if (window.sessionStorage?.getItem("petcare_access_token") && !client.hasAccessToken()) {
      client.setAccessToken(window.sessionStorage.getItem("petcare_access_token"));
    }
    if (!client.hasAccessToken()) {
      if (authenticatedIdentity === null && (status === "ANONYMOUS" || status === "SESSION_EXPIRED") && !elements.loginView.hidden) {
        return;
      }
      clearLocalSession();
      resetPasswordInput();
      closeMobileNav();
      showLogin();
      lifecycle.ended?.();
      return;
    }
    if (event.type === "pageshow" && event.persisted) {
      restoreSession();
    }
  }

  function showLogin(error = null) {
    status = error === null ? "ANONYMOUS" : "SESSION_EXPIRED";
    showOnly(elements.loginView);
    errors.clearApiErrors(elements.form, elements.loginErrors);
    if (error !== null) {
      showLoginError(error);
    }
    focusLoginField();
  }

  function focusLoginField() {
    if (elements.clinicSlug.value && !elements.clinicSlug.disabled) {
      (optional.email || elements.form.querySelector("#email") || elements.clinicSlug).focus();
    } else {
      elements.clinicSlug.focus();
    }
  }

  function showLoginError(error) {
    const summary = errors.applyApiError(elements.form, error, elements.loginErrors);
    const isSessionExpired = error?.kind === "SESSION_EXPIRED" || error?.code === "SESSION_EXPIRED";
    const variant = isSessionExpired ? "warning" : "error";
    summary.className = `pc-login-alert pc-login-alert--${variant}`;
    summary.setAttribute("role", isSessionExpired ? "status" : "alert");

    const iconWrap = document.createElement("span");
    iconWrap.className = "pc-login-alert-icon";
    iconWrap.setAttribute("aria-hidden", "true");
    iconWrap.innerHTML = isSessionExpired
      ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
      : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';

    const body = document.createElement("div");
    body.className = "pc-login-alert-body";

    const heading = document.createElement("p");
    heading.className = "pc-login-alert-title";
    heading.textContent = isSessionExpired ? "Sesión expirada" : "No se pudo iniciar sesión";

    const desc = document.createElement("p");
    desc.className = "pc-login-alert-desc";
    desc.textContent = isSessionExpired
      ? "Tu sesión expiró. Inicia sesión nuevamente para continuar."
      : (error?.message || "No fue posible iniciar sesión.");

    body.append(heading, desc);

    if (error?.correlationId) {
      const details = document.createElement("details");
      details.className = "pc-login-alert-details";
      const detailsSummary = document.createElement("summary");
      detailsSummary.textContent = "Detalles técnicos";
      const corrCode = document.createElement("code");
      corrCode.className = "pc-login-alert-correlation";
      corrCode.textContent = `Código de seguimiento: ${error.correlationId}`;
      details.append(detailsSummary, corrCode);
      body.append(details);
    }

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "pc-login-alert-close";
    closeBtn.setAttribute("aria-label", "Cerrar notificación");
    closeBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
    closeBtn.addEventListener("click", () => {
      summary.remove();
    });

    summary.replaceChildren(iconWrap, body, closeBtn);
    summary.tabIndex = -1;
    summary.focus({ preventScroll: true });
  }

  function showSessionValidation() {
    status = "VALIDATING";
    showOnly(elements.validationView);
    elements.validationTitle.focus({ preventScroll: true });
  }

  function showValidationFailure(error) {
    status = error.status === 403 ? "ACCESS_DENIED" : "VALIDATION_FAILED";
    showOnly(elements.validationErrorView);
    elements.validationErrorMessage.textContent = validationFailureMessage(error);
    elements.validationCorrelation.textContent = error.correlationId === null
      ? ""
      : `Código de seguimiento: ${error.correlationId}`;
    elements.validationCorrelation.hidden = error.correlationId === null;
    if (elements.retryButton) {
      elements.retryButton.disabled = false;
      elements.retryButton.textContent = "Reintentar validación";
      elements.retryButton.focus({ preventScroll: true });
    }
  }

  function showDashboard() {
    status = "AUTHENTICATED";
    showOnly(elements.dashboardView);
    closeMobileNav();
    markActiveNav(optional.dashboardNavButton);
    const clinicName = window.sessionStorage?.getItem("petcare.sessionClinic");
    const userEmail = window.sessionStorage?.getItem("petcare.sessionEmail");
    if (optional.headerClinicName) {
      optional.headerClinicName.textContent = clinicName ? clinicName : "PetCare Enterprise";
    }
    if (optional.headerUserIdentity) {
      optional.headerUserIdentity.textContent = userEmail ? userEmail : "Sesión autenticada";
    }
    if (optional.sidebarSessionStatus) {
      optional.sidebarSessionStatus.hidden = authenticatedIdentity === null;
    }
    elements.authorityList.replaceChildren();
    const authorities = authenticatedIdentity?.authorities ?? [];
    if (authorities.length === 0) {
      const message = document.createElement("span");
      message.className = "text-secondary";
      message.textContent = "Sesión verificada.";
      elements.authorityList.append(message);
    } else {
      for (const authority of authorities) {
        const badge = document.createElement("span");
        badge.className = "badge text-bg-light border";
        badge.textContent = authority;
        elements.authorityList.append(badge);
      }
    }
    try {
      lifecycle.authenticated?.(authenticatedIdentity);
    } catch (error) {
      console.error("No se pudo inicializar un módulo después de validar la sesión.", error);
    }
    syncHomeCards();
    const restored = lifecycle.restoreRoute?.();
    if (!restored?.restored || restored?.route?.module === "home") {
      elements.dashboardTitle.focus({ preventScroll: true });
    }
  }

  function syncHomeCards() {
    if (optional.homeCardAppointments) {
      optional.homeCardAppointments.hidden = !optional.appointmentsNavButton || optional.appointmentsNavButton.hidden;
    }
    if (optional.homeCardPatients) {
      optional.homeCardPatients.hidden = !optional.patientsNavButton || optional.patientsNavButton.hidden;
    }
    if (optional.homeCardOwners) {
      optional.homeCardOwners.hidden = !optional.ownersNavButton || optional.ownersNavButton.hidden;
    }
    if (optional.homeCardUsers) {
      const hasUserOrRole = Boolean(
        (optional.usersNavButton && !optional.usersNavButton.hidden) ||
        (optional.rolesNavButton && !optional.rolesNavButton.hidden)
      );
      optional.homeCardUsers.hidden = !hasUserOrRole;
    }
    const authorities = new Set(authenticatedIdentity?.authorities ?? []);
    if (optional.homeNewAppointmentButton) {
      optional.homeNewAppointmentButton.hidden = !authorities.has("APPOINTMENT_CREATE") || !optional.appointmentsNavButton || optional.appointmentsNavButton.hidden;
    }
    if (optional.homeNewOwnerButton) {
      optional.homeNewOwnerButton.hidden = !authorities.has("OWNER_CREATE");
    }
    if (optional.homeNewPatientButton) {
      optional.homeNewPatientButton.hidden = !authorities.has("PATIENT_CREATE");
    }
    syncRailButtons();
  }

  function resolveRailTarget(button) {
    if (!authenticatedIdentity) return null;
    for (const selector of [button.dataset.railTarget, button.dataset.railFallback]) {
      const target = selector ? document.querySelector(selector) : null;
      if (target && !target.hidden) return target;
    }
    return null;
  }

  function isSidebarActionAllowed(action) {
    if (!action || !authenticatedIdentity?.authorities.includes(action.permission)) return false;
    if (action === sidebarActions.catalog) return true;
    return Boolean(optional[action.nav] && !optional[action.nav].hidden);
  }

  function syncRailButtons() {
    syncPermissions();
    syncSidebarActions();
    for (const group of document.querySelectorAll("[data-nav-group]")) {
      group.hidden = !authenticatedIdentity || ![...group.querySelectorAll(".pc-nav-btn")].some((button) => !button.hidden);
    }
    syncInventoryOptions();
  }

  function syncPermissions() {
    const authorities = new Set(authenticatedIdentity?.authorities || []);
    // Agenda
    const canAppointmentRead = authorities.has("APPOINTMENT_READ");
    if (optional.appointmentsNavButton) optional.appointmentsNavButton.hidden = !canAppointmentRead;

    // Pacientes
    const canPatientRead = authorities.has("PATIENT_READ");
    if (optional.patientsNavButton) optional.patientsNavButton.hidden = !canPatientRead;

    // Propietarios
    const canOwnerRead = authorities.has("OWNER_READ");
    if (optional.ownersNavButton) optional.ownersNavButton.hidden = !canOwnerRead;

    // Administración
    const canUserRead = authorities.has("USER_READ");
    const canRoleRead = authorities.has("ROLE_READ");
    if (optional.adminNavButton) optional.adminNavButton.hidden = !canUserRead && !canRoleRead;
    if (optional.usersNavButton) optional.usersNavButton.hidden = !canUserRead;
    if (optional.rolesNavButton) optional.rolesNavButton.hidden = !canRoleRead;
    const tabAdminUsers = document.querySelector("#tab-admin-users");
    const tabAdminRoles = document.querySelector("#tab-admin-roles");
    if (tabAdminUsers) tabAdminUsers.hidden = !canUserRead;
    if (tabAdminRoles) tabAdminRoles.hidden = !canRoleRead;

    // Inventario
    const canInventoryRead = authorities.has("INVENTORY_READ");
    const canProductRead = authorities.has("PRODUCT_READ");
    if (optional.productsNavButton) optional.productsNavButton.hidden = !canInventoryRead && !canProductRead;
  }

  function markActiveSubNav(subnavButton) {
    if (!subnavButton) return;
    const group = subnavButton.closest("[data-nav-group]");
    if (!group) return;
    for (const btn of group.querySelectorAll(".pc-subnav-btn, .pc-nav-btn")) {
      if (btn === subnavButton) {
        btn.setAttribute("aria-current", "page");
      } else {
        btn.removeAttribute("aria-current");
      }
    }
  }

  function syncSidebarActions() {
    for (const button of document.querySelectorAll("[data-nav-action]")) {
      const action = sidebarActions[button.dataset.navAction];
      button.hidden = !isSidebarActionAllowed(action);
      const target = action ? document.querySelector(action.target) : null;
      button.disabled = !target || target.disabled;
    }
  }

  function syncInventoryOptions() {
    const isCatalog = document.querySelector("#tab-products-catalog")?.getAttribute("aria-selected") === "true";
    const isMovements = document.querySelector("#tab-inventory-movements")?.getAttribute("aria-selected") === "true";
    const isAlerts = document.querySelector("#tab-inventory-alerts")?.getAttribute("aria-selected") === "true";
    const stocksBtn = optional.productsNavButton;
    const catalogBtn = document.querySelector("#subnav-inventory-catalog") || document.querySelector('[data-nav-action="catalog"]');
    const movementsBtn = document.querySelector("#subnav-inventory-movements");
    const alertsBtn = document.querySelector("#subnav-inventory-alerts");
    const expirationsBtn = document.querySelector("#subnav-inventory-expirations");

    let activeInventoryBtn = stocksBtn;
    if (isCatalog) {
      activeInventoryBtn = catalogBtn;
    } else if (isMovements) {
      activeInventoryBtn = movementsBtn;
    } else if (isAlerts) {
      activeInventoryBtn = alertsBtn;
    }

    if (activeNavModule === "inventory" && activeInventoryBtn) {
      markActiveSubNav(activeInventoryBtn);
    }
  }

  function showOnly(view) {
    for (const candidate of [
      elements.loginView,
      elements.validationView,
      elements.validationErrorView,
      elements.dashboardView
    ]) {
      candidate.hidden = candidate !== view;
    }
  }

  function setLoginLoading(loading) {
    elements.submitButton.disabled = loading;
    elements.submitButton.setAttribute("aria-busy", String(loading));
    elements.submitLabel.textContent = loading ? "Verificando…" : "Iniciar sesión";
    elements.spinner.hidden = !loading;
  }

  function togglePasswordVisibility() {
    const visible = elements.password.type === "password";
    elements.password.type = visible ? "text" : "password";
    if (optional.togglePasswordButton) {
      optional.togglePasswordButton.setAttribute("aria-pressed", String(visible));
      optional.togglePasswordButton.setAttribute("aria-label", visible ? "Ocultar contraseña" : "Mostrar contraseña");
      optional.togglePasswordButton.textContent = visible ? "Ocultar" : "Mostrar";
    }
  }

  function resetPasswordInput() {
    elements.form.classList.remove("was-validated");
    elements.password.value = "";
    elements.password.type = "password";
    if (optional.togglePasswordButton) {
      optional.togglePasswordButton.setAttribute("aria-pressed", "false");
      optional.togglePasswordButton.setAttribute("aria-label", "Mostrar contraseña");
      optional.togglePasswordButton.textContent = "Mostrar";
    }
  }

  function toggleMobileNav() {
    if (!optional.mobileNav) return;
    const opening = !optional.mobileNav.classList.contains("is-open");
    optional.mobileNav.classList.toggle("is-open", opening);
    optional.mobileNavToggle?.setAttribute("aria-expanded", String(opening));
    if (optional.mobileNavBackdrop) {
      optional.mobileNavBackdrop.hidden = !opening;
    }
    if (opening) {
      (optional.mobileNavClose ?? optional.dashboardNavButton)?.focus({ preventScroll: true });
    } else {
      optional.mobileNavToggle?.focus({ preventScroll: true });
    }
  }

  function closeMobileNav(restoreToggleFocus = false) {
    const wasOpen = Boolean(optional.mobileNav?.classList.contains("is-open"));
    optional.mobileNav?.classList.remove("is-open");
    optional.mobileNavToggle?.setAttribute("aria-expanded", "false");
    if (optional.mobileNavBackdrop) {
      optional.mobileNavBackdrop.hidden = true;
    }
    if (wasOpen && restoreToggleFocus) {
      optional.mobileNavToggle?.focus({ preventScroll: true });
    }
  }

  function switchAdminTab(target) {
    const tabUsers = document.querySelector("#tab-admin-users");
    const tabRoles = document.querySelector("#tab-admin-roles");
    const viewUsers = document.querySelector("#users-view");
    const viewRoles = document.querySelector("#roles-view");
    const breadcrumb = document.querySelector("#admin-breadcrumb-current");
    const subtitle = document.querySelector("#admin-subtitle");

    if (target === "roles") {
      if (viewUsers) viewUsers.hidden = true;
      if (viewRoles) viewRoles.hidden = false;
      if (tabUsers) {
        tabUsers.classList.remove("active");
        tabUsers.setAttribute("aria-selected", "false");
        tabUsers.tabIndex = -1;
      }
      if (tabRoles) {
        tabRoles.classList.add("active");
        tabRoles.setAttribute("aria-selected", "true");
        tabRoles.tabIndex = 0;
      }
      if (breadcrumb) breadcrumb.textContent = "Roles y permisos";
      if (subtitle) subtitle.textContent = "Consulta y administra los permisos asignados a cada rol de la clínica.";
      lifecycle.adminTabChanged?.("roles");
    } else {
      if (viewRoles) viewRoles.hidden = true;
      if (viewUsers) viewUsers.hidden = false;
      if (tabRoles) {
        tabRoles.classList.remove("active");
        tabRoles.setAttribute("aria-selected", "false");
        tabRoles.tabIndex = -1;
      }
      if (tabUsers) {
        tabUsers.classList.add("active");
        tabUsers.setAttribute("aria-selected", "true");
        tabUsers.tabIndex = 0;
      }
      if (breadcrumb) breadcrumb.textContent = "Usuarios";
      if (subtitle) subtitle.textContent = "Gestiona las cuentas y accesos del personal de la clínica.";
      lifecycle.adminTabChanged?.("users");
    }
  }

  function openDashboardHome() {
    if (optional.adminView) optional.adminView.hidden = true;
    if (optional.usersView) optional.usersView.hidden = true;
    if (optional.rolesView) optional.rolesView.hidden = true;
    if (optional.ownersView) optional.ownersView.hidden = true;
    if (optional.accountView) optional.accountView.hidden = true;
    if (optional.patientsView) optional.patientsView.hidden = true;
    if (optional.patientProfileView) optional.patientProfileView.hidden = true;
    if (optional.appointmentsView) optional.appointmentsView.hidden = true;
    if (optional.consultationEvaluationView) optional.consultationEvaluationView.hidden = true;
    if (optional.productsView) optional.productsView.hidden = true;
    if (optional.dashboardHome) {
      optional.dashboardHome.hidden = false;
    }
    markActiveNav(optional.dashboardNavButton);
    markActiveSubNav(optional.dashboardNavButton);
    closeMobileNav();
  }

  function activateModuleNav(button, targetView) {
    if (optional.dashboardHome) optional.dashboardHome.hidden = true;
    for (const view of [
      optional.adminView,
      optional.usersView,
      optional.rolesView,
      optional.ownersView,
      optional.accountView,
      optional.patientsView,
      optional.patientProfileView,
      optional.appointmentsView,
      optional.consultationEvaluationView,
      optional.productsView
    ]) {
      if (view && view !== targetView) {
        view.hidden = true;
      }
    }
    if (targetView) targetView.hidden = false;
    if (button) {
      markActiveNav(button);
      markActiveSubNav(button);
      if (button === optional.productsNavButton && authenticatedIdentity?.authorities.includes("INVENTORY_READ")) {
        document.querySelector("#tab-branch-stocks")?.click();
      }
      if (button === optional.adminNavButton) {
        const canUser = authenticatedIdentity?.authorities.includes("USER_READ");
        const canRole = authenticatedIdentity?.authorities.includes("ROLE_READ");
        if (canUser) {
          switchAdminTab("users");
        } else if (canRole) {
          switchAdminTab("roles");
        }
      }
    } else {
      activeNavModule = targetView === optional.accountView ? "account" : "inventory";
      syncRailButtons();
    }
    closeMobileNav();
  }

  function markActiveNav(activeButton) {
    activeNavModule = navModules[activeButton?.id] || "home";
    for (const button of [
      optional.dashboardNavButton,
      optional.adminNavButton,
      optional.usersNavButton,
      optional.rolesNavButton,
      optional.ownersNavButton,
      optional.patientsNavButton,
      optional.appointmentsNavButton,
      optional.productsNavButton
    ]) {
      if (!button) continue;
      if (button === activeButton) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    }
    syncRailButtons();
  }

  function handleKeydown(event) {
    if (event.key === "Escape" && optional.mobileNav?.classList.contains("is-open")) {
      closeMobileNav();
      optional.mobileNavToggle?.focus();
    }
  }

  function destroy() {
    removeSessionRejectedHandler();
    elements.form.removeEventListener("submit", handleLoginSubmit);
    elements.logoutButton.removeEventListener("click", logout);
    elements.retryButton.removeEventListener("click", handleRetry);
    optional.togglePasswordButton?.removeEventListener("click", togglePasswordVisibility);
    optional.mobileNavToggle?.removeEventListener("click", toggleMobileNav);
    optional.mobileNavClose?.removeEventListener("click", handleMobileNavDismiss);
    optional.mobileNavBackdrop?.removeEventListener("click", handleMobileNavDismiss);
    optional.dashboardNavButton?.removeEventListener("click", openDashboardHome);
    optional.mobileNav?.removeEventListener("click", handleRailClick);
    for (const [el, h] of moduleNavListeners) el.removeEventListener("click", h);
    for (const [el, h] of backListeners) el.removeEventListener("click", h);
    for (const tab of inventoryTabs) {
      tab.removeEventListener("click", syncInventoryOptions);
      tab.removeEventListener("keydown", syncInventoryOptions);
    }
    actionStateObserver?.disconnect();
    document.removeEventListener("keydown", handleKeydown);
    window.removeEventListener("pageshow", synchronizeAfterNavigation);
    window.removeEventListener("popstate", synchronizeAfterNavigation);
  }

  async function handleRetry() {
    if (!elements.retryButton || elements.retryButton.disabled) return;
    elements.retryButton.disabled = true;
    elements.retryButton.textContent = "Verificando…";
    try {
      await restoreSession();
    } finally {
      if (elements.retryButton) {
        elements.retryButton.disabled = false;
        elements.retryButton.textContent = "Reintentar validación";
      }
    }
  }
}

function findElements(document) {
  const elements = {
    form: document.querySelector("#login-form"),
    loginErrors: document.querySelector("#login-errors"),
    loginView: document.querySelector("#login-view"),
    validationView: document.querySelector("#session-validation-view"),
    validationErrorView: document.querySelector("#session-validation-error-view"),
    dashboardView: document.querySelector("#dashboard-view"),
    submitButton: document.querySelector("#login-button"),
    submitLabel: document.querySelector("#login-button-label"),
    spinner: document.querySelector("#login-spinner"),
    clinicSlug: document.querySelector("#clinicSlug"),
    password: document.querySelector("#password"),
    authorityList: document.querySelector("#authority-list"),
    logoutButton: document.querySelector("#logout-button"),
    retryButton: document.querySelector("#retry-session-button"),
    validationTitle: document.querySelector("#session-validation-title"),
    validationErrorMessage: document.querySelector("#session-validation-error-message"),
    validationCorrelation: document.querySelector("#session-validation-correlation"),
    dashboardTitle: document.querySelector("#dashboard-title")
  };
  for (const [name, element] of Object.entries(elements)) {
    if (element === null) {
      throw new Error(`No se encontró el elemento requerido: ${name}`);
    }
  }
  return elements;
}

function findOptionalElements(document) {
  return {
    email: document.querySelector("#email"),
    togglePasswordButton: document.querySelector("#toggle-password-button"),
    mobileNavToggle: document.querySelector("#mobile-nav-toggle"),
    mobileNavClose: document.querySelector("#mobile-nav-close"),
    mobileNav: document.querySelector("#editorial-offcanvas-nav"),
    mobileNavBackdrop: document.querySelector("#mobile-nav-backdrop"),
    dashboardNavButton: document.querySelector("#dashboard-nav-button"),
    adminNavButton: document.querySelector("#admin-nav-button"),
    usersNavButton: document.querySelector("#users-nav-button"),
    rolesNavButton: document.querySelector("#roles-nav-button"),
    ownersNavButton: document.querySelector("#owners-nav-button"),
    patientsNavButton: document.querySelector("#patients-nav-button"),
    appointmentsNavButton: document.querySelector("#appointments-nav-button"),
    productsNavButton: document.querySelector("#products-nav-button"),
    adminBackButton: document.querySelector("#admin-back-button"),
    usersBackButton: document.querySelector("#users-back-button"),
    rolesBackButton: document.querySelector("#roles-back-button"),
    ownersBackButton: document.querySelector("#owners-back-button"),
    patientsBackButton: document.querySelector("#patients-back-button"),
    appointmentsBackButton: document.querySelector("#appointments-back-button"),
    productsBackButton: document.querySelector("#products-back-button"),
    tabAdminUsers: document.querySelector("#tab-admin-users"),
    tabAdminRoles: document.querySelector("#tab-admin-roles"),
    dashboardHome: document.querySelector("#dashboard-home"),
    adminView: document.querySelector("#admin-view"),
    usersView: document.querySelector("#users-view"),
    rolesView: document.querySelector("#roles-view"),
    ownersView: document.querySelector("#owners-view"),
    accountView: document.querySelector("#account-view"),
    patientsView: document.querySelector("#patients-view"),
    patientProfileView: document.querySelector("#patient-profile-view"),
    appointmentsView: document.querySelector("#appointments-view"),
    consultationEvaluationView: document.querySelector("#consultation-evaluation-view"),
    productsView: document.querySelector("#products-view"),
    homeActionAppointments: document.querySelector("#home-action-appointments"),
    homeActionPatients: document.querySelector("#home-action-patients"),
    homeActionOwners: document.querySelector("#home-action-owners"),
    homeActionUsers: document.querySelector("#home-action-users"),
    homeCardAppointments: document.querySelector("#home-card-appointments"),
    homeCardPatients: document.querySelector("#home-card-patients"),
    homeCardOwners: document.querySelector("#home-card-owners"),
    homeCardUsers: document.querySelector("#home-card-users"),
    headerClinicName: document.querySelector("#header-clinic-name"),
    headerUserIdentity: document.querySelector("#header-user-identity"),
    sidebarSessionStatus: document.querySelector("#sidebar-session-status"),
    homeNewOwnerButton: document.querySelector("#home-new-owner-button"),
    homeNewPatientButton: document.querySelector("#home-new-patient-button"),
    homeNewAppointmentButton: document.querySelector("#home-new-appointment-button")
  };
}

function validLoginResponse(value) {
  const identity = value?.identity;
  if (
    !value
    || typeof value.accessToken !== "string"
    || value.accessToken.length === 0
    || value.tokenType !== "Bearer"
    || typeof value.expiresAt !== "string"
    || !identity
    || !Array.isArray(identity.authorities)
    || !identity.authorities.every((authority) => typeof authority === "string")
  ) {
    throw invalidResponse();
  }
  return value;
}

function validSessionResponse(value) {
  if (
    !value
    || !UUID_PATTERN.test(value.userId)
    || !UUID_PATTERN.test(value.tenantId)
    || (value.branchId !== null && !UUID_PATTERN.test(value.branchId))
    || !Array.isArray(value.authorities)
    || !value.authorities.every((authority) => typeof authority === "string")
  ) {
    throw invalidResponse();
  }
  return Object.freeze({
    userId: value.userId,
    tenantId: value.tenantId,
    branchId: value.branchId,
    authorities: Object.freeze([...value.authorities]),
    profile: validProfile(value.profile)
  });
}

function validProfile(profile) {
  if (!profile || typeof profile !== "object") {
    return null;
  }
  const displayName = typeof profile.displayName === "string" ? profile.displayName : "";
  let firstName = typeof profile.firstName === "string" ? profile.firstName.trim() : "";
  let lastName = typeof profile.lastName === "string" ? profile.lastName.trim() : "";
  if ((!firstName || !lastName) && displayName.trim()) {
    const parts = displayName.trim().split(/\s+/);
    if (!firstName) firstName = parts[0] || "";
    if (!lastName) lastName = parts.slice(1).join(" ") || "";
  }
  const email = typeof profile.email === "string" ? profile.email : "";
  const roles = Array.isArray(profile.roles) && profile.roles.every((role) => typeof role === "string")
    ? Object.freeze([...profile.roles])
    : Object.freeze([]);
  const clinicName = typeof profile.clinicName === "string" ? profile.clinicName : "";
  const branchName = typeof profile.branchName === "string" ? profile.branchName : null;
  const coverPreset = typeof profile.coverPreset === "string" && profile.coverPreset.trim()
    ? profile.coverPreset.trim()
    : "azul-petcare";

  return Object.freeze({
    firstName,
    lastName,
    displayName,
    email,
    roles,
    clinicName,
    branchName,
    coverPreset,
    hasAvatar: profile.hasAvatar === true,
    hasCustomCover: profile.hasCustomCover === true
  });
}

function invalidResponse() {
  return new ApiRequestError({
    kind: "INVALID_RESPONSE",
    code: "INVALID_RESPONSE",
    message: "El servidor devolvió una respuesta no válida."
  });
}

function normalizeError(error) {
  if (error instanceof ApiRequestError) {
    return error;
  }
  return new ApiRequestError({
    kind: "INVALID_RESPONSE",
    code: "INVALID_RESPONSE",
    message: "No fue posible completar la operación."
  });
}

function isUnauthorizedSession(err) {
  return Boolean(
    err
    && (
      err.status === 401
      || err.code === "SESSION_EXPIRED"
      || err.code === "UNAUTHORIZED"
    )
  );
}

function sessionExpiredError(error) {
  return new ApiRequestError({
    kind: "SESSION_EXPIRED",
    status: 401,
    code: "SESSION_EXPIRED",
    message: "Tu sesión expiró o dejó de ser válida. Inicia sesión nuevamente.",
    correlationId: error?.correlationId || null
  });
}

function validationFailureMessage(error) {
  if (error.kind === "NETWORK") {
    return "No fue posible conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.";
  }
  if (error.status === 403) {
    return "El servidor denegó la validación. Tu sesión local se conserva para volver a intentarlo.";
  }
  return "No pudimos confirmar tu sesión. Inténtalo de nuevo.";
}
