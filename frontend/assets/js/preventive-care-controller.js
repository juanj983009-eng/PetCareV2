import { ApiRequestError } from "./api-client.js";
import { registerRemoteSelectSearch } from "./custom-controls.js";
import { getLocale } from "./i18n.js";

const VACCINATION_READ = "VACCINATION_READ";
const VACCINATION_CREATE = "VACCINATION_CREATE";
const VACCINATION_UPDATE = "VACCINATION_UPDATE";
const DEWORMING_READ = "DEWORMING_READ";
const DEWORMING_CREATE = "DEWORMING_CREATE";
const DEWORMING_UPDATE = "DEWORMING_UPDATE";
const PRODUCT_READ = "PRODUCT_READ";

const CONTROL_STATUS_META = Object.freeze({
  PROXIMO: { label: "Control próximo", badgeClass: "badge text-bg-warning text-dark" },
  VENCIDO: { label: "Control vencido", badgeClass: "badge text-bg-danger" },
  AL_DIA: { label: "Al día", badgeClass: "badge text-bg-success" },
  SIN_FECHA: { label: "Sin fecha registrada", badgeClass: "badge text-bg-light border text-secondary" }
});

const ORIGIN_LABELS = Object.freeze({
  CONSULTA_CLINICA: "Consulta clínica",
  DIRECTA_CLINICA: "Directa en clínica",
  HISTORICO_EXTERNO: "Histórico externo"
});

const DEWORMING_TYPE_LABELS = Object.freeze({
  INTERNA: "Interna",
  EXTERNA: "Externa",
  MIXTA: "Mixta",
  OTRA: "Otra"
});

