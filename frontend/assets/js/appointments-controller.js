import { applyDemoPatientPortrait } from "./demo-patient-portraits.js";
import { ApiRequestError } from "./api-client.js";
import { registerRemoteSelectSearch } from "./custom-controls.js";
import { showToast } from "./notifications-toast.js";
import { getLanguage, getLocale, tr } from "./i18n.js";

const APPOINTMENT_READ = "APPOINTMENT_READ";
const APPOINTMENT_CREATE = "APPOINTMENT_CREATE";
const APPOINTMENT_STATUS_UPDATE = "APPOINTMENT_STATUS_UPDATE";
const APPOINTMENT_RESCHEDULE = "APPOINTMENT_RESCHEDULE";
const APPOINTMENT_CANCEL = "APPOINTMENT_CANCEL";
const CONSULTATION_CREATE = "CONSULTATION_CREATE";
const CONSULTATION_READ = "CONSULTATION_READ";
const PATIENT_READ = "PATIENT_READ";

const APPOINTMENT_TYPE_LABELS = Object.freeze({
  CONSULTA_GENERAL: "Consulta general",
  VACUNACION: "Vacunación",
  CONTROL: "Control",
  URGENCIA: "Urgencia",
  CIRUGIA: "Cirugía",
  DESPARASITACION: "Desparasitación"
});

const STATUS_META = Object.freeze({
  PROGRAMADA: {
    icon: "○",
    label: "Programada",
    badgeClass: "badge pc-status-badge pc-status-programada"
  },
  CONFIRMADA: {
    icon: "●",
    label: "Confirmada",
    badgeClass: "badge pc-status-badge pc-status-confirmada"
  },
  EN_ESPERA: {
    icon: "◔",
    label: "En espera",
    badgeClass: "badge pc-status-badge pc-status-en-espera"
  },
  EN_ATENCION: {
    icon: "▶",
    label: "En atención",
    badgeClass: "badge pc-status-badge pc-status-en-atencion"
  },
  FINALIZADA: {
    icon: "",
    label: "Finalizada",
    badgeClass: "badge pc-status-badge pc-status-finalizada"
  },
  CANCELADA: {
    icon: "",
    label: "Cancelada",
    badgeClass: "badge pc-status-badge pc-status-cancelada"
  },
  NO_ASISTIO: {
    icon: "▲",
    label: "No asistió",
    badgeClass: "badge pc-status-badge pc-status-no-asistio"
  }
});

function getStatusLucideSvg(status) {
  switch (status) {
    case "CONFIRMADA":
      return '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-check-circle-2" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>';
    case "EN_ESPERA":
      return '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-clock" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
    case "EN_ATENCION":
      return '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-activity" aria-hidden="true"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>';
    case "FINALIZADA":
      return '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-check" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
    case "CANCELADA":
      return '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-x-circle" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/></svg>';
    case "NO_ASISTIO":
      return '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-user-x" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="17" y1="8" x2="22" y2="13"/><line x1="22" y1="8" x2="17" y2="13"/></svg>';
    case "PROGRAMADA":
    default:
      return '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-calendar" aria-hidden="true"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg>';
  }
}

