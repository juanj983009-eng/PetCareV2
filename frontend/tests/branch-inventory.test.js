import { ApiRequestError } from "../assets/js/api-client.js";
import { createProductsController } from "../assets/js/products-controller.js?v=f03_v4";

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
  ],
  page: 0,
  size: 20,
  totalElements: 2,
  totalPages: 1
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
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products")) && document.querySelector("#stock-entry-product").options.length > 1);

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
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products")) && document.querySelector("#stock-entry-product").options.length > 1);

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
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
    controller.open();

    await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/branches"));

    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products")) && document.querySelector("#stock-entry-product").options.length > 1);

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
  } finally {
    controller.sessionEnded();
  }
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

test("21. F03 - Búsqueda remota y paginación en entrada de inventario para productos más allá de los primeros 100", async () => {
  const client = new MockInventoryClient();
  const requestedUrls = [];

  client.productsHandler = (url) => {
    requestedUrls.push(url);
    if (url.includes("query=Lejano")) {
      return Promise.resolve({
        content: [
          {
            id: "prod-101-id",
            sku: "MED-LEJ-101",
            name: "Producto Lejano 101",
            category: "Especiales",
            type: "MEDICAMENTO",
            unitOfMeasure: "Caja",
            requiresBatch: true,
            requiresPrescription: true,
            active: true
          }
        ],
        page: 0,
        size: 20,
        totalElements: 1,
        totalPages: 1
      });
    }
    return Promise.resolve({
      content: [
        {
          id: "prod-1-id",
          sku: "MED-INIT-01",
          name: "Producto Inicial 1",
          unitOfMeasure: "Unidad",
          requiresBatch: false,
          active: true
        }
      ],
      page: url.includes("page=1") ? 1 : 0,
      size: 20,
      totalElements: 120,
      totalPages: 6
    });
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });

    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => requestedUrls.some((u) => u.includes("/api/v1/products")));

    const searchInput = document.querySelector("#stock-entry-product-search");
    const searchBtn = document.querySelector("#stock-entry-product-search-btn");
    const productSelect = document.querySelector("#stock-entry-product");
    const prevBtn = document.querySelector("#stock-entry-product-prev-btn");
    const nextBtn = document.querySelector("#stock-entry-product-next-btn");
    const pageInfo = document.querySelector("#stock-entry-product-page-info");

    assert(searchInput !== null, "Debe existir input de búsqueda de producto");
    assert(searchBtn !== null, "Debe existir botón de búsqueda de producto");
    assert(prevBtn.disabled === true, "En pág 0 el botón anterior debe estar deshabilitado");
    assert(nextBtn.disabled === false, "En pág 0 con 6 páginas el botón siguiente debe estar habilitado");
    assert(pageInfo.textContent.includes("1/6"), "Debe mostrar Pág. 1/6");

    // Buscar por nombre/SKU
    searchInput.value = "Lejano";
    searchBtn.click();
    await waitFor(() => requestedUrls.some((u) => u.includes("query=Lejano")));

    assert(productSelect.options.length === 2, "Debe contener opción inicial y producto encontrado");
    assert(productSelect.options[1].value === "prod-101-id", "Debe listar el producto lejano");

    // Limpiar búsqueda y consultar de nuevo para restaurar catálogo paginado (6 páginas)
    searchInput.value = "";
    searchBtn.click();
    await waitFor(() => requestedUrls.filter((u) => !u.includes("query=Lejano")).length >= 2);
    assert(nextBtn.disabled === false, "El botón siguiente debe volver a habilitarse");

    nextBtn.click();
    await waitFor(() => requestedUrls.some((u) => u.includes("page=1")));

    document.querySelector("#cancel-stock-entry-button").click();
  } finally {
    controller.sessionEnded();
  }
});

test("22. F03 - Conservar producto seleccionado en entrada de inventario al buscar o cambiar de página", async () => {
  const client = new MockInventoryClient();
  let currentPage = 0;
  const requestedUrls = [];

  client.productsHandler = (url) => {
    requestedUrls.push(url);
    if (url.includes("query=Especial")) {
      return Promise.resolve({
        content: [
          {
            id: "prod-esp-999",
            sku: "MED-ESP-999",
            name: "Medicamento Especial 999",
            unitOfMeasure: "Ampolla",
            requiresBatch: true,
            active: true
          }
        ],
        page: 0,
        size: 20,
        totalElements: 1,
        totalPages: 1
      });
    }
    if (url.includes("page=1")) {
      return Promise.resolve({
        content: [
          {
            id: "prod-page1-item",
            sku: "INS-P1",
            name: "Insumo Página 1",
            unitOfMeasure: "Caja",
            requiresBatch: false,
            active: true
          }
        ],
        page: 1,
        size: 20,
        totalElements: 40,
        totalPages: 2
      });
    }
    return Promise.resolve({
      content: [
        {
          id: "prod-page0-item",
          sku: "INS-P0",
          name: "Insumo Página 0",
          unitOfMeasure: "Pieza",
          requiresBatch: false,
          active: true
        }
      ],
      page: 0,
      size: 20,
      totalElements: 40,
      totalPages: 2
    });
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });

    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => requestedUrls.length >= 1);

    const searchInput = document.querySelector("#stock-entry-product-search");
    const searchBtn = document.querySelector("#stock-entry-product-search-btn");
    const productSelect = document.querySelector("#stock-entry-product");
    const nextBtn = document.querySelector("#stock-entry-product-next-btn");
    const batchSection = document.querySelector("#stock-entry-batch-section");
    const batchNumberInput = document.querySelector("#stock-entry-batch-number");
    const expirationInput = document.querySelector("#stock-entry-expiration");
    const unitAddon = document.querySelector("#stock-entry-unit-addon");

    // Buscar y seleccionar producto especial
    searchInput.value = "Especial";
    searchBtn.click();
    await waitFor(() => requestedUrls.some((u) => u.includes("query=Especial")));

    productSelect.value = "prod-esp-999";
    productSelect.dispatchEvent(new Event("change"));

    assert(unitAddon.textContent === "Ampolla", "Unidad debe ser Ampolla");
    assert(batchSection.hidden === false, "Debe mostrar sección de lote para producto con lote");

    // Rellenar datos de lote
    batchNumberInput.value = "LOT-ESP-001";
    expirationInput.value = "2027-12-31";

    // Cambiar de página / limpiar búsqueda: el producto debe mantenerse seleccionado
    searchInput.value = "";
    searchBtn.click();
    await waitFor(() => requestedUrls.filter((u) => !u.includes("query=Especial")).length >= 2);

    assert(productSelect.value === "prod-esp-999", "El valor del producto seleccionado debe conservarse");
    assert(unitAddon.textContent === "Ampolla", "La unidad no debe alterarse al cambiar de página o buscar");
    assert(batchNumberInput.value === "LOT-ESP-001", "El número de lote no debe borrarse");
    assert(expirationInput.value === "2027-12-31", "La fecha de vencimiento no debe borrarse");

    // Navegar a página 1
    nextBtn.click();
    await waitFor(() => requestedUrls.some((u) => u.includes("page=1")));

    assert(productSelect.value === "prod-esp-999", "El producto sigue seleccionado en página 1");
    assert(batchNumberInput.value === "LOT-ESP-001", "El lote sigue intacto en página 1");

    document.querySelector("#cancel-stock-entry-button").click();
  } finally {
    controller.sessionEnded();
  }
});

test("23. F03 - Estado vacío y error con reintento en catálogo de entrada de inventario", async () => {
  const client = new MockInventoryClient();
  let shouldFail = false;
  let requestedUrls = [];

  client.productsHandler = (url) => {
    requestedUrls.push(url);
    if (shouldFail) {
      return Promise.reject(new Error("Fallo de conexión simulado"));
    }
    if (url.includes("query=noexiste")) {
      return Promise.resolve({
        content: [],
        page: 0,
        size: 20,
        totalElements: 0,
        totalPages: 0
      });
    }
    return Promise.resolve({
      content: [
        {
          id: "prod-ok",
          sku: "MED-OK",
          name: "Producto Normal",
          unitOfMeasure: "Unidad",
          requiresBatch: false,
          active: true
        }
      ],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1
    });
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });

    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => requestedUrls.length >= 1);

    const searchInput = document.querySelector("#stock-entry-product-search");
    const searchBtn = document.querySelector("#stock-entry-product-search-btn");
    const statusEl = document.querySelector("#stock-entry-product-status");
    const errorEl = document.querySelector("#stock-entry-product-error");
    const retryBtn = document.querySelector("#stock-entry-product-retry-btn");

    // Búsqueda sin resultados
    searchInput.value = "noexiste";
    searchBtn.click();
    await waitFor(() => requestedUrls.some((u) => u.includes("query=noexiste")));

    assert(statusEl.hidden === false, "Debe mostrar estado de resultados vacíos");
    assert(statusEl.textContent.includes("No se encontraron productos"), "Mensaje de vacío informativo");
    assert(errorEl.hidden === true, "No debe mostrar alerta de error para búsqueda vacía");

    // Error de red
    shouldFail = true;
    searchBtn.click();
    await waitFor(() => errorEl.hidden === false);

    assert(errorEl.hidden === false, "Debe mostrar alerta de error tras fallo de red");
    assert(errorEl.textContent.includes("Fallo de conexión simulado"), "Debe mostrar el mensaje de error");

    // Reintento
    shouldFail = false;
    retryBtn.click();
    await waitFor(() => errorEl.hidden === true);

    assert(errorEl.hidden === true, "Al reintentar con éxito debe ocultar alerta de error");

    document.querySelector("#cancel-stock-entry-button").click();
  } finally {
    controller.sessionEnded();
  }
});

