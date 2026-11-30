import { ApiRequestError } from "../assets/js/api-client.js";
import { createOwnersController } from "../assets/js/owners-controller.js";
import { createPatientsController } from "../assets/js/patients-controller.js";

const resultsElement = document.querySelector("#test-results");

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function waitFor(predicate, timeoutMs = 1500) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Timed out waiting for async UI condition.");
}

const sampleOwner = Object.freeze({
  id: "11111111-1111-4111-8111-111111111111",
  firstName: "Lucia",
  lastName: "Paredes",
  fullName: "Lucia Paredes",
  documentType: "DNI",
  documentNumber: "45879632",
  phone: "999111222",
  email: "lucia@example.test",
  address: "Av. Primavera 120",
  notificationsAccepted: true,
  status: "ACTIVO"
});

const sampleProfile = Object.freeze({
  id: "22222222-2222-4222-8222-222222222222",
  name: "Milo",
  species: "CANINO",
  breed: "Beagle",
  sex: "MACHO",
  birthDate: "2022-05-14",
  color: "Tricolor",
  microchip: "985141002345678",
  sterilized: false,
  status: "ACTIVO",
  owner: {
    id: sampleOwner.id,
    fullName: "Lucia Paredes",
    documentType: "DNI",
    documentNumber: "45879632",
    phone: "999111222",
    email: "lucia@example.test"
  },
  medicalRecord: {
    id: "33333333-3333-4333-8333-333333333333",
    allergies: "Alergia severa a penicilina",
    medicalAlerts: "Manejo con bozal",
    history: "Control preventivo anual.",
    createdAt: "2026-03-10T14:30:00Z"
  }
});