export function createAppointmentsController({
  document,
  client,
  onViewPatientProfile = null,
  onAppointmentCreated = null,
  onStartConsultation = null
}) {
  let calendarInstance = null;
  let isSyncingDate = false;

  const s = findElements(document);
  const d = findDialogElements(document);
  const r = findRescheduleDialogElements(document);
  const c = findCancelDialogElements(document);
  const ca = findCorrectArrivalDialogElements(document);

  function closeActionPopovers() {
    try {
      if (s?.view) {
        s.view.querySelectorAll('.pc-agenda-action-menu').forEach((menu) => {
          try {
            if (typeof menu.hidePopover === "function" && (menu.matches?.(':popover-open') || menu.hasAttribute?.('popover'))) {
              menu.hidePopover();
            }
          } catch (_) {}
        });
        s.view.querySelectorAll('.pc-agenda-event-popover').forEach((popover) => {
          try {
            if (typeof popover.hidePopover === "function" && (popover.matches?.(':popover-open') || popover.hasAttribute?.('popover'))) {
              popover.hidePopover();
            }
          } catch (_) {}
        });
      }
      const existingPopover = document?.querySelector?.("#agenda-calendar-popover");
      if (existingPopover) {
        try {
          if (typeof existingPopover.hidePopover === "function") {
            existingPopover.hidePopover();
          }
        } catch (_) {}
        try { existingPopover.remove(); } catch (_) {}
      }
    } catch (_) {}
  }

  let canRead = false;
  let canCreate = false;
  let canUpdateStatus = false;
  let canReschedule = false;
  let canCancel = false;
  let canStartConsultation = false;
  let canReadConsultation = false;
  let canReadPatient = false;
  let currentUserId = null;
  let searching = false;
  let savingAppointment = false;
  let reschedulingAppointment = false;
  let cancellingAppointment = false;
  let correctingArrival = false;
  let reschedulingAppointmentId = null;
  let reschedulingFromNoShow = false;
  let pendingDragRevert = null;
  let cancellingAppointmentId = null;
  let correctingArrivalAppointmentId = null;
  let searchingPatients = false;
  let optionsLoaded = false;
  const LIST_PAGE_SIZE = 25;
  let page = 0;
  let totalPages = 0;
  let activeStatusFilter = null;
  let searchGeneration = 0;
  let activeListGranularity = "listDay";
  let activeCalendarView = (typeof window !== "undefined" && window.innerWidth < 860) ? "listDay" : "timeGridWeek";
  let activePeriodStart = null;
  let activePeriodEnd = null;
  let appliedSearchQuery = "";
  const updatingAppointmentIds = new Set();
  const renderedItemsById = new Map();
  const branchTimeZones = new Map();
  let branchesCatalog = [];
  let veterinariansCatalog = [];

  if (s) {
    s.navButton.addEventListener("click", () => openAppointmentsView({ status: null }));
    s.backButton.addEventListener("click", closeAppointmentsView);
    s.newAppointmentViewButton?.addEventListener("click", () => openCreateAppointmentDialog());
    s.searchForm.addEventListener("submit", submitSearch);
    s.clearButton.addEventListener("click", clearFilters);
    s.todayQuickButton?.addEventListener("click", () => {
      s.dateFilter.value = todayLocalIsoDate();
      if (s.statusFilter) s.statusFilter.value = "";
      activeStatusFilter = null;
      if (s.activeDateBadge) s.activeDateBadge.textContent = formatDescriptiveDate(s.dateFilter.value);
      executeSearch(0);
    });
    s.statusFilter?.addEventListener("change", () => {
      activeStatusFilter = s.statusFilter.value.trim() || null;
      executeSearch(0);
    });
    s.searchInput?.addEventListener("input", () => {
      if (s.searchClearButton) {
        s.searchClearButton.hidden = !s.searchInput.value.trim();
      }
    });
    s.searchClearButton?.addEventListener("click", () => {
      if (s.searchInput) {
        s.searchInput.value = "";
        s.searchInput.focus();
      }
      s.searchClearButton.hidden = true;
    });
    s.listDayButton?.addEventListener("click", () => setListGranularity("listDay"));
    s.listWeekButton?.addEventListener("click", () => setListGranularity("listWeek"));
    s.retryButton.addEventListener("click", () => executeSearch(page));
    s.previousButton.addEventListener("click", () => executeSearch(page - 1));
    s.nextButton.addEventListener("click", () => executeSearch(page + 1));
    s.view.addEventListener("click", handleDelegatedClick);
    // Close top-layer actions when scrolling or navigating away from the schedule.
    document.querySelector('.pc-editorial-body')?.addEventListener('scroll', closeActionPopovers, { passive: true });
    document.querySelector('#logout-button')?.addEventListener('click', closeActionPopovers);
    document.querySelector('.pc-shell-nav-list')?.addEventListener('click', closeActionPopovers);
    document.querySelector('#appointments-back-button')?.addEventListener('click', closeActionPopovers);
    document.defaultView?.addEventListener('resize', closeActionPopovers);
  }

  if (d) {
    d.cancelButton.addEventListener("click", () => d.dialog.close());
    d.branchSelect.addEventListener("change", handleDialogBranchChange);
    d.patientSearchButton?.addEventListener("click", searchPatientsForDialog);
    d.patientQuery?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        searchPatientsForDialog();
      }
    });
    if (d.patientSelect) {
      registerRemoteSelectSearch(d.patientSelect, async (query) => {
        const params = new URLSearchParams({
          query,
          page: "0",
          size: "20",
          sortBy: "name",
          direction: "asc"
        });
        const response = await client.requestJson(`/api/v1/patients?${params.toString()}`);
        const allItems = Array.isArray(response?.content) ? response.content : [];
        return allItems
          .filter((item) => item?.id && item?.status === "ACTIVO")
          .map((item) => {
            const ownerPart = item.ownerFullName ? ` — ${item.ownerFullName}` : "";
            const subParts = [
              item.speciesName || item.species,
              item.breed,
              item.ownerFullName ? `Prop: ${item.ownerFullName}` : ""
            ].filter(Boolean);
            return {
              value: item.id,
              label: `${item.name}${ownerPart}`,
              title: item.name,
              subtitle: subParts.join(" · "),
              initials: (item.name || "P").trim().slice(0, 2).toUpperCase()
            };
          });
      });
    }
    d.form.addEventListener("submit", submitCreateAppointment);
  }

  if (r && r.cancelButton && r.branchSelect && r.form) {
    r.cancelButton.addEventListener("click", closeRescheduleDialog);
    r.dialog?.addEventListener("cancel", (event) => {
      if (reschedulingAppointment) {
        event.preventDefault();
        return;
      }
      if (typeof pendingDragRevert === "function") {
        const revertFn = pendingDragRevert;
        pendingDragRevert = null;
        try { revertFn(); } catch (_) {}
      }
      reschedulingAppointmentId = null;
    });
    r.branchSelect.addEventListener("change", handleRescheduleBranchChange);
    r.form.addEventListener("submit", (event) => {
      event.preventDefault();
      submitRescheduleAppointment();
    });
  }

  if (c) {
    c.cancelButton.addEventListener("click", closeCancelDialog);
    c.reasonInput?.addEventListener("input", () => {
      if (c.reasonCounter) {
        c.reasonCounter.textContent = `${c.reasonInput.value.length} / 500`;
      }
    });
    c.form.addEventListener("submit", (event) => {
      event.preventDefault();
      submitCancelAppointment();
    });
  }

  if (ca) {
    ca.cancelButton.addEventListener("click", closeCorrectArrivalDialog);
    ca.reasonInput?.addEventListener("input", () => {
      if (ca.reasonCounter) {
        ca.reasonCounter.textContent = `${ca.reasonInput.value.length} / 500`;
      }
      const trimmedLen = ca.reasonInput.value.trim().length;
      if (trimmedLen >= 3 && trimmedLen <= 500) {
        setCorrectArrivalReasonError(false);
      }
    });
    ca.form.addEventListener("submit", (event) => {
      event.preventDefault();
      submitCorrectArrival();
    });
  }

  document.addEventListener("petcare:language-change", () => {
    if (calendarInstance && typeof calendarInstance.setOption === "function") {
      try {
        calendarInstance.setOption("locale", getLanguage());
        calendarInstance.setOption("buttonText", {
          prev: "",
          next: "",
          timeGridDay: tr("Día"),
          timeGridWeek: tr("Semana"),
          listWeek: tr("Lista")
        });
        calendarInstance.setOption("noEventsContent", tr("No hay citas para los criterios seleccionados"));
        calendarInstance.rerenderEvents?.();
      } catch (_) {}
    }
    if (s?.activeDateBadge && s?.dateFilter?.value) {
      s.activeDateBadge.textContent = formatDescriptiveDate(s.dateFilter.value);
    }
    if (s && !s.view.hidden && canRead) {
      executeSearch(page);
    }
  });

  return Object.freeze({
    sessionReady(identity) {
      searchGeneration += 1;
      searching = false;
      activeStatusFilter = null;
      const authorities = new Set(identity?.authorities ?? []);
      canRead = authorities.has(APPOINTMENT_READ);
      canCreate = authorities.has(APPOINTMENT_CREATE);
      canUpdateStatus = authorities.has(APPOINTMENT_STATUS_UPDATE);
      canReschedule = authorities.has(APPOINTMENT_RESCHEDULE);
      canCancel = authorities.has(APPOINTMENT_CANCEL);
      canStartConsultation = authorities.has(CONSULTATION_CREATE);
      canReadConsultation = authorities.has(CONSULTATION_READ);
      canReadPatient = authorities.has(PATIENT_READ);
      currentUserId = typeof identity?.userId === "string" && identity.userId.trim()
        ? identity.userId.trim()
        : null;
      updatingAppointmentIds.clear();
      renderedItemsById.clear();
      reschedulingAppointmentId = null;
      cancellingAppointmentId = null;
      optionsLoaded = false;
      branchTimeZones.clear();
      branchesCatalog = [];
      veterinariansCatalog = [];
      if (d?.dialog.open) {
        d.dialog.close();
      }
      if (r?.dialog.open) {
        r.dialog.close();
      }
      if (c?.dialog.open) {
        c.dialog.close();
      }
      if (s) {
        s.navButton.hidden = !canRead;
        syncCreateButtonState();
        if (s.notice) {
          s.notice.hidden = true;
        }
        if (s.statusError) {
          s.statusError.hidden = true;
          s.statusError.textContent = "";
        }
        if (calendarInstance) {
          try {
            calendarInstance.destroy();
          } catch (_) {}
          calendarInstance = null;
        }
        closeAppointmentsView();
        resetStateToDefaultDate();
      }
    },
    sessionEnded() {
      searchGeneration += 1;
      searching = false;
      canRead = false;
      canCreate = false;
      canUpdateStatus = false;
      canReschedule = false;
      canCancel = false;
      canStartConsultation = false;
      canReadConsultation = false;
      canReadPatient = false;
      currentUserId = null;
      updatingAppointmentIds.clear();
      renderedItemsById.clear();
      reschedulingAppointmentId = null;
      cancellingAppointmentId = null;
      optionsLoaded = false;
      branchTimeZones.clear();
      branchesCatalog = [];
      veterinariansCatalog = [];
      if (d?.dialog.open) {
        d.dialog.close();
      }
      if (r?.dialog.open) {
        r.dialog.close();
      }
      if (c?.dialog.open) {
        c.dialog.close();
      }
      if (s) {
        s.navButton.hidden = true;
        syncCreateButtonState();
        if (s.notice) {
          s.notice.hidden = true;
        }
        if (s.statusError) {
          s.statusError.hidden = true;
          s.statusError.textContent = "";
        }
        s.view.hidden = true;
        s.home.hidden = false;
        activeStatusFilter = null;
        if (calendarInstance) {
          try {
            calendarInstance.destroy();
            calendarInstance = null;
          } catch {}
        }
        resetStateToDefaultDate();
      }
    },
    openAppointmentsView,
    openCreateAppointmentDialog,
    filterByStatus,
    getActiveStatusFilter: () => activeStatusFilter
  });

  function syncCreateButtonState() {
    if (!s?.newAppointmentViewButton) return;
    s.newAppointmentViewButton.hidden = !canCreate;
    s.newAppointmentViewButton.disabled = !canCreate;
    s.newAppointmentViewButton.setAttribute("aria-disabled", String(!canCreate));
  }

  async function openAppointmentsView({
    status = activeStatusFilter,
    veterinarianId = undefined,
    period = undefined,
    date = undefined
  } = {}) {
    if (!s) return;
    activeStatusFilter = status;
    if (s.statusFilter) {
      s.statusFilter.value = activeStatusFilter || "";
    }
    s.home.hidden = true;
    s.view.hidden = false;
    if (s.notice) {
      s.notice.hidden = true;
    }
    if (!canRead) {
      setViewState("forbidden");
      s.forbidden.focus({ preventScroll: true });
      return;
    }
    if (period === "today" || period === "week" || date) {
      s.dateFilter.value = date || todayLocalIsoDate();
      const targetGranularity = period === "week" ? "listWeek" : "listDay";
      activeListGranularity = targetGranularity;
      activeCalendarView = period === "week"
        ? ((typeof window !== "undefined" && window.innerWidth < 860) ? "listWeek" : "timeGridWeek")
        : "listDay";
      if (calendarInstance) {
        try {
          calendarInstance.gotoDate(s.dateFilter.value);
          if (calendarInstance.view?.type !== activeCalendarView) {
            calendarInstance.changeView(activeCalendarView);
          }
        } catch (_) {}
      }
      syncListControlsUi(targetGranularity);
    } else if (!s.dateFilter.value) {
      s.dateFilter.value = todayLocalIsoDate();
    }
    if (s.activeDateBadge) {
      s.activeDateBadge.textContent = formatDescriptiveDate(s.dateFilter.value);
    }
    s.title.focus({ preventScroll: true });
    if (!optionsLoaded) {
      await loadOptions();
    }
    if (veterinarianId !== undefined && s.veterinarianFilter) {
      s.veterinarianFilter.value = veterinarianId || "";
      s.veterinarianFilter.dispatchEvent(new Event("change", { bubbles: true }));
    }
    await executeSearch(0);
    if (calendarInstance) {
      setTimeout(() => {
        try { calendarInstance.updateSize(); } catch {}
      }, 10);
    }
  }

  function closeAppointmentsView() {
    if (!s) return;
    s.view.hidden = true;
    s.home.hidden = false;
    closeActionPopovers();
  }

  function resetStateToDefaultDate() {
    if (!s) return;
    page = 0;
    totalPages = 0;
    s.searchForm.reset();
    activeStatusFilter = null;
    if (s.statusFilter) {
      s.statusFilter.value = "";
    }
    if (s.searchInput) {
      s.searchInput.value = "";
    }
    if (s.searchClearButton) {
      s.searchClearButton.hidden = true;
    }
    appliedSearchQuery = "";
    s.dateFilter.value = todayLocalIsoDate();
    s.dateFilter.removeAttribute("aria-invalid");
    if (s.activeDateBadge) {
      s.activeDateBadge.textContent = formatDescriptiveDate(s.dateFilter.value);
    }
    s.branchFilter.replaceChildren(createOption("", "Todas las sucursales"));
    s.veterinarianFilter.replaceChildren(createOption("", "Todos los veterinarios"));
    s.directionFilter.value = "asc";
    s.rows.replaceChildren();
    s.cards.replaceChildren();
    setViewState("initial");
  }

  async function clearFilters() {
    if (!s) return;
    activeStatusFilter = null;
    if (s.statusFilter) {
      s.statusFilter.value = "";
    }
    page = 0;
    totalPages = 0;
    if (s.searchInput) {
      s.searchInput.value = "";
    }
    if (s.searchClearButton) {
      s.searchClearButton.hidden = true;
    }
    appliedSearchQuery = "";
    s.dateFilter.value = todayLocalIsoDate();
    s.dateFilter.removeAttribute("aria-invalid");
    s.branchFilter.value = "";
    s.veterinarianFilter.value = "";
    s.directionFilter.value = "asc";
    if (s.activeDateBadge) {
      s.activeDateBadge.textContent = formatDescriptiveDate(s.dateFilter.value);
    }
    if (s.notice) {
      s.notice.hidden = true;
    }
    if (canRead) {
      await executeSearch(0);
    } else {
      setViewState("initial");
    }
  }

  async function loadOptions() {
    if (!s || (!canRead && !canCreate && !canReschedule)) return;
    try {
      const response = await client.requestJson("/api/v1/appointments/options");
      branchTimeZones.clear();
      branchesCatalog = Array.isArray(response?.branches)
        ? response.branches.filter((b) => b?.id && b?.name)
        : [];
      veterinariansCatalog = Array.isArray(response?.veterinarians)
        ? response.veterinarians.filter((v) => v?.id && v?.fullName)
        : [];

      const branchOptions = [createOption("", "Todas las sucursales")];
      for (const branch of branchesCatalog) {
        branchTimeZones.set(branch.id, branch.timeZone || "America/Lima");
        branchOptions.push(createOption(branch.id, branch.name));
      }
      s.branchFilter.replaceChildren(...branchOptions);

      const vetOptions = [createOption("", "Todos los veterinarios")];
      for (const vet of veterinariansCatalog) {
        vetOptions.push(createOption(vet.id, vet.fullName));
      }
      s.veterinarianFilter.replaceChildren(...vetOptions);
      optionsLoaded = true;
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 403 && !canCreate && !canReschedule) {
        setViewState("forbidden");
      }
    }
  }

  async function openCreateAppointmentDialog(preselectedPatient = null) {
    if (!d || !canCreate) return;
    if (!optionsLoaded) {
      await loadOptions();
    }
    clearDialogMessages();
    d.form.reset();

    // Populate branches in modal
    const branchOpts = [createOption("", "Selecciona una sucursal")];
    for (const branch of branchesCatalog) {
      branchOpts.push(createOption(branch.id, branch.name));
    }
    d.branchSelect.replaceChildren(...branchOpts);

    const defaultBranchId = (s?.branchFilter?.value && branchTimeZones.has(s.branchFilter.value))
      ? s.branchFilter.value
      : (branchesCatalog.length === 1 ? branchesCatalog[0].id : "");
    d.branchSelect.value = defaultBranchId;
    handleDialogBranchChange();

    if (s?.veterinarianFilter?.value) {
      const matchingVetOption = Array.from(d.veterinarianSelect.options)
        .some((opt) => opt.value === s.veterinarianFilter.value);
      if (matchingVetOption) {
        d.veterinarianSelect.value = s.veterinarianFilter.value;
      }
    }

    // Populate patient selector
    if (preselectedPatient?.id) {
      const patientLabel = preselectedPatient.ownerFullName
        ? `${preselectedPatient.name} — ${preselectedPatient.ownerFullName}`
        : (preselectedPatient.name || "Paciente seleccionado");
      if (d.patientSearchGroup) d.patientSearchGroup.hidden = true;
      d.patientSelect.replaceChildren(createOption(preselectedPatient.id, patientLabel));
      d.patientSelect.value = preselectedPatient.id;
    } else {
      if (d.patientSearchGroup) d.patientSearchGroup.hidden = false;
      if (d.patientQuery) d.patientQuery.value = "";
      d.patientSelect.replaceChildren(createOption("", "Selecciona un paciente"));
      d.patientSelect.value = "";
    }

    d.dateInput.value = (s?.dateFilter?.value && isValidIsoDate(s.dateFilter.value))
      ? s.dateFilter.value
      : todayLocalIsoDate();
    d.startTimeInput.value = "09:00";
    d.endTimeInput.value = "09:30";
    d.typeSelect.value = "CONSULTA_GENERAL";
    d.reasonInput.value = "";
    d.notesInput.value = "";

    if (!d.dialog.open) {
      d.dialog.showModal();
    }
  }

  function handleDialogBranchChange() {
    if (!d) return;
    const selectedBranchId = d.branchSelect.value.trim();
    const tz = selectedBranchId ? branchTimeZones.get(selectedBranchId) : null;
    d.branchTimeZone.textContent = `Zona horaria: ${tz || "—"}`;

    const vetOpts = [createOption("", "Selecciona un veterinario")];
    const eligibleVets = veterinariansCatalog.filter((vet) => {
      if (!selectedBranchId) return true;
      if (!Array.isArray(vet.branchIds)) return true;
      return vet.branchIds.includes(selectedBranchId);
    });
    for (const vet of eligibleVets) {
      vetOpts.push(createOption(vet.id, vet.fullName));
    }
    d.veterinarianSelect.replaceChildren(...vetOpts);
    if (eligibleVets.length === 1) {
      d.veterinarianSelect.value = eligibleVets[0].id;
    }
  }

  async function searchPatientsForDialog() {
    if (!d || searchingPatients) return;
    clearDialogMessages();
    const query = d.patientQuery.value.trim();
    if (query.length < 2) {
      d.patientQuery.setAttribute("aria-invalid", "true");
      d.validationAlert.textContent = "Ingresa al menos 2 caracteres para buscar un paciente activo.";
      d.validationAlert.hidden = false;
      d.patientQuery.focus();
      return;
    }
    d.patientQuery?.removeAttribute("aria-invalid");
    searchingPatients = true;
    if (d.patientSearchButton) d.patientSearchButton.disabled = true;

    try {
      const params = new URLSearchParams({
        query,
        page: "0",
        size: "20",
        sortBy: "name",
        direction: "asc"
      });
      const response = await client.requestJson(`/api/v1/patients?${params.toString()}`);
      const allItems = Array.isArray(response?.content) ? response.content : [];
      const activePatients = allItems.filter((item) => item?.id && item?.status === "ACTIVO");

      if (activePatients.length === 0) {
        d.patientSelect.replaceChildren(createOption("", `Sin pacientes activos para "${query}"`));
        d.patientSelect.value = "";
        return;
      }

      const opts = [createOption("", "Selecciona un paciente activo")];
      for (const item of activePatients) {
        const ownerPart = item.ownerFullName ? ` — ${item.ownerFullName}` : "";
        opts.push(createOption(item.id, `${item.name}${ownerPart}`));
      }
      d.patientSelect.replaceChildren(...opts);
      d.patientSelect.value = activePatients[0].id;
    } catch (error) {
      d.errorAlert.textContent = (error instanceof ApiRequestError && error.message)
        ? error.message
        : "No fue posible buscar pacientes en este momento.";
      d.errorAlert.hidden = false;
    } finally {
      searchingPatients = false;
      if (d.patientSearchButton) d.patientSearchButton.disabled = false;
    }
  }

  async function submitCreateAppointment(event) {
    event.preventDefault();
    if (!d || savingAppointment || !canCreate) return;
    clearDialogMessages();

    const patientId = d.patientSelect.value.trim();
    const branchId = d.branchSelect.value.trim();
    const veterinarianId = d.veterinarianSelect.value.trim();
    const dateValue = d.dateInput.value.trim();
    const startTimeValue = d.startTimeInput.value.trim();
    const endTimeValue = d.endTimeInput.value.trim();
    const appointmentType = d.typeSelect.value.trim();
    const reasonValue = d.reasonInput.value.trim();
    const notesValue = d.notesInput.value.trim();

    if (!patientId) {
      markFieldInvalid(d.patientSelect, "Selecciona un paciente activo para programar la cita.");
      return;
    }
    if (!branchId) {
      markFieldInvalid(d.branchSelect, "Selecciona una sucursal activa.");
      return;
    }
    if (!veterinarianId) {
      markFieldInvalid(d.veterinarianSelect, "Selecciona un veterinario activo asignado a la sucursal.");
      return;
    }
    if (!isValidIsoDate(dateValue)) {
      markFieldInvalid(d.dateInput, "Ingresa una fecha válida en formato YYYY-MM-DD.");
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(startTimeValue)) {
      markFieldInvalid(d.startTimeInput, "Ingresa la hora de inicio en formato HH:mm.");
      return;
    }
    if (!/^\d{2}:\d{2}$/.test(endTimeValue) || endTimeValue <= startTimeValue) {
      markFieldInvalid(d.endTimeInput, "La hora de término debe ser posterior a la hora de inicio.");
      return;
    }
    if (!appointmentType) {
      markFieldInvalid(d.typeSelect, "Selecciona un tipo de cita válido.");
      return;
    }

    const payload = {
      patientId,
      branchId,
      veterinarianId,
      startsAtLocal: `${dateValue}T${startTimeValue}`,
      endsAtLocal: `${dateValue}T${endTimeValue}`,
      appointmentType
    };
    if (reasonValue) {
      payload.reason = reasonValue;
    }
    if (notesValue) {
      payload.notes = notesValue;
    }

    savingAppointment = true;
    d.saveButton.disabled = true;
    d.cancelButton.disabled = true;
    const originalButtonText = d.saveButton.textContent;
    d.saveButton.textContent = "Programando...";

    try {
      const created = await client.requestJson("/api/v1/appointments", {
        method: "POST",
        body: payload
      });
      d.dialog.close();

      const confirmationMessage = `Cita programada correctamente para ${created?.patientName || "el paciente"} (${formatAppointmentType(created?.appointmentType)}).`;
      if (s?.notice) {
        s.notice.hidden = true;
        s.notice.textContent = "";
      }
      showToast({ variant: "success", message: confirmationMessage, document });
      if (typeof onAppointmentCreated === "function") {
        onAppointmentCreated(created, confirmationMessage);
      }

      if (s && !s.view.hidden && canRead) {
        s.dateFilter.value = dateValue;
        await executeSearch(0);
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 409) {
        d.errorAlert.textContent = error.message
          || "El veterinario seleccionado ya tiene una cita activa que se solapa con ese horario.";
        d.errorAlert.hidden = false;
        d.errorAlert.focus({ preventScroll: true });
      } else if (error instanceof ApiRequestError && error.status === 400) {
        const fieldMessages = Array.isArray(error.fieldErrors) && error.fieldErrors.length > 0
          ? error.fieldErrors.map((fe) => fe.message).join(" ")
          : (error.message || "Revisa los campos del formulario de cita.");
        d.validationAlert.textContent = fieldMessages;
        d.validationAlert.hidden = false;
        d.validationAlert.focus({ preventScroll: true });
      } else {
        d.errorAlert.textContent = (error instanceof ApiRequestError && error.message)
          ? error.message
          : "No fue posible programar la cita.";
        d.errorAlert.hidden = false;
        d.errorAlert.focus({ preventScroll: true });
      }
    } finally {
      savingAppointment = false;
      d.saveButton.disabled = false;
      d.cancelButton.disabled = false;
      d.saveButton.textContent = originalButtonText;
    }
  }

  function markFieldInvalid(fieldElement, message) {
    if (!d) return;
    fieldElement.setAttribute("aria-invalid", "true");
    d.validationAlert.textContent = message;
    d.validationAlert.hidden = false;
    fieldElement.focus();
  }

  function clearDialogMessages() {
    if (!d) return;
    d.errorAlert.hidden = true;
    d.errorAlert.textContent = "";
    d.validationAlert.hidden = true;
    d.validationAlert.textContent = "";
    for (const el of [
      d.patientQuery,
      d.patientSelect,
      d.branchSelect,
      d.veterinarianSelect,
      d.dateInput,
      d.startTimeInput,
      d.endTimeInput,
      d.typeSelect
    ]) {
      el?.removeAttribute("aria-invalid");
    }
  }

  async function submitSearch(event) {
    event.preventDefault();
    if (!s) return;
    if (!canRead) {
      setViewState("forbidden");
      return;
    }
    const dateValue = s.dateFilter.value.trim();
    if (!isValidIsoDate(dateValue)) {
      s.dateFilter.setAttribute("aria-invalid", "true");
      s.validation.textContent = "Selecciona una fecha válida en formato YYYY-MM-DD para consultar la agenda.";
      setViewState("validation");
      s.dateFilter.focus();
      return;
    }
    s.dateFilter.removeAttribute("aria-invalid");
    if (s.statusFilter) {
      activeStatusFilter = s.statusFilter.value.trim() || null;
    }
    appliedSearchQuery = s.searchInput?.value?.trim() || "";
    await executeSearch(0);
  }

  function formatIsoLocal(dateObj) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, "0");
    const d = String(dateObj.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function isListView(viewType) {
    return viewType === "listDay" || viewType === "listWeek";
  }

  function syncListControlsUi(viewType = activeCalendarView) {
    if (!s) return;
    const inList = isListView(viewType);
    if (s.listControls) {
      s.listControls.hidden = !inList;
    }
    if (s.listDayButton) {
      const dayActive = activeListGranularity === "listDay";
      s.listDayButton.classList.toggle("is-active", dayActive);
      s.listDayButton.setAttribute("aria-pressed", String(dayActive));
    }
    if (s.listWeekButton) {
      const weekActive = activeListGranularity === "listWeek";
      s.listWeekButton.classList.toggle("is-active", weekActive);
      s.listWeekButton.setAttribute("aria-pressed", String(weekActive));
    }
    const listBtn = s.calendar?.querySelector?.(".fc-listMode-button");
    if (listBtn) {
      listBtn.classList.toggle("fc-button-active", inList);
      listBtn.setAttribute("aria-pressed", String(inList));
    }
  }

  function setListGranularity(nextGranularity) {
    const target = nextGranularity === "listWeek" ? "listWeek" : "listDay";
    activeListGranularity = target;
    if (calendarInstance) {
      try {
        if (calendarInstance.view?.type !== target) {
          calendarInstance.changeView(target);
        } else {
          syncListControlsUi(target);
        }
        return;
      } catch (_) {}
    }
    activeCalendarView = target;
    syncListControlsUi(target);
    if (canRead) {
      executeSearch(0);
    }
  }

  function computePeriodForView(dateValue, viewType, calForPeriod = null) {
    if (calForPeriod?.view?.activeStart && calForPeriod?.view?.activeEnd) {
      const startStr = formatIsoLocal(calForPeriod.view.activeStart);
      const inclusiveEnd = new Date(calForPeriod.view.activeEnd.getTime());
      inclusiveEnd.setDate(inclusiveEnd.getDate() - 1);
      const endStr = formatIsoLocal(inclusiveEnd);
      return { startDate: startStr, endDate: endStr };
    }
    if (viewType === "timeGridDay" || viewType === "listDay") {
      return { startDate: dateValue, endDate: dateValue };
    }
    const [y, m, d] = dateValue.split("-").map(Number);
    const anchor = new Date(y, m - 1, d, 12, 0, 0);
    const dayOfWeek = anchor.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(anchor.getTime());
    monday.setDate(anchor.getDate() + diffToMonday);
    const sunday = new Date(monday.getTime());
    sunday.setDate(monday.getDate() + 6);
    return { startDate: formatIsoLocal(monday), endDate: formatIsoLocal(sunday) };
  }

  async function executeSearch(targetPage, options = {}) {
    if (!s) return false;
    if (!canRead) {
      setViewState("forbidden");
      return false;
    }
    const dateValue = s.dateFilter.value.trim();
    if (!isValidIsoDate(dateValue)) {
      s.dateFilter.setAttribute("aria-invalid", "true");
      s.validation.textContent = "Selecciona una fecha válida en formato YYYY-MM-DD para consultar la agenda.";
      setViewState("validation");
      return false;
    }
    s.dateFilter.removeAttribute("aria-invalid");

    const period = computePeriodForView(
      dateValue,
      activeCalendarView,
      options?.fromDatesSet ? calendarInstance : null
    );
    activePeriodStart = period.startDate;
    activePeriodEnd = period.endDate;

    const request = ++searchGeneration;
    searching = true;
    setViewState("loading");
    if (s.overview) {
      s.overview.setAttribute("aria-busy", "true");
      for (const el of s.overview.querySelectorAll("[data-agenda-count]")) {
        el.classList.remove("is-kpi-reveal");
        el.classList.add("is-kpi-loading");
        el.textContent = "—";
      }
    }
    s.submitButton.disabled = true;

    let response;
    try {
      const pageSize = isListView(activeCalendarView) ? LIST_PAGE_SIZE : 50;
      const params = new URLSearchParams({
        date: dateValue,
        startDate: period.startDate,
        endDate: period.endDate,
        page: String(Math.max(0, targetPage)),
        size: String(pageSize),
        direction: s.directionFilter.value || "asc"
      });
      if (activeStatusFilter) params.set("status", activeStatusFilter);
      const branchId = s.branchFilter.value.trim();
      const veterinarianId = s.veterinarianFilter.value.trim();
      const searchText = appliedSearchQuery;
      if (branchId) {
        params.set("branchId", branchId);
      }
      if (veterinarianId) {
        params.set("veterinarianId", veterinarianId);
      }
      if (searchText) {
        params.set("search", searchText);
      }

      response = await client.requestJson(`/api/v1/appointments?${params.toString()}`);
    } catch (error) {
      if (request !== searchGeneration || !canRead) return false;
      if (s.overview) {
        s.overview.setAttribute("aria-busy", "false");
        for (const el of s.overview.querySelectorAll("[data-agenda-count]")) {
          el.classList.remove("is-kpi-loading", "is-kpi-reveal");
          el.textContent = "—";
        }
      }
      if (error instanceof ApiRequestError && error.status === 403) {
        setViewState("forbidden");
        s.forbidden.focus({ preventScroll: true });
      } else if (error instanceof ApiRequestError && error.status === 400) {
        s.validation.textContent = error.message || "Los filtros de agenda no son válidos.";
        setViewState("validation");
      } else {
        s.errorMessage.textContent = (error instanceof ApiRequestError && error.message)
          ? error.message
          : "No fue posible consultar la agenda de citas.";
        setViewState("error");
        s.error.focus({ preventScroll: true });
      }
      if (options?.throwOnError) {
        throw error;
      }
      return false;
    } finally {
      if (request === searchGeneration) {
        searching = false;
        s.submitButton.disabled = false;
      }
    }

    if (request !== searchGeneration || !canRead) return false;
    renderResults(response, dateValue);
    return true;
  }

  function renderResults(response, dateValue) {
    const items = Array.isArray(response?.content) ? response.content : [];
    page = Number.isInteger(response?.page) ? response.page : 0;
    totalPages = Number.isInteger(response?.totalPages) ? response.totalPages : 0;
    const totalElements = Number.isFinite(response?.totalElements) ? response.totalElements : items.length;

    renderedItemsById.clear();
    for (const item of items) {
      if (item?.id) {
        renderedItemsById.set(item.id, item);
      }
    }

    s.rows.replaceChildren();
    s.cards.replaceChildren();
    if (s.activeDateBadge) {
      s.activeDateBadge.textContent = formatDescriptiveDate(dateValue);
    }
    renderStatusIndicators(items, response);
    renderOverview(response);

    const dateText = formatDescriptiveDate(dateValue);
    if (s.summary) {
      s.summary.textContent = `Fecha consultada: ${dateText}`;
    }

    const hasCalendar = typeof FullCalendar !== "undefined" && Boolean(s?.calendar);
    const hasFilters = Boolean(
      activeStatusFilter
      || s.branchFilter?.value?.trim()
      || s.veterinarianFilter?.value?.trim()
      || appliedSearchQuery
    );
    const emptyCalendarMessage = hasFilters
      ? "No hay citas que coincidan con los filtros aplicados en este período."
      : "No hay citas programadas para este período.";

    const emptyBanner = document.querySelector("#appointments-calendar-empty-banner");
    const emptyBannerMsg = document.querySelector("#appointments-calendar-empty-message");

    if (items.length === 0 && !hasCalendar) {
      if (emptyBanner) emptyBanner.hidden = true;
      if (s.paginationBar) s.paginationBar.hidden = true;
      setViewState("empty");
      return;
    }

    const pageSize = Number.isInteger(response?.size) && response.size > 0 ? response.size : LIST_PAGE_SIZE;
    const startItem = totalElements === 0 ? 0 : page * pageSize + 1;
    const endItem = totalElements === 0 ? 0 : startItem + items.length - 1;
    if (s.summary) {
      s.summary.textContent = totalPages > 1
        ? `Fecha consultada: ${dateText} · Mostrando ${startItem}–${endItem} de ${totalElements}`
        : `Fecha consultada: ${dateText}`;
    }
    if (s.listMatches) {
      const matchWord = totalElements === 1 ? "coincidencia" : "coincidencias";
      s.listMatches.textContent = totalPages > 1
        ? `${totalElements} ${matchWord} · Mostrando ${startItem}–${endItem}`
        : `${totalElements} ${matchWord}`;
    }
    if (s.paginationBar) {
      s.paginationBar.hidden = !(isListView(activeCalendarView) && totalPages > 1);
    }
    s.pagination.textContent = `Página ${page + 1} de ${Math.max(1, totalPages)}`;
    s.previousButton.disabled = page <= 0;
    s.nextButton.disabled = page + 1 >= totalPages;

    for (const item of items) {
      s.rows.append(createTableRow(item));
      s.cards.append(createMobileCard(item));
    }

    updateCalendarEvents(items, dateValue, emptyCalendarMessage);
    syncListControlsUi(activeCalendarView);

    if (emptyBanner && emptyBannerMsg) {
      emptyBannerMsg.textContent = emptyCalendarMessage;
      emptyBanner.hidden = items.length > 0 || isListView(activeCalendarView);
    }

    setViewState("results");
  }

  function initCalendar() {
    if (typeof FullCalendar === "undefined" || !s?.calendar) return null;
    if (calendarInstance) return calendarInstance;

    const isMobileScreen = typeof window !== "undefined" && window.innerWidth < 860;

    try {
      const eventResizeObservers = new WeakMap();
      let calendarHint = null;
      const cal = new FullCalendar.Calendar(s.calendar, {
        locale: getLanguage(),
        initialView: isMobileScreen ? activeListGranularity : "timeGridWeek",
        initialDate: s.dateFilter?.value || todayLocalIsoDate(),
        headerToolbar: {
          left: "prev,next",
          center: "title",
          right: "timeGridDay,timeGridWeek,listMode"
        },
        customButtons: {
          listMode: {
            text: tr("Lista"),
            click: () => {
              const calRef = calendarInstance;
              if (!calRef) return;
              const target = activeListGranularity === "listWeek" ? "listWeek" : "listDay";
              try { calRef.changeView(target); } catch (_) {}
            }
          }
        },
        buttonIcons: false,
        buttonText: {
          prev: "",
          next: "",
          timeGridDay: tr("Día"),
          timeGridWeek: tr("Semana"),
          listDay: tr("Lista"),
          listWeek: tr("Lista")
        },
        dayHeaderContent: (arg) => {
          if (isListView(arg.view?.type)) {
            const locale = getLocale();
            const rawDate = new Intl.DateTimeFormat(locale, {
              weekday: "long",
              day: "numeric",
              month: "long"
            }).format(arg.date);
            const formattedDate = rawDate
              ? rawDate.charAt(0).toLocaleUpperCase(locale) + rawDate.slice(1)
              : arg.text;

            const selectedBranchId = s?.branchFilter?.value?.trim();
            const activeTimeZone = (selectedBranchId && branchTimeZones.get(selectedBranchId))
              || branchTimeZones.values().next().value
              || "America/Lima";
            const branchTodayIso = formatLocalDateInZone(new Date().toISOString(), activeTimeZone);
            const dayIso = formatIsoLocal(arg.date);
            const isTodayInBranch = Boolean(dayIso && branchTodayIso && dayIso === branchTodayIso);

            const wrapper = document.createElement("div");
            wrapper.className = "pc-list-day-header";

            const dateText = document.createElement("span");
            dateText.className = "pc-list-day-title";
            dateText.textContent = formattedDate;
            wrapper.append(dateText);

            if (isTodayInBranch) {
              const todayBadge = document.createElement("span");
              todayBadge.className = "pc-list-day-today-badge";
              todayBadge.textContent = tr("Hoy");
              wrapper.append(todayBadge);
            }

            return { domNodes: [wrapper] };
          }

          if (arg.view?.type !== "timeGridWeek") return arg.text;
          const wrapper = document.createElement("div");
          wrapper.className = "pc-cal-day-header";
          const dayName = document.createElement("span");
          dayName.className = "pc-cal-day-name";
          dayName.textContent = new Intl.DateTimeFormat(getLocale(), { weekday: "short" })
            .format(arg.date)
            .replace(".", "")
            .toUpperCase();
          const dayNum = document.createElement("span");
          dayNum.className = "pc-cal-day-num";
          dayNum.textContent = String(arg.date.getDate());
          wrapper.append(dayName, dayNum);
          return { domNodes: [wrapper] };
        },
        views: {
          timeGridWeek: {
            dayHeaderFormat: { weekday: "short", day: "numeric", month: "numeric", omitCommas: true },
            slotDuration: "00:30:00",
            slotLabelInterval: "01:00:00"
          },
          timeGridDay: {
            dayHeaderFormat: { weekday: "long", day: "numeric", month: "long" },
            slotDuration: "00:30:00",
            slotLabelInterval: "01:00:00"
          },
          listDay: {
            noEventsContent: "No hay citas para los criterios seleccionados"
          },
          listWeek: {
            noEventsContent: "No hay citas para los criterios seleccionados"
          }
        },
        windowResize: (arg) => {
          const c = calendarInstance || arg?.view?.calendar;
          if (typeof window !== "undefined" && window.innerWidth < 860 && c && c.view?.type === "timeGridWeek") {
            try { c.changeView(activeListGranularity); } catch (_) {}
          }
        },
        allDaySlot: false,
        slotMinTime: "07:00:00",
        slotMaxTime: "21:00:00",
        slotDuration: "00:30:00",
        slotLabelInterval: "01:00:00",
        slotLabelFormat: {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false
        },
        eventTimeFormat: {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false
        },
        expandRows: true,
        nowIndicator: true,
        editable: true,
        eventStartEditable: true,
        eventDurationEditable: false,
        selectable: false,
        eventAllow: (dropInfo, draggedEvent) => {
          const currentViewType = calendarInstance?.view?.type || activeCalendarView;
          if (currentViewType !== "timeGridDay" && currentViewType !== "timeGridWeek") {
            return false;
          }
          const item = draggedEvent?.extendedProps?.appointment;
          if (!canRescheduleAppointment(item)) return false;
          if (!dropInfo?.start || !dropInfo?.end || dropInfo.end <= dropInfo.start) return false;
          const inclusiveEnd = new Date(dropInfo.end.getTime() - 1);
          return formatIsoLocal(dropInfo.start) === formatIsoLocal(inclusiveEnd);
        },
        eventDrop: (dropInfo) => {
          const currentViewType = calendarInstance?.view?.type || activeCalendarView;
          const item = dropInfo?.event?.extendedProps?.appointment;
          if (
            !canRescheduleAppointment(item)
            || (currentViewType !== "timeGridDay" && currentViewType !== "timeGridWeek")
            || !dropInfo.event?.start
          ) {
            try { dropInfo.revert(); } catch (_) {}
            return;
          }
          const timeZone = branchTimeZones.get(item.branchId) || "America/Lima";
          const origDate = formatLocalDateInZone(item.startsAt, timeZone);
          const origStart = formatTime(item.startsAt, timeZone);
          const proposedDate = formatIsoLocal(dropInfo.event.start);
          const proposedStartTime = formatGridTime(dropInfo.event.start);
          const durationMins = Math.max(getAppointmentDurationMinutes(item.startsAt, item.endsAt), 1);
          const proposedEndDate = new Date(dropInfo.event.start.getTime() + durationMins * 60000);
          const proposedEndTime = formatGridTime(proposedEndDate);

          if (
            !proposedDate
            || !proposedStartTime
            || !proposedEndTime
            || proposedEndTime <= proposedStartTime
            || (proposedDate === origDate && proposedStartTime === origStart)
          ) {
            try { dropInfo.revert(); } catch (_) {}
            return;
          }

          openRescheduleDialog(item, {
            fromDrag: true,
            proposedDate,
            proposedStartTime,
            proposedEndTime,
            onRevert: dropInfo.revert
          });
        },
        height: "auto",
        slotEventOverlap: false,
        eventMinHeight: 30,
        noEventsContent: "No hay citas para los criterios seleccionados",
        datesSet: (dateInfo) => {
          if (isSyncingDate || !s) return;
          const c = calendarInstance || dateInfo?.view?.calendar;
          if (!c || typeof c.getDate !== "function") return;
          const newViewType = dateInfo.view?.type || activeCalendarView;
          const localDateStr = formatIsoLocal(c.getDate());
          const startStr = dateInfo.start ? formatIsoLocal(dateInfo.start) : localDateStr;
          let endStr = localDateStr;
          if (dateInfo.end) {
            const inclusiveEnd = new Date(dateInfo.end.getTime());
            inclusiveEnd.setDate(inclusiveEnd.getDate() - 1);
            endStr = formatIsoLocal(inclusiveEnd);
          }

          const viewChanged = newViewType !== activeCalendarView;
          const periodChanged = startStr !== activePeriodStart || endStr !== activePeriodEnd;
          const dateChanged = s.dateFilter && s.dateFilter.value !== localDateStr;
          activeCalendarView = newViewType;
          if (isListView(newViewType)) {
            activeListGranularity = newViewType;
          }
          syncListControlsUi(newViewType);

          if (dateChanged || periodChanged || viewChanged) {
            if (s.dateFilter) {
              s.dateFilter.value = localDateStr;
            }
            if (s.activeDateBadge) {
              s.activeDateBadge.textContent = formatDescriptiveDate(localDateStr);
            }
            executeSearch(0, { fromDatesSet: true });
          }
        },
        eventContent: (arg) => {
          const item = arg.event.extendedProps.appointment;
          if (!item) return;

          const viewType = arg.view?.type || "timeGridWeek";
          const status = item.status || "PROGRAMADA";
          const meta = STATUS_META[status] || { icon: "○", label: status };
          const timeZone = branchTimeZones.get(item.branchId) || "America/Lima";
          const timeStr = formatTimeRange(item.startsAt, item.endsAt, timeZone);
          const typeLabel = formatAppointmentType(item.appointmentType);
          const statusSvg = getStatusLucideSvg(status);

          const durationMins = arg.event.extendedProps.durationMinutes || getAppointmentDurationMinutes(item.startsAt, item.endsAt);
          const isShort = durationMins < 45;

          const wrapper = document.createElement("div");
          wrapper.className = `pc-cal-event-inner pc-cal-view-${viewType} ${isShort ? "pc-cal-dur-short" : "pc-cal-dur-long"}`;

          const buildPatientAvatar = (sizeClass) => {
            const avatar = document.createElement("span");
            avatar.className = `pc-cal-avatar ${sizeClass}`;
            avatar.setAttribute("aria-hidden", "true");
            const initial = Array.from((item.patientName || "P").trim())[0]?.toLocaleUpperCase("es") || "P";
            avatar.textContent = initial;
            if (item.patientId) {
              applyDemoPatientPortrait(avatar, item.patientId);
            }
            return avatar;
          };

          // VISTA LISTA: tres zonas alineadas (horario, avatar + paciente/tipo, estado)
          if (isListView(viewType)) {
            const tooltipParts = [
              item.patientName || "Paciente",
              timeStr,
              meta.label,
              item.veterinarianFullName,
              item.branchName,
              item.reason
            ].filter(Boolean);
            wrapper.title = tooltipParts.join(" · ");
            wrapper.classList.add("pc-cal-view-listWeek");
            const timeEl = document.createElement("span");
            timeEl.className = "pc-cal-list-time";
            timeEl.textContent = timeStr;

            const mainEl = document.createElement("div");
            mainEl.className = "pc-cal-list-main";

            const avatar = buildPatientAvatar("pc-cal-avatar--list");

            const textGroup = document.createElement("div");
            textGroup.className = "pc-cal-list-patient-group";

            const patientName = document.createElement("strong");
            patientName.className = "pc-cal-list-patient";
            patientName.textContent = item.patientName || "Paciente";
            textGroup.append(patientName);

            const typeText = document.createElement("span");
            typeText.className = "pc-cal-list-type";
            typeText.textContent = typeLabel || tr("Consulta");
            textGroup.append(typeText);

            mainEl.append(avatar, textGroup);

            const statusContainer = document.createElement("div");
            statusContainer.className = "pc-cal-list-status";

            const statusBadge = document.createElement("span");
            statusBadge.className = `pc-cal-status-pill pc-status-${status.toLowerCase().replace(/_/g, "-")}`;
            statusBadge.innerHTML = `${statusSvg}<span>${tr(meta.label)}</span>`;
            statusContainer.append(statusBadge);

            wrapper.append(timeEl, mainEl, statusContainer);
            return { domNodes: [wrapper] };
          }

          // Vistas Día y Semana (timeGridDay / timeGridWeek): estructura unificada en 2-3 líneas
          const headerRow = document.createElement("div");
          headerRow.className = "pc-cal-event-header";

          const patientRow = document.createElement("div");
          patientRow.className = "pc-cal-event-patient";

          const avatar = buildPatientAvatar(isShort ? "pc-cal-avatar--sm" : "pc-cal-avatar--md");

          const patientName = document.createElement("span");
          patientName.className = "pc-cal-patient-name";
          patientName.textContent = item.patientName || "Paciente";
          patientRow.append(avatar, patientName);

          const statusBadge = document.createElement("span");
          statusBadge.className = `pc-cal-status-pill pc-status-${status.toLowerCase().replace(/_/g, "-")}`;
          statusBadge.setAttribute("aria-label", tr(meta.label));
          statusBadge.title = tr(meta.label);
          statusBadge.innerHTML = `${statusSvg}<span class="pc-cal-status-label">${tr(meta.label)}</span>`;

          headerRow.append(patientRow, statusBadge);

          const startTimeStr = formatTime(item.startsAt, timeZone) || timeStr;
          const timeRow = document.createElement("div");
          timeRow.className = "pc-cal-event-time";

          const rangeSpan = document.createElement("span");
          rangeSpan.className = "pc-cal-time-range";
          rangeSpan.textContent = timeStr;

          const startSpan = document.createElement("span");
          startSpan.className = "pc-cal-time-start";
          startSpan.textContent = startTimeStr;

          timeRow.append(rangeSpan, startSpan);

          wrapper.append(headerRow, timeRow);

          if (typeLabel) {
            const metaRow = document.createElement("div");
            metaRow.className = "pc-cal-event-meta";
            const typeBadge = document.createElement("span");
            typeBadge.className = "pc-cal-type-tag";
            typeBadge.textContent = typeLabel;
            metaRow.append(typeBadge);
            wrapper.append(metaRow);
          }

          return { domNodes: [wrapper] };
        },
        eventDidMount: (info) => {
          if (!info.el) return;
          const viewType = info.view?.type || "";
          if (viewType === "timeGridDay" || viewType === "timeGridWeek") {
            const applyBlockLayout = () => {
              if (!info.el.isConnected) return;
              const rect = info.el.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) return;
              info.el.classList.toggle("pc-cal-block--compact", rect.width < 148);
              info.el.classList.toggle("pc-cal-block--icon-status", rect.width < 158);
              info.el.classList.toggle("pc-cal-block--narrow-time", rect.width < 138);
              info.el.classList.toggle("pc-cal-block--hide-avatar", rect.width < 132 || rect.height < 40);
              info.el.classList.toggle("pc-cal-block--show-type", rect.height >= 58 && rect.width >= 115);
              info.el.classList.toggle("pc-cal-block--ultra-short", rect.height < 36);
            };
            applyBlockLayout();
            if (typeof requestAnimationFrame === "function") {
              requestAnimationFrame(applyBlockLayout);
            }
            if (typeof ResizeObserver === "function") {
              const observer = new ResizeObserver(applyBlockLayout);
              observer.observe(info.el);
              eventResizeObservers.set(info.el, observer);
            }
          }
          if (info.isMirror) return;
          const item = info.event?.extendedProps?.appointment;
          if (!isListView(viewType) && item) {
            const showHint = () => {
              if (calendarHint?.anchor === info.el) return;
              calendarHint?.close();

              const hint = document.createElement("div");
              hint.className = "pc-agenda-event-hint";
              hint.setAttribute("aria-hidden", "true");
              const name = document.createElement("strong");
              name.textContent = item.patientName || "Paciente";
              const details = document.createElement("span");
              details.textContent = [
                formatTimeRange(item.startsAt, item.endsAt, branchTimeZones.get(item.branchId) || "America/Lima"),
                tr(STATUS_META[item.status]?.label || item.status || "Programada")
              ].filter(Boolean).join(" · ");
              hint.append(name, details);
              document.body.append(hint);

              const anchor = info.el.getBoundingClientRect();
              const left = Math.min(anchor.left, document.documentElement.clientWidth - hint.offsetWidth - 8);
              const below = anchor.bottom + 6;
              const top = below + hint.offsetHeight <= document.documentElement.clientHeight - 8
                ? below
                : anchor.top - hint.offsetHeight - 6;
              hint.style.left = Math.max(8, left) + "px";
              hint.style.top = Math.max(8, top) + "px";

              const close = () => {
                hint.remove();
                window.removeEventListener("scroll", close, true);
                window.removeEventListener("resize", close);
                calendarHint = null;
              };
              calendarHint = { anchor: info.el, close };
              window.addEventListener("scroll", close, true);
              window.addEventListener("resize", close);
            };
            const hideHint = () => {
              if (calendarHint?.anchor === info.el) calendarHint.close();
            };
            info.el.addEventListener("pointerenter", (event) => {
              if (event.pointerType !== "touch") showHint();
            });
            info.el.addEventListener("pointerleave", hideHint);
            info.el.addEventListener("focus", showHint);
            info.el.addEventListener("blur", hideHint);
            info.el.addEventListener("keydown", (event) => {
              if (event.key === "Escape") hideHint();
            });
          }
          info.el.tabIndex = 0;
          info.el.setAttribute("role", "button");
          if (item) {
            const status = item.status || "PROGRAMADA";
            const meta = STATUS_META[status] || { label: status };
            const timeZone = branchTimeZones.get(item.branchId) || "America/Lima";
            const timeStr = formatTimeRange(item.startsAt, item.endsAt, timeZone);
            const labelParts = [item.patientName || "Paciente", timeStr, tr(meta.label)].filter(Boolean);
            info.el.setAttribute("aria-label", labelParts.join(" · "));
          }
          info.el.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              if (item) {
                showCalendarEventPopover(item, info.el);
              }
            }
          });
        },
        eventWillUnmount: ({ el }) => {
          if (calendarHint?.anchor === el) calendarHint.close();
          eventResizeObservers.get(el)?.disconnect();
          eventResizeObservers.delete(el);
        },
        eventClick: (info) => {
          calendarHint?.close();
          info.jsEvent.preventDefault();
          const item = info.event.extendedProps.appointment;
          if (item) {
            showCalendarEventPopover(item, info.el);
          }
        }
      });

      calendarInstance = cal;
      try {
        cal.render();
      } catch (renderErr) {
        console.error("FullCalendar cal.render failed:", renderErr);
      }
      return cal;
    } catch (err) {
      console.error("FullCalendar initCalendar failed:", err);
      calendarInstance = null;
      return null;
    }
  }

  function updateCalendarEvents(items, dateValue, emptyMessage = null) {
    if (typeof FullCalendar === "undefined" || !s?.calendar) return;
    try {
      const cal = initCalendar();
      if (!cal) return;

      if (emptyMessage && typeof cal.setOption === "function") {
        try { cal.setOption("noEventsContent", emptyMessage); } catch (_) {}
      }

      isSyncingDate = true;
      try {
        const parts = dateValue.split("-").map(Number);
        if (parts.length === 3) {
          cal.gotoDate(new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
        }
      } catch (_e) {}
      isSyncingDate = false;

      cal.removeAllEvents();
      for (const item of items) {
        if (!item?.id) continue;
        const timeZone = branchTimeZones.get(item.branchId) || "America/Lima";
        const localStartDate = formatLocalDateInZone(item.startsAt, timeZone);
        const localStartTime = formatTime(item.startsAt, timeZone);
        const localEndDate = formatLocalDateInZone(item.endsAt, timeZone);
        const localEndTime = formatTime(item.endsAt, timeZone);

        const startIso = `${localStartDate}T${localStartTime}:00`;
        const endIso = `${localEndDate}T${localEndTime}:00`;
        const status = (item.status || "PROGRAMADA").toUpperCase();
        const durationMins = getAppointmentDurationMinutes(item.startsAt, item.endsAt);
        const durClass = durationMins >= 45 ? "fc-event-dur-long" : "fc-event-dur-short";
        const isDraggable = canRescheduleAppointment(item);

        cal.addEvent({
          id: item.id,
          title: item.patientName || "Cita",
          start: startIso,
          end: endIso,
          startEditable: isDraggable,
          durationEditable: false,
          className: `fc-event-${status.toLowerCase().replace(/_/g, "-")} ${durClass}${isDraggable ? " fc-event-reschedulable" : ""}`,
          extendedProps: {
            appointment: item,
            durationMinutes: durationMins
          }
        });
      }

      // Trigger subtle entrance animation on the calendar
      if (s?.calendar) {
        s.calendar.classList.remove("pc-cal-animating");
        void s.calendar.offsetWidth;
        s.calendar.classList.add("pc-cal-animating");
      }

      setTimeout(() => {
        try { cal.updateSize(); } catch {}
      }, 10);
    } catch (calError) {
      console.error("FullCalendar updateCalendarEvents failed:", calError);
    } finally {
      isSyncingDate = false;
    }
  }

  function createPopoverDetailRow(iconSvg, label, value) {
    const row = document.createElement("div");
    row.className = "pc-popover-detail-row";
    const iconWrap = document.createElement("span");
    iconWrap.className = "pc-popover-detail-icon";
    iconWrap.setAttribute("aria-hidden", "true");
    iconWrap.innerHTML = iconSvg;
    const textWrap = document.createElement("div");
    textWrap.className = "pc-popover-detail-content";
    const labelSpan = document.createElement("span");
    labelSpan.className = "pc-popover-detail-label";
    labelSpan.textContent = label;
    const valueSpan = document.createElement("span");
    valueSpan.className = "pc-popover-detail-value";
    valueSpan.textContent = value;
    textWrap.append(labelSpan, valueSpan);
    row.append(iconWrap, textWrap);
    return row;
  }

  function showCalendarEventPopover(item, targetEl) {
    closeActionPopovers();
    const existingPopover = document.querySelector("#agenda-calendar-popover");
    if (existingPopover) {
      existingPopover.remove();
    }

    const popover = document.createElement("div");
    popover.id = "agenda-calendar-popover";
    popover.className = "pc-agenda-event-popover card";
    popover.setAttribute("popover", "auto");
    popover.setAttribute("role", "dialog");
    popover.setAttribute("aria-labelledby", "agenda-calendar-popover-title");

    const timeZone = branchTimeZones.get(item.branchId) || "America/Lima";
    const timeStr = formatTimeRange(item.startsAt, item.endsAt, timeZone);

    const header = document.createElement("div");
    header.className = "pc-popover-header";

    const headerMeta = document.createElement("div");
    headerMeta.className = "pc-popover-header-meta";

    const patientTitle = document.createElement("h4");
    patientTitle.id = "agenda-calendar-popover-title";
    patientTitle.className = "pc-popover-patient mb-0";
    patientTitle.textContent = item.patientName || "Paciente";

    const statusBadge = createStatusBadge(item.status);
    headerMeta.append(patientTitle, statusBadge);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn-close btn-close-sm pc-popover-close";
    closeBtn.setAttribute("aria-label", "Cerrar detalle de cita");
    const closeAndRestoreFocus = () => {
      try { popover.hidePopover(); } catch {}
      popover.remove();
      if (targetEl && typeof targetEl.focus === "function" && targetEl.isConnected) {
        targetEl.focus({ preventScroll: true });
      }
    };
    closeBtn.addEventListener("click", closeAndRestoreFocus);
    header.append(headerMeta, closeBtn);

    const body = document.createElement("div");
    body.className = "pc-popover-body";

    const detailsList = document.createElement("div");
    detailsList.className = "pc-popover-details";
    detailsList.append(
      createPopoverDetailRow(
        `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/></svg>`,
        "Tipo",
        formatAppointmentType(item.appointmentType)
      ),
      createPopoverDetailRow(
        `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
        "Horario",
        timeStr
      ),
      createPopoverDetailRow(
        `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
        "Veterinario",
        item.veterinarianFullName || "—"
      ),
      createPopoverDetailRow(
        `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`,
        "Sucursal",
        item.branchName || "—"
      )
    );

    const overdueNoteText = getOverdueStatusNote(item);
    let overdueNoteEl = null;
    if (overdueNoteText) {
      overdueNoteEl = document.createElement("div");
      overdueNoteEl.className = "pc-popover-status-note";
      overdueNoteEl.setAttribute("role", "note");
      overdueNoteEl.textContent = overdueNoteText;
    }

    const errorSlot = document.createElement("div");
    errorSlot.className = "pc-popover-error-slot";
    errorSlot.hidden = true;

    const actionsContainer = document.createElement("div");
    actionsContainer.className = "pc-popover-actions";

    const rawButtons = createStatusActionButtons(item);
    if (canReadPatient && item.patientId && typeof onViewPatientProfile === "function") {
      const profileBtn = document.createElement("button");
      profileBtn.type = "button";
      profileBtn.className = "btn btn-outline-secondary btn-sm";
      profileBtn.dataset.action = "view-appointment-patient";
      profileBtn.dataset.patientId = item.patientId;
      profileBtn.textContent = "Ver perfil clínico";
      rawButtons.push(profileBtn);
    }

    if (rawButtons.length > 0) {
      let primaryBtn = rawButtons.find((b) => b.dataset.action === "start-consultation")
        || rawButtons.find((b) => b.dataset.action === "change-appointment-status" && b.dataset.targetStatus !== "CANCELADA" && b.dataset.targetStatus !== "NO_ASISTIO")
        || ((isAppointmentFromPastBranchDay(item) || item.status === "NO_ASISTIO") ? rawButtons.find((b) => b.dataset.action === "reschedule-appointment") : null)
        || rawButtons.find((b) => b.dataset.action === "view-consultation")
        || null;
      const cancelBtn = rawButtons.find((b) => b.dataset.action === "cancel-appointment" || b.dataset.targetStatus === "CANCELADA") || null;
      const secondaryBtns = rawButtons.filter((b) => b !== primaryBtn && b !== cancelBtn);

      if (primaryBtn) {
        primaryBtn.className = "btn btn-sm pc-popover-btn-primary";
        actionsContainer.append(primaryBtn);
      }

      if (secondaryBtns.length > 0) {
        const secondaryGrid = document.createElement("div");
        secondaryGrid.className = "pc-popover-secondary-grid";
        for (const btn of secondaryBtns) {
          btn.className = "btn btn-sm pc-popover-btn-secondary";
          secondaryGrid.append(btn);
        }
        actionsContainer.append(secondaryGrid);
      }

      if (cancelBtn) {
        cancelBtn.className = "btn btn-sm pc-popover-btn-danger";
        actionsContainer.append(cancelBtn);
      }
    } else {
      const noActions = document.createElement("span");
      noActions.className = "text-muted small";
      noActions.textContent = "Sin acciones disponibles para este estado.";
      actionsContainer.append(noActions);
    }

    if (overdueNoteEl) {
      body.append(detailsList, overdueNoteEl, errorSlot, actionsContainer);
    } else {
      body.append(detailsList, errorSlot, actionsContainer);
    }
    popover.append(header, body);

    popover.addEventListener("click", (e) => {
      const clickedBtn = e.target.closest("button");
      const action = clickedBtn?.dataset?.action;
      if (
        clickedBtn
        && !clickedBtn.disabled
        && !clickedBtn.classList.contains("pc-popover-close")
        && action !== "change-appointment-status"
        && action !== "start-consultation"
        && action !== "view-consultation"
      ) {
        try { popover.hidePopover(); } catch {}
      }
    });

    popover.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeAndRestoreFocus();
      }
    });

    const outsideClick = new AbortController();
    popover.addEventListener("toggle", (event) => {
      if (event.newState === "closed") {
        outsideClick.abort();
        popover.remove();
      }
    });

    s.view.append(popover);
    try {
      popover.showPopover();
      const rect = targetEl.getBoundingClientRect();
      const isNarrow = window.innerWidth < 576;
      const popWidth = isNarrow ? Math.max(260, window.innerWidth - 24) : Math.min(340, window.innerWidth - 24);
      popover.style.width = `${popWidth}px`;
      const popRect = popover.getBoundingClientRect();
      const popHeight = popRect.height || 320;
      const left = isNarrow
        ? 12
        : Math.max(12, Math.min(rect.left, window.innerWidth - popWidth - 12));
      let top = rect.bottom + 8;
      if (top + popHeight > window.innerHeight - 12) {
        const flippedTop = rect.top - popHeight - 8;
        top = flippedTop >= 12 ? flippedTop : Math.max(12, window.innerHeight - popHeight - 12);
      }
      popover.style.left = `${left}px`;
      popover.style.top = `${top}px`;
      closeBtn.focus({ preventScroll: true });
      document.addEventListener("click", (event) => {
        if (!popover.contains(event.target)) {
          outsideClick.abort();
          popover.remove();
        }
      }, { capture: true, signal: outsideClick.signal });
    } catch (_e) {}
  }

  async function filterByStatus(status) {
    if (!s || !canRead) return false;
    if (status && !STATUS_META[status]) return false;
    activeStatusFilter = status || null;
    if (s.statusFilter) {
      s.statusFilter.value = activeStatusFilter || "";
    }
    if (s.view.hidden) return openAppointmentsView({ status: activeStatusFilter });
    if (!s.dateFilter.value) s.dateFilter.value = todayLocalIsoDate();
    return executeSearch(0);
  }

  // Resumen del conjunto filtrado; nunca se estiman totales a partir de una página.
  function renderOverview(response) {
    if (!s?.overview) return;

    let scheduledOutput = s.overview.querySelector('[data-agenda-count="scheduled"]');
    if (!scheduledOutput) {
      const totalPill = s.overview.querySelector('[data-agenda-count="total"]')?.closest('.pc-agenda-stat-pill');
      if (totalPill) {
        const scheduledPill = document.createElement("div");
        scheduledPill.className = "pc-agenda-stat-pill d-flex align-items-center gap-1.5";
        scheduledPill.innerHTML = `
          <span class="pc-metric-dot pc-dot-scheduled"></span>
          <span class="small text-secondary">Programadas:</span>
          <strong class="small fw-bold text-primary pc-data-mono" data-agenda-count="scheduled">—</strong>
        `;
        totalPill.after(scheduledPill);
      }
    }

    const counts = {
      total: response?.totalElements,
      scheduled: response?.scheduledCount,
      confirmed: response?.confirmedCount,
      waiting: response?.waitingCount,
      inAttention: response?.inAttentionCount,
      finished: response?.finishedCount,
      noShow: response?.noShowCount
    };
    for (const [key, value] of Object.entries(counts)) {
      const output = s.overview.querySelector('[data-agenda-count="' + key + '"]');
      if (!output) continue;
      const wasLoading = output.classList.contains("is-kpi-loading");
      const prevText = output.textContent;
      output.classList.remove("is-kpi-loading");
      const nextText = Number.isInteger(value) && value >= 0
        ? new Intl.NumberFormat(getLocale()).format(value)
        : '—';
      output.textContent = nextText;
      if ((wasLoading || prevText !== nextText) && nextText !== '—') {
        output.classList.remove("is-kpi-reveal");
        void output.offsetWidth;
        output.classList.add("is-kpi-reveal");
      } else {
        output.classList.remove("is-kpi-reveal");
      }
    }
    s.overview.setAttribute("aria-busy", "false");
  }

  function renderStatusIndicators(items, response) {
    if (!s?.indicators) return;
    s.indicators.replaceChildren();
    let programadas = 0;
    let confirmadas = 0;
    let enEspera = 0;
    let noAsistieron = 0;
    for (const item of items) {
      if (item.status === "PROGRAMADA") programadas += 1;
      else if (item.status === "CONFIRMADA") confirmadas += 1;
      else if (item.status === "EN_ESPERA") enEspera += 1;
      else if (item.status === "NO_ASISTIO") noAsistieron += 1;
    }
    const totalProgramadas = Number.isFinite(response?.scheduledCount) ? response.scheduledCount : programadas;
    const totalConfirmadas = Number.isFinite(response?.confirmedCount) ? response.confirmedCount : confirmadas;
    const totalEnEspera = Number.isFinite(response?.waitingCount) ? response.waitingCount : enEspera;
    const totalNoShow = Number.isFinite(response?.noShowCount) ? response.noShowCount : noAsistieron;
    const chips = [
      { key: "programadas", status: "PROGRAMADA", label: `Programadas: ${totalProgramadas}` },
      { key: "confirmadas", status: "CONFIRMADA", label: `Confirmadas: ${totalConfirmadas}` },
      { key: "en-espera", status: "EN_ESPERA", label: `En espera: ${totalEnEspera}` },
      { key: "no-show", status: "NO_ASISTIO", label: `No asistieron: ${totalNoShow}` }
    ];
    for (const chip of chips) {
      const span = document.createElement("span");
      span.className = "badge pc-filter-chip";
      span.dataset.indicator = chip.key;
      span.dataset.status = chip.status;
      span.textContent = chip.label;
      s.indicators.append(span);
    }
  }

  function isAppointmentFromPastBranchDay(item) {
    if (!item?.startsAt) return false;
    const timeZone = branchTimeZones.get(item.branchId) || "America/Lima";
    const apptLocalDate = formatLocalDateInZone(item.startsAt, timeZone);
    const branchTodayDate = formatLocalDateInZone(new Date().toISOString(), timeZone);
    return Boolean(apptLocalDate && branchTodayDate && apptLocalDate < branchTodayDate);
  }

  function isAppointmentOverdue(item) {
    return Boolean(item?.endsAt && Number.isFinite(Date.parse(item.endsAt)) && Date.parse(item.endsAt) <= Date.now());
  }

  function getOverdueStatusNote(item) {
    if (!item) return null;
    if (isAppointmentFromPastBranchDay(item)) {
      if (item.status === "PROGRAMADA" || item.status === "CONFIRMADA") {
        return "La fecha de esta cita ya pasó. Reprográmala para atender al paciente.";
      }
      if (item.status === "EN_ESPERA") {
        return "La fecha de esta cita ya pasó. Si la llegada se registró por error, corrígela antes de reprogramarla.";
      }
    }
    if (!isAppointmentOverdue(item)) return null;
    if (item.status === "PROGRAMADA" || item.status === "CONFIRMADA") {
      return "Horario vencido · Sin llegada registrada";
    }
    if (item.status === "EN_ESPERA") {
      return "Espera pendiente de resolver";
    }
    if (item.status === "EN_ATENCION") {
      return "Atención abierta";
    }
    return null;
  }

  function formatActionErrorMessage(error, fallbackMessage) {
    if (!(error instanceof ApiRequestError)) {
      return fallbackMessage;
    }
    if (error.message) return error.message;
    if (error.status === 403) return "No tienes permiso para realizar esta acción en la cita.";
    if (error.status === 409) return "La cita cambió de estado o tiene un conflicto de horario.";
    if (error.status === 400 || error.status === 422) return "La operación no es válida para el estado actual de la cita.";
    if (error.status === 415) return "No se pudo procesar la solicitud por formato no compatible.";
    return fallbackMessage;
  }

  function getAlertIconSvg(variant) {
    if (variant === "info" || variant === "primary") {
      return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';
    }
    if (variant === "warning") {
      return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
  }

  function renderAgendaAlert(container, {
    variant = "danger",
    message = "",
    fieldErrors = [],
    code = null,
    correlationId = null,
    actionButton = null,
    regularTypography = false
  } = {}) {
    if (!container) return null;
    container.replaceChildren();
    const alertBox = document.createElement("div");
    alertBox.className = regularTypography
      ? `alert alert-${variant} pc-action-inline-error py-2 px-3 mb-0`
      : `alert alert-${variant} pc-action-inline-error py-2 px-3 small mb-0`;
    alertBox.setAttribute("role", variant === "info" ? "note" : "alert");
    alertBox.setAttribute("aria-live", variant === "info" ? "polite" : "assertive");
    alertBox.tabIndex = -1;

    const row = document.createElement("div");
    row.className = "d-flex align-items-start gap-2";

    const iconWrap = document.createElement("span");
    iconWrap.className = "flex-shrink-0 mt-1";
    iconWrap.innerHTML = getAlertIconSvg(variant);

    const content = document.createElement("div");
    content.className = "min-w-0 flex-grow-1";

    const msgP = document.createElement("p");
    msgP.className = regularTypography ? "mb-0 fw-normal" : "mb-0 fw-semibold";
    msgP.textContent = message;
    content.append(msgP);

    if (Array.isArray(fieldErrors) && fieldErrors.length > 0) {
      const list = document.createElement("ul");
      list.className = "mb-0 mt-1 ps-3";
      for (const f of fieldErrors) {
        const li = document.createElement("li");
        li.textContent = f?.field ? `${f.field}: ${f.message}` : String(f?.message || f);
        list.append(li);
      }
      content.append(list);
    }

    if (actionButton?.label && typeof actionButton.onClick === "function") {
      const btnWrap = document.createElement("div");
      btnWrap.className = "mt-2";
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-outline-primary btn-sm";
      btn.textContent = actionButton.label;
      btn.addEventListener("click", actionButton.onClick);
      btnWrap.append(btn);
      content.append(btnWrap);
    }

    if (code || correlationId) {
      const details = document.createElement("details");
      details.className = "pc-action-error-details mt-1";
      const summary = document.createElement("summary");
      summary.textContent = "Detalles técnicos";
      details.append(summary);
      if (code) {
        const codeP = document.createElement("p");
        codeP.className = "pc-correlation-id mb-0 mt-1";
        codeP.textContent = `Código interno: ${code}`;
        details.append(codeP);
      }
      if (correlationId) {
        const corrP = document.createElement("p");
        corrP.className = "pc-correlation-id mb-0 mt-1";
        corrP.textContent = `ID de correlación: ${correlationId}`;
        details.append(corrP);
      }
      content.append(details);
    }

    row.append(iconWrap, content);
    alertBox.append(row);
    container.append(alertBox);
    container.hidden = false;
    return alertBox;
  }

  function showInlineActionError(error, fallbackMessage, triggerButton = null) {
    const popover = triggerButton?.closest?.("#agenda-calendar-popover")
      || document.querySelector("#agenda-calendar-popover");
    const slot = popover?.querySelector?.(".pc-popover-error-slot");
    const targetContainer = slot || s?.statusError;
    if (!targetContainer) return;

    const msgText = formatActionErrorMessage(error, fallbackMessage);
    const code = error instanceof ApiRequestError ? error.code : null;
    const corrId = error instanceof ApiRequestError ? error.correlationId : null;
    const alertBox = renderAgendaAlert(targetContainer, {
      variant: "danger",
      message: msgText,
      code,
      correlationId: corrId
    });
    alertBox?.focus?.({ preventScroll: true });
  }

  function getAvailableStatusActions(item) {
    if (!canUpdateStatus || isAppointmentFromPastBranchDay(item)) return [];
    let actions = [];
    if (item.status === "PROGRAMADA") {
      actions = [
        { label: "Confirmar", targetStatus: "CONFIRMADA", btnClass: "btn btn-outline-primary btn-sm" },
        { label: "Registrar llegada", targetStatus: "EN_ESPERA", btnClass: "btn btn-primary btn-sm" }
      ];
    } else if (item.status === "CONFIRMADA") {
      actions = [
        { label: "Registrar llegada", targetStatus: "EN_ESPERA", btnClass: "btn btn-primary btn-sm" }
      ];
    }
    if (actions.length > 0 && isAppointmentOverdue(item)) {
      actions.push({ label: "Marcar como no asistió", targetStatus: "NO_ASISTIO", btnClass: "btn btn-outline-dark btn-sm" });
    }
    return actions;
  }

  function createStatusActionButtons(item) {
    if (!item.id) return [];
    const isBusy = updatingAppointmentIds.has(item.id);
    const buttons = [];

    for (const action of getAvailableStatusActions(item)) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = action.btnClass;
      btn.dataset.action = "change-appointment-status";
      btn.dataset.appointmentId = item.id;
      btn.dataset.targetStatus = action.targetStatus;
      btn.disabled = isBusy;
      btn.textContent = action.label;
      buttons.push(btn);
    }

    const isPastBranchDay = isAppointmentFromPastBranchDay(item);

    if (
      canStartConsultation
      && (item.status === "EN_ATENCION" || (item.status === "EN_ESPERA" && !isPastBranchDay))
      && currentUserId
      && item.veterinarianId
      && currentUserId === item.veterinarianId
    ) {
      const isResuming = item.status === "EN_ATENCION";
      const startConsultationBtn = document.createElement("button");
      startConsultationBtn.type = "button";
      startConsultationBtn.className = isResuming ? "btn btn-outline-primary btn-sm" : "btn btn-success btn-sm";
      startConsultationBtn.dataset.action = "start-consultation";
      startConsultationBtn.dataset.appointmentId = item.id;
      startConsultationBtn.disabled = isBusy;
      startConsultationBtn.textContent = isResuming ? "Retomar consulta" : "Iniciar atención";
      buttons.push(startConsultationBtn);
    }

    if (canReadConsultation && item.status === "FINALIZADA") {
      const viewConsultationBtn = document.createElement("button");
      viewConsultationBtn.type = "button";
      viewConsultationBtn.className = "btn btn-outline-secondary btn-sm";
      viewConsultationBtn.dataset.action = "view-consultation";
      viewConsultationBtn.dataset.appointmentId = item.id;
      viewConsultationBtn.disabled = isBusy;
      viewConsultationBtn.textContent = "Ver consulta";
      buttons.push(viewConsultationBtn);
    }

    if (canUpdateStatus && item.status === "EN_ESPERA") {
      const correctArrivalBtn = document.createElement("button");
      correctArrivalBtn.type = "button";
      correctArrivalBtn.className = "btn btn-outline-warning btn-sm";
      correctArrivalBtn.dataset.action = "correct-arrival";
      correctArrivalBtn.dataset.appointmentId = item.id;
      correctArrivalBtn.disabled = isBusy;
      correctArrivalBtn.textContent = "Corregir registro de llegada";
      buttons.push(correctArrivalBtn);
    }

    if (canReschedule && (item.status === "PROGRAMADA" || item.status === "CONFIRMADA" || item.status === "NO_ASISTIO")) {
      const rescheduleBtn = document.createElement("button");
      rescheduleBtn.type = "button";
      rescheduleBtn.className = (isPastBranchDay || item.status === "NO_ASISTIO") ? "btn btn-primary btn-sm" : "btn btn-outline-secondary btn-sm";
      rescheduleBtn.dataset.action = "reschedule-appointment";
      rescheduleBtn.dataset.appointmentId = item.id;
      rescheduleBtn.disabled = isBusy;
      rescheduleBtn.textContent = (isPastBranchDay || item.status === "NO_ASISTIO") ? "Reprogramar cita" : "Reprogramar";
      buttons.push(rescheduleBtn);
    }

    if (canCancel && !isPastBranchDay && (item.status === "PROGRAMADA" || item.status === "CONFIRMADA" || item.status === "EN_ESPERA")) {
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "btn btn-outline-danger btn-sm";
      cancelBtn.dataset.action = "cancel-appointment";
      cancelBtn.dataset.appointmentId = item.id;
      cancelBtn.disabled = isBusy;
      cancelBtn.textContent = "Cancelar cita";
      buttons.push(cancelBtn);
    }

    return buttons;
  }

  function createActionDisclosure(item, buttons, variant) {
    const wrapper = document.createElement('div');
    wrapper.className = 'pc-agenda-action-disclosure';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'btn btn-outline-primary btn-sm pc-agenda-actions-toggle';
    trigger.textContent = 'Acciones ▾';
    trigger.setAttribute('aria-label', 'Acciones para ' + (item.patientName || 'la cita'));
    trigger.setAttribute('aria-expanded', 'false');
    const popup = document.createElement('div');
    popup.className = 'pc-agenda-action-menu';
    popup.id = 'agenda-actions-' + variant + '-' + item.id;
    popup.setAttribute('popover', 'auto');
    popup.setAttribute('role', 'group');
    popup.setAttribute('aria-label', 'Opciones de la cita de ' + (item.patientName || 'paciente'));
    trigger.setAttribute('popovertarget', popup.id);
    trigger.setAttribute('aria-controls', popup.id);
    popup.append(...buttons);
    popup.addEventListener('beforetoggle', event => {
      if (event.newState !== 'open') return;
      const rect = trigger.getBoundingClientRect();
      const viewport = document.defaultView;
      const width = Math.min(210, viewport.innerWidth - 24);
      const height = buttons.length * 43 + 18;
      popup.style.width = width + 'px';
      popup.style.left = Math.max(12, Math.min(rect.right - width, viewport.innerWidth - width - 12)) + 'px';
      popup.style.top = Math.max(12, rect.bottom + height + 8 <= viewport.innerHeight
        ? rect.bottom + 6 : rect.top - height - 6) + 'px';
    });
    popup.addEventListener('toggle', event => {
      trigger.setAttribute('aria-expanded', String(event.newState === 'open'));
      if (event.newState === 'open') buttons.find(button => !button.disabled)?.focus();
    });
    popup.addEventListener('click', event => {
      if (event.target.closest('button') && !event.target.closest('button').disabled) popup.hidePopover();
    });
    wrapper.append(trigger, popup);
    return wrapper;
  }

  function createTableRow(item) {
    const tr = document.createElement("tr");
    const timeZone = branchTimeZones.get(item.branchId) || "America/Lima";

    const tdTime = document.createElement("td");
    tdTime.className = "pc-data-mono fw-semibold text-nowrap";
    tdTime.textContent = formatTimeRange(item.startsAt, item.endsAt, timeZone);

    const tdPatient = document.createElement("td");
    const patientWrapper = document.createElement("div");
    patientWrapper.className = "d-flex flex-wrap align-items-center gap-2 pc-agenda-patient";
    const avatar = document.createElement("span");
    avatar.className = "pc-agenda-patient-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = Array.from(item.patientName || "Paciente")[0].toLocaleUpperCase("es");
    applyDemoPatientPortrait(avatar, item.patientId);
    patientWrapper.append(avatar);
    const patientSpan = document.createElement("span");
    patientSpan.className = "fw-semibold";
    patientSpan.textContent = item.patientName || "Paciente";
    patientWrapper.append(patientSpan);
    if (canReadPatient && item.patientId && typeof onViewPatientProfile === "function") {
      const profileBtn = document.createElement("button");
      profileBtn.type = "button";
      profileBtn.className = "btn btn-link btn-sm p-0 text-decoration-none";
      profileBtn.dataset.action = "view-appointment-patient";
      profileBtn.dataset.patientId = item.patientId;
      profileBtn.textContent = "Ver perfil";
      patientWrapper.append(profileBtn);
    }
    tdPatient.append(patientWrapper);

    const tdType = document.createElement("td");
    tdType.textContent = formatAppointmentType(item.appointmentType);

    const tdVet = document.createElement("td");
    tdVet.textContent = item.veterinarianFullName || "—";

    const tdBranch = document.createElement("td");
    tdBranch.textContent = item.branchName || "—";

    const tdStatus = document.createElement("td");
    tdStatus.append(createStatusBadge(item.status));

    const tdActions = document.createElement("td");
    tdActions.className = "text-end";
    const statusButtons = createStatusActionButtons(item);
    if (statusButtons.length > 0) {
      tdActions.append(createActionDisclosure(item, statusButtons, "table"));
    } else {
      tdActions.textContent = "—";
    }

    tr.append(tdTime, tdPatient, tdType, tdVet, tdBranch, tdStatus, tdActions);
    return tr;
  }

  function createMobileCard(item) {
    const card = document.createElement("article");
    card.className = "card pc-record-card";
    const body = document.createElement("div");
    body.className = "card-body p-3";
    const timeZone = branchTimeZones.get(item.branchId) || "America/Lima";

    const topRow = document.createElement("div");
    topRow.className = "d-flex justify-content-between align-items-start gap-2 mb-2";
    const timeSpan = document.createElement("span");
    timeSpan.className = "pc-data-mono fw-semibold";
    timeSpan.textContent = formatTimeRange(item.startsAt, item.endsAt, timeZone);
    topRow.append(timeSpan, createStatusBadge(item.status));

    const patientTitle = document.createElement("h3");
    patientTitle.className = "h6 fw-semibold mb-1";
    patientTitle.textContent = item.patientName || "Paciente";
    const mobileAvatar = document.createElement('span');
    mobileAvatar.className = 'pc-demo-patient-avatar';
    mobileAvatar.setAttribute('aria-hidden', 'true');
    if (applyDemoPatientPortrait(mobileAvatar, item.patientId)) patientTitle.prepend(mobileAvatar);

    const metaList = document.createElement("div");
    metaList.className = "small text-secondary d-grid gap-1";

    const typeLine = document.createElement("div");
    typeLine.textContent = `Tipo: ${formatAppointmentType(item.appointmentType)}`;

    const vetLine = document.createElement("div");
    vetLine.textContent = `Veterinario: ${item.veterinarianFullName || "—"}`;

    const branchLine = document.createElement("div");
    branchLine.textContent = `Sucursal: ${item.branchName || "—"}`;

    metaList.append(typeLine, vetLine, branchLine);
    body.append(topRow, patientTitle, metaList);

    const statusButtons = createStatusActionButtons(item);
    const hasProfileButton = canReadPatient && item.patientId && typeof onViewPatientProfile === "function";

    if (hasProfileButton || statusButtons.length > 0) {
      const actionsDiv = document.createElement("div");
      actionsDiv.className = "mt-2 pt-2 border-top d-flex flex-wrap justify-content-end gap-2";
      if (hasProfileButton) {
        const profileBtn = document.createElement("button");
        profileBtn.type = "button";
        profileBtn.className = "btn btn-outline-primary btn-sm";
        profileBtn.dataset.action = "view-appointment-patient";
        profileBtn.dataset.patientId = item.patientId;
        profileBtn.textContent = "Ver perfil clínico";
        actionsDiv.append(profileBtn);
      }
      if (statusButtons.length) actionsDiv.append(createActionDisclosure(item, statusButtons, "mobile"));
      body.append(actionsDiv);
    }

    card.append(body);
    return card;
  }

  function createStatusBadge(status) {
    const meta = STATUS_META[status] ?? {
      icon: "•",
      label: status || "Desconocido",
      badgeClass: "badge text-bg-secondary"
    };
    const span = document.createElement("span");
    span.className = `${meta.badgeClass} d-inline-flex align-items-center gap-1`;
    const iconPart = meta.icon ? `${meta.icon} ` : "";
    span.textContent = `${iconPart}${tr(meta.label)}`;
    return span;
  }

  async function handleDelegatedClick(event) {
    const viewConsultationButton = event.target?.closest?.("[data-action='view-consultation']");
    if (viewConsultationButton) {
      await handleViewConsultationClick(viewConsultationButton);
      return;
    }

    const startConsultationButton = event.target?.closest?.("[data-action='start-consultation']");
    if (startConsultationButton) {
      await handleStartConsultationClick(startConsultationButton);
      return;
    }

    const statusButton = event.target?.closest?.("[data-action='change-appointment-status']");
    if (statusButton) {
      await handleStatusChangeClick(statusButton);
      return;
    }

    const rescheduleButton = event.target?.closest?.("[data-action='reschedule-appointment']");
    if (rescheduleButton) {
      const appointmentId = rescheduleButton.dataset.appointmentId;
      const item = renderedItemsById.get(appointmentId);
      if (item) {
        await openRescheduleDialog(item);
      }
      return;
    }

    const cancelButton = event.target?.closest?.("[data-action='cancel-appointment']");
    if (cancelButton) {
      const appointmentId = cancelButton.dataset.appointmentId;
      const item = renderedItemsById.get(appointmentId);
      if (item) {
        openCancelDialog(item);
      }
      return;
    }

    const correctArrivalButton = event.target?.closest?.("[data-action='correct-arrival']");
    if (correctArrivalButton) {
      const appointmentId = correctArrivalButton.dataset.appointmentId;
      const item = renderedItemsById.get(appointmentId);
      if (item) {
        openCorrectArrivalDialog(item);
      }
      return;
    }

    const button = event.target?.closest?.("[data-action='view-appointment-patient']");
    if (!button || !canReadPatient || typeof onViewPatientProfile !== "function") return;
    const patientId = button.dataset.patientId;
    if (patientId) {
      s.view.hidden = true;
      onViewPatientProfile(patientId);
    }
  }

  function canRescheduleAppointment(item) {
    const status = String(item?.status || "").toUpperCase();
    return Boolean(
      canReschedule
      && item?.id
      && (status === "PROGRAMADA" || status === "CONFIRMADA" || status === "EN_ESPERA")
      && !updatingAppointmentIds.has(item.id)
      && !reschedulingAppointment
    );
  }

  async function openRescheduleDialog(item, dragOptions = null) {
    if (!r || !canReschedule || !item?.id) return;
    if (typeof pendingDragRevert === "function" && (!dragOptions || dragOptions.onRevert !== pendingDragRevert)) {
      const prevRevert = pendingDragRevert;
      pendingDragRevert = null;
      try { prevRevert(); } catch (_) {}
    }
    if (!optionsLoaded) {
      await loadOptions();
    }

    reschedulingAppointmentId = item.id;
    reschedulingFromNoShow = item.status === "NO_ASISTIO";
    pendingDragRevert = typeof dragOptions?.onRevert === "function" ? dragOptions.onRevert : null;
    clearRescheduleDialogMessages();
    r.form.reset();

    r.branchSelect.replaceChildren(createOption("", "Selecciona una sucursal"));
    for (const branch of branchesCatalog) {
      r.branchSelect.append(createOption(branch.id, branch.name));
    }
    if (item.branchId) {
      r.branchSelect.value = item.branchId;
    }
    handleRescheduleBranchChange();
    if (item.veterinarianId) {
      r.veterinarianSelect.value = item.veterinarianId;
    }

    const timeZone = branchTimeZones.get(item.branchId) || "America/Lima";
    const origDate = formatLocalDateInZone(item.startsAt, timeZone) || s?.dateFilter?.value || todayLocalIsoDate();
    const origStartTime = formatTime(item.startsAt, timeZone) || "09:00";
    const origEndTime = formatTime(item.endsAt, timeZone) || "09:30";

    const targetDate = dragOptions?.fromDrag && dragOptions.proposedDate ? dragOptions.proposedDate : origDate;
    const targetStartTime = dragOptions?.fromDrag && dragOptions.proposedStartTime ? dragOptions.proposedStartTime : origStartTime;
    const targetEndTime = dragOptions?.fromDrag && dragOptions.proposedEndTime ? dragOptions.proposedEndTime : origEndTime;

    r.dateInput.value = targetDate;
    r.startTimeInput.value = targetStartTime;
    r.endTimeInput.value = targetEndTime;

    if (r.summary) {
      const statusTransitionLabel = item.status === "CONFIRMADA"
        ? "Confirmada → pasará a Programada"
        : item.status === "NO_ASISTIO"
          ? "Nueva cita Programada desde No asistió"
          : item.status === "EN_ESPERA"
            ? "En espera"
            : "Programada";
      const baseSummary = `${item.patientName || "Paciente"} — ${formatAppointmentType(item.appointmentType)} (${statusTransitionLabel})`;
      if (dragOptions?.fromDrag) {
        r.summary.textContent = `${baseSummary}. Original: ${formatDescriptiveDate(origDate)} ${origStartTime}–${origEndTime} · Propuesto: ${formatDescriptiveDate(targetDate)} ${targetStartTime}–${targetEndTime} (${timeZone}).`;
      } else {
        r.summary.textContent = baseSummary;
      }
    }

    const blockedByWaitingArrival = item.status === "EN_ESPERA";
    setRescheduleFormDisabled(blockedByWaitingArrival);
    if (reschedulingFromNoShow && r.arrivalNotice) {
      renderAgendaAlert(r.arrivalNotice, {
        variant: "info",
        message: "Se creará una nueva cita. La original seguirá como «No asistió» en el historial.",
        regularTypography: true
      });
    } else if (blockedByWaitingArrival) {
      if (typeof pendingDragRevert === "function") {
        const revertFn = pendingDragRevert;
        pendingDragRevert = null;
        try { revertFn(); } catch (_) {}
      }
      if (r.arrivalNotice) {
        renderAgendaAlert(r.arrivalNotice, {
          variant: "warning",
          message: "Esta cita tiene una llegada registrada. Si fue un error, corrige la llegada antes de reprogramarla.",
          actionButton: canUpdateStatus
            ? {
                label: "Corregir registro de llegada",
                onClick: () => {
                  closeRescheduleDialog();
                  openCorrectArrivalDialog(item);
                }
              }
            : null
        });
      }
    }

    if (typeof r.dialog.showModal === "function") {
      if (!r.dialog.open) {
        r.dialog.showModal();
      }
    } else {
      r.dialog.setAttribute("open", "");
    }
  }

  function closeRescheduleDialog() {
    if (!r || reschedulingAppointment) return;
    reschedulingAppointmentId = null;
    reschedulingFromNoShow = false;
    if (typeof pendingDragRevert === "function") {
      const revertFn = pendingDragRevert;
      pendingDragRevert = null;
      try { revertFn(); } catch (_) {}
    }
    if (typeof r.dialog.close === "function" && r.dialog.open) {
      r.dialog.close();
    } else {
      r.dialog.removeAttribute("open");
    }
  }

  function handleRescheduleBranchChange() {
    if (!r) return;
    const branchId = r.branchSelect.value;
    const branch = branchesCatalog.find((b) => b.id === branchId);
    r.branchTimeZone.textContent = branch?.timeZone
      ? `Zona horaria: ${branch.timeZone}`
      : "Zona horaria: America/Lima";

    r.veterinarianSelect.replaceChildren(createOption("", "Selecciona un veterinario"));
    for (const vet of veterinariansCatalog) {
      const assignedIds = Array.isArray(vet.branchIds) ? vet.branchIds : [];
      if (!branchId || assignedIds.length === 0 || assignedIds.includes(branchId)) {
        r.veterinarianSelect.append(createOption(vet.id, vet.fullName));
      }
    }
  }

  function setRescheduleFormDisabled(disabled) {
    if (!r) return;
    r.branchSelect.disabled = disabled;
    r.veterinarianSelect.disabled = disabled;
    r.dateInput.disabled = disabled;
    r.startTimeInput.disabled = disabled;
    r.endTimeInput.disabled = disabled;
    r.saveButton.disabled = disabled;
  }

  function clearRescheduleDialogMessages() {
    if (!r) return;
    if (r.arrivalNotice) {
      r.arrivalNotice.hidden = true;
      r.arrivalNotice.replaceChildren();
    }
    r.errorAlert.hidden = true;
    r.errorAlert.replaceChildren();
    r.validationAlert.hidden = true;
    r.validationAlert.replaceChildren();
  }

  async function submitRescheduleAppointment() {
    if (!r || !canReschedule || reschedulingAppointment || !reschedulingAppointmentId) return;
    clearRescheduleDialogMessages();

    const branchId = r.branchSelect.value.trim();
    const veterinarianId = r.veterinarianSelect.value.trim();
    const dateVal = r.dateInput.value.trim();
    const startTimeVal = r.startTimeInput.value.trim();
    const endTimeVal = r.endTimeInput.value.trim();

    const errors = [];
    if (!branchId) errors.push("Selecciona una sucursal.");
    if (!veterinarianId) errors.push("Selecciona un veterinario asignado.");
    if (!isValidIsoDate(dateVal)) errors.push("Ingresa una fecha válida (YYYY-MM-DD).");
    if (!/^\d{2}:\d{2}$/.test(startTimeVal)) errors.push("Ingresa una hora de inicio válida (HH:mm).");
    if (!/^\d{2}:\d{2}$/.test(endTimeVal)) errors.push("Ingresa una hora de fin válida (HH:mm).");
    if (/^\d{2}:\d{2}$/.test(startTimeVal) && /^\d{2}:\d{2}$/.test(endTimeVal) && endTimeVal <= startTimeVal) {
      errors.push("La hora de fin debe ser posterior a la hora de inicio.");
    }

    if (errors.length > 0) {
      renderAgendaAlert(r.validationAlert, {
        variant: "warning",
        message: errors.join(" ")
      });
      return;
    }

    const appointmentId = reschedulingAppointmentId;
    const isFromNoShow = reschedulingFromNoShow;
    reschedulingAppointment = true;
    updatingAppointmentIds.add(appointmentId);
    r.saveButton.disabled = true;
    r.cancelButton.disabled = true;

    try {
      const endpoint = isFromNoShow
        ? `/api/v1/appointments/${appointmentId}/no-show-reschedule`
        : `/api/v1/appointments/${appointmentId}/schedule`;
      const method = isFromNoShow ? "POST" : "PUT";
      const updated = await client.requestJson(endpoint, {
        method,
        body: {
          branchId,
          veterinarianId,
          startsAtLocal: `${dateVal}T${startTimeVal}`,
          endsAtLocal: `${dateVal}T${endTimeVal}`
        }
      });

      reschedulingAppointment = false;
      updatingAppointmentIds.delete(appointmentId);
      pendingDragRevert = null;
      closeRescheduleDialog();

      if (s?.notice) {
        s.notice.hidden = true;
        s.notice.textContent = "";
      }
      showToast({
        variant: "success",
        message: isFromNoShow
          ? "Nueva cita Programada creada correctamente. La inasistencia original conserva su historial."
          : "Cita reprogramada correctamente",
        document
      });

      if (canRead) {
        await executeSearch(page);
      }
    } catch (error) {
      if (typeof pendingDragRevert === "function") {
        const revertFn = pendingDragRevert;
        pendingDragRevert = null;
        try { revertFn(); } catch (_) {}
      }
      const baseMessage = (error instanceof ApiRequestError && error.message)
        ? error.message
        : "No fue posible reprogramar la cita.";
      const code = error instanceof ApiRequestError ? error.code : null;
      const correlationId = error instanceof ApiRequestError ? error.correlationId : null;
      if (error instanceof ApiRequestError && error.status === 400) {
        renderAgendaAlert(r.validationAlert, {
          variant: "warning",
          message: baseMessage,
          fieldErrors: error.fieldErrors,
          code,
          correlationId
        });
      } else {
        renderAgendaAlert(r.errorAlert, {
          variant: "danger",
          message: baseMessage,
          code,
          correlationId
        });
      }
    } finally {
      reschedulingAppointment = false;
      updatingAppointmentIds.delete(appointmentId);
      r.saveButton.disabled = false;
      r.cancelButton.disabled = false;
    }
  }

  function openCancelDialog(item) {
    if (!c || !canCancel || !item?.id) return;
    cancellingAppointmentId = item.id;
    clearCancelDialogMessages();
    c.form.reset();
    if (c.reasonCounter) {
      c.reasonCounter.textContent = "0 / 500";
    }
    if (c.summary) {
      c.summary.textContent = `${item.patientName || "Paciente"} — ${formatAppointmentType(item.appointmentType)} (${item.veterinarianFullName || "Veterinario"})`;
    }
    if (typeof c.dialog.showModal === "function") {
      if (!c.dialog.open) {
        c.dialog.showModal();
      }
    } else {
      c.dialog.setAttribute("open", "");
    }
  }

  function closeCancelDialog() {
    if (!c || cancellingAppointment) return;
    cancellingAppointmentId = null;
    if (typeof c.dialog.close === "function" && c.dialog.open) {
      c.dialog.close();
    } else {
      c.dialog.removeAttribute("open");
    }
  }

  function clearCancelDialogMessages() {
    if (!c) return;
    c.errorAlert.hidden = true;
    c.errorAlert.replaceChildren();
    c.validationAlert.hidden = true;
    c.validationAlert.replaceChildren();
  }

  async function submitCancelAppointment() {
    if (!c || !canCancel || cancellingAppointment || !cancellingAppointmentId) return;
    clearCancelDialogMessages();

    const reason = c.reasonInput.value.trim();
    if (reason.length < 3 || reason.length > 500) {
      renderAgendaAlert(c.validationAlert, {
        variant: "warning",
        message: "El motivo de cancelación debe tener entre 3 y 500 caracteres."
      });
      return;
    }

    const appointmentId = cancellingAppointmentId;
    cancellingAppointment = true;
    updatingAppointmentIds.add(appointmentId);
    c.saveButton.disabled = true;
    c.cancelButton.disabled = true;

    try {
      await client.requestJson(`/api/v1/appointments/${appointmentId}/cancellation`, {
        method: "PUT",
        body: { reason }
      });

      cancellingAppointment = false;
      updatingAppointmentIds.delete(appointmentId);
      closeCancelDialog();

      if (s?.notice) {
        s.notice.hidden = true;
        s.notice.textContent = "";
      }
      showToast({
        variant: "success",
        message: "Cita cancelada correctamente y horario liberado.",
        document
      });

      if (canRead) {
        await executeSearch(page);
      }
    } catch (error) {
      const baseMessage = (error instanceof ApiRequestError && error.message)
        ? error.message
        : "No fue posible cancelar la cita.";
      const code = error instanceof ApiRequestError ? error.code : null;
      const correlationId = error instanceof ApiRequestError ? error.correlationId : null;
      if (error instanceof ApiRequestError && error.status === 400) {
        renderAgendaAlert(c.validationAlert, {
          variant: "warning",
          message: baseMessage,
          fieldErrors: error.fieldErrors,
          code,
          correlationId
        });
      } else {
        renderAgendaAlert(c.errorAlert, {
          variant: "danger",
          message: baseMessage,
          code,
          correlationId
        });
      }
    } finally {
      cancellingAppointment = false;
      updatingAppointmentIds.delete(appointmentId);
      c.saveButton.disabled = false;
      c.cancelButton.disabled = false;
    }
  }

  function openCorrectArrivalDialog(item) {
    if (!ca || !canUpdateStatus || !item?.id) return;
    correctingArrivalAppointmentId = item.id;
    clearCorrectArrivalDialogMessages();
    ca.form.reset();
    if (ca.reasonCounter) {
      ca.reasonCounter.textContent = "0 / 500";
    }
    if (ca.summary) {
      ca.summary.replaceChildren();
      const patientStrong = document.createElement("strong");
      patientStrong.className = "text-body fw-semibold";
      patientStrong.textContent = item.patientName || "Paciente";
      const metaText = document.createTextNode(
        ` · ${formatAppointmentType(item.appointmentType)} · ${item.veterinarianFullName || "Veterinario"}`
      );
      ca.summary.append(patientStrong, metaText);
    }
    if (ca.infoAlert) {
      renderAgendaAlert(ca.infoAlert, {
        variant: "info",
        message: "La cita volverá a su estado anterior. El registro de llegada quedará en el historial.",
        regularTypography: true
      });
    }
    if (typeof ca.dialog.showModal === "function") {
      if (!ca.dialog.open) {
        ca.dialog.showModal();
      }
    } else {
      ca.dialog.setAttribute("open", "");
    }
  }

  function closeCorrectArrivalDialog() {
    if (!ca || correctingArrival) return;
    correctingArrivalAppointmentId = null;
    if (typeof ca.dialog.close === "function" && ca.dialog.open) {
      ca.dialog.close();
    } else {
      ca.dialog.removeAttribute("open");
    }
  }

  function setCorrectArrivalReasonError(hasError) {
    if (!ca) return;
    if (hasError) {
      if (ca.reasonHelp) {
        ca.reasonHelp.textContent = "Escribe un motivo de entre 3 y 500 caracteres";
        ca.reasonHelp.classList.add("is-invalid-feedback");
      }
      ca.reasonInput?.setAttribute("aria-invalid", "true");
    } else {
      if (ca.reasonHelp) {
        ca.reasonHelp.textContent = "Mínimo 3 caracteres";
        ca.reasonHelp.classList.remove("is-invalid-feedback");
      }
      ca.reasonInput?.removeAttribute("aria-invalid");
    }
  }

  function clearCorrectArrivalDialogMessages() {
    if (!ca) return;
    setCorrectArrivalReasonError(false);
    ca.errorAlert.hidden = true;
    ca.errorAlert.replaceChildren();
    ca.validationAlert.hidden = true;
    ca.validationAlert.replaceChildren();
  }

  async function submitCorrectArrival() {
    if (!ca || !canUpdateStatus || correctingArrival || !correctingArrivalAppointmentId) return;
    clearCorrectArrivalDialogMessages();

    const reason = ca.reasonInput.value.trim();
    if (reason.length < 3 || reason.length > 500) {
      setCorrectArrivalReasonError(true);
      ca.reasonInput?.focus?.({ preventScroll: true });
      return;
    }

    const appointmentId = correctingArrivalAppointmentId;
    correctingArrival = true;
    updatingAppointmentIds.add(appointmentId);
    ca.saveButton.disabled = true;
    ca.cancelButton.disabled = true;

    try {
      const updated = await client.requestJson(`/api/v1/appointments/${appointmentId}/arrival-correction`, {
        method: "POST",
        body: { reason }
      });

      correctingArrival = false;
      updatingAppointmentIds.delete(appointmentId);
      closeCorrectArrivalDialog();

      if (s?.notice) {
        s.notice.hidden = true;
        s.notice.textContent = "";
      }
      const restoredLabel = STATUS_META[updated?.status]?.label || updated?.status || "previo";
      showToast({
        variant: "success",
        message: `Registro de llegada corregido. La cita volvió a estado ${restoredLabel}.`,
        document
      });

      if (canRead) {
        await executeSearch(page);
      }
    } catch (error) {
      const baseMessage = (error instanceof ApiRequestError && error.message)
        ? error.message
        : "No fue posible corregir el registro de llegada.";
      const code = error instanceof ApiRequestError ? error.code : null;
      const correlationId = error instanceof ApiRequestError ? error.correlationId : null;
      if (error instanceof ApiRequestError && error.status === 400) {
        renderAgendaAlert(ca.validationAlert, {
          variant: "warning",
          message: baseMessage,
          fieldErrors: error.fieldErrors,
          code,
          correlationId
        });
      } else {
        renderAgendaAlert(ca.errorAlert, {
          variant: "danger",
          message: baseMessage,
          code,
          correlationId
        });
      }
    } finally {
      correctingArrival = false;
      updatingAppointmentIds.delete(appointmentId);
      ca.saveButton.disabled = false;
      ca.cancelButton.disabled = false;
    }
  }

  async function handleStatusChangeClick(clickedButton) {
    if (!s || !canUpdateStatus) return;
    const appointmentId = clickedButton.dataset.appointmentId;
    const targetStatus = clickedButton.dataset.targetStatus;
    if (!appointmentId || !targetStatus || updatingAppointmentIds.has(appointmentId)) {
      return;
    }

    updatingAppointmentIds.add(appointmentId);
    if (s.notice) {
      s.notice.hidden = true;
    }
    if (s.statusError) {
      s.statusError.hidden = true;
      s.statusError.textContent = "";
    }

    const relatedButtons = Array.from(
      s.view.querySelectorAll(`[data-appointment-id="${appointmentId}"]`)
    );
    const originalLabels = new Map();
    for (const btn of relatedButtons) {
      originalLabels.set(btn, btn.textContent);
      btn.disabled = true;
      if (btn.dataset.action === "change-appointment-status" && btn.dataset.targetStatus === targetStatus) {
        btn.setAttribute("aria-busy", "true");
        btn.textContent = targetStatus === "CONFIRMADA"
          ? "Confirmando..."
          : targetStatus === "NO_ASISTIO" ? "Marcando inasistencia..." : "Registrando llegada...";
      }
    }

    try {
      await client.requestJson(`/api/v1/appointments/${appointmentId}/status`, {
        method: "PATCH",
        body: { status: targetStatus }
      });

      updatingAppointmentIds.delete(appointmentId);

      if (s.notice) {
        s.notice.hidden = true;
        s.notice.textContent = "";
      }
      showToast({
        variant: "success",
        message: targetStatus === "CONFIRMADA"
          ? "Cita confirmada correctamente."
          : targetStatus === "NO_ASISTIO" ? "Inasistencia registrada correctamente." : "Llegada registrada: paciente en espera.",
        document
      });

      if (canRead) {
        await executeSearch(page);
      }
      closeActionPopovers();
    } catch (error) {
      updatingAppointmentIds.delete(appointmentId);
      for (const [btn, label] of originalLabels.entries()) {
        btn.disabled = false;
        btn.removeAttribute("aria-busy");
        btn.textContent = label;
      }
      showInlineActionError(error, "No fue posible actualizar el estado de la cita.", clickedButton);
    } finally {
      updatingAppointmentIds.delete(appointmentId);
    }
  }

  async function handleViewConsultationClick(clickedButton) {
    if (!s || !canReadConsultation) return;
    const appointmentId = clickedButton.dataset.appointmentId;
    if (!appointmentId || updatingAppointmentIds.has(appointmentId)) {
      return;
    }

    updatingAppointmentIds.add(appointmentId);
    if (s.notice) {
      s.notice.hidden = true;
    }
    if (s.statusError) {
      s.statusError.hidden = true;
      s.statusError.textContent = "";
    }

    const relatedButtons = Array.from(
      s.view.querySelectorAll(`[data-appointment-id="${appointmentId}"]`)
    );
    const originalLabels = new Map();
    for (const btn of relatedButtons) {
      originalLabels.set(btn, btn.textContent);
      btn.disabled = true;
      if (btn.dataset.action === "view-consultation") {
        btn.setAttribute("aria-busy", "true");
        btn.textContent = "Abriendo consulta...";
      }
    }

    let consultation = null;
    try {
      consultation = await client.requestJson(`/api/v1/appointments/${appointmentId}/consultation`, {
        method: "GET"
      });
    } catch (error) {
      updatingAppointmentIds.delete(appointmentId);
      for (const [btn, label] of originalLabels.entries()) {
        btn.disabled = false;
        btn.removeAttribute("aria-busy");
        btn.textContent = label;
      }
      showInlineActionError(error, "No fue posible abrir la consulta.", clickedButton);
      return;
    } finally {
      updatingAppointmentIds.delete(appointmentId);
    }

    for (const [btn, label] of originalLabels.entries()) {
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      btn.textContent = label;
    }

    if (typeof onStartConsultation === "function" && consultation) {
      onStartConsultation(consultation);
    }
  }

  async function handleStartConsultationClick(clickedButton) {
    if (!s || !canStartConsultation) return;
    const appointmentId = clickedButton.dataset.appointmentId;
    if (!appointmentId || updatingAppointmentIds.has(appointmentId)) {
      return;
    }

    updatingAppointmentIds.add(appointmentId);
    if (s.notice) {
      s.notice.hidden = true;
    }
    if (s.statusError) {
      s.statusError.hidden = true;
      s.statusError.textContent = "";
    }

    const item = renderedItemsById.get(appointmentId);
    const isResuming = item?.status === "EN_ATENCION";
    const relatedButtons = Array.from(
      s.view.querySelectorAll(`[data-appointment-id="${appointmentId}"]`)
    );
    const originalLabels = new Map();
    for (const btn of relatedButtons) {
      originalLabels.set(btn, btn.textContent);
      btn.disabled = true;
      if (btn.dataset.action === "start-consultation") {
        btn.setAttribute("aria-busy", "true");
        btn.textContent = isResuming ? "Abriendo consulta..." : "Iniciando consulta...";
      }
    }

    let consultation = null;
    try {
      consultation = await client.requestJson(`/api/v1/appointments/${appointmentId}/consultation`, {
        method: "POST"
      });
    } catch (error) {
      updatingAppointmentIds.delete(appointmentId);
      for (const [btn, label] of originalLabels.entries()) {
        btn.disabled = false;
        btn.removeAttribute("aria-busy");
        btn.textContent = label;
      }
      showInlineActionError(
        error,
        isResuming ? "No fue posible abrir la consulta." : "No fue posible iniciar la consulta.",
        clickedButton
      );
      return;
    } finally {
      updatingAppointmentIds.delete(appointmentId);
    }

    if (s.notice) {
      s.notice.hidden = true;
      s.notice.textContent = "";
    }
    const patientLabel = consultation?.patientName || item?.patientName || "el paciente";
    showToast({
      variant: "info",
      message: isResuming
        ? `Consulta retomada para ${patientLabel}. Cita en atención.`
        : `Consulta en borrador iniciada para ${patientLabel}. Cita en atención.`,
      document
    });

    if (canRead) {
      try {
        const refreshed = await executeSearch(page, { throwOnError: true });
        if (!refreshed && s.statusError && s.statusError.hidden) {
          const detail = s.errorMessage?.textContent || "No fue posible actualizar la agenda de citas.";
          const actionText = isResuming ? "abrió" : "inició";
          s.statusError.textContent = `La consulta se ${actionText} correctamente, pero no se pudo actualizar la agenda: ${detail}`;
          s.statusError.hidden = false;
          s.statusError.focus({ preventScroll: true });
        }
      } catch (reloadError) {
        for (const [btn, label] of originalLabels.entries()) {
          btn.disabled = false;
          btn.removeAttribute("aria-busy");
          btn.textContent = label;
        }
        const reloadMessage = (reloadError instanceof ApiRequestError && reloadError.message)
          ? reloadError.message
          : (reloadError?.message || "No fue posible actualizar la agenda de citas.");
        const correlationSuffix = (reloadError instanceof ApiRequestError && reloadError.correlationId)
          ? ` (ID de correlación: ${reloadError.correlationId})`
          : "";
        if (s.statusError) {
          const actionText = isResuming ? "abrió" : "inició";
          s.statusError.textContent = `La consulta se ${actionText} correctamente, pero no se pudo actualizar la agenda: ${reloadMessage}${correlationSuffix}`;
          s.statusError.hidden = false;
          s.statusError.focus({ preventScroll: true });
        }
      }
    }

    if (typeof onStartConsultation === "function" && consultation) {
      onStartConsultation(consultation);
    }
  }

  function setViewState(activeState) {
    if (!s) return;
    if (s.overview) s.overview.hidden = !["results", "empty"].includes(activeState);
    s.initial.hidden = activeState !== "initial";
    s.loading.hidden = activeState !== "loading";
    s.validation.hidden = activeState !== "validation";
    s.forbidden.hidden = activeState !== "forbidden";
    s.error.hidden = activeState !== "error";
    s.empty.hidden = activeState !== "empty";
    s.results.hidden = activeState !== "results";
    if (activeState !== "results") {
      const emptyBanner = document.querySelector("#appointments-calendar-empty-banner");
      if (emptyBanner) emptyBanner.hidden = true;
    }
  }

  function createOption(value, label) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    return option;
  }
}