test("24. F03 - Registro de entrada exitoso con producto lejano encontrado y verificación de payload", async () => {
  const client = new MockInventoryClient();
  let postEntryBody = null;

  client.productsHandler = (url) => {
    if (url.includes("query=AntibioticoLejano")) {
      return Promise.resolve({
        content: [
          {
            id: "prod-ant-lejano",
            sku: "MED-ANT-LEJ",
            name: "Antibiótico Lejano 500mg",
            unitOfMeasure: "Frasco",
            requiresBatch: true,
            active: true
          }
        ],
        page: 0,
        size: 20,
        totalElements: 1,
        totalPages: 1
      });
    }
    return Promise.resolve({
      content: [],
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0
    });
  };

  client.entryHandler = (url, options) => {
    postEntryBody = JSON.parse(options.body);
    return Promise.resolve({
      id: "entry-12345",
      branchId: postEntryBody.branchId,
      productId: postEntryBody.productId,
      productName: "Antibiótico Lejano 500mg",
      batchNumber: postEntryBody.batchNumber,
      quantity: postEntryBody.quantity,
      occurredAt: "2026-11-19T10:00:00Z"
    });
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
    controller.open();
    await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/branches"));

    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => document.querySelector("#stock-entry-branch").options.length > 1);

    const branchSelect = document.querySelector("#stock-entry-branch");
    const searchInput = document.querySelector("#stock-entry-product-search");
    const searchBtn = document.querySelector("#stock-entry-product-search-btn");
    const productSelect = document.querySelector("#stock-entry-product");
    const quantityInput = document.querySelector("#stock-entry-quantity");
    const batchNumberInput = document.querySelector("#stock-entry-batch-number");
    const expirationInput = document.querySelector("#stock-entry-expiration");
    const notesInput = document.querySelector("#stock-entry-notes");
    const form = document.querySelector("#stock-entry-form");

    // Seleccionar sucursal
    branchSelect.value = sampleBranches[0].id;

    // Buscar producto lejano
    searchInput.value = "AntibioticoLejano";
    searchBtn.click();
    await waitFor(() => productSelect.options.length === 2);

    productSelect.value = "prod-ant-lejano";
    productSelect.dispatchEvent(new Event("change"));

    quantityInput.value = "25.5";
    batchNumberInput.value = "LOTE-ANT-2026";
    expirationInput.value = "2028-06-30";
    notesInput.value = "Ingreso especial de antibiótico";

    form.dispatchEvent(new Event("submit"));
    await waitFor(() => postEntryBody !== null);

    assert(postEntryBody.branchId === sampleBranches[0].id, "Debe enviar branchId correcto");
    assert(postEntryBody.productId === "prod-ant-lejano", "Debe enviar productId del producto lejano");
    assert(postEntryBody.quantity === 25.5, "Debe enviar cantidad numérica con decimales");
    assert(postEntryBody.batchNumber === "LOTE-ANT-2026", "Debe enviar número de lote");
    assert(postEntryBody.expirationDate === "2028-06-30", "Debe enviar fecha de vencimiento");
    assert(postEntryBody.notes === "Ingreso especial de antibiótico", "Debe enviar notas");
  } finally {
    controller.sessionEnded();
  }
});

test("25. F03 - Sesión A con productos cargados → sesión B con respuesta pendiente: ninguna opción de A permanece", async () => {
  const client = new MockInventoryClient();
  let requestedUrls = [];

  // Sesión A responde de inmediato con productos de A
  client.productsHandler = (url) => {
    requestedUrls.push(url);
    return Promise.resolve({
      content: [
        { id: "prod-a1", sku: "SKU-A1", name: "Producto Sesión A 1", unitOfMeasure: "Unidad", requiresBatch: false, active: true },
        { id: "prod-a2", sku: "SKU-A2", name: "Producto Sesión A 2", unitOfMeasure: "Caja", requiresBatch: false, active: true }
      ],
      page: 0,
      size: 20,
      totalElements: 2,
      totalPages: 1
    });
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => document.querySelector("#stock-entry-product").options.length === 3);

    const productSelect = document.querySelector("#stock-entry-product");
    assert(productSelect.options.length === 3, "Sesión A debe cargar 2 productos + placeholder");
    assert(productSelect.textContent.includes("Producto Sesión A 1"), "Debe contener producto A1");

    // Terminar sesión A
    controller.sessionEnded();
    assert(productSelect.options.length === 1, "Al terminar sesión A, las opciones deben limpiarse a solo placeholder");
    assert(!productSelect.textContent.includes("Producto Sesión A"), "No debe permanecer ningún producto de sesión A");

    // Iniciar Sesión B con respuesta lenta (pendiente)
    let resolveB;
    const pendingBPromise = new Promise((resolve) => { resolveB = resolve; });
    client.productsHandler = (url) => {
      requestedUrls.push(url);
      return pendingBPromise;
    };

    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });

    // Mientras la respuesta de B está pendiente:
    assert(productSelect.options.length === 1, "Mientras carga la nueva sesión B, no deben mostrarse productos anteriores");
    assert(!productSelect.textContent.includes("Producto Sesión A"), "Ninguna opción de A debe permanecer");

    // Abrir modal en sesión B mientras sigue pendiente la petición
    document.querySelector("#new-stock-entry-button").click();
    assert(productSelect.options.length === 1, "Con modal abierto en sesión B pendiente, sigue sin productos de A");

    // Resolver B
    resolveB({
      content: [
        { id: "prod-b1", sku: "SKU-B1", name: "Producto Sesión B 1", unitOfMeasure: "Frasco", requiresBatch: false, active: true }
      ],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1
    });

    await waitFor(() => productSelect.options.length === 2);
    assert(productSelect.textContent.includes("Producto Sesión B 1"), "Debe mostrar el producto de sesión B");
    assert(!productSelect.textContent.includes("Producto Sesión A"), "Nunca debe reaparecer ningún producto de sesión A");

    document.querySelector("#cancel-stock-entry-button").click();
  } finally {
    controller.sessionEnded();
  }
});

test("26. F03 - Cierre, Escape y reapertura con respuestas tardías en diálogo de entrada", async () => {
  const client = new MockInventoryClient();
  let resolveReq1;
  const req1Promise = new Promise((resolve) => { resolveReq1 = resolve; });
  let resolveReq2;
  const req2Promise = new Promise((resolve) => { resolveReq2 = resolve; });

  let callCount = 0;
  client.productsHandler = (url) => {
    callCount++;
    if (callCount === 1) return req1Promise;
    return req2Promise;
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
    const dialog = document.querySelector("#stock-entry-dialog");
    const productSelect = document.querySelector("#stock-entry-product");

    // 1. Abrir diálogo: se dispara petición 1 lenta
    document.querySelector("#new-stock-entry-button").click();
    assert(callCount === 1, "Debe iniciar petición 1");

    // 2. Cerrar diálogo mediante Escape (evento cancel en el dialog)
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));

    // 3. Responder tardíamente la petición 1
    resolveReq1({
      content: [
        { id: "prod-stale-1", sku: "SKU-STALE-1", name: "Producto Tardío 1", unitOfMeasure: "Unidad", requiresBatch: false, active: true }
      ],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1
    });
    await new Promise((r) => setTimeout(r, 40));

    // El formulario cerrado NO debe haber sido modificado por la respuesta tardía
    assert(productSelect.options.length === 1, "Respuesta tardía no debe poblar opciones en formulario cerrado");
    assert(!productSelect.textContent.includes("Producto Tardío 1"), "No debe contener Producto Tardío 1");

    // 4. Reabrir diálogo: se dispara petición 2
    document.querySelector("#new-stock-entry-button").click();
    assert(callCount === 2, "Debe iniciar petición 2");
    assert(productSelect.options.length === 1, "Al reabrir el formulario debe estar limpio antes de responder petición 2");

    // 5. Responder petición 2
    resolveReq2({
      content: [
        { id: "prod-fresh-2", sku: "SKU-FRESH-2", name: "Producto Legítimo 2", unitOfMeasure: "Caja", requiresBatch: false, active: true }
      ],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1
    });
    await waitFor(() => productSelect.options.length === 2);

    assert(productSelect.textContent.includes("Producto Legítimo 2"), "Debe mostrar el producto legítimo de la petición 2");
    assert(!productSelect.textContent.includes("Producto Tardío 1"), "No debe contener el producto de la petición vieja invalidada");

    document.querySelector("#cancel-stock-entry-button").click();
  } finally {
    controller.sessionEnded();
  }
});

