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


const sampleActiveProductsResponse = {
  content: [
    {
      id: "11111111-4444-4444-8444-111111111111",
      sku: "MED-AMOX-500",
      name: "Amoxicilina 500mg",
      category: "Antibióticos",
      type: "MEDICAMENTO",
      unitOfMeasure: "Frasco",
      requiresBatch: true,
      requiresPrescription: true,
      active: true
    },
    {
      id: "44444444-4444-4444-8444-444444444444",
      sku: "INS-GASA-EST",
      name: "Gasas Esterilizadas",
      category: "Material Quirúrgico",
      type: "INSUMO",
      unitOfMeasure: "Caja",
      requiresBatch: false,
      requiresPrescription: false,
      active: true
    }
  ]
};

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
    this.activeProductsResponse = { ...sampleActiveProductsResponse };
    this.stockRequestHandler = null;
    this.branchesHandler = null;
    this.productsHandler = null;
    this.entryHandler = null;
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
    if (input.startsWith("/api/v1/products")) {
      if (this.productsHandler) return this.productsHandler(input, options);
      return Promise.resolve(this.activeProductsResponse);
    }
    if (input === "/api/v1/inventory/entries") {
      if (this.entryHandler) return this.entryHandler(input, options);
      const body = options.body ? JSON.parse(options.body) : {};
      return Promise.resolve({
        id: "77777777-7777-4777-8777-777777777777",
        tenantId: "00000000-0000-4000-8000-000000000001",
        branchId: body.branchId,
        productId: body.productId,
        productName: "Amoxicilina 500mg",
        batchId: body.batchNumber ? "88888888-8888-4888-8888-888888888888" : null,
        batchNumber: body.batchNumber || null,
        quantity: body.quantity,
        previousStock: 15.00,
        newStock: 15.00 + body.quantity,
        occurredAt: "2026-11-16T12:00:00Z"
      });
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


test("9. Visibilidad del botón 'Registrar entrada' según permiso INVENTORY_ENTRY", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  // Solo INVENTORY_READ (sin INVENTORY_ENTRY)
  controller.sessionReady({
    authorities: ["INVENTORY_READ"]
  });
  const btn = document.querySelector("#new-stock-entry-button");
  assert(btn.hidden, "El botón 'Registrar entrada' debe permanecer oculto sin INVENTORY_ENTRY");

  // Con INVENTORY_ENTRY
  controller.sessionReady({
    authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"]
  });
  assert(!btn.hidden, "El botón 'Registrar entrada' debe ser visible con INVENTORY_ENTRY");

  controller.sessionEnded();
});

test("10. Diálogo de entrada carga sucursales, productos activos y conmuta sección de lote", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
  controller.open();

  await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/branches"));

  // Abrir diálogo de entrada
  const btn = document.querySelector("#new-stock-entry-button");
  btn.click();

  // Esperar a que se consulten los productos activos
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products")));

  const branchSelect = document.querySelector("#stock-entry-branch");
  const productSelect = document.querySelector("#stock-entry-product");
  const unitAddon = document.querySelector("#stock-entry-unit-addon");
  const batchSection = document.querySelector("#stock-entry-batch-section");
  const batchNumberInput = document.querySelector("#stock-entry-batch-number");
  const expirationInput = document.querySelector("#stock-entry-expiration");

  assert(branchSelect.options.length === 3, "Debe tener opción placeholder + 2 sucursales");
  assert(productSelect.options.length === 3, "Debe tener opción placeholder + 2 productos activos");

  // Seleccionar producto con lote (Amoxicilina)
  productSelect.value = sampleActiveProductsResponse.content[0].id;
  productSelect.dispatchEvent(new Event("change"));

  assert(unitAddon.textContent === "Frasco", "Debe reflejar la unidad 'Frasco'");
  assert(!batchSection.hidden, "La sección de lote debe ser visible para producto con lote");
  assert(batchNumberInput.required, "El número de lote debe ser requerido");
  assert(expirationInput.required, "La fecha de vencimiento debe ser requerida");

  // Cambiar a producto sin lote (Gasas)
  productSelect.value = sampleActiveProductsResponse.content[1].id;
  productSelect.dispatchEvent(new Event("change"));

  assert(unitAddon.textContent === "Caja", "Debe reflejar la unidad 'Caja'");
  assert(batchSection.hidden, "La sección de lote debe ocultarse para producto sin lote");
  assert(!batchNumberInput.required, "El número de lote no debe ser requerido");
  assert(!expirationInput.required, "La fecha de vencimiento no debe ser requerida");

  // Cancelar para cerrar diálogo
  document.querySelector("#cancel-stock-entry-button").click();
  controller.sessionEnded();
});

