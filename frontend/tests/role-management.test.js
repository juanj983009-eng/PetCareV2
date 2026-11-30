import { createRolesController } from "../assets/js/roles-controller.js";

const ROLE_ADMIN = "11111111-1111-4111-8111-111111111111";
const ROLE_VET = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";
const tests = [];
window.confirm = () => true;

test("oculta la administración sin ROLE_READ", async () => {
  const controller = setup([]).controller;
  assert(document.querySelector("#roles-nav-button").hidden);
  controller.sessionEnded();
});

test("ROLE_READ muestra roles y consulta sin mutaciones (modo solo lectura)", async () => {
  const { controller, client } = setup(["ROLE_READ"]);
  click("#roles-nav-button");
  await waitFor(() => client.calls.some((call) => call.input === "/api/v1/roles"));

  assert(!document.querySelector("#roles-content").hidden, "roles-content debe ser visible");
  assert(document.querySelector("#roles-list").textContent.includes("ADMINISTRADOR"), "debe listar roles");
  assert(!document.querySelector("#roles-summary").hidden, "roles-summary debe ser visible");
  assert(document.querySelector("#roles-total").textContent === "2", "total de roles debe ser 2");
  assert(document.querySelector("#roles-permissions-total").textContent === "1", "asignaciones debe ser 1");

  // Mutaciones deshabilitadas en modo solo lectura
  assert(document.querySelector("#save-role-permissions").hidden, "Guardar permisos debe estar oculto con ROLE_READ");
  assert(document.querySelector("#assign-user-roles-button").hidden, "Asignar roles debe estar oculto sin ROLE_MANAGE");
  const inputs = document.querySelectorAll("#role-permissions-list input[type=checkbox]");
  assert(inputs.length > 0, "debe haber checkboxes de permisos");
  for (const input of inputs) {
    assert(input.disabled, "todos los checkboxes deben estar deshabilitados");
  }
  const modeBadge = document.querySelector("#role-mode-badge");
  if (modeBadge) assert(modeBadge.textContent.includes("Solo lectura"), "badge debe indicar Solo lectura");

  controller.sessionEnded();
  assert(document.querySelector("#roles-summary").hidden, "roles-summary debe ocultarse al cerrar sesión");
  assert(document.querySelector("#roles-total").textContent === "", "roles-total debe quedar vacío");
  assert(document.querySelector("#roles-permissions-total").textContent === "", "permissions-total debe quedar vacío");
});

test("selección de rol actualiza panel de permisos e indicador visual", async () => {
  const { controller, client } = setup(["ROLE_READ", "ROLE_MANAGE"]);
  click("#roles-nav-button");
  await waitFor(() => document.querySelectorAll(".pc-role-card").length >= 2);

  // Seleccionar segundo rol (VETERINARIO)
  const cards = document.querySelectorAll(".pc-role-card");
  const vetCard = Array.from(cards).find((c) => c.textContent.includes("VETERINARIO"));
  assert(Boolean(vetCard), "debe existir la tarjeta de Veterinario");

  const selectBtn = vetCard.querySelector(".pc-role-select-btn");
  if (selectBtn) selectBtn.click();
  else vetCard.click();

  assert(vetCard.classList.contains("is-selected"), "tarjeta de Veterinario debe tener clase is-selected");
  assert((selectBtn ?? vetCard).getAttribute("aria-pressed") === "true", "aria-pressed debe ser true");
  assert(document.querySelector("#role-permissions-title").textContent.includes("VETERINARIO"), "título debe mostrar VETERINARIO");
  assert(document.querySelector("#role-permissions-id").value === ROLE_VET, "ID del rol debe ser ROLE_VET");

  controller.sessionEnded();
});