test("27. F03 - Dos registros exitosos consecutivos en la misma sesión", async () => {
  const client = new MockInventoryClient();
  let entriesSubmitted = [];
  client.entryHandler = (url, options) => {
    const body = JSON.parse(options.body);
    entriesSubmitted.push(body);
    return Promise.resolve({
      id: "entry-" + entriesSubmitted.length,
      branchId: body.branchId,
      productId: body.productId,
      productName: "Producto " + entriesSubmitted.length,
      quantity: body.quantity,
      occurredAt: "2026-11-19T10:00:00Z"
    });
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
    controller.open();
    await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/branches"));

    const dialog = document.querySelector("#stock-entry-dialog");
    const branchSelect = document.querySelector("#stock-entry-branch");
    const productSelect = document.querySelector("#stock-entry-product");
    const quantityInput = document.querySelector("#stock-entry-quantity");
    const saveBtn = document.querySelector("#save-stock-entry-button");
    const form = document.querySelector("#stock-entry-form");
    const notice = document.querySelector("#product-notice");

    // Registro 1
    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => productSelect.options.length > 1);

    branchSelect.value = sampleBranches[0].id;
    productSelect.value = sampleActiveProductsResponse.content[1].id; // Gasas (sin lote)
    productSelect.dispatchEvent(new Event("change"));
    quantityInput.value = "10.0";

    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await waitFor(() => entriesSubmitted.length === 1 && !notice.hidden && !dialog.hasAttribute("open"));
    assert(entriesSubmitted.length === 1, "Debe registrarse la primera entrada");
    assert(!saveBtn.disabled, "El botón de guardar debe estar habilitado tras primera entrada");

    // Registro 2 (en la misma sesión sin cerrar sesión)
    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => productSelect.options.length > 1);
    assert(dialog.hasAttribute("open"), "El diálogo debe abrirse para la segunda entrada");

    branchSelect.value = sampleBranches[0].id;
    productSelect.value = sampleActiveProductsResponse.content[1].id;
    productSelect.dispatchEvent(new Event("change"));
    quantityInput.value = "20.0";

    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await waitFor(() => entriesSubmitted.length === 2 && !dialog.hasAttribute("open"));
    assert(entriesSubmitted.length === 2, "Debe permitirse y registrarse la segunda entrada consecutiva sin cerrar sesión");
    assert(entriesSubmitted[1].quantity === 20.0, "Segunda entrada debe enviar la cantidad correspondiente");
    assert(!saveBtn.disabled, "El botón de guardar debe estar habilitado tras segunda entrada");
  } finally {
    controller.sessionEnded();
  }
});

test("28. F03 - Cancelación durante envío, reapertura y respuesta antigua tardía", async () => {
  const client = new MockInventoryClient();
  let resolveSlowEntry1;
  const slowEntry1Promise = new Promise((resolve) => { resolveSlowEntry1 = resolve; });

  client.entryHandler = () => slowEntry1Promise;

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
    controller.open();
    await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/branches"));

    const dialog = document.querySelector("#stock-entry-dialog");
    const branchSelect = document.querySelector("#stock-entry-branch");
    const productSelect = document.querySelector("#stock-entry-product");
    const quantityInput = document.querySelector("#stock-entry-quantity");
    const saveBtn = document.querySelector("#save-stock-entry-button");
    const form = document.querySelector("#stock-entry-form");
    const notice = document.querySelector("#product-notice");

    // Iniciar envío 1
    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => productSelect.options.length > 1);

    branchSelect.value = sampleBranches[0].id;
    productSelect.value = sampleActiveProductsResponse.content[1].id;
    productSelect.dispatchEvent(new Event("change"));
    quantityInput.value = "15.0";

    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/entries"));
    assert(saveBtn.disabled, "El botón debe deshabilitarse durante el envío 1");

    // Cancelar diálogo durante el envío
    document.querySelector("#cancel-stock-entry-button").click();
    assert(!dialog.hasAttribute("open"), "El diálogo debe cerrarse al cancelar");

    // Reabrir diálogo para un formulario nuevo
    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => productSelect.options.length > 1);
    assert(dialog.hasAttribute("open"), "El diálogo reabierto debe estar abierto");
    assert(!saveBtn.disabled, "El botón debe estar habilitado en el formulario reabierto");

    // Responde tardíamente la respuesta del envío 1 cancelado
    resolveSlowEntry1({
      id: "stale-entry-1",
      quantity: 15.0,
      productName: "Gasas Esterilizadas"
    });
    await new Promise((r) => setTimeout(r, 50));

    // La respuesta vieja no debe:
    // 1. Cerrar el diálogo reabierto
    assert(dialog.hasAttribute("open"), "La respuesta vieja no debe cerrar el formulario reabierto");
    // 2. Mostrar aviso de éxito en la vista
    assert(notice.hidden, "La respuesta vieja no debe mostrar aviso de éxito");
    // 3. Alterar el botón de guardar
    assert(!saveBtn.disabled, "La respuesta vieja no debe alterar el botón de guardar del formulario reabierto");

    document.querySelector("#cancel-stock-entry-button").click();
  } finally {
    controller.sessionEnded();
  }
});

test("29. F03 - Una respuesta antigua no altera el botón de un envío nuevo", async () => {
  const client = new MockInventoryClient();
  let resolveSlowEntry1;
  let resolveSlowEntry2;
  let entryCalls = 0;

  client.entryHandler = () => {
    entryCalls++;
    if (entryCalls === 1) {
      return new Promise((resolve) => { resolveSlowEntry1 = resolve; });
    }
    return new Promise((resolve) => { resolveSlowEntry2 = resolve; });
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
    controller.open();
    await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/branches"));

    const dialog = document.querySelector("#stock-entry-dialog");
    const branchSelect = document.querySelector("#stock-entry-branch");
    const productSelect = document.querySelector("#stock-entry-product");
    const quantityInput = document.querySelector("#stock-entry-quantity");
    const saveBtn = document.querySelector("#save-stock-entry-button");
    const form = document.querySelector("#stock-entry-form");

    // Envío 1
    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => productSelect.options.length > 1);

    branchSelect.value = sampleBranches[0].id;
    productSelect.value = sampleActiveProductsResponse.content[1].id;
    productSelect.dispatchEvent(new Event("change"));
    quantityInput.value = "10.0";

    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await waitFor(() => entryCalls === 1);
    assert(saveBtn.disabled, "Botón debe estar deshabilitado durante envío 1");

    // Cancelar diálogo mediante evento cancel (Escape)
    dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    assert(!dialog.hasAttribute("open"), "Diálogo debe cerrarse al pulsar Escape");

    // Reabrir e iniciar Envío 2
    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => productSelect.options.length > 1);

    branchSelect.value = sampleBranches[0].id;
    productSelect.value = sampleActiveProductsResponse.content[1].id;
    productSelect.dispatchEvent(new Event("change"));
    quantityInput.value = "20.0";

    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await waitFor(() => entryCalls === 2);
    assert(saveBtn.disabled, "Botón debe estar deshabilitado durante envío 2");

    // Ahora responde tardíamente el envío 1 viejo
    resolveSlowEntry1({ id: "entry-old", quantity: 10.0, productName: "Gasas" });
    await new Promise((r) => setTimeout(r, 50));

    // El botón del envío 2 DEBE PERMANECER DESHABILITADO durante su envío en curso
    assert(saveBtn.disabled, "Una respuesta antigua nunca debe habilitar el botón de un formulario nuevo que esté enviándose");
    assert(dialog.hasAttribute("open"), "Una respuesta antigua no debe cerrar el diálogo del envío 2 en curso");

    // Resuelve el envío 2
    resolveSlowEntry2({ id: "entry-new", quantity: 20.0, productName: "Gasas" });
    await waitFor(() => !dialog.hasAttribute("open"));
    assert(!saveBtn.disabled, "El botón debe rehabilitarse solo cuando el envío 2 propietario finaliza");
  } finally {
    controller.sessionEnded();
  }
});

test("30. F03 - Error de guardado y reintento exitoso en el mismo formulario", async () => {
  const client = new MockInventoryClient();
  let attempt = 0;

  client.entryHandler = () => {
    attempt++;
    if (attempt === 1) {
      return Promise.reject(new ApiRequestError({
        kind: "HTTP",
        status: 409,
        code: "CONFLICT",
        message: "Conflicto simulado en guardado"
      }));
    }
    return Promise.resolve({
      id: "entry-retry-ok",
      quantity: 12.0,
      productName: "Gasas Esterilizadas"
    });
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
    controller.open();
    await waitFor(() => client.calls.some((c) => c.input === "/api/v1/inventory/branches"));

    const dialog = document.querySelector("#stock-entry-dialog");
    const branchSelect = document.querySelector("#stock-entry-branch");
    const productSelect = document.querySelector("#stock-entry-product");
    const quantityInput = document.querySelector("#stock-entry-quantity");
    const saveBtn = document.querySelector("#save-stock-entry-button");
    const form = document.querySelector("#stock-entry-form");
    const formError = document.querySelector("#stock-entry-form-error");
    const notice = document.querySelector("#product-notice");

    document.querySelector("#new-stock-entry-button").click();
    await waitFor(() => productSelect.options.length > 1);

    branchSelect.value = sampleBranches[0].id;
    productSelect.value = sampleActiveProductsResponse.content[1].id;
    productSelect.dispatchEvent(new Event("change"));
    quantityInput.value = "12.0";

    // Intento 1: falla con 409
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await waitFor(() => !formError.hidden);
    assert(formError.textContent.includes("Conflicto simulado en guardado"), "Debe mostrar el mensaje de error del fallo");
    assert(dialog.hasAttribute("open"), "El diálogo debe mantenerse abierto ante error para permitir reintento");
    assert(!saveBtn.disabled, "El botón de guardar debe rehabilitarse tras error");

    // Intento 2 (reintento en el mismo formulario sin cerrar)
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await waitFor(() => !notice.hidden && !dialog.hasAttribute("open"));
    assert(attempt === 2, "Debe realizarse el segundo intento");
    assert(notice.textContent.includes("Entrada registrada exitosamente"), "Debe mostrar aviso de éxito tras reintento");
    assert(!saveBtn.disabled, "El botón debe quedar habilitado");
  } finally {
    controller.sessionEnded();
  }
});

