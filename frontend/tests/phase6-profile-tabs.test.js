import { createPatientsController } from "../assets/js/patients-controller.js";
import { parseHashRoute, formatHashRoute } from "../assets/js/navigation-router.js";

const PID_A = "aaaaaaaa-1111-4111-8111-111111111111";
const PID_B = "bbbbbbbb-2222-4222-8222-222222222222";

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function assert(cond, msg) { if (!cond) throw new Error(msg || "Assertion failed"); }
function equal(a, b) { if (a !== b) throw new Error(`Se esperaba "${b}" y se recibió "${a}"`); }

test("Rutas de hash preservan pestaña del perfil y Resumen es el default limpio", () => {
  equal(formatHashRoute({ module: "patient-profile", patientId: PID_A, tab: "resumen" }), `#/pacientes/${PID_A}`);
  equal(formatHashRoute({ module: "patient-profile", patientId: PID_A, tab: "vacunas" }), `#/pacientes/${PID_A}?tab=vacunas`);
  const parsed = parseHashRoute(`#/pacientes/${PID_A}?tab=tratamientos`);
  equal(parsed.module, "patient-profile");
  equal(parsed.patientId, PID_A);
  equal(parsed.tab, "tratamientos");
});

test("8 pestañas, navegación por teclado, alergias persistentes y carga bajo demanda", async () => {
  const calls = [];
  const client = {
    requestJson: async (url) => {
      calls.push(url);
      if (url.endsWith(`/patients/${PID_A}`)) {
        return {
          id: PID_A, name: "Luna", species: "CANINO", breed: "Mestizo", sex: "HEMBRA", status: "ACTIVO",
          owner: { fullName: "Carlos", phone: "999", email: "c@test.local" },
          medicalRecord: { history: "Sin cirugías previas", allergies: "", medicalAlerts: "" }
        };
      }
      if (url.includes("/allergies")) return [{ id: "al1", allergen: "Penicilina", severity: "SEVERA", status: "ACTIVA" }];
      if (url.includes("/consultations")) {
        return {
          items: [
            { id: "c1", startedAt: "2026-10-01T10:00:00Z", status: "FINALIZADA", reason: "Control 1", vitalSigns: { weightKg: 12.5, temperatureCelsius: 38.4 } },
            { id: "c2", startedAt: "2026-11-01T10:00:00Z", status: "FINALIZADA", reason: "Control 2", vitalSigns: { weightKg: 13.2, temperatureCelsius: 38.5, heartRateBpm: 95 } }
          ],
          totalPages: 1
        };
      }
      if (url.includes("/appointments")) return { items: [{ id: "ap1", patientId: PID_A, scheduledAt: "2026-12-01T09:00:00Z", status: "CONFIRMADA", reason: "Vacuna anual" }] };
      if (url.includes("/upcoming-controls")) return { content: [{ treatmentName: "Dermatitis", nextFollowUpDate: "2026-12-10", nextControlAppointmentId: null }] };
      return { content: [], totalElements: 0 };
    }
  };

  let lastTabSync = null;
  const ctrl = createPatientsController({
    document,
    client,
    onProfileTabChanged: (_id, tab) => { lastTabSync = tab; }
  });
  ctrl.sessionReady({
    authorities: [
      "PATIENT_READ", "CONSULTATION_READ", "APPOINTMENT_READ",
      "VACCINATION_READ", "DEWORMING_READ", "TREATMENT_READ",
      "PROCEDURE_READ", "CLINICAL_DOCUMENT_READ", "CLINICAL_NOTE_READ"
    ]
  });

  await ctrl.openPatientProfile(PID_A);
  await new Promise((r) => setTimeout(r, 30));

  // Por defecto abre Resumen y no dispara cargas de vacunas/notas/documentos
  equal(document.querySelector("#patient-tab-resumen").getAttribute("aria-selected"), "true");
  assert(!document.querySelector("#patient-tab-panel-resumen").hidden, "Resumen debe estar visible");
  assert(document.querySelector("#patient-tab-panel-vacunas").hidden, "Vacunas debe iniciar oculta");
  assert(!calls.some((u) => u.includes("/vaccinations")), "No debe cargar vacunas antes de abrir su pestaña");
  assert(!document.querySelector("#patient-profile-medical-alerts-banner").hidden, "Alergias deben mostrarse");
  assert(document.querySelector("#patient-summary-weight-chart svg") !== null, "Con >=2 mediciones debe renderizar gráfico SVG");
  equal(document.querySelector("#patient-summary-kpi-weight").textContent, "13.2 kg");

  // Cambiar con teclado a Historia y luego click a Vacunas
  const resTab = document.querySelector("#patient-tab-resumen");
  resTab.focus();
  document.querySelector("#patient-profile-tabs").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  equal(document.querySelector("#patient-tab-historia").getAttribute("aria-selected"), "true");
  equal(lastTabSync, "historia");
  assert(!document.querySelector("#patient-profile-medical-alerts-banner").hidden, "Alergias siguen visibles en Historia");

  document.querySelector("#patient-tab-vacunas").click();
  await new Promise((r) => setTimeout(r, 20));
  assert(calls.some((u) => u.includes("/vaccinations")), "Debe cargar vacunas al activar su pestaña");
  equal(lastTabSync, "vacunas");
});