export function createPreventiveCareController({ document, client }) {
  const el = resolveElements(document);
  let canReadVac = false;
  let canCreateVac = false;
  let canUpdateVac = false;
  let canReadDew = false;
  let canCreateDew = false;
  let canUpdateDew = false;
  let canReadProducts = false;
  let activePatientId = null;
  let activePatientName = "";
  let modalMode = "VACCINATION";
  let correctingRecord = null;
  let saving = false;
  let lastOpenerEl = null;

  if (el.productSelect) {
    registerRemoteSelectSearch(el.productSelect, async (query) => {
      if (!canReadProducts) return [];
      const res = await client.requestJson(
        `/api/v1/products?${new URLSearchParams({ active: "true", query, page: "0", size: "15" })}`
      );
      const items = Array.isArray(res?.content) ? res.content : [];
      return items.map((p) => ({
        value: p.id,
        label: `${p.name} (${p.sku})`,
        title: p.name,
        subtitle: `${p.sku} · ${p.unit || ""}`
      }));
    });
  }

  el.vacAddBtn?.addEventListener("click", () => openModal("VACCINATION", null));
  el.dewAddBtn?.addEventListener("click", () => openModal("DEWORMING", null));
  el.vacRetryBtn?.addEventListener("click", () => activePatientId && loadVaccinations(activePatientId));
  el.dewRetryBtn?.addEventListener("click", () => activePatientId && loadDewormings(activePatientId));
  el.dialogCloseBtn?.addEventListener("click", closeModal);
  el.dialogCancelBtn?.addEventListener("click", closeModal);
  el.dialog?.addEventListener("cancel", () => {
    correctingRecord = null;
    restoreModalOpenerFocus();
  });
  el.detailCloseBtn?.addEventListener("click", () => closeDialog(el.detailDialog));
  el.detailOkBtn?.addEventListener("click", () => closeDialog(el.detailDialog));
  el.originSelect?.addEventListener("change", syncOriginFields);
  el.statusSelect?.addEventListener("change", syncOriginFields);
  el.form?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    handleSubmit();
  });

  function sessionReady(identity) {
    const auths = new Set(identity?.authorities ?? []);
    canReadVac = auths.has(VACCINATION_READ);
    canCreateVac = auths.has(VACCINATION_CREATE);
    canUpdateVac = auths.has(VACCINATION_UPDATE);
    canReadDew = auths.has(DEWORMING_READ);
    canCreateDew = auths.has(DEWORMING_CREATE);
    canUpdateDew = auths.has(DEWORMING_UPDATE);
    canReadProducts = auths.has(PRODUCT_READ);
    reset();
  }

  function reset() {
    activePatientId = null;
    activePatientName = "";
    closeModal();
    closeDialog(el.detailDialog);
    if (el.vacAddBtn) el.vacAddBtn.hidden = true;
    if (el.vacNextBanner) el.vacNextBanner.hidden = true;
    if (el.dewNextBanner) el.dewNextBanner.hidden = true;
    if (el.dewAddBtn) el.dewAddBtn.hidden = true;
    if (el.vacList) el.vacList.replaceChildren();
    if (el.dewList) el.dewList.replaceChildren();
  }

  async function loadForPatient(patientId, patientName = "", { lazy = false } = {}) {
    activePatientId = patientId;
    activePatientName = patientName;
    if (el.vacAddBtn) el.vacAddBtn.hidden = !canCreateVac;
    if (el.dewAddBtn) el.dewAddBtn.hidden = !canCreateDew;
    if (lazy) return;
    await Promise.all([
      ensureVaccinationsLoaded(),
      ensureDewormingsLoaded()
    ]);
  }

  async function ensureVaccinationsLoaded() {
    if (!activePatientId) return;
    return canReadVac
      ? loadVaccinations(activePatientId)
      : showForbidden(el.vacLoading, el.vacError, el.vacEmpty, el.vacList, "VACCINATION_READ");
  }

  async function ensureDewormingsLoaded() {
    if (!activePatientId) return;
    return canReadDew
      ? loadDewormings(activePatientId)
      : showForbidden(el.dewLoading, el.dewError, el.dewEmpty, el.dewList, "DEWORMING_READ");
  }

  async function loadVaccinations(patientId) {
    if (!el.vacList) return;
    setSectionLoading(el.vacLoading, el.vacError, el.vacEmpty, el.vacList);
    try {
      const page = await client.requestJson(`/api/v1/patients/${encodeURIComponent(patientId)}/vaccinations?page=0&size=20`);
      if (activePatientId !== patientId) return;
      const items = Array.isArray(page?.content) ? page.content : [];
      if (el.vacCount) {
        el.vacCount.textContent = String(items.length);
        el.vacCount.hidden = items.length === 0;
      }
      renderList(items, "VACCINATION", el.vacLoading, el.vacEmpty, el.vacList);
    } catch (error) {
      if (activePatientId !== patientId) return;
      showError(el.vacLoading, el.vacError, el.vacErrorMsg, el.vacErrorCorr, error);
    }
  }

  async function loadDewormings(patientId) {
    if (!el.dewList) return;
    setSectionLoading(el.dewLoading, el.dewError, el.dewEmpty, el.dewList);
    try {
      const page = await client.requestJson(`/api/v1/patients/${encodeURIComponent(patientId)}/dewormings?page=0&size=20`);
      if (activePatientId !== patientId) return;
      const items = Array.isArray(page?.content) ? page.content : [];
      if (el.dewCount) {
        el.dewCount.textContent = String(items.length);
        el.dewCount.hidden = items.length === 0;
      }
      renderList(items, "DEWORMING", el.dewLoading, el.dewEmpty, el.dewList);
    } catch (error) {
      if (activePatientId !== patientId) return;
      showError(el.dewLoading, el.dewError, el.dewErrorMsg, el.dewErrorCorr, error);
    }
  }

  function renderPreventiveNextBanner(items, bannerEl, mode) {
    if (!bannerEl) return;
    const candidates = (items || []).filter(
      (it) => it.nextDueDate && it.status !== "CORREGIDA" && it.status !== "ANULADA"
    );
    if (candidates.length === 0) {
      bannerEl.replaceChildren();
      bannerEl.hidden = true;
      return;
    }
    const sorted = candidates.slice().sort((a, b) => {
      const aOverdue = a.controlStatus === "VENCIDO" ? 0 : 1;
      const bOverdue = b.controlStatus === "VENCIDO" ? 0 : 1;
      if (aOverdue !== bOverdue) return aOverdue - bOverdue;
      return String(a.nextDueDate).localeCompare(String(b.nextDueDate));
    });
    const next = sorted[0];
    const isOverdue = next.controlStatus === "VENCIDO";

    bannerEl.className = isOverdue
      ? "pc-vac-next-banner pc-vac-next-banner--overdue mb-3"
      : "pc-vac-next-banner mb-3";
    bannerEl.replaceChildren();

    const lead = document.createElement("div");
    lead.className = "pc-vac-next-lead";
    const lbl = document.createElement("span");
    lbl.className = "pc-vac-next-label";
    lbl.textContent = isOverdue ? "Control previsto vencido" : "Próximo control previsto";
    const name = document.createElement("strong");
    name.className = "pc-vac-next-name";
    name.textContent = mode === "VACCINATION" ? (next.vaccineName || "Vacuna") : (next.productName || "Desparasitación");
    lead.append(lbl, name);

    const dateBadge = document.createElement("span");
    dateBadge.className = "pc-vac-next-date";
    dateBadge.textContent = formatShortDate(next.nextDueDate);

    bannerEl.append(lead, dateBadge);
    bannerEl.hidden = false;
  }

  function renderList(items, mode, loadingEl, emptyEl, listEl) {
    if (loadingEl) loadingEl.hidden = true;
    listEl.replaceChildren();
    renderPreventiveNextBanner(
      items,
      mode === "VACCINATION" ? el.vacNextBanner : el.dewNextBanner,
      mode
    );
    if (items.length === 0) {
      listEl.hidden = true;
      if (emptyEl) emptyEl.hidden = false;
      return;
    }
    if (emptyEl) emptyEl.hidden = true;
    listEl.hidden = false;

    const ordered = items.slice().sort((a, b) => String(b.administeredAt || "").localeCompare(String(a.administeredAt || "")));
    const canCorrect = mode === "VACCINATION" ? canUpdateVac : canUpdateDew;

    for (const item of ordered) {
      const row = document.createElement("div");
      row.className = "pc-vac-row";

      const main = document.createElement("div");
      main.className = "pc-vac-row-main";

      const top = document.createElement("div");
      top.className = "pc-vac-row-top";

      const title = document.createElement("strong");
      title.className = "pc-vac-name";
      title.textContent = mode === "VACCINATION" ? item.vaccineName : item.productName;
      top.append(title);

      if (item.administeredAt) {
        const dateSpan = document.createElement("span");
        dateSpan.className = "pc-vac-date";
        dateSpan.textContent = mode === "DEWORMING"
          ? `Aplicada el ${formatShortDate(item.administeredAt)}`
          : formatShortDate(item.administeredAt);
        top.append(dateSpan);
      }

      const isRedundantExternal = item.originType === "HISTORICO_EXTERNO" && item.status === "HISTORICA";
      if (isRedundantExternal) {
        const tag = document.createElement("span");
        tag.className = "pc-vac-tag pc-vac-tag--external";
        tag.textContent = "Histórico externo";
        top.append(tag);
      } else {
        if (item.originType) {
          const originTag = document.createElement("span");
          originTag.className = "pc-vac-tag pc-vac-tag--external";
          originTag.textContent = ORIGIN_LABELS[item.originType] ?? item.originType;
          top.append(originTag);
        }
        if (item.status && item.status !== "HISTORICA") {
          const stTag = document.createElement("span");
          stTag.className = item.status === "CORREGIDA" || item.status === "ANULADA"
            ? "pc-vac-tag pc-vac-tag--corrected"
            : (item.status === "PROGRAMADA" ? "pc-vac-tag pc-vac-tag--scheduled" : "pc-vac-tag pc-vac-tag--status");
          stTag.textContent = item.status;
          top.append(stTag);
        }
      }

      main.append(top);

      const metaLine = document.createElement("div");
      metaLine.className = "pc-vac-row-meta";
      const parts = [];
      if (mode === "DEWORMING" && item.dewormingType) {
        parts.push(DEWORMING_TYPE_LABELS[item.dewormingType] ?? item.dewormingType);
      }
      if (item.externalSource) parts.push(mode === "DEWORMING" ? item.externalSource : `Procedencia: ${item.externalSource}`);
      else if (item.veterinarianFullName) parts.push(`Prof.: ${item.veterinarianFullName}`);
      if (item.batchNumber) parts.push(`Lote: ${item.batchNumber}`);
      if (item.inventoryConsumed) parts.push("Descontado de inventario");
      metaLine.textContent = parts.join(" · ") || "Registro clínico preventivo";
      main.append(metaLine);

      const actions = document.createElement("div");
      actions.className = "pc-vac-row-actions";

      const detailBtn = document.createElement("button");
      detailBtn.type = "button";
      detailBtn.className = "btn btn-sm btn-outline-secondary pc-vac-action-btn";
      detailBtn.textContent = "Ver detalle";
      detailBtn.addEventListener("click", () => openDetail(mode, item));
      actions.append(detailBtn);

      if (canCorrect && item.status !== "CORREGIDA" && item.status !== "ANULADA") {
        const correctBtn = document.createElement("button");
        correctBtn.type = "button";
        correctBtn.className = "btn btn-sm btn-outline-secondary pc-vac-action-btn";
        correctBtn.textContent = "Corregir";
        correctBtn.addEventListener("click", () => openModal(mode, item));
        actions.append(correctBtn);
      }

      row.append(main, actions);
      listEl.append(row);
    }
  }

  function openDetail(mode, item) {
    if (!el.detailDialog || !el.detailBody) return;
    el.detailBody.replaceChildren();
    if (el.detailStructured) el.detailStructured.replaceChildren();

    if (mode === "DEWORMING" && el.detailStructured) {
      el.detailTitle.textContent = "Detalle de desparasitación";
      if (el.detailSubtitle) {
        el.detailSubtitle.textContent = item.productName || "Producto antiparasitario";
        el.detailSubtitle.hidden = false;
      }
      el.detailBody.hidden = true;
      el.detailStructured.hidden = false;

      // 1. Fechas destacadas
      const highlights = document.createElement("div");
      highlights.className = "pc-detail-highlights";

      const adminBox = document.createElement("div");
      adminBox.className = "pc-detail-highlight-box";
      adminBox.innerHTML = `<div class="pc-detail-highlight-label">Fecha de administración</div><div class="pc-detail-highlight-value"></div>`;
      adminBox.querySelector(".pc-detail-highlight-value").textContent = formatShortDate(item.administeredAt);

      const isOverdue = item.controlStatus === "VENCIDO";
      const nextBox = document.createElement("div");
      nextBox.className = isOverdue ? "pc-detail-highlight-box pc-detail-highlight-box--overdue" : "pc-detail-highlight-box";
      const nextLbl = document.createElement("div");
      nextLbl.className = "pc-detail-highlight-label";
      nextLbl.textContent = isOverdue ? "Próximo control (vencido)" : "Próximo control";
      const nextVal = document.createElement("div");
      nextVal.className = "pc-detail-highlight-value";
      nextVal.textContent = item.nextDueDate ? formatShortDate(item.nextDueDate) : "Sin fecha prevista";
      nextBox.append(nextLbl, nextVal);
      if (item.nextDueDate) {
        const nextSub = document.createElement("div");
        nextSub.className = "pc-detail-highlight-sub";
        nextSub.textContent = "Fecha prevista (sin cita vinculada confirmada)";
        nextBox.append(nextSub);
      }
      highlights.append(adminBox, nextBox);
      el.detailStructured.append(highlights);

      // 2. Pills de origen/estado/tipo
      const pills = document.createElement("div");
      pills.className = "pc-detail-pills";
      const isRedundantExternal = item.originType === "HISTORICO_EXTERNO" && item.status === "HISTORICA";
      if (isRedundantExternal) {
        const p1 = document.createElement("span");
        p1.className = "pc-vac-tag pc-vac-tag--external";
        p1.textContent = "Histórico externo";
        pills.append(p1);
      } else {
        if (item.originType) {
          const pOrigin = document.createElement("span");
          pOrigin.className = "pc-vac-tag pc-vac-tag--external";
          pOrigin.textContent = ORIGIN_LABELS[item.originType] ?? item.originType;
          pills.append(pOrigin);
        }
        if (item.status && item.status !== "HISTORICA") {
          const pStatus = document.createElement("span");
          pStatus.className = item.status === "CORREGIDA" || item.status === "ANULADA"
            ? "pc-vac-tag pc-vac-tag--corrected"
            : (item.status === "PROGRAMADA" ? "pc-vac-tag pc-vac-tag--scheduled" : "pc-vac-tag pc-vac-tag--status");
          pStatus.textContent = item.status;
          pills.append(pStatus);
        }
      }
      if (item.dewormingType) {
        const pType = document.createElement("span");
        pType.className = "pc-vac-tag pc-vac-tag--external";
        pType.textContent = `Tipo: ${DEWORMING_TYPE_LABELS[item.dewormingType] ?? item.dewormingType}`;
        pills.append(pType);
      }
      el.detailStructured.append(pills);

      const addBlock = (titleText, fields) => {
        const block = document.createElement("div");
        block.className = "pc-detail-block";
        const heading = document.createElement("div");
        heading.className = "pc-detail-block-title";
        heading.textContent = titleText;
        const grid = document.createElement("div");
        grid.className = "pc-detail-grid";
        for (const f of fields) {
          const cell = document.createElement("div");
          cell.className = f.full ? "pc-detail-field pc-detail-field--full" : "pc-detail-field";
          const l = document.createElement("span");
          l.className = "pc-detail-field-label";
          l.textContent = f.label;
          const v = document.createElement("span");
          v.className = f.muted ? "pc-detail-field-value pc-detail-field-value--muted" : "pc-detail-field-value";
          v.textContent = String(f.value);
          cell.append(l, v);
          grid.append(cell);
        }
        block.append(heading, grid);
        el.detailStructured.append(block);
      };

      const appFields = [
        { label: "Lote", value: item.batchNumber || "No registrado", muted: !item.batchNumber },
        { label: "Dosis", value: item.doseQuantity ? `${item.doseQuantity} ${item.doseUnit || ""}`.trim() : "No especificada", muted: !item.doseQuantity },
        { label: "Vía", value: item.route || "No especificada", muted: !item.route }
      ];
      if (item.referenceWeightKg) {
        appFields.push({ label: "Peso de referencia", value: `${item.referenceWeightKg} kg` });
      }
      addBlock("Datos de aplicación", appFields);

      const isExternal = item.originType === "HISTORICO_EXTERNO";
      addBlock("Procedencia e inventario", [
        isExternal
          ? { label: "Procedencia externa", value: item.externalSource || "No especificada", muted: !item.externalSource }
          : { label: "Profesional responsable", value: item.veterinarianFullName || "No especificado", muted: !item.veterinarianFullName },
        { label: "Inventario", value: item.inventoryConsumed ? "Descontado del catálogo" : "Sin descuento directo" }
      ]);

      const noteFields = [
        { label: "Reacciones adversas", value: item.adverseReactions || "No registradas", muted: !item.adverseReactions, full: true },
        { label: "Observaciones", value: item.notes || "Sin observaciones", muted: !item.notes, full: true }
      ];
      if (item.correctionReason) {
        noteFields.push({ label: "Motivo de corrección", value: item.correctionReason, full: true });
      }
      addBlock("Reacciones adversas y observaciones", noteFields);

      showDialog(el.detailDialog);
      return;
    }

    if (el.detailSubtitle) {
      el.detailSubtitle.textContent = "";
      el.detailSubtitle.hidden = true;
    }
    if (el.detailStructured) el.detailStructured.hidden = true;
    el.detailBody.hidden = false;

    el.detailTitle.textContent = `Vacuna: ${item.vaccineName}`;
    const rows = [
      ["Estado", item.status],
      ["Origen", ORIGIN_LABELS[item.originType] ?? item.originType],
      ["Fecha de administración", formatShortDate(item.administeredAt)],
      ["Próximo control", item.nextDueDate || "Sin fecha registrada"],
      ["Lote", item.batchNumber || "No registrado"],
      ["Dosis", item.doseQuantity ? `${item.doseQuantity} ${item.doseUnit || ""}`.trim() : "No especificada"],
      ["Vía", item.route || "No especificada"],
      ["Profesional / Procedencia", item.veterinarianFullName || item.externalSource || "No especificado"],
      ["Inventario", item.inventoryConsumed ? "Descontado del catálogo" : "Sin descuento directo"],
      ["Reacciones adversas", item.adverseReactions || "No registradas"],
      ["Observaciones", item.notes || "Sin observaciones"]
    ];
    if (item.correctionReason) rows.push(["Motivo de corrección", item.correctionReason]);

    for (const [k, v] of rows) {
      const dt = document.createElement("dt");
      dt.className = "col-sm-4 text-secondary small";
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.className = "col-sm-8 small mb-1";
      dd.textContent = String(v);
      el.detailBody.append(dt, dd);
    }
    showDialog(el.detailDialog);
  }

  function openModal(mode, recordToCorrect) {
    if (!el.dialog || !activePatientId) return;
    lastOpenerEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modalMode = mode;
    correctingRecord = recordToCorrect || null;
    clearModalError();
    if (el.dialogTitle) {
      if (correctingRecord) {
        el.dialogTitle.textContent = mode === "VACCINATION" ? "Corregir vacunación" : "Corregir desparasitación";
      } else {
        el.dialogTitle.textContent = mode === "VACCINATION" ? "Registrar vacunación" : "Registrar desparasitación";
      }
    }
    if (el.contextName) el.contextName.textContent = activePatientName || "Paciente";
    if (el.dewTypeWrap) el.dewTypeWrap.hidden = mode !== "DEWORMING";
    if (el.weightWrap) el.weightWrap.hidden = mode !== "DEWORMING";
    if (el.manufacturerLabel) {
      el.manufacturerLabel.textContent = mode === "VACCINATION" ? "Fabricante / Laboratorio" : "Principio activo";
    }
    if (el.correctionWrap) el.correctionWrap.hidden = !correctingRecord;
    if (el.originSelect) {
      el.originSelect.value = correctingRecord?.originType ?? "DIRECTA_CLINICA";
      el.originSelect.disabled = Boolean(correctingRecord);
    }
    if (el.statusSelect) {
      el.statusSelect.value = correctingRecord?.status ?? "ADMINISTRADA";
      el.statusSelect.disabled = Boolean(correctingRecord);
    }
    if (el.nameInput) el.nameInput.value = correctingRecord ? (mode === "VACCINATION" ? correctingRecord.vaccineName : correctingRecord.productName) : "";
    if (el.manufacturerInput) el.manufacturerInput.value = correctingRecord ? (mode === "VACCINATION" ? (correctingRecord.manufacturer || "") : (correctingRecord.activeIngredient || "")) : "";
    if (el.batchInput) el.batchInput.value = correctingRecord?.batchNumber || "";
    if (el.doseQtyInput) el.doseQtyInput.value = correctingRecord?.doseQuantity ?? "";
    if (el.doseUnitInput) el.doseUnitInput.value = correctingRecord?.doseUnit || "";
    if (el.routeInput) el.routeInput.value = correctingRecord?.route || "";
    if (el.weightInput) el.weightInput.value = correctingRecord?.referenceWeightKg ?? "";
    if (el.nextDueInput) el.nextDueInput.value = correctingRecord?.nextDueDate || "";
    if (el.externalSourceInput) el.externalSourceInput.value = correctingRecord?.externalSource || "";
    if (el.adverseInput) el.adverseInput.value = correctingRecord?.adverseReactions || "";
    if (el.notesInput) el.notesInput.value = correctingRecord?.notes || "";
    if (el.correctionReasonInput) el.correctionReasonInput.value = "";
    if (el.consumeCheckbox) el.consumeCheckbox.checked = false;

    syncOriginFields();
    showDialog(el.dialog);
    el.nameInput?.focus({ preventScroll: true });
  }

  function restoreModalOpenerFocus() {
    const opener = lastOpenerEl;
    lastOpenerEl = null;
    if (opener && opener.isConnected && !opener.hidden) {
      const focusOpener = () => opener.focus({ preventScroll: true });
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(focusOpener);
      else focusOpener();
    }
  }

  function closeModal() {
    closeDialog(el.dialog);
    correctingRecord = null;
    restoreModalOpenerFocus();
  }

  function syncOriginFields() {
    const origin = el.originSelect?.value || "DIRECTA_CLINICA";
    const status = el.statusSelect?.value || "ADMINISTRADA";
    const isExternal = origin === "HISTORICO_EXTERNO";
    if (el.externalSourceWrap) el.externalSourceWrap.hidden = !isExternal;
    if (el.inventorySection) el.inventorySection.hidden = isExternal || Boolean(correctingRecord) || status === "PROGRAMADA" || !canReadProducts;
    if (isExternal && el.consumeCheckbox) el.consumeCheckbox.checked = false;
  }

  async function handleSubmit() {
    if (!activePatientId || saving) return;
    clearModalError();
    const name = (el.nameInput?.value || "").trim();
    if (!name) {
      showModalError("El nombre del producto o vacuna es obligatorio.");
      return;
    }
    if (correctingRecord && !(el.correctionReasonInput?.value || "").trim()) {
      showModalError("La justificación de la corrección es obligatoria.");
      return;
    }

    saving = true;
    if (el.submitBtn) el.submitBtn.disabled = true;

    try {
      const administeredVal = el.adminDateInput?.value ? new Date(`${el.adminDateInput.value}T12:00:00Z`).toISOString() : null;
      const common = {
        batchNumber: (el.batchInput?.value || "").trim() || null,
        doseQuantity: el.doseQtyInput?.value ? Number(el.doseQtyInput.value) : null,
        doseUnit: (el.doseUnitInput?.value || "").trim() || null,
        route: (el.routeInput?.value || "").trim() || null,
        administeredAt: administeredVal,
        nextDueDate: el.nextDueInput?.value || null,
        adverseReactions: (el.adverseInput?.value || "").trim() || null,
        notes: (el.notesInput?.value || "").trim() || null,
        externalSource: (el.externalSourceInput?.value || "").trim() || null
      };

      if (correctingRecord) {
        const reason = el.correctionReasonInput.value.trim();
        const url = modalMode === "VACCINATION"
          ? `/api/v1/patients/${encodeURIComponent(activePatientId)}/vaccinations/${encodeURIComponent(correctingRecord.id)}/corrections`
          : `/api/v1/patients/${encodeURIComponent(activePatientId)}/dewormings/${encodeURIComponent(correctingRecord.id)}/corrections`;
        const payload = modalMode === "VACCINATION"
          ? { ...common, correctionReason: reason, vaccineName: name, manufacturer: (el.manufacturerInput?.value || "").trim() || null }
          : { ...common, correctionReason: reason, dewormingType: el.dewTypeSelect?.value || "INTERNA", productName: name, activeIngredient: (el.manufacturerInput?.value || "").trim() || null, referenceWeightKg: el.weightInput?.value ? Number(el.weightInput.value) : null };
        await client.requestJson(url, { method: "POST", body: JSON.stringify(payload) });
      } else {
        const originType = el.originSelect?.value || "DIRECTA_CLINICA";
        const status = originType === "HISTORICO_EXTERNO" ? "HISTORICA" : (el.statusSelect?.value || "ADMINISTRADA");
        const consumeInventory = Boolean(el.consumeCheckbox?.checked) && originType !== "HISTORICO_EXTERNO" && status !== "PROGRAMADA";
        const productId = el.productSelect?.value || null;
        const url = modalMode === "VACCINATION"
          ? `/api/v1/patients/${encodeURIComponent(activePatientId)}/vaccinations`
          : `/api/v1/patients/${encodeURIComponent(activePatientId)}/dewormings`;
        const payload = modalMode === "VACCINATION"
          ? { ...common, vaccineName: name, manufacturer: (el.manufacturerInput?.value || "").trim() || null, productId, originType, status, consumeInventory, inventoryQuantity: consumeInventory ? (el.invQtyInput?.value ? Number(el.invQtyInput.value) : 1) : null }
          : { ...common, dewormingType: el.dewTypeSelect?.value || "INTERNA", productName: name, activeIngredient: (el.manufacturerInput?.value || "").trim() || null, referenceWeightKg: el.weightInput?.value ? Number(el.weightInput.value) : null, productId, originType, status, consumeInventory, inventoryQuantity: consumeInventory ? (el.invQtyInput?.value ? Number(el.invQtyInput.value) : 1) : null };
        await client.requestJson(url, { method: "POST", body: JSON.stringify(payload) });
      }

      const modeDone = modalMode;
      closeModal();
      if (modeDone === "VACCINATION") await loadVaccinations(activePatientId);
      else await loadDewormings(activePatientId);
    } catch (error) {
      showModalError(error instanceof ApiRequestError ? error.message : "No fue posible guardar el registro preventivo.");
    } finally {
      saving = false;
      if (el.submitBtn) el.submitBtn.disabled = false;
    }
  }

  function clearModalError() {
    if (el.dialogError) el.dialogError.hidden = true;
    if (el.dialogErrorMsg) el.dialogErrorMsg.textContent = "";
  }

  function showModalError(msg) {
    if (el.dialogErrorMsg) el.dialogErrorMsg.textContent = msg;
    if (el.dialogError) el.dialogError.hidden = false;
  }

  return Object.freeze({ sessionReady, reset, loadForPatient, ensureVaccinationsLoaded, ensureDewormingsLoaded });
}

