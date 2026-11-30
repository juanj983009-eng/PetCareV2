const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;

const PATIENT_PROFILE_TABS = new Set([
  "resumen",
  "historia",
  "vacunas",
  "desparasitacion",
  "tratamientos",
  "procedimientos",
  "documentos",
  "notas"
]);

const INVENTORY_HASH_TO_TAB = Object.freeze({
  stock: "branch-stocks",
  catalogo: "products-catalog",
  movimientos: "inventory-movements",
  alertas: "inventory-alerts"
});

const INVENTORY_TAB_TO_HASH = Object.freeze({
  "branch-stocks": "stock",
  "products-catalog": "catalogo",
  "inventory-movements": "movimientos",
  "inventory-alerts": "alertas"
});

const ADMIN_HASH_TO_TAB = Object.freeze({
  usuarios: "users",
  roles: "roles"
});

const ADMIN_TAB_TO_HASH = Object.freeze({
  users: "usuarios",
  roles: "roles"
});

export function parseHashRoute(rawHash) {
  const cleaned = String(rawHash || "").replace(/^#/, "").trim();
  if (!cleaned || cleaned === "/" || cleaned === "/inicio") {
    return { module: "home" };
  }

  const [pathPart, queryPart = ""] = cleaned.split("?");
  const segments = pathPart.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  if (segments.length === 0) {
    return { module: "home" };
  }

  const [head, second] = segments;

  if (head === "inicio" && segments.length === 1) {
    return { module: "home" };
  }
  if (head === "mi-cuenta" && segments.length === 1) {
    return { module: "account" };
  }
  if (head === "agenda" && segments.length === 1) {
    return { module: "appointments" };
  }
  if (head === "propietarios" && segments.length === 1) {
    return { module: "owners" };
  }
  if (head === "pacientes") {
    if (segments.length === 1) {
      return { module: "patients" };
    }
    if (segments.length === 2 && VALID_ID_PATTERN.test(second)) {
      const params = new URLSearchParams(queryPart);
      const rawTab = params.get("tab");
      const tab = rawTab && PATIENT_PROFILE_TABS.has(rawTab) ? rawTab : null;
      return tab
        ? { module: "patient-profile", patientId: decodeURIComponent(second), tab }
        : { module: "patient-profile", patientId: decodeURIComponent(second) };
    }
    return { module: "unknown", raw: rawHash };
  }
  if (head === "administracion") {
    if (segments.length === 1) {
      return { module: "admin", tab: null };
    }
    if (segments.length === 2 && ADMIN_HASH_TO_TAB[second]) {
      return { module: "admin", tab: ADMIN_HASH_TO_TAB[second] };
    }
    return { module: "unknown", raw: rawHash };
  }
  if (head === "inventario") {
    if (segments.length === 1) {
      return { module: "inventory", tab: null };
    }
    if (segments.length === 2 && INVENTORY_HASH_TO_TAB[second]) {
      return { module: "inventory", tab: INVENTORY_HASH_TO_TAB[second] };
    }
    return { module: "unknown", raw: rawHash };
  }
  if (head === "evaluacion" && segments.length === 2 && VALID_ID_PATTERN.test(second)) {
    const params = new URLSearchParams(queryPart);
    const readOnly = params.get("readonly") === "1";
    const rawPatient = params.get("patient");
    const patientId = rawPatient && VALID_ID_PATTERN.test(rawPatient) ? rawPatient : null;
    return {
      module: "evaluation",
      consultationId: decodeURIComponent(second),
      readOnly,
      patientId
    };
  }

  return { module: "unknown", raw: rawHash };
}

export function formatHashRoute(route) {
  if (!route || route.module === "home") return "#/inicio";
  switch (route.module) {
    case "account":
      return "#/mi-cuenta";
    case "appointments":
      return "#/agenda";
    case "patients":
      return "#/pacientes";
    case "patient-profile": {
      if (!route.patientId || !VALID_ID_PATTERN.test(route.patientId)) {
        return "#/pacientes";
      }
      const base = `#/pacientes/${encodeURIComponent(route.patientId)}`;
      return route.tab && route.tab !== "resumen" && PATIENT_PROFILE_TABS.has(route.tab)
        ? `${base}?tab=${route.tab}`
        : base;
    }
    case "owners":
      return "#/propietarios";
    case "admin": {
      const slug = route.tab ? ADMIN_TAB_TO_HASH[route.tab] : null;
      return slug ? `#/administracion/${slug}` : "#/administracion";
    }
    case "inventory": {
      const slug = route.tab ? INVENTORY_TAB_TO_HASH[route.tab] : null;
      return slug ? `#/inventario/${slug}` : "#/inventario";
    }
    case "evaluation": {
      if (!route.consultationId || !VALID_ID_PATTERN.test(route.consultationId)) {
        return "#/agenda";
      }
      const params = new URLSearchParams();
      if (route.readOnly) params.set("readonly", "1");
      if (route.patientId && VALID_ID_PATTERN.test(route.patientId)) {
        params.set("patient", route.patientId);
      }
      const qs = params.toString();
      return qs ? `#/evaluacion/${encodeURIComponent(route.consultationId)}?${qs}` : `#/evaluacion/${encodeURIComponent(route.consultationId)}`;
    }
    default:
      return "#/inicio";
  }
}

export function isRouteAuthorized(route, authorities) {
  const authSet = authorities instanceof Set ? authorities : new Set(authorities || []);
  switch (route?.module) {
    case "home":
    case "account":
      return true;
    case "appointments":
      return authSet.has("APPOINTMENT_READ");
    case "patients":
    case "patient-profile":
      return authSet.has("PATIENT_READ");
    case "owners":
      return authSet.has("OWNER_READ");
    case "admin":
      if (route.tab === "users") return authSet.has("USER_READ");
      if (route.tab === "roles") return authSet.has("ROLE_READ");
      return authSet.has("USER_READ") || authSet.has("ROLE_READ");
    case "inventory":
      if (route.tab === "products-catalog") return authSet.has("PRODUCT_READ");
      if (route.tab === "branch-stocks" || route.tab === "inventory-movements" || route.tab === "inventory-alerts") {
        return authSet.has("INVENTORY_READ");
      }
      return authSet.has("INVENTORY_READ") || authSet.has("PRODUCT_READ");
    case "evaluation":
      return authSet.has("CONSULTATION_READ");
    default:
      return false;
  }
}

export function createNavigationRouter({ window, getIdentity, handlers }) {
  let isApplying = false;
  let lastHandledHash = null;

  function syncHash(route, { replace = false } = {}) {
    if (!window?.location) return;
    const targetHash = formatHashRoute(route);
    if (window.location.hash === targetHash) {
      lastHandledHash = targetHash;
      return;
    }
    lastHandledHash = targetHash;
    if (window.history) {
      if (replace && typeof window.history.replaceState === "function") {
        window.history.replaceState(null, "", targetHash);
        return;
      }
      if (!replace && typeof window.history.pushState === "function") {
        window.history.pushState(null, "", targetHash);
        return;
      }
    }
    window.location.hash = targetHash;
  }

  function restoreFromCurrentHash({ fromHistory = false } = {}) {
    const identity = getIdentity?.();
    if (!identity) {
      return { restored: false, reason: "unauthenticated" };
    }
    const rawHash = window?.location?.hash || "";
    lastHandledHash = rawHash;
    const route = parseHashRoute(rawHash);
    const authorities = new Set(identity.authorities || []);

    if (route.module === "home") {
      if (fromHistory) {
        handlers.openHome?.({ notice: null });
      } else {
        handlers.clearNotice?.();
      }
      return { restored: true, route };
    }

    if (!isRouteAuthorized(route, authorities)) {
      const notice = route.module === "unknown"
        ? "La ruta solicitada no es válida. Se mostró la pantalla de Inicio."
        : "No tienes permisos para acceder a la vista solicitada. Se mostró la pantalla de Inicio.";
      handlers.openHome?.({ notice });
      syncHash({ module: "home" }, { replace: true });
      return { restored: false, reason: route.module === "unknown" ? "unknown" : "forbidden" };
    }

    isApplying = true;
    try {
      handlers.clearNotice?.();
      switch (route.module) {
        case "account":
          handlers.openAccount?.();
          break;
        case "appointments":
          handlers.openAppointments?.();
          break;
        case "patients":
          handlers.openPatients?.();
          break;
        case "patient-profile":
          handlers.openPatientProfile?.(route.patientId, { tab: route.tab || null });
          break;
        case "owners":
          handlers.openOwners?.();
          break;
        case "admin":
          handlers.openAdmin?.(route.tab);
          break;
        case "inventory":
          handlers.openInventory?.(route.tab);
          break;
        case "evaluation":
          handlers.openEvaluation?.(route.consultationId, {
            readOnly: route.readOnly,
            patientId: route.patientId
          });
          break;
      }
      return { restored: true, route };
    } finally {
      isApplying = false;
    }
  }

  function handleHistoryNavigation() {
    if (isApplying) return;
    const currentHash = window?.location?.hash || "";
    if (currentHash === lastHandledHash) return;
    restoreFromCurrentHash({ fromHistory: true });
  }

  window?.addEventListener?.("hashchange", handleHistoryNavigation);
  window?.addEventListener?.("popstate", handleHistoryNavigation);

  function destroy() {
    window?.removeEventListener?.("hashchange", handleHistoryNavigation);
    window?.removeEventListener?.("popstate", handleHistoryNavigation);
  }

  return Object.freeze({
    syncHash,
    restoreFromCurrentHash,
    isApplying: () => isApplying,
    destroy
  });
}