test("filtro local de roles filtra por nombre y muestra estado vacío si no hay coincidencias", async () => {
  const { controller, client } = setup(["ROLE_READ"]);
  click("#roles-nav-button");
  await waitFor(() => document.querySelectorAll(".pc-role-card").length === 2);

  const filterInput = document.querySelector("#role-filter-query");
  assert(Boolean(filterInput), "debe existir campo de filtro");

  // Filtrar por VET
  filterInput.value = "vet";
  filterInput.dispatchEvent(new Event("input"));

  const visibleCards = document.querySelectorAll(".pc-role-card");
  assert(visibleCards.length === 1, "solo debe quedar 1 rol tras filtrar");
  assert(visibleCards[0].textContent.includes("VETERINARIO"), "el rol filtrado debe ser VETERINARIO");
  assert(document.querySelector("#roles-filter-empty").hidden, "filtro vacío debe estar oculto");

  // Filtrar sin coincidencias
  filterInput.value = "inexistente";
  filterInput.dispatchEvent(new Event("input"));
  assert(document.querySelectorAll(".pc-role-card").length === 0, "no debe haber roles visibles");
  assert(!document.querySelector("#roles-filter-empty").hidden, "debe mostrar estado de filtro vacío");

  // Limpiar filtro
  filterInput.value = "";
  filterInput.dispatchEvent(new Event("input"));
  assert(document.querySelectorAll(".pc-role-card").length === 2, "deben volver a verse ambos roles");

  controller.sessionEnded();
});

test("ROLE_MANAGE actualiza permisos y asigna roles", async () => {
  const { controller, client } = setup(["ROLE_READ", "ROLE_MANAGE"]);
  click("#roles-nav-button");
  await waitFor(() => document.querySelector("#roles-list button") !== null);

  document.querySelector("#roles-list button").click();
  click("#save-role-permissions");
  await waitFor(() => client.calls.some((call) => call.input.includes("/permissions")));

  click("#assign-user-roles-button");
  await waitFor(() => document.querySelector("#user-roles-user option") !== null);

  document.querySelector("#user-roles-list input").checked = true;
  click("#save-user-roles");
  await waitFor(() => client.calls.some((call) => call.input.includes(`/users/${USER}/roles`)));
  assert(client.calls.some((call) => call.input.includes(`/users/${USER}/roles`) && call.options.method === "PUT"));

  controller.sessionEnded();
});

test("asignar roles en el primer clic espera el catálogo y realiza una sola consulta de usuarios", async () => {
  let resolveCatalog;
  let roleCalls = 0;
  let userCalls = 0;
  const client = {
    requestJson: async (url) => {
      if (url === "/api/v1/roles") {
        roleCalls += 1;
        return new Promise((resolve) => { resolveCatalog = resolve; });
      }
      if (url.startsWith("/api/v1/users?")) {
        userCalls += 1;
        return { content: [] };
      }
      return {};
    }
  };
  const controller = createRolesController({ document, client });
  try {
    controller.sessionReady({ authorities: ["ROLE_READ", "ROLE_MANAGE"] });
    click("#roles-nav-button");
    click("#assign-user-roles-button");
    click("#assign-user-roles-button");
    assert(roleCalls === 1);
    resolveCatalog(catalog());
    await waitFor(() => document.querySelector("#user-roles-dialog").open);
    assert(userCalls === 1);
  } finally {
    controller.sessionEnded();
  }
});