async function runTests() {
  const passed = [];
  let nextOwnerResponse = null;
  let nextPatientResponse = null;
  const calls = [];

  const client = {
    async requestJson(path, options = {}) {
      calls.push({ path, method: options.method ?? "GET", body: options.body ? JSON.parse(options.body) : null });
      if (path.startsWith("/api/v1/owners?")) {
        return nextOwnerResponse();
      }
      if (path.startsWith("/api/v1/owners/") && options.method === "PUT") {
        return nextOwnerResponse(options);
      }
      if (path.startsWith("/api/v1/patients?")) {
        return nextPatientResponse("search");
      }
      if (path.startsWith("/api/v1/patients/") && (!options.method || options.method === "GET")) {
        return nextPatientResponse("profile");
      }
      if (path.startsWith("/api/v1/patients/") && options.method === "PUT") {
        return nextPatientResponse("update", options);
      }
      throw new Error(`Unexpected path: ${path}`);
    }
  };

  const ownersController = createOwnersController({ document, client });
  const patientsController = createPatientsController({ document, client });

  // 1. RBAC visibility: without OWNER_UPDATE / PATIENT_UPDATE, edit actions are hidden
  ownersController.sessionReady({ authorities: ["OWNER_READ"] });
  patientsController.sessionReady({ authorities: ["PATIENT_READ"] });

  nextOwnerResponse = async () => ({
    content: [sampleOwner],
    page: 0,
    size: 10,
    totalElements: 1,
    totalPages: 1
  });
  document.querySelector("#owners-nav-button").click();
  document.querySelector("#owner-search").value = "Lucia";
  document.querySelector("#owner-search-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await waitFor(() => !document.querySelector("#owners-content").hidden);
  assert(
    document.querySelectorAll('[data-action="edit-owner"]').length === 0,
    "Los botones Editar propietario no deben renderizarse sin OWNER_UPDATE"
  );

  nextPatientResponse = async (kind) => {
    if (kind === "profile") return sampleProfile;
    return { content: [], page: 0, size: 10, totalElements: 0, totalPages: 0 };
  };
  await patientsController.openPatientProfile(sampleProfile.id);
  assert(
    document.querySelector("#patient-profile-edit-button").hidden === true,
    "El botón Editar paciente debe permanecer oculto sin PATIENT_UPDATE"
  );
  passed.push("1. RBAC oculta acciones de edición sin OWNER_UPDATE ni PATIENT_UPDATE");

  // 2. RBAC visibility with OWNER_UPDATE and PATIENT_UPDATE + pre-loading & cancel without saving
  ownersController.sessionReady({ authorities: ["OWNER_READ", "OWNER_UPDATE"] });
  patientsController.sessionReady({ authorities: ["PATIENT_READ", "PATIENT_UPDATE"] });

  document.querySelector("#owners-nav-button").click();
  document.querySelector("#owner-search").value = "Lucia";
  document.querySelector("#owner-search-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await waitFor(() => document.querySelectorAll('[data-action="edit-owner"]').length > 0);

  const editOwnerBtn = document.querySelector('#owners-table-body [data-action="edit-owner"]');
  assert(Boolean(editOwnerBtn), "Debe existir botón Editar propietario con OWNER_UPDATE");
  editOwnerBtn.click();

  const ownerDialog = document.querySelector("#owner-editor-dialog");
  assert(ownerDialog.open === true, "El modal de edición de propietario debe abrirse");
  assert(document.querySelector("#owner-editor-title").textContent === "Editar propietario", "Título del modal debe ser Editar propietario");
  assert(document.querySelector("#save-owner-button").textContent === "Guardar cambios", "Botón debe decir Guardar cambios");
  assert(document.querySelector("#owner-first-name").value === "Lucia", "Debe precargar nombres");
  assert(document.querySelector("#owner-last-name").value === "Paredes", "Debe precargar apellidos");
  assert(document.querySelector("#owner-document-type").value === "DNI", "Debe precargar tipo de documento");
  assert(document.querySelector("#owner-document-number").value === "45879632", "Debe precargar número de documento");
  assert(document.querySelector("#owner-phone").value === "999111222", "Debe precargar teléfono");
  assert(document.querySelector("#owner-email").value === "lucia@example.test", "Debe precargar correo");
  assert(document.querySelector("#owner-address").value === "Av. Primavera 120", "Debe precargar dirección");
  assert(document.querySelector("#owner-notifications").checked === true, "Debe precargar preferencia de notificaciones");

  const callsBeforeOwnerCancel = calls.length;
  document.querySelector("#cancel-owner-button").click();
  assert(ownerDialog.open === false, "Cancelar debe cerrar el modal de propietario");
  assert(calls.length === callsBeforeOwnerCancel, "Cancelar no debe enviar solicitud PUT");
  passed.push("2. Precarga de propietario y cancelación sin guardar");

  // 3. Owner validation, 409 conflict preserving input, duplicate phone confirmation, and success update
  editOwnerBtn.click();
  document.querySelector("#owner-first-name").value = "";
  document.querySelector("#owner-editor-form").dispatchEvent(new Event("submit", { cancelable: true }));
  assert(!document.querySelector("#owner-form-validation").hidden, "Debe mostrar error de validación cuando faltan campos");
  assert(document.querySelector("#owner-first-name").getAttribute("aria-invalid") === "true", "Debe marcar aria-invalid");

  document.querySelector("#owner-first-name").value = "Lucia Elena <img src=x onerror=alert(1)>";
  document.querySelector("#owner-phone").value = "988777666";

  // Simulate 409 document conflict preserving inputs
  nextOwnerResponse = async () => {
    throw new ApiRequestError({
      status: 409,
      code: "OWNER_DOCUMENT_ALREADY_EXISTS",
      message: "Ya existe otro propietario con ese documento en esta clínica."
    });
  };
  document.querySelector("#owner-editor-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await waitFor(() => !document.querySelector("#owner-form-error").hidden);
  assert(ownerDialog.open === true, "El modal debe permanecer abierto ante conflicto 409");
  assert(
    document.querySelector("#owner-first-name").value === "Lucia Elena <img src=x onerror=alert(1)>",
    "El valor editado debe preservarse tras un error"
  );

  // Simulate duplicate phone 409 -> window.confirm -> confirmPhoneDuplicate: true -> success
  let ownerPutCount = 0;
  window.confirm = () => true;
  nextOwnerResponse = async (options) => {
    if (!options) {
      return {
        content: [{
          ...sampleOwner,
          firstName: "Lucia Elena <img src=x onerror=alert(1)>",
          fullName: "Lucia Elena <img src=x onerror=alert(1)> Paredes",
          phone: "988777666"
        }],
        page: 0,
        size: 10,
        totalElements: 1,
        totalPages: 1
      };
    }
    ownerPutCount += 1;
    const payload = JSON.parse(options.body);
    if (!payload.confirmPhoneDuplicate) {
      throw new ApiRequestError({
        status: 409,
        code: "OWNER_PHONE_ALREADY_EXISTS",
        message: "El teléfono ya está asociado a otro propietario."
      });
    }
    return {
      ...sampleOwner,
      firstName: payload.firstName,
      fullName: `${payload.firstName} ${payload.lastName}`,
      phone: payload.phone
    };
  };

  document.querySelector("#owner-editor-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await waitFor(() => ownerDialog.open === false);
  assert(ownerPutCount === 2, "Debe reenviar PUT con confirmPhoneDuplicate=true");
  assert(!document.querySelector("#owner-notice").hidden, "Debe mostrar aviso de éxito de propietario");
  assert(
    document.querySelector("#owners-table-body").querySelectorAll("img").length === 0,
    "No debe inyectar HTML hostil en la tabla de propietarios"
  );
  passed.push("3. Validación, conflicto 409 preservando valores, confirmación de teléfono duplicado y actualización exitosa de propietario");

  // 4. Patient edit: pre-load, cancel, 409 microchip conflict preserving values, and successful PUT refreshing profile
  nextPatientResponse = async (kind) => {
    if (kind === "profile") return sampleProfile;
    return { content: [], page: 0, size: 10, totalElements: 0, totalPages: 0 };
  };
  await patientsController.openPatientProfile(sampleProfile.id);
  const editPatientBtn = document.querySelector("#patient-profile-edit-button");
  assert(editPatientBtn.hidden === false, "El botón Editar paciente debe mostrarse con PATIENT_UPDATE");

  editPatientBtn.click();
  const patientDialog = document.querySelector("#patient-editor-dialog");
  assert(patientDialog.open === true, "El modal de edición de paciente debe abrirse");
  assert(document.querySelector("#patient-editor-title").textContent === "Editar paciente", "Título debe ser Editar paciente");
  assert(document.querySelector("#save-patient-button").textContent === "Guardar cambios", "Botón debe decir Guardar cambios");
  assert(document.querySelector("#patient-owner-id").value === sampleOwner.id, "Debe precargar ownerId actual");
  assert(document.querySelector("#patient-name").value === "Milo", "Debe precargar nombre del paciente");
  assert(document.querySelector("#patient-species").value === "CANINO", "Debe precargar especie");
  assert(document.querySelector("#patient-breed").value === "Beagle", "Debe precargar raza");
  assert(document.querySelector("#patient-sex").value === "MACHO", "Debe precargar sexo");
  assert(document.querySelector("#patient-birth-date").value === "2022-05-14", "Debe precargar fecha de nacimiento");
  assert(document.querySelector("#patient-color").value === "Tricolor", "Debe precargar color");
  assert(document.querySelector("#patient-microchip").value === "985141002345678", "Debe precargar microchip");
  assert(document.querySelector("#patient-sterilized").checked === false, "Debe precargar esterilizado");

  // Cancel without saving
  const callsBeforePatientCancel = calls.length;
  document.querySelector("#cancel-patient-button").click();
  assert(patientDialog.open === false, "Cancelar debe cerrar el modal de paciente");
  assert(calls.length === callsBeforePatientCancel, "Cancelar paciente no debe enviar PUT");

  // Reopen, trigger 409 microchip conflict preserving input, then succeed
  editPatientBtn.click();
  document.querySelector("#patient-name").value = "Milo Editado";
  document.querySelector("#patient-color").value = "Bicolor <script>alert(1)</script>";
  document.querySelector("#patient-sterilized").checked = true;

  nextPatientResponse = async (kind) => {
    if (kind === "update") {
      throw new ApiRequestError({
        status: 409,
        code: "PATIENT_MICROCHIP_ALREADY_EXISTS",
        message: "Ya existe otro paciente con ese microchip en esta clínica."
      });
    }
    return sampleProfile;
  };

  document.querySelector("#patient-editor-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await waitFor(() => !document.querySelector("#patient-form-error").hidden);
  assert(patientDialog.open === true, "El modal de paciente debe permanecer abierto tras conflicto 409");
  assert(document.querySelector("#patient-name").value === "Milo Editado", "El nombre editado debe preservarse");

  nextPatientResponse = async (kind, options) => {
    if (kind === "update") {
      const payload = JSON.parse(options.body);
      return {
        id: sampleProfile.id,
        ownerId: payload.ownerId,
        name: payload.name,
        species: payload.species,
        breed: payload.breed,
        sex: payload.sex,
        birthDate: payload.birthDate,
        color: payload.color,
        microchip: payload.microchip,
        sterilized: payload.sterilized,
        status: "ACTIVO"
      };
    }
    if (kind === "profile") {
      return {
        ...sampleProfile,
        name: "Milo Editado",
        color: "Bicolor <script>alert(1)</script>",
        sterilized: true
      };
    }
    return { content: [], page: 0, size: 10, totalElements: 0, totalPages: 0 };
  };

  document.querySelector("#patient-editor-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await waitFor(() => patientDialog.open === false);
  await waitFor(() => document.querySelector("#patient-profile-title").textContent === "Milo Editado");
  assert(!document.querySelector("#patient-profile-notice").hidden, "Debe mostrar confirmación visual en el perfil del paciente");
  assert(document.querySelector("#patient-profile-sterilized").textContent === "Sí", "El perfil debe reflejar esterilizado = Sí");
  assert(
    document.querySelector("#patient-profile-color").textContent === "Bicolor <script>alert(1)</script>",
    "El texto hostil debe mostrarse como texto literal"
  );
  assert(
    document.querySelector("#patient-profile-view").querySelectorAll("script").length === 0,
    "No debe ejecutar ni insertar etiquetas script en el perfil"
  );
  passed.push("4. Precarga, cancelación, conflicto 409 y actualización exitosa del paciente en perfil clínico");

  nextOwnerResponse = async () => ({
    content: [sampleOwner, { ...sampleOwner, id: "other-owner", phone: null, email: null, documentNumber: null }],
    page: 0, size: 10, totalElements: 23, totalPages: 3
  });
  document.querySelector("#owner-search").value = "Lucia";
  document.querySelector("#owner-search-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await waitFor(() => document.querySelector("#owners-summary-total").textContent === "23");
  assert(document.querySelector("#owners-summary-phone").textContent === "1", "Teléfonos debe contar solo la página recibida");
  assert(document.querySelector("#owners-summary-email").textContent === "1", "Correos debe omitir valores nulos");
  assert(document.querySelector("#owners-summary-document").textContent === "1", "Documentos debe omitir valores nulos");
  assert(!document.querySelector("#owners-overview").hidden, "El resumen debe mostrarse tras buscar");
  assert(document.querySelectorAll("#owners-cards .pc-owner-avatar").length === 2, "Las fichas móviles deben incluir iniciales");
  ownersController.sessionEnded();
  assert(document.querySelector("#owners-overview").hidden, "Cerrar sesión debe ocultar el resumen");
  passed.push("5. Resumen distingue total filtrado de contactos en página y se limpia al cerrar sesión");

  ownersController.sessionReady({ authorities: ["OWNER_READ"] });
  nextOwnerResponse = async () => ({ content: [sampleOwner], page: 0, size: 6, totalElements: 8, totalPages: 2 });
  document.querySelector("#owners-nav-button").click();
  await waitFor(() => !document.querySelector("#owners-content").hidden);
  document.querySelector("#owner-search").value = "";
  document.querySelector("#owner-search-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await waitFor(() => !document.querySelector("#owners-content").hidden);
  let params = new URL(calls.at(-1).path, "http://test.local").searchParams;
  assert(params.get("query") === "" && params.get("size") === "6", "Buscar vacío debe solicitar todos con tamaño 6");
  nextOwnerResponse = async () => ({ content: [sampleOwner], page: 1, size: 6, totalElements: 8, totalPages: 2 });
  document.querySelector("#owners-next-page").click();
  await waitFor(() => document.querySelector("#owners-page-status").textContent.includes("Página 2 de"));
  params = new URL(calls.at(-1).path, "http://test.local").searchParams;
  assert(params.get("page") === "1" && params.get("query") === "", "Siguiente debe conservar la búsqueda vacía");
  const beforeInvalid = calls.length;
  document.querySelector("#owner-search").value = " x ";
  document.querySelector("#owner-search-form").dispatchEvent(new Event("submit", { cancelable: true }));
  assert(calls.length === beforeInvalid, "Un carácter no debe enviar HTTP");
  assert(document.querySelector("#owner-search").getAttribute("aria-invalid") === "true", "Validación debe ser accesible");
  document.querySelector("#owner-search").value = "  ";
  nextOwnerResponse = async () => ({ content: [sampleOwner], page: 0, size: 6, totalElements: 1, totalPages: 1 });
  document.querySelector("#owner-search-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await waitFor(() => calls.length > beforeInvalid && !document.querySelector("#owners-content").hidden);
  assert(document.querySelector("#owner-search").checkValidity(), "Vaciar debe recuperar la validez tras un error");
  passed.push("6. Búsqueda vacía explícita, paginación de seis y rechazo de un carácter");

  // 7. Selección en tabla y teclado sincroniza detalle lateral y aria-selected
  const ownerRow = document.querySelector("#owners-table-body tr");
  assert(Boolean(ownerRow), "Debe existir al menos una fila en la tabla de propietarios");
  assert(ownerRow.getAttribute("aria-selected") === "false", "Fila debe iniciar deseleccionada");
  assert(!document.querySelector("#owners-detail-placeholder").hidden, "Placeholder de detalle debe estar visible inicialmente");
  assert(document.querySelector("#owners-detail-card").hidden, "Ficha de detalle debe estar oculta");

  // Click on row
  ownerRow.click();
  assert(ownerRow.getAttribute("aria-selected") === "true", "Fila debe marcar aria-selected=true al seleccionarse");
  assert(ownerRow.classList.contains("is-selected"), "Fila debe tener clase is-selected");
  assert(document.querySelector("#owners-detail-placeholder").hidden, "Placeholder debe ocultarse al seleccionar");
  assert(!document.querySelector("#owners-detail-card").hidden, "Ficha de detalle debe mostrarse");
  assert(document.querySelector("#owners-detail-name").textContent === "Lucia Paredes", "Debe mostrar nombre del propietario en detalle");
  assert(document.querySelector("#owners-detail-phone").textContent === "999111222", "Debe mostrar teléfono en detalle");
  assert(document.querySelector("#owners-detail-email").textContent === "lucia@example.test", "Debe mostrar correo en detalle");

  // Selection via keyboard (Enter/Space on row)
  ownerRow.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  assert(ownersController.hasSelectedOwner(), "Debe mantener propietario seleccionado vía teclado");

  // Clear search clears selection and restores placeholder
  document.querySelector("#clear-owner-search")?.click?.() ?? ownersController.clearSelection();
  assert(!document.querySelector("#owners-detail-placeholder").hidden, "Limpiar debe restaurar placeholder de detalle");
  assert(document.querySelector("#owners-detail-card").hidden, "Limpiar debe ocultar ficha de detalle");
  passed.push("7. Selección de propietario en tabla y teclado sincroniza detalle lateral y aria-selected");

  // 8. Fichas móviles disponen de botón nativo de selección accesible separado de editar
  nextOwnerResponse = async () => ({ content: [sampleOwner], page: 0, size: 6, totalElements: 1, totalPages: 1 });
  document.querySelector("#owner-search").value = "";
  document.querySelector("#owner-search-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await waitFor(() => !document.querySelector("#owners-content").hidden);

  const mobileSelectBtn = document.querySelector("#owners-cards .pc-owner-select-button");
  assert(Boolean(mobileSelectBtn), "Ficha móvil debe tener botón nativo pc-owner-select-button");
  assert(mobileSelectBtn.getAttribute("aria-label").includes("Lucia Paredes"), "Botón de selección debe tener aria-label descriptivo");

  mobileSelectBtn.click();
  assert(ownersController.hasSelectedOwner(), "Clic en botón móvil debe seleccionar el propietario");
  assert(!document.querySelector("#owners-detail-card").hidden, "Detalle debe mostrarse tras selección móvil");

  const mobileCard = document.querySelector("#owners-cards .pc-owner-card");
  assert(mobileCard.classList.contains("is-selected"), "Tarjeta móvil debe reflejar is-selected");
  passed.push("8. Fichas móviles disponen de botón nativo de selección accesible separado de editar");

  // 9. Cambio de sesión descarta respuestas HTTP tardías y evita repoblación
  let delayedResolve = null;
  nextOwnerResponse = () => new Promise((resolve) => {
    delayedResolve = resolve;
  });

  // Lanzar búsqueda que quedará demorada
  document.querySelector("#owner-search").value = "Demorado";
  document.querySelector("#owner-search-form").dispatchEvent(new Event("submit", { cancelable: true }));

  // Cambiar identidad o reiniciar sesión inmediatamente antes de que responda
  ownersController.sessionReady({ authorities: ["OWNER_READ"] });

  assert(document.querySelector("#owners-content").hidden, "Contenido debe quedar oculto tras nueva sesión");
  assert(document.querySelector("#owners-detail-card").hidden, "Detalle debe quedar oculto tras nueva sesión");

  // Resolver la solicitud demorada de la sesión anterior
  if (delayedResolve) {
    delayedResolve({
      content: [{ ...sampleOwner, firstName: "Fantasma", lastName: "Tardío" }],
      page: 0,
      size: 6,
      totalElements: 1,
      totalPages: 1
    });
  }
  // Esperar un tick para asegurar que cualquier promesa pendiente se procese
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert(document.querySelector("#owners-content").hidden, "Respuesta tardía no debe repoblar la interfaz de la nueva sesión");
  assert(document.querySelectorAll("#owners-table-body tr").length === 0, "No debe renderizar filas de la sesión anterior");
  passed.push("9. Cambio de sesión descarta respuestas HTTP tardías y evita repoblación");

  // 10. Visibilidad inicial de métricas (con '—') y comportamiento del aviso contextual
  nextOwnerResponse = async () => ({ content: [], page: 0, size: 6, totalElements: 0, totalPages: 0 });
  ownersController.sessionReady({ authorities: ["OWNER_READ", "OWNER_CREATE", "OWNER_UPDATE"] });
  const overviewEl = document.querySelector("#owners-overview");
  const hintEl = document.querySelector("#owners-selection-hint");
  assert(!overviewEl.hidden, "Métricas deben ser visibles desde el estado inicial con permiso OWNER_READ");
  assert(document.querySelector("#owners-summary-total").textContent === "—", "Total inicial debe ser '—'");
  assert(document.querySelector("#owners-summary-phone").textContent === "—", "Teléfono inicial debe ser '—'");
  assert(document.querySelector("#owners-summary-email").textContent === "—", "Email inicial debe ser '—'");
  assert(document.querySelector("#owners-summary-document").textContent === "—", "Documento inicial debe ser '—'");
  assert(hintEl.hidden === true, "Aviso contextual debe iniciar oculto");

  // Activar aviso mediante openActiveContact() sin selección
  ownersController.openActiveContact();
  assert(hintEl.hidden === false, "openActiveContact sin selección debe hacer visible el aviso contextual");
  await waitFor(() => document.querySelector("#owners-loading").hidden);

  // Al seleccionar un propietario, el aviso debe ocultarse
  nextOwnerResponse = async () => ({ content: [sampleOwner], page: 0, size: 6, totalElements: 1, totalPages: 1 });
  document.querySelector("#owner-search").value = "";
  document.querySelector("#owner-search-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await waitFor(() => !document.querySelector("#owners-content").hidden);
  assert(document.querySelector("#owners-summary-total").textContent === "1", "Buscar debe actualizar las métricas");

  // Clic en fila para seleccionar
  document.querySelector("#owners-table-body tr").click();
  assert(hintEl.hidden === true, "Seleccionar un propietario debe ocultar el aviso contextual");

  // Limpiar restablece métricas a '—' pero las mantiene visibles
  document.querySelector("#clear-owner-search").click();
  assert(!overviewEl.hidden, "Limpiar debe mantener visibles las métricas");
  assert(document.querySelector("#owners-summary-total").textContent === "—", "Limpiar debe restablecer las métricas a '—'");
  assert(hintEl.hidden === true, "Limpiar debe mantener oculto el aviso contextual");
  passed.push("10. Visibilidad inicial de métricas en '—', actualización en búsqueda, restablecimiento en limpiar y aviso contextual controlado");

  // 11. Cerrar y reabrir formulario con una operación pendiente y recuperación del botón Guardar
  let pendingSaveResolve = null;
  nextOwnerResponse = () => new Promise((resolve) => {
    pendingSaveResolve = resolve;
  });

  const saveBtn = document.querySelector("#save-owner-button");
  const cancelBtn = document.querySelector("#cancel-owner-button");

  document.querySelector("#new-owner-button").click();
  assert(ownerDialog.open === true, "El modal de creación debe abrirse");
  assert(saveBtn.disabled === false, "Botón Guardar debe estar habilitado al abrir");

  document.querySelector("#owner-first-name").value = "Operación";
  document.querySelector("#owner-last-name").value = "Pendiente";
  document.querySelector("#owner-document-number").value = "12345678";
  document.querySelector("#owner-phone").value = "999888111";
  document.querySelector("#owner-editor-form").dispatchEvent(new Event("submit", { cancelable: true }));
  assert(saveBtn.disabled === true, "Botón Guardar debe deshabilitarse durante el envío");

  // Cancelar/cerrar modal mientras la petición sigue pendiente
  cancelBtn.click();
  assert(ownerDialog.open === false, "Cerrar modal debe cerrar el diálogo");
  assert(saveBtn.disabled === false, "Cerrar modal debe rehabilitar el botón Guardar");

  // Reabrir formulario para otra acción
  document.querySelector("#new-owner-button").click();
  assert(ownerDialog.open === true, "Reabrir modal debe abrir un nuevo diálogo limpio");
  assert(saveBtn.disabled === false, "Nuevo diálogo debe tener botón Guardar habilitado");
  assert(document.querySelector("#owner-first-name").value === "", "Nuevo diálogo debe tener campos limpios");

  // Resolver la petición pendiente de la apertura anterior
  if (pendingSaveResolve) {
    pendingSaveResolve({
      id: "old-request-id",
      firstName: "Fantasma",
      lastName: "Antiguo"
    });
  }
  await new Promise((resolve) => setTimeout(resolve, 50));

  // El diálogo actual NO debe cerrarse por la respuesta de la apertura anterior
  assert(ownerDialog.open === true, "Respuesta antigua no debe cerrar el nuevo diálogo abierto");
  assert(saveBtn.disabled === false, "Botón Guardar debe seguir habilitado en el diálogo actual");
  cancelBtn.click();
  passed.push("11. Cerrar y reabrir formulario con operación pendiente no altera el nuevo formulario y recupera el botón Guardar");

  // 12. Guardado exitoso y fallido después de cambiar de sesión
  let sessionSaveResolve = null;
  let sessionSaveReject = null;

  // Caso 1: Éxito tardío tras cambiar de sesión
  nextOwnerResponse = () => new Promise((resolve, reject) => {
    sessionSaveResolve = resolve;
    sessionSaveReject = reject;
  });

  document.querySelector("#new-owner-button").click();
  document.querySelector("#owner-first-name").value = "Sesión";
  document.querySelector("#owner-last-name").value = "Anterior";
  document.querySelector("#owner-document-number").value = "23456789";
  document.querySelector("#owner-phone").value = "999888222";
  document.querySelector("#owner-editor-form").dispatchEvent(new Event("submit", { cancelable: true }));
  assert(saveBtn.disabled === true, "Guardar debe estar deshabilitado durante el envío");

  // Cambiar de sesión mientras está en vuelo
  ownersController.sessionReady({ authorities: ["OWNER_READ"] });
  assert(saveBtn.disabled === false, "Cambiar de sesión debe restablecer el botón Guardar");
  assert(ownerDialog.open === false, "Cambiar de sesión debe cerrar cualquier diálogo");

  // Responder con éxito tardío
  if (sessionSaveResolve) {
    sessionSaveResolve({
      id: "stale-session-id",
      firstName: "Sesión",
      lastName: "Anterior"
    });
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert(document.querySelector("#owner-notice").hidden === true, "Éxito de sesión anterior no debe mostrar notificación");

  // Caso 2: Fallo tardío tras cambiar de sesión
  ownersController.sessionReady({ authorities: ["OWNER_READ", "OWNER_CREATE"] });
  nextOwnerResponse = () => new Promise((resolve, reject) => {
    sessionSaveReject = reject;
  });
  document.querySelector("#new-owner-button").click();
  document.querySelector("#owner-first-name").value = "Fallo";
  document.querySelector("#owner-last-name").value = "Tardío";
  document.querySelector("#owner-document-number").value = "34567890";
  document.querySelector("#owner-phone").value = "999888333";
  document.querySelector("#owner-editor-form").dispatchEvent(new Event("submit", { cancelable: true }));

  ownersController.sessionEnded();
  assert(saveBtn.disabled === false, "sessionEnded debe restablecer el botón Guardar");

  // Responder con error tardío
  if (sessionSaveReject) {
    sessionSaveReject(new ApiRequestError({
      status: 400,
      code: "VALIDATION_FAILED",
      message: "Error de sesión anterior"
    }));
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert(document.querySelector("#owner-form-error").hidden === true, "Fallo tardío no debe mostrar error en formulario");
  passed.push("12. Guardado exitoso y fallido después de cambiar de sesión no afectan la nueva sesión");

  // 13. Confirmación de teléfono duplicado de una sesión anterior descartada sin invocar window.confirm
  let duplicatePhoneReject = null;
  ownersController.sessionReady({ authorities: ["OWNER_READ", "OWNER_CREATE"] });
  nextOwnerResponse = () => new Promise((resolve, reject) => {
    duplicatePhoneReject = reject;
  });

  document.querySelector("#new-owner-button").click();
  document.querySelector("#owner-first-name").value = "Duplicado";
  document.querySelector("#owner-last-name").value = "Teléfono";
  document.querySelector("#owner-document-number").value = "45678901";
  document.querySelector("#owner-phone").value = "999888777";
  document.querySelector("#owner-editor-form").dispatchEvent(new Event("submit", { cancelable: true }));

  // Cambiar de sesión antes de que responda el conflicto 409
  ownersController.sessionReady({ authorities: ["OWNER_READ"] });

  let confirmCalled = false;
  window.confirm = () => {
    confirmCalled = true;
    return true;
  };

  if (duplicatePhoneReject) {
    duplicatePhoneReject(new ApiRequestError({
      status: 409,
      code: "OWNER_PHONE_ALREADY_EXISTS",
      message: "Ya existe un teléfono igual en la clínica."
    }));
  }
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert(confirmCalled === false, "Confirmación de teléfono duplicado de una sesión anterior no debe ser invocada");
  assert(ownerDialog.open === false, "Diálogo debe permanecer cerrado");
  passed.push("13. Confirmación de teléfono duplicado de una sesión anterior descartada sin invocar window.confirm");

  window.__PETCARE_TEST_RESULTS__ = {
    passed: passed.length,
    failed: 0,
    details: passed
  };
  resultsElement.textContent = `PASS (${passed.length}/${passed.length})\n${passed.join("\n")}`;
}

runTests().catch((error) => {
  window.__PETCARE_TEST_RESULTS__ = {
    passed: 0,
    failed: 1,
    error: error.message
  };
  resultsElement.textContent = `FAIL: ${error.message}\n${error.stack ?? ""}`;
});
