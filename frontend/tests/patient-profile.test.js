import { ApiRequestError } from "../assets/js/api-client.js";
import { createPatientsController } from "../assets/js/patients-controller.js";

const PATIENT_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const OWNER_ID = "bbbbbbbb-2222-4222-8222-222222222222";
const RECORD_ID = "cccccccc-3333-4333-8333-333333333333";
const tests = [];

test("sin PATIENT_READ oculta la acción Ver perfil y bloquea openPatientProfile con estado forbidden", async () => {
  const calls = [];
  const client = {
    requestJson: async (url) => {
      calls.push(url);
      return {};
    }
  };
  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["DASHBOARD_VIEW"] });

  await controller.openPatientProfile(PATIENT_ID);
  assert(!document.querySelector("#patient-profile-view").hidden, "Debe abrir #patient-profile-view");
  assert(!document.querySelector("#patient-profile-forbidden").hidden, "Debe mostrar #patient-profile-forbidden");
  assert(document.querySelector("#patient-profile-content").hidden, "El contenido del perfil debe estar oculto");
  equal(calls.length, 0);
});

test("Ver perfil usa el id de GET /api/v1/patients, renderiza datos con textContent, banner condicional de alertas y regresa a la búsqueda conservando filtros y página", async () => {
  const calls = [];
  const client = {
    requestJson: async (url) => {
      calls.push(url);
      if (url.startsWith("/api/v1/patients?")) {
        return {
          content: [
            {
              id: PATIENT_ID,
              name: "Luna <script>window.__xss=1</script>",
              species: "CANINO",
              breed: "Mestizo",
              sex: "HEMBRA",
              microchip: "985112000123456",
              status: "ACTIVO",
              ownerId: OWNER_ID,
              ownerFullName: "Valeria Quispe <b>Hostil</b>",
              ownerDocumentType: "DNI",
              ownerDocumentNumber: "44881234"
            }
          ],
          page: 1,
          size: 10,
          totalElements: 15,
          totalPages: 2,
          sortBy: "name",
          direction: "asc"
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna <script>window.__xss=1</script>",
          species: "CANINO",
          breed: "Mestizo",
          sex: "HEMBRA",
          birthDate: "2023-05-14",
          color: "Blanco y café",
          microchip: "985112000123456",
          sterilized: true,
          status: "ACTIVO",
          createdAt: "2026-04-01T10:00:00Z",
          owner: {
            id: OWNER_ID,
            fullName: "Valeria Quispe <b>Hostil</b>",
            documentType: "DNI",
            documentNumber: "44881234",
            phone: "999111222",
            email: "valeria@petcare.pe"
          },
          medicalRecord: {
            id: RECORD_ID,
            allergies: "Alergia a penicilina <img src=x onerror=alert(1)>",
            medicalAlerts: "Paciente braquicéfalo",
            history: "Control inicial preventivo sin hallazgos agudos.",
            createdAt: "2026-04-01T10:00:00Z"
          }
        };
      }
      throw new Error(`Ruta no esperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ"] });
  document.querySelector("#patients-nav-button").click();

  document.querySelector("#patient-search-query").value = "Luna";
  document.querySelector("#patient-species-filter").value = "CANINO";
  document.querySelector("#patient-status-filter").value = "ACTIVO";

  document.querySelector("#patient-search-form").dispatchEvent(new SubmitEvent("submit", { cancelable: true }));
  await flushPromises();

  const actionButton = document.querySelector("#patients-table-body button[data-action='view-patient-profile']");
  assert(Boolean(actionButton), "El listado debe renderizar botón Ver perfil con data-action=view-patient-profile");
  equal(actionButton.dataset.patientId, PATIENT_ID);
  equal(actionButton.textContent.trim(), "Ver perfil");

  actionButton.click();
  await flushPromises();

  equal(calls.length, 2);
  equal(calls[1], `/api/v1/patients/${PATIENT_ID}`);
  assert(document.querySelector("#patients-view").hidden, "La vista de búsqueda debe ocultarse al abrir el perfil");
  assert(!document.querySelector("#patient-profile-view").hidden, "La vista #patient-profile-view debe mostrarse");
  assert(!document.querySelector("#patient-profile-content").hidden, "Debe mostrar #patient-profile-content");

  equal(document.querySelector("#patient-profile-title").textContent, "Luna <script>window.__xss=1</script>");
  equal(document.querySelectorAll("#patient-profile-view script").length, 0);
  assert(!document.querySelector("#patient-profile-medical-alerts-banner").hidden, "El banner de alertas debe mostrarse cuando existen alergias o alertas reales");
  assert(document.querySelector("#patient-profile-no-alerts").hidden, "El aviso sin alertas debe ocultarse cuando existen alertas");
  assert(document.querySelector("#patient-profile-allergies-value").textContent.includes("Alergia a penicilina <img src=x onerror=alert(1)>"));
  assert(document.querySelector("#patient-profile-alerts-value").textContent.includes("Paciente braquicéfalo"));
  assert(document.querySelector("#patient-profile-identification").textContent.includes("985112000123456"));
  assert(document.querySelector("#patient-profile-owner").textContent.includes("Valeria Quispe <b>Hostil</b>"));
  assert(document.querySelector("#patient-profile-owner").textContent.includes("valeria@petcare.pe"));
  assert(document.querySelector("#patient-profile-record-history").textContent.includes("Control inicial preventivo"));

  assert(document.querySelector("#patient-profile-new-consultation-button").hidden, "Nueva consulta debe permanecer oculto en Sprint 1");
  assert(document.querySelector("#patient-profile-new-consultation-button").disabled, "Nueva consulta debe permanecer deshabilitado en Sprint 1");
  assert(document.querySelector("#patient-profile-new-appointment-button").hidden, "Agendar cita debe permanecer oculto en Sprint 1");
  assert(document.querySelector("#patient-profile-new-appointment-button").disabled, "Agendar cita debe permanecer deshabilitado en Sprint 1");

  document.querySelector("#patient-profile-back-button").click();
  assert(document.querySelector("#patient-profile-view").hidden, "El perfil debe ocultarse al volver a resultados");
  assert(!document.querySelector("#patients-view").hidden, "Debe restaurar #patients-view");
  assert(!document.querySelector("#patients-content").hidden, "Debe conservar los resultados ya cargados");
  equal(document.querySelector("#patient-search-query").value, "Luna");
  equal(document.querySelector("#patient-species-filter").value, "CANINO");
  equal(document.querySelector("#patient-status-filter").value, "ACTIVO");
  assert(document.querySelector("#patients-page-status").textContent.includes("Página 2 de 2"), "Debe conservar la página activa");
  equal(calls.length, 2);
});

test("oculta banner de alertas cuando no existen alergias ni alertas médicas y soporta estados 404 y 500 con reintento", async () => {
  let attempt = 0;
  const client = {
    requestJson: async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new ApiRequestError({
          kind: "HTTP",
          status: 404,
          code: "RESOURCE_NOT_FOUND",
          message: "No se encontró el paciente solicitado."
        });
      }
      if (attempt === 2) {
        throw new ApiRequestError({
          kind: "HTTP",
          status: 500,
          code: "INTERNAL_ERROR",
          message: "Error temporal al cargar perfil clínico."
        });
      }
      return {
        id: PATIENT_ID,
        name: "Milo",
        species: "FELINO",
        breed: null,
        sex: "MACHO",
        birthDate: null,
        color: null,
        microchip: null,
        sterilized: false,
        status: "ACTIVO",
        createdAt: "2026-04-02T10:00:00Z",
        owner: {
          id: OWNER_ID,
          fullName: "Carlos Rojas",
          documentType: "DNI",
          documentNumber: "70112233",
          phone: "988777666",
          email: null
        },
        medicalRecord: {
          id: RECORD_ID,
          allergies: null,
          medicalAlerts: null,
          history: null,
          createdAt: "2026-04-02T10:00:00Z"
        }
      };
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ"] });

  await controller.openPatientProfile(PATIENT_ID);
  assert(!document.querySelector("#patient-profile-not-found").hidden, "Con 404 debe mostrar #patient-profile-not-found");
  assert(document.querySelector("#patient-profile-not-found-message").textContent.includes("No se encontró el paciente solicitado."));

  await controller.openPatientProfile(PATIENT_ID);
  assert(!document.querySelector("#patient-profile-error").hidden, "Con 500 debe mostrar #patient-profile-error");
  assert(document.querySelector("#patient-profile-error-message").textContent.includes("Error temporal"));

  document.querySelector("#retry-patient-profile").click();
  await flushPromises();

  assert(!document.querySelector("#patient-profile-content").hidden, "Tras reintentar con éxito debe mostrar #patient-profile-content");
  assert(document.querySelector("#patient-profile-medical-alerts-banner").hidden, "Sin alergias ni alertas médicas debe ocultar el banner de alertas");
  assert(!document.querySelector("#patient-profile-no-alerts").hidden, "Sin alergias ni alertas debe mostrar #patient-profile-no-alerts");
});

test("con CONSULTATION_READ consulta y renderiza los diagnósticos en la historia del paciente", async () => {
  const calls = [];
  const client = {
    requestJson: async (url) => {
      calls.push(url);
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna",
          species: "CANINO",
          breed: "Mestizo",
          sex: "HEMBRA",
          birthDate: "2023-05-14",
          color: "Blanco",
          microchip: "985112000123456",
          sterilized: true,
          status: "ACTIVO",
          createdAt: "2026-04-01T10:00:00Z",
          owner: { id: OWNER_ID, fullName: "Valeria Quispe", documentType: "DNI", documentNumber: "44881234", phone: "999111222", email: "valeria@test.pe" },
          medicalRecord: { id: RECORD_ID, allergies: null, medicalAlerts: null, history: "Control general", createdAt: "2026-04-01T10:00:00Z" }
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/diagnoses`) {
        return [
          {
            id: "d1111111-1111-4111-8111-111111111111",
            consultationId: "c1111111-1111-4111-8111-111111111111",
            consultationStartedAt: "2026-10-25T10:00:00Z",
            description: "Gastroenteritis aguda presuntiva",
            diagnosisType: "PRESUNTIVO",
            code: "K52.9",
            notes: "Coproparasitoscópico pendiente"
          },
          {
            id: "d2222222-2222-4222-8222-222222222222",
            consultationId: "c1111111-1111-4111-8111-111111111111",
            consultationStartedAt: "2026-10-25T10:00:00Z",
            description: "Deshidratación grado I",
            diagnosisType: "DEFINITIVO",
            code: null,
            notes: null
          }
        ];
      }
      throw new Error(`Ruta no esperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  assert(calls.includes(`/api/v1/patients/${PATIENT_ID}/diagnoses`), "Debe consultar /diagnoses del paciente con CONSULTATION_READ");
  const list = document.querySelector("#patient-profile-diagnoses-list");
  assert(list && !list.hidden, "El contenedor de diagnósticos debe estar visible");
  equal(list.children.length, 2);
  assert(document.querySelector("#patient-profile-consultations-empty").hidden, "El empty-state de consultas debe ocultarse al haber diagnósticos");
  assert(list.textContent.includes("Gastroenteritis aguda presuntiva"), "Debe mostrar descripción del diagnóstico 1");
  assert(list.textContent.includes("PRESUNTIVO"), "Debe mostrar tipo presuntivo");
  assert(list.textContent.includes("K52.9"), "Debe mostrar código de diagnóstico");
  assert(list.textContent.includes("Deshidratación grado I"), "Debe mostrar descripción del diagnóstico 2");
  assert(list.textContent.includes("DEFINITIVO"), "Debe mostrar tipo definitivo");
});

test("sin CONSULTATION_READ no consulta diagnósticos y muestra aviso de permiso insuficiente", async () => {
  const calls = [];
  const client = {
    requestJson: async (url) => {
      calls.push(url);
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna",
          species: "CANINO",
          breed: "Mestizo",
          sex: "HEMBRA",
          birthDate: "2023-05-14",
          color: "Blanco",
          microchip: "985112000123456",
          sterilized: true,
          status: "ACTIVO",
          createdAt: "2026-04-01T10:00:00Z",
          owner: { id: OWNER_ID, fullName: "Valeria Quispe", documentType: "DNI", documentNumber: "44881234", phone: "999111222", email: "valeria@test.pe" },
          medicalRecord: { id: RECORD_ID, allergies: null, medicalAlerts: null, history: "Control general", createdAt: "2026-04-01T10:00:00Z" }
        };
      }
      throw new Error(`Ruta no esperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ"] });

  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  assert(!calls.includes(`/api/v1/patients/${PATIENT_ID}/diagnoses`), "No debe llamar al endpoint de diagnósticos sin CONSULTATION_READ");
  const empty = document.querySelector("#patient-profile-consultations-empty");
  assert(!empty.hidden, "El empty-state debe permanecer visible");
  assert(empty.textContent.includes("CONSULTATION_READ"), "Debe indicar que requiere CONSULTATION_READ");
});

test("respuesta lenta de diagnósticos de paciente A tras abrir paciente B no altera el perfil B ni muestra datos de A", async () => {
  const PATIENT_A = "11111111-aaaa-4111-8111-111111111111";
  const PATIENT_B = "22222222-bbbb-4222-8222-222222222222";

  let resolveDiagA;
  const diagAPromise = new Promise((resolve) => { resolveDiagA = resolve; });

  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_A}`) {
        return {
          id: PATIENT_A,
          name: "Paciente A",
          species: "CANINO",
          status: "ACTIVO",
          owner: { fullName: "Dueño A" },
          medicalRecord: { id: "rec-a", history: "Historia A" }
        };
      }
      if (url === `/api/v1/patients/${PATIENT_B}`) {
        return {
          id: PATIENT_B,
          name: "Paciente B",
          species: "FELINO",
          status: "ACTIVO",
          owner: { fullName: "Dueño B" },
          medicalRecord: { id: "rec-b", history: "Historia B" }
        };
      }
      if (url === `/api/v1/patients/${PATIENT_A}/diagnoses`) {
        return await diagAPromise;
      }
      if (url === `/api/v1/patients/${PATIENT_B}/diagnoses`) {
        return [
          {
            id: "diag-b-1",
            consultationId: "c-b",
            diagnosisType: "DEFINITIVO",
            description: "Diagnóstico exclusivo de B",
            code: "DIAG-B",
            notes: null
          }
        ];
      }
      throw new Error(`Ruta inesperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  // 1. Abrir paciente A
  controller.openPatientProfile(PATIENT_A);
  await flushPromises();

  // 2. Abrir paciente B antes de que responda diagnósticos de A
  await controller.openPatientProfile(PATIENT_B);
  await flushPromises();

  equal(document.querySelector("#patient-profile-name").textContent, "Paciente B");
  const listB = document.querySelector("#patient-profile-diagnoses-list");
  assert(listB.textContent.includes("Diagnóstico exclusivo de B"), "Debe mostrar diagnóstico de B");

  // 3. Responde tardíamente diagnósticos de A
  resolveDiagA([
    {
      id: "diag-a-1",
      consultationId: "c-a",
      diagnosisType: "PRESUNTIVO",
      description: "Diagnóstico contaminante de A",
      code: "DIAG-A",
      notes: null
    }
  ]);
  await flushPromises();

  // 4. Verificar que diagnósticos de A no contaminaron a B
  assert(!listB.textContent.includes("Diagnóstico contaminante de A"), "La respuesta tardía de A no debe contaminar el perfil de B");
  assert(listB.textContent.includes("Diagnóstico exclusivo de B"), "Los diagnósticos de B deben conservarse");
});

test("respuesta tardía de diagnósticos tras logout no altera el estado ni restaura datos", async () => {
  let resolveDiag;
  const diagPromise = new Promise((resolve) => { resolveDiag = resolve; });

  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna",
          species: "CANINO",
          status: "ACTIVO",
          owner: { fullName: "Valeria" },
          medicalRecord: { id: RECORD_ID }
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/diagnoses`) {
        return await diagPromise;
      }
      throw new Error(`Ruta inesperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  // Cerrar sesión mientras la petición de diagnósticos está en vuelo
  controller.sessionEnded();

  // Responde la petición
  resolveDiag([
    {
      id: "diag-late",
      consultationId: "c-late",
      diagnosisType: "DEFINITIVO",
      description: "Diagnóstico tardío tras logout"
    }
  ]);
  await flushPromises();

  const list = document.querySelector("#patient-profile-diagnoses-list");
  assert(list.hidden, "El listado de diagnósticos debe permanecer oculto tras logout");
  equal(list.children.length, 0, "No debe renderizar diagnósticos tras logout");
});

test("fallo al consultar diagnósticos distingue error de lista vacía, muestra error accesible con correlation ID y permite reintentar", async () => {
  let failDiagnoses = true;
  let retryCount = 0;

  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna",
          species: "CANINO",
          status: "ACTIVO",
          owner: { fullName: "Valeria" },
          medicalRecord: { id: RECORD_ID }
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/diagnoses`) {
        if (failDiagnoses) {
          throw new ApiRequestError({
            status: 500,
            kind: "HTTP_ERROR",
            code: "SERVER_ERROR",
            message: "Fallo temporal del servicio de diagnósticos",
            correlationId: "CID-DIAG-FAIL-123"
          });
        }
        retryCount++;
        return []; // Retorna lista vacía válida en el reintento
      }
      throw new Error(`Ruta inesperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  const errorBox = document.querySelector("#patient-profile-diagnoses-error");
  const emptyState = document.querySelector("#patient-profile-consultations-empty");
  const list = document.querySelector("#patient-profile-diagnoses-list");

  // Verificar que NO presenta "sin diagnósticos" cuando la consulta falló
  assert(emptyState.hidden, "No debe mostrar 'sin diagnósticos' cuando falló la consulta");
  assert(!errorBox.hidden, "Debe mostrar el contenedor de error accesible");
  equal(errorBox.getAttribute("role"), "alert");
  assert(document.querySelector("#patient-profile-diagnoses-error-message").textContent.includes("Fallo temporal"), "Debe mostrar mensaje de error");
  assert(document.querySelector("#patient-profile-diagnoses-error-correlation").textContent.includes("CID-DIAG-FAIL-123"), "Debe mostrar correlation ID");

  // Ejecutar reintento
  failDiagnoses = false;
  document.querySelector("#patient-profile-diagnoses-retry").click();
  await flushPromises();

  equal(retryCount, 1, "El botón Reintentar debe ejecutar una nueva consulta");
  assert(errorBox.hidden, "El error debe ocultarse tras el reintento exitoso");
  assert(!emptyState.hidden, "Debe mostrar el empty-state cuando la respuesta es una lista vacía válida");
  assert(emptyState.textContent.includes("Sin consultas ni diagnósticos registrados"), "Debe indicar lista vacía válida");
  assert(list.hidden, "La lista debe permanecer oculta con 0 elementos");
});

test("respuesta inválida de diagnósticos (no array) se trata como error accesible y no como lista vacía", async () => {
  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna",
          species: "CANINO",
          status: "ACTIVO",
          owner: { fullName: "Valeria" },
          medicalRecord: { id: RECORD_ID }
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/diagnoses`) {
        return { error: "malformed_json_object" }; // Objeto en lugar de Array
      }
      throw new Error(`Ruta inesperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  const errorBox = document.querySelector("#patient-profile-diagnoses-error");
  const emptyState = document.querySelector("#patient-profile-consultations-empty");

  assert(emptyState.hidden, "No debe presentar 'sin diagnósticos' ante una respuesta inválida");
  assert(!errorBox.hidden, "Debe mostrar el contenedor de error accesible ante formato no válido");
  assert(document.querySelector("#patient-profile-diagnoses-error-message").textContent.includes("formato"), "Debe indicar formato no válido");
});


test("consulta historia clínica cronológica desde el perfil de paciente y renderiza consultas ordenadas con diagnósticos y prescripciones", async () => {
  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna",
          species: "CANINO",
          status: "ACTIVO",
          owner: { fullName: "Valeria Quispe" },
          medicalRecord: { id: RECORD_ID }
        };
      }
      if (url.startsWith(`/api/v1/patients/${PATIENT_ID}/consultations`)) {
        return {
          page: 0,
          size: 10,
          totalElements: 2,
          totalPages: 1,
          items: [
            {
              id: "c-reciente-001",
              appointmentId: "a-001",
              startedAt: "2026-10-25T15:00:00Z",
              status: "BORRADOR",
              reason: "Vómitos agudos",
              veterinarianId: "v-001",
              veterinarianFullName: "Dr. Roberto Gómez",
              branchId: "b-001",
              branchName: "Sede Principal",
              diagnoses: [],
              prescriptions: []
            },
            {
              id: "c-antigua-002",
              appointmentId: "a-002",
              startedAt: "2026-10-20T10:00:00Z",
              status: "FINALIZADA",
              reason: "Control post-operatorio",
              veterinarianId: "v-002",
              veterinarianFullName: "Dra. Natalia Reyes",
              branchId: "b-001",
              branchName: "Sede Principal",
              diagnoses: [
                {
                  id: "d-001",
                  code: "POST-01",
                  description: "Cicatrización en curso",
                  diagnosisType: "DEFINITIVO"
                }
              ],
              prescriptions: [
                {
                  id: "p-001",
                  status: "EMITIDA",
                  issuedAt: "2026-10-20T10:30:00Z",
                  items: [
                    {
                      id: "pi-001",
                      medicationName: "Clorhexidina tópica 0.5%",
                      dosage: "2 pulverizaciones",
                      frequency: "Cada 12 horas",
                      duration: "7 días",
                      route: "Tópica"
                    }
                  ]
                }
              ]
            }
          ]
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/diagnoses`) {
        return [];
      }
      throw new Error(`Ruta inesperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  const loading = document.querySelector("#patient-profile-history-loading");
  const list = document.querySelector("#patient-profile-history-list");
  const count = document.querySelector("#patient-profile-history-count");
  const empty = document.querySelector("#patient-profile-history-empty");

  assert(loading.hidden, "El loading de historia debe ocultarse tras cargar");
  assert(empty.hidden, "No debe mostrar empty state cuando hay consultas");
  assert(!list.hidden, "El listado de historia debe ser visible");
  equal(count.textContent, "2", "El contador debe mostrar 2 consultas");

  const cards = list.querySelectorAll(".pc-history-card");
  equal(cards.length, 2, "Debe renderizar 2 tarjetas de consulta");

  // Tarjeta 1 (más reciente)
  const card1 = cards[0];
  assert(card1.textContent.toUpperCase().includes("BORRADOR"), "Tarjeta 1 debe tener estado BORRADOR");
  assert(card1.textContent.includes("Dr. Roberto Gómez"), "Tarjeta 1 debe tener profesional");
  assert(card1.textContent.includes("Vómitos agudos"), "Tarjeta 1 debe tener motivo");
  assert(card1.textContent.includes("0 diagnósticos · Sin registrar"), "Tarjeta 1 debe indicar diagnósticos '0 diagnósticos · Sin registrar'");
  assert(card1.textContent.includes("0 medicamentos prescritos · Sin registrar"), "Tarjeta 1 debe indicar prescripciones '0 medicamentos prescritos · Sin registrar'");

  // Tarjeta 2 (más antigua)
  const card2 = cards[1];
  assert(card2.textContent.toUpperCase().includes("FINALIZADA"), "Tarjeta 2 debe tener estado FINALIZADA");
  assert(card2.textContent.includes("Dra. Natalia Reyes"), "Tarjeta 2 debe tener profesional");
  assert(card2.textContent.includes("Control post-operatorio"), "Tarjeta 2 debe tener motivo");
  assert(card2.textContent.includes("POST-01"), "Tarjeta 2 debe mostrar código de diagnóstico");
  assert(card2.textContent.includes("Cicatrización en curso"), "Tarjeta 2 debe mostrar descripción");
  assert(card2.textContent.includes("DEFINITIVO"), "Tarjeta 2 debe mostrar tipo");
  assert(card2.textContent.includes("Clorhexidina tópica 0.5%"), "Tarjeta 2 debe mostrar medicamento");
  assert(card2.textContent.includes("2 pulverizaciones"), "Tarjeta 2 debe mostrar dosis");
  assert(card2.textContent.includes("Cada 12 horas"), "Tarjeta 2 debe mostrar frecuencia");
  assert(card2.textContent.includes("7 días"), "Tarjeta 2 debe mostrar duración");
  assert(card2.textContent.includes("Tópica"), "Tarjeta 2 debe mostrar vía");
});

test("historia clínica vacía muestra estado 'Sin consultas registradas.' y oculta lista y paginación", async () => {
  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna",
          species: "CANINO",
          status: "ACTIVO",
          owner: { fullName: "Valeria Quispe" },
          medicalRecord: { id: RECORD_ID }
        };
      }
      if (url.startsWith(`/api/v1/patients/${PATIENT_ID}/consultations`)) {
        return {
          page: 0,
          size: 10,
          totalElements: 0,
          totalPages: 0,
          items: []
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/diagnoses`) {
        return [];
      }
      throw new Error(`Ruta inesperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  const empty = document.querySelector("#patient-profile-history-empty");
  const list = document.querySelector("#patient-profile-history-list");
  const pagination = document.querySelector("#patient-profile-history-pagination");
  const count = document.querySelector("#patient-profile-history-count");

  assert(!empty.hidden, "Debe mostrar el estado vacío");
  assert(empty.textContent.includes("Sin consultas registradas"), "Debe mostrar texto 'Sin consultas registradas.'");
  assert(list.hidden, "El listado debe estar oculto");
  assert(pagination.hidden, "La paginación debe estar oculta");
  equal(count.textContent, "0");
});

test("sin CONSULTATION_READ muestra aviso de permiso insuficiente en historia clínica sin romper el perfil de paciente", async () => {
  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna",
          species: "CANINO",
          status: "ACTIVO",
          owner: { fullName: "Valeria Quispe" },
          medicalRecord: { id: RECORD_ID }
        };
      }
      throw new Error(`Ruta no autorizada llamada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ"] }); // NO CONSULTATION_READ

  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  assert(!document.querySelector("#patient-profile-view").hidden, "El perfil del paciente debe estar visible");
  equal(document.querySelector("#patient-profile-name").textContent, "Luna", "Ficha debe renderizar datos");

  const forbidden = document.querySelector("#patient-profile-history-forbidden");
  assert(!forbidden.hidden, "Debe mostrar aviso de permiso insuficiente en historia clínica");
  assert(forbidden.textContent.includes("CONSULTATION_READ"), "Debe indicar la autoridad requerida");
  assert(document.querySelector("#patient-profile-history-list").hidden, "La lista debe estar oculta");
});

test("fallo al consultar historia clínica muestra contenedor accesible con correlation ID y botón reintentar sin afirmar 'sin consultas'", async () => {
  let fail = true;
  let retryCount = 0;

  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna",
          species: "CANINO",
          status: "ACTIVO",
          owner: { fullName: "Valeria Quispe" },
          medicalRecord: { id: RECORD_ID }
        };
      }
      if (url.startsWith(`/api/v1/patients/${PATIENT_ID}/consultations`)) {
        if (fail) {
          throw new ApiRequestError({
            status: 500,
            kind: "HTTP_ERROR",
            code: "SERVER_ERROR",
            message: "Fallo temporal en servicio de consultas",
            correlationId: "CID-HIST-500"
          });
        }
        retryCount++;
        return {
          page: 0,
          size: 10,
          totalElements: 0,
          totalPages: 0,
          items: []
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/diagnoses`) {
        return [];
      }
      throw new Error(`Ruta inesperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  const errorBox = document.querySelector("#patient-profile-history-error");
  const emptyState = document.querySelector("#patient-profile-history-empty");
  const list = document.querySelector("#patient-profile-history-list");

  assert(emptyState.hidden, "Nunca debe mostrar 'sin consultas' cuando la carga falló");
  assert(!errorBox.hidden, "Debe mostrar contenedor accesible de error");
  equal(errorBox.getAttribute("role"), "alert");
  assert(document.querySelector("#patient-profile-history-error-message").textContent.includes("Fallo temporal"), "Debe mostrar mensaje");
  assert(document.querySelector("#patient-profile-history-error-correlation").textContent.includes("CID-HIST-500"), "Debe mostrar correlation ID");

  // Reintento
  fail = false;
  document.querySelector("#patient-profile-history-retry").click();
  await flushPromises();

  equal(retryCount, 1, "Debe reintentar la petición");
  assert(errorBox.hidden, "Error debe ocultarse tras reintento exitoso");
  assert(!emptyState.hidden, "Debe mostrar empty state válido tras reintento");
});

test("paginación de historia clínica: botones anterior y siguiente cargan la página correspondiente", async () => {
  const calledPages = [];
  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna",
          species: "CANINO",
          status: "ACTIVO",
          owner: { fullName: "Valeria" },
          medicalRecord: { id: RECORD_ID }
        };
      }
      if (url.startsWith(`/api/v1/patients/${PATIENT_ID}/consultations`)) {
        const u = new URL("http://localhost" + url);
        const pNum = parseInt(u.searchParams.get("page") || "0", 10);
        calledPages.push(pNum);
        return {
          page: pNum,
          size: 10,
          totalElements: 15,
          totalPages: 2,
          items: [
            {
              id: `c-page-${pNum}`,
              startedAt: "2026-10-25T12:00:00Z",
              status: "FINALIZADA",
              reason: `Consulta página ${pNum}`,
              veterinarianFullName: "Dr. Roberto",
              branchName: "Sede Principal",
              diagnoses: [],
              prescriptions: []
            }
          ]
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/diagnoses`) {
        return [];
      }
      throw new Error(`Ruta inesperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  equal(calledPages[0], 0, "Primera carga en página 0");
  const prevBtn = document.querySelector("#patient-profile-history-prev");
  const nextBtn = document.querySelector("#patient-profile-history-next");
  const pageInfo = document.querySelector("#patient-profile-history-page-info");

  assert(prevBtn.disabled, "Página 0: botón Anterior debe estar deshabilitado");
  assert(!nextBtn.disabled, "Página 0: botón Siguiente debe estar habilitado");
  assert(pageInfo.textContent.includes("Página 1 de 2"), "Información de página 1 de 2");

  // Clic Siguiente
  nextBtn.click();
  await flushPromises();

  equal(calledPages[1], 1, "Segunda carga en página 1");
  assert(!prevBtn.disabled, "Página 1: botón Anterior debe estar habilitado");
  assert(nextBtn.disabled, "Página 1: botón Siguiente debe estar deshabilitado");
  assert(pageInfo.textContent.includes("Página 2 de 2"), "Información de página 2 de 2");

  // Clic Anterior
  prevBtn.click();
  await flushPromises();

  equal(calledPages[2], 0, "Tercera carga vuelve a página 0");
  assert(prevBtn.disabled, "Página 0: botón Anterior deshabilitado");
});

test("clic en 'Ver detalle' invoca onViewConsultation y returnToProfile restaura perfil y página", async () => {
  let viewConsultationId = null;
  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna",
          species: "CANINO",
          status: "ACTIVO",
          owner: { fullName: "Valeria" },
          medicalRecord: { id: RECORD_ID }
        };
      }
      if (url.startsWith(`/api/v1/patients/${PATIENT_ID}/consultations`)) {
        return {
          page: 0,
          size: 10,
          totalElements: 1,
          totalPages: 1,
          items: [
            {
              id: "c-detail-123",
              startedAt: "2026-10-25T12:00:00Z",
              status: "FINALIZADA",
              reason: "Chequeo",
              veterinarianFullName: "Dr. Roberto",
              branchName: "Sede Principal",
              diagnoses: [],
              prescriptions: []
            }
          ]
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/diagnoses`) {
        return [];
      }
      throw new Error(`Ruta inesperada: ${url}`);
    }
  };

  let viewPatientProfile = null;
  const controller = createPatientsController({
    document,
    client,
    onViewConsultation: (cid, profile) => {
      viewConsultationId = cid;
      viewPatientProfile = profile;
    }
  });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  const detailBtn = document.querySelector('[data-action="view-consultation-detail"][data-consultation-id="c-detail-123"]');
  assert(Boolean(detailBtn), "Botón 'Ver detalle' debe existir en la tarjeta de consulta");
  detailBtn.click();

  equal(viewConsultationId, "c-detail-123", "onViewConsultation debe recibir el ID de la consulta");
  equal(viewPatientProfile?.id, PATIENT_ID, "onViewConsultation debe recibir el perfil confiable del paciente activo");

  // Simular que el usuario regresa al perfil mediante returnToProfile
  document.querySelector("#patient-profile-view").hidden = true;
  controller.returnToProfile();

  assert(!document.querySelector("#patient-profile-view").hidden, "returnToProfile debe restaurar #patient-profile-view");
  equal(document.querySelector("#patient-profile-name").textContent, "Luna", "El paciente activo debe conservarse");
});