test("11. Validación de cliente en diálogo de entrada previene envío inválido", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
  controller.open();

  await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/branches"));

  document.querySelector("#new-stock-entry-button").click();
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products")));

  const form = document.querySelector("#stock-entry-form");
  const branchSelect = document.querySelector("#stock-entry-branch");
  const productSelect = document.querySelector("#stock-entry-product");
  const quantityInput = document.querySelector("#stock-entry-quantity");

  // 1. Envío vacío
  branchSelect.value = "";
  productSelect.value = "";
  quantityInput.value = "";
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

  assert(branchSelect.classList.contains("is-invalid"), "Sucursal vacía debe marcarse inválida");
  assert(productSelect.classList.contains("is-invalid"), "Producto vacío debe marcarse inválido");
  assert(quantityInput.classList.contains("is-invalid"), "Cantidad vacía debe marcarse inválida");
  assert(!client.calls.some((c) => c.input === "/api/v1/inventory/entries"), "No debe enviar petición con datos vacíos");

  // 2. Cantidad con más de 3 decimales
  branchSelect.value = sampleBranches[0].id;
  productSelect.value = sampleActiveProductsResponse.content[1].id; // sin lote
  productSelect.dispatchEvent(new Event("change"));
  quantityInput.value = "10.1234";

  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  assert(quantityInput.classList.contains("is-invalid"), "Cantidad con >3 decimales debe marcarse inválida");
  assert(!client.calls.some((c) => c.input === "/api/v1/inventory/entries"), "No debe enviar con cantidad inválida");

  // 3. Cantidad negativa o cero
  quantityInput.value = "0";
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  assert(quantityInput.classList.contains("is-invalid"), "Cantidad 0 debe marcarse inválida");

  // 4. Producto que requiere lote sin número ni fecha
  productSelect.value = sampleActiveProductsResponse.content[0].id; // requiere lote
  productSelect.dispatchEvent(new Event("change"));
  quantityInput.value = "5";

  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  const batchNumInput = document.querySelector("#stock-entry-batch-number");
  const expInput = document.querySelector("#stock-entry-expiration");
  assert(batchNumInput.classList.contains("is-invalid"), "Lote vacío debe marcarse inválido");
  assert(expInput.classList.contains("is-invalid"), "Vencimiento vacío debe marcarse inválido");
  assert(!client.calls.some((c) => c.input === "/api/v1/inventory/entries"), "No debe enviar sin lote si es requerido");

  document.querySelector("#cancel-stock-entry-button").click();
  controller.sessionEnded();
});

