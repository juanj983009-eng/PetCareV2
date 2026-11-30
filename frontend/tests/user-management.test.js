import { ApiRequestError } from "../assets/js/api-client.js";
import { applyApiError, clearApiErrors } from "../assets/js/form-errors.js";
import { createUsersController } from "../assets/js/users-controller.js";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ROLE_ID = "22222222-2222-4222-8222-222222222222";
const BRANCH_ID = "33333333-3333-4333-8333-333333333333";
const tests = [];

test("oculta la gestión sin permisos", async () => {
  const { controller } = setup([]);
  assert(document.querySelector("#users-nav-button").hidden);
  controller.destroy();
});

test("USER_READ lista usuarios pero no ofrece mutaciones", async () => {
  const { controller, client } = setup(["USER_READ"]);
  await openUserList();
  await waitFor(() => client.calls.length === 2);
  assert(!document.querySelector("#users-content").hidden);
  assert(document.querySelector("#new-user-button").hidden);
  assert(document.querySelector("#users-table-body").textContent.includes("Ada Lovelace"));
  document.querySelector("#users-table-body tr").click();
  equal(document.querySelector("#users-detail-edit-button").textContent.trim(), "Ver ficha completa");
  assert(document.querySelector("#users-detail-status-button").hidden);
  controller.destroy();
});

test("USER_MANAGE habilita registro y controles de estado", async () => {
  const { controller, client } = setup(["USER_READ", "USER_MANAGE"]);
  await openUserList();
  await waitFor(() => client.calls.length === 2);
  assert(!document.querySelector("#new-user-button").hidden);
  document.querySelector("#users-table-body tr").click();
  equal(document.querySelector("#users-detail-edit-button").textContent.trim(), "Editar usuario");
  equal(document.querySelector("#users-detail-status-button").textContent.trim(), "Desactivar usuario");
  controller.destroy();
});

test("envía búsqueda y filtros como parámetros permitidos", async () => {
  const { controller, client } = setup(["USER_READ"]);
  await openUserList();
  await waitFor(() => client.calls.length === 2);
  document.querySelector("#user-search").value = "ada@example.test";
  document.querySelector("#user-status-filter").value = "ACTIVO";
  submit("#user-filters");
  await waitFor(() => client.calls.filter((call) => call.input.startsWith("/api/v1/users?")).length === 2);
  const input = client.calls.at(-1).input;
  assert(input.includes("search=ada%40example.test"));
  assert(input.includes("status=ACTIVO"));
  assert(!input.includes("tenant"));
  controller.destroy();
});

test("el resumen distingue el total filtrado de los usuarios y sedes de la página", async () => {
  const { controller, client } = setup(["USER_READ"]);
  client.customPage = { content: [user(), { ...user(), id: "other", status: "BLOQUEADO", branch: null }], page: 0, totalElements: 23, totalPages: 3 };
  await openUserList();
  await waitFor(() => !document.querySelector("#users-content").hidden);
  equal(document.querySelector("#users-summary-total").textContent, "23");
  equal(document.querySelector("#users-summary-active").textContent, "1");
  equal(document.querySelector("#users-summary-inactive").textContent, "1");
  equal(document.querySelector("#users-summary-branches").textContent, "1");
  assert(!document.querySelector("#users-overview").hidden);
  controller.destroy();
  assert(document.querySelector("#users-overview").hidden);
});

test("filtro de estado consulta el servidor y limpiar restaura sin recargar", async () => {
  const { controller, client } = setup(["USER_READ"]);
  await openUserList();
  await waitFor(() => !document.querySelector("#users-content").hidden);
  document.querySelector("#user-status-filter").value = "INACTIVO";
  submit("#user-filters");
  await waitFor(() => client.calls.some(call => call.input.includes("status=INACTIVO")));
  equal(document.querySelector("#user-status-filter").value, "INACTIVO");
  const beforeClear = client.calls.length;
  click("#clear-user-filters");
  equal(document.querySelector("#user-status-filter").value, "");
  await waitFor(() => client.calls.length > beforeClear);
  await waitFor(() => !document.querySelector("#users-content").hidden);
  controller.destroy();
});

