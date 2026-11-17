import { ApiRequestError } from "../assets/js/api-client.js";
import { createProductsController } from "../assets/js/products-controller.js";

const tests = [];

function test(name, body) {
  tests.push({ name, body });
}

function assert(condition, message) {
  if (!condition) throw new Error(message || "Aserción fallida");
}

async function waitFor(predicate, timeoutMs = 1500) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("Tiempo agotado esperando condición.");
}

const sampleBranches = [
  { id: "11111111-bbbb-4bbb-8bbb-111111111111", name: "Sede Central", timeZone: "America/Lima", active: true },
  { id: "22222222-bbbb-4bbb-8bbb-222222222222", name: "Sede Miraflores", timeZone: "America/Lima", active: true }
];

const sampleStocksResponse = {
  content: [
    {
      productId: "11111111-4444-4444-8444-111111111111",
      sku: "MED-AMOX-500",
      name: "Amoxicilina 500mg",
      category: "Antibióticos",
      type: "MEDICAMENTO",
      unitOfMeasure: "Frasco",
      requiresBatch: true,
      requiresPrescription: true,
      productActive: true,
      hasInventoryRecord: true,
      currentStock: 15.00,
      minimumStock: 10.00,
      maximumStock: 50.00,
      applicableExpirationDate: "2027-05-20",
      stockStatus: "NORMAL",
      expirationStatus: "VIGENTE",
      status: "NORMAL"
    },
    {
      productId: "22222222-4444-4444-8444-222222222222",
      sku: "MED-IBUP-400",
      name: "Ibuprofeno Jarabe",
      category: "Analgésicos",
      type: "MEDICAMENTO",
      unitOfMeasure: "Frasco",
      requiresBatch: true,
      requiresPrescription: false,
      productActive: true,
      hasInventoryRecord: true,
      currentStock: 5.00,
      minimumStock: 10.00,
      maximumStock: 30.00,
      applicableExpirationDate: "2026-11-28",
      stockStatus: "BAJO",
      expirationStatus: "PROXIMO_A_VENCER",
      status: "BAJO"
    },
    {
      productId: "33333333-4444-4444-8444-333333333333",
      sku: "MED-CEFT-1G",
      name: "Ceftriaxona Inyectable",
      category: "Antibióticos",
      type: "MEDICAMENTO",
      unitOfMeasure: "Vial",
      requiresBatch: true,
      requiresPrescription: true,
      productActive: true,
      hasInventoryRecord: true,
      currentStock: 2.00,
      minimumStock: 10.00,
      maximumStock: 25.00,
      applicableExpirationDate: "2026-10-10",
      stockStatus: "CRITICO",
      expirationStatus: "VENCIDO",
      status: "CRITICO"
    },
    {
      productId: "44444444-4444-4444-8444-444444444444",
      sku: "INS-GASA-EST",
      name: "Gasas Esterilizadas",
      category: "Material Quirúrgico",
      type: "INSUMO",
      unitOfMeasure: "Caja",
      requiresBatch: false,
      requiresPrescription: false,
      productActive: true,
      hasInventoryRecord: true,
      currentStock: 0.00,
      minimumStock: 5.00,
      maximumStock: 20.00,
      applicableExpirationDate: null,
      stockStatus: "AGOTADO",
      expirationStatus: "NO_APLICA",
      status: "AGOTADO"
    },
    {
      productId: "55555555-4444-4444-8444-555555555555",
      sku: "VAC-RAB-01",
      name: "Vacuna Antirrábica",
      category: "Biológicos",
      type: "MEDICAMENTO",
      unitOfMeasure: "Dosis",
      requiresBatch: false,
      requiresPrescription: true,
      productActive: true,
      hasInventoryRecord: false,
      currentStock: null,
      minimumStock: null,
      maximumStock: null,
      applicableExpirationDate: null,
      stockStatus: "SIN_EXISTENCIAS",
      expirationStatus: "NO_APLICA",
      status: "SIN_EXISTENCIAS"
    },
    {
      productId: "66666666-4444-4444-8444-666666666666",
      sku: "MED-PARAC-10",
      name: "Paracetamol 10mg",
      category: "Analgésicos",
      type: "MEDICAMENTO",
      unitOfMeasure: "Frasco",
      requiresBatch: false,
      requiresPrescription: false,
      productActive: true,
      hasInventoryRecord: true,
      currentStock: 10.00,
      minimumStock: 10.00,
      maximumStock: 50.00,
      applicableExpirationDate: null,
      stockStatus: "BAJO",
      expirationStatus: "NO_APLICA",
      status: "BAJO"
    }
  ],
  page: 0,
  size: 20,
  totalElements: 6,
  totalPages: 1,
  summary: {
    totalProducts: 6,
    normalStock: 1,
    lowStock: 2,
    criticalStock: 1,
    outOfStock: 1,
    withoutInventory: 1,
    nearExpiry: 1,
    expired: 1
  }
};

