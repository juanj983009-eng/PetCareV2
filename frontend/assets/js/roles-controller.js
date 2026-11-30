import { ApiRequestError } from "./api-client.js";
import { registerRemoteSelectSearch } from "./custom-controls.js";
import { showToast } from "./notifications-toast.js";

const ROLE_READ = "ROLE_READ";
const ROLE_MANAGE = "ROLE_MANAGE";

export function createRolesController({ document, client }) {
  const elements = required(document);
  const overview = {
    summary: document.querySelector("#roles-summary"),
    roles: document.querySelector("#roles-total"),
    permissions: document.querySelector("#roles-permissions-total")
  };
  const optional = {
    filterQuery: document.querySelector("#role-filter-query"),
    filterEmpty: document.querySelector("#roles-filter-empty"),
    countBadge: document.querySelector("#roles-count-badge"),
    permissionsCountBadge: document.querySelector("#role-permissions-count-badge"),
    systemBadge: document.querySelector("#role-system-badge"),
    modeBadge: document.querySelector("#role-mode-badge"),
    unsavedBadge: document.querySelector("#role-unsaved-badge"),
    permissionsDescription: document.querySelector("#role-permissions-description"),
    assignmentCountBadge: document.querySelector("#user-roles-count-badge"),
    assignmentUserCard: document.querySelector("#user-roles-selected-card"),
    assignmentUserAvatar: document.querySelector("#user-roles-selected-avatar"),
    assignmentUserName: document.querySelector("#user-roles-selected-name"),
    assignmentUserEmail: document.querySelector("#user-roles-selected-email")
  };

  let catalog = null;
  let catalogPromise = null;
  let sessionGeneration = 0;
  let assignmentOpeningId = 0;
  let permissionsOpeningId = 0;
  let savingOpeningId = 0;
  let savingGeneration = 0;
  let confirmingPermissions = false;
  let assignmentOpening = false;
  let canRead = false;
  let canManage = false;
  let userPage = null;
  let selectedRoleId = null;
  let currentFilter = "";
  let lastAppliedFilter = "";

  elements.open.addEventListener("click", openRoles);
  elements.back.addEventListener("click", showDashboard);
  elements.retry.addEventListener("click", loadCatalog);
  elements.assign.addEventListener("click", openAssignment);
  elements.cancelPermissions.addEventListener("click", cancelPermissions);
  elements.savePermissions.addEventListener("click", savePermissions);
  elements.cancelAssignment.addEventListener("click", dismissAssignment);
  elements.saveAssignment.addEventListener("click", saveAssignment);
  elements.assignmentUser.addEventListener("change", synchronizeAssignmentRoles);

  if (elements.assignmentDialog) {
    elements.assignmentDialog.addEventListener("cancel", () => {
      assignmentOpeningId += 1;
      assignmentOpening = false;
      setBusy(elements.saveAssignment, false, "Guardar roles");
      if (elements.assignmentError) {
        elements.assignmentError.hidden = true;
        elements.assignmentError.textContent = "";
      }
    });
  }

  if (optional.filterQuery) {
    optional.filterQuery.addEventListener("input", handleFilterInput);
  }

  return Object.freeze({ sessionReady, sessionEnded, open: openRoles });

  function sessionReady(identity) {
    sessionEnded();
    const authorities = new Set(identity?.authorities ?? []);
    canRead = authorities.has(ROLE_READ);
    canManage = canRead && authorities.has(ROLE_MANAGE);
    elements.open.hidden = !canRead;
    elements.assign.hidden = !canManage;
    showDashboard();
  }

  function sessionEnded() {
    sessionGeneration += 1;
    assignmentOpeningId += 1;
    permissionsOpeningId += 1;
    savingOpeningId = 0;
    savingGeneration = 0;
    catalogPromise = null;
    assignmentOpening = false;
    canRead = false;
    canManage = false;
    catalog = null;
    userPage = null;
    selectedRoleId = null;
    currentFilter = "";
    lastAppliedFilter = "";

    elements.open.hidden = true;
    elements.rolesView.hidden = true;
    elements.home.hidden = false;
    elements.list.replaceChildren();
    elements.permissionsList.replaceChildren();
    elements.permissionsRoleId.value = "";
    elements.permissionsTitle.textContent = "Permisos del rol";
    elements.savePermissions.hidden = true;
    elements.cancelPermissions.hidden = true;

    if (elements.notice) {
      elements.notice.hidden = true;
      elements.notice.textContent = "";
    }
    if (elements.permissionsError) {
      elements.permissionsError.hidden = true;
      elements.permissionsError.textContent = "";
    }
    if (elements.assignmentError) {
      elements.assignmentError.hidden = true;
      elements.assignmentError.textContent = "";
    }
    if (overview.summary) overview.summary.hidden = true;
    if (overview.roles) overview.roles.textContent = "";
    if (overview.permissions) overview.permissions.textContent = "";

    if (optional.filterQuery) optional.filterQuery.value = "";
    if (optional.filterEmpty) optional.filterEmpty.hidden = true;
    if (optional.countBadge) optional.countBadge.textContent = "0 roles";
    if (optional.permissionsCountBadge) optional.permissionsCountBadge.textContent = "0 permisos";
    if (optional.systemBadge) optional.systemBadge.hidden = true;
    if (optional.unsavedBadge) optional.unsavedBadge.hidden = true;

    setBusy(elements.savePermissions, false, "Guardar cambios");
    setBusy(elements.saveAssignment, false, "Guardar roles");

    close(elements.permissionsDialog);
    close(elements.assignmentDialog);
  }

  async function openRoles() {
    if (!canRead) return;
    elements.home.hidden = true;
    elements.rolesView.hidden = false;
    elements.title.focus({ preventScroll: true });
    if (catalog) {
      state(catalog.roles.length === 0 ? "empty" : "content");
      return;
    }
    await loadCatalog();
  }

  function showDashboard() {
    elements.rolesView.hidden = true;
    elements.home.hidden = false;
  }

  function loadCatalog() {
    if (catalogPromise) return catalogPromise;
    const generation = sessionGeneration;
    state("loading");
    const pending = (async () => {
      try {
        const response = await client.requestJson("/api/v1/roles");
        if (generation !== sessionGeneration || !canRead) return;
        catalog = validCatalog(response);
        updateOverview(catalog.roles);
        if (!selectedRoleId || !catalog.roles.some((r) => r.id === selectedRoleId)) {
          selectedRoleId = catalog.roles[0]?.id ?? null;
        }
        applyFilterAndRender();
        state(catalog.roles.length === 0 ? "empty" : "content");
      } catch (error) {
        if (generation === sessionGeneration && canRead) showError(error);
      }
    })();
    catalogPromise = pending;
    pending.finally(() => { if (catalogPromise === pending) catalogPromise = null; });
    return pending;
  }

  function updateOverview(roles) {
    if (overview.roles) overview.roles.textContent = String(roles.length);
    if (overview.permissions) {
      const sum = roles.reduce((total, role) => total + (role.permissions?.length ?? 0), 0);
      overview.permissions.textContent = String(sum);
    }
  }

  function handleFilterInput() {
    const newFilter = (optional.filterQuery?.value ?? "").trim().toLowerCase();
    applyFilterAndRender(newFilter);
  }

  function applyFilterAndRender(newFilter = currentFilter) {
    if (!catalog) return;
    const allRoles = catalog.roles;
    const filtered = newFilter
      ? allRoles.filter((role) =>
          role.name.toLowerCase().includes(newFilter) ||
          (role.description && role.description.toLowerCase().includes(newFilter))
        )
      : allRoles;

    const currentSelectedInFiltered = filtered.find((r) => r.id === selectedRoleId);

    if (currentSelectedInFiltered) {
      currentFilter = newFilter;
      lastAppliedFilter = newFilter;
      if (optional.countBadge) {
        optional.countBadge.textContent = `${filtered.length} ${filtered.length === 1 ? "rol" : "roles"}`;
      }
      if (optional.filterEmpty) {
        optional.filterEmpty.hidden = filtered.length > 0;
      }
      renderRolesList(filtered);
      if (elements.permissionsRoleId.value !== currentSelectedInFiltered.id) {
        selectRole(currentSelectedInFiltered, false);
      }
      return;
    }

    if (hasUnsavedChanges(selectedRoleId) && !isSavingPermissions()) {
      if (!window.confirm("Tienes cambios sin guardar en el rol seleccionado. ¿Deseas descartarlos para cambiar la selección?")) {
        if (optional.filterQuery) optional.filterQuery.value = lastAppliedFilter;
        return;
      }
    }

    currentFilter = newFilter;
    lastAppliedFilter = newFilter;
    if (optional.countBadge) {
      optional.countBadge.textContent = `${filtered.length} ${filtered.length === 1 ? "rol" : "roles"}`;
    }
    if (optional.filterEmpty) {
      optional.filterEmpty.hidden = filtered.length > 0;
    }

    renderRolesList(filtered);

    if (filtered.length > 0) {
      selectRole(filtered[0], false);
    } else {
      renderEmptyPermissions();
    }
  }

  function hasUnsavedChanges(roleId) {
    if (!catalog || !roleId) return false;
    const role = catalog.roles.find((r) => r.id === roleId);
    if (!role) return false;
    if (elements.permissionsRoleId.value !== roleId) return false;

    const savedPermissionIds = new Set((role.permissions ?? []).map((p) => p.id));
    const currentCheckedInputs = elements.permissionsList.querySelectorAll("input.pc-permission-checkbox:checked");
    const currentPermissionIds = new Set(Array.from(currentCheckedInputs, (input) => input.value));

    if (savedPermissionIds.size !== currentPermissionIds.size) return true;
    for (const id of savedPermissionIds) {
      if (!currentPermissionIds.has(id)) return true;
    }
    return false;
  }

  function renderRolesList(roles) {
    elements.list.replaceChildren();

    for (const role of roles) {
      const card = document.createElement("button");
      card.type = "button";
      const isSelected = role.id === selectedRoleId;
      card.className = `pc-role-card${isSelected ? " is-selected" : ""}`;
      card.setAttribute("role", "listitem");
      card.setAttribute("aria-pressed", isSelected ? "true" : "false");
      card.setAttribute("aria-label", `Rol ${role.name}${role.system ? ", rol del sistema" : ""}`);
      card.dataset.roleId = role.id;

      const top = document.createElement("div");
      top.className = "pc-role-card-top";

      const info = document.createElement("div");
      info.className = "pc-role-card-info";

      const avatar = document.createElement("span");
      avatar.className = "pc-role-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = Array.from(role.name).slice(0, 2).join("").toUpperCase();

      const textWrap = document.createElement("div");
      textWrap.className = "min-w-0 flex-1";

      const headingWrap = document.createElement("div");
      headingWrap.className = "d-flex align-items-center gap-2 flex-wrap";

      const name = document.createElement("span");
      name.className = "pc-role-name mb-0";
      name.textContent = role.name;
      headingWrap.append(name);

      if (role.system) {
        const badge = document.createElement("span");
        badge.className = "badge pc-system-role-badge";
        badge.textContent = "Sistema";
        headingWrap.append(badge);
      }

      const desc = document.createElement("p");
      desc.className = "pc-role-desc";
      desc.textContent = role.description || "Rol configurado en la clínica.";

      textWrap.append(headingWrap, desc);
      info.append(avatar, textWrap);
      top.append(info);

      const footer = document.createElement("div");
      footer.className = "pc-role-card-footer";

      const permCount = document.createElement("span");
      permCount.className = "pc-role-perm-count";
      permCount.append(roleIcon(document, "SHIELD"));
      const permCountText = document.createTextNode(
        ` ${role.permissions.length} ${role.permissions.length === 1 ? "permiso" : "permisos"}`
      );
      permCount.append(permCountText);

      const statusTag = document.createElement("span");
      statusTag.className = "pc-role-selected-indicator";
      statusTag.textContent = isSelected ? "Seleccionado" : "";
      statusTag.hidden = !isSelected;

      card.addEventListener("click", () => onRoleSelectAction(role));

      footer.append(permCount, statusTag);
      card.append(top, footer);
      elements.list.append(card);
    }
  }

  function isSavingPermissions() {
    return savingGeneration === sessionGeneration && savingOpeningId === permissionsOpeningId && savingOpeningId > 0;
  }

  function onRoleSelectAction(role) {
    if (role.id === selectedRoleId) return;
    if (hasUnsavedChanges(selectedRoleId) && !isSavingPermissions()) {
      if (!window.confirm("Tienes cambios sin guardar en el rol actual. ¿Deseas descartarlos para cambiar de rol?")) {
        return;
      }
    }
    selectRole(role, true);
  }

  function selectRole(role, updateUISelection) {
    selectedRoleId = role.id;
    permissionsOpeningId += 1;
    savingOpeningId = 0;
    savingGeneration = 0;

    setBusy(elements.savePermissions, false, "Guardar cambios");
    if (elements.permissionsError) {
      elements.permissionsError.hidden = true;
      elements.permissionsError.textContent = "";
    }

    if (updateUISelection) {
      for (const card of elements.list.querySelectorAll(".pc-role-card")) {
        const isMatch = card.dataset.roleId === role.id;
        card.classList.toggle("is-selected", isMatch);
        card.setAttribute("aria-pressed", isMatch ? "true" : "false");
        const indicator = card.querySelector(".pc-role-selected-indicator");
        if (indicator) {
          indicator.textContent = isMatch ? "Seleccionado" : "";
          indicator.hidden = !isMatch;
        }
      }
    }

    renderRolePermissions(role);
  }

  function renderEmptyPermissions() {
    permissionsOpeningId += 1;
    savingOpeningId = 0;
    savingGeneration = 0;
    selectedRoleId = null;
    elements.permissionsRoleId.value = "";
    elements.permissionsTitle.textContent = "Permisos del rol";
    elements.savePermissions.hidden = true;
    elements.cancelPermissions.hidden = true;
    if (optional.permissionsCountBadge) optional.permissionsCountBadge.textContent = "0 permisos";
    if (optional.systemBadge) optional.systemBadge.hidden = true;
    if (optional.unsavedBadge) optional.unsavedBadge.hidden = true;
    if (optional.permissionsDescription) optional.permissionsDescription.textContent = "No hay ningún rol seleccionado.";
    elements.permissionsList.replaceChildren();
    setBusy(elements.savePermissions, false, "Guardar cambios");
  }

  function renderRolePermissions(role) {
    if (!catalog) return;

    elements.permissionsRoleId.value = role.id;
    elements.permissionsTitle.replaceChildren();
    const titleLabel = document.createElement("span");
    titleLabel.className = "pc-role-permissions-heading-label";
    titleLabel.textContent = "Permisos del rol";
    const roleChip = document.createElement("span");
    roleChip.className = "pc-role-permissions-name-chip";
    roleChip.textContent = role.name;
    elements.permissionsTitle.append(titleLabel, document.createTextNode(" "), roleChip);

    if (optional.permissionsDescription) {
      const descText = (role.description ?? "").trim();
      optional.permissionsDescription.textContent = descText || (
        canManage
          ? "Configura los permisos asignados a este rol."
          : "Consulta los permisos asignados a este rol."
      );
    }

    const available = catalog.availablePermissions ?? [];
    const selectedIds = new Set((role.permissions ?? []).map((p) => p.id));

    if (optional.permissionsCountBadge) {
      optional.permissionsCountBadge.textContent = `${selectedIds.size} / ${available.length} permisos activos`;
    }

    if (optional.systemBadge) {
      optional.systemBadge.hidden = !role.system;
    }

    if (optional.unsavedBadge) {
      optional.unsavedBadge.hidden = true;
    }

    if (optional.modeBadge) {
      if (canManage) {
        optional.modeBadge.className = "badge bg-success-subtle text-success border border-success-subtle";
        optional.modeBadge.textContent = "Modo edición seguro";
      } else {
        optional.modeBadge.className = "badge bg-secondary-subtle text-secondary border border-secondary-subtle";
        optional.modeBadge.textContent = "Solo lectura";
      }
    }

    elements.savePermissions.hidden = !canManage;
    elements.cancelPermissions.hidden = !canManage;

    const groups = new Map();
    const groupOrder = ["APPOINTMENTS", "PATIENTS", "OWNERS", "CONSULTATION", "INVENTORY", "ADMIN", "OTHERS"];

    for (const key of groupOrder) {
      groups.set(key, []);
    }

    for (const perm of available) {
      const moduleInfo = getModuleInfo(perm);
      if (!groups.has(moduleInfo.key)) {
        groups.set(moduleInfo.key, []);
      }
      groups.get(moduleInfo.key).push({ perm, moduleInfo });
    }

    elements.permissionsList.replaceChildren();

    for (const [key, items] of groups.entries()) {
      if (items.length === 0) continue;
      const first = items[0].moduleInfo;
      const groupCard = document.createElement("div");
      groupCard.className = "pc-permission-group-card";

      const rowsId = `permission-group-rows-${key.toLowerCase()}`;
      const headerBtn = document.createElement("button");
      headerBtn.type = "button";
      headerBtn.className = "pc-permission-group-header pc-permission-group-toggle";
      headerBtn.setAttribute("aria-expanded", "false");
      headerBtn.setAttribute("aria-controls", rowsId);

      const title = document.createElement("span");
      title.className = "pc-permission-group-title";

      const dot = document.createElement("span");
      dot.className = "pc-permission-group-dot";
      dot.setAttribute("aria-hidden", "true");

      title.append(dot, document.createTextNode(first.label));

      const rightMeta = document.createElement("span");
      rightMeta.className = "d-inline-flex align-items-center gap-2";

      const activeCount = items.filter(({ perm }) => selectedIds.has(perm.id)).length;
      const countBadge = document.createElement("span");
      countBadge.className = "pc-permission-group-count";
      countBadge.textContent = `${activeCount} / ${items.length}`;

      const chevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      chevron.setAttribute("viewBox", "0 0 24 24");
      chevron.setAttribute("width", "14");
      chevron.setAttribute("height", "14");
      chevron.setAttribute("fill", "none");
      chevron.setAttribute("stroke", "currentColor");
      chevron.setAttribute("stroke-width", "2");
      chevron.setAttribute("stroke-linecap", "round");
      chevron.setAttribute("stroke-linejoin", "round");
      chevron.setAttribute("aria-hidden", "true");
      chevron.classList.add("pc-permission-group-chevron");
      const chevronPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      chevronPath.setAttribute("d", "m6 9 6 6 6-6");
      chevron.append(chevronPath);

      rightMeta.append(countBadge, chevron);
      headerBtn.append(title, rightMeta);
      groupCard.append(headerBtn);

      const rowsContainer = document.createElement("div");
      rowsContainer.id = rowsId;
      rowsContainer.className = "pc-permission-rows";
      rowsContainer.hidden = true;

      headerBtn.addEventListener("click", () => {
        const expanded = headerBtn.getAttribute("aria-expanded") === "true";
        headerBtn.setAttribute("aria-expanded", expanded ? "false" : "true");
        rowsContainer.hidden = expanded;
      });

      for (const { perm } of items) {
        const row = document.createElement("label");
        row.className = "pc-permission-row";
        row.htmlFor = `permission-${perm.id}`;

        const info = document.createElement("div");
        info.className = "pc-permission-info";

        const input = document.createElement("input");
        input.type = "checkbox";
        input.className = "form-check-input pc-permission-checkbox";
        input.id = `permission-${perm.id}`;
        input.value = perm.id;
        input.checked = selectedIds.has(perm.id);
        input.disabled = !canManage;

        input.addEventListener("change", () => {
          updateSelectedCount();
        });

        const textDiv = document.createElement("div");
        textDiv.className = "min-w-0";

        const nameSpan = document.createElement("span");
        nameSpan.className = "pc-permission-name";
        nameSpan.textContent = perm.description || perm.code;

        textDiv.append(nameSpan);
        info.append(input, textDiv);

        const codeBadge = document.createElement("code");
        codeBadge.className = "pc-permission-code";
        codeBadge.textContent = perm.code;

        row.append(info, codeBadge);
        rowsContainer.append(row);
      }

      groupCard.append(rowsContainer);
      elements.permissionsList.append(groupCard);
    }

    open(elements.permissionsDialog);
  }

  function updateSelectedCount() {
    const checked = elements.permissionsList.querySelectorAll("input.pc-permission-checkbox:checked");
    const total = elements.permissionsList.querySelectorAll("input.pc-permission-checkbox");
    if (optional.permissionsCountBadge) {
      optional.permissionsCountBadge.textContent = `${checked.length} / ${total.length} permisos activos`;
    }
    for (const groupCard of elements.permissionsList.querySelectorAll(".pc-permission-group-card")) {
      const groupChecked = groupCard.querySelectorAll("input.pc-permission-checkbox:checked").length;
      const groupTotal = groupCard.querySelectorAll("input.pc-permission-checkbox").length;
      const badge = groupCard.querySelector(".pc-permission-group-count");
      if (badge) badge.textContent = `${groupChecked} / ${groupTotal}`;
    }
    if (optional.unsavedBadge) {
      optional.unsavedBadge.hidden = !hasUnsavedChanges(selectedRoleId);
    }
  }

  function cancelPermissions() {
    if (!catalog || !selectedRoleId) return;
    permissionsOpeningId += 1;
    savingOpeningId = 0;
    savingGeneration = 0;
    setBusy(elements.savePermissions, false, "Guardar cambios");
    if (elements.permissionsError) {
      elements.permissionsError.hidden = true;
      elements.permissionsError.textContent = "";
    }
    const role = catalog.roles.find((r) => r.id === selectedRoleId);
    if (role) renderRolePermissions(role);
  }

  function confirmRoleChange({ title, message, trigger }) {
    const dialog = document.querySelector("#role-permissions-confirm-dialog");
    const messageEl = document.querySelector("#role-permissions-confirm-message");
    const titleEl = document.querySelector("#role-permissions-confirm-title");
    const cancelBtn = document.querySelector("#cancel-role-permissions-save");
    const confirmBtn = document.querySelector("#confirm-role-permissions-save");
    if (confirmingPermissions) return Promise.resolve(false);
    if (!dialog || !cancelBtn || !confirmBtn) {
      return Promise.resolve(window.confirm(message));
    }
    if (titleEl) titleEl.textContent = title;
    if (messageEl) {
      messageEl.textContent = message;
    }

    confirmingPermissions = true;
    return new Promise((resolve) => {
      let settled = false;
      const cleanup = () => {
        cancelBtn.removeEventListener("click", onCancel);
        confirmBtn.removeEventListener("click", onConfirm);
        dialog.removeEventListener("cancel", onDialogCancel);
      };
      const closeAndResolve = (accepted) => {
        if (settled) return;
        settled = true;
        confirmingPermissions = false;
        cleanup();
        if (typeof dialog.close === "function" && dialog.open) {
          dialog.close();
        } else {
          dialog.removeAttribute("open");
        }
        trigger.focus?.({ preventScroll: true });
        resolve(accepted);
      };
      const onCancel = () => closeAndResolve(false);
      const onConfirm = () => closeAndResolve(true);
      const onDialogCancel = (evt) => {
        evt?.preventDefault?.();
        closeAndResolve(false);
      };

      cancelBtn.addEventListener("click", onCancel);
      confirmBtn.addEventListener("click", onConfirm);
      dialog.addEventListener("cancel", onDialogCancel);

      if (typeof dialog.showModal === "function") {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }
      cancelBtn.focus?.({ preventScroll: true });
    });
  }

  async function savePermissions() {
    if (!canManage || confirmingPermissions || savingGeneration) return;
    const roleId = elements.permissionsRoleId.value;
    if (!roleId) return;

    const permissionIds = Array.from(
      elements.permissionsList.querySelectorAll("input.pc-permission-checkbox:checked"),
      (input) => input.value
    );

    const selectedRole = catalog?.roles?.find((r) => r.id === roleId);
    const roleName = selectedRole?.name || elements.permissionsTitle?.textContent?.trim() || "seleccionado";
    const confirmed = await confirmRoleChange({
      title: "Guardar cambios de permisos",
      message: `Los cambios se aplicarán al rol ${roleName}`,
      trigger: elements.savePermissions
    });
    if (!confirmed) return;
    if (!canManage || savingGeneration) return;

    const generation = sessionGeneration;
    const currentOpeningId = permissionsOpeningId;

    savingGeneration = generation;
    savingOpeningId = currentOpeningId;
    setBusy(elements.savePermissions, true, "Guardando…");
    if (elements.permissionsError) elements.permissionsError.hidden = true;

    try {
      await client.requestJson(`/api/v1/roles/${roleId}/permissions`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permissionIds })
      });

      if (generation !== sessionGeneration || currentOpeningId !== permissionsOpeningId) {
        return;
      }

      notice("Permisos actualizados correctamente.");
      await loadCatalog();
    } catch (error) {
      if (generation === sessionGeneration && currentOpeningId === permissionsOpeningId) {
        dialogError(elements.permissionsError, error);
      }
    } finally {
      if (generation === sessionGeneration && currentOpeningId === permissionsOpeningId) {
        savingOpeningId = 0;
        savingGeneration = 0;
        setBusy(elements.savePermissions, false, "Guardar cambios");
      }
    }
  }

  async function openAssignment() {
    if (!canManage || assignmentOpening) return;
    const generation = sessionGeneration;
    assignmentOpeningId += 1;
    const currentOpeningId = assignmentOpeningId;
    assignmentOpening = true;

    setBusy(elements.saveAssignment, false, "Guardar roles");
    if (elements.assignmentError) {
      elements.assignmentError.hidden = true;
      elements.assignmentError.textContent = "";
    }

    try {
      if (!catalog) await loadCatalog();
      if (generation !== sessionGeneration || currentOpeningId !== assignmentOpeningId || !canManage || !catalog) return;

      const page = await client.requestJson("/api/v1/users?page=0&size=100&sortBy=email&direction=asc");
      if (generation !== sessionGeneration || currentOpeningId !== assignmentOpeningId || !canManage) return;

      userPage = validUsers(page);
      elements.assignmentUser.replaceChildren();

      for (const user of userPage.content) {
        const option = document.createElement("option");
        option.value = user.id;
        option.textContent = `${user.firstName} ${user.lastName} (${user.email})`;
        option.dataset.version = String(user.version);
        elements.assignmentUser.append(option);
      }

      if (!elements.assignmentUser.dataset.remoteSearchRegistered) {
        elements.assignmentUser.dataset.remoteSearchRegistered = "true";
        registerRemoteSelectSearch(elements.assignmentUser, async (query) => {
          const params = new URLSearchParams({ query, page: "0", size: "20", sortBy: "email", direction: "asc" });
          const searched = validUsers(await client.requestJson(`/api/v1/users?${params.toString()}`));
          if (userPage && Array.isArray(userPage.content)) {
            const existingIds = new Set(userPage.content.map((u) => u.id));
            for (const u of searched.content) {
              if (!existingIds.has(u.id)) userPage.content.push(u);
            }
          }
          return searched.content.map((u) => ({
            value: u.id,
            label: `${u.firstName} ${u.lastName} (${u.email})`,
            title: `${u.firstName} ${u.lastName}`.trim(),
            subtitle: u.email,
            initials: [u.firstName, u.lastName].map((v) => Array.from((v || "").trim())[0] ?? "").join("").toUpperCase() || "US"
          }));
        });
      }

      elements.assignmentRoles.replaceChildren();
      for (const role of catalog.roles) {
        const card = document.createElement("label");
        card.className = "pc-assign-role-card";
        card.htmlFor = `assignment-${role.id}`;

        const lead = document.createElement("div");
        lead.className = "pc-assign-role-lead";

        const iconWrap = document.createElement("span");
        iconWrap.className = "pc-assign-role-icon";
        iconWrap.setAttribute("aria-hidden", "true");
        const roleKey = (role.name || "").toUpperCase();
        iconWrap.append(roleIcon(document, roleKey === "ADMINISTRADOR" ? "SHIELD" : roleKey));

        const textWrap = document.createElement("div");
        textWrap.className = "min-w-0";

        const titleSpan = document.createElement("span");
        titleSpan.className = "pc-assign-role-name";
        titleSpan.textContent = role.name;

        const descSpan = document.createElement("span");
        descSpan.className = "pc-assign-role-desc";
        descSpan.textContent = role.description || "Rol operativo del sistema.";

        textWrap.append(titleSpan, descSpan);
        lead.append(iconWrap, textWrap);

        const input = document.createElement("input");
        input.className = "form-check-input pc-assign-role-checkbox";
        input.type = "checkbox";
        input.value = role.id;
        input.id = `assignment-${role.id}`;
        input.addEventListener("change", updateAssignmentCount);

        card.append(lead, input);
        elements.assignmentRoles.append(card);
      }

      elements.assignmentUser.dispatchEvent(new Event("change"));
      open(elements.assignmentDialog);
    } catch (error) {
      if (generation === sessionGeneration && currentOpeningId === assignmentOpeningId && canManage) {
        showError(error);
      }
    } finally {
      if (generation === sessionGeneration && currentOpeningId === assignmentOpeningId) {
        assignmentOpening = false;
      }
    }
  }

  function dismissAssignment() {
    assignmentOpeningId += 1;
    assignmentOpening = false;
    setBusy(elements.saveAssignment, false, "Guardar roles");
    if (elements.assignmentError) {
      elements.assignmentError.hidden = true;
      elements.assignmentError.textContent = "";
    }
    close(elements.assignmentDialog);
  }

  function updateAssignmentCount() {
    if (!optional.assignmentCountBadge) return;
    const count = elements.assignmentRoles.querySelectorAll("input[type=checkbox]:checked").length;
    optional.assignmentCountBadge.textContent = `${count} ${count === 1 ? "seleccionado" : "seleccionados"}`;
  }

  function synchronizeAssignmentRoles() {
    const selected = userPage?.content.find((user) => user.id === elements.assignmentUser.value);
    const assignedIds = new Set();
    if (selected?.role?.id) assignedIds.add(selected.role.id);
    if (Array.isArray(selected?.roles)) {
      for (const r of selected.roles) {
        if (r?.id) assignedIds.add(r.id);
      }
    }
    const opt = elements.assignmentUser.selectedOptions?.[0];
    if (opt && selected) {
      opt.dataset.version = String(selected.version);
    }
    if (optional.assignmentUserCard) {
      if (!selected) {
        optional.assignmentUserCard.hidden = true;
      } else {
        optional.assignmentUserCard.hidden = false;
        const initials = [selected.firstName, selected.lastName]
          .map((v) => Array.from((v || "").trim())[0] ?? "")
          .join("")
          .toUpperCase() || "US";
        if (optional.assignmentUserAvatar) optional.assignmentUserAvatar.textContent = initials;
        if (optional.assignmentUserName) {
          optional.assignmentUserName.textContent = `${selected.firstName} ${selected.lastName}`.trim();
        }
        if (optional.assignmentUserEmail) optional.assignmentUserEmail.textContent = selected.email;
      }
    }
    for (const input of elements.assignmentRoles.querySelectorAll("input[type=checkbox]")) {
      input.checked = assignedIds.has(input.value);
    }
    updateAssignmentCount();
  }

  async function saveAssignment() {
    if (!canManage) return;
    const option = elements.assignmentUser.selectedOptions[0];
    if (!option) return;
    const roleIds = Array.from(elements.assignmentRoles.querySelectorAll("input:checked"), (input) => input.value);
    const generation = sessionGeneration;
    const currentOpeningId = assignmentOpeningId;
    const confirmed = await confirmRoleChange({
      title: "Guardar roles del usuario",
      message: "Se aplicarán los roles seleccionados a este usuario.",
      trigger: elements.saveAssignment
    });
    if (!confirmed || !canManage || generation !== sessionGeneration || currentOpeningId !== assignmentOpeningId) return;

    setBusy(elements.saveAssignment, true, "Guardando…");
    if (elements.assignmentError) elements.assignmentError.hidden = true;

    try {
      await client.requestJson(`/api/v1/users/${option.value}/roles`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleIds, version: Number(option.dataset.version) })
      });
      if (generation !== sessionGeneration || currentOpeningId !== assignmentOpeningId) return;
      close(elements.assignmentDialog);
      notice("Roles del usuario actualizados correctamente.");
    } catch (error) {
      if (generation === sessionGeneration && currentOpeningId === assignmentOpeningId) {
        dialogError(elements.assignmentError, error);
      }
    } finally {
      if (generation === sessionGeneration && currentOpeningId === assignmentOpeningId) {
        setBusy(elements.saveAssignment, false, "Guardar roles");
      }
    }
  }

  function state(value) {
    if (overview.summary) overview.summary.hidden = value !== "content";
    elements.loading.hidden = value !== "loading";
    elements.empty.hidden = value !== "empty";
    elements.content.hidden = value !== "content";
    elements.error.hidden = value !== "error";
  }

  function showError(error) {
    state("error");
    elements.errorMessage.textContent = message(error);
  }

  function notice(value, variant = "success") {
    if (elements.notice) {
      elements.notice.hidden = true;
      elements.notice.textContent = "";
    }
    showToast({ variant, message: value, document });
  }

  function dialogError(element, error) {
    if (!element) return;
    element.textContent = message(error);
    element.hidden = false;
  }
}