test("31. F04: Navegación de pestañas con teclado completo, retorno circular y foco distinto de selección hasta activar", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  try {
    controller.sessionReady({
      authorities: ["INVENTORY_READ", "PRODUCT_READ"]
    });
    controller.open();

    const tablist = document.querySelector("#inventory-tabs");
    const tabStocks = document.querySelector("#tab-branch-stocks");
    const tabCatalog = document.querySelector("#tab-products-catalog");
    const paneStocks = document.querySelector("#pane-branch-stocks");
    const paneCatalog = document.querySelector("#pane-products-catalog");

    // Estado inicial: tablist y pestaña stocks seleccionada
    assert(tablist.getAttribute("role") === "tablist", "Debe tener role=tablist");
    assert(tablist.getAttribute("aria-label") === "Pestañas de inventario", "Debe tener nombre accesible");
    assert(tabStocks.getAttribute("aria-selected") === "true", "Pestaña stocks debe estar seleccionada inicialmente");
    assert(tabStocks.getAttribute("tabindex") === "0", "Pestaña activa debe tener tabindex=0");
    assert(tabStocks.classList.contains("active"), "Pestaña activa debe tener clase active");
    assert(tabCatalog.getAttribute("aria-selected") === "false", "Pestaña catálogo debe estar no seleccionada");
    assert(tabCatalog.getAttribute("tabindex") === "-1", "Pestaña inactiva debe tener tabindex=-1");
    assert(!tabCatalog.classList.contains("active"), "Pestaña inactiva no debe tener clase active");
    assert(!paneStocks.hidden, "Panel stocks debe ser visible");
    assert(paneCatalog.hidden, "Panel catálogo debe estar oculto");
    assert(paneCatalog.getAttribute("tabindex") === "-1", "Panel inactivo debe tener tabindex=-1");

    const initialCatalogCalls = client.calls.filter((c) => c.input.startsWith("/api/v1/products")).length;

    // 1. Flecha derecha: mueve foco a catálogo sin activar
    tabStocks.focus();
    tabStocks.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));

    assert(document.activeElement === tabCatalog, "Flecha derecha debe mover el foco a la pestaña de catálogo");
    assert(tabCatalog.getAttribute("tabindex") === "0", "Pestaña enfocada debe tener tabindex=0");
    assert(tabStocks.getAttribute("tabindex") === "-1", "Pestaña previa debe tener tabindex=-1");
    // Foco distinto de selección:
    assert(tabCatalog.getAttribute("aria-selected") === "false", "Catálogo NO debe estar seleccionado aún (activación manual)");
    assert(tabStocks.getAttribute("aria-selected") === "true", "Stocks debe seguir seleccionado");
    assert(!paneStocks.hidden, "Panel de stocks debe seguir visible");
    assert(paneCatalog.hidden, "Panel de catálogo debe seguir oculto");
    // Sin peticiones:
    const catalogCallsAfterArrow = client.calls.filter((c) => c.input.startsWith("/api/v1/products")).length;
    assert(catalogCallsAfterArrow === initialCatalogCalls, "Mover foco con flechas no debe lanzar peticiones");

    // 2. Retorno circular: Flecha derecha desde última pestaña vuelve a la primera
    tabCatalog.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    assert(document.activeElement === tabStocks, "Flecha derecha desde la última pestaña debe retornar circularmente a la primera");
    assert(tabStocks.getAttribute("tabindex") === "0", "Stocks vuelve a tener tabindex=0");
    assert(tabCatalog.getAttribute("tabindex") === "-1", "Catálogo vuelve a tener tabindex=-1");

    // 3. Retorno circular inverso: Flecha izquierda desde primera pestaña va a la última
    tabStocks.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    assert(document.activeElement === tabCatalog, "Flecha izquierda desde primera pestaña debe ir circularmente a la última");

    // 4. Tecla Home: enfoca la primera pestaña permitida
    tabCatalog.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    assert(document.activeElement === tabStocks, "Tecla Home debe enfocar la primera pestaña permitida");

    // 5. Tecla End: enfoca la última pestaña permitida
    tabStocks.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    assert(document.activeElement === tabCatalog, "Tecla End debe enfocar la última pestaña permitida");

    // 6. Enter activa la pestaña enfocada
    tabCatalog.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    assert(tabCatalog.getAttribute("aria-selected") === "true", "Enter debe activar la pestaña enfocada");
    assert(tabCatalog.getAttribute("tabindex") === "0", "Catálogo activado debe tener tabindex=0");
    assert(tabCatalog.classList.contains("active"), "Catálogo activado debe tener clase active");
    assert(tabStocks.getAttribute("aria-selected") === "false", "Stocks debe quedar deseleccionado");
    assert(tabStocks.getAttribute("tabindex") === "-1", "Stocks inactivo debe tener tabindex=-1");
    assert(!tabStocks.classList.contains("active"), "Stocks inactivo no debe tener clase active");
    assert(!paneCatalog.hidden, "Panel catálogo debe ser visible tras activación");
    assert(paneCatalog.getAttribute("tabindex") === "0", "Panel activo debe tener tabindex=0");
    assert(paneStocks.hidden, "Panel stocks debe estar oculto tras activación");
    assert(paneStocks.getAttribute("tabindex") === "-1", "Panel inactivo debe tener tabindex=-1");

    // Comprobar que tras Enter se disparó la carga de catálogo
    await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products")));
  } finally {
    controller.sessionEnded();
  }
});

test("32. F04: Activación con Espacio y ausencia de peticiones duplicadas por clic o doble activación", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  try {
    controller.sessionReady({
      authorities: ["INVENTORY_READ", "PRODUCT_READ"]
    });
    controller.open();

    const tabStocks = document.querySelector("#tab-branch-stocks");
    const tabCatalog = document.querySelector("#tab-products-catalog");

    // Activar catálogo primero
    tabCatalog.click();
    await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products")));
    const initialProductCalls = client.calls.filter((c) => c.input.startsWith("/api/v1/products")).length;

    // Presionar Enter en la pestaña de catálogo ya activa: no debe generar peticiones duplicadas
    tabCatalog.focus();
    tabCatalog.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    const productCallsAfterEnter = client.calls.filter((c) => c.input.startsWith("/api/v1/products")).length;
    assert(productCallsAfterEnter === initialProductCalls, "Activar pestaña ya activa no debe disparar peticiones duplicadas");

    // Navegar con flecha izquierda a stocks y activar con Espacio
    tabCatalog.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    assert(document.activeElement === tabStocks, "Debe enfocar stocks");
    assert(tabStocks.getAttribute("aria-selected") === "false", "Stocks no debe estar seleccionado antes de presionar Espacio");

    const initialBranchCalls = client.calls.filter((c) => c.input === "/api/v1/inventory/branches").length;
    tabStocks.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));

    assert(tabStocks.getAttribute("aria-selected") === "true", "Espacio debe activar la pestaña enfocada");
    assert(tabCatalog.getAttribute("aria-selected") === "false", "Catálogo queda deseleccionado");

    const branchCallsAfterSpace = client.calls.filter((c) => c.input === "/api/v1/inventory/branches").length;
    assert(branchCallsAfterSpace === initialBranchCalls, "No debe duplicar carga de sucursales si ya estaban cargadas");
  } finally {
    controller.sessionEnded();
  }
});

