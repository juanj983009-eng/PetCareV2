package com.petcare.enterprise.inventory.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.petcare.enterprise.identity.infrastructure.security.PetCarePrincipal;
import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class BranchInventoryControllerIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired private MockMvc mvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper objectMapper;

    @Test
    void listsAccessibleBranchesForAdminAndNonAdmin() throws Exception {
        Fixture clinic = fixture("branch-list");
        UUID secondBranch = UUID.randomUUID();
        jdbc.update("INSERT INTO branches (id, tenant_id, name, time_zone, active, created_at) VALUES (?, ?, 'Sede Sucursal', 'America/Lima', true, now())",
                secondBranch, clinic.tenantId());

        // Administrador ve ambas sedes
        mvc.perform(get("/api/v1/inventory/branches")
                        .with(authentication(auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));

        // Usuario estándar (no admin) asignado solo a sede principal ve solo una sede
        UUID standardUser = createStandardUser(clinic.tenantId(), clinic.branchId());
        mvc.perform(get("/api/v1/inventory/branches")
                        .with(authentication(auth(clinic.tenantId(), standardUser, clinic.branchId(), "INVENTORY_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(clinic.branchId().toString()))
                .andExpect(jsonPath("$[0].name").value("Sede Central"));
    }

    @Test
    void queriesBranchStocksWithBoundaryStatusesAndKpiSummary() throws Exception {
        Fixture clinic = fixture("stock-query");
        UUID branchId = clinic.branchId();
        UUID tenantId = clinic.tenantId();
        LocalDate today = LocalDate.now();

        // 1. Producto con stock NORMAL y lote VIGENTE
        UUID prodNormal = insertProduct(tenantId, "SKU-NORM", "Amoxicilina Normal", true);
        insertBranchInventory(tenantId, branchId, prodNormal, 15.00, 10.00);
        insertBatch(tenantId, branchId, prodNormal, "BATCH-NORM", 15.00, today.plusDays(60));

        // 2. Producto con stock BAJO y lote PROXIMO_A_VENCER (15 días)
        UUID prodBajo = insertProduct(tenantId, "SKU-BAJO", "Ibuprofeno Jarabe", true);
        insertBranchInventory(tenantId, branchId, prodBajo, 5.00, 10.00);
        insertBatch(tenantId, branchId, prodBajo, "BATCH-BAJO", 5.00, today.plusDays(15));

        // 3. Producto con stock CRITICO y lote VENCIDO (-5 días)
        UUID prodCritico = insertProduct(tenantId, "SKU-CRIT", "Ceftriaxona Inyectable", true);
        insertBranchInventory(tenantId, branchId, prodCritico, 2.00, 10.00);
        insertBatch(tenantId, branchId, prodCritico, "BATCH-CRIT", 2.00, today.minusDays(5));

        // 4. Producto con saldo cero -> AGOTADO
        UUID prodAgotado = insertProduct(tenantId, "SKU-AGOT", "Gasas Esterilizadas", false);
        insertBranchInventory(tenantId, branchId, prodAgotado, 0.00, 5.00);

        // 5. Producto sin fila en branch_inventories -> SIN_EXISTENCIAS
        UUID prodSinExistencias = insertProduct(tenantId, "SKU-SINEX", "Vacuna Antirrábica", false);

        // 6. Producto con saldo positivo exactamente igual al mínimo (10.00 == 10.00) -> BAJO
        UUID prodIgualMin = insertProduct(tenantId, "SKU-EQMIN", "Paracetamol Jarabe", false);
        insertBranchInventory(tenantId, branchId, prodIgualMin, 10.00, 10.00);

        var adminAuth = auth(tenantId, clinic.adminUserId(), branchId, "INVENTORY_READ");

        // Consulta general sin filtros: total 6 productos
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(6))
                .andExpect(jsonPath("$.summary.totalProducts").value(6))
                .andExpect(jsonPath("$.summary.normalStock").value(1))
                .andExpect(jsonPath("$.summary.lowStock").value(2))
                .andExpect(jsonPath("$.summary.criticalStock").value(1))
                .andExpect(jsonPath("$.summary.outOfStock").value(1))
                .andExpect(jsonPath("$.summary.withoutInventory").value(1))
                .andExpect(jsonPath("$.summary.nearExpiry").value(1))
                .andExpect(jsonPath("$.summary.expired").value(1));

        // Filtro por texto query
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("query", "Ibuprofeno"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].sku").value("SKU-BAJO"));

        // Filtro por estado BAJO (debe incluir el producto con stock igual al mínimo)
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "BAJO"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2));

        // Filtro por estado CRITICO
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "CRITICO"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].sku").value("SKU-CRIT"))
                .andExpect(jsonPath("$.content[0].stockStatus").value("CRITICO"));

        // Filtro por estado AGOTADO (saldo cero)
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "AGOTADO"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].sku").value("SKU-AGOT"))
                .andExpect(jsonPath("$.content[0].hasInventoryRecord").value(true))
                .andExpect(jsonPath("$.content[0].currentStock").value(0.0))
                .andExpect(jsonPath("$.content[0].stockStatus").value("AGOTADO"));

        // Filtro por estado SIN_EXISTENCIAS (sin registro en sucursal)
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "SIN_EXISTENCIAS"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].sku").value("SKU-SINEX"))
                .andExpect(jsonPath("$.content[0].hasInventoryRecord").value(false))
                .andExpect(jsonPath("$.content[0].currentStock").doesNotExist())
                .andExpect(jsonPath("$.content[0].stockStatus").value("SIN_EXISTENCIAS"));

        // Filtro por estado PROXIMO_A_VENCER
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "PROXIMO_A_VENCER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].sku").value("SKU-BAJO"))
                .andExpect(jsonPath("$.content[0].expirationStatus").value("PROXIMO_A_VENCER"));

        // Filtro por estado VENCIDO
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "VENCIDO"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].sku").value("SKU-CRIT"))
                .andExpect(jsonPath("$.content[0].expirationStatus").value("VENCIDO"));

        // Paginación
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("page", "0")
                        .param("size", "2"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(2))
                .andExpect(jsonPath("$.totalElements").value(6))
                .andExpect(jsonPath("$.totalPages").value(3))
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(2));
    }

    @Test
    void enforcesClinicIsolationAndBranchAccessControl() throws Exception {
        Fixture clinicA = fixture("iso-stock-a");
        Fixture clinicB = fixture("iso-stock-b");

        UUID secondBranchA = UUID.randomUUID();
        jdbc.update("INSERT INTO branches (id, tenant_id, name, time_zone, active, created_at) VALUES (?, ?, 'Sede Sur A', 'America/Lima', true, now())",
                secondBranchA, clinicA.tenantId());

        UUID nonAdminUserA = createStandardUser(clinicA.tenantId(), clinicA.branchId());

        // 1. Usuario de Clínica A intenta consultar sucursal de Clínica B -> 404 (Aislamiento de clínica)
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(auth(clinicA.tenantId(), clinicA.adminUserId(), clinicA.branchId(), "INVENTORY_READ")))
                        .param("branchId", clinicB.branchId().toString()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));

        // 2. Usuario no administrador de Clínica A intenta consultar Sede Sur A (no asignada) -> 403 (Regla de acceso por sucursal)
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(auth(clinicA.tenantId(), nonAdminUserA, clinicA.branchId(), "INVENTORY_READ")))
                        .param("branchId", secondBranchA.toString()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
    }

    @Test
    void rejectsUnauthenticatedAndUnauthorizedRequests() throws Exception {
        Fixture clinic = fixture("auth-stock");

        // Sin autenticación -> 401
        mvc.perform(get("/api/v1/inventory/branches"))
                .andExpect(status().isUnauthorized());

        mvc.perform(get("/api/v1/inventory/stocks")
                        .param("branchId", clinic.branchId().toString()))
                .andExpect(status().isUnauthorized());

        // Autenticado pero sin permiso INVENTORY_READ -> 403
        mvc.perform(get("/api/v1/inventory/branches")
                        .with(authentication(auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "PRODUCT_READ"))))
                .andExpect(status().isForbidden());

        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "PRODUCT_READ")))
                        .param("branchId", clinic.branchId().toString()))
                .andExpect(status().isForbidden());
    }

    private UUID insertProduct(UUID tenantId, String sku, String name, boolean requiresBatch) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO products (id, tenant_id, sku, name, category, type, unit_of_measure, requires_batch, requires_prescription, active, created_at, updated_at) " +
                "VALUES (?, ?, ?, ?, 'General', 'MEDICAMENTO', 'Unidad', ?, false, true, now(), now())",
                id, tenantId, sku, name, requiresBatch);
        return id;
    }

    private void insertBranchInventory(UUID tenantId, UUID branchId, UUID productId, double currentStock, double minimumStock) {
        jdbc.update("INSERT INTO branch_inventories (id, tenant_id, branch_id, product_id, current_stock, minimum_stock, updated_at, version) " +
                "VALUES (gen_random_uuid(), ?, ?, ?, ?, ?, now(), 0)",
                tenantId, branchId, productId, currentStock, minimumStock);
    }

    private void insertBatch(UUID tenantId, UUID branchId, UUID productId, String batchNumber, double quantity, LocalDate expDate) {
        jdbc.update("INSERT INTO product_batches (id, tenant_id, branch_id, product_id, batch_number, entry_date, expiration_date, initial_quantity, available_quantity, status, created_at, updated_at) " +
                "VALUES (gen_random_uuid(), ?, ?, ?, ?, current_date, ?, ?, ?, 'ACTIVO', now(), now())",
                tenantId, branchId, productId, batchNumber, expDate, quantity, quantity);
    }

    private UUID createStandardUser(UUID tenantId, UUID branchId) {
        UUID userId = UUID.randomUUID();
        jdbc.update("INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, status, created_at, updated_at, version) " +
                "VALUES (?, ?, 'Standard', 'User', ?, 'hash', 'ACTIVO', now(), now(), 0)",
                userId, tenantId, "user-" + userId + "@petcare.test");
        jdbc.update("INSERT INTO user_branches (tenant_id, user_id, branch_id, primary_branch, assigned_at) VALUES (?, ?, ?, true, now())",
                tenantId, userId, branchId);
        UUID almaceneroRole = jdbc.queryForObject("SELECT id FROM roles WHERE tenant_id = ? AND name = 'ALMACEN'", UUID.class, tenantId);
        jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id, assigned_at) VALUES (?, ?, ?, now())",
                tenantId, userId, almaceneroRole);
        return userId;
    }

    private Fixture fixture(String prefix) {
        UUID tenant = UUID.randomUUID();
        UUID branch = UUID.randomUUID();
        UUID user = UUID.randomUUID();
        String slug = prefix + "-" + tenant.toString().substring(0, 8);

        jdbc.update("INSERT INTO tenants (id, name, slug, plan, status, created_at) VALUES (?, ?, ?, 'STARTER', 'ACTIVO', now())",
                tenant, "Clínica " + prefix, slug);
        jdbc.update("INSERT INTO branches (id, tenant_id, name, time_zone, active, created_at) VALUES (?, ?, 'Sede Central', 'America/Lima', true, now())",
                branch, tenant);
        jdbc.queryForObject("SELECT ensure_tenant_system_roles(?)", Object.class, tenant);
        UUID adminRole = jdbc.queryForObject("SELECT id FROM roles WHERE tenant_id = ? AND name = 'ADMINISTRADOR'", UUID.class, tenant);

        jdbc.update("INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, status, created_at, updated_at, version) VALUES (?, ?, 'User', 'Test', ?, 'hash', 'ACTIVO', now(), now(), 0)",
                user, tenant, "user-" + user + "@petcare.test");
        jdbc.update("INSERT INTO user_branches (tenant_id, user_id, branch_id, primary_branch, assigned_at) VALUES (?, ?, ?, true, now())",
                tenant, user, branch);
        jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id, assigned_at) VALUES (?, ?, ?, now())",
                tenant, user, adminRole);

        return new Fixture(tenant, branch, user);
    }

    private UsernamePasswordAuthenticationToken auth(UUID tenantId, UUID userId, UUID branchId, String... permissions) {
        var authorities = java.util.Arrays.stream(permissions).map(SimpleGrantedAuthority::new).toList();
        var principal = new PetCarePrincipal(userId, tenantId, branchId, authorities);
        return UsernamePasswordAuthenticationToken.authenticated(principal, null, authorities);
    }

    private record Fixture(UUID tenantId, UUID branchId, UUID adminUserId) {}
}
