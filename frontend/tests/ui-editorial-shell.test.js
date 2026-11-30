import { ApiRequestError } from "../assets/js/api-client.js";
import { createAuthController } from "../assets/js/auth-controller.js";
import { applyApiError, clearApiErrors } from "../assets/js/form-errors.js";
import { createUsersController } from "../assets/js/users-controller.js";
import { createRolesController } from "../assets/js/roles-controller.js";
import { createOwnersController } from "../assets/js/owners-controller.js";
import { createPatientsController } from "../assets/js/patients-controller.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const TENANT_ID = "22222222-2222-4222-8222-222222222222";
const BRANCH_ID = "33333333-3333-4333-8333-333333333333";
const CORRELATION_ID = "55555555-5555-4555-8555-555555555555";
const tests = [];

test("tarjeta de acompañamiento del dashboard contiene su imagen dentro de la superficie", async () => {
  const [shellResponse, stylesResponse] = await Promise.all([
    fetch("../index.html"),
    fetch("../assets/css/home-workspace.css")
  ]);
  assert(shellResponse.ok, "No se pudo leer el dashboard real");
  assert(stylesResponse.ok, "No se pudo leer el estilo del dashboard");

  const shell = new DOMParser().parseFromString(await shellResponse.text(), "text/html");
  const card = shell.querySelector(".pc-home-care-card");
  assert(card?.querySelector("img[src*='petcare-companions']"), "La tarjeta debe contener su ilustración de acompañamiento");

  const styles = await stylesResponse.text();
  assert(/\.pc-home-care-card\s*\{[^}]*overflow\s*:\s*hidden/i.test(styles), "La tarjeta debe recortar su ilustración");
  assert(/\.pc-home-care-card\s*(?:>\s*)?img\s*\{[^}]*max-width\s*:\s*100%/i.test(styles), "La ilustración no debe exceder el ancho de la tarjeta");
});

test("shell real sin cabecera superior: logout único en sidebar y menú móvil disponible", async () => {
  const response = await fetch("../index.html");
  assert(response.ok, "No se pudo leer el shell real");
  const shell = new DOMParser().parseFromString(await response.text(), "text/html");
  assert(shell.querySelectorAll("#logout-button").length === 1, "Logout debe ser único");
  assert(Boolean(shell.querySelector("#editorial-offcanvas-nav #logout-button")), "Logout debe estar en la barra lateral");
  assert(Boolean(shell.querySelector(".pc-sidebar-footer .pc-sidebar-bottom-nav #logout-button")), "Logout debe ocupar la fila inferior del menú");
  assert(!shell.querySelector(".pc-sidebar-footer").textContent.includes("Sesión autenticada"), "Logout sustituye el estado redundante del pie");
  assert(!shell.querySelector(".pc-sidebar-footer .pc-data-mono"), "La versión no debe ocupar la fila de logout");
  assert(!shell.querySelector(".pc-shell-header"), "No debe quedar la cabecera superior compartida");
  assert(!shell.querySelector(".pc-nav-rail"), "La navegación no debe conservar un riel de iconos duplicado");
  assert(Boolean(shell.querySelector("#mobile-nav-toggle[aria-controls='editorial-offcanvas-nav']")), "Debe conservarse la apertura del menú móvil");
  const notifications = shell.querySelector("#app-topbar #sidebar-notifications-button");
  assert(notifications?.disabled, "Notificaciones pendientes no deben simular un centro activo");
  assert(notifications.getAttribute("aria-label").includes("próximamente"), "Debe explicarse la disponibilidad de notificaciones");
});

