import { ApiRequestError } from "./api-client.js";
import { showToast } from "./notifications-toast.js";
import { getLocale } from "./i18n.js";

const USER_READ = "USER_READ";
const USER_MANAGE = "USER_MANAGE";
const ALLOWED_SORT_FIELDS = new Set(["firstName", "lastName", "email", "status", "createdAt"]);
const ALLOWED_SORT_DIRECTIONS = new Set(["asc", "desc"]);

export function createUsersController({ document, client, errors }) {
  const elements = findElements(document);
  const optional = {
    detailPlaceholder: document.querySelector("#users-detail-placeholder"),
    detailCard: document.querySelector("#users-detail-card"),
    detailId: document.querySelector("#users-detail-id"),
    detailAvatar: document.querySelector("#users-detail-avatar"),
    detailName: document.querySelector("#users-detail-name"),
    detailEmail: document.querySelector("#users-detail-email"),
    detailStatusBadge: document.querySelector("#users-detail-status-badge"),
    detailRole: document.querySelector("#users-detail-role"),
    detailBranch: document.querySelector("#users-detail-branch"),
    detailCreated: document.querySelector("#users-detail-created"),
    detailEditButton: document.querySelector("#users-detail-edit-button"),
    detailEditLabel: document.querySelector("#users-detail-edit-label"),
    detailStatusButton: document.querySelector("#users-detail-status-button"),
    detailStatusLabel: document.querySelector("#users-detail-status-label"),
    editorStatusSection: document.querySelector("#user-editor-status-section"),
    editorStatusCard: document.querySelector("#user-editor-status-card"),
    editorStatusActionTitle: document.querySelector("#user-editor-status-action-title"),
    editorStatusText: document.querySelector("#user-editor-status-text"),
    editorStatusButton: document.querySelector("#user-editor-status-button"),
    editorSummary: document.querySelector("#user-editor-summary"),
    summaryAvatar: document.querySelector("#user-summary-avatar"),
    summaryName: document.querySelector("#user-summary-name"),
    summaryMeta: document.querySelector("#user-summary-meta"),
    summaryStatus: document.querySelector("#user-summary-status"),
    identityHeadingText: document.querySelector("#user-identity-heading-text"),
    assignmentHeadingText: document.querySelector("#user-assignment-heading-text"),
    sort: document.querySelector("#user-sort"),
    direction: document.querySelector("#user-direction"),
    sortButtons: Array.from(document.querySelectorAll("#users-view [data-sort-field]"))
  };
  let canRead = false;
  let canManage = false;
  let loaded = false;
  let loading = false;
  let optionsLoadingPromise = null;
  let currentSortBy = "firstName";
  let currentDirection = "asc";
  let listRequestId = 0;
  let currentPage = 0;
  let totalPages = 0;
  let currentUsers = [];
  let selectedUser = null;
  let editingUser = null;
  let pendingStatusChange = null;
  let editorSubmitting = false;
  let statusSubmitting = false;
  let sessionGeneration = 0;
  let editorRequestId = 0;
  let statusRequestId = 0;

  const onRetryList = () => {
    if (!loaded) {
      openUsers();
    } else {
      loadPage(currentPage);
    }
  };
  const onPreviousPage = () => loadPage(currentPage - 1);
  const onNextPage = () => loadPage(currentPage + 1);
  const onNewUser = () => openEditor("create");
  const onDetailEdit = () => {
    if (selectedUser) openEditor(canManage ? "edit" : "view", selectedUser.id);
  };
  const onDetailStatus = () => {
    if (selectedUser) requestStatusChange(selectedUser);
  };
  const onEditorStatus = () => {
    if (canManage && editingUser && editingUser.status !== "BLOQUEADO") {
      requestStatusChange(editingUser);
    }
  };

  elements.openButton.addEventListener("click", openUsers);
  elements.backButton.addEventListener("click", showDashboard);
  elements.filters.addEventListener("submit", applyFilters);
  elements.filters.addEventListener("click", applyQuickStatus);
  elements.clearFilters.addEventListener("click", clearFilters);
  elements.retryList.addEventListener("click", onRetryList);
  elements.previousPage.addEventListener("click", onPreviousPage);
  elements.nextPage.addEventListener("click", onNextPage);
  optional.sortButtons?.forEach((btn) => {
    btn.addEventListener("click", onSortHeaderClick);
  });
  syncSortHeadersUI();
  elements.newButton.addEventListener("click", onNewUser);
  elements.form.addEventListener("submit", submitEditor);
  elements.cancelEditor.addEventListener("click", closeEditor);
  elements.editorDialog.addEventListener("cancel", closeEditor);
  elements.cancelStatus.addEventListener("click", closeStatusDialog);
  elements.statusDialog.addEventListener("cancel", closeStatusDialog);
  elements.confirmStatus.addEventListener("click", confirmStatusChange);

  optional.detailEditButton?.addEventListener("click", onDetailEdit);
  optional.detailStatusButton?.addEventListener("click", onDetailStatus);
  optional.editorStatusButton?.addEventListener("click", onEditorStatus);

  return Object.freeze({
    sessionReady,
    sessionEnded,
    open: openUsers,
    destroy,
    getSelectedUser: () => selectedUser,
    selectUserById: (userId) => {
      const found = currentUsers.find(u => u.id === userId);
      if (found) selectUser(found);
    },
    clearSelection
  });

  function sessionReady(identity) {
    sessionGeneration += 1;
    listRequestId += 1;
    loading = false;
    loaded = false;
    currentUsers = [];
    totalPages = 0;
    editingUser = null;
    pendingStatusChange = null;
    clearSelection();
    elements.rows.replaceChildren();
    elements.cards.replaceChildren();
    elements.filters?.reset();
    currentSortBy = "firstName";
    currentDirection = "asc";
    if (optional.sort) optional.sort.value = "firstName";
    if (optional.direction) optional.direction.value = "asc";
    syncSortHeadersUI();
    resetOverviewMetrics();
    clearNotice();
    closeEditor();
    closeStatusDialog();
    showListState("initial");

    const authorities = new Set(identity?.authorities ?? []);
    canRead = authorities.has(USER_READ);
    canManage = canRead && authorities.has(USER_MANAGE);
    elements.openButton.hidden = !canRead;
    elements.newButton.hidden = !canManage;
    showDashboard();
  }

  function sessionEnded() {
    sessionGeneration += 1;
    listRequestId += 1;
    loading = false;
    canRead = false;
    canManage = false;
    loaded = false;
    currentUsers = [];
    totalPages = 0;
    editingUser = null;
    pendingStatusChange = null;
    clearSelection();
    elements.openButton.hidden = true;
    elements.usersView.hidden = true;
    elements.homeView.hidden = false;
    elements.rows.replaceChildren();
    elements.cards.replaceChildren();
    elements.filters?.reset();
    currentSortBy = "firstName";
    currentDirection = "asc";
    if (optional.sort) optional.sort.value = "firstName";
    if (optional.direction) optional.direction.value = "asc";
    syncSortHeadersUI();
    resetOverviewMetrics();
    clearNotice();
    closeEditor();
    closeStatusDialog();
  }

  function resetOverviewMetrics(isLoading = false) {
    const overview = document.querySelector("#users-overview");
    if (overview) {
      if (!canRead) overview.hidden = true;
      overview.setAttribute("aria-busy", isLoading ? "true" : "false");
    }
    for (const id of ["users-summary-total", "users-summary-active", "users-summary-inactive", "users-summary-branches"]) {
      const metric = document.getElementById(id);
      if (!metric) continue;
      metric.classList.remove("is-kpi-reveal");
      metric.classList.toggle("is-kpi-loading", isLoading);
      metric.textContent = "—";
    }
  }

  async function openUsers() {
    if (!canRead) {
      return;
    }
    elements.homeView.hidden = true;
    elements.usersView.hidden = false;
    elements.usersTitle.focus({ preventScroll: true });
    if (!loaded && !loading) {
      showListState("loading");
      const ok = await loadOptions();
      if (ok && canRead && !loaded && !loading) {
        await loadPage(0);
      }
    }
  }

  function showDashboard() {
    elements.usersView.hidden = true;
    elements.homeView.hidden = false;
  }

  async function loadOptions() {
    if (optionsLoadingPromise) return optionsLoadingPromise;
    const requestId = listRequestId;
    optionsLoadingPromise = (async () => {
      try {
        const value = await client.requestJson("/api/v1/users/options");
        if (requestId !== listRequestId) {
          return false;
        }
        renderOptions(value);
        return true;
      } catch (error) {
        if (requestId === listRequestId) {
          showListError(error);
        }
        return false;
      } finally {
        optionsLoadingPromise = null;
      }
    })();
    return optionsLoadingPromise;
  }

  async function loadPage(page) {
    if (loading || page < 0 || (totalPages > 0 && page >= totalPages)) {
      return;
    }
    loading = true;
    const requestId = ++listRequestId;
    showListState("loading");
    try {
      const safeSortBy = ALLOWED_SORT_FIELDS.has(currentSortBy)
        ? currentSortBy
        : (ALLOWED_SORT_FIELDS.has(optional.sort?.value) ? optional.sort.value : "firstName");
      const safeDirection = ALLOWED_SORT_DIRECTIONS.has(currentDirection)
        ? currentDirection
        : (ALLOWED_SORT_DIRECTIONS.has(optional.direction?.value) ? optional.direction.value : "asc");
      const query = new URLSearchParams({
        page: String(page),
        size: "6",
        sortBy: safeSortBy,
        direction: safeDirection
      });
      appendIfPresent(query, "search", elements.search.value.trim());
      appendIfPresent(query, "roleId", elements.roleFilter.value);
      appendIfPresent(query, "status", elements.statusFilter.value);
      const result = validPage(await client.requestJson(`/api/v1/users?${query}`));
      if (requestId !== listRequestId || !canRead) return;
      currentPage = result.page;
      totalPages = result.totalPages;
      loaded = true;
      renderUsers(result.content);
      updatePagination(result);
      renderOverview(result);
      showListState(result.content.length === 0 ? "empty" : "content");
    } catch (error) {
      if (requestId === listRequestId && canRead) showListError(error);
    } finally {
      if (requestId === listRequestId) loading = false;
    }
  }

  function applyFilters(event) {
    event.preventDefault();
    totalPages = 0;
    loadPage(0);
  }

  function syncSortHeadersUI() {
    if (!optional.sortButtons) return;
    const iconNeutral = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/></svg>';
    const iconAsc = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
    const iconDesc = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';

    for (const btn of optional.sortButtons) {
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

  function onSortHeaderClick(event) {
    const btn = event.currentTarget;
    const rawField = btn?.dataset?.sortField;
    if (!canRead || !ALLOWED_SORT_FIELDS.has(rawField)) return;
    if (currentSortBy === rawField) {
      currentDirection = currentDirection === "asc" ? "desc" : "asc";
    } else {
      currentSortBy = rawField;
      currentDirection = "asc";
    }
    if (optional.sort) optional.sort.value = currentSortBy;
    if (optional.direction) optional.direction.value = currentDirection;
    syncSortHeadersUI();
    totalPages = 0;
    loadPage(0);
  }

  function clearFilters() {
    listRequestId += 1;
    loading = false;
    loaded = false;
    currentUsers = [];
    clearSelection();
    elements.filters.reset();
    currentSortBy = "firstName";
    currentDirection = "asc";
    if (optional.sort) optional.sort.value = "firstName";
    if (optional.direction) optional.direction.value = "asc";
    syncSortHeadersUI();
    totalPages = 0;
    elements.rows.replaceChildren();
    elements.cards.replaceChildren();
    if (canRead) {
      loadPage(0);
    } else {
      showListState("initial");
    }
  }

  function applyQuickStatus(event) {
    const button = event.target.closest?.("button[data-user-status]");
    if (!button || !elements.filters.contains(button) || !canRead || loading) return;
    elements.statusFilter.value = button.dataset.userStatus;
    totalPages = 0;
    loadPage(0);
  }

  function renderOverview(page) {
    const overview = document.querySelector("#users-overview");
    if (overview) overview.setAttribute("aria-busy", "false");
    const values = {
      "users-summary-total": page.totalElements,
      "users-summary-active": page.content.filter(user => user.status === "ACTIVO").length,
      "users-summary-inactive": page.content.filter(user => user.status !== "ACTIVO").length,
      "users-summary-branches": new Set(page.content.map(user => user.branch?.id).filter(Boolean)).size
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
    for (const button of elements.filters.querySelectorAll("[data-user-status]")) {
      button.setAttribute("aria-pressed", String(button.dataset.userStatus === elements.statusFilter.value));
    }
  }

  async function openEditor(mode, userId = null) {
    if (!canRead || (mode !== "view" && !canManage)) {
      return;
    }
    const generation = sessionGeneration;
    const requestId = ++editorRequestId;
    editingUser = null;
    editorSubmitting = false;
    errors.clearApiErrors(elements.form, elements.formErrors);
    elements.form.reset();
    elements.form.classList.remove("was-validated");
    setEditorLoading(true);
    openDialog(elements.editorDialog);
    try {
      const user = userId === null ? null : await client.requestJson(`/api/v1/users/${userId}`);
      if (generation !== sessionGeneration || requestId !== editorRequestId || !canRead) return;
      editingUser = user === null ? null : validUser(user);
      populateEditor(mode, editingUser);
    } catch (error) {
      if (generation !== sessionGeneration || requestId !== editorRequestId) return;
      closeEditor();
      showListError(error);
    } finally {
      if (generation === sessionGeneration && requestId === editorRequestId) setEditorLoading(false);
    }
  }

  function populateEditor(mode, user) {
    const readOnly = mode === "view";
    const isEditing = user !== null;
    elements.editorDialog.classList.toggle("pc-is-editing", isEditing && !readOnly);
    elements.editorTitle.textContent = user === null
      ? "Registrar usuario"
      : readOnly ? "Detalle del usuario" : "Editar usuario";
    if (optional.identityHeadingText) {
      optional.identityHeadingText.textContent = isEditing ? "Información personal" : "Identidad";
    }
    if (optional.assignmentHeadingText) {
      optional.assignmentHeadingText.textContent = isEditing ? "Rol y asignación" : "Asignación";
    }
    if (optional.editorSummary) {
      if (!isEditing) {
        optional.editorSummary.hidden = true;
      } else {
        optional.editorSummary.hidden = false;
        const initials = [user.firstName, user.lastName]
          .map((part) => Array.from((part || "").trim())[0] ?? "")
          .join("")
          .toUpperCase() || "US";
        if (optional.summaryAvatar) optional.summaryAvatar.textContent = initials;
        if (optional.summaryName) optional.summaryName.textContent = fullName(user);
        if (optional.summaryMeta) {
          optional.summaryMeta.textContent = `${user.role?.name || "Sin rol"} · ${user.branch?.name || "Sin sede"}`;
        }
        if (optional.summaryStatus) {
          const status = user.status || "INACTIVO";
          optional.summaryStatus.textContent = status === "ACTIVO"
            ? "Activo"
            : status === "BLOQUEADO" ? "Bloqueado" : "Inactivo";
          optional.summaryStatus.className = status === "ACTIVO"
            ? "pc-user-summary-status pc-user-summary-status--active"
            : status === "BLOQUEADO"
              ? "pc-user-summary-status pc-user-summary-status--blocked"
              : "pc-user-summary-status pc-user-summary-status--inactive";
        }
      }
    }
    elements.passwordGroup.hidden = user !== null;
    elements.initialPassword.required = user === null;
    elements.initialPassword.value = "";
    elements.firstName.value = user?.firstName ?? "";
    elements.lastName.value = user?.lastName ?? "";
    elements.email.value = user?.email ?? "";
    elements.role.value = user?.role?.id ?? "";
    elements.branch.value = user?.branch?.id ?? "";
    elements.version.value = String(user?.version ?? 0);
    for (const control of [elements.firstName, elements.lastName, elements.email, elements.role, elements.branch]) {
      control.disabled = readOnly;
    }
    elements.submitEditor.hidden = readOnly;
    elements.submitEditor.textContent = isEditing ? "Guardar cambios" : "Guardar usuario";
    elements.cancelEditor.textContent = readOnly ? "Cerrar" : "Cancelar";
    if (optional.editorStatusSection) {
      if (user === null || readOnly || !canManage) {
        optional.editorStatusSection.hidden = true;
      } else {
        optional.editorStatusSection.hidden = false;
        if (user.status === "BLOQUEADO") {
          if (optional.editorStatusCard) {
            optional.editorStatusCard.className = "pc-account-action-card pc-account-action-card--neutral";
          }
          if (optional.editorStatusActionTitle) {
            optional.editorStatusActionTitle.textContent = "Cuenta bloqueada";
          }
          if (optional.editorStatusText) {
            optional.editorStatusText.textContent = "Esta cuenta está bloqueada y no puede activarse ni desactivarse desde aquí.";
          }
          if (optional.editorStatusButton) {
            optional.editorStatusButton.hidden = true;
          }
        } else {
          const activate = user.status === "INACTIVO";
          if (optional.editorStatusCard) {
            optional.editorStatusCard.className = activate
              ? "pc-account-action-card pc-account-action-card--positive"
              : "pc-account-action-card pc-account-action-card--danger";
          }
          if (optional.editorStatusActionTitle) {
            optional.editorStatusActionTitle.textContent = activate ? "Activar cuenta" : "Desactivar cuenta";
          }
          if (optional.editorStatusText) {
            optional.editorStatusText.textContent = activate
              ? "Restablece el acceso de esta cuenta para nuevos inicios de sesión."
              : "Impide nuevos inicios de sesión sin eliminar el historial.";
          }
          if (optional.editorStatusButton) {
            optional.editorStatusButton.hidden = false;
            optional.editorStatusButton.textContent = activate ? "Activar usuario" : "Desactivar usuario";
            optional.editorStatusButton.className = activate
              ? "btn btn-sm btn-outline-success pc-user-activate flex-shrink-0"
              : "btn btn-sm btn-outline-danger pc-user-deactivate flex-shrink-0";
          }
        }
      }
    }
    elements.firstName.focus({ preventScroll: true });
  }

  async function submitEditor(event) {
    event.preventDefault();
    if (!canManage || editorSubmitting) {
      return;
    }
    errors.clearApiErrors(elements.form, elements.formErrors);
    elements.form.classList.add("was-validated");
    if (!elements.form.checkValidity()) {
      elements.form.querySelector(":invalid")?.focus();
      return;
    }
    const creating = editingUser === null;
    const payload = {
      firstName: elements.firstName.value,
      lastName: elements.lastName.value,
      email: elements.email.value,
      roleId: elements.role.value,
      branchId: elements.branch.value
    };
    if (creating) {
      payload.initialPassword = elements.initialPassword.value;
    } else {
      payload.version = Number(elements.version.value);
    }
    editorSubmitting = true;
    const generation = sessionGeneration;
    const requestId = editorRequestId;
    setEditorLoading(true);
    try {
      await client.requestJson(creating ? "/api/v1/users" : `/api/v1/users/${editingUser.id}`, {
        method: creating ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (generation !== sessionGeneration || requestId !== editorRequestId || !canManage) return;
      elements.initialPassword.value = "";
      closeEditor();
      const closedRequestId = editorRequestId;
      await loadPage(currentPage);
      if (generation !== sessionGeneration || closedRequestId !== editorRequestId) return;
      showNotice(creating ? "Usuario registrado correctamente." : "Usuario actualizado correctamente.");
    } catch (error) {
      if (generation !== sessionGeneration || requestId !== editorRequestId) return;
      const normalized = normalizeError(error);
      const summary = errors.applyApiError(elements.form, normalized, elements.formErrors);
      summary.tabIndex = -1;
      summary.focus();
    } finally {
      if (generation === sessionGeneration && requestId === editorRequestId) {
        editorSubmitting = false;
        setEditorLoading(false);
      }
    }
  }

  function requestStatusChange(user) {
    if (!canManage || user.status === "BLOQUEADO") {
      return;
    }
    const activate = user.status === "INACTIVO";
    statusRequestId += 1;
    pendingStatusChange = { user, action: activate ? "activate" : "deactivate" };
    elements.statusTitle.textContent = activate ? "Activar usuario" : "Desactivar usuario";
    elements.statusMessage.textContent = activate
      ? `¿Deseas activar la cuenta de ${user.firstName} ${user.lastName} (${user.email})?`
      : `¿Deseas desactivar la cuenta de ${user.firstName} ${user.lastName} (${user.email})? No podrá iniciar nuevas sesiones.`;
    elements.confirmStatus.textContent = activate ? "Activar" : "Desactivar";
    elements.confirmStatus.className = activate ? "btn btn-success" : "btn btn-danger";
    openDialog(elements.statusDialog);
    elements.confirmStatus.focus({ preventScroll: true });
  }

  async function confirmStatusChange() {
    if (!canManage || pendingStatusChange === null || statusSubmitting) {
      return;
    }
    const { user, action } = pendingStatusChange;
    const generation = sessionGeneration;
    const requestId = statusRequestId;
    statusSubmitting = true;
    elements.confirmStatus.disabled = true;
    try {
      await client.requestJson(`/api/v1/users/${user.id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: user.version })
      });
      if (generation !== sessionGeneration || requestId !== statusRequestId || !canManage) return;
      closeStatusDialog();
      if (elements.editorDialog.open) {
        closeEditor();
      }
      const closedRequestId = statusRequestId;
      await loadPage(currentPage);
      if (generation !== sessionGeneration || closedRequestId !== statusRequestId) return;
      showNotice(action === "activate" ? "Usuario activado." : "Usuario desactivado.");
    } catch (error) {
      if (generation !== sessionGeneration || requestId !== statusRequestId) return;
      closeStatusDialog();
      showListError(error);
    } finally {
      if (generation === sessionGeneration && requestId === statusRequestId) {
        statusSubmitting = false;
        elements.confirmStatus.disabled = false;
      }
    }
  }

  function closeEditor() {
    editorRequestId += 1;
    editorSubmitting = false;
    setEditorLoading(false);
    elements.form.reset();
    elements.initialPassword.value = "";
    editingUser = null;
    closeDialog(elements.editorDialog);
  }

  function closeStatusDialog() {
    statusRequestId += 1;
    statusSubmitting = false;
    elements.confirmStatus.disabled = false;
    pendingStatusChange = null;
    closeDialog(elements.statusDialog);
  }

  function renderOptions(value) {
    const roles = Array.isArray(value?.roles) ? value.roles : [];
    const branches = Array.isArray(value?.branches) ? value.branches : [];
    replaceSelectOptions(elements.roleFilter, roles, "Todos los roles");
    replaceSelectOptions(elements.role, roles, "Selecciona un rol");
    replaceSelectOptions(elements.branch, branches.filter((branch) => branch.active), "Selecciona una sede");
  }

  function renderUsers(users) {
    currentUsers = Array.isArray(users) ? users : [];
    elements.rows.replaceChildren();
    elements.cards.replaceChildren();
    for (const user of currentUsers) {
      elements.rows.append(createTableRow(user));
      elements.cards.append(createMobileCard(user));
    }
    if (selectedUser) {
      const fresh = currentUsers.find(u => u.id === selectedUser.id);
      if (fresh) {
        selectUser(fresh);
      } else {
        clearSelection();
      }
    } else {
      clearSelection();
    }
  }

  function selectUser(user) {
    if (!user) {
      clearSelection();
      return;
    }
    selectedUser = user;
    if (optional.detailPlaceholder) optional.detailPlaceholder.hidden = true;
    if (optional.detailCard) {
      optional.detailCard.hidden = false;
      if (optional.detailId) {
        const shortId = user.id ? user.id.slice(0, 8).toUpperCase() : "";
        optional.detailId.textContent = `#USR-${shortId}`;
      }
      if (optional.detailAvatar) {
        optional.detailAvatar.textContent = [user.firstName, user.lastName]
          .map(value => Array.from(value.trim())[0] ?? "")
          .join("")
          .toLocaleUpperCase("es");
      }
      if (optional.detailName) optional.detailName.textContent = fullName(user);
      if (optional.detailEmail) optional.detailEmail.textContent = user.email;
      if (optional.detailStatusBadge) optional.detailStatusBadge.replaceChildren(statusBadge(user.status));
      if (optional.detailRole) optional.detailRole.textContent = user.role?.name ?? "Sin rol";
      if (optional.detailBranch) optional.detailBranch.textContent = user.branch?.name ?? "Sin sede";
      if (optional.detailCreated) {
        optional.detailCreated.textContent = user.createdAt
          ? new Date(user.createdAt).toLocaleDateString("es-ES", { year: "numeric", month: "short", day: "numeric" })
          : "—";
      }
      if (optional.detailEditLabel) {
        optional.detailEditLabel.textContent = canManage ? "Editar usuario" : "Ver ficha completa";
      } else if (optional.detailEditButton) {
        optional.detailEditButton.textContent = canManage ? "Editar usuario" : "Ver ficha completa";
      }
      if (optional.detailStatusButton) {
        if (canManage && user.status !== "BLOQUEADO") {
          optional.detailStatusButton.hidden = false;
          const activate = user.status === "INACTIVO";
          optional.detailStatusButton.className = activate
            ? "btn btn-outline-success btn-sm w-100 d-inline-flex align-items-center justify-content-center gap-2"
            : "btn btn-outline-danger btn-sm w-100 d-inline-flex align-items-center justify-content-center gap-2";
          const statusText = activate ? "Activar usuario" : "Desactivar usuario";
          if (optional.detailStatusLabel) {
            optional.detailStatusLabel.textContent = statusText;
          } else {
            optional.detailStatusButton.textContent = statusText;
          }
        } else {
          optional.detailStatusButton.hidden = true;
        }
      }
    }
    for (const row of elements.rows.querySelectorAll("tr")) {
      const isMatch = row.dataset.userId === user.id;
      row.classList.toggle("is-selected", isMatch);
      row.setAttribute("aria-selected", String(isMatch));
    }
    for (const card of elements.cards.querySelectorAll(".user-card")) {
      const isMatch = card.dataset.userId === user.id;
      card.classList.toggle("is-selected", isMatch);
    }
  }

  function clearSelection() {
    selectedUser = null;
    if (optional.detailPlaceholder) optional.detailPlaceholder.hidden = false;
    if (optional.detailCard) optional.detailCard.hidden = true;
    for (const row of elements.rows.querySelectorAll("tr")) {
      row.classList.remove("is-selected");
      row.setAttribute("aria-selected", "false");
    }
    for (const card of elements.cards.querySelectorAll(".user-card")) {
      card.classList.remove("is-selected");
    }
  }

  function createTableRow(user) {
    const row = document.createElement("tr");
    row.dataset.userId = user.id;
    row.className = `pc-user-row ${user.id === selectedUser?.id ? "is-selected" : ""}`.trim();
    row.setAttribute("tabindex", "0");
    row.setAttribute("aria-selected", String(user.id === selectedUser?.id));
    row.addEventListener("click", (e) => {
      if (!e.target.closest("button")) {
        selectUser(user);
      }
    });
    row.addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && !e.target.closest("button")) {
        e.preventDefault();
        selectUser(user);
      }
    });

    const userCell = document.createElement("td");
    userCell.className = "pc-col-user-identity";
    const identity = document.createElement("div");
    identity.className = "pc-user-identity d-flex align-items-center gap-2";
    const avatar = document.createElement("span");
    avatar.className = "pc-user-avatar flex-shrink-0";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = [user.firstName, user.lastName].map(value => Array.from(value.trim())[0] ?? "").join("").toLocaleUpperCase("es");
    const meta = document.createElement("div");
    meta.className = "pc-user-meta min-w-0";
    const nameText = fullName(user);
    const label = document.createElement("strong");
    label.className = "pc-user-name text-truncate d-block";
    label.textContent = nameText;
    label.title = nameText;
    const email = document.createElement("span");
    email.className = "pc-user-email text-secondary small text-truncate d-block";
    email.textContent = user.email;
    if (user.email) email.title = user.email;
    meta.append(label, email);
    identity.append(avatar, meta);
    userCell.append(identity);

    const roleCell = document.createElement("td");
    roleCell.className = "pc-col-user-role";
    const roleName = user.role?.name ?? "Sin rol";
    const roleBadge = document.createElement("span");
    roleBadge.className = `pc-user-role ${user.role?.name === "ADMINISTRADOR" ? "pc-user-role-admin" : user.role?.name === "RECEPCIONISTA" ? "pc-user-role-reception" : ""}`.trim();
    roleBadge.textContent = roleName;
    roleBadge.title = roleName;
    roleCell.append(roleBadge);

    const branchName = user.branch?.name ?? "Sin sede";
    const branchCell = document.createElement("td");
    branchCell.className = "pc-col-user-branch";
    const branchSpan = document.createElement("span");
    branchSpan.className = "pc-user-branch-text";
    branchSpan.textContent = branchName;
    branchSpan.title = branchName;
    branchCell.append(branchSpan);

    const statusCell = document.createElement("td");
    statusCell.className = "pc-col-user-status";
    statusCell.append(statusBadge(user.status));

    row.append(userCell, roleCell, branchCell, statusCell);
    return row;
  }

  function createMobileCard(user) {
    const article = document.createElement("article");
    article.dataset.userId = user.id;
    article.className = `card user-card ${user.id === selectedUser?.id ? "is-selected" : ""}`.trim();
    article.addEventListener("click", (e) => {
      if (!e.target.closest("button")) {
        selectUser(user);
      }
    });

    const body = document.createElement("div");
    body.className = "card-body p-3";

    const identity = document.createElement("div");
    identity.className = "pc-user-mobile-identity d-flex align-items-center gap-2 mb-2";
    const avatar = document.createElement("span");
    avatar.className = "pc-user-avatar flex-shrink-0";
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = [user.firstName, user.lastName].map(value => Array.from(value.trim())[0] ?? "").join("").toLocaleUpperCase("es");
    const meta = document.createElement("div");
    meta.className = "min-w-0 flex-grow-1";
    const heading = document.createElement("h3");
    heading.className = "h6 mb-0 text-truncate fw-bold";
    heading.textContent = fullName(user);
    const email = document.createElement("p");
    email.className = "small text-secondary text-break mb-0";
    email.textContent = user.email;
    meta.append(heading, email);
    identity.append(avatar, meta);

    const details = document.createElement("div");
    details.className = "d-flex flex-wrap align-items-center justify-content-between gap-2 my-2 py-2 border-top border-bottom";
    const roleBadge = document.createElement("span");
    roleBadge.className = `pc-user-role ${user.role?.name === "ADMINISTRADOR" ? "pc-user-role-admin" : user.role?.name === "RECEPCIONISTA" ? "pc-user-role-reception" : ""}`.trim();
    roleBadge.textContent = user.role?.name ?? "Sin rol";
    const branch = document.createElement("span");
    branch.className = "small text-secondary";
    branch.textContent = `Sede: ${user.branch?.name ?? "Sin sede"}`;
    details.append(roleBadge, branch, statusBadge(user.status));

    const controls = document.createElement("div");
    controls.className = "d-flex flex-wrap align-items-center gap-2 pt-1";

    const selectButton = document.createElement("button");
    selectButton.type = "button";
    selectButton.className = "btn btn-sm btn-outline-primary pc-user-select-button flex-fill";
    selectButton.textContent = "Ver detalle";
    selectButton.setAttribute("aria-label", `Ver detalle de ${fullName(user)}`);
    selectButton.addEventListener("click", (e) => {
      e.stopPropagation();
      selectUser(user);
    });

    const editButton = actionButton(canManage ? "Editar" : "Ver", (e) => {
      e?.stopPropagation?.();
      openEditor(canManage ? "edit" : "view", user.id);
    }, "btn btn-sm btn-outline-secondary pc-user-edit-button flex-fill");
    editButton.setAttribute("aria-label", `${canManage ? "Editar" : "Ver"} a ${fullName(user)}`);

    controls.append(selectButton, editButton);

    body.append(identity, details, controls);
    article.append(body);
    return article;
  }

  function showListState(state) {
    const initial = document.querySelector("#users-initial");
    if (initial) initial.hidden = state !== "initial";
    if (state === "loading") {
      resetOverviewMetrics(true);
    } else if (state === "initial") {
      resetOverviewMetrics(false);
      clearSelection();
    }
    const overview = document.querySelector("#users-overview");
    if (overview) overview.hidden = false;
    elements.loading.hidden = state !== "loading";
    elements.empty.hidden = state !== "empty";
    elements.content.hidden = state !== "content";
    elements.listError.hidden = true;
    if (state === "initial" || state === "empty") {
      clearSelection();
    }
  }

  function showListError(error) {
    clearSelection();
    const overview = document.querySelector("#users-overview");
    if (overview) overview.hidden = true;
    const normalized = normalizeError(error);
    elements.loading.hidden = true;
    elements.empty.hidden = true;
    elements.content.hidden = true;
    elements.listError.hidden = false;
    elements.listErrorMessage.textContent = normalized.message;
    elements.listErrorCorrelation.textContent = normalized.correlationId === null
      ? ""
      : `Código de seguimiento: ${normalized.correlationId}`;
    elements.listErrorCorrelation.hidden = normalized.correlationId === null;
  }

  function showNotice(message, variant = "success") {
    clearNotice();
    showToast({ variant, message, document });
  }

  function clearNotice() {
    elements.notice.hidden = true;
    elements.notice.textContent = "";
  }

  function updatePagination(page) {
    const resultCount = document.querySelector("#users-result-count");
    if (resultCount) resultCount.textContent = `${page.totalElements} ${page.totalElements === 1 ? "usuario" : "usuarios"}`;
    const itemsLen = Array.isArray(page.content) ? page.content.length : 0;
    const pageSize = Number.isInteger(page.size) && page.size > 0 ? page.size : (itemsLen || 10);
    const startRange = page.totalElements === 0 ? 0 : page.page * pageSize + 1;
    const endRange = itemsLen > 0
      ? Math.min(startRange + itemsLen - 1, page.totalElements)
      : Math.min((page.page + 1) * pageSize, page.totalElements);
    elements.pageStatus.textContent = page.totalPages === 0
      ? "Sin páginas"
      : `Mostrando ${startRange}–${endRange} de ${page.totalElements} ${page.totalElements === 1 ? "usuario" : "usuarios"} · Página ${page.page + 1} de ${page.totalPages}`;
    elements.previousPage.disabled = page.page <= 0;
    elements.nextPage.disabled = page.page + 1 >= page.totalPages;
  }

  function setEditorLoading(value) {
    elements.submitEditor.disabled = value;
    elements.submitEditor.setAttribute("aria-busy", String(value));
    if (optional.editorStatusButton) {
      optional.editorStatusButton.disabled = value;
    }
  }

  function destroy() {
    elements.openButton.removeEventListener("click", openUsers);
    elements.backButton.removeEventListener("click", showDashboard);
    elements.filters.removeEventListener("submit", applyFilters);
    elements.filters.removeEventListener("click", applyQuickStatus);
    elements.clearFilters.removeEventListener("click", clearFilters);
    elements.retryList.removeEventListener("click", onRetryList);
    elements.previousPage.removeEventListener("click", onPreviousPage);
    elements.nextPage.removeEventListener("click", onNextPage);
    elements.newButton.removeEventListener("click", onNewUser);
    elements.form.removeEventListener("submit", submitEditor);
    elements.cancelEditor.removeEventListener("click", closeEditor);
    elements.editorDialog.removeEventListener("cancel", closeEditor);
    elements.cancelStatus.removeEventListener("click", closeStatusDialog);
    elements.statusDialog.removeEventListener("cancel", closeStatusDialog);
    elements.confirmStatus.removeEventListener("click", confirmStatusChange);
    optional.detailEditButton?.removeEventListener("click", onDetailEdit);
    optional.detailStatusButton?.removeEventListener("click", onDetailStatus);
    optional.editorStatusButton?.removeEventListener("click", onEditorStatus);
    optional.sortButtons?.forEach((btn) => {
      btn.removeEventListener("click", onSortHeaderClick);
    });
    sessionEnded();
  }
}

function findElements(document) {
  const selectors = {
    homeView: "#dashboard-home",
    usersView: "#users-view",
    usersTitle: "#users-title",
    openButton: "#users-nav-button",
    backButton: "#users-back-button",
    newButton: "#new-user-button",
    filters: "#user-filters",
    search: "#user-search",
    roleFilter: "#user-role-filter",
    statusFilter: "#user-status-filter",
    clearFilters: "#clear-user-filters",
    loading: "#users-loading",
    empty: "#users-empty",
    content: "#users-content",
    rows: "#users-table-body",
    cards: "#users-cards",
    listError: "#users-error",
    listErrorMessage: "#users-error-message",
    listErrorCorrelation: "#users-error-correlation",
    retryList: "#retry-users-list",
    notice: "#users-notice",
    previousPage: "#users-previous-page",
    nextPage: "#users-next-page",
    pageStatus: "#users-page-status",
    editorDialog: "#user-editor-dialog",
    editorTitle: "#user-editor-title",
    form: "#user-form",
    formErrors: "#user-form-errors",
    firstName: "#user-first-name",
    lastName: "#user-last-name",
    email: "#user-email",
    passwordGroup: "#user-password-group",
    initialPassword: "#user-initial-password",
    role: "#user-role",
    branch: "#user-branch",
    version: "#user-version",
    submitEditor: "#save-user-button",
    cancelEditor: "#cancel-user-button",
    statusDialog: "#user-status-dialog",
    statusTitle: "#user-status-title",
    statusMessage: "#user-status-message",
    confirmStatus: "#confirm-user-status",
    cancelStatus: "#cancel-user-status"
  };
  const elements = {};
  for (const [name, selector] of Object.entries(selectors)) {
    const element = document.querySelector(selector);
    if (element === null) {
      throw new Error(`No se encontró el elemento requerido: ${name}`);
    }
    elements[name] = element;
  }
  return elements;
}

function validPage(value) {
  if (!value || !Array.isArray(value.content) || !Number.isInteger(value.page)
      || !Number.isInteger(value.totalPages) || typeof value.totalElements !== "number") {
    throw invalidResponse();
  }
  return { ...value, content: value.content.map(validUser) };
}

function validUser(value) {
  if (!value || typeof value.id !== "string" || typeof value.firstName !== "string"
      || typeof value.lastName !== "string" || typeof value.email !== "string"
      || typeof value.status !== "string" || !Number.isInteger(value.version)) {
    throw invalidResponse();
  }
  return value;
}

function invalidResponse() {
  return new ApiRequestError({
    kind: "INVALID_RESPONSE",
    code: "INVALID_RESPONSE",
    message: "El servidor devolvió una respuesta no válida."
  });
}

function normalizeError(error) {
  return error instanceof ApiRequestError ? error : new ApiRequestError({
    kind: "INVALID_RESPONSE",
    code: "INVALID_RESPONSE",
    message: "No fue posible completar la operación."
  });
}

function replaceSelectOptions(select, values, placeholder) {
  const current = select.value;
  select.replaceChildren();
  const empty = document.createElement("option");
  empty.value = "";
  empty.textContent = placeholder;
  select.append(empty);
  for (const value of values) {
    const option = document.createElement("option");
    option.value = value.id;
    option.textContent = value.name;
    select.append(option);
  }
  if (Array.from(select.options).some((option) => option.value === current)) {
    select.value = current;
  }
}

function statusBadge(status) {
  const badge = document.createElement("span");
  badge.className = `badge ${status === "ACTIVO" ? "text-bg-success" : status === "INACTIVO" ? "text-bg-secondary" : "text-bg-warning"}`;
  badge.textContent = status === "ACTIVO" ? "● Activo" : status === "INACTIVO" ? "○ Inactivo" : "▲ Bloqueado";
  return badge;
}

function actionButton(label, action, extraClass = "") {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `btn btn-sm btn-outline-primary ${extraClass}`.trim();
  button.textContent = label;
  button.addEventListener("click", action);
  return button;
}

function fullName(user) {
  return `${user.firstName} ${user.lastName}`.trim();
}

function appendIfPresent(query, key, value) {
  if (value !== "") {
    query.set(key, value);
  }
}

function openDialog(dialog) {
  if (!dialog.open) {
    dialog.showModal();
  }
}

function closeDialog(dialog) {
  if (dialog.open) {
    dialog.close();
  }
}
