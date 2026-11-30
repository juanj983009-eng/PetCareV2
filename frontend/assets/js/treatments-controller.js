import { ApiRequestError } from "./api-client.js";
import { enhanceSelect } from "./custom-controls.js";
import { getLocale } from "./i18n.js";

const TREATMENT_READ = "TREATMENT_READ";
const TREATMENT_CREATE = "TREATMENT_CREATE";
const TREATMENT_UPDATE = "TREATMENT_UPDATE";
const TREATMENT_FOLLOW_UP = "TREATMENT_FOLLOW_UP";
const TREATMENT_STATUS_MANAGE = "TREATMENT_STATUS_MANAGE";
const TREATMENT_CORRECT = "TREATMENT_CORRECT";
const CONSULTATION_READ = "CONSULTATION_READ";
const PROCEDURE_READ = "PROCEDURE_READ";
const APPOINTMENT_READ = "APPOINTMENT_READ";

const STATUS_META = Object.freeze({
  PLANIFICADO: { label: "Planificado", badgeClass: "pc-treatment-status-pill pc-treatment-status--planned" },
  ACTIVO: { label: "Activo", badgeClass: "pc-treatment-status-pill pc-treatment-status--active" },
  SUSPENDIDO: { label: "Suspendido", badgeClass: "pc-treatment-status-pill pc-treatment-status--suspended" },
  FINALIZADO: { label: "Finalizado", badgeClass: "pc-treatment-status-pill pc-treatment-status--completed" },
  CANCELADO: { label: "Cancelado", badgeClass: "pc-treatment-status-pill pc-treatment-status--cancelled" }
});

const IN_PROGRESS_STATUSES = new Set(["ACTIVO", "PLANIFICADO", "SUSPENDIDO"]);

const SPANISH_SHORT_DATE = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC"
});

const SPANISH_DATE_TIME = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false
});

function formatSpanishDate(dateStr) {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr).trim());
  if (!match) return String(dateStr);
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(dt.getTime()) ? String(dateStr) : SPANISH_SHORT_DATE.format(dt);
}

function formatSpanishDateTime(dateTimeStr) {
  if (!dateTimeStr) return null;
  const dt = new Date(dateTimeStr);
  return Number.isNaN(dt.getTime()) ? String(dateTimeStr) : SPANISH_DATE_TIME.format(dt);
}

const ORIGIN_LABELS = Object.freeze({
  CONSULTA_CLINICA: "Consulta clínica",
  DIRECTA_CLINICA: "Directo en clínica",
  HISTORICO_EXTERNO: "Histórico externo"
});

const EVOLUTION_LABELS = Object.freeze({
  MEJORIA: "Mejoría",
  ESTABLE: "Estable",
  SIN_CAMBIOS: "Sin cambios",
  EMPEORAMIENTO: "Empeoramiento",
  REACCION_ADVERSA: "Reacción adversa",
  ALTA_SUGERIDA: "Alta clínica sugerida"
});

const COMPLIANCE_LABELS = Object.freeze({
  COMPLETO: "Completo",
  PARCIAL: "Parcial",
  BAJO: "Bajo",
  NO_REPORTADO: "No reportado"
});

