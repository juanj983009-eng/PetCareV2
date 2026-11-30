import { ApiRequestError } from "./api-client.js";
import { enhanceSelect, registerRemoteSelectSearch } from "./custom-controls.js";
import { getLocale } from "./i18n.js";

const PROCEDURE_READ = "PROCEDURE_READ";
const PROCEDURE_CREATE = "PROCEDURE_CREATE";
const PROCEDURE_UPDATE = "PROCEDURE_UPDATE";
const PROCEDURE_EXECUTE = "PROCEDURE_EXECUTE";
const PROCEDURE_COMPLETE = "PROCEDURE_COMPLETE";
const PROCEDURE_FOLLOW_UP = "PROCEDURE_FOLLOW_UP";
const PROCEDURE_CORRECT = "PROCEDURE_CORRECT";
const PRODUCT_READ = "PRODUCT_READ";
const INVENTORY_READ = "INVENTORY_READ";
const CONSULTATION_READ = "CONSULTATION_READ";
const APPOINTMENT_READ = "APPOINTMENT_READ";

const SURGICAL_TYPES = new Set(["CIRUGIA", "ESTERILIZACION"]);

const PROCEDURE_TYPE_LABELS = Object.freeze({
  CIRUGIA: "Cirugía",
  ESTERILIZACION: "Esterilización",
  CURACION: "Curación",
  ODONTOLOGIA: "Odontología",
  PROCEDIMIENTO_DIAGNOSTICO: "Procedimiento diagnóstico",
  SUTURA: "Sutura",
  OTRO: "Otro procedimiento"
});

const STATUS_META = Object.freeze({
  PROGRAMADO: { label: "Programado", badgeClass: "pc-procedure-status-pill pc-procedure-status--scheduled" },
  EN_EJECUCION: { label: "En ejecución", badgeClass: "pc-procedure-status-pill pc-procedure-status--in-progress" },
  REALIZADO: { label: "Realizado", badgeClass: "pc-procedure-status-pill pc-procedure-status--completed" },
  CANCELADO: { label: "Cancelado", badgeClass: "pc-procedure-status-pill pc-procedure-status--cancelled" }
});

const IN_PROGRESS_STATUSES = new Set(["PROGRAMADO", "EN_EJECUCION"]);

const FOLLOW_UP_META = Object.freeze({
  SIN_SEGUIMIENTO: { label: "Sin seguimiento", badgeClass: "badge text-bg-light border text-secondary" },
  EN_SEGUIMIENTO: { label: "En seguimiento", badgeClass: "badge text-bg-info text-dark" },
  OBSERVACION_REQUERIDA: { label: "Observación requerida", badgeClass: "badge text-bg-warning text-dark" },
  ALTA_CLINICA: { label: "Alta clínica", badgeClass: "badge text-bg-success" }
});

const ORIGIN_LABELS = Object.freeze({
  CONSULTA_CLINICA: "Consulta clínica",
  DIRECTA_CLINICA: "Directo en clínica",
  HISTORICO_EXTERNO: "Histórico externo"
});