test("registro envía contraseña inicial una vez y la limpia", async () => {
  const { controller, client } = setup(["USER_READ", "USER_MANAGE"]);
  await openUserList();
  await waitFor(() => client.calls.length === 2);
  click("#new-user-button");
  fillForm();
  submit("#user-form");
  await waitFor(() => client.calls.some((call) => call.options.method === "POST"));
  const call = client.calls.find((entry) => entry.options.method === "POST");
  equal(JSON.parse(call.options.body).initialPassword, "Fictional-Password-123!");
  equal(document.querySelector("#user-initial-password").value, "");
  controller.destroy();
});

test("doble envío no duplica el registro", async () => {
  const { controller, client } = setup(["USER_READ", "USER_MANAGE"]);
  await openUserList();
  await waitFor(() => client.calls.length === 2);
  click("#new-user-button");
  fillForm();
  submit("#user-form");
  submit("#user-form");
  await waitFor(() => client.calls.some((call) => call.options.method === "POST"));
  equal(client.calls.filter((call) => call.options.method === "POST").length, 1);
  controller.destroy();
});

test("edición no envía ni muestra contraseña", async () => {
  const { controller, client } = setup(["USER_READ", "USER_MANAGE"]);
  await openUserList();
  await waitFor(() => client.calls.length === 2);
  document.querySelector("#users-table-body tr").click();
  click("#users-detail-edit-button");
  await waitFor(() => document.querySelector("#user-email").value !== "");
  assert(document.querySelector("#user-password-group").hidden);
  document.querySelector("#user-first-name").value = "Augusta";
  submit("#user-form");
  await waitFor(() => client.calls.some((call) => call.options.method === "PUT"));
  const body = JSON.parse(client.calls.find((call) => call.options.method === "PUT").options.body);
  assert(!Object.hasOwn(body, "initialPassword"));
  equal(body.version, 0);
  controller.destroy();
});

test("confirma la desactivación con la versión conocida", async () => {
  const { controller, client } = setup(["USER_READ", "USER_MANAGE"]);
  await openUserList();
  await waitFor(() => client.calls.length === 2);
  document.querySelector("#users-table-body tr").click();
  click("#users-detail-status-button");
  click("#confirm-user-status");
  await waitFor(() => client.calls.some((call) => call.input.endsWith("/deactivate")));
  const call = client.calls.find((entry) => entry.input.endsWith("/deactivate"));
  equal(JSON.parse(call.options.body).version, 0);
  controller.destroy();
});

test("los datos hostiles se insertan como texto", async () => {
  const hostile = '<img src=x onerror="globalThis.compromised=true">';
  const { controller, client } = setup(["USER_READ"], { ...user(), firstName: hostile });
  await openUserList();
  await waitFor(() => client.calls.length === 2);
  assert(document.querySelector("#users-table-body").textContent.includes(hostile));
  equal(document.querySelector("#users-table-body img"), null);
  equal(globalThis.compromised, undefined);
  controller.destroy();
});

test("un error de formulario conserva los valores y muestra correlation ID", async () => {
  const { controller, client } = setup(["USER_READ", "USER_MANAGE"]);
  await openUserList();
  await waitFor(() => client.calls.length === 2);
  click("#new-user-button");
  fillForm();
  client.createError = new ApiRequestError({
    kind: "HTTP", status: 409, code: "USER_EMAIL_ALREADY_EXISTS",
    message: "El correo ya está registrado.", correlationId: "44444444-4444-4444-8444-444444444444",
    fieldErrors: [{ field: "email", message: "Correo duplicado" }]
  });
  submit("#user-form");
  await waitFor(() => document.querySelector("#user-form-errors").textContent.includes("seguimiento"));
  equal(document.querySelector("#user-first-name").value, "Grace");
  assert(document.querySelector("#user-email").classList.contains("is-invalid"));
  controller.destroy();
});