function getModuleInfo(permission) {
  const code = (permission.code || "").toUpperCase();
  if (code.startsWith("APPOINTMENT_")) return { key: "APPOINTMENTS", label: "Agenda de citas", badge: "Agenda" };
  if (code.startsWith("PATIENT_")) return { key: "PATIENTS", label: "Pacientes", badge: "Pacientes" };
  if (code.startsWith("OWNER_")) return { key: "OWNERS", label: "Propietarios", badge: "Propietarios" };
  if (code.startsWith("CONSULTATION_")) return { key: "CONSULTATION", label: "Atención clínica", badge: "Consultas" };
  if (code.startsWith("INVENTORY_") || code.startsWith("PRODUCT_")) return { key: "INVENTORY", label: "Inventario y productos", badge: "Inventario" };
  if (code.startsWith("USER_") || code.startsWith("ROLE_")) return { key: "ADMIN", label: "Administración y accesos", badge: "Administración" };
  return { key: "OTHERS", label: "Otros permisos", badge: "General" };
}

function roleIcon(document, key) {
  const paths = {
    ADMINISTRADOR: ["M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z", "m9 3 .6-2h4.8l.6 2 2 .9 1.9-.5 2.4 4.2-1.4 1.5V12l1.4 1.5-2.4 4.2-1.9-.5-2 .9-.6 2H9.6L9 18l-2-.9-1.9.5-2.4-4.2L4.1 12V9.1L2.7 7.6l2.4-4.2L7 3.9Z"],
    ALMACEN: ["m12 3 9 5v9l-9 5-9-5V8Z", "m3 8 9 5 9-5M12 13v9M7 5.8l9 5"],
    RECEPCIONISTA: ["M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 22v-4a7 7 0 0 1 14 0v4M17 4a4 4 0 0 1 0 8m2 3a6 6 0 0 1 3 5v2"],
    VETERINARIO: ["M5 3v5a5 5 0 0 0 10 0V3M3 3h4m6 0h4M10 13v3a5 5 0 0 0 10 0v-3", "M20 9a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"],
    SHIELD: ["m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"]
  };
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  for (const [name, value] of Object.entries({
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "1.7",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    focusable: "false",
    width: "16",
    height: "16"
  })) {
    svg.setAttribute(name, value);
  }
  for (const d of paths[key] ?? paths.SHIELD) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}