test("asociación accesible de campos y control de contraseña en login y formularios", async () => {
  const requiredAssociations = [
    ["clinicSlug", "clinicSlugFeedback"],
    ["email", "emailFeedback"],
    ["password", "passwordFeedback"],
    ["owner-search", "owner-search-feedback"],
    ["user-first-name", "user-first-name-feedback"],
    ["user-last-name", "user-last-name-feedback"],
    ["user-email", "user-email-feedback"]
  ];
  for (const [fieldId, feedbackId] of requiredAssociations) {
    const control = document.querySelector(`#${fieldId}`);
    const label = document.querySelector(`label[for="${fieldId}"]`);
    const describedBy = control?.getAttribute("aria-describedby") ?? "";
    assert(Boolean(label), `Falta label para #${fieldId}`);
    assert(describedBy.split(/\s+/).includes(feedbackId), `#${fieldId} no referencia #${feedbackId}`);
    assert(Boolean(document.querySelector(`#${feedbackId}`)), `No existe #${feedbackId}`);
  }

  const { auth } = setupSuite();
  await auth.start();
  const password = document.querySelector("#password");
  const toggle = document.querySelector("#toggle-password-button");
  equal(password.type, "password");
  equal(toggle.getAttribute("aria-pressed"), "false");
  toggle.click();
  equal(password.type, "text");
  equal(toggle.getAttribute("aria-pressed"), "true");
  auth.logout();
  equal(password.type, "password");
  equal(toggle.getAttribute("aria-pressed"), "false");
  auth.destroy();
});

test("navegación responsive abre/cierra menú móvil y conmuta vistas sin solapamiento", async () => {
  const { auth } = setupSuite({
    token: "valid-token",
    authorities: ["DASHBOARD_VIEW", "USER_READ", "ROLE_READ", "OWNER_READ"]
  });
  await auth.start();

  const toggle = document.querySelector("#mobile-nav-toggle");
  const nav = document.querySelector("#editorial-offcanvas-nav");
  const backdrop = document.querySelector("#mobile-nav-backdrop");

  equal(toggle.getAttribute("aria-expanded"), "false");
  assert(!nav.classList.contains("is-open"));
  toggle.click();
  equal(toggle.getAttribute("aria-expanded"), "true");
  assert(nav.classList.contains("is-open"));
  assert(!backdrop.hidden);

  document.querySelector("#users-nav-button").click();
  assert(!nav.classList.contains("is-open"));
  equal(toggle.getAttribute("aria-expanded"), "false");
  assert(!document.querySelector("#users-view").hidden);
  assert(document.querySelector("#roles-view").hidden);
  assert(document.querySelector("#owners-view").hidden);
  equal(document.querySelector("#users-nav-button").getAttribute("aria-current"), "page");

  document.querySelector("#roles-nav-button").click();
  assert(document.querySelector("#users-view").hidden);
  assert(!document.querySelector("#roles-view").hidden);
  assert(document.querySelector("#owners-view").hidden);
  equal(document.querySelector("#roles-nav-button").getAttribute("aria-current"), "page");

  document.querySelector("#dashboard-nav-button").click();
  assert(!document.querySelector("#dashboard-home").hidden);
  assert(document.querySelector("#users-view").hidden);
  assert(document.querySelector("#roles-view").hidden);
  assert(document.querySelector("#owners-view").hidden);
  equal(document.querySelector("#dashboard-nav-button").getAttribute("aria-current"), "page");

  auth.destroy();
});

test("visibilidad basada en permisos oculta módulos no autorizados", async () => {
  const restricted = setupSuite({
    token: "restricted-token",
    authorities: ["DASHBOARD_VIEW", "OWNER_READ"]
  });
  await restricted.auth.start();
  assert(document.querySelector("#users-nav-button").hidden);
  assert(document.querySelector("#roles-nav-button").hidden);
  assert(!document.querySelector("#owners-nav-button").hidden);
  assert(document.querySelector("#new-owner-button").hidden);
  assert(document.querySelector("#new-patient-button").hidden);
  assert(document.querySelector("#home-new-owner-button").hidden, "Botón rápido nuevo propietario oculto sin OWNER_CREATE");
  assert(document.querySelector("#home-new-patient-button").hidden, "Botón rápido nuevo paciente oculto sin PATIENT_CREATE");
  assert(!document.querySelector("#home-card-owners").hidden, "Tarjeta de propietarios debe ser visible");
  assert(document.querySelector("#home-card-users").hidden, "Tarjeta de personal debe estar oculta");
  assert(document.querySelector("#home-card-patients").hidden, "Tarjeta de pacientes debe estar oculta");
  assert(document.querySelector("#home-card-appointments").hidden, "Tarjeta de agenda debe estar oculta");
  restricted.auth.destroy();
});

