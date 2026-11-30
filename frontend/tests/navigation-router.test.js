import assert from "node:assert/strict";
import {
  parseHashRoute,
  formatHashRoute,
  isRouteAuthorized,
  createNavigationRouter
} from "../assets/js/navigation-router.js";

function createFakeWindow(initialHash = "") {
  const listeners = {};
  const historyStack = [initialHash];
  let historyIndex = 0;

  const win = {
    location: {
      get hash() {
        return historyStack[historyIndex] || "";
      },
      set hash(val) {
        historyStack.splice(historyIndex + 1);
        historyStack.push(val);
        historyIndex = historyStack.length - 1;
      }
    },
    history: {
      pushState(_state, _title, url) {
        historyStack.splice(historyIndex + 1);
        historyStack.push(url);
        historyIndex = historyStack.length - 1;
      },
      replaceState(_state, _title, url) {
        historyStack[historyIndex] = url;
      },
      back() {
        if (historyIndex > 0) {
          historyIndex -= 1;
          (listeners.popstate || []).forEach(fn => fn({ type: "popstate" }));
        }
      },
      forward() {
        if (historyIndex < historyStack.length - 1) {
          historyIndex += 1;
          (listeners.popstate || []).forEach(fn => fn({ type: "popstate" }));
        }
      }
    },
    addEventListener(type, fn) {
      (listeners[type] ||= []).push(fn);
    },
    removeEventListener(type, fn) {
      listeners[type] = (listeners[type] || []).filter(h => h !== fn);
    }
  };
  return win;
}

// 1. Parse and format round-trips
assert.deepEqual(parseHashRoute("#/agenda"), { module: "appointments" });
assert.deepEqual(parseHashRoute("#/administracion/roles"), { module: "admin", tab: "roles" });
assert.deepEqual(parseHashRoute("#/inventario/catalogo"), { module: "inventory", tab: "products-catalog" });
assert.deepEqual(parseHashRoute("#/pacientes/pat-1234"), { module: "patient-profile", patientId: "pat-1234" });
assert.deepEqual(parseHashRoute("#/evaluacion/cons-5678?readonly=1&patient=pat-1234"), {
  module: "evaluation",
  consultationId: "cons-5678",
  readOnly: true,
  patientId: "pat-1234"
});
assert.equal(formatHashRoute({ module: "inventory", tab: "inventory-alerts" }), "#/inventario/alertas");

// 2. Session invalid -> never restores protected route
{
  const win = createFakeWindow("#/agenda");
  let opened = null;
  const router = createNavigationRouter({
    window: win,
    getIdentity: () => null,
    handlers: { openAppointments: () => { opened = "appointments"; } }
  });
  const res = router.restoreFromCurrentHash();
  assert.equal(res.restored, false);
  assert.equal(res.reason, "unauthenticated");
  assert.equal(opened, null);
  router.destroy();
}

// 3. Reload restores module + internal tab + ID routes when authorized
{
  const fullAuthorities = [
    "APPOINTMENT_READ", "PATIENT_READ", "OWNER_READ",
    "USER_READ", "ROLE_READ", "INVENTORY_READ", "PRODUCT_READ", "CONSULTATION_READ"
  ];
  const calls = [];
  const win = createFakeWindow("#/administracion/roles");
  const router = createNavigationRouter({
    window: win,
    getIdentity: () => ({ authorities: fullAuthorities }),
    handlers: {
      clearNotice: () => {},
      openHome: ({ notice }) => calls.push(["home", notice]),
      openAppointments: () => calls.push(["appointments"]),
      openPatients: () => calls.push(["patients"]),
      openPatientProfile: (id) => calls.push(["patient-profile", id]),
      openOwners: () => calls.push(["owners"]),
      openAdmin: (tab) => calls.push(["admin", tab]),
      openInventory: (tab) => calls.push(["inventory", tab]),
      openEvaluation: (id, opts) => calls.push(["evaluation", id, opts])
    }
  });

  const adminRes = router.restoreFromCurrentHash();
  assert.equal(adminRes.restored, true);
  assert.deepEqual(calls.at(-1), ["admin", "roles"]);

  // Navigate to patient profile and evaluation, then Back/Forward
  router.syncHash({ module: "patient-profile", patientId: "pat-1234" });
  assert.equal(win.location.hash, "#/pacientes/pat-1234");
  router.syncHash({ module: "evaluation", consultationId: "cons-5678", readOnly: true, patientId: "pat-1234" });
  assert.equal(win.location.hash, "#/evaluacion/cons-5678?readonly=1&patient=pat-1234");

  win.history.back();
  assert.equal(win.location.hash, "#/pacientes/pat-1234");
  assert.deepEqual(calls.at(-1), ["patient-profile", "pat-1234"]);

  win.history.forward();
  assert.equal(win.location.hash, "#/evaluacion/cons-5678?readonly=1&patient=pat-1234");
  assert.deepEqual(calls.at(-1), ["evaluation", "cons-5678", { readOnly: true, patientId: "pat-1234" }]);

  router.destroy();
}

// 4. Missing permissions -> falls back safely to Inicio with notice
{
  const win = createFakeWindow("#/inventario/catalogo");
  let homeCall = null;
  const router = createNavigationRouter({
    window: win,
    getIdentity: () => ({ authorities: ["PATIENT_READ"] }),
    handlers: {
      openHome: (opts) => { homeCall = opts; }
    }
  });
  const res = router.restoreFromCurrentHash();
  assert.equal(res.restored, false);
  assert.equal(res.reason, "forbidden");
  assert.equal(win.location.hash, "#/inicio");
  assert.ok(homeCall?.notice && homeCall.notice.includes("permisos"));
  assert.equal(isRouteAuthorized({ module: "evaluation", consultationId: "cons-1" }, ["PATIENT_READ"]), false);
  router.destroy();
}

console.log("NAVIGATION_ROUTER_TESTS_OK");