test("seleccionar usuario en tabla o tarjeta muestra el panel de detalle sincronizado", async () => {
  const { controller } = setup(["USER_READ"]);
  await openUserList();
  const row = document.querySelector("#users-table-body tr");
  assert(row, "Debe existir fila en la tabla");
  assert(!row.classList.contains("is-selected"));
  assert(document.querySelector("#users-detail-card").hidden);
  assert(!document.querySelector("#users-detail-placeholder").hidden);

  row.click();
  assert(row.classList.contains("is-selected"));
  equal(row.getAttribute("aria-selected"), "true");
  assert(!document.querySelector("#users-detail-card").hidden);
  assert(document.querySelector("#users-detail-placeholder").hidden);
  equal(document.querySelector("#users-detail-name").textContent, "Ada Lovelace");
  equal(document.querySelector("#users-detail-email").textContent, "ada@example.test");
  equal(document.querySelector("#users-detail-role").textContent, "ADMINISTRADOR");
  equal(document.querySelector("#users-detail-branch").textContent, "Sede Central");
  assert(document.querySelector("#users-detail-status-badge").textContent.includes("Activo"));

  controller.destroy();
});

test("acciones del panel de detalle responden a permisos USER_MANAGE y USER_READ", async () => {
  // USER_READ
  const readSetup = setup(["USER_READ"]);
  await openUserList();
  document.querySelector("#users-table-body tr").click();
  equal(document.querySelector("#users-detail-edit-button").textContent, "Ver ficha completa");
  assert(document.querySelector("#users-detail-status-button").hidden);
  readSetup.controller.destroy();

  resetFixture();

  // USER_MANAGE
  const manageSetup = setup(["USER_READ", "USER_MANAGE"]);
  await openUserList();
  document.querySelector("#users-table-body tr").click();
  equal(document.querySelector("#users-detail-edit-button").textContent, "Editar usuario");
  assert(!document.querySelector("#users-detail-status-button").hidden);
  equal(document.querySelector("#users-detail-status-button").textContent, "Desactivar usuario");

  click("#users-detail-edit-button");
  assert(document.querySelector("#user-editor-dialog").open);
  document.querySelector("#cancel-user-button").click();
  assert(!document.querySelector("#user-editor-dialog").open);

  click("#users-detail-status-button");
  assert(document.querySelector("#user-status-dialog").open);
  document.querySelector("#cancel-user-status").click();
  assert(!document.querySelector("#user-status-dialog").open);

  manageSetup.controller.destroy();
});

test("limpiar filtros o terminar sesión deselecciona y restaura el placeholder de detalle", async () => {
  const { controller } = setup(["USER_READ"]);
  await openUserList();
  document.querySelector("#users-table-body tr").click();
  assert(!document.querySelector("#users-detail-card").hidden);

  click("#clear-user-filters");
  assert(document.querySelector("#users-detail-card").hidden);
  assert(!document.querySelector("#users-detail-placeholder").hidden);
  equal(controller.getSelectedUser(), null);

  // Volver a listar y seleccionar
  submit("#user-filters");
  await waitFor(() => !document.querySelector("#users-content").hidden);
  document.querySelector("#users-table-body tr").click();
  assert(!document.querySelector("#users-detail-card").hidden);

  controller.sessionEnded();
  assert(document.querySelector("#users-detail-card").hidden);
  assert(!document.querySelector("#users-detail-placeholder").hidden);
  equal(controller.getSelectedUser(), null);

  controller.destroy();
});

test("persistencia e invalidación de selección al actualizar resultados de búsqueda", async () => {
  const { controller, client } = setup(["USER_READ"]);
  await openUserList();
  document.querySelector("#users-table-body tr").click();
  assert(!document.querySelector("#users-detail-card").hidden);

  // Si la siguiente búsqueda aún contiene el usuario seleccionado, se mantiene seleccionado
  client.customPage = { content: [{ ...user(), firstName: "Ada (Actualizada)" }], page: 0, totalElements: 1, totalPages: 1 };
  submit("#user-filters");
  await waitFor(() => document.querySelector("#users-table-body").textContent.includes("Ada (Actualizada)"));
  assert(!document.querySelector("#users-detail-card").hidden);
  equal(document.querySelector("#users-detail-name").textContent, "Ada (Actualizada) Lovelace");

  // Si la búsqueda cambia y el usuario no está en la página, se deselecciona
  client.customPage = { content: [{ ...user(), id: "different-user-id", firstName: "Grace", lastName: "Hopper" }], page: 0, totalElements: 1, totalPages: 1 };
  submit("#user-filters");
  await waitFor(() => document.querySelector("#users-table-body").textContent.includes("Grace Hopper"));
  assert(document.querySelector("#users-detail-card").hidden);
  assert(!document.querySelector("#users-detail-placeholder").hidden);
  equal(controller.getSelectedUser(), null);

  controller.destroy();
});