test("12. Registro de entrada exitoso envía payload correcto, muestra aviso y actualiza existencias", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
  controller.open();

  await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/branches"));

  document.querySelector("#new-stock-entry-button").click();
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products")));

  const branchSelect = document.querySelector("#stock-entry-branch");
  const productSelect = document.querySelector("#stock-entry-product");
  const quantityInput = document.querySelector("#stock-entry-quantity");
  const batchNumInput = document.querySelector("#stock-entry-batch-number");
  const expInput = document.querySelector("#stock-entry-expiration");
  const notesInput = document.querySelector("#stock-entry-notes");
  const form = document.querySelector("#stock-entry-form");

  branchSelect.value = sampleBranches[0].id;
  productSelect.value = sampleActiveProductsResponse.content[0].id;
  productSelect.dispatchEvent(new Event("change"));
  quantityInput.value = "25.5";
  batchNumInput.value = "LOTE-2026-X";
  expInput.value = "2027-12-31";
  notesInput.value = "Factura F001-9988";

  // Limpiar llamadas previas
  client.calls = [];

  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

  await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/entries"));

  const entryCall = client.calls.find((c) => c.input === "/api/v1/inventory/entries");
  assert(entryCall, "Debe realizarse la llamada POST /api/v1/inventory/entries");
  const payload = JSON.parse(entryCall.options.body);
  assert(payload.branchId === sampleBranches[0].id, "Payload debe incluir branchId");
  assert(payload.productId === sampleActiveProductsResponse.content[0].id, "Payload debe incluir productId");
  assert(payload.quantity === 25.5, "Payload debe incluir quantity numérica");
  assert(payload.batchNumber === "LOTE-2026-X", "Payload debe incluir batchNumber");
  assert(payload.expirationDate === "2027-12-31", "Payload debe incluir expirationDate");
  assert(payload.notes === "Factura F001-9988", "Payload debe incluir notes");

  // Esperar aviso de éxito
  const notice = document.querySelector("#product-notice");
  await waitFor(() => !notice.hidden);
  assert(notice.textContent.includes("Entrada registrada exitosamente"), "Debe mostrar aviso de éxito");
  assert(notice.textContent.includes("25.5"), "Aviso debe mostrar la cantidad registrada");

  // Verificar que recarga existencias de la sucursal
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/inventory/stocks") && c.input.includes("branchId=" + sampleBranches[0].id)));

  controller.sessionEnded();
});

test("13. Error 409 por lote incompatible muestra mensaje en el diálogo y mantiene modal", async () => {
  const client = new MockInventoryClient();
  client.entryHandler = () => {
    return Promise.reject(new ApiRequestError({
      kind: "HTTP",
      status: 409,
      code: "CONFLICT",
      message: "La fecha de vencimiento ingresada no coincide con la fecha del lote existente."
    }));
  };

  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
  controller.open();

  await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/branches"));

  document.querySelector("#new-stock-entry-button").click();
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products")));

  const branchSelect = document.querySelector("#stock-entry-branch");
  const productSelect = document.querySelector("#stock-entry-product");
  const quantityInput = document.querySelector("#stock-entry-quantity");
  const batchNumInput = document.querySelector("#stock-entry-batch-number");
  const expInput = document.querySelector("#stock-entry-expiration");
  const form = document.querySelector("#stock-entry-form");

  branchSelect.value = sampleBranches[0].id;
  productSelect.value = sampleActiveProductsResponse.content[0].id;
  productSelect.dispatchEvent(new Event("change"));
  quantityInput.value = "10";
  batchNumInput.value = "LOTE-2026-X";
  expInput.value = "2026-05-01"; // fecha en conflicto

  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

  const formError = document.querySelector("#stock-entry-form-error");
  await waitFor(() => !formError.hidden);

  assert(!formError.hidden, "El error del formulario de entrada debe mostrarse");
  assert(formError.textContent.includes("La fecha de vencimiento ingresada no coincide"), "Debe mostrar el mensaje de error de conflicto");

  const dialog = document.querySelector("#stock-entry-dialog");
  assert(dialog.hasAttribute("open"), "El diálogo debe mantenerse abierto ante error de validación/conflicto");

  document.querySelector("#cancel-stock-entry-button").click();
  controller.sessionEnded();
});