test("Medición única de peso no dibuja gráfico y permisos limitados ocultan pestañas no autorizadas", async () => {
  const client = {
    requestJson: async (url) => {
      if (url.endsWith(`/patients/${PID_B}`)) {
        return {
          id: PID_B, name: "Milo", species: "FELINO", breed: "Siamés", sex: "MACHO", status: "ACTIVO",
          owner: { fullName: "Ana", phone: "888", email: "a@test.local" },
          medicalRecord: { history: "", allergies: "", medicalAlerts: "" }
        };
      }
      if (url.includes("/allergies")) return [];
      if (url.includes("/consultations")) {
        return {
          items: [{ id: "c1", startedAt: "2026-11-10T10:00:00Z", status: "FINALIZADA", vitalSigns: { weightKg: 4.1 } }],
          totalPages: 1
        };
      }
      return { content: [], items: [] };
    }
  };

  const ctrl = createPatientsController({ document, client });
  ctrl.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ"] });
  await ctrl.openPatientProfile(PID_B, { tab: "vacunas" });
  await new Promise((r) => setTimeout(r, 30));

  // Sin VACCINATION_READ debe caer a Resumen y ocultar la pestaña Vacunas
  equal(document.querySelector("#patient-tab-resumen").getAttribute("aria-selected"), "true");
  assert(document.querySelector("#patient-tab-vacunas").hidden, "Sin VACCINATION_READ oculta pestaña Vacunas");
  assert(document.querySelector("#patient-summary-weight-chart").hidden, "Con 1 sola medición NO dibuja gráfico");
  equal(document.querySelector("#patient-summary-kpi-weight").textContent, "4.1 kg");
  assert(document.querySelector("#patient-profile-no-alerts span").textContent.includes("sin evaluación previa"),
    "Debe distinguir ausencia de registros de ausencia evaluada");
});

test("Resumen solicita citas por patientId en 30 días, muestra Programada sin convertirla en Confirmada y distingue errores", async () => {
  const apptUrls = [];
  const clientOk = {
    requestJson: async (url) => {
      if (url.endsWith(`/patients/${PID_A}`)) {
        return {
          id: PID_A, name: "Luna", species: "CANINO", breed: "Mestizo", sex: "HEMBRA", status: "ACTIVO",
          owner: { fullName: "Carlos", phone: "999", email: "c@test.local" },
          medicalRecord: { history: "", allergies: "", medicalAlerts: "" }
        };
      }
      if (url.includes("/allergies")) return [];
      if (url.includes("/consultations")) return { items: [], totalPages: 0 };
      if (url.includes("/appointments")) {
        apptUrls.push(url);
        return {
          content: [{ id: "ap1", patientId: PID_A, startsAt: "2026-12-01T09:00:00Z", status: "PROGRAMADA", appointmentType: "VACUNACION" }]
        };
      }
      return { content: [] };
    }
  };

  const ctrl = createPatientsController({ document, client: clientOk });
  ctrl.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ", "APPOINTMENT_READ"] });
  await ctrl.openPatientProfile(PID_A);
  await new Promise((r) => setTimeout(r, 30));

  assert(apptUrls.length === 1 && apptUrls[0].includes(`patientId=${PID_A}`) && apptUrls[0].includes("endDate="),
    "Debe enviar patientId y endDate al consultar Agenda");
  const kpiMeta = document.querySelector("#patient-summary-kpi-appointment-meta").textContent;
  assert(kpiMeta.includes("Programada") && !kpiMeta.includes("confirmada"),
    `Una cita PROGRAMADA no debe mostrarse como confirmada (recibido: ${kpiMeta})`);

  // Caso error en Agenda: debe distinguirse de una búsqueda exitosa sin citas
  const clientErr = {
    requestJson: async (url) => {
      if (url.includes("/appointments")) throw new Error("Fallo de red simulado");
      return clientOk.requestJson(url);
    }
  };
  const ctrlErr = createPatientsController({ document, client: clientErr });
  ctrlErr.sessionReady({ authorities: ["PATIENT_READ", "CONSULTATION_READ", "APPOINTMENT_READ"] });
  await ctrlErr.openPatientProfile(PID_A);
  await new Promise((r) => setTimeout(r, 30));

  equal(document.querySelector("#patient-summary-kpi-appointment").textContent, "Error al consultar");
  assert(document.querySelector("#patient-summary-agenda-empty").textContent.includes("No fue posible consultar"),
    "Debe informar error de consulta en lugar de ausencia de citas");
});

async function run() {
  const summary = document.querySelector("#test-summary");
  const list = document.querySelector("#test-results");
  let passed = 0;
  for (const t of tests) {
    const li = document.createElement("li");
    try {
      await t.fn();
      passed += 1;
      li.textContent = `PASS: ${t.name}`;
      li.className = "text-success";
    } catch (err) {
      li.textContent = `FAIL: ${t.name} -> ${err.message}`;
      li.className = "text-danger fw-bold";
    }
    list.append(li);
  }
  summary.textContent = `${passed}/${tests.length} pruebas aprobadas.`;
  summary.dataset.testStatus = passed === tests.length ? "passed" : "failed";
}

run();