test("cambio rápido de paciente invalida peticiones en vuelo y evita que respuestas tardías de A sobrescriban al paciente B", async () => {
  const PATIENT_A = "11111111-aaaa-4111-8111-111111111111";
  const PATIENT_B = "22222222-bbbb-4222-8222-222222222222";
  let resolveA;
  const promiseA = new Promise((resolve) => { resolveA = resolve; });

  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_A}`) {
        await promiseA;
        return {
          id: PATIENT_A,
          name: "Paciente A Tardío",
          owner: { id: OWNER_ID, fullName: "Tutor A" },
          medicalRecord: { id: RECORD_ID, allergies: "Alergia A", medicalAlerts: "Alerta A", history: "Historia A" }
        };
      }
      if (url === `/api/v1/patients/${PATIENT_B}`) {
        return {
          id: PATIENT_B,
          name: "Paciente B Inmediato",
          owner: { id: OWNER_ID, fullName: "Tutor B" },
          medicalRecord: { id: RECORD_ID, allergies: "Alergia B", medicalAlerts: null, history: "Historia B" }
        };
      }
      if (url.includes("/consultations") || url.includes("/diagnoses")) {
        return [];
      }
      throw new Error(`Ruta inesperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  // Disparar carga de A (queda pendiente)
  const openAPromise = controller.openPatientProfile(PATIENT_A);

  // Inmediatamente cambiar a B (se resuelve primero)
  await controller.openPatientProfile(PATIENT_B);
  await flushPromises();

  equal(document.querySelector("#patient-profile-title").textContent, "Paciente B Inmediato");
  equal(document.querySelector("#patient-profile-allergies-value").textContent, "Alergia B");

  // Ahora se resuelve la respuesta atrasada de A
  resolveA();
  await openAPromise;
  await flushPromises();

  // El perfil DEBE seguir siendo Paciente B, la respuesta tardía de A no debe contaminar la vista
  equal(document.querySelector("#patient-profile-title").textContent, "Paciente B Inmediato");
  equal(document.querySelector("#patient-profile-allergies-value").textContent, "Alergia B");
  assert(!document.querySelector("#patient-profile-allergies-value").textContent.includes("Alergia A"));
});

