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
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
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
class InventoryMovementAndAdjustmentIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired private MockMvc mvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper objectMapper;

    private final List<UUID> createdTenantIds = new ArrayList<>();

    @AfterEach
    void cleanUp() {
        if (!createdTenantIds.isEmpty()) {
            jdbc.execute("ALTER TABLE audit_entries DISABLE TRIGGER USER");
            jdbc.execute("ALTER TABLE appointment_status_history DISABLE TRIGGER USER");
            jdbc.execute("ALTER TABLE inventory_movements DISABLE TRIGGER USER");
            try {
                for (UUID tenantId : createdTenantIds) {
                    jdbc.update("DELETE FROM audit_entries WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM appointment_status_history WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM prescription_item_dispensations WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM prescription_items WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM prescriptions WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM inventory_movements WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM product_batches WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM branch_inventories WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM products WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM diagnoses WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM consultations WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM appointments WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM medical_records WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM patients WHERE tenant_id = ?", tenantId);
                    jdbc.update("DELETE FROM owners WHERE tenant_id = ?", tenantId);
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
                jdbc.execute("ALTER TABLE appointment_status_history ENABLE TRIGGER USER");
                jdbc.execute("ALTER TABLE audit_entries ENABLE TRIGGER USER");
            }
            createdTenantIds.clear();
        }
    }

    @Test
    void fullMvpFlowEntryDispenseAdjustmentAndPaginatedHistory() throws Exception {
        Fixture f = setupFixture("inv-mvp");
        UUID productId = insertProduct(f.tenantId, "SKU-MVP-1", "Amoxicilina 500mg", true, true);
        LocalDate expDate = LocalDate.now().plusMonths(8);

        // 1. Registrar entrada (+20.000)
        String entryPayload = """
                {
                  "branchId": "%s",
                  "productId": "%s",
                  "quantity": 20.000,
                  "batchNumber": "LOT-MVP-01",
                  "expirationDate": "%s",
                  "notes": "Compra inicial"
                }
                """.formatted(f.branchId, productId, expDate);

        MvcResult entryRes = mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(auth(f, "INVENTORY_ENTRY", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(entryPayload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.newCurrentStock").value(20.0))
                .andReturn();

        UUID batchId = UUID.fromString(objectMapper.readTree(entryRes.getResponse().getContentAsString()).get("batchId").asText());

        // 2. Dispensar receta (-5.000) al finalizar consulta
        UUID vetId = insertUser(f.tenantId, f.branchId, "vet.mvp@test.com", "VETERINARIO");
        Fixture vetFixture = new Fixture(f.tenantId, f.branchId, vetId);
        UUID consultationId = createAndStartConsultation(vetFixture, "Infección respiratoria");
        String rxPayload = """
                {
                  "generalInstructions": "Cada 12 horas",
                  "items": [
                    {
                      "medicationName": "Amoxicilina 500mg",
                      "dosage": "1 comprimido",
                      "frequency": "Cada 12h",
                      "duration": "5 días",
                      "route": "Oral",
                      "instructions": "Con alimento",
                      "productId": "%s",
                      "quantity": 5.000
                    }
                  ]
                }
                """.formatted(productId);

        mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(vetFixture, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(rxPayload))
                .andExpect(status().isCreated());

        mvc.perform(post("/api/v1/consultations/" + consultationId + "/finalize")
                        .with(authentication(auth(vetFixture, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FINALIZADA"));

        // 3. Aplicar ajuste manual (-2.000)
        String adjustPayload = """
                {
                  "branchId": "%s",
                  "productId": "%s",
                  "batchId": "%s",
                  "direction": "DECREASE",
                  "quantity": 2.000,
                  "reason": "Merma verificada en frasco dañado"
                }
                """.formatted(f.branchId, productId, batchId);

        mvc.perform(post("/api/v1/inventory/adjustments")
                        .with(authentication(auth(f, "INVENTORY_ENTRY", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(adjustPayload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.type").value("AJUSTE_NEGATIVO"))
                .andExpect(jsonPath("$.previousStock").value(15.0))
                .andExpect(jsonPath("$.newStock").value(13.0));

        // 4. Consultar historial paginado y filtrado (simula recarga)
        String todayStr = LocalDate.now().toString();
        mvc.perform(get("/api/v1/inventory/movements")
                        .param("branchId", f.branchId.toString())
                        .param("productId", productId.toString())
                        .param("startDate", todayStr)
                        .param("endDate", todayStr)
                        .param("page", "0")
                        .param("size", "25")
                        .with(authentication(auth(f, "INVENTORY_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.content.length()").value(3))
                .andExpect(jsonPath("$.content[0].type").value("AJUSTE_NEGATIVO"))
                .andExpect(jsonPath("$.content[0].referenceType").value("AJUSTE_MANUAL"))
                .andExpect(jsonPath("$.content[0].userFullName").value("Admin User"))
                .andExpect(jsonPath("$.content[0].notes").value("Merma verificada en frasco dañado"))
                .andExpect(jsonPath("$.content[1].type").value("CONSUMO_PRESCRIPCION"))
                .andExpect(jsonPath("$.content[1].referenceType").value("PRESCRIPTION"))
                .andExpect(jsonPath("$.content[2].type").value("ENTRADA"))
                .andExpect(jsonPath("$.content[2].batchNumber").value("LOT-MVP-01"));

        // 5. Saldo final cuadrado en BD (20 - 5 - 2 = 13)
        BigDecimal finalStock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenantId, f.branchId, productId);
        BigDecimal finalBatch = jdbc.queryForObject(
                "SELECT available_quantity FROM product_batches WHERE id = ?",
                BigDecimal.class, batchId);
        assertThat(finalStock).isEqualByComparingTo("13.000");
        assertThat(finalBatch).isEqualByComparingTo("13.000");
    }

    @Test
    void rejectsNegativeAdjustmentExceedingStockAndEnforcesPermissionsAndTenantIsolation() throws Exception {
        Fixture f = setupFixture("inv-sec");
        Fixture other = setupFixture("inv-other");

        UUID productId = insertProduct(f.tenantId, "SKU-SEC-1", "Meloxicam", false, true);
        insertBranchInventory(f.tenantId, f.branchId, productId, new BigDecimal("4.000"));

        UUID otherBranch = insertBranch(f.tenantId, "inv-sec-b2"); // Usuario no asignado a esta sede

        // 1. Ajuste negativo que supera el saldo -> 409 Conflict
        String overPayload = """
                {
                  "branchId": "%s",
                  "productId": "%s",
                  "direction": "DECREASE",
                  "quantity": 5.000,
                  "reason": "Intento inválido"
                }
                """.formatted(f.branchId, productId);

        mvc.perform(post("/api/v1/inventory/adjustments")
                        .with(authentication(auth(f, "INVENTORY_ENTRY")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(overPayload))
                .andExpect(status().isConflict());

        // El saldo permanece intacto en 4.000
        BigDecimal intactStock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenantId, f.branchId, productId);
        assertThat(intactStock).isEqualByComparingTo("4.000");

        // 2. Sin autenticación -> 401
        mvc.perform(get("/api/v1/inventory/movements"))
                .andExpect(status().isUnauthorized());

        // 3. Sin permiso INVENTORY_ENTRY -> 403
        String validPayload = """
                {
                  "branchId": "%s",
                  "productId": "%s",
                  "direction": "DECREASE",
                  "quantity": 1.000,
                  "reason": "Ajuste"
                }
                """.formatted(f.branchId, productId);

        mvc.perform(post("/api/v1/inventory/adjustments")
                        .with(authentication(auth(f, "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validPayload))
                .andExpect(status().isForbidden());

        // 4. Sin permiso INVENTORY_READ -> 403 en historial
        mvc.perform(get("/api/v1/inventory/movements")
                        .with(authentication(auth(f, "PRODUCT_READ"))))
                .andExpect(status().isForbidden());

        // 5. Sin acceso a otra sucursal del mismo tenant (no admin) -> 403
        UUID nonAdminUser = insertUser(f.tenantId, f.branchId, "almacen.sec@test.com", "ALMACEN");
        var nonAdminAuth = UsernamePasswordAuthenticationToken.authenticated(
                new PetCarePrincipal(nonAdminUser, f.tenantId, f.branchId,
                        List.of(new SimpleGrantedAuthority("INVENTORY_ENTRY"), new SimpleGrantedAuthority("INVENTORY_READ"))),
                null,
                List.of(new SimpleGrantedAuthority("INVENTORY_ENTRY"), new SimpleGrantedAuthority("INVENTORY_READ")));

        mvc.perform(get("/api/v1/inventory/movements")
                        .param("branchId", otherBranch.toString())
                        .with(authentication(nonAdminAuth)))
                .andExpect(status().isForbidden());

        // 6. Aislamiento entre clínicas: tenant B no ve ni puede ajustar recursos de tenant A
        mvc.perform(post("/api/v1/inventory/adjustments")
                        .with(authentication(auth(other, "INVENTORY_ENTRY")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(validPayload))
                .andExpect(status().isNotFound());

        mvc.perform(get("/api/v1/inventory/movements")
                        .with(authentication(auth(other, "INVENTORY_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(0));
    }

    @Test
    void preventsNegativeStockUnderConcurrentAdjustments() throws Exception {
        Fixture f = setupFixture("inv-conc");
        UUID productId = insertProduct(f.tenantId, "SKU-CONC-1", "Vacuna Rabia", false, true);
        insertBranchInventory(f.tenantId, f.branchId, productId, new BigDecimal("10.000"));

        String payload = """
                {
                  "branchId": "%s",
                  "productId": "%s",
                  "direction": "DECREASE",
                  "quantity": 8.000,
                  "reason": "Ajuste concurrente"
                }
                """.formatted(f.branchId, productId);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CompletableFuture<Integer> req1 = CompletableFuture.supplyAsync(() -> performAdjust(f, payload), pool);
            CompletableFuture<Integer> req2 = CompletableFuture.supplyAsync(() -> performAdjust(f, payload), pool);

            int s1 = req1.get();
            int s2 = req2.get();
            assertThat(List.of(s1, s2)).containsExactlyInAnyOrder(201, 409);

            BigDecimal stockAfter = jdbc.queryForObject(
                    "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                    BigDecimal.class, f.tenantId, f.branchId, productId);
            assertThat(stockAfter).isEqualByComparingTo("2.000");
        } finally {
            pool.shutdownNow();
        }
    }

    private int performAdjust(Fixture f, String payload) {
        try {
            return mvc.perform(post("/api/v1/inventory/adjustments")
                            .with(authentication(auth(f, "INVENTORY_ENTRY")))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(payload))
                    .andReturn()
                    .getResponse()
                    .getStatus();
        } catch (Exception ex) {
            throw new RuntimeException(ex);
        }
    }

    private Fixture setupFixture(String prefix) {
        UUID tenantId = insertTenant(prefix + "-t-" + UUID.randomUUID().toString().substring(0, 6));
        createdTenantIds.add(tenantId);
        UUID branchId = insertBranch(tenantId, prefix + "-b");
        UUID userId = insertUser(tenantId, branchId, prefix + "-admin@test.com", "ADMINISTRADOR");
        return new Fixture(tenantId, branchId, userId);
    }

    private UUID createAndStartConsultation(Fixture f, String reason) throws Exception {
        String docNumber = String.format("%08d", Math.abs(UUID.randomUUID().hashCode()) % 90000000 + 10000000);
        UUID ownerId = insertOwner(f.tenantId, "Ana", "López", docNumber);
        UUID patientId = insertPatient(f.tenantId, ownerId, "Luna");
        insertMedicalRecord(f.tenantId, patientId);
        UUID apptId = insertAppointment(f.tenantId, f.branchId, patientId, f.userId, reason);

        MvcResult startResult = mvc.perform(post("/api/v1/appointments/" + apptId + "/consultation")
                        .with(authentication(auth(f, "CONSULTATION_CREATE", "CONSULTATION_READ", "CONSULTATION_UPDATE"))))
                .andExpect(status().isCreated())
                .andReturn();

        JsonNode node = objectMapper.readTree(startResult.getResponse().getContentAsString());
        UUID consultationId = UUID.fromString(node.get("id").asText());
        jdbc.update("UPDATE consultations SET reason = ? WHERE id = ?", reason, consultationId);
        return consultationId;
    }

    private UUID insertTenant(String slug) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO tenants (id, name, slug, plan, status, created_at) VALUES (?, ?, ?, 'ENTERPRISE', 'ACTIVO', now())",
                id, "Clínica " + slug, slug);
        return id;
    }

    private UUID insertBranch(UUID tenantId, String code) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO branches (id, tenant_id, name, address, phone, time_zone, active, created_at)
                VALUES (?, ?, ?, 'Av. Central 100', '999000111', 'America/Lima', true, now())
                """, id, tenantId, "Sede " + code);
        return id;
    }

    private UUID insertUser(UUID tenantId, UUID branchId, String email, String roleName) {
        UUID userId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, status, created_at, updated_at)
                VALUES (?, ?, 'Admin', 'User', ?, '$2a$10$abcdefghijklmnopqrstuv', 'ACTIVO', now(), now())
                """, userId, tenantId, email);
        jdbc.query("SELECT ensure_tenant_system_roles(?)", rs -> null, tenantId);
        UUID actualRoleId = jdbc.queryForObject("SELECT id FROM roles WHERE tenant_id = ? AND name = ?", UUID.class, tenantId, roleName);
        jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id, assigned_at) VALUES (?, ?, ?, now()) ON CONFLICT DO NOTHING",
                tenantId, userId, actualRoleId);
        jdbc.update("INSERT INTO user_branches (tenant_id, user_id, branch_id, primary_branch, assigned_at) VALUES (?, ?, ?, true, now()) ON CONFLICT DO NOTHING",
                tenantId, userId, branchId);
        return userId;
    }

    private UUID insertOwner(UUID tenantId, String firstName, String lastName, String docNumber) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO owners (id, tenant_id, first_name, last_name, document_type, document_number, phone, active) VALUES (?, ?, ?, ?, 'DNI', ?, '999888777', true)",
                id, tenantId, firstName, lastName, docNumber);
        return id;
    }

    private UUID insertPatient(UUID tenantId, UUID ownerId, String name) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO patients (id, tenant_id, owner_id, name, species, breed, sex, status) VALUES (?, ?, ?, ?, 'CANINO', 'Mestizo', 'HEMBRA', 'ACTIVO')",
                id, tenantId, ownerId, name);
        return id;
    }

    private UUID insertMedicalRecord(UUID tenantId, UUID patientId) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO medical_records (id, tenant_id, patient_id, created_at) VALUES (?, ?, ?, now())",
                id, tenantId, patientId);
        return id;
    }

    private UUID insertAppointment(UUID tenantId, UUID branchId, UUID patientId, UUID vetId, String reason) {
        UUID id = UUID.randomUUID();
        Instant now = Instant.now();
        jdbc.update("""
                INSERT INTO appointments (
                    id, tenant_id, branch_id, patient_id, veterinarian_id, starts_at, ends_at,
                    appointment_type, status, reason, created_by
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CONSULTA_GENERAL', 'EN_ESPERA', ?, ?)
                """, id, tenantId, branchId, patientId, vetId,
                Timestamp.from(now.minusSeconds(1800)), Timestamp.from(now.plusSeconds(1800)),
                reason, vetId);
        return id;
    }

    private UUID insertProduct(UUID tenantId, String sku, String name, boolean requiresBatch, boolean active) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO products (
                    id, tenant_id, sku, name, category, type, unit_of_measure, requires_batch, requires_prescription, active
                ) VALUES (?, ?, ?, ?, 'FARMACIA', 'MEDICAMENTO', 'UNIDAD', ?, true, ?)
                """, id, tenantId, sku, name, requiresBatch, active);
        return id;
    }

    private void insertBranchInventory(UUID tenantId, UUID branchId, UUID productId, BigDecimal currentStock) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO branch_inventories (
                    id, tenant_id, branch_id, product_id, current_stock, minimum_stock
                ) VALUES (?, ?, ?, ?, ?, 1.000)
                """, id, tenantId, branchId, productId, currentStock);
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
