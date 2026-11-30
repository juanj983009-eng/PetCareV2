import { ApiRequestError } from "./api-client.js";
import { registerRemoteSelectSearch } from "./custom-controls.js";
import { showToast } from "./notifications-toast.js";
import { getLocale } from "./i18n.js";

const MOVEMENT_TYPE_META = Object.freeze({
  ENTRADA: { label: "Entrada", badgeClass: "pc-mov-badge pc-mov-badge--entry" },
  CONSUMO_PRESCRIPCION: { label: "Consumo receta", badgeClass: "pc-mov-badge pc-mov-badge--clinical" },
  CONSUMO_VACUNACION: { label: "Vacunación", badgeClass: "pc-mov-badge pc-mov-badge--clinical" },
  CONSUMO_DESPARASITACION: { label: "Desparasitación", badgeClass: "pc-mov-badge pc-mov-badge--clinical" },
  CONSUMO_PROCEDIMIENTO: { label: "Procedimiento", badgeClass: "pc-mov-badge pc-mov-badge--clinical" },
  AJUSTE_POSITIVO: { label: "Ajuste (+)", badgeClass: "pc-mov-badge pc-mov-badge--adjust-pos" },
  AJUSTE_NEGATIVO: { label: "Ajuste (−)", badgeClass: "pc-mov-badge pc-mov-badge--adjust-neg" }
});

const MOVEMENT_ORIGIN_LABELS = Object.freeze({
  COMPRA: "Ingreso manual",
  PRESCRIPTION: "Receta médica",
  VACCINATION: "Vacunación",
  DEWORMING: "Desparasitación",
  PROCEDURE: "Procedimiento",
  AJUSTE_MANUAL: "Ajuste manual",
  CONTEO_FISICO: "Conteo físico"
});

const PRODUCT_READ = "PRODUCT_READ";
const PRODUCT_CREATE = "PRODUCT_CREATE";
const PRODUCT_UPDATE = "PRODUCT_UPDATE";
const INVENTORY_READ = "INVENTORY_READ";
const INVENTORY_ENTRY = "INVENTORY_ENTRY";
const ALLOWED_STOCK_SORT_FIELDS = new Set(["name", "sku", "category", "currentStock", "minimumStock", "expirationDate", "status"]);
const ALLOWED_CATALOG_SORT_FIELDS = new Set(["name", "category"]);
const ALLOWED_SORT_DIRECTIONS = new Set(["asc", "desc"]);