test("cierre o cambio de sesión con consultas o diagnósticos en vuelo no contamina la interfaz posterior", async () => {
  let resolveConsultations;
  const promiseConsultations = new Promise((resolve) => { resolveConsultations = resolve; });

  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Luna Sesión 1",
          owner: { id: OWNER_ID, fullName: "Tutor 1" },
          medicalRecord: { id: RECORD_ID, allergies: null, medicalAlerts: null, history: "Historial 1" }
        };
      }
      if (url.includes("/consultations")) {
        await promiseConsultations;
        return {
          page: 0,
          totalPages: 1,
          totalElements: 1,
          items: [
            {
              id: "c-late-1",
              status: "FINALIZADA",
              reason: "Consulta de sesión anterior",
              veterinarianFullName: "Dr. Fantasma"
            }
          ]
        };
      }
      if (url.includes("/diagnoses")) {
        return [];
      }
      throw new Error(`Ruta inesperada: ${url}`);
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });

  const openPromise = controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  // Terminar sesión mientras consultations está en vuelo
  controller.sessionEnded();

  // Iniciar sesión nueva sin permisos de consulta
  controller.sessionReady({ authorities: ["PATIENT_READ"] });

  // Resolver la petición atrasada de la sesión 1
  resolveConsultations();
  await openPromise;
  await flushPromises();

  // La tarjeta de historia debe estar vacía o limpia de la sesión anterior
  assert(document.querySelector("#patient-profile-view").hidden, "Al cambiar de sesión el perfil debe ocultarse");
  equal(document.querySelector("#patient-profile-history-list")?.children.length ?? 0, 0, "No debe renderizar consultas de la sesión anterior");
});