test("la tabla de usuarios tiene exactamente 4 columnas sin acciones duplicadas y con el correo bajo el nombre", async () => {
  const { controller } = setup(["USER_READ"]);
  await openUserList();
  const row = document.querySelector("#users-table-body tr");
  assert(row, "Debe existir fila en la tabla");
  equal(row.children.length, 4);
  const [userCell, roleCell, branchCell, statusCell] = row.children;
  assert(userCell.querySelector(".pc-user-name"), "Debe tener contenedor de nombre");
  assert(userCell.querySelector(".pc-user-email"), "Debe tener contenedor de correo");
  equal(userCell.querySelector(".pc-user-name").textContent, "Ada Lovelace");
  equal(userCell.querySelector(".pc-user-email").textContent, "ada@example.test");
  equal(row.querySelector("button"), null, "La fila no debe duplicar botones de acción");
  controller.destroy();
});

test("las tarjetas móviles tienen botón nativo de selección accesible por teclado y separado de editar y estado", async () => {
  const { controller } = setup(["USER_READ", "USER_MANAGE"]);
  await openUserList();
  const card = document.querySelector("#users-cards .user-card");
  assert(card, "Debe existir tarjeta móvil");
  const selectBtn = card.querySelector(".pc-user-select-button");
  assert(selectBtn, "Debe existir botón de selección nativo");
  equal(selectBtn.tagName, "BUTTON");
  assert(selectBtn.getAttribute("aria-label")?.includes("Ada Lovelace"));

  const editBtn = card.querySelector(".pc-user-edit-button");
  const statusBtn = card.querySelector(".pc-user-status-button");
  assert(editBtn, "Debe existir botón de edición");
  assert(statusBtn, "Debe existir botón de estado");
  assert(selectBtn !== editBtn && selectBtn !== statusBtn, "Las acciones deben estar separadas");

  assert(document.querySelector("#users-detail-card").hidden);
  selectBtn.click();
  assert(!document.querySelector("#users-detail-card").hidden);
  equal(controller.getSelectedUser()?.id, USER_ID);

  controller.destroy();
});

test("cambio de identidad limpia interfaz e invalida peticiones pendientes previniendo repoblación tardía", async () => {
  let resolveDelayedUsers;
  const delayedPromise = new Promise((resolve) => { resolveDelayedUsers = resolve; });
  const client = {
    calls: [],
    requestJson(input, options = {}) {
      this.calls.push({ input, options });
      if (input === "/api/v1/users/options") return Promise.resolve(optionsResponse());
      if (input.startsWith("/api/v1/users?")) return delayedPromise;
      return Promise.resolve(user());
    }
  };

  const controller = createUsersController({ document, client, errors: { applyApiError, clearApiErrors } });
  controller.sessionReady({ authorities: ["USER_READ", "USER_MANAGE"] });

  click("#users-nav-button");
  await waitFor(() => document.querySelector("#user-role-filter").options.length > 1);
  submit("#user-filters");

  // Simular cambio de identidad mientras la petición está en vuelo
  controller.sessionReady({ authorities: ["USER_READ"] });

  assert(document.querySelector("#users-content").hidden, "Contenido debe estar oculto");
  assert(!document.querySelector("#users-initial").hidden, "Estado inicial debe ser visible");
  equal(document.querySelector("#users-summary-total").textContent, "—");
  equal(document.querySelector("#users-summary-active").textContent, "—");
  equal(document.querySelector("#users-summary-inactive").textContent, "—");
  equal(document.querySelector("#users-summary-branches").textContent, "—");
  assert(document.querySelector("#users-detail-card").hidden);
  assert(!document.querySelector("#users-detail-placeholder").hidden);
  equal(controller.getSelectedUser(), null);

  // La petición previa responde tarde
  resolveDelayedUsers({
    content: [user()],
    page: 0,
    size: 10,
    totalElements: 1,
    totalPages: 1
  });
  await new Promise((resolve) => setTimeout(resolve, 50));

  // La respuesta tardía no debe repoblar la interfaz ni alterar el estado
  assert(document.querySelector("#users-content").hidden, "Respuesta tardía no debe mostrar contenido");
  equal(document.querySelector("#users-table-body").children.length, 0, "No debe insertar filas");
  equal(document.querySelector("#users-cards").children.length, 0, "No debe insertar tarjetas");
  equal(document.querySelector("#users-summary-total").textContent, "—");

  controller.destroy();
});

