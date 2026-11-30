import { createPreventiveCareController } from "../assets/js/preventive-care-controller.js";

const PATIENT_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const tests = [];

function test(name, fn) { tests.push({ name, fn }); }
function assert(cond, msg = "Assertion failed") { if (!cond) throw new Error(msg); }
function equal(a, b) { if (a !== b) throw new Error(`Se esperaba "${b}" y se recibió "${a}"`); }
async function flush() { await new Promise((r) => setTimeout(r, 20)); }

test("RBAC: sin permisos de creación oculta botones + Registrar vacuna y + Registrar desparasitación", async () => {
  const client = {
    requestJson: async (url) => ({ content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 })
  };
  const ctrl = createPreventiveCareController({ document, client });
  ctrl.sessionReady({ authorities: ["VACCINATION_READ", "DEWORMING_READ"] });
  await ctrl.loadForPatient(PATIENT_ID, "Max");
  await flush();

  assert(document.querySelector("#patient-vaccination-add-button").hidden, "No debe mostrar + Registrar vacuna");
  assert(document.querySelector("#patient-deworming-add-button").hidden, "No debe mostrar + Registrar desparasitación");
  assert(!document.querySelector("#patient-profile-vaccinations-empty").hidden, "Debe mostrar estado vacío de vacunas");
  assert(!document.querySelector("#patient-profile-dewormings-empty").hidden, "Debe mostrar estado vacío de desparasitación");
});

test("Vacunación: registra vacuna directa con consumo de inventario y muestra control próximo", async () => {
  const vacs = [];
  const client = {
    requestJson: async (url, opts) => {
      if (url.includes("/vaccinations") && opts?.method === "POST") {
        const body = JSON.parse(opts.body);
        assert(body.consumeInventory === true, "Debe enviar consumeInventory=true");
        const created = {
          id: "v-1",
          patientId: PATIENT_ID,
          vaccineName: body.vaccineName,
          batchNumber: "LOTE-VIG",
          originType: body.originType,
          status: "ADMINISTRADA",
          controlStatus: "PROXIMO",
          nextDueDate: body.nextDueDate,
          veterinarianFullName: "Dra. Ruiz",
          inventoryConsumed: true,
          administeredAt: "2026-11-25T15:00:00Z"
        };
        vacs.push(created);
        return created;
      }
      if (url.includes("/vaccinations")) return { content: [...vacs], page: 0, size: 20, totalElements: vacs.length, totalPages: 1 };
      return { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 };
    }
  };
  const ctrl = createPreventiveCareController({ document, client });
  ctrl.sessionReady({ authorities: ["VACCINATION_READ", "VACCINATION_CREATE", "DEWORMING_READ", "PRODUCT_READ"] });
  await ctrl.loadForPatient(PATIENT_ID, "Max");
  await flush();

  document.querySelector("#patient-vaccination-add-button").click();
  document.querySelector("#preventive-name-input").value = "Antirrábica";
  document.querySelector("#preventive-product-select").value = "prod-1";
  document.querySelector("#preventive-consume-checkbox").checked = true;
  document.querySelector("#preventive-next-due-input").value = "2026-12-05";
  document.querySelector("#preventive-care-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await flush();

  equal(document.querySelector("#patient-profile-vaccinations-count").textContent, "1");
  const listText = document.querySelector("#patient-profile-vaccinations-list").textContent;
  assert(listText.includes("Antirrábica"), "Debe mostrar nombre de vacuna");
  assert(listText.includes("Control próximo"), "Debe mostrar estado de próximo control");
  assert(listText.includes("Descontado de inventario"), "Debe indicar consumo de inventario");
});

test("Desparasitación histórica externa oculta inventario y no descuenta stock", async () => {
  const dews = [];
  const client = {
    requestJson: async (url, opts) => {
      if (url.includes("/dewormings") && opts?.method === "POST") {
        const body = JSON.parse(opts.body);
        assert(body.originType === "HISTORICO_EXTERNO", "Debe enviar HISTORICO_EXTERNO");
        assert(body.consumeInventory === false, "Histórico externo no debe descontar inventario");
        const created = {
          id: "d-1",
          patientId: PATIENT_ID,
          dewormingType: body.dewormingType,
          productName: body.productName,
          originType: "HISTORICO_EXTERNO",
          externalSource: body.externalSource,
          status: "HISTORICA",
          controlStatus: "VENCIDO",
          nextDueDate: "2026-10-01",
          inventoryConsumed: false,
          administeredAt: "2026-07-01T12:00:00Z"
        };
        dews.push(created);
        return created;
      }
      if (url.includes("/dewormings")) return { content: [...dews], page: 0, size: 20, totalElements: dews.length, totalPages: 1 };
      return { content: [], page: 0, size: 20, totalElements: 0, totalPages: 0 };
    }
  };
  const ctrl = createPreventiveCareController({ document, client });
  ctrl.sessionReady({ authorities: ["VACCINATION_READ", "DEWORMING_READ", "DEWORMING_CREATE", "PRODUCT_READ"] });
  await ctrl.loadForPatient(PATIENT_ID, "Max");
  await flush();

  document.querySelector("#patient-deworming-add-button").click();
  document.querySelector("#preventive-origin-select").value = "HISTORICO_EXTERNO";
  document.querySelector("#preventive-origin-select").dispatchEvent(new Event("change"));
  assert(document.querySelector("#preventive-inventory-section").hidden, "Histórico externo debe ocultar sección de inventario");

  document.querySelector("#preventive-deworming-type-select").value = "INTERNA";
  document.querySelector("#preventive-name-input").value = "Drontal";
  document.querySelector("#preventive-external-source-input").value = "Clínica Externa";
  document.querySelector("#preventive-care-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await flush();

  const listText = document.querySelector("#patient-profile-dewormings-list").textContent;
  assert(listText.includes("Drontal"), "Debe mostrar producto desparasitante");
  assert(listText.includes("Control vencido"), "Debe mostrar control vencido");
  assert(listText.includes("Clínica Externa"), "Debe mostrar procedencia externa");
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