export function createTreatmentsController({ document, client }) {
  const el = resolveElements(document);
  let perms = {};
  let activePatientId = null;
  let activePatientName = "";
  let activeBranchId = null;
  let activeLoadRequestId = 0;
  let editorMode = "CREATE";
  let editingTreatment = null;
  let actionMode = null;
  let actionTreatment = null;
  let saving = false;

  function isControllerActive() {
    return !document.__petcareTreatmentsController || document.__petcareTreatmentsController === instance;
  }

  el.addBtn?.addEventListener("click", () => isControllerActive() && openEditor("CREATE", null));
  el.retryBtn?.addEventListener("click", () => isControllerActive() && activePatientId && loadTreatments(activePatientId));
  el.statusFilter?.addEventListener("change", () => isControllerActive() && activePatientId && loadTreatments(activePatientId));
  el.originFilter?.addEventListener("change", () => isControllerActive() && activePatientId && loadTreatments(activePatientId));

  el.dialogCloseBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.dialog));
  el.cancelBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.dialog));
  el.originSelect?.addEventListener("change", () => isControllerActive() && syncEditorVisibility());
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

  el.actionCloseBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.actionDialog));
  el.actionDismissBtn?.addEventListener("click", () => isControllerActive() && closeDialog(el.actionDialog));
  el.actionForm?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    if (isControllerActive()) handleActionSubmit();
  });
  el.actionDateInput?.addEventListener("change", () => {
    if (isControllerActive()) syncCompleteReasonRequirement();
  });

  function sessionReady(identity) {
    const auths = new Set(identity?.authorities ?? []);
    perms = {
      read: auths.has(TREATMENT_READ),
      create: auths.has(TREATMENT_CREATE),
      update: auths.has(TREATMENT_UPDATE),
      followUp: auths.has(TREATMENT_FOLLOW_UP),
      statusManage: auths.has(TREATMENT_STATUS_MANAGE),
      correct: auths.has(TREATMENT_CORRECT),
      consultationRead: auths.has(CONSULTATION_READ),
      procedureRead: auths.has(PROCEDURE_READ),
      appointmentRead: auths.has(APPOINTMENT_READ)
    };
    activeBranchId = identity?.branchId ?? null;
    if (el.addBtn) el.addBtn.hidden = !perms.create;
  }

  function reset() {
    perms = {};
    activePatientId = null;
    activePatientName = "";
    activeBranchId = null;
    activeLoadRequestId += 1;
    if (el.card) el.card.hidden = true;
    if (el.list) el.list.replaceChildren();
    if (el.kpis) {
      el.kpis.replaceChildren();
      el.kpis.hidden = true;
    }
    if (el.countBadge) el.countBadge.hidden = true;
    if (el.addBtn) el.addBtn.hidden = true;
  }

  async function loadForPatient(patientId, patientName = "", { lazy = false } = {}) {
    activePatientId = patientId;
    activePatientName = patientName;
    if (!el.card) return;
    if (!perms.read) {
      el.card.hidden = true;
      return;
    }
    el.card.hidden = false;
    if (el.addBtn) el.addBtn.hidden = !perms.create;
    if (!lazy) {
      await loadTreatments(patientId);
    }
  }

  async function ensureLoaded() {
    if (!perms.read || !activePatientId) return;
    await loadTreatments(activePatientId);
  }

  async function loadTreatments(patientId) {
    const requestId = ++activeLoadRequestId;
    setState("loading");
    try {
      const params = new URLSearchParams({ page: "0", size: "50" });
      if (el.statusFilter?.value) params.set("status", el.statusFilter.value);
      if (el.originFilter?.value) params.set("originType", el.originFilter.value);
      const data = await client.requestJson(`/api/v1/patients/${patientId}/treatments?${params.toString()}`);
      if (requestId !== activeLoadRequestId || patientId !== activePatientId) return;
      renderList(data);
    } catch (error) {
      if (requestId !== activeLoadRequestId || patientId !== activePatientId) return;
      setState("error", error);
    }
  }

  function renderList(pageData) {
    const items = Array.isArray(pageData?.content) ? pageData.content : [];
    const total = Number(pageData?.totalElements ?? items.length);
    if (el.countBadge) {
      el.countBadge.textContent = String(total);
      el.countBadge.hidden = false;
    }
    renderKpis(pageData);

    el.list.replaceChildren();
    if (items.length === 0) {
      setState("empty");
      return;
    }

    const inProgress = [];
    const history = [];
    for (const item of items) {
      if (IN_PROGRESS_STATUSES.has(item.status)) {
        inProgress.push(item);
      } else {
        history.push(item);
      }
    }

    if (inProgress.length > 0) {
      el.list.append(buildTreatmentSection("Seguimiento", inProgress, buildTreatmentCard));
    }
    if (history.length > 0) {
      el.list.append(buildTreatmentSection("Historial", history, buildHistoryRow));
    }
    setState("content");
  }

  function buildTreatmentSection(titleText, items, rowBuilder) {
    const section = document.createElement("section");
    section.className = "pc-treatments-section";

    const header = document.createElement("div");
    header.className = "pc-treatments-section-header";
    const heading = document.createElement("h4");
    heading.className = "pc-treatments-section-title";
    heading.textContent = titleText;
    const count = document.createElement("span");
    count.className = "pc-treatments-section-count";
    count.textContent = String(items.length);
    header.append(heading, count);
    section.append(header);

    for (const item of items) {
      section.append(rowBuilder(item));
    }
    return section;
  }

  function createKpiIconSvg(kind) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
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

    if (kind === "active") {
      add("circle", { cx: "12", cy: "12", r: "10" });
      add("path", { d: "m9 12 2 2 4-4" });
    } else if (kind === "upcoming") {
      add("rect", { width: "18", height: "18", x: "3", y: "4", rx: "2", ry: "2" });
      add("line", { x1: "16", x2: "16", y1: "2", y2: "6" });
      add("line", { x1: "8", x2: "8", y1: "2", y2: "6" });
      add("line", { x1: "3", x2: "21", y1: "10", y2: "10" });
    } else if (kind === "planned") {
      add("circle", { cx: "12", cy: "12", r: "10" });
      add("polyline", { points: "12 6 12 12 16 14" });
    } else if (kind === "suspended") {
      add("circle", { cx: "12", cy: "12", r: "10" });
      add("line", { x1: "10", x2: "10", y1: "15", y2: "9" });
      add("line", { x1: "14", x2: "14", y1: "15", y2: "9" });
    } else {
      add("path", { d: "M9 11l3 3L22 4" });
      add("path", { d: "M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" });
    }
    return svg;
  }

  const TREATMENT_KPI_DEFS = [
    { key: "activeCount", label: "Activos", variant: "pc-kpi-card--confirmed", icon: "active" },
    { key: "upcomingControlsCount", label: "Próximos controles", variant: "pc-kpi-card--total", icon: "upcoming" },
    { key: "plannedCount", label: "Planificados", variant: "pc-kpi-card--in-attention", icon: "planned" },
    { key: "suspendedCount", label: "Suspendidos", variant: "pc-kpi-card--waiting", icon: "suspended" },
    { key: "completedCount", label: "Finalizados", variant: "pc-kpi-card--slate", icon: "completed" }
  ];

  function ensureKpiCards() {
    if (!el.kpis) return null;
    let row = el.kpis.querySelector(".pc-treatments-kpis-row");
    if (!row) {
      el.kpis.replaceChildren();
      row = document.createElement("div");
      row.className = "pc-treatments-kpis-row";

      for (const kpi of TREATMENT_KPI_DEFS) {
        const card = document.createElement("article");
        card.className = `pc-kpi-card ${kpi.variant}`;

        const iconWrap = document.createElement("div");
        iconWrap.className = "pc-kpi-card-icon";
        iconWrap.setAttribute("aria-hidden", "true");
        iconWrap.append(createKpiIconSvg(kpi.icon));

        const content = document.createElement("div");
        content.className = "pc-kpi-card-content";

        const lbl = document.createElement("span");
        lbl.className = "pc-kpi-card-label";
        lbl.textContent = kpi.label;

        const val = document.createElement("strong");
        val.className = "pc-kpi-card-value";
        val.dataset.treatmentKpi = kpi.key;
        val.textContent = "—";

        content.append(lbl, val);
        card.append(iconWrap, content);
        row.append(card);
      }
      el.kpis.append(row);
    }
    return row;
  }

  function setKpisLoading(isLoading) {
    if (!el.kpis) return;
    ensureKpiCards();
    el.kpis.setAttribute("aria-busy", isLoading ? "true" : "false");
    el.kpis.hidden = false;
    for (const kpi of TREATMENT_KPI_DEFS) {
      const val = el.kpis.querySelector(`[data-treatment-kpi="${kpi.key}"]`);
      if (!val) continue;
      val.classList.remove("is-kpi-reveal");
      val.classList.toggle("is-kpi-loading", isLoading);
      if (isLoading) val.textContent = "—";
    }
  }

  function renderKpis(pageData) {
    if (!el.kpis || !pageData) return;
    ensureKpiCards();
    el.kpis.setAttribute("aria-busy", "false");

    for (const kpi of TREATMENT_KPI_DEFS) {
      const val = el.kpis.querySelector(`[data-treatment-kpi="${kpi.key}"]`);
      if (!val) continue;
      const wasLoading = val.classList.contains("is-kpi-loading");
      const prevText = val.textContent;
      val.classList.remove("is-kpi-loading");
      const raw = pageData[kpi.key];
      const nextText = Number.isInteger(raw) && raw >= 0
        ? new Intl.NumberFormat(getLocale()).format(raw)
        : "—";
      val.textContent = nextText;
      if ((wasLoading || prevText !== nextText) && nextText !== "—") {
        val.classList.remove("is-kpi-reveal");
        void val.offsetWidth;
        val.classList.add("is-kpi-reveal");
      } else {
        val.classList.remove("is-kpi-reveal");
      }
    }

    const hasActiveFilter = Boolean(el.statusFilter?.value || el.originFilter?.value);
    let scope = el.kpis.querySelector(".pc-treatments-kpi-scope");
    if (hasActiveFilter) {
      if (!scope) {
        scope = document.createElement("p");
        scope.className = "pc-treatments-kpi-scope";
        scope.textContent = "Resumen total del paciente · El listado inferior refleja los filtros aplicados.";
        el.kpis.append(scope);
      }
    } else if (scope) {
      scope.remove();
    }

    el.kpis.hidden = false;
  }

  function buildTreatmentCard(t) {
    const card = document.createElement("article");
    card.className = "pc-treatment-card";
    card.dataset.treatmentId = t.id;

    const top = document.createElement("div");
    top.className = "pc-treatment-card-top";

    const titleWrap = document.createElement("div");
    titleWrap.className = "pc-treatment-title-wrap";

    const nameRow = document.createElement("div");
    nameRow.className = "pc-treatment-name-row";

    const title = document.createElement("h5");
    title.className = "pc-treatment-name";
    title.textContent = t.treatmentName || "Tratamiento";

    const statusMeta = STATUS_META[t.status] ?? { label: t.status, badgeClass: "pc-treatment-status-pill pc-treatment-status--planned" };
    const statusBadge = document.createElement("span");
    statusBadge.className = statusMeta.badgeClass;
    statusBadge.textContent = statusMeta.label;
    nameRow.append(title, statusBadge);

    if (t.linkedPrescriptionsCount > 0) {
      const rxBadge = document.createElement("span");
      rxBadge.className = "pc-treatment-chip";
      rxBadge.textContent = `${t.linkedPrescriptionsCount} prescripción(es)`;
      nameRow.append(rxBadge);
    }
    if (t.followUpsCount > 0) {
      const fuBadge = document.createElement("span");
      fuBadge.className = "pc-treatment-chip";
      fuBadge.textContent = `${t.followUpsCount} seguimiento(s)`;
      nameRow.append(fuBadge);
    }
    titleWrap.append(nameRow);

    if (t.clinicalObjective) {
      const obj = document.createElement("p");
      obj.className = "pc-treatment-objective";
      obj.textContent = t.clinicalObjective;
      titleWrap.append(obj);
    }

    const actions = buildTreatmentActions(t, { includeFollowUpPrimary: t.status === "ACTIVO" });
    top.append(titleWrap, actions);

    const meta = document.createElement("div");
    meta.className = "pc-treatment-meta";
    const metaParts = [
      `Profesional: ${t.responsibleVeterinarianName || "No asignado"}`,
      `Origen: ${ORIGIN_LABELS[t.originType] ?? t.originType ?? "No especificado"}`,
      `Inicio: ${formatSpanishDate(t.startDate) || "Sin definir"}`,
      `Fin previsto: ${formatSpanishDate(t.expectedEndDate) || "Sin definir"}`
    ];
    for (const part of metaParts) {
      const span = document.createElement("span");
      span.textContent = part;
      meta.append(span);
    }

    card.append(top, meta);

    if (t.nextFollowUpDate || t.nextControlAppointmentId || t.nextControlAppointmentAt) {
      const nextBox = document.createElement("div");
      nextBox.className = "pc-treatment-next-control";

      const main = document.createElement("div");
      main.className = "pc-treatment-next-control-main";
      const strong = document.createElement("strong");
      strong.textContent = "Próximo control:";
      const dateText = document.createElement("span");
      dateText.textContent = t.nextControlAppointmentAt
        ? (formatSpanishDateTime(t.nextControlAppointmentAt) || formatSpanishDate(t.nextFollowUpDate))
        : (formatSpanishDate(t.nextFollowUpDate) || "Fecha por definir");
      main.append(strong, dateText);

      const tag = document.createElement("span");
      tag.className = "pc-treatment-next-control-tag";
      tag.textContent = (t.nextControlAppointmentId || t.nextControlAppointmentAt)
        ? "Cita reservada"
        : "Fecha prevista (sin cita)";

      nextBox.append(main, tag);
      card.append(nextBox);
    }

    return card;
  }

  function buildHistoryRow(t) {
    const row = document.createElement("article");
    row.className = "pc-treatment-history-row";
    row.dataset.treatmentId = t.id;

    const main = document.createElement("div");
    main.className = "pc-treatment-history-main";

    const titleRow = document.createElement("div");
    titleRow.className = "pc-treatment-history-title-row";
    const name = document.createElement("h5");
    name.className = "pc-treatment-history-name";
    name.textContent = t.treatmentName || "Tratamiento";
    const statusMeta = STATUS_META[t.status] ?? { label: t.status, badgeClass: "pc-treatment-status-pill pc-treatment-status--planned" };
    const statusBadge = document.createElement("span");
    statusBadge.className = statusMeta.badgeClass;
    statusBadge.textContent = statusMeta.label;
    titleRow.append(name, statusBadge);

    const meta = document.createElement("div");
    meta.className = "pc-treatment-history-meta";
    const dateParts = [];
    if (t.startDate) dateParts.push(`Inicio: ${formatSpanishDate(t.startDate)}`);
    if (t.actualEndDate) {
      dateParts.push(`Cierre: ${formatSpanishDate(t.actualEndDate)}`);
    } else if (t.expectedEndDate) {
      dateParts.push(`Fin previsto: ${formatSpanishDate(t.expectedEndDate)}`);
    }
    const metaParts = [
      ORIGIN_LABELS[t.originType] ?? t.originType ?? "Origen no especificado",
      ...dateParts
    ];
    meta.textContent = metaParts.join(" · ");

    main.append(titleRow, meta);

    const actions = buildTreatmentActions(t, { includeFollowUpPrimary: false });
    row.append(main, actions);
    return row;
  }

  function buildTreatmentActions(t, { includeFollowUpPrimary }) {
    const actions = document.createElement("div");
    actions.className = "pc-treatment-actions";

    if (includeFollowUpPrimary && perms.followUp) {
      actions.append(actionButton("Registrar seguimiento", "pc-treatment-primary-btn", () => openFollowUpDialog(t)));
    }

    const detailBtn = actionButton("Ver detalle", "btn-link pc-treatment-detail-link", () => openDetail(t.id));
    actions.append(detailBtn);

    const editGroup = [];
    if (perms.update && (t.status === "PLANIFICADO" || t.status === "ACTIVO" || t.status === "SUSPENDIDO")) {
      editGroup.push({ label: "Editar plan", icon: "edit", onClick: () => openEditorForId(t.id) });
    }
    if (perms.correct && t.status !== "CANCELADO") {
      editGroup.push({ label: "Corregir (trazable)", icon: "correct", onClick: () => openActionDialog("CORRECT", t) });
    }

    const statusGroup = [];
    if (!includeFollowUpPrimary && perms.followUp && (t.status === "ACTIVO" || t.status === "SUSPENDIDO")) {
      statusGroup.push({ label: "Registrar seguimiento", icon: "followUp", onClick: () => openFollowUpDialog(t) });
    }
    if (perms.statusManage && (t.status === "PLANIFICADO" || t.status === "SUSPENDIDO")) {
      statusGroup.push({
        label: t.status === "SUSPENDIDO" ? "Reanudar tratamiento" : "Iniciar tratamiento",
        icon: "start",
        onClick: () => handleQuickStart(t)
      });
    }
    if (perms.statusManage && t.status === "ACTIVO") {
      statusGroup.push({ label: "Suspender tratamiento", icon: "suspend", onClick: () => openActionDialog("SUSPEND", t) });
    }
    if (perms.statusManage && (t.status === "ACTIVO" || t.status === "SUSPENDIDO")) {
      statusGroup.push({ label: "Finalizar tratamiento", icon: "complete", onClick: () => openActionDialog("COMPLETE", t) });
    }
    if (perms.statusManage && (t.status === "PLANIFICADO" || t.status === "ACTIVO" || t.status === "SUSPENDIDO")) {
      statusGroup.push({ label: "Cancelar tratamiento", icon: "cancel", danger: true, onClick: () => openActionDialog("CANCEL", t) });
    }

    const menuItems = [...editGroup];
    if (editGroup.length > 0 && statusGroup.length > 0) {
      menuItems.push({ divider: true });
    }
    menuItems.push(...statusGroup);

    if (menuItems.length > 0) {
      actions.append(buildMoreActionsMenu(menuItems, t.treatmentName || "tratamiento"));
    }
    return actions;
  }

  function createMenuItemIcon(kind) {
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
    } else if (kind === "followUp") {
      add("path", { d: "M9 11l3 3L22 4" });
      add("path", { d: "M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" });
    } else if (kind === "start") {
      add("circle", { cx: "12", cy: "12", r: "10" });
      add("polygon", { points: "10 8 16 12 10 16 10 8" });
    } else if (kind === "suspend") {
      add("circle", { cx: "12", cy: "12", r: "10" });
      add("line", { x1: "10", x2: "10", y1: "15", y2: "9" });
      add("line", { x1: "14", x2: "14", y1: "15", y2: "9" });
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

  function buildMoreActionsMenu(items, treatmentLabel) {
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
    trigger.setAttribute("aria-label", `Más acciones para ${treatmentLabel}`);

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
        btn.append(createMenuItemIcon(item.icon));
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

  function actionButton(label, variant, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `btn btn-sm ${variant}`;
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  async function openEditorForId(treatmentId) {
    try {
      const detail = await client.requestJson(`/api/v1/patients/${activePatientId}/treatments/${treatmentId}`);
      await openEditor("EDIT", detail);
    } catch (error) {
      setState("error", error);
    }
  }

  async function openEditor(mode, detail) {
    if (!el.dialog || !activePatientId) return;
    editorMode = mode;
    editingTreatment = detail;
    hideAlert(el.formError);
    hideAlert(el.formValidation);

    el.dialogTitle.textContent = mode === "EDIT" ? "Editar tratamiento" : "Nuevo tratamiento";
    el.dialogSubtitle.textContent = activePatientName ? `Paciente: ${activePatientName}` : "Seguimiento terapéutico longitudinal";

    el.nameInput.value = detail?.treatmentName ?? "";
    el.objectiveInput.value = detail?.clinicalObjective ?? "";
    el.descriptionInput.value = detail?.description ?? "";
    el.startDateInput.value = detail?.startDate ?? new Date().toISOString().slice(0, 10);
    el.expectedEndInput.value = detail?.expectedEndDate ?? "";
    el.nextFollowUpInput.value = detail?.nextFollowUpDate ?? "";
    el.externalSourceInput.value = detail?.externalSource ?? "";

    el.originSelect.value = detail?.originType ?? "DIRECTA_CLINICA";
    el.originSelect.disabled = mode === "EDIT";
    el.statusSelect.value = detail?.status ?? "ACTIVO";
    el.statusSelect.disabled = mode === "EDIT";

    await loadEditorLookups(detail);
    syncEditorVisibility();

    if (el.originSelect) enhanceSelect(el.originSelect);
    if (el.statusSelect) enhanceSelect(el.statusSelect);
    if (el.branchSelect) enhanceSelect(el.branchSelect);
    if (el.consultationSelect) enhanceSelect(el.consultationSelect);
    if (el.procedureSelect) enhanceSelect(el.procedureSelect);
    if (el.appointmentSelect) enhanceSelect(el.appointmentSelect);

    showDialog(el.dialog);
  }

  async function loadEditorLookups(detail) {
    // Branches
    try {
      const branches = await client.requestJson("/api/v1/inventory/branches");
      const list = Array.isArray(branches) ? branches : (branches?.content ?? []);
      el.branchSelect.replaceChildren();
      for (const b of list) {
        const opt = document.createElement("option");
        opt.value = b.id;
        opt.textContent = b.name;
        el.branchSelect.append(opt);
      }
      if (detail?.branchId) el.branchSelect.value = detail.branchId;
      else if (activeBranchId) el.branchSelect.value = activeBranchId;
      el.branchSelect.disabled = editorMode === "EDIT";
    } catch {
      // keep existing options if endpoint unavailable
    }

    // Consultations & Prescriptions
    el.consultationSelect.replaceChildren(optionEl("", "Selecciona una consulta"));
    el.prescriptionsList.replaceChildren();
    const linkedPrescIds = new Set((detail?.prescriptions ?? []).map((p) => p.prescriptionId));
    if (perms.consultationRead) {
      try {
        const consPage = await client.requestJson(`/api/v1/patients/${activePatientId}/consultations?page=0&size=30`);
        const consultations = Array.isArray(consPage?.items) ? consPage.items : (Array.isArray(consPage?.content) ? consPage.content : []);
        let rxCount = 0;
        for (const c of consultations) {
          if (c.status === "BORRADOR") {
            const label = `${(c.startedAt || c.createdAt || "").slice(0, 10)} · ${c.reason || c.chiefComplaint || "Consulta en borrador"}`;
            el.consultationSelect.append(optionEl(c.id, label));
          }
          for (const rx of (c.prescriptions ?? [])) {
            if (rx.status === "ANULADA") continue;
            rxCount += 1;
            const meds = (rx.items ?? []).map((i) => i.medicationName).filter(Boolean).join(", ");
            const text = `${(rx.issuedAt || c.startedAt || "").slice(0, 10)} · ${meds || rx.generalInstructions || "Prescripción"}`;
            el.prescriptionsList.append(checkboxRow("treatment-rx", rx.id, text, linkedPrescIds.has(rx.id)));
          }
        }
        if (rxCount === 0) {
          el.prescriptionsList.textContent = "Sin prescripciones disponibles para este paciente.";
        }
      } catch {
        el.prescriptionsList.textContent = "No se pudieron cargar las prescripciones.";
      }
    } else {
      el.prescriptionsList.textContent = "Sin permiso CONSULTATION_READ para consultar prescripciones.";
    }
    if (detail?.consultationId) el.consultationSelect.value = detail.consultationId;

    // Diagnoses
    el.diagnosesList.replaceChildren();
    const linkedDiagIds = new Set((detail?.diagnoses ?? []).map((d) => d.diagnosisId));
    if (perms.consultationRead) {
      try {
        const diags = await client.requestJson(`/api/v1/patients/${activePatientId}/diagnoses`);
        const diagList = Array.isArray(diags) ? diags : [];
        if (diagList.length === 0) {
          el.diagnosesList.textContent = "Sin diagnósticos registrados.";
        } else {
          for (const d of diagList) {
            const text = `${d.code ? `[${d.code}] ` : ""}${d.description} (${d.diagnosisType})`;
            el.diagnosesList.append(checkboxRow("treatment-diag", d.id, text, linkedDiagIds.has(d.id)));
          }
        }
      } catch {
        el.diagnosesList.textContent = "No se pudieron cargar los diagnósticos.";
      }
    }

    // Procedures
    el.procedureSelect.replaceChildren(optionEl("", "Sin procedimiento vinculado"));
    if (perms.procedureRead) {
      try {
        const procs = await client.requestJson(`/api/v1/patients/${activePatientId}/procedures?page=0&size=30`);
        for (const pr of (procs?.content ?? [])) {
          if (pr.status !== "CANCELADO") {
            el.procedureSelect.append(optionEl(pr.id, `${pr.procedureName} (${pr.status})`));
          }
        }
      } catch { /* ignore */ }
    }
    if (detail?.procedureId) el.procedureSelect.value = detail.procedureId;

    // Appointments
    el.appointmentSelect.replaceChildren(optionEl("", "Sin cita vinculada"));
    if (perms.appointmentRead) {
      try {
        const today = new Date();
        const startDate = today.toISOString().slice(0, 10);
        const future = new Date(today.getTime() + 30 * 86400000).toISOString().slice(0, 10);
        const appts = await client.requestJson(
          `/api/v1/appointments?patientId=${activePatientId}&startDate=${startDate}&endDate=${future}&page=0&size=20`
        );
        for (const a of (appts?.content ?? [])) {
          if (a.status !== "CANCELADA") {
            el.appointmentSelect.append(optionEl(a.id, `${(a.scheduledStartAt || "").slice(0, 16).replace("T", " ")} · ${a.appointmentType}`));
          }
        }
      } catch { /* ignore */ }
    }
    if (detail?.nextControlAppointmentId) el.appointmentSelect.value = detail.nextControlAppointmentId;
  }

  function syncEditorVisibility() {
    const origin = el.originSelect?.value || "DIRECTA_CLINICA";
    if (el.consultationGroup) el.consultationGroup.hidden = origin !== "CONSULTA_CLINICA" || editorMode === "EDIT";
    if (el.externalSourceGroup) el.externalSourceGroup.hidden = origin !== "HISTORICO_EXTERNO";
    if (el.linksSection) el.linksSection.hidden = origin === "HISTORICO_EXTERNO";
  }

  async function handleEditorSubmit() {
    if (saving || !activePatientId) return;
    hideAlert(el.formError);
    hideAlert(el.formValidation);

    const name = el.nameInput.value.trim();
    if (!name) {
      showValidation("El nombre del tratamiento es obligatorio.");
      return;
    }

    const originType = el.originSelect.value;
    const consultationId = el.consultationSelect.value || null;
    if (editorMode === "CREATE" && originType === "CONSULTA_CLINICA" && !consultationId) {
      showValidation("Debes seleccionar una consulta en borrador cuando el origen es Consulta clínica.");
      return;
    }

    const selectedRx = checkedValues(el.prescriptionsList, "treatment-rx");
    const selectedDiag = checkedValues(el.diagnosesList, "treatment-diag");

    saving = true;
    el.saveBtn.disabled = true;
    try {
      if (editorMode === "CREATE") {
        await client.requestJson(`/api/v1/patients/${activePatientId}/treatments`, {
          method: "POST",
          body: JSON.stringify({
            branchId: el.branchSelect.value || null,
            consultationId,
            procedureId: el.procedureSelect.value || null,
            nextControlAppointmentId: el.appointmentSelect.value || null,
            treatmentName: name,
            clinicalObjective: el.objectiveInput.value.trim() || null,
            description: el.descriptionInput.value.trim() || null,
            originType,
            externalSource: originType === "HISTORICO_EXTERNO" ? (el.externalSourceInput.value.trim() || null) : null,
            status: el.statusSelect.value || "ACTIVO",
            startDate: el.startDateInput.value || null,
            expectedEndDate: el.expectedEndInput.value || null,
            nextFollowUpDate: el.nextFollowUpInput.value || null,
            prescriptionIds: originType === "HISTORICO_EXTERNO" ? [] : selectedRx,
            diagnosisIds: originType === "HISTORICO_EXTERNO" ? [] : selectedDiag,
            idempotencyKey: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          })
        });
      } else {
        await client.requestJson(`/api/v1/patients/${activePatientId}/treatments/${editingTreatment.id}`, {
          method: "PUT",
          body: JSON.stringify({
            procedureId: el.procedureSelect.value || null,
            nextControlAppointmentId: el.appointmentSelect.value || null,
            treatmentName: name,
            clinicalObjective: el.objectiveInput.value.trim() || null,
            description: el.descriptionInput.value.trim() || null,
            externalSource: el.externalSourceInput.value.trim() || null,
            startDate: el.startDateInput.value || null,
            expectedEndDate: el.expectedEndInput.value || null,
            nextFollowUpDate: el.nextFollowUpInput.value || null,
            diagnosisIds: originType === "HISTORICO_EXTERNO" ? [] : selectedDiag,
            expectedVersion: editingTreatment.version
          })
        });
        if (originType !== "HISTORICO_EXTERNO" && selectedRx.length > 0) {
          await client.requestJson(`/api/v1/patients/${activePatientId}/treatments/${editingTreatment.id}/prescriptions`, {
            method: "POST",
            body: JSON.stringify({ prescriptionIds: selectedRx })
          });
        }
      }
      closeDialog(el.dialog);
      await loadTreatments(activePatientId);
    } catch (error) {
      showDialogError(el.formError, el.formErrorMsg, el.formErrorCorr, error);
    } finally {
      saving = false;
      el.saveBtn.disabled = false;
    }
  }

  async function openDetail(treatmentId) {
    if (!el.detailDialog || !activePatientId) return;
    el.detailBody.replaceChildren();
    el.detailBody.textContent = "Cargando detalle del tratamiento…";
    showDialog(el.detailDialog);
    try {
      const d = await client.requestJson(`/api/v1/patients/${activePatientId}/treatments/${treatmentId}`);
      renderDetail(d);
    } catch (error) {
      el.detailBody.textContent = error?.message || "No se pudo cargar el detalle del tratamiento.";
    }
  }

  function detailField(labelText, valueText, { full = false } = {}) {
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

  function renderDetail(d) {
    el.detailTitle.textContent = d.treatmentName || "Detalle del tratamiento";
    el.detailSubtitle.textContent = [
      STATUS_META[d.status]?.label ?? d.status,
      ORIGIN_LABELS[d.originType] ?? d.originType,
      d.branchName
    ].filter(Boolean).join(" · ");
    el.detailBody.replaceChildren();

    // Resumen clínico compacto
    const summaryWrap = document.createElement("div");
    const objectiveEl = document.createElement("p");
    objectiveEl.className = "pc-treatment-detail-objective";
    objectiveEl.textContent = d.clinicalObjective || "Sin objetivo clínico especificado";
    summaryWrap.append(objectiveEl);

    if (d.description && String(d.description).trim()) {
      const descEl = document.createElement("p");
      descEl.className = "pc-treatment-detail-description";
      descEl.textContent = String(d.description).trim();
      summaryWrap.append(descEl);
    }

    const grid = document.createElement("div");
    grid.className = "pc-detail-grid mt-2";
    grid.append(
      detailField("Profesional responsable", d.responsibleVeterinarianName || "No asignado"),
      detailField("Inicio", formatSpanishDate(d.startDate) || "Sin definir"),
      detailField("Fin previsto", formatSpanishDate(d.expectedEndDate) || "Sin definir")
    );
    if (d.actualEndDate) {
      grid.append(detailField("Fin real", formatSpanishDate(d.actualEndDate)));
    }
    if (d.statusReason) {
      grid.append(detailField("Motivo de estado", d.statusReason, { full: true }));
    }
    summaryWrap.append(grid);
    el.detailBody.append(summaryWrap);

    if (d.nextFollowUpDate || d.nextControlAppointmentAt) {
      const highlight = document.createElement("div");
      highlight.className = "pc-detail-highlight-box";
      const hLabel = document.createElement("div");
      hLabel.className = "pc-detail-highlight-label";
      hLabel.textContent = "Próximo control";
      const hValue = document.createElement("div");
      hValue.className = "pc-detail-highlight-value";
      hValue.textContent = d.nextControlAppointmentAt
        ? (formatSpanishDateTime(d.nextControlAppointmentAt) || formatSpanishDate(d.nextFollowUpDate))
        : (formatSpanishDate(d.nextFollowUpDate) || "Fecha por definir");
      const hSub = document.createElement("div");
      hSub.className = "pc-detail-highlight-sub";
      hSub.textContent = d.nextControlAppointmentAt
        ? "Cita reservada en agenda"
        : "Fecha prevista (sin cita agendada)";
      highlight.append(hLabel, hValue, hSub);
      el.detailBody.append(highlight);
    }

    // Prescripciones vinculadas
    const rxList = Array.isArray(d.prescriptions) ? d.prescriptions : [];
    const rxBlock = document.createElement("section");
    rxBlock.className = "pc-detail-block";
    const rxHeader = document.createElement("h4");
    rxHeader.className = "pc-detail-block-title";
    rxHeader.textContent = rxList.length > 0
      ? `Prescripciones vinculadas (${rxList.length})`
      : "Prescripciones vinculadas";
    rxBlock.append(rxHeader);
    if (rxList.length === 0) {
      const emptyRx = document.createElement("p");
      emptyRx.className = "pc-treatment-detail-empty";
      emptyRx.textContent = "Sin prescripciones vinculadas.";
      rxBlock.append(emptyRx);
    } else {
      for (const rx of rxList) {
        const box = document.createElement("div");
        box.className = "pc-treatment-detail-item";
        const head = document.createElement("div");
        head.className = "fw-semibold text-dark";
        head.textContent = [
          `Prescripción ${rx.prescriptionStatus || ""}`.trim(),
          formatSpanishDate((rx.issuedAt || "").slice(0, 10)),
          rx.prescribedByName
        ].filter(Boolean).join(" · ");
        box.append(head);
        for (const it of (rx.items ?? [])) {
          const itemLine = document.createElement("div");
          itemLine.className = "text-secondary mt-1";
          itemLine.textContent = `• ${it.medicationName} — ${it.dosage}, ${it.frequency}, ${it.duration}`;
          box.append(itemLine);
        }
        rxBlock.append(box);
      }
    }
    el.detailBody.append(rxBlock);

    // Seguimientos
    const fuList = Array.isArray(d.followUps) ? d.followUps : [];
    const fuBlock = document.createElement("section");
    fuBlock.className = "pc-detail-block";
    const fuHeader = document.createElement("h4");
    fuHeader.className = "pc-detail-block-title";
    fuHeader.textContent = fuList.length > 0
      ? `Seguimientos (${fuList.length})`
      : "Seguimientos";
    fuBlock.append(fuHeader);
    if (fuList.length === 0) {
      const emptyFu = document.createElement("p");
      emptyFu.className = "pc-treatment-detail-empty";
      emptyFu.textContent = "Sin seguimientos registrados.";
      fuBlock.append(emptyFu);
    } else {
      for (const fu of fuList) {
        const box = document.createElement("div");
        box.className = "pc-treatment-detail-item";
        const head = document.createElement("div");
        head.className = "d-flex flex-wrap justify-content-between gap-1 fw-semibold text-dark mb-1";
        const headTitle = document.createElement("span");
        headTitle.textContent = `${EVOLUTION_LABELS[fu.evolutionStatus] ?? fu.evolutionStatus} · Cumplimiento: ${COMPLIANCE_LABELS[fu.reportedCompliance] ?? fu.reportedCompliance}`;
        const dateSpan = document.createElement("span");
        dateSpan.className = "text-secondary fw-normal";
        dateSpan.textContent = [
          formatSpanishDateTime(fu.followUpAt),
          fu.recordedByName
        ].filter(Boolean).join(" · ");
        head.append(headTitle, dateSpan);

        const obs = document.createElement("p");
        obs.className = "mb-1";
        obs.textContent = `Observación clínica: ${fu.clinicalObservations}`;
        box.append(head, obs);

        if (fu.ownerReportedNotes) {
          const ownerP = document.createElement("p");
          ownerP.className = "mb-1 text-secondary";
          ownerP.textContent = `Reporte del propietario: ${fu.ownerReportedNotes}`;
          box.append(ownerP);
        }
        if (fu.adverseReactions) {
          const advP = document.createElement("p");
          advP.className = "mb-1 text-danger";
          advP.textContent = `Reacciones adversas: ${fu.adverseReactions}`;
          box.append(advP);
        }
        if (fu.indicatedChanges) {
          const chgP = document.createElement("p");
          chgP.className = "mb-0 text-primary-emphasis";
          chgP.textContent = `Cambios indicados: ${fu.indicatedChanges}`;
          box.append(chgP);
        }
        fuBlock.append(box);
      }
    }
    el.detailBody.append(fuBlock);

    // Correcciones trazables
    if (d.corrections && d.corrections.length > 0) {
      const corrBlock = document.createElement("section");
      corrBlock.className = "pc-detail-block";
      const corrHeader = document.createElement("h4");
      corrHeader.className = "pc-detail-block-title";
      corrHeader.textContent = `Correcciones trazables (${d.corrections.length})`;
      corrBlock.append(corrHeader);
      for (const corr of d.corrections) {
        const box = document.createElement("div");
        box.className = "pc-treatment-detail-item text-secondary";
        box.textContent = `${[formatSpanishDateTime(corr.createdAt), corr.correctedByName].filter(Boolean).join(" · ")} — Motivo: ${corr.correctionReason}`;
        corrBlock.append(box);
      }
      el.detailBody.append(corrBlock);
    }
  }

  async function openFollowUpDialog(treatment) {
    actionTreatment = treatment;
    hideAlert(el.followUpError);
    el.followUpForm.reset();
    if (el.followUpSubtitle) {
      const treatmentLabel = treatment?.treatmentName || "Tratamiento longitudinal";
      el.followUpSubtitle.textContent = activePatientName
        ? `${treatmentLabel} · Paciente: ${activePatientName}`
        : treatmentLabel;
    }
    el.followUpConsultationSelect.replaceChildren(optionEl("", "Sin consulta vinculada"));
    if (perms.consultationRead) {
      try {
        const consPage = await client.requestJson(`/api/v1/patients/${activePatientId}/consultations?page=0&size=20`);
        const list = Array.isArray(consPage?.items) ? consPage.items : (Array.isArray(consPage?.content) ? consPage.content : []);
        for (const c of list) {
          el.followUpConsultationSelect.append(
            optionEl(c.id, `${(c.startedAt || c.createdAt || "").slice(0, 10)} · ${c.reason || c.chiefComplaint || "Consulta"} (${c.status})`)
          );
        }
      } catch { /* ignore */ }
    }
    if (el.followUpEvolutionSelect) enhanceSelect(el.followUpEvolutionSelect);
    if (el.followUpComplianceSelect) enhanceSelect(el.followUpComplianceSelect);
    if (el.followUpConsultationSelect) enhanceSelect(el.followUpConsultationSelect);
    showDialog(el.followUpDialog);
  }

  async function handleFollowUpSubmit() {
    if (saving || !actionTreatment) return;
    hideAlert(el.followUpError);
    const clinicalObservations = el.followUpClinicalObs.value.trim();
    if (!clinicalObservations) {
      el.followUpErrorMsg.textContent = "Las observaciones clínicas verificadas son obligatorias.";
      el.followUpError.hidden = false;
      return;
    }
    saving = true;
    el.followUpSubmitBtn.disabled = true;
    try {
      await client.requestJson(`/api/v1/patients/${activePatientId}/treatments/${actionTreatment.id}/follow-ups`, {
        method: "POST",
        body: JSON.stringify({
          consultationId: el.followUpConsultationSelect.value || null,
          evolutionStatus: el.followUpEvolutionSelect.value,
          clinicalObservations,
          ownerReportedNotes: el.followUpOwnerNotes.value.trim() || null,
          reportedCompliance: el.followUpComplianceSelect.value,
          adverseReactions: el.followUpAdverse.value.trim() || null,
          indicatedChanges: el.followUpChanges.value.trim() || null,
          nextFollowUpDate: el.followUpNextDate.value || null
        })
      });
      closeDialog(el.followUpDialog);
      await loadTreatments(activePatientId);
    } catch (error) {
      el.followUpErrorMsg.textContent = error?.message || "No se pudo registrar el seguimiento.";
      el.followUpError.hidden = false;
    } finally {
      saving = false;
      el.followUpSubmitBtn.disabled = false;
    }
  }

  async function handleQuickStart(treatment) {
    try {
      await client.requestJson(`/api/v1/patients/${activePatientId}/treatments/${treatment.id}/start`, {
        method: "POST",
        body: JSON.stringify({ expectedVersion: treatment.version })
      });
      await loadTreatments(activePatientId);
    } catch (error) {
      setState("error", error);
    }
  }

  function setActionDialogIcon(mode) {
    if (!el.actionIcon) return;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "16");
    svg.setAttribute("height", "16");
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

    if (mode === "SUSPEND") {
      add("circle", { cx: "12", cy: "12", r: "10" });
      add("line", { x1: "10", x2: "10", y1: "15", y2: "9" });
      add("line", { x1: "14", x2: "14", y1: "15", y2: "9" });
    } else if (mode === "COMPLETE") {
      add("circle", { cx: "12", cy: "12", r: "10" });
      add("path", { d: "m9 12 2 2 4-4" });
    } else if (mode === "CANCEL") {
      add("circle", { cx: "12", cy: "12", r: "10" });
      add("path", { d: "m15 9-6 6" });
      add("path", { d: "m9 9 6 6" });
    } else {
      add("path", { d: "M12 20h9" });
      add("path", { d: "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" });
    }
    el.actionIcon.replaceChildren(svg);
  }

  function syncCompleteReasonRequirement() {
    if (actionMode !== "COMPLETE") return;
    const actualDate = el.actionDateInput?.value || "";
    const expectedEnd = actionTreatment?.expectedEndDate || "";
    const required = actionTreatment?.status === "SUSPENDIDO"
      || Boolean(actualDate && expectedEnd && actualDate < expectedEnd);
    if (el.actionReasonReq) el.actionReasonReq.hidden = !required;
    if (el.actionReasonOpt) el.actionReasonOpt.hidden = required;
  }

  function openActionDialog(mode, treatment) {
    actionMode = mode;
    actionTreatment = treatment;
    hideAlert(el.actionError);
    el.actionForm.reset();
    el.actionDateGroup.hidden = mode !== "COMPLETE";
    el.actionCorrectionFields.hidden = mode !== "CORRECT";
    el.actionReasonReq.hidden = false;
    if (el.actionReasonOpt) el.actionReasonOpt.hidden = true;
    if (el.actionReasonHelp) el.actionReasonHelp.hidden = mode !== "COMPLETE";
    el.actionDialog.classList.toggle("pc-treatment-action-dialog--correct", mode === "CORRECT");
    el.actionDialog.classList.toggle("pc-treatment-action-dialog--suspend", mode === "SUSPEND");
    el.actionDialog.classList.toggle("pc-treatment-action-dialog--complete", mode === "COMPLETE");
    el.actionDialog.classList.toggle("pc-treatment-action-dialog--cancel", mode === "CANCEL");
    setActionDialogIcon(mode);
    if (el.actionSubtitle) el.actionSubtitle.hidden = mode !== "CORRECT" && mode !== "SUSPEND" && mode !== "COMPLETE" && mode !== "CANCEL";
    if (el.actionHelper) {
      el.actionHelper.hidden = mode === "CORRECT" || mode === "COMPLETE";
      el.actionHelper.classList.toggle("pc-action-helper-callout--amber", mode === "SUSPEND");
      el.actionHelper.classList.toggle("pc-action-helper-callout--coral", mode === "CANCEL");
    }
    if (el.actionReasonLabelText) {
      if (mode === "CORRECT") {
        el.actionReasonLabelText.textContent = "Motivo de la corrección";
      } else if (mode === "SUSPEND") {
        el.actionReasonLabelText.textContent = "Motivo de la suspensión";
      } else if (mode === "COMPLETE") {
        el.actionReasonLabelText.textContent = "Motivo de finalización";
      } else if (mode === "CANCEL") {
        el.actionReasonLabelText.textContent = "Motivo de la cancelación";
      } else {
        el.actionReasonLabelText.textContent = "Motivo";
      }
    }
    if (el.actionDismissBtn) {
      el.actionDismissBtn.textContent = mode === "CORRECT" ? "Cancelar" : "Volver";
    }

    if (mode === "SUSPEND") {
      el.actionTitle.textContent = "Suspender tratamiento";
      if (el.actionSubtitle) {
        el.actionSubtitle.textContent = treatment?.treatmentName || "Tratamiento longitudinal";
      }
      el.actionHelper.textContent = "La suspensión no devuelve automáticamente existencias al inventario.";
      el.actionConfirmBtn.className = "btn btn-primary pc-btn-modal-submit";
      el.actionConfirmBtn.textContent = "Confirmar suspensión";
    } else if (mode === "CANCEL") {
      el.actionTitle.textContent = "Cancelar tratamiento";
      if (el.actionSubtitle) {
        el.actionSubtitle.textContent = treatment?.treatmentName || "Tratamiento longitudinal";
      }
      el.actionHelper.textContent = "La cancelación es definitiva. Los movimientos de inventario ya registrados se conservan.";
      el.actionConfirmBtn.className = "btn pc-btn-modal-submit pc-btn-modal-coral";
      el.actionConfirmBtn.textContent = "Confirmar cancelación";
    } else if (mode === "COMPLETE") {
      el.actionTitle.textContent = "Finalizar tratamiento";
      if (el.actionSubtitle) {
        el.actionSubtitle.textContent = treatment?.treatmentName || "Tratamiento longitudinal";
      }
      el.actionDateInput.value = new Date().toISOString().slice(0, 10);
      syncCompleteReasonRequirement();
      el.actionConfirmBtn.className = "btn btn-primary pc-btn-modal-submit";
      el.actionConfirmBtn.textContent = "Finalizar tratamiento";
    } else if (mode === "CORRECT") {
      el.actionTitle.textContent = "Registrar corrección trazable";
      if (el.actionSubtitle) {
        el.actionSubtitle.textContent = "El historial conservará el registro anterior y el motivo de esta corrección";
      }
      el.correctionNameInput.value = treatment.treatmentName || "";
      el.correctionObjectiveInput.value = treatment.clinicalObjective || "";
      el.actionConfirmBtn.className = "btn btn-primary pc-btn-modal-submit";
      el.actionConfirmBtn.textContent = "Guardar corrección";
    }
    showDialog(el.actionDialog);
  }

  async function handleActionSubmit() {
    if (saving || !actionTreatment) return;
    hideAlert(el.actionError);
    const reason = el.actionReasonInput.value.trim();

    if ((actionMode === "SUSPEND" || actionMode === "CANCEL" || actionMode === "CORRECT") && !reason) {
      el.actionErrorMsg.textContent = "El motivo es obligatorio.";
      el.actionError.hidden = false;
      return;
    }

    saving = true;
    el.actionConfirmBtn.disabled = true;
    try {
      const base = `/api/v1/patients/${activePatientId}/treatments/${actionTreatment.id}`;
      if (actionMode === "SUSPEND") {
        await client.requestJson(`${base}/suspend`, {
          method: "POST",
          body: JSON.stringify({ reason, expectedVersion: actionTreatment.version })
        });
      } else if (actionMode === "CANCEL") {
        await client.requestJson(`${base}/cancel`, {
          method: "POST",
          body: JSON.stringify({ reason, expectedVersion: actionTreatment.version })
        });
      } else if (actionMode === "COMPLETE") {
        await client.requestJson(`${base}/complete`, {
          method: "POST",
          body: JSON.stringify({
            actualEndDate: el.actionDateInput.value || null,
            reason: reason || null,
            expectedVersion: actionTreatment.version
          })
        });
      } else if (actionMode === "CORRECT") {
        await client.requestJson(`${base}/corrections`, {
          method: "POST",
          body: JSON.stringify({
            correctionReason: reason,
            treatmentName: el.correctionNameInput.value.trim() || null,
            clinicalObjective: el.correctionObjectiveInput.value.trim() || null
          })
        });
      }
      closeDialog(el.actionDialog);
      await loadTreatments(activePatientId);
    } catch (error) {
      el.actionErrorMsg.textContent = error?.message || "No se pudo completar la operación.";
      el.actionError.hidden = false;
    } finally {
      saving = false;
      el.actionConfirmBtn.disabled = false;
    }
  }

  function setState(state, error = null) {
    if (el.loading) el.loading.hidden = state !== "loading";
    if (el.error) el.error.hidden = state !== "error";
    if (el.empty) el.empty.hidden = state !== "empty";
    if (state === "loading") {
      setKpisLoading(true);
    } else if (state === "error") {
      setKpisLoading(false);
    }
    if (el.list) el.list.hidden = state !== "content";
    if (state === "error" && el.errorMsg) {
      el.errorMsg.textContent = error?.message || "No se pudieron cargar los tratamientos.";
      if (el.errorCorr) {
        const corr = error instanceof ApiRequestError ? error.correlationId : error?.correlationId;
        el.errorCorr.textContent = corr ? `ID de correlación: ${corr}` : "";
        el.errorCorr.hidden = !corr;
      }
    }
  }

  function showValidation(msg) {
    if (!el.formValidation) return;
    el.formValidation.textContent = msg;
    el.formValidation.hidden = false;
  }

  function showDialogError(box, msgEl, corrEl, error) {
    if (!box) return;
    if (msgEl) msgEl.textContent = error?.message || "Ocurrió un error al procesar la solicitud.";
    if (corrEl) {
      const corr = error instanceof ApiRequestError ? error.correlationId : error?.correlationId;
      corrEl.textContent = corr ? `ID de correlación: ${corr}` : "";
      corrEl.hidden = !corr;
    }
    box.hidden = false;
  }

  function hideAlert(box) {
    if (box) box.hidden = true;
  }

  function showDialog(dlg) {
    if (!dlg) return;
    dlg.hidden = false;
    if (typeof dlg.showModal === "function" && !dlg.open) {
      dlg.showModal();
    } else {
      dlg.setAttribute("open", "");
    }
  }

  function closeDialog(dlg) {
    if (!dlg) return;
    if (typeof dlg.close === "function" && dlg.open) {
      dlg.close();
    } else {
      dlg.removeAttribute("open");
    }
  }

  function optionEl(value, text) {
    const opt = document.createElement("option");
    opt.value = value;
    opt.textContent = text;
    return opt;
  }

  function checkboxRow(name, value, labelText, checked) {
    const label = document.createElement("label");
    label.className = "d-flex align-items-start gap-2 py-1";
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.name = name;
    cb.value = value;
    cb.checked = checked;
    cb.className = "form-check-input mt-0.5";
    const span = document.createElement("span");
    span.textContent = labelText;
    label.append(cb, span);
    return label;
  }

  function checkedValues(container, name) {
    if (!container) return [];
    return Array.from(container.querySelectorAll(`input[name="${name}"]:checked`)).map((cb) => cb.value);
  }

  const instance = {
    sessionReady,
    reset,
    loadForPatient,
    ensureLoaded
  };
  document.__petcareTreatmentsController = instance;
  return instance;
}

function resolveElements(document) {
  return {
    card: document.querySelector("#patient-profile-treatments-card"),
    countBadge: document.querySelector("#patient-profile-treatments-count"),
    kpis: document.querySelector("#patient-profile-treatments-kpis"),
    statusFilter: document.querySelector("#patient-treatment-status-filter"),
    originFilter: document.querySelector("#patient-treatment-origin-filter"),
    addBtn: document.querySelector("#patient-treatment-add-button"),
    loading: document.querySelector("#patient-profile-treatments-loading"),
    error: document.querySelector("#patient-profile-treatments-error"),
    errorMsg: document.querySelector("#patient-profile-treatments-error-message"),
    errorCorr: document.querySelector("#patient-profile-treatments-error-correlation"),
    retryBtn: document.querySelector("#retry-patient-treatments"),
    empty: document.querySelector("#patient-profile-treatments-empty"),
    list: document.querySelector("#patient-profile-treatments-list"),

    dialog: document.querySelector("#treatment-editor-dialog"),
    dialogTitle: document.querySelector("#treatment-dialog-title"),
    dialogSubtitle: document.querySelector("#treatment-dialog-subtitle"),
    dialogCloseBtn: document.querySelector("#treatment-dialog-close-button"),
    formError: document.querySelector("#treatment-form-error"),
    formErrorMsg: document.querySelector("#treatment-form-error-message"),
    formErrorCorr: document.querySelector("#treatment-form-error-correlation"),
    formValidation: document.querySelector("#treatment-form-validation"),
    form: document.querySelector("#treatment-editor-form"),
    nameInput: document.querySelector("#treatment-name-input"),
    statusSelect: document.querySelector("#treatment-status-select"),
    objectiveInput: document.querySelector("#treatment-objective-input"),
    descriptionInput: document.querySelector("#treatment-description-input"),
    startDateInput: document.querySelector("#treatment-start-date-input"),
    expectedEndInput: document.querySelector("#treatment-expected-end-input"),
    originSelect: document.querySelector("#treatment-origin-select"),
    branchSelect: document.querySelector("#treatment-branch-select"),
    consultationGroup: document.querySelector("#treatment-consultation-group"),
    consultationSelect: document.querySelector("#treatment-consultation-select"),
    procedureSelect: document.querySelector("#treatment-procedure-select"),
    externalSourceGroup: document.querySelector("#treatment-external-source-group"),
    externalSourceInput: document.querySelector("#treatment-external-source-input"),
    linksSection: document.querySelector("#treatment-links-section"),
    prescriptionsList: document.querySelector("#treatment-prescriptions-list"),
    diagnosesList: document.querySelector("#treatment-diagnoses-list"),
    nextFollowUpInput: document.querySelector("#treatment-next-followup-input"),
    appointmentSelect: document.querySelector("#treatment-appointment-select"),
    cancelBtn: document.querySelector("#treatment-cancel-button"),
    saveBtn: document.querySelector("#treatment-save-button"),

    detailDialog: document.querySelector("#treatment-detail-dialog"),
    detailTitle: document.querySelector("#treatment-detail-title"),
    detailSubtitle: document.querySelector("#treatment-detail-subtitle"),
    detailCloseBtn: document.querySelector("#treatment-detail-close-button"),
    detailOkBtn: document.querySelector("#treatment-detail-ok-button"),
    detailBody: document.querySelector("#treatment-detail-body"),

    followUpDialog: document.querySelector("#treatment-followup-dialog"),
    followUpSubtitle: document.querySelector("#treatment-followup-subtitle"),
    followUpCloseBtn: document.querySelector("#treatment-followup-close-button"),
    followUpCancelBtn: document.querySelector("#treatment-followup-cancel-button"),
    followUpError: document.querySelector("#treatment-followup-error"),
    followUpErrorMsg: document.querySelector("#treatment-followup-error-message"),
    followUpForm: document.querySelector("#treatment-followup-form"),
    followUpEvolutionSelect: document.querySelector("#treatment-followup-evolution-select"),
    followUpComplianceSelect: document.querySelector("#treatment-followup-compliance-select"),
    followUpClinicalObs: document.querySelector("#treatment-followup-clinical-obs"),
    followUpOwnerNotes: document.querySelector("#treatment-followup-owner-notes"),
    followUpAdverse: document.querySelector("#treatment-followup-adverse"),
    followUpChanges: document.querySelector("#treatment-followup-changes"),
    followUpNextDate: document.querySelector("#treatment-followup-next-date"),
    followUpConsultationSelect: document.querySelector("#treatment-followup-consultation-select"),
    followUpSubmitBtn: document.querySelector("#treatment-followup-submit-button"),

    actionDialog: document.querySelector("#treatment-action-dialog"),
    actionIcon: document.querySelector("#treatment-action-icon"),
    actionTitle: document.querySelector("#treatment-action-title"),
    actionSubtitle: document.querySelector("#treatment-action-subtitle"),
    actionCloseBtn: document.querySelector("#treatment-action-close-button"),
    actionDismissBtn: document.querySelector("#treatment-action-dismiss-button"),
    actionError: document.querySelector("#treatment-action-error"),
    actionErrorMsg: document.querySelector("#treatment-action-error-message"),
    actionForm: document.querySelector("#treatment-action-form"),
    actionHelper: document.querySelector("#treatment-action-helper"),
    actionDateGroup: document.querySelector("#treatment-action-date-group"),
    actionDateInput: document.querySelector("#treatment-action-date-input"),
    actionCorrectionFields: document.querySelector("#treatment-action-correction-fields"),
    correctionNameInput: document.querySelector("#treatment-correction-name-input"),
    correctionObjectiveInput: document.querySelector("#treatment-correction-objective-input"),
    actionReasonLabelText: document.querySelector("#treatment-action-reason-label-text"),
    actionReasonReq: document.querySelector("#treatment-action-reason-req"),
    actionReasonOpt: document.querySelector("#treatment-action-reason-opt"),
    actionReasonHelp: document.querySelector("#treatment-action-reason-help"),
    actionReasonInput: document.querySelector("#treatment-action-reason-input"),
    actionConfirmBtn: document.querySelector("#treatment-action-confirm-button")
  };
}