test("permisos de creación habilitan botones rápidos operativos", async () => {
  const creator = setupSuite({
    token: "creator-token",
    authorities: ["DASHBOARD_VIEW", "OWNER_READ", "OWNER_CREATE", "PATIENT_READ", "PATIENT_CREATE"]
  });
  await creator.auth.start();
  assert(!document.querySelector("#owners-nav-button").hidden, "Navegación de propietarios visible");
  assert(!document.querySelector("#home-card-owners").hidden, "Tarjeta de propietarios visible");
  assert(!document.querySelector("#home-new-owner-button").hidden, "Botón rápido nuevo propietario visible");
  assert(!document.querySelector("#home-new-patient-button").hidden, "Botón rápido nuevo paciente visible");
  assert(!document.querySelector("#new-owner-button").hidden, "Botón nuevo propietario en vista visible");
  assert(!document.querySelector("#new-patient-button").hidden, "Botón nuevo paciente en vista visible");
  creator.auth.destroy();
});

test("accesos rápidos de inicio navegan a sus respectivas secciones", async () => {
  const suite = setupSuite({
    token: "all-access-token",
    authorities: ["DASHBOARD_VIEW", "USER_READ", "ROLE_READ", "OWNER_READ", "PATIENT_READ", "APPOINTMENT_READ"]
  });
  await suite.auth.start();

  document.querySelector("#home-action-users").click();
  assert(!document.querySelector("#users-view").hidden, "Debe abrir la vista de usuarios");
  assert(document.querySelector("#dashboard-home").hidden, "Dashboard home debe ocultarse");

  document.querySelector("#dashboard-nav-button").click();
  assert(!document.querySelector("#dashboard-home").hidden, "Debe volver a dashboard home");
  assert(document.querySelector("#users-view").hidden, "Vista de usuarios debe ocultarse");

  document.querySelector("#home-action-owners").click();
  assert(!document.querySelector("#owners-view").hidden, "Debe abrir la vista de propietarios");
  assert(document.querySelector("#dashboard-home").hidden, "Dashboard home debe ocultarse");

  suite.auth.destroy();
});

test("preservación de sesión, logout seguro y estados de error correlacionados", async () => {
  const { auth, client } = setupSuite({
    token: "active-token",
    authorities: ["DASHBOARD_VIEW", "USER_READ"]
  });
  await auth.start();
  equal(auth.snapshot().status, "AUTHENTICATED");
  assert(!document.querySelector("#dashboard-view").hidden);

  auth.logout();
  equal(client.token, null);
  equal(auth.snapshot().status, "ANONYMOUS");
  assert(!document.querySelector("#login-view").hidden);
  assert(document.querySelector("#users-nav-button").hidden);

  const loginForm = document.querySelector("#login-form");
  const loginErrors = document.querySelector("#login-errors");
  applyApiError(loginForm, new ApiRequestError({
    kind: "HTTP",
    status: 401,
    code: "INVALID_CREDENTIALS",
    message: "Las credenciales proporcionadas no son válidas.",
    correlationId: CORRELATION_ID,
    fieldErrors: [{ field: "email", code: "INVALID_EMAIL", message: "Formato inválido" }]
  }), loginErrors);

  assert(loginErrors.textContent.includes(CORRELATION_ID));
  assert(document.querySelector("#email").classList.contains("is-invalid"));
  equal(document.querySelector("#email").getAttribute("aria-invalid"), "true");
  clearApiErrors(loginForm, loginErrors);
  auth.destroy();
});