test("33. F04: Único punto de entrada por Tab, restauración al salir y panel inactivo fuera del recorrido", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  try {
    controller.sessionReady({
      authorities: ["INVENTORY_READ", "PRODUCT_READ"]
    });
    controller.open();

    const tabStocks = document.querySelector("#tab-branch-stocks");
    const tabCatalog = document.querySelector("#tab-products-catalog");
    const paneStocks = document.querySelector("#pane-branch-stocks");
    const paneCatalog = document.querySelector("#pane-products-catalog");

    // Único punto de entrada por Tab en reposo
    const tabStopCount = [tabStocks, tabCatalog].filter((t) => t.getAttribute("tabindex") === "0").length;
    assert(tabStopCount === 1, `Debe haber exactamente un punto de entrada por Tab en el tablist, hubo: ${tabStopCount}`);
    assert(tabStocks.getAttribute("tabindex") === "0", "El punto de entrada debe ser la pestaña seleccionada");

    // Mover foco a catálogo sin activar
    tabStocks.focus();
    tabStocks.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    assert(document.activeElement === tabCatalog, "Foco en catálogo");
    assert(tabCatalog.getAttribute("tabindex") === "0", "Catálogo tiene tabindex=0 temporalmente mientras tiene foco");

    // Simular que el usuario hace Tab fuera del tablist (blur/focusout sin activar)
    tabCatalog.dispatchEvent(new Event("blur"));
    document.querySelector("#products-back-button").focus();

    // En microtask, se debe restaurar el tabindex a la pestaña seleccionada
    await new Promise((r) => queueMicrotask(r));

    assert(tabStocks.getAttribute("tabindex") === "0", "Al salir del tablist, tabindex=0 debe restaurarse a la pestaña activa");
    assert(tabCatalog.getAttribute("tabindex") === "-1", "La pestaña inactiva debe volver a tabindex=-1");

    // El panel inactivo debe estar fuera del recorrido de foco (hidden y tabindex=-1)
    assert(paneCatalog.hidden, "Panel catálogo inactivo debe tener hidden");
    assert(paneCatalog.getAttribute("tabindex") === "-1", "Panel catálogo inactivo debe tener tabindex=-1");
    assert(!paneStocks.hidden, "Panel stocks activo no debe tener hidden");
    assert(paneStocks.getAttribute("tabindex") === "0", "Panel stocks activo debe tener tabindex=0");
  } finally {
    controller.sessionEnded();
  }
});

test("34. F04: Permisos - solo PRODUCT_READ muestra una sola pestaña y navegación circular sobre sí misma", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  try {
    controller.sessionReady({
      authorities: ["PRODUCT_READ"]
    });
    controller.open();

    const tabStocks = document.querySelector("#tab-branch-stocks");
    const tabCatalog = document.querySelector("#tab-products-catalog");
    const paneStocks = document.querySelector("#pane-branch-stocks");
    const paneCatalog = document.querySelector("#pane-products-catalog");

    assert(tabStocks.hidden, "Pestaña stocks debe estar oculta");
    assert(!tabCatalog.hidden, "Pestaña catálogo debe estar visible");
    assert(tabCatalog.getAttribute("aria-selected") === "true", "Catálogo debe ser la pestaña activa");
    assert(tabCatalog.getAttribute("tabindex") === "0", "Catálogo debe tener tabindex=0");
    assert(tabStocks.getAttribute("tabindex") === "-1", "Stocks oculta debe tener tabindex=-1");

    assert(!paneCatalog.hidden, "Panel catálogo debe ser visible");
    assert(paneStocks.hidden, "Panel stocks debe estar oculto");

    // Con una sola pestaña permitida: flechas izquierda/derecha/home/end se mantienen en catálogo
    tabCatalog.focus();
    tabCatalog.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    assert(document.activeElement === tabCatalog, "Flecha derecha debe mantenerse en catálogo");

    tabCatalog.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }));
    assert(document.activeElement === tabCatalog, "Flecha izquierda debe mantenerse en catálogo");

    tabCatalog.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }));
    assert(document.activeElement === tabCatalog, "Home debe mantenerse en catálogo");

    tabCatalog.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }));
    assert(document.activeElement === tabCatalog, "End debe mantenerse en catálogo");

    // Intento programático de switchTab a branch-stocks sin permiso debe ser ignorado
    controller.switchTab("branch-stocks");
    assert(tabCatalog.getAttribute("aria-selected") === "true", "Catálogo debe continuar seleccionado");
    assert(paneStocks.hidden, "Panel stocks debe permanecer oculto");
    assert(!paneCatalog.hidden, "Panel catálogo debe permanecer visible");
  } finally {
    controller.sessionEnded();
  }
});

test("35. F04: Permisos - solo INVENTORY_READ muestra una sola pestaña e ignora switchTab no autorizado", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  try {
    controller.sessionReady({
      authorities: ["INVENTORY_READ"]
    });
    controller.open();

    const tabStocks = document.querySelector("#tab-branch-stocks");
    const tabCatalog = document.querySelector("#tab-products-catalog");
    const paneStocks = document.querySelector("#pane-branch-stocks");
    const paneCatalog = document.querySelector("#pane-products-catalog");

    assert(!tabStocks.hidden, "Pestaña stocks debe estar visible");
    assert(tabCatalog.hidden, "Pestaña catálogo debe estar oculta");
    assert(tabStocks.getAttribute("aria-selected") === "true", "Stocks debe estar activo");
    assert(!paneStocks.hidden, "Panel stocks visible");
    assert(paneCatalog.hidden, "Panel catálogo oculto");

    // Con una sola pestaña permitida: flechas se mantienen en stocks
    tabStocks.focus();
    tabStocks.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    assert(document.activeElement === tabStocks, "Flecha derecha se mantiene en stocks");

    // Intento programático de switchTab a products-catalog sin permiso debe ser ignorado
    controller.switchTab("products-catalog");
    assert(tabStocks.getAttribute("aria-selected") === "true", "Stocks debe seguir seleccionado");
    assert(!paneStocks.hidden, "Panel stocks sigue visible");
    assert(paneCatalog.hidden, "Panel catálogo sigue oculto");
  } finally {
    controller.sessionEnded();
  }
});

test("36. F04: Permisos - sin INVENTORY_READ ni PRODUCT_READ ambas pestañas quedan inactivas", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  try {
    controller.sessionReady({
      authorities: ["CONSULTATION_READ"]
    });

    const tabStocks = document.querySelector("#tab-branch-stocks");
    const tabCatalog = document.querySelector("#tab-products-catalog");
    const paneStocks = document.querySelector("#pane-branch-stocks");
    const paneCatalog = document.querySelector("#pane-products-catalog");

    assert(tabStocks.hidden, "Pestaña stocks debe estar oculta");
    assert(tabCatalog.hidden, "Pestaña catálogo debe estar oculta");
    assert(paneStocks.hidden, "Panel stocks debe estar oculto");
    assert(paneCatalog.hidden, "Panel catálogo debe estar oculto");
    assert(tabStocks.getAttribute("aria-selected") === "false", "Stocks no seleccionado");
    assert(tabCatalog.getAttribute("aria-selected") === "false", "Catálogo no seleccionado");

    // Llamadas programáticas deben ser ignoradas
    controller.switchTab("branch-stocks");
    controller.switchTab("products-catalog");
    assert(paneStocks.hidden, "Panel stocks sigue oculto");
    assert(paneCatalog.hidden, "Panel catálogo sigue oculto");
  } finally {
    controller.sessionEnded();
  }
});

test("37. F04: Navegación desde dashboard con openWithBranchAndStatus respeta permisos y no roba foco", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  try {
    controller.sessionReady({
      authorities: ["INVENTORY_READ", "PRODUCT_READ"]
    });

    // Poner foco en un control externo antes de navegar desde dashboard
    const backBtn = document.querySelector("#products-back-button");
    backBtn.focus();

    await controller.openWithBranchAndStatus(sampleBranches[1].id, "ALERTA_STOCK");

    const tabStocks = document.querySelector("#tab-branch-stocks");
    assert(tabStocks.getAttribute("aria-selected") === "true", "Stocks debe activarse");
    assert(document.activeElement !== tabStocks, "Apertura programática no debe robar foco a la pestaña");

    const branchFilter = document.querySelector("#stock-branch-filter");
    const statusFilter = document.querySelector("#stock-status-filter");
    assert(branchFilter.value === sampleBranches[1].id, "Sucursal seleccionada correctamente");
    assert(statusFilter.value === "ALERTA_STOCK", "Filtro de estado aplicado correctamente");
  } finally {
    controller.sessionEnded();
  }
});

test("38. F04: Ausencia de regresiones en F03 (búsqueda remota y modal de entrada en inventario)", async () => {
  const client = new MockInventoryClient();
  const controller = createProductsController({ document, client });

  try {
    controller.sessionReady({
      authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"]
    });
    controller.open();

    const newEntryBtn = document.querySelector("#new-stock-entry-button");
    assert(!newEntryBtn.hidden, "Botón de nueva entrada debe estar visible con INVENTORY_ENTRY");

    newEntryBtn.click();
    const productSelect = document.querySelector("#stock-entry-product");
    const searchInput = document.querySelector("#stock-entry-product-search");
    await waitFor(() => productSelect.options.length > 1);

    assert(searchInput !== null, "Input de búsqueda remota de F03 debe existir");
    assert(productSelect.options.length > 1, "Selector de productos de F03 debe poblarse normalmente");
  } finally {
    controller.sessionEnded();
  }
});

test("39. REDISEÑO-06: Paginación a 6 registros por página (size=6 en petición)", async () => {
  let capturedUrl = "";
  const client = {
    async requestJson(url) {
      capturedUrl = url;
      if (url === "/api/v1/inventory/branches") {
        return [{ id: "b1", name: "Sede Central", active: true }];
      }
      return {
        content: [],
        page: 0,
        size: 6,
        totalElements: 0,
        totalPages: 0,
        summary: { totalProducts: 0, normalStock: 0, lowStock: 0, criticalStock: 0, outOfStock: 0, withoutInventory: 0, nearExpiry: 0, expired: 0 }
      };
    }
  };
  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ"] });
    controller.open();
    await controller.loadBranches();
    const branchFilter = document.querySelector("#stock-branch-filter");
    branchFilter.value = "b1";
    await controller.searchStocks(0);
    assert(capturedUrl.includes("size=6"), `La petición a la API debe incluir size=6, recibido: ${capturedUrl}`);
  } finally {
    controller.sessionEnded();
  }
});