export function createProceduresController({ document, client }) {
  const el = resolveElements(document);
  let perms = {};
  let activePatientId = null;
  let activePatientName = "";
  let activeBranchId = null;
  let activeBranchTimeZone = null;
  const branchTimeZones = new Map();
  let activeLoadRequestId = 0;
  let editorMode = "CREATE";
  let editingProcedure = null;
  let activeActionProcedureId = null;
  let saving = false;
  let materialRows = [];

  function isControllerActive() {
    return !document.__petcareProceduresController || document.__petcareProceduresController === instance;
  }

  el.addBtn?.addEventListener("click", () => isControllerActive() && openEditor("CREATE", null));
  el.retryBtn?.addEventListener("click", () => isControllerActive() && activePatientId && loadProcedures(activePatientId));
  el.typeFilter?.addEventListener("change", () => isControllerActive() && activePatientId && loadProcedures(activePatientId));
  el.statusFilter?.addEventListener("change", () => isControllerActive() && activePatientId && loadProcedures(activePatientId));

  el.dialogCloseBtn?.addEventListener("click", () => isControllerActive() && closeEditor());
  el.cancelBtn?.addEventListener("click", () => isControllerActive() && closeEditor());
  el.originSelect?.addEventListener("change", () => isControllerActive() && syncFormVisibility());
  el.statusSelect?.addEventListener("change", () => isControllerActive() && syncFormVisibility());
  el.typeSelect?.addEventListener("change", () => isControllerActive() && syncFormVisibility());
  el.branchSelect?.addEventListener("change", () => {
    if (!isControllerActive()) return;
    handleBranchChange();
    syncProcedureTimeZoneNotes();
  });

  const scheduledPair = bindDateTimePair(el.scheduledInput, el.scheduledDateInput, el.scheduledTimeInput);
  const startedPair = bindDateTimePair(el.startedInput, el.startedDateInput, el.startedTimeInput);
  const completedPair = bindDateTimePair(el.completedInput, el.completedDateInput, el.completedTimeInput);
  el.addMaterialBtn?.addEventListener("click", () => isControllerActive() && addMaterialRow());
  el.form?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    if (isControllerActive()) handleEditorSubmit();
  });

  el.detailCloseBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.detailDialog));
  el.detailOkBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.detailDialog));

  el.followUpCloseBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.followUpDialog));
  el.followUpCancelBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.followUpDialog));
  el.followUpForm?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    if (isControllerActive()) handleFollowUpSubmit();
  });

  el.cancelDlgCloseBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.cancelDialog));
  el.cancelDlgDismissBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.cancelDialog));
  el.cancelForm?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    if (isControllerActive()) handleCancelSubmit();
  });

  function sessionReady(identity) {
    const auths = new Set(identity?.authorities ?? []);
    perms = {
      read: auths.has(PROCEDURE_READ),
      create: auths.has(PROCEDURE_CREATE),
      update: auths.has(PROCEDURE_UPDATE),
      execute: auths.has(PROCEDURE_EXECUTE),
      complete: auths.has(PROCEDURE_COMPLETE),
      followUp: auths.has(PROCEDURE_FOLLOW_UP),
      correct: auths.has(PROCEDURE_CORRECT),
      products: auths.has(PRODUCT_READ),
      inventory: auths.has(INVENTORY_READ),
      consultations: auths.has(CONSULTATION_READ),
      appointments: auths.has(APPOINTMENT_READ)
    };
    activeBranchId = identity?.branchId ?? null;
    activeBranchTimeZone = identity?.branchTimeZone ?? identity?.timeZone ?? null;
    reset();
  }

  function reset() {
    activePatientId = null;
    activePatientName = "";
    activeLoadRequestId++;
    closeEditor();
    closeDialog(el.detailDialog);
    closeDialog(el.followUpDialog);
    closeDialog(el.cancelDialog);
    if (el.addBtn) el.addBtn.hidden = true;
    if (el.countBadge) {
      el.countBadge.textContent = "0";
      el.countBadge.hidden = true;
    }
    if (el.list) {
      el.list.replaceChildren();
      el.list.hidden = true;
    }
    if (el.loading) el.loading.hidden = true;
    if (el.error) el.error.hidden = true;
    if (el.empty) el.empty.hidden = true;
  }

  async function loadForPatient(patientId, patientName = "", { lazy = false } = {}) {
    activePatientId = patientId;
    activePatientName = patientName;
    if (el.addBtn) el.addBtn.hidden = !perms.create;
    if (!perms.read) {
      showForbidden();
      return;
    }
    if (!lazy) {
      await loadProcedures(patientId);
    }
  }

  async function ensureLoaded() {
    if (!activePatientId) return;
    if (!perms.read) {
      showForbidden();
      return;
    }
    await loadProcedures(activePatientId);
  }

  async function loadProcedures(patientId) {
    if (!el.list || !patientId) return;
    const reqId = ++activeLoadRequestId;
    setSectionLoading();
    try {
      const params = new URLSearchParams({ page: "0", size: "20" });
      if (el.typeFilter?.value) params.set("procedureType", el.typeFilter.value);
      if (el.statusFilter?.value) params.set("status", el.statusFilter.value);
      const page = await client.requestJson(
        `/api/v1/patients/${encodeURIComponent(patientId)}/procedures?${params}`
      );
      if (activePatientId !== patientId || reqId !== activeLoadRequestId) return;
      const items = Array.isArray(page?.content) ? page.content : [];
      if (el.countBadge) {
        const total = typeof page?.totalElements === "number" ? page.totalElements : items.length;
        el.countBadge.textContent = String(total);
        el.countBadge.hidden = total === 0;
      }
      renderList(items);
    } catch (error) {
      if (activePatientId !== patientId || reqId !== activeLoadRequestId) return;
      showSectionError(error);
    }
  }

  function renderList(items) {
    if (el.loading) el.loading.hidden = true;
    if (el.error) el.error.hidden = true;
    el.list.replaceChildren();
    if (items.length === 0) {
      el.list.hidden = true;
      if (el.empty) {
        const hasFilters = Boolean(el.typeFilter?.value || el.statusFilter?.value);
        el.empty.textContent = hasFilters
          ? "Sin procedimientos que coincidan con los filtros aplicados."
          : "Sin procedimientos clínicos ni cirugías registrados en el expediente.";
        el.empty.hidden = false;
      }
      return;
    }
    if (el.empty) el.empty.hidden = true;
    el.list.hidden = false;

    const activeItems = [];
    const historyItems = [];
    for (const item of items) {
      if (IN_PROGRESS_STATUSES.has(item.status)) {
        activeItems.push(item);
      } else {
        historyItems.push(item);
      }
    }

    if (activeItems.length > 0) {
      el.list.append(buildProcedureSection("Programados y en curso", activeItems));
    }
    if (historyItems.length > 0) {
      el.list.append(buildProcedureSection("Historial", historyItems));
    }
  }

  function buildProcedureSection(titleText, items) {
    const section = document.createElement("section");
    section.className = "pc-procedures-section";

    const header = document.createElement("div");
    header.className = "pc-procedures-section-header";
    const heading = document.createElement("h4");
    heading.className = "pc-procedures-section-title";
    heading.textContent = titleText;
    const count = document.createElement("span");
    count.className = "pc-procedures-section-count";
    count.textContent = String(items.length);
    header.append(heading, count);
    section.append(header);

    for (const item of items) {
      section.append(buildProcedureCard(item));
    }
    return section;
  }

  function formatProcedureDateSummary(item) {
    const tz = item.branchTimeZone || (item.branchId ? branchTimeZones.get(item.branchId) : null) || activeBranchTimeZone || null;
    if (item.status === "PROGRAMADO" && item.scheduledFor) {
      return `Programado para ${formatSpanishDateTime(item.scheduledFor, tz)}`;
    }
    if (item.status === "EN_EJECUCION") {
      if (item.startedAt) return `Iniciado el ${formatSpanishDateTime(item.startedAt, tz)}`;
      if (item.scheduledFor) return `Programado para ${formatSpanishDateTime(item.scheduledFor, tz)}`;
    }
    if (item.status === "REALIZADO") {
      const ref = item.completedAt || item.startedAt || item.scheduledFor || item.createdAt;
      if (ref) return `Realizado el ${formatSpanishDateTime(ref, tz)}`;
    }
    if (item.status === "CANCELADO") {
      const ref = item.completedAt || item.scheduledFor || item.createdAt;
      return ref ? `Cancelado · ${formatSpanishDateTime(ref, tz)}` : "Cancelado";
    }
    const fallback = item.completedAt || item.startedAt || item.scheduledFor || item.createdAt;
    return fallback ? formatSpanishDateTime(fallback, tz) : "Fecha sin definir";
  }

  function buildProcedureCard(item) {
    const card = document.createElement("article");
    card.className = "pc-procedure-card";
    card.dataset.procedureId = item.id;

    const top = document.createElement("div");
    top.className = "pc-procedure-card-top";

    const main = document.createElement("div");
    main.className = "pc-procedure-main";

    const nameRow = document.createElement("div");
    nameRow.className = "pc-procedure-name-row";
    const title = document.createElement("h5");
    title.className = "pc-procedure-name";
    title.textContent = item.procedureName || "Procedimiento clínico";

    const statusMeta = STATUS_META[item.status] ?? { label: item.status, badgeClass: "pc-procedure-status-pill pc-procedure-status--scheduled" };
    const statusBadge = document.createElement("span");
    statusBadge.className = statusMeta.badgeClass;
    statusBadge.textContent = statusMeta.label;
    nameRow.append(title, statusBadge);
    main.append(nameRow);

    const dateLine = document.createElement("div");
    dateLine.className = "pc-procedure-date";
    dateLine.textContent = formatProcedureDateSummary(item);
    main.append(dateLine);

    const metaLine = document.createElement("div");
    metaLine.className = "pc-procedure-meta";
    const parts = [
      PROCEDURE_TYPE_LABELS[item.procedureType] ?? item.procedureType,
      ORIGIN_LABELS[item.originType] ?? item.originType
    ].filter(Boolean);
    if (item.branchName) parts.push(`Sede: ${item.branchName}`);
    if (item.responsibleVeterinarianName) parts.push(`Profesional: ${item.responsibleVeterinarianName}`);
    else if (item.externalSource) parts.push(`Procedencia: ${item.externalSource}`);
    if (item.materialsCount > 0) parts.push(`Materiales: ${item.materialsCount}`);
    if (item.inventoryConsumed) parts.push("Inventario descontado");
    metaLine.textContent = parts.join(" · ");
    main.append(metaLine);

    if (item.status === "REALIZADO" && item.followUpStatus && item.followUpStatus !== "SIN_SEGUIMIENTO") {
      const fuMeta = FOLLOW_UP_META[item.followUpStatus] ?? FOLLOW_UP_META.SIN_SEGUIMIENTO;
      const fuNote = document.createElement("div");
      fuNote.className = "pc-procedure-followup-note";
      const nextDateText = item.nextFollowUpDate ? ` · Próx. control: ${formatSpanishDate(item.nextFollowUpDate)}` : "";
      fuNote.textContent = `Seguimiento: ${fuMeta.label}${nextDateText}`;
      main.append(fuNote);
    } else if (item.nextFollowUpDate) {
      const fuNote = document.createElement("div");
      fuNote.className = "pc-procedure-followup-note";
      fuNote.textContent = `Próx. control: ${formatSpanishDate(item.nextFollowUpDate)}`;
      main.append(fuNote);
    }

    const actions = buildProcedureActions(item);
    top.append(main, actions);
    card.append(top);
    return card;
  }

  function buildProcedureActions(item) {
    const actions = document.createElement("div");
    actions.className = "pc-procedure-actions";

    if (item.status === "PROGRAMADO" && perms.execute) {
      actions.append(actionBtn("Iniciar", "pc-procedure-context-btn", () => loadAndOpenEditor("START", item.id)));
    } else if (item.status === "EN_EJECUCION" && perms.complete) {
      actions.append(actionBtn("Finalizar", "pc-procedure-context-btn", () => loadAndOpenEditor("COMPLETE", item.id)));
    } else if (item.status === "REALIZADO" && perms.followUp) {
      actions.append(actionBtn("Registrar seguimiento", "pc-procedure-context-btn", () => openFollowUpDialog(item)));
    }

    const detailBtn = actionBtn("Ver detalle →", "btn-link pc-procedure-detail-link", () => openDetail(item.id));
    actions.append(detailBtn);

    const editGroup = [];
    if (item.status === "PROGRAMADO" && perms.update) {
      editGroup.push({ label: "Editar", icon: "edit", onClick: () => loadAndOpenEditor("EDIT_SCHEDULED", item.id) });
    }
    if (item.status === "REALIZADO" && perms.correct) {
      editGroup.push({ label: "Corregir (trazable)", icon: "correct", onClick: () => loadAndOpenEditor("CORRECT", item.id) });
    }

    const statusGroup = [];
    if (item.status === "PROGRAMADO" && perms.complete) {
      statusGroup.push({ label: "Finalizar procedimiento", icon: "complete", onClick: () => loadAndOpenEditor("COMPLETE", item.id) });
    }
    if ((item.status === "PROGRAMADO" || item.status === "EN_EJECUCION") && perms.update) {
      statusGroup.push({ label: "Cancelar procedimiento", icon: "cancel", danger: true, onClick: () => openCancelDialog(item.id) });
    }

    const menuItems = [...editGroup];
    if (editGroup.length > 0 && statusGroup.length > 0) {
      menuItems.push({ divider: true });
    }
    menuItems.push(...statusGroup);

    if (menuItems.length > 0) {
      actions.append(buildProcedureMoreActionsMenu(menuItems, item.procedureName || "procedimiento"));
    }
    return actions;
  }

  function createProcedureMenuIcon(kind) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const add = (tag, attrs) => {
      const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      svg.append(node);
    };

    if (kind === "edit") {
      add("path", { d: "M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" });
    } else if (kind === "correct") {
      add("path", { d: "M12 20h9" });
      add("path", { d: "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" });
    } else if (kind === "complete") {
      add("circle", { cx: "12", cy: "12", r: "10" });
      add("path", { d: "m9 12 2 2 4-4" });
    } else if (kind === "cancel") {
      add("circle", { cx: "12", cy: "12", r: "10" });
      add("path", { d: "m15 9-6 6" });
      add("path", { d: "m9 9 6 6" });
    }
    return svg;
  }

  function buildProcedureMoreActionsMenu(items, procedureLabel) {
    const wrap = document.createElement("div");
    wrap.className = "pc-treatment-more-wrap";

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "btn btn-sm pc-treatment-more-trigger";
    const triggerLabel = document.createElement("span");
    triggerLabel.textContent = "Más acciones";
    const chevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    chevron.setAttribute("width", "13");
    chevron.setAttribute("height", "13");
    chevron.setAttribute("viewBox", "0 0 24 24");
    chevron.setAttribute("fill", "none");
    chevron.setAttribute("stroke", "currentColor");
    chevron.setAttribute("stroke-width", "2.2");
    chevron.setAttribute("stroke-linecap", "round");
    chevron.setAttribute("stroke-linejoin", "round");
    chevron.setAttribute("aria-hidden", "true");
    const chevronPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    chevronPath.setAttribute("d", "m6 9 6 6 6-6");
    chevron.append(chevronPath);
    trigger.append(triggerLabel, chevron);
    trigger.setAttribute("aria-haspopup", "menu");
    trigger.setAttribute("aria-expanded", "false");
    trigger.setAttribute("aria-label", `Más acciones para ${procedureLabel}`);

    const menu = document.createElement("div");
    menu.className = "pc-treatment-more-menu";
    menu.setAttribute("role", "menu");
    menu.hidden = true;

    const closeMenu = ({ restoreFocus = false } = {}) => {
      if (menu.hidden) return;
      menu.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      document.removeEventListener("click", onOutsideClick);
      document.removeEventListener("keydown", onMenuKeyDown);
      if (restoreFocus) trigger.focus();
    };

    const onOutsideClick = (event) => {
      if (!wrap.contains(event.target)) {
        closeMenu();
      }
    };

    const onMenuKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu({ restoreFocus: true });
        return;
      }
      const buttons = Array.from(menu.querySelectorAll('[role="menuitem"]'));
      if (buttons.length === 0) return;
      const idx = buttons.indexOf(document.activeElement);
      if (event.key === "ArrowDown") {
        event.preventDefault();
        buttons[(idx + 1) % buttons.length].focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        buttons[(idx - 1 + buttons.length) % buttons.length].focus();
      }
    };

    for (const item of items) {
      if (item.divider) {
        const div = document.createElement("div");
        div.className = "pc-treatment-more-divider";
        div.setAttribute("role", "separator");
        menu.append(div);
        continue;
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `pc-treatment-more-item${item.danger ? " pc-treatment-more-item--danger" : ""}`;
      btn.setAttribute("role", "menuitem");
      if (item.icon) {
        btn.append(createProcedureMenuIcon(item.icon));
      }
      const lbl = document.createElement("span");
      lbl.textContent = item.label;
      btn.append(lbl);
      btn.addEventListener("click", () => {
        closeMenu();
        item.onClick();
      });
      menu.append(btn);
    }

    trigger.addEventListener("click", (event) => {
      event.stopPropagation();
      const willOpen = menu.hidden;
      if (!willOpen) {
        closeMenu();
        return;
      }
      menu.classList.remove("pc-treatment-more-menu--align-left", "pc-treatment-more-menu--drop-up");
      menu.style.maxHeight = "";
      menu.hidden = false;

      const triggerRect = trigger.getBoundingClientRect();
      const menuHeight = menu.offsetHeight;
      const menuWidth = menu.offsetWidth;
      const spaceBelow = window.innerHeight - triggerRect.bottom - 8;
      const spaceAbove = triggerRect.top - 8;

      if (menuHeight > spaceBelow && spaceAbove > spaceBelow) {
        menu.classList.add("pc-treatment-more-menu--drop-up");
        if (menuHeight > spaceAbove) {
          menu.style.maxHeight = `${Math.max(120, Math.floor(spaceAbove))}px`;
        }
      } else if (menuHeight > spaceBelow) {
        menu.style.maxHeight = `${Math.max(120, Math.floor(spaceBelow))}px`;
      }

      if (triggerRect.right - menuWidth < 8) {
        menu.classList.add("pc-treatment-more-menu--align-left");
      }

      trigger.setAttribute("aria-expanded", "true");
      document.addEventListener("click", onOutsideClick);
      document.addEventListener("keydown", onMenuKeyDown);
      const first = menu.querySelector('[role="menuitem"]');
      if (first) first.focus();
    });

    wrap.append(trigger, menu);
    return wrap;
  }

  function actionBtn(label, variantClass, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `btn btn-sm ${variantClass}`;
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  async function loadAndOpenEditor(mode, procedureId) {
    if (!activePatientId) return;
    try {
      const detail = await client.requestJson(
        `/api/v1/patients/${encodeURIComponent(activePatientId)}/procedures/${encodeURIComponent(procedureId)}`
      );
      openEditor(mode, detail);
    } catch (error) {
      showSectionError(error);
    }
  }

  function createDetailField(labelText, valueText, { full = false } = {}) {
    const field = document.createElement("div");
    field.className = `pc-detail-field${full ? " pc-detail-field--full" : ""}`;
    const label = document.createElement("span");
    label.className = "pc-detail-field-label";
    label.textContent = labelText;
    const value = document.createElement("span");
    value.className = "pc-detail-field-value";
    value.textContent = valueText;
    field.append(label, value);
    return field;
  }

  async function openDetail(procedureId) {
    if (!activePatientId || !el.detailDialog) return;
    try {
      const d = await client.requestJson(
        `/api/v1/patients/${encodeURIComponent(activePatientId)}/procedures/${encodeURIComponent(procedureId)}`
      );
      const tz = getActiveProcedureTimeZone(d);

      el.detailTitle.textContent = d.procedureName || "Detalle de procedimiento";
      if (el.detailSubtitle) {
        const typeLabel = PROCEDURE_TYPE_LABELS[d.procedureType] ?? d.procedureType ?? "";
        el.detailSubtitle.textContent = typeLabel;
        el.detailSubtitle.hidden = !typeLabel;
      }
      if (el.detailStatusBadge) {
        const statusMeta = STATUS_META[d.status] ?? { label: d.status, badgeClass: "pc-procedure-status-pill pc-procedure-status--scheduled" };
        el.detailStatusBadge.className = statusMeta.badgeClass;
        el.detailStatusBadge.textContent = statusMeta.label;
        el.detailStatusBadge.hidden = false;
      }

      el.detailBody.replaceChildren();

      // Destacado / Fechas
      if (d.status === "PROGRAMADO" && d.scheduledFor) {
        const highlight = document.createElement("div");
        highlight.className = "pc-detail-highlight-box";
        const hLabel = document.createElement("div");
        hLabel.className = "pc-detail-highlight-label";
        hLabel.textContent = "Programado para";
        const hValue = document.createElement("div");
        hValue.className = "pc-detail-highlight-value";
        hValue.textContent = formatSpanishDateTime(d.scheduledFor, tz);
        highlight.append(hLabel, hValue);
        if (tz) {
          const hSub = document.createElement("div");
          hSub.className = "pc-detail-highlight-sub";
          hSub.textContent = `Zona horaria: ${tz}`;
          highlight.append(hSub);
        }
        el.detailBody.append(highlight);
      } else if (d.startedAt || d.completedAt || d.scheduledFor) {
        const datesBlock = document.createElement("section");
        datesBlock.className = "pc-detail-grid";
        if (d.startedAt) {
          datesBlock.append(createDetailField("Inicio", formatSpanishDateTime(d.startedAt, tz)));
        }
        if (d.completedAt) {
          datesBlock.append(createDetailField("Finalización", formatSpanishDateTime(d.completedAt, tz)));
        }
        if (d.scheduledFor) {
          datesBlock.append(createDetailField("Programado para", formatSpanishDateTime(d.scheduledFor, tz)));
        }
        if (tz) {
          datesBlock.append(createDetailField("Zona horaria", tz));
        }
        el.detailBody.append(datesBlock);
      }

      // Contexto general (2 columnas)
      const metaBlock = document.createElement("section");
      metaBlock.className = "pc-detail-block";
      const metaGrid = document.createElement("div");
      metaGrid.className = "pc-detail-grid";
      metaGrid.append(
        createDetailField("Sede", d.branchName || "No especificada"),
        createDetailField("Origen", ORIGIN_LABELS[d.originType] ?? d.originType ?? "No especificado")
      );
      if (d.responsibleVeterinarianName) {
        metaGrid.append(createDetailField("Profesional responsable", d.responsibleVeterinarianName));
      }
      if (d.originType === "HISTORICO_EXTERNO" && d.externalSource) {
        metaGrid.append(createDetailField("Procedencia externa", d.externalSource));
      }
      if (d.followUpStatus && d.followUpStatus !== "SIN_SEGUIMIENTO") {
        metaGrid.append(createDetailField("Seguimiento", FOLLOW_UP_META[d.followUpStatus]?.label ?? d.followUpStatus));
      }
      if (d.nextFollowUpDate) {
        metaGrid.append(createDetailField("Próximo control", formatSpanishDate(d.nextFollowUpDate)));
      }
      metaBlock.append(metaGrid);
      el.detailBody.append(metaBlock);

      // Información clínica (solo campos con contenido)
      const clinicalItems = [];
      if (d.clinicalIndication) clinicalItems.push(["Indicación clínica", d.clinicalIndication, true]);
      if (d.description) clinicalItems.push(["Descripción", d.description, true]);
      if (d.preObservations) clinicalItems.push(["Observaciones previas", d.preObservations, true]);
      if (d.anesthesiaProtocol) clinicalItems.push(["Protocolo anestésico", d.anesthesiaProtocol, false]);
      if (d.asaRiskClassification) clinicalItems.push(["Clasificación ASA", d.asaRiskClassification, false]);
      if (d.surgicalApproach) clinicalItems.push(["Abordaje quirúrgico", d.surgicalApproach, true]);
      if (d.findings) clinicalItems.push(["Hallazgos", d.findings, true]);
      if (d.results) clinicalItems.push(["Resultados", d.results, true]);
      if (d.complications) clinicalItems.push(["Complicaciones", d.complications, true]);
      if (d.postOpInstructions) clinicalItems.push(["Indicaciones posteriores", d.postOpInstructions, true]);
      if (d.cancellationReason) clinicalItems.push(["Motivo de cancelación", d.cancellationReason, true]);

      if (clinicalItems.length > 0) {
        const clinicalBlock = document.createElement("section");
        clinicalBlock.className = "pc-detail-block";
        const clinicalTitle = document.createElement("h4");
        clinicalTitle.className = "pc-detail-block-title";
        clinicalTitle.textContent = "Información clínica";
        const clinicalGrid = document.createElement("div");
        clinicalGrid.className = "pc-detail-grid";
        for (const [label, val, full] of clinicalItems) {
          clinicalGrid.append(createDetailField(label, val, { full }));
        }
        clinicalBlock.append(clinicalTitle, clinicalGrid);
        el.detailBody.append(clinicalBlock);
      }

      renderDetailSublist(el.detailMaterialsWrap, el.detailMaterialsList, d.materials || [], (m) => {
        const line = document.createElement("div");
        line.className = "pc-procedure-detail-item";
        const batchInfo = m.batchNumber ? ` · Lote ${m.batchNumber}` : "";
        const invInfo = m.inventoryConsumed ? " · Descontado" : (m.prescriptionItemId ? " · Vía prescripción" : " · Planificado");
        line.textContent = `${m.productName} (${m.productSku}) · Cant. ${m.quantity} ${m.unitOfMeasure || ""}${batchInfo}${invInfo}`;
        return line;
      });

      renderDetailSublist(el.detailFollowUpsWrap, el.detailFollowUpsList, d.followUps || [], (f) => {
        const box = document.createElement("div");
        box.className = "pc-procedure-detail-item";
        const head = document.createElement("div");
        head.className = "fw-semibold text-dark";
        head.textContent = `${FOLLOW_UP_META[f.followUpStatus]?.label ?? f.followUpStatus} · ${formatSpanishDateTime(f.recordedAt, tz)} (${f.recordedByName || "Profesional"})`;
        const body = document.createElement("div");
        body.className = "mt-1";
        body.textContent = f.recoveryNotes;
        box.append(head, body);
        if (f.nextFollowUpDate) {
          const next = document.createElement("div");
          next.className = "text-secondary mt-1";
          next.textContent = `Próximo control: ${formatSpanishDate(f.nextFollowUpDate)}`;
          box.append(next);
        }
        return box;
      });

      renderDetailSublist(el.detailCorrectionsWrap, el.detailCorrectionsList, d.corrections || [], (c) => {
        const line = document.createElement("div");
        line.className = "pc-procedure-detail-item text-secondary";
        line.textContent = `${formatSpanishDateTime(c.createdAt, tz)} · ${c.correctedByName || "Profesional"}: ${c.correctionReason}`;
        return line;
      });

      showDialog(el.detailDialog);
    } catch (error) {
      showSectionError(error);
    }
  }

  function renderDetailSublist(wrap, list, items, mapFn) {
    if (!wrap || !list) return;
    list.replaceChildren();
    if (!items.length) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    for (const item of items) {
      list.append(mapFn(item));
    }
  }

  async function openEditor(mode, record) {
    if (!el.dialog || !activePatientId) return;
    editorMode = mode;
    editingProcedure = record || null;
    clearModalError();
    clearMaterialRows();

    const titles = {
      CREATE: "Registrar procedimiento",
      EDIT_SCHEDULED: "Editar procedimiento programado",
      START: "Iniciar ejecución de procedimiento",
      COMPLETE: "Finalizar procedimiento clínico",
      CORRECT: "Registrar corrección trazable"
    };
    if (el.dialogTitle) el.dialogTitle.textContent = titles[mode] ?? "Procedimiento clínico";
    if (el.contextName) el.contextName.textContent = activePatientName || "Paciente";

    if (el.originSelect) {
      el.originSelect.value = record?.originType ?? "DIRECTA_CLINICA";
      el.originSelect.disabled = mode !== "CREATE";
    }
    if (el.statusSelect) {
      el.statusSelect.value = record?.status ?? "PROGRAMADO";
      el.statusSelect.disabled = mode !== "CREATE";
    }
    if (el.typeSelect) {
      el.typeSelect.value = record?.procedureType ?? "CURACION";
      el.typeSelect.disabled = mode === "START" || mode === "COMPLETE" || mode === "CORRECT";
    }
    if (el.nameInput) {
      el.nameInput.value = record?.procedureName ?? "";
      el.nameInput.disabled = mode === "START" || mode === "COMPLETE";
    }
    if (el.descriptionInput) {
      el.descriptionInput.value = record?.description ?? "";
      el.descriptionInput.disabled = mode === "START" || mode === "COMPLETE";
    }
    if (el.indicationInput) {
      el.indicationInput.value = record?.clinicalIndication ?? "";
      el.indicationInput.disabled = mode === "START" || mode === "COMPLETE";
    }
    const tz = getActiveProcedureTimeZone(record);
    if (el.scheduledInput) el.scheduledInput.value = toLocalDateTimeInput(record?.scheduledFor, tz);
    if (el.startedInput) el.startedInput.value = toLocalDateTimeInput(record?.startedAt, tz);
    if (el.completedInput) el.completedInput.value = toLocalDateTimeInput(record?.completedAt, tz);
    scheduledPair.syncFromHidden();
    startedPair.syncFromHidden();
    completedPair.syncFromHidden();
    syncProcedureTimeZoneNotes(record);
    if (el.externalSourceInput) el.externalSourceInput.value = record?.externalSource ?? "";
    if (el.preObsInput) el.preObsInput.value = record?.preObservations ?? "";
    if (el.anesthesiaInput) el.anesthesiaInput.value = record?.anesthesiaProtocol ?? "";
    if (el.asaSelect) el.asaSelect.value = record?.asaRiskClassification ?? "";
    if (el.approachInput) el.approachInput.value = record?.surgicalApproach ?? "";
    if (el.findingsInput) el.findingsInput.value = record?.findings ?? "";
    if (el.resultsInput) el.resultsInput.value = record?.results ?? "";
    if (el.complicationsInput) el.complicationsInput.value = record?.complications ?? "";
    if (el.postOpInput) el.postOpInput.value = record?.postOpInstructions ?? "";
    if (el.nextFollowUpInput) el.nextFollowUpInput.value = record?.nextFollowUpDate ?? "";
    if (el.followUpStatusSelect) el.followUpStatusSelect.value = record?.followUpStatus ?? "SIN_SEGUIMIENTO";
    if (el.correctionReasonInput) el.correctionReasonInput.value = "";

    if (mode === "EDIT_SCHEDULED" && Array.isArray(record?.materials)) {
      for (const m of record.materials) {
        addMaterialRow(m);
      }
    }

    syncFormVisibility();
    showDialog(el.dialog);
    if (mode === "CREATE") {
      await loadEditorReferenceOptions();
    }
  }

  async function loadEditorReferenceOptions() {
    const tasks = [];
    if (perms.inventory && el.branchSelect) {
      tasks.push(
        client.requestJson("/api/v1/inventory/branches").then((branches) => {
          const list = Array.isArray(branches) ? branches : [];
          el.branchSelect.replaceChildren(new Option("Sucursal actual de sesión", ""));
          for (const b of list) {
            if (b.id && b.timeZone) branchTimeZones.set(b.id, b.timeZone);
            const opt = new Option(b.name, b.id);
            if (activeBranchId && b.id === activeBranchId) opt.selected = true;
            el.branchSelect.append(opt);
          }
          syncProcedureTimeZoneNotes(editingProcedure);
        }).catch(() => {})
      );
    }
    if (perms.consultations && el.consultationSelect && activePatientId) {
      tasks.push(
        client.requestJson(`/api/v1/patients/${encodeURIComponent(activePatientId)}/consultations?page=0&size=20`).then((res) => {
          const items = Array.isArray(res?.items) ? res.items : [];
          el.consultationSelect.replaceChildren(new Option("Selecciona consulta abierta…", ""));
          for (const c of items.filter((it) => it.status === "BORRADOR")) {
            el.consultationSelect.append(new Option(`${formatShortDate(c.startedAt)} · ${c.reason || "Consulta en curso"}`, c.id));
          }
        }).catch(() => {})
      );
    }
    if (perms.appointments && el.appointmentSelect && activePatientId) {
      const now = Date.now();
      const startDate = new Date(now - 7 * 86400000).toISOString().slice(0, 10);
      const endDate = new Date(now + 23 * 86400000).toISOString().slice(0, 10);
      tasks.push(
        client.requestJson(`/api/v1/appointments?startDate=${startDate}&endDate=${endDate}&page=0&size=50`).then((res) => {
          const items = Array.isArray(res?.content) ? res.content : [];
          el.appointmentSelect.replaceChildren(new Option("Sin cita vinculada", ""));
          for (const a of items.filter((it) => it.patientId === activePatientId && it.status !== "CANCELADA" && it.status !== "NO_ASISTIO")) {
            el.appointmentSelect.append(new Option(`${formatShortDate(a.startsAt)} · ${a.appointmentType}`, a.id));
          }
        }).catch(() => {})
      );
    }
    await Promise.all(tasks);
  }

  function closeEditor() {
    closeDialog(el.dialog);
    editingProcedure = null;
  }

  function syncFormVisibility() {
    const origin = el.originSelect?.value || "DIRECTA_CLINICA";
    const status = editorMode === "START"
      ? "EN_EJECUCION"
      : (editorMode === "COMPLETE" || editorMode === "CORRECT"
        ? "REALIZADO"
        : (origin === "HISTORICO_EXTERNO" ? "REALIZADO" : (el.statusSelect?.value || "PROGRAMADO")));
    const procType = el.typeSelect?.value || "CURACION";
    const isSurgical = SURGICAL_TYPES.has(procType);
    const isExternal = origin === "HISTORICO_EXTERNO";

    if (el.originWrap) el.originWrap.hidden = editorMode !== "CREATE";
    if (el.statusWrap) el.statusWrap.hidden = editorMode !== "CREATE" || isExternal;
    if (el.branchWrap) el.branchWrap.hidden = editorMode !== "CREATE" || !perms.inventory;
    if (el.consultationWrap) el.consultationWrap.hidden = editorMode !== "CREATE" || origin !== "CONSULTA_CLINICA";
    if (el.appointmentWrap) el.appointmentWrap.hidden = editorMode !== "CREATE" || isExternal;
    if (el.externalSourceWrap) el.externalSourceWrap.hidden = !isExternal;

    if (el.scheduledWrap) el.scheduledWrap.hidden = !(status === "PROGRAMADO" && (editorMode === "CREATE" || editorMode === "EDIT_SCHEDULED"));
    if (el.startedWrap) el.startedWrap.hidden = !(editorMode === "START" || (editorMode === "CREATE" && status === "EN_EJECUCION"));
    if (el.completedWrap) el.completedWrap.hidden = !(editorMode === "COMPLETE" || (editorMode === "CREATE" && status === "REALIZADO"));

    if (el.surgicalSection) el.surgicalSection.hidden = !isSurgical;
    if (el.anesthesiaReqMark) el.anesthesiaReqMark.hidden = !(isSurgical && status === "REALIZADO" && !isExternal);
    if (el.outcomeSection) el.outcomeSection.hidden = status !== "REALIZADO";
    if (el.materialsSection) {
      const canShowMaterials = !isExternal && editorMode !== "START" && editorMode !== "CORRECT" && perms.products;
      el.materialsSection.hidden = !canShowMaterials;
    }
    if (el.correctionWrap) el.correctionWrap.hidden = editorMode !== "CORRECT";
  }

  function clearMaterialRows() {
    materialRows = [];
    if (el.materialsRows) el.materialsRows.replaceChildren();
  }

  function addMaterialRow(existing = null) {
    if (!el.materialsRows) return;
    const row = document.createElement("div");
    row.className = "row g-2 align-items-end border rounded p-2 bg-white";

    const prodCol = document.createElement("div");
    prodCol.className = "col-12 col-sm-5";
    const prodSelect = document.createElement("select");
    prodSelect.className = "form-select form-select-sm";
    prodSelect.setAttribute("aria-label", "Producto del catálogo");
    prodSelect.dataset.searchPlaceholder = "Buscar producto…";
    if (existing?.productId) {
      prodSelect.append(new Option(`${existing.productName} (${existing.productSku})`, existing.productId, true, true));
    } else {
      prodSelect.append(new Option("Buscar producto…", ""));
    }
    prodCol.append(prodSelect);

    const batchCol = document.createElement("div");
    batchCol.className = "col-6 col-sm-3";
    const batchSelect = document.createElement("select");
    batchSelect.className = "form-select form-select-sm";
    batchSelect.setAttribute("aria-label", "Lote");
    batchSelect.append(new Option("FEFO automático", ""));
    if (existing?.batchId) {
      batchSelect.append(new Option(existing.batchNumber || existing.batchId, existing.batchId, true, true));
    }
    batchCol.append(batchSelect);

    const qtyCol = document.createElement("div");
    qtyCol.className = "col-6 col-sm-2";
    const qtyInput = document.createElement("input");
    qtyInput.type = "number";
    qtyInput.step = "0.001";
    qtyInput.min = "0.001";
    qtyInput.value = existing?.quantity ?? "1";
    qtyInput.className = "form-control form-control-sm";
    qtyInput.setAttribute("aria-label", "Cantidad");
    qtyCol.append(qtyInput);

    const ctrlCol = document.createElement("div");
    ctrlCol.className = "col-12 col-sm-2 d-flex align-items-center justify-content-between gap-1";
    const chkWrap = document.createElement("div");
    chkWrap.className = "form-check mb-0";
    const chk = document.createElement("input");
    chk.type = "checkbox";
    chk.className = "form-check-input";
    chk.checked = existing ? Boolean(existing.consumeInventory) : true;
    chk.title = "Descontar de inventario";
    const chkLbl = document.createElement("label");
    chkLbl.className = "form-check-label small";
    chkLbl.textContent = "Stock";
    chkWrap.append(chk, chkLbl);

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-sm btn-outline-danger py-0 px-1";
    removeBtn.textContent = "×";
    removeBtn.setAttribute("aria-label", "Quitar material");
    removeBtn.addEventListener("click", () => {
      materialRows = materialRows.filter((r) => r.row !== row);
      row.remove();
    });
    ctrlCol.append(chkWrap, removeBtn);

    row.append(prodCol, batchCol, qtyCol, ctrlCol);
    el.materialsRows.append(row);

    const entry = { row, prodSelect, batchSelect, qtyInput, chk };
    materialRows.push(entry);

    registerRemoteSelectSearch(prodSelect, async (query) => {
      if (!perms.products) return [];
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
    enhanceSelect(batchSelect);

    prodSelect.addEventListener("change", () => loadBatchesForRow(entry));
  }

  async function loadBatchesForRow(entry) {
    const productId = entry.prodSelect.value;
    const branchId = el.branchSelect?.value || activeBranchId;
    entry.batchSelect.replaceChildren(new Option("FEFO automático", ""));
    if (!productId || !branchId || !perms.inventory) return;
    try {
      const batches = await client.requestJson(
        `/api/v1/inventory/branches/${encodeURIComponent(branchId)}/products/${encodeURIComponent(productId)}/batches`
      );
      if (Array.isArray(batches)) {
        for (const b of batches) {
          entry.batchSelect.append(
            new Option(`${b.batchNumber} (Disp: ${b.availableQuantity}${b.expirationDate ? ` · Vence ${b.expirationDate}` : ""})`, b.id)
          );
        }
      }
    } catch {
      // Fallback to FEFO automatic option if product does not track batches
    }
  }

  function handleBranchChange() {
    for (const entry of materialRows) {
      loadBatchesForRow(entry);
    }
  }

  function collectMaterialsPayload() {
    const list = [];
    for (const entry of materialRows) {
      const productId = entry.prodSelect.value;
      const quantity = Number(entry.qtyInput.value);
      if (!productId) continue;
      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new Error("La cantidad de cada material debe ser mayor a cero.");
      }
      list.push({
        productId,
        batchId: entry.batchSelect.value || null,
        quantity,
        consumeInventory: Boolean(entry.chk.checked)
      });
    }
    return list;
  }

  async function handleEditorSubmit() {
    if (!activePatientId || saving) return;
    clearModalError();
    saving = true;
    if (el.submitBtn) el.submitBtn.disabled = true;

    try {
      const baseId = encodeURIComponent(activePatientId);
      if (editorMode === "CREATE") {
        const originType = el.originSelect?.value || "DIRECTA_CLINICA";
        const status = originType === "HISTORICO_EXTERNO" ? "REALIZADO" : (el.statusSelect?.value || "PROGRAMADO");
        const materials = originType === "HISTORICO_EXTERNO" ? [] : collectMaterialsPayload();
        const tz = getActiveProcedureTimeZone(editingProcedure);
        const payload = {
          branchId: el.branchSelect?.value || null,
          consultationId: originType === "CONSULTA_CLINICA" ? (el.consultationSelect?.value || null) : null,
          appointmentId: originType !== "HISTORICO_EXTERNO" ? (el.appointmentSelect?.value || null) : null,
          procedureType: el.typeSelect?.value,
          procedureName: (el.nameInput?.value || "").trim(),
          description: trimOrNull(el.descriptionInput?.value),
          clinicalIndication: trimOrNull(el.indicationInput?.value),
          originType,
          externalSource: trimOrNull(el.externalSourceInput?.value),
          status,
          scheduledFor: status === "PROGRAMADO" ? toIsoInstant(el.scheduledInput?.value, tz) : null,
          startedAt: status === "EN_EJECUCION" ? toIsoInstant(el.startedInput?.value, tz) : null,
          completedAt: status === "REALIZADO" ? toIsoInstant(el.completedInput?.value, tz) : null,
          anesthesiaProtocol: trimOrNull(el.anesthesiaInput?.value),
          asaRiskClassification: trimOrNull(el.asaSelect?.value),
          surgicalApproach: trimOrNull(el.approachInput?.value),
          preObservations: trimOrNull(el.preObsInput?.value),
          findings: trimOrNull(el.findingsInput?.value),
          results: trimOrNull(el.resultsInput?.value),
          complications: trimOrNull(el.complicationsInput?.value),
          postOpInstructions: trimOrNull(el.postOpInput?.value),
          nextFollowUpDate: el.nextFollowUpInput?.value || null,
          followUpStatus: status === "REALIZADO" ? (el.followUpStatusSelect?.value || "SIN_SEGUIMIENTO") : null,
          materials
        };
        await client.requestJson(`/api/v1/patients/${baseId}/procedures`, {
          method: "POST",
          body: JSON.stringify(payload)
        });
      } else if (editorMode === "EDIT_SCHEDULED") {
        const procId = encodeURIComponent(editingProcedure.id);
        const payload = {
          procedureType: el.typeSelect?.value,
          procedureName: (el.nameInput?.value || "").trim(),
          description: trimOrNull(el.descriptionInput?.value),
          clinicalIndication: trimOrNull(el.indicationInput?.value),
          scheduledFor: toIsoInstant(el.scheduledInput?.value, getActiveProcedureTimeZone(editingProcedure)),
          anesthesiaProtocol: trimOrNull(el.anesthesiaInput?.value),
          asaRiskClassification: trimOrNull(el.asaSelect?.value),
          surgicalApproach: trimOrNull(el.approachInput?.value),
          preObservations: trimOrNull(el.preObsInput?.value),
          materials: collectMaterialsPayload()
        };
        await client.requestJson(`/api/v1/patients/${baseId}/procedures/${procId}`, {
          method: "PUT",
          body: JSON.stringify(payload)
        });
      } else if (editorMode === "START") {
        const procId = encodeURIComponent(editingProcedure.id);
        await client.requestJson(`/api/v1/patients/${baseId}/procedures/${procId}/start`, {
          method: "POST",
          body: JSON.stringify({
            startedAt: toIsoInstant(el.startedInput?.value, getActiveProcedureTimeZone(editingProcedure)),
            anesthesiaProtocol: trimOrNull(el.anesthesiaInput?.value),
            asaRiskClassification: trimOrNull(el.asaSelect?.value),
            surgicalApproach: trimOrNull(el.approachInput?.value),
            preObservations: trimOrNull(el.preObsInput?.value)
          })
        });
      } else if (editorMode === "COMPLETE") {
        const procId = encodeURIComponent(editingProcedure.id);
        await client.requestJson(`/api/v1/patients/${baseId}/procedures/${procId}/complete`, {
          method: "POST",
          body: JSON.stringify({
            completedAt: toIsoInstant(el.completedInput?.value, getActiveProcedureTimeZone(editingProcedure)),
            anesthesiaProtocol: trimOrNull(el.anesthesiaInput?.value),
            asaRiskClassification: trimOrNull(el.asaSelect?.value),
            surgicalApproach: trimOrNull(el.approachInput?.value),
            findings: trimOrNull(el.findingsInput?.value),
            results: trimOrNull(el.resultsInput?.value),
            complications: trimOrNull(el.complicationsInput?.value),
            postOpInstructions: trimOrNull(el.postOpInput?.value),
            nextFollowUpDate: el.nextFollowUpInput?.value || null,
            followUpStatus: el.followUpStatusSelect?.value || "SIN_SEGUIMIENTO",
            materials: collectMaterialsPayload()
          })
        });
      } else if (editorMode === "CORRECT") {
        const procId = encodeURIComponent(editingProcedure.id);
        await client.requestJson(`/api/v1/patients/${baseId}/procedures/${procId}/corrections`, {
          method: "POST",
          body: JSON.stringify({
            correctionReason: (el.correctionReasonInput?.value || "").trim(),
            procedureName: trimOrNull(el.nameInput?.value),
            description: trimOrNull(el.descriptionInput?.value),
            clinicalIndication: trimOrNull(el.indicationInput?.value),
            anesthesiaProtocol: trimOrNull(el.anesthesiaInput?.value),
            asaRiskClassification: trimOrNull(el.asaSelect?.value),
            surgicalApproach: trimOrNull(el.approachInput?.value),
            preObservations: trimOrNull(el.preObsInput?.value),
            findings: trimOrNull(el.findingsInput?.value),
            results: trimOrNull(el.resultsInput?.value),
            complications: trimOrNull(el.complicationsInput?.value),
            postOpInstructions: trimOrNull(el.postOpInput?.value),
            nextFollowUpDate: el.nextFollowUpInput?.value || null
          })
        });
      }

      closeEditor();
      await loadProcedures(activePatientId);
    } catch (error) {
      showModalError(error);
    } finally {
      saving = false;
      if (el.submitBtn) el.submitBtn.disabled = false;
    }
  }

  function openFollowUpDialog(item) {
    if (!el.followUpDialog) return;
    activeActionProcedureId = item.id;
    if (el.followUpError) el.followUpError.hidden = true;
    if (el.followUpModalStatus) el.followUpModalStatus.value = item.followUpStatus === "ALTA_CLINICA" ? "ALTA_CLINICA" : "EN_SEGUIMIENTO";
    if (el.followUpModalNextDate) el.followUpModalNextDate.value = item.nextFollowUpDate || "";
    if (el.followUpModalNotes) el.followUpModalNotes.value = "";
    if (el.followUpModalComplications) el.followUpModalComplications.value = "";
    if (el.followUpModalPostOp) el.followUpModalPostOp.value = "";
    showDialog(el.followUpDialog);
  }

  async function handleFollowUpSubmit() {
    if (!activePatientId || !activeActionProcedureId || saving) return;
    const notes = (el.followUpModalNotes?.value || "").trim();
    if (!notes) {
      if (el.followUpErrorMsg) el.followUpErrorMsg.textContent = "Las observaciones de recuperación son obligatorias.";
      if (el.followUpError) el.followUpError.hidden = false;
      return;
    }
    saving = true;
    if (el.followUpSubmitBtn) el.followUpSubmitBtn.disabled = true;
    try {
      await client.requestJson(
        `/api/v1/patients/${encodeURIComponent(activePatientId)}/procedures/${encodeURIComponent(activeActionProcedureId)}/follow-ups`,
        {
          method: "POST",
          body: JSON.stringify({
            followUpStatus: el.followUpModalStatus?.value || "EN_SEGUIMIENTO",
            recoveryNotes: notes,
            complications: trimOrNull(el.followUpModalComplications?.value),
            postOpInstructions: trimOrNull(el.followUpModalPostOp?.value),
            nextFollowUpDate: el.followUpModalNextDate?.value || null
          })
        }
      );
      closeDialog(el.followUpDialog);
      await loadProcedures(activePatientId);
    } catch (error) {
      if (el.followUpErrorMsg) el.followUpErrorMsg.textContent = error instanceof ApiRequestError ? error.message : "No fue posible registrar el seguimiento.";
      if (el.followUpError) el.followUpError.hidden = false;
    } finally {
      saving = false;
      if (el.followUpSubmitBtn) el.followUpSubmitBtn.disabled = false;
    }
  }

  function openCancelDialog(procedureId) {
    if (!el.cancelDialog) return;
    activeActionProcedureId = procedureId;
    if (el.cancelError) el.cancelError.hidden = true;
    if (el.cancelReasonInput) el.cancelReasonInput.value = "";
    showDialog(el.cancelDialog);
  }

  async function handleCancelSubmit() {
    if (!activePatientId || !activeActionProcedureId || saving) return;
    const reason = (el.cancelReasonInput?.value || "").trim();
    if (!reason) {
      if (el.cancelErrorMsg) el.cancelErrorMsg.textContent = "El motivo de cancelación es obligatorio.";
      if (el.cancelError) el.cancelError.hidden = false;
      return;
    }
    saving = true;
    if (el.cancelConfirmBtn) el.cancelConfirmBtn.disabled = true;
    try {
      await client.requestJson(
        `/api/v1/patients/${encodeURIComponent(activePatientId)}/procedures/${encodeURIComponent(activeActionProcedureId)}/cancel`,
        {
          method: "POST",
          body: JSON.stringify({ cancellationReason: reason })
        }
      );
      closeDialog(el.cancelDialog);
      await loadProcedures(activePatientId);
    } catch (error) {
      if (el.cancelErrorMsg) el.cancelErrorMsg.textContent = error instanceof ApiRequestError ? error.message : "No fue posible cancelar el procedimiento.";
      if (el.cancelError) el.cancelError.hidden = false;
    } finally {
      saving = false;
      if (el.cancelConfirmBtn) el.cancelConfirmBtn.disabled = false;
    }
  }

  function setSectionLoading() {
    if (el.loading) el.loading.hidden = false;
    if (el.error) el.error.hidden = true;
    if (el.empty) el.empty.hidden = true;
    if (el.list) el.list.hidden = true;
  }

  function showForbidden() {
    if (el.loading) el.loading.hidden = true;
    if (el.empty) el.empty.hidden = true;
    if (el.list) el.list.hidden = true;
    if (el.errorMsg) el.errorMsg.textContent = "Permiso insuficiente (PROCEDURE_READ).";
    if (el.errorCorr) el.errorCorr.hidden = true;
    if (el.error) el.error.hidden = false;
  }

  function showSectionError(error) {
    if (el.loading) el.loading.hidden = true;
    if (el.list) el.list.hidden = true;
    if (el.empty) el.empty.hidden = true;
    if (el.errorMsg) {
      el.errorMsg.textContent = error instanceof ApiRequestError ? error.message : "No fue posible cargar los procedimientos clínicos.";
    }
    if (el.errorCorr) {
      const corr = error instanceof ApiRequestError ? error.correlationId : "";
      el.errorCorr.textContent = corr ? `Código de seguimiento: ${corr}` : "";
      el.errorCorr.hidden = !corr;
    }
    if (el.error) el.error.hidden = false;
  }

  function clearModalError() {
    if (el.dialogError) el.dialogError.hidden = true;
    if (el.dialogErrorMsg) el.dialogErrorMsg.textContent = "";
    if (el.dialogErrorCorr) {
      el.dialogErrorCorr.textContent = "";
      el.dialogErrorCorr.hidden = true;
    }
  }

  function showModalError(error) {
    if (el.dialogErrorMsg) {
      el.dialogErrorMsg.textContent = error instanceof ApiRequestError
        ? error.message
        : (error?.message || "No fue posible guardar el procedimiento.");
    }
    if (el.dialogErrorCorr) {
      const corr = error instanceof ApiRequestError ? error.correlationId : "";
      el.dialogErrorCorr.textContent = corr ? `Código de seguimiento: ${corr}` : "";
      el.dialogErrorCorr.hidden = !corr;
    }
    if (el.dialogError) el.dialogError.hidden = false;
  }

  function getActiveProcedureTimeZone(record = editingProcedure) {
    const selectedBranchId = editorMode === "CREATE"
      ? (el.branchSelect?.value || activeBranchId)
      : (record?.branchId || activeBranchId);
    return record?.branchTimeZone
      || (selectedBranchId ? branchTimeZones.get(selectedBranchId) : null)
      || activeBranchTimeZone
      || null;
  }

  function syncProcedureTimeZoneNotes(record = editingProcedure) {
    if (!el.tzNotes) return;
    const tz = getActiveProcedureTimeZone(record);
    for (const note of el.tzNotes) {
      if (tz) {
        note.textContent = `Zona horaria de la sede: ${tz}`;
        note.hidden = false;
      } else {
        note.textContent = "";
        note.hidden = true;
      }
    }
  }

  function bindDateTimePair(hiddenInput, dateInput, timeInput) {
    const syncFromHidden = () => {
      if (!dateInput || !timeInput) return;
      const val = String(hiddenInput?.value || "");
      const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(val);
      dateInput.value = match ? match[1] : "";
      timeInput.value = match ? match[2] : "";
      dateInput.dispatchEvent(new Event("change", { bubbles: true }));
      timeInput.dispatchEvent(new Event("change", { bubbles: true }));
    };

    const syncToHidden = () => {
      if (!hiddenInput || !dateInput || !timeInput) return;
      const d = dateInput.value;
      const t = timeInput.value;
      hiddenInput.value = (d && t) ? `${d}T${t}` : "";
    };

    dateInput?.addEventListener("change", () => {
      if (!dateInput.value && timeInput) {
        timeInput.value = "";
        timeInput.dispatchEvent(new Event("change", { bubbles: true }));
      }
      syncToHidden();
    });
    timeInput?.addEventListener("change", syncToHidden);
    return { syncFromHidden, syncToHidden };
  }

  const instance = Object.freeze({ sessionReady, reset, loadForPatient, ensureLoaded });
  document.__petcareProceduresController = instance;
  return instance;
}

function trimOrNull(val) {
  const s = (val || "").trim();
  return s.length ? s : null;
}

function formatPartsInTimeZone(iso, timeZone) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  if (!timeZone) {
    const pad = (n) => String(n).padStart(2, "0");
    return {
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      time: `${pad(d.getHours())}:${pad(d.getMinutes())}`
    };
  }
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).formatToParts(d);
    const map = {};
    for (const p of parts) {
      if (p.type !== "literal") map[p.type] = p.value;
    }
    const hour = map.hour === "24" ? "00" : map.hour;
    return {
      date: `${map.year}-${map.month}-${map.day}`,
      time: `${hour}:${map.minute}`
    };
  } catch {
    return formatPartsInTimeZone(iso, null);
  }
}

