/* ==========================================================================
   PetCare Enterprise — Controles Desplegables Accesibles y Reutilizables
   ========================================================================== */

const CHEVRON_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
const CHECK_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;
const CALENDAR_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`;
const CLOCK_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;
const SEARCH_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`;
const PREV_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>`;
const NEXT_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>`;

const WEEKDAYS_SHORT = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];
const MONTH_FORMAT = new Intl.DateTimeFormat("es-PE", { month: "long", year: "numeric" });

let activePortal = null;
const controlSyncMap = new WeakMap();
const remoteSearchMap = new WeakMap();
const optionMetaMap = new WeakMap();
let valueHooksInstalled = false;

export function registerRemoteSelectSearch(select, searchFn) {
  if (!select || typeof searchFn !== "function") return;
  remoteSearchMap.set(select, searchFn);
  select.dataset.searchable = "true";
  select.dataset.remoteSearch = "true";
  if (select.isConnected && select.classList.contains("form-select") && select.dataset.pcEnhanced !== "true") {
    enhanceSelect(select);
  }
}

function installValuePropertyHooks() {
  if (valueHooksInstalled || typeof HTMLSelectElement === "undefined" || typeof HTMLInputElement === "undefined") {
    return;
  }
  valueHooksInstalled = true;

  for (const Proto of [HTMLSelectElement.prototype, HTMLInputElement.prototype]) {
    const desc = Object.getOwnPropertyDescriptor(Proto, "value");
    if (!desc || !desc.configurable || !desc.set || !desc.get) continue;
    Object.defineProperty(Proto, "value", {
      configurable: true,
      enumerable: desc.enumerable,
      get() {
        return desc.get.call(this);
      },
      set(val) {
        desc.set.call(this, val);
        const syncFn = controlSyncMap.get(this);
        if (typeof syncFn === "function") syncFn();
      }
    });
  }
}

function closeActivePortal(restoreFocus = false) {
  if (!activePortal) return;
  const { portal, trigger, focusTarget, cleanup } = activePortal;
  activePortal = null;
  cleanup?.();
  portal.remove();
  trigger.setAttribute("aria-expanded", "false");
  const target = focusTarget || trigger;
  if (restoreFocus && target.isConnected) {
    target.focus({ preventScroll: true });
  }
}

function positionPortal(portal, trigger, minWidth = 180) {
  const rect = trigger.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(Math.max(rect.width, minWidth), vw - 16);

  portal.style.width = `${width}px`;
  portal.style.left = `${Math.max(8, Math.min(rect.left, vw - width - 8))}px`;

  const portalHeight = portal.offsetHeight || 260;
  const spaceBelow = vh - rect.bottom - 8;
  const spaceAbove = rect.top - 8;

  if (spaceBelow < portalHeight && spaceAbove > spaceBelow) {
    portal.classList.add("is-above");
    portal.style.top = `${Math.max(8, rect.top - portalHeight - 4)}px`;
  } else {
    portal.classList.remove("is-above");
    portal.style.top = `${Math.min(vh - portalHeight - 8, rect.bottom + 4)}px`;
  }
}

function mountPortal(portal, trigger, minWidth, options = {}) {
  const { anchor = trigger, onClose = null } = options;
  closeActivePortal(false);
  const host = trigger.closest("dialog[open]") || document.body;
  host.append(portal);
  trigger.setAttribute("aria-expanded", "true");
  positionPortal(portal, anchor, minWidth);

  const onOutsidePointer = (e) => {
    if (!portal.contains(e.target) && !anchor.contains(e.target) && !trigger.contains(e.target)) {
      closeActivePortal(false);
    }
  };
  const onEscape = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeActivePortal(true);
    }
  };
  const onReposition = () => {
    if (!anchor.isConnected && !trigger.isConnected) {
      closeActivePortal(false);
      return;
    }
    positionPortal(portal, anchor.isConnected ? anchor : trigger, minWidth);
  };

  document.addEventListener("pointerdown", onOutsidePointer, true);
  document.addEventListener("keydown", onEscape, true);
  window.addEventListener("resize", onReposition);
  window.addEventListener("scroll", onReposition, true);

  activePortal = {
    portal,
    trigger,
    focusTarget: trigger,
    cleanup: () => {
      document.removeEventListener("pointerdown", onOutsidePointer, true);
      document.removeEventListener("keydown", onEscape, true);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
      onClose?.();
    }
  };
}