test("40. REDISEÑO-06: Indicadores muestran '—' antes de disponer de datos o en error, y números solo tras response.summary", async () => {
  let shouldFail = false;
  const client = {
    async requestJson(url) {
      if (url === "/api/v1/inventory/branches") {
        return [{ id: "b1", name: "Sede Central", active: true }];
      }
      if (shouldFail) {
        throw new Error("Simulated network failure");
      }
      return {
        content: [{
          id: "p1", name: "Amoxicilina", sku: "MED-001", category: "Antibióticos", type: "MEDICAMENTO",
          currentStock: 5, minimumStock: 10, unitOfMeasure: "frascos", requiresBatch: false,
          stockStatus: "CRITICO", expirationStatus: "NO_APLICA", hasInventoryRecord: true
        }],
        page: 0,
        size: 6,
        totalElements: 1,
        totalPages: 1,
        summary: { totalProducts: 15, normalStock: 8, lowStock: 3, criticalStock: 2, outOfStock: 1, withoutInventory: 1, nearExpiry: 2, expired: 1 }
      };
    }
  };
  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ"] });
    controller.open();
    // Estado inicial: deben ser '—'
    assert(document.querySelector("#stock-kpi-total").textContent === "—", "Total KPI debe ser '—' antes de buscar");
    assert(document.querySelector("#stock-kpi-critical").textContent === "—", "Critical KPI debe ser '—' antes de buscar");
    assert(document.querySelector("#stock-alerts-critical-count").textContent === "—", "Alerts critical count debe ser '—' antes de buscar");

    await controller.loadBranches();
    document.querySelector("#stock-branch-filter").value = "b1";
    await controller.searchStocks(0);

    // Tras response.summary: deben mostrar los números reales de summary
    assert(document.querySelector("#stock-kpi-total").textContent === "15", "Total KPI debe ser 15 tras summary");
    assert(document.querySelector("#stock-kpi-critical").textContent === "2", "Critical KPI debe ser 2 tras summary");
    assert(document.querySelector("#stock-alerts-critical-count").textContent === "2", "Alerts critical count debe ser 2 tras summary");

    // En caso de error: debe volver a '—' y nunca mostrar 0
    shouldFail = true;
    await controller.searchStocks(0);
    assert(document.querySelector("#stock-kpi-total").textContent === "—", "Total KPI debe restablecerse a '—' en error");
    assert(document.querySelector("#stock-kpi-critical").textContent === "—", "Critical KPI debe restablecerse a '—' en error");
    assert(document.querySelector("#stock-alerts-critical-count").textContent === "—", "Alerts critical count debe restablecerse a '—' en error");
  } finally {
    controller.sessionEnded();
  }
});

test("41. REDISEÑO-06: Panel de alertas operativas conmuta estado vacío/activo según summary", async () => {
  let summaryMode = "empty";
  const client = {
    async requestJson(url) {
      if (url === "/api/v1/inventory/branches") {
        return [{ id: "b1", name: "Sede Central", active: true }];
      }
      if (summaryMode === "empty") {
        return {
          content: [],
          page: 0,
          size: 6,
          totalElements: 0,
          totalPages: 0,
          summary: { totalProducts: 10, normalStock: 10, lowStock: 0, criticalStock: 0, outOfStock: 0, withoutInventory: 0, nearExpiry: 0, expired: 0 }
        };
      }
      return {
        content: [],
        page: 0,
        size: 6,
        totalElements: 0,
        totalPages: 0,
        summary: { totalProducts: 10, normalStock: 5, lowStock: 2, criticalStock: 2, outOfStock: 1, withoutInventory: 0, nearExpiry: 1, expired: 1 }
      };
    }
  };
  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ"] });
    controller.open();
    await controller.loadBranches();
    document.querySelector("#stock-branch-filter").value = "b1";

    // 1. Sin alertas operativas (critical=0, nearExpiry=0, expired=0)
    await controller.searchStocks(0);
    const emptyBox = document.querySelector("#stock-alerts-empty-box");
    const activeBox = document.querySelector("#stock-alerts-active-box");
    assert(!emptyBox.hidden, "Empty box de alertas debe estar visible cuando no hay alertas");
    assert(activeBox.hidden, "Active box de alertas debe estar oculto cuando no hay alertas");

    // 2. Con alertas activas (critical=2, nearExpiry=1, expired=1)
    summaryMode = "active";
    await controller.searchStocks(0);
    assert(emptyBox.hidden, "Empty box de alertas debe estar oculto cuando hay alertas");
    assert(!activeBox.hidden, "Active box de alertas debe estar visible cuando hay alertas");
    assert(document.querySelector("#stock-alerts-critical-count").textContent === "2", "Badge crítico en panel debe ser 2");
    assert(document.querySelector("#stock-alerts-near-expiry-count").textContent === "1", "Badge por vencer en panel debe ser 1");
    assert(document.querySelector("#stock-alerts-expired-count").textContent === "1", "Badge vencido en panel debe ser 1");
  } finally {
    controller.sessionEnded();
  }
});

test("42. REDISEÑO-06: Descarte de respuestas tardías al cambiar de sucursal durante petición en vuelo", async () => {
  let resolveBranch1;
  const client = {
    async requestJson(url) {
      if (url === "/api/v1/inventory/branches") {
        return [
          { id: "b1", name: "Sede 1", active: true },
          { id: "b2", name: "Sede 2", active: true }
        ];
      }
      if (url.includes("branchId=b1")) {
        return new Promise((resolve) => {
          resolveBranch1 = () => resolve({
            content: [{ id: "p1", name: "Producto Sede 1", sku: "P-1", category: "A", type: "MEDICAMENTO", currentStock: 1, minimumStock: 1, requiresBatch: false, stockStatus: "NORMAL", expirationStatus: "NO_APLICA", hasInventoryRecord: true }],
            page: 0,
            size: 6,
            totalElements: 1,
            totalPages: 1,
            summary: { totalProducts: 1, normalStock: 1, lowStock: 0, criticalStock: 0, outOfStock: 0, withoutInventory: 0, nearExpiry: 0, expired: 0 }
          });
        });
      }
      if (url.includes("branchId=b2")) {
        return {
          content: [{ id: "p2", name: "Producto Sede 2", sku: "P-2", category: "B", type: "MEDICAMENTO", currentStock: 2, minimumStock: 1, requiresBatch: false, stockStatus: "NORMAL", expirationStatus: "NO_APLICA", hasInventoryRecord: true }],
          page: 0,
          size: 6,
          totalElements: 1,
          totalPages: 1,
          summary: { totalProducts: 2, normalStock: 2, lowStock: 0, criticalStock: 0, outOfStock: 0, withoutInventory: 0, nearExpiry: 0, expired: 0 }
        };
      }
      return { content: [] };
    }
  };
  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ"] });
    controller.open();
    await controller.loadBranches();
    const branchFilter = document.querySelector("#stock-branch-filter");

    // Iniciar búsqueda en Sede 1 (se queda en vuelo)
    branchFilter.value = "b1";
    const p1Promise = controller.searchStocks(0);

    // Cambiar inmediatamente a Sede 2 y buscar
    branchFilter.value = "b2";
    await controller.searchStocks(0);

    assert(document.querySelector("#stock-kpi-total").textContent === "2", "Debe mostrar resumen de Sede 2 (2 productos)");

    // Resolver la petición vieja de Sede 1
    resolveBranch1();
    await p1Promise;

    // Comprobar que no sobrescribió los datos de Sede 2
    assert(document.querySelector("#stock-kpi-total").textContent === "2", "Respuesta tardía de Sede 1 no debe sobrescribir Sede 2");
  } finally {
    controller.sessionEnded();
  }
});