function toIsoInstant(localVal, timeZone = null) {
  if (!localVal) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(localVal).trim());
  if (!match) {
    const d = new Date(localVal);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (!timeZone) {
    const d = new Date(year, month - 1, day, hour, minute, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  try {
    let utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
    for (let i = 0; i < 2; i++) {
      const rendered = formatPartsInTimeZone(new Date(utcGuess).toISOString(), timeZone);
      if (!rendered) break;
      const [ry, rm, rd] = rendered.date.split("-").map(Number);
      const [rh, rmin] = rendered.time.split(":").map(Number);
      const renderedUtc = Date.UTC(ry, rm - 1, rd, rh, rmin, 0, 0);
      const desiredUtc = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
      const diff = desiredUtc - renderedUtc;
      if (diff === 0) break;
      utcGuess += diff;
    }
    return new Date(utcGuess).toISOString();
  } catch {
    return toIsoInstant(localVal, null);
  }
}

function toLocalDateTimeInput(iso, timeZone = null) {
  const parts = formatPartsInTimeZone(iso, timeZone);
  return parts ? `${parts.date}T${parts.time}` : "";
}

function formatSpanishDate(dateStr) {
  if (!dateStr) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr).trim());
  if (!match) return formatShortDate(dateStr);
  try {
    const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(dt);
  } catch {
    return String(dateStr);
  }
}

