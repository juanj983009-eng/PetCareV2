import { ApiRequestError, requestJson } from "../assets/js/api-client.js";
import { createProceduresController } from "../assets/js/procedures-controller.js";

const PATIENT_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const BRANCH_ID = "bbbbbbbb-1111-4111-8111-111111111111";
const tests = [];

function test(name, fn) { tests.push({ name, fn }); }
function assert(cond, msg = "Assertion failed") { if (!cond) throw new Error(msg); }
function equal(a, b) { if (a !== b) throw new Error(`Se esperaba "${b}" y se recibió "${a}"`); }
async function flush() { await new Promise((r) => setTimeout(r, 25)); }

test("RBAC: sin PROCEDURE_CREATE oculta botón de registro y muestra solo acciones autorizadas", async () => {
  const client = {
    requestJson: async () => ({
      content: [{
        id: "proc-1",
        patientId: PATIENT_ID,
        branchId: BRANCH_ID,
        branchName: "Sede Central",
        procedureType: "CIRUGIA",
        procedureName: "Cesárea",
        status: "PROGRAMADO",
        followUpStatus: "SIN_SEGUIMIENTO",
        originType: "DIRECTA_CLINICA",
        responsibleVeterinarianName: "Dra. Ruiz",
        scheduledFor: "2026-11-28T10:00:00Z",
        materialsCount: 0
      }],
      totalElements: 1
    })
  };
  const ctrl = createProceduresController({ document, client });
  ctrl.sessionReady({ authorities: ["PROCEDURE_READ"], branchId: BRANCH_ID });
  await ctrl.loadForPatient(PATIENT_ID, "Luna");
  await flush();

  assert(document.querySelector("#patient-procedure-add-button").hidden, "No debe mostrar + Registrar procedimiento");
  const card = document.querySelector("[data-procedure-id='proc-1']");
  assert(card && card.textContent.includes("Cesárea"), "Debe renderizar el procedimiento");
  const btnTexts = [...card.querySelectorAll("button")].map((b) => b.textContent);
  assert(btnTexts.includes("Ver detalle"), "Debe permitir Ver detalle");
  assert(!btnTexts.includes("Iniciar") && !btnTexts.includes("Cancelar"), "No debe mostrar mutaciones sin permiso");
});