class MockInventoryClient {
  constructor() {
    this.calls = [];
    this.branches = [...sampleBranches];
    this.stocksResponse = { ...sampleStocksResponse };
    this.stockRequestHandler = null;
    this.branchesHandler = null;
  }

  requestJson(input, options = {}) {
    this.calls.push({ input, options });
    if (input === "/api/v1/inventory/branches") {
      if (this.branchesHandler) return this.branchesHandler(options);
      return Promise.resolve(this.branches);
    }
    if (input.startsWith("/api/v1/inventory/stocks")) {
      if (this.stockRequestHandler) {
        return this.stockRequestHandler(input, options);
      }
      return Promise.resolve(this.stocksResponse);
    }
    return Promise.resolve({});
  }
}

test("1. Usuario con INVENTORY_READ ve acceso, evita doble carga y carga sucursales", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  controller.sessionReady({
    authorities: ["INVENTORY_READ"]
  });

  const navBtn = document.querySelector("#products-nav-button");
  assert(!navBtn.hidden, "El botón de inventario debe estar visible con INVENTORY_READ");

  const tabStocks = document.querySelector("#tab-branch-stocks");
  assert(!tabStocks.hidden, "La pestaña 'Existencias por sucursal' debe estar visible");

  const tabCatalog = document.querySelector("#tab-products-catalog");
  assert(tabCatalog.parentElement?.hasAttribute("hidden"), "La pestaña 'Catálogo' debe estar oculta sin PRODUCT_READ");

  controller.open();

  await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/branches"));

  // Verificar que NO hubo doble carga inicial de sucursales
  const branchCalls = client.calls.filter((c) => c.input === "/api/v1/inventory/branches");
  assert(branchCalls.length === 1, `Debe haber exactamente 1 carga de sucursales, hubo: ${branchCalls.length}`);

  const select = document.querySelector("#stock-branch-filter");
  assert(select.options.length === 3, "Debe tener la opción inicial + 2 sucursales cargadas");
  assert(select.value === sampleBranches[0].id, "Debe auto-seleccionar la primera sucursal");

  controller.sessionEnded();
});

test("2. Usuario sin INVENTORY_READ ni PRODUCT_READ no ve botón de inventario", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  controller.sessionReady({
    authorities: ["APPOINTMENT_READ"]
  });

  const navBtn = document.querySelector("#products-nav-button");
  assert(navBtn.hidden, "El botón de inventario debe permanecer oculto sin permisos de inventario");
  controller.sessionEnded();
});

test("3. Muestra existencias, saldos, clasifica saldo igual al mínimo como BAJO y distingue saldo cero de sin registro", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  controller.sessionReady({
    authorities: ["INVENTORY_READ"]
  });
  controller.open();

  await waitFor(() => document.querySelector("#stocks-content") && !document.querySelector("#stocks-content").hidden);

  // Comprobar KPI Summary
  assert(document.querySelector("#stock-kpi-total").textContent === "6", "Total KPI debe ser 6");
  assert(document.querySelector("#stock-kpi-normal").textContent === "1", "Normal KPI debe ser 1");
  assert(document.querySelector("#stock-kpi-low").textContent === "2", "Low KPI debe ser 2 (incluye saldo igual a mínimo)");
  assert(document.querySelector("#stock-kpi-critical").textContent === "1", "Critical KPI debe ser 1");
  assert(document.querySelector("#stock-kpi-out").textContent === "1", "Out of stock KPI debe ser 1");
  assert(document.querySelector("#stock-kpi-without").textContent === "1", "Without inv KPI debe ser 1");
  assert(document.querySelector("#stock-kpi-near-expiry").textContent === "1", "Near expiry KPI debe ser 1");
  assert(document.querySelector("#stock-kpi-expired").textContent === "1", "Expired KPI debe ser 1");

  const rows = document.querySelectorAll("#stocks-table-body tr");
  assert(rows.length === 6, "Deben renderizarse 6 filas en la tabla");

  // Fila 4: Gasas esterilizadas (Agotado, saldo cero)
  const rowAgotado = rows[3].innerHTML;
  assert(rowAgotado.includes("0.00 Caja"), "Debe mostrar saldo '0.00 Caja' para producto agotado");
  assert(rowAgotado.includes("Agotado"), "Debe mostrar badge de Agotado");

  // Fila 5: Vacuna antirrábica (Sin existencias registradas)
  const rowSinInv = rows[4].innerHTML;
  assert(rowSinInv.includes("Sin existencias registradas"), "Debe distinguir 'Sin existencias registradas' cuando no tiene fila");
  assert(rowSinInv.includes("—"), "El stock mínimo debe mostrar un guion cuando no tiene registro");

  // Fila 6: Paracetamol (Stock 10.00, Mínimo 10.00 -> Saldo igual al mínimo clasificado como BAJO)
  const rowIgualMin = rows[5].innerHTML;
  assert(rowIgualMin.includes("10.00 Frasco"), "Debe mostrar '10.00 Frasco'");
  assert(rowIgualMin.includes("Stock bajo"), "Saldo igual al mínimo debe clasificarse como Stock bajo");

  controller.sessionEnded();
});