function required(document) {
  const selectors = {
    open: "#roles-nav-button",
    home: "#dashboard-home",
    rolesView: "#roles-view",
    back: "#roles-back-button",
    title: "#roles-title",
    loading: "#roles-loading",
    empty: "#roles-empty",
    content: "#roles-content",
    error: "#roles-error",
    errorMessage: "#roles-error-message",
    retry: "#retry-roles",
    list: "#roles-list",
    notice: "#roles-notice",
    assign: "#assign-user-roles-button",
    permissionsDialog: "#role-permissions-panel, #role-permissions-dialog",
    permissionsTitle: "#role-permissions-title",
    permissionsRoleId: "#role-permissions-id",
    permissionsList: "#role-permissions-list",
    permissionsError: "#role-permissions-error",
    cancelPermissions: "#cancel-role-permissions",
    savePermissions: "#save-role-permissions",
    assignmentDialog: "#user-roles-dialog",
    assignmentUser: "#user-roles-user",
    assignmentRoles: "#user-roles-list",
    assignmentError: "#user-roles-error",
    cancelAssignment: "#cancel-user-roles",
    saveAssignment: "#save-user-roles"
  };
  const entries = Object.fromEntries(
    Object.entries(selectors).map(([key, selector]) => [key, document.querySelector(selector)])
  );
  for (const [name, value] of Object.entries(entries)) {
    if (!value) throw new Error(`Falta ${name}`);
  }
  return entries;
}

function validCatalog(value) {
  if (!value || !Array.isArray(value.roles) || !Array.isArray(value.availablePermissions)) {
    throw new ApiRequestError({ kind: "INVALID_RESPONSE", code: "INVALID_RESPONSE", message: "Respuesta de roles inválida." });
  }
  return value;
}

function validUsers(value) {
  if (!value || !Array.isArray(value.content)) {
    throw new ApiRequestError({ kind: "INVALID_RESPONSE", code: "INVALID_RESPONSE", message: "Respuesta de usuarios inválida." });
  }
  return value;
}

function message(error) {
  return error instanceof ApiRequestError ? error.message : "No fue posible completar la operación.";
}

function open(dialog) {
  if (!dialog) return;
  if (typeof dialog.showModal === "function") {
    if (!dialog.open) dialog.showModal();
  } else {
    dialog.hidden = false;
  }
}

function close(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === "function") {
    if (dialog.open) dialog.close();
  }
}

function setBusy(button, busy, text) {
  if (!button) return;
  button.disabled = busy;
  button.textContent = text;
}