test("enlace de salto 'Saltar al contenido' traslada el foco al contenedor operativo", async () => {
  const { auth } = setupSuite({
    token: "valid-token",
    authorities: ["DASHBOARD_VIEW"]
  });
  await auth.start();

  const skipLink = document.querySelector("#skip-to-content");
  const target = document.querySelector("#editorial-body");

  assert(Boolean(skipLink), "Debe existir #skip-to-content");
  assert(Boolean(target), "Debe existir #editorial-body");
  assert(!document.querySelector("#dashboard-view").hidden, "Dashboard debe ser visible");

  skipLink.focus();
  assert(document.activeElement === skipLink, "El enlace de salto debe poder recibir foco");

  skipLink.click();
  console.log("activeElement after click:", document.activeElement?.id);
  assert(document.activeElement === target, `El foco debe trasladarse a #editorial-body, pero está en #${document.activeElement?.id}`);

  auth.destroy();
});

test("sidebar único sincroniza los grupos visibles con los permisos", async () => {
  const { auth } = setupSuite({
    token: "valid-token",
    authorities: ["DASHBOARD_VIEW", "OWNER_READ"]
  });
  await auth.start();

  assert(!document.querySelector('[data-nav-group="home"]').hidden, "Inicio debe ser visible");
  assert(!document.querySelector('[data-nav-group="owners"]').hidden, "Propietarios debe ser visible para OWNER_READ");
  assert(document.querySelector('[data-nav-group="administration"]').hidden, "Administración debe ocultarse sin permisos");
  assert(document.querySelector('[data-nav-group="patients"]').hidden, "Pacientes debe ocultarse sin PATIENT_READ");
  assert(document.querySelector('[data-nav-group="appointments"]').hidden, "Agenda debe ocultarse sin APPOINTMENT_READ");
  assert(document.querySelector('[data-nav-group="inventory"]').hidden, "Inventario debe ocultarse sin PRODUCT_READ");

  auth.logout();

  assert([...document.querySelectorAll("[data-nav-group]")].every((group) => group.hidden), "Los grupos deben ocultarse al cerrar sesión");

  auth.destroy();
});

test("sidebar contiene exactamente seis módulos principales sin desplegables ni acordeón", async () => {
  const { auth } = setupSuite({ token: "valid-token", authorities: ["DASHBOARD_VIEW", "OWNER_READ", "PATIENT_READ", "APPOINTMENT_READ", "USER_READ", "ROLE_READ", "INVENTORY_READ", "PRODUCT_READ"] });
  try {
    await auth.start();
    const navButtons = document.querySelectorAll(".pc-shell-nav-list .pc-nav-btn:not([hidden])");
    equal(navButtons.length, 6, "El sidebar debe contener exactamente 6 opciones principales");
    assert(!document.querySelector(".pc-nav-arrow-btn"), "No deben existir botones de flecha o toggle");
    assert(!document.querySelector(".pc-nav-sublist"), "No deben existir sublistas laterales");
  } finally { auth.destroy(); }
});

test("navegación principal conserva los grupos autorizados y cambia la vista activa", async () => {
  const { auth } = setupSuite({ token: "valid-token", authorities: ["DASHBOARD_VIEW", "OWNER_READ", "OWNER_CREATE", "PATIENT_READ", "USER_READ", "ROLE_READ"] });
  try {
    await auth.start();
    const visibleGroups = () => [...document.querySelectorAll("[data-nav-group]")].filter(el => !el.hidden).map(el => el.dataset.navGroup).join(",");
    equal(visibleGroups(), "home,patients,owners,administration");
    document.querySelector("#owners-nav-button").click();
    equal(visibleGroups(), "home,patients,owners,administration");
    assert(!document.querySelector("#owners-view").hidden);
    const adminBtn = document.querySelector("#admin-nav-button") || document.querySelector("#users-nav-button");
    adminBtn.click();
    equal(visibleGroups(), "home,patients,owners,administration");
    assert(!document.querySelector("#users-view").hidden || !document.querySelector("#admin-view")?.hidden);
    document.querySelector("#dashboard-nav-button").click();
    assert(!document.querySelector("#dashboard-home").hidden);
  } finally { auth.destroy(); }
});

