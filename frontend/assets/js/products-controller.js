import { ApiRequestError } from "./api-client.js";

const PRODUCT_READ = "PRODUCT_READ";
const PRODUCT_CREATE = "PRODUCT_CREATE";
const PRODUCT_UPDATE = "PRODUCT_UPDATE";

export function createProductsController({ document, client }) {
  const e = elements(document);
  let permitted = false;
  let canCreate = false;
  let canUpdate = false;
  let page = 0;
  let totalPages = 0;
  let loading = false;
  let sessionEpoch = 0;
  let activeSearchId = 0;
  let activeSubmitId = 0;
  let submitting = false;
  let editingProductId = null;
  let editTrigger = null;
  const productsById = new Map();

  e.open?.addEventListener("click", open);
  e.back?.addEventListener("click", home);
  e.form?.addEventListener("submit", submit);
  e.clear?.addEventListener("click", clearSearch);
  e.retry?.addEventListener("click", () => search(page));
  e.previous?.addEventListener("click", () => search(page - 1));
  e.next?.addEventListener("click", () => search(page + 1));
  e.newProduct?.addEventListener("click", openCreateEditor);
  e.cancel?.addEventListener("click", () => closeEditor({ restoreFocus: true }));
  e.editor?.addEventListener("submit", submitEditor);
  e.rows?.addEventListener("click", handleEditAction);
  e.cards?.addEventListener("click", handleEditAction);

  return Object.freeze({
    sessionReady,
    sessionEnded,
    open,
    openEditProductById: (productId) => openEditProduct(productId, null)
  });

  function sessionReady(identity) {
    sessionEpoch += 1;
    activeSearchId += 1;
    activeSubmitId += 1;
    loading = false;
    submitting = false;

    const authorities = new Set(identity?.authorities ?? []);
    permitted = authorities.has(PRODUCT_READ);
    canCreate = authorities.has(PRODUCT_CREATE);
    canUpdate = authorities.has(PRODUCT_UPDATE);

    if (e.open) e.open.hidden = !permitted;
    if (e.newProduct) e.newProduct.hidden = !canCreate;
    if (e.save) e.save.disabled = false;
    home();
  }

  function sessionEnded() {
    sessionEpoch += 1;
    activeSearchId += 1;
    activeSubmitId += 1;
    permitted = false;
    canCreate = false;
    canUpdate = false;
    editingProductId = null;
    editTrigger = null;
    productsById.clear();
    loading = false;
    submitting = false;
    page = 0;
    totalPages = 0;

    if (e.open) e.open.hidden = true;
    if (e.newProduct) e.newProduct.hidden = true;
    if (e.view) e.view.hidden = true;
    if (e.home) e.home.hidden = false;
    if (e.notice) e.notice.hidden = true;
    if (e.save) e.save.disabled = false;
    if (e.rows) e.rows.replaceChildren();
    if (e.cards) e.cards.replaceChildren();
    if (e.searchQuery) e.searchQuery.value = "";
    if (e.typeFilter) e.typeFilter.value = "";
    if (e.activeFilter) e.activeFilter.value = "";

    state("initial");
    closeEditor({ restoreFocus: false });
  }

  function open() {
    if (!permitted) return;
    if (e.home) e.home.hidden = true;
    if (e.view) e.view.hidden = false;
    if (e.title) e.title.focus({ preventScroll: true });
    if (e.searchQuery) e.searchQuery.focus({ preventScroll: true });
    search(0);
  }

  function home() {
    if (e.view) e.view.hidden = true;
    if (e.home) e.home.hidden = false;
    if (e.notice) e.notice.hidden = true;
  }

  function submit(event) {
    event.preventDefault();
    if (e.notice) e.notice.hidden = true;
    search(0);
  }

  function clearSearch() {
    if (e.searchQuery) e.searchQuery.value = "";
    if (e.typeFilter) e.typeFilter.value = "";
    if (e.activeFilter) e.activeFilter.value = "";
    if (e.sort) e.sort.value = "name";
    if (e.direction) e.direction.value = "asc";
    if (e.notice) e.notice.hidden = true;
    search(0);
  }

  async function search(targetPage, { keepNotice = false } = {}) {
    if (!permitted || loading) return;
    const currentSession = sessionEpoch;
    const currentSearchId = ++activeSearchId;
    loading = true;
    if (!keepNotice && e.notice) e.notice.hidden = true;
    state("loading");

    const query = e.searchQuery?.value.trim() ?? "";
    const type = e.typeFilter?.value ?? "";
    const active = e.activeFilter?.value ?? "";
    const sortBy = e.sort?.value ?? "name";
    const direction = e.direction?.value ?? "asc";

    const params = new URLSearchParams();
    if (query) params.set("query", query);
    if (type) params.set("type", type);
    if (active) params.set("active", active);
    params.set("page", String(Math.max(0, targetPage)));
    params.set("size", "20");
    params.set("sortBy", sortBy);
    params.set("direction", direction);

    try {
      const response = await client.requestJson(`/api/v1/products?${params.toString()}`);
      if (currentSession !== sessionEpoch || currentSearchId !== activeSearchId || !permitted) return;

      page = response.page ?? 0;
      totalPages = response.totalPages ?? 0;
      renderProducts(response);
    } catch (error) {
      if (currentSession !== sessionEpoch || currentSearchId !== activeSearchId || !permitted) return;
      showError(error);
    } finally {
      if (currentSession === sessionEpoch && currentSearchId === activeSearchId) {
        loading = false;
      }
    }
  }

  function renderProducts(response) {
    const list = response?.content ?? [];
    productsById.clear();
    for (const item of list) {
      productsById.set(String(item.id), item);
    }

    if (e.resultCount) {
      const total = response.totalElements ?? 0;
      e.resultCount.textContent = total === 1 ? "1 producto encontrado" : `${total} productos encontrados`;
    }

    if (list.length === 0) {
      state("empty");
      updatePagination(0, 0, 0);
      return;
    }

    renderTableRows(list);
    renderMobileCards(list);
    updatePagination(response.page, response.totalPages, response.totalElements);
    state("content");
  }

  function renderTableRows(list) {
    if (!e.rows) return;
    e.rows.replaceChildren();

    for (const product of list) {
      const tr = document.createElement("tr");

      const tdSku = document.createElement("td");
      tdSku.innerHTML = `<span class="badge bg-light text-dark border font-monospace">${escapeHtml(product.sku)}</span>`;

      const tdName = document.createElement("td");
      tdName.innerHTML = `<strong>${escapeHtml(product.name)}</strong>`;

      const tdCategory = document.createElement("td");
      tdCategory.textContent = product.category ?? "";

      const tdType = document.createElement("td");
      tdType.innerHTML = renderTypeBadge(product.type);

      const tdUnit = document.createElement("td");
      tdUnit.textContent = product.unitOfMeasure ?? "";

      const tdControls = document.createElement("td");
      const badges = [];
      if (product.requiresBatch) {
        badges.push('<span class="badge bg-secondary-subtle text-secondary me-1">Lote</span>');
      }
      if (product.requiresPrescription) {
        badges.push('<span class="badge bg-warning-subtle text-warning-emphasis">Receta</span>');
      }
      if (badges.length === 0) {
        badges.push('<span class="text-muted small">—</span>');
      }
      tdControls.innerHTML = badges.join("");

      const tdStatus = document.createElement("td");
      tdStatus.innerHTML = product.active
        ? '<span class="badge bg-success-subtle text-success">Activo</span>'
        : '<span class="badge bg-danger-subtle text-danger">Inactivo</span>';

      const tdActions = document.createElement("td");
      tdActions.classList.add("text-end");
      if (canUpdate) {
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline-primary";
        editBtn.dataset.productId = product.id;
        editBtn.dataset.action = "edit";
        editBtn.textContent = "Editar";
        tdActions.append(editBtn);
      } else {
        tdActions.innerHTML = '<span class="text-muted small">—</span>';
      }

      tr.append(tdSku, tdName, tdCategory, tdType, tdUnit, tdControls, tdStatus, tdActions);
      e.rows.append(tr);
    }
  }

  function renderMobileCards(list) {
    if (!e.cards) return;
    e.cards.replaceChildren();

    for (const product of list) {
      const card = document.createElement("div");
      card.className = "card border shadow-sm p-3 mb-2";

      const header = document.createElement("div");
      header.className = "d-flex justify-content-between align-items-start mb-2";
      header.innerHTML = `
        <div>
          <span class="badge bg-light text-dark border font-monospace me-2">${escapeHtml(product.sku)}</span>
          <strong class="d-block mt-1">${escapeHtml(product.name)}</strong>
        </div>
        ${product.active
          ? '<span class="badge bg-success-subtle text-success">Activo</span>'
          : '<span class="badge bg-danger-subtle text-danger">Inactivo</span>'}
      `;

      const details = document.createElement("div");
      details.className = "small text-secondary mb-3";
      details.innerHTML = `
        <div><strong>Categoría:</strong> ${escapeHtml(product.category ?? "")}</div>
        <div><strong>Tipo:</strong> ${renderTypeBadge(product.type)} | <strong>Unidad:</strong> ${escapeHtml(product.unitOfMeasure ?? "")}</div>
        <div class="mt-1">
          ${product.requiresBatch ? '<span class="badge bg-secondary-subtle text-secondary me-1">Lote</span>' : ""}
          ${product.requiresPrescription ? '<span class="badge bg-warning-subtle text-warning-emphasis">Receta</span>' : ""}
        </div>
      `;

      card.append(header, details);

      if (canUpdate) {
        const actions = document.createElement("div");
        actions.className = "text-end border-top pt-2";
        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "btn btn-sm btn-outline-primary";
        editBtn.dataset.productId = product.id;
        editBtn.dataset.action = "edit";
        editBtn.textContent = "Editar producto";
        actions.append(editBtn);
        card.append(actions);
      }

      e.cards.append(card);
    }
  }

  function renderTypeBadge(type) {
    return switchTypeBadge(type);
  }

  function switchTypeBadge(type) {
    switch (type) {
      case "MEDICAMENTO":
        return '<span class="badge bg-primary-subtle text-primary">Medicamento</span>';
      case "INSUMO":
        return '<span class="badge bg-info-subtle text-info-emphasis">Insumo</span>';
      case "PRODUCTO":
        return '<span class="badge bg-secondary-subtle text-dark">Producto</span>';
      default:
        return `<span class="badge bg-light text-dark">${escapeHtml(type ?? "")}</span>`;
    }
  }

  function updatePagination(currentPage, pages, totalElements) {
    if (e.pageStatus) {
      if (totalElements === 0) {
        e.pageStatus.textContent = "Sin resultados";
      } else {
        e.pageStatus.textContent = `Página ${currentPage + 1} de ${Math.max(1, pages)} (${totalElements} registros)`;
      }
    }
    if (e.previous) e.previous.disabled = currentPage <= 0;
    if (e.next) e.next.disabled = currentPage >= pages - 1;
  }

  function state(kind) {
    if (e.initial) e.initial.hidden = kind !== "initial";
    if (e.loading) e.loading.hidden = kind !== "loading";
    if (e.empty) e.empty.hidden = kind !== "empty";
    if (e.error) e.error.hidden = kind !== "error";
    if (e.forbidden) e.forbidden.hidden = kind !== "forbidden";
    if (e.content) e.content.hidden = kind !== "content";
    if (e.pagination) e.pagination.hidden = kind !== "content";
  }

  function showError(error) {
    state("error");
    if (e.errorMessage) {
      e.errorMessage.textContent = error instanceof ApiRequestError
        ? error.message
        : "Ocurrió un error inesperado al consultar el catálogo.";
    }
    if (e.errorCorrelation) {
      if (error instanceof ApiRequestError && error.correlationId) {
        e.errorCorrelation.textContent = `Código de seguimiento: ${error.correlationId}`;
        e.errorCorrelation.hidden = false;
      } else {
        e.errorCorrelation.hidden = true;
      }
    }
  }

  function handleEditAction(event) {
    const btn = event.target.closest("button[data-action='edit']");
    if (!btn) return;
    const productId = btn.dataset.productId;
    if (productId) {
      openEditProduct(productId, btn);
    }
  }

  function openCreateEditor() {
    if (!canCreate) return;
    editingProductId = null;
    editTrigger = e.newProduct;
    if (e.editor) e.editor.reset();
    resetEditorValidation();
    if (e.dialogTitle) e.dialogTitle.textContent = "Nuevo producto";
    if (e.save) e.save.textContent = "Registrar producto";
    if (e.active) e.active.checked = true;
    if (e.dialog) e.dialog.showModal();
    if (e.sku) e.sku.focus();
  }

  function openEditProduct(productId, trigger) {
    if (!canUpdate) return;
    const product = productsById.get(String(productId));
    if (!product) return;
    editingProductId = String(product.id);
    editTrigger = trigger ?? null;
    if (e.editor) e.editor.reset();
    resetEditorValidation();
    if (e.dialogTitle) e.dialogTitle.textContent = "Editar producto";
    if (e.save) e.save.textContent = "Guardar cambios";

    if (e.sku) e.sku.value = product.sku ?? "";
    if (e.name) e.name.value = product.name ?? "";
    if (e.category) e.category.value = product.category ?? "";
    if (e.type) e.type.value = product.type ?? "MEDICAMENTO";
    if (e.unit) e.unit.value = product.unitOfMeasure ?? "";
    if (e.requiresBatch) e.requiresBatch.checked = Boolean(product.requiresBatch);
    if (e.requiresPrescription) e.requiresPrescription.checked = Boolean(product.requiresPrescription);
    if (e.active) e.active.checked = Boolean(product.active);

    if (e.dialog) e.dialog.showModal();
    if (e.name) e.name.focus();
  }

  function closeEditor({ restoreFocus = false } = {}) {
    if (e.dialog?.open) e.dialog.close();
    const target = editTrigger;
    editingProductId = null;
    editTrigger = null;
    if (restoreFocus && target && typeof target.focus === "function") {
      target.focus({ preventScroll: true });
    }
  }

  function resetEditorValidation() {
    if (e.formError) e.formError.hidden = true;
    if (e.validation) e.validation.hidden = true;
    if (e.editor) e.editor.classList.remove("was-validated");
    if (e.editor) {
      for (const input of e.editor.querySelectorAll("input, select")) {
        input.removeAttribute("aria-invalid");
      }
    }
  }

  async function submitEditor(event) {
    event.preventDefault();
    const isEditing = editingProductId !== null;
    if (submitting || (isEditing ? !canUpdate : !canCreate)) return;

    if (e.editor) e.editor.classList.add("was-validated");
    if (!editorIsValid(isEditing)) return;

    const payload = {
      sku: e.sku?.value.trim() ?? "",
      name: e.name?.value.trim() ?? "",
      category: e.category?.value.trim() ?? "",
      type: e.type?.value ?? "PRODUCTO",
      unitOfMeasure: e.unit?.value.trim() ?? "",
      requiresBatch: Boolean(e.requiresBatch?.checked),
      requiresPrescription: Boolean(e.requiresPrescription?.checked),
      active: Boolean(e.active?.checked)
    };

    const currentSession = sessionEpoch;
    const currentSubmitId = ++activeSubmitId;
    submitting = true;
    if (e.save) e.save.disabled = true;
    if (e.formError) e.formError.hidden = true;

    try {
      const url = isEditing
        ? `/api/v1/products/${encodeURIComponent(editingProductId)}`
        : "/api/v1/products";
      const method = isEditing ? "PUT" : "POST";

      const saved = await client.requestJson(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (currentSession !== sessionEpoch || currentSubmitId !== activeSubmitId || !permitted) {
        return;
      }

      closeEditor({ restoreFocus: false });
      if (e.notice) {
        e.notice.textContent = isEditing
          ? `Producto «${saved.name ?? payload.name}» actualizado correctamente.`
          : `Producto «${saved.name ?? payload.name}» registrado correctamente.`;
        e.notice.hidden = false;
        e.notice.focus?.({ preventScroll: true });
      }

      await search(isEditing ? page : 0, { keepNotice: true });
    } catch (error) {
      if (currentSession !== sessionEpoch || currentSubmitId !== activeSubmitId || !permitted) {
        return;
      }
      if (e.formError) {
        e.formError.textContent = error?.message
          ? error.message
          : (isEditing ? "No fue posible actualizar el producto." : "No fue posible registrar el producto.");
        e.formError.hidden = false;
      }
    } finally {
      if (currentSession === sessionEpoch && currentSubmitId === activeSubmitId) {
        submitting = false;
        if (e.save) e.save.disabled = false;
      }
    }
  }

  function editorIsValid(isEditing = false) {
    if (!e.editor) return true;
    const invalid = [...e.editor.querySelectorAll("input, select")].filter((el) => !el.checkValidity());
    for (const el of e.editor.querySelectorAll("input, select")) {
      if (invalid.includes(el)) el.setAttribute("aria-invalid", "true");
      else el.removeAttribute("aria-invalid");
    }
    if (!invalid.length) {
      if (e.validation) e.validation.hidden = true;
      return true;
    }
    const verb = isEditing ? "guardar los cambios del producto" : "registrar el producto";
    if (e.validation) {
      e.validation.textContent = `Corrige ${invalid.length === 1 ? "el campo indicado" : "los campos indicados"} antes de ${verb}.`;
      e.validation.hidden = false;
    }
    invalid[0].focus();
    return false;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
}

function elements(document) {
  return {
    open: document.querySelector("#products-nav-button"),
    home: document.querySelector("#dashboard-home"),
    view: document.querySelector("#products-view"),
    back: document.querySelector("#products-back-button"),
    title: document.querySelector("#products-title"),
    newProduct: document.querySelector("#new-product-button"),
    form: document.querySelector("#product-search-form"),
    searchQuery: document.querySelector("#product-search-query"),
    typeFilter: document.querySelector("#product-type-filter"),
    activeFilter: document.querySelector("#product-active-filter"),
    sort: document.querySelector("#product-sort"),
    direction: document.querySelector("#product-direction"),
    clear: document.querySelector("#clear-product-filters"),
    initial: document.querySelector("#products-initial"),
    loading: document.querySelector("#products-loading"),
    empty: document.querySelector("#products-empty"),
    error: document.querySelector("#products-error"),
    errorMessage: document.querySelector("#products-error-message"),
    errorCorrelation: document.querySelector("#products-error-correlation"),
    retry: document.querySelector("#retry-products"),
    forbidden: document.querySelector("#products-forbidden"),
    content: document.querySelector("#products-content"),
    resultCount: document.querySelector("#products-result-count"),
    rows: document.querySelector("#products-table-body"),
    cards: document.querySelector("#products-cards"),
    pagination: document.querySelector("#products-pagination"),
    pageStatus: document.querySelector("#products-page-status"),
    previous: document.querySelector("#products-previous-page"),
    next: document.querySelector("#products-next-page"),
    notice: document.querySelector("#product-notice"),
    dialog: document.querySelector("#product-editor-dialog"),
    dialogTitle: document.querySelector("#product-editor-title"),
    editor: document.querySelector("#product-editor-form"),
    formError: document.querySelector("#product-form-error"),
    validation: document.querySelector("#product-form-validation"),
    id: document.querySelector("#product-id"),
    sku: document.querySelector("#product-sku"),
    name: document.querySelector("#product-name"),
    category: document.querySelector("#product-category"),
    type: document.querySelector("#product-type"),
    unit: document.querySelector("#product-unit"),
    requiresBatch: document.querySelector("#product-requires-batch"),
    requiresPrescription: document.querySelector("#product-requires-prescription"),
    active: document.querySelector("#product-active"),
    cancel: document.querySelector("#cancel-product-button"),
    save: document.querySelector("#save-product-button")
  };
}