test("43. REDISEÑO-06: Independencia estricta de permisos PRODUCT_READ, PRODUCT_CREATE, INVENTORY_READ, INVENTORY_ENTRY", async () => {
  const client = {
    async requestJson(url) {
      if (url === "/api/v1/inventory/branches") return [{ id: "b1", name: "Sede 1", active: true }];
      return {
        content: [{ id: "p1", productId: "p1", name: "Producto 1", sku: "P-1", category: "A", type: "MEDICAMENTO", currentStock: 1, minimumStock: 1, requiresBatch: false, stockStatus: "NORMAL", expirationStatus: "NO_APLICA", hasInventoryRecord: true }],
        page: 0,
        size: 6,
        totalElements: 1,
        totalPages: 1,
        summary: { totalProducts: 1, normalStock: 1, lowStock: 0, criticalStock: 0, outOfStock: 0, withoutInventory: 0, nearExpiry: 0, expired: 0 }
      };
    }
  };
  const controller = createProductsController({ document, client });
  try {
    // 1. Solo INVENTORY_READ (sin INVENTORY_ENTRY ni PRODUCT_CREATE)
    controller.sessionReady({ authorities: ["INVENTORY_READ"] });
    controller.open();
    await controller.loadBranches();
    document.querySelector("#stock-branch-filter").value = "b1";
    await controller.searchStocks(0);

    const newProductBtn = document.querySelector("#new-product-button");
    const newEntryBtn = document.querySelector("#new-stock-entry-button");
    const rowEntryBtn = document.querySelector(".pc-stock-entry-row-btn");

    assert(newProductBtn.hidden, "Botón nuevo producto debe estar oculto sin PRODUCT_CREATE");
    assert(newEntryBtn.hidden, "Botón nueva entrada debe estar oculto sin INVENTORY_ENTRY");
    assert(!rowEntryBtn, "Botón de acción en fila no debe existir sin INVENTORY_ENTRY");

    // 2. Con INVENTORY_ENTRY: botón de cabecera y botón en fila deben mostrarse
    controller.sessionEnded();
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
    controller.open();
    await controller.loadBranches();
    document.querySelector("#stock-branch-filter").value = "b1";
    await controller.searchStocks(0);

    const newEntryBtn2 = document.querySelector("#new-stock-entry-button");
    const rowEntryBtn2 = document.querySelector(".pc-stock-entry-row-btn");
    assert(!newEntryBtn2.hidden, "Botón nueva entrada debe estar visible con INVENTORY_ENTRY");
    assert(rowEntryBtn2 !== null, "Botón de acción en fila debe estar presente con INVENTORY_ENTRY");
  } finally {
    controller.sessionEnded();
  }
});

test("44. REDISEÑO-06: Panel de alertas se activa ante stock bajo únicamente (sin críticos ni vencidos)", async () => {
  const client = {
    async requestJson(url) {
      if (url === "/api/v1/inventory/branches") return [{ id: "b1", name: "Sede Central", active: true }];
      return {
        content: [{ id: "p-low", productId: "p-low", name: "Producto Bajo", sku: "P-LOW", category: "A", type: "MEDICAMENTO", unitOfMeasure: "Caja", currentStock: 2, minimumStock: 10, requiresBatch: false, stockStatus: "BAJO", expirationStatus: "NO_APLICA", hasInventoryRecord: true }],
        page: 0,
        size: 6,
        totalElements: 1,
        totalPages: 1,
        summary: { totalProducts: 1, normalStock: 0, lowStock: 1, criticalStock: 0, outOfStock: 0, withoutInventory: 0, nearExpiry: 0, expired: 0 }
      };
    }
  };
  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ"] });
    controller.open();
    await controller.loadBranches();
    document.querySelector("#stock-branch-filter").value = "b1";
    await controller.searchStocks(0);

    const activeBox = document.querySelector("#stock-alerts-active-box");
    const emptyBox = document.querySelector("#stock-alerts-empty-box");
    const unavailableBox = document.querySelector("#stock-alerts-unavailable-box");

    assert(!activeBox.hidden, "Panel de alertas debe activarse cuando hay stock bajo");
    assert(emptyBox.hidden, "Caja 'sin alertas' debe estar oculta si hay stock bajo");
    assert(unavailableBox.hidden, "Caja 'no disponible' debe estar oculta con respuesta válida");
    assert(document.querySelector("#stock-kpi-low").textContent === "1", "KPI Stock bajo debe mostrar 1");
  } finally {
    controller.sessionEnded();
  }
});

test("45. REDISEÑO-06: Panel de alertas se activa ante stock agotado únicamente (sin críticos ni vencidos)", async () => {
  const client = {
    async requestJson(url) {
      if (url === "/api/v1/inventory/branches") return [{ id: "b1", name: "Sede Central", active: true }];
      return {
        content: [{ id: "p-out", productId: "p-out", name: "Producto Agotado", sku: "P-OUT", category: "A", type: "INSUMO", unitOfMeasure: "Unidad", currentStock: 0, minimumStock: 5, requiresBatch: false, stockStatus: "AGOTADO", expirationStatus: "NO_APLICA", hasInventoryRecord: true }],
        page: 0,
        size: 6,
        totalElements: 1,
        totalPages: 1,
        summary: { totalProducts: 1, normalStock: 0, lowStock: 0, criticalStock: 0, outOfStock: 1, withoutInventory: 0, nearExpiry: 0, expired: 0 }
      };
    }
  };
  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ"] });
    controller.open();
    await controller.loadBranches();
    document.querySelector("#stock-branch-filter").value = "b1";
    await controller.searchStocks(0);

    const activeBox = document.querySelector("#stock-alerts-active-box");
    const emptyBox = document.querySelector("#stock-alerts-empty-box");
    const unavailableBox = document.querySelector("#stock-alerts-unavailable-box");

    assert(!activeBox.hidden, "Panel de alertas debe activarse cuando hay stock agotado");
    assert(emptyBox.hidden, "Caja 'sin alertas' debe estar oculta si hay stock agotado");
    assert(unavailableBox.hidden, "Caja 'no disponible' debe estar oculta con respuesta válida");
    assert(document.querySelector("#stock-kpi-out").textContent === "1", "KPI Stock agotado debe mostrar 1");
  } finally {
    controller.sessionEnded();
  }
});

test("46. REDISEÑO-06: Estado de error y estado inicial muestran alertas no disponibles (nunca 'sin alertas')", async () => {
  const client = {
    async requestJson(url) {
      if (url === "/api/v1/inventory/branches") return [{ id: "b1", name: "Sede Central", active: true }];
      throw new Error("Falla de red simulada en inventario");
    }
  };
  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ"] });
    controller.open();

    const unavailableBox = document.querySelector("#stock-alerts-unavailable-box");
    const emptyBox = document.querySelector("#stock-alerts-empty-box");
    const activeBox = document.querySelector("#stock-alerts-active-box");

    // 1. Estado inicial antes de consultar
    assert(!unavailableBox.hidden, "Estado inicial debe mostrar alertas no disponibles");
    assert(emptyBox.hidden, "Estado inicial no debe afirmar 'sin alertas'");
    assert(activeBox.hidden, "Estado inicial no debe tener alertas activas");
    assert(document.querySelector("#stock-kpi-total").textContent === "—", "KPI total debe ser — en estado inicial");

    // 2. Estado de error tras fallar la petición
    await controller.loadBranches();
    document.querySelector("#stock-branch-filter").value = "b1";
    await controller.searchStocks(0);

    assert(!unavailableBox.hidden, "Ante error debe mostrar alertas no disponibles");
    assert(emptyBox.hidden, "Ante error nunca debe mostrar 'sin alertas'");
    assert(activeBox.hidden, "Ante error no debe mostrar alertas activas");
    assert(document.querySelector("#stock-kpi-total").textContent === "—", "KPIs deben mantenerse en — ante error");
  } finally {
    controller.sessionEnded();
  }
});

test("47. REDISEÑO-06: Estado de carga y cambio de sede no muestra alertas previas como de la nueva sede", async () => {
  let resolveBranch2;
  const branch2Promise = new Promise((resolve) => {
    resolveBranch2 = resolve;
  });

  const client = {
    async requestJson(url) {
      if (url === "/api/v1/inventory/branches") {
        return [
          { id: "b1", name: "Sede Central", active: true },
          { id: "b2", name: "Sede Norte", active: true }
        ];
      }
      if (url.includes("branchId=b1")) {
        return {
          content: [{ id: "p1", productId: "p1", name: "P1", sku: "SKU1", category: "A", type: "MEDICAMENTO", unitOfMeasure: "Frasco", currentStock: 1, minimumStock: 10, requiresBatch: false, stockStatus: "CRITICO", expirationStatus: "NO_APLICA", hasInventoryRecord: true }],
          page: 0,
          size: 6,
          totalElements: 1,
          totalPages: 1,
          summary: { totalProducts: 1, normalStock: 0, lowStock: 0, criticalStock: 1, outOfStock: 0, withoutInventory: 0, nearExpiry: 0, expired: 0 }
        };
      }
      if (url.includes("branchId=b2")) {
        await branch2Promise;
        return {
          content: [{ id: "p2", productId: "p2", name: "P2", sku: "SKU2", category: "A", type: "MEDICAMENTO", unitOfMeasure: "Frasco", currentStock: 20, minimumStock: 10, requiresBatch: false, stockStatus: "NORMAL", expirationStatus: "NO_APLICA", hasInventoryRecord: true }],
          page: 0,
          size: 6,
          totalElements: 1,
          totalPages: 1,
          summary: { totalProducts: 1, normalStock: 1, lowStock: 0, criticalStock: 0, outOfStock: 0, withoutInventory: 0, nearExpiry: 0, expired: 0 }
        };
      }
      return { content: [] };
    }
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ"] });
    controller.open();
    await controller.loadBranches();

    // Cargar sede 1 con alertas críticas
    document.querySelector("#stock-branch-filter").value = "b1";
    await controller.searchStocks(0);
    assert(document.querySelector("#stock-kpi-critical").textContent === "1", "Sede 1 debe mostrar 1 crítico");
    assert(!document.querySelector("#stock-alerts-active-box").hidden, "Sede 1 debe mostrar alertas activas");

    // Cambiar a sede 2 y lanzar búsqueda en vuelo
    document.querySelector("#stock-branch-filter").value = "b2";
    const search2Promise = controller.searchStocks(0);

    // Durante la carga de la sede 2: los datos de sede 1 no deben seguir visibles
    assert(document.querySelector("#stock-kpi-critical").textContent === "—", "Al cambiar de sede, KPI crítico debe restablecerse a — de inmediato");
    assert(!document.querySelector("#stock-alerts-unavailable-box").hidden, "Durante carga de nueva sede, panel de alertas debe mostrar 'no disponible/consultando'");
    assert(document.querySelector("#stock-alerts-active-box").hidden, "Durante carga de nueva sede, no debe mostrar las alertas de la sede previa");

    // Resolver sede 2
    resolveBranch2();
    await search2Promise;

    // Sede 2 tiene 0 alertas: debe mostrar estado sin alertas legítimo
    assert(document.querySelector("#stock-kpi-normal").textContent === "1", "Sede 2 debe mostrar 1 stock normal");
    assert(!document.querySelector("#stock-alerts-empty-box").hidden, "Sede 2 confirmada sin alertas debe mostrar 'sin alertas'");
    assert(document.querySelector("#stock-alerts-active-box").hidden, "Sede 2 no debe tener alertas activas");
  } finally {
    controller.sessionEnded();
  }
});