test("Administración admite acceso solo a roles y bloquea acciones secundarias sin permiso", async () => {
  const { auth } = setupSuite({ token: "valid-token", authorities: ["DASHBOARD_VIEW", "ROLE_READ"] });
  try {
    await auth.start();
    const administration = document.querySelector("#admin-nav-button") || document.querySelector("#roles-nav-button");
    assert(!administration.hidden, "Administración debe mostrarse con ROLE_READ");
    administration.click();
    assert(!document.querySelector("#roles-view").hidden || !document.querySelector("#admin-view").hidden);
    assert(!document.querySelector('[data-nav-group="administration"]').hidden);
    auth.logout();
    assert([...document.querySelectorAll("[data-nav-group]")].every(el => el.hidden));
  } finally { auth.destroy(); }
});

test("opción secundaria de catálogo reutiliza inventario", async () => {
  const { auth } = setupSuite({ token: "valid-token", authorities: ["DASHBOARD_VIEW", "PRODUCT_READ"] });
  const tab = document.querySelector("#tab-products-catalog");
  let opened = 0;
  const onOpen = () => { opened += 1; };
  tab.addEventListener("click", onOpen);
  try {
    await auth.start();
    assert(!document.querySelector('[data-nav-group="inventory"]').hidden);
    const catalog = document.querySelector('[data-nav-action="catalog"]');
    if (catalog) {
      assert(!catalog.hidden);
      catalog.click();
      equal(opened, 1);
    }
    assert(!document.querySelector('[data-nav-action="stock-entry"]'), "Entrada de stock no debe estar en navbar");
  } finally { tab.removeEventListener("click", onOpen); auth.destroy(); }
});

test("acciones secundarias respetan controles deshabilitados y se habilitan al terminar la carga", async () => {
  const target = document.querySelector("#tab-products-catalog");
  target.disabled = true;
  const { auth } = setupSuite({ token: "valid-token", authorities: ["DASHBOARD_VIEW", "PRODUCT_READ"] });
  try {
    await auth.start();
    const action = document.querySelector('[data-nav-action="catalog"]');
    if (action) {
      assert(action.disabled, "No debe ofrecer una acción cuyo control está deshabilitado");
      target.disabled = false;
      await new Promise(resolve => setTimeout(resolve, 0));
      assert(!action.disabled, "Debe habilitarse cuando el control termine de cargar");
    }
  } finally { target.disabled = false; auth.destroy(); }
});

