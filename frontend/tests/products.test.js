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

const sampleProduct = Object.freeze({
  id: "44444444-4444-4444-8444-444444444444",
  tenantId: "11111111-1111-4111-8111-111111111111",
  sku: "MED-AMOX-500",
  name: "Amoxicilina 500mg",
  category: "Antibióticos",
  type: "MEDICAMENTO",
  unitOfMeasure: "Frasco",
  requiresBatch: true,
  requiresPrescription: true,
  active: true,
  createdAt: "2026-11-15T10:00:00Z",
  updatedAt: "2026-11-15T10:00:00Z"
});

class MockClient {
  constructor() {
    this.calls = [];
    this.searchResult = {
      content: [sampleProduct],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1
    };
    this.createHandler = null;
    this.updateHandler = null;
  }

  requestJson(input, options = {}) {
    this.calls.push({ input, options });
    if (input.startsWith("/api/v1/products?")) {
      return Promise.resolve(this.searchResult);
    }
    if (input === "/api/v1/products" && options.method === "POST") {
      if (this.createHandler) return this.createHandler(options);
      const body = JSON.parse(options.body);
      return Promise.resolve({
        id: "55555555-5555-4555-8555-555555555555",
        ...body,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }
    if (input.startsWith("/api/v1/products/") && options.method === "PUT") {
      if (this.updateHandler) return this.updateHandler(options);
      const body = JSON.parse(options.body);
      return Promise.resolve({
        id: sampleProduct.id,
        ...body,
        updatedAt: new Date().toISOString()
      });
    }
    return Promise.resolve({});
  }
}

test("oculta la navegación sin PRODUCT_READ", async () => {
  const client = new MockClient();
  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: [] });

  assert(document.querySelector("#products-nav-button").hidden, "products-nav-button debería estar oculto");
  controller.sessionEnded();
});

test("muestra navegación con PRODUCT_READ y oculta botón nuevo sin PRODUCT_CREATE", async () => {
  const client = new MockClient();
  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["PRODUCT_READ"] });

  assert(!document.querySelector("#products-nav-button").hidden, "products-nav-button debería ser visible");
  assert(document.querySelector("#new-product-button").hidden, "new-product-button debería estar oculto");
  controller.sessionEnded();
});

test("PRODUCT_READ consulta catálogo y renderiza productos en tabla y tarjetas", async () => {
  const client = new MockClient();
  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["PRODUCT_READ"] });

  document.querySelector("#products-nav-button").click();
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products?")));

  assert(!document.querySelector("#products-view").hidden, "products-view debería ser visible");
  assert(document.querySelector("#dashboard-home").hidden, "dashboard-home debería estar oculto");
  assert(!document.querySelector("#products-content").hidden, "products-content debería ser visible");

  const tableBody = document.querySelector("#products-table-body");
  assert(tableBody.textContent.includes("MED-AMOX-500"), "Tabla debe contener el SKU");
  assert(tableBody.textContent.includes("Amoxicilina 500mg"), "Tabla debe contener el nombre");
  assert(tableBody.textContent.includes("Antibióticos"), "Tabla debe contener la categoría");
  assert(tableBody.textContent.includes("Medicamento"), "Tabla debe mostrar badge de Medicamento");

  // Al no tener PRODUCT_UPDATE, no debe haber botón de editar
  assert(!tableBody.querySelector("button[data-action='edit']"), "No debe haber botón editar sin PRODUCT_UPDATE");

  controller.sessionEnded();
});

test("PRODUCT_CREATE permite registrar un nuevo producto con éxito", async () => {
  const client = new MockClient();
  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["PRODUCT_READ", "PRODUCT_CREATE"] });

  document.querySelector("#products-nav-button").click();
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products?")));

  const newBtn = document.querySelector("#new-product-button");
  assert(!newBtn.hidden, "new-product-button debe ser visible");

  newBtn.click();
  const dialog = document.querySelector("#product-editor-dialog");
  assert(dialog.open, "Dialog debe estar abierto");
  assert(document.querySelector("#product-editor-title").textContent === "Nuevo producto");

  document.querySelector("#product-sku").value = "MED-CEF-500";
  document.querySelector("#product-name").value = "Cefalexina 500mg";
  document.querySelector("#product-category").value = "Antibióticos";
  document.querySelector("#product-type").value = "MEDICAMENTO";
  document.querySelector("#product-unit").value = "Caja";
  document.querySelector("#product-requires-batch").checked = true;
  document.querySelector("#product-requires-prescription").checked = true;
  document.querySelector("#product-active").checked = true;

  document.querySelector("#save-product-button").click();
  await waitFor(() => client.calls.some((c) => c.input === "/api/v1/products" && c.options.method === "POST"));
  await waitFor(() => !dialog.open);

  const notice = document.querySelector("#product-notice");
  assert(!notice.hidden, "Aviso de éxito debe mostrarse");
  assert(notice.textContent.includes("Cefalexina 500mg"), "Aviso debe mencionar el producto registrado");

  controller.sessionEnded();
});