test("durante carga y ante error nunca muestra estados inconsistentes como sin alertas o sin antecedentes", async () => {
  let resolveProfile;
  const promiseProfile = new Promise((resolve) => { resolveProfile = resolve; });

  const client = {
    requestJson: async () => {
      await promiseProfile;
      throw new ApiRequestError({
        kind: "HTTP",
        status: 500,
        code: "SERVER_ERROR",
        message: "Error de servidor intencional"
      });
    }
  };

  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ"] });

  const openPromise = controller.openPatientProfile(PATIENT_ID);

  // Estado durante carga: loading activo, content oculto, sin alertas oculto
  assert(!document.querySelector("#patient-profile-loading").hidden, "Loading debe estar visible");
  assert(document.querySelector("#patient-profile-content").hidden, "Content debe estar oculto durante carga");
  assert(document.querySelector("#patient-profile-no-alerts").hidden, "no-alerts debe estar oculto durante carga");
  assert(document.querySelector("#patient-profile-medical-alerts-banner").hidden, "medical-alerts-banner debe estar oculto durante carga");

  // Resolver con error 500
  resolveProfile();
  await openPromise;
  await flushPromises();

  // Estado ante error: error activo, content oculto, sin alertas oculto
  assert(!document.querySelector("#patient-profile-error").hidden, "Error debe estar visible");
  assert(document.querySelector("#patient-profile-content").hidden, "Content debe estar oculto ante error");
  assert(document.querySelector("#patient-profile-no-alerts").hidden, "no-alerts debe permanecer oculto ante error");
  assert(document.querySelector("#patient-profile-medical-alerts-banner").hidden, "medical-alerts-banner debe permanecer oculto ante error");
});