test("sidebar lateral omite subopciones y acciones modales según la decisión de UX", async () => {
  const full = setupSuite({
    token: "full-token",
    authorities: [
      "DASHBOARD_VIEW",
      "APPOINTMENT_READ",
      "APPOINTMENT_CREATE",
      "PATIENT_READ",
      "PATIENT_CREATE",
      "OWNER_READ",
      "OWNER_CREATE",
      "USER_READ",
      "USER_MANAGE",
      "ROLE_READ",
      "ROLE_MANAGE",
      "INVENTORY_READ",
      "PRODUCT_READ",
      "PRODUCT_CREATE",
      "INVENTORY_ENTRY"
    ]
  });
  await full.auth.start();

  // Verificar que subopciones laterales NO están en el navbar
  assert(!document.querySelector("#subnav-home-agenda"), "Agenda de hoy no debe ser subopción lateral");
  assert(!document.querySelector("#subnav-home-activity"), "Actividad clínica no debe ser subopción lateral");
  assert(!document.querySelector("#subnav-home-alerts"), "Alertas no debe ser subopción lateral");
  assert(!document.querySelector("#subnav-patients-profile"), "Perfil no debe ser subopción lateral");
  assert(!document.querySelector("#subnav-patients-history"), "Historia no debe ser subopción lateral");
  assert(!document.querySelector("#subnav-owners-contact"), "Contacto no debe ser subopción lateral");
  assert(!document.querySelector("#subnav-inventory-catalog"), "Catálogo no debe ser subopción lateral");
  assert(!document.querySelector("#subnav-inventory-movements"), "Movimientos no debe ser subopción lateral");
  assert(!document.querySelector("#subnav-inventory-alerts"), "Alertas no debe ser subopción lateral");
  assert(!document.querySelector("#subnav-inventory-expirations"), "Vencimientos no debe ser subopción lateral");

  // Verificar que acciones modales y filtros de estado NO están en el navbar
  assert(!document.querySelector("#subnav-appointments-confirmed"), "Filtros de estado no deben estar en navbar");
  assert(!document.querySelector("#subnav-appointments-waiting"), "Filtros de estado no deben estar en navbar");
  assert(!document.querySelector("#subnav-appointments-finished"), "Filtros de estado no deben estar en navbar");
  assert(!document.querySelector("#subnav-patients-new"), "Registrar paciente no debe estar en navbar");
  assert(!document.querySelector("#subnav-owners-new"), "Registrar propietario no debe estar en navbar");
  assert(!document.querySelector("#subnav-admin-new-user"), "Registrar usuario no debe estar en navbar");
  assert(!document.querySelector("#subnav-admin-assign-roles"), "Asignar roles no debe estar en navbar");
  assert(!document.querySelector("#subnav-inventory-new-product"), "Registrar producto no debe estar en navbar");
  assert(!document.querySelector("#subnav-inventory-stock-entry"), "Registrar entrada no debe estar en navbar");

  full.auth.logout();

  const readOnly = setupSuite({
    token: "readonly-token",
    authorities: [
      "DASHBOARD_VIEW",
      "APPOINTMENT_READ",
      "PATIENT_READ",
      "OWNER_READ",
      "PRODUCT_READ"
    ]
  });
  await readOnly.auth.start();

  assert(!document.querySelector("#patients-nav-button").hidden, "Pacientes visible con PATIENT_READ");
  assert(!document.querySelector("#owners-nav-button").hidden, "Propietarios visible con OWNER_READ");
  assert(document.querySelector('[data-nav-group="administration"]').hidden, "Administración oculto sin permisos");

  readOnly.auth.destroy();
});

test("navegación mantiene exclusividad de aria-current dentro del módulo activo", async () => {
  const { auth } = setupSuite({
    token: "valid-token",
    authorities: ["DASHBOARD_VIEW", "PATIENT_READ", "OWNER_READ"]
  });
  await auth.start();

  const homeBtn = document.querySelector("#dashboard-nav-button");
  const patBtn = document.querySelector("#patients-nav-button");
  const ownBtn = document.querySelector("#owners-nav-button");

  equal(homeBtn.getAttribute("aria-current"), "page");
  assert(!patBtn.hasAttribute("aria-current"));
  assert(!ownBtn.hasAttribute("aria-current"));

  patBtn.click();
  equal(patBtn.getAttribute("aria-current"), "page");
  assert(!homeBtn.hasAttribute("aria-current"), "Inicio pierde aria-current");
  assert(!ownBtn.hasAttribute("aria-current"));

  ownBtn.click();
  equal(ownBtn.getAttribute("aria-current"), "page");
  assert(!patBtn.hasAttribute("aria-current"), "Pacientes pierde aria-current");
  assert(!homeBtn.hasAttribute("aria-current"));

  auth.destroy();
});

