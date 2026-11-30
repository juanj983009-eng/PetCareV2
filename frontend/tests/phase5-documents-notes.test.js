import { ApiRequestError } from "../assets/js/api-client.js";
import { createClinicalNotesDocumentsController } from "../assets/js/clinical-notes-documents-controller.js";

const PATIENT_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const BRANCH_ID = "bbbbbbbb-2222-4222-8222-222222222222";
const DOC_ID = "cccccccc-3333-4333-8333-333333333333";
const NOTE_ID = "dddddddd-4444-4444-8444-444444444444";

const tests = [];
function test(name, fn) { tests.push({ name, fn }); }
function assert(cond, msg) { if (!cond) throw new Error(msg || "Assertion failed"); }
function equal(a, b) { if (a !== b) throw new Error(`Se esperaba "${b}" y se recibió "${a}"`); }

test("RBAC oculta secciones sin permisos y restringe botones en solo lectura", async () => {
  const client = {
    requestJson: async (url) => {
      if (url.includes("/documents")) {
        return { uploadEnabled: true, content: [], totalElements: 0 };
      }
      return { content: [], totalElements: 0 };
    }
  };
  const ctrl = createClinicalNotesDocumentsController({ document, client });

  ctrl.sessionReady({ authorities: ["PATIENT_READ"], branchId: BRANCH_ID });
  await ctrl.loadForPatient(PATIENT_ID);
  assert(document.querySelector("#patient-profile-documents-card").hidden, "Sin CLINICAL_DOCUMENT_READ oculta documentos");
  assert(document.querySelector("#patient-profile-notes-card").hidden, "Sin CLINICAL_NOTE_READ oculta notas");

  ctrl.sessionReady({ authorities: ["CLINICAL_DOCUMENT_READ", "CLINICAL_NOTE_READ"], branchId: BRANCH_ID });
  await ctrl.loadForPatient(PATIENT_ID);
  assert(!document.querySelector("#patient-profile-documents-card").hidden, "Con CLINICAL_DOCUMENT_READ muestra documentos");
  assert(!document.querySelector("#patient-profile-notes-card").hidden, "Con CLINICAL_NOTE_READ muestra notas");
  assert(document.querySelector("#patient-document-add-button").hidden, "Solo lectura oculta botón de carga");
  assert(document.querySelector("#patient-note-add-button").hidden, "Solo lectura oculta botón de nueva nota");
  ctrl.reset();
});

test("Bandera uploadEnabled=false oculta carga y muestra aviso informativo", async () => {
  const client = {
    requestJson: async () => ({
      uploadEnabled: false,
      content: [],
      totalElements: 0
    })
  };
  const ctrl = createClinicalNotesDocumentsController({ document, client });
  ctrl.sessionReady({ authorities: ["CLINICAL_DOCUMENT_READ", "CLINICAL_DOCUMENT_UPLOAD"], branchId: BRANCH_ID });
  await ctrl.loadForPatient(PATIENT_ID);

  assert(document.querySelector("#patient-document-add-button").hidden, "Con uploadEnabled=false debe ocultar botón subir");
  assert(!document.querySelector("#patient-profile-documents-disabled-notice").hidden, "Debe mostrar aviso de carga deshabilitada");
  ctrl.reset();
});