export function createProductsController({ document, client, onTabChanged = null }) {
  const e = elements(document);
  let permitted = false;
  let hasProductRead = false;
  let hasInventoryRead = false;
  let canCreate = false;
  let canUpdate = false;
  let canRegisterEntry = false;

  // Catalog state
  let page = 0;
  let totalPages = 0;
  let catalogSortBy = "name";
  let catalogSortDirection = "asc";
  let loading = false;
  let sessionEpoch = 0;
  let activeSearchId = 0;
  let activeSubmitId = 0;
  let productOpeningId = 0;
  let activeProductDetailLoadId = 0;
  let submitting = false;
  let editingProductId = null;
  let editTrigger = null;
  const productsById = new Map();

  // Branch Stocks state (HU-028)
  let stockPage = 0;
  let stockTotalPages = 0;
  let stockSortBy = "name";
  let stockSortDirection = "asc";
  let stockLoading = false;
  let branchLoading = false;
  let branchLoadPromise = null;
  let branchesLoaded = false;
  let cachedBranches = [];
  let cachedActiveProducts = [];
  let activeStockSearchId = 0;
  let activeEntrySubmitId = 0;
  let activeProductsLoadId = 0;
  let entryOpeningId = 0;
  let lastLoadedStockBranchId = null;
  let lastAnimatedBarBranchId = null;
  let lastAnimatedBarKey = null;
  let stockViewMode = "table";
  let currentActiveTab = "branch-stocks"; // "branch-stocks" | "products-catalog"
  let entrySubmitting = false;

  // Stock Entry Products state (HU-029 / F03)
  let stockEntryProductQuery = "";
  let stockEntryProductPage = 0;
  const stockEntryProductPageSize = 20;
  let stockEntryProductTotalPages = 1;
  let stockEntryProductTotalElements = 0;
  let selectedStockEntryProduct = null;

  // State - Movements and Alerts (Subventanas reales)
  let movementsPage = 0;
  let movementsTotalPages = 0;
  let activeMovementsLoadId = 0;
  let movementsCatalogLoaded = false;
  let adjustmentSubmitting = false;
  let adjustmentCurrentStock = null;
  let adjustmentProductsCache = [];
  let adjustmentBatchesMap = new Map();
  let physicalCountSubmitting = false;
  let physicalCountReadOnly = false;
  let physicalCountReviewMode = false;
  let physicalCountClientRequestId = null;
  let physicalCountRows = [];
  let currentAlertFilter = "ALL";
  let alertsPage = 0;
  let alertsTotalPages = 0;
  let alertsSortBy = "name";
  let alertsSortDirection = "asc";
  let activeAlertsLoadId = 0;
  let lastLoadedAlertsBranchId = null;

  // Event Listeners - Navigation & Tabs
  e.open?.addEventListener("click", open);
  e.back?.addEventListener("click", home);
  e.tabBranchStocks?.addEventListener("click", () => switchTab("branch-stocks"));
  e.tabProductsCatalog?.addEventListener("click", () => switchTab("products-catalog"));
  e.tabInventoryMovements?.addEventListener("click", () => switchTab("inventory-movements"));
  e.tabInventoryAlerts?.addEventListener("click", () => switchTab("inventory-alerts"));
  e.tabBranchStocks?.addEventListener("keydown", handleTabKeydown);
  e.tabProductsCatalog?.addEventListener("keydown", handleTabKeydown);
  e.tabInventoryMovements?.addEventListener("keydown", handleTabKeydown);
  e.tabInventoryAlerts?.addEventListener("keydown", handleTabKeydown);
  e.tabBranchStocks?.addEventListener("blur", handleTabBlur);
  e.tabProductsCatalog?.addEventListener("blur", handleTabBlur);
  e.tabInventoryMovements?.addEventListener("blur", handleTabBlur);
  e.tabInventoryAlerts?.addEventListener("blur", handleTabBlur);
  e.inventoryTabs?.addEventListener("focusout", handleTablistFocusout);
  syncInitialTabState();

  // Contextual actions
  e.catalogNewProductButton?.addEventListener("click", openCreateEditor);
  e.movementsNewEntryButton?.addEventListener("click", () => openStockEntryModal());
  e.movementsEmptyRegisterBtn?.addEventListener("click", () => openStockEntryModal());
  e.adjustStockButton?.addEventListener("click", () => openStockAdjustmentModal());

  // Movements View Events
  e.movementsFilterForm?.addEventListener("submit", (evt) => {
    evt.preventDefault();
    loadMovements(0);
  });
  e.movementsFilterClear?.addEventListener("click", () => {
    if (e.movementsBranchFilter) e.movementsBranchFilter.value = "";
    if (e.movementsProductFilter) e.movementsProductFilter.value = "";
    if (e.movementsStartDate) e.movementsStartDate.value = "";
    if (e.movementsEndDate) e.movementsEndDate.value = "";
    loadMovements(0);
  });
  e.movementsRetryButton?.addEventListener("click", () => loadMovements(movementsPage));
  e.movementsPreviousPage?.addEventListener("click", () => loadMovements(Math.max(0, movementsPage - 1)));
  e.movementsNextPage?.addEventListener("click", () => loadMovements(movementsPage + 1));

  // Stock Adjustment Modal Events
  e.cancelStockAdjustmentButton?.addEventListener("click", closeStockAdjustmentModal);
  e.stockAdjustmentDialog?.addEventListener("cancel", (evt) => {
    if (adjustmentSubmitting) evt.preventDefault();
  });
  e.stockAdjustmentBranch?.addEventListener("change", refreshAdjustmentAvailabilityAndBatches);
  e.stockAdjustmentProduct?.addEventListener("change", refreshAdjustmentAvailabilityAndBatches);
  e.stockAdjustmentBatch?.addEventListener("change", updateAdjustmentPreview);
  e.stockAdjustmentDirection?.addEventListener("change", updateAdjustmentPreview);
  e.stockAdjustmentQuantity?.addEventListener("input", updateAdjustmentPreview);
  e.stockAdjustmentForm?.addEventListener("submit", submitStockAdjustment);

  // Physical Count Modal & History Events
  e.physicalCountButton?.addEventListener("click", () => openPhysicalCountModal());
  e.cancelPhysicalCountButton?.addEventListener("click", closePhysicalCountModal);
  e.physicalCountDialog?.addEventListener("cancel", (evt) => {
    if (physicalCountSubmitting) evt.preventDefault();
  });
  e.physicalCountBranch?.addEventListener("change", () => {
    physicalCountRows = [];
    syncPhysicalCountControlsState();
    renderPhysicalCountRows();
  });
  e.physicalCountProduct?.addEventListener("change", syncPhysicalCountControlsState);
  e.physicalCountAddProduct?.addEventListener("click", addProductToPhysicalCount);
  e.physicalCountReviewButton?.addEventListener("click", enterPhysicalCountReview);
  e.physicalCountBackButton?.addEventListener("click", exitPhysicalCountReview);
  e.physicalCountConfirmButton?.addEventListener("click", confirmPhysicalCount);
  e.physicalCountsRows?.addEventListener("click", (evt) => {
    const btn = evt.target.closest("[data-physical-count-id]");
    if (btn) {
      openPhysicalCountReadOnly(btn.dataset.physicalCountId);
    }
  });

  // Alerts View Events
  e.alertsBranchFilter?.addEventListener("change", () => loadAlertsView(currentAlertFilter, 0));
  e.alertsFilterChips?.addEventListener("click", handleAlertChipClick);
  e.alertsRetry?.addEventListener("click", () => {
    if (!branchesLoaded) {
      initAlertsTab();
    } else {
      loadAlertsView(currentAlertFilter, alertsPage);
    }
  });
  e.alertsPrevious?.addEventListener("click", () => loadAlertsView(currentAlertFilter, alertsPage - 1));
  e.alertsNext?.addEventListener("click", () => loadAlertsView(currentAlertFilter, alertsPage + 1));
  e.alertsSortButtons?.forEach((btn) => {
    btn.addEventListener("click", () => handleAlertsColumnSort(btn.dataset.alertSort));
  });
  syncAlertsSortHeadersUI();
  e.alertsRows?.addEventListener("click", handleStockEntryFromRowOrCard);
  e.alertsCards?.addEventListener("click", handleStockEntryFromRowOrCard);

  // Event Listeners - Products Catalog
  e.form?.addEventListener("submit", submit);
  e.clear?.addEventListener("click", clearSearch);
  e.retry?.addEventListener("click", () => search(page));
  e.productsEmptyClear?.addEventListener("click", clearSearch);
  e.previous?.addEventListener("click", () => search(page - 1));
  e.next?.addEventListener("click", () => search(page + 1));
  e.newProduct?.addEventListener("click", openCreateEditor);
  e.cancel?.addEventListener("click", () => closeEditor({ restoreFocus: true, invalidateSubmit: true }));
  e.dialog?.addEventListener("cancel", () => closeEditor({ restoreFocus: true, invalidateSubmit: true }));
  e.dialog?.addEventListener("keydown", (evt) => {
    if (evt.key === "Escape") {
      closeEditor({ restoreFocus: true, invalidateSubmit: true });
    }
  });
  e.editor?.addEventListener("submit", submitEditor);
  e.rows?.addEventListener("click", handleEditAction);
  e.cards?.addEventListener("click", handleEditAction);
  e.catalogSortButtons?.forEach((btn) => {
    btn.addEventListener("click", () => handleCatalogColumnSort(btn.dataset.catalogSort));
  });
  syncCatalogSortHeadersUI();

  // Event Listeners - Branch Stocks (HU-028)
  const stockSuggestions = document.querySelector("#stock-search-suggestions");
  let stockSuggestionTimer;
  const hideStockSuggestions = () => {
    if (stockSuggestions) stockSuggestions.hidden = true;
  };
  stockSuggestions?.parentElement.addEventListener("focusout", (event) => {
    if (!stockSuggestions.parentElement.contains(event.relatedTarget)) hideStockSuggestions();
  });
  stockSuggestions?.parentElement.addEventListener("keydown", (event) => {
    if (stockSuggestions.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      hideStockSuggestions();
      e.stockSearchQuery.focus();
    } else if (event.key === "ArrowDown" && event.target === e.stockSearchQuery) {
      event.preventDefault();
      stockSuggestions.querySelector("button")?.focus();
    }
  });
  e.stockSearchQuery?.addEventListener("input", () => {
    clearTimeout(stockSuggestionTimer);
    if (!stockSuggestions) return;
    hideStockSuggestions();
    stockSuggestions.replaceChildren();
    const query = e.stockSearchQuery.value.trim();
    const branchId = e.stockBranchFilter?.value;
    const generation = sessionEpoch;
    if (query.length < 2 || !branchId || !hasInventoryRead) return;

    stockSuggestionTimer = setTimeout(async () => {
      const params = new URLSearchParams({ branchId, query, page: "0", size: "8" });
      try {
        const result = await client.requestJson(`/api/v1/inventory/stocks?${params}`);
        if (generation !== sessionEpoch || e.stockSearchQuery.value.trim() !== query
          || e.stockBranchFilter.value !== branchId || !hasInventoryRead
          || document.activeElement !== e.stockSearchQuery) return;
        for (const item of result.items ?? result.content ?? []) {
          if (!item.sku) continue;
          const option = document.createElement("button");
          option.type = "button";
          option.className = "pc-select-option";
          option.title = item.sku;
          option.textContent = item.productName || item.name || item.sku;
          option.addEventListener("click", () => {
            e.stockSearchQuery.value = item.sku;
            hideStockSuggestions();
            e.stockSearchQuery.focus();
          });
          stockSuggestions.append(option);
        }
        stockSuggestions.hidden = !stockSuggestions.childElementCount;
      } catch {
        // La búsqueda normal sigue disponible si fallan las sugerencias.
      }
    }, 250);
  });
  e.stockForm?.addEventListener("submit", submitStockSearch);
  e.stockBranchFilter?.addEventListener("change", () => searchStocks(0));
  e.stockStatusFilter?.addEventListener("change", () => searchStocks(0));
  e.stocksViewTableBtn?.addEventListener("click", () => setStockViewMode("table"));
  e.stocksViewWarehouseBtn?.addEventListener("click", () => setStockViewMode("warehouse"));
  e.closeWarehouseProductBtn?.addEventListener("click", () => e.warehouseProductDialog?.close());
  e.warehouseProductDialog?.addEventListener("cancel", (evt) => {
    evt.preventDefault();
    e.warehouseProductDialog?.close();
  });
  e.stocksStatusChart?.addEventListener("click", (evt) => {
    const btn = evt.target.closest("[data-stock-bar-status]");
    if (!btn || !e.stockStatusFilter) return;
    const status = btn.dataset.stockBarStatus || "";
    e.stockStatusFilter.value = e.stockStatusFilter.value === status ? "" : status;
    searchStocks(0);
  });
  e.clearStockFilters?.addEventListener("click", clearStockSearch);
  e.retryStocks?.addEventListener("click", handleRetryStocks);
  e.stockPrevious?.addEventListener("click", () => searchStocks(stockPage - 1));
  e.stockNext?.addEventListener("click", () => searchStocks(stockPage + 1));
  e.stockSortButtons?.forEach((btn) => {
    btn.addEventListener("click", () => handleStockColumnSort(btn.dataset.stockSort));
  });
  syncStockSortHeadersUI();
  e.alertFilterCritical?.addEventListener("click", () => {
    if (e.stockStatusFilter) e.stockStatusFilter.value = "CRITICO";
    searchStocks(0);
  });
  e.alertFilterLow?.addEventListener("click", () => {
    if (e.stockStatusFilter) e.stockStatusFilter.value = "BAJO";
    searchStocks(0);
  });
  e.alertFilterOut?.addEventListener("click", () => {
    if (e.stockStatusFilter) e.stockStatusFilter.value = "AGOTADO";
    searchStocks(0);
  });
  e.alertFilterNearExpiry?.addEventListener("click", () => {
    if (e.stockStatusFilter) e.stockStatusFilter.value = "PROXIMO_A_VENCER";
    searchStocks(0);
  });
  e.alertFilterExpired?.addEventListener("click", () => {
    if (e.stockStatusFilter) e.stockStatusFilter.value = "VENCIDO";
    searchStocks(0);
  });
  e.stocksEmptyClear?.addEventListener("click", clearStockSearch);

  e.stocksRows?.addEventListener("click", handleStockEntryFromRowOrCard);
  e.stocksCards?.addEventListener("click", handleStockEntryFromRowOrCard);

  // Event Listeners - Stock Entry (HU-029)
  e.newStockEntryButton?.addEventListener("click", openStockEntryModal);
  e.cancelStockEntryButton?.addEventListener("click", () => closeStockEntryDialog({ invalidateSubmit: true }));
  e.stockEntryDialog?.addEventListener("cancel", () => {
    closeStockEntryDialog({ invalidateSubmit: true });
  });
  e.stockEntryDialog?.addEventListener("keydown", (evt) => {
    if (evt.key === "Escape") {
      closeStockEntryDialog({ invalidateSubmit: true });
    }
  });
  const searchedEntryProductsById = new Map();
  if (e.stockEntryProduct) {
    registerRemoteSelectSearch(e.stockEntryProduct, async (query) => {
      const params = new URLSearchParams({
        active: "true",
        page: "0",
        size: String(stockEntryProductPageSize),
        sortBy: "name",
        direction: "asc",
        query
      });
      const response = await client.requestJson(`/api/v1/products?${params.toString()}`);
      const items = Array.isArray(response?.content)
        ? response.content
        : (Array.isArray(response?.items) ? response.items : (Array.isArray(response) ? response : []));
      return items
        .filter((p) => p && p.id && p.active !== false)
        .map((p) => {
          searchedEntryProductsById.set(p.id, p);
          return {
            value: p.id,
            label: p.sku ? `${p.name} (${p.sku})` : p.name,
            title: p.name,
            subtitle: [p.sku ? `SKU: ${p.sku}` : "", p.category || p.productType, p.unitOfMeasure].filter(Boolean).join(" · "),
            initials: (p.name || "PR").trim().slice(0, 2).toUpperCase()
          };
        });
    });
  }
  e.stockEntryForm?.addEventListener("submit", submitStockEntry);
  e.stockEntryProduct?.addEventListener("change", handleStockEntryProductChange);
  e.stockEntryProductSearchBtn?.addEventListener("click", () => {
    if (!canRegisterEntry) return;
    const q = e.stockEntryProductSearch?.value?.trim() || "";
    loadActiveProductsForEntry(q, 0);
  });
  e.stockEntryProductSearch?.addEventListener("keydown", (evt) => {
    if (!canRegisterEntry) return;
    if (evt.key === "Enter") {
      evt.preventDefault();
      const q = e.stockEntryProductSearch?.value?.trim() || "";
      loadActiveProductsForEntry(q, 0);
    }
  });
  e.stockEntryProductPrevBtn?.addEventListener("click", () => {
    if (!canRegisterEntry) return;
    if (stockEntryProductPage > 0) {
      loadActiveProductsForEntry(stockEntryProductQuery, stockEntryProductPage - 1);
    }
  });
  e.stockEntryProductNextBtn?.addEventListener("click", () => {
    if (!canRegisterEntry) return;
    if (stockEntryProductPage < stockEntryProductTotalPages - 1) {
      loadActiveProductsForEntry(stockEntryProductQuery, stockEntryProductPage + 1);
    }
  });
  e.stockEntryProductRetryBtn?.addEventListener("click", () => {
    if (!canRegisterEntry) return;
    loadActiveProductsForEntry(stockEntryProductQuery, stockEntryProductPage);
  });

  return Object.freeze({
    sessionReady,
    sessionEnded,
    open,
    openEditProductById: (productId) => openEditProduct(productId, null),
    openStockEntryModal,
    switchTab,
    searchStocks: (p) => searchStocks(p),
    loadBranches,
    openWithBranchAndStatus,
    openWithStatus,
    resetStatusFilter
  });

  function sessionReady(identity) {
    sessionEpoch += 1;
    activeSearchId += 1;
    activeSubmitId += 1;
    productOpeningId += 1;
    activeProductDetailLoadId += 1;
    activeStockSearchId += 1;
    activeAlertsLoadId += 1;
    activeEntrySubmitId += 1;
    activeProductsLoadId += 1;
    loading = false;
    catalogSortBy = "name";
    catalogSortDirection = "asc";
    syncCatalogSortHeadersUI();
    stockLoading = false;
    stockSortBy = "name";
    stockSortDirection = "asc";
    syncStockSortHeadersUI();
    alertsPage = 0;
    alertsTotalPages = 0;
    alertsSortBy = "name";
    alertsSortDirection = "asc";
    lastLoadedAlertsBranchId = null;
    syncAlertsSortHeadersUI();
    branchLoading = false;
    branchLoadPromise = null;
    branchesLoaded = false;
    cachedBranches = [];
    cachedActiveProducts = [];
    stockEntryProductQuery = "";
    stockEntryProductPage = 0;
    stockEntryProductTotalPages = 1;
    stockEntryProductTotalElements = 0;
    selectedStockEntryProduct = null;
    submitting = false;
    entrySubmitting = false;
    resetStockEntryStateAndUI();

    const authorities = new Set(identity?.authorities ?? []);
    hasProductRead = authorities.has(PRODUCT_READ);
    hasInventoryRead = authorities.has(INVENTORY_READ);
    canCreate = authorities.has(PRODUCT_CREATE);
    canUpdate = authorities.has(PRODUCT_UPDATE);
    canRegisterEntry = authorities.has(INVENTORY_ENTRY);
    permitted = hasProductRead || hasInventoryRead;

    if (e.open) e.open.hidden = !permitted;
    if (e.newProduct) e.newProduct.hidden = !canCreate;
    if (e.newStockEntryButton) e.newStockEntryButton.hidden = !canRegisterEntry;
    if (e.adjustStockButton) e.adjustStockButton.hidden = !canRegisterEntry;
    if (e.physicalCountButton) e.physicalCountButton.hidden = !canRegisterEntry;
    if (e.save) e.save.disabled = false;
    if (e.saveStockEntryButton) e.saveStockEntryButton.disabled = false;

    // Configure tabs according to permissions
    if (e.tabBranchStocks) {
      e.tabBranchStocks.hidden = !hasInventoryRead;
      if (!hasInventoryRead) e.tabBranchStocks.parentElement?.setAttribute("hidden", "true");
      else e.tabBranchStocks.parentElement?.removeAttribute("hidden");
    }
    if (e.tabProductsCatalog) {
      e.tabProductsCatalog.hidden = !hasProductRead;
      if (!hasProductRead) e.tabProductsCatalog.parentElement?.setAttribute("hidden", "true");
      else e.tabProductsCatalog.parentElement?.removeAttribute("hidden");
    }
    if (e.tabInventoryMovements) {
      const canMov = hasInventoryRead || canRegisterEntry;
      e.tabInventoryMovements.hidden = !canMov;
      if (!canMov) e.tabInventoryMovements.parentElement?.setAttribute("hidden", "true");
      else e.tabInventoryMovements.parentElement?.removeAttribute("hidden");
    }
    if (e.tabInventoryAlerts) {
      e.tabInventoryAlerts.hidden = !hasInventoryRead;
      if (!hasInventoryRead) e.tabInventoryAlerts.parentElement?.setAttribute("hidden", "true");
      else e.tabInventoryAlerts.parentElement?.removeAttribute("hidden");
    }

    if (hasInventoryRead && e.paneBranchStocks) {
      currentActiveTab = "branch-stocks";
    } else if (hasProductRead) {
      currentActiveTab = "products-catalog";
    } else if (hasInventoryRead || canRegisterEntry) {
      currentActiveTab = "inventory-movements";
    } else {
      currentActiveTab = null;
    }

    syncTabAttributes();

    home();
  }

  function sessionEnded() {
    sessionEpoch += 1;
    activeSearchId += 1;
    activeSubmitId += 1;
    productOpeningId += 1;
    activeProductDetailLoadId += 1;
    activeStockSearchId += 1;
    activeEntrySubmitId += 1;
    activeProductsLoadId += 1;
    entryOpeningId += 1;
    lastLoadedStockBranchId = null;
    permitted = false;
    hasProductRead = false;
    hasInventoryRead = false;
    canCreate = false;
    canUpdate = false;
    canRegisterEntry = false;
    editingProductId = null;
    editTrigger = null;
    productsById.clear();
    loading = false;
    catalogSortBy = "name";
    catalogSortDirection = "asc";
    syncCatalogSortHeadersUI();
    stockLoading = false;
    stockSortBy = "name";
    stockSortDirection = "asc";
    syncStockSortHeadersUI();
    branchLoading = false;
    branchLoadPromise = null;
    branchesLoaded = false;
    cachedBranches = [];
    cachedActiveProducts = [];
    stockEntryProductQuery = "";
    stockEntryProductPage = 0;
    stockEntryProductTotalPages = 1;
    stockEntryProductTotalElements = 0;
    selectedStockEntryProduct = null;
    submitting = false;
    entrySubmitting = false;
    resetStockEntryStateAndUI();
    page = 0;
    totalPages = 0;
    stockPage = 0;
    stockTotalPages = 0;

    if (e.open) e.open.hidden = true;
    if (e.newProduct) e.newProduct.hidden = true;
    if (e.newStockEntryButton) e.newStockEntryButton.hidden = true;
    if (e.view) e.view.hidden = true;
    if (e.home) e.home.hidden = false;
    if (e.notice) e.notice.hidden = true;
    if (e.save) e.save.disabled = false;
    if (e.saveStockEntryButton) e.saveStockEntryButton.disabled = false;

    // Reset catalog inputs and content
    if (e.rows) e.rows.replaceChildren();
    if (e.cards) e.cards.replaceChildren();
    if (e.searchQuery) e.searchQuery.value = "";
    if (e.typeFilter) e.typeFilter.value = "";
    if (e.activeFilter) e.activeFilter.value = "";

    // Reset stock inputs and content
    if (e.stockBranchFilter) {
      e.stockBranchFilter.innerHTML = '<option value="">Selecciona una sucursal…</option>';
    }
    if (e.stockSearchQuery) e.stockSearchQuery.value = "";
    if (e.stockStatusFilter) e.stockStatusFilter.value = "";
    if (e.stocksRows) e.stocksRows.replaceChildren();
    if (e.stocksCards) e.stocksCards.replaceChildren();
    resetKpiAndAlertsToEmDash();

    state("initial");
    stockState("initial");
    closeEditor({ restoreFocus: false });
    closeStockEntryDialog();
    resetTabStateOnSessionEnd();
  }

  function open() {
    if (!permitted) return;
    if (e.home) e.home.hidden = true;
    if (e.view) e.view.hidden = false;
    if (e.title) e.title.focus({ preventScroll: true });

    if (e.paneBranchStocks || e.paneProductsCatalog) {
      if (currentActiveTab && isTabAuthorized(currentActiveTab)) {
        switchTab(currentActiveTab);
      }
    } else {
      // Direct catalog view when no tabs are defined (e.g. in products.test.html)
      if (hasProductRead) {
        if (e.searchQuery) e.searchQuery.focus({ preventScroll: true });
        search(0);
      }
    }
  }

  function home() {
    if (e.view) e.view.hidden = true;
    if (e.home) e.home.hidden = false;
    if (e.notice) e.notice.hidden = true;
  }

  // ==========================================
  // INVENTORY TABS (F04 - Accessible Tabs)
  // ==========================================

  function syncInitialTabState() {
    if (e.inventoryTabs && !e.inventoryTabs.getAttribute("aria-label")) {
      e.inventoryTabs.setAttribute("role", "tablist");
      e.inventoryTabs.setAttribute("aria-label", "Pestañas de inventario");
    }
    if (e.tabBranchStocks) {
      e.tabBranchStocks.setAttribute("role", "tab");
      e.tabBranchStocks.setAttribute("aria-controls", "pane-branch-stocks");
      e.tabBranchStocks.setAttribute("aria-selected", "true");
      e.tabBranchStocks.setAttribute("tabindex", "0");
      e.tabBranchStocks.tabIndex = 0;
      e.tabBranchStocks.classList.add("active");
    }
    if (e.tabProductsCatalog) {
      e.tabProductsCatalog.setAttribute("role", "tab");
      e.tabProductsCatalog.setAttribute("aria-controls", "pane-products-catalog");
      e.tabProductsCatalog.setAttribute("aria-selected", "false");
      e.tabProductsCatalog.setAttribute("tabindex", "-1");
      e.tabProductsCatalog.tabIndex = -1;
      e.tabProductsCatalog.classList.remove("active");
    }
    if (e.paneBranchStocks) {
      e.paneBranchStocks.setAttribute("role", "tabpanel");
      e.paneBranchStocks.setAttribute("aria-labelledby", "tab-branch-stocks");
      e.paneBranchStocks.removeAttribute("hidden");
      e.paneBranchStocks.hidden = false;
      e.paneBranchStocks.setAttribute("tabindex", "0");
      e.paneBranchStocks.tabIndex = 0;
      e.paneBranchStocks.classList.add("show", "active");
    }
    if (e.paneProductsCatalog) {
      e.paneProductsCatalog.setAttribute("role", "tabpanel");
      e.paneProductsCatalog.setAttribute("aria-labelledby", "tab-products-catalog");
      e.paneProductsCatalog.setAttribute("hidden", "true");
      e.paneProductsCatalog.hidden = true;
      e.paneProductsCatalog.setAttribute("tabindex", "-1");
      e.paneProductsCatalog.tabIndex = -1;
      e.paneProductsCatalog.classList.remove("show", "active");
    }
  }

  function resetTabStateOnSessionEnd() {
    currentActiveTab = "branch-stocks";
    if (e.tabBranchStocks) {
      e.tabBranchStocks.hidden = false;
      e.tabBranchStocks.parentElement?.removeAttribute("hidden");
    }
    if (e.tabProductsCatalog) {
      e.tabProductsCatalog.hidden = false;
      e.tabProductsCatalog.parentElement?.removeAttribute("hidden");
    }
    if (e.tabInventoryMovements) {
      e.tabInventoryMovements.hidden = false;
      e.tabInventoryMovements.parentElement?.removeAttribute("hidden");
    }
    if (e.tabInventoryAlerts) {
      e.tabInventoryAlerts.hidden = false;
      e.tabInventoryAlerts.parentElement?.removeAttribute("hidden");
    }
    syncInitialTabState();
  }

  function isTabAuthorized(tabId) {
    if (tabId === "branch-stocks") return hasInventoryRead;
    if (tabId === "products-catalog") return hasProductRead;
    if (tabId === "inventory-movements") return hasInventoryRead || canRegisterEntry;
    if (tabId === "inventory-alerts") return hasInventoryRead;
    return false;
  }

  function isTabNavigable(el, tabId) {
    if (!el || !isTabAuthorized(tabId)) return false;
    if (el.hidden || el.disabled) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    if (el.parentElement?.hidden || el.parentElement?.hasAttribute("hidden")) return false;
    return true;
  }

  function getNavigableTabs() {
    const list = [];
    if (isTabNavigable(e.tabBranchStocks, "branch-stocks")) {
      list.push({ id: "branch-stocks", element: e.tabBranchStocks });
    }
    if (isTabNavigable(e.tabProductsCatalog, "products-catalog")) {
      list.push({ id: "products-catalog", element: e.tabProductsCatalog });
    }
    if (isTabNavigable(e.tabInventoryMovements, "inventory-movements")) {
      list.push({ id: "inventory-movements", element: e.tabInventoryMovements });
    }
    if (isTabNavigable(e.tabInventoryAlerts, "inventory-alerts")) {
      list.push({ id: "inventory-alerts", element: e.tabInventoryAlerts });
    }
    return list;
  }

  function focusNavigableTab(target) {
    if (!target || !target.element) return;
    const allTabs = [e.tabBranchStocks, e.tabProductsCatalog, e.tabInventoryMovements, e.tabInventoryAlerts].filter(Boolean);
    allTabs.forEach((tab) => {
      const isTarget = tab === target.element;
      tab.setAttribute("tabindex", isTarget ? "0" : "-1");
      tab.tabIndex = isTarget ? 0 : -1;
    });
    target.element.focus();
  }

  function handleTabKeydown(event) {
    const key = event.key;
    if (
      key !== "ArrowRight" &&
      key !== "ArrowLeft" &&
      key !== "Home" &&
      key !== "End" &&
      key !== "Enter" &&
      key !== " " &&
      key !== "Spacebar"
    ) {
      return;
    }

    const navigable = getNavigableTabs();
    if (navigable.length === 0) return;

    const tabIdMap = {
      "tab-branch-stocks": "branch-stocks",
      "tab-products-catalog": "products-catalog",
      "tab-inventory-movements": "inventory-movements",
      "tab-inventory-alerts": "inventory-alerts"
    };
    const currentTabId = tabIdMap[event.currentTarget?.id] || "branch-stocks";
    const currentIndex = navigable.findIndex((t) => t.id === currentTabId);
    if (currentIndex === -1) return;

    if (key === "ArrowRight") {
      event.preventDefault();
      const nextIndex = (currentIndex + 1) % navigable.length;
      focusNavigableTab(navigable[nextIndex]);
    } else if (key === "ArrowLeft") {
      event.preventDefault();
      const prevIndex = (currentIndex - 1 + navigable.length) % navigable.length;
      focusNavigableTab(navigable[prevIndex]);
    } else if (key === "Home") {
      event.preventDefault();
      focusNavigableTab(navigable[0]);
    } else if (key === "End") {
      event.preventDefault();
      focusNavigableTab(navigable[navigable.length - 1]);
    } else if (key === "Enter" || key === " " || key === "Spacebar") {
      event.preventDefault();
      switchTab(currentTabId);
    }
  }

  function handleTabBlur() {
    queueMicrotask(() => {
      const activeEl = document.activeElement;
      const allTabs = [e.tabBranchStocks, e.tabProductsCatalog, e.tabInventoryMovements, e.tabInventoryAlerts].filter(Boolean);
      if (!allTabs.includes(activeEl)) {
        resetTabIndicesToActive();
      }
    });
  }

  function handleTablistFocusout(event) {
    const related = event.relatedTarget;
    if (!e.inventoryTabs || !e.inventoryTabs.contains(related)) {
      resetTabIndicesToActive();
    }
  }

  function resetTabIndicesToActive() {
    const isStocks = currentActiveTab === "branch-stocks" && hasInventoryRead;
    const isCatalog = currentActiveTab === "products-catalog" && hasProductRead;
    const isMovements = currentActiveTab === "inventory-movements" && (hasInventoryRead || canRegisterEntry);
    const isAlerts = currentActiveTab === "inventory-alerts" && hasInventoryRead;

    if (e.tabBranchStocks) {
      e.tabBranchStocks.setAttribute("tabindex", isStocks ? "0" : "-1");
      e.tabBranchStocks.tabIndex = isStocks ? 0 : -1;
    }
    if (e.tabProductsCatalog) {
      e.tabProductsCatalog.setAttribute("tabindex", isCatalog ? "0" : "-1");
      e.tabProductsCatalog.tabIndex = isCatalog ? 0 : -1;
    }
    if (e.tabInventoryMovements) {
      e.tabInventoryMovements.setAttribute("tabindex", isMovements ? "0" : "-1");
      e.tabInventoryMovements.tabIndex = isMovements ? 0 : -1;
    }
    if (e.tabInventoryAlerts) {
      e.tabInventoryAlerts.setAttribute("tabindex", isAlerts ? "0" : "-1");
      e.tabInventoryAlerts.tabIndex = isAlerts ? 0 : -1;
    }
  }

  function syncTabAttributes() {
    const isStocks = currentActiveTab === "branch-stocks" && hasInventoryRead;
    const isCatalog = currentActiveTab === "products-catalog" && hasProductRead;
    const isMovements = currentActiveTab === "inventory-movements" && (hasInventoryRead || canRegisterEntry);
    const isAlerts = currentActiveTab === "inventory-alerts" && hasInventoryRead;

    if (e.inventoryTabs && !e.inventoryTabs.getAttribute("aria-label")) {
      e.inventoryTabs.setAttribute("role", "tablist");
      e.inventoryTabs.setAttribute("aria-label", "Pestañas de inventario");
    }

    const tabConfig = [
      { tab: e.tabBranchStocks, pane: e.paneBranchStocks, active: isStocks, id: "pane-branch-stocks" },
      { tab: e.tabProductsCatalog, pane: e.paneProductsCatalog, active: isCatalog, id: "pane-products-catalog" },
      { tab: e.tabInventoryMovements, pane: e.paneInventoryMovements, active: isMovements, id: "pane-inventory-movements" },
      { tab: e.tabInventoryAlerts, pane: e.paneInventoryAlerts, active: isAlerts, id: "pane-inventory-alerts" }
    ];

    for (const { tab, pane, active, id } of tabConfig) {
      if (tab) {
        tab.setAttribute("role", "tab");
        tab.setAttribute("aria-controls", id);
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tab.setAttribute("tabindex", active ? "0" : "-1");
        tab.tabIndex = active ? 0 : -1;
        if (active) tab.classList.add("active");
        else tab.classList.remove("active");
      }
      if (pane) {
        pane.setAttribute("role", "tabpanel");
        pane.hidden = !active;
        if (active) {
          pane.removeAttribute("hidden");
          pane.setAttribute("tabindex", "0");
          pane.tabIndex = 0;
          pane.classList.add("show", "active");
        } else {
          pane.setAttribute("hidden", "true");
          pane.setAttribute("tabindex", "-1");
          pane.tabIndex = -1;
          pane.classList.remove("show", "active");
        }
      }
    }
  }

  function switchTab(targetTab) {
    if (!isTabAuthorized(targetTab)) return;

    currentActiveTab = targetTab;
    syncTabAttributes();
    onTabChanged?.(targetTab);

    if (e.productsBreadcrumbCurrent) {
      const titles = {
        "branch-stocks": "Existencias por sucursal",
        "products-catalog": "Catálogo de productos",
        "inventory-movements": "Movimientos y lotes",
        "inventory-alerts": "Alertas y vencimientos"
      };
      e.productsBreadcrumbCurrent.textContent = titles[targetTab] || "Existencias por sucursal";
    }

    if (e.productsSubtitle) {
      const subtitles = {
        "branch-stocks": "Gestiona existencias, medicamentos e insumos por sucursal.",
        "products-catalog": "Medicamentos, insumos y artículos registrados en la clínica.",
        "inventory-movements": "Registro operativo de entradas, salidas y trazabilidad de lotes.",
        "inventory-alerts": "Monitoreo operativo de stock mínimo, crítico, agotado y vencimientos."
      };
      e.productsSubtitle.textContent = subtitles[targetTab] || "Gestiona existencias, medicamentos e insumos por sucursal.";
    }

    if (targetTab === "branch-stocks" && e.paneBranchStocks) {
      if (e.newProduct) e.newProduct.hidden = true;
      if (e.catalogNewProductButton) e.catalogNewProductButton.hidden = true;
      if (e.newStockEntryButton) e.newStockEntryButton.hidden = !canRegisterEntry;
      if (!branchesLoaded && !branchLoading && hasInventoryRead) {
        loadBranches();
      }
    } else if (targetTab === "products-catalog") {
      if (e.newProduct) e.newProduct.hidden = !canCreate;
      if (e.catalogNewProductButton) e.catalogNewProductButton.hidden = !canCreate;
      if (e.newStockEntryButton) e.newStockEntryButton.hidden = true;
      if (hasProductRead && page === 0 && (!e.rows || e.rows.children.length === 0)) {
        search(0);
      }
    } else if (targetTab === "inventory-movements") {
      if (e.newProduct) e.newProduct.hidden = true;
      if (e.catalogNewProductButton) e.catalogNewProductButton.hidden = true;
      if (e.newStockEntryButton) e.newStockEntryButton.hidden = !canRegisterEntry;
      if (e.adjustStockButton) e.adjustStockButton.hidden = !canRegisterEntry;
      if (e.physicalCountButton) e.physicalCountButton.hidden = !canRegisterEntry;
      if (e.movementsNewEntryButton) e.movementsNewEntryButton.hidden = !canRegisterEntry;
      if (e.movementsEmptyRegisterBtn) e.movementsEmptyRegisterBtn.hidden = !canRegisterEntry;
      initMovementsTab();
    } else if (targetTab === "inventory-alerts") {
      if (e.newProduct) e.newProduct.hidden = true;
      if (e.catalogNewProductButton) e.catalogNewProductButton.hidden = true;
      if (e.newStockEntryButton) e.newStockEntryButton.hidden = !canRegisterEntry;
      initAlertsTab();
    }
  }

  async function openWithBranchAndStatus(branchId, status) {
    if (!permitted || !hasInventoryRead) return;
    open();
    switchTab("branch-stocks");
    if (!branchesLoaded) {
      await loadBranches();
    }
    if (e.stockBranchFilter && branchId) {
      e.stockBranchFilter.value = branchId;
    }
    if (e.stockStatusFilter) {
      e.stockStatusFilter.value = status || "";
    }
    if (e.stockSearchQuery) {
      e.stockSearchQuery.value = "";
    }
    await searchStocks(0);
  }

  async function openWithStatus(status) {
    if (!permitted || !hasInventoryRead) return;
    open();
    switchTab("branch-stocks");
    if (!branchesLoaded) {
      await loadBranches();
    }
    let targetBranch = e.stockBranchFilter ? e.stockBranchFilter.value : "";
    if (!targetBranch && e.stockBranchFilter && e.stockBranchFilter.options.length > 1) {
      for (let i = 1; i < e.stockBranchFilter.options.length; i++) {
        if (e.stockBranchFilter.options[i].value) {
          targetBranch = e.stockBranchFilter.options[i].value;
          e.stockBranchFilter.value = targetBranch;
          break;
        }
      }
    }
    if (e.stockStatusFilter) {
      e.stockStatusFilter.value = status || "";
    }
    if (e.stockSearchQuery) {
      e.stockSearchQuery.value = "";
    }
    if (targetBranch) {
      await searchStocks(0);
    }
  }

  async function resetStatusFilter() {
    if (!permitted || !hasInventoryRead) return;
    open();
    switchTab("branch-stocks");
    if (e.stockStatusFilter) {
      e.stockStatusFilter.value = "";
    }
    if (e.stockBranchFilter?.value) {
      await searchStocks(0);
    }
  }

  // ==========================================
  // BRANCH STOCKS (HU-028)
  // ==========================================

  function populateBranchSelector(selectEl, branches, preferredBranchId = "") {
    if (!selectEl) return "";
    const previousValue = selectEl.value || "";
    selectEl.innerHTML = '<option value="">Selecciona una sucursal…</option>';
    for (const branch of branches) {
      const opt = document.createElement("option");
      opt.value = branch.id;
      opt.textContent = branch.name;
      selectEl.appendChild(opt);
    }
    const validIds = new Set(branches.map((b) => String(b.id)));
    const resolved = validIds.has(String(previousValue))
      ? previousValue
      : (validIds.has(String(preferredBranchId)) ? preferredBranchId : (branches[0]?.id ?? ""));
    selectEl.value = resolved;
    return resolved;
  }

  async function loadBranches() {
    if (!hasInventoryRead) return [];
    if (branchesLoaded && cachedBranches.length > 0) return cachedBranches;
    if (branchLoadPromise) return branchLoadPromise;

    const currentSession = sessionEpoch;
    branchLoading = true;
    stockState("loading");

    branchLoadPromise = (async () => {
      try {
        const branches = await client.requestJson("/api/v1/inventory/branches");
        if (currentSession !== sessionEpoch || !hasInventoryRead) return [];

        branchesLoaded = true;
        branchLoading = false;
        cachedBranches = Array.isArray(branches) ? branches : [];

        const stockSelected = populateBranchSelector(e.stockBranchFilter, cachedBranches);
        populateBranchSelector(e.alertsBranchFilter, cachedBranches, stockSelected);

        if (cachedBranches.length > 0 && stockSelected) {
          searchStocks(0);
        } else if (e.stockBranchFilter) {
          stockState("empty");
        }
        return cachedBranches;
      } catch (error) {
        branchLoading = false;
        if (currentSession === sessionEpoch) {
          showStockError(error);
        }
        throw error;
      } finally {
        branchLoadPromise = null;
      }
    })();

    return branchLoadPromise;
  }

  function handleRetryStocks() {
    if (!branchesLoaded) {
      loadBranches();
    } else {
      searchStocks(stockPage);
    }
  }

  function submitStockSearch(event) {
    event.preventDefault();
    searchStocks(0);
  }

  function syncSortHeadersUI(buttons, activeField, activeDirection, dataKey) {
    if (!buttons) return;
    const iconNeutral = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/></svg>';
    const iconAsc = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
    const iconDesc = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';

    for (const btn of buttons) {
      const field = btn.dataset[dataKey];
      const th = btn.closest("th");
      const iconEl = btn.querySelector(".pc-sort-icon");
      const isActive = field === activeField;
      btn.classList.toggle("is-active", isActive);
      if (th) {
        th.setAttribute("aria-sort", isActive ? (activeDirection === "desc" ? "descending" : "ascending") : "none");
      }
      if (iconEl) {
        iconEl.innerHTML = isActive ? (activeDirection === "desc" ? iconDesc : iconAsc) : iconNeutral;
      }
    }
  }

  function syncStockSortHeadersUI() {
    syncSortHeadersUI(e.stockSortButtons, stockSortBy, stockSortDirection, "stockSort");
  }

  function syncCatalogSortHeadersUI() {
    syncSortHeadersUI(e.catalogSortButtons, catalogSortBy, catalogSortDirection, "catalogSort");
  }

  function syncAlertsSortHeadersUI() {
    syncSortHeadersUI(e.alertsSortButtons, alertsSortBy, alertsSortDirection, "alertSort");
  }

  function handleAlertsColumnSort(rawField) {
    if (!ALLOWED_STOCK_SORT_FIELDS.has(rawField)) return;
    if (alertsSortBy === rawField) {
      alertsSortDirection = alertsSortDirection === "asc" ? "desc" : "asc";
    } else {
      alertsSortBy = rawField;
      alertsSortDirection = "asc";
    }
    syncAlertsSortHeadersUI();
    loadAlertsView(currentAlertFilter, 0);
  }

  function handleStockColumnSort(rawField) {
    if (!hasInventoryRead || !ALLOWED_STOCK_SORT_FIELDS.has(rawField)) return;
    if (stockSortBy === rawField) {
      stockSortDirection = stockSortDirection === "asc" ? "desc" : "asc";
    } else {
      stockSortBy = rawField;
      stockSortDirection = "asc";
    }
    syncStockSortHeadersUI();
    searchStocks(0);
  }

  function clearStockSearch() {
    if (e.stockSearchQuery) e.stockSearchQuery.value = "";
    if (e.stockStatusFilter) e.stockStatusFilter.value = "";
    stockSortBy = "name";
    stockSortDirection = "asc";
    syncStockSortHeadersUI();
    searchStocks(0);
  }

  async function searchStocks(targetPage) {
    if (!hasInventoryRead) return;
    const branchId = e.stockBranchFilter?.value;
    if (!branchId) {
      stockState("initial");
      return;
    }

    const currentSession = sessionEpoch;
    const currentSearchId = ++activeStockSearchId;
    const requestedBranchId = branchId;
    const requestedQuery = e.stockSearchQuery?.value.trim() ?? "";
    const requestedStatus = e.stockStatusFilter?.value ?? "";

    if (lastLoadedStockBranchId !== requestedBranchId) {
      resetKpiAndAlertsToEmDash();
    }
    setAlertsPanelState("unavailable", {
      title: "Consultando alertas…",
      message: "Consultando alertas operativas de la sucursal…"
    });

    stockLoading = true;
    stockState("loading");
    setStockKpisLoading(true);

    const params = new URLSearchParams();
    params.set("branchId", branchId);
    if (requestedQuery) params.set("query", requestedQuery);
    if (requestedStatus) params.set("status", requestedStatus);
    params.set("page", String(Math.max(0, targetPage)));
    const pageSize = stockViewMode === "warehouse" ? 12 : 6;
    params.set("size", String(pageSize));
    params.set("sortBy", ALLOWED_STOCK_SORT_FIELDS.has(stockSortBy) ? stockSortBy : "name");
    params.set("direction", ALLOWED_SORT_DIRECTIONS.has(stockSortDirection) ? stockSortDirection : "asc");

    try {
      const response = await client.requestJson(`/api/v1/inventory/stocks?${params.toString()}`);
      // Strictly enforce that this response matches the current session, the latest searchId,
      // and that the user hasn't switched branches in the meantime
      if (currentSession !== sessionEpoch || currentSearchId !== activeStockSearchId || !hasInventoryRead) {
        return;
      }
      if (e.stockBranchFilter && e.stockBranchFilter.value !== requestedBranchId) {
        return;
      }

      lastLoadedStockBranchId = requestedBranchId;
      stockPage = response.page ?? 0;
      stockTotalPages = response.totalPages ?? 0;
      renderStocks(response, requestedBranchId);
    } catch (error) {
      if (currentSession !== sessionEpoch || currentSearchId !== activeStockSearchId || !hasInventoryRead) {
        return;
      }
      showStockError(error);
    } finally {
      if (currentSession === sessionEpoch && currentSearchId === activeStockSearchId) {
        stockLoading = false;
      }
    }
  }

  function renderStocks(response, requestedBranchId) {
    const items = response.content ?? [];
    const summary = response.summary;

    // Render KPI Summary & Lateral Alerts
    if (summary) {
      if (e.stocksSummary) {
        e.stocksSummary.hidden = false;
        e.stocksSummary.setAttribute("aria-busy", "false");
      }
      setStockKpiValue(e.stockKpiTotal, summary.totalProducts ?? 0);
      setStockKpiValue(e.stockKpiNormal, summary.normalStock ?? 0);
      const lowCount = summary.lowStockProducts ?? summary.lowStock ?? 0;
      const criticalCount = summary.criticalStockProducts ?? summary.criticalStock ?? 0;
      const outCount = summary.outOfStockProducts ?? summary.outOfStock ?? 0;
      const withoutCount = summary.withoutInventory ?? 0;

      // Desglose estricto de productos vs lotes
      const nearExpiryProducts = summary.nearExpiry != null
        ? summary.nearExpiry
        : (summary.nearExpiryProducts != null ? summary.nearExpiryProducts : (summary.nearExpiryBatches ?? 0));
      const expiredProducts = summary.expired != null
        ? summary.expired
        : (summary.expiredProducts != null ? summary.expiredProducts : (summary.expiredBatches ?? 0));

      const nearExpiryBatches = summary.nearExpiryBatches;
      const expiredBatches = summary.expiredBatches;

      setStockKpiValue(e.stockKpiLow, lowCount);
      setStockKpiValue(e.stockKpiCritical, criticalCount);
      setStockKpiValue(e.stockKpiOut, outCount);
      setStockKpiValue(e.stockKpiWithout, withoutCount);
      setStockKpiValue(e.stockKpiNearExpiry, nearExpiryProducts);
      setStockKpiValue(e.stockKpiExpired, expiredProducts);

      renderStocksStatusBarChart({
        totalProducts: summary.totalProducts ?? 0,
        withoutInventory: withoutCount,
        NORMAL: summary.normalStock ?? 0,
        BAJO: lowCount,
        CRITICO: criticalCount,
        AGOTADO: outCount
      }, requestedBranchId);

      if (e.stockKpiNearExpirySubtext) {
        if (nearExpiryBatches != null && nearExpiryBatches !== nearExpiryProducts) {
          e.stockKpiNearExpirySubtext.textContent = `${nearExpiryBatches} ${nearExpiryBatches === 1 ? "lote" : "lotes"} (≤ 30 d)`;
        } else {
          e.stockKpiNearExpirySubtext.textContent = "≤ 30 días";
        }
      }

      // Desglose del panel lateral de alertas operativas
      if (e.stockAlertsCriticalCount) {
        e.stockAlertsCriticalCount.textContent = String(criticalCount);
        e.stockAlertsCriticalCount.classList.toggle("is-danger", criticalCount > 0);
      }
      if (e.stockAlertsNearExpiryCount) {
        e.stockAlertsNearExpiryCount.textContent = String(nearExpiryProducts);
        e.stockAlertsNearExpiryCount.classList.toggle("is-amber", nearExpiryProducts > 0);
      }
      if (e.stockAlertsExpiredCount) {
        e.stockAlertsExpiredCount.textContent = String(expiredProducts);
        e.stockAlertsExpiredCount.classList.toggle("is-danger", expiredProducts > 0);
      }
      if (e.alertFilterCritical) e.alertFilterCritical.hidden = criticalCount <= 0;
      if (e.alertFilterNearExpiry) e.alertFilterNearExpiry.hidden = nearExpiryProducts <= 0;
      if (e.alertFilterExpired) e.alertFilterExpired.hidden = expiredProducts <= 0;
      if (e.alertFilterLow) e.alertFilterLow.hidden = lowCount <= 0;
      if (e.alertFilterOut) e.alertFilterOut.hidden = outCount <= 0;
      const secondaryActionsWrap = document.querySelector("#stock-alerts-secondary-actions");
      if (secondaryActionsWrap) secondaryActionsWrap.hidden = (lowCount <= 0 && outCount <= 0);

      if (e.stockAlertsNearExpiryBatches) {
        if (nearExpiryBatches != null && nearExpiryBatches > 0) {
          e.stockAlertsNearExpiryBatches.textContent = `(${nearExpiryBatches} ${nearExpiryBatches === 1 ? "lote" : "lotes"})`;
          e.stockAlertsNearExpiryBatches.hidden = false;
        } else {
          e.stockAlertsNearExpiryBatches.hidden = true;
        }
      }

      if (e.stockAlertsExpiredBatches) {
        if (expiredBatches != null && expiredBatches > 0) {
          e.stockAlertsExpiredBatches.textContent = `(${expiredBatches} ${expiredBatches === 1 ? "lote" : "lotes"})`;
          e.stockAlertsExpiredBatches.hidden = false;
        } else {
          e.stockAlertsExpiredBatches.hidden = true;
        }
      }

      // Considerar stock bajo y agotado además de crítico y vencimientos antes de declarar ausencia de alertas
      const hasAlerts = (criticalCount > 0) || (lowCount > 0) || (outCount > 0) || (nearExpiryProducts > 0) || (expiredProducts > 0);
      if (hasAlerts) {
        setAlertsPanelState("active");
      } else {
        setAlertsPanelState("empty");
      }
    } else {
      resetKpiAndAlertsToEmDash();
      setAlertsPanelState("unavailable", {
        title: "Resumen no disponible",
        message: "No hay datos suficientes para evaluar las alertas operativas de esta sucursal."
      });
    }

    if (items.length === 0) {
      updateStocksEmptyState(summary);
      stockState("empty");
      return;
    }

    stockState("content");

    if (e.stocksResultCount) {
      const total = response.totalElements ?? items.length;
      e.stocksResultCount.textContent = `${total} ${total === 1 ? "producto" : "productos"}`;
    }

    // Render desktop table rows (7 columnas compactas)
    if (e.stocksRows) {
      e.stocksRows.replaceChildren();
      for (const item of items) {
        const tr = document.createElement("tr");

        const stockDisplay = formatStockQuantity(item);
        const minStockDisplay = formatMinStockQuantity(item);
        const expDisplay = formatExpiration(item);
        const stockBadge = formatStockStatusBadge(item.stockStatus);
        const expBadge = formatExpirationBadge(item.expirationStatus, item);
        const typeLabel = item.type === "MEDICAMENTO" ? "Medicamento" : item.type === "INSUMO" ? "Insumo" : "Producto";

        const actionsHtml = canRegisterEntry
          ? `<button class="btn btn-sm btn-outline-primary pc-stock-entry-row-btn" type="button"
               data-product-id="${escapeHtml(item.productId || item.id || "")}"
               data-product-name="${escapeHtml(item.name || "")}"
               data-product-sku="${escapeHtml(item.sku || "")}"
               data-product-unit="${escapeHtml(item.unitOfMeasure || "Unidad")}"
               data-requires-batch="${item.requiresBatch ? "true" : "false"}"
               aria-label="Registrar entrada para ${escapeHtml(item.name || "")}"
               title="Registrar entrada de stock">+ Entrada</button>`
          : `<span class="text-muted small">—</span>`;

        const showExpBadge = item.expiredBatchesCount > 0
          || item.nearExpiryBatchesCount > 0
          || item.expirationStatus === "PROXIMO_A_VENCER"
          || item.expirationStatus === "VENCIDO";
        const expiryCellHtml = showExpBadge
          ? `<div class="pc-stock-expiry-date">${expDisplay}</div><div class="pc-stock-expiry-badge">${expBadge}</div>`
          : `<div class="pc-stock-expiry-date">${expDisplay}</div>`;

        tr.innerHTML = `
          <td class="pc-col-stock-product">
            <div class="pc-stock-product-name" title="${escapeHtml(item.name || "")}">${escapeHtml(item.name)}</div>
            <div class="pc-stock-product-sku" title="${escapeHtml(item.sku || "")}">${escapeHtml(item.sku)}</div>
          </td>
          <td class="pc-col-stock-category">
            <div class="pc-stock-category-name" title="${escapeHtml(item.category || "—")}">${escapeHtml(item.category || "—")}</div>
            <div class="pc-stock-type-label">${escapeHtml(typeLabel)}</div>
          </td>
          <td class="pc-col-stock-current text-end">${stockDisplay}</td>
          <td class="pc-col-stock-min text-end">${minStockDisplay}</td>
          <td class="pc-col-stock-status">${stockBadge}</td>
          <td class="pc-col-stock-expiry">${expiryCellHtml}</td>
          <td class="pc-col-stock-actions text-end">${actionsHtml}</td>
        `;
        e.stocksRows.appendChild(tr);
      }
    }

    // Render mobile cards
    if (e.stocksCards) {
      e.stocksCards.replaceChildren();
      for (const item of items) {
        const card = document.createElement("div");
        card.className = "card border p-3 bg-white";
        const entryBtnHtml = canRegisterEntry
          ? `<div class="mt-2 pt-2 border-top text-end">
               <button class="btn btn-sm btn-outline-primary pc-stock-entry-row-btn" type="button"
                 data-product-id="${escapeHtml(item.productId || item.id || "")}"
                 data-product-name="${escapeHtml(item.name || "")}"
                 data-product-sku="${escapeHtml(item.sku || "")}"
                 data-product-unit="${escapeHtml(item.unitOfMeasure || "Unidad")}"
                 data-requires-batch="${item.requiresBatch ? "true" : "false"}">+ Registrar entrada</button>
             </div>`
          : "";
        card.innerHTML = `
          <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
            <div>
              <h4 class="h6 mb-0">${escapeHtml(item.name)}</h4>
              <span class="small text-secondary font-monospace">${escapeHtml(item.sku)}</span>
            </div>
            ${formatStockStatusBadge(item.stockStatus)}
          </div>
          <div class="d-flex flex-wrap gap-2 mb-2">
            ${renderTypeBadge(item.type)}
            <span class="badge bg-light text-secondary border">${escapeHtml(item.category || "—")}</span>
            ${formatExpirationBadge(item.expirationStatus, item)}
          </div>
          <div class="row g-2 small border-top pt-2">
            <div class="col-6">
              <span class="text-secondary d-block">Stock actual:</span>
              ${formatStockQuantity(item)}
            </div>
            <div class="col-6">
              <span class="text-secondary d-block">Stock mínimo:</span>
              ${formatMinStockQuantity(item)}
            </div>
            <div class="col-12 mt-1">
              <span class="text-secondary">Próximo vencimiento:</span> ${formatExpiration(item)}
            </div>
          </div>
          ${entryBtnHtml}
        `;
        e.stocksCards.appendChild(card);
      }
    }

    // Pagination
    if (e.stocksPagination) {
      e.stocksPagination.hidden = response.totalPages <= 1;
      if (e.stockPageStatus) {
        e.stockPageStatus.textContent = `Página ${response.page + 1} de ${Math.max(1, response.totalPages)} (${response.totalElements} existencias)`;
      }
      if (e.stockPrevious) {
        e.stockPrevious.disabled = response.page <= 0;
      }
      if (e.stockNext) {
        e.stockNext.disabled = response.page + 1 >= response.totalPages;
      }
    }

    renderWarehouseShelves(items, response);
    applyStockViewModeVisibility();
  }

  function setStockViewMode(mode) {
    const nextMode = mode === "warehouse" ? "warehouse" : "table";
    if (stockViewMode === nextMode) return;
    stockViewMode = nextMode;
    applyStockViewModeVisibility();
    searchStocks(0);
  }

  function applyStockViewModeVisibility() {
    const isWarehouse = stockViewMode === "warehouse";
    if (e.stocksViewTableBtn) {
      e.stocksViewTableBtn.classList.toggle("is-active", !isWarehouse);
      e.stocksViewTableBtn.setAttribute("aria-pressed", String(!isWarehouse));
    }
    if (e.stocksViewWarehouseBtn) {
      e.stocksViewWarehouseBtn.classList.toggle("is-active", isWarehouse);
      e.stocksViewWarehouseBtn.setAttribute("aria-pressed", String(isWarehouse));
    }
    if (e.stocksTableWrap) {
      e.stocksTableWrap.classList.toggle("d-none", isWarehouse);
      e.stocksTableWrap.classList.toggle("d-md-block", !isWarehouse);
    }
    if (e.stocksCards) {
      e.stocksCards.classList.toggle("d-none", isWarehouse);
      e.stocksCards.classList.toggle("d-md-none", !isWarehouse);
    }
    if (e.stocksWarehouseView) {
      e.stocksWarehouseView.hidden = !isWarehouse;
    }
  }

  function getWarehouseProductShape(item) {
    const category = String(item.category || "").toLowerCase();
    const unit = String(item.unitOfMeasure || "").toLowerCase();
    const type = String(item.type || "").toUpperCase();

    if (category.includes("vacuna") || unit.includes("vial") || unit.includes("dosis") || unit.includes("ampolla")) return "vial";
    if (category.includes("alimento") || category.includes("nutri") || unit.includes("bolsa") || unit.includes("saco") || unit.includes("kg")) return "bag";
    if (type === "MEDICAMENTO" || unit.includes("frasco") || unit.includes("ml") || unit.includes("got")) return "bottle";
    return "box";
  }

  function getWarehouseIllustrationSvg(item, isOutOfStock) {
    const shape = getWarehouseProductShape(item);
    const bodyFill = isOutOfStock ? "#F1F5F9" : "#FFFFFF";
    const navy = isOutOfStock ? "#94A3B8" : "#1E3A8A";
    const blueMid = isOutOfStock ? "#CBD5E1" : "#2447A8";
    const softBlue = isOutOfStock ? "#E2E8F0" : "#DCE7F7";
    const tintBlue = isOutOfStock ? "#E2E8F0" : "#EEF3FA";
    const accent = isOutOfStock ? "#CBD5E1" : "#8BEF3D";

    if (shape === "vial") {
      return `
        <svg viewBox="0 0 64 64" width="60" height="60" fill="none" aria-hidden="true">
          <ellipse cx="32" cy="58" rx="22" ry="3" fill="${navy}" opacity=".12"/>
          <rect x="22" y="7" width="20" height="7" rx="2.5" fill="${navy}"/>
          <rect x="25" y="14" width="14" height="5" fill="${softBlue}"/>
          <path d="M21 19H43L46 24V51C46 53.76 43.76 56 41 56H23C20.24 56 18 53.76 18 51V24L21 19Z" fill="${bodyFill}" stroke="${navy}" stroke-width="2.2" stroke-linejoin="round"/>
          <rect x="22" y="28" width="20" height="16" rx="3" fill="${tintBlue}" stroke="${softBlue}" stroke-width="1.2"/>
          <path d="M22 44H42V50C42 51.1 41.1 52 40 52H24C22.9 52 22 51.1 22 50V44Z" fill="${softBlue}"/>
          <rect x="25" y="33" width="14" height="5" rx="2" fill="${accent}"/>
        </svg>`;
    }

    if (shape === "bag") {
      return `
        <svg viewBox="0 0 64 64" width="60" height="60" fill="none" aria-hidden="true">
          <ellipse cx="32" cy="58" rx="22" ry="3" fill="${navy}" opacity=".12"/>
          <path d="M18 11L24 16H40L46 11L50 20V52C50 54.21 48.21 56 46 56H18C15.79 56 14 54.21 14 52V20L18 11Z" fill="${bodyFill}" stroke="${navy}" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M44 18L48 21V52Q48 54 45 54H39L43 49Z" fill="${softBlue}"/><path d="M16 21H48" stroke="${blueMid}" stroke-width="2"/>
          <path d="M24 16C24 12.5 27.5 10 32 10C36.5 10 40 12.5 40 16" stroke="${navy}" stroke-width="2" stroke-linecap="round"/>
          <rect x="20" y="27" width="24" height="18" rx="4" fill="${tintBlue}"/>
          <path d="M19 47H38M19 50H34" stroke="${softBlue}" stroke-width="1.5" stroke-linecap="round"/><circle cx="32" cy="36" r="5" fill="${accent}"/>
        </svg>`;
    }

    if (shape === "bottle") {
      return `
        <svg viewBox="0 0 64 64" width="60" height="60" fill="none" aria-hidden="true">
          <ellipse cx="32" cy="58" rx="22" ry="3" fill="${navy}" opacity=".12"/>
          <rect x="23" y="7" width="18" height="8" rx="2.5" fill="${navy}"/>
          <rect x="25" y="15" width="14" height="4" fill="${softBlue}"/>
          <path d="M22 19H42L47 26V51C47 53.76 44.76 56 42 56H22C19.24 56 17 53.76 17 51V26L22 19Z" fill="${bodyFill}" stroke="${navy}" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M38 20H41L46 26V51Q46 55 42 55H37Q41 52 41 49V27Z" fill="${softBlue}"/><path d="M25 10H37" stroke="${softBlue}" stroke-opacity=".55" stroke-width="1.5" stroke-linecap="round"/><rect x="21" y="29" width="22" height="16" rx="3" fill="${tintBlue}"/>
          <path d="M32 32V42M27 37H37" stroke="${blueMid}" stroke-width="2.4" stroke-linecap="round"/>
          <rect x="22" y="48" width="20" height="4" rx="2" fill="${accent}"/>
        </svg>`;
    }

    return `
      <svg viewBox="0 0 64 64" width="60" height="60" fill="none" aria-hidden="true">
          <ellipse cx="32" cy="58" rx="22" ry="3" fill="${navy}" opacity=".12"/>
        <path d="M12 20L32 11L52 20V47L32 56L12 47V20Z" fill="${bodyFill}" stroke="${navy}" stroke-width="2.2" stroke-linejoin="round"/>
        <path d="M14 20L32 12L50 20L32 28Z" fill="${tintBlue}"/><path d="M32 29L51 21V46L32 55Z" fill="${softBlue}"/><path d="M12 20L32 29L52 20" stroke="${navy}" stroke-width="2"/>
        <path d="M32 29V56" stroke="${navy}" stroke-width="2"/>
        <path d="M21 15.5L41 24.5" stroke="${softBlue}" stroke-width="4" stroke-linecap="round"/>
        <path d="M37 35L46 31V39L37 43Z" fill="${accent}"/>
      </svg>`;
  }

  function getWarehouseStockStatusMeta(status) {
    switch (status) {
      case "NORMAL":
        return { label: "Normal", cls: "pc-shelf-badge--normal" };
      case "BAJO":
        return { label: "Stock bajo", cls: "pc-shelf-badge--low" };
      case "CRITICO":
        return { label: "Crítico", cls: "pc-shelf-badge--critical" };
      case "AGOTADO":
      default:
        return { label: "Agotado", cls: "pc-shelf-badge--out" };
    }
  }

  function formatWarehouseUnitLabel(rawUnit, numericQty) {
    const clean = String(rawUnit || "unid.").trim();
    if (!clean) return "unid.";
    const lower = clean.toLowerCase();
    const isSingular = Math.abs(numericQty - 1) < 1e-9;
    const pluralMap = {
      caja: isSingular ? "caja" : "cajas",
      frasco: isSingular ? "frasco" : "frascos",
      tableta: isSingular ? "tableta" : "tabletas",
      vial: isSingular ? "vial" : "viales",
      bolsa: isSingular ? "bolsa" : "bolsas",
      ampolla: isSingular ? "ampolla" : "ampollas",
      sobre: isSingular ? "sobre" : "sobres",
      unidad: isSingular ? "unidad" : "unidades",
      paquete: isSingular ? "paquete" : "paquetes",
      jeringa: isSingular ? "jeringa" : "jeringas",
      rollo: isSingular ? "rollo" : "rollos",
      tubo: isSingular ? "tubo" : "tubos"
    };
    return pluralMap[lower] || lower;
  }

  function getWarehouseStockDisplayParts(item, overrideStock) {
    const rawStock = overrideStock !== undefined ? overrideStock : item.currentStock;
    const hasRecord = overrideStock !== undefined ? true : Boolean(item.hasInventoryRecord);
    const numeric = hasRecord && rawStock != null && !Number.isNaN(Number(rawStock))
      ? Number(rawStock)
      : 0;
    const amount = Number(numeric.toFixed(2)).toString();
    return {
      amount,
      unit: formatWarehouseUnitLabel(item.unitOfMeasure, numeric)
    };
  }

  function formatWarehouseShortDate(isoDate) {
    if (!isoDate || typeof isoDate !== "string") return "Sin vencimiento";
    const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return isoDate;
    const months = ["ene.", "feb.", "mar.", "abr.", "may.", "jun.", "jul.", "ago.", "sep.", "oct.", "nov.", "dic."];
    const year = match[1];
    const monthIdx = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    return `${day} ${months[monthIdx] || match[2]} ${year}`;
  }

  function renderWarehouseDetailSummary(container, parts, minParts, statusMeta) {
    if (!container) return;
    container.replaceChildren();

    const metrics = document.createElement("div");
    metrics.className = "pc-warehouse-detail-metrics";

    const stockMetric = document.createElement("div");
    stockMetric.className = "pc-warehouse-detail-metric";
    const stockLbl = document.createElement("span");
    stockLbl.textContent = "Saldo en sede ·";
    const stockVal = document.createElement("strong");
    stockVal.textContent = `${parts.amount} ${parts.unit}`.trim();
    stockMetric.append(stockLbl, stockVal);

    const minMetric = document.createElement("div");
    minMetric.className = "pc-warehouse-detail-metric";
    const minLbl = document.createElement("span");
    minLbl.textContent = "Stock mínimo ·";
    const minVal = document.createElement("strong");
    minVal.textContent = minParts
      ? `${minParts.amount} ${minParts.unit}`.trim()
      : "Sin definir";
    minMetric.append(minLbl, minVal);

    metrics.append(stockMetric, minMetric);

    const badge = document.createElement("span");
    badge.className = `pc-shelf-badge ${statusMeta.cls}`;
    badge.textContent = statusMeta.label;

    container.append(metrics, badge);
  }

  function renderWarehouseShelves(items, response) {
    if (!e.stocksWarehouseShelves) return;

    if (e.stocksWarehousePageNote) {
      const total = response.totalElements ?? items.length;
      const page = response.page ?? 0;
      const size = response.size ?? (stockViewMode === "warehouse" ? 12 : 6);
      const start = total === 0 || items.length === 0 ? 0 : page * size + 1;
      const end = total === 0 || items.length === 0 ? 0 : start + items.length - 1;
      e.stocksWarehousePageNote.textContent = `${start}–${end} de ${total} ${total === 1 ? "producto" : "productos"}`;
    }

    e.stocksWarehouseShelves.replaceChildren();

    const groups = new Map();
    for (const item of items) {
      const category = (item.category && String(item.category).trim()) || "Sin categoría";
      if (!groups.has(category)) {
        groups.set(category, []);
      }
      groups.get(category).push(item);
    }

    for (const [category, shelfItems] of groups.entries()) {
      const shelf = document.createElement("section");
      const spanCount = Math.min(4, Math.max(1, shelfItems.length));
      shelf.className = `pc-warehouse-shelf pc-warehouse-shelf--span-${spanCount}`;

      const header = document.createElement("div");
      header.className = "pc-warehouse-shelf-header";

      const title = document.createElement("h4");
      title.className = "pc-warehouse-shelf-title";
      title.textContent = category;

      const count = document.createElement("span");
      count.className = "pc-warehouse-shelf-count";
      count.textContent = `${shelfItems.length} ${shelfItems.length === 1 ? "producto" : "productos"}`;

      header.append(title, count);

      const grid = document.createElement("div");
      grid.className = "pc-warehouse-shelf-grid";

      for (const item of shelfItems) {
        const isOutOfStock = item.stockStatus === "AGOTADO" || !item.hasInventoryRecord || Number(item.currentStock) <= 0;
        const statusMeta = getWarehouseStockStatusMeta(item.stockStatus);
        const qtyParts = getWarehouseStockDisplayParts(item);

        const slot = document.createElement("button");
        slot.type = "button";
        slot.className = `pc-shelf-slot${isOutOfStock ? " pc-shelf-slot--empty" : ""}`;
        slot.setAttribute("aria-label", `${item.name || "Producto"} — ${qtyParts.amount} ${qtyParts.unit} — ${statusMeta.label}`);

        const visual = document.createElement("div");
        visual.className = "pc-shelf-visual";

        const illus = document.createElement("div");
        illus.className = "pc-shelf-illustration";
        const shape = getWarehouseProductShape(item);
        illus.innerHTML = `<span class="pc-shelf-model pc-shelf-model--${shape}" aria-hidden="true">
          <span class="pc-shelf-model-side pc-shelf-model-side--left"></span>
          <span class="pc-shelf-model-side pc-shelf-model-side--right"></span>
          <span class="pc-shelf-model-top"></span>
          <span class="pc-shelf-model-base"></span>
          <span class="pc-shelf-model-back"></span>
          <span class="pc-shelf-model-front"><span></span></span>
        </span>`;

        const shadow = document.createElement("span");
        shadow.className = "pc-shelf-shadow";
        shadow.setAttribute("aria-hidden", "true");

        visual.append(illus, shadow);

        const label = document.createElement("div");
        label.className = "pc-shelf-label";

        const name = document.createElement("div");
        name.className = "pc-shelf-name";
        name.textContent = item.name || "Producto";

        const qtyWrap = document.createElement("div");
        qtyWrap.className = `pc-shelf-qty${isOutOfStock ? " pc-shelf-qty--zero" : ""}`;
        const qtyAmount = document.createElement("span");
        qtyAmount.className = "pc-shelf-qty-amount";
        qtyAmount.textContent = qtyParts.amount;
        const qtyUnit = document.createElement("span");
        qtyUnit.className = "pc-shelf-qty-unit";
        qtyUnit.textContent = qtyParts.unit;
        qtyWrap.append(qtyAmount, qtyUnit);

        const badges = document.createElement("div");
        badges.className = "pc-shelf-badges";

        const statusBadge = document.createElement("span");
        statusBadge.className = `pc-shelf-badge ${statusMeta.cls}`;
        statusBadge.textContent = statusMeta.label;
        badges.appendChild(statusBadge);

        if (item.expiredBatchesCount > 0 || item.expirationStatus === "VENCIDO") {
          const expBadge = document.createElement("span");
          expBadge.className = "pc-shelf-badge pc-shelf-badge--expired";
          expBadge.textContent = item.expiredBatchesCount > 1
            ? `${item.expiredBatchesCount} lotes vencidos`
            : "Lote vencido";
          badges.appendChild(expBadge);
        } else if (item.nearExpiryBatchesCount > 0 || item.expirationStatus === "PROXIMO_A_VENCER") {
          const expBadge = document.createElement("span");
          expBadge.className = "pc-shelf-badge pc-shelf-badge--expiry";
          expBadge.textContent = item.nearExpiryBatchesCount > 1
            ? `${item.nearExpiryBatchesCount} próximos a vencer`
            : "Próximo a vencer";
          badges.appendChild(expBadge);
        }

        label.append(name, qtyWrap, badges);
        slot.append(visual, label);
        slot.addEventListener("click", () => openWarehouseProductDetail(item));
        grid.appendChild(slot);
      }

      shelf.append(header, grid);
      e.stocksWarehouseShelves.appendChild(shelf);
    }
  }

  async function openWarehouseProductDetail(item) {
    if (!e.warehouseProductDialog) return;

    const branchId = e.stockBranchFilter?.value;
    const productId = item.productId || item.id;
    const branchName = e.stockBranchFilter?.selectedOptions?.[0]?.textContent?.trim() || "Sede seleccionada";
    const statusMeta = getWarehouseStockStatusMeta(item.stockStatus);
    const isOutOfStock = item.stockStatus === "AGOTADO" || !item.hasInventoryRecord || Number(item.currentStock) <= 0;

    if (e.warehouseProductIcon) {
      e.warehouseProductIcon.innerHTML = getWarehouseIllustrationSvg(item, isOutOfStock);
    }
    if (e.warehouseProductTitle) {
      e.warehouseProductTitle.textContent = item.name || "Detalle de producto";
    }
    if (e.warehouseProductSubtitle) {
      e.warehouseProductSubtitle.textContent = `${item.sku || "Sin SKU"} · ${item.category || "Sin categoría"} · ${branchName}`;
    }
    const initialParts = getWarehouseStockDisplayParts(item);
    const initialMinParts = item.hasInventoryRecord && item.minimumStock != null
      ? getWarehouseStockDisplayParts(item, item.minimumStock)
      : null;
    renderWarehouseDetailSummary(e.warehouseProductSummary, initialParts, initialMinParts, statusMeta);
    if (e.warehouseProductBatches) {
      e.warehouseProductBatches.innerHTML = `<div class="pc-warehouse-batches-empty">Consultando lotes y vencimientos de la sede…</div>`;
    }

    if (typeof e.warehouseProductDialog.showModal === "function" && !e.warehouseProductDialog.open) {
      e.warehouseProductDialog.showModal();
    }

    if (!branchId || !productId) {
      if (e.warehouseProductBatches) {
        e.warehouseProductBatches.innerHTML = `<div class="pc-warehouse-batches-empty">Selecciona una sede válida para consultar los lotes.</div>`;
      }
      return;
    }

    try {
      const [avail, batches] = await Promise.all([
        client.requestJson(`/api/v1/inventory/branches/${encodeURIComponent(branchId)}/products/${encodeURIComponent(productId)}/availability`).catch(() => null),
        item.requiresBatch
          ? client.requestJson(`/api/v1/inventory/branches/${encodeURIComponent(branchId)}/products/${encodeURIComponent(productId)}/batches`)
          : Promise.resolve([])
      ]);

      if (avail && e.warehouseProductSummary) {
        const liveParts = getWarehouseStockDisplayParts(item, avail.currentStock);
        const liveMinParts = avail.minimumStock != null
          ? getWarehouseStockDisplayParts(item, avail.minimumStock)
          : initialMinParts;
        renderWarehouseDetailSummary(e.warehouseProductSummary, liveParts, liveMinParts, statusMeta);
      }

      if (!e.warehouseProductBatches) return;

      if (!item.requiresBatch) {
        e.warehouseProductBatches.innerHTML = `<div class="pc-warehouse-batches-empty">Este producto no requiere seguimiento por lote.</div>`;
        return;
      }

      const list = Array.isArray(batches) ? batches : [];
      if (list.length === 0) {
        e.warehouseProductBatches.innerHTML = `<div class="pc-warehouse-batches-empty">Sin lotes registrados para este producto en la sede seleccionada.</div>`;
        return;
      }

      const rowsHtml = list.map((b) => {
        const expText = b.expirationDate ? escapeHtml(formatWarehouseShortDate(b.expirationDate)) : "Sin vencimiento";
        const bParts = getWarehouseStockDisplayParts(item, b.availableQuantity ?? 0);
        const bStatus = b.status === "VENCIDO"
          ? `<span class="pc-shelf-badge pc-shelf-badge--expired">Vencido</span>`
          : b.status === "PROXIMO_A_VENCER"
            ? `<span class="pc-shelf-badge pc-shelf-badge--expiry">Próximo a vencer</span>`
            : `<span class="pc-shelf-badge pc-shelf-badge--normal">Vigente</span>`;
        return `
          <tr>
            <td class="fw-semibold">${escapeHtml(b.batchNumber || "—")}</td>
            <td>${expText}</td>
            <td class="text-end fw-semibold">${escapeHtml(`${bParts.amount} ${bParts.unit}`.trim())}</td>
            <td class="text-end">${bStatus}</td>
          </tr>
        `;
      }).join("");

      e.warehouseProductBatches.innerHTML = `
        <div class="pc-warehouse-batches-wrap">
          <div class="table-responsive">
            <table class="table table-sm align-middle mb-0">
              <thead>
                <tr>
                  <th>Lote</th>
                  <th>Vencimiento</th>
                  <th class="text-end">Saldo</th>
                  <th class="text-end">Estado</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </div>
      `;
    } catch (_err) {
      if (e.warehouseProductBatches) {
        e.warehouseProductBatches.innerHTML = `<div class="pc-warehouse-batches-empty text-danger">No se pudo cargar el detalle de lotes en este momento.</div>`;
      }
    }
  }

  function formatStockQuantity(item) {
    if (!item.hasInventoryRecord) {
      return '<span class="text-muted fst-italic">Sin existencias registradas</span>';
    }
    const val = item.currentStock != null ? Number(item.currentStock).toFixed(2) : "0.00";
    const unitHtml = `<span class="pc-stock-qty-unit">${escapeHtml(item.unitOfMeasure || "")}</span>`;
    if (item.currentStock <= 0) {
      return `<span class="fw-bold text-secondary">${val}</span> ${unitHtml}`;
    }
    if (item.stockStatus === "CRITICO") {
      return `<span class="fw-bold text-danger">${val}</span> ${unitHtml}`;
    }
    if (item.stockStatus === "BAJO") {
      return `<span class="fw-bold text-amber">${val}</span> ${unitHtml}`;
    }
    return `<span class="fw-semibold text-dark">${val}</span> ${unitHtml}`;
  }

  function formatMinStockQuantity(item) {
    if (!item.hasInventoryRecord || item.minimumStock == null) {
      return '<span class="text-muted">—</span>';
    }
    return `<span class="pc-stock-min-num">${Number(item.minimumStock).toFixed(2)}</span>`;
  }

  function formatSpanishShortDate(isoDate) {
    if (!isoDate || typeof isoDate !== "string") return "";
    const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return isoDate;
    const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    const year = match[1];
    const monthIdx = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    return `${day} ${months[monthIdx] || match[2]} ${year}`;
  }

  function formatExpiration(item) {
    if (!item.requiresBatch) {
      return '<span class="text-muted">No aplica</span>';
    }
    if (!item.applicableExpirationDate) {
      return '<span class="text-muted fst-italic">Sin lotes activos</span>';
    }
    const readable = formatSpanishShortDate(item.applicableExpirationDate);
    return `<span class="pc-stock-date-text" title="${escapeHtml(item.applicableExpirationDate)}">${escapeHtml(readable)}</span>`;
  }

  function formatStockStatusBadge(status) {
    switch (status) {
      case "NORMAL":
        return '<span class="badge bg-success-subtle text-success border border-success-subtle">Normal</span>';
      case "BAJO":
        return '<span class="badge bg-warning-subtle text-warning border border-warning-subtle">Stock bajo</span>';
      case "CRITICO":
        return '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">Stock crítico</span>';
      case "AGOTADO":
        return '<span class="badge bg-secondary-subtle text-secondary border border-secondary-subtle">Agotado (saldo 0)</span>';
      case "SIN_EXISTENCIAS":
        return '<span class="badge bg-light text-muted border">Sin existencias registradas</span>';
      default:
        return `<span class="badge bg-light text-secondary border">${escapeHtml(status)}</span>`;
    }
  }

  function formatExpirationBadge(status, item = null) {
    if (item && item.expiredBatchesCount > 0 && item.nearExpiryBatchesCount > 0) {
      return `<div class="d-flex flex-column gap-1">
        <span class="badge bg-danger-subtle text-danger border border-danger-subtle">Lote vencido (${item.expiredBatchesCount})</span>
        <span class="badge bg-warning-subtle text-warning border border-warning-subtle">Por vencer (${item.nearExpiryBatchesCount})</span>
      </div>`;
    }
    if (item && item.expiredBatchesCount > 0) {
      return '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">Lote vencido</span>';
    }
    if (item && item.nearExpiryBatchesCount > 0) {
      return '<span class="badge bg-warning-subtle text-warning border border-warning-subtle">Próximo a vencer (≤ 30 d)</span>';
    }
    switch (status) {
      case "VIGENTE":
        return '<span class="badge bg-success-subtle text-success border border-success-subtle">Vigente</span>';
      case "PROXIMO_A_VENCER":
        return '<span class="badge bg-warning-subtle text-warning border border-warning-subtle">Próximo a vencer (≤ 30 d)</span>';
      case "VENCIDO":
        return '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">Lote vencido</span>';
      case "NO_APLICA":
        return '<span class="badge bg-light text-muted border">No aplica</span>';
      default:
        return `<span class="badge bg-light text-secondary border">${escapeHtml(status)}</span>`;
    }
  }

  function setAlertsPanelState(mode, { title = "Alertas no disponibles", message = "" } = {}) {
    if (e.stockAlertsUnavailableBox) {
      e.stockAlertsUnavailableBox.hidden = mode !== "unavailable";
      if (mode === "unavailable") {
        if (e.stockAlertsUnavailableTitle && title) {
          e.stockAlertsUnavailableTitle.textContent = title;
        }
        if (e.stockAlertsUnavailableText && message) {
          e.stockAlertsUnavailableText.textContent = message;
        }
      }
    }
    if (e.stockAlertsEmptyBox) {
      e.stockAlertsEmptyBox.hidden = mode !== "empty";
    }
    if (e.stockAlertsActiveBox) {
      e.stockAlertsActiveBox.hidden = mode !== "active";
    }
  }

  function updateStocksEmptyState(summary) {
    const hasFilters = Boolean((e.stockSearchQuery?.value ?? "").trim() || (e.stockStatusFilter?.value ?? "").trim());
    const emptyTitle = document.querySelector("#stocks-empty-title");
    const emptyDesc = document.querySelector("#stocks-empty-description");
    const emptyActions = document.querySelector("#stocks-empty-actions");
    if (hasFilters) {
      if (emptyTitle) emptyTitle.textContent = "No se encontraron productos con estos filtros";
      if (emptyDesc) emptyDesc.textContent = "Prueba con otro término de búsqueda o limpia los filtros aplicados.";
      if (emptyActions) emptyActions.hidden = false;
    } else {
      if (emptyTitle) {
        emptyTitle.textContent = summary && summary.totalProducts === 0
          ? "Esta sucursal aún no tiene productos con existencias"
          : "Sin productos para mostrar en esta sucursal";
      }
      if (emptyDesc) emptyDesc.textContent = "Registra una entrada de inventario o selecciona otra sucursal.";
      if (emptyActions) emptyActions.hidden = true;
    }
  }

  function setStockKpiValue(el, value) {
    if (!el) return;
    const wasLoading = el.classList.contains("is-kpi-loading");
    const prevText = el.textContent;
    el.classList.remove("is-kpi-loading");
    const nextText = Number.isInteger(value) && value >= 0
      ? new Intl.NumberFormat(getLocale()).format(value)
      : "—";
    el.textContent = nextText;
    if ((wasLoading || prevText !== nextText) && nextText !== "—") {
      el.classList.remove("is-kpi-reveal");
      void el.offsetWidth;
      el.classList.add("is-kpi-reveal");
    } else {
      el.classList.remove("is-kpi-reveal");
    }
  }

  function renderStocksStatusBarChart(counts, branchId = lastLoadedStockBranchId) {
    if (!e.stocksStatusChart || !counts) return;
    const keys = ["NORMAL", "BAJO", "CRITICO", "AGOTADO"];
    const totalProducts = Math.max(0, Number(counts.totalProducts ?? 0));
    const withoutInv = Math.max(0, Number(counts.withoutInventory ?? 0));
    const activeFilter = e.stockStatusFilter?.value || "";

    if (e.stocksBarScopeNote) {
      e.stocksBarScopeNote.textContent = withoutInv > 0
        ? `${totalProducts} en sede · ${withoutInv} sin existencias`
        : `${totalProducts} en sede`;
    }

    const barKey = `${branchId}|${totalProducts}|${counts.NORMAL}|${counts.BAJO}|${counts.CRITICO}|${counts.AGOTADO}`;
    const shouldAnimate = branchId !== lastAnimatedBarBranchId || barKey !== lastAnimatedBarKey;
    const prefersReducedMotion = typeof window !== "undefined"
      && typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    e.stocksStatusChart.classList.remove("is-loading");
    e.stocksStatusChart.hidden = false;

    const applyTargetWidths = () => {
      for (const key of keys) {
        const val = Math.max(0, Number(counts[key] ?? 0));
        const fillEl = e.stocksStatusChart.querySelector(`[data-stock-bar-fill="${key}"]`);
        if (fillEl) {
          const pct = totalProducts > 0 ? Math.round((val / totalProducts) * 100) : 0;
          fillEl.style.width = val > 0 ? `${Math.max(pct, 6)}%` : "0%";
        }
      }
    };

    for (const key of keys) {
      const val = Math.max(0, Number(counts[key] ?? 0));
      const countEl = e.stocksStatusChart.querySelector(`[data-stock-bar-count="${key}"]`);
      const btnEl = e.stocksStatusChart.querySelector(`[data-stock-bar-status="${key}"]`);
      if (countEl) countEl.textContent = String(val);
      if (btnEl) {
        const selected = activeFilter === key;
        btnEl.classList.toggle("is-selected", selected);
        btnEl.setAttribute("aria-pressed", String(selected));
      }
    }

    if (shouldAnimate && !prefersReducedMotion && typeof requestAnimationFrame === "function") {
      for (const key of keys) {
        const fillEl = e.stocksStatusChart.querySelector(`[data-stock-bar-fill="${key}"]`);
        if (fillEl) fillEl.style.width = "0%";
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(applyTargetWidths);
      });
    } else {
      applyTargetWidths();
    }

    lastAnimatedBarBranchId = branchId;
    lastAnimatedBarKey = barKey;
  }

  function setStockKpisLoading(isLoading) {
    if (e.stocksSummary) {
      e.stocksSummary.setAttribute("aria-busy", isLoading ? "true" : "false");
    }
    if (e.stocksStatusChart && isLoading && lastLoadedStockBranchId !== e.stockBranchFilter?.value) {
      e.stocksStatusChart.hidden = false;
      e.stocksStatusChart.classList.add("is-loading");
    }
    for (const el of [
      e.stockKpiTotal,
      e.stockKpiNormal,
      e.stockKpiLow,
      e.stockKpiCritical,
      e.stockKpiOut,
      e.stockKpiWithout,
      e.stockKpiNearExpiry,
      e.stockKpiExpired
    ]) {
      if (!el) continue;
      el.classList.remove("is-kpi-reveal");
      el.classList.toggle("is-kpi-loading", isLoading);
      if (isLoading) el.textContent = "—";
    }
  }

  function resetKpiAndAlertsToEmDash() {
    setStockKpisLoading(false);
    if (e.stockKpiTotal) e.stockKpiTotal.textContent = "—";
    if (e.stockKpiNormal) e.stockKpiNormal.textContent = "—";
    if (e.stockKpiLow) e.stockKpiLow.textContent = "—";
    if (e.stockKpiCritical) e.stockKpiCritical.textContent = "—";
    if (e.stockKpiOut) e.stockKpiOut.textContent = "—";
    if (e.stockKpiWithout) e.stockKpiWithout.textContent = "—";
    if (e.stockKpiNearExpiry) e.stockKpiNearExpiry.textContent = "—";
    if (e.stockKpiExpired) e.stockKpiExpired.textContent = "—";
    if (e.stockKpiNearExpirySubtext) e.stockKpiNearExpirySubtext.textContent = "≤ 30 días";

    if (e.stockAlertsCriticalCount) {
      e.stockAlertsCriticalCount.textContent = "—";
      e.stockAlertsCriticalCount.classList.remove("is-danger");
    }
    if (e.stockAlertsNearExpiryCount) {
      e.stockAlertsNearExpiryCount.textContent = "—";
      e.stockAlertsNearExpiryCount.classList.remove("is-amber");
    }
    if (e.stockAlertsExpiredCount) {
      e.stockAlertsExpiredCount.textContent = "—";
      e.stockAlertsExpiredCount.classList.remove("is-danger");
    }
    if (e.stockAlertsNearExpiryBatches) e.stockAlertsNearExpiryBatches.hidden = true;
    if (e.stockAlertsExpiredBatches) e.stockAlertsExpiredBatches.hidden = true;
    if (e.alertFilterCritical) e.alertFilterCritical.hidden = true;
    if (e.alertFilterNearExpiry) e.alertFilterNearExpiry.hidden = true;
    if (e.alertFilterExpired) e.alertFilterExpired.hidden = true;
    if (e.alertFilterLow) e.alertFilterLow.hidden = true;
    if (e.alertFilterOut) e.alertFilterOut.hidden = true;
    const secondaryActionsWrap = document.querySelector("#stock-alerts-secondary-actions");
    if (secondaryActionsWrap) secondaryActionsWrap.hidden = true;

    setAlertsPanelState("unavailable", {
      title: "Selecciona una sucursal",
      message: "Selecciona una sucursal para consultar sus alertas operativas."
    });
  }

  function stockState(name) {
    if (e.stocksInitial) e.stocksInitial.hidden = name !== "initial";
    if (e.stocksForbidden) e.stocksForbidden.hidden = name !== "forbidden";
    if (e.stocksLoading) e.stocksLoading.hidden = name !== "loading";
    if (e.stocksEmpty) e.stocksEmpty.hidden = name !== "empty";
    if (e.stocksError) e.stocksError.hidden = name !== "error";
    if (e.stocksContent) e.stocksContent.hidden = name !== "content";
    if (e.stocksPagination) e.stocksPagination.hidden = name !== "content";
    if (name === "initial" || name === "forbidden" || name === "loading") {
      resetKpiAndAlertsToEmDash();
      if (name === "loading") {
        setAlertsPanelState("unavailable", {
          title: "Consultando alertas…",
          message: "Cargando el resumen de la sucursal."
        });
      } else if (name === "forbidden") {
        setAlertsPanelState("unavailable", {
          title: "Sin permisos",
          message: "No tienes permisos para consultar inventario."
        });
      }
    }
  }

  function showStockError(error) {
    resetKpiAndAlertsToEmDash();
    setAlertsPanelState("unavailable", {
      title: "Alertas no disponibles",
      message: "No fue posible consultar las alertas operativas de la sucursal."
    });
    if (error instanceof ApiRequestError && (error.status === 403 || error.code === "FORBIDDEN")) {
      stockState("forbidden");
      return;
    }
    stockState("error");
    if (e.stocksErrorMessage) {
      e.stocksErrorMessage.textContent = error.message || "No fue posible cargar las existencias.";
    }
    if (e.stocksErrorCorrelation) {
      if (error.correlationId) {
        e.stocksErrorCorrelation.textContent = `ID de correlación: ${error.correlationId}`;
        e.stocksErrorCorrelation.hidden = false;
      } else {
        e.stocksErrorCorrelation.hidden = true;
      }
    }
  }

  // ==========================================
  // STOCK ENTRY (HU-029)
  // ==========================================

  function handleStockEntryFromRowOrCard(evt) {
    const btn = evt.target.closest(".pc-stock-entry-row-btn");
    if (btn && canRegisterEntry) {
      const prodId = btn.dataset.productId;
      if (!prodId) return;
      const preselectedProduct = {
        id: prodId,
        name: btn.dataset.productName || "Producto",
        sku: btn.dataset.productSku || "",
        unitOfMeasure: btn.dataset.productUnit || "Unidad",
        requiresBatch: btn.dataset.requiresBatch === "true"
      };
      openStockEntryModal(preselectedProduct);
    }
  }

  async function loadActiveProductsForEntry(query = stockEntryProductQuery, page = stockEntryProductPage, openingId = entryOpeningId) {
    const currentSession = sessionEpoch;
    const currentLoadId = ++activeProductsLoadId;
    const currentOpeningId = openingId;
    if (e.stockEntryProductStatus) {
      e.stockEntryProductStatus.hidden = false;
      e.stockEntryProductStatus.textContent = "Cargando productos…";
    }
    if (e.stockEntryProductError) {
      e.stockEntryProductError.hidden = true;
    }
    try {
      const q = (query || "").trim();
      stockEntryProductQuery = q;
      stockEntryProductPage = page;
      const params = new URLSearchParams();
      params.set("active", "true");
      params.set("page", String(page));
      params.set("size", String(stockEntryProductPageSize));
      params.set("sortBy", "name");
      params.set("direction", "asc");
      if (q) {
        params.set("query", q);
      }
      const response = await client.requestJson(`/api/v1/products?${params.toString()}`);
      const isDialogOpen = Boolean(
        e.stockEntryDialog && (e.stockEntryDialog.open || e.stockEntryDialog.hasAttribute("open"))
      );
      if (
        currentSession !== sessionEpoch ||
        currentLoadId !== activeProductsLoadId ||
        currentOpeningId !== entryOpeningId ||
        !canRegisterEntry ||
        !isDialogOpen
      ) {
        return;
      }

      let items = [];
      let totalPages = 1;
      let totalElements = 0;
      if (Array.isArray(response?.content)) {
        items = response.content;
        totalPages = response.totalPages || 1;
        totalElements = response.totalElements || items.length;
      } else if (Array.isArray(response?.items)) {
        items = response.items;
        totalPages = response.totalPages || 1;
        totalElements = response.totalElements || items.length;
      } else if (Array.isArray(response)) {
        items = response;
        totalPages = 1;
        totalElements = items.length;
      }

      stockEntryProductQuery = q;
      stockEntryProductPage = page;
      stockEntryProductTotalPages = totalPages;
      stockEntryProductTotalElements = totalElements;
      cachedActiveProducts = items;

      if (e.stockEntryProductStatus) {
        if (items.length === 0) {
          e.stockEntryProductStatus.textContent = q
            ? "No se encontraron productos activos que coincidan con la búsqueda."
            : "No hay productos activos disponibles.";
          e.stockEntryProductStatus.hidden = false;
        } else {
          e.stockEntryProductStatus.hidden = true;
          e.stockEntryProductStatus.textContent = "";
        }
      }
      if (e.stockEntryProductError) {
        e.stockEntryProductError.hidden = true;
      }

      updateStockEntryPaginationUI();
      populateStockEntryProducts();
    } catch (err) {
      const isDialogOpen = Boolean(
        e.stockEntryDialog && (e.stockEntryDialog.open || e.stockEntryDialog.hasAttribute("open"))
      );
      if (
        currentSession !== sessionEpoch ||
        currentLoadId !== activeProductsLoadId ||
        currentOpeningId !== entryOpeningId ||
        !canRegisterEntry ||
        !isDialogOpen
      ) {
        return;
      }
      if (e.stockEntryProductStatus) {
        e.stockEntryProductStatus.hidden = true;
      }
      if (e.stockEntryProductError) {
        e.stockEntryProductError.hidden = false;
        if (e.stockEntryProductErrorText) {
          e.stockEntryProductErrorText.textContent = err.message || "Error al cargar productos.";
        }
      }
    }
  }

  function updateStockEntryPaginationUI() {
    const paginationWrap = document.querySelector("#stock-entry-product-pagination");
    if (paginationWrap) {
      paginationWrap.hidden = stockEntryProductTotalPages <= 1;
    }
    if (e.stockEntryProductPrevBtn) {
      e.stockEntryProductPrevBtn.disabled = stockEntryProductPage <= 0;
    }
    if (e.stockEntryProductNextBtn) {
      e.stockEntryProductNextBtn.disabled = stockEntryProductPage >= stockEntryProductTotalPages - 1;
    }
    if (e.stockEntryProductPageInfo) {
      e.stockEntryProductPageInfo.textContent = `Pág. ${stockEntryProductTotalPages === 0 ? 0 : stockEntryProductPage + 1}/${stockEntryProductTotalPages || 1}`;
    }
  }

  function populateStockEntryProducts() {
    if (!e.stockEntryProduct) return;
    const currentVal = selectedStockEntryProduct ? selectedStockEntryProduct.id : (e.stockEntryProduct.value || "");
    e.stockEntryProduct.innerHTML = '<option value="">Selecciona un producto…</option>';

    // Si el producto seleccionado no está en la página actual, conservarlo como opción
    if (selectedStockEntryProduct && !cachedActiveProducts.some((p) => p.id === selectedStockEntryProduct.id)) {
      const opt = document.createElement("option");
      opt.value = selectedStockEntryProduct.id;
      opt.textContent = `${selectedStockEntryProduct.name} (${selectedStockEntryProduct.sku || "Sin SKU"}) [Seleccionado]`;
      opt.dataset.sku = selectedStockEntryProduct.sku || "";
      opt.dataset.name = selectedStockEntryProduct.name;
      opt.dataset.unit = selectedStockEntryProduct.unitOfMeasure || "Unidad";
      opt.dataset.requiresBatch = selectedStockEntryProduct.requiresBatch ? "true" : "false";
      e.stockEntryProduct.appendChild(opt);
    }

    for (const p of cachedActiveProducts) {
      if (p.active === false) continue;
      if (selectedStockEntryProduct && p.id === selectedStockEntryProduct.id && e.stockEntryProduct.querySelector(`option[value="${p.id}"]`)) {
        continue;
      }
      const opt = document.createElement("option");
      opt.value = p.id;
      opt.textContent = `${p.name} (${p.sku})`;
      opt.dataset.sku = p.sku;
      opt.dataset.name = p.name;
      opt.dataset.unit = p.unitOfMeasure || "Unidad";
      opt.dataset.requiresBatch = p.requiresBatch ? "true" : "false";
      e.stockEntryProduct.appendChild(opt);
    }

    if (currentVal) {
      e.stockEntryProduct.value = currentVal;
    } else {
      e.stockEntryProduct.value = "";
    }
    handleStockEntryProductChange();
  }

  function populateStockEntryBranches() {
    if (!e.stockEntryBranch) return;
    const currentVal = e.stockBranchFilter ? e.stockBranchFilter.value : "";
    e.stockEntryBranch.innerHTML = '<option value="">Selecciona una sucursal…</option>';
    for (const b of cachedBranches) {
      const opt = document.createElement("option");
      opt.value = b.id;
      opt.textContent = b.name;
      e.stockEntryBranch.appendChild(opt);
    }
    if (currentVal) {
      e.stockEntryBranch.value = currentVal;
    }
  }

  function resetStockEntryStateAndUI() {
    activeProductsLoadId += 1;
    cachedActiveProducts = [];
    selectedStockEntryProduct = null;
    stockEntryProductQuery = "";
    stockEntryProductPage = 0;
    stockEntryProductTotalPages = 1;
    stockEntryProductTotalElements = 0;

    if (e.stockEntryProduct) {
      e.stockEntryProduct.innerHTML = '<option value="">Selecciona un producto…</option>';
      e.stockEntryProduct.value = "";
    }
    if (e.stockEntryProductSearch) e.stockEntryProductSearch.value = "";
    if (e.stockEntryUnitAddon) e.stockEntryUnitAddon.textContent = "Unidad";
    if (e.stockEntryBatchSection) e.stockEntryBatchSection.hidden = true;
    if (e.stockEntryBatchNumber) {
      e.stockEntryBatchNumber.value = "";
      e.stockEntryBatchNumber.required = false;
    }
    if (e.stockEntryExpiration) {
      e.stockEntryExpiration.value = "";
      e.stockEntryExpiration.required = false;
    }
    if (e.stockEntryProductPageInfo) e.stockEntryProductPageInfo.textContent = "Pág. 1/1";
    if (e.stockEntryProductPrevBtn) e.stockEntryProductPrevBtn.disabled = true;
    if (e.stockEntryProductNextBtn) e.stockEntryProductNextBtn.disabled = true;
    if (e.stockEntryProductStatus) {
      e.stockEntryProductStatus.hidden = true;
      e.stockEntryProductStatus.textContent = "";
    }
    if (e.stockEntryProductError) e.stockEntryProductError.hidden = true;
    if (e.stockEntryFormError) e.stockEntryFormError.hidden = true;
    if (e.stockEntryBranch) {
      e.stockEntryBranch.innerHTML = '<option value="">Selecciona una sucursal…</option>';
      e.stockEntryBranch.value = "";
    }
    if (e.stockEntryForm) {
      e.stockEntryForm.reset();
      clearStockEntryValidationClasses();
    }
    entrySubmitting = false;
    if (e.saveStockEntryButton) e.saveStockEntryButton.disabled = false;
  }

  function openStockEntryModal(preselectedProduct = null) {
    if (!canRegisterEntry) return;
    const currentOpeningId = ++entryOpeningId;
    resetStockEntryStateAndUI();
    populateStockEntryBranches();

    // Conservar sucursal si está seleccionada en el filtro
    if (e.stockBranchFilter?.value && e.stockEntryBranch) {
      e.stockEntryBranch.value = e.stockBranchFilter.value;
    }

    const hasPreselected = preselectedProduct && typeof preselectedProduct === "object" && preselectedProduct.id;
    if (hasPreselected) {
      selectedStockEntryProduct = preselectedProduct;
      if (e.stockEntryProduct) {
        e.stockEntryProduct.innerHTML = '<option value="">Selecciona un producto…</option>';
        const opt = document.createElement("option");
        opt.value = preselectedProduct.id;
        opt.textContent = `${preselectedProduct.name} (${preselectedProduct.sku || "Sin SKU"}) [Seleccionado]`;
        opt.dataset.sku = preselectedProduct.sku || "";
        opt.dataset.name = preselectedProduct.name;
        opt.dataset.unit = preselectedProduct.unitOfMeasure || "Unidad";
        opt.dataset.requiresBatch = preselectedProduct.requiresBatch ? "true" : "false";
        opt.selected = true;
        e.stockEntryProduct.appendChild(opt);
        e.stockEntryProduct.value = preselectedProduct.id;
      }
      handleStockEntryProductChange();
    }

    if (e.stockEntryDialog) {
      if (typeof e.stockEntryDialog.showModal === "function") {
        e.stockEntryDialog.showModal();
      } else {
        e.stockEntryDialog.setAttribute("open", "");
      }
    }
    loadActiveProductsForEntry("", 0, currentOpeningId);
  }

  function closeStockEntryDialog({ invalidateSubmit = true } = {}) {
    entryOpeningId += 1;
    activeProductsLoadId += 1;
    if (invalidateSubmit) {
      activeEntrySubmitId += 1;
      entrySubmitting = false;
      if (e.saveStockEntryButton) e.saveStockEntryButton.disabled = false;
    }
    if (e.stockEntryDialog && (e.stockEntryDialog.open || e.stockEntryDialog.hasAttribute("open"))) {
      if (typeof e.stockEntryDialog.close === "function") {
        e.stockEntryDialog.close();
      } else {
        e.stockEntryDialog.removeAttribute("open");
      }
    }
    clearStockEntryValidationClasses();
    if (e.stockEntryFormError) e.stockEntryFormError.hidden = true;
    if (e.stockEntryProductStatus) e.stockEntryProductStatus.hidden = true;
    if (e.stockEntryProductError) e.stockEntryProductError.hidden = true;
  }

  function handleStockEntryProductChange() {
    if (!canRegisterEntry) return;
    const selectedOpt = e.stockEntryProduct?.selectedOptions?.[0];
    const val = e.stockEntryProduct?.value;
    if (!val) {
      selectedStockEntryProduct = null;
    } else {
      const foundInCache = cachedActiveProducts.find((p) => p.id === val) || searchedEntryProductsById.get(val);
      if (foundInCache) {
        selectedStockEntryProduct = {
          id: foundInCache.id,
          sku: foundInCache.sku,
          name: foundInCache.name,
          unitOfMeasure: foundInCache.unitOfMeasure || "Unidad",
          requiresBatch: Boolean(foundInCache.requiresBatch)
        };
      } else if (selectedStockEntryProduct && selectedStockEntryProduct.id === val) {
        // mantener el seleccionado
      } else if (selectedOpt) {
        selectedStockEntryProduct = {
          id: val,
          sku: selectedOpt.dataset?.sku || "",
          name: selectedOpt.dataset?.name || "",
          unitOfMeasure: selectedOpt.dataset?.unit || "Unidad",
          requiresBatch: selectedOpt.dataset?.requiresBatch === "true"
        };
      }
    }

    const requiresBatch = selectedStockEntryProduct
      ? Boolean(selectedStockEntryProduct.requiresBatch)
      : (selectedOpt?.dataset?.requiresBatch === "true");
    const unit = selectedStockEntryProduct?.unitOfMeasure || selectedOpt?.dataset?.unit || "Unidad";

    if (e.stockEntryUnitAddon) {
      e.stockEntryUnitAddon.textContent = unit;
    }

    if (e.stockEntryBatchSection) {
      e.stockEntryBatchSection.hidden = !requiresBatch;
    }
    if (e.stockEntryBatchNumber) {
      e.stockEntryBatchNumber.required = requiresBatch;
      if (!requiresBatch) e.stockEntryBatchNumber.value = "";
    }
    if (e.stockEntryExpiration) {
      e.stockEntryExpiration.required = requiresBatch;
      if (!requiresBatch) e.stockEntryExpiration.value = "";
    }
  }

  function clearStockEntryValidationClasses() {
    if (!e.stockEntryForm) return;
    const inputs = e.stockEntryForm.querySelectorAll(".is-invalid");
    for (const el of inputs) {
      el.classList.remove("is-invalid");
    }
  }

  async function submitStockEntry(event) {
    event.preventDefault();
    if (!canRegisterEntry || entrySubmitting) return;

    clearStockEntryValidationClasses();
    if (e.stockEntryFormError) e.stockEntryFormError.hidden = true;

    let valid = true;
    const branchId = e.stockEntryBranch?.value;
    if (!branchId) {
      e.stockEntryBranch?.classList.add("is-invalid");
      valid = false;
    }

    const productId = e.stockEntryProduct?.value;
    if (!productId) {
      e.stockEntryProduct?.classList.add("is-invalid");
      valid = false;
    }

    const qtyStr = e.stockEntryQuantity?.value;
    const qtyNum = parseFloat(qtyStr);
    if (!qtyStr || isNaN(qtyNum) || qtyNum <= 0 || qtyNum > 999999999.999) {
      e.stockEntryQuantity?.classList.add("is-invalid");
      valid = false;
    } else {
      const parts = qtyStr.split(".");
      if (parts.length > 1 && parts[1].length > 3) {
        e.stockEntryQuantity?.classList.add("is-invalid");
        valid = false;
      }
    }

    const selectedOpt = e.stockEntryProduct?.selectedOptions?.[0];
    const requiresBatch = selectedStockEntryProduct && selectedStockEntryProduct.id === productId
      ? Boolean(selectedStockEntryProduct.requiresBatch)
      : (selectedOpt?.dataset?.requiresBatch === "true");
    const batchNumber = e.stockEntryBatchNumber?.value?.trim() || "";
    const expirationDate = e.stockEntryExpiration?.value || "";

    if (requiresBatch) {
      if (!batchNumber) {
        e.stockEntryBatchNumber?.classList.add("is-invalid");
        valid = false;
      }
      if (!expirationDate) {
        e.stockEntryExpiration?.classList.add("is-invalid");
        valid = false;
      }
    }

    if (!valid) return;

    const payload = {
      branchId,
      productId,
      quantity: qtyNum,
      notes: e.stockEntryNotes?.value?.trim() || null
    };

    if (requiresBatch) {
      payload.batchNumber = batchNumber;
      payload.expirationDate = expirationDate;
    }

    const currentSession = sessionEpoch;
    const currentSubmitId = ++activeEntrySubmitId;
    const currentOpeningId = entryOpeningId;
    entrySubmitting = true;
    if (e.saveStockEntryButton) e.saveStockEntryButton.disabled = true;

    try {
      const response = await client.requestJson("/api/v1/inventory/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (
        currentSession !== sessionEpoch ||
        currentSubmitId !== activeEntrySubmitId ||
        currentOpeningId !== entryOpeningId ||
        !canRegisterEntry
      ) {
        return;
      }

      entrySubmitting = false;
      if (e.saveStockEntryButton) e.saveStockEntryButton.disabled = false;
      closeStockEntryDialog({ invalidateSubmit: false });

      // Show success notification
      const prodName = response.productName || selectedOpt?.dataset?.name || "producto";
      const unit = selectedOpt?.dataset?.unit || "Unidad";
      showNotice(`Entrada registrada exitosamente: ${response.quantity} ${unit} de ${prodName}.`, "success");

      if (currentActiveTab === "inventory-movements") {
        loadMovements(0);
      }

      // Update branch stocks view
      if (e.stockBranchFilter && e.stockBranchFilter.value !== branchId) {
        e.stockBranchFilter.value = branchId;
      }
      searchStocks(0);
    } catch (error) {
      if (
        currentSession !== sessionEpoch ||
        currentSubmitId !== activeEntrySubmitId ||
        currentOpeningId !== entryOpeningId ||
        !canRegisterEntry
      ) {
        return;
      }
      entrySubmitting = false;
      if (e.saveStockEntryButton) e.saveStockEntryButton.disabled = false;
      if (e.stockEntryFormError) {
        e.stockEntryFormError.textContent = error.message || "No fue posible registrar la entrada.";
        e.stockEntryFormError.hidden = false;
      }
    } finally {
      if (currentSession === sessionEpoch && currentSubmitId === activeEntrySubmitId) {
        entrySubmitting = false;
        if (e.saveStockEntryButton) e.saveStockEntryButton.disabled = false;
      }
    }
  }

  // ==========================================
  // MOVEMENTS & ALERTS SUBWINDOWS (Subventanas reales)
  // ==========================================

  function formatMovementTimestamp(iso) {
    if (!iso) return "—";
    try {
      return new Intl.DateTimeFormat("es-PE", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(new Date(iso));
    } catch (_) {
      return String(iso);
    }
  }

  function formatMovementDateTimeParts(iso) {
    if (!iso) return { dateText: "—", timeText: "" };
    try {
      const dt = new Date(iso);
      const dateText = new Intl.DateTimeFormat("es-PE", {
        day: "numeric",
        month: "short",
        year: "numeric"
      }).format(dt);
      const timeText = new Intl.DateTimeFormat("es-PE", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      }).format(dt);
      return { dateText, timeText };
    } catch (_) {
      return { dateText: String(iso), timeText: "" };
    }
  }

  function formatMovementExpirationDate(isoDate) {
    if (!isoDate) return "";
    try {
      const parts = String(isoDate).split("-").map(Number);
      if (parts.length !== 3 || parts.some(Number.isNaN)) return String(isoDate);
      const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
      return new Intl.DateTimeFormat("es-PE", {
        timeZone: "UTC",
        day: "numeric",
        month: "short",
        year: "numeric"
      }).format(dt);
    } catch (_) {
      return String(isoDate);
    }
  }

  function buildMovementBatchHtml(mov) {
    if (!mov?.batchNumber) {
      return `<span class="pc-mov-no-batch">Sin lote</span>`;
    }
    const exp = mov.expirationDate ? formatMovementExpirationDate(mov.expirationDate) : "";
    return `
      <div class="pc-mov-batch-code font-monospace">${escapeHtml(mov.batchNumber)}</div>
      ${exp ? `<div class="pc-mov-batch-exp">Vence ${escapeHtml(exp)}</div>` : ""}
    `;
  }

  function setMovementsViewState(mode, errorMessage = "") {
    if (e.movementsLoading) e.movementsLoading.hidden = mode !== "loading";
    if (e.movementsError) {
      e.movementsError.hidden = mode !== "error";
      if (mode === "error" && e.movementsErrorMessage && errorMessage) {
        e.movementsErrorMessage.textContent = errorMessage;
      }
    }
    if (e.movementsEmpty) e.movementsEmpty.hidden = mode !== "empty";
    if (e.movementsContent) e.movementsContent.hidden = mode !== "content";
    if (e.movementsPaginationBar) {
      e.movementsPaginationBar.hidden = mode !== "content" || movementsTotalPages <= 1;
    }
  }

  async function initMovementsTab() {
    if (!branchesLoaded && hasInventoryRead) {
      await loadBranches();
    }
    populateMovementsBranchFilter();
    if (!movementsCatalogLoaded) {
      await loadMovementsFilterProducts();
    }
    await loadMovements(0);
    await loadPhysicalCounts();
  }

  function populateMovementsBranchFilter() {
    if (!e.movementsBranchFilter || !e.stockBranchFilter) return;
    const currentVal = e.movementsBranchFilter.value;
    const options = [new Option("Todas las sedes", "")];
    for (const opt of e.stockBranchFilter.options) {
      if (opt.value) {
        options.push(new Option(opt.textContent, opt.value));
      }
    }
    e.movementsBranchFilter.replaceChildren(...options);
    if (currentVal && Array.from(e.movementsBranchFilter.options).some((o) => o.value === currentVal)) {
      e.movementsBranchFilter.value = currentVal;
    }
  }

  async function loadMovementsFilterProducts() {
    if (!hasProductRead && !hasInventoryRead) return;
    try {
      const resp = await client.requestJson("/api/v1/products?page=0&size=100&sortBy=name&direction=asc");
      const list = Array.isArray(resp?.content) ? resp.content : [];
      adjustmentProductsCache = list.filter((p) => p?.active);
      if (e.movementsProductFilter) {
        const currentVal = e.movementsProductFilter.value;
        const opts = [new Option("Todos los productos", "")];
        for (const p of list) {
          opts.push(new Option(`${p.name} (${p.sku})`, p.id));
        }
        e.movementsProductFilter.replaceChildren(...opts);
        if (currentVal) e.movementsProductFilter.value = currentVal;
      }
      movementsCatalogLoaded = true;
    } catch (_) {}
  }

  async function loadMovements(targetPage = 0) {
    if (!hasInventoryRead && !canRegisterEntry) return;
    const loadId = ++activeMovementsLoadId;
    setMovementsViewState("loading");

    const params = new URLSearchParams({
      page: String(Math.max(0, targetPage)),
      size: "25"
    });
    const branchId = e.movementsBranchFilter?.value?.trim();
    const productId = e.movementsProductFilter?.value?.trim();
    const startDate = e.movementsStartDate?.value?.trim();
    const endDate = e.movementsEndDate?.value?.trim();
    if (branchId) params.set("branchId", branchId);
    if (productId) params.set("productId", productId);
    if (startDate) params.set("startDate", startDate);
    if (endDate) params.set("endDate", endDate);

    try {
      const response = await client.requestJson(`/api/v1/inventory/movements?${params.toString()}`);
      if (loadId !== activeMovementsLoadId) return;
      renderMovements(response);
    } catch (error) {
      if (loadId !== activeMovementsLoadId) return;
      setMovementsViewState("error", "No se pudo cargar el historial de movimientos");
    }
  }

  function renderMovements(response = null) {
    const items = Array.isArray(response?.content) ? response.content : [];
    movementsPage = Number.isInteger(response?.page) ? response.page : 0;
    movementsTotalPages = Number.isInteger(response?.totalPages) ? response.totalPages : 0;
    const totalElements = Number.isFinite(response?.totalElements) ? response.totalElements : items.length;

    if (e.movementsResultCount) {
      e.movementsResultCount.textContent = `${totalElements} ${totalElements === 1 ? "registro" : "registros"}`;
    }

    if (items.length === 0) {
      if (e.movementsRows) e.movementsRows.replaceChildren();
      if (e.movementsCards) e.movementsCards.replaceChildren();
      setMovementsViewState("empty");
      return;
    }

    if (e.movementsPagination) {
      e.movementsPagination.textContent = `Página ${movementsPage + 1} de ${Math.max(1, movementsTotalPages)} · ${totalElements} registros`;
    }
    if (e.movementsPreviousPage) e.movementsPreviousPage.disabled = movementsPage <= 0;
    if (e.movementsNextPage) e.movementsNextPage.disabled = movementsPage + 1 >= movementsTotalPages;

    if (e.movementsRows) {
      e.movementsRows.replaceChildren();
      for (const mov of items) {
        const meta = MOVEMENT_TYPE_META[mov.type] || { label: mov.type, badgeClass: "pc-mov-badge bg-secondary-subtle text-secondary-emphasis border" };
        const originLabel = MOVEMENT_ORIGIN_LABELS[mov.referenceType] || mov.referenceType || "—";
        const isPositive = Number(mov.sign) > 0;
        const signPrefix = isPositive ? "+" : "−";
        const qtyClass = isPositive ? "pc-mov-qty-num--in" : "pc-mov-qty-num--out";
        const { dateText, timeText } = formatMovementDateTimeParts(mov.occurredAt);
        const batchHtml = buildMovementBatchHtml(mov);
        const notesHtml = mov.notes ? `<div class="pc-mov-origin-note">${escapeHtml(mov.notes)}</div>` : "";
        const unitHtml = mov.unitOfMeasure ? `<span class="pc-mov-qty-unit">${escapeHtml(mov.unitOfMeasure)}</span>` : "";
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td>
            <div class="pc-mov-date">${escapeHtml(dateText)}</div>
            ${timeText ? `<div class="pc-mov-time">${escapeHtml(timeText)}</div>` : ""}
          </td>
          <td><span class="pc-mov-branch">${escapeHtml(mov.branchName || "—")}</span></td>
          <td>
            <div class="pc-mov-product-name">${escapeHtml(mov.productName || "—")}</div>
            ${mov.productSku ? `<div class="pc-mov-sku font-monospace">${escapeHtml(mov.productSku)}</div>` : ""}
          </td>
          <td>${batchHtml}</td>
          <td><span class="${meta.badgeClass}">${escapeHtml(meta.label)}</span></td>
          <td class="text-end">
            <span class="pc-mov-qty-wrap">
              <span class="pc-mov-qty-num ${qtyClass}">${signPrefix}${escapeHtml(String(mov.quantity))}</span>
              ${unitHtml}
            </span>
          </td>
          <td>
            <div class="pc-mov-origin-label">${escapeHtml(originLabel)}</div>
            ${notesHtml}
          </td>
          <td><span class="pc-mov-user">${escapeHtml(mov.userFullName || "—")}</span></td>
        `;
        e.movementsRows.appendChild(tr);
      }
    }

    if (e.movementsCards) {
      e.movementsCards.replaceChildren();
      for (const mov of items) {
        const meta = MOVEMENT_TYPE_META[mov.type] || { label: mov.type, badgeClass: "pc-mov-badge bg-secondary-subtle text-secondary-emphasis border" };
        const originLabel = MOVEMENT_ORIGIN_LABELS[mov.referenceType] || mov.referenceType || "—";
        const isPositive = Number(mov.sign) > 0;
        const signPrefix = isPositive ? "+" : "−";
        const qtyClass = isPositive ? "pc-mov-qty-num--in" : "pc-mov-qty-num--out";
        const { dateText, timeText } = formatMovementDateTimeParts(mov.occurredAt);
        const batchHtml = buildMovementBatchHtml(mov);
        const unitHtml = mov.unitOfMeasure ? `<span class="pc-mov-qty-unit">${escapeHtml(mov.unitOfMeasure)}</span>` : "";
        const card = document.createElement("div");
        card.className = "pc-mov-mobile-card";
        card.innerHTML = `
          <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
            <span class="${meta.badgeClass}">${escapeHtml(meta.label)}</span>
            <div class="text-end">
              <div class="pc-mov-date">${escapeHtml(dateText)}</div>
              ${timeText ? `<div class="pc-mov-time">${escapeHtml(timeText)}</div>` : ""}
            </div>
          </div>
          <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
            <div class="min-w-0">
              <div class="pc-mov-product-name">${escapeHtml(mov.productName || "—")}</div>
              ${mov.productSku ? `<div class="pc-mov-sku font-monospace">${escapeHtml(mov.productSku)}</div>` : ""}
            </div>
            <span class="pc-mov-qty-wrap flex-shrink-0">
              <span class="pc-mov-qty-num ${qtyClass}">${signPrefix}${escapeHtml(String(mov.quantity))}</span>
              ${unitHtml}
            </span>
          </div>
          <div class="d-flex flex-wrap justify-content-between gap-2 small mb-1">
            <div>${batchHtml}</div>
            <div class="pc-mov-user text-end">${escapeHtml(mov.branchName || "—")} · ${escapeHtml(mov.userFullName || "—")}</div>
          </div>
          <div class="pt-1 border-top">
            <div class="pc-mov-origin-label">${escapeHtml(originLabel)}</div>
            ${mov.notes ? `<div class="pc-mov-origin-note">${escapeHtml(mov.notes)}</div>` : ""}
          </div>
        `;
        e.movementsCards.appendChild(card);
      }
    }

    setMovementsViewState("content");
  }

  async function openStockAdjustmentModal() {
    if (!canRegisterEntry || !e.stockAdjustmentDialog) return;
    if (!branchesLoaded && hasInventoryRead) {
      await loadBranches();
    }
    if (!movementsCatalogLoaded) {
      await loadMovementsFilterProducts();
    }
    adjustmentSubmitting = false;
    adjustmentCurrentStock = null;
    adjustmentBatchesMap.clear();
    e.stockAdjustmentForm?.reset();
    e.stockAdjustmentForm?.classList.remove("was-validated");
    if (e.stockAdjustmentFormError) {
      e.stockAdjustmentFormError.hidden = true;
      e.stockAdjustmentFormError.textContent = "";
    }
    if (e.saveStockAdjustmentButton) e.saveStockAdjustmentButton.disabled = false;

    if (e.stockAdjustmentBranch && e.stockBranchFilter) {
      const opts = [new Option("Selecciona una sede…", "")];
      for (const opt of e.stockBranchFilter.options) {
        if (opt.value) opts.push(new Option(opt.textContent, opt.value));
      }
      e.stockAdjustmentBranch.replaceChildren(...opts);
      if (e.stockBranchFilter.value) {
        e.stockAdjustmentBranch.value = e.stockBranchFilter.value;
      }
    }

    if (e.stockAdjustmentProduct) {
      const opts = [new Option("Selecciona un producto…", "")];
      for (const p of adjustmentProductsCache) {
        const opt = new Option(`${p.name} (${p.sku})`, p.id);
        opt.dataset.requiresBatch = p.requiresBatch ? "true" : "false";
        opt.dataset.unit = p.unitOfMeasure || "Unidad";
        opts.push(opt);
      }
      e.stockAdjustmentProduct.replaceChildren(...opts);
    }

    if (e.stockAdjustmentBatchGroup) e.stockAdjustmentBatchGroup.hidden = true;
    updateAdjustmentPreview();

    try {
      e.stockAdjustmentDialog.showModal();
    } catch (_) {
      e.stockAdjustmentDialog.setAttribute("open", "true");
    }
  }

  function closeStockAdjustmentModal() {
    if (adjustmentSubmitting || !e.stockAdjustmentDialog) return;
    try {
      e.stockAdjustmentDialog.close();
    } catch (_) {
      e.stockAdjustmentDialog.removeAttribute("open");
    }
  }

  async function refreshAdjustmentAvailabilityAndBatches() {
    const branchId = e.stockAdjustmentBranch?.value?.trim();
    const productId = e.stockAdjustmentProduct?.value?.trim();
    const selectedOpt = e.stockAdjustmentProduct?.selectedOptions?.[0];
    const requiresBatch = selectedOpt?.dataset?.requiresBatch === "true";

    adjustmentCurrentStock = null;
    adjustmentBatchesMap.clear();

    if (e.stockAdjustmentBatchGroup) {
      e.stockAdjustmentBatchGroup.hidden = !requiresBatch;
    }
    if (e.stockAdjustmentBatch) {
      e.stockAdjustmentBatch.required = requiresBatch;
      e.stockAdjustmentBatch.replaceChildren(new Option("Selecciona un lote…", ""));
    }

    if (!branchId || !productId) {
      updateAdjustmentPreview();
      return;
    }

    try {
      const avail = await client.requestJson(`/api/v1/inventory/branches/${branchId}/products/${productId}/availability`);
      adjustmentCurrentStock = Number(avail?.currentStock ?? 0);
    } catch (_) {
      adjustmentCurrentStock = 0;
    }

    if (requiresBatch && e.stockAdjustmentBatch) {
      try {
        const batches = await client.requestJson(`/api/v1/inventory/branches/${branchId}/products/${productId}/batches`);
        const list = Array.isArray(batches) ? batches : [];
        const opts = [new Option("Selecciona un lote…", "")];
        for (const b of list) {
          adjustmentBatchesMap.set(String(b.id), {
            availableQuantity: Number(b.availableQuantity ?? 0),
            batchNumber: b.batchNumber || ""
          });
          opts.push(new Option(`${b.batchNumber} · Disp: ${b.availableQuantity} (Vence: ${b.expirationDate || "N/A"})`, b.id));
        }
        e.stockAdjustmentBatch.replaceChildren(...opts);
      } catch (_) {}
    }

    updateAdjustmentPreview();
  }

  function formatUnitLabel(rawUnit, quantity) {
    const base = (rawUnit || "unidad").trim().toLowerCase();
    if (!base) return "";
    if (Math.abs(Number(quantity)) === 1) {
      return base === "unidades" ? "unidad" : base;
    }
    if (base === "unidad") return "unidades";
    return base;
  }

  function updateAdjustmentPreview() {
    if (!e.stockAdjustmentCurrentBalance || !e.stockAdjustmentProjectedBalance) return;
    const selectedProductOpt = e.stockAdjustmentProduct?.selectedOptions?.[0];
    const rawUnit = selectedProductOpt?.dataset?.unit || "unidad";
    const requiresBatch = selectedProductOpt?.dataset?.requiresBatch === "true";
    const batchId = e.stockAdjustmentBatch?.value?.trim();

    let baseStock = adjustmentCurrentStock;
    let selectedBatchInfo = null;
    if (requiresBatch && batchId && adjustmentBatchesMap.has(batchId)) {
      selectedBatchInfo = adjustmentBatchesMap.get(batchId);
      baseStock = selectedBatchInfo.availableQuantity;
    }

    if (e.stockAdjustmentQuantity) {
      e.stockAdjustmentQuantity.setCustomValidity("");
    }
    if (e.stockAdjustmentQuantityFeedback) {
      e.stockAdjustmentQuantityFeedback.textContent = "Ingresa una cantidad válida mayor a 0.";
    }

    if (baseStock === null || !Number.isFinite(baseStock)) {
      if (e.stockAdjustmentBalanceHint) e.stockAdjustmentBalanceHint.hidden = false;
      if (e.stockAdjustmentBalanceContent) e.stockAdjustmentBalanceContent.hidden = true;
      e.stockAdjustmentCurrentBalance.textContent = "—";
      e.stockAdjustmentProjectedBalance.textContent = "—";
      e.stockAdjustmentProjectedBalance.className = "pc-stock-balance-value";
      if (e.stockAdjustmentBalanceScope) e.stockAdjustmentBalanceScope.textContent = "";
      return;
    }

    if (e.stockAdjustmentBalanceHint) e.stockAdjustmentBalanceHint.hidden = true;
    if (e.stockAdjustmentBalanceContent) e.stockAdjustmentBalanceContent.hidden = false;

    const fmt = (n) => `${Number(n.toFixed(3))} ${formatUnitLabel(rawUnit, n)}`.trim();
    e.stockAdjustmentCurrentBalance.textContent = fmt(baseStock);

    if (e.stockAdjustmentBalanceScope) {
      e.stockAdjustmentBalanceScope.textContent = selectedBatchInfo?.batchNumber
        ? `Saldo del lote ${selectedBatchInfo.batchNumber}`
        : "Total de la sede";
    }

    const qty = Number(e.stockAdjustmentQuantity?.value);
    if (!Number.isFinite(qty) || qty <= 0) {
      e.stockAdjustmentProjectedBalance.textContent = "—";
      e.stockAdjustmentProjectedBalance.className = "pc-stock-balance-value";
      return;
    }

    const isDecrease = e.stockAdjustmentDirection?.value === "DECREASE";
    const projected = isDecrease ? baseStock - qty : baseStock + qty;
    e.stockAdjustmentProjectedBalance.textContent = fmt(projected);
    if (projected < 0) {
      e.stockAdjustmentProjectedBalance.className = "pc-stock-balance-value is-negative";
      const negativeMsg = `La cantidad supera el saldo disponible (${fmt(baseStock)}).`;
      if (e.stockAdjustmentQuantity) {
        e.stockAdjustmentQuantity.setCustomValidity(negativeMsg);
        e.stockAdjustmentQuantity.classList.add("is-invalid");
      }
      if (e.stockAdjustmentQuantityFeedback) {
        e.stockAdjustmentQuantityFeedback.textContent = negativeMsg;
      }
    } else {
      if (e.stockAdjustmentQuantity) {
        e.stockAdjustmentQuantity.classList.remove("is-invalid");
      }
      e.stockAdjustmentProjectedBalance.className = "pc-stock-balance-value is-positive";
    }
  }

  async function submitStockAdjustment(evt) {
    evt.preventDefault();
    if (!canRegisterEntry || adjustmentSubmitting) return;

    const branchId = e.stockAdjustmentBranch?.value?.trim();
    const productId = e.stockAdjustmentProduct?.value?.trim();
    const selectedOpt = e.stockAdjustmentProduct?.selectedOptions?.[0];
    const requiresBatch = selectedOpt?.dataset?.requiresBatch === "true";
    const batchId = requiresBatch ? (e.stockAdjustmentBatch?.value?.trim() || null) : null;
    const direction = e.stockAdjustmentDirection?.value || "INCREASE";
    const quantity = Number(e.stockAdjustmentQuantity?.value);
    const reason = e.stockAdjustmentReason?.value?.trim() || "";

    e.stockAdjustmentForm?.classList.add("was-validated");
    if (!branchId || !productId || (requiresBatch && !batchId) || !Number.isFinite(quantity) || quantity <= 0 || !reason) {
      return;
    }

    if (e.stockAdjustmentFormError) {
      e.stockAdjustmentFormError.hidden = true;
      e.stockAdjustmentFormError.textContent = "";
    }

    adjustmentSubmitting = true;
    if (e.saveStockAdjustmentButton) e.saveStockAdjustmentButton.disabled = true;

    try {
      const result = await client.requestJson("/api/v1/inventory/adjustments", {
        method: "POST",
        body: {
          branchId,
          productId,
          batchId,
          direction,
          quantity,
          reason
        }
      });

      adjustmentSubmitting = false;
      if (e.saveStockAdjustmentButton) e.saveStockAdjustmentButton.disabled = false;
      closeStockAdjustmentModal();
      showNotice(`Ajuste aplicado: ${result.productName} (${result.previousStock} → ${result.newStock}).`, "success");
      await loadMovements(0);
      if (e.stockBranchFilter && e.stockBranchFilter.value === branchId) {
        searchStocks(0);
      }
    } catch (error) {
      adjustmentSubmitting = false;
      if (e.saveStockAdjustmentButton) e.saveStockAdjustmentButton.disabled = false;
      if (e.stockAdjustmentFormError) {
        e.stockAdjustmentFormError.textContent = error instanceof ApiRequestError && error.message
          ? error.message
          : "No fue posible aplicar el ajuste de stock.";
        e.stockAdjustmentFormError.hidden = false;
      }
    }
  }

  async function loadPhysicalCounts() {
    if (!hasInventoryRead && !canRegisterEntry) return;
    try {
      const resp = await client.requestJson("/api/v1/inventory/physical-counts?page=0&size=20");
      const items = Array.isArray(resp?.content) ? resp.content : [];
      const total = Number.isFinite(resp?.totalElements) ? resp.totalElements : items.length;
      if (e.physicalCountsResultCount) {
        e.physicalCountsResultCount.textContent = `${total} ${total === 1 ? "conteo" : "conteos"}`;
      }
      if (items.length === 0) {
        if (e.physicalCountsEmpty) e.physicalCountsEmpty.hidden = false;
        if (e.physicalCountsContent) e.physicalCountsContent.hidden = true;
        if (e.physicalCountsRows) e.physicalCountsRows.replaceChildren();
        return;
      }
      if (e.physicalCountsEmpty) e.physicalCountsEmpty.hidden = true;
      if (e.physicalCountsContent) e.physicalCountsContent.hidden = false;
      if (e.physicalCountsRows) {
        e.physicalCountsRows.replaceChildren();
        for (const c of items) {
          const tr = document.createElement("tr");
          tr.innerHTML = `
            <td><span class="small font-monospace">${escapeHtml(formatMovementTimestamp(c.occurredAt))}</span></td>
            <td><span class="small fw-semibold text-dark">${escapeHtml(c.branchName || "—")}</span></td>
            <td><span class="small text-secondary">${escapeHtml(c.userFullName || "—")}</span></td>
            <td><span class="small font-monospace">${escapeHtml(String(c.totalItems))}</span></td>
            <td><span class="badge ${c.itemsWithDifference > 0 ? "bg-warning-subtle text-warning-emphasis border border-warning-subtle" : "bg-light text-secondary border"}">${escapeHtml(String(c.itemsWithDifference))}</span></td>
            <td><span class="small text-secondary">${escapeHtml(c.reason || "Sin diferencias")}</span></td>
            <td class="text-end"><button type="button" class="btn btn-outline-primary btn-sm" data-physical-count-id="${escapeHtml(c.id)}">Ver detalle</button></td>
          `;
          e.physicalCountsRows.appendChild(tr);
        }
      }
    } catch (_) {}
  }

  async function openPhysicalCountModal() {
    if (!canRegisterEntry || !e.physicalCountDialog) return;
    if (!branchesLoaded && hasInventoryRead) await loadBranches();
    if (!movementsCatalogLoaded) await loadMovementsFilterProducts();

    physicalCountReadOnly = false;
    physicalCountReviewMode = false;
    physicalCountSubmitting = false;
    physicalCountClientRequestId = (typeof crypto !== "undefined" && crypto.randomUUID)
      ? crypto.randomUUID()
      : null;
    physicalCountRows = [];

    if (e.physicalCountTitle) e.physicalCountTitle.textContent = "Conteo físico";
    if (e.physicalCountSubtitle) e.physicalCountSubtitle.textContent = "Registra cantidades contadas por sede y lote";
    if (e.physicalCountError) {
      e.physicalCountError.hidden = true;
      e.physicalCountError.textContent = "";
    }
    if (e.physicalCountReadOnlyMeta) e.physicalCountReadOnlyMeta.hidden = true;
    if (e.physicalCountBuilder) e.physicalCountBuilder.hidden = false;
    if (e.physicalCountReviewPanel) e.physicalCountReviewPanel.hidden = true;
    if (e.physicalCountReason) e.physicalCountReason.value = "";
    if (e.physicalCountActionsCol) e.physicalCountActionsCol.hidden = false;
    if (e.physicalCountReviewButton) e.physicalCountReviewButton.hidden = false;
    if (e.physicalCountBackButton) e.physicalCountBackButton.hidden = true;
    if (e.physicalCountConfirmButton) {
      e.physicalCountConfirmButton.hidden = true;
      e.physicalCountConfirmButton.disabled = false;
    }

    if (e.physicalCountBranch && e.stockBranchFilter) {
      const opts = [new Option("Selecciona una sede…", "")];
      for (const opt of e.stockBranchFilter.options) {
        if (opt.value) opts.push(new Option(opt.textContent, opt.value));
      }
      e.physicalCountBranch.replaceChildren(...opts);
      if (e.stockBranchFilter.value) e.physicalCountBranch.value = e.stockBranchFilter.value;
    }
    if (e.physicalCountProduct) {
      const opts = [new Option("Selecciona un producto…", "")];
      for (const p of adjustmentProductsCache) {
        const opt = new Option(`${p.name} (${p.sku})`, p.id);
        opt.dataset.requiresBatch = p.requiresBatch ? "true" : "false";
        opt.dataset.unit = p.unitOfMeasure || "Unidad";
        opt.dataset.name = p.name;
        opt.dataset.sku = p.sku;
        opts.push(opt);
      }
      e.physicalCountProduct.replaceChildren(...opts);
    }

    renderPhysicalCountRows();
    syncPhysicalCountControlsState();
    try { e.physicalCountDialog.showModal(); } catch (_) { e.physicalCountDialog.setAttribute("open", "true"); }
  }

  function syncPhysicalCountControlsState() {
    if (e.physicalCountAddProduct) {
      const hasBranch = Boolean(e.physicalCountBranch?.value?.trim());
      const hasProduct = Boolean(e.physicalCountProduct?.value?.trim());
      e.physicalCountAddProduct.disabled = !(hasBranch && hasProduct);
    }
    if (e.physicalCountReviewButton) {
      const hasValidCount = physicalCountRows.some((r) =>
        r.countedQuantity !== "" && r.countedQuantity !== null && r.countedQuantity !== undefined
        && Number.isFinite(Number(r.countedQuantity)) && Number(r.countedQuantity) >= 0
      );
      e.physicalCountReviewButton.disabled = !hasValidCount;
    }
  }

  async function openPhysicalCountReadOnly(countId) {
    if (!countId || !e.physicalCountDialog) return;
    try {
      const detail = await client.requestJson(`/api/v1/inventory/physical-counts/${countId}`);
      physicalCountReadOnly = true;
      physicalCountReviewMode = false;
      physicalCountSubmitting = false;

      if (e.physicalCountTitle) e.physicalCountTitle.textContent = "Detalle de conteo físico";
      if (e.physicalCountSubtitle) e.physicalCountSubtitle.textContent = "Consulta de solo lectura";
      if (e.physicalCountError) e.physicalCountError.hidden = true;
      if (e.physicalCountBuilder) e.physicalCountBuilder.hidden = true;
      if (e.physicalCountReviewPanel) e.physicalCountReviewPanel.hidden = true;
      if (e.physicalCountActionsCol) e.physicalCountActionsCol.hidden = true;
      if (e.physicalCountReviewButton) e.physicalCountReviewButton.hidden = true;
      if (e.physicalCountBackButton) e.physicalCountBackButton.hidden = true;
      if (e.physicalCountConfirmButton) e.physicalCountConfirmButton.hidden = true;

      if (e.physicalCountReadOnlyMeta) {
        e.physicalCountReadOnlyMeta.hidden = false;
        e.physicalCountReadOnlyMeta.innerHTML = `
          <div><strong>Sede:</strong> ${escapeHtml(detail.branchName || "—")} · <strong>Fecha:</strong> ${escapeHtml(formatMovementTimestamp(detail.occurredAt))}</div>
          <div><strong>Usuario:</strong> ${escapeHtml(detail.userFullName || "—")} · <strong>Con diferencia:</strong> ${escapeHtml(String(detail.itemsWithDifference))} de ${escapeHtml(String(detail.totalItems))}</div>
          ${detail.reason ? `<div><strong>Motivo:</strong> ${escapeHtml(detail.reason)}</div>` : ""}
        `;
      }

      physicalCountRows = (Array.isArray(detail.items) ? detail.items : []).map((i) => ({
        key: i.batchId ? `${i.productId}:${i.batchId}` : String(i.productId),
        productId: i.productId,
        productName: i.productName,
        productSku: i.productSku,
        unit: i.unitOfMeasure || "Unidad",
        batchId: i.batchId,
        batchNumber: i.batchNumber,
        systemQuantity: Number(i.systemQuantity),
        countedQuantity: String(i.countedQuantity),
        stale: false
      }));
      renderPhysicalCountRows();
      try { e.physicalCountDialog.showModal(); } catch (_) { e.physicalCountDialog.setAttribute("open", "true"); }
    } catch (_) {}
  }

  function closePhysicalCountModal() {
    if (physicalCountSubmitting || !e.physicalCountDialog) return;
    try { e.physicalCountDialog.close(); } catch (_) { e.physicalCountDialog.removeAttribute("open"); }
  }

  async function addProductToPhysicalCount() {
    const branchId = e.physicalCountBranch?.value?.trim();
    const productId = e.physicalCountProduct?.value?.trim();
    const opt = e.physicalCountProduct?.selectedOptions?.[0];
    if (!branchId || !productId || !opt) return;

    const requiresBatch = opt.dataset.requiresBatch === "true";
    const unit = opt.dataset.unit || "Unidad";
    const productName = opt.dataset.name || opt.textContent;
    const productSku = opt.dataset.sku || "";

    if (requiresBatch) {
      try {
        const batches = await client.requestJson(`/api/v1/inventory/branches/${branchId}/products/${productId}/batches`);
        const list = Array.isArray(batches) ? batches : [];
        if (list.length === 0) {
          if (e.physicalCountError) {
            e.physicalCountError.textContent = `No hay lotes registrados para ${productName} en esta sede.`;
            e.physicalCountError.hidden = false;
          }
          return;
        }
        for (const b of list) {
          const key = `${productId}:${b.id}`;
          if (!physicalCountRows.some((r) => r.key === key)) {
            physicalCountRows.push({
              key,
              productId,
              productName,
              productSku,
              unit,
              batchId: b.id,
              batchNumber: b.batchNumber,
              systemQuantity: Number(b.availableQuantity ?? 0),
              countedQuantity: "",
              stale: false
            });
          }
        }
      } catch (_) {}
    } else {
      const key = String(productId);
      if (!physicalCountRows.some((r) => r.key === key)) {
        let sysQty = 0;
        try {
          const avail = await client.requestJson(`/api/v1/inventory/branches/${branchId}/products/${productId}/availability`);
          sysQty = Number(avail?.currentStock ?? 0);
        } catch (_) {}
        physicalCountRows.push({
          key,
          productId,
          productName,
          productSku,
          unit,
          batchId: null,
          batchNumber: null,
          systemQuantity: sysQty,
          countedQuantity: "",
          stale: false
        });
      }
    }

    if (e.physicalCountError) e.physicalCountError.hidden = true;
    renderPhysicalCountRows();
  }

  function renderPhysicalCountRows() {
    if (!e.physicalCountRowsEl || !e.physicalCountTableWrap || !e.physicalCountEmptyRows) return;
    if (physicalCountRows.length === 0) {
      e.physicalCountEmptyRows.hidden = false;
      e.physicalCountTableWrap.hidden = true;
      e.physicalCountRowsEl.replaceChildren();
      syncPhysicalCountControlsState();
      return;
    }

    e.physicalCountEmptyRows.hidden = true;
    e.physicalCountTableWrap.hidden = false;
    e.physicalCountRowsEl.replaceChildren();

    for (const row of physicalCountRows) {
      const tr = document.createElement("tr");
      if (row.stale) tr.className = "table-warning";
      const hasValue = row.countedQuantity !== "" && row.countedQuantity !== null && row.countedQuantity !== undefined;
      const countedNum = hasValue ? Number(row.countedQuantity) : null;
      const diff = (countedNum !== null && Number.isFinite(countedNum)) ? (countedNum - row.systemQuantity) : null;
      const diffText = diff === null
        ? "Pendiente"
        : (diff === 0 ? "0" : `${diff > 0 ? "+" : ""}${Number(diff.toFixed(3))}`);
      const diffClass = diff === null
        ? "text-muted"
        : (diff > 0 ? "text-success fw-bold" : (diff < 0 ? "text-danger fw-bold" : "text-secondary"));

      const labelHtml = `
        <div class="fw-semibold text-dark">${escapeHtml(row.productName)}</div>
        <div class="small text-secondary font-monospace">${escapeHtml(row.batchNumber ? `Lote ${row.batchNumber}` : row.productSku)}</div>
      `;

      const inputCell = physicalCountReadOnly || physicalCountReviewMode
        ? `<span class="font-monospace">${hasValue ? escapeHtml(`${row.countedQuantity} ${row.unit}`) : "Pendiente"}</span>`
        : `<input type="number" step="0.001" min="0" class="form-control form-control-sm pc-data-mono pc-count-qty-input" data-row-key="${escapeHtml(row.key)}" value="${escapeHtml(String(row.countedQuantity))}" placeholder="Pendiente">`;

      const removeCell = physicalCountReadOnly || physicalCountReviewMode
        ? ""
        : `<td class="text-end"><button type="button" class="btn btn-link btn-sm text-danger p-0" data-remove-count-key="${escapeHtml(row.key)}">Quitar</button></td>`;

      tr.innerHTML = `
        <td>${labelHtml}</td>
        <td><span class="small font-monospace">${escapeHtml(String(row.systemQuantity))} ${escapeHtml(row.unit)}</span></td>
        <td>${inputCell}</td>
        <td><span class="small font-monospace ${diffClass}">${escapeHtml(diffText)}</span></td>
        ${removeCell}
      `;
      e.physicalCountRowsEl.appendChild(tr);
    }

    if (!physicalCountReadOnly && !physicalCountReviewMode) {
      e.physicalCountRowsEl.querySelectorAll(".pc-count-qty-input").forEach((input) => {
        input.addEventListener("input", (evt) => {
          const target = physicalCountRows.find((r) => r.key === evt.target.dataset.rowKey);
          if (target) {
            target.countedQuantity = evt.target.value;
            target.stale = false;
            syncPhysicalCountControlsState();
          }
        });
      });
      e.physicalCountRowsEl.querySelectorAll("[data-remove-count-key]").forEach((btn) => {
        btn.addEventListener("click", (evt) => {
          physicalCountRows = physicalCountRows.filter((r) => r.key !== evt.target.dataset.removeCountKey);
          renderPhysicalCountRows();
        });
      });
    }
    syncPhysicalCountControlsState();
  }

  function enterPhysicalCountReview() {
    const validRows = physicalCountRows.filter((r) => r.countedQuantity !== "" && r.countedQuantity !== null && Number.isFinite(Number(r.countedQuantity)) && Number(r.countedQuantity) >= 0);
    if (validRows.length === 0) {
      if (e.physicalCountError) {
        e.physicalCountError.textContent = "Ingresa al menos una cantidad contada (0 o mayor) para revisar el conteo.";
        e.physicalCountError.hidden = false;
      }
      return;
    }
    if (e.physicalCountError) e.physicalCountError.hidden = true;
    physicalCountReviewMode = true;

    let increases = 0;
    let decreases = 0;
    let unchanged = 0;
    for (const r of validRows) {
      const diff = Number(r.countedQuantity) - r.systemQuantity;
      if (diff > 0) increases++;
      else if (diff < 0) decreases++;
      else unchanged++;
    }
    const pendingCount = physicalCountRows.length - validRows.length;

    if (e.physicalCountReviewSummary) {
      e.physicalCountReviewSummary.textContent = `Aumentan: ${increases} · Disminuyen: ${decreases} · Sin cambios: ${unchanged}${pendingCount > 0 ? ` · Pendientes (excluidas): ${pendingCount}` : ""}`;
    }
    if (e.physicalCountReasonRequired) {
      e.physicalCountReasonRequired.hidden = (increases + decreases) === 0;
    }
    if (e.physicalCountBuilder) e.physicalCountBuilder.hidden = true;
    if (e.physicalCountReviewPanel) e.physicalCountReviewPanel.hidden = false;
    if (e.physicalCountReviewButton) e.physicalCountReviewButton.hidden = true;
    if (e.physicalCountBackButton) e.physicalCountBackButton.hidden = false;
    if (e.physicalCountConfirmButton) e.physicalCountConfirmButton.hidden = false;
    renderPhysicalCountRows();
  }

  function exitPhysicalCountReview() {
    physicalCountReviewMode = false;
    if (e.physicalCountBuilder) e.physicalCountBuilder.hidden = false;
    if (e.physicalCountReviewPanel) e.physicalCountReviewPanel.hidden = true;
    if (e.physicalCountReviewButton) e.physicalCountReviewButton.hidden = false;
    if (e.physicalCountBackButton) e.physicalCountBackButton.hidden = true;
    if (e.physicalCountConfirmButton) e.physicalCountConfirmButton.hidden = true;
    renderPhysicalCountRows();
  }

  async function confirmPhysicalCount() {
    if (physicalCountSubmitting || !canRegisterEntry) return;
    const branchId = e.physicalCountBranch?.value?.trim();
    const countedItems = physicalCountRows.filter((r) => r.countedQuantity !== "" && r.countedQuantity !== null && Number.isFinite(Number(r.countedQuantity)) && Number(r.countedQuantity) >= 0);
    if (!branchId || countedItems.length === 0) return;

    const hasDiff = countedItems.some((r) => Math.abs(Number(r.countedQuantity) - r.systemQuantity) > 0);
    const reason = e.physicalCountReason?.value?.trim() || "";
    if (hasDiff && !reason) {
      if (e.physicalCountError) {
        e.physicalCountError.textContent = "El motivo es obligatorio cuando existen diferencias.";
        e.physicalCountError.hidden = false;
      }
      return;
    }

    physicalCountSubmitting = true;
    if (e.physicalCountConfirmButton) e.physicalCountConfirmButton.disabled = true;
    if (e.physicalCountError) e.physicalCountError.hidden = true;

    try {
      await client.requestJson("/api/v1/inventory/physical-counts", {
        method: "POST",
        body: {
          branchId,
          clientRequestId: physicalCountClientRequestId,
          reason: reason || null,
          items: countedItems.map((r) => ({
            productId: r.productId,
            batchId: r.batchId,
            expectedSystemQuantity: r.systemQuantity,
            countedQuantity: Number(r.countedQuantity)
          }))
        }
      });

      physicalCountSubmitting = false;
      if (e.physicalCountConfirmButton) e.physicalCountConfirmButton.disabled = false;
      closePhysicalCountModal();
      showNotice("Conteo físico confirmado y registrado en el historial.", "success");
      await loadMovements(0);
      await loadPhysicalCounts();
      if (e.stockBranchFilter && e.stockBranchFilter.value === branchId) {
        searchStocks(0);
      }
    } catch (error) {
      physicalCountSubmitting = false;
      if (e.physicalCountConfirmButton) e.physicalCountConfirmButton.disabled = false;
      if (error instanceof ApiRequestError && error.status === 409 && Array.isArray(error.fieldErrors) && error.fieldErrors.length > 0) {
        const changedKeys = new Set(error.fieldErrors.map((fe) => fe.field));
        for (const r of physicalCountRows) {
          if (changedKeys.has(r.key)) {
            r.stale = true;
          }
        }
        exitPhysicalCountReview();
      }
      if (e.physicalCountError) {
        e.physicalCountError.textContent = error instanceof ApiRequestError && error.message
          ? error.message
          : "No fue posible confirmar el conteo físico.";
        e.physicalCountError.hidden = false;
      }
    }
  }

  function setAlertsViewState(mode, errorMessage = "") {
    if (e.alertsPending) e.alertsPending.hidden = mode !== "pending";
    if (e.alertsLoading) e.alertsLoading.hidden = mode !== "loading";
    if (e.alertsEmpty) e.alertsEmpty.hidden = mode !== "empty";
    if (e.alertsContent) e.alertsContent.hidden = mode !== "content";
    if (e.alertsPagination) {
      e.alertsPagination.hidden = mode !== "content" || alertsTotalPages <= 1;
    }
    const alertsError = document.querySelector("#alerts-view-error");
    if (alertsError) {
      alertsError.hidden = mode !== "error";
      if (mode === "error" && errorMessage) {
        const errMsg = document.querySelector("#alerts-view-error-message");
        if (errMsg) errMsg.textContent = errorMessage;
      }
    }
    if (mode === "pending" || mode === "loading" || mode === "error") {
      if (e.alertsResultCount) e.alertsResultCount.textContent = "—";
    }
  }

  async function initAlertsTab() {
    if (!hasInventoryRead) return;
    currentAlertFilter = "ALL";
    updateAlertChipsUI(currentAlertFilter);

    if (!branchesLoaded) {
      setAlertsViewState("loading");
    setAlertsKpisLoading(true);
      try {
        await loadBranches();
      } catch (err) {
        resetAlertsViewKpisToEmDash();
        const msg = (err instanceof ApiRequestError && err.message)
          ? err.message
          : "No fue posible cargar las sucursales autorizadas. Intenta nuevamente.";
        setAlertsViewState("error", msg);
        return;
      }
    }

    const selectedBranch = populateBranchSelector(
      e.alertsBranchFilter,
      cachedBranches,
      e.stockBranchFilter?.value || ""
    );

    if (!selectedBranch) {
      resetAlertsViewKpisToEmDash();
      setAlertsViewState("pending");
      return;
    }

    await loadAlertsView("ALL", 0);
  }

  function setAlertsKpisLoading(isLoading) {
    const strip = document.querySelector("#alerts-view-kpis");
    if (strip) strip.setAttribute("aria-busy", isLoading ? "true" : "false");
    for (const el of [e.alertsKpiCritical, e.alertsKpiLow, e.alertsKpiNearExpiry, e.alertsKpiExpired]) {
      if (!el) continue;
      el.classList.remove("is-kpi-reveal");
      el.classList.toggle("is-kpi-loading", isLoading);
      if (isLoading) el.textContent = "—";
    }
  }

  function resetAlertsViewKpisToEmDash() {
    setAlertsKpisLoading(false);
    if (e.alertsKpiCritical) e.alertsKpiCritical.textContent = "—";
    if (e.alertsKpiLow) e.alertsKpiLow.textContent = "—";
    if (e.alertsKpiNearExpiry) e.alertsKpiNearExpiry.textContent = "—";
    if (e.alertsKpiExpired) e.alertsKpiExpired.textContent = "—";
  }

  async function loadAlertsView(filterStatus = currentAlertFilter, targetPage = 0) {
    if (!hasInventoryRead) return;
    const branchId = e.alertsBranchFilter ? e.alertsBranchFilter.value : e.stockBranchFilter?.value;

    currentAlertFilter = filterStatus;
    updateAlertChipsUI(currentAlertFilter);

    if (!branchId) {
      resetAlertsViewKpisToEmDash();
      setAlertsViewState("pending");
      return;
    }

    const currentSession = sessionEpoch;
    const currentLoadId = ++activeAlertsLoadId;
    const requestedBranchId = branchId;

    if (lastLoadedAlertsBranchId !== requestedBranchId) {
      resetAlertsViewKpisToEmDash();
    }

    setAlertsViewState("loading");
    setAlertsKpisLoading(true);

    try {
      const params = new URLSearchParams();
      params.set("branchId", branchId);
      if (filterStatus && filterStatus !== "ALL") {
        params.set("status", filterStatus);
      } else {
        params.set("status", "ALERTAS_OPERATIVAS");
      }
      params.set("page", String(Math.max(0, targetPage)));
      params.set("size", "10");
      params.set("sortBy", ALLOWED_STOCK_SORT_FIELDS.has(alertsSortBy) ? alertsSortBy : "name");
      params.set("direction", ALLOWED_SORT_DIRECTIONS.has(alertsSortDirection) ? alertsSortDirection : "asc");

      const response = await client.requestJson(`/api/v1/inventory/stocks?${params.toString()}`);
      if (currentSession !== sessionEpoch || currentLoadId !== activeAlertsLoadId || !hasInventoryRead) return;
      if (e.alertsBranchFilter && e.alertsBranchFilter.value !== requestedBranchId) return;

      lastLoadedAlertsBranchId = requestedBranchId;
      alertsPage = response.page ?? 0;
      alertsTotalPages = response.totalPages ?? 0;

      // Update KPIs (alcance: sucursal completa)
      const alertsStrip = document.querySelector("#alerts-view-kpis");
      if (alertsStrip) alertsStrip.setAttribute("aria-busy", "false");
      const summary = response.summary || {};
      setStockKpiValue(e.alertsKpiCritical, summary.criticalStockProducts ?? 0);
      setStockKpiValue(e.alertsKpiLow, summary.lowStockProducts ?? 0);
      setStockKpiValue(e.alertsKpiNearExpiry, summary.nearExpiryBatches ?? 0);
      const expiredOrOut = (summary.expiredBatches ?? 0) + (summary.outOfStockProducts ?? 0);
      setStockKpiValue(e.alertsKpiExpired, expiredOrOut);

      const items = response.content || [];
      const totalElements = response.totalElements ?? items.length;
      if (e.alertsResultCount) {
        e.alertsResultCount.textContent = `${totalElements} ${totalElements === 1 ? "alerta" : "alertas"}`;
      }

      if (items.length === 0) {
        if (e.alertsRows) e.alertsRows.replaceChildren();
        if (e.alertsCards) e.alertsCards.replaceChildren();
        setAlertsViewState("empty");
        return;
      }

      renderAlertItems(items);
      setAlertsViewState("content");

      if (e.alertsPagination) {
        e.alertsPagination.hidden = alertsTotalPages <= 1;
        if (e.alertsPageStatus) {
          e.alertsPageStatus.textContent = `Página ${alertsPage + 1} de ${Math.max(1, alertsTotalPages)} (${totalElements} ${totalElements === 1 ? "alerta" : "alertas"})`;
        }
        if (e.alertsPrevious) e.alertsPrevious.disabled = alertsPage <= 0;
        if (e.alertsNext) e.alertsNext.disabled = alertsPage + 1 >= alertsTotalPages;
      }
    } catch (err) {
      if (currentSession !== sessionEpoch || currentLoadId !== activeAlertsLoadId || !hasInventoryRead) return;
      const msg = (err instanceof ApiRequestError && err.message)
        ? err.message
        : "No fue posible consultar las alertas de la sucursal. Intenta nuevamente.";
      setAlertsViewState("error", msg);
    }
  }

  function updateAlertChipsUI(activeFilter) {
    if (!e.alertsFilterChips) return;
    const chips = e.alertsFilterChips.querySelectorAll("[data-alert-filter]");
    for (const chip of chips) {
      const isActive = chip.dataset.alertFilter === activeFilter;
      chip.className = `btn btn-sm pc-alert-filter-chip${isActive ? " is-active" : ""}`;
      chip.setAttribute("aria-pressed", isActive ? "true" : "false");
    }
  }

  function formatAlertTypeBadges(item) {
    const badges = [];
    if (item.stockStatus && item.stockStatus !== "NORMAL") {
      badges.push(formatStockStatusBadge(item.stockStatus));
    }
    const hasExpiryRisk = item.expiredBatchesCount > 0
      || item.nearExpiryBatchesCount > 0
      || item.expirationStatus === "PROXIMO_A_VENCER"
      || item.expirationStatus === "VENCIDO";
    if (hasExpiryRisk) {
      badges.push(formatExpirationBadge(item.expirationStatus, item));
    }
    if (badges.length === 0) {
      badges.push(formatStockStatusBadge(item.stockStatus || "NORMAL"));
    }
    return `<div class="d-flex flex-wrap gap-1">${badges.join("")}</div>`;
  }

  function renderAlertItems(items) {
    if (e.alertsRows) {
      e.alertsRows.replaceChildren();
      for (const item of items) {
        const tr = document.createElement("tr");
        const prodId = item.productId || item.id || "";
        const prodName = item.name || item.productName || "Producto";
        const prodSku = item.sku || item.productSku || "";
        const expIso = item.applicableExpirationDate || item.nextExpirationDate || "";
        const typeBadges = formatAlertTypeBadges(item);
        const stockDisplay = formatStockQuantity(item);
        const minStockDisplay = formatMinStockQuantity(item);
        const expDisplay = expIso
          ? `<span class="pc-stock-date-text" title="${escapeHtml(expIso)}">${escapeHtml(formatSpanishShortDate(expIso))}</span>`
          : `<span class="text-secondary small">—</span>`;
        tr.innerHTML = `
          <td class="pc-col-alert-product">
            <div class="pc-stock-product-name" title="${escapeHtml(prodName)}">${escapeHtml(prodName)}</div>
            <div class="pc-stock-product-sku" title="${escapeHtml(prodSku)}">${escapeHtml(prodSku)}</div>
          </td>
          <td class="pc-col-alert-type">${typeBadges}</td>
          <td class="pc-col-alert-current text-end">${stockDisplay}</td>
          <td class="pc-col-alert-min text-end">${minStockDisplay}</td>
          <td class="pc-col-alert-expiry">${expDisplay}</td>
          <td class="pc-col-alert-actions text-end">
            ${canRegisterEntry ? `<button type="button" class="btn btn-sm btn-outline-primary pc-stock-entry-row-btn" data-product-id="${escapeHtml(prodId)}" data-product-name="${escapeHtml(prodName)}" data-product-sku="${escapeHtml(prodSku)}" data-product-unit="${escapeHtml(item.unitOfMeasure || "Unidad")}" data-requires-batch="${item.requiresBatch ? "true" : "false"}" aria-label="Registrar entrada para ${escapeHtml(prodName)}">+ Entrada</button>` : '<span class="text-muted small">—</span>'}
          </td>
        `;
        e.alertsRows.appendChild(tr);
      }
    }

    if (e.alertsCards) {
      e.alertsCards.replaceChildren();
      for (const item of items) {
        const card = document.createElement("div");
        card.className = "card border p-3 rounded-3 bg-white";
        const prodId = item.productId || item.id || "";
        const prodName = item.name || item.productName || "Producto";
        const prodSku = item.sku || item.productSku || "";
        const expIso = item.applicableExpirationDate || item.nextExpirationDate || "";
        const typeBadges = formatAlertTypeBadges(item);
        const stockDisplay = formatStockQuantity(item);
        const minStockDisplay = formatMinStockQuantity(item);
        card.innerHTML = `
          <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
            <span class="pc-stock-product-sku">${escapeHtml(prodSku)}</span>
            ${typeBadges}
          </div>
          <strong class="text-dark d-block mb-1">${escapeHtml(prodName)}</strong>
          <div class="small text-secondary mb-1">Stock actual: ${stockDisplay} <span class="ms-2">(Mín: ${minStockDisplay})</span></div>
          ${expIso ? `<div class="small text-secondary mb-2">Próx. vencimiento: <span class="fw-semibold text-dark">${escapeHtml(formatSpanishShortDate(expIso))}</span></div>` : ""}
          ${canRegisterEntry ? `<div class="pt-2 border-top d-flex justify-content-end"><button type="button" class="btn btn-sm btn-outline-primary pc-stock-entry-row-btn" data-product-id="${escapeHtml(prodId)}" data-product-name="${escapeHtml(prodName)}" data-product-sku="${escapeHtml(prodSku)}" data-product-unit="${escapeHtml(item.unitOfMeasure || "Unidad")}" data-requires-batch="${item.requiresBatch ? "true" : "false"}">+ Entrada</button></div>` : ""}
        `;
        e.alertsCards.appendChild(card);
      }
    }
  }

  function handleAlertChipClick(event) {
    const chip = event.target.closest("[data-alert-filter]");
    if (!chip) return;
    const filter = chip.dataset.alertFilter;
    loadAlertsView(filter);
  }

  // ==========================================
  // PRODUCTS CATALOG (HU-027)
  // ==========================================

  function submit(event) {
    event.preventDefault();
    if (e.notice) e.notice.hidden = true;
    search(0);
  }

  function handleCatalogColumnSort(rawField) {
    if (!ALLOWED_CATALOG_SORT_FIELDS.has(rawField)) return;
    if (catalogSortBy === rawField) {
      catalogSortDirection = catalogSortDirection === "asc" ? "desc" : "asc";
    } else {
      catalogSortBy = rawField;
      catalogSortDirection = "asc";
    }
    syncCatalogSortHeadersUI();
    search(0);
  }

  function clearSearch() {
    if (e.searchQuery) e.searchQuery.value = "";
    if (e.typeFilter) e.typeFilter.value = "";
    if (e.activeFilter) e.activeFilter.value = "";
    catalogSortBy = "name";
    catalogSortDirection = "asc";
    syncCatalogSortHeadersUI();
    if (e.notice) e.notice.hidden = true;
    search(0);
  }

  async function search(targetPage, { keepNotice = false } = {}) {
    if (!hasProductRead) return;
    const currentSession = sessionEpoch;
    const currentSearchId = ++activeSearchId;
    loading = true;
    if (!keepNotice && e.notice) e.notice.hidden = true;
    state("loading");

    const query = e.searchQuery?.value.trim() ?? "";
    const type = e.typeFilter?.value ?? "";
    const active = e.activeFilter?.value ?? "";
    const sortBy = ALLOWED_CATALOG_SORT_FIELDS.has(catalogSortBy) ? catalogSortBy : "name";
    const direction = ALLOWED_SORT_DIRECTIONS.has(catalogSortDirection) ? catalogSortDirection : "asc";

    const params = new URLSearchParams();
    if (query) params.set("query", query);
    if (type) params.set("type", type);
    if (active) params.set("active", active);
    params.set("page", String(Math.max(0, targetPage)));
    params.set("size", "6");
    params.set("sortBy", sortBy);
    params.set("direction", direction);

    try {
      const response = await client.requestJson(`/api/v1/products?${params.toString()}`);
      if (currentSession !== sessionEpoch || currentSearchId !== activeSearchId || !hasProductRead) return;

      page = response.page ?? 0;
      totalPages = response.totalPages ?? 0;
      renderProducts(response);
    } catch (error) {
      if (currentSession !== sessionEpoch || currentSearchId !== activeSearchId || !hasProductRead) return;
      showError(error);
    } finally {
      if (currentSession === sessionEpoch && currentSearchId === activeSearchId) {
        loading = false;
      }
    }
  }

  function renderProducts(response) {
    const items = response.content ?? [];
    productsById.clear();
    for (const item of items) {
      productsById.set(item.id, item);
    }

    if (items.length === 0) {
      state("empty");
      return;
    }

    state("content");

    if (e.resultCount) {
      const total = response.totalElements ?? items.length;
      e.resultCount.textContent = `${total} ${total === 1 ? "producto" : "productos"}`;
    }

    if (e.rows) {
      e.rows.replaceChildren();
      for (const item of items) {
        const tr = document.createElement("tr");
        const canEditThis = canUpdate;
        tr.innerHTML = `
          <td class="pc-col-cat-product">
            <div class="pc-catalog-product-name" title="${escapeHtml(item.name ?? "")}">${escapeHtml(item.name)}</div>
            <div class="pc-catalog-product-sku" title="${escapeHtml(item.sku ?? "")}">${escapeHtml(item.sku)}</div>
          </td>
          <td class="pc-col-cat-category"><span class="pc-catalog-category-text" title="${escapeHtml(item.category ?? "")}">${escapeHtml(item.category ?? "—")}</span></td>
          <td class="pc-col-cat-type">${renderTypeBadge(item.type)}</td>
          <td class="pc-col-cat-unit"><span class="pc-catalog-unit-text" title="${escapeHtml(item.unitOfMeasure ?? "")}">${escapeHtml(item.unitOfMeasure ?? "—")}</span></td>
          <td class="pc-col-cat-controls">${renderControlBadges(item)}</td>
          <td class="pc-col-cat-status">
            ${item.active
              ? '<span class="badge bg-success-subtle text-success border border-success-subtle">Activo</span>'
              : '<span class="badge bg-danger-subtle text-danger border border-danger-subtle">Inactivo</span>'}
          </td>
          <td class="pc-col-cat-actions text-end">
            ${canEditThis ? `<button class="btn btn-sm btn-outline-primary d-inline-flex align-items-center gap-1 pc-catalog-edit-btn" type="button" data-action="edit" data-product-id="${item.id}" aria-label="Editar ${escapeHtml(item.name)}" title="Editar ${escapeHtml(item.name)}"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg><span>Editar</span></button>` : '<span class="text-muted small">—</span>'}
          </td>
        `;
        e.rows.appendChild(tr);
      }
    }

    if (e.cards) {
      e.cards.replaceChildren();
      for (const item of items) {
        const card = document.createElement("div");
        card.className = "card border p-3 bg-white mb-2 shadow-sm";
        const canEditThis = canUpdate;
        card.innerHTML = `
          <div class="d-flex justify-content-between align-items-start mb-2">
            <div>
              <span class="badge bg-light text-dark border font-monospace me-2">${escapeHtml(item.sku)}</span>
              <strong class="d-block mt-1">${escapeHtml(item.name)}</strong>
            </div>
            ${item.active
              ? '<span class="badge bg-success-subtle text-success">Activo</span>'
              : '<span class="badge bg-danger-subtle text-danger">Inactivo</span>'}
          </div>
          <div class="small text-secondary mb-3">
            <div><strong>Categoría:</strong> ${escapeHtml(item.category ?? "")}</div>
            <div><strong>Tipo:</strong> ${renderTypeBadge(item.type)} | <strong>Unidad:</strong> ${escapeHtml(item.unitOfMeasure ?? "")}</div>
            <div class="mt-1">
              ${item.requiresBatch ? '<span class="badge bg-secondary-subtle text-secondary me-1">Lote</span>' : ""}
              ${item.requiresPrescription ? '<span class="badge bg-warning-subtle text-warning-emphasis">Receta</span>' : ""}
            </div>
          </div>
          <div class="d-flex justify-content-end align-items-center mt-2 pt-2 border-top">
            ${canEditThis ? `<button class="btn btn-sm btn-outline-primary" type="button" data-action="edit" data-product-id="${item.id}" aria-label="Editar ${escapeHtml(item.name)}">Editar</button>` : ""}
          </div>
        `;
        e.cards.appendChild(card);
      }
    }

    if (e.pagination) {
      e.pagination.hidden = response.totalPages <= 1;
      if (e.pageStatus) {
        e.pageStatus.textContent = `Página ${response.page + 1} de ${Math.max(1, response.totalPages)} (${response.totalElements} productos)`;
      }
      if (e.previous) {
        e.previous.disabled = response.page <= 0;
      }
      if (e.next) {
        e.next.disabled = response.page + 1 >= response.totalPages;
      }
    }
  }

  function renderControlBadges(product) {
    const badges = [];
    if (product.requiresBatch) {
      badges.push('<span class="badge pc-control-badge pc-control-badge--lot">Lote</span>');
    }
    if (product.requiresPrescription) {
      badges.push('<span class="badge pc-control-badge pc-control-badge--rx">Receta</span>');
    }
    if (badges.length === 0) {
      return '<span class="text-muted small">—</span>';
    }
    return `<div class="pc-catalog-controls-list">${badges.join("")}</div>`;
  }

  function renderTypeBadge(type) {
    switch (type) {
      case "MEDICAMENTO":
        return '<span class="badge pc-type-badge--med">Medicamento</span>';
      case "INSUMO":
        return '<span class="badge pc-type-badge--supply">Insumo</span>';
      case "PRODUCTO":
        return '<span class="badge pc-type-badge--product">Producto</span>';
      default:
        return `<span class="badge pc-type-badge--product">${escapeHtml(type ?? "")}</span>`;
    }
  }

  function state(name) {
    if (e.initial) e.initial.hidden = name !== "initial";
    if (e.forbidden) e.forbidden.hidden = name !== "forbidden";
    if (e.loading) e.loading.hidden = name !== "loading";
    if (e.empty) e.empty.hidden = name !== "empty";
    if (e.error) e.error.hidden = name !== "error";
    if (e.content) e.content.hidden = name !== "content";
    if (e.pagination) e.pagination.hidden = name !== "content";
  }

  function showError(error) {
    if (error instanceof ApiRequestError && (error.status === 403 || error.code === "FORBIDDEN")) {
      state("forbidden");
      return;
    }
    state("error");
    if (e.errorMessage) {
      e.errorMessage.textContent = error.message || "No fue posible realizar la consulta.";
    }
    if (e.errorCorrelation) {
      if (error.correlationId) {
        e.errorCorrelation.textContent = `ID de correlación: ${error.correlationId}`;
        e.errorCorrelation.hidden = false;
      } else {
        e.errorCorrelation.hidden = true;
      }
    }
  }

  // ==========================================
  // PRODUCT MODAL EDITOR (CREATE / UPDATE)
  // ==========================================

  function openCreateEditor() {
    if (!canCreate) return;
    productOpeningId += 1;
    activeProductDetailLoadId += 1;
    activeSubmitId += 1;
    submitting = false;
    if (e.save) e.save.disabled = false;
    editingProductId = null;
    editTrigger = e.newProduct;
    resetEditorForm();
    if (e.dialogTitle) e.dialogTitle.textContent = "Nuevo producto";
    if (e.save) e.save.textContent = "Registrar producto";
    showDialog();
  }

  function handleEditAction(event) {
    const button = event.target.closest("button[data-action='edit']");
    if (!button) return;
    const productId = button.getAttribute("data-product-id");
    if (productId) openEditProduct(productId, button);
  }

  async function openEditProduct(productId, triggerElement) {
    if (!canUpdate) return;
    const currentOpeningId = ++productOpeningId;
    const currentDetailLoadId = ++activeProductDetailLoadId;
    const currentSession = sessionEpoch;
    editingProductId = productId;
    editTrigger = triggerElement;
    resetEditorForm();
    if (e.dialogTitle) e.dialogTitle.textContent = "Editar producto";
    if (e.save) {
      e.save.textContent = "Guardar cambios";
      e.save.disabled = false;
    }
    submitting = false;

    let product = productsById.get(productId);
    if (!product) {
      try {
        product = await client.requestJson(`/api/v1/products/${productId}`);
        if (
          currentSession !== sessionEpoch ||
          currentOpeningId !== productOpeningId ||
          currentDetailLoadId !== activeProductDetailLoadId ||
          !canUpdate
        ) {
          return;
        }
      } catch (err) {
        if (
          currentSession !== sessionEpoch ||
          currentOpeningId !== productOpeningId ||
          currentDetailLoadId !== activeProductDetailLoadId
        ) {
          return;
        }
        showNotice("No fue posible cargar el producto para editar.", "danger");
        return;
      }
    }

    if (
      currentSession !== sessionEpoch ||
      currentOpeningId !== productOpeningId ||
      currentDetailLoadId !== activeProductDetailLoadId
    ) {
      return;
    }

    if (e.id) e.id.value = product.id ?? "";
    if (e.sku) e.sku.value = product.sku ?? "";
    if (e.name) e.name.value = product.name ?? "";
    if (e.category) e.category.value = product.category ?? "";
    if (e.type) e.type.value = product.type ?? "";
    if (e.unit) e.unit.value = product.unitOfMeasure ?? "";
    if (e.requiresBatch) e.requiresBatch.checked = Boolean(product.requiresBatch);
    if (e.requiresPrescription) e.requiresPrescription.checked = Boolean(product.requiresPrescription);
    if (e.active) e.active.checked = Boolean(product.active);

    showDialog();
  }

  function resetEditorForm() {
    if (e.editor) e.editor.reset();
    if (e.id) e.id.value = "";
    if (e.active) e.active.checked = true;
    if (e.formError) {
      e.formError.hidden = true;
      e.formError.replaceChildren();
    }
    if (e.validation) {
      e.validation.hidden = true;
      e.validation.textContent = "";
    }
    clearFieldErrors();
  }

  function showDialog() {
    if (e.dialog && typeof e.dialog.showModal === "function") {
      e.dialog.showModal();
    }
    e.sku?.focus({ preventScroll: true });
  }

  function closeEditor({ restoreFocus = false, invalidateSubmit = true } = {}) {
    productOpeningId += 1;
    activeProductDetailLoadId += 1;
    if (invalidateSubmit) {
      activeSubmitId += 1;
      submitting = false;
      if (e.save) e.save.disabled = false;
    }
    if (e.dialog && e.dialog.open) {
      e.dialog.close();
    }
    if (restoreFocus && editTrigger && typeof editTrigger.focus === "function") {
      editTrigger.focus({ preventScroll: true });
    }
    editingProductId = null;
    editTrigger = null;
  }

  async function submitEditor(event) {
    event.preventDefault();
    const isEdit = Boolean(editingProductId);
    if (submitting || (isEdit ? !canUpdate : !canCreate)) return;

    clearFieldErrors();
    if (e.formError) e.formError.hidden = true;
    if (e.validation) e.validation.hidden = true;

    if (!validateForm(isEdit)) return;

    const payload = {
      sku: e.sku.value.trim(),
      name: e.name.value.trim(),
      category: e.category.value.trim(),
      type: e.type.value,
      unitOfMeasure: e.unit.value.trim(),
      requiresBatch: e.requiresBatch.checked,
      requiresPrescription: e.requiresPrescription.checked,
      active: e.active.checked
    };

    const currentSession = sessionEpoch;
    const currentOpeningId = productOpeningId;
    const currentSubmitId = ++activeSubmitId;
    submitting = true;
    if (e.save) e.save.disabled = true;

    try {
      let saved;
      if (isEdit) {
        saved = await client.requestJson(`/api/v1/products/${editingProductId}`, {
          method: "PUT",
          body: JSON.stringify(payload)
        });
      } else {
        saved = await client.requestJson("/api/v1/products", {
          method: "POST",
          body: JSON.stringify(payload)
        });
      }

      if (
        currentSession !== sessionEpoch ||
        currentOpeningId !== productOpeningId ||
        currentSubmitId !== activeSubmitId ||
        !permitted
      ) {
        return;
      }

      submitting = false;
      if (e.save) e.save.disabled = false;
      closeEditor({ restoreFocus: false, invalidateSubmit: false });
      showNotice(
        isEdit
          ? `Producto «${saved?.name ?? payload.name}» actualizado correctamente.`
          : `Producto «${saved?.name ?? payload.name}» registrado correctamente.`,
        "success"
      );
      await search(isEdit ? page : 0, { keepNotice: true });
    } catch (error) {
      if (
        currentSession !== sessionEpoch ||
        currentOpeningId !== productOpeningId ||
        currentSubmitId !== activeSubmitId ||
        !permitted
      ) {
        return;
      }
      handleEditorError(error, isEdit);
    } finally {
      if (currentSession === sessionEpoch && currentOpeningId === productOpeningId && currentSubmitId === activeSubmitId) {
        submitting = false;
        if (e.save) e.save.disabled = false;
      }
    }
  }

  function handleEditorError(error, isEdit) {
    if (e.formError) {
      e.formError.textContent = error?.message
        ? error.message
        : (isEdit ? "No fue posible actualizar el producto." : "No fue posible registrar el producto.");
      e.formError.hidden = false;
    }
    if (error instanceof ApiRequestError) {
      if (error.status === 409 || error.code === "CONFLICT") {
        setFieldError(e.sku, "Este SKU ya está registrado en tu clínica.");
        if (e.sku) e.sku.focus();
      }
      if (error.fieldErrors && Array.isArray(error.fieldErrors)) {
        for (const d of error.fieldErrors) {
          const field = e[d.field];
          if (field) setFieldError(field, d.message);
        }
      }
    }
  }

  function showNotice(message, type = "success") {
    if (e.notice) {
      e.notice.hidden = true;
      e.notice.textContent = "";
    }
    showToast({ variant: type, message, document });
  }

  function setFieldError(input, message) {
    if (!input) return;
    input.classList.add("is-invalid");
    const feedback = input.nextElementSibling;
    if (feedback && feedback.classList.contains("invalid-feedback")) {
      feedback.textContent = message;
    }
  }

  function clearFieldErrors() {
    const inputs = [e.sku, e.name, e.category, e.type, e.unit];
    for (const input of inputs) {
      if (!input) continue;
      input.classList.remove("is-invalid");
    }
  }

  function validateForm(isEdit) {
    let valid = true;
    const invalid = [];

    if (!e.sku?.value.trim()) {
      setFieldError(e.sku, "Ingresa el SKU.");
      invalid.push(e.sku);
      valid = false;
    }
    if (!e.name?.value.trim()) {
      setFieldError(e.name, "Ingresa el nombre del producto.");
      invalid.push(e.name);
      valid = false;
    }
    if (!e.category?.value.trim()) {
      setFieldError(e.category, "Ingresa la categoría.");
      invalid.push(e.category);
      valid = false;
    }
    if (!e.type?.value) {
      setFieldError(e.type, "Selecciona el tipo.");
      invalid.push(e.type);
      valid = false;
    }
    if (!e.unit?.value.trim()) {
      setFieldError(e.unit, "Ingresa la unidad de medida.");
      invalid.push(e.unit);
      valid = false;
    }

    if (valid) return true;

    const verb = isEdit ? "guardar los cambios del producto" : "registrar el producto";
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
    notice: document.querySelector("#product-notice"),

    // Tabs and Subwindows
    inventoryTabs: document.querySelector("#inventory-tabs"),
    tabBranchStocks: document.querySelector("#tab-branch-stocks"),
    tabProductsCatalog: document.querySelector("#tab-products-catalog"),
    tabInventoryMovements: document.querySelector("#tab-inventory-movements"),
    tabInventoryAlerts: document.querySelector("#tab-inventory-alerts"),
    paneBranchStocks: document.querySelector("#pane-branch-stocks"),
    paneProductsCatalog: document.querySelector("#pane-products-catalog"),
    paneInventoryMovements: document.querySelector("#pane-inventory-movements"),
    paneInventoryAlerts: document.querySelector("#pane-inventory-alerts"),
    productsBreadcrumbCurrent: document.querySelector("#products-breadcrumb-current"),
    productsSubtitle: document.querySelector("#products-subtitle"),

    // Contextual Actions
    catalogNewProductButton: document.querySelector("#catalog-new-product-button"),
    movementsNewEntryButton: document.querySelector("#movements-new-entry-button"),
    movementsEmptyRegisterBtn: document.querySelector("#movements-empty-register-btn"),
    adjustStockButton: document.querySelector("#adjust-stock-button"),
    physicalCountButton: document.querySelector("#physical-count-button"),

    // Physical Counts Elements
    physicalCountsResultCount: document.querySelector("#physical-counts-result-count"),
    physicalCountsEmpty: document.querySelector("#physical-counts-empty"),
    physicalCountsContent: document.querySelector("#physical-counts-content"),
    physicalCountsRows: document.querySelector("#physical-counts-table-body"),
    physicalCountDialog: document.querySelector("#physical-count-dialog"),
    physicalCountTitle: document.querySelector("#physical-count-title"),
    physicalCountSubtitle: document.querySelector("#physical-count-subtitle"),
    physicalCountError: document.querySelector("#physical-count-error"),
    physicalCountReadOnlyMeta: document.querySelector("#physical-count-readonly-meta"),
    physicalCountBuilder: document.querySelector("#physical-count-builder"),
    physicalCountBranch: document.querySelector("#physical-count-branch"),
    physicalCountProduct: document.querySelector("#physical-count-product"),
    physicalCountAddProduct: document.querySelector("#physical-count-add-product"),
    physicalCountEmptyRows: document.querySelector("#physical-count-empty-rows"),
    physicalCountTableWrap: document.querySelector("#physical-count-table-wrap"),
    physicalCountActionsCol: document.querySelector("#physical-count-actions-col"),
    physicalCountRowsEl: document.querySelector("#physical-count-rows"),
    physicalCountReviewPanel: document.querySelector("#physical-count-review-panel"),
    physicalCountReviewSummary: document.querySelector("#physical-count-review-summary"),
    physicalCountReasonRequired: document.querySelector("#physical-count-reason-required"),
    physicalCountReason: document.querySelector("#physical-count-reason"),
    cancelPhysicalCountButton: document.querySelector("#cancel-physical-count-button"),
    physicalCountBackButton: document.querySelector("#physical-count-back-button"),
    physicalCountReviewButton: document.querySelector("#physical-count-review-button"),
    physicalCountConfirmButton: document.querySelector("#physical-count-confirm-button"),

    // Movements View Elements
    movementsFilterForm: document.querySelector("#movements-filter-form"),
    movementsBranchFilter: document.querySelector("#movements-branch-filter"),
    movementsProductFilter: document.querySelector("#movements-product-filter"),
    movementsStartDate: document.querySelector("#movements-start-date"),
    movementsEndDate: document.querySelector("#movements-end-date"),
    movementsFilterClear: document.querySelector("#movements-filter-clear"),
    movementsLoading: document.querySelector("#movements-loading"),
    movementsError: document.querySelector("#movements-error"),
    movementsErrorMessage: document.querySelector("#movements-error-message"),
    movementsRetryButton: document.querySelector("#movements-retry-button"),
    movementsResultCount: document.querySelector("#movements-result-count"),
    movementsEmpty: document.querySelector("#movements-empty"),
    movementsContent: document.querySelector("#movements-content"),
    movementsRows: document.querySelector("#movements-table-body"),
    movementsCards: document.querySelector("#movements-cards"),
    movementsPaginationBar: document.querySelector("#movements-pagination-bar"),
    movementsPagination: document.querySelector("#movements-pagination"),
    movementsPreviousPage: document.querySelector("#movements-previous-page"),
    movementsNextPage: document.querySelector("#movements-next-page"),

    // Stock Adjustment Modal Elements
    stockAdjustmentDialog: document.querySelector("#stock-adjustment-dialog"),
    stockAdjustmentForm: document.querySelector("#stock-adjustment-form"),
    stockAdjustmentFormError: document.querySelector("#stock-adjustment-form-error"),
    stockAdjustmentBranch: document.querySelector("#stock-adjustment-branch"),
    stockAdjustmentProduct: document.querySelector("#stock-adjustment-product"),
    stockAdjustmentBatchGroup: document.querySelector("#stock-adjustment-batch-group"),
    stockAdjustmentBatch: document.querySelector("#stock-adjustment-batch"),
    stockAdjustmentDirection: document.querySelector("#stock-adjustment-direction"),
    stockAdjustmentQuantity: document.querySelector("#stock-adjustment-quantity"),
    stockAdjustmentQuantityFeedback: document.querySelector("#stock-adjustment-quantity-feedback"),
    stockAdjustmentBalanceHint: document.querySelector("#stock-adjustment-balance-hint"),
    stockAdjustmentBalanceContent: document.querySelector("#stock-adjustment-balance-content"),
    stockAdjustmentBalanceScope: document.querySelector("#stock-adjustment-balance-scope"),
    stockAdjustmentCurrentBalance: document.querySelector("#stock-adjustment-current-balance"),
    stockAdjustmentProjectedBalance: document.querySelector("#stock-adjustment-projected-balance"),
    stockAdjustmentReason: document.querySelector("#stock-adjustment-reason"),
    cancelStockAdjustmentButton: document.querySelector("#cancel-stock-adjustment-button"),
    saveStockAdjustmentButton: document.querySelector("#save-stock-adjustment-button"),

    // Alerts View Elements
    alertsBranchFilter: document.querySelector("#alerts-view-branch-filter"),
    alertsFilterChips: document.querySelector("#alerts-filter-chips"),
    alertsKpiCritical: document.querySelector("#alerts-kpi-critical"),
    alertsKpiLow: document.querySelector("#alerts-kpi-low"),
    alertsKpiNearExpiry: document.querySelector("#alerts-kpi-near-expiry"),
    alertsKpiExpired: document.querySelector("#alerts-kpi-expired"),
    alertsTableTitle: document.querySelector("#alerts-view-table-title"),
    alertsResultCount: document.querySelector("#alerts-view-result-count"),
    alertsPending: document.querySelector("#alerts-view-pending"),
    alertsLoading: document.querySelector("#alerts-view-loading"),
    alertsRetry: document.querySelector("#alerts-view-retry"),
    alertsEmpty: document.querySelector("#alerts-view-empty"),
    alertsContent: document.querySelector("#alerts-view-content"),
    alertsSortButtons: document.querySelectorAll("#pane-inventory-alerts [data-alert-sort]"),
    alertsPagination: document.querySelector("#alerts-view-pagination"),
    alertsPageStatus: document.querySelector("#alerts-view-page-status"),
    alertsPrevious: document.querySelector("#alerts-view-previous-page"),
    alertsNext: document.querySelector("#alerts-view-next-page"),
    alertsRows: document.querySelector("#alerts-view-table-body"),
    alertsCards: document.querySelector("#alerts-view-cards"),

    // Branch Stocks (HU-028)
    stockForm: document.querySelector("#stock-search-form"),
    stockBranchFilter: document.querySelector("#stock-branch-filter"),
    stockSearchQuery: document.querySelector("#stock-search-query"),
    stockStatusFilter: document.querySelector("#stock-status-filter"),
    stockSearchSubmit: document.querySelector("#stock-search-submit"),
    clearStockFilters: document.querySelector("#clear-stock-filters"),
    stocksSummary: document.querySelector("#stocks-summary"),
    stocksStatusChart: document.querySelector("#stocks-status-chart"),
    stocksBarScopeNote: document.querySelector("#stocks-bar-scope-note"),
    stocksViewTableBtn: document.querySelector("#stocks-view-table-btn"),
    stocksViewWarehouseBtn: document.querySelector("#stocks-view-warehouse-btn"),
    stocksTableWrap: document.querySelector("#stocks-table-wrap"),
    stocksCards: document.querySelector("#stocks-cards"),
    stocksWarehouseView: document.querySelector("#stocks-warehouse-view"),
    stocksWarehousePageNote: document.querySelector("#stocks-warehouse-page-note"),
    stocksWarehouseShelves: document.querySelector("#stocks-warehouse-shelves"),
    warehouseProductDialog: document.querySelector("#warehouse-product-dialog"),
    warehouseProductIcon: document.querySelector("#warehouse-product-icon"),
    warehouseProductTitle: document.querySelector("#warehouse-product-title"),
    warehouseProductSubtitle: document.querySelector("#warehouse-product-subtitle"),
    warehouseProductSummary: document.querySelector("#warehouse-product-summary"),
    warehouseProductBatches: document.querySelector("#warehouse-product-batches"),
    closeWarehouseProductBtn: document.querySelector("#close-warehouse-product-button"),
    stockKpiTotal: document.querySelector("#stock-kpi-total"),
    stockKpiNormal: document.querySelector("#stock-kpi-normal"),
    stockKpiLow: document.querySelector("#stock-kpi-low"),
    stockKpiCritical: document.querySelector("#stock-kpi-critical"),
    stockKpiOut: document.querySelector("#stock-kpi-out"),
    stockKpiWithout: document.querySelector("#stock-kpi-without"),
    stockKpiNearExpiry: document.querySelector("#stock-kpi-near-expiry"),
    stockKpiExpired: document.querySelector("#stock-kpi-expired"),
    stockKpiNearExpirySubtext: document.querySelector("#stock-kpi-near-expiry-subtext"),
    stocksInitial: document.querySelector("#stocks-initial"),
    stocksForbidden: document.querySelector("#stocks-forbidden"),
    stocksLoading: document.querySelector("#stocks-loading"),
    stocksEmpty: document.querySelector("#stocks-empty"),
    stocksError: document.querySelector("#stocks-error"),
    stocksErrorMessage: document.querySelector("#stocks-error-message"),
    stocksErrorCorrelation: document.querySelector("#stocks-error-correlation"),
    retryStocks: document.querySelector("#retry-stocks"),
    stocksContent: document.querySelector("#stocks-content"),
    stocksResultCount: document.querySelector("#stocks-result-count"),
    stocksRows: document.querySelector("#stocks-table-body"),
    stocksCards: document.querySelector("#stocks-cards"),
    stocksPagination: document.querySelector("#stocks-pagination"),
    stockSortButtons: Array.from(document.querySelectorAll("#pane-branch-stocks [data-stock-sort]")),
    stockPageStatus: document.querySelector("#stocks-page-status"),
    stockPrevious: document.querySelector("#stocks-previous-page"),
    stockNext: document.querySelector("#stocks-next-page"),
    stocksEmptyClear: document.querySelector("#stocks-empty-clear"),
    stockAlertsPanel: document.querySelector("#inventory-alerts-panel"),
    stockAlertsCriticalCount: document.querySelector("#stock-alerts-critical-count"),
    stockAlertsNearExpiryCount: document.querySelector("#stock-alerts-near-expiry-count"),
    stockAlertsExpiredCount: document.querySelector("#stock-alerts-expired-count"),
    stockAlertsNearExpiryBatches: document.querySelector("#stock-alerts-near-expiry-batches"),
    stockAlertsExpiredBatches: document.querySelector("#stock-alerts-expired-batches"),
    stockAlertsEmptyBox: document.querySelector("#stock-alerts-empty-box"),
    stockAlertsActiveBox: document.querySelector("#stock-alerts-active-box"),
    stockAlertsUnavailableBox: document.querySelector("#stock-alerts-unavailable-box"),
    stockAlertsUnavailableTitle: document.querySelector("#stock-alerts-unavailable-title"),
    stockAlertsUnavailableText: document.querySelector("#stock-alerts-unavailable-text"),
    alertFilterCritical: document.querySelector("#alert-filter-critical"),
    alertFilterLow: document.querySelector("#alert-filter-low"),
    alertFilterOut: document.querySelector("#alert-filter-out"),
    alertFilterNearExpiry: document.querySelector("#alert-filter-near-expiry"),
    alertFilterExpired: document.querySelector("#alert-filter-expired"),

    // Stock Entry (HU-029)
    newStockEntryButton: document.querySelector("#new-stock-entry-button"),
    stockEntryDialog: document.querySelector("#stock-entry-dialog"),
    stockEntryTitle: document.querySelector("#stock-entry-title"),
    stockEntryForm: document.querySelector("#stock-entry-form"),
    stockEntryFormError: document.querySelector("#stock-entry-form-error"),
    stockEntryBranch: document.querySelector("#stock-entry-branch"),
    stockEntryProduct: document.querySelector("#stock-entry-product"),
    stockEntryProductSearch: document.querySelector("#stock-entry-product-search"),
    stockEntryProductSearchBtn: document.querySelector("#stock-entry-product-search-btn"),
    stockEntryProductPrevBtn: document.querySelector("#stock-entry-product-prev-btn"),
    stockEntryProductNextBtn: document.querySelector("#stock-entry-product-next-btn"),
    stockEntryProductPageInfo: document.querySelector("#stock-entry-product-page-info"),
    stockEntryProductStatus: document.querySelector("#stock-entry-product-status"),
    stockEntryProductError: document.querySelector("#stock-entry-product-error"),
    stockEntryProductErrorText: document.querySelector("#stock-entry-product-error-text"),
    stockEntryProductRetryBtn: document.querySelector("#stock-entry-product-retry-btn"),
    stockEntryQuantity: document.querySelector("#stock-entry-quantity"),
    stockEntryUnitAddon: document.querySelector("#stock-entry-unit-addon"),
    stockEntryBatchSection: document.querySelector("#stock-entry-batch-section"),
    stockEntryBatchNumber: document.querySelector("#stock-entry-batch-number"),
    stockEntryExpiration: document.querySelector("#stock-entry-expiration"),
    stockEntryNotes: document.querySelector("#stock-entry-notes"),
    cancelStockEntryButton: document.querySelector("#cancel-stock-entry-button"),
    saveStockEntryButton: document.querySelector("#save-stock-entry-button"),

    // Products Catalog (HU-027)
    form: document.querySelector("#product-search-form"),
    searchQuery: document.querySelector("#product-search-query"),
    typeFilter: document.querySelector("#product-type-filter"),
    activeFilter: document.querySelector("#product-active-filter"),
    catalogSortButtons: document.querySelectorAll("#pane-products-catalog [data-catalog-sort]"),
    clear: document.querySelector("#clear-product-filters"),
    productsEmptyClear: document.querySelector("#products-empty-clear"),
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