test("banner de aviso accesible para propietarios se muestra cuando no hay selección activa", async () => {
  const suite = setupSuite({
    token: "valid-token",
    authorities: ["DASHBOARD_VIEW", "OWNER_READ"]
  });
  await suite.auth.start();

  const ownerHint = document.querySelector("#owners-selection-hint");
  assert(ownerHint.hidden, "Aviso de propietario inicia oculto");

  suite.owners.openActiveContact();
  assert(!ownerHint.hidden, "Debe mostrarse el aviso al solicitar contacto sin propietario activo");
  equal(ownerHint.getAttribute("role"), "status");

  suite.owners.openDirectory();
  assert(ownerHint.hidden, "Abrir directorio debe descartar el aviso de propietario");

  suite.auth.destroy();
});

function setupSuite({ token = null, authorities = ["DASHBOARD_VIEW"] } = {}) {
  const client = {
    token,
    calls: [],
    requestJson: async (input) => {
      client.calls.push(input);
      if (input === "/api/v1/auth/session") {
        return { userId: USER_ID, tenantId: TENANT_ID, branchId: BRANCH_ID, authorities };
      }
      if (input === "/api/v1/users/options") {
        return { roles: [], branches: [] };
      }
      if (input.startsWith("/api/v1/users")) {
        return { content: [], page: 0, size: 10, totalElements: 0, totalPages: 0 };
      }
      if (input === "/api/v1/roles") {
        return { roles: [], availablePermissions: [] };
      }
      return { content: [], page: 0, totalPages: 0, totalElements: 0 };
    },
    setAccessToken(value) { this.token = value; },
    clearAccessToken() { this.token = null; },
    hasAccessToken() { return this.token !== null; },
    setSessionRejectedHandler() { return () => {}; }
  };

  const errors = { applyApiError, clearApiErrors };
  const users = createUsersController({ document, client, errors });
  const roles = createRolesController({ document, client });
  const owners = createOwnersController({ document, client });
  const patients = createPatientsController({ document, client });
  const auth = createAuthController({
    document,
    window,
    client,
    errors,
    lifecycle: {
      authenticated: (identity) => {
        users.sessionReady(identity);
        roles.sessionReady(identity);
        owners.sessionReady(identity);
        patients.sessionReady(identity);
        const authoritiesSet = new Set(identity?.authorities ?? []);
        const apptBtn = document.querySelector("#appointments-nav-button");
        if (apptBtn) apptBtn.hidden = !authoritiesSet.has("APPOINTMENT_READ");
        const prodBtn = document.querySelector("#products-nav-button");
        if (prodBtn) prodBtn.hidden = !authoritiesSet.has("PRODUCT_READ") && !authoritiesSet.has("INVENTORY_READ");
      },
      ended: () => {
        users.sessionEnded();
        roles.sessionEnded();
        owners.sessionEnded();
        patients.sessionEnded();
        const apptBtn = document.querySelector("#appointments-nav-button");
        if (apptBtn) apptBtn.hidden = true;
        const prodBtn = document.querySelector("#products-nav-button");
        if (prodBtn) prodBtn.hidden = true;
      }
    }
  });
  return { auth, client, owners, patients, users, roles };
}

function test(name, body) {
  tests.push({ name, body });
}

function equal(actual, expected) {
  assert(actual === expected, `Esperado ${String(expected)}, recibido ${String(actual)}`);
}

function assert(condition, message = "Aserción fallida") {
  if (!condition) {
    throw new Error(message);
  }
}

async function run() {
  const results = document.querySelector("#test-results");
  let passed = 0;
  for (const entry of tests) {
    const item = document.createElement("li");
    try {
      await entry.body();
      item.className = "passed";
      item.textContent = `OK — ${entry.name}`;
      passed += 1;
    } catch (error) {
      item.className = "failed";
      item.textContent = `FALLO — ${entry.name}: ${error.message}`;
    }
    results.append(item);
  }
  const summary = document.querySelector("#test-summary");
  summary.textContent = `${passed}/${tests.length} pruebas aprobadas`;
  summary.className = passed === tests.length ? "passed" : "failed";
  document.documentElement.dataset.testStatus = passed === tests.length ? "passed" : "failed";
}

await run();
