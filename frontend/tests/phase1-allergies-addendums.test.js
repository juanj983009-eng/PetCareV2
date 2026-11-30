import { createPatientsController } from "../assets/js/patients-controller.js";
import { createConsultationEvaluationController } from "../assets/js/consultation-evaluation-controller.js";

const PATIENT_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const CONSULTATION_ID = "dddddddd-4444-4444-8444-444444444444";
const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

function assert(condition, message = "Assertion failed") {
  if (!condition) throw new Error(message);
}

function equal(actual, expected) {
  if (actual !== expected) throw new Error(`Se esperaba "${expected}" y se recibió "${actual}"`);
}

async function flushPromises() {
  await new Promise((r) => setTimeout(r, 20));
}

test("Fase 1 Alergias: perfil sin alergias muestra estado neutro sin afirmar ausencia clínica y conserva texto histórico", async () => {
  const client = {
    requestJson: async (url) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Kira",
          species: "CANINO",
          sex: "HEMBRA",
          status: "ACTIVO",
          owner: { id: "o1", fullName: "Ana Torres", phone: "999111222" },
          medicalRecord: { id: "mr1", allergies: "Texto previo histórico", medicalAlerts: "", history: "" }
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/allergies`) {
        return [];
      }
      return {};
    }
  };
  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ"] });
  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  assert(!document.querySelector("#patient-profile-allergies-empty").hidden, "Debe mostrar estado vacío neutro");
  assert(document.querySelector("#patient-allergy-add-button").hidden, "Sin CONSULTATION_UPDATE no debe mostrar + Registrar alergia");
  assert(!document.querySelector("#patient-profile-allergies-legacy-box").hidden, "Debe mostrar antecedente histórico previo");
  equal(document.querySelector("#patient-profile-allergies-legacy-text").textContent, "Texto previo histórico");
});

test("Fase 1 Alergias: veterinario registra alergia y la muestra con severidad semántica y alerta superior", async () => {
  const allergiesStore = [];
  const client = {
    requestJson: async (url, opts) => {
      if (url === `/api/v1/patients/${PATIENT_ID}`) {
        return {
          id: PATIENT_ID,
          name: "Kira",
          species: "CANINO",
          sex: "HEMBRA",
          status: "ACTIVO",
          owner: { id: "o1", fullName: "Ana Torres", phone: "999111222" },
          medicalRecord: { id: "mr1", allergies: null, medicalAlerts: null, history: null }
        };
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/allergies` && !opts?.method) {
        return allergiesStore;
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/allergies` && opts?.method === "POST") {
        const body = JSON.parse(opts.body);
        const created = {
          id: "al-1",
          patientId: PATIENT_ID,
          ...body,
          status: "ACTIVA",
          recordedByFullName: "Dra. Valeria Ruiz",
          recordedAt: "2026-11-25T20:00:00Z"
        };
        allergiesStore.push(created);
        return created;
      }
      return {};
    }
  };
  const controller = createPatientsController({ document, client });
  controller.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_UPDATE"] });
  await controller.openPatientProfile(PATIENT_ID);
  await flushPromises();

  assert(!document.querySelector("#patient-allergy-add-button").hidden, "Veterinario debe ver + Registrar alergia");
  document.querySelector("#patient-allergy-add-button").click();
  document.querySelector("#allergy-type-select").value = "MEDICAMENTO";
  document.querySelector("#allergy-severity-select").value = "SEVERA";
  document.querySelector("#allergy-allergen-input").value = "Amoxicilina";
  document.querySelector("#allergy-reaction-input").value = "Urticaria facial";
  document.querySelector("#allergy-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await flushPromises();

  assert(!document.querySelector("#patient-profile-allergies-list").hidden, "Debe renderizar la lista de alergias");
  assert(document.querySelector("#patient-profile-allergies-list").textContent.includes("Amoxicilina"), "Debe mostrar sustancia");
  assert(document.querySelector("#patient-profile-allergies-list").textContent.includes("Severa"), "Debe mostrar texto de gravedad");
  assert(!document.querySelector("#patient-profile-medical-alerts-banner").hidden, "Debe activar el banner de alertas");
  assert(document.querySelector("#patient-profile-allergies-value").textContent.includes("Amoxicilina"), "Banner debe incluir alergia activa");
});

test("Fase 1 Adendas: consulta finalizada muestra adendas cronológicas y permite registrar nueva adenda con autorización", async () => {
  const addendumsStore = [
    {
      id: "ad-1",
      consultationId: CONSULTATION_ID,
      authorFullName: "Dr. Mateo Salas",
      reason: "Resultado diferido",
      content: "Hemograma normal.",
      createdAt: "2026-11-25T18:00:00Z"
    }
  ];
  const client = {
    requestJson: async (url, opts) => {
      if (url === `/api/v1/consultations/${CONSULTATION_ID}`) {
        return {
          id: CONSULTATION_ID,
          patientId: PATIENT_ID,
          patientName: "Rocky",
          branchName: "Sede Principal",
          veterinarianFullName: "Dr. Mateo Salas",
          status: "FINALIZADA",
          startedAt: "2026-11-25T15:00:00Z",
          reason: "Control",
          diagnoses: [],
          prescriptions: [],
          addendums: [...addendumsStore]
        };
      }
      if (url === `/api/v1/consultations/${CONSULTATION_ID}/addendums` && opts?.method === "POST") {
        const body = JSON.parse(opts.body);
        const created = {
          id: "ad-2",
          consultationId: CONSULTATION_ID,
          authorFullName: "Dr. Mateo Salas",
          reason: body.reason,
          content: body.content,
          createdAt: "2026-11-25T19:00:00Z"
        };
        addendumsStore.push(created);
        return created;
      }
      return {};
    }
  };

  const controller = createConsultationEvaluationController({ document, client, onBackToAppointments: () => {} });
  controller.sessionReady({ authorities: ["CONSULTATION_READ", "CLINICAL_ADDENDUM_CREATE"] });
  await controller.openEvaluation(CONSULTATION_ID, {
    patientProfile: { id: PATIENT_ID, medicalRecord: { allergies: null, medicalAlerts: null } }
  });
  await flushPromises();

  const errMsg = document.querySelector("#evaluation-error-message")?.textContent || "";
  assert(!document.querySelector("#addendum-add-button").hidden, `Debe habilitar + Registrar adenda en consulta FINALIZADA (err=${errMsg}, status=${document.querySelector("#evaluation-context-status")?.textContent})`);
  document.querySelector("#addendum-add-button").click();
  document.querySelector("#addendum-reason-input").value = "Aclaración de control";
  document.querySelector("#addendum-content-input").value = "Se recomienda control en 48 horas.";
  document.querySelector("#addendum-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await flushPromises();

  equal(document.querySelector("#evaluation-addendums-counter").textContent, "2");
  assert(document.querySelector("#evaluation-addendums-list").textContent.includes("Aclaración de control"), "Debe mostrar la segunda adenda");
});

export async function run() {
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
