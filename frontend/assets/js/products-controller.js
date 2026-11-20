import { ApiRequestError } from "./api-client.js";

const PRODUCT_READ = "PRODUCT_READ";
const PRODUCT_CREATE = "PRODUCT_CREATE";
const PRODUCT_UPDATE = "PRODUCT_UPDATE";
const INVENTORY_READ = "INVENTORY_READ";
const INVENTORY_ENTRY = "INVENTORY_ENTRY";

export function createProductsController({ document, client }) {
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
  let loading = false;
  let sessionEpoch = 0;
  let activeSearchId = 0;
  let activeSubmitId = 0;
  let submitting = false;
  let editingProductId = null;
  let editTrigger = null;
  const productsById = new Map();

  // Branch Stocks state (HU-028)
  let stockPage = 0;
  let stockTotalPages = 0;
  let stockLoading = false;
  let branchLoading = false;
  let branchesLoaded = false;
  let cachedBranches = [];
  let cachedActiveProducts = [];
  let activeStockSearchId = 0;
  let activeEntrySubmitId = 0;
  let activeProductsLoadId = 0;
  let currentActiveTab = "branch-stocks"; // "branch-stocks" | "products-catalog"
  let entrySubmitting = false;

  // Stock Entry Products state (HU-029 / F03)
  let stockEntryProductQuery = "";
  let stockEntryProductPage = 0;
  const stockEntryProductPageSize = 20;
  let stockEntryProductTotalPages = 1;
  let stockEntryProductTotalElements = 0;
  let selectedStockEntryProduct = null;

  // Event Listeners - Navigation & Tabs
  e.open?.addEventListener("click", open);
  e.back?.addEventListener("click", home);
  e.tabBranchStocks?.addEventListener("click", () => switchTab("branch-stocks"));
  e.tabProductsCatalog?.addEventListener("click", () => switchTab("products-catalog"));
  e.tabBranchStocks?.addEventListener("keydown", handleTabKeydown);
  e.tabProductsCatalog?.addEventListener("keydown", handleTabKeydown);
  e.tabBranchStocks?.addEventListener("blur", handleTabBlur);
  e.tabProductsCatalog?.addEventListener("blur", handleTabBlur);
  e.inventoryTabs?.addEventListener("focusout", handleTablistFocusout);
  syncInitialTabState();

  // Event Listeners - Products Catalog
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

  // Event Listeners - Branch Stocks (HU-028)
  e.stockForm?.addEventListener("submit", submitStockSearch);
  e.stockBranchFilter?.addEventListener("change", () => searchStocks(0));
  e.stockStatusFilter?.addEventListener("change", () => searchStocks(0));
  e.clearStockFilters?.addEventListener("click", clearStockSearch);
  e.retryStocks?.addEventListener("click", handleRetryStocks);
  e.stockPrevious?.addEventListener("click", () => searchStocks(stockPage - 1));
  e.stockNext?.addEventListener("click", () => searchStocks(stockPage + 1));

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
    openWithBranchAndStatus
  });

  function sessionReady(identity) {
    sessionEpoch += 1;
    activeSearchId += 1;
    activeSubmitId += 1;
    activeStockSearchId += 1;
    activeEntrySubmitId += 1;
    activeProductsLoadId += 1;
    loading = false;
    stockLoading = false;
    branchLoading = false;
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

    if (hasInventoryRead && e.paneBranchStocks) {
      currentActiveTab = "branch-stocks";
    } else if (hasProductRead) {
      currentActiveTab = "products-catalog";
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
    activeStockSearchId += 1;
    activeEntrySubmitId += 1;
    activeProductsLoadId += 1;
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
    stockLoading = false;
    branchLoading = false;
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
    if (e.stocksSummary) e.stocksSummary.hidden = true;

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
    syncInitialTabState();
  }

  function isTabAuthorized(tabId) {
    if (tabId === "branch-stocks") return hasInventoryRead;
    if (tabId === "products-catalog") return hasProductRead;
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
    return list;
  }

  function focusNavigableTab(target) {
    if (!target || !target.element) return;
    const allTabs = [e.tabBranchStocks, e.tabProductsCatalog].filter(Boolean);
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

    const currentTabId = event.currentTarget?.id === "tab-branch-stocks" ? "branch-stocks" : "products-catalog";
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
      if (activeEl !== e.tabBranchStocks && activeEl !== e.tabProductsCatalog) {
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
    if (e.tabBranchStocks) {
      e.tabBranchStocks.setAttribute("tabindex", isStocks ? "0" : "-1");
      e.tabBranchStocks.tabIndex = isStocks ? 0 : -1;
    }
    if (e.tabProductsCatalog) {
      e.tabProductsCatalog.setAttribute("tabindex", isCatalog ? "0" : "-1");
      e.tabProductsCatalog.tabIndex = isCatalog ? 0 : -1;
    }
  }

  function syncTabAttributes() {
    const isStocks = currentActiveTab === "branch-stocks" && hasInventoryRead;
    const isCatalog = currentActiveTab === "products-catalog" && hasProductRead;

    if (e.inventoryTabs && !e.inventoryTabs.getAttribute("aria-label")) {
      e.inventoryTabs.setAttribute("role", "tablist");
      e.inventoryTabs.setAttribute("aria-label", "Pestañas de inventario");
    }

    if (e.tabBranchStocks) {
      e.tabBranchStocks.setAttribute("role", "tab");
      e.tabBranchStocks.setAttribute("aria-controls", "pane-branch-stocks");
      e.tabBranchStocks.setAttribute("aria-selected", isStocks ? "true" : "false");
      e.tabBranchStocks.setAttribute("tabindex", isStocks ? "0" : "-1");
      e.tabBranchStocks.tabIndex = isStocks ? 0 : -1;
      if (isStocks) {
        e.tabBranchStocks.classList.add("active");
      } else {
        e.tabBranchStocks.classList.remove("active");
      }
    }

    if (e.tabProductsCatalog) {
      e.tabProductsCatalog.setAttribute("role", "tab");
      e.tabProductsCatalog.setAttribute("aria-controls", "pane-products-catalog");
      e.tabProductsCatalog.setAttribute("aria-selected", isCatalog ? "true" : "false");
      e.tabProductsCatalog.setAttribute("tabindex", isCatalog ? "0" : "-1");
      e.tabProductsCatalog.tabIndex = isCatalog ? 0 : -1;
      if (isCatalog) {
        e.tabProductsCatalog.classList.add("active");
      } else {
        e.tabProductsCatalog.classList.remove("active");
      }
    }

    if (e.paneBranchStocks) {
      e.paneBranchStocks.setAttribute("role", "tabpanel");
      e.paneBranchStocks.setAttribute("aria-labelledby", "tab-branch-stocks");
      e.paneBranchStocks.hidden = !isStocks;
      if (isStocks) {
        e.paneBranchStocks.removeAttribute("hidden");
        e.paneBranchStocks.setAttribute("tabindex", "0");
        e.paneBranchStocks.tabIndex = 0;
        e.paneBranchStocks.classList.add("show", "active");
      } else {
        e.paneBranchStocks.setAttribute("hidden", "true");
        e.paneBranchStocks.setAttribute("tabindex", "-1");
        e.paneBranchStocks.tabIndex = -1;
        e.paneBranchStocks.classList.remove("show", "active");
      }
    }

    if (e.paneProductsCatalog) {
      e.paneProductsCatalog.setAttribute("role", "tabpanel");
      e.paneProductsCatalog.setAttribute("aria-labelledby", "tab-products-catalog");
      e.paneProductsCatalog.hidden = !isCatalog;
      if (isCatalog) {
        e.paneProductsCatalog.removeAttribute("hidden");
        e.paneProductsCatalog.setAttribute("tabindex", "0");
        e.paneProductsCatalog.tabIndex = 0;
        e.paneProductsCatalog.classList.add("show", "active");
      } else {
        e.paneProductsCatalog.setAttribute("hidden", "true");
        e.paneProductsCatalog.setAttribute("tabindex", "-1");
        e.paneProductsCatalog.tabIndex = -1;
        e.paneProductsCatalog.classList.remove("show", "active");
      }
    }
  }

  function switchTab(targetTab) {
    if (!isTabAuthorized(targetTab)) return;

    currentActiveTab = targetTab;
    syncTabAttributes();

    if (targetTab === "branch-stocks" && e.paneBranchStocks) {
      if (e.newProduct) e.newProduct.hidden = true;
      if (!branchesLoaded && !branchLoading && hasInventoryRead) {
        loadBranches();
      }
    } else if (targetTab === "products-catalog") {
      if (e.newProduct) e.newProduct.hidden = !canCreate;
      if (hasProductRead && page === 0 && (!e.rows || e.rows.children.length === 0)) {
        search(0);
      }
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

  // ==========================================
  // BRANCH STOCKS (HU-028)
  // ==========================================

  async function loadBranches() {
    if (!hasInventoryRead || branchLoading) return;
    const currentSession = sessionEpoch;
    branchLoading = true;
    stockState("loading");

    try {
      const branches = await client.requestJson("/api/v1/inventory/branches");
      if (currentSession !== sessionEpoch || !hasInventoryRead) return;

      branchesLoaded = true;
      branchLoading = false;
      cachedBranches = branches;
      if (e.stockBranchFilter) {
        e.stockBranchFilter.innerHTML = '<option value="">Selecciona una sucursal…</option>';
        for (const branch of branches) {
          const opt = document.createElement("option");
          opt.value = branch.id;
          opt.textContent = branch.name;
          e.stockBranchFilter.appendChild(opt);
        }

        if (branches.length > 0) {
          e.stockBranchFilter.value = branches[0].id;
          searchStocks(0);
        } else {
          stockState("empty");
        }
      }
    } catch (error) {
      branchLoading = false;
      if (currentSession !== sessionEpoch) return;
      showStockError(error);
    }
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

  function clearStockSearch() {
    if (e.stockSearchQuery) e.stockSearchQuery.value = "";
    if (e.stockStatusFilter) e.stockStatusFilter.value = "";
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

    stockLoading = true;
    stockState("loading");

    const params = new URLSearchParams();
    params.set("branchId", branchId);
    if (requestedQuery) params.set("query", requestedQuery);
    if (requestedStatus) params.set("status", requestedStatus);
    params.set("page", String(Math.max(0, targetPage)));
    params.set("size", "20");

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

      stockPage = response.page ?? 0;
      stockTotalPages = response.totalPages ?? 0;
      renderStocks(response);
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

  function renderStocks(response) {
    const items = response.content ?? [];
    const summary = response.summary;

    // Render KPI Summary
    if (summary && e.stocksSummary) {
      e.stocksSummary.hidden = false;
      if (e.stockKpiTotal) e.stockKpiTotal.textContent = String(summary.totalProducts ?? 0);
      if (e.stockKpiNormal) e.stockKpiNormal.textContent = String(summary.normalStock ?? 0);
      if (e.stockKpiLow) e.stockKpiLow.textContent = String(summary.lowStockProducts ?? summary.lowStock ?? 0);
      if (e.stockKpiCritical) e.stockKpiCritical.textContent = String(summary.criticalStockProducts ?? summary.criticalStock ?? 0);
      if (e.stockKpiOut) e.stockKpiOut.textContent = String(summary.outOfStockProducts ?? summary.outOfStock ?? 0);
      if (e.stockKpiWithout) e.stockKpiWithout.textContent = String(summary.withoutInventory ?? 0);
      if (e.stockKpiNearExpiry) e.stockKpiNearExpiry.textContent = String(summary.nearExpiryBatches ?? summary.nearExpiry ?? 0);
      if (e.stockKpiExpired) e.stockKpiExpired.textContent = String(summary.expiredBatches ?? summary.expired ?? 0);
    }

    if (items.length === 0) {
      stockState("empty");
      return;
    }

    stockState("content");

    if (e.stocksBranchHeading && e.stockBranchFilter) {
      const selectedOption = e.stockBranchFilter.options[e.stockBranchFilter.selectedIndex];
      const branchName = selectedOption ? selectedOption.textContent : "la sucursal";
      e.stocksBranchHeading.textContent = `Existencias en ${branchName}`;
    }

    if (e.stocksResultCount) {
      const total = response.totalElements ?? items.length;
      e.stocksResultCount.textContent = `${total} ${total === 1 ? "producto" : "productos"}`;
    }

    // Render desktop table rows
    if (e.stocksRows) {
      e.stocksRows.replaceChildren();
      for (const item of items) {
        const tr = document.createElement("tr");

        const stockDisplay = formatStockQuantity(item);
        const minStockDisplay = formatMinStockQuantity(item);
        const expDisplay = formatExpiration(item);
        const stockBadge = formatStockStatusBadge(item.stockStatus);
        const expBadge = formatExpirationBadge(item.expirationStatus, item);

        tr.innerHTML = `
          <td>
            <div class="fw-semibold">${escapeHtml(item.name)}</div>
            <div class="small text-secondary font-monospace">${escapeHtml(item.sku)}</div>
          </td>
          <td>
            <div>${escapeHtml(item.category)}</div>
            ${renderTypeBadge(item.type)}
          </td>
          <td>${stockDisplay}</td>
          <td>${minStockDisplay}</td>
          <td>${expDisplay}</td>
          <td>${stockBadge}</td>
          <td>${expBadge}</td>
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
            <span class="badge bg-light text-secondary border">${escapeHtml(item.category)}</span>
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
  }

  function formatStockQuantity(item) {
    if (!item.hasInventoryRecord) {
      return '<span class="text-muted fst-italic">Sin existencias registradas</span>';
    }
    const val = item.currentStock != null ? Number(item.currentStock).toFixed(2) : "0.00";
    if (item.currentStock <= 0) {
      return `<span class="fw-bold text-secondary">${val} ${escapeHtml(item.unitOfMeasure)}</span>`;
    }
    if (item.stockStatus === "CRITICO") {
      return `<span class="fw-bold text-danger">${val} ${escapeHtml(item.unitOfMeasure)}</span>`;
    }
    if (item.stockStatus === "BAJO") {
      return `<span class="fw-bold text-warning">${val} ${escapeHtml(item.unitOfMeasure)}</span>`;
    }
    return `<span class="fw-semibold text-dark">${val} ${escapeHtml(item.unitOfMeasure)}</span>`;
  }

  function formatMinStockQuantity(item) {
    if (!item.hasInventoryRecord || item.minimumStock == null) {
      return '<span class="text-muted">—</span>';
    }
    return `<span>${Number(item.minimumStock).toFixed(2)} ${escapeHtml(item.unitOfMeasure)}</span>`;
  }

  function formatExpiration(item) {
    if (!item.requiresBatch) {
      return '<span class="text-muted">No aplica</span>';
    }
    if (!item.applicableExpirationDate) {
      return '<span class="text-muted fst-italic">Sin lotes activos</span>';
    }
    return `<span class="font-monospace">${escapeHtml(item.applicableExpirationDate)}</span>`;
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

  function stockState(name) {
    if (e.stocksInitial) e.stocksInitial.hidden = name !== "initial";
    if (e.stocksForbidden) e.stocksForbidden.hidden = name !== "forbidden";
    if (e.stocksLoading) e.stocksLoading.hidden = name !== "loading";
    if (e.stocksEmpty) e.stocksEmpty.hidden = name !== "empty";
    if (e.stocksError) e.stocksError.hidden = name !== "error";
    if (e.stocksContent) e.stocksContent.hidden = name !== "content";
    if (e.stocksPagination) e.stocksPagination.hidden = name !== "content";
  }

  function showStockError(error) {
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

  async function loadActiveProductsForEntry(query = stockEntryProductQuery, page = stockEntryProductPage) {
    const currentSession = sessionEpoch;
    const currentLoadId = ++activeProductsLoadId;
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

  function openStockEntryModal() {
    if (!canRegisterEntry) return;
    resetStockEntryStateAndUI();
    populateStockEntryBranches();
    if (e.stockEntryDialog) {
      if (typeof e.stockEntryDialog.showModal === "function") {
        e.stockEntryDialog.showModal();
      } else {
        e.stockEntryDialog.setAttribute("open", "");
      }
    }
    loadActiveProductsForEntry("", 0);
  }

  function closeStockEntryDialog({ invalidateSubmit = true } = {}) {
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
      const foundInCache = cachedActiveProducts.find((p) => p.id === val);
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

    const requiresBatch = selectedOpt?.dataset?.requiresBatch === "true";
    const unit = selectedOpt?.dataset?.unit || "Unidad";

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
    const requiresBatch = selectedOpt?.dataset?.requiresBatch === "true";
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
    entrySubmitting = true;
    if (e.saveStockEntryButton) e.saveStockEntryButton.disabled = true;

    try {
      const response = await client.requestJson("/api/v1/inventory/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      if (currentSession !== sessionEpoch || currentSubmitId !== activeEntrySubmitId || !canRegisterEntry) return;

      closeStockEntryDialog({ invalidateSubmit: false });

      // Show success notification
      if (e.notice) {
        const prodName = response.productName || selectedOpt?.dataset?.name || "producto";
        const unit = selectedOpt?.dataset?.unit || "Unidad";
        e.notice.textContent = `Entrada registrada exitosamente: ${response.quantity} ${unit} de ${prodName}.`;
        e.notice.hidden = false;
      }

      // Update branch stocks view
      if (e.stockBranchFilter && e.stockBranchFilter.value !== branchId) {
        e.stockBranchFilter.value = branchId;
      }
      searchStocks(0);
    } catch (error) {
      if (currentSession !== sessionEpoch || currentSubmitId !== activeEntrySubmitId || !canRegisterEntry) return;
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
  // PRODUCTS CATALOG (HU-027)
  // ==========================================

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
    if (!hasProductRead) return;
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
          <td><span class="badge bg-light text-dark border font-monospace">${escapeHtml(item.sku)}</span></td>
          <td>
            <strong>${escapeHtml(item.name)}</strong>
          </td>
          <td>${escapeHtml(item.category)}</td>
          <td>${renderTypeBadge(item.type)}</td>
          <td>${escapeHtml(item.unitOfMeasure)}</td>
          <td>
            ${renderControlBadges(item)}
          </td>
          <td>
            ${item.active
              ? '<span class="badge bg-success-subtle text-success">Activo</span>'
              : '<span class="badge bg-danger-subtle text-danger">Inactivo</span>'}
          </td>
          <td class="text-end">
            ${canEditThis ? `<button class="btn btn-sm btn-outline-primary" type="button" data-action="edit" data-product-id="${item.id}">Editar</button>` : ""}
          </td>
        `;
        e.rows.appendChild(tr);
      }
    }

    if (e.cards) {
      e.cards.replaceChildren();
      for (const item of items) {
        const card = document.createElement("div");
        card.className = "card border p-3 bg-white";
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
            ${canEditThis ? `<button class="btn btn-sm btn-outline-primary" type="button" data-action="edit" data-product-id="${item.id}">Editar</button>` : ""}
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
      badges.push('<span class="badge bg-secondary-subtle text-secondary me-1">Lote</span>');
    }
    if (product.requiresPrescription) {
      badges.push('<span class="badge bg-warning-subtle text-warning-emphasis">Receta</span>');
    }
    if (badges.length === 0) {
      badges.push('<span class="text-muted small">—</span>');
    }
    return badges.join("");
  }

  function renderTypeBadge(type) {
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
    editingProductId = null;
    editTrigger = e.newProduct;
    resetEditorForm();
    if (e.dialogTitle) e.dialogTitle.textContent = "Nuevo producto";
    if (e.save) e.save.textContent = "Guardar";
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
    editingProductId = productId;
    editTrigger = triggerElement;
    resetEditorForm();
    if (e.dialogTitle) e.dialogTitle.textContent = "Editar producto";
    if (e.save) e.save.textContent = "Guardar";

    let product = productsById.get(productId);
    if (!product) {
      try {
        product = await client.requestJson(`/api/v1/products/${productId}`);
      } catch (err) {
        showNotice("No fue posible cargar el producto para editar.", "danger");
        return;
      }
    }

    if (e.id) e.id.value = product.id;
    if (e.sku) e.sku.value = product.sku;
    if (e.name) e.name.value = product.name;
    if (e.category) e.category.value = product.category;
    if (e.type) e.type.value = product.type;
    if (e.unit) e.unit.value = product.unitOfMeasure;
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

  function closeEditor({ restoreFocus = false } = {}) {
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

      if (currentSession !== sessionEpoch || currentSubmitId !== activeSubmitId || !permitted) return;

      closeEditor({ restoreFocus: false });
      if (e.notice) {
        e.notice.textContent = isEdit
          ? `Producto «${saved?.name ?? payload.name}» actualizado correctamente.`
          : `Producto «${saved?.name ?? payload.name}» registrado correctamente.`;
        e.notice.hidden = false;
        e.notice.focus?.({ preventScroll: true });
      }
      await search(isEdit ? page : 0, { keepNotice: true });
    } catch (error) {
      if (currentSession !== sessionEpoch || currentSubmitId !== activeSubmitId || !permitted) return;
      handleEditorError(error, isEdit);
    } finally {
      if (currentSession === sessionEpoch && currentSubmitId === activeSubmitId) {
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
    if (!e.notice) return;
    e.notice.className = `alert alert-${type} mt-3`;
    e.notice.textContent = message;
    e.notice.hidden = false;
    e.notice.focus?.({ preventScroll: true });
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

    // Tabs
    inventoryTabs: document.querySelector("#inventory-tabs"),
    tabBranchStocks: document.querySelector("#tab-branch-stocks"),
    tabProductsCatalog: document.querySelector("#tab-products-catalog"),
    paneBranchStocks: document.querySelector("#pane-branch-stocks"),
    paneProductsCatalog: document.querySelector("#pane-products-catalog"),

    // Branch Stocks (HU-028)
    stockForm: document.querySelector("#stock-search-form"),
    stockBranchFilter: document.querySelector("#stock-branch-filter"),
    stockSearchQuery: document.querySelector("#stock-search-query"),
    stockStatusFilter: document.querySelector("#stock-status-filter"),
    stockSearchSubmit: document.querySelector("#stock-search-submit"),
    clearStockFilters: document.querySelector("#clear-stock-filters"),
    stocksSummary: document.querySelector("#stocks-summary"),
    stockKpiTotal: document.querySelector("#stock-kpi-total"),
    stockKpiNormal: document.querySelector("#stock-kpi-normal"),
    stockKpiLow: document.querySelector("#stock-kpi-low"),
    stockKpiCritical: document.querySelector("#stock-kpi-critical"),
    stockKpiOut: document.querySelector("#stock-kpi-out"),
    stockKpiWithout: document.querySelector("#stock-kpi-without"),
    stockKpiNearExpiry: document.querySelector("#stock-kpi-near-expiry"),
    stockKpiExpired: document.querySelector("#stock-kpi-expired"),
    stocksInitial: document.querySelector("#stocks-initial"),
    stocksForbidden: document.querySelector("#stocks-forbidden"),
    stocksLoading: document.querySelector("#stocks-loading"),
    stocksEmpty: document.querySelector("#stocks-empty"),
    stocksError: document.querySelector("#stocks-error"),
    stocksErrorMessage: document.querySelector("#stocks-error-message"),
    stocksErrorCorrelation: document.querySelector("#stocks-error-correlation"),
    retryStocks: document.querySelector("#retry-stocks"),
    stocksContent: document.querySelector("#stocks-content"),
    stocksBranchHeading: document.querySelector("#stocks-branch-heading"),
    stocksResultCount: document.querySelector("#stocks-result-count"),
    stocksRows: document.querySelector("#stocks-table-body"),
    stocksCards: document.querySelector("#stocks-cards"),
    stocksPagination: document.querySelector("#stocks-pagination"),
    stockPageStatus: document.querySelector("#stocks-page-status"),
    stockPrevious: document.querySelector("#stocks-previous-page"),
    stockNext: document.querySelector("#stocks-next-page"),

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