test("14. Respuesta tardía de carga de productos activos o guardado de entrada tras cerrar sesión e iniciar nueva no altera opciones, avisos, formularios ni botones", async () => {
  const client = new MockInventoryClient();
  let resolveSlowProducts;
  let resolveSlowEntry;
  let rejectSlowEntry;

  const controller = createProductsController({ document, client });

  // =========================================================================
  // PARTE A: Respuesta tardía de carga de productos activos tras cerrar sesión
  // =========================================================================
  client.productsHandler = () => new Promise((resolve) => {
    resolveSlowProducts = resolve;
  });

  controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
  controller.open();
  await waitFor(() => document.querySelector("#stock-branch-filter")?.options.length > 1);

  // Abrir diálogo de entrada en Sesión 1 -> Inicia petición lenta de productos
  document.querySelector("#new-stock-entry-button").click();
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products")));

  const productSelect = document.querySelector("#stock-entry-product");
  const dialog = document.querySelector("#stock-entry-dialog");

  // Usuario CIERRA SESIÓN mientras la carga de productos está en vuelo
  controller.sessionEnded();

  // Usuario INICIA SESIÓN 2
  controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
  controller.open();
  await waitFor(() => document.querySelector("#stock-branch-filter")?.options.length > 1);

  // En Sesión 2, los productos se cargan con datos de la sesión actual
  client.productsHandler = () => Promise.resolve({
    content: [
      {
        id: "22222222-4444-4444-8444-222222222222",
        sku: "PROD-ACTUAL-S2",
        name: "Producto Actual S2",
        unitOfMeasure: "Unidad",
        requiresBatch: false,
        active: true
      }
    ]
  });

  document.querySelector("#new-stock-entry-button").click();
  await waitFor(() => productSelect.options.length === 2 && productSelect.textContent.includes("Producto Actual S2"));

  // Responde tardíamente la petición de productos de la Sesión 1
  resolveSlowProducts({
    content: [
      {
        id: "stale-prod-s1",
        sku: "PROD-OBSOLETO-S1",
        name: "Producto Obsoleto Sesión 1",
        unitOfMeasure: "Frasco",
        requiresBatch: false,
        active: true
      }
    ]
  });

  await new Promise((r) => setTimeout(r, 60));

  // Las opciones NO deben contener el producto obsoleto de la sesión previa
  assert(!productSelect.textContent.includes("Producto Obsoleto Sesión 1"), "Las opciones no deben ser alteradas por respuesta tardía de productos de sesión anterior");
  assert(productSelect.textContent.includes("Producto Actual S2"), "Las opciones deben conservar los productos legítimos de la sesión actual");

  // Cerrar diálogo de Sesión 2
  document.querySelector("#cancel-stock-entry-button").click();
  controller.sessionEnded();

  // =========================================================================
  // PARTE B: Respuesta tardía exitosa de guardado de entrada tras cerrar sesión
  // =========================================================================
  client.productsHandler = null;
  client.entryHandler = () => new Promise((resolve) => {
    resolveSlowEntry = resolve;
  });

  // SESIÓN 3: Enviar entrada y cerrar sesión antes de recibir respuesta
  controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
  controller.open();
  await waitFor(() => document.querySelector("#stock-branch-filter")?.options.length > 1);

  document.querySelector("#new-stock-entry-button").click();
  await waitFor(() => productSelect.options.length > 1);

  const branchSelect = document.querySelector("#stock-entry-branch");
  const quantityInput = document.querySelector("#stock-entry-quantity");
  const saveBtn = document.querySelector("#save-stock-entry-button");
  const form = document.querySelector("#stock-entry-form");
  const notice = document.querySelector("#product-notice");
  const formError = document.querySelector("#stock-entry-form-error");

  // Seleccionar producto sin lote (Gasas)
  branchSelect.value = sampleBranches[0].id;
  productSelect.value = sampleActiveProductsResponse.content[1].id;
  productSelect.dispatchEvent(new Event("change"));
  quantityInput.value = "15.0";

  client.calls = [];
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

  await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/entries"));
  assert(saveBtn.disabled, "El botón de guardar debe deshabilitarse durante el envío");

  // Usuario CIERRA SESIÓN mientras el guardado está en vuelo
  controller.sessionEnded();
  assert(!dialog.hasAttribute("open"), "El diálogo debe cerrarse al terminar sesión");
  assert(!saveBtn.disabled, "El botón debe rehabilitarse al terminar sesión");

  // Usuario INICIA SESIÓN 4
  controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
  controller.open();
  await waitFor(() => document.querySelector("#stock-branch-filter")?.options.length > 1);

  // En Sesión 4, el usuario abre el diálogo para registrar otra cosa
  document.querySelector("#new-stock-entry-button").click();
  await waitFor(() => productSelect.options.length > 1);

  assert(dialog.hasAttribute("open"), "El diálogo de la sesión actual debe estar abierto");
  assert(notice.hidden, "El aviso debe estar oculto en la nueva sesión");
  assert(formError.hidden, "El error debe estar oculto en la nueva sesión");
  assert(!saveBtn.disabled, "El botón de guardar debe estar habilitado en la nueva sesión");

  // Responde tardíamente el guardado exitoso de la sesión previa
  resolveSlowEntry({
    id: "entry-s3-id",
    productName: "Gasas Esterilizadas",
    quantity: 15.0,
    newCurrentStock: 65.0
  });

  await new Promise((r) => setTimeout(r, 60));

  // La respuesta exitosa de la sesión anterior NO debe:
  // 1. Mostrar aviso en la sesión nueva
  assert(notice.hidden, "El aviso de éxito de la sesión anterior no debe mostrarse en la sesión nueva");
  // 2. Cerrar el modal que el usuario tiene abierto en la sesión nueva
  assert(dialog.hasAttribute("open"), "El diálogo de la sesión actual no debe cerrarse por respuesta de sesión anterior");
  // 3. Alterar el botón de guardar
  assert(!saveBtn.disabled, "El botón de guardar debe permanecer habilitado");

  // =========================================================================
  // PARTE C: Respuesta tardía con ERROR de guardado tras cerrar sesión
  // =========================================================================
  client.entryHandler = () => new Promise((_, reject) => {
    rejectSlowEntry = reject;
  });

  // Enviar en la sesión actual
  branchSelect.value = sampleBranches[0].id;
  productSelect.value = sampleActiveProductsResponse.content[1].id;
  productSelect.dispatchEvent(new Event("change"));
  quantityInput.value = "20.0";

  client.calls = [];
  form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/entries"));

  // Cerrar sesión mientras el envío que va a fallar está en vuelo
  controller.sessionEnded();

  // Iniciar Sesión 5
  controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
  controller.open();
  await waitFor(() => document.querySelector("#stock-branch-filter")?.options.length > 1);

  document.querySelector("#new-stock-entry-button").click();
  await waitFor(() => productSelect.options.length > 1);

  // La petición que estaba en vuelo ahora falla con error 409
  rejectSlowEntry(new ApiRequestError({
    kind: "HTTP",
    status: 409,
    code: "CONFLICT",
    message: "Error de sesión anterior que no debe verse"
  }));

  await new Promise((r) => setTimeout(r, 60));

  // El error de la sesión anterior NO debe mostrarse en el formulario de la nueva sesión
  assert(formError.hidden, "El error de guardado de la sesión anterior no debe mostrarse en el formulario de la nueva sesión");
  assert(!saveBtn.disabled, "El botón de guardar debe permanecer habilitado");

  document.querySelector("#cancel-stock-entry-button").click();
  controller.sessionEnded();
});