test("muestra error de SKU duplicado (409 CONFLICT) en el diálogo", async () => {
  const client = new MockClient();
  client.createHandler = () => Promise.reject(new ApiRequestError({
    kind: "HTTP",
    status: 409,
    code: "CONFLICT",
    message: "Ya existe un producto con ese SKU en la clínica."
  }));

  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["PRODUCT_READ", "PRODUCT_CREATE"] });

  document.querySelector("#products-nav-button").click();
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products?")));
  document.querySelector("#new-product-button").click();

  document.querySelector("#product-sku").value = "MED-AMOX-500";
  document.querySelector("#product-name").value = "Amoxicilina";
  document.querySelector("#product-category").value = "Antibióticos";
  document.querySelector("#product-type").value = "MEDICAMENTO";
  document.querySelector("#product-unit").value = "Frasco";

  document.querySelector("#save-product-button").click();
  await waitFor(() => !document.querySelector("#product-form-error").hidden);

  const errorEl = document.querySelector("#product-form-error");
  assert(errorEl.textContent.includes("Ya existe un producto con ese SKU"), "Error debe indicar conflicto de SKU");
  assert(document.querySelector("#product-editor-dialog").open, "El diálogo debe mantenerse abierto");

  controller.sessionEnded();
});

test("PRODUCT_UPDATE permite editar un producto existente", async () => {
  const client = new MockClient();
  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["PRODUCT_READ", "PRODUCT_UPDATE"] });

  document.querySelector("#products-nav-button").click();
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products?")));

  const editBtn = document.querySelector("#products-table-body button[data-action='edit']");
  assert(editBtn !== null, "Botón editar debe estar presente");

  editBtn.click();
  const dialog = document.querySelector("#product-editor-dialog");
  assert(dialog.open, "Dialog debe estar abierto");
  assert(document.querySelector("#product-editor-title").textContent === "Editar producto");
  assert(document.querySelector("#product-sku").value === "MED-AMOX-500");
  assert(document.querySelector("#product-name").value === "Amoxicilina 500mg");

  document.querySelector("#product-name").value = "Amoxicilina 1000mg";
  document.querySelector("#save-product-button").click();

  await waitFor(() => client.calls.some((c) => c.input.includes("/api/v1/products/") && c.options.method === "PUT"));
  assert(!dialog.open, "Dialog debe cerrarse tras actualizar");

  controller.sessionEnded();
});

