import { applyDemoPatientPortrait } from "./demo-patient-portraits.js";
import { ApiRequestError } from "./api-client.js";
import { registerRemoteSelectSearch } from "./custom-controls.js";
import { createPreventiveCareController } from "./preventive-care-controller.js";
import { createProceduresController } from "./procedures-controller.js";
import { createTreatmentsController } from "./treatments-controller.js";
import { createClinicalNotesDocumentsController } from "./clinical-notes-documents-controller.js";
import { showToast } from "./notifications-toast.js";
import { getLocale } from "./i18n.js";

const PATIENT_CREATE = "PATIENT_CREATE";
const PATIENT_READ = "PATIENT_READ";
const PATIENT_UPDATE = "PATIENT_UPDATE";
const APPOINTMENT_CREATE = "APPOINTMENT_CREATE";
const CONSULTATION_READ = "CONSULTATION_READ";
const CONSULTATION_UPDATE = "CONSULTATION_UPDATE";

const ALLERGY_TYPE_LABELS = Object.freeze({
  MEDICAMENTO: "Medicamento",
  ALIMENTO: "Alimento",
  AMBIENTAL: "Ambiental",
  CONTACTO: "Contacto",
  OTRO: "Otro",
  DESCONOCIDO: "Desconocido"
});

const ALLERGY_SEVERITY_META = Object.freeze({
  SEVERA: { label: "Severa", badgeClass: "badge text-bg-danger" },
  MODERADA: { label: "Moderada", badgeClass: "badge text-bg-warning text-dark" },
  LEVE: { label: "Leve", badgeClass: "badge text-bg-info text-dark" },
  DESCONOCIDA: { label: "Desconocida / No evaluada", badgeClass: "badge text-bg-secondary" }
});

const ALLERGY_STATUS_META = Object.freeze({
  ACTIVA: { label: "Activa", badgeClass: "badge text-bg-danger-subtle text-danger-emphasis border border-danger-subtle" },
  RESUELTA: { label: "Resuelta", badgeClass: "badge text-bg-success-subtle text-success-emphasis border border-success-subtle" },
  DESCARTADA: { label: "Descartada", badgeClass: "badge text-bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle" }
});

const SPECIES_LABELS = Object.freeze({
  CANINO: "Canino",
  FELINO: "Felino",
  AVE: "Ave",
  EXOTICO: "Exótico",
  OTRO: "Otro"
});

const SEX_LABELS = Object.freeze({
  MACHO: "Macho",
  HEMBRA: "Hembra",
  NO_ESPECIFICADO: "No especificado"
});

const STATUS_META = Object.freeze({
  ACTIVO: { label: "Activo", badgeClass: "badge text-bg-success-subtle text-success-emphasis border border-success-subtle" },
  INACTIVO: { label: "Inactivo", badgeClass: "badge text-bg-secondary-subtle text-secondary-emphasis border border-secondary-subtle" },
  FALLECIDO: { label: "Fallecido", badgeClass: "badge text-bg-danger-subtle text-danger-emphasis border border-danger-subtle" }
});

const ALLOWED_SORT_FIELDS = new Set(["name", "species", "ownerName", "status", "createdAt"]);
const ALLOWED_SORT_DIRECTIONS = new Set(["asc", "desc"]);