test("48. REDISEÑO-06: Entrada desde fila conserva sucursal, preselecciona producto fuera de pág. 1, actualiza unidad/lote y descarta respuestas obsoletas", async () => {
  let resolveProducts;
  const productsPromise = new Promise((resolve) => {
    resolveProducts = resolve;
  });

  const client = {
    async requestJson(url) {
      if (url === "/api/v1/inventory/branches") return [{ id: "b1", name: "Sede Central", active: true }];
      if (url.includes("/api/v1/inventory/stocks")) {
        return {
          content: [{
            id: "p-far",
            productId: "p-far",
            name: "Ceftriaxona Inyectable",
            sku: "CEF-100",
            category: "Antibióticos",
            type: "MEDICAMENTO",
            unitOfMeasure: "Vial",
            currentStock: 2,
            minimumStock: 10,
            requiresBatch: true,
            stockStatus: "CRITICO",
            expirationStatus: "VENCIDO",
            hasInventoryRecord: true
          }],
          page: 0,
          size: 6,
          totalElements: 1,
          totalPages: 1,
          summary: { totalProducts: 1, normalStock: 0, lowStock: 0, criticalStock: 1, outOfStock: 0, withoutInventory: 0, nearExpiry: 0, expired: 0 }
        };
      }
      if (url.includes("/api/v1/products")) {
        await productsPromise;
        // La página 0 no contiene 'p-far'
        return {
          content: [
            { id: "p-other-1", name: "Paracetamol", sku: "PAR-500", unitOfMeasure: "Tableta", requiresBatch: false, active: true },
            { id: "p-other-2", name: "Ibuprofeno", sku: "IBU-400", unitOfMeasure: "Frasco", requiresBatch: false, active: true }
          ],
          page: 0,
          size: 20,
          totalElements: 50,
          totalPages: 3
        };
      }
      return {};
    }
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ", "INVENTORY_ENTRY"] });
    controller.open();
    await controller.loadBranches();
    document.querySelector("#stock-branch-filter").value = "b1";
    await controller.searchStocks(0);

    const rowBtn = document.querySelector(".pc-stock-entry-row-btn");
    assert(rowBtn !== null, "Debe existir botón de entrada en la fila");

    // Pulsar botón de entrada en la fila del producto fuera de pág. 1
    rowBtn.click();

    // 1. Conserva la sucursal
    const branchSelect = document.querySelector("#stock-entry-branch");
    assert(branchSelect.value === "b1", "El modal de entrada debe conservar la sucursal seleccionada");

    // 2. Preselecciona el producto pulsado de inmediato
    const productSelect = document.querySelector("#stock-entry-product");
    assert(productSelect.value === "p-far", "Debe preseleccionar el producto de la fila");

    // 3. Unidad, lote y vencimiento obligatorio
    const unitAddon = document.querySelector("#stock-entry-unit-addon");
    assert(unitAddon.textContent === "Vial", "Debe mostrar la unidad del producto preseleccionado (Vial)");

    const batchSection = document.querySelector("#stock-entry-batch-section");
    const expirationInput = document.querySelector("#stock-entry-expiration");
    const batchNumberInput = document.querySelector("#stock-entry-batch-number");
    assert(!batchSection.hidden, "Sección de lote debe estar visible para producto que requiere lote");
    assert(expirationInput.required, "Fecha de vencimiento debe ser obligatoria para producto con lote");
    assert(batchNumberInput.required, "Número de lote debe ser obligatorio para producto con lote");

    // 4. Resolver la carga asíncrona de productos (donde p-far no estaba en pág 0)
    resolveProducts();
    await new Promise((r) => setTimeout(r, 20));

    // Debe seguir seleccionado y manteniendo sus datos
    assert(productSelect.value === "p-far", "Debe seguir seleccionado tras completarse la carga asíncrona");
    assert(unitAddon.textContent === "Vial", "Unidad debe conservarse tras carga asíncrona");
    assert(expirationInput.required, "Vencimiento debe seguir siendo obligatorio tras carga asíncrona");

    // 5. Cerrar el modal invalida solicitudes pendientes
    const cancelBtn = document.querySelector("#cancel-stock-entry-button");
    cancelBtn.click();
    assert(document.querySelector("#stock-entry-dialog").hidden || !document.querySelector("#stock-entry-dialog").open, "El diálogo debe estar cerrado");
  } finally {
    controller.sessionEnded();
  }
});

test("49. REDISEÑO-06: Distinción estricta de productos vs lotes (producto con múltiples lotes por vencer y vencidos)", async () => {
  const client = {
    async requestJson(url) {
      if (url === "/api/v1/inventory/branches") return [{ id: "b1", name: "Sede Central", active: true }];
      return {
        content: [{
          id: "p-multi",
          productId: "p-multi",
          name: "Vacuna Canina Multi-lote",
          sku: "VAC-MULTI",
          category: "Biológicos",
          type: "MEDICAMENTO",
          unitOfMeasure: "Dosis",
          currentStock: 50,
          minimumStock: 10,
          requiresBatch: true,
          stockStatus: "NORMAL",
          expirationStatus: "PROXIMO_A_VENCER",
          nearExpiryBatchesCount: 4,
          expiredBatchesCount: 3,
          hasInventoryRecord: true
        }],
        page: 0,
        size: 6,
        totalElements: 1,
        totalPages: 1,
        summary: {
          totalProducts: 1,
          normalStock: 1,
          lowStock: 0,
          criticalStock: 0,
          outOfStock: 0,
          withoutInventory: 0,
          nearExpiry: 1,          // 1 PRODUCTO con lotes por vencer
          nearExpiryBatches: 4,   // 4 LOTES por vencer
          expired: 1,             // 1 PRODUCTO con lotes vencidos
          expiredBatches: 3       // 3 LOTES vencidos
        }
      };
    }
  };

  const controller = createProductsController({ document, client });
  try {
    controller.sessionReady({ authorities: ["INVENTORY_READ"] });
    controller.open();
    await controller.loadBranches();
    document.querySelector("#stock-branch-filter").value = "b1";
    await controller.searchStocks(0);

    // Los contadores de productos bajo etiquetas de productos deben mostrar 1 (NO 4 ni 3)
    const kpiNearExpiry = document.querySelector("#stock-kpi-near-expiry").textContent;
    const kpiExpired = document.querySelector("#stock-kpi-expired").textContent;
    assert(kpiNearExpiry === "1", `KPI Productos por vencer debe ser 1 (recibió: ${kpiNearExpiry})`);
    assert(kpiExpired === "1", `KPI Productos vencidos debe ser 1 (recibió: ${kpiExpired})`);

    // Subtexto o desglose de lotes
    const kpiSubtext = document.querySelector("#stock-kpi-near-expiry-subtext")?.textContent || "";
    assert(kpiSubtext.includes("4 lotes"), `Subtexto debe indicar los 4 lotes (recibió: ${kpiSubtext})`);

    // Panel lateral de alertas operativas
    const alertNearExpiryCount = document.querySelector("#stock-alerts-near-expiry-count").textContent;
    const alertExpiredCount = document.querySelector("#stock-alerts-expired-count").textContent;
    assert(alertNearExpiryCount === "1", `Alerta Productos por vencer debe ser 1 (recibió: ${alertNearExpiryCount})`);
    assert(alertExpiredCount === "1", `Alerta Productos vencidos debe ser 1 (recibió: ${alertExpiredCount})`);

    const alertNearExpiryBatches = document.querySelector("#stock-alerts-near-expiry-batches");
    const alertExpiredBatches = document.querySelector("#stock-alerts-expired-batches");
    assert(!alertNearExpiryBatches.hidden, "Desglose de lotes por vencer debe estar visible");
    assert(alertNearExpiryBatches.textContent.includes("4 lotes"), "Desglose debe mostrar 4 lotes");
    assert(!alertExpiredBatches.hidden, "Desglose de lotes vencidos debe estar visible");
    assert(alertExpiredBatches.textContent.includes("3 lotes"), "Desglose debe mostrar 3 lotes");
  } finally {
    controller.sessionEnded();
  }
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