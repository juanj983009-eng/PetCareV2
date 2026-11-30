import { ApiRequestError } from "./api-client.js";
import { showToast } from "./notifications-toast.js";
import { getLocale } from "./i18n.js";

const OWNER_READ = "OWNER_READ";
const OWNER_CREATE = "OWNER_CREATE";
const OWNER_UPDATE = "OWNER_UPDATE";
const ALLOWED_SORT_FIELDS = new Set(["name", "document", "phone"]);
const ALLOWED_SORT_DIRECTIONS = new Set(["asc", "desc"]);

export function createOwnersController({ document, client }) {
  const e = elements(document);
  let permitted = false;
  let canCreate = false;
  let canUpdate = false;
  let page = 0;
  let totalPages = 0;
  let currentSortBy = "name";
  let currentDirection = "asc";
  let loading = false;
  let activeSearchId = 0;
  let sessionGeneration = 0;
  let editorRequestId = 0;
  let submitting = false;
  let editingOwnerId = null;
  let selectedOwner = null;
  let lastSelectedOwnerId = null;
  let editTrigger = null;
  const ownersById = new Map();

  e.open.addEventListener("click", open);
  e.back.addEventListener("click", home);
  e.form.addEventListener("submit", submit);
  e.search.addEventListener("input", () => {
    e.search.setCustomValidity("");
    if (e.search.checkValidity()) resetSearchValidation();
  });
  e.clear?.addEventListener("click", clearSearch);
  e.retry.addEventListener("click", () => search(page));
  e.previous.addEventListener("click", () => search(page - 1));
  e.next.addEventListener("click", () => search(page + 1));
  e.newOwner.addEventListener("click", openCreateEditor);
  e.cancelOwner.addEventListener("click", () => closeEditor({ restoreFocus: true }));
  e.editor.addEventListener("submit", submitEditor);
  e.rows.addEventListener("click", handleEditAction);
  e.cards.addEventListener("click", handleEditAction);
  e.detailEditButton?.addEventListener("click", () => {
    if (selectedOwner) openEditOwner(selectedOwner.id, e.detailEditButton);
  });
  e.sortButtons?.forEach((btn) => {
    btn.addEventListener("click", () => {
      handleColumnSort(btn.dataset.sortField);
    });
  });
  syncSortHeadersUI();

  return Object.freeze({
    sessionReady,
    sessionEnded,
    openEditOwnerById: (ownerId) => openEditOwner(ownerId, null),
    openDirectory: open,
    openActiveContact,
    hasSelectedOwner: () => Boolean(selectedOwner),
    getSelectedOwner: () => selectedOwner,
    selectOwnerById: (ownerId) => {
      const found = ownersById.get(String(ownerId));
      if (found) selectOwner(found);
    },
    clearSelection
  });

  function sessionReady(identity) {
    sessionGeneration += 1;
    editorRequestId += 1;
    activeSearchId += 1;
    loading = false;
    submitting = false;
    e.save.disabled = false;
    totalPages = 0;
    clearSelection();
    ownersById.clear();
    e.rows.replaceChildren();
    e.cards.replaceChildren();
    e.search.value = "";
    resetSearchValidation();
    closeEditor({ restoreFocus: false });

    const authorities = new Set(identity?.authorities ?? []);
    permitted = authorities.has(OWNER_READ);
    canCreate = authorities.has(OWNER_CREATE);
    canUpdate = authorities.has(OWNER_UPDATE);
    e.open.hidden = !permitted;
    e.newOwner.hidden = !canCreate;
    const overview = document.querySelector("#owners-overview");
    if (overview) overview.hidden = !permitted;
    resetOverviewMetrics();
    const hint = document.querySelector("#owners-selection-hint");
    if (hint) hint.hidden = true;
    state("initial");
    home();
  }

  function sessionEnded() {
    sessionGeneration += 1;
    editorRequestId += 1;
    activeSearchId += 1;
    loading = false;
    submitting = false;
    e.save.disabled = false;
    permitted = false;
    canCreate = false;
    canUpdate = false;
    editingOwnerId = null;
    editTrigger = null;
    clearSelection();
    ownersById.clear();
    e.open.hidden = true;
    e.newOwner.hidden = true;
    e.view.hidden = true;
    e.home.hidden = false;
    if (e.notice) e.notice.hidden = true;
    const hint = document.querySelector("#owners-selection-hint");
    if (hint) hint.hidden = true;
    e.rows.replaceChildren();
    e.cards.replaceChildren();
    e.search.value = "";
    resetSearchValidation();
    const overview = document.querySelector("#owners-overview");
    if (overview) overview.hidden = true;
    resetOverviewMetrics();
    state("initial");
    closeEditor({ restoreFocus: false });
  }

  function open() {
    if (!permitted) return;
    resetSearchValidation();
    const hint = document.querySelector("#owners-selection-hint");
    if (hint) hint.hidden = true;
    e.home.hidden = true;
    e.view.hidden = false;
    e.title.focus({ preventScroll: true });
    if (!loading && e.rows.childElementCount === 0 && e.empty.hidden && e.error.hidden) {
      totalPages = 0;
      search(0);
    }
  }

  function home() {
    e.view.hidden = true;
    e.home.hidden = false;
    if (e.notice) e.notice.hidden = true;
  }

  function submit(event) {
    event.preventDefault();
    if (e.notice) e.notice.hidden = true;
    e.search.value = e.search.value.trim();
    e.search.setCustomValidity(e.search.value.length === 1 ? "Ingresa al menos 2 caracteres o deja el campo vacío para ver todos." : "");
    if (!e.form.checkValidity()) {
      e.form.classList.add("was-validated");
      e.search.setAttribute("aria-invalid", "true");
      e.search.focus();
      return;
    }
    resetSearchValidation();
    totalPages = 0;
    search(0);
  }

  function resetSearchValidation() {
    e.search.setCustomValidity("");
    e.form.classList.remove("was-validated");
    e.search.removeAttribute("aria-invalid");
  }

  function syncSortHeadersUI() {
    if (!e.sortButtons) return;
    const iconNeutral = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/></svg>';
    const iconAsc = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
    const iconDesc = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';

    for (const btn of e.sortButtons) {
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
    if (!permitted || !ALLOWED_SORT_FIELDS.has(rawField)) return;
    if (currentSortBy === rawField) {
      currentDirection = currentDirection === "asc" ? "desc" : "asc";
    } else {
      currentSortBy = rawField;
      currentDirection = "asc";
    }
    if (e.sort) e.sort.value = currentSortBy;
    if (e.direction) e.direction.value = currentDirection;
    syncSortHeadersUI();
    totalPages = 0;
    search(0);
  }

  function clearSearch() {
    activeSearchId += 1;
    loading = false;
    e.search.value = "";
    currentSortBy = "name";
    currentDirection = "asc";
    if (e.sort) e.sort.value = "name";
    if (e.direction) e.direction.value = "asc";
    page = 0;
    totalPages = 0;
    resetSearchValidation();
    syncSortHeadersUI();
    clearSelection();
    e.rows.replaceChildren();
    e.cards.replaceChildren();
    ownersById.clear();
    const hint = document.querySelector("#owners-selection-hint");
    if (hint) hint.hidden = true;
    resetOverviewMetrics();
    if (permitted) {
      search(0);
    } else {
      state("initial");
    }
  }

  async function search(requestedPage, { keepNotice = false } = {}) {
    if (loading || requestedPage < 0 || (totalPages > 0 && requestedPage >= totalPages)) return;
    if (!keepNotice && e.notice) e.notice.hidden = true;
    loading = true;
    const searchId = ++activeSearchId;
    state("loading");
    try {
      const safeSortBy = ALLOWED_SORT_FIELDS.has(currentSortBy)
        ? currentSortBy
        : (ALLOWED_SORT_FIELDS.has(e.sort?.value) ? e.sort.value : "name");
      const safeDirection = ALLOWED_SORT_DIRECTIONS.has(currentDirection)
        ? currentDirection
        : (ALLOWED_SORT_DIRECTIONS.has(e.direction?.value) ? e.direction.value : "asc");
      const q = new URLSearchParams({
        query: e.search.value.trim(),
        page: String(requestedPage),
        size: "6",
        sortBy: safeSortBy,
        direction: safeDirection
      });
      const result = valid(await client.requestJson(`/api/v1/owners?${q}`));
      if (searchId !== activeSearchId || !permitted) return;
      page = result.page;
      totalPages = result.totalPages;
      render(result.content);
      pagination(result);
      renderOverview(result);
      if (e.resultCount) e.resultCount.textContent = `${result.totalElements} ${result.totalElements === 1 ? "resultado" : "resultados"}`;
      state(result.content.length ? "content" : "empty");
    } catch (error) {
      if (searchId !== activeSearchId || !permitted) return;
      e.errorMessage.textContent = error instanceof ApiRequestError
        ? error.message
        : "No fue posible buscar propietarios.";
      state("error");
    } finally {
      if (searchId === activeSearchId) loading = false;
    }
  }

  function render(owners) {
    e.rows.replaceChildren();
    e.cards.replaceChildren();
    ownersById.clear();

    for (const owner of owners) {
      const ownerId = String(owner.id ?? "");
      ownersById.set(ownerId, owner);
      e.rows.append(createTableRow(owner));
      e.cards.append(createMobileCard(owner));
    }

    if (selectedOwner) {
      const fresh = ownersById.get(String(selectedOwner.id));
      if (fresh) {
        selectOwner(fresh);
      } else {
        clearSelection();
      }
    } else {
      clearSelection();
    }
  }

  function selectOwner(owner) {
    if (!owner) {
      clearSelection();
      return;
    }
    selectedOwner = owner;
    lastSelectedOwnerId = String(owner.id);

    const hint = document.querySelector("#owners-selection-hint");
    if (hint) hint.hidden = true;

    if (e.detailPlaceholder) e.detailPlaceholder.hidden = true;
    if (e.detailCard) {
      e.detailCard.hidden = false;
      if (e.detailId) {
        const shortId = owner.id ? String(owner.id).slice(0, 8).toUpperCase() : "—";
        e.detailId.textContent = `ID: #${shortId}`;
      }
      if (e.detailAvatar) {
        e.detailAvatar.textContent = ownerInitials(owner) || "—";
      }
      if (e.detailName) {
        e.detailName.textContent = ownerFullName(owner);
      }
      if (e.detailDocument) {
        const doc = [owner.documentType, owner.documentNumber].filter(Boolean).join(" ");
        e.detailDocument.textContent = doc || "Sin documento";
      }
      if (e.detailPhone) {
        e.detailPhone.textContent = owner.phone || "Sin teléfono";
      }
      if (e.detailEmail) {
        e.detailEmail.textContent = owner.email || "Sin correo";
      }
      if (e.detailAddress) {
        e.detailAddress.textContent = owner.address || "Sin dirección registrada";
      }
      if (e.detailNotifications) {
        e.detailNotifications.textContent = owner.notificationsAccepted
          ? "Aceptadas (SMS / correo)"
          : "No autorizadas";
      }
      if (e.detailEditButton) {
        e.detailEditButton.hidden = !canUpdate;
        if (e.detailEditLabel) {
          e.detailEditLabel.textContent = "Editar propietario";
        }
      }
    }

    for (const row of e.rows.querySelectorAll("tr")) {
      const isMatch = row.dataset.ownerId === String(owner.id);
      row.classList.toggle("is-selected", isMatch);
      row.setAttribute("aria-selected", String(isMatch));
    }
    for (const card of e.cards.querySelectorAll(".card, .pc-owner-card")) {
      const isMatch = card.dataset.ownerId === String(owner.id);
      card.classList.toggle("is-selected", isMatch);
      card.setAttribute("aria-selected", String(isMatch));
    }
  }

  function clearSelection() {
    selectedOwner = null;
    lastSelectedOwnerId = null;
    if (e.detailPlaceholder) e.detailPlaceholder.hidden = false;
    if (e.detailCard) e.detailCard.hidden = true;
    for (const row of e.rows.querySelectorAll("tr")) {
      row.classList.remove("is-selected");
      row.setAttribute("aria-selected", "false");
    }
    for (const card of e.cards.querySelectorAll(".card, .pc-owner-card")) {
      card.classList.remove("is-selected");
      card.setAttribute("aria-selected", "false");
    }
  }

  function createTableRow(owner) {
    const ownerId = String(owner.id ?? "");
    const isSelected = selectedOwner && String(selectedOwner.id) === ownerId;
    const name = ownerFullName(owner);
    const documentText = [owner.documentType, owner.documentNumber].filter(Boolean).join(" ") || "Sin documento";

    const row = document.createElement("tr");
    row.className = `pc-owner-row ${isSelected ? "is-selected" : ""}`.trim();
    row.dataset.ownerId = ownerId;
    row.tabIndex = 0;
    row.setAttribute("role", "row");
    row.setAttribute("aria-selected", isSelected ? "true" : "false");

    row.addEventListener("click", (evt) => {
      if (!evt.target.closest("button, a")) {
        selectOwner(owner);
      }
    });
    row.addEventListener("keydown", (evt) => {
      if ((evt.key === "Enter" || evt.key === " ") && !evt.target.closest("button, a")) {
        evt.preventDefault();
        selectOwner(owner);
      }
    });

    const nameCell = document.createElement("td");
    nameCell.className = "pc-col-owner-name";
    const identity = document.createElement("div");
    identity.className = "pc-owner-identity";
    const avatar = document.createElement("span");
    avatar.className = "pc-owner-avatar";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = ownerInitials(owner);
    const label = document.createElement("strong");
    label.className = "pc-owner-name-label";
    label.textContent = name;
    label.title = name;
    identity.append(avatar, label);
    nameCell.append(identity);

    const docCell = document.createElement("td");
    docCell.className = owner.documentNumber ? "pc-col-owner-doc pc-data-mono" : "pc-col-owner-doc pc-owner-missing";
    docCell.textContent = owner.documentNumber ? documentText : "Sin documento";
    if (owner.documentNumber) docCell.title = documentText;

    const phoneCell = document.createElement("td");
    phoneCell.className = owner.phone ? "pc-col-owner-phone pc-data-mono" : "pc-col-owner-phone pc-owner-missing";
    phoneCell.textContent = owner.phone || "Sin teléfono";

    const emailCell = document.createElement("td");
    emailCell.className = owner.email ? "pc-col-owner-email" : "pc-col-owner-email pc-owner-missing";
    const emailSpan = document.createElement("span");
    emailSpan.className = "pc-owner-email-text";
    emailSpan.textContent = owner.email || "Sin correo";
    if (owner.email) emailSpan.title = owner.email;
    emailCell.append(emailSpan);

    const actionCell = document.createElement("td");
    actionCell.className = "text-end pc-col-owner-actions";
    actionCell.append(createOwnerActionElement(ownerId, name));

    row.append(nameCell, docCell, phoneCell, emailCell, actionCell);
    return row;
  }

  function createMobileCard(owner) {
    const ownerId = String(owner.id ?? "");
    const isSelected = selectedOwner && String(selectedOwner.id) === ownerId;
    const name = ownerFullName(owner);
    const documentText = [owner.documentType, owner.documentNumber].filter(Boolean).join(" ") || "Sin documento";

    const cardCol = document.createElement("div");
    cardCol.className = "col-12";
    const card = document.createElement("article");
    card.className = `card pc-owner-card ${isSelected ? "is-selected" : ""}`.trim();
    card.dataset.ownerId = ownerId;
    card.tabIndex = 0;
    card.setAttribute("aria-selected", isSelected ? "true" : "false");

    card.addEventListener("click", (evt) => {
      if (!evt.target.closest("button, a")) {
        selectOwner(owner);
      }
    });
    card.addEventListener("keydown", (evt) => {
      if ((evt.key === "Enter" || evt.key === " ") && !evt.target.closest("button, a")) {
        evt.preventDefault();
        selectOwner(owner);
      }
    });

    const body = document.createElement("div");
    body.className = "card-body";

    const header = document.createElement("div");
    header.className = "d-flex align-items-center gap-2 mb-2";

    const cardAvatar = document.createElement("span");
    cardAvatar.className = "pc-owner-avatar flex-shrink-0";
    cardAvatar.setAttribute("aria-hidden", "true");
    cardAvatar.textContent = ownerInitials(owner);

    const nameWrap = document.createElement("div");
    nameWrap.className = "min-w-0 flex-grow-1";
    const h3 = document.createElement("h3");
    h3.className = "h6 mb-0 text-truncate fw-bold";
    h3.textContent = name;
    nameWrap.append(h3);
    header.append(cardAvatar, nameWrap);
    body.append(header);

    for (const [text, css] of [
      [documentText, "small mb-1 text-secondary"],
      [owner.phone || "Sin teléfono", "small text-secondary mb-1"],
      [owner.email || "Sin correo", "small text-secondary mb-2 text-break"]
    ]) {
      const p = document.createElement("p");
      p.className = css;
      p.textContent = text;
      body.append(p);
    }

    const actionsWrap = document.createElement("div");
    actionsWrap.className = "d-flex flex-wrap align-items-center gap-2 pt-2 border-top";

    const selectBtn = document.createElement("button");
    selectBtn.type = "button";
    selectBtn.className = "btn btn-sm btn-outline-primary pc-owner-select-button flex-fill";
    selectBtn.textContent = "Ver detalle";
    selectBtn.setAttribute("aria-label", `Ver detalle de ${name}`);
    selectBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      selectOwner(owner);
    });
    actionsWrap.append(selectBtn);

    const editAction = createOwnerActionElement(ownerId, name);
    if (editAction.nodeType === Node.ELEMENT_NODE && editAction.tagName === "BUTTON") {
      editAction.classList.add("flex-fill");
    }
    actionsWrap.append(editAction);

    body.append(actionsWrap);
    card.append(body);
    cardCol.append(card);
    return cardCol;
  }

  function ownerFullName(owner) {
    return `${owner.firstName ?? ""} ${owner.lastName ?? ""}`.trim() || "Sin nombre";
  }

  function createOwnerActionElement(ownerId, ownerName = "") {
    if (canUpdate && ownerId) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-sm btn-outline-primary d-inline-flex align-items-center justify-content-center gap-1 pc-owner-edit-btn";
      button.dataset.action = "edit-owner";
      button.dataset.ownerId = ownerId;
      const accessibleLabel = ownerName ? `Editar a ${ownerName}` : "Editar propietario";
      button.setAttribute("aria-label", accessibleLabel);
      button.title = accessibleLabel;
      button.innerHTML = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg><span>Editar</span>`;
      return button;
    }
    const label = document.createElement("span");
    label.className = "small text-secondary";
    label.textContent = "Solo lectura";
    return label;
  }

  function handleEditAction(event) {
    const button = event.target?.closest?.("[data-action='edit-owner']");
    if (!button) return;
    const ownerId = button.dataset.ownerId;
    if (ownerId) {
      openEditOwner(ownerId, button);
    }
  }

  function pagination(result) {
    e.previous.disabled = result.page <= 0;
    e.next.disabled = result.page + 1 >= result.totalPages;
    const pageSize = Number.isInteger(result.size) && result.size > 0 ? result.size : (result.content.length || 6);
    const startRange = result.totalElements === 0 ? 0 : result.page * pageSize + 1;
    const endRange = Math.min(startRange + result.content.length - 1, result.totalElements);
    e.pageStatus.textContent = result.totalPages
      ? `Mostrando ${startRange}–${endRange} de ${result.totalElements} ${result.totalElements === 1 ? "propietario" : "propietarios"} · Página ${result.page + 1} de ${result.totalPages}`
      : "Sin resultados";
  }

  function renderOverview(result) {
    const overview = document.querySelector("#owners-overview");
    if (overview) overview.setAttribute("aria-busy", "false");
    const values = {
      "owners-summary-total": result.totalElements,
      "owners-summary-phone": result.content.filter(owner => owner.phone?.trim()).length,
      "owners-summary-email": result.content.filter(owner => owner.email?.trim()).length,
      "owners-summary-document": result.content.filter(owner => owner.documentNumber?.trim()).length
    };
    for (const [id, value] of Object.entries(values)) {
      const element = document.getElementById(id);
      if (!element) continue;
      const wasLoading = element.classList.contains("is-kpi-loading");
      const prevText = element.textContent;
      element.classList.remove("is-kpi-loading");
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

  function ownerInitials(owner) {
    return [owner.firstName, owner.lastName].map(value => Array.from(value?.trim() ?? "")[0] ?? "").join("").toLocaleUpperCase("es");
  }

  function resetOverviewMetrics(isLoading = false) {
    const overview = document.querySelector("#owners-overview");
    if (overview) overview.setAttribute("aria-busy", isLoading ? "true" : "false");
    for (const id of ["owners-summary-total", "owners-summary-phone", "owners-summary-email", "owners-summary-document"]) {
      const metric = document.getElementById(id);
      if (!metric) continue;
      metric.classList.remove("is-kpi-reveal");
      metric.classList.toggle("is-kpi-loading", isLoading);
      metric.textContent = "—";
    }
  }

  function state(value) {
    const overview = document.querySelector("#owners-overview");
    if (overview) {
      overview.hidden = !permitted;
    }
    if (value === "loading") {
      resetOverviewMetrics(true);
    } else if (value === "initial" || value === "error") {
      resetOverviewMetrics(false);
    }
    if (e.initial) e.initial.hidden = value !== "initial";
    e.loading.hidden = value !== "loading";
    e.empty.hidden = value !== "empty";
    e.content.hidden = value !== "content";
    e.error.hidden = value !== "error";
  }

  function resetEditorValidation() {
    e.editor.classList.remove("was-validated");
    e.formError.hidden = true;
    e.validation.hidden = true;
    for (const input of e.editor.querySelectorAll("input")) {
      input.removeAttribute("aria-invalid");
    }
  }

  function openCreateEditor() {
    if (!canCreate) return;
    editorRequestId += 1;
    submitting = false;
    e.save.disabled = false;
    editingOwnerId = null;
    editTrigger = e.newOwner;
    e.editor.reset();
    resetEditorValidation();
    if (e.dialogTitle) e.dialogTitle.textContent = "Nuevo propietario";
    e.save.textContent = "Registrar propietario";
    e.dialog.showModal();
    e.firstName.focus();
  }

  function openEditOwner(ownerId, trigger) {
    if (!canUpdate) return;
    const owner = ownersById.get(String(ownerId));
    if (!owner) return;
    editorRequestId += 1;
    submitting = false;
    e.save.disabled = false;
    editingOwnerId = String(owner.id);
    lastSelectedOwnerId = String(owner.id);
    editTrigger = trigger ?? null;
    e.editor.reset();
    resetEditorValidation();
    if (e.dialogTitle) e.dialogTitle.textContent = "Editar propietario";
    e.save.textContent = "Guardar cambios";
    e.firstName.value = owner.firstName ?? "";
    e.lastName.value = owner.lastName ?? "";
    e.documentType.value = owner.documentType ?? "";
    e.documentNumber.value = owner.documentNumber ?? "";
    e.phone.value = owner.phone ?? "";
    e.email.value = owner.email ?? "";
    e.address.value = owner.address ?? "";
    e.notifications.checked = Boolean(owner.notificationsAccepted);
    e.dialog.showModal();
    e.firstName.focus();
  }

  function openActiveContact() {
    const hint = document.querySelector("#owners-selection-hint");
    if (lastSelectedOwnerId && ownersById.has(lastSelectedOwnerId)) {
      if (hint) hint.hidden = true;
      open();
      openEditOwner(lastSelectedOwnerId, null);
    } else {
      open();
      if (hint) {
        hint.hidden = false;
        hint.focus({ preventScroll: true });
      }
    }
  }

  function closeEditor({ restoreFocus = false } = {}) {
    editorRequestId += 1;
    submitting = false;
    e.save.disabled = false;
    if (e.dialog.open) e.dialog.close();
    e.phone.value = "";
    const target = editTrigger;
    editingOwnerId = null;
    editTrigger = null;
    if (restoreFocus && target && typeof target.focus === "function") {
      target.focus({ preventScroll: true });
    }
  }

  async function submitEditor(event) {
    event.preventDefault();
    const isEditing = editingOwnerId !== null;
    if (submitting || (isEditing ? !canUpdate : !canCreate)) return;
    e.editor.classList.add("was-validated");
    if (!editorIsValid(isEditing)) return;
    const payload = {
      firstName: e.firstName.value,
      lastName: e.lastName.value,
      documentType: e.documentType.value,
      documentNumber: e.documentNumber.value,
      phone: e.phone.value,
      email: e.email.value,
      address: e.address.value,
      notificationsAccepted: e.notifications.checked,
      confirmPhoneDuplicate: false
    };
    await sendOwnerRequest(payload, isEditing ? editingOwnerId : null);
  }

  function editorIsValid(isEditing = false) {
    const invalid = [...e.editor.querySelectorAll("input")].filter((input) => !input.checkValidity());
    for (const input of e.editor.querySelectorAll("input")) {
      if (invalid.includes(input)) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }
    if (!invalid.length) {
      e.validation.hidden = true;
      return true;
    }
    const verb = isEditing ? "guardar los cambios del propietario" : "registrar el propietario";
    e.validation.textContent = `Corrige ${invalid.length === 1 ? "el campo indicado" : "los campos indicados"} antes de ${verb}.`;
    e.validation.hidden = false;
    invalid[0].focus();
    return false;
  }

  async function sendOwnerRequest(payload, targetOwnerId) {
    const isEditing = targetOwnerId !== null;
    const requestGen = sessionGeneration;
    const requestId = ++editorRequestId;
    submitting = true;
    e.save.disabled = true;
    e.formError.hidden = true;
    try {
      const url = isEditing ? `/api/v1/owners/${encodeURIComponent(targetOwnerId)}` : "/api/v1/owners";
      const method = isEditing ? "PUT" : "POST";
      const saved = await client.requestJson(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (requestGen !== sessionGeneration || requestId !== editorRequestId || !permitted) return;

      closeEditor({ restoreFocus: false });
      if (isEditing) {
        if (e.notice) {
          e.notice.hidden = true;
          e.notice.textContent = "";
        }
        showToast({ variant: "success", message: "Datos del propietario actualizados correctamente.", document });
        if (e.search.value.trim().length !== 1) {
          await search(page, { keepNotice: true });
        } else {
          e.search.value = `${saved.firstName ?? ""} ${saved.lastName ?? ""}`.trim();
          totalPages = 0;
          await search(0, { keepNotice: true });
        }
      } else {
        e.search.value = `${saved.firstName ?? ""} ${saved.lastName ?? ""}`.trim();
        totalPages = 0;
        await search(0);
      }
    } catch (error) {
      if (requestGen !== sessionGeneration || requestId !== editorRequestId || !permitted) return;

      const confirmQuestion = isEditing
        ? "Ya existe un teléfono igual en la clínica. ¿Confirmas la actualización?"
        : "Ya existe un teléfono igual. ¿Confirmas el registro?";
      if (
        error instanceof ApiRequestError
        && error.status === 409
        && error.message.includes("teléfono")
      ) {
        if (requestGen !== sessionGeneration || requestId !== editorRequestId || !permitted) return;
        const confirmed = window.confirm(confirmQuestion);
        if (requestGen !== sessionGeneration || requestId !== editorRequestId || !permitted) return;
        if (confirmed) {
          payload.confirmPhoneDuplicate = true;
          submitting = false;
          e.save.disabled = false;
          return sendOwnerRequest(payload, targetOwnerId);
        }
      }

      if (requestGen !== sessionGeneration || requestId !== editorRequestId || !permitted) return;

      e.formError.textContent = error instanceof ApiRequestError
        ? error.message
        : (isEditing ? "No fue posible actualizar el propietario." : "No fue posible registrar el propietario.");
      e.formError.hidden = false;
    } finally {
      if (requestGen === sessionGeneration && requestId === editorRequestId) {
        submitting = false;
        e.save.disabled = false;
      }
    }
  }
}

function elements(document) {
  const selectors = {
    open: "#owners-nav-button",
    home: "#dashboard-home",
    view: "#owners-view",
    back: "#owners-back-button",
    title: "#owners-title",
    form: "#owner-search-form",
    search: "#owner-search",
    loading: "#owners-loading",
    empty: "#owners-empty",
    content: "#owners-content",
    error: "#owners-error",
    errorMessage: "#owners-error-message",
    retry: "#retry-owners",
    rows: "#owners-table-body",
    cards: "#owners-cards",
    previous: "#owners-previous-page",
    next: "#owners-next-page",
    pageStatus: "#owners-page-status",
    newOwner: "#new-owner-button",
    dialog: "#owner-editor-dialog",
    editor: "#owner-editor-form",
    formError: "#owner-form-error",
    validation: "#owner-form-validation",
    firstName: "#owner-first-name",
    lastName: "#owner-last-name",
    documentType: "#owner-document-type",
    documentNumber: "#owner-document-number",
    phone: "#owner-phone",
    email: "#owner-email",
    address: "#owner-address",
    notifications: "#owner-notifications",
    save: "#save-owner-button",
    cancelOwner: "#cancel-owner-button"
  };
  const result = Object.fromEntries(
    Object.entries(selectors).map(([key, value]) => [key, document.querySelector(value)])
  );
  for (const [key, value] of Object.entries(result)) {
    if (!value) throw new Error(`Falta ${key}`);
  }
  result.notice = document.querySelector("#owner-notice");
  result.sort = document.querySelector("#owner-sort");
  result.direction = document.querySelector("#owner-direction");
  result.sortButtons = Array.from(document.querySelectorAll("#owners-view [data-sort-field]"));
  result.clear = document.querySelector("#clear-owner-search");
  result.initial = document.querySelector("#owners-initial");
  result.resultCount = document.querySelector("#owners-result-count");
  result.dialogTitle = document.querySelector("#owner-editor-title");
  result.detailPanel = document.querySelector("#owners-detail-panel");
  result.detailPlaceholder = document.querySelector("#owners-detail-placeholder");
  result.detailCard = document.querySelector("#owners-detail-card");
  result.detailId = document.querySelector("#owners-detail-id");
  result.detailAvatar = document.querySelector("#owners-detail-avatar");
  result.detailName = document.querySelector("#owners-detail-name");
  result.detailDocument = document.querySelector("#owners-detail-document");
  result.detailPhone = document.querySelector("#owners-detail-phone");
  result.detailEmail = document.querySelector("#owners-detail-email");
  result.detailAddress = document.querySelector("#owners-detail-address");
  result.detailNotifications = document.querySelector("#owners-detail-notifications");
  result.detailEditButton = document.querySelector("#owners-detail-edit-button");
  result.detailEditLabel = document.querySelector("#owners-detail-edit-label");
  return result;
}

function valid(value) {
  if (
    !value
    || !Array.isArray(value.content)
    || !Number.isInteger(value.page)
    || !Number.isInteger(value.totalPages)
  ) {
    throw new ApiRequestError({
      kind: "INVALID_RESPONSE",
      code: "INVALID_RESPONSE",
      message: "Respuesta de propietarios inválida."
    });
  }
  return value;
}
