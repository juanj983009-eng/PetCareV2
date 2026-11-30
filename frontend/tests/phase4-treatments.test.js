import { ApiRequestError } from "../assets/js/api-client.js";
import { createTreatmentsController } from "../assets/js/treatments-controller.js";

const PATIENT_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const BRANCH_ID = "bbbbbbbb-2222-4222-8222-222222222222";
const PRESC_ID = "cccccccc-3333-4333-8333-333333333333";
const DIAG_ID = "dddddddd-4444-4444-8444-444444444444";
const TREATMENT_ID = "eeeeeeee-5555-4555-8555-555555555555";

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function assert(cond, msg) { if (!cond) throw new Error(msg || "Assertion failed"); }
function equal(a, b) { if (a !== b) throw new Error(`Se esperaba "${b}" y se recibió "${a}"`); }
async function flush() { await new Promise((r) => setTimeout(r, 20)); }

test("RBAC oculta sección sin TREATMENT_READ y restringe mutaciones en solo lectura", async () => {
  const client = {
    requestJson: async () => ({
      content: [{
        id: TREATMENT_ID,
        patientId: PATIENT_ID,
        branchId: BRANCH_ID,
        branchName: "Sede Central",
        treatmentName: "Terapia dermatológica",
        originType: "DIRECTA_CLINICA",
        status: "ACTIVO",
        responsibleVeterinarianName: "Dra. Elena",
        linkedPrescriptionsCount: 1,
        followUpsCount: 0,
        version: 0
      }],
      totalElements: 1,
      activeCount: 1,
      plannedCount: 0,
      suspendedCount: 0,
      completedCount: 0,
      upcomingControlsCount: 0
    })
  };
  const ctrl = createTreatmentsController({ document, client });

  ctrl.sessionReady({ authorities: ["PATIENT_READ"] });
  await ctrl.loadForPatient(PATIENT_ID, "Milo");
  assert(document.querySelector("#patient-profile-treatments-card").hidden, "Sin TREATMENT_READ debe ocultar la sección");

  ctrl.sessionReady({ authorities: ["TREATMENT_READ"] });
  await ctrl.loadForPatient(PATIENT_ID, "Milo");
  assert(!document.querySelector("#patient-profile-treatments-card").hidden, "Con TREATMENT_READ debe mostrar la sección");
  assert(document.querySelector("#patient-treatment-add-button").hidden, "Solo lectura no debe mostrar + Nuevo tratamiento");
  const btns = Array.from(document.querySelectorAll("#patient-profile-treatments-list button")).map((b) => b.textContent);
  assert(btns.includes("Ver detalle") && !btns.includes("Registrar seguimiento") && !btns.includes("Suspender"),
    "Solo lectura solo debe mostrar Ver detalle");
  ctrl.reset();
});