function formatSpanishDateTime(raw, timeZone = null) {
  if (!raw) return "—";
  try {
    const opts = { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false };
    if (timeZone) opts.timeZone = timeZone;
    return new Intl.DateTimeFormat("es-ES", opts).format(new Date(raw));
  } catch {
    return formatDateTime(raw);
  }
}

function formatShortDate(raw) {
  if (!raw) return "—";
  try {
    return new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(new Date(raw));
  } catch {
    return String(raw).slice(0, 10);
  }
}

function formatDateTime(raw) {
  if (!raw) return "—";
  try {
    return new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(raw));
  } catch {
    return String(raw);
  }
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

function resolveElements(document) {
  return {
    countBadge: document.querySelector("#patient-profile-procedures-count"),
    typeFilter: document.querySelector("#patient-procedure-type-filter"),
    statusFilter: document.querySelector("#patient-procedure-status-filter"),
    addBtn: document.querySelector("#patient-procedure-add-button"),
    loading: document.querySelector("#patient-profile-procedures-loading"),
    error: document.querySelector("#patient-profile-procedures-error"),
    errorMsg: document.querySelector("#patient-profile-procedures-error-message"),
    errorCorr: document.querySelector("#patient-profile-procedures-error-correlation"),
    retryBtn: document.querySelector("#retry-patient-procedures"),
    empty: document.querySelector("#patient-profile-procedures-empty"),
    list: document.querySelector("#patient-profile-procedures-list"),

    dialog: document.querySelector("#procedure-editor-dialog"),
    dialogTitle: document.querySelector("#procedure-dialog-title"),
    dialogCloseBtn: document.querySelector("#procedure-dialog-close-button"),
    contextName: document.querySelector("#procedure-context-patient-name"),
    dialogError: document.querySelector("#procedure-dialog-error"),
    dialogErrorMsg: document.querySelector("#procedure-dialog-error-message"),
    dialogErrorCorr: document.querySelector("#procedure-dialog-error-correlation"),
    form: document.querySelector("#procedure-editor-form"),

    originWrap: document.querySelector("#procedure-origin-wrap"),
    originSelect: document.querySelector("#procedure-origin-select"),
    statusWrap: document.querySelector("#procedure-status-wrap"),
    statusSelect: document.querySelector("#procedure-status-select"),
    branchWrap: document.querySelector("#procedure-branch-wrap"),
    branchSelect: document.querySelector("#procedure-branch-select"),
    consultationWrap: document.querySelector("#procedure-consultation-wrap"),
    consultationSelect: document.querySelector("#procedure-consultation-select"),
    appointmentWrap: document.querySelector("#procedure-appointment-wrap"),
    appointmentSelect: document.querySelector("#procedure-appointment-select"),
    typeSelect: document.querySelector("#procedure-type-select"),
    nameInput: document.querySelector("#procedure-name-input"),
    scheduledWrap: document.querySelector("#procedure-scheduled-wrap"),
    scheduledInput: document.querySelector("#procedure-scheduled-input"),
    scheduledDateInput: document.querySelector("#procedure-scheduled-date-input"),
    scheduledTimeInput: document.querySelector("#procedure-scheduled-time-input"),
    startedWrap: document.querySelector("#procedure-started-wrap"),
    startedInput: document.querySelector("#procedure-started-input"),
    startedDateInput: document.querySelector("#procedure-started-date-input"),
    startedTimeInput: document.querySelector("#procedure-started-time-input"),
    completedWrap: document.querySelector("#procedure-completed-wrap"),
    completedInput: document.querySelector("#procedure-completed-input"),
    completedDateInput: document.querySelector("#procedure-completed-date-input"),
    completedTimeInput: document.querySelector("#procedure-completed-time-input"),
    tzNotes: document.querySelectorAll("#procedure-editor-dialog [data-procedure-tz-note]"),
    externalSourceWrap: document.querySelector("#procedure-external-source-wrap"),
    externalSourceInput: document.querySelector("#procedure-external-source-input"),
    indicationInput: document.querySelector("#procedure-indication-input"),
    descriptionInput: document.querySelector("#procedure-description-input"),
    preObsInput: document.querySelector("#procedure-pre-observations-input"),

    surgicalSection: document.querySelector("#procedure-surgical-section"),
    anesthesiaInput: document.querySelector("#procedure-anesthesia-input"),
    anesthesiaReqMark: document.querySelector("#procedure-anesthesia-required-mark"),
    asaSelect: document.querySelector("#procedure-asa-select"),
    approachInput: document.querySelector("#procedure-approach-input"),

    outcomeSection: document.querySelector("#procedure-outcome-section"),
    findingsInput: document.querySelector("#procedure-findings-input"),
    resultsInput: document.querySelector("#procedure-results-input"),
    complicationsInput: document.querySelector("#procedure-complications-input"),
    followUpStatusSelect: document.querySelector("#procedure-followup-status-select"),
    postOpInput: document.querySelector("#procedure-postop-input"),
    nextFollowUpInput: document.querySelector("#procedure-next-followup-input"),

    materialsSection: document.querySelector("#procedure-materials-section"),
    addMaterialBtn: document.querySelector("#procedure-add-material-button"),
    materialsRows: document.querySelector("#procedure-materials-rows"),
    correctionWrap: document.querySelector("#procedure-correction-wrap"),
    correctionReasonInput: document.querySelector("#procedure-correction-reason-input"),
    cancelBtn: document.querySelector("#procedure-cancel-button"),
    submitBtn: document.querySelector("#procedure-submit-button"),

    detailDialog: document.querySelector("#procedure-detail-dialog"),
    detailTitle: document.querySelector("#procedure-detail-title"),
    detailSubtitle: document.querySelector("#procedure-detail-subtitle"),
    detailStatusBadge: document.querySelector("#procedure-detail-status-badge"),
    detailCloseBtn: document.querySelector("#procedure-detail-close-button"),
    detailBody: document.querySelector("#procedure-detail-body"),
    detailMaterialsWrap: document.querySelector("#procedure-detail-materials-wrap"),
    detailMaterialsList: document.querySelector("#procedure-detail-materials-list"),
    detailFollowUpsWrap: document.querySelector("#procedure-detail-followups-wrap"),
    detailFollowUpsList: document.querySelector("#procedure-detail-followups-list"),
    detailCorrectionsWrap: document.querySelector("#procedure-detail-corrections-wrap"),
    detailCorrectionsList: document.querySelector("#procedure-detail-corrections-list"),
    detailOkBtn: document.querySelector("#procedure-detail-ok-button"),

    followUpDialog: document.querySelector("#procedure-followup-dialog"),
    followUpCloseBtn: document.querySelector("#procedure-followup-close-button"),
    followUpError: document.querySelector("#procedure-followup-error"),
    followUpErrorMsg: document.querySelector("#procedure-followup-error-message"),
    followUpForm: document.querySelector("#procedure-followup-form"),
    followUpModalStatus: document.querySelector("#procedure-followup-modal-status"),
    followUpModalNextDate: document.querySelector("#procedure-followup-modal-next-date"),
    followUpModalNotes: document.querySelector("#procedure-followup-modal-notes"),
    followUpModalComplications: document.querySelector("#procedure-followup-modal-complications"),
    followUpModalPostOp: document.querySelector("#procedure-followup-modal-postop"),
    followUpCancelBtn: document.querySelector("#procedure-followup-cancel-button"),
    followUpSubmitBtn: document.querySelector("#procedure-followup-submit-button"),

    cancelDialog: document.querySelector("#procedure-cancel-dialog"),
    cancelDlgCloseBtn: document.querySelector("#procedure-cancel-close-button"),
    cancelError: document.querySelector("#procedure-cancel-error"),
    cancelErrorMsg: document.querySelector("#procedure-cancel-error-message"),
    cancelForm: document.querySelector("#procedure-cancel-form"),
    cancelReasonInput: document.querySelector("#procedure-cancel-reason-input"),
    cancelDlgDismissBtn: document.querySelector("#procedure-cancel-dismiss-button"),
    cancelConfirmBtn: document.querySelector("#procedure-cancel-confirm-button")
  };
}