function getLabelTextForControl(control) {
  if (control.getAttribute("aria-label")) return control.getAttribute("aria-label");
  if (control.id) {
    const lbl = document.querySelector(`label[for="${CSS.escape(control.id)}"]`);
    if (lbl) return lbl.textContent.replace("*", "").trim();
  }
  return "";
}

export function enhanceSelect(select) {
  if (select.dataset.pcEnhanced === "true" || select.multiple) return;
  select.dataset.pcEnhanced = "true";

  const wrap = document.createElement("div");
  wrap.className = "pc-control-wrap";
  if (select.style.minWidth) wrap.style.minWidth = select.style.minWidth;

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "pc-control-trigger";
  if (select.classList.contains("form-select-sm")) trigger.classList.add("pc-control-trigger--sm");
  if (select.classList.contains("rounded-pill")) trigger.classList.add("pc-control-trigger--pill");
  trigger.setAttribute("role", "combobox");
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  const labelText = getLabelTextForControl(select);
  if (labelText) trigger.setAttribute("aria-label", labelText);

  const textSpan = document.createElement("span");
  textSpan.className = "pc-control-trigger-text";
  const clearBtn = document.createElement("span");
  clearBtn.className = "pc-control-trigger-clear";
  clearBtn.setAttribute("role", "button");
  clearBtn.setAttribute("aria-label", "Limpiar selección");
  clearBtn.title = "Limpiar selección";
  clearBtn.hidden = true;
  clearBtn.innerHTML = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;
  clearBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (select.disabled) return;
    select.value = "";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    syncTrigger();
    trigger.focus({ preventScroll: true });
  });

  const iconSpan = document.createElement("span");
  iconSpan.className = "pc-control-trigger-icon pc-control-trigger-icon--chevron";
  iconSpan.innerHTML = CHEVRON_SVG;

  trigger.append(textSpan, clearBtn, iconSpan);
  select.parentNode.insertBefore(wrap, select);
  wrap.append(select, trigger);
  select.classList.add("pc-enhanced-native-hidden");
  select.tabIndex = -1;

  const syncTrigger = () => {
    const selectedOpt = select.options[select.selectedIndex] || select.options[0];
    const emptyText = select.dataset.placeholder
      || (select.dataset.inlineSearch === "true" ? selectedOpt?.textContent?.trim() : select.dataset.searchPlaceholder)
      || selectedOpt?.textContent?.trim()
      || "Seleccionar…";
    const display = select.value && selectedOpt
      ? selectedOpt.textContent.trim()
      : emptyText;
    textSpan.textContent = display;
    textSpan.classList.toggle("is-placeholder", !select.value);
    clearBtn.hidden = !(remoteSearchMap.has(select) && select.value && !select.disabled);
    trigger.disabled = select.disabled;
    trigger.classList.toggle("is-invalid", select.classList.contains("is-invalid"));
  };

  controlSyncMap.set(select, syncTrigger);
  select.addEventListener("change", syncTrigger);
  select.form?.addEventListener("reset", () => queueMicrotask(syncTrigger));

  const observer = new MutationObserver(syncTrigger);
  observer.observe(select, { childList: true, attributes: true, attributeFilter: ["disabled", "class"] });
  syncTrigger();

  const openMenu = () => {
    if (select.disabled) return;
    if (activePortal?.trigger === trigger) {
      closeActivePortal(true);
      return;
    }

    const portal = document.createElement("div");
    portal.className = "pc-control-portal";
    if (select.dataset.wrapOptions === "true") portal.classList.add("pc-control-portal--wrap-options");

    const options = Array.from(select.options);
    const remoteFn = remoteSearchMap.get(select);
    const inlineSearch = select.dataset.inlineSearch === "true";
    const searchable = Boolean(remoteFn) || select.dataset.searchable === "true" || (select.dataset.searchable !== "false" && options.length > 8);
    let searchWrap = null;
    let searchInput = null;
    if (searchable) {
      searchWrap = document.createElement("div");
      searchWrap.className = inlineSearch ? "pc-select-search-wrap pc-select-search-wrap--inline" : "pc-select-search-wrap";
      const sIcon = document.createElement("span");
      sIcon.className = "pc-select-search-icon";
      sIcon.innerHTML = SEARCH_SVG;
      searchInput = document.createElement("input");
      searchInput.type = "search";
      searchInput.autocomplete = "off";
      searchInput.className = "pc-select-search-input";
      searchInput.placeholder = select.dataset.searchPlaceholder || "Filtrar opciones…";
      searchInput.setAttribute("aria-label", select.dataset.searchPlaceholder || "Filtrar opciones");
      searchWrap.append(sIcon, searchInput);
      if (inlineSearch) {
        trigger.hidden = true;
        wrap.append(searchWrap);
      } else {
        portal.append(searchWrap);
      }
    }

    const list = document.createElement("ul");
    list.className = "pc-select-list";
    list.setAttribute("role", "listbox");
    portal.append(list);

    let highlightedIdx = -1;
    let visibleOptions = [];
    let debounceTimer = null;
    let remoteGen = 0;

    const showStatusItem = (message, isError = false) => {
      list.replaceChildren();
      visibleOptions = [];
      highlightedIdx = -1;
      const li = document.createElement("li");
      li.className = `pc-select-empty ${isError ? "pc-select-empty--error" : ""}`.trim();
      li.textContent = message;
      list.append(li);
    };

    const renderList = (query = "") => {
      list.replaceChildren();
      const currentOptions = Array.from(select.options).filter((o) => !(remoteFn && o.value === ""));
      const q = remoteFn ? "" : query.trim().toLowerCase();
      visibleOptions = currentOptions.filter((opt) => !q || opt.textContent.toLowerCase().includes(q));
      if (visibleOptions.length === 0) {
        showStatusItem(remoteFn ? "Escribe al menos 2 caracteres para buscar." : "Sin coincidencias");
        return;
      }
      highlightedIdx = Math.max(0, visibleOptions.findIndex((o) => o.value === select.value));
      visibleOptions.forEach((opt, idx) => {
        const li = document.createElement("li");
        li.className = "pc-select-option";
        li.setAttribute("role", "option");
        const isSel = opt.value === select.value;
        li.setAttribute("aria-selected", String(isSel));
        if (isSel) li.classList.add("is-selected");
        if (opt.disabled) {
          li.classList.add("is-disabled");
          li.setAttribute("aria-disabled", "true");
        }
        if (idx === highlightedIdx) li.classList.add("is-highlighted");

        const meta = optionMetaMap.get(opt);
        if (meta && (meta.initials || meta.subtitle)) {
          const lead = document.createElement("div");
          lead.className = "pc-select-option-lead";
          if (meta.initials) {
            const av = document.createElement("span");
            av.className = "pc-select-option-avatar";
            av.setAttribute("aria-hidden", "true");
            av.textContent = meta.initials;
            lead.append(av);
          }
          const txt = document.createElement("div");
          txt.className = "pc-select-option-text";
          const lbl = document.createElement("span");
          lbl.className = "pc-select-option-label";
          lbl.textContent = meta.title || opt.textContent;
          txt.append(lbl);
          if (meta.subtitle) {
            const sub = document.createElement("span");
            sub.className = "pc-select-option-subtitle";
            sub.textContent = meta.subtitle;
            txt.append(sub);
          }
          lead.append(txt);
          li.append(lead);
        } else {
          const lbl = document.createElement("span");
          lbl.className = "pc-select-option-label";
          lbl.textContent = opt.textContent;
          li.append(lbl);
        }

        if (isSel) {
          const chk = document.createElement("span");
          chk.className = "pc-select-option-check";
          chk.innerHTML = CHECK_SVG;
          li.append(chk);
        }

        li.addEventListener("click", () => {
          if (opt.disabled) return;
          select.value = opt.value;
          select.dispatchEvent(new Event("change", { bubbles: true }));
          syncTrigger();
          closeActivePortal(true);
        });
        list.append(li);
      });
    };

    renderList("");
    mountPortal(portal, trigger, 240, {
      anchor: inlineSearch && searchWrap ? searchWrap : trigger,
      onClose: inlineSearch && searchWrap
        ? () => {
            searchWrap.remove();
            trigger.hidden = false;
            syncTrigger();
          }
        : null
    });

    const updateHighlight = (nextIdx) => {
      if (visibleOptions.length === 0) return;
      highlightedIdx = (nextIdx + visibleOptions.length) % visibleOptions.length;
      const items = list.querySelectorAll(".pc-select-option");
      items.forEach((el, i) => el.classList.toggle("is-highlighted", i === highlightedIdx));
      items[highlightedIdx]?.scrollIntoView({ block: "nearest" });
    };

    const handleKey = (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        updateHighlight(highlightedIdx + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        updateHighlight(highlightedIdx - 1);
      } else if (e.key === "Enter") {
        if (highlightedIdx >= 0 && visibleOptions[highlightedIdx] && !visibleOptions[highlightedIdx].disabled) {
          e.preventDefault();
          select.value = visibleOptions[highlightedIdx].value;
          select.dispatchEvent(new Event("change", { bubbles: true }));
          syncTrigger();
          closeActivePortal(true);
        }
      }
    };

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        if (!remoteFn) {
          renderList(searchInput.value);
          return;
        }
        const q = searchInput.value.trim();
        clearTimeout(debounceTimer);
        if (q.length < 2) {
          remoteGen += 1;
          showStatusItem("Escribe al menos 2 caracteres para buscar.");
          return;
        }
        showStatusItem("Buscando…");
        const currentGen = ++remoteGen;
        debounceTimer = setTimeout(async () => {
          try {
            const results = await remoteFn(q);
            if (currentGen !== remoteGen || !portal.isConnected) return;
            if (!Array.isArray(results) || results.length === 0) {
              showStatusItem(`Sin resultados para "${q}".`);
              return;
            }
            const currentVal = select.value;
            const emptyLabel = select.dataset.placeholder
              || (select.dataset.inlineSearch === "true" ? "Selecciona un paciente" : select.dataset.searchPlaceholder)
              || "Seleccionar…";
            const opts = [new Option(emptyLabel, "")];
            for (const item of results) {
              const opt = new Option(item.label, item.value);
              optionMetaMap.set(opt, item);
              opts.push(opt);
            }
            select.replaceChildren(...opts);
            if (currentVal && results.some((r) => r.value === currentVal)) {
              select.value = currentVal;
            }
            renderList(q);
          } catch (err) {
            if (currentGen !== remoteGen || !portal.isConnected) return;
            showStatusItem(err?.message || "No fue posible completar la búsqueda.", true);
          }
        }, 300);
      });
      searchInput.addEventListener("keydown", handleKey);
      searchInput.focus({ preventScroll: true });
    } else {
      portal.tabIndex = -1;
      portal.addEventListener("keydown", handleKey);
      portal.focus({ preventScroll: true });
    }
  };

  trigger.addEventListener("click", openMenu);
  trigger.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openMenu();
    }
  });
}

function formatDisplayDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function enhanceDateInput(input) {
  if (input.dataset.pcEnhanced === "true") return;
  input.dataset.pcEnhanced = "true";

  const wrap = document.createElement("div");
  wrap.className = "pc-control-wrap";

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "pc-control-trigger";
  if (input.classList.contains("form-control-sm")) trigger.classList.add("pc-control-trigger--sm");
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-expanded", "false");
  const labelText = getLabelTextForControl(input);
  if (labelText) trigger.setAttribute("aria-label", labelText);

  const textSpan = document.createElement("span");
  textSpan.className = "pc-control-trigger-text";
  const iconSpan = document.createElement("span");
  iconSpan.className = "pc-control-trigger-icon";
  iconSpan.innerHTML = CALENDAR_SVG;

  trigger.append(textSpan, iconSpan);
  input.parentNode.insertBefore(wrap, input);
  wrap.append(input, trigger);
  input.classList.add("pc-enhanced-native-hidden");
  input.tabIndex = -1;

  const syncTrigger = () => {
    const formatted = formatDisplayDate(input.value);
    textSpan.textContent = formatted || "dd/mm/aaaa";
    textSpan.classList.toggle("is-placeholder", !formatted);
    trigger.disabled = input.disabled;
    trigger.classList.toggle("is-invalid", input.classList.contains("is-invalid"));
  };

  controlSyncMap.set(input, syncTrigger);
  input.addEventListener("change", syncTrigger);
  input.addEventListener("input", syncTrigger);
  input.form?.addEventListener("reset", () => queueMicrotask(syncTrigger));

  const observer = new MutationObserver(syncTrigger);
  observer.observe(input, { attributes: true, attributeFilter: ["disabled", "class", "min", "max"] });
  syncTrigger();

  trigger.addEventListener("click", () => {
    if (input.disabled) return;
    if (activePortal?.trigger === trigger) {
      closeActivePortal(true);
      return;
    }

    const portal = document.createElement("div");
    portal.className = "pc-control-portal pc-datepicker-portal";
    portal.setAttribute("role", "dialog");
    portal.setAttribute("aria-label", "Selector de fecha");

    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    let viewDate = /^\d{4}-\d{2}-\d{2}$/.test(input.value)
      ? new Date(`${input.value}T12:00:00`)
      : new Date(now.getFullYear(), now.getMonth(), 1, 12);

    const renderCalendar = () => {
      portal.replaceChildren();
      const year = viewDate.getFullYear();
      const month = viewDate.getMonth();

      const header = document.createElement("div");
      header.className = "pc-datepicker-header";
      const prevBtn = document.createElement("button");
      prevBtn.type = "button";
      prevBtn.className = "pc-datepicker-nav-btn";
      prevBtn.setAttribute("aria-label", "Mes anterior");
      prevBtn.innerHTML = PREV_SVG;
      prevBtn.addEventListener("click", () => {
        viewDate = new Date(year, month - 1, 1, 12);
        renderCalendar();
      });

      const title = document.createElement("span");
      title.className = "pc-datepicker-month-label";
      title.textContent = MONTH_FORMAT.format(new Date(year, month, 1, 12));

      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "pc-datepicker-nav-btn";
      nextBtn.setAttribute("aria-label", "Mes siguiente");
      nextBtn.innerHTML = NEXT_SVG;
      nextBtn.addEventListener("click", () => {
        viewDate = new Date(year, month + 1, 1, 12);
        renderCalendar();
      });
      header.append(prevBtn, title, nextBtn);

      const weekdays = document.createElement("div");
      weekdays.className = "pc-datepicker-weekdays";
      for (const wd of WEEKDAYS_SHORT) {
        const span = document.createElement("span");
        span.className = "pc-datepicker-weekday";
        span.textContent = wd;
        weekdays.append(span);
      }

      const grid = document.createElement("div");
      grid.className = "pc-datepicker-grid";

      const firstDay = new Date(year, month, 1, 12);
      const startOffset = (firstDay.getDay() + 6) % 7;
      const gridStart = new Date(year, month, 1 - startOffset, 12);

      for (let i = 0; i < 42; i++) {
        const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i, 12);
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "pc-datepicker-day";
        btn.textContent = String(d.getDate());
        if (d.getMonth() !== month) btn.classList.add("is-outside");
        if (iso === todayIso) btn.classList.add("is-today");
        if (iso === input.value) btn.classList.add("is-selected");
        if ((input.min && iso < input.min) || (input.max && iso > input.max)) {
          btn.disabled = true;
        }
        btn.addEventListener("click", () => {
          input.value = iso;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
          syncTrigger();
          closeActivePortal(true);
        });
        grid.append(btn);
      }

      const footer = document.createElement("div");
      footer.className = "pc-datepicker-footer";
      const todayBtn = document.createElement("button");
      todayBtn.type = "button";
      todayBtn.className = "pc-datepicker-action-btn";
      todayBtn.textContent = "Hoy";
      todayBtn.addEventListener("click", () => {
        input.value = todayIso;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        syncTrigger();
        closeActivePortal(true);
      });
      footer.append(todayBtn);

      if (!input.required) {
        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "pc-datepicker-action-btn pc-datepicker-action-btn--muted";
        clearBtn.textContent = "Limpiar";
        clearBtn.addEventListener("click", () => {
          input.value = "";
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
          syncTrigger();
          closeActivePortal(true);
        });
        footer.append(clearBtn);
      }

      portal.append(header, weekdays, grid, footer);
    };

    renderCalendar();
    mountPortal(portal, trigger, 280);
  });
}