test("Registro de tratamiento vinculando prescripción y diagnóstico existentes sin duplicar dosis", async () => {
  const calls = [];
  const client = {
    requestJson: async (url, opts = {}) => {
      calls.push({ url, method: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : null });
      if (url.startsWith(`/api/v1/patients/${PATIENT_ID}/treatments?`)) {
        return { content: [], totalElements: 0, activeCount: 0, plannedCount: 0, suspendedCount: 0, completedCount: 0, upcomingControlsCount: 0 };
      }
      if (url === "/api/v1/inventory/branches") return [{ id: BRANCH_ID, name: "Sede Central" }];
      if (url.includes("/consultations?")) {
        return {
          items: [{
            id: "11111111-1111-4111-8111-111111111111",
            status: "BORRADOR",
            startedAt: "2026-11-26T10:00:00Z",
            chiefComplaint: "Otitis",
            prescriptions: [{
              id: PRESC_ID,
              status: "EMITIDA",
              issuedAt: "2026-11-26T10:05:00Z",
              items: [{ medicationName: "Amoxicilina 500mg" }]
            }]
          }]
        };
      }
      if (url.endsWith("/diagnoses")) {
        return [{ id: DIAG_ID, code: "OT-01", description: "Otitis bacteriana", diagnosisType: "DEFINITIVO" }];
      }
      if (url === `/api/v1/patients/${PATIENT_ID}/treatments` && opts.method === "POST") {
        return { id: TREATMENT_ID, status: "ACTIVO" };
      }
      return {};
    }
  };
  const ctrl = createTreatmentsController({ document, client });
  ctrl.sessionReady({
    branchId: BRANCH_ID,
    authorities: ["TREATMENT_READ", "TREATMENT_CREATE", "CONSULTATION_READ"]
  });
  await ctrl.loadForPatient(PATIENT_ID, "Milo");

  document.querySelector("#patient-treatment-add-button").click();
  await flush();
  assert(document.querySelector("#treatment-editor-dialog").open, "Debe abrir el modal de registro");

  document.querySelector("#treatment-name-input").value = "Terapia ótica";
  document.querySelector('input[name="treatment-rx"]').checked = true;
  document.querySelector('input[name="treatment-diag"]').checked = true;
  document.querySelector("#treatment-editor-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await flush();

  const postCall = calls.find((c) => c.method === "POST" && c.url.endsWith("/treatments"));
  assert(Boolean(postCall), "Debe enviar POST /treatments");
  equal(postCall.body.treatmentName, "Terapia ótica");
  equal(postCall.body.prescriptionIds[0], PRESC_ID);
  equal(postCall.body.diagnosisIds[0], DIAG_ID);
  assert(!calls.some((c) => c.method !== "GET" && c.url.includes("/inventory")), "No debe mutar inventario");
  ctrl.reset();
});

test("Detalle longitudinal renderiza seguro contra XSS y diferencia reporte del propietario vs veterinario", async () => {
  const client = {
    requestJson: async (url) => {
      if (url.startsWith(`/api/v1/patients/${PATIENT_ID}/treatments?`)) {
        return {
          content: [{
            id: TREATMENT_ID,
            patientId: PATIENT_ID,
            branchId: BRANCH_ID,
            branchName: "Sede Central",
            treatmentName: "Control <script>alert(1)</script>",
            originType: "DIRECTA_CLINICA",
            status: "ACTIVO",
            responsibleVeterinarianName: "Dra. Elena",
            linkedPrescriptionsCount: 1,
            followUpsCount: 1,
            version: 0
          }],
          totalElements: 1, activeCount: 1, plannedCount: 0, suspendedCount: 0, completedCount: 0, upcomingControlsCount: 0
        };
      }
      if (url.endsWith(`/treatments/${TREATMENT_ID}`)) {
        return {
          id: TREATMENT_ID,
          treatmentName: "Control <script>alert(1)</script>",
          status: "ACTIVO",
          originType: "DIRECTA_CLINICA",
          branchName: "Sede Central",
          prescriptions: [{ prescriptionStatus: "EMITIDA", issuedAt: "2026-11-26T10:00:00Z", items: [{ medicationName: "Cefalexina", dosage: "250mg", frequency: "c/12h", duration: "7d" }] }],
          followUps: [{
            evolutionStatus: "MEJORIA",
            reportedCompliance: "COMPLETO",
            followUpAt: "2026-11-26T15:00:00Z",
            recordedByName: "Dra. Elena",
            clinicalObservations: "Lesión en regresión <img src=x onerror=alert(1)>",
            ownerReportedNotes: "El propietario indica buen apetito"
          }],
          corrections: []
        };
      }
      return {};
    }
  };
  const ctrl = createTreatmentsController({ document, client });
  ctrl.sessionReady({ authorities: ["TREATMENT_READ", "TREATMENT_FOLLOW_UP", "TREATMENT_STATUS_MANAGE"] });
  await ctrl.loadForPatient(PATIENT_ID, "Milo");

  const detailBtn = Array.from(document.querySelectorAll("#patient-profile-treatments-list button"))
    .find((b) => b.textContent === "Ver detalle");
  detailBtn.click();
  await flush();

  const detailBody = document.querySelector("#treatment-detail-body");
  equal(detailBody.querySelectorAll("script").length, 0);
  equal(detailBody.querySelectorAll("img").length, 0);
  assert(detailBody.textContent.includes("Observación clínica (veterinario): Lesión en regresión <img src=x onerror=alert(1)>"),
    "Debe diferenciar observación veterinaria y escapar HTML");
  assert(detailBody.textContent.includes("Reporte del propietario: El propietario indica buen apetito"),
    "Debe mostrar reporte del propietario separado");
  document.querySelector("#treatment-detail-ok-button").click();
  ctrl.reset();
});

test("Seguimiento, suspensión con motivo obligatorio y manejo de error con correlationId", async () => {
  const calls = [];
  const client = {
    requestJson: async (url, opts = {}) => {
      calls.push({ url, method: opts.method || "GET", body: opts.body ? JSON.parse(opts.body) : null });
      if (url.startsWith(`/api/v1/patients/${PATIENT_ID}/treatments?`)) {
        return {
          content: [{
            id: TREATMENT_ID,
            patientId: PATIENT_ID,
            branchId: BRANCH_ID,
            branchName: "Sede Central",
            treatmentName: "Terapia articular",
            originType: "DIRECTA_CLINICA",
            status: "ACTIVO",
            responsibleVeterinarianName: "Dra. Elena",
            linkedPrescriptionsCount: 0,
            followUpsCount: 0,
            version: 2
          }],
          totalElements: 1, activeCount: 1, plannedCount: 0, suspendedCount: 0, completedCount: 0, upcomingControlsCount: 0
        };
      }
      if (url.endsWith("/suspend")) {
        throw new ApiRequestError({ status: 409, code: "CONFLICT", message: "Conflicto de versión", correlationId: "corr-tr-99" });
      }
      return {};
    }
  };
  const ctrl = createTreatmentsController({ document, client });
  ctrl.sessionReady({ authorities: ["TREATMENT_READ", "TREATMENT_FOLLOW_UP", "TREATMENT_STATUS_MANAGE"] });
  await ctrl.loadForPatient(PATIENT_ID, "Milo");

  const fuBtn = Array.from(document.querySelectorAll("#patient-profile-treatments-list button"))
    .find((b) => b.textContent === "Registrar seguimiento");
  fuBtn.click();
  await flush();
  document.querySelector("#treatment-followup-clinical-obs").value = "Sin dolor a la palpación";
  document.querySelector("#treatment-followup-owner-notes").value = "Camina mejor";
  document.querySelector("#treatment-followup-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await flush();

  const fuPost = calls.find((c) => c.url.endsWith("/follow-ups"));
  assert(Boolean(fuPost), "Debe enviar POST /follow-ups");
  equal(fuPost.body.clinicalObservations, "Sin dolor a la palpación");
  equal(fuPost.body.ownerReportedNotes, "Camina mejor");

  const suspBtn = Array.from(document.querySelectorAll("#patient-profile-treatments-list button"))
    .find((b) => b.textContent === "Suspender");
  suspBtn.click();
  document.querySelector("#treatment-action-reason-input").value = "";
  document.querySelector("#treatment-action-form").dispatchEvent(new Event("submit", { cancelable: true }));
  assert(!document.querySelector("#treatment-action-error").hidden, "Suspender sin motivo debe mostrar error");

  document.querySelector("#treatment-action-reason-input").value = "Intolerancia gástrica";
  document.querySelector("#treatment-action-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await flush();
  assert(!document.querySelector("#treatment-action-error").hidden, "Debe mostrar error 409 del backend");
  ctrl.reset();
});

async function run() {
  const results = document.querySelector("#test-results");
  const summary = document.querySelector("#test-summary");
  let passed = 0;
  for (const t of tests) {
    const li = document.createElement("li");
    try {
      await t.fn();
      passed += 1;
      li.textContent = `OK — ${t.name}`;
    } catch (e) {
      li.textContent = `FALLO — ${t.name}: ${e.message}`;
    }
    results.append(li);
  }
  summary.textContent = `${passed}/${tests.length} pruebas aprobadas`;
  document.documentElement.dataset.testStatus = passed === tests.length ? "passed" : "failed";
}
run();