test("HU-033: renderiza badges dobles si un producto tiene lotes vencidos y lotes por vencer simultáneamente", async () => {
  const client = new MockInventoryClient();
  client.stocksResponse = {
    content: [
      {
        productId: "55555555-5555-4555-8555-555555555555",
        sku: "MED-MULT-BATCH",
        name: "Medicamento Multi-Lote",
        category: "Antibióticos",
        type: "MEDICAMENTO",
        unitOfMeasure: "Frasco",
        requiresBatch: true,
        requiresPrescription: true,
        productActive: true,
        hasInventoryRecord: true,
        currentStock: 25.00,
        minimumStock: 10.00,
        maximumStock: 50.00,
        applicableExpirationDate: "2026-10-01",
        stockStatus: "NORMAL",
        expirationStatus: "VENCIDO",
        status: "VENCIDO",
        expiredBatchesCount: 2,
        nearExpiryBatchesCount: 1,
        hasExpiredBatch: true,
        hasNearExpiryBatch: true,
        hasStockAlert: false
      }
    ],
    page: 0,
    size: 20,
    totalElements: 1,
    totalPages: 1,
    summary: {
      totalProducts: 1,
      normalStock: 1,
      lowStock: 0,
      criticalStock: 0,
      outOfStock: 0,
      withoutInventory: 0,
      nearExpiryBatches: 1,
      expiredBatches: 2,
      lowStockProducts: 0,
      criticalStockProducts: 0,
      outOfStockProducts: 0
    }
  };

  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["INVENTORY_READ"] });
  controller.open();

  await waitFor(() => document.querySelector("#stock-branch-filter")?.options.length > 1);
  const branchSelect = document.querySelector("#stock-branch-filter");
  branchSelect.value = sampleBranches[0].id;
  branchSelect.dispatchEvent(new Event("change"));

  await waitFor(() => document.querySelector("#stocks-table-body")?.children.length > 0);
  const row = document.querySelector("#stocks-table-body tr");
  assert(row, "Debe renderizar la fila del producto multi-lote");
  const rowText = row.textContent;
  assert(rowText.includes("Lote vencido (2)"), "Debe mostrar badge de lote vencido con conteo (2)");
  assert(rowText.includes("Por vencer (1)"), "Debe mostrar badge de próximo a vencer con conteo (1)");

  // KPI
  assert(document.querySelector("#stock-kpi-near-expiry").textContent === "1", "KPI lotes por vencer debe ser 1");
  assert(document.querySelector("#stock-kpi-expired").textContent === "2", "KPI lotes vencidos debe ser 2");

  controller.sessionEnded();
});