function enhanceTimeInput(input) {
  if (input.dataset.pcEnhanced === "true") return;
  input.dataset.pcEnhanced = "true";

  const wrap = document.createElement("div");
  wrap.className = "pc-control-wrap";

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "pc-control-trigger";
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  const labelText = getLabelTextForControl(input);
  if (labelText) trigger.setAttribute("aria-label", labelText);

  const textSpan = document.createElement("span");
  textSpan.className = "pc-control-trigger-text";
  const iconSpan = document.createElement("span");
  iconSpan.className = "pc-control-trigger-icon";
  iconSpan.innerHTML = CLOCK_SVG;

  trigger.append(textSpan, iconSpan);
  input.parentNode.insertBefore(wrap, input);
  wrap.append(input, trigger);
  input.classList.add("pc-enhanced-native-hidden");
  input.tabIndex = -1;

  const syncTrigger = () => {
    textSpan.textContent = input.value || "--:--";
    textSpan.classList.toggle("is-placeholder", !input.value);
    trigger.disabled = input.disabled;
    trigger.classList.toggle("is-invalid", input.classList.contains("is-invalid"));
  };

  controlSyncMap.set(input, syncTrigger);
  input.addEventListener("change", syncTrigger);
  input.addEventListener("input", syncTrigger);
  input.form?.addEventListener("reset", () => queueMicrotask(syncTrigger));

  const observer = new MutationObserver(syncTrigger);
  observer.observe(input, { attributes: true, attributeFilter: ["disabled", "class"] });
  syncTrigger();

  trigger.addEventListener("click", () => {
    if (input.disabled) return;
    if (activePortal?.trigger === trigger) {
      closeActivePortal(true);
      return;
    }

    const portal = document.createElement("div");
    portal.className = "pc-control-portal pc-timepicker-portal";
    const list = document.createElement("ul");
    list.className = "pc-timepicker-list";
    list.setAttribute("role", "listbox");

    const times = [];
    for (let h = 7; h <= 21; h++) {
      for (const m of [0, 15, 30, 45]) {
        if (h === 21 && m > 0) continue;
        times.push(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
      }
    }
    if (input.value && !times.includes(input.value)) {
      times.push(input.value);
      times.sort();
    }

    for (const t of times) {
      const li = document.createElement("li");
      li.className = "pc-timepicker-option";
      li.setAttribute("role", "option");
      const isSel = t === input.value;
      li.setAttribute("aria-selected", String(isSel));
      if (isSel) li.classList.add("is-selected");

      const lbl = document.createElement("span");
      lbl.textContent = t;
      li.append(lbl);

      if (isSel) {
        const chk = document.createElement("span");
        chk.className = "pc-select-option-check";
        chk.innerHTML = CHECK_SVG;
        li.append(chk);
      }

      li.addEventListener("click", () => {
        input.value = t;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        syncTrigger();
        closeActivePortal(true);
      });
      list.append(li);
    }

    portal.append(list);
    mountPortal(portal, trigger, 160);
    list.querySelector(".is-selected")?.scrollIntoView({ block: "center" });
  });
}

function disableUnwantedNativeAutocomplete(document) {
  const EXCLUDED_TYPES = new Set(["password", "checkbox", "radio", "hidden", "submit", "button", "reset", "file"]);

  document.querySelectorAll("form").forEach((form) => {
    if (form.id === "login-form") return;
    if (!form.hasAttribute("autocomplete")) {
      form.setAttribute("autocomplete", "off");
    }
  });

  document.querySelectorAll("input, textarea").forEach((field) => {
    if (field.closest("#login-form")) return;
    if (field.hasAttribute("autocomplete")) return;
    if (field.tagName === "INPUT" && EXCLUDED_TYPES.has((field.type || "text").toLowerCase())) return;
    field.setAttribute("autocomplete", "off");
  });
}

export function initCustomControls({ document }) {
  installValuePropertyHooks();
  disableUnwantedNativeAutocomplete(document);
  const isCoarsePointer = typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(pointer: coarse)").matches;

  document.querySelectorAll("select.form-select").forEach(enhanceSelect);
  if (!isCoarsePointer) {
    document.querySelectorAll('input[type="date"]').forEach(enhanceDateInput);
    document.querySelectorAll('input[type="time"]').forEach(enhanceTimeInput);
  }
}