for (const fails of [false, true]) {
  test(`el detalle tardío ${fails ? "fallido" : "exitoso"} no altera el registro de otra sesión`, async () => {
    const { controller, client } = setup(["USER_READ", "USER_MANAGE"]);
    try {
      await openUserList();
      const pending = deferred();
      const request = client.requestJson.bind(client);
      client.requestJson = (input, options) => input === `/api/v1/users/${USER_ID}`
        ? pending.promise : request(input, options);
      document.querySelector("#users-table-body tr").click();
      click("#users-detail-edit-button");
      controller.sessionReady({ authorities: ["USER_READ", "USER_MANAGE"] });
      click("#new-user-button");
      document.querySelector("#user-first-name").value = "Nueva sesión";
      fails ? pending.reject(new Error("Detalle anterior")) : pending.resolve(user());
      await settle();
      assert(document.querySelector("#user-editor-dialog").open, "El registro nuevo debe seguir abierto");
      equal(document.querySelector("#user-first-name").value, "Nueva sesión");
      equal(document.querySelector("#user-email").value, "");
      assert(!document.querySelector("#user-password-group").hidden);
      assert(document.querySelector("#users-error").hidden);
    } finally { controller.destroy(); }
  });
}

test("cerrar el editor invalida su detalle pendiente dentro de la misma sesión", async () => {
  const { controller, client } = setup(["USER_READ", "USER_MANAGE"]);
  try {
    await openUserList();
    const pending = deferred();
    const request = client.requestJson.bind(client);
    client.requestJson = (input, options) => input === `/api/v1/users/${USER_ID}`
      ? pending.promise : request(input, options);
    document.querySelector("#users-table-body tr").click();
    click("#users-detail-edit-button");
    click("#cancel-user-button");
    click("#new-user-button");
    pending.resolve(user());
    await settle();
    equal(document.querySelector("#user-email").value, "");
    assert(document.querySelector("#user-editor-dialog").open);
  } finally { controller.destroy(); }
});

for (const action of ["save", "status"]) {
  for (const fails of [false, true]) {
    test(`la respuesta ${fails ? "fallida" : "exitosa"} de ${action} no modifica la sesión siguiente`, async () => {
      const { controller, client } = setup(["USER_READ", "USER_MANAGE"]);
      try {
        await openUserList();
        const pending = deferred();
        const request = client.requestJson.bind(client);
        client.requestJson = (input, options = {}) => options.method === "POST"
          ? pending.promise : request(input, options);
        if (action === "save") {
          click("#new-user-button");
          fillForm();
          submit("#user-form");
        } else {
          document.querySelector("#users-table-body tr").click();
          click("#users-detail-status-button");
          click("#confirm-user-status");
        }
        controller.sessionReady({ authorities: ["USER_READ", "USER_MANAGE"] });
        click("#new-user-button");
        document.querySelector("#user-first-name").value = "Nueva sesión";
        const requestsBefore = client.calls.length;
        fails ? pending.reject(new Error("Operación anterior")) : pending.resolve(user());
        await settle();
        equal(client.calls.length, requestsBefore);
        assert(document.querySelector("#user-editor-dialog").open);
        equal(document.querySelector("#user-first-name").value, "Nueva sesión");
        assert(document.querySelector("#users-notice").hidden);
        assert(document.querySelector("#users-error").hidden);
        assert(!document.querySelector("#save-user-button").disabled);
        assert(!document.querySelector("#confirm-user-status").disabled);
      } finally { controller.destroy(); }
    });
  }
}