test("4. Filtra por estado y término de búsqueda", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  controller.sessionReady({
    authorities: ["INVENTORY_READ"]
  });
  controller.open();
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/inventory/stocks")));

  const searchInput = document.querySelector("#stock-search-query");
  const statusSelect = document.querySelector("#stock-status-filter");
  const form = document.querySelector("#stock-search-form");

  searchInput.value = "Ibuprofeno";
  statusSelect.value = "BAJO";

  client.calls = [];
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

  await waitFor(() => client.calls.some((c) => c.input.includes("query=Ibuprofeno") && c.input.includes("status=BAJO")));
  assert(client.calls[0].input.includes("branchId=" + sampleBranches[0].id), "Debe incluir el branchId");

  controller.sessionEnded();
});

test("5. Muestra error de acceso denegado (403) con objeto ApiRequestError y comprueba estado", async () => {
  const client = new MockInventoryClient();
  client.stockRequestHandler = () => {
    return Promise.reject(new ApiRequestError({
      kind: "HTTP",
      status: 403,
      code: "FORBIDDEN",
      message: "No tienes permiso para consultar existencias en esta sede."
    }));
  };

  const controller = createProductsController({ document, client });
  controller.sessionReady({
    authorities: ["INVENTORY_READ"]
  });
  controller.open();

  await waitFor(() => !document.querySelector("#stocks-forbidden").hidden);
  assert(!document.querySelector("#stocks-forbidden").hidden, "Debe mostrarse el estado de acceso denegado");
  assert(document.querySelector("#stocks-content").hidden, "El contenido debe estar oculto en error 403");
  assert(document.querySelector("#stocks-loading").hidden, "El indicador de carga debe estar oculto");

  controller.sessionEnded();
});

test("6. Permite reintentar si falla la carga inicial de sucursales", async () => {
  const client = new MockInventoryClient();
  let failFirst = true;

  client.branchesHandler = () => {
    if (failFirst) {
      failFirst = false;
      return Promise.reject(new ApiRequestError({
        kind: "NETWORK",
        code: "NETWORK_ERROR",
        message: "Error temporal de conexión con las sucursales."
      }));
    }
    return Promise.resolve(sampleBranches);
  };

  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["INVENTORY_READ"] });
  controller.open();

  await waitFor(() => !document.querySelector("#stocks-error").hidden);
  assert(document.querySelector("#stocks-error-message").textContent.includes("Error temporal"), "Debe mostrar error de carga de sucursales");

  // Pulsar reintentar
  document.querySelector("#retry-stocks").click();

  await waitFor(() => document.querySelector("#stock-branch-filter").options.length === 3);
  assert(document.querySelector("#stock-branch-filter").value === sampleBranches[0].id, "Tras reintentar debe cargar las sucursales");

  controller.sessionEnded();
});