test("Historia clínica enfoca una sección real y limpia la selección al cerrar sesión", async () => {
  const response = await fetch("../index.html");
  const production = new DOMParser().parseFromString(await response.text(), "text/html");
  const section = production.querySelector("#patient-profile-history-card");
  assert(section && section.getAttribute("tabindex") === "-1", "El destino real de historia debe poder recibir foco");
  const target = document.createElement("section");
  target.id = "patient-profile-history-card";
  target.tabIndex = -1;
  document.querySelector("#patient-profile-view").append(target);
  const controller = createPatientsController({ document, client: { requestJson: async url => url.endsWith("/diagnoses") ? [] : { id: PATIENT_ID, name: "Luna", owner: { id: OWNER_ID, fullName: "Tutor ficticio" } } } });
  try {
    controller.sessionReady({ authorities: ["PATIENT_READ"] });
    await controller.openPatientProfile(PATIENT_ID);
    await controller.openActiveHistory();
    assert(document.activeElement === target, "Historia debe mover el foco al contenido");
    controller.sessionEnded();
    assert(!controller.hasSelectedPatient());
  } finally { controller.sessionEnded(); target.remove(); }
});

run();

function test(name, fn) {
  tests.push({ name, fn });
}

function assert(condition, message = "Assertion failed") {
  if (!condition) {
    throw new Error(message);
  }
}

function equal(actual, expected) {
  if (actual !== expected) {
    throw new Error(`Se esperaba "${expected}" y se recibió "${actual}"`);
  }
}

async function flushPromises() {
  await new Promise((resolve) => setTimeout(resolve, 15));
}

async function run() {
  const results = document.querySelector("#test-results");
  const summary = document.querySelector("#test-summary");
  let passed = 0;

  for (const current of tests) {
    const item = document.createElement("li");
    try {
      await current.fn();
      passed += 1;
      item.textContent = `OK — ${current.name}`;
    } catch (error) {
      item.textContent = `FALLO — ${current.name}: ${error.message}`;
    }
    results.append(item);
  }

  summary.textContent = `${passed}/${tests.length} pruebas aprobadas`;
  document.documentElement.dataset.testStatus = passed === tests.length ? "passed" : "failed";
}