test("el aviso de éxito se limpia al cambiar o finalizar la sesión", async () => {
  const { controller } = setup(["USER_READ", "USER_MANAGE"]);
  try {
    await openUserList();
    click("#new-user-button");
    fillForm();
    submit("#user-form");
    await waitFor(() => !document.querySelector("#users-notice").hidden);
    assert(document.querySelector("#users-notice").textContent.includes("registrado"));
    controller.sessionReady({ authorities: ["USER_READ"] });
    assert(document.querySelector("#users-notice").hidden);
    equal(document.querySelector("#users-notice").textContent, "");
    controller.sessionEnded();
    assert(document.querySelector("#users-notice").hidden);
    equal(document.querySelector("#users-notice").textContent, "");
  } finally { controller.destroy(); }
});

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function settle() { await new Promise(resolve => setTimeout(resolve, 0)); }

async function run() {
  const results = document.querySelector("#test-results");
  let passed = 0;
  for (const entry of tests) {
    resetFixture();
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

function setup(authorities, listedUser = user()) {
  const client = new FakeClient(listedUser);
  const controller = createUsersController({ document, client, errors: { applyApiError, clearApiErrors } });
  controller.sessionReady({ authorities });
  return { controller, client };
}

class FakeClient {
  constructor(listedUser) { this.listedUser = listedUser; this.calls = []; this.createError = null; }
  requestJson(input, options = {}) {
    this.calls.push({ input, options });
    if (options.method === "POST" && input === "/api/v1/users" && this.createError) {
      return Promise.reject(this.createError);
    }
    if (input === "/api/v1/users/options") return Promise.resolve(optionsResponse());
    if (input.startsWith("/api/v1/users?") ) return Promise.resolve(this.customPage ?? pageResponse(this.listedUser));
    return Promise.resolve(this.listedUser);
  }
}

function user() {
  return { id: USER_ID, firstName: "Ada", lastName: "Lovelace", email: "ada@example.test", status: "ACTIVO",
    role: { id: ROLE_ID, name: "ADMINISTRADOR" }, branch: { id: BRANCH_ID, name: "Sede Central", active: true },
    createdAt: "2026-08-27T10:00:00Z", updatedAt: "2026-08-27T10:00:00Z", version: 0 };
}

function optionsResponse() {
  return { roles: [{ id: ROLE_ID, name: "ADMINISTRADOR" }], branches: [{ id: BRANCH_ID, name: "Sede Central", active: true }] };
}

function pageResponse(content) {
  return { content: [content], page: 0, size: 10, totalElements: 1, totalPages: 1 };
}

function fillForm() {
  document.querySelector("#user-first-name").value = "Grace";
  document.querySelector("#user-last-name").value = "Hopper";
  document.querySelector("#user-email").value = "grace@example.test";
  document.querySelector("#user-initial-password").value = "Fictional-Password-123!";
  document.querySelector("#user-role").value = ROLE_ID;
  document.querySelector("#user-branch").value = BRANCH_ID;
}

function resetFixture() {
  document.querySelector("#user-form").reset();
  clearApiErrors(document.querySelector("#user-form"), document.querySelector("#user-form-errors"));
  for (const dialog of document.querySelectorAll("dialog")) if (dialog.open) dialog.close();
  document.querySelector("#users-table-body").replaceChildren();
  document.querySelector("#users-cards").replaceChildren();
  document.querySelector("#users-nav-button").hidden = true;
  document.querySelector("#new-user-button").hidden = true;
  document.querySelector("#users-view").hidden = true;
  document.querySelector("#dashboard-home").hidden = false;
  const detailCard = document.querySelector("#users-detail-card");
  if (detailCard) detailCard.hidden = true;
  const placeholder = document.querySelector("#users-detail-placeholder");
  if (placeholder) placeholder.hidden = false;
}

async function openUserList() {
  click("#users-nav-button");
  await waitFor(() => document.querySelector("#user-role-filter").options.length > 1);
  assert(document.querySelector("#users-content").hidden, "No debe listar antes de Buscar");
  submit("#user-filters");
  await waitFor(() => !document.querySelector("#users-content").hidden);
}
function click(selector) { document.querySelector(selector).click(); }
function submit(selector) { document.querySelector(selector).dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); }
function test(name, body) { tests.push({ name, body }); }
async function waitFor(predicate) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Se agotó el tiempo de espera");
}
function equal(actual, expected) { assert(actual === expected, `Esperado ${String(expected)}, recibido ${String(actual)}`); }
function assert(condition, message = "Aserción incumplida") { if (!condition) throw new Error(message); }

await run();
