import { ApiRequestError } from "./api-client.js";
import { enhanceSelect } from "./custom-controls.js";

const DOC_READ = "CLINICAL_DOCUMENT_READ";
const DOC_UPLOAD = "CLINICAL_DOCUMENT_UPLOAD";
const NOTE_READ = "CLINICAL_NOTE_READ";
const NOTE_CREATE = "CLINICAL_NOTE_CREATE";

const DOC_TYPE_LABELS = Object.freeze({
  LABORATORIO: "Laboratorio",
  IMAGEN: "Imagen",
  CERTIFICADO: "Certificado",
  INFORME: "Informe",
  CONSENTIMIENTO: "Consentimiento",
  OTRO: "Otro"
});

const NOTE_TYPE_LABELS = Object.freeze({
  EVOLUCION: "Evolución",
  POSTOPERATORIO: "Postoperatorio",
  ADMINISTRATIVA: "Administrativa"
});

export function createClinicalNotesDocumentsController({ document, client }) {
  const el = resolveElements(document);
  let perms = {};
  let activePatientId = null;
  let activeBranchId = null;
  let activeBranchTimeZone = null;
  let docReqId = 0;
  let noteReqId = 0;
  let saving = false;

  function isControllerActive() {
    return !document.__petcarePhase5Controller || document.__petcarePhase5Controller === instance;
  }

  el.docFilter?.addEventListener("change", () => isControllerActive() && activePatientId && loadDocuments(activePatientId));
  el.docResetFilterBtn?.addEventListener("click", () => {
    if (!isControllerActive() || !el.docFilter) return;
    el.docFilter.value = "";
    el.docFilter.dispatchEvent(new Event("change", { bubbles: true }));
  });
  el.docRetry?.addEventListener("click", () => isControllerActive() && activePatientId && loadDocuments(activePatientId));
  el.docAddBtn?.addEventListener("click", () => isControllerActive() && openDocDialog());
  el.docCloseBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.docDialog));
  el.docCancelBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.docDialog));
  el.docForm?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    if (isControllerActive()) handleDocSubmit();
  });

  el.noteFilter?.addEventListener("change", () => isControllerActive() && activePatientId && loadNotes(activePatientId));
  el.noteResetFilterBtn?.addEventListener("click", () => {
    if (!isControllerActive() || !el.noteFilter) return;
    el.noteFilter.value = "";
    el.noteFilter.dispatchEvent(new Event("change", { bubbles: true }));
  });
  el.noteRetry?.addEventListener("click", () => isControllerActive() && activePatientId && loadNotes(activePatientId));
  el.noteAddBtn?.addEventListener("click", () => isControllerActive() && openNoteDialog());
  el.noteCloseBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.noteDialog));
  el.noteCancelBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.noteDialog));
  el.noteForm?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    if (isControllerActive()) handleNoteSubmit();
  });

  function sessionReady(identity) {
    const auths = new Set(identity?.authorities ?? []);
    perms = {
      docRead: auths.has(DOC_READ),
      docUpload: auths.has(DOC_UPLOAD),
      noteRead: auths.has(NOTE_READ),
      noteCreate: auths.has(NOTE_CREATE)
    };
    activeBranchId = identity?.branchId ?? null;
    activeBranchTimeZone = identity?.branchTimeZone ?? identity?.timeZone ?? null;
    if (el.docAddBtn) el.docAddBtn.hidden = true;
    if (el.docAddPlaceholder) el.docAddPlaceholder.hidden = true;
    if (el.noteAddBtn) el.noteAddBtn.hidden = !perms.noteCreate;
  }

  function reset() {
    perms = {};
    activePatientId = null;
    activeBranchId = null;
    docReqId += 1;
    noteReqId += 1;
    if (el.docCard) el.docCard.hidden = true;
    if (el.noteCard) el.noteCard.hidden = true;
    if (el.docAddBtn) el.docAddBtn.hidden = true;
    if (el.docAddPlaceholder) el.docAddPlaceholder.hidden = true;
    if (el.docDisabledNotice) el.docDisabledNotice.hidden = true;
    if (el.docList) el.docList.replaceChildren();
    if (el.noteList) el.noteList.replaceChildren();
    if (el.docCount) el.docCount.hidden = true;
    if (el.noteCount) el.noteCount.hidden = true;
  }

  async function loadForPatient(patientId, { lazy = false } = {}) {
    activePatientId = patientId;
    docReqId += 1;
    noteReqId += 1;
    if (el.docAddBtn) el.docAddBtn.hidden = true;
    if (el.docAddPlaceholder) el.docAddPlaceholder.hidden = true;
    if (el.docDisabledNotice) el.docDisabledNotice.hidden = true;
    if (el.docCount) el.docCount.hidden = true;
    if (el.docCard) {
      el.docCard.hidden = !perms.docRead;
      if (perms.docRead && !lazy) await loadDocuments(patientId);
    }
    if (el.noteCard) {
      el.noteCard.hidden = !perms.noteRead;
      if (perms.noteRead && !lazy) await loadNotes(patientId);
    }
  }

  async function ensureDocumentsLoaded() {
    if (!perms.docRead || !activePatientId) return;
    await loadDocuments(activePatientId);
  }

  async function ensureNotesLoaded() {
    if (!perms.noteRead || !activePatientId) return;
    await loadNotes(activePatientId);
  }

  async function loadDocuments(patientId) {
    const reqId = ++docReqId;
    setDocState("loading");
    try {
      const params = new URLSearchParams({ page: "0", size: "50" });
      if (el.docFilter?.value) params.set("documentType", el.docFilter.value);
      const data = await client.requestJson(`/api/v1/patients/${patientId}/documents?${params.toString()}`);
      if (reqId !== docReqId || patientId !== activePatientId) return;

      const uploadEnabled = data?.uploadEnabled !== false;
      if (el.docDisabledNotice) el.docDisabledNotice.hidden = uploadEnabled;
      if (el.docAddBtn) el.docAddBtn.hidden = !perms.docUpload || !uploadEnabled;

      const items = Array.isArray(data?.content) ? data.content : [];
      if (el.docCount) {
        el.docCount.textContent = String(data?.totalElements ?? items.length);
        el.docCount.hidden = false;
      }
      el.docList.replaceChildren();
      if (items.length === 0) {
        setDocState("empty");
        return;
      }
      for (const doc of items) {
        el.docList.append(buildDocumentCard(doc));
      }
      setDocState("content");
    } catch (error) {
      if (reqId !== docReqId || patientId !== activePatientId) return;
      setDocState("error", error);
    }
  }

  function buildDocumentCard(doc) {
    const card = document.createElement("article");
    card.className = "pc-doc-row";
    card.dataset.documentId = doc.id;

    const lead = document.createElement("div");
    lead.className = "pc-doc-row-lead";

    const iconWrap = document.createElement("span");
    iconWrap.className = "pc-doc-row-icon";
    iconWrap.setAttribute("aria-hidden", "true");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z");
    const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    poly.setAttribute("points", "14 2 14 8 20 8");
    svg.append(path, poly);
    iconWrap.append(svg);

    const info = document.createElement("div");
    info.className = "pc-doc-row-info";
    const title = document.createElement("div");
    title.className = "pc-doc-row-title";
    title.textContent = doc.title || doc.originalFilename || "Documento clínico";

    const meta = document.createElement("div");
    meta.className = "pc-doc-row-meta";
    const parts = [DOC_TYPE_LABELS[doc.documentType] ?? doc.documentType];
    if (doc.originalFilename && doc.originalFilename !== doc.title) parts.push(doc.originalFilename);
    if (Number(doc.sizeBytes) > 0) {
      parts.push(`${Math.max(1, Math.round(Number(doc.sizeBytes) / 1024))} KB`);
    }
    if (doc.createdAt) {
      parts.push(formatSpanishDocDate(doc.createdAt));
    }
    if (doc.uploadedByName) parts.push(doc.uploadedByName);
    meta.textContent = parts.filter(Boolean).join(" · ");
    info.append(title, meta);
    lead.append(iconWrap, info);

    const dlBtn = document.createElement("button");
    dlBtn.type = "button";
    dlBtn.className = "btn btn-sm pc-doc-download-btn";
    dlBtn.textContent = "Descargar";
    dlBtn.addEventListener("click", () => handleDownload(doc));

    card.append(lead, dlBtn);
    return card;
  }

  function formatSpanishDocDate(raw) {
    if (!raw) return "";
    try {
      return new Intl.DateTimeFormat("es-ES", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(new Date(raw));
    } catch {
      return String(raw).slice(0, 16).replace("T", " ");
    }
  }

  async function handleDownload(doc) {
    try {
      const { blob, filename } = await client.requestBlob(
        `/api/v1/patients/${activePatientId}/documents/${doc.id}/download`
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || doc.originalFilename || "documento";
      document.body.append(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setDocState("error", error);
    }
  }

  function openDocDialog() {
    if (!el.docDialog) return;
    hideAlert(el.docFormError);
    el.docForm.reset();
    if (el.docTypeSelect) enhanceSelect(el.docTypeSelect);
    showDialog(el.docDialog);
  }

  async function handleDocSubmit() {
    if (saving || !activePatientId) return;
    hideAlert(el.docFormError);
    const title = el.docTitleInput.value.trim();
    const file = el.docFileInput.files?.[0];
    if (!title || !file) {
      showFormError(el.docFormError, el.docFormErrorMsg, el.docFormErrorCorr, {
        message: "El título y el archivo son obligatorios."
      });
      return;
    }

    const fd = new FormData();
    fd.append("file", file);
    fd.append("documentType", el.docTypeSelect.value);
    fd.append("title", title);
    if (activeBranchId) fd.append("branchId", activeBranchId);

    saving = true;
    el.docSubmitBtn.disabled = true;
    try {
      await client.requestJson(`/api/v1/patients/${activePatientId}/documents`, {
        method: "POST",
        body: fd
      });
      closeDialog(el.docDialog);
      await loadDocuments(activePatientId);
    } catch (error) {
      showFormError(el.docFormError, el.docFormErrorMsg, el.docFormErrorCorr, error);
    } finally {
      saving = false;
      el.docSubmitBtn.disabled = false;
    }
  }

  async function loadNotes(patientId) {
    const reqId = ++noteReqId;
    setNoteState("loading");
    try {
      const params = new URLSearchParams({ page: "0", size: "50" });
      if (el.noteFilter?.value) params.set("noteType", el.noteFilter.value);
      const data = await client.requestJson(`/api/v1/patients/${patientId}/notes?${params.toString()}`);
      if (reqId !== noteReqId || patientId !== activePatientId) return;

      const items = Array.isArray(data?.content) ? data.content : [];
      if (el.noteCount) {
        el.noteCount.textContent = String(data?.totalElements ?? items.length);
        el.noteCount.hidden = false;
      }
      el.noteList.replaceChildren();
      if (items.length === 0) {
        setNoteState("empty");
        return;
      }

      const dayGroups = [];
      const groupByKey = new Map();
      for (const note of items) {
        const key = getNoteDayKey(note.createdAt, activeBranchTimeZone);
        let group = groupByKey.get(key);
        if (!group) {
          group = {
            label: formatSpanishNoteDay(note.createdAt, activeBranchTimeZone),
            items: []
          };
          groupByKey.set(key, group);
          dayGroups.push(group);
        }
        group.items.push(note);
      }

      for (const group of dayGroups) {
        const section = document.createElement("section");
        section.className = "pc-notes-day-group";
        const heading = document.createElement("h4");
        heading.className = "pc-notes-day-header mb-0";
        heading.textContent = group.label;
        section.append(heading);
        for (const note of group.items) {
          section.append(buildNoteCard(note));
        }
        el.noteList.append(section);
      }
      setNoteState("content");
    } catch (error) {
      if (reqId !== noteReqId || patientId !== activePatientId) return;
      setNoteState("error", error);
    }
  }

  function getNoteDayKey(raw, timeZone) {
    if (!raw) return "sin-fecha";
    try {
      const opts = { year: "numeric", month: "2-digit", day: "2-digit" };
      if (timeZone) opts.timeZone = timeZone;
      return new Intl.DateTimeFormat("en-CA", opts).format(new Date(raw));
    } catch {
      return String(raw).slice(0, 10);
    }
  }

  function formatSpanishNoteDay(raw, timeZone) {
    if (!raw) return "Fecha sin registrar";
    try {
      const opts = { day: "numeric", month: "short", year: "numeric" };
      if (timeZone) opts.timeZone = timeZone;
      return new Intl.DateTimeFormat("es-ES", opts).format(new Date(raw));
    } catch {
      return String(raw).slice(0, 10);
    }
  }

  function formatSpanishNoteTime(raw, timeZone) {
    if (!raw) return "";
    try {
      const opts = { hour: "2-digit", minute: "2-digit", hour12: false };
      if (timeZone) opts.timeZone = timeZone;
      return new Intl.DateTimeFormat("es-ES", opts).format(new Date(raw));
    } catch {
      return String(raw).slice(11, 16);
    }
  }

  function buildNoteCard(note) {
    const entry = document.createElement("article");
    entry.className = "pc-note-entry";
    entry.dataset.noteId = note.id;

    const body = document.createElement("p");
    body.className = "pc-note-content";
    body.textContent = note.content || "";

    const metaRow = document.createElement("div");
    metaRow.className = "pc-note-meta-row";

    const typeVariant = note.noteType === "POSTOPERATORIO"
      ? "pc-note-type--postoperatorio"
      : (note.noteType === "ADMINISTRATIVA" ? "pc-note-type--administrativa" : "pc-note-type--evolucion");
    const badge = document.createElement("span");
    badge.className = `pc-note-type-pill ${typeVariant}`;
    badge.textContent = NOTE_TYPE_LABELS[note.noteType] ?? note.noteType;

    const metaParts = [];
    const timeText = formatSpanishNoteTime(note.createdAt, activeBranchTimeZone);
    if (timeText) metaParts.push(timeText);
    if (note.authorName) metaParts.push(note.authorName);
    if (note.branchName) metaParts.push(note.branchName);

    const meta = document.createElement("span");
    meta.className = "pc-note-meta-text";
    meta.textContent = metaParts.join(" · ");
    metaRow.append(badge, meta);

    entry.append(body, metaRow);
    return entry;
  }

  function openNoteDialog() {
    if (!el.noteDialog) return;
    hideAlert(el.noteFormError);
    el.noteForm.reset();
    if (el.noteDialogSubtitle) {
      const patientName = document.querySelector("#patient-profile-name")?.textContent?.trim() || "";
      if (patientName) {
        el.noteDialogSubtitle.textContent = `Paciente: ${patientName}`;
        el.noteDialogSubtitle.hidden = false;
      } else {
        el.noteDialogSubtitle.textContent = "";
        el.noteDialogSubtitle.hidden = true;
      }
    }
    if (el.noteTypeSelect) enhanceSelect(el.noteTypeSelect);
    showDialog(el.noteDialog);
  }

  async function handleNoteSubmit() {
    if (saving || !activePatientId) return;
    hideAlert(el.noteFormError);
    const content = el.noteContentInput.value.trim();
    if (!content) {
      showFormError(el.noteFormError, el.noteFormErrorMsg, el.noteFormErrorCorr, {
        message: "El contenido de la nota clínica es obligatorio."
      });
      return;
    }

    saving = true;
    el.noteSubmitBtn.disabled = true;
    try {
      await client.requestJson(`/api/v1/patients/${activePatientId}/notes`, {
        method: "POST",
        body: JSON.stringify({
          branchId: activeBranchId,
          noteType: el.noteTypeSelect.value,
          content
        })
      });
      closeDialog(el.noteDialog);
      await loadNotes(activePatientId);
    } catch (error) {
      showFormError(el.noteFormError, el.noteFormErrorMsg, el.noteFormErrorCorr, error);
    } finally {
      saving = false;
      el.noteSubmitBtn.disabled = false;
    }
  }

  function setDocState(state, error = null) {
    if (el.docLoading) el.docLoading.hidden = state !== "loading";
    if (el.docError) el.docError.hidden = state !== "error";
    if (el.docEmpty) el.docEmpty.hidden = state !== "empty";
    if (el.docList) el.docList.hidden = state !== "content";
    if (state === "loading") {
      if (el.docAddBtn) el.docAddBtn.hidden = true;
      if (el.docAddPlaceholder) el.docAddPlaceholder.hidden = !perms.docUpload;
      if (el.docDisabledNotice) el.docDisabledNotice.hidden = true;
      if (el.docCount) el.docCount.hidden = true;
    } else {
      if (el.docAddPlaceholder) el.docAddPlaceholder.hidden = true;
    }
    if (state === "empty") {
      const hasFilter = Boolean(el.docFilter?.value);
      if (el.docEmptyText) {
        el.docEmptyText.textContent = hasFilter
          ? "No hay documentos de este tipo"
          : "Sin documentos clínicos adjuntos en el expediente";
      }
      if (el.docResetFilterBtn) el.docResetFilterBtn.hidden = !hasFilter;
    }
    if (state === "error") {
      if (el.docAddBtn) el.docAddBtn.hidden = true;
      if (el.docDisabledNotice) el.docDisabledNotice.hidden = true;
      if (el.docCount) el.docCount.hidden = true;
    }
    if (state === "error" && el.docErrorMsg) {
      el.docErrorMsg.textContent = error?.message || "No se pudieron cargar los documentos clínicos.";
      if (el.docErrorCorr) {
        const corr = error instanceof ApiRequestError ? error.correlationId : error?.correlationId;
        el.docErrorCorr.textContent = corr ? `ID de correlación: ${corr}` : "";
        el.docErrorCorr.hidden = !corr;
      }
    }
  }

  function setNoteState(state, error = null) {
    if (el.noteLoading) el.noteLoading.hidden = state !== "loading";
    if (el.noteError) el.noteError.hidden = state !== "error";
    if (el.noteEmpty) el.noteEmpty.hidden = state !== "empty";
    if (el.noteList) el.noteList.hidden = state !== "content";
    if (state === "empty") {
      const hasFilter = Boolean(el.noteFilter?.value);
      if (el.noteEmptyText) {
        el.noteEmptyText.textContent = hasFilter
          ? "No hay notas clínicas de este tipo"
          : "Sin notas clínicas registradas en el expediente";
      }
      if (el.noteResetFilterBtn) el.noteResetFilterBtn.hidden = !hasFilter;
    }
    if (state === "error" && el.noteErrorMsg) {
      el.noteErrorMsg.textContent = error?.message || "No se pudieron cargar las notas clínicas.";
      if (el.noteErrorCorr) {
        const corr = error instanceof ApiRequestError ? error.correlationId : error?.correlationId;
        el.noteErrorCorr.textContent = corr ? `ID de correlación: ${corr}` : "";
        el.noteErrorCorr.hidden = !corr;
      }
    }
  }

  function showFormError(box, msgEl, corrEl, error) {
    if (!box) return;
    if (msgEl) msgEl.textContent = error?.message || "No se pudo completar la operación.";
    if (corrEl) {
      const corr = error instanceof ApiRequestError ? error.correlationId : error?.correlationId;
      corrEl.textContent = corr ? `ID de correlación: ${corr}` : "";
      corrEl.hidden = !corr;
    }
    box.hidden = false;
  }

  function hideAlert(box) { if (box) box.hidden = true; }
  function showDialog(dlg) {
    if (!dlg) return;
    dlg.hidden = false;
    if (typeof dlg.showModal === "function" && !dlg.open) dlg.showModal();
    else dlg.setAttribute("open", "");
  }
  function closeDialog(dlg) {
    if (!dlg) return;
    if (typeof dlg.close === "function" && dlg.open) dlg.close();
    else dlg.removeAttribute("open");
  }

  const instance = { sessionReady, reset, loadForPatient, ensureDocumentsLoaded, ensureNotesLoaded };
  document.__petcarePhase5Controller = instance;
  return instance;
}

function resolveElements(document) {
  return {
    docCard: document.querySelector("#patient-profile-documents-card"),
    docCount: document.querySelector("#patient-profile-documents-count"),
    docFilter: document.querySelector("#patient-document-type-filter"),
    docAddPlaceholder: document.querySelector("#patient-document-add-placeholder"),
    docAddBtn: document.querySelector("#patient-document-add-button"),
    docDisabledNotice: document.querySelector("#patient-profile-documents-disabled-notice"),
    docLoading: document.querySelector("#patient-profile-documents-loading"),
    docError: document.querySelector("#patient-profile-documents-error"),
    docErrorMsg: document.querySelector("#patient-profile-documents-error-message"),
    docErrorCorr: document.querySelector("#patient-profile-documents-error-correlation"),
    docRetry: document.querySelector("#retry-patient-documents"),
    docEmpty: document.querySelector("#patient-profile-documents-empty"),
    docEmptyText: document.querySelector("#patient-profile-documents-empty-text"),
    docResetFilterBtn: document.querySelector("#patient-document-reset-filter-button"),
    docList: document.querySelector("#patient-profile-documents-list"),
    docDialog: document.querySelector("#clinical-document-dialog"),
    docCloseBtn: document.querySelector("#clinical-document-close-button"),
    docCancelBtn: document.querySelector("#clinical-document-cancel-button"),
    docFormError: document.querySelector("#clinical-document-form-error"),
    docFormErrorMsg: document.querySelector("#clinical-document-form-error-message"),
    docFormErrorCorr: document.querySelector("#clinical-document-form-error-correlation"),
    docForm: document.querySelector("#clinical-document-form"),
    docTypeSelect: document.querySelector("#clinical-document-type-select"),
    docTitleInput: document.querySelector("#clinical-document-title-input"),
    docFileInput: document.querySelector("#clinical-document-file-input"),
    docSubmitBtn: document.querySelector("#clinical-document-submit-button"),

    noteCard: document.querySelector("#patient-profile-notes-card"),
    noteCount: document.querySelector("#patient-profile-notes-count"),
    noteFilter: document.querySelector("#patient-note-type-filter"),
    noteAddBtn: document.querySelector("#patient-note-add-button"),
    noteLoading: document.querySelector("#patient-profile-notes-loading"),
    noteError: document.querySelector("#patient-profile-notes-error"),
    noteErrorMsg: document.querySelector("#patient-profile-notes-error-message"),
    noteErrorCorr: document.querySelector("#patient-profile-notes-error-correlation"),
    noteRetry: document.querySelector("#retry-patient-notes"),
    noteEmpty: document.querySelector("#patient-profile-notes-empty"),
    noteEmptyText: document.querySelector("#patient-profile-notes-empty-text"),
    noteResetFilterBtn: document.querySelector("#patient-note-reset-filter-button"),
    noteList: document.querySelector("#patient-profile-notes-list"),
    noteDialog: document.querySelector("#clinical-note-dialog"),
    noteDialogSubtitle: document.querySelector("#clinical-note-dialog-subtitle"),
    noteCloseBtn: document.querySelector("#clinical-note-close-button"),
    noteCancelBtn: document.querySelector("#clinical-note-cancel-button"),
    noteFormError: document.querySelector("#clinical-note-form-error"),
    noteFormErrorMsg: document.querySelector("#clinical-note-form-error-message"),
    noteFormErrorCorr: document.querySelector("#clinical-note-form-error-correlation"),
    noteForm: document.querySelector("#clinical-note-form"),
    noteTypeSelect: document.querySelector("#clinical-note-type-select"),
    noteContentInput: document.querySelector("#clinical-note-content-input"),
    noteSubmitBtn: document.querySelector("#clinical-note-submit-button")
  };
}