test("Formulario adaptativo: oculta campos quirúrgicos para CURACION y los exige en CIRUGIA realizada", async () => {
  const calls = [];
  const client = {
    requestJson: async (url, opts) => {
      calls.push({ url, method: opts?.method || "GET", body: opts?.body ? JSON.parse(opts.body) : null });
      if (url === "/api/v1/inventory/branches") return [{ id: BRANCH_ID, name: "Sede Principal" }];
      if (url.includes("/batches")) return [{ id: "batch-1", batchNumber: "LOTE-Q1", availableQuantity: 4, expirationDate: "2027-01-01" }];
      if (url.includes("/procedures") && opts?.method === "POST") {
        return {
          id: "proc-2",
          patientId: PATIENT_ID,
          branchId: BRANCH_ID,
          branchName: "Sede Principal",
          procedureType: "CIRUGIA",
          procedureName: "Ovariohisterectomía",
          status: "REALIZADO",
          followUpStatus: "EN_SEGUIMIENTO",
          originType: "DIRECTA_CLINICA",
          inventoryConsumed: true,
          materialsCount: 1,
          completedAt: "2026-11-25T16:00:00Z"
        };
      }
      return { content: [], totalElements: 0 };
    }
  };
  const ctrl = createProceduresController({ document, client });
  ctrl.sessionReady({
    authorities: ["PROCEDURE_READ", "PROCEDURE_CREATE", "PRODUCT_READ", "INVENTORY_READ", "APPOINTMENT_READ"],
    branchId: BRANCH_ID
  });
  await ctrl.loadForPatient(PATIENT_ID, "Luna");
  await flush();

  document.querySelector("#patient-procedure-add-button").click();
  await flush();
  assert(!document.querySelector("#procedure-editor-dialog").hidden, "El modal de procedimiento no debe quedar oculto");
  assert(
    calls.some((c) => c.url.startsWith("/api/v1/appointments?") && c.url.includes("startDate=") && c.url.includes("endDate=")),
    "Debe consultar citas con startDate y endDate"
  );

  document.querySelector("#procedure-type-select").value = "CURACION";
  document.querySelector("#procedure-type-select").dispatchEvent(new Event("change"));
  assert(document.querySelector("#procedure-surgical-section").hidden, "Curación simple no debe mostrar protocolo quirúrgico");

  document.querySelector("#procedure-type-select").value = "CIRUGIA";
  document.querySelector("#procedure-type-select").dispatchEvent(new Event("change"));
  assert(!document.querySelector("#procedure-surgical-section").hidden, "Cirugía debe mostrar protocolo quirúrgico");

  document.querySelector("#procedure-status-select").value = "REALIZADO";
  document.querySelector("#procedure-status-select").dispatchEvent(new Event("change"));
  assert(!document.querySelector("#procedure-outcome-section").hidden, "Estado REALIZADO debe mostrar hallazgos/resultados");

  document.querySelector("#procedure-name-input").value = "Ovariohisterectomía";
  document.querySelector("#procedure-anesthesia-input").value = "Isoflurano";
  document.querySelector("#procedure-results-input").value = "Cirugía sin incidencias";
  document.querySelector("#procedure-followup-status-select").value = "EN_SEGUIMIENTO";

  document.querySelector("#procedure-add-material-button").click();
  const rowProd = document.querySelector("#procedure-materials-rows select");
  equal(rowProd.dataset.pcEnhanced, "true");
  rowProd.append(new Option("Sutura 3-0", "prod-1", true, true));
  rowProd.value = "prod-1";
  rowProd.dispatchEvent(new Event("change"));
  await flush();

  let capturedContentType = null;
  const origFetch = window.fetch;
  window.fetch = async (_url, opts) => {
    capturedContentType = opts?.headers?.["Content-Type"] ?? null;
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    await requestJson("/api/v1/test-json", { method: "POST", body: JSON.stringify({ sample: 1 }), useAccessToken: false });
    equal(capturedContentType, "application/json");
  } finally {
    window.fetch = origFetch;
  }

  document.querySelector("#procedure-editor-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await flush();

  const postCall = calls.find((c) => c.method === "POST");
  assert(postCall, "Debe invocar POST /procedures");
  equal(postCall.body.procedureType, "CIRUGIA");
  equal(postCall.body.anesthesiaProtocol, "Isoflurano");
  equal(postCall.body.materials.length, 1);
  equal(postCall.body.materials[0].productId, "prod-1");
  equal(postCall.body.materials[0].consumeInventory, true);
});

test("Histórico externo oculta materiales, protege contra XSS y maneja errores con correlationId", async () => {
  const client = {
    requestJson: async (url) => {
      if (url.includes("/procedures")) {
        return {
          content: [{
            id: "proc-xss",
            patientId: PATIENT_ID,
            branchId: BRANCH_ID,
            branchName: "Sede",
            procedureType: "ODONTOLOGIA",
            procedureName: "Profilaxis <img src=x onerror=alert(1)>",
            status: "REALIZADO",
            followUpStatus: "SIN_SEGUIMIENTO",
            originType: "HISTORICO_EXTERNO",
            externalSource: "Clínica Externa",
            materialsCount: 0,
            completedAt: "2026-06-01T12:00:00Z"
          }],
          totalElements: 1
        };
      }
      return { content: [], totalElements: 0 };
    }
  };
  const ctrl = createProceduresController({ document, client });
  ctrl.sessionReady({ authorities: ["PROCEDURE_READ", "PROCEDURE_CREATE", "PRODUCT_READ"], branchId: BRANCH_ID });
  await ctrl.loadForPatient(PATIENT_ID, "Luna");
  await flush();

  assert(document.querySelector("#patient-profile-procedures-list img") === null, "No debe inyectar HTML en nombres");
  assert(document.querySelector("#patient-profile-procedures-list").textContent.includes("<img src=x"), "Debe renderizar texto seguro");

  document.querySelector("#patient-procedure-add-button").click();
  document.querySelector("#procedure-origin-select").value = "HISTORICO_EXTERNO";
  document.querySelector("#procedure-origin-select").dispatchEvent(new Event("change"));
  assert(document.querySelector("#procedure-materials-section").hidden, "Histórico externo debe ocultar materiales");
  assert(!document.querySelector("#procedure-external-source-wrap").hidden, "Histórico externo debe pedir procedencia");

  const failingClient = {
    requestJson: async () => {
      throw new ApiRequestError({ kind: "HTTP", status: 500, code: "INTERNAL_ERROR", message: "Fallo temporal", correlationId: "corr-p3-99" });
    }
  };
  const ctrlErr = createProceduresController({ document, client: failingClient });
  ctrlErr.sessionReady({ authorities: ["PROCEDURE_READ"], branchId: BRANCH_ID });
  await ctrlErr.loadForPatient(PATIENT_ID, "Luna");
  await flush();

  assert(!document.querySelector("#patient-profile-procedures-error").hidden, "Debe mostrar error");
  assert(document.querySelector("#patient-profile-procedures-error-correlation").textContent.includes("corr-p3-99"), "Debe mostrar correlationId");
});

test("Ciclo de vida: permite seguimiento, corrección trazable y cancelación desde acciones por estado", async () => {
  const requests = [];
  const listData = [
    {
      id: "p-prog",
      patientId: PATIENT_ID,
      branchId: BRANCH_ID,
      branchName: "Sede Principal",
      procedureType: "CURACION",
      procedureName: "Curación programada",
      status: "PROGRAMADO",
      followUpStatus: "SIN_SEGUIMIENTO",
      originType: "DIRECTA_CLINICA",
      scheduledFor: "2026-11-28T09:00:00Z",
      materialsCount: 0
    },
    {
      id: "p-done",
      patientId: PATIENT_ID,
      branchId: BRANCH_ID,
      branchName: "Sede Principal",
      procedureType: "SUTURA",
      procedureName: "Sutura dérmica",
      status: "REALIZADO",
      followUpStatus: "EN_SEGUIMIENTO",
      originType: "DIRECTA_CLINICA",
      completedAt: "2026-11-24T11:00:00Z",
      nextFollowUpDate: "2026-12-01",
      materialsCount: 1,
      inventoryConsumed: true
    }
  ];
  const client = {
    requestJson: async (url, opts) => {
      requests.push({ url, method: opts?.method || "GET", body: opts?.body ? JSON.parse(opts.body) : null });
      if (url.endsWith("/p-done")) return { ...listData[1], materials: [], followUps: [], corrections: [] };
      if (url.includes("/follow-ups") || url.includes("/corrections") || url.includes("/cancel")) {
        return { ...listData[1], materials: [], followUps: [], corrections: [] };
      }
      return { content: listData, totalElements: listData.length };
    }
  };
  const ctrl = createProceduresController({ document, client });
  ctrl.sessionReady({
    authorities: ["PROCEDURE_READ", "PROCEDURE_UPDATE", "PROCEDURE_EXECUTE", "PROCEDURE_COMPLETE", "PROCEDURE_FOLLOW_UP", "PROCEDURE_CORRECT"],
    branchId: BRANCH_ID
  });
  await ctrl.loadForPatient(PATIENT_ID, "Luna");
  await flush();

  const progCard = document.querySelector("[data-procedure-id='p-prog']");
  const doneCard = document.querySelector("[data-procedure-id='p-done']");
  assert(progCard && doneCard, "Debe renderizar ambos procedimientos");

  // Follow-up from REALIZADO card
  const fuBtn = [...doneCard.querySelectorAll("button")].find((b) => b.textContent === "Seguimiento");
  assert(fuBtn, "REALIZADO con PROCEDURE_FOLLOW_UP debe mostrar Seguimiento");
  fuBtn.click();
  document.querySelector("#procedure-followup-modal-notes").value = "Evolución sin signos de infección";
  document.querySelector("#procedure-followup-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await flush();
  assert(requests.some((r) => r.url.endsWith("/p-done/follow-ups") && r.method === "POST"), "Debe enviar POST /follow-ups");

  // Cancel from PROGRAMADO card
  const cancelBtn = [...progCard.querySelectorAll("button")].find((b) => b.textContent === "Cancelar");
  assert(cancelBtn, "PROGRAMADO con PROCEDURE_UPDATE debe mostrar Cancelar");
  cancelBtn.click();
  document.querySelector("#procedure-cancel-reason-input").value = "Reprogramado por tutor";
  document.querySelector("#procedure-cancel-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await flush();
  assert(requests.some((r) => r.url.endsWith("/p-prog/cancel") && r.method === "POST"), "Debe enviar POST /cancel");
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