function setSectionLoading(loadingEl, errorEl, emptyEl, listEl) {
  if (loadingEl) loadingEl.hidden = false;
  if (errorEl) errorEl.hidden = true;
  if (emptyEl) emptyEl.hidden = true;
  if (listEl) listEl.hidden = true;
}

function showForbidden(loadingEl, errorEl, emptyEl, listEl, perm) {
  if (loadingEl) loadingEl.hidden = true;
  if (emptyEl) emptyEl.hidden = true;
  if (listEl) listEl.hidden = true;
  if (errorEl) {
    errorEl.textContent = `Permiso insuficiente (${perm}).`;
    errorEl.hidden = false;
  }
}

function showError(loadingEl, errorEl, msgEl, corrEl, error) {
  if (loadingEl) loadingEl.hidden = true;
  if (msgEl) msgEl.textContent = error instanceof ApiRequestError ? error.message : "No fue posible cargar los registros.";
  if (corrEl) {
    const corr = error instanceof ApiRequestError ? error.correlationId : "";
    corrEl.textContent = corr ? `Código de seguimiento: ${corr}` : "";
    corrEl.hidden = !corr;
  }
  if (errorEl) errorEl.hidden = false;
}

function showDialog(dlg) {
  if (!dlg) return;
  dlg.hidden = false;
  dlg.removeAttribute("hidden");
  if (typeof dlg.showModal === "function") dlg.showModal();
  else dlg.setAttribute("open", "");
}