function formatAppointmentType(rawType) {
  if (!rawType) return "Consulta";
  return APPOINTMENT_TYPE_LABELS[rawType] || rawType.replaceAll("_", " ");
}

function getAppointmentDurationMinutes(startsAt, endsAt) {
  if (!startsAt || !endsAt) return 30;
  try {
    const startMs = new Date(startsAt).getTime();
    const endMs = new Date(endsAt).getTime();
    const diffMins = Math.round((endMs - startMs) / 60000);
    return Number.isFinite(diffMins) && diffMins > 0 ? diffMins : 30;
  } catch (_) {
    return 30;
  }
}

function formatTimeRange(startsAt, endsAt, timeZone) {
  const startText = formatTime(startsAt, timeZone);
  const endText = formatTime(endsAt, timeZone);
  return endText ? `${startText} – ${endText}` : startText;
}

function formatTime(isoInstant, timeZone) {
  if (!isoInstant) return "";
  try {
    const date = new Date(isoInstant);
    if (Number.isNaN(date.getTime())) return String(isoInstant);
    return new Intl.DateTimeFormat(getLocale(), {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: timeZone || "America/Lima"
    }).format(date);
  } catch {
    return String(isoInstant);
  }
}

function formatGridTime(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return "";
  const hours = String(dateObj.getHours()).padStart(2, "0");
  const minutes = String(dateObj.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function formatLocalDateInZone(isoInstant, timeZone) {
  if (!isoInstant) return "";
  try {
    const date = new Date(isoInstant);
    if (Number.isNaN(date.getTime())) return "";
    const parts = new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      timeZone: timeZone || "America/Lima"
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    return y && m && d ? `${y}-${m}-${d}` : "";
  } catch {
    return "";
  }
}

function todayLocalIsoDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split("-").map(Number);
  const candidate = new Date(Date.UTC(y, m - 1, d));
  return candidate.getUTCFullYear() === y
    && candidate.getUTCMonth() === m - 1
    && candidate.getUTCDate() === d;
}

function formatDescriptiveDate(isoDate) {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const parts = isoDate.split("-").map(Number);
  if (parts.length !== 3) return isoDate;
  const [year, month, day] = parts;
  const date = new Date(year, month - 1, day, 12, 0, 0);
  if (isNaN(date.getTime())) return isoDate;
  try {
    const formatted = new Intl.DateTimeFormat(getLocale(), {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric"
    }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch (_e) {
    return isoDate;
  }
}

function findElements(document) {
  const view = document.querySelector("#appointments-view");
  const navButton = document.querySelector("#appointments-nav-button");
  if (!view || !navButton) {
    return null;
  }
  return {
    home: document.querySelector("#dashboard-home"),
    view,
    navButton,
    backButton: document.querySelector("#appointments-back-button"),
    title: document.querySelector("#appointments-title"),
    todayQuickButton: document.querySelector("#appointment-today-quick-button"),
    activeDateBadge: document.querySelector("#appointments-active-date-badge"),
    newAppointmentViewButton: document.querySelector("#new-appointment-view-button"),
    notice: document.querySelector("#appointments-notice"),
    statusError: document.querySelector("#appointments-status-error"),
    searchForm: document.querySelector("#appointment-search-form"),
    dateFilter: document.querySelector("#appointment-date-filter"),
    branchFilter: document.querySelector("#appointment-branch-filter"),
    veterinarianFilter: document.querySelector("#appointment-veterinarian-filter"),
    statusFilter: document.querySelector("#appointment-status-filter"),
    directionFilter: document.querySelector("#appointment-direction-filter"),
    searchInput: document.querySelector("#appointment-patient-owner-search"),
    searchClearButton: document.querySelector("#appointment-patient-owner-clear"),
    listControls: document.querySelector("#appointments-list-controls"),
    listDayButton: document.querySelector("#appointments-list-day-btn"),
    listWeekButton: document.querySelector("#appointments-list-week-btn"),
    listMatches: document.querySelector("#appointments-list-matches"),
    submitButton: document.querySelector("#appointment-search-submit"),
    clearButton: document.querySelector("#appointment-search-clear"),
    validation: document.querySelector("#appointments-validation"),
    forbidden: document.querySelector("#appointments-forbidden"),
    error: document.querySelector("#appointments-error"),
    errorMessage: document.querySelector("#appointments-error-message"),
    retryButton: document.querySelector("#appointments-retry-button"),
    initial: document.querySelector("#appointments-initial-state"),
    loading: document.querySelector("#appointments-loading"),
    empty: document.querySelector("#appointments-empty"),
    results: document.querySelector("#appointments-results"),
    summary: document.querySelector("#appointments-summary"),
    indicators: document.querySelector("#appointments-status-indicators"),
    overview: document.querySelector("#appointments-overview"),
    rows: document.querySelector("#appointments-table-body"),
    cards: document.querySelector("#appointments-cards"),
    calendar: document.querySelector("#appointments-calendar"),
    paginationBar: document.querySelector(".pc-agenda-pagination-bar"),
    pagination: document.querySelector("#appointments-pagination"),
    previousButton: document.querySelector("#appointments-previous-page"),
    nextButton: document.querySelector("#appointments-next-page")
  };
}

function findDialogElements(document) {
  const dialog = document.querySelector("#appointment-editor-dialog");
  if (!dialog) {
    return null;
  }
  return {
    dialog,
    form: document.querySelector("#appointment-editor-form"),
    errorAlert: document.querySelector("#appointment-form-error"),
    validationAlert: document.querySelector("#appointment-form-validation"),
    patientSearchGroup: document.querySelector("#appointment-patient-search-group"),
    patientQuery: document.querySelector("#appointment-patient-query"),
    patientSearchButton: document.querySelector("#appointment-patient-search-btn"),
    patientSelect: document.querySelector("#appointment-patient-id"),
    branchSelect: document.querySelector("#appointment-branch-id"),
    branchTimeZone: document.querySelector("#appointment-branch-timezone"),
    veterinarianSelect: document.querySelector("#appointment-veterinarian-id"),
    dateInput: document.querySelector("#appointment-date"),
    startTimeInput: document.querySelector("#appointment-start-time"),
    endTimeInput: document.querySelector("#appointment-end-time"),
    typeSelect: document.querySelector("#appointment-type"),
    reasonInput: document.querySelector("#appointment-reason"),
    notesInput: document.querySelector("#appointment-notes"),
    cancelButton: document.querySelector("#cancel-appointment-button"),
    saveButton: document.querySelector("#save-appointment-button")
  };
}

function findRescheduleDialogElements(document) {
  const dialog = document.querySelector("#appointment-reschedule-dialog");
  if (!dialog) {
    return null;
  }
  const form = document.querySelector("#appointment-reschedule-form");
  const branchSelect = document.querySelector("#reschedule-branch-id, #appointment-reschedule-branch-id");
  const branchTimeZone = document.querySelector("#reschedule-branch-timezone, #appointment-reschedule-branch-timezone");
  const veterinarianSelect = document.querySelector("#reschedule-veterinarian-id, #appointment-reschedule-veterinarian-id");
  const dateInput = document.querySelector("#reschedule-date, #appointment-reschedule-date");
  const startTimeInput = document.querySelector("#reschedule-start-time, #appointment-reschedule-start-time");
  const endTimeInput = document.querySelector("#reschedule-end-time, #appointment-reschedule-end-time");
  const cancelButton = document.querySelector("#cancel-reschedule-button, #cancel-reschedule-appointment-button");
  const saveButton = document.querySelector("#save-reschedule-button, #save-reschedule-appointment-button");
  const summary = document.querySelector("#appointment-reschedule-summary");
  const arrivalNotice = document.querySelector("#appointment-reschedule-arrival-notice");
  const errorAlert = document.querySelector("#appointment-reschedule-error");
  const validationAlert = document.querySelector("#appointment-reschedule-validation");

  if (
    !form
    || !cancelButton
    || !saveButton
    || !branchSelect
    || !veterinarianSelect
    || !dateInput
    || !startTimeInput
    || !endTimeInput
  ) {
    return null;
  }

  return {
    dialog,
    form,
    summary,
    arrivalNotice,
    errorAlert,
    validationAlert,
    branchSelect,
    branchTimeZone,
    veterinarianSelect,
    dateInput,
    startTimeInput,
    endTimeInput,
    cancelButton,
    saveButton
  };
}

function findCancelDialogElements(document) {
  const dialog = document.querySelector("#appointment-cancel-dialog");
  if (!dialog) {
    return null;
  }
  return {
    dialog,
    form: document.querySelector("#appointment-cancel-form"),
    summary: document.querySelector("#appointment-cancel-summary"),
    errorAlert: document.querySelector("#appointment-cancel-error"),
    validationAlert: document.querySelector("#appointment-cancel-validation"),
    reasonInput: document.querySelector("#appointment-cancel-reason"),
    reasonCounter: document.querySelector("#appointment-cancel-reason-counter"),
    cancelButton: document.querySelector("#dismiss-cancel-appointment-button"),
    saveButton: document.querySelector("#confirm-cancel-appointment-button")
  };
}

function findCorrectArrivalDialogElements(document) {
  const dialog = document.querySelector("#appointment-correct-arrival-dialog");
  if (!dialog) {
    return null;
  }
  return {
    dialog,
    form: document.querySelector("#appointment-correct-arrival-form"),
    summary: document.querySelector("#appointment-correct-arrival-summary"),
    infoAlert: document.querySelector("#appointment-correct-arrival-info"),
    errorAlert: document.querySelector("#appointment-correct-arrival-error"),
    validationAlert: document.querySelector("#appointment-correct-arrival-validation"),
    reasonInput: document.querySelector("#appointment-correct-arrival-reason"),
    reasonHelp: document.querySelector("#appointment-correct-arrival-reason-help"),
    reasonCounter: document.querySelector("#appointment-correct-arrival-reason-counter"),
    cancelButton: document.querySelector("#dismiss-correct-arrival-button"),
    saveButton: document.querySelector("#confirm-correct-arrival-button")
  };
}