export function createPatientsController({ document, client, onCreateAppointment = null, onViewConsultation = null, onProfileOpened = null, onProfileTabChanged = null, onDirectoryOpened = null }) {
  const e = elements(document);
  const s = searchElements(document);
  const p = profileElements(document);
  const preventiveCare = createPreventiveCareController({ document, client });
  const procedures = createProceduresController({ document, client });
  const treatments = createTreatmentsController({ document, client });
  const clinicalNotesDocs = createClinicalNotesDocumentsController({ document, client });
  let canCreate = false;
  let canRead = false;
  let canUpdate = false;
  let canCreateAppointment = false;
  let canReadAppointments = false;
  let canReadConsultations = false;
  let canReadVaccinations = false;
  let canReadDewormings = false;
  let canReadTreatments = false;
  let canReadProcedures = false;
  let canReadDocuments = false;
  let canReadNotes = false;
  let canManageAllergies = false;
  let activeProfileTab = "resumen";
  const loadedTabsByPatient = new Set();
  let currentAllergies = [];
  let editingAllergyId = null;
  let savingAllergy = false;
  let loading = false;
  let searching = false;
  let loadingProfile = false;
  let page = 0;
  let totalPages = 0;
  let currentSortBy = "name";
  let currentDirection = "asc";
  let activeProfileId = null;
  let currentProfile = null;
  let editingPatientId = null;
  let currentSessionId = 0;
  let activeProfileRequestId = 0;
  let activeSearchRequestId = 0;
  let historyPage = 0;
  let historyTotalPages = 0;
  let activeHistoryRequestId = 0;

  function isControllerActive() {
    return !document.__petcarePatientsController || document.__petcarePatientsController === instance;
  }

  p?.allergyAddButton?.addEventListener("click", () => {
    if (!isControllerActive() || !canManageAllergies || !activeProfileId) return;
    openAllergyDialog(null);
  });
  p?.allergiesRetry?.addEventListener("click", () => {
    if (!isControllerActive() || !activeProfileId) return;
    loadPatientAllergies(activeProfileId, activeProfileRequestId, currentSessionId);
  });
  p?.allergyDialogClose?.addEventListener("click", () => {
    if (isControllerActive()) closeAllergyDialog();
  });
  p?.allergyCancel?.addEventListener("click", () => {
    if (isControllerActive()) closeAllergyDialog();
  });
  p?.allergyNotes?.addEventListener("input", () => {
    if (p?.allergyNotesCounter) {
      p.allergyNotesCounter.textContent = `${p.allergyNotes.value.length} / 2000`;
    }
  });
  p?.allergyForm?.addEventListener("submit", (event) => {
    event.preventDefault();
    if (isControllerActive()) handleAllergySubmit();
  });

  e.open.addEventListener("click", () => { if (isControllerActive()) openCreateDialog(); });
  e.cancel.addEventListener("click", () => {
    if (!isControllerActive()) return;
    editingPatientId = null;
    e.dialog.close();
  });
  e.ownerSearch?.addEventListener("click", () => { if (isControllerActive()) findOwners(); });
  registerRemoteSelectSearch(e.ownerOptions, async (query) => {
    const result = await client.requestJson(`/api/v1/owners?${new URLSearchParams({ query, page: "0", size: "20", sortBy: "name", direction: "asc" })}`);
    const items = Array.isArray(result?.content) ? result.content : [];
    const mapped = items.map((owner) => {
      const fullName = `${owner.firstName || ""} ${owner.lastName || ""}`.trim();
      const initials = [owner.firstName, owner.lastName]
        .map((v) => Array.from((v || "").trim())[0] ?? "")
        .join("")
        .toUpperCase() || "PR";
      return {
        value: owner.id,
        label: owner.phone ? `${fullName} · ${owner.phone}` : fullName,
        title: fullName,
        subtitle: [owner.documentNumber, owner.phone].filter(Boolean).join(" · "),
        initials
      };
    });
    if (editingPatientId && currentProfile?.owner?.id && !mapped.some((o) => o.value === currentProfile.owner.id)) {
      const currentName = currentProfile.owner.fullName || "Propietario actual";
      mapped.unshift({
        value: currentProfile.owner.id,
        label: `${currentName}${currentProfile.owner.phone ? ` · ${currentProfile.owner.phone}` : ""} (actual)`,
        title: `${currentName} (actual)`,
        subtitle: currentProfile.owner.phone || "",
        initials: "PR"
      });
    }
    return mapped;
  });
  e.form.addEventListener("submit", (evt) => { if (isControllerActive()) save(evt); });

  if (s) {
    s.navButton.addEventListener("click", () => { if (isControllerActive()) openSearchView(); });
    s.backButton.addEventListener("click", () => { if (isControllerActive()) closeSearchView(); });
    s.newPatientViewButton?.addEventListener("click", () => { if (isControllerActive()) openCreateDialog(); });
    s.searchForm.addEventListener("submit", (evt) => { if (isControllerActive()) submitSearch(evt); });
    s.clearButton.addEventListener("click", () => { if (isControllerActive()) clearFilters(); });
    s.emptyClearButton?.addEventListener("click", () => { if (isControllerActive()) clearFilters(); });
    s.retryButton.addEventListener("click", () => { if (isControllerActive()) executeSearch(page); });
    s.previousButton.addEventListener("click", () => { if (isControllerActive()) executeSearch(page - 1); });
    s.nextButton.addEventListener("click", () => { if (isControllerActive()) executeSearch(page + 1); });
    s.sortButtons?.forEach((btn) => {
      btn.addEventListener("click", () => {
        if (isControllerActive()) {
          handleColumnSort(btn.dataset.sortField);
        }
      });
    });
    syncSortHeadersUI();
  }

  if (p) {
    p.backButton.addEventListener("click", () => { if (isControllerActive()) backToSearchResults(); });
    p.editButton?.addEventListener("click", () => { if (isControllerActive()) openEditPatientDialog(); });
    p.newAppointmentButton?.addEventListener("click", () => {
      if (!isControllerActive()) return;
      if (canCreateAppointment && currentProfile?.id && currentProfile?.status === "ACTIVO" && typeof onCreateAppointment === "function") {
        onCreateAppointment({
          id: currentProfile.id,
          name: currentProfile.name,
          ownerFullName: currentProfile.owner?.fullName || ""
        });
      }
    });
    p.historyEmptyAction?.addEventListener("click", () => {
      if (!isControllerActive()) return;
      p.newAppointmentButton?.click();
    });
    p.retryButton.addEventListener("click", () => {
      if (!isControllerActive()) return;
      if (activeProfileId) {
        openPatientProfile(activeProfileId);
      }
    });
    p.historyPrev?.addEventListener("click", () => {
      if (!isControllerActive()) return;
      if (activeProfileId && historyPage > 0) {
        loadPatientConsultations(activeProfileId, historyPage - 1, ++activeHistoryRequestId, currentSessionId);
      }
    });
    p.historyNext?.addEventListener("click", () => {
      if (!isControllerActive()) return;
      if (activeProfileId && historyPage < historyTotalPages - 1) {
        loadPatientConsultations(activeProfileId, historyPage + 1, ++activeHistoryRequestId, currentSessionId);
      }
    });
    p.historyRetry?.addEventListener("click", () => {
      if (!isControllerActive()) return;
      if (activeProfileId) {
        loadPatientConsultations(activeProfileId, historyPage, ++activeHistoryRequestId, currentSessionId);
      }
    });
    p.summaryGoHistory?.addEventListener("click", () => {
      if (!isControllerActive()) return;
      switchProfileTab("historia");
    });
    if (p.tabsContainer) {
      p.tabsContainer.addEventListener("click", (ev) => {
        if (!isControllerActive()) return;
        const btn = ev.target?.closest?.('[role="tab"][data-tab]');
        if (!btn || btn.hidden) return;
        switchProfileTab(btn.dataset.tab);
      });
      p.tabsContainer.addEventListener("keydown", (ev) => {
        if (!isControllerActive()) return;
        const tabs = Array.from(p.tabsContainer.querySelectorAll('[role="tab"][data-tab]')).filter((t) => !t.hidden);
        if (tabs.length === 0) return;
        const idx = tabs.indexOf(document.activeElement);
        if (idx === -1) return;
        let nextIdx = -1;
        if (ev.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
        else if (ev.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
        else if (ev.key === "Home") nextIdx = 0;
        else if (ev.key === "End") nextIdx = tabs.length - 1;
        if (nextIdx >= 0) {
          ev.preventDefault();
          const target = tabs[nextIdx];
          target.focus();
          switchProfileTab(target.dataset.tab);
        }
      });
    }

    if (p.tabSelectTrigger && p.tabSelectMenu) {
      p.tabSelectTrigger.addEventListener("click", () => {
        if (!isControllerActive() || p.tabSelect?.hidden) return;
        const expanded = p.tabSelectTrigger.getAttribute("aria-expanded") === "true";
        if (expanded) closeProfileTabSelect();
        else openProfileTabSelect();
      });
      p.tabSelectTrigger.addEventListener("keydown", (ev) => {
        if (!isControllerActive() || p.tabSelect?.hidden) return;
        if (p.tabSelectTrigger.getAttribute("aria-expanded") === "true") return;
        if (ev.key === "ArrowDown" || ev.key === "ArrowUp" || ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          openProfileTabSelect({ focusEdge: ev.key === "ArrowUp" ? "last" : "selected" });
        }
      });
      p.tabSelectMenu.addEventListener("click", (ev) => {
        if (!isControllerActive()) return;
        const opt = ev.target?.closest?.('[role="option"][data-tab]');
        if (!opt) return;
        switchProfileTab(opt.dataset.tab);
        closeProfileTabSelect({ restoreFocus: true });
      });
      p.tabSelectMenu.addEventListener("keydown", (ev) => {
        if (!isControllerActive()) return;
        const options = Array.from(p.tabSelectMenu.querySelectorAll('[role="option"][data-tab]'));
        if (options.length === 0) return;
        const idx = options.indexOf(document.activeElement);
        if (ev.key === "ArrowDown") {
          ev.preventDefault();
          options[(idx + 1) % options.length].focus();
        } else if (ev.key === "ArrowUp") {
          ev.preventDefault();
          options[(idx - 1 + options.length) % options.length].focus();
        } else if (ev.key === "Home") {
          ev.preventDefault();
          options[0].focus();
        } else if (ev.key === "End") {
          ev.preventDefault();
          options[options.length - 1].focus();
        } else if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          ev.stopPropagation();
          const opt = options[idx >= 0 ? idx : 0];
          if (opt) {
            const tabSlug = opt.dataset.tab;
            closeProfileTabSelect({ restoreFocus: true });
            switchProfileTab(tabSlug);
          }
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          closeProfileTabSelect({ restoreFocus: true });
        } else if (ev.key === "Tab") {
          closeProfileTabSelect();
        }
      });
      document.addEventListener("click", (ev) => {
        if (!p.tabSelect || p.tabSelect.hidden || p.tabSelectMenu.hidden) return;
        if (!p.tabSelect.contains(ev.target)) {
          closeProfileTabSelect();
        }
      });
    }

    if (typeof window !== "undefined" && p.tabsContainer && p.tabSelect) {
      window.addEventListener("resize", () => {
        if (isControllerActive()) syncProfileNavMode();
      });
      if (typeof window.ResizeObserver === "function" && p.navContainer) {
        const navObserver = new window.ResizeObserver(() => {
          if (isControllerActive()) syncProfileNavMode();
        });
        navObserver.observe(p.navContainer);
      }
    }
  }

  function closeProfileTabSelect({ restoreFocus = false } = {}) {
    if (!p?.tabSelectTrigger || !p?.tabSelectMenu) return;
    p.tabSelectMenu.hidden = true;
    p.tabSelectTrigger.setAttribute("aria-expanded", "false");
    if (restoreFocus && !p.tabSelect?.hidden) {
      const trigger = p.tabSelectTrigger;
      const focusTrigger = () => {
        if (trigger.isConnected && !p.tabSelect?.hidden) {
          trigger.focus({ preventScroll: true });
        }
      };
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(focusTrigger);
      } else {
        focusTrigger();
      }
    }
  }

  function openProfileTabSelect({ focusEdge = "selected" } = {}) {
    if (!p?.tabSelectTrigger || !p?.tabSelectMenu || p.tabSelect?.hidden) return;
    syncProfileTabSelect();
    p.tabSelectMenu.hidden = false;
    p.tabSelectTrigger.setAttribute("aria-expanded", "true");
    const options = Array.from(p.tabSelectMenu.querySelectorAll('[role="option"][data-tab]'));
    if (options.length === 0) return;
    let target = options.find((o) => o.dataset.tab === activeProfileTab) || options[0];
    if (focusEdge === "last") target = options[options.length - 1];
    target.focus({ preventScroll: true });
  }

  function syncProfileTabSelect() {
    if (!p?.tabsContainer || !p?.tabSelectMenu) return;
    const authorizedTabs = Array.from(p.tabsContainer.querySelectorAll('[role="tab"][data-tab]'))
      .filter((btn) => !btn.hidden);

    const activeBtn = authorizedTabs.find((btn) => btn.dataset.tab === activeProfileTab) || authorizedTabs[0];
    if (activeBtn) {
      const labelText = activeBtn.querySelector("span")?.textContent?.trim() || activeBtn.textContent.trim();
      if (p.tabSelectLabel) p.tabSelectLabel.textContent = labelText;
      if (p.tabSelectIcon) {
        const svg = activeBtn.querySelector("svg");
        p.tabSelectIcon.replaceChildren(...(svg ? [svg.cloneNode(true)] : []));
      }
    }

    p.tabSelectMenu.replaceChildren();
    for (const btn of authorizedTabs) {
      const slug = btn.dataset.tab;
      const isSelected = slug === activeProfileTab;
      const labelText = btn.querySelector("span")?.textContent?.trim() || btn.textContent.trim();
      const svg = btn.querySelector("svg");

      const li = document.createElement("li");
      li.className = "pc-profile-tab-option";
      li.setAttribute("role", "option");
      li.setAttribute("data-tab", slug);
      li.setAttribute("aria-selected", String(isSelected));
      li.setAttribute("tabindex", isSelected ? "0" : "-1");

      const lead = document.createElement("span");
      lead.className = "pc-profile-tab-option-lead";
      if (svg) lead.append(svg.cloneNode(true));
      const textSpan = document.createElement("span");
      textSpan.textContent = labelText;
      lead.append(textSpan);

      const check = document.createElement("span");
      check.className = "pc-profile-tab-option-check";
      check.setAttribute("aria-hidden", "true");
      check.textContent = isSelected ? "✓" : "";

      li.append(lead, check);
      p.tabSelectMenu.append(li);
    }
  }

  function syncProfileNavMode() {
    if (!p?.tabsContainer || !p?.tabSelect) return;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
    let useSelect = vw > 0 && vw <= 1120;
    if (!useSelect && p.navContainer && p.navContainer.clientWidth > 0) {
      const wasHidden = p.tabsContainer.hidden;
      if (wasHidden) p.tabsContainer.hidden = false;
      useSelect = p.tabsContainer.scrollWidth > p.navContainer.clientWidth + 2;
      if (wasHidden) p.tabsContainer.hidden = true;
    }
    closeProfileTabSelect();
    p.tabsContainer.hidden = useSelect;
    p.tabSelect.hidden = !useSelect;
    syncProfileTabSelect();
  }

  function isProfileTabAuthorized(tabSlug) {
    switch (tabSlug) {
      case "resumen": return true;
      case "historia": return canReadConsultations;
      case "vacunas": return canReadVaccinations;
      case "desparasitacion": return canReadDewormings;
      case "tratamientos": return canReadTreatments;
      case "procedimientos": return canReadProcedures;
      case "documentos": return canReadDocuments;
      case "notas": return canReadNotes;
      default: return false;
    }
  }

  function syncProfileTabPermissions() {
    if (!p?.tabsContainer) return;
    for (const btn of p.tabsContainer.querySelectorAll('[role="tab"][data-tab]')) {
      btn.hidden = !isProfileTabAuthorized(btn.dataset.tab);
    }
    syncProfileTabSelect();
  }

  function switchProfileTab(tabSlug, { syncRoute = true } = {}) {
    if (!p?.tabsContainer) return;
    const target = isProfileTabAuthorized(tabSlug) ? tabSlug : "resumen";
    activeProfileTab = target;
    for (const btn of p.tabsContainer.querySelectorAll('[role="tab"][data-tab]')) {
      const active = btn.dataset.tab === target;
      btn.setAttribute("aria-selected", String(active));
      btn.setAttribute("tabindex", active ? "0" : "-1");
      const panelId = btn.getAttribute("aria-controls");
      const panel = panelId ? document.querySelector(`#${panelId}`) : null;
      if (panel) panel.hidden = !active;
    }
    syncProfileTabSelect();
    loadProfileTabIfNeeded(target);
    if (syncRoute && activeProfileId) {
      onProfileTabChanged?.(activeProfileId, target);
    }
  }

  function loadProfileTabIfNeeded(tabSlug) {
    if (!activeProfileId || !currentProfile) return;
    const key = `${activeProfileId}:${tabSlug}`;
    if (loadedTabsByPatient.has(key)) return;
    loadedTabsByPatient.add(key);
    switch (tabSlug) {
      case "vacunas":
        preventiveCare.ensureVaccinationsLoaded?.();
        break;
      case "desparasitacion":
        preventiveCare.ensureDewormingsLoaded?.();
        break;
      case "tratamientos":
        treatments.ensureLoaded?.();
        break;
      case "procedimientos":
        procedures.ensureLoaded?.();
        break;
      case "documentos":
        clinicalNotesDocs.ensureDocumentsLoaded?.();
        break;
      case "notas":
        clinicalNotesDocs.ensureNotesLoaded?.();
        break;
    }
  }

  function setSummaryConsultationsEmptyMessage(message) {
    if (!p?.summaryConsultationsEmpty) return;
    const textEl = p.summaryConsultationsEmpty.querySelector(".pc-summary-empty-inline-text");
    if (textEl) {
      textEl.textContent = message;
    } else {
      p.summaryConsultationsEmpty.textContent = message;
    }
    p.summaryConsultationsEmpty.hidden = false;
  }

  function resetSummaryDashboard() {
    if (!p?.summaryKpiWeight) return;
    p.summaryKpiWeight.textContent = "—";
    if (p.summaryKpiWeightMeta) p.summaryKpiWeightMeta.textContent = "Consultando mediciones…";
    if (p.summaryKpiVitals) p.summaryKpiVitals.textContent = "—";
    if (p.summaryKpiVitalsMeta) p.summaryKpiVitalsMeta.textContent = "Consultando mediciones…";
    if (p.summaryWeightStrip) p.summaryWeightStrip.hidden = true;
    if (p.summaryWeightDelta) {
      p.summaryWeightDelta.textContent = "";
      p.summaryWeightDelta.hidden = true;
    }
    if (p.summaryVitalsRow) p.summaryVitalsRow.hidden = true;
    if (p.summaryVitalsDetails) {
      p.summaryVitalsDetails.open = false;
      p.summaryVitalsDetails.hidden = true;
    }
    if (p.summaryKpiAppointment) p.summaryKpiAppointment.textContent = "—";
    if (p.summaryKpiAppointmentMeta) p.summaryKpiAppointmentMeta.textContent = "Consultando Agenda…";
    if (p.summaryKpiControl) p.summaryKpiControl.textContent = "—";
    if (p.summaryKpiControlMeta) p.summaryKpiControlMeta.textContent = "Consultando controles…";
    if (p.summaryWeightBadge) p.summaryWeightBadge.hidden = true;
    if (p.summaryWeightEmpty) {
      p.summaryWeightEmpty.textContent = "Consultando mediciones registradas de peso o signos vitales…";
      p.summaryWeightEmpty.hidden = false;
    }
    if (p.summaryWeightChart) {
      p.summaryWeightChart.replaceChildren();
      p.summaryWeightChart.hidden = true;
    }
    if (p.summaryVitalsList) {
      p.summaryVitalsList.replaceChildren();
    }
    if (p.summaryConsultationsEmpty) {
      setSummaryConsultationsEmptyMessage("Consultando historial de consultas…");
    }
    if (p.summaryConsultationsList) {
      p.summaryConsultationsList.replaceChildren();
      p.summaryConsultationsList.hidden = true;
    }
    if (p.summaryAppointmentsEmpty) {
      p.summaryAppointmentsEmpty.textContent = "Consultando citas en Agenda…";
      p.summaryAppointmentsEmpty.hidden = false;
    }
    if (p.summaryAppointmentsList) {
      p.summaryAppointmentsList.replaceChildren();
      p.summaryAppointmentsList.hidden = true;
    }
    if (p.summaryControlsEmpty) {
      p.summaryControlsEmpty.textContent = "Consultando controles previstos…";
      p.summaryControlsEmpty.hidden = false;
    }
    if (p.summaryControlsList) {
      p.summaryControlsList.replaceChildren();
      p.summaryControlsList.hidden = true;
    }
    if (p.summaryAgendaEmpty) {
      p.summaryAgendaEmpty.textContent = "Consultando citas y controles…";
      p.summaryAgendaEmpty.hidden = Boolean(p.summaryAppointmentsList);
    }
    if (p.summaryAgendaList) {
      p.summaryAgendaList.replaceChildren();
      p.summaryAgendaList.hidden = true;
    }
  }

  function renderSummaryConsultationsError() {
    if (!p?.summaryKpiWeight) return;
    p.summaryKpiWeight.textContent = "Error";
    if (p.summaryKpiWeightMeta) p.summaryKpiWeightMeta.textContent = "No fue posible consultar mediciones";
    if (p.summaryKpiVitals) p.summaryKpiVitals.textContent = "Error";
    if (p.summaryKpiVitalsMeta) p.summaryKpiVitalsMeta.textContent = "No fue posible consultar signos vitales";
    if (p.summaryWeightStrip) p.summaryWeightStrip.hidden = true;
    if (p.summaryVitalsRow) p.summaryVitalsRow.hidden = true;
    if (p.summaryVitalsDetails) p.summaryVitalsDetails.hidden = true;
    if (p.summaryWeightEmpty) {
      p.summaryWeightEmpty.textContent = "No fue posible consultar las mediciones clínicas del paciente.";
      p.summaryWeightEmpty.hidden = false;
    }
    if (p.summaryConsultationsEmpty) {
      setSummaryConsultationsEmptyMessage("No fue posible consultar las últimas consultas.");
    }
  }

  function renderSummaryNoConsultationPermission() {
    if (!p?.summaryWeightEmpty) return;
    p.summaryKpiWeight.textContent = "Sin permiso";
    if (p.summaryKpiVitals) p.summaryKpiVitals.textContent = "Sin permiso";
    if (p.summaryWeightStrip) p.summaryWeightStrip.hidden = true;
    if (p.summaryVitalsRow) p.summaryVitalsRow.hidden = true;
    if (p.summaryVitalsDetails) p.summaryVitalsDetails.hidden = true;
    p.summaryWeightEmpty.textContent = "Sin permiso para consultar signos vitales ni consultas (CONSULTATION_READ).";
    p.summaryWeightEmpty.hidden = false;
    if (p.summaryKpiWeightMeta) p.summaryKpiWeightMeta.textContent = "Requiere CONSULTATION_READ";
    if (p.summaryKpiVitalsMeta) p.summaryKpiVitalsMeta.textContent = "Requiere CONSULTATION_READ";
    if (p.summaryConsultationsEmpty) {
      setSummaryConsultationsEmptyMessage("Sin permiso para consultar historial de consultas (CONSULTATION_READ).");
    }
  }

  function formatChartAxisDateTime(isoString, includeTime) {
    if (!isoString) return "";
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return formatDateSpanish(isoString);
    if (includeTime) {
      const dayMonth = d.toLocaleDateString(getLocale(), { day: "numeric", month: "short" });
      const time = d.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit", hour12: false });
      return `${dayMonth} · ${time}`;
    }
    return d.toLocaleDateString(getLocale(), { day: "numeric", month: "short", year: "numeric" });
  }

  function renderSummaryConsultationsAndVitals(consultations) {
    if (!p?.summaryKpiWeight) return;
    const list = Array.isArray(consultations) ? consultations : [];
    const datedVitals = list
      .filter((c) => c?.vitalSigns && (c.vitalSigns.weightKg != null || c.vitalSigns.temperatureCelsius != null || c.vitalSigns.heartRateBpm != null || c.vitalSigns.respiratoryRateBpm != null))
      .map((c) => ({
        date: c.startedAt || c.finalizedAt || c.createdAt || "",
        weightKg: c.vitalSigns.weightKg != null ? Number(c.vitalSigns.weightKg) : null,
        temp: c.vitalSigns.temperatureCelsius != null ? Number(c.vitalSigns.temperatureCelsius) : null,
        hr: c.vitalSigns.heartRateBpm != null ? Number(c.vitalSigns.heartRateBpm) : null,
        rr: c.vitalSigns.respiratoryRateBpm != null ? Number(c.vitalSigns.respiratoryRateBpm) : null
      }));

    const weightPoints = datedVitals
      .filter((v) => v.weightKg !== null && !Number.isNaN(v.weightKg) && v.date)
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date));

    if (p.summaryWeightBadge) {
      const count = datedVitals.length;
      p.summaryWeightBadge.textContent = `${count} ${count === 1 ? "medición" : "mediciones"}`;
      p.summaryWeightBadge.hidden = count === 0;
    }

    if (datedVitals.length === 0) {
      p.summaryKpiWeight.textContent = "—";
      if (p.summaryKpiWeightMeta) p.summaryKpiWeightMeta.textContent = "Sin mediciones";
      p.summaryKpiVitals.textContent = "—";
      if (p.summaryKpiVitalsMeta) p.summaryKpiVitalsMeta.textContent = "Sin mediciones";
      if (p.summaryWeightEmpty) {
        p.summaryWeightEmpty.textContent = "Sin mediciones registradas de peso o signos vitales.";
        p.summaryWeightEmpty.hidden = false;
      }
      if (p.summaryWeightChart) p.summaryWeightChart.hidden = true;
      if (p.summaryWeightStrip) p.summaryWeightStrip.hidden = true;
      if (p.summaryWeightDelta) p.summaryWeightDelta.hidden = true;
      if (p.summaryVitalsRow) p.summaryVitalsRow.hidden = true;
      if (p.summaryVitalsDetails) p.summaryVitalsDetails.hidden = true;
    } else {
      if (p.summaryWeightEmpty) p.summaryWeightEmpty.hidden = true;

      if (weightPoints.length > 0) {
        const latestW = weightPoints[weightPoints.length - 1];
        p.summaryKpiWeight.textContent = `${latestW.weightKg} kg`;
        if (p.summaryKpiWeightMeta) {
          p.summaryKpiWeightMeta.textContent = weightPoints.length === 1
            ? `${formatDateSpanish(latestW.date)} · Medición única`
            : formatDateSpanish(latestW.date);
        }
        if (p.summaryWeightStrip) p.summaryWeightStrip.hidden = false;
        if (p.summaryWeightDelta) {
          if (weightPoints.length >= 2) {
            const prevW = weightPoints[weightPoints.length - 2];
            const diff = Math.round((latestW.weightKg - prevW.weightKg) * 100) / 100;
            const sign = diff > 0 ? "+" : "";
            const formattedDiff = String(diff).replace(".", ",");
            p.summaryWeightDelta.textContent = `${sign}${formattedDiff} kg vs. anterior`;
            p.summaryWeightDelta.hidden = false;
          } else {
            p.summaryWeightDelta.textContent = "";
            p.summaryWeightDelta.hidden = true;
          }
        }
      } else {
        if (p.summaryWeightStrip) p.summaryWeightStrip.hidden = true;
      }

      if (p.summaryWeightChart) {
        if (weightPoints.length >= 2) {
          p.summaryWeightChart.replaceChildren(buildWeightSvgChart(weightPoints));
          p.summaryWeightChart.hidden = false;
        } else {
          p.summaryWeightChart.replaceChildren();
          p.summaryWeightChart.hidden = true;
        }
      }

      const latest = datedVitals[0];
      const vitalPairs = [
        { label: "Temperatura", value: latest.temp !== null ? `${latest.temp} °C` : "—" },
        { label: "Frec. cardíaca", value: latest.hr !== null ? `${latest.hr} lpm` : "—" },
        { label: "Frec. respiratoria", value: latest.rr !== null ? `${latest.rr} rpm` : "—" }
      ];
      const hasAnyVital = latest.temp !== null || latest.hr !== null || latest.rr !== null;

      if (p.summaryKpiVitals) {
        p.summaryKpiVitals.replaceChildren();
        if (hasAnyVital) {
          for (const vp of vitalPairs) {
            const chip = document.createElement("div");
            chip.className = "pc-vital-chip";
            const lbl = document.createElement("span");
            lbl.className = "pc-vital-chip-label";
            lbl.textContent = vp.label;
            const val = document.createElement("span");
            val.className = "pc-vital-chip-value";
            val.textContent = vp.value;
            chip.append(lbl, val);
            p.summaryKpiVitals.append(chip);
          }
          if (p.summaryKpiVitalsMeta) p.summaryKpiVitalsMeta.textContent = formatDateSpanish(latest.date);
          if (p.summaryVitalsRow) p.summaryVitalsRow.hidden = false;
        } else {
          if (p.summaryVitalsRow) p.summaryVitalsRow.hidden = true;
        }
      }

      if (p.summaryVitalsList && p.summaryVitalsDetails) {
        p.summaryVitalsList.replaceChildren();
        if (datedVitals.length >= 2) {
          for (const v of datedVitals) {
            const row = document.createElement("div");
            row.className = "border rounded-3 px-3 py-2 bg-body-tertiary small d-flex flex-wrap justify-content-between gap-2";
            const left = document.createElement("span");
            left.className = "fw-semibold";
            left.textContent = formatChartAxisDateTime(v.date, true);
            const right = document.createElement("span");
            right.className = "text-secondary";
            const metrics = [];
            if (v.weightKg !== null) metrics.push(`Peso: ${v.weightKg} kg`);
            if (v.temp !== null) metrics.push(`Temp: ${v.temp} °C`);
            if (v.hr !== null) metrics.push(`FC: ${v.hr} lpm`);
            if (v.rr !== null) metrics.push(`FR: ${v.rr} rpm`);
            right.textContent = metrics.join(" · ");
            row.append(left, right);
            p.summaryVitalsList.append(row);
          }
          if (p.summaryVitalsDetailsSummary) {
            p.summaryVitalsDetailsSummary.textContent = `Ver historial de mediciones (${datedVitals.length})`;
          }
          p.summaryVitalsDetails.hidden = false;
        } else {
          p.summaryVitalsDetails.hidden = true;
        }
      }
    }

    if (p.summaryConsultationsList && p.summaryConsultationsEmpty) {
      p.summaryConsultationsList.replaceChildren();
      if (list.length === 0) {
        setSummaryConsultationsEmptyMessage("Sin consultas registradas.");
        p.summaryConsultationsList.hidden = true;
      } else {
        p.summaryConsultationsEmpty.hidden = true;
        const CONSULT_STATUS_LABELS = {
          BORRADOR: "Borrador",
          EN_ATENCION: "En atención",
          FINALIZADA: "Finalizada",
          ANULADA: "Anulada"
        };
        const visibleConsults = list.slice(0, 3);
        const consultDays = visibleConsults.map((c) => {
          const raw = c.startedAt || c.createdAt || "";
          const d = new Date(raw);
          return isNaN(d.getTime()) ? String(raw).slice(0, 10) : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        });
        const sameDayConsults = new Set(consultDays).size < consultDays.length;

        for (const c of visibleConsults) {
          const item = document.createElement("div");
          item.className = "pc-summary-consult-row";

          const main = document.createElement("div");
          main.className = "pc-summary-consult-main";

          const reason = document.createElement("div");
          reason.className = "pc-summary-consult-reason";
          reason.textContent = c.reason || "Consulta clínica";

          const rawDate = c.startedAt || c.createdAt || "";
          const hasReliableTime = typeof rawDate === "string" && /T\d{2}:\d{2}/.test(rawDate);
          const dateEl = document.createElement("div");
          dateEl.className = "pc-summary-consult-date";
          dateEl.textContent = formatChartAxisDateTime(rawDate, sameDayConsults && hasReliableTime);

          main.append(reason, dateEl);

          const stEl = document.createElement("span");
          const statusModifier = c.status === "FINALIZADA"
            ? "pc-summary-consult-status--finalized"
            : "pc-summary-consult-status--draft";
          stEl.className = `pc-summary-consult-status ${statusModifier}`;
          stEl.textContent = CONSULT_STATUS_LABELS[c.status] ?? (c.status || "");

          item.append(main, stEl);
          p.summaryConsultationsList.append(item);
        }
        p.summaryConsultationsList.hidden = false;
      }
    }
  }

  function buildWeightSvgChart(points) {
    const svgNs = "http://www.w3.org/2000/svg";
    const w = 520;
    const h = 124;
    const padLeft = 52;
    const padRight = 32;
    const padTop = 16;
    const padBottom = 22;
    const svg = document.createElementNS(svgNs, "svg");
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.setAttribute("class", "pc-weight-chart-svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Evolución del peso en kilogramos");

    const defs = document.createElementNS(svgNs, "defs");
    const grad = document.createElementNS(svgNs, "linearGradient");
    const gradId = `pcWeightGrad-${Math.random().toString(36).slice(2, 8)}`;
    grad.setAttribute("id", gradId);
    grad.setAttribute("x1", "0");
    grad.setAttribute("y1", "0");
    grad.setAttribute("x2", "0");
    grad.setAttribute("y2", "1");
    const stop1 = document.createElementNS(svgNs, "stop");
    stop1.setAttribute("offset", "0%");
    stop1.setAttribute("stop-color", "#2450F5");
    stop1.setAttribute("stop-opacity", "0.18");
    const stop2 = document.createElementNS(svgNs, "stop");
    stop2.setAttribute("offset", "100%");
    stop2.setAttribute("stop-color", "#2450F5");
    stop2.setAttribute("stop-opacity", "0.01");
    grad.append(stop1, stop2);
    defs.append(grad);
    svg.append(defs);

    const weights = points.map((pt) => pt.weightKg);
    const rawMin = Math.min(...weights);
    const rawMax = Math.max(...weights);
    const step = rawMax > 25 ? 2 : 0.5;
    const padDomain = Math.max(step * 2, (rawMax - rawMin) * 0.45);
    const axisMin = Math.max(0, Math.floor((rawMin - padDomain) / step) * step);
    const axisMax = Math.ceil((rawMax + padDomain) / step) * step;
    const axisSpan = Math.max(step, axisMax - axisMin);

    // 3 líneas de cuadrícula horizontal + etiquetas del eje Y en kg
    const gridSteps = 3;
    for (let i = 0; i <= gridSteps; i++) {
      const val = axisMin + (axisSpan * i) / gridSteps;
      const y = h - padBottom - ((val - axisMin) / axisSpan) * (h - padTop - padBottom);
      const gridLine = document.createElementNS(svgNs, "line");
      gridLine.setAttribute("x1", String(padLeft));
      gridLine.setAttribute("x2", String(w - padRight));
      gridLine.setAttribute("y1", y.toFixed(1));
      gridLine.setAttribute("y2", y.toFixed(1));
      gridLine.setAttribute("stroke", i === 0 ? "#DCE4F2" : "#EEF2F9");
      gridLine.setAttribute("stroke-width", "1");
      svg.append(gridLine);

      const yLabel = document.createElementNS(svgNs, "text");
      yLabel.setAttribute("x", String(padLeft - 8));
      yLabel.setAttribute("y", (y + 3.5).toFixed(1));
      yLabel.setAttribute("text-anchor", "end");
      yLabel.setAttribute("font-size", "10.5");
      yLabel.setAttribute("fill", "#475569");
      yLabel.textContent = `${val.toFixed(1)} kg`;
      svg.append(yLabel);
    }

    const usableW = w - padLeft - padRight;
    const coords = points.map((pt, i) => {
      const x = padLeft + 18 + ((usableW - 36) * i) / Math.max(1, points.length - 1);
      const y = h - padBottom - ((pt.weightKg - axisMin) / axisSpan) * (h - padTop - padBottom);
      return { x, y, pt };
    });

    let lineLen = 0;
    for (let i = 1; i < coords.length; i++) {
      lineLen += Math.hypot(coords[i].x - coords[i - 1].x, coords[i].y - coords[i - 1].y);
    }

    const baseY = (h - padBottom).toFixed(1);
    const areaPath = document.createElementNS(svgNs, "path");
    const linePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" L ");
    areaPath.setAttribute("d", `M ${coords[0].x.toFixed(1)},${baseY} L ${linePts} L ${coords[coords.length - 1].x.toFixed(1)},${baseY} Z`);
    areaPath.setAttribute("fill", `url(#${gradId})`);
    areaPath.setAttribute("class", "pc-weight-chart-area");
    svg.append(areaPath);

    const poly = document.createElementNS(svgNs, "polyline");
    poly.setAttribute("fill", "none");
    poly.setAttribute("stroke", "#2450F5");
    poly.setAttribute("stroke-width", "2.25");
    poly.setAttribute("class", "pc-weight-chart-line");
    poly.style.setProperty("--pc-line-len", String(Math.ceil(lineLen || 1)));
    poly.setAttribute("points", coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" "));
    svg.append(poly);

    const localDays = points.map((pt) => {
      const d = new Date(pt.date);
      return isNaN(d.getTime()) ? String(pt.date).slice(0, 10) : `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    });
    const sameDayReadings = new Set(localDays).size < localDays.length;
    const axisLabels = coords.map((c) => formatChartAxisDateTime(c.pt.date, sameDayReadings));
    const allSameAxisLabel = axisLabels.length > 1 && axisLabels.every((lbl) => lbl === axisLabels[0]);

    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      const isLast = i === coords.length - 1;

      const circle = document.createElementNS(svgNs, "circle");
      circle.setAttribute("cx", c.x.toFixed(1));
      circle.setAttribute("cy", c.y.toFixed(1));
      circle.setAttribute("r", isLast ? "4.5" : "3.5");
      circle.setAttribute("fill", "#2450F5");
      circle.setAttribute("stroke", "#FFFFFF");
      circle.setAttribute("stroke-width", "1.5");
      if (isLast) circle.setAttribute("class", "pc-weight-chart-last-dot");
      svg.append(circle);

      const label = document.createElementNS(svgNs, "text");
      label.setAttribute("x", c.x.toFixed(1));
      label.setAttribute("y", Math.max(11, c.y - 8).toFixed(1));
      label.setAttribute("text-anchor", "middle");
      label.setAttribute("font-size", isLast ? "11" : "10.5");
      label.setAttribute("font-weight", isLast ? "700" : "600");
      label.setAttribute("fill", isLast ? "#2450F5" : "#17233C");
      label.textContent = `${c.pt.weightKg} kg`;
      svg.append(label);

      if (!allSameAxisLabel && (i === 0 || axisLabels[i] !== axisLabels[i - 1])) {
        const dateLabel = document.createElementNS(svgNs, "text");
        dateLabel.setAttribute("x", c.x.toFixed(1));
        dateLabel.setAttribute("y", String(h - 6));
        dateLabel.setAttribute("text-anchor", "middle");
        dateLabel.setAttribute("font-size", "10.5");
        dateLabel.setAttribute("fill", "#475569");
        dateLabel.textContent = axisLabels[i];
        svg.append(dateLabel);
      }
    }

    if (allSameAxisLabel) {
      const midX = (coords[0].x + coords[coords.length - 1].x) / 2;
      const dateLabel = document.createElementNS(svgNs, "text");
      dateLabel.setAttribute("x", midX.toFixed(1));
      dateLabel.setAttribute("y", String(h - 6));
      dateLabel.setAttribute("text-anchor", "middle");
      dateLabel.setAttribute("font-size", "10.5");
      dateLabel.setAttribute("fill", "#475569");
      dateLabel.textContent = axisLabels[0];
      svg.append(dateLabel);
    }
    return svg;
  }

  async function loadSummaryAppointmentsAndControls(patientId, requestId, sessionId) {
    if (!p?.summaryAgendaList && !p?.summaryAppointmentsList) return;
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const endDt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    let apptError = false;
    let ctrlError = false;
    let prevError = false;
    const [apptRes, ctrlRes, prevRes] = await Promise.all([
      canReadAppointments
        ? client.requestJson(`/api/v1/appointments?startDate=${encodeURIComponent(today)}&endDate=${encodeURIComponent(endDt)}&patientId=${encodeURIComponent(patientId)}&page=0&size=50`).catch(() => { apptError = true; return null; })
        : Promise.resolve(null),
      canReadTreatments
        ? client.requestJson(`/api/v1/patients/${encodeURIComponent(patientId)}/treatments/upcoming-controls?page=0&size=10`).catch(() => { ctrlError = true; return null; })
        : Promise.resolve(null),
      client.requestJson(`/api/v1/patients/${encodeURIComponent(patientId)}/preventive-summary`).catch(() => { prevError = true; return null; })
    ]);
    if (sessionId !== currentSessionId || requestId !== activeProfileRequestId || activeProfileId !== String(patientId)) {
      return;
    }

    const APPT_TYPE_LABELS = {
      CONSULTA_GENERAL: "Consulta general",
      VACUNACION: "Vacunación",
      CONTROL: "Control",
      URGENCIA: "Urgencia",
      CIRUGIA: "Cirugía",
      DESPARASITACION: "Desparasitación"
    };
    const APPT_STATUS_META = {
      PROGRAMADA: { label: "Programada", cls: "pc-summary-action-status--scheduled" },
      CONFIRMADA: { label: "Confirmada", cls: "pc-summary-action-status--scheduled" },
      EN_ESPERA: { label: "En espera", cls: "pc-summary-action-status--waiting" },
      EN_ATENCION: { label: "En atención", cls: "pc-summary-action-status--active" }
    };
    const ACTIVE_APPT_STATUSES = new Set(["PROGRAMADA", "CONFIRMADA", "EN_ESPERA", "EN_ATENCION"]);
    const rawAppts = Array.isArray(apptRes?.items)
      ? apptRes.items
      : Array.isArray(apptRes?.content)
        ? apptRes.content
        : [];
    const appts = rawAppts
      .filter((a) => String(a.patientId) === String(patientId) && ACTIVE_APPT_STATUSES.has(a.status))
      .slice()
      .sort((a, b) => String(a.startsAt || a.scheduledAt || a.date || "").localeCompare(String(b.startsAt || b.scheduledAt || b.date || "")));

    const displayedApptIds = new Set(appts.map((a) => String(a.id)));

    const controls = Array.isArray(ctrlRes)
      ? ctrlRes
      : Array.isArray(ctrlRes?.content)
        ? ctrlRes.content
        : Array.isArray(ctrlRes?.items)
          ? ctrlRes.items
          : [];

    if (p.summaryKpiAppointment) {
      if (!canReadAppointments) {
        p.summaryKpiAppointment.textContent = "Sin permiso";
        if (p.summaryKpiAppointmentMeta) p.summaryKpiAppointmentMeta.textContent = "Requiere APPOINTMENT_READ";
      } else if (apptError) {
        p.summaryKpiAppointment.textContent = "Error al consultar";
        if (p.summaryKpiAppointmentMeta) p.summaryKpiAppointmentMeta.textContent = "No fue posible consultar Agenda";
      } else if (appts.length > 0) {
        const stMeta = APPT_STATUS_META[appts[0].status] ?? { label: appts[0].status };
        p.summaryKpiAppointment.textContent = formatDateSpanish(appts[0].startsAt || appts[0].scheduledAt || appts[0].date);
        if (p.summaryKpiAppointmentMeta) {
          const branch = appts[0].branchName ? ` · ${appts[0].branchName}` : "";
          p.summaryKpiAppointmentMeta.textContent = `Cita en Agenda · ${stMeta.label}${branch}`;
        }
      } else {
        p.summaryKpiAppointment.textContent = "Sin citas activas";
        if (p.summaryKpiAppointmentMeta) {
          p.summaryKpiAppointmentMeta.textContent = rawAppts.length > 0
            ? "Solo citas finalizadas/cerradas en próximos 30 días"
            : "Sin citas próximas en Agenda (30 días)";
        }
      }
    }

    if (p.summaryKpiControl) {
      if (!canReadTreatments) {
        p.summaryKpiControl.textContent = "Sin permiso";
        if (p.summaryKpiControlMeta) p.summaryKpiControlMeta.textContent = "Requiere TREATMENT_READ";
      } else if (ctrlError) {
        p.summaryKpiControl.textContent = "Error al consultar";
        if (p.summaryKpiControlMeta) p.summaryKpiControlMeta.textContent = "No fue posible consultar controles";
      } else if (controls.length > 0) {
        p.summaryKpiControl.textContent = formatDateSpanish(controls[0].nextFollowUpDate);
        if (p.summaryKpiControlMeta) {
          p.summaryKpiControlMeta.textContent = controls[0].nextControlAppointmentId
            ? `${controls[0].treatmentName} · Con cita vinculada`
            : `${controls[0].treatmentName} · Control previsto (sin cita)`;
        }
      } else {
        p.summaryKpiControl.textContent = "Sin control previsto";
        if (p.summaryKpiControlMeta) p.summaryKpiControlMeta.textContent = "Sin controles de tratamiento próximos";
      }
    }

    const formatApptType = (rawType) => {
      if (!rawType) return "Consulta";
      return APPT_TYPE_LABELS[rawType] || String(rawType).replaceAll("_", " ").toLowerCase().replace(/^./, (ch) => ch.toUpperCase());
    };

    const apptEntries = appts.slice(0, 4).map((a) => {
      const rawDate = a.startsAt || a.scheduledAt || a.date || "";
      const hasTime = typeof rawDate === "string" && /T\d{2}:\d{2}/.test(rawDate);
      const stMeta = APPT_STATUS_META[a.status] ?? { label: a.status || "", cls: "pc-summary-action-status--pending" };
      const typeLabel = formatApptType(a.appointmentType);
      const secondaryParts = [a.branchName, a.veterinarianFullName].filter(Boolean);
      return {
        primary: formatChartAxisDateTime(rawDate, hasTime),
        title: a.reason ? `${typeLabel} · ${a.reason}` : typeLabel,
        secondary: secondaryParts.join(" · "),
        statusLabel: stMeta.label,
        statusClass: stMeta.cls
      };
    });

    const treatmentControls = controls
      .filter((c) => !c.nextControlAppointmentId || !displayedApptIds.has(String(c.nextControlAppointmentId)))
      .slice(0, 4)
      .map((c) => ({
        dateValue: c.nextFollowUpDate || "",
        primary: formatDateSpanish(c.nextFollowUpDate),
        title: c.treatmentName || "Control de tratamiento",
        secondary: ["Control de tratamiento", c.branchName].filter(Boolean).join(" · "),
        statusLabel: c.nextControlAppointmentId ? "Con cita vinculada" : "Pendiente de agendar",
        statusClass: c.nextControlAppointmentId ? "pc-summary-action-status--scheduled" : "pc-summary-action-status--pending"
      }));

    const prevItems = Array.isArray(prevRes?.items) ? prevRes.items : [];
    const preventiveControls = prevItems
      .filter((x) => (
        x.sourceType !== "TREATMENT_CONTROL"
        && (x.status === "VENCIDO" || x.status === "PROXIMO")
        && (!x.linkedAppointmentId || !displayedApptIds.has(String(x.linkedAppointmentId)))
      ))
      .slice(0, 4)
      .map((pr) => ({
        dateValue: pr.dueDate || "",
        primary: formatDateSpanish(pr.dueDate),
        title: pr.label || "Control preventivo",
        secondary: [pr.status === "VENCIDO" ? "Preventivo vencido" : "Preventivo próximo", pr.branchName].filter(Boolean).join(" · "),
        statusLabel: pr.linkedToAppointment ? "Con cita vinculada" : (pr.status === "VENCIDO" ? "Vencido" : "Pendiente de agendar"),
        statusClass: pr.status === "VENCIDO"
          ? "pc-summary-action-status--overdue"
          : (pr.linkedToAppointment ? "pc-summary-action-status--scheduled" : "pc-summary-action-status--pending")
      }));

    const controlEntries = [...treatmentControls, ...preventiveControls]
      .sort((a, b) => String(a.dateValue).localeCompare(String(b.dateValue)));

    const renderActionRows = (container, items, { highlightFirst = false } = {}) => {
      container.replaceChildren();
      items.forEach((item, idx) => {
        const row = document.createElement("div");
        row.className = highlightFirst && idx === 0
          ? "pc-summary-action-row pc-summary-action-row--next"
          : "pc-summary-action-row";

        const main = document.createElement("div");
        main.className = "pc-summary-action-main";

        const primaryEl = document.createElement("div");
        primaryEl.className = "pc-summary-action-primary";
        primaryEl.textContent = item.primary;

        const titleEl = document.createElement("div");
        titleEl.className = "pc-summary-action-title";
        titleEl.textContent = item.title;

        main.append(primaryEl, titleEl);

        if (item.secondary) {
          const secEl = document.createElement("div");
          secEl.className = "pc-summary-action-secondary";
          secEl.textContent = item.secondary;
          main.append(secEl);
        }

        const badge = document.createElement("span");
        badge.className = `pc-summary-action-status ${item.statusClass}`;
        badge.textContent = item.statusLabel;

        row.append(main, badge);
        container.append(row);
      });
    };

    if (p.summaryAppointmentsList && p.summaryAppointmentsEmpty) {
      if (!canReadAppointments) {
        p.summaryAppointmentsEmpty.textContent = "Sin permiso para consultar Agenda (APPOINTMENT_READ).";
        p.summaryAppointmentsEmpty.hidden = false;
        p.summaryAppointmentsList.hidden = true;
      } else if (apptError) {
        p.summaryAppointmentsEmpty.textContent = "No fue posible consultar las citas en Agenda.";
        p.summaryAppointmentsEmpty.hidden = false;
        p.summaryAppointmentsList.hidden = true;
      } else if (apptEntries.length === 0) {
        p.summaryAppointmentsEmpty.textContent = rawAppts.length > 0
          ? "Sin citas activas en los próximos 30 días."
          : "Sin citas registradas en los próximos 30 días.";
        p.summaryAppointmentsEmpty.hidden = false;
        p.summaryAppointmentsList.hidden = true;
      } else {
        p.summaryAppointmentsEmpty.hidden = true;
        renderActionRows(p.summaryAppointmentsList, apptEntries, { highlightFirst: true });
        p.summaryAppointmentsList.hidden = false;
      }
    }

    if (p.summaryControlsList && p.summaryControlsEmpty) {
      if (!canReadTreatments && controlEntries.length === 0) {
        p.summaryControlsEmpty.textContent = "Sin permiso para consultar controles previstos (TREATMENT_READ).";
        p.summaryControlsEmpty.hidden = false;
        p.summaryControlsList.hidden = true;
      } else if ((ctrlError || prevError) && controlEntries.length === 0) {
        p.summaryControlsEmpty.textContent = "No fue posible consultar los controles previstos.";
        p.summaryControlsEmpty.hidden = false;
        p.summaryControlsList.hidden = true;
      } else if (controlEntries.length === 0) {
        p.summaryControlsEmpty.textContent = "Sin controles previstos pendientes.";
        p.summaryControlsEmpty.hidden = false;
        p.summaryControlsList.hidden = true;
      } else {
        p.summaryControlsEmpty.hidden = true;
        renderActionRows(p.summaryControlsList, controlEntries);
        p.summaryControlsList.hidden = false;
      }
    }

    if (p.summaryAgendaEmpty && p.summaryAgendaList) {
      const hasSplitCards = Boolean(p.summaryAppointmentsList && p.summaryControlsList);
      if (hasSplitCards) {
        p.summaryAgendaEmpty.hidden = true;
        p.summaryAgendaList.hidden = true;
      } else {
        const allEntries = [...apptEntries, ...controlEntries];
        if (allEntries.length === 0) {
          p.summaryAgendaEmpty.textContent = (apptError || ctrlError)
            ? "No fue posible consultar próximas citas o controles en este momento."
            : "Sin citas registradas ni controles previstos en los próximos 30 días.";
          p.summaryAgendaEmpty.hidden = false;
          p.summaryAgendaList.hidden = true;
        } else {
          p.summaryAgendaEmpty.hidden = true;
          renderActionRows(p.summaryAgendaList, allEntries);
          p.summaryAgendaList.hidden = false;
        }
      }
    }
  }

  const instance = Object.freeze({
    sessionReady(identity) {
      currentSessionId++;
      activeProfileRequestId++;
      activeSearchRequestId++;
      searching = false;
      const authorities = new Set(identity?.authorities ?? []);
      canCreate = authorities.has(PATIENT_CREATE);
      canRead = authorities.has(PATIENT_READ);
      canUpdate = authorities.has(PATIENT_UPDATE);
      canCreateAppointment = authorities.has(APPOINTMENT_CREATE);
      canReadAppointments = authorities.has("APPOINTMENT_READ");
      canReadConsultations = authorities.has(CONSULTATION_READ);
      canReadVaccinations = authorities.has("VACCINATION_READ");
      canReadDewormings = authorities.has("DEWORMING_READ");
      canReadTreatments = authorities.has("TREATMENT_READ");
      canReadProcedures = authorities.has("PROCEDURE_READ");
      canReadDocuments = authorities.has("CLINICAL_DOCUMENT_READ");
      canReadNotes = authorities.has("CLINICAL_NOTE_READ");
      canManageAllergies = authorities.has(CONSULTATION_UPDATE);
      syncProfileTabPermissions();
      preventiveCare.sessionReady(identity);
      procedures.sessionReady(identity);
      treatments.sessionReady(identity);
      clinicalNotesDocs.sessionReady(identity);
      currentProfile = null;
      currentAllergies = [];
      editingAllergyId = null;
      savingAllergy = false;
      closeAllergyDialog();
      editingPatientId = null;
      clearPatientDiagnoses();
      clearPatientHistory();
      e.open.hidden = !canCreate;
      if (s) {
        s.navButton.hidden = !canRead;
        if (s.newPatientViewButton) {
          s.newPatientViewButton.hidden = !canCreate;
        }
        closeSearchView();
        resetSearchState();
      }
      if (p) {
        p.view.hidden = true;
        if (p.editButton) {
          p.editButton.hidden = true;
        }
        if (p.notice) {
          p.notice.hidden = true;
        }
        p.newConsultationButton.hidden = true;
        p.newConsultationButton.disabled = true;
        p.newAppointmentButton.hidden = true;
        p.newAppointmentButton.disabled = true;
        p.newAppointmentButton.setAttribute("aria-disabled", "true");
        activeProfileId = null;
      }
    },
    sessionEnded() {
      currentSessionId++;
      activeProfileRequestId++;
      activeHistoryRequestId++;
      activeSearchRequestId++;
      searching = false;
      canCreate = false;
      canRead = false;
      canUpdate = false;
      canCreateAppointment = false;
      canReadAppointments = false;
      canReadConsultations = false;
      canReadVaccinations = false;
      canReadDewormings = false;
      canReadTreatments = false;
      canReadProcedures = false;
      canReadDocuments = false;
      canReadNotes = false;
      activeProfileTab = "resumen";
      loadedTabsByPatient.clear();
      activeProfileId = null;
      currentProfile = null;
      editingPatientId = null;
      preventiveCare.reset();
      procedures.reset();
      treatments.reset();
      clinicalNotesDocs.reset();
      clearPatientDiagnoses();
      clearPatientHistory();
      e.open.hidden = true;
      if (e.dialog.open) {
        e.dialog.close();
      }
      if (p) {
        p.view.hidden = true;
        if (p.editButton) {
          p.editButton.hidden = true;
        }
        if (p.notice) {
          p.notice.hidden = true;
        }
      }
      if (s) {
        s.navButton.hidden = true;
        if (s.newPatientViewButton) {
          s.newPatientViewButton.hidden = true;
        }
        s.view.hidden = true;
        s.home.hidden = false;
        resetSearchState();
      }
      activeProfileId = null;
      const hint = document.querySelector("#patients-selection-hint");
      if (hint) hint.hidden = true;
    },
    openSearchView,
    openDirectory: openSearchView,
    openPatientProfile,
    returnToProfile,
    openActiveProfile,
    openActiveHistory,
    hasSelectedPatient: () => Boolean(activeProfileId),
    showProfileNotice(message) {
      if (p && !p.view.hidden && p.notice) {
        p.notice.hidden = true;
        p.notice.textContent = "";
      }
      if (p && !p.view.hidden) {
        showToast({ variant: "success", message, document });
      }
    }
  });

  document.__petcarePatientsController = instance;
  return instance;

  function returnToProfile(options = {}) {
    if (!p) return;
    p.view.hidden = false;
    if (!options.skipRouteUpdate) {
      onProfileOpened?.(activeProfileId);
    }
    if (s) {
      s.view.hidden = true;
      s.home.hidden = true;
    }
    p.title.focus({ preventScroll: true });
    if (activeProfileId) onProfileOpened?.(activeProfileId);
  }

  function openSearchView(options = {}) {
    if (!s) return;
    if (!options.skipRouteUpdate) {
      onDirectoryOpened?.();
    }
    const hint = document.querySelector("#patients-selection-hint");
    if (hint) hint.hidden = true;
    if (p) {
      p.view.hidden = true;
    }
    s.home.hidden = true;
    s.view.hidden = false;
    if (!canRead) {
      setSearchState("forbidden");
      s.forbidden.focus({ preventScroll: true });
      return;
    }
    if (s.rows.childElementCount === 0 && s.empty.hidden && s.error.hidden && s.validation.hidden && !searching) {
      executeSearch(0);
    }
    s.title.focus({ preventScroll: true });
  }

  function openActiveProfile() {
    const hint = document.querySelector("#patients-selection-hint");
    const hintText = document.querySelector("#patients-selection-hint-text");
    if (activeProfileId) {
      if (hint) hint.hidden = true;
      openPatientProfile(activeProfileId);
    } else {
      openSearchView();
      if (hint && hintText) {
        hintText.textContent = "Selecciona un paciente del directorio para ver su perfil.";
        hint.hidden = false;
        hint.focus({ preventScroll: true });
      }
    }
  }

  async function openActiveHistory() {
    const hint = document.querySelector("#patients-selection-hint");
    const hintText = document.querySelector("#patients-selection-hint-text");
    if (activeProfileId) {
      if (hint) hint.hidden = true;
      const patientId = activeProfileId;
      const session = currentSessionId;
      await openPatientProfile(patientId);
      if (!canRead || session !== currentSessionId || activeProfileId !== patientId || p?.view.hidden) return;
      const historySection = document.querySelector("#patient-profile-history-card");
      if (historySection) {
        historySection.scrollIntoView({ behavior: document.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        historySection.focus?.({ preventScroll: true });
      }
    } else {
      openSearchView();
      if (hint && hintText) {
        hintText.textContent = "Selecciona un paciente del directorio para consultar su historia clínica.";
        hint.hidden = false;
        hint.focus({ preventScroll: true });
      }
    }
  }

  function closeSearchView() {
    if (!s) return;
    if (p) {
      p.view.hidden = true;
    }
    s.view.hidden = true;
    s.home.hidden = false;
  }

  function backToSearchResults() {
    if (!p || !s) return;
    p.view.hidden = true;
    s.home.hidden = true;
    s.view.hidden = false;
    const trigger = activeProfileId
      ? s.view.querySelector(`[data-action="view-patient-profile"][data-patient-id="${CSS.escape(activeProfileId)}"]`)
      : null;
    (trigger ?? s.title).focus({ preventScroll: true });
  }

  function resetSearchState() {
    if (!s) return;
    activeSearchRequestId++;
    searching = false;
    if (s.submitButton) s.submitButton.disabled = false;
    page = 0;
    totalPages = 0;
    currentSortBy = "name";
    currentDirection = "asc";
    s.searchForm.reset();
    s.queryInput.removeAttribute("aria-invalid");
    s.rows.replaceChildren();
    s.cards.replaceChildren();
    syncSortHeadersUI();
    setSearchState("initial");
  }

  function syncSortHeadersUI() {
    if (!s?.sortButtons) return;
    const iconNeutral = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/></svg>';
    const iconAsc = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
    const iconDesc = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';

    for (const btn of s.sortButtons) {
      const field = btn.dataset.sortField;
      const th = btn.closest("th");
      const iconEl = btn.querySelector(".pc-sort-icon");
      const isActive = field === currentSortBy;
      btn.classList.toggle("is-active", isActive);
      if (th) {
        th.setAttribute("aria-sort", isActive ? (currentDirection === "desc" ? "descending" : "ascending") : "none");
      }
      if (iconEl) {
        iconEl.innerHTML = isActive ? (currentDirection === "desc" ? iconDesc : iconAsc) : iconNeutral;
      }
    }
  }

  function handleColumnSort(rawField) {
    if (!s || !canRead) return;
    if (!ALLOWED_SORT_FIELDS.has(rawField)) return;
    if (currentSortBy === rawField) {
      currentDirection = currentDirection === "asc" ? "desc" : "asc";
    } else {
      currentSortBy = rawField;
      currentDirection = "asc";
    }
    if (s.sortSelect) s.sortSelect.value = currentSortBy;
    if (s.directionSelect) s.directionSelect.value = currentDirection;
    syncSortHeadersUI();
    totalPages = 0;
    executeSearch(0);
  }

  function clearFilters() {
    if (!s) return;
    resetSearchState();
    s.queryInput.focus({ preventScroll: true });
    if (canRead) {
      executeSearch(0);
    }
  }

  function submitSearch(event) {
    event.preventDefault();
    if (!s) return;
    if (!canRead) {
      return;
    }
    const trimmedQuery = s.queryInput.value.trim();
    if (trimmedQuery.length === 1) {
      s.queryInput.setAttribute("aria-invalid", "true");
      s.validation.textContent = "Ingresa al menos 2 caracteres para buscar por texto o deja el campo vacío para filtrar por especie o estado.";
      setSearchState("validation");
      s.queryInput.focus();
      return;
    }
    if (trimmedQuery.length > 120) {
      s.queryInput.setAttribute("aria-invalid", "true");
      s.validation.textContent = "El término de búsqueda no debe exceder 120 caracteres.";
      setSearchState("validation");
      s.queryInput.focus();
      return;
    }
    s.queryInput.removeAttribute("aria-invalid");
    totalPages = 0;
    executeSearch(0);
  }

  async function executeSearch(requestedPage) {
    if (!s || searching || requestedPage < 0 || (totalPages > 0 && requestedPage >= totalPages)) {
      return;
    }
    if (!canRead) {
      setSearchState("forbidden");
      return;
    }
    const thisSession = currentSessionId;
    const thisRequestId = ++activeSearchRequestId;
    searching = true;
    s.submitButton.disabled = true;
    setSearchState("loading");
    try {
      const safeSortBy = ALLOWED_SORT_FIELDS.has(currentSortBy)
        ? currentSortBy
        : (ALLOWED_SORT_FIELDS.has(s.sortSelect?.value) ? s.sortSelect.value : "name");
      const safeDirection = ALLOWED_SORT_DIRECTIONS.has(currentDirection)
        ? currentDirection
        : (ALLOWED_SORT_DIRECTIONS.has(s.directionSelect?.value) ? s.directionSelect.value : "asc");
      const params = new URLSearchParams({
        page: String(requestedPage),
        size: "6",
        sortBy: safeSortBy,
        direction: safeDirection
      });
      const trimmedQuery = s.queryInput.value.trim();
      if (trimmedQuery.length >= 2) {
        params.set("query", trimmedQuery);
      }
      if (s.speciesFilter.value) {
        params.set("species", s.speciesFilter.value);
      }
      if (s.statusFilter.value) {
        params.set("status", s.statusFilter.value);
      }

      const result = validPatientPage(await client.requestJson(`/api/v1/patients?${params}`));
      if (thisSession !== currentSessionId || thisRequestId !== activeSearchRequestId || !canRead) {
        return;
      }
      page = result.page;
      totalPages = result.totalPages;
      renderPatients(result.content);
      updatePagination(result);
      setSearchState(result.content.length > 0 ? "content" : "empty");
    } catch (error) {
      if (thisSession !== currentSessionId || thisRequestId !== activeSearchRequestId || !canRead) {
        return;
      }
      if (error instanceof ApiRequestError && error.status === 403) {
        setSearchState("forbidden");
      } else if (error instanceof ApiRequestError && error.status === 400) {
        s.validation.textContent = error.message || "Los criterios de búsqueda no son válidos.";
        setSearchState("validation");
      } else {
        s.errorMessage.textContent = error instanceof ApiRequestError
          ? error.message
          : "No fue posible consultar el padrón de pacientes.";
        setSearchState("error");
      }
    } finally {
      if (thisSession === currentSessionId && thisRequestId === activeSearchRequestId) {
        searching = false;
        s.submitButton.disabled = false;
      }
    }
  }

  function clearPatientDiagnoses() {
    if (!p) return;
    if (p.diagnosesList) {
      p.diagnosesList.replaceChildren();
      p.diagnosesList.hidden = true;
    }
    if (p.diagnosesLoading) p.diagnosesLoading.hidden = true;
    if (p.diagnosesError) p.diagnosesError.hidden = true;
    if (p.consultationsEmpty) p.consultationsEmpty.hidden = true;
  }

  async function openPatientProfile(patientId, options = {}) {
    if (!p || !patientId) {
      return;
    }
    const thisSession = currentSessionId;
    const thisRequestId = ++activeProfileRequestId;
    activeProfileId = String(patientId);
    currentProfile = null;
    loadedTabsByPatient.clear();
    resetSummaryDashboard();

    clearPatientDiagnoses();

    if (s) {
      s.home.hidden = true;
      s.view.hidden = true;
    }
    p.view.hidden = false;
    const requestedTab = options.tab && isProfileTabAuthorized(options.tab) ? options.tab : "resumen";
    if (!options.skipRouteUpdate) {
      onProfileOpened?.(activeProfileId, requestedTab);
    }

    // Garantizar que la opción Pacientes permanezca activa en la barra de navegación lateral
    const patBtn = document.querySelector("#patients-nav-button");
    if (patBtn) {
      document.querySelectorAll(".pc-nav-btn, .pc-subnav-btn, .pc-rail-icon-btn").forEach(btn => {
        if (btn === patBtn) {
          btn.setAttribute("aria-current", "page");
        } else {
          btn.removeAttribute("aria-current");
        }
      });
    }

    if (p.editButton) {
      p.editButton.hidden = true;
    }
    if (p.notice && !options.keepNotice) {
      p.notice.hidden = true;
    }

    if (!canRead) {
      setProfileState("forbidden");
      p.forbidden.focus({ preventScroll: true });
      return;
    }

    loadingProfile = true;
    setProfileState("loading");
    p.title.focus({ preventScroll: true });

    try {
      const profile = validPatientProfile(
        await client.requestJson(`/api/v1/patients/${encodeURIComponent(activeProfileId)}`)
      );
      if (thisSession !== currentSessionId || thisRequestId !== activeProfileRequestId || activeProfileId !== String(patientId)) {
        return;
      }

      currentProfile = profile;
      renderPatientProfile(profile);
      if (p.editButton) {
        p.editButton.hidden = !canUpdate;
      }
      if (p.newAppointmentButton) {
        const allowNewAppointment = canCreateAppointment && profile.status === "ACTIVO";
        p.newAppointmentButton.hidden = !allowNewAppointment;
        p.newAppointmentButton.disabled = !allowNewAppointment;
        p.newAppointmentButton.setAttribute("aria-disabled", String(!allowNewAppointment));
        p.newAppointmentButton.classList.toggle("btn-primary", allowNewAppointment);
        p.newAppointmentButton.classList.toggle("btn-outline-secondary", !allowNewAppointment);
        p.newAppointmentButton.textContent = allowNewAppointment ? "Nueva cita" : "Nueva cita (HU-016)";
      }
      if (p.historyEmptyAction) {
        const allowNewAppointment = canCreateAppointment && profile.status === "ACTIVO";
        p.historyEmptyAction.hidden = !allowNewAppointment;
        p.historyEmptyAction.disabled = !allowNewAppointment;
      }
      setProfileState("content");
      const hasTabs = Boolean(p.tabsContainer);
      syncProfileTabPermissions();
      syncProfileNavMode();
      switchProfileTab(requestedTab, { syncRoute: false });
      loadPatientAllergies(activeProfileId, thisRequestId, thisSession);
      preventiveCare.loadForPatient(activeProfileId, profile.name, { lazy: hasTabs });
      procedures.loadForPatient(activeProfileId, profile.name, { lazy: hasTabs });
      treatments.loadForPatient(activeProfileId, profile.name, { lazy: hasTabs });
      clinicalNotesDocs.loadForPatient(activeProfileId, { lazy: hasTabs });
      if (hasTabs) {
        loadSummaryAppointmentsAndControls(activeProfileId, thisRequestId, thisSession);
        if (requestedTab !== "resumen" && requestedTab !== "historia") {
          loadProfileTabIfNeeded(requestedTab);
        }
      }
      if (canReadConsultations) {
        loadPatientConsultations(activeProfileId, 0, ++activeHistoryRequestId, thisSession);
        if (p.diagnosesList) {
          loadPatientDiagnoses(activeProfileId, thisRequestId, thisSession);
        }
      } else {
        renderPatientHistoryForbidden();
        renderPatientDiagnoses(null);
        renderSummaryNoConsultationPermission();
      }
    } catch (error) {
      if (thisSession !== currentSessionId || thisRequestId !== activeProfileRequestId || activeProfileId !== String(patientId)) {
        return;
      }
      if (error instanceof ApiRequestError && error.status === 403) {
        setProfileState("forbidden");
        p.forbidden.focus({ preventScroll: true });
      } else if (error instanceof ApiRequestError && error.status === 404) {
        if (p.notFoundMessage) {
          p.notFoundMessage.textContent = error.message || "No se encontró el paciente solicitado o no pertenece a la clínica autenticada.";
        }
        setProfileState("not-found");
        p.notFound.focus({ preventScroll: true });
      } else {
        p.errorMessage.textContent = error instanceof ApiRequestError
          ? error.message
          : "No fue posible consultar el expediente clínico del paciente.";
        p.errorCorrelation.textContent = error instanceof ApiRequestError && error.correlationId
          ? `Código de seguimiento: ${error.correlationId}`
          : "";
        p.errorCorrelation.hidden = !(error instanceof ApiRequestError && error.correlationId);
        setProfileState("error");
        p.error.focus({ preventScroll: true });
      }
    } finally {
      if (thisSession === currentSessionId && thisRequestId === activeProfileRequestId && activeProfileId === String(patientId)) {
        loadingProfile = false;
      }
    }
  }

  async function loadPatientDiagnoses(patientId, requestId, sessionId) {
    if (!p) return;
    if (p.diagnosesLoading) p.diagnosesLoading.hidden = false;
    if (p.diagnosesList) p.diagnosesList.hidden = true;
    if (p.diagnosesError) p.diagnosesError.hidden = true;
    if (p.consultationsEmpty) p.consultationsEmpty.hidden = true;

    try {
      const diagnoses = await client.requestJson(`/api/v1/patients/${encodeURIComponent(patientId)}/diagnoses`);
      if (sessionId !== currentSessionId || requestId !== activeProfileRequestId || activeProfileId !== String(patientId)) {
        return;
      }

      if (!Array.isArray(diagnoses)) {
        throw new ApiRequestError({
          kind: "INVALID_RESPONSE",
          code: "INVALID_RESPONSE",
          message: "La respuesta de diagnósticos clínicos no tiene un formato de lista válido."
        });
      }

      renderPatientDiagnoses(diagnoses);
    } catch (error) {
      if (sessionId !== currentSessionId || requestId !== activeProfileRequestId || activeProfileId !== String(patientId)) {
        return;
      }
      showPatientDiagnosesError(error, patientId, requestId, sessionId);
    } finally {
      if (sessionId === currentSessionId && requestId === activeProfileRequestId && activeProfileId === String(patientId)) {
        if (p.diagnosesLoading) p.diagnosesLoading.hidden = true;
      }
    }
  }

  function showPatientDiagnosesError(error, patientId, requestId, sessionId) {
    if (!p) return;
    if (p.diagnosesList) {
      p.diagnosesList.hidden = true;
      p.diagnosesList.replaceChildren();
    }
    p.consultationsEmpty.hidden = true;

    if (p.diagnosesError) {
      p.diagnosesError.hidden = false;
      if (p.diagnosesErrorMessage) {
        p.diagnosesErrorMessage.textContent =
          error instanceof ApiRequestError
            ? error.message
            : (error?.message || "No fue posible consultar los diagnósticos clínicos del paciente.");
      }
      if (p.diagnosesErrorCorrelation) {
        const correlationId = error instanceof ApiRequestError ? error.correlationId : error?.correlationId;
        p.diagnosesErrorCorrelation.textContent = correlationId
          ? `Código de seguimiento: ${correlationId}`
          : "";
        p.diagnosesErrorCorrelation.hidden = !correlationId;
      }
      if (p.diagnosesRetry) {
        p.diagnosesRetry.onclick = () => {
          if (activeProfileId === String(patientId) && currentSessionId === sessionId) {
            loadPatientDiagnoses(patientId, activeProfileRequestId, currentSessionId);
          }
        };
      }
      p.diagnosesError.focus?.({ preventScroll: true });
    }
  }

  function calculateAgeString(birthDateStr) {
    if (!birthDateStr || typeof birthDateStr !== "string") return null;
    const trimmed = birthDateStr.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
    const [y, m, d] = trimmed.split("-").map(Number);
    const birth = new Date(y, m - 1, d);
    if (isNaN(birth.getTime())) return null;
    const today = new Date();
    if (birth > today) return null;

    let years = today.getFullYear() - birth.getFullYear();
    let months = today.getMonth() - birth.getMonth();
    if (today.getDate() < birth.getDate()) {
      months -= 1;
    }
    if (months < 0) {
      years -= 1;
      months += 12;
    }

    if (years === 0 && months === 0) {
      const diffDays = Math.max(0, Math.floor((today - birth) / (1000 * 60 * 60 * 24)));
      return `${diffDays} día${diffDays === 1 ? "" : "s"}`;
    }
    if (years === 0) {
      return `${months} mes${months === 1 ? "" : "es"}`;
    }
    if (years === 1 && months > 0) {
      return `1 año, ${months} m`;
    }
    return `${years} año${years === 1 ? "" : "s"}`;
  }

  function formatDateSpanish(isoDateString) {
    if (!isoDateString || typeof isoDateString !== "string") return "";
    try {
      const parts = isoDateString.slice(0, 10).split("-");
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const month = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        const d = new Date(year, month, day);
        if (!isNaN(d.getTime())) {
          return d.toLocaleDateString(getLocale(), { day: "numeric", month: "short", year: "numeric" });
        }
      }
      const d = new Date(isoDateString);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString(getLocale(), { day: "numeric", month: "short", year: "numeric" });
      }
      return isoDateString;
    } catch {
      return isoDateString;
    }
  }

  function getOwnerInitials(fullName) {
    if (!fullName) return "--";
    const clean = fullName.replace(/<[^>]*>/g, "").trim();
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length === 0) return "--";
    if (words.length === 1) return words[0].substring(0, 2).toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
  }

  function setDdValue(element, value, emptyPlaceholder = "No registrado") {
    if (!element) return;
    const str = (value ?? "").toString().trim();
    if (str.length > 0 && str !== "-" && str.toLowerCase() !== "no especificado" && str.toLowerCase() !== "no especificada") {
      element.textContent = str;
      element.classList.remove("text-secondary", "fst-italic");
      element.classList.add("text-dark");
    } else {
      element.textContent = emptyPlaceholder;
      element.classList.add("text-secondary", "fst-italic");
      element.classList.remove("text-dark");
    }
  }

  function renderPatientProfile(profile) {
    if (!p) return;
    const speciesKey = String(profile.species ?? "").toUpperCase();
    const speciesLabel = SPECIES_LABELS[speciesKey] ?? (profile.species ? String(profile.species) : "");
    const rawBreed = profile.breed?.trim() || "";
    const sexLabel = SEX_LABELS[profile.sex] ?? (profile.sex ? String(profile.sex) : "");
    const ageLabel = calculateAgeString(profile.birthDate);

    const statusInfo = STATUS_META[profile.status] ?? {
      label: profile.status || "Desconocido",
      badgeClass: "badge text-bg-light border"
    };

    p.title.textContent = profile.name;
    p.subtitle.replaceChildren();

    // Solo datos reales presentes; orden: especie, raza, sexo y edad disponible
    const secondaryChips = [];
    if (speciesLabel) secondaryChips.push(speciesLabel);
    if (rawBreed) secondaryChips.push(rawBreed);
    if (sexLabel) secondaryChips.push(sexLabel);
    if (ageLabel) secondaryChips.push(ageLabel);

    secondaryChips.forEach((chipText, idx) => {
      const chipSpan = document.createElement("span");
      chipSpan.className = "badge pc-meta-chip";
      chipSpan.textContent = chipText;
      p.subtitle.append(chipSpan);
      if (idx < secondaryChips.length - 1) {
        const sep = document.createElement("span");
        sep.className = "visually-hidden";
        sep.textContent = " · ";
        p.subtitle.append(sep);
      }
    });
    p.statusBadge.className = statusInfo.badgeClass;
    p.statusBadge.textContent = statusInfo.label;
    if (p.speciesAvatar) {
      renderSpeciesAvatar(p.speciesAvatar, speciesKey);
      applyDemoPatientPortrait(p.speciesAvatar, profile.id);
    }

    setDdValue(p.name, profile.name, "-");
    setDdValue(p.species, speciesLabel, "No especificada");
    setDdValue(p.breed, rawBreed, "No registrada");
    setDdValue(p.sex, sexLabel, "No especificado");
    const birthDateDisplay = profile.birthDate ? formatDateSpanish(profile.birthDate) : "";
    setDdValue(p.birthDate, birthDateDisplay, "No registrada");
    setDdValue(p.color, profile.color, "No registrado");
    setDdValue(p.microchip, profile.microchip, "No registrado");
    const sterilizedText = profile.sterilized === true ? "Sí" : (profile.sterilized === false ? "No" : "");
    setDdValue(p.sterilized, sterilizedText, "No especificado");
    if (p.sterilized) {
      p.sterilized.classList.toggle("pc-id-sterilized-yes", profile.sterilized === true);
    }

    const ownerName = profile.owner?.fullName?.trim() || "";
    const ownerDoc = [profile.owner?.documentType, profile.owner?.documentNumber].filter(Boolean).join(" ");
    const ownerPhone = profile.owner?.phone?.trim() || "";
    const ownerEmail = profile.owner?.email?.trim() || "";

    if (p.headerTutor && p.headerTutorName) {
      p.headerTutorName.textContent = ownerName || "Sin propietario";
      p.headerTutor.hidden = false;
    }

    setDdValue(p.ownerName, ownerName, "Sin propietario");
    setDdValue(p.ownerDocument, ownerDoc, "Sin documento");
    setDdValue(p.ownerPhone, ownerPhone, "No registrado");
    setDdValue(p.ownerEmail, ownerEmail, "No registrado");
    if (p.ownerEmail) {
      p.ownerEmail.title = ownerEmail || "";
    }

    const initialsEl = document.querySelector("#patient-profile-owner-initials");
    if (initialsEl) {
      initialsEl.textContent = getOwnerInitials(ownerName);
    }

    const allergies = profile.medicalRecord?.allergies?.trim() || "";
    const medicalAlerts = profile.medicalRecord?.medicalAlerts?.trim() || "";
    updateMedicalAlertsBanner(currentAllergies, allergies, medicalAlerts);

    if (p.allergiesLegacyBox && p.allergiesLegacyText) {
      p.allergiesLegacyBox.hidden = allergies.length === 0;
      p.allergiesLegacyText.textContent = allergies;
    }
    if (p.allergyAddButton) {
      p.allergyAddButton.hidden = !canManageAllergies;
    }

    const recordDate = profile.medicalRecord?.createdAt ? formatDateSpanish(profile.medicalRecord.createdAt) : "";
    p.recordMeta.textContent = recordDate
      ? `Apertura: ${recordDate}`
      : "Historia base vinculada";

    const historyText = profile.medicalRecord?.history?.trim() || "";
    const summaryAlerts = document.querySelector("#patient-profile-summary-alerts");
    if (summaryAlerts) {
      // Alergias y alertas médicas se presentan exclusivamente en el bloque principal superior
      summaryAlerts.replaceChildren();
      summaryAlerts.hidden = true;
    }

    const historyBox = document.querySelector("#patient-profile-summary-history-box");
    const emptySummary = document.querySelector("#patient-profile-summary-empty");
    const emptySummaryText = document.querySelector("#patient-profile-summary-empty-text");

    if (historyText) {
      p.recordHistory.textContent = historyText;
      if (historyBox) historyBox.hidden = false;
      if (emptySummary) emptySummary.hidden = true;
      if (p.recordMeta) p.recordMeta.hidden = false;
    } else {
      p.recordHistory.textContent = "Sin antecedentes generales registrados.";
      if (historyBox) historyBox.hidden = true;
      if (emptySummaryText) {
        emptySummaryText.textContent = recordDate
          ? `Sin antecedentes generales registrados · Apertura: ${recordDate}`
          : "Sin antecedentes generales registrados.";
      }
      if (emptySummary) emptySummary.hidden = false;
      if (p.recordMeta) p.recordMeta.hidden = true;
    }
  }

  function updateMedicalAlertsBanner(structuredAllergies, legacyAllergiesText, medicalAlertsText) {
    if (!p) return;
    const activeStructured = (structuredAllergies || []).filter((a) => a.status === "ACTIVA");
    const hasLegacyAllergies = Boolean(legacyAllergiesText);
    const hasMedicalAlerts = Boolean(medicalAlertsText);
    const totalAlertsCount = activeStructured.length + (hasLegacyAllergies ? 1 : 0) + (hasMedicalAlerts ? 1 : 0);
    const hasCriticalAlerts = totalAlertsCount > 0;

    p.alertsBanner.hidden = !hasCriticalAlerts;
    p.alertsBanner.classList.toggle("pc-medical-alerts-card--single", totalAlertsCount === 1);
    p.noAlerts.hidden = hasCriticalAlerts;
    const noAlertsSpan = p.noAlerts?.querySelector("span");
    if (noAlertsSpan) {
      const hasStructuredHistory = Array.isArray(structuredAllergies) && structuredAllergies.length > 0;
      noAlertsSpan.textContent = hasStructuredHistory
        ? "Sin alergias activas (registros históricos revisados en el expediente)."
        : "Sin alergias ni alertas médicas registradas en el expediente (sin evaluación previa registrada).";
    }

    p.allergiesRow.hidden = activeStructured.length === 0 && !hasLegacyAllergies;
    p.allergiesValue.replaceChildren();
    for (const a of activeStructured) {
      const line = document.createElement("span");
      line.className = "pc-alert-line";
      const prefix = document.createElement("span");
      prefix.className = "pc-alert-inline-label";
      prefix.textContent = "Alergia: ";
      const subst = document.createElement("strong");
      subst.className = "pc-alert-substance";
      subst.textContent = a.allergen;
      const sev = document.createElement("span");
      sev.className = "pc-alert-severity";
      const sevLabel = ALLERGY_SEVERITY_META[a.severity]?.label ?? a.severity;
      sev.textContent = sevLabel ? ` · ${sevLabel}` : "";
      line.append(prefix, subst, sev);
      p.allergiesValue.append(line);
    }
    if (hasLegacyAllergies) {
      const line = document.createElement("span");
      line.className = "pc-alert-line";
      const prefix = document.createElement("span");
      prefix.className = "pc-alert-inline-label";
      prefix.textContent = "Alergia registrada: ";
      const subst = document.createElement("strong");
      subst.className = "pc-alert-substance";
      subst.textContent = legacyAllergiesText;
      line.append(prefix, subst);
      p.allergiesValue.append(line);
    }

    p.alertsRow.hidden = !hasMedicalAlerts;
    p.alertsValue.replaceChildren();
    if (hasMedicalAlerts) {
      const line = document.createElement("span");
      line.className = "pc-alert-line";
      const prefix = document.createElement("span");
      prefix.className = "pc-alert-inline-label";
      prefix.textContent = "Precaución: ";
      line.append(prefix, document.createTextNode(medicalAlertsText));
      p.alertsValue.append(line);
    }
  }

  async function loadPatientAllergies(patientId, requestId, sessionId) {
    if (!p || !p.allergiesList) return;
    if (p.allergiesLoading) p.allergiesLoading.hidden = false;
    if (p.allergiesError) p.allergiesError.hidden = true;
    if (p.allergiesEmpty) p.allergiesEmpty.hidden = true;
    p.allergiesList.hidden = true;
    if (p.allergiesNotice) p.allergiesNotice.hidden = true;

    try {
      const items = await client.requestJson(`/api/v1/patients/${encodeURIComponent(patientId)}/allergies`);
      if (sessionId !== currentSessionId || requestId !== activeProfileRequestId || activeProfileId !== String(patientId)) {
        return;
      }
      currentAllergies = Array.isArray(items) ? items : [];
      renderPatientAllergies(currentAllergies);
      updateMedicalAlertsBanner(
        currentAllergies,
        currentProfile?.medicalRecord?.allergies?.trim() || "",
        currentProfile?.medicalRecord?.medicalAlerts?.trim() || ""
      );
    } catch (error) {
      if (sessionId !== currentSessionId || requestId !== activeProfileRequestId || activeProfileId !== String(patientId)) {
        return;
      }
      if (p.allergiesLoading) p.allergiesLoading.hidden = true;
      if (p.allergiesError) {
        if (p.allergiesErrorMessage) {
          p.allergiesErrorMessage.textContent = error instanceof ApiRequestError
            ? error.message
            : "No fue posible consultar las alergias del paciente.";
        }
        if (p.allergiesErrorCorrelation) {
          const corr = error instanceof ApiRequestError ? error.correlationId : "";
          p.allergiesErrorCorrelation.textContent = corr ? `Código de seguimiento: ${corr}` : "";
          p.allergiesErrorCorrelation.hidden = !corr;
        }
        p.allergiesError.hidden = false;
      }
    }
  }

  function renderPatientAllergies(allergies) {
    if (!p || !p.allergiesList) return;
    if (p.allergiesLoading) p.allergiesLoading.hidden = true;
    if (p.allergiesError) p.allergiesError.hidden = true;

    const items = Array.isArray(allergies) ? allergies : [];
    if (p.allergiesCount) {
      p.allergiesCount.textContent = String(items.length);
      p.allergiesCount.hidden = items.length === 0;
    }

    if (items.length === 0) {
      p.allergiesList.hidden = true;
      p.allergiesList.replaceChildren();
      if (p.allergiesEmpty) p.allergiesEmpty.hidden = false;
      return;
    }

    if (p.allergiesEmpty) p.allergiesEmpty.hidden = true;
    p.allergiesList.hidden = false;
    p.allergiesList.replaceChildren();

    for (const allergy of items) {
      const card = document.createElement("div");
      card.className = "pc-allergy-item";

      const header = document.createElement("div");
      header.className = "pc-allergy-header";

      const titleGroup = document.createElement("div");
      titleGroup.className = "pc-allergy-title-group";

      const allergenEl = document.createElement("strong");
      allergenEl.className = "pc-allergy-name";
      allergenEl.textContent = allergy.allergen;

      const typeLabel = ALLERGY_TYPE_LABELS[allergy.allergyType] ?? allergy.allergyType;
      const sevRaw = ALLERGY_SEVERITY_META[allergy.severity]?.label ?? allergy.severity;
      const sevLower = sevRaw ? sevRaw.charAt(0).toLowerCase() + sevRaw.slice(1) : "";
      const metaInline = document.createElement("span");
      metaInline.className = "pc-allergy-meta-inline";
      metaInline.textContent = sevLower
        ? `${typeLabel} · Gravedad ${sevLower}`
        : typeLabel;

      titleGroup.append(allergenEl, metaInline);

      const statusLabel = ALLERGY_STATUS_META[allergy.status]?.label ?? allergy.status;
      const statusClass = allergy.status === "ACTIVA"
        ? "pc-allergy-pill--coral"
        : allergy.status === "RESUELTA"
          ? "pc-allergy-pill--resolved"
          : "pc-allergy-pill--neutral";
      const statusBadge = document.createElement("span");
      statusBadge.className = `pc-allergy-pill ${statusClass}`;
      statusBadge.textContent = statusLabel;

      header.append(titleGroup, statusBadge);
      card.append(header);

      if (allergy.reaction || allergy.notes) {
        const details = document.createElement("div");
        details.className = "pc-allergy-details";

        if (allergy.reaction) {
          const reactionEl = document.createElement("div");
          reactionEl.className = "pc-allergy-detail-line";
          const lbl = document.createElement("span");
          lbl.className = "pc-allergy-detail-label";
          lbl.textContent = "Reacción: ";
          reactionEl.append(lbl, document.createTextNode(allergy.reaction));
          details.append(reactionEl);
        }

        if (allergy.notes) {
          const notesEl = document.createElement("div");
          notesEl.className = "pc-allergy-detail-line";
          const lbl = document.createElement("span");
          lbl.className = "pc-allergy-detail-label";
          lbl.textContent = "Observaciones: ";
          notesEl.append(lbl, document.createTextNode(allergy.notes));
          details.append(notesEl);
        }

        card.append(details);
      }

      const footer = document.createElement("div");
      footer.className = "pc-allergy-footer";

      const metaEl = document.createElement("span");
      metaEl.className = "pc-allergy-meta";
      const dateStr = allergy.recordedAt ? formatDateSpanish(allergy.recordedAt) : "";
      const authorStr = allergy.recordedByFullName || "Profesional";
      metaEl.textContent = dateStr
        ? `Registrado por ${authorStr} · ${dateStr}`
        : `Registrado por ${authorStr}`;
      footer.append(metaEl);

      if (canManageAllergies) {
        const actions = document.createElement("div");
        actions.className = "pc-allergy-actions";

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm pc-allergy-btn pc-allergy-btn-secondary";
        editBtn.textContent = "Editar";
        editBtn.addEventListener("click", () => openAllergyDialog(allergy));
        actions.append(editBtn);

        if (allergy.status === "ACTIVA") {
          const resolveBtn = document.createElement("button");
          resolveBtn.type = "button";
          resolveBtn.className = "btn btn-sm pc-allergy-btn pc-allergy-btn-resolve";
          resolveBtn.textContent = "Marcar resuelta";
          resolveBtn.title = "Registrar que la alergia se resolvió clínicamente";
          resolveBtn.addEventListener("click", () => handleChangeAllergyStatus(allergy, "RESUELTA"));
          actions.append(resolveBtn);

          const discardWrap = document.createElement("div");
          discardWrap.className = "pc-allergy-discard-wrap";
          const discardBtn = document.createElement("button");
          discardBtn.type = "button";
          discardBtn.className = "btn btn-sm pc-allergy-btn pc-allergy-btn-discard";
          discardBtn.textContent = "Descartar";
          discardBtn.title = "Descartar registro por error o falta de confirmación";
          discardBtn.addEventListener("click", () => handleChangeAllergyStatus(allergy, "DESCARTADA"));
          discardWrap.append(discardBtn);
          actions.append(discardWrap);
        } else {
          const reactivateBtn = document.createElement("button");
          reactivateBtn.type = "button";
          reactivateBtn.className = "btn btn-sm pc-allergy-btn pc-allergy-btn-resolve";
          reactivateBtn.textContent = "Reactivar";
          reactivateBtn.addEventListener("click", () => handleChangeAllergyStatus(allergy, "ACTIVA"));
          actions.append(reactivateBtn);
        }

        footer.append(actions);
      }

      card.append(footer);
      p.allergiesList.append(card);
    }
  }

  function openAllergyDialog(allergy) {
    if (!p?.allergyDialog) return;
    editingAllergyId = allergy?.id ?? null;
    clearAllergyDialogErrors();
    if (p.allergyDialogTitle) {
      p.allergyDialogTitle.textContent = editingAllergyId ? "Editar alergia clínica" : "Registrar alergia clínica";
    }
    if (p.allergySubmitLabel) {
      p.allergySubmitLabel.textContent = editingAllergyId ? "Guardar cambios" : "Guardar alergia";
    }
    if (p.allergyContextCard && p.allergyContextName && currentProfile) {
      p.allergyContextCard.hidden = false;
      p.allergyContextName.textContent = currentProfile.name || "";
      if (p.allergyContextAvatar) {
        p.allergyContextAvatar.textContent = (currentProfile.name || "PA").slice(0, 2).toUpperCase();
      }
    }
    if (p.allergyType) p.allergyType.value = allergy?.allergyType ?? "MEDICAMENTO";
    if (p.allergySeverity) p.allergySeverity.value = allergy?.severity ?? "DESCONOCIDA";
    if (p.allergyAllergen) p.allergyAllergen.value = allergy?.allergen ?? "";
    if (p.allergyReaction) p.allergyReaction.value = allergy?.reaction ?? "";
    if (p.allergyNotes) {
      p.allergyNotes.value = allergy?.notes ?? "";
      if (p.allergyNotesCounter) {
        p.allergyNotesCounter.textContent = `${p.allergyNotes.value.length} / 2000`;
      }
    }
    p.allergyDialog.hidden = false;
    if (typeof p.allergyDialog.showModal === "function") {
      if (!p.allergyDialog.open) p.allergyDialog.showModal();
    } else {
      p.allergyDialog.setAttribute("open", "");
    }
    p.allergyAllergen?.focus({ preventScroll: true });
  }

  function closeAllergyDialog() {
    if (!p?.allergyDialog) return;
    clearAllergyDialogErrors();
    if (typeof p.allergyDialog.close === "function") {
      if (p.allergyDialog.open) p.allergyDialog.close();
    } else {
      p.allergyDialog.hidden = true;
      p.allergyDialog.removeAttribute("open");
    }
    editingAllergyId = null;
  }

  function clearAllergyDialogErrors() {
    if (!p) return;
    if (p.allergyDialogError) p.allergyDialogError.hidden = true;
    if (p.allergyDialogErrorMsg) p.allergyDialogErrorMsg.textContent = "";
    if (p.allergyDialogErrorCorr) p.allergyDialogErrorCorr.hidden = true;
    [p.allergyTypeError, p.allergySeverityError, p.allergyAllergenError].forEach((el) => {
      if (el) {
        el.hidden = true;
        el.textContent = "";
      }
    });
  }

  async function handleAllergySubmit() {
    if (!activeProfileId || !canManageAllergies || savingAllergy) return;
    clearAllergyDialogErrors();
    const allergyType = p.allergyType?.value || "";
    const severity = p.allergySeverity?.value || "";
    const allergen = (p.allergyAllergen?.value || "").trim();
    const reaction = (p.allergyReaction?.value || "").trim() || null;
    const notes = (p.allergyNotes?.value || "").trim() || null;

    if (!allergen) {
      if (p.allergyAllergenError) {
        p.allergyAllergenError.textContent = "La sustancia o elemento es obligatorio.";
        p.allergyAllergenError.hidden = false;
      }
      p.allergyAllergen?.focus();
      return;
    }

    savingAllergy = true;
    if (p.allergySubmit) p.allergySubmit.disabled = true;
    if (p.allergySubmitSpinner) p.allergySubmitSpinner.hidden = false;

    try {
      const payload = { allergyType, allergen, reaction, severity, notes };
      if (editingAllergyId) {
        await client.requestJson(
          `/api/v1/patients/${encodeURIComponent(activeProfileId)}/allergies/${encodeURIComponent(editingAllergyId)}`,
          { method: "PUT", body: JSON.stringify(payload) }
        );
      } else {
        await client.requestJson(
          `/api/v1/patients/${encodeURIComponent(activeProfileId)}/allergies`,
          { method: "POST", body: JSON.stringify(payload) }
        );
      }
      const wasEditing = Boolean(editingAllergyId);
      closeAllergyDialog();
      await loadPatientAllergies(activeProfileId, activeProfileRequestId, currentSessionId);
      if (p.allergiesNotice) {
        p.allergiesNotice.hidden = true;
        p.allergiesNotice.textContent = "";
      }
      showToast({
        variant: "success",
        message: wasEditing
          ? "Alergia clínica actualizada correctamente."
          : "Alergia clínica registrada correctamente.",
        document
      });
    } catch (error) {
      if (p.allergyDialogError && p.allergyDialogErrorMsg) {
        p.allergyDialogErrorMsg.textContent = error instanceof ApiRequestError
          ? error.message
          : "No fue posible guardar la alergia clínica.";
        if (p.allergyDialogErrorCorr) {
          const corr = error instanceof ApiRequestError ? error.correlationId : "";
          p.allergyDialogErrorCorr.textContent = corr ? `Código de seguimiento: ${corr}` : "";
          p.allergyDialogErrorCorr.hidden = !corr;
        }
        p.allergyDialogError.hidden = false;
      }
    } finally {
      savingAllergy = false;
      if (p.allergySubmit) p.allergySubmit.disabled = false;
      if (p.allergySubmitSpinner) p.allergySubmitSpinner.hidden = true;
    }
  }

  async function handleChangeAllergyStatus(allergy, nextStatus) {
    if (!activeProfileId || !canManageAllergies) return;
    try {
      await client.requestJson(
        `/api/v1/patients/${encodeURIComponent(activeProfileId)}/allergies/${encodeURIComponent(allergy.id)}/status`,
        { method: "PATCH", body: JSON.stringify({ status: nextStatus }) }
      );
      await loadPatientAllergies(activeProfileId, activeProfileRequestId, currentSessionId);
      if (p.allergiesNotice) {
        p.allergiesNotice.hidden = true;
        p.allergiesNotice.textContent = "";
      }
      showToast({
        variant: "success",
        message: `Estado de alergia actualizado a ${ALLERGY_STATUS_META[nextStatus]?.label ?? nextStatus}.`,
        document
      });
    } catch (error) {
      if (p.allergiesError && p.allergiesErrorMessage) {
        p.allergiesErrorMessage.textContent = error instanceof ApiRequestError
          ? error.message
          : "No fue posible actualizar el estado de la alergia.";
        p.allergiesError.hidden = false;
      }
    }
  }

  function renderSpeciesAvatar(container, speciesKey) {
    if (!container) return;
    container.dataset.species = speciesKey;
    let svgContent = "";
    if (speciesKey === "CANINO") {
      svgContent = '<svg class="pc-species-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 5.172C10 3.782 8.423 2.679 6.5 3c-2.823.47-4.113 6.006-4 7 .08.703 1.725 1.722 3.5 1 1.695-.69 4-3.5 4-5.828z"/><path d="M14 5.172C14 3.782 15.577 2.679 17.5 3c2.823.47 4.113 6.006 4 7-.08.703-1.725 1.722-3.5 1-1.695-.69-4-3.5-4-5.828z"/><circle cx="8" cy="11" r="1.5"/><circle cx="16" cy="11" r="1.5"/><ellipse cx="12" cy="15.5" rx="2" ry="1.25"/></svg>';
    } else if (speciesKey === "FELINO") {
      svgContent = '<svg class="pc-species-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5c.67 0 8 4 8 11 0 4-4 6-8 6s-8-2-8-6c0-7 7.33-11 8-11Z"/><path d="m5 6 3 3"/><path d="m19 6-3 3"/><circle cx="9" cy="13" r="1"/><circle cx="15" cy="13" r="1"/><path d="M12 16v1"/></svg>';
    } else if (speciesKey === "AVE") {
      svgContent = '<svg class="pc-species-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 7h.01"/><path d="M3.4 18H12a8 8 0 0 0 8-8V7a4 4 0 0 0-7.28-2.3L2 18"/><path d="m20 7 2 .5-2 1.5"/><path d="M10 18v3"/><path d="M14 17.75V21"/><path d="M7 18a6 6 0 0 0 3.84-10.61"/></svg>';
    } else {
      svgContent = '<svg class="pc-species-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 20.42A3.5 3.5 0 0 1 2 15a5 5 0 0 1 7-5Z"/></svg>';
    }
    container.innerHTML = svgContent;
  }

  function renderPatientDiagnoses(diagnoses) {
    if (!p) return;
    if (p.diagnosesError) p.diagnosesError.hidden = true;
    if (p.diagnosesLoading) p.diagnosesLoading.hidden = true;
    if (diagnoses && diagnoses.length > 0) {
      p.consultationsEmpty.hidden = true;
      if (p.diagnosesList) {
        p.diagnosesList.hidden = false;
        p.diagnosesList.replaceChildren();
        for (const diag of diagnoses) {
          const item = document.createElement("div");
          item.className = "list-group-item px-0 py-2 border-bottom";
          const header = document.createElement("div");
          header.className = "d-flex justify-content-between align-items-center mb-1";
          const typeBadge = document.createElement("span");
          typeBadge.className = diag.diagnosisType === "DEFINITIVO"
            ? "badge text-bg-primary"
            : "badge text-bg-warning text-dark";
          typeBadge.textContent = diag.diagnosisType;
          const dateSpan = document.createElement("span");
          dateSpan.className = "small text-secondary pc-data-mono";
          dateSpan.textContent = formatIsoDate(diag.consultationStartedAt || diag.createdAt);
          header.append(typeBadge, dateSpan);

          const desc = document.createElement("div");
          desc.className = "fw-medium";
          desc.textContent = diag.description;
          if (diag.code) {
            const codeBadge = document.createElement("span");
            codeBadge.className = "badge text-bg-light border pc-data-mono ms-2";
            codeBadge.textContent = diag.code;
            desc.append(codeBadge);
          }
          item.append(header, desc);
          if (diag.notes) {
            const notes = document.createElement("div");
            notes.className = "small text-secondary mt-1";
            notes.textContent = diag.notes;
            item.append(notes);
          }
          p.diagnosesList.append(item);
        }
      }
    } else {
      if (p.diagnosesList) {
        p.diagnosesList.hidden = true;
        p.diagnosesList.replaceChildren();
      }
      p.consultationsEmpty.hidden = false;
      if (diagnoses === null) {
        p.consultationsEmpty.textContent = "Permiso insuficiente para consultar diagnósticos clínicos (requiere CONSULTATION_READ).";
      } else {
        p.consultationsEmpty.textContent = "Sin consultas ni diagnósticos registrados.";
      }
    }
  }

  function clearPatientHistory() {
    historyPage = 0;
    historyTotalPages = 0;
    activeHistoryRequestId++;
    if (!p) return;
    if (p.historyCount) {
      p.historyCount.textContent = "";
      p.historyCount.hidden = true;
    }
    if (p.historyLoading) p.historyLoading.hidden = true;
    if (p.historyForbidden) p.historyForbidden.hidden = true;
    if (p.historyError) p.historyError.hidden = true;
    if (p.historyEmpty) p.historyEmpty.hidden = true;
    if (p.historyPagination) p.historyPagination.hidden = true;
    if (p.historyList) {
      p.historyList.hidden = true;
      p.historyList.replaceChildren();
    }
  }

  function renderPatientHistoryForbidden() {
    if (!p) return;
    if (p.historyLoading) p.historyLoading.hidden = true;
    if (p.historyList) {
      p.historyList.hidden = true;
      p.historyList.replaceChildren();
    }
    if (p.historyEmpty) p.historyEmpty.hidden = true;
    if (p.historyError) p.historyError.hidden = true;
    if (p.historyPagination) p.historyPagination.hidden = true;
    if (p.historyForbidden) p.historyForbidden.hidden = false;
    if (p.historyCount) p.historyCount.textContent = "—";
  }

  async function loadPatientConsultations(patientId, targetPage, requestId, sessionId) {
    if (!p) return;
    historyPage = targetPage;
    if (p.historyLoading) p.historyLoading.hidden = false;
    if (p.historyList) p.historyList.hidden = true;
    if (p.historyEmpty) p.historyEmpty.hidden = true;
    if (p.historyError) p.historyError.hidden = true;
    if (p.historyForbidden) p.historyForbidden.hidden = true;
    if (p.historyPagination) p.historyPagination.hidden = true;

    try {
      const data = await client.requestJson(
        `/api/v1/patients/${encodeURIComponent(patientId)}/consultations?page=${encodeURIComponent(targetPage)}&size=10`
      );
      if (sessionId !== currentSessionId || requestId !== activeHistoryRequestId || activeProfileId !== String(patientId)) {
        return;
      }

      if (!data || !Array.isArray(data.items)) {
        throw new ApiRequestError({
          kind: "INVALID_RESPONSE",
          code: "INVALID_RESPONSE",
          message: "La respuesta de historia clínica no tiene un formato de lista válido."
        });
      }

      historyTotalPages = typeof data.totalPages === "number" ? data.totalPages : (data.items.length > 0 ? 1 : 0);
      renderPatientConsultations(data, patientId);
      if (targetPage === 0) {
        const enriched = await Promise.all(
          data.items.slice(0, 6).map((c) => (
            c.vitalSigns
              ? Promise.resolve(c)
              : client.requestJson(`/api/v1/consultations/${encodeURIComponent(c.id)}`).catch(() => c)
          ))
        );
        if (sessionId !== currentSessionId || requestId !== activeHistoryRequestId || activeProfileId !== String(patientId)) {
          return;
        }
        renderSummaryConsultationsAndVitals(enriched.concat(data.items.slice(6)));
      }
    } catch (error) {
      if (sessionId !== currentSessionId || requestId !== activeHistoryRequestId || activeProfileId !== String(patientId)) {
        return;
      }
      showPatientHistoryError(error, patientId, targetPage, requestId, sessionId);
      if (targetPage === 0) {
        if (error instanceof ApiRequestError && error.status === 403) {
          renderSummaryNoConsultationPermission();
        } else {
          renderSummaryConsultationsError();
        }
      }
    } finally {
      if (sessionId === currentSessionId && requestId === activeHistoryRequestId && activeProfileId === String(patientId)) {
        if (p.historyLoading) p.historyLoading.hidden = true;
      }
    }
  }

  function showPatientHistoryError(error, patientId, targetPage, requestId, sessionId) {
    if (!p) return;
    if (p.historyList) {
      p.historyList.hidden = true;
      p.historyList.replaceChildren();
    }
    if (p.historyEmpty) p.historyEmpty.hidden = true;
    if (p.historyPagination) p.historyPagination.hidden = true;
    if (p.historyCount) {
      p.historyCount.textContent = "";
      p.historyCount.hidden = true;
    }

    if (error instanceof ApiRequestError && error.status === 403) {
      renderPatientHistoryForbidden();
      return;
    }

    if (p.historyError) {
      p.historyError.hidden = false;
      if (p.historyErrorMessage) {
        p.historyErrorMessage.textContent = error instanceof ApiRequestError
          ? error.message
          : (error?.message || "No fue posible consultar la historia clínica del paciente.");
      }
      if (p.historyErrorCorrelation) {
        const correlationId = error instanceof ApiRequestError ? error.correlationId : error?.correlationId;
        p.historyErrorCorrelation.textContent = correlationId
          ? `Código de seguimiento: ${correlationId}`
          : "";
        p.historyErrorCorrelation.hidden = !correlationId;
      }

      p.historyError.focus?.({ preventScroll: true });
    }
  }

  function renderPatientConsultations(data, patientId) {
    if (!p) return;
    if (p.historyError) p.historyError.hidden = true;
    if (p.historyForbidden) p.historyForbidden.hidden = true;
    if (p.historyLoading) p.historyLoading.hidden = true;

    const items = data.items || [];
    const totalElements = typeof data.totalElements === "number" ? data.totalElements : items.length;
    const totalPages = typeof data.totalPages === "number" ? data.totalPages : (items.length > 0 ? 1 : 0);
    const currentPage = typeof data.page === "number" ? data.page : 0;

    if (p.historyCount) {
      p.historyCount.textContent = String(totalElements);
      p.historyCount.hidden = false;
    }

    if (items.length === 0) {
      if (p.historyEmpty) p.historyEmpty.hidden = false;
      if (p.historyList) {
        p.historyList.hidden = true;
        p.historyList.replaceChildren();
      }
      if (p.historyPagination) p.historyPagination.hidden = true;
      return;
    }

    if (p.historyEmpty) p.historyEmpty.hidden = true;
    if (p.historyList) {
      p.historyList.hidden = false;
      p.historyList.replaceChildren();

      const groups = [];
      let currentGroup = null;
      for (const item of items) {
        const parsed = item.startedAt ? new Date(item.startedAt) : null;
        const valid = parsed && !isNaN(parsed.getTime());
        const dayKey = valid
          ? `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`
          : "sin-fecha";
        const dayLabel = valid
          ? parsed.toLocaleDateString(getLocale(), { year: "numeric", month: "short", day: "numeric" })
          : "Fecha no registrada";
        if (!currentGroup || currentGroup.dayKey !== dayKey) {
          currentGroup = { dayKey, dayLabel, items: [] };
          groups.push(currentGroup);
        }
        currentGroup.items.push(item);
      }

      for (const group of groups) {
        const groupEl = document.createElement("section");
        groupEl.className = "pc-history-day-group";
        groupEl.setAttribute("aria-label", `Consultas del ${group.dayLabel}`);

        const headingEl = document.createElement("div");
        headingEl.className = "pc-history-day-heading";
        const dotEl = document.createElement("span");
        dotEl.className = "pc-history-day-dot";
        dotEl.setAttribute("aria-hidden", "true");
        const dateTextEl = document.createElement("span");
        dateTextEl.textContent = group.dayLabel;
        headingEl.append(dotEl, dateTextEl);

        const itemsWrap = document.createElement("div");
        itemsWrap.className = "pc-history-day-items";
        for (const item of group.items) {
          itemsWrap.append(createConsultationHistoryCard(item));
        }

        groupEl.append(headingEl, itemsWrap);
        p.historyList.append(groupEl);
      }
    }

    if (p.historyPagination) {
      const showPagination = totalPages > 1;
      p.historyPagination.hidden = !showPagination;
      if (!showPagination) {
        p.historyPagination.style.display = "none";
        p.historyPagination.classList.remove("d-flex");
      } else {
        p.historyPagination.style.display = "flex";
        p.historyPagination.classList.add("d-flex");
        if (p.historyPageInfo) {
          p.historyPageInfo.textContent = `Página ${currentPage + 1} de ${totalPages} (${totalElements} ${totalElements === 1 ? "consulta" : "consultas"})`;
        }
        if (p.historyPrev) {
          p.historyPrev.disabled = currentPage <= 0;
        }
        if (p.historyNext) {
          p.historyNext.disabled = currentPage >= totalPages - 1;
        }
      }
    }
  }

  function createConsultationHistoryCard(item) {
    const statusKey = (item.status || "BORRADOR").toUpperCase();
    const STATUS_LABELS = {
      BORRADOR: "Borrador",
      EN_ATENCION: "En atención",
      FINALIZADA: "Finalizada",
      ANULADA: "Anulada"
    };

    const row = document.createElement("article");
    row.className = "pc-history-timeline-row";
    row.dataset.consultationId = item.id;
    row.dataset.status = statusKey;

    const main = document.createElement("div");
    main.className = "pc-history-row-main";

    const reasonEl = document.createElement("div");
    reasonEl.className = "pc-history-row-reason";
    reasonEl.textContent = item.reason || "Sin motivo registrado";
    main.append(reasonEl);

    const parsedDate = item.startedAt ? new Date(item.startedAt) : null;
    const validDate = parsedDate && !isNaN(parsedDate.getTime());
    const metaParts = [];
    if (validDate) {
      metaParts.push(parsedDate.toLocaleTimeString(getLocale(), { hour: "2-digit", minute: "2-digit", hour12: false }));
    }
    metaParts.push(item.veterinarianFullName || "Profesional no asignado");
    if (item.branchName) metaParts.push(item.branchName);

    const metaEl = document.createElement("div");
    metaEl.className = "pc-history-row-meta";
    metaEl.textContent = metaParts.join(" · ");
    main.append(metaEl);

    const hasReliableDiag = Array.isArray(item.diagnoses);
    const hasReliablePresc = Array.isArray(item.prescriptions);
    if (hasReliableDiag && hasReliablePresc) {
      const diagCount = item.diagnoses.length;
      const prescCount = item.prescriptions.length;
      const clinicalSummary = document.createElement("div");
      clinicalSummary.className = "pc-history-row-clinical";
      if (diagCount === 0 && prescCount === 0) {
        clinicalSummary.textContent = "Sin diagnósticos ni prescripciones";
      } else {
        const parts = [];
        if (diagCount > 0) parts.push(`${diagCount} ${diagCount === 1 ? "diagnóstico" : "diagnósticos"}`);
        if (prescCount > 0) parts.push(`${prescCount} ${prescCount === 1 ? "receta" : "recetas"}`);
        clinicalSummary.textContent = parts.join(" · ");
      }
      main.append(clinicalSummary);
    }

    const side = document.createElement("div");
    side.className = "pc-history-row-side";

    const statusBadge = document.createElement("span");
    const statusClass = statusKey === "FINALIZADA"
      ? "pc-history-status--finalized"
      : statusKey === "EN_ATENCION"
        ? "pc-history-status--active"
        : "pc-history-status--draft";
    statusBadge.className = `pc-history-status-pill ${statusClass}`;
    statusBadge.textContent = STATUS_LABELS[statusKey] ?? statusKey;

    const detailButton = document.createElement("button");
    detailButton.type = "button";
    detailButton.className = "btn btn-link btn-sm p-0 text-decoration-none pc-history-view-btn";
    detailButton.textContent = "Ver consulta →";
    detailButton.dataset.action = "view-consultation-detail";
    detailButton.dataset.consultationId = item.id;
    detailButton.addEventListener("click", () => {
      if (typeof onViewConsultation === "function") {
        onViewConsultation(item.id, currentProfile);
      }
    });

    side.append(statusBadge, detailButton);
    row.append(main, side);
    return row;
  }

function getPatientInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "PA";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function createPatientAvatarElement(document, patientId, patientName) {
  const avatar = document.createElement("span");
  avatar.className = "pc-demo-patient-avatar";
  avatar.setAttribute("aria-hidden", "true");
  const initials = document.createElement("span");
  initials.className = "pc-patient-avatar-initials";
  initials.textContent = getPatientInitials(patientName);
  avatar.append(initials);
  applyDemoPatientPortrait(avatar, patientId);
  return avatar;
}

  function renderPatients(patients) {
    s.rows.replaceChildren();
    s.cards.replaceChildren();

    for (const patient of patients) {
      const patientId = patient.id;
      const breedText = patient.breed?.trim() || "Sin raza registrada";
      const speciesKey = String(patient.species ?? "").toUpperCase();
      const speciesLabel = SPECIES_LABELS[speciesKey] ?? patient.species;
      const sexLabel = SEX_LABELS[patient.sex] ?? patient.sex ?? "Sin especificar";
      const rawMicrochip = patient.microchip?.trim();
      const microchipText = rawMicrochip || "Sin microchip";
      const ownerName = patient.ownerFullName?.trim() || "Sin propietario";
      const hasOwnerDoc = Boolean(patient.ownerDocumentType || patient.ownerDocumentNumber);
      const ownerDoc = hasOwnerDoc
        ? [patient.ownerDocumentType, patient.ownerDocumentNumber].filter(Boolean).join(" ")
        : "Sin documento";
      const statusInfo = STATUS_META[patient.status] ?? {
        label: patient.status || "Desconocido",
        badgeClass: "badge text-bg-light border"
      };

      const row = document.createElement("tr");
      row.dataset.patientId = patientId;

      const nameCell = document.createElement("td");
      nameCell.className = "pc-col-patient";
      const nameDetails = document.createElement("div");
      nameDetails.className = "d-flex flex-column min-w-0";
      const nameStrong = document.createElement("div");
      nameStrong.className = "pc-patient-name text-truncate";
      nameStrong.title = patient.name || "";
      nameStrong.textContent = patient.name;
      const breedMeta = document.createElement("div");
      breedMeta.className = "pc-patient-submeta text-truncate";
      breedMeta.textContent = `${speciesLabel} · ${breedText}`;
      nameDetails.append(nameStrong, breedMeta);

      const avatar = createPatientAvatarElement(document, patientId, patient.name);
      const photoRow = document.createElement("div");
      photoRow.className = "d-flex align-items-center gap-2 min-w-0";
      photoRow.append(avatar, nameDetails);
      nameCell.append(photoRow);

      const ownerCell = document.createElement("td");
      ownerCell.className = "pc-col-owner";
      const ownerPrimary = document.createElement("div");
      ownerPrimary.className = "pc-owner-name text-truncate";
      ownerPrimary.title = ownerName;
      ownerPrimary.textContent = ownerName;
      const ownerSecondary = document.createElement("div");
      ownerSecondary.className = hasOwnerDoc
        ? "pc-owner-doc pc-data-mono"
        : "pc-patient-muted-note";
      ownerSecondary.textContent = ownerDoc;
      ownerCell.append(ownerPrimary, ownerSecondary);

      const clinicalCell = document.createElement("td");
      clinicalCell.className = "pc-col-clinical";
      const clinicalWrap = document.createElement("div");
      clinicalWrap.className = "pc-patient-clinical-tags";
      const sexBadge = document.createElement("span");
      sexBadge.className = "pc-clinical-pill";
      sexBadge.textContent = sexLabel;
      clinicalWrap.append(sexBadge);
      if (patient.birthDate) {
        const birthPill = document.createElement("span");
        birthPill.className = "pc-clinical-pill pc-clinical-pill-muted";
        birthPill.textContent = formatIsoDate(patient.birthDate);
        clinicalWrap.append(birthPill);
      }
      clinicalCell.append(clinicalWrap);

      const microchipCell = document.createElement("td");
      microchipCell.className = "pc-col-microchip";
      if (rawMicrochip) {
        const chipWrap = document.createElement("div");
        chipWrap.className = "pc-microchip-wrap";
        const chipBadge = document.createElement("span");
        chipBadge.className = "pc-chip-badge";
        chipBadge.textContent = "Chip";
        const microchipSpan = document.createElement("span");
        microchipSpan.className = "pc-microchip-code pc-data-mono";
        microchipSpan.textContent = rawMicrochip;
        microchipSpan.title = rawMicrochip;
        microchipSpan.tabIndex = 0;
        microchipSpan.setAttribute("aria-label", `Microchip ${rawMicrochip}`);
        chipWrap.append(chipBadge, microchipSpan);
        microchipCell.append(chipWrap);
      } else {
        const noChip = document.createElement("span");
        noChip.className = "pc-patient-muted-note";
        noChip.textContent = "Sin microchip";
        microchipCell.append(noChip);
      }

      const statusCell = document.createElement("td");
      statusCell.className = "pc-col-status";
      statusCell.append(createStatusBadge(document, statusInfo));

      const actionCell = document.createElement("td");
      actionCell.className = "text-end pc-col-action";
      actionCell.append(createProfileSlot(document, patientId, patient.name, canRead, openPatientProfile));

      row.append(nameCell, ownerCell, clinicalCell, microchipCell, statusCell, actionCell);
      s.rows.append(row);

      const card = document.createElement("article");
      card.className = "card border bg-white shadow-sm mb-2";
      card.dataset.patientId = patientId;
      const cardBody = document.createElement("div");
      cardBody.className = "card-body d-flex flex-column gap-2 p-3";

      const headerRow = document.createElement("div");
      headerRow.className = "d-flex justify-content-between align-items-start gap-2";
      const titleGroup = document.createElement("div");
      titleGroup.className = "d-flex align-items-center gap-2 min-w-0";
      const mobileAvatar = createPatientAvatarElement(document, patientId, patient.name);
      titleGroup.append(mobileAvatar);
      const titleMeta = document.createElement("div");
      titleMeta.className = "min-w-0";
      const cardTitle = document.createElement("h3");
      cardTitle.className = "h6 mb-0 fw-semibold text-dark";
      cardTitle.textContent = patient.name;
      const cardSubtitle = document.createElement("p");
      cardSubtitle.className = "small text-secondary mb-0";
      cardSubtitle.textContent = `${speciesLabel} · ${breedText} · ${sexLabel}`;
      titleMeta.append(cardTitle, cardSubtitle);
      titleGroup.append(titleMeta);
      headerRow.append(titleGroup, createStatusBadge(document, statusInfo));

      const detailsGrid = document.createElement("div");
      detailsGrid.className = "small d-flex flex-column gap-1 text-secondary";
      const ownerLine = document.createElement("div");
      const ownerLabel = document.createElement("strong");
      ownerLabel.className = "text-dark me-1";
      ownerLabel.textContent = "Propietario:";
      ownerLine.append(ownerLabel, document.createTextNode(`${ownerName} (${ownerDoc})`));

      const microchipLine = document.createElement("div");
      microchipLine.className = "pc-data-mono text-break";
      const chipLabel = document.createElement("strong");
      chipLabel.className = "text-dark me-1 font-sans";
      chipLabel.textContent = "Microchip:";
      microchipLine.append(chipLabel, document.createTextNode(microchipText));
      detailsGrid.append(ownerLine, microchipLine);

      const cardFooter = document.createElement("div");
      cardFooter.className = "d-flex justify-content-end pt-2 border-top";
      cardFooter.append(createProfileSlot(document, patientId, patient.name, canRead, openPatientProfile));

      cardBody.append(headerRow, detailsGrid, cardFooter);
      card.append(cardBody);
      s.cards.append(card);
    }
  }

  function updatePagination(result) {
    const metricsStrip = document.querySelector("#patients-view .pc-patients-metrics");
    if (metricsStrip) metricsStrip.setAttribute("aria-busy", "false");
    const metrics = {
      "patient-metric-total": result.totalElements,
      "patient-metric-active": result.content.filter(patient => patient.status === "ACTIVO").length,
      "patient-metric-other": result.content.filter(patient => patient.status !== "ACTIVO").length,
      "patient-metric-chip": result.content.filter(patient => patient.microchip?.trim()).length
    };
    for (const [id, value] of Object.entries(metrics)) {
      const element = document.getElementById(id);
      if (element) {
        const wasLoading = element.classList.contains("is-kpi-loading");
        const prevText = element.textContent;
        element.classList.remove("is-kpi-loading", "pc-metric-unqueried");
        const nextText = Number.isInteger(value) && value >= 0
          ? new Intl.NumberFormat(getLocale()).format(value)
          : "—";
        element.textContent = nextText;
        if ((wasLoading || prevText !== nextText) && nextText !== "—") {
          element.classList.remove("is-kpi-reveal");
          void element.offsetWidth;
          element.classList.add("is-kpi-reveal");
        } else {
          element.classList.remove("is-kpi-reveal");
        }
      }
    }
    const subTotal = document.querySelector("#patient-metric-total")?.closest(".pc-patient-metric-content")?.querySelector(".pc-patient-metric-sub");
    if (subTotal) subTotal.textContent = "Total en la búsqueda";
    const subRest = document.querySelectorAll(".pc-patient-metric:not(:first-child) .pc-patient-metric-sub");
    subRest.forEach(el => { el.textContent = "En esta página visible"; });
    const count = document.querySelector("#patients-result-count");
    if (count) count.textContent = Number.isInteger(result.totalElements) && result.totalElements >= 0
      ? new Intl.NumberFormat(getLocale()).format(result.totalElements) + (result.totalElements === 1 ? " resultado" : " resultados") : "";
    s.previousButton.disabled = result.page <= 0;
    s.nextButton.disabled = result.page + 1 >= result.totalPages;
    const pageSize = Number.isInteger(result.size) && result.size > 0 ? result.size : (result.content.length || 10);
    const startRange = result.totalElements === 0 ? 0 : result.page * pageSize + 1;
    const endRange = Math.min(startRange + result.content.length - 1, result.totalElements);
    s.pageStatus.textContent = result.totalPages > 0
      ? `Mostrando ${startRange}–${endRange} de ${result.totalElements} pacientes · Página ${result.page + 1} de ${result.totalPages}`
      : "Sin resultados";
  }

  function setSearchState(activeState) {
    if (!s) return;
    const metricsStrip = document.querySelector("#patients-view .pc-patients-metrics");
    if (metricsStrip) {
      metricsStrip.setAttribute("aria-busy", activeState === "loading" ? "true" : "false");
    }
    if (!["content", "empty"].includes(activeState)) {
      for (const id of ["patient-metric-total", "patient-metric-active", "patient-metric-other", "patient-metric-chip"]) {
        const metric = document.getElementById(id);
        if (metric) {
          metric.classList.remove("is-kpi-reveal");
          if (activeState === "loading") {
            metric.classList.add("is-kpi-loading");
            metric.classList.remove("pc-metric-unqueried");
            metric.textContent = "—";
          } else {
            metric.classList.remove("is-kpi-loading");
            metric.textContent = activeState === "initial" ? "Sin consulta" : "—";
            if (activeState === "initial") {
              metric.classList.add("pc-metric-unqueried");
            } else {
              metric.classList.remove("pc-metric-unqueried");
            }
          }
        }
      }
      const subs = document.querySelectorAll(".pc-patient-metric-sub");
      subs.forEach((el, idx) => {
        el.textContent = activeState === "initial"
          ? (idx === 0 ? "Total en la búsqueda" : "En esta página visible")
          : "—";
      });
    }
    s.initial.hidden = activeState !== "initial";
    s.validation.hidden = activeState !== "validation";
    s.forbidden.hidden = activeState !== "forbidden";
    s.loading.hidden = activeState !== "loading";
    s.empty.hidden = activeState !== "empty";
    s.error.hidden = activeState !== "error";
    s.content.hidden = activeState !== "content";
    if (s.pagination) {
      s.pagination.hidden = activeState !== "content";
    }
  }

  function setProfileState(activeState) {
    if (!p) return;
    p.loading.hidden = activeState !== "loading";
    p.forbidden.hidden = activeState !== "forbidden";
    p.notFound.hidden = activeState !== "not-found";
    p.error.hidden = activeState !== "error";
    p.content.hidden = activeState !== "content";
    if (activeState !== "content") {
      if (p.alertsBanner) p.alertsBanner.hidden = true;
      if (p.noAlerts) p.noAlerts.hidden = true;
    }
  }

  function openCreateDialog() {
    if (!canCreate) return;
    editingPatientId = null;
    e.dialog.classList.remove("pc-is-editing");
    if (e.title) {
      e.title.textContent = "Registrar paciente";
    }
    if (e.subtitle) {
      e.subtitle.textContent = "Asocia el propietario y completa la ficha clínica inicial";
    }
    if (e.summary) {
      e.summary.hidden = true;
    }
    e.save.textContent = "Registrar paciente";
    e.form.reset();
    if (e.sterilizedStatus) {
      e.sterilizedStatus.textContent = "No";
    }
    e.form.classList.remove("was-validated");
    e.error.hidden = true;
    e.validation.hidden = true;
    for (const input of e.form.querySelectorAll("input,select")) {
      input.removeAttribute("aria-invalid");
    }
    e.ownerOptions.replaceChildren(new Option("Nombre, documento o teléfono...", ""));
    e.dialog.showModal();
    e.ownerQuery?.focus();
  }

  function syncSterilizedState() {
    if (e.sterilizedStatus) {
      e.sterilizedStatus.textContent = e.sterilized?.checked ? "Sí" : "No";
    }
  }

  function openEditPatientDialog() {
    if (!canUpdate || !currentProfile) return;
    editingPatientId = currentProfile.id;
    e.dialog.classList.add("pc-is-editing");
    if (e.title) {
      e.title.textContent = "Editar paciente";
    }
    if (e.subtitle) {
      e.subtitle.textContent = "Actualiza la información y los datos del paciente.";
    }
    if (e.summary) {
      e.summary.hidden = false;
      if (e.summaryName) e.summaryName.textContent = currentProfile.name ?? "";
      if (e.summaryMeta) {
        e.summaryMeta.textContent = [currentProfile.species, currentProfile.breed, currentProfile.sex]
          .filter(Boolean)
          .join(" · ");
      }
      if (e.summaryAvatar) {
        const initials = (currentProfile.name || "PA").trim().slice(0, 2).toUpperCase();
        applyDemoPatientPortrait(e.summaryAvatar, currentProfile, initials);
      }
    }
    e.save.textContent = "Guardar cambios";
    e.form.reset();
    e.form.classList.remove("was-validated");
    e.error.hidden = true;
    e.validation.hidden = true;
    for (const input of e.form.querySelectorAll("input,select")) {
      input.removeAttribute("aria-invalid");
    }

    const ownerId = currentProfile.owner?.id ?? "";
    const ownerLabel = ownerId
      ? `${currentProfile.owner.fullName}${currentProfile.owner.phone ? ` · ${currentProfile.owner.phone}` : ""}`
      : "Propietario actual";
    e.ownerOptions.replaceChildren(new Option(ownerLabel, ownerId, true, true));
    e.ownerOptions.value = ownerId;

    e.name.value = currentProfile.name ?? "";
    e.species.value = currentProfile.species ?? "";
    e.breed.value = currentProfile.breed ?? "";
    e.sex.value = currentProfile.sex ?? "NO_ESPECIFICADO";
    e.birthDate.value = currentProfile.birthDate ?? "";
    e.color.value = currentProfile.color ?? "";
    e.microchip.value = currentProfile.microchip ?? "";
    e.sterilized.checked = Boolean(currentProfile.sterilized);
    syncSterilizedState();

    e.dialog.showModal();
    e.name.focus();
  }

  async function findOwners() {
    const query = e.ownerQuery.value.trim();
    if (query.length < 2) {
      e.error.textContent = "Ingresa al menos dos caracteres para buscar al propietario.";
      e.error.hidden = false;
      return;
    }
    e.ownerSearch.disabled = true;
    try {
      const result = await client.requestJson(`/api/v1/owners?${new URLSearchParams({ query, page: "0", size: "20", sortBy: "name", direction: "asc" })}`);
      const options = [
        new Option("Selecciona un propietario", ""),
        ...result.content.map((owner) => new Option(`${owner.firstName} ${owner.lastName} · ${owner.phone}`, owner.id))
      ];
      if (editingPatientId && currentProfile?.owner?.id && !result.content.some((owner) => owner.id === currentProfile.owner.id)) {
        const currentOwnerLabel = `${currentProfile.owner.fullName}${currentProfile.owner.phone ? ` · ${currentProfile.owner.phone}` : ""} (actual)`;
        options.splice(1, 0, new Option(currentOwnerLabel, currentProfile.owner.id));
      }
      e.ownerOptions.replaceChildren(...options);
      e.error.hidden = true;
    } catch (error) {
      e.error.textContent = error instanceof ApiRequestError ? error.message : "No fue posible buscar propietarios.";
      e.error.hidden = false;
    } finally {
      e.ownerSearch.disabled = false;
    }
  }

  async function save(event) {
    event.preventDefault();
    const isEditing = Boolean(editingPatientId);
    if (loading || (isEditing ? !canUpdate : !canCreate)) return;
    e.form.classList.add("was-validated");
    const invalid = [...e.form.querySelectorAll("input,select")].filter((input) => !input.checkValidity());
    for (const input of e.form.querySelectorAll("input,select")) {
      if (invalid.includes(input)) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }
    if (invalid.length) {
      e.validation.textContent = isEditing
        ? "Corrige los campos indicados antes de guardar los cambios del paciente."
        : "Corrige los campos indicados antes de registrar el paciente.";
      e.validation.hidden = false;
      invalid[0].focus();
      return;
    }
    loading = true;
    e.save.disabled = true;
    e.error.hidden = true;
    try {
      const targetUrl = isEditing
        ? `/api/v1/patients/${encodeURIComponent(editingPatientId)}`
        : "/api/v1/patients";
      const savedPatient = await client.requestJson(targetUrl, {
        method: isEditing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerId: e.ownerOptions.value,
          name: e.name.value,
          species: e.species.value,
          breed: e.breed.value,
          sex: e.sex.value,
          birthDate: e.birthDate.value || null,
          color: e.color.value,
          microchip: e.microchip.value,
          sterilized: e.sterilized.checked
        })
      });
      const updatedId = editingPatientId;
      editingPatientId = null;
      e.dialog.close();
      if (isEditing && p && updatedId) {
        await openPatientProfile(updatedId, { keepNotice: true });
        if (p.notice) {
          p.notice.hidden = true;
          p.notice.textContent = "";
        }
        showToast({ variant: "success", message: "Datos del paciente actualizados correctamente.", document });
        if (s && canRead && s.rows.childElementCount > 0) {
          await executeSearch(page);
        }
      } else {
        if (e.notice) {
          e.notice.hidden = true;
        }
        showToast({ variant: "success", message: e.notice?.textContent?.trim() || "Paciente registrado correctamente.", document });
        if (s && canRead && !s.view.hidden && savedPatient?.name) {
          s.queryInput.value = savedPatient.name;
          totalPages = 0;
          await executeSearch(0);
        }
      }
    } catch (error) {
      e.error.textContent = error instanceof ApiRequestError
        ? error.message
        : (isEditing ? "No fue posible actualizar el paciente." : "No fue posible registrar el paciente.");
      e.error.hidden = false;
    } finally {
      loading = false;
      e.save.disabled = false;
    }
  }
}

function createStatusBadge(document, statusInfo) {
  const badge = document.createElement("span");
  badge.className = statusInfo.badgeClass;
  badge.textContent = statusInfo.label;
  return badge;
}

function createProfileSlot(document, patientId, patientName, canRead, onOpenProfile) {
  const slot = document.createElement("div");
  slot.dataset.patientProfileSlot = "true";
  slot.dataset.patientId = patientId;
  if (!canRead) {
    slot.hidden = true;
    return slot;
  }

  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-outline-primary btn-sm";
  button.dataset.action = "view-patient-profile";
  button.dataset.patientId = patientId;
  button.setAttribute("aria-label", `Ver perfil de ${patientName}`);
  button.textContent = "Ver perfil";
  button.addEventListener("click", () => onOpenProfile(patientId));

  slot.append(button);
  return slot;
}

function formatIsoDate(isoString) {
  if (!isoString || typeof isoString !== "string") {
    return "";
  }
  return isoString.slice(0, 10);
}

function elements(document) {
  const s = {
    open: "#new-patient-button",
    dialog: "#patient-editor-dialog",
    form: "#patient-editor-form",
    ownerQuery: "#patient-owner-query",
    ownerSearch: "#patient-owner-search",
    ownerOptions: "#patient-owner-id",
    name: "#patient-name",
    species: "#patient-species",
    breed: "#patient-breed",
    sex: "#patient-sex",
    birthDate: "#patient-birth-date",
    color: "#patient-color",
    microchip: "#patient-microchip",
    sterilized: "#patient-sterilized",
    save: "#save-patient-button",
    cancel: "#cancel-patient-button",
    error: "#patient-form-error",
    validation: "#patient-form-validation",
    notice: "#patient-notice"
  };
  const OPTIONAL_EDITOR_KEYS = new Set(["ownerQuery", "ownerSearch"]);
  const e = Object.fromEntries(Object.entries(s).map(([k, v]) => [k, document.querySelector(v)]));
  for (const [k, v] of Object.entries(e)) {
    if (!v && !OPTIONAL_EDITOR_KEYS.has(k)) throw new Error(`Falta ${k}`);
  }
  e.title = document.querySelector("#patient-editor-title");
  e.subtitle = document.querySelector("#patient-editor-subtitle");
  e.summary = document.querySelector("#patient-editor-summary");
  e.summaryAvatar = document.querySelector("#patient-summary-avatar");
  e.summaryName = document.querySelector("#patient-summary-name");
  e.summaryMeta = document.querySelector("#patient-summary-meta");
  e.sterilizedStatus = document.querySelector("#patient-sterilized-status");
  e.sterilized?.addEventListener("change", () => {
    if (e.sterilizedStatus) {
      e.sterilizedStatus.textContent = e.sterilized.checked ? "Sí" : "No";
    }
  });
  return e;
}

function searchElements(document) {
  const view = document.querySelector("#patients-view");
  if (!view) {
    return null;
  }
  const selectors = {
    navButton: "#patients-nav-button",
    home: "#dashboard-home",
    view: "#patients-view",
    backButton: "#patients-back-button",
    title: "#patients-title",
    searchForm: "#patient-search-form",
    queryInput: "#patient-search-query",
    speciesFilter: "#patient-species-filter",
    statusFilter: "#patient-status-filter",
    submitButton: "#patient-search-submit",
    clearButton: "#clear-patient-filters",
    initial: "#patients-initial",
    validation: "#patients-validation",
    forbidden: "#patients-forbidden",
    loading: "#patients-loading",
    empty: "#patients-empty",
    emptyClearButton: "#patients-empty-clear-btn",
    error: "#patients-error",
    errorMessage: "#patients-error-message",
    retryButton: "#retry-patients",
    content: "#patients-content",
    rows: "#patients-table-body",
    cards: "#patients-cards",
    pagination: "#patients-pagination",
    pageStatus: "#patients-page-status",
    previousButton: "#patients-previous-page",
    nextButton: "#patients-next-page"
  };
  const resolved = Object.fromEntries(
    Object.entries(selectors).map(([key, selector]) => [key, document.querySelector(selector)])
  );
  for (const [key, element] of Object.entries(resolved)) {
    if (!element) {
      throw new Error(`Falta elemento de búsqueda de pacientes: ${key}`);
    }
  }
  resolved.newPatientViewButton = document.querySelector("#patients-new-patient-button");
  resolved.sortSelect = document.querySelector("#patient-sort");
  resolved.directionSelect = document.querySelector("#patient-direction");
  resolved.sortButtons = Array.from(document.querySelectorAll("#patients-view [data-sort-field]"));
  return resolved;
}

function profileElements(document) {
  const view = document.querySelector("#patient-profile-view");
  if (!view) {
    return null;
  }
  const selectors = {
    view: "#patient-profile-view",
    title: "#patient-profile-title",
    subtitle: "#patient-profile-subtitle",
    statusBadge: "#patient-profile-status-badge",
    backButton: "#patient-profile-back-button",
    newConsultationButton: "#patient-profile-new-consultation-button",
    newAppointmentButton: "#patient-profile-new-appointment-button",
    loading: "#patient-profile-loading",
    forbidden: "#patient-profile-forbidden",
    notFound: "#patient-profile-not-found",
    error: "#patient-profile-error",
    errorMessage: "#patient-profile-error-message",
    errorCorrelation: "#patient-profile-error-correlation",
    retryButton: "#retry-patient-profile",
    content: "#patient-profile-content",
    alertsBanner: "#patient-profile-medical-alerts-banner",
    allergiesRow: "#patient-profile-allergies-row",
    allergiesValue: "#patient-profile-allergies-value",
    alertsRow: "#patient-profile-alerts-row",
    alertsValue: "#patient-profile-alerts-value",
    noAlerts: "#patient-profile-no-alerts",
    name: "#patient-profile-name",
    species: "#patient-profile-species",
    breed: "#patient-profile-breed",
    sex: "#patient-profile-sex",
    birthDate: "#patient-profile-birth-date",
    color: "#patient-profile-color",
    microchip: "#patient-profile-microchip",
    sterilized: "#patient-profile-sterilized",
    ownerName: "#patient-profile-owner-name",
    ownerDocument: "#patient-profile-owner-document",
    ownerPhone: "#patient-profile-owner-phone",
    ownerEmail: "#patient-profile-owner-email",
    recordMeta: "#patient-profile-record-meta",
    recordHistory: "#patient-profile-record-history",
    consultationsEmpty: "#patient-profile-consultations-empty",
    appointmentsEmpty: "#patient-profile-appointments-empty",
    vaccinesEmpty: "#patient-profile-vaccines-empty",
    prescriptionsEmpty: "#patient-profile-prescriptions-empty"
  };
  const resolved = Object.fromEntries(
    Object.entries(selectors).map(([key, selector]) => [key, document.querySelector(selector)])
  );
  for (const [key, element] of Object.entries(resolved)) {
    if (!element) {
      throw new Error(`Falta elemento de perfil de paciente: ${key}`);
    }
  }
  resolved.editButton = document.querySelector("#patient-profile-edit-button");
  resolved.speciesAvatar = document.querySelector("#patient-profile-species-avatar");
  resolved.notice = document.querySelector("#patient-profile-notice");
  resolved.historyCount = document.querySelector("#patient-profile-history-count");
  resolved.historyLoading = document.querySelector("#patient-profile-history-loading");
  resolved.historyForbidden = document.querySelector("#patient-profile-history-forbidden");
  resolved.historyError = document.querySelector("#patient-profile-history-error");
  resolved.historyErrorMessage = document.querySelector("#patient-profile-history-error-message");
  resolved.historyErrorCorrelation = document.querySelector("#patient-profile-history-error-correlation");
  resolved.historyRetry = document.querySelector("#patient-profile-history-retry");
  resolved.historyEmpty = document.querySelector("#patient-profile-history-empty");
  resolved.historyList = document.querySelector("#patient-profile-history-list");
  resolved.historyPagination = document.querySelector("#patient-profile-history-pagination");
  resolved.historyPageInfo = document.querySelector("#patient-profile-history-page-info");
  resolved.historyPrev = document.querySelector("#patient-profile-history-prev");
  resolved.historyNext = document.querySelector("#patient-profile-history-next");
  resolved.diagnosesList = document.querySelector("#patient-profile-diagnoses-list");
  resolved.diagnosesLoading = document.querySelector("#patient-profile-diagnoses-loading");
  resolved.diagnosesError = document.querySelector("#patient-profile-diagnoses-error");
  resolved.diagnosesErrorMessage = document.querySelector("#patient-profile-diagnoses-error-message");
  resolved.diagnosesErrorCorrelation = document.querySelector("#patient-profile-diagnoses-error-correlation");
  resolved.diagnosesRetry = document.querySelector("#patient-profile-diagnoses-retry");
  resolved.notFoundMessage = document.querySelector("#patient-profile-not-found-message");
  resolved.historyEmptyAction = document.querySelector("#patient-profile-history-empty-action");
  resolved.allergiesCount = document.querySelector("#patient-profile-allergies-count");
  resolved.allergyAddButton = document.querySelector("#patient-allergy-add-button");
  resolved.allergiesNotice = document.querySelector("#patient-profile-allergies-notice");
  resolved.allergiesLegacyBox = document.querySelector("#patient-profile-allergies-legacy-box");
  resolved.allergiesLegacyText = document.querySelector("#patient-profile-allergies-legacy-text");
  resolved.allergiesLoading = document.querySelector("#patient-profile-allergies-loading");
  resolved.allergiesError = document.querySelector("#patient-profile-allergies-error");
  resolved.allergiesErrorMessage = document.querySelector("#patient-profile-allergies-error-message");
  resolved.allergiesErrorCorrelation = document.querySelector("#patient-profile-allergies-error-correlation");
  resolved.allergiesRetry = document.querySelector("#retry-patient-allergies");
  resolved.allergiesEmpty = document.querySelector("#patient-profile-allergies-empty");
  resolved.allergiesList = document.querySelector("#patient-profile-allergies-list");
  resolved.allergyDialog = document.querySelector("#allergy-dialog");
  resolved.allergyDialogTitle = document.querySelector("#allergy-dialog-title");
  resolved.allergyDialogSubtitle = document.querySelector("#allergy-dialog-subtitle");
  resolved.allergyDialogClose = document.querySelector("#allergy-dialog-close-button");
  resolved.allergyContextCard = document.querySelector("#allergy-dialog-patient-context");
  resolved.allergyContextAvatar = document.querySelector("#allergy-context-avatar");
  resolved.allergyContextName = document.querySelector("#allergy-context-patient-name");
  resolved.allergyDialogError = document.querySelector("#allergy-dialog-error");
  resolved.allergyDialogErrorMsg = document.querySelector("#allergy-dialog-error-message");
  resolved.allergyDialogErrorCorr = document.querySelector("#allergy-dialog-error-correlation");
  resolved.allergyForm = document.querySelector("#allergy-form");
  resolved.allergyType = document.querySelector("#allergy-type-select");
  resolved.allergySeverity = document.querySelector("#allergy-severity-select");
  resolved.allergyAllergen = document.querySelector("#allergy-allergen-input");
  resolved.allergyReaction = document.querySelector("#allergy-reaction-input");
  resolved.allergyNotes = document.querySelector("#allergy-notes-input");
  resolved.allergyNotesCounter = document.querySelector("#allergy-notes-counter");
  resolved.allergyCancel = document.querySelector("#allergy-cancel-button");
  resolved.allergySubmit = document.querySelector("#allergy-submit-button");
  resolved.allergySubmitLabel = document.querySelector("#allergy-submit-label");
  resolved.allergySubmitSpinner = document.querySelector("#allergy-submit-spinner");
  resolved.allergyTypeError = document.querySelector("#allergy-type-error");
  resolved.allergySeverityError = document.querySelector("#allergy-severity-error");
  resolved.allergyAllergenError = document.querySelector("#allergy-allergen-error");
  resolved.headerTutor = document.querySelector("#patient-profile-header-tutor");
  resolved.headerTutorName = document.querySelector("#patient-profile-header-tutor-name");
  resolved.navContainer = document.querySelector("#patient-profile-nav");
  resolved.tabsContainer = document.querySelector("#patient-profile-tabs");
  resolved.tabSelect = document.querySelector("#patient-profile-tab-select");
  resolved.tabSelectTrigger = document.querySelector("#patient-profile-tab-select-trigger");
  resolved.tabSelectIcon = document.querySelector("#patient-profile-tab-select-icon");
  resolved.tabSelectLabel = document.querySelector("#patient-profile-tab-select-label");
  resolved.tabSelectMenu = document.querySelector("#patient-profile-tab-select-menu");
  resolved.summaryKpiWeight = document.querySelector("#patient-summary-kpi-weight");
  resolved.summaryKpiWeightMeta = document.querySelector("#patient-summary-kpi-weight-meta");
  resolved.summaryKpiVitals = document.querySelector("#patient-summary-kpi-vitals");
  resolved.summaryKpiVitalsMeta = document.querySelector("#patient-summary-kpi-vitals-meta");
  resolved.summaryKpiAppointment = document.querySelector("#patient-summary-kpi-appointment");
  resolved.summaryKpiAppointmentMeta = document.querySelector("#patient-summary-kpi-appointment-meta");
  resolved.summaryKpiControl = document.querySelector("#patient-summary-kpi-control");
  resolved.summaryKpiControlMeta = document.querySelector("#patient-summary-kpi-control-meta");
  resolved.summaryWeightBadge = document.querySelector("#patient-summary-weight-badge");
  resolved.summaryWeightEmpty = document.querySelector("#patient-summary-weight-empty");
  resolved.summaryWeightChart = document.querySelector("#patient-summary-weight-chart");
  resolved.summaryWeightStrip = document.querySelector("#patient-summary-weight-strip");
  resolved.summaryWeightDelta = document.querySelector("#patient-summary-weight-delta");
  resolved.summaryVitalsRow = document.querySelector("#patient-summary-vitals-row");
  resolved.summaryVitalsDetails = document.querySelector("#patient-summary-vitals-details");
  resolved.summaryVitalsDetailsSummary = document.querySelector("#patient-summary-vitals-details-summary");
  resolved.summaryVitalsList = document.querySelector("#patient-summary-vitals-list");
  resolved.summaryConsultationsEmpty = document.querySelector("#patient-summary-consultations-empty");
  resolved.summaryConsultationsList = document.querySelector("#patient-summary-consultations-list");
  resolved.summaryGoHistory = document.querySelector("#patient-summary-go-history");
  resolved.summaryAppointmentsEmpty = document.querySelector("#patient-summary-appointments-empty");
  resolved.summaryAppointmentsList = document.querySelector("#patient-summary-appointments-list");
  resolved.summaryControlsEmpty = document.querySelector("#patient-summary-controls-empty");
  resolved.summaryControlsList = document.querySelector("#patient-summary-controls-list");
  resolved.summaryAgendaEmpty = document.querySelector("#patient-summary-agenda-empty");
  resolved.summaryAgendaList = document.querySelector("#patient-summary-agenda-list");
  return resolved;
}

function validPatientPage(value) {
  if (
    !value
    || !Array.isArray(value.content)
    || !Number.isInteger(value.page)
    || !Number.isInteger(value.totalPages)
  ) {
    throw new ApiRequestError({
      kind: "INVALID_RESPONSE",
      code: "INVALID_RESPONSE",
      message: "Respuesta del padrón de pacientes no válida."
    });
  }
  return value;
}

function validPatientProfile(value) {
  if (
    !value
    || typeof value.id !== "string"
    || typeof value.name !== "string"
    || !value.owner
    || typeof value.owner.fullName !== "string"
  ) {
    throw new ApiRequestError({
      kind: "INVALID_RESPONSE",
      code: "INVALID_RESPONSE",
      message: "Respuesta del perfil del paciente no válida."
    });
  }
  return value;
}

function bindPatientValidationDescriptions(document) {
  const form = document.querySelector("#patient-editor-form");
  if (!form) return;
  const fields = [
    ["#patient-owner-id", "patient-owner-id-feedback"],
    ["#patient-name", "patient-name-feedback"],
    ["#patient-species", "patient-species-feedback"],
    ["#patient-sex", "patient-sex-feedback"]
  ];
  const feedback = [...form.querySelectorAll(".invalid-feedback")];
  fields.forEach(([selector, id], index) => {
    const field = form.querySelector(selector);
    const message = feedback[index];
    if (field && message) {
      message.id = id;
      field.setAttribute("aria-describedby", id);
    }
  });
}

bindPatientValidationDescriptions(document);