function closeDialog(dlg) {
  if (!dlg) return;
  if (typeof dlg.close === "function" && dlg.open) dlg.close();
  else dlg.removeAttribute("open");
  dlg.hidden = true;
}

function formatShortDate(raw) {
  if (!raw) return "—";
  try {
    const str = String(raw).trim();
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
    const d = dateOnly
      ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
      : new Date(str);
    if (isNaN(d.getTime())) return str.slice(0, 10);
    return new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(d);
  } catch {
    return String(raw).slice(0, 10);
  }
}

function resolveElements(document) {
  return {
    vacCount: document.querySelector("#patient-profile-vaccinations-count"),
    vacAddBtn: document.querySelector("#patient-vaccination-add-button"),
    vacLoading: document.querySelector("#patient-profile-vaccinations-loading"),
    vacError: document.querySelector("#patient-profile-vaccinations-error"),
    vacErrorMsg: document.querySelector("#patient-profile-vaccinations-error-message"),
    vacErrorCorr: document.querySelector("#patient-profile-vaccinations-error-correlation"),
    vacRetryBtn: document.querySelector("#retry-patient-vaccinations"),
    vacEmpty: document.querySelector("#patient-profile-vaccinations-empty"),
    vacNextBanner: document.querySelector("#patient-profile-vaccinations-next-banner"),
    vacList: document.querySelector("#patient-profile-vaccinations-list"),
    dewCount: document.querySelector("#patient-profile-dewormings-count"),
    dewAddBtn: document.querySelector("#patient-deworming-add-button"),
    dewLoading: document.querySelector("#patient-profile-dewormings-loading"),
    dewError: document.querySelector("#patient-profile-dewormings-error"),
    dewErrorMsg: document.querySelector("#patient-profile-dewormings-error-message"),
    dewErrorCorr: document.querySelector("#patient-profile-dewormings-error-correlation"),
    dewRetryBtn: document.querySelector("#retry-patient-dewormings"),
    dewEmpty: document.querySelector("#patient-profile-dewormings-empty"),
    dewNextBanner: document.querySelector("#patient-profile-dewormings-next-banner"),
    dewList: document.querySelector("#patient-profile-dewormings-list"),
    dialog: document.querySelector("#preventive-care-dialog"),
    dialogTitle: document.querySelector("#preventive-dialog-title"),
    dialogCloseBtn: document.querySelector("#preventive-dialog-close-button"),
    contextName: document.querySelector("#preventive-context-patient-name"),
    dialogError: document.querySelector("#preventive-dialog-error"),
    dialogErrorMsg: document.querySelector("#preventive-dialog-error-message"),
    form: document.querySelector("#preventive-care-form"),
    originSelect: document.querySelector("#preventive-origin-select"),
    statusSelect: document.querySelector("#preventive-status-select"),
    dewTypeWrap: document.querySelector("#preventive-deworming-type-wrap"),
    dewTypeSelect: document.querySelector("#preventive-deworming-type-select"),
    nameInput: document.querySelector("#preventive-name-input"),
    manufacturerLabel: document.querySelector("#preventive-manufacturer-label"),
    manufacturerInput: document.querySelector("#preventive-manufacturer-input"),
    inventorySection: document.querySelector("#preventive-inventory-section"),
    productSelect: document.querySelector("#preventive-product-select"),
    consumeCheckbox: document.querySelector("#preventive-consume-checkbox"),
    invQtyInput: document.querySelector("#preventive-inventory-qty-input"),
    batchInput: document.querySelector("#preventive-batch-input"),
    doseQtyInput: document.querySelector("#preventive-dose-qty-input"),
    doseUnitInput: document.querySelector("#preventive-dose-unit-input"),
    routeInput: document.querySelector("#preventive-route-input"),
    weightWrap: document.querySelector("#preventive-weight-wrap"),
    weightInput: document.querySelector("#preventive-weight-input"),
    adminDateInput: document.querySelector("#preventive-administered-date-input"),
    nextDueInput: document.querySelector("#preventive-next-due-input"),
    externalSourceWrap: document.querySelector("#preventive-external-source-wrap"),
    externalSourceInput: document.querySelector("#preventive-external-source-input"),
    adverseInput: document.querySelector("#preventive-adverse-input"),
    notesInput: document.querySelector("#preventive-notes-input"),
    correctionWrap: document.querySelector("#preventive-correction-wrap"),
    correctionReasonInput: document.querySelector("#preventive-correction-reason-input"),
    dialogCancelBtn: document.querySelector("#preventive-cancel-button"),
    submitBtn: document.querySelector("#preventive-submit-button"),
    detailDialog: document.querySelector("#preventive-detail-dialog"),
    detailTitle: document.querySelector("#preventive-detail-title"),
    detailSubtitle: document.querySelector("#preventive-detail-subtitle"),
    detailStructured: document.querySelector("#preventive-detail-structured"),
    detailCloseBtn: document.querySelector("#preventive-detail-close-button"),
    detailBody: document.querySelector("#preventive-detail-body"),
    detailOkBtn: document.querySelector("#preventive-detail-ok-button")
  };
}