test("HU-033: openWithBranchAndStatus selecciona la sucursal y el filtro de estado y ejecuta la búsqueda", async () => {
  const client = new MockInventoryClient();
  let requestedStockUrl = null;
  client.stockRequestHandler = (input) => {
    requestedStockUrl = input;
    return Promise.resolve(sampleStocksResponse);
  };

  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["INVENTORY_READ"] });

  await controller.openWithBranchAndStatus(sampleBranches[1].id, "PROXIMO_A_VENCER");

  await waitFor(() => requestedStockUrl !== null);
  assert(requestedStockUrl.includes(`branchId=${sampleBranches[1].id}`), "Debe consultar la sede indicada");
  assert(requestedStockUrl.includes("status=PROXIMO_A_VENCER"), "Debe consultar con el filtro PROXIMO_A_VENCER");

  const branchSelect = document.querySelector("#stock-branch-filter");
  const statusSelect = document.querySelector("#stock-status-filter");
  assert(branchSelect.value === sampleBranches[1].id, "El select de sede debe reflejar la sede seleccionada");
  assert(statusSelect.value === "PROXIMO_A_VENCER", "El select de estado debe reflejar PROXIMO_A_VENCER");

  controller.sessionEnded();
});

test("HU-033: openWithBranchAndStatus con ALERTA_STOCK filtra todos los productos con alerta de stock", async () => {
  const client = new MockInventoryClient();
  let requestedStockUrl = null;
  client.stockRequestHandler = (input) => {
    requestedStockUrl = input;
    return Promise.resolve(sampleStocksResponse);
  };

  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["INVENTORY_READ"] });

  await controller.openWithBranchAndStatus(sampleBranches[0].id, "ALERTA_STOCK");

  await waitFor(() => requestedStockUrl !== null);
  assert(requestedStockUrl.includes(`branchId=${sampleBranches[0].id}`), "Debe consultar la sede 0");
  assert(requestedStockUrl.includes("status=ALERTA_STOCK"), "Debe consultar con el filtro ALERTA_STOCK");

  const branchSelect = document.querySelector("#stock-branch-filter");
  const statusSelect = document.querySelector("#stock-status-filter");
  assert(branchSelect.value === sampleBranches[0].id, "El select de sede debe reflejar sede 0");
  assert(statusSelect.value === "ALERTA_STOCK", "El select de estado debe reflejar ALERTA_STOCK");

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