test("una asignación pendiente no abre el diálogo después de cerrar sesión", async () => {
  let resolveUsers;
  const controller = createRolesController({
    document,
    client: {
      requestJson: async (url) => {
        if (url === "/api/v1/roles") return catalog();
        return new Promise((resolve) => { resolveUsers = resolve; });
      }
    }
  });
  try {
    controller.sessionReady({ authorities: ["ROLE_READ", "ROLE_MANAGE"] });
    click("#roles-nav-button");
    click("#assign-user-roles-button");
    await waitFor(() => Boolean(resolveUsers));
    controller.sessionEnded();
    resolveUsers({ content: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert(!document.querySelector("#user-roles-dialog").open);
  } finally {
    controller.sessionEnded();
  }
});

test("respuesta tardía de guardado de permisos tras cambio de rol o sesión no altera la vista", async () => {
  let resolveSave;
  const client = {
    requestJson: async (url, options = {}) => {
      if (url === "/api/v1/roles") return catalog();
      if (url.includes("/permissions")) {
        return new Promise((resolve) => { resolveSave = resolve; });
      }
      return {};
    }
  };
  const controller = createRolesController({ document, client });
  try {
    controller.sessionReady({ authorities: ["ROLE_READ", "ROLE_MANAGE"] });
    click("#roles-nav-button");
    await waitFor(() => document.querySelectorAll(".pc-role-card").length === 2);

    // Iniciar guardado
    click("#save-role-permissions");
    await waitFor(() => Boolean(resolveSave));

    // Cambiar de rol antes de que termine el guardado
    const cards = document.querySelectorAll(".pc-role-card");
    const selectBtn = cards[1].querySelector(".pc-role-select-btn");
    if (selectBtn) selectBtn.click();
    else cards[1].click();
    assert(document.querySelector("#role-permissions-id").value === ROLE_VET, "debe tener ROLE_VET");

    // Resolver el guardado antiguo
    resolveSave({});
    await new Promise((resolve) => setTimeout(resolve, 0));

    // El rol seleccionado debe seguir siendo ROLE_VET
    assert(document.querySelector("#role-permissions-id").value === ROLE_VET, "debe mantenerse en ROLE_VET");

    // Probar también cambio de sesión
    click("#save-role-permissions");
    await waitFor(() => Boolean(resolveSave));
    controller.sessionEnded();
    resolveSave({});
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert(document.querySelector("#roles-notice").hidden, "notice debe permanecer oculto tras sessionEnded");
  } finally {
    controller.sessionEnded();
  }
});

test("descartar cambios restablece las casillas al estado guardado del rol", async () => {
  const { controller, client } = setup(["ROLE_READ", "ROLE_MANAGE"]);
  click("#roles-nav-button");
  await waitFor(() => document.querySelectorAll(".pc-permission-checkbox").length > 0);

  const checkboxes = document.querySelectorAll(".pc-permission-checkbox");
  const first = checkboxes[0];
  const initialChecked = first.checked;

  // Modificar estado de checkbox
  first.checked = !initialChecked;
  first.dispatchEvent(new Event("change"));

  // Cancelar cambios
  click("#cancel-role-permissions");

  const restored = document.querySelector(".pc-permission-checkbox");
  assert(restored.checked === initialChecked, "debe restaurarse al estado inicial tras descartar");

  controller.sessionEnded();
});

test("ciclo de vida del editor: A -> guardar pendiente -> B -> A -> nuevo borrador -> resolución tardía no sobrescribe ni muestra mensajes (éxito y fallo)", async () => {
  let resolveSaveA;
  let rejectSaveA;
  const client = {
    requestJson: async (url, options = {}) => {
      if (url === "/api/v1/roles") return catalog();
      if (url.includes(`/roles/${ROLE_ADMIN}/permissions`)) {
        return new Promise((resolve, reject) => {
          resolveSaveA = resolve;
          rejectSaveA = reject;
        });
      }
      return {};
    }
  };
  const controller = createRolesController({ document, client });
  try {
    controller.sessionReady({ authorities: ["ROLE_READ", "ROLE_MANAGE"] });
    click("#roles-nav-button");
    await waitFor(() => document.querySelectorAll(".pc-role-card").length === 2);

    assert(document.querySelector("#role-permissions-id").value === ROLE_ADMIN);

    // 1. Guardar pendiente en A
    click("#save-role-permissions");
    await waitFor(() => Boolean(resolveSaveA));
    assert(document.querySelector("#save-role-permissions").disabled, "botón de guardar debe estar ocupado durante guardado");

    // 2. Cambiar a rol B
    const cards = document.querySelectorAll(".pc-role-card");
    const vetBtn = cards[1].querySelector(".pc-role-select-btn");
    vetBtn.click();
    assert(document.querySelector("#role-permissions-id").value === ROLE_VET);
    assert(!document.querySelector("#save-role-permissions").disabled, "botón de guardar en B debe estar habilitado");

    // 3. Volver a seleccionar rol A
    const adminBtn = cards[0].querySelector(".pc-role-select-btn");
    adminBtn.click();
    assert(document.querySelector("#role-permissions-id").value === ROLE_ADMIN);
    assert(!document.querySelector("#save-role-permissions").disabled, "botón de guardar en A debe estar habilitado al reabrir");

    // 4. Editar nuevamente en A creando un nuevo borrador
    const checkbox = document.querySelector(".pc-permission-checkbox");
    const wasChecked = checkbox.checked;
    checkbox.checked = !wasChecked;
    checkbox.dispatchEvent(new Event("change"));

    // 5. Resolver con éxito la petición inicial de A
    resolveSaveA({ id: ROLE_ADMIN, name: "ADMINISTRADOR", permissions: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Comprobar que no sobrescribió el borrador ni mostró notice ni bloqueó botón
    assert(checkbox.checked === !wasChecked, "el borrador activo de A no debe ser sobrescrito por respuesta tardía");
    assert(document.querySelector("#roles-notice").hidden, "no debe mostrar mensaje de éxito tardío");
    assert(!document.querySelector("#save-role-permissions").disabled, "botón de guardar debe permanecer interactivo");

    // Caso de error: nuevo intento con fallo tardío
    let rejectSaveA2;
    client.requestJson = async (url) => {
      if (url === "/api/v1/roles") return catalog();
      if (url.includes(`/roles/${ROLE_ADMIN}/permissions`)) {
        return new Promise((_, reject) => { rejectSaveA2 = reject; });
      }
      return {};
    };
    click("#save-role-permissions");
    await waitFor(() => Boolean(rejectSaveA2));

    vetBtn.click();
    adminBtn.click();
    const checkbox2 = document.querySelector(".pc-permission-checkbox");
    checkbox2.checked = !checkbox2.checked;
    checkbox2.dispatchEvent(new Event("change"));

    rejectSaveA2(new Error("Fallo de red tardío"));
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert(document.querySelector("#role-permissions-error").hidden, "error tardío no debe mostrarse en la nueva apertura");
    assert(!document.querySelector("#save-role-permissions").disabled, "botón no debe quedar bloqueado por error tardío");
  } finally {
    controller.sessionEnded();
  }
});

test("ciclo de vida del editor: descartar cambios invalida guardado pendiente y restablece controles", async () => {
  let resolveSave;
  const client = {
    requestJson: async (url) => {
      if (url === "/api/v1/roles") return catalog();
      if (url.includes("/permissions")) {
        return new Promise((resolve) => { resolveSave = resolve; });
      }
      return {};
    }
  };
  const controller = createRolesController({ document, client });
  try {
    controller.sessionReady({ authorities: ["ROLE_READ", "ROLE_MANAGE"] });
    click("#roles-nav-button");
    await waitFor(() => document.querySelectorAll(".pc-permission-checkbox").length > 0);

    const checkbox = document.querySelector(".pc-permission-checkbox");
    const origState = checkbox.checked;
    checkbox.checked = !origState;
    checkbox.dispatchEvent(new Event("change"));

    // Guardar pendiente
    click("#save-role-permissions");
    await waitFor(() => Boolean(resolveSave));
    assert(document.querySelector("#save-role-permissions").disabled);

    // Descartar cambios mientras la petición está pendiente
    click("#cancel-role-permissions");
    assert(!document.querySelector("#save-role-permissions").disabled, "descartar debe reactivar el botón Guardar cambios");
    assert(document.querySelector("#save-role-permissions").textContent.includes("Guardar cambios"));
    assert(document.querySelector(".pc-permission-checkbox").checked === origState, "debe restaurar el estado inicial");

    // Resolver la petición pendiente tardía
    resolveSave({});
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert(document.querySelector("#roles-notice").hidden, "notice no debe mostrarse tras haber descartado");
  } finally {
    controller.sessionEnded();
  }
});

test("ciclo de vida del diálogo de asignación: cancelar, Escape y reabrir invalidan apertura y restablecen Guardar roles", async () => {
  let resolveSaveAssignment;
  const client = {
    requestJson: async (url) => {
      if (url === "/api/v1/roles") return catalog();
      if (url.startsWith("/api/v1/users?")) {
        return {
          content: [{ id: USER, firstName: "Ada", lastName: "Ficticia", email: "ada@example.test", version: 0, role: { id: ROLE_ADMIN } }]
        };
      }
      if (url.includes(`/users/${USER}/roles`)) {
        return new Promise((resolve) => { resolveSaveAssignment = resolve; });
      }
      return {};
    }
  };
  const controller = createRolesController({ document, client });
  try {
    controller.sessionReady({ authorities: ["ROLE_READ", "ROLE_MANAGE"] });
    click("#roles-nav-button");
    await waitFor(() => document.querySelectorAll(".pc-role-card").length === 2);

    const dialog = document.querySelector("#user-roles-dialog");
    const saveBtn = document.querySelector("#save-user-roles");

    // 1. Abrir diálogo y guardar pendiente
    click("#assign-user-roles-button");
    await waitFor(() => dialog.open);
    await waitFor(() => document.querySelector("#user-roles-user option") !== null);

    click("#save-user-roles");
    await waitFor(() => Boolean(resolveSaveAssignment));
    assert(saveBtn.disabled, "botón debe estar ocupado durante guardado");

    // 2. Cerrar por Escape (evento cancel nativo en dialog)
    dialog.dispatchEvent(new Event("cancel"));
    dialog.close();
    assert(!dialog.open, "diálogo debe cerrarse por cancel");

    // 3. Reabrir diálogo
    click("#assign-user-roles-button");
    await waitFor(() => dialog.open);
    assert(!saveBtn.disabled, "Guardar roles debe estar habilitado al reabrir tras Escape");
    assert(saveBtn.textContent.includes("Guardar roles"), "texto debe ser Guardar roles");

    // 4. Resolver petición antigua tardía
    resolveSaveAssignment({});
    await new Promise((resolve) => setTimeout(resolve, 0));

    // El diálogo actual no debe cerrarse por la respuesta tardía
    assert(dialog.open, "diálogo reabierto debe permanecer abierto");
    assert(!saveBtn.disabled, "botón debe mantenerse habilitado");

    // 5. Probar con botón Cancelar (#cancel-user-roles)
    let resolveSaveAssignment2;
    client.requestJson = async (url) => {
      if (url === "/api/v1/roles") return catalog();
      if (url.startsWith("/api/v1/users?")) {
        return {
          content: [{ id: USER, firstName: "Ada", lastName: "Ficticia", email: "ada@example.test", version: 0, role: { id: ROLE_ADMIN } }]
        };
      }
      if (url.includes(`/users/${USER}/roles`)) {
        return new Promise((resolve) => { resolveSaveAssignment2 = resolve; });
      }
      return {};
    };
    click("#save-user-roles");
    await waitFor(() => Boolean(resolveSaveAssignment2));
    assert(saveBtn.disabled);

    click("#cancel-user-roles");
    assert(!dialog.open, "diálogo debe cerrarse al pulsar Cancelar");

    click("#assign-user-roles-button");
    await waitFor(() => dialog.open);
    assert(!saveBtn.disabled, "Guardar roles debe estar habilitado tras Cancelar y reabrir");
  } finally {
    controller.sessionEnded();
  }
});

test("filtro local conserva borrador sin reconstruir casillas si el rol sigue seleccionado", async () => {
  const { controller, client } = setup(["ROLE_READ", "ROLE_MANAGE"]);
  click("#roles-nav-button");
  await waitFor(() => document.querySelectorAll(".pc-permission-checkbox").length > 0);

  const checkbox = document.querySelector(".pc-permission-checkbox");
  const origChecked = checkbox.checked;
  checkbox.checked = !origChecked;
  checkbox.dispatchEvent(new Event("change"));

  const checkboxRef = document.querySelector(".pc-permission-checkbox");
  const filterInput = document.querySelector("#role-filter-query");

  // Filtrar con término que mantenga a ADMINISTRADOR seleccionado
  filterInput.value = "admin";
  filterInput.dispatchEvent(new Event("input"));

  const checkboxAfterFilter = document.querySelector(".pc-permission-checkbox");
  assert(checkboxAfterFilter === checkboxRef, "el elemento checkbox no debe reconstruirse ni perder identidad DOM");
  assert(checkboxAfterFilter.checked === !origChecked, "el borrador modificado debe conservarse intacto");

  controller.sessionEnded();
});

test("filtro local solicita confirmación antes de alterar selección cuando hay cambios sin guardar", async () => {
  const { controller, client } = setup(["ROLE_READ", "ROLE_MANAGE"]);
  click("#roles-nav-button");
  await waitFor(() => document.querySelectorAll(".pc-permission-checkbox").length > 0);

  const checkbox = document.querySelector(".pc-permission-checkbox");
  const origChecked = checkbox.checked;
  checkbox.checked = !origChecked;
  checkbox.dispatchEvent(new Event("change"));

  const filterInput = document.querySelector("#role-filter-query");

  // Caso: usuario cancela confirmación
  let confirmPrompted = false;
  window.confirm = () => {
    confirmPrompted = true;
    return false;
  };

  filterInput.value = "vet";
  filterInput.dispatchEvent(new Event("input"));

  assert(confirmPrompted, "debe solicitar confirmación al filtrar con un término que excluye la selección con cambios");
  assert(filterInput.value === "", "debe revertir el campo de filtro si el usuario cancela");
  assert(document.querySelector("#role-permissions-id").value === ROLE_ADMIN, "debe mantener seleccionado ADMINISTRADOR");
  assert(document.querySelector(".pc-permission-checkbox").checked === !origChecked, "debe conservar el borrador");

  // Caso: usuario acepta confirmación
  window.confirm = () => true;
  filterInput.value = "vet";
  filterInput.dispatchEvent(new Event("input"));

  assert(document.querySelector("#role-permissions-id").value === ROLE_VET, "debe seleccionar VETERINARIO al aceptar descartar cambios");

  controller.sessionEnded();
  window.confirm = () => true;
});

test("A -> guardar pendiente -> B -> modificar permisos -> seleccionar A solicita confirmación y conserva borrador si se cancela (resolviendo y rechazando A)", async () => {
  let resolveSaveA;
  let rejectSaveA;
  const client = {
    requestJson: async (url) => {
      if (url === "/api/v1/roles") return catalog();
      if (url.includes(`/roles/${ROLE_ADMIN}/permissions`)) {
        return new Promise((resolve, reject) => {
          resolveSaveA = resolve;
          rejectSaveA = reject;
        });
      }
      return {};
    }
  };
  const controller = createRolesController({ document, client });
  try {
    controller.sessionReady({ authorities: ["ROLE_READ", "ROLE_MANAGE"] });
    click("#roles-nav-button");
    await waitFor(() => document.querySelectorAll(".pc-role-card").length === 2);

    const cards = document.querySelectorAll(".pc-role-card");
    const adminBtn = cards[0].querySelector(".pc-role-select-btn");
    const vetBtn = cards[1].querySelector(".pc-role-select-btn");

    // 1. A (ADMINISTRADOR) está seleccionado inicialmente
    assert(document.querySelector("#role-permissions-id").value === ROLE_ADMIN);

    // 2. Guardar pendiente en A
    click("#save-role-permissions");
    await waitFor(() => Boolean(resolveSaveA));
    assert(document.querySelector("#save-role-permissions").disabled, "botón de guardar debe estar ocupado en A");

    // 3. Cambiar a rol B (VETERINARIO) mientras A sigue guardando
    vetBtn.click();
    assert(document.querySelector("#role-permissions-id").value === ROLE_VET, "debe cambiar a B");
    assert(!document.querySelector("#save-role-permissions").disabled, "botón de guardar en B debe estar habilitado");

    // 4. Modificar permisos en B creando un borrador
    const vetCheckboxes = document.querySelectorAll(".pc-permission-checkbox");
    assert(vetCheckboxes.length > 0, "debe haber checkboxes en B");
    const targetCheckbox = vetCheckboxes[0];
    const initialVetChecked = targetCheckbox.checked;
    targetCheckbox.checked = !initialVetChecked;
    targetCheckbox.dispatchEvent(new Event("change"));

    // 5. Intentar seleccionar A mientras B tiene cambios sin guardar y A sigue guardando en segundo plano
    let confirmPrompted = false;
    window.confirm = () => {
      confirmPrompted = true;
      return false; // El usuario cancela para no perder sus cambios
    };

    adminBtn.click();

    // Debe haber solicitado confirmación
    assert(confirmPrompted, "debe solicitar confirmación antes de cambiar de rol si B tiene borrador aunque A esté guardando");
    // Al cancelar, B y su borrador permanecen
    assert(document.querySelector("#role-permissions-id").value === ROLE_VET, "B debe seguir seleccionado");
    assert(targetCheckbox.checked === !initialVetChecked, "el borrador de B debe permanecer intacto");
    assert(!document.querySelector("#save-role-permissions").disabled, "botón de guardar en B debe mantenerse activo");

    // 6. Caso 1: Resolver la petición de A
    resolveSaveA({ id: ROLE_ADMIN, name: "ADMINISTRADOR", permissions: [] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Tras resolver A, B y su borrador deben seguir intactos
    assert(document.querySelector("#role-permissions-id").value === ROLE_VET, "B debe continuar seleccionado tras resolver A");
    assert(targetCheckbox.checked === !initialVetChecked, "el borrador de B debe mantenerse tras resolver A");
    assert(document.querySelector("#roles-notice").hidden, "no debe mostrar mensaje de éxito de A en la vista de B");
    assert(!document.querySelector("#save-role-permissions").disabled, "el botón de guardar en B debe seguir activo");

    // 7. Caso 2: Probar con rechazo (reject) de A
    // Volver a A aceptando confirmación para descartar B
    window.confirm = () => true;
    adminBtn.click();
    assert(document.querySelector("#role-permissions-id").value === ROLE_ADMIN);

    // Iniciar nuevo guardado pendiente en A
    let rejectSaveA2;
    client.requestJson = async (url) => {
      if (url === "/api/v1/roles") return catalog();
      if (url.includes(`/roles/${ROLE_ADMIN}/permissions`)) {
        return new Promise((_, reject) => { rejectSaveA2 = reject; });
      }
      return {};
    };
    click("#save-role-permissions");
    await waitFor(() => Boolean(rejectSaveA2));

    // Cambiar a B
    vetBtn.click();
    assert(document.querySelector("#role-permissions-id").value === ROLE_VET);

    // Modificar permisos en B creando borrador
    const vetCheckbox2 = document.querySelector(".pc-permission-checkbox");
    vetCheckbox2.checked = !vetCheckbox2.checked;
    vetCheckbox2.dispatchEvent(new Event("change"));

    // Intentar seleccionar A y cancelar confirmación
    confirmPrompted = false;
    window.confirm = () => {
      confirmPrompted = true;
      return false;
    };
    adminBtn.click();

    assert(confirmPrompted, "debe solicitar confirmación en caso de rechazo pendiente");
    assert(document.querySelector("#role-permissions-id").value === ROLE_VET, "B permanece seleccionado");
    assert(!document.querySelector("#save-role-permissions").disabled, "botón en B activo");

    // Rechazar la petición pendiente de A
    rejectSaveA2(new Error("Error de red en A"));
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Tras fallar A, B y su borrador siguen intactos y sin errores
    assert(document.querySelector("#role-permissions-id").value === ROLE_VET, "B continúa seleccionado tras fallo de A");
    assert(document.querySelector("#role-permissions-error").hidden, "el error de A no debe mostrarse en B");
    assert(!document.querySelector("#save-role-permissions").disabled, "botón de B no queda bloqueado");
  } finally {
    controller.sessionEnded();
    window.confirm = () => true;
  }
});

test("grupos desplegables de permisos inician contraídos y conservan cambios al abrir o cerrar", async () => {
  const { controller } = setup(["ROLE_READ", "ROLE_MANAGE"]);
  try {
    click("#roles-nav-button");
    await waitFor(() => document.querySelectorAll(".pc-permission-group-toggle").length > 0);

    const toggles = document.querySelectorAll(".pc-permission-group-toggle");
    for (const toggle of toggles) {
      assert(toggle.getAttribute("aria-expanded") === "false", "grupo debe iniciar contraído");
      const rows = document.getElementById(toggle.getAttribute("aria-controls"));
      assert(rows && rows.hidden, "lista de permisos del grupo debe iniciar oculta");
      assert(toggle.querySelector(".pc-permission-group-count") !== null, "contador de módulo visible");
    }

    // Abrir primer grupo, modificar casilla, cerrar y volver a abrir
    const firstToggle = toggles[0];
    const firstRows = document.getElementById(firstToggle.getAttribute("aria-controls"));
    firstToggle.click();
    assert(firstToggle.getAttribute("aria-expanded") === "true", "grupo debe abrirse al hacer clic");
    assert(!firstRows.hidden, "lista de permisos debe mostrarse al abrir");

    const checkbox = firstRows.querySelector("input.pc-permission-checkbox");
    const initialChecked = checkbox.checked;
    checkbox.checked = !initialChecked;
    checkbox.dispatchEvent(new Event("change"));

    firstToggle.click();
    assert(firstToggle.getAttribute("aria-expanded") === "false", "grupo debe cerrarse al hacer clic");
    assert(firstRows.hidden, "lista debe ocultarse al cerrar");
    assert(checkbox.checked === !initialChecked, "el cambio debe conservarse al cerrar el grupo");

    firstToggle.click();
    assert(checkbox.checked === !initialChecked, "el cambio debe seguir conservado al reabrir");
  } finally {
    controller.sessionEnded();
  }
});

function setup(authorities) {
  const client = new FakeClient();
  const controller = createRolesController({ document, client });
  controller.sessionReady({ authorities });
  return { controller, client };
}

class FakeClient {
  constructor() {
    this.calls = [];
  }
  requestJson(input, options = {}) {
    this.calls.push({ input, options });
    if (input === "/api/v1/roles") return Promise.resolve(catalog());
    if (input.startsWith("/api/v1/users?")) {
      return Promise.resolve({
        content: [{ id: USER, firstName: "Ada", lastName: "Ficticia", email: "ada@example.test", version: 0, role: { id: ROLE_ADMIN } }]
      });
    }
    return Promise.resolve({});
  }
}

function catalog() {
  const permissions = [
    { id: "44444444-4444-4444-8444-444444444444", code: "ROLE_READ", description: "Consultar roles", module: "IDENTITY" },
    { id: "55555555-5555-4555-8555-555555555555", code: "APPOINTMENT_READ", description: "Consultar agenda", module: "APPOINTMENTS" }
  ];
  return {
    availablePermissions: permissions,
    roles: [
      { id: ROLE_ADMIN, name: "ADMINISTRADOR", description: "Rol seguro", system: true, permissions: [permissions[0]] },
      { id: ROLE_VET, name: "VETERINARIO", description: "Rol clínico", system: true, permissions: [] }
    ]
  };
}

function test(name, body) {
  tests.push({ name, body });
}
function assert(value, msg = "Aserción fallida") {
  if (!value) throw new Error(msg);
}
function click(selector) {
  document.querySelector(selector).click();
}
async function waitFor(predicate) {
  for (let i = 0; i < 50; i += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Tiempo agotado");
}
async function run() {
  let passed = 0;
  for (const item of tests) {
    try {
      await item.body();
      passed += 1;
    } catch (error) {
      const row = document.createElement("li");
      row.textContent = `FALLO — ${item.name}: ${error.message}`;
      document.querySelector("#test-results").append(row);
    }
  }
  const summary = document.querySelector("#test-summary");
  summary.textContent = `${passed}/${tests.length} pruebas aprobadas`;
  document.documentElement.dataset.testStatus = passed === tests.length ? "passed" : "failed";
}

await run();