test("invalida guardado pendiente al cerrar sesión sin alterar la sesión siguiente tras respuesta tardía", async () => {
  const client = new MockClient();
  let resolveSavePromise;
  const delayedPromise = new Promise((resolve) => {
    resolveSavePromise = resolve;
  });

  client.createHandler = () => delayedPromise;

  const controller = createProductsController({ document, client });

  // Sesión 1: Inicia sesión y envía guardado de un producto
  controller.sessionReady({ authorities: ["PRODUCT_READ", "PRODUCT_CREATE"] });
  document.querySelector("#products-nav-button").click();
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products?")));

  document.querySelector("#new-product-button").click();
  const dialog = document.querySelector("#product-editor-dialog");
  assert(dialog.open, "El diálogo de creación debe abrirse en la sesión 1");

  document.querySelector("#product-sku").value = "OLD-SKU-1";
  document.querySelector("#product-name").value = "Producto Sesión 1";
  document.querySelector("#product-category").value = "Antibióticos";
  document.querySelector("#product-type").value = "MEDICAMENTO";
  document.querySelector("#product-unit").value = "Frasco";

  document.querySelector("#save-product-button").click();
  await waitFor(() => client.calls.some((c) => c.input === "/api/v1/products" && c.options.method === "POST"));
  assert(document.querySelector("#save-product-button").disabled, "El botón guardar debe deshabilitarse durante el envío");

  // Se cierra la sesión 1 mientras el guardado sigue pendiente
  controller.sessionEnded();
  assert(!dialog.open, "El diálogo debe cerrarse al terminar la sesión 1");

  // Sesión 2: Inicia nueva sesión con otro usuario
  controller.sessionReady({ authorities: ["PRODUCT_READ", "PRODUCT_CREATE"] });
  assert(!document.querySelector("#save-product-button").disabled, "El botón guardar debe estar habilitado en la nueva sesión");

  document.querySelector("#products-nav-button").click();
  await waitFor(() => client.calls.filter((c) => c.input.startsWith("/api/v1/products?")).length >= 2);

  document.querySelector("#new-product-button").click();
  assert(dialog.open, "El diálogo debe abrirse en la sesión 2");

  // El usuario de la sesión 2 redacta un producto distinto
  document.querySelector("#product-sku").value = "NEW-SKU-2";
  document.querySelector("#product-name").value = "Producto Sesión 2";
  document.querySelector("#product-category").value = "Insumos";
  document.querySelector("#product-type").value = "INSUMO";
  document.querySelector("#product-unit").value = "Unidad";

  // Se resuelve la respuesta tardía del guardado de la sesión 1
  resolveSavePromise({
    id: "99999999-9999-4999-8999-999999999999",
    sku: "OLD-SKU-1",
    name: "Producto Sesión 1",
    category: "Antibióticos",
    type: "MEDICAMENTO",
    unitOfMeasure: "Frasco",
    active: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  });

  // Damos margen para que las promesas y microtareas se procesen
  await new Promise((resolve) => setTimeout(resolve, 50));

  // Verificamos que la sesión 2 no fue afectada:
  // 1. El diálogo actual sigue abierto (no fue cerrado por la respuesta anterior)
  assert(dialog.open, "El formulario actual no debe cerrarse por la respuesta de la sesión anterior");
  // 2. Los datos del formulario de la sesión 2 no se alteraron
  assert(document.querySelector("#product-sku").value === "NEW-SKU-2", "El SKU de la sesión 2 no debe modificarse");
  assert(document.querySelector("#product-name").value === "Producto Sesión 2", "El nombre de la sesión 2 no debe modificarse");
  // 3. No debe mostrarse el aviso de éxito de la sesión anterior
  assert(document.querySelector("#product-notice").hidden, "No debe mostrarse aviso de éxito de la sesión anterior");
  // 4. El botón guardar de la sesión 2 debe permanecer habilitado
  assert(!document.querySelector("#save-product-button").disabled, "El indicador/botón de guardado no debe deshabilitarse o quedar inconsistente");

  controller.sessionEnded();
});

test("invalida búsqueda pendiente al cerrar sesión sin actualizar resultados ni estado", async () => {
  const client = new MockClient();
  let resolveSearchPromise;
  const delayedSearchPromise = new Promise((resolve) => {
    resolveSearchPromise = resolve;
  });

  client.requestJson = (input, options = {}) => {
    client.calls.push({ input, options });
    if (input.startsWith("/api/v1/products?")) {
      return delayedSearchPromise;
    }
    return Promise.resolve({});
  };

  const controller = createProductsController({ document, client });
  controller.sessionReady({ authorities: ["PRODUCT_READ"] });

  document.querySelector("#products-nav-button").click();
  await waitFor(() => client.calls.some((c) => c.input.startsWith("/api/v1/products?")));
  assert(!document.querySelector("#products-loading").hidden, "Debe mostrarse estado de carga");

  controller.sessionEnded();
  assert(document.querySelector("#products-loading").hidden, "Estado de carga debe ocultarse al cerrar sesión");

  // Resuelve la búsqueda tardía
  resolveSearchPromise({
    content: [sampleProduct],
    page: 0,
    size: 20,
    totalElements: 1,
    totalPages: 1
  });

  await new Promise((resolve) => setTimeout(resolve, 50));

  assert(document.querySelector("#products-table-body").children.length === 0, "No debe renderizar productos tras finalizar sesión");
  assert(document.querySelector("#products-content").hidden, "Contenido debe permanecer oculto");
});

async function run() {
  let passed = 0;
  for (const item of tests) {
    try {
      await item.body();
      passed += 1;
      const row = document.createElement("li");
      row.textContent = `OK — ${item.name}`;
      document.querySelector("#test-results").append(row);
    } catch (error) {
      const row = document.createElement("li");
      row.textContent = `FALLO — ${item.name}: ${error.message}`;
      document.querySelector("#test-results").append(row);
    }
  }
  const summary = document.querySelector("#test-summary");
  summary.textContent = `${passed}/${tests.length} pruebas aprobadas`;
  document.documentElement.dataset.testStatus = passed === tests.length ? "passed" : "failed";
}

await run();