test("7. Prevalencia de última sucursal y filtros ante respuestas en orden inverso", async () => {
  const client = new MockInventoryClient();

  let resolveFirstBranch;
  const firstBranchPromise = new Promise((resolve) => {
    resolveFirstBranch = resolve;
  });

  const responseBranch1 = {
    content: [sampleStocksResponse.content[0]],
    page: 0,
    size: 20,
    totalElements: 1,
    totalPages: 1,
    summary: { totalProducts: 1, normalStock: 1, lowStock: 0, criticalStock: 0, outOfStock: 0, withoutInventory: 0, nearExpiry: 0, expired: 0 }
  };

  const responseBranch2 = {
    content: [sampleStocksResponse.content[1], sampleStocksResponse.content[2]],
    page: 0,
    size: 20,
    totalElements: 2,
    totalPages: 1,
    summary: { totalProducts: 2, normalStock: 0, lowStock: 1, criticalStock: 1, outOfStock: 0, withoutInventory: 0, nearExpiry: 1, expired: 1 }
  };

  client.stockRequestHandler = (url) => {
    if (url.includes(sampleBranches[0].id)) {
      // Petición de Sede 1 lenta
      return firstBranchPromise;
    }
    if (url.includes(sampleBranches[1].id)) {
      // Petición de Sede 2 rápida
      return Promise.resolve(responseBranch2);
    }
    return Promise.resolve(sampleStocksResponse);
  };

  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["INVENTORY_READ"] });
  controller.open();

  // Esperar a que se carguen las sucursales y se dispare la primera búsqueda
  await waitFor(() => client.calls.some((c) => c.input.includes(sampleBranches[0].id)));

  // Usuario cambia inmediatamente a Sede Miraflores (Sede 2) antes de que responda Sede 1
  const select = document.querySelector("#stock-branch-filter");
  select.value = sampleBranches[1].id;
  select.dispatchEvent(new Event("change"));

  // Sede 2 responde rápido
  await waitFor(() => document.querySelector("#stocks-table-body tr"));
  assert(document.querySelector("#stock-kpi-total").textContent === "2", "Debe mostrar el resumen de Sede 2 (2 productos)");
  assert(document.querySelectorAll("#stocks-table-body tr").length === 2, "Debe mostrar las 2 filas de Sede 2");

  // Ahora responde tardíamente la petición de Sede 1
  resolveFirstBranch(responseBranch1);
  await new Promise((r) => setTimeout(r, 60));

  // La tabla y el resumen NO deben haber sido sobrescritos por Sede 1
  assert(document.querySelector("#stock-kpi-total").textContent === "2", "Resumen debe conservar Sede 2 y no sobrescribirse por respuesta vieja de Sede 1");
  assert(document.querySelectorAll("#stocks-table-body tr").length === 2, "Tabla debe conservar Sede 2");
  assert(document.querySelector("#stocks-table-body").textContent.includes("Ibuprofeno"), "Debe mantenerse el producto de Sede 2");

  controller.sessionEnded();
});

test("8. Invalida peticiones de existencias al cerrar sesión", async () => {
  const client = new MockInventoryClient();
  let resolveSlow;
  client.stockRequestHandler = () => new Promise((resolve) => {
    resolveSlow = resolve;
  });

  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["INVENTORY_READ"] });
  controller.open();

  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/inventory/stocks")));

  // Cerrar sesión mientras la petición está en vuelo
  controller.sessionEnded();

  // Abrir nueva sesión
  controller.sessionReady({ authorities: ["INVENTORY_READ"] });

  // Resolver la petición vieja
  resolveSlow(sampleStocksResponse);
  await new Promise((r) => setTimeout(r, 50));

  // Las filas no deben haberse llenado con la respuesta vieja
  const rows = document.querySelectorAll("#stocks-table-body tr");
  assert(rows.length === 0, "No debe renderizar resultados de la sesión anterior invalidada");

  controller.sessionEnded();
});

async function runAll() {
  const summaryEl = document.querySelector("#test-summary");
  const listEl = document.querySelector("#test-results");
  let passed = 0;

  for (const t of tests) {
    const li = document.createElement("li");
    try {
      await t.body();
      li.className = "pass";
      li.textContent = `✓ ${t.name}`;
      passed += 1;
    } catch (err) {
      li.className = "fail";
      li.textContent = `✗ ${t.name}: ${err.message}`;
      console.error(err);
    }
    listEl.appendChild(li);
  }

  summaryEl.textContent = `${passed}/${tests.length} pruebas pasaron`;
  summaryEl.className = passed === tests.length ? "pass" : "fail";
  document.documentElement.dataset.testStatus = passed === tests.length ? "passed" : "failed";
}

runAll();