test("Renderizado seguro XSS-safe y descarga autenticada vía requestBlob", async () => {
  const blobCalls = [];
  const client = {
    requestJson: async (url) => {
      if (url.includes("/documents")) {
        return {
          uploadEnabled: true,
          content: [{
            id: DOC_ID,
            title: "<img src=x onerror=alert(1)>",
            documentType: "LABORATORIO",
            originalFilename: "lab.pdf",
            sizeBytes: 2048,
            createdAt: "2026-11-26T15:00:00Z",
            uploadedByName: "Dra. Elena"
          }],
          totalElements: 1
        };
      }
      return {
        content: [{
          id: NOTE_ID,
          noteType: "EVOLUCION",
          content: "<script>alert('xss')</script> Evolución estable",
          authorName: "Dr. Carlos",
          createdAt: "2026-11-26T15:10:00Z"
        }],
        totalElements: 1
      };
    },
    requestBlob: async (url) => {
      blobCalls.push(url);
      return { blob: new Blob(["%PDF-1.4"], { type: "application/pdf" }), filename: "lab.pdf" };
    }
  };

  const ctrl = createClinicalNotesDocumentsController({ document, client });
  ctrl.sessionReady({ authorities: ["CLINICAL_DOCUMENT_READ", "CLINICAL_NOTE_READ"], branchId: BRANCH_ID });
  await ctrl.loadForPatient(PATIENT_ID);

  assert(document.querySelector("#patient-profile-documents-list img") === null, "Título de documento no debe inyectar HTML");
  assert(document.querySelector("#patient-profile-notes-list script") === null, "Contenido de nota no debe inyectar script");

  const dlBtn = document.querySelector("#patient-profile-documents-list button");
  assert(dlBtn && dlBtn.textContent === "Descargar", "Debe existir botón Descargar");
  const origAnchorClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {};
  try {
    dlBtn.click();
    await new Promise((r) => setTimeout(r, 20));
  } finally {
    HTMLAnchorElement.prototype.click = origAnchorClick;
  }
  equal(blobCalls.length, 1);
  assert(blobCalls[0].endsWith(`/api/v1/patients/${PATIENT_ID}/documents/${DOC_ID}/download`), "Descarga debe usar endpoint autenticado");
  ctrl.reset();
});

test("Registro de nota clínica append-only y manejo de error de validación/carga", async () => {
  const calls = [];
  const notes = [];
  const client = {
    requestJson: async (url, opts = {}) => {
      calls.push({ url, method: opts.method || "GET", body: opts.body });
      if (url.includes("/notes") && opts.method === "POST") {
        const parsed = JSON.parse(opts.body);
        const created = {
          id: NOTE_ID,
          noteType: parsed.noteType,
          content: parsed.content,
          authorName: "Dra. Elena",
          createdAt: "2026-11-26T15:20:00Z"
        };
        notes.push(created);
        return created;
      }
      if (url.includes("/notes")) {
        return { content: notes, totalElements: notes.length };
      }
      if (url.includes("/documents") && opts.method === "POST") {
        throw new ApiRequestError("No se permiten archivos SVG, HTML ni scripts.", {
          status: 415,
          code: "UNSUPPORTED_MEDIA_TYPE",
          correlationId: "corr-415"
        });
      }
      return { uploadEnabled: true, content: [], totalElements: 0 };
    }
  };

  const ctrl = createClinicalNotesDocumentsController({ document, client });
  ctrl.sessionReady({
    authorities: ["CLINICAL_DOCUMENT_READ", "CLINICAL_DOCUMENT_UPLOAD", "CLINICAL_NOTE_READ", "CLINICAL_NOTE_CREATE"],
    branchId: BRANCH_ID
  });
  await ctrl.loadForPatient(PATIENT_ID);

  document.querySelector("#patient-note-add-button").click();
  document.querySelector("#clinical-note-type-select").value = "POSTOPERATORIO";
  document.querySelector("#clinical-note-content-input").value = "Herida limpia y sin edema.";
  document.querySelector("#clinical-note-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await new Promise((r) => setTimeout(r, 20));

  equal(notes.length, 1);
  equal(document.querySelector("#patient-profile-notes-count").textContent, "1");

  // Validar error cuando falta archivo en carga de documento
  document.querySelector("#patient-document-add-button").click();
  document.querySelector("#clinical-document-title-input").value = "Placa sin archivo";
  document.querySelector("#clinical-document-form").dispatchEvent(new Event("submit", { cancelable: true }));
  await new Promise((r) => setTimeout(r, 20));
  assert(!document.querySelector("#clinical-document-form-error").hidden, "Debe mostrar error si falta archivo");
  ctrl.reset();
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
