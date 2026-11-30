package com.petcare.enterprise.inventory.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.petcare.enterprise.identity.infrastructure.security.PetCarePrincipal;
import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.math.BigDecimal;
import java.sql.Date;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
class PhysicalInventoryCountIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired private MockMvc mvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper objectMapper;

    private final List<UUID> createdTenantIds = new ArrayList<>();

    @AfterEach
    void cleanUp() {
        if (!createdTenantIds.isEmpty()) {
            jdbc.execute("ALTER TABLE audit_entries DISABLE TRIGGER USER");
            jdbc.execute("ALTER TABLE inventory_movements DISABLE TRIGGER USER");
            try {
                for (UUID tenantId : createdTenantIds) {
                    jdbc.update("DELETE FROM audit_entries WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM inventory_physical_count_items WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM inventory_physical_counts WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM inventory_movements WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM product_batches WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM branch_inventories WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM products WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM user_roles WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM user_branches WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM users WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM role_permissions WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM roles WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM branches WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM tenants WHERE id = ?", tenantId);
                }
            } finally {
                jdbc.execute("ALTER TABLE inventory_movements ENABLE TRIGGER USER");
                jdbc.execute("ALTER TABLE audit_entries ENABLE TRIGGER USER");
            }
            createdTenantIds.clear();
        }
    }

    @Test
    void confirmsCountWithPositiveNegativeZeroAndUnchangedRowsAndSupportsReadOnlyAndIdempotentRetry() throws Exception {
        Fixture f = setupFixture("pc-happy");
        UUID pPos = insertProduct(f.tenantId, "SKU-POS", "Jeringa 5ml", false);
        UUID pZero = insertProduct(f.tenantId, "SKU-ZERO", "Gasas", false);
        UUID pSame = insertProduct(f.tenantId, "SKU-SAME", "Alcohol", false);
        UUID pBatch = insertProduct(f.tenantId, "SKU-BAT", "Vacuna", true);

        insertBranchInventory(f.tenantId, f.branchId, pPos, new BigDecimal("10.000"));
        insertBranchInventory(f.tenantId, f.branchId, pZero, new BigDecimal("5.000"));
        insertBranchInventory(f.tenantId, f.branchId, pSame, new BigDecimal("8.000"));
        insertBranchInventory(f.tenantId, f.branchId, pBatch, new BigDecimal("12.000"));
        UUID batchId = insertProductBatch(f.tenantId, f.branchId, pBatch, "LOT-PC-1",
                LocalDate.now().plusMonths(6), new BigDecimal("12.000"));

        UUID clientReqId = UUID.randomUUID();
        String payload = """
                {
                  "branchId": "%s",
                  "clientRequestId": "%s",
                  "reason": "Conteo mensual de farmacia",
                  "items": [
                    { "productId": "%s", "expectedSystemQuantity": 10.000, "countedQuantity": 14.000 },
                    { "productId": "%s", "expectedSystemQuantity": 5.000, "countedQuantity": 0.000 },
                    { "productId": "%s", "expectedSystemQuantity": 8.000, "countedQuantity": 8.000 },
                    { "productId": "%s", "batchId": "%s", "expectedSystemQuantity": 12.000, "countedQuantity": 10.000 }
                  ]
                }
                """.formatted(f.branchId, clientReqId, pPos, pZero, pSame, pBatch, batchId);

        MvcResult res = mvc.perform(post("/api/v1/inventory/physical-counts")
                        .with(authentication(auth(f, "INVENTORY_ENTRY", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.totalItems").value(4))
                .andExpect(jsonPath("$.itemsWithDifference").value(3))
                .andReturn();

        UUID countId = UUID.fromString(objectMapper.readTree(res.getResponse().getContentAsString()).get("id").asText());

        // Reintento idempotente con el mismo clientRequestId: no duplica conteo ni movimientos
        MvcResult retryRes = mvc.perform(post("/api/v1/inventory/physical-counts")
                        .with(authentication(auth(f, "INVENTORY_ENTRY", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isCreated())
                .andReturn();
        assertThat(objectMapper.readTree(retryRes.getResponse().getContentAsString()).get("id").asText())
                .isEqualTo(countId.toString());

        // Saldos finales actualizados
        assertThat(getStock(f, pPos)).isEqualByComparingTo("14.000");
        assertThat(getStock(f, pZero)).isEqualByComparingTo("0.000");
        assertThat(getStock(f, pSame)).isEqualByComparingTo("8.000");
        assertThat(getStock(f, pBatch)).isEqualByComparingTo("10.000");
        assertThat(jdbc.queryForObject("SELECT available_quantity FROM product_batches WHERE id = ?",
                BigDecimal.class, batchId)).isEqualByComparingTo("10.000");

        // Solo 3 movimientos generados (pSame sin diferencia no genera movimiento)
        mvc.perform(get("/api/v1/inventory/movements")
                        .param("branchId", f.branchId.toString())
                        .with(authentication(auth(f, "INVENTORY_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.content[0].referenceType").value("CONTEO_FISICO"));

        // Reabrir en modo lectura
        mvc.perform(get("/api/v1/inventory/physical-counts/" + countId)
                        .with(authentication(auth(f, "INVENTORY_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(countId.toString()))
                .andExpect(jsonPath("$.items.length()").value(4));
    }

    @Test
    void confirmsCountWithoutDifferencesWithoutReasonAndRejectsStaleBalance() throws Exception {
        Fixture f = setupFixture("pc-stale");
        UUID p1 = insertProduct(f.tenantId, "SKU-NO-DIFF", "Termómetro", false);
        insertBranchInventory(f.tenantId, f.branchId, p1, new BigDecimal("7.000"));

        // Sin diferencias: no exige motivo y no crea movimientos
        String noDiffPayload = """
                {
                  "branchId": "%s",
                  "items": [
                    { "productId": "%s", "expectedSystemQuantity": 7.000, "countedQuantity": 7.000 }
                  ]
                }
                """.formatted(f.branchId, p1);

        mvc.perform(post("/api/v1/inventory/physical-counts")
                        .with(authentication(auth(f, "INVENTORY_ENTRY", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(noDiffPayload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.itemsWithDifference").value(0));

        assertThat(jdbc.queryForObject("SELECT count(*) FROM inventory_movements WHERE tenant_id = ?",
                Integer.class, f.tenantId)).isZero();

        // Cambio concurrente simulado en BD después de cargar saldo (esperado 7.000, real 5.000)
        jdbc.update("UPDATE branch_inventories SET current_stock = 5.000 WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                f.tenantId, f.branchId, p1);

        String stalePayload = """
                {
                  "branchId": "%s",
                  "reason": "Intento con saldo desactualizado",
                  "items": [
                    { "productId": "%s", "expectedSystemQuantity": 7.000, "countedQuantity": 6.000 }
                  ]
                }
                """.formatted(f.branchId, p1);

        mvc.perform(post("/api/v1/inventory/physical-counts")
                        .with(authentication(auth(f, "INVENTORY_ENTRY")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(stalePayload))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value(p1.toString()));

        assertThat(getStock(f, p1)).isEqualByComparingTo("5.000");
    }

    @Test
    void enforcesPermissionsAndTenantIsolation() throws Exception {
        Fixture f = setupFixture("pc-sec");
        Fixture other = setupFixture("pc-other");
        UUID p1 = insertProduct(f.tenantId, "SKU-SEC", "Vendas", false);
        insertBranchInventory(f.tenantId, f.branchId, p1, new BigDecimal("3.000"));

        String payload = """
                {
                  "branchId": "%s",
                  "items": [
                    { "productId": "%s", "expectedSystemQuantity": 3.000, "countedQuantity": 3.000 }
                  ]
                }
                """.formatted(f.branchId, p1);

        mvc.perform(post("/api/v1/inventory/physical-counts")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isUnauthorized());

        mvc.perform(post("/api/v1/inventory/physical-counts")
                        .with(authentication(auth(f, "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isForbidden());

        mvc.perform(get("/api/v1/inventory/physical-counts")
                        .with(authentication(auth(f, "PRODUCT_READ"))))
                .andExpect(status().isForbidden());

        // Otra clínica no puede confirmar ni consultar sobre sede/conteo ajeno
        mvc.perform(post("/api/v1/inventory/physical-counts")
                        .with(authentication(auth(other, "INVENTORY_ENTRY")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isNotFound());
    }

    private BigDecimal getStock(Fixture f, UUID productId) {
        return jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenantId, f.branchId, productId);
    }

    private Fixture setupFixture(String prefix) {
        UUID tenantId = UUID.randomUUID();
        String slug = prefix + "-" + tenantId.toString().substring(0, 6);
        jdbc.update("INSERT INTO tenants (id, name, slug, plan, status, created_at) VALUES (?, ?, ?, 'ENTERPRISE', 'ACTIVO', now())",
                tenantId, "Clínica " + slug, slug);
        createdTenantIds.add(tenantId);

        UUID branchId = UUID.randomUUID();
        jdbc.update("INSERT INTO branches (id, tenant_id, name, address, phone, time_zone, active, created_at) VALUES (?, ?, ?, 'Av. 1', '999000111', 'America/Lima', true, now())",
                branchId, tenantId, "Sede " + prefix);

        UUID userId = UUID.randomUUID();
        jdbc.update("INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, status, created_at, updated_at) VALUES (?, ?, 'Admin', 'Demo', ?, '$2a$10$abcdefghijklmnopqrstuv', 'ACTIVO', now(), now())",
                userId, tenantId, prefix + "@test.com");
        jdbc.query("SELECT ensure_tenant_system_roles(?)", rs -> null, tenantId);
        UUID roleId = jdbc.queryForObject("SELECT id FROM roles WHERE tenant_id = ? AND name = 'ADMINISTRADOR'", UUID.class, tenantId);
        jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id, assigned_at) VALUES (?, ?, ?, now()) ON CONFLICT DO NOTHING", tenantId, userId, roleId);
        jdbc.update("INSERT INTO user_branches (tenant_id, user_id, branch_id, primary_branch, assigned_at) VALUES (?, ?, ?, true, now()) ON CONFLICT DO NOTHING", tenantId, userId, branchId);
        return new Fixture(tenantId, branchId, userId);
    }

    private UUID insertProduct(UUID tenantId, String sku, String name, boolean requiresBatch) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO products (id, tenant_id, sku, name, category, type, unit_of_measure, requires_batch, requires_prescription, active) VALUES (?, ?, ?, ?, 'FARMACIA', 'MEDICAMENTO', 'UNIDAD', ?, false, true)",
                id, tenantId, sku, name, requiresBatch);
        return id;
    }

    private void insertBranchInventory(UUID tenantId, UUID branchId, UUID productId, BigDecimal stock) {
        jdbc.update("INSERT INTO branch_inventories (id, tenant_id, branch_id, product_id, current_stock, minimum_stock) VALUES (?, ?, ?, ?, ?, 1.000)",
                UUID.randomUUID(), tenantId, branchId, productId, stock);
    }

    private UUID insertProductBatch(UUID tenantId, UUID branchId, UUID productId, String batchNumber, LocalDate exp, BigDecimal qty) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO product_batches (id, tenant_id, branch_id, product_id, batch_number, entry_date, expiration_date, initial_quantity, available_quantity, status) VALUES (?, ?, ?, ?, ?, current_date, ?, ?, ?, 'ACTIVO')",
                id, tenantId, branchId, productId, batchNumber, Date.valueOf(exp), qty, qty);
        return id;
    }

    private UsernamePasswordAuthenticationToken auth(Fixture f, String... permissions) {
        var authorities = List.of(permissions).stream().map(SimpleGrantedAuthority::new).toList();
        return UsernamePasswordAuthenticationToken.authenticated(
                new PetCarePrincipal(f.userId, f.tenantId, f.branchId, authorities),
                null,
                authorities);
    }

    private record Fixture(UUID tenantId, UUID branchId, UUID userId) { }
}
