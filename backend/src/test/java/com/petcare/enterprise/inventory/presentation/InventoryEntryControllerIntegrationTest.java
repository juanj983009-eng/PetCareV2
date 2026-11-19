package com.petcare.enterprise.inventory.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.identity.infrastructure.security.PetCarePrincipal;
import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class InventoryEntryControllerIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired private MockMvc mvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper objectMapper;
    @SpyBean private AuditLogWriter auditLogWriter;

    @Test
    void registersFirstEntryWithBatchWithoutPriorStock() throws Exception {
        Fixture clinic = fixture("entry-first");
        UUID productId = insertProduct(clinic.tenantId(), "SKU-AMOX", "Amoxicilina 500mg", true, true);
        LocalDate expiration = LocalDate.now().plusMonths(12);

        // Verificar que no existe saldo previo en branch_inventories
        Integer initialStockCount = jdbc.queryForObject(
                "SELECT count(*) FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                Integer.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(initialStockCount).isZero();

        var request = new RegisterInventoryEntryRequest(
                clinic.branchId(),
                productId,
                new BigDecimal("25.500"),
                "LOTE-A1",
                expiration,
                "Primera compra de proveedor");

        var adminAuth = auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_ENTRY");

        var mvcResult = mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.movementId").isNotEmpty())
                .andExpect(jsonPath("$.productSku").value("SKU-AMOX"))
                .andExpect(jsonPath("$.quantity").value(25.5))
                .andExpect(jsonPath("$.previousStock").value(0.0))
                .andExpect(jsonPath("$.newCurrentStock").value(25.5))
                .andExpect(jsonPath("$.batchNumber").value("LOTE-A1"))
                .andReturn();

        String responseJson = mvcResult.getResponse().getContentAsString();
        UUID movementId = UUID.fromString(objectMapper.readTree(responseJson).get("movementId").asText());

        // Verificación de persistencia en PostgreSQL
        BigDecimal stock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(stock).isEqualByComparingTo("25.500");

        BigDecimal batchQty = jdbc.queryForObject(
                "SELECT available_quantity FROM product_batches WHERE tenant_id = ? AND branch_id = ? AND product_id = ? AND batch_number = 'LOTE-A1'",
                BigDecimal.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(batchQty).isEqualByComparingTo("25.500");

        Integer movementCount = jdbc.queryForObject(
                "SELECT count(*) FROM inventory_movements WHERE tenant_id = ? AND branch_id = ? AND product_id = ? AND type = 'ENTRADA'",
                Integer.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(movementCount).isEqualTo(1);

        Integer auditCount = jdbc.queryForObject("""
                SELECT count(*)
                FROM audit_entries
                WHERE tenant_id = ?
                  AND branch_id = ?
                  AND entity_id = ?
                  AND entity_type = 'INVENTORY_MOVEMENT'
                  AND action = 'INVENTORY_ENTRY_REGISTERED'
                """,
                Integer.class, clinic.tenantId(), clinic.branchId(), movementId);
        assertThat(auditCount).isEqualTo(1);
    }

    @Test
    void registersAdditionalEntryAndUpdatesExistingStockAndBatch() throws Exception {
        Fixture clinic = fixture("entry-add");
        UUID productId = insertProduct(clinic.tenantId(), "SKU-IBU", "Ibuprofeno Jarabe", true, true);
        LocalDate expiration = LocalDate.now().plusMonths(6);

        var adminAuth = auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_ENTRY");

        // Primera entrada: 10.000
        var firstReq = new RegisterInventoryEntryRequest(
                clinic.branchId(), productId, new BigDecimal("10.000"), "LOTE-B2", expiration, "Entrada 1");
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(firstReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.newCurrentStock").value(10.0));

        // Segunda entrada sobre el mismo lote: 15.250
        var secondReq = new RegisterInventoryEntryRequest(
                clinic.branchId(), productId, new BigDecimal("15.250"), "LOTE-B2", expiration, "Entrada 2");
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(secondReq)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.previousStock").value(10.0))
                .andExpect(jsonPath("$.newCurrentStock").value(25.25));

        // Verificación en base de datos
        BigDecimal currentStock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(currentStock).isEqualByComparingTo("25.250");

        BigDecimal batchAvail = jdbc.queryForObject(
                "SELECT available_quantity FROM product_batches WHERE tenant_id = ? AND branch_id = ? AND product_id = ? AND batch_number = 'LOTE-B2'",
                BigDecimal.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(batchAvail).isEqualByComparingTo("25.250");

        Integer movements = jdbc.queryForObject(
                "SELECT count(*) FROM inventory_movements WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                Integer.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(movements).isEqualTo(2);
    }

    @Test
    void registersEntryForProductWithoutBatch() throws Exception {
        Fixture clinic = fixture("entry-nobatch");
        UUID productId = insertProduct(clinic.tenantId(), "SKU-GAS", "Gasas Esterilizadas", false, true);

        var adminAuth = auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_ENTRY");

        var request = new RegisterInventoryEntryRequest(
                clinic.branchId(), productId, new BigDecimal("50.000"), null, null, "Paquete de gasas");

        var mvcResult = mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.batchId").doesNotExist())
                .andExpect(jsonPath("$.newCurrentStock").value(50.0))
                .andReturn();

        String responseJson = mvcResult.getResponse().getContentAsString();
        UUID movementId = UUID.fromString(objectMapper.readTree(responseJson).get("movementId").asText());

        BigDecimal stock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(stock).isEqualByComparingTo("50.000");

        Integer batchCount = jdbc.queryForObject(
                "SELECT count(*) FROM product_batches WHERE tenant_id = ? AND product_id = ?",
                Integer.class, clinic.tenantId(), productId);
        assertThat(batchCount).isZero();

        Integer auditCount = jdbc.queryForObject("""
                SELECT count(*)
                FROM audit_entries
                WHERE tenant_id = ?
                  AND branch_id = ?
                  AND entity_id = ?
                  AND entity_type = 'INVENTORY_MOVEMENT'
                  AND action = 'INVENTORY_ENTRY_REGISTERED'
                """,
                Integer.class, clinic.tenantId(), clinic.branchId(), movementId);
        assertThat(auditCount).isEqualTo(1);
    }

    @Test
    void rejectsInvalidQuantities() throws Exception {
        Fixture clinic = fixture("entry-invalid-qty");
        UUID productId = insertProduct(clinic.tenantId(), "SKU-VAL", "Producto Test", false, true);
        var adminAuth = auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_ENTRY");

        // Negativa
        var neg = new RegisterInventoryEntryRequest(clinic.branchId(), productId, new BigDecimal("-5.000"), null, null, null);
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(neg)))
                .andExpect(status().isBadRequest());

        // Cero
        var zero = new RegisterInventoryEntryRequest(clinic.branchId(), productId, BigDecimal.ZERO, null, null, null);
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(zero)))
                .andExpect(status().isBadRequest());

        // Más de 3 decimales
        var fourDecimals = new RegisterInventoryEntryRequest(clinic.branchId(), productId, new BigDecimal("1.2345"), null, null, null);
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(fourDecimals)))
                .andExpect(status().isBadRequest());
    }

    @Test
    void rejectsIncompatibleBatchWithoutAlteringStockAndPerformsRollback() throws Exception {
        Fixture clinic = fixture("entry-incompat");
        UUID productId = insertProduct(clinic.tenantId(), "SKU-INCOMPAT", "Producto Incompatible", true, true);
        LocalDate originalExpiration = LocalDate.of(2027, 3, 15);
        LocalDate conflictingExpiration = LocalDate.of(2027, 8, 20);

        var adminAuth = auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_ENTRY");

        // Entrada 1: lote LOT-X con vencimiento 2027-03-15
        var req1 = new RegisterInventoryEntryRequest(
                clinic.branchId(), productId, new BigDecimal("10.000"), "LOT-X", originalExpiration, "Entrada 1");
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req1)))
                .andExpect(status().isCreated());

        // Entrada 2 con el MISMO lote pero FECHA DIFERENTE -> 409 Conflict
        var req2 = new RegisterInventoryEntryRequest(
                clinic.branchId(), productId, new BigDecimal("5.000"), "LOT-X", conflictingExpiration, "Entrada incompatible");
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req2)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"));

        // Comprobación de integridad y rollback: el saldo debe permanecer estrictamente en 10.000
        BigDecimal currentStock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(currentStock).isEqualByComparingTo("10.000");

        // Solo 1 movimiento registrado (el segundo fue descartado por rollback)
        Integer movements = jdbc.queryForObject(
                "SELECT count(*) FROM inventory_movements WHERE tenant_id = ? AND product_id = ?",
                Integer.class, clinic.tenantId(), productId);
        assertThat(movements).isEqualTo(1);
    }

    @Test
    void rollsBackStockBatchAndMovementWhenAuditFails() throws Exception {
        Fixture clinic = fixture("entry-audit-fail");
        UUID productId = insertProduct(clinic.tenantId(), "SKU-AUDIT-FAIL", "Producto Audit Fail", true, true);
        LocalDate expiration = LocalDate.now().plusMonths(12);

        var request = new RegisterInventoryEntryRequest(
                clinic.branchId(), productId, new BigDecimal("18.000"), "LOTE-FAIL", expiration, "Test audit failure");
        var adminAuth = auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_ENTRY");

        doThrow(new IllegalStateException("Simulated audit failure")).when(auditLogWriter).append(any());
        try {
            mvc.perform(post("/api/v1/inventory/entries")
                            .with(authentication(adminAuth))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(request)))
                    .andExpect(status().isInternalServerError());
        } finally {
            reset(auditLogWriter);
        }

        // Comprobación de rollback atómico: ni saldo, ni lote, ni movimiento deben persistir
        Integer stockCount = jdbc.queryForObject(
                "SELECT count(*) FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                Integer.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(stockCount).isZero();

        Integer batchCount = jdbc.queryForObject(
                "SELECT count(*) FROM product_batches WHERE tenant_id = ? AND product_id = ? AND batch_number = 'LOTE-FAIL'",
                Integer.class, clinic.tenantId(), productId);
        assertThat(batchCount).isZero();

        Integer movementCount = jdbc.queryForObject(
                "SELECT count(*) FROM inventory_movements WHERE tenant_id = ? AND product_id = ?",
                Integer.class, clinic.tenantId(), productId);
        assertThat(movementCount).isZero();
    }

    @Test
    void rejectsWhenProductRequiresBatchAndBatchInfoMissing() throws Exception {
        Fixture clinic = fixture("entry-req-batch");
        UUID productId = insertProduct(clinic.tenantId(), "SKU-REQ-B", "Producto Con Lote", true, true);
        var adminAuth = auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_ENTRY");

        var missingBatch = new RegisterInventoryEntryRequest(
                clinic.branchId(), productId, new BigDecimal("10.000"), "", LocalDate.now().plusDays(30), null);
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(missingBatch)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    void rejectsInactiveProduct() throws Exception {
        Fixture clinic = fixture("entry-inactive");
        UUID productId = insertProduct(clinic.tenantId(), "SKU-INACT", "Producto Inactivo", false, false);
        var adminAuth = auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_ENTRY");

        var req = new RegisterInventoryEntryRequest(
                clinic.branchId(), productId, new BigDecimal("10.000"), null, null, null);
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    void enforcesClinicIsolationAndBranchAccessControl() throws Exception {
        Fixture clinicA = fixture("entry-iso-a");
        Fixture clinicB = fixture("entry-iso-b");
        UUID productA = insertProduct(clinicA.tenantId(), "SKU-A", "Prod A", false, true);

        UUID secondBranchA = UUID.randomUUID();
        jdbc.update("INSERT INTO branches (id, tenant_id, name, time_zone, active, created_at) VALUES (?, ?, 'Sede Sur A', 'America/Lima', true, now())",
                secondBranchA, clinicA.tenantId());
        UUID nonAdminUserA = createStandardUser(clinicA.tenantId(), clinicA.branchId());

        // 1. Usuario de Clínica A intenta registrar entrada en sucursal de Clínica B -> 404
        var reqForeignBranch = new RegisterInventoryEntryRequest(
                clinicB.branchId(), productA, new BigDecimal("10.000"), null, null, null);
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(auth(clinicA.tenantId(), clinicA.adminUserId(), clinicA.branchId(), "INVENTORY_ENTRY")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(reqForeignBranch)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));

        // 2. Usuario de Clínica A intenta registrar entrada con producto de Clínica B -> 404
        UUID productB = insertProduct(clinicB.tenantId(), "SKU-B", "Prod B", false, true);
        var reqForeignProd = new RegisterInventoryEntryRequest(
                clinicA.branchId(), productB, new BigDecimal("10.000"), null, null, null);
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(auth(clinicA.tenantId(), clinicA.adminUserId(), clinicA.branchId(), "INVENTORY_ENTRY")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(reqForeignProd)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));

        // 3. Usuario no admin de Clínica A intenta registrar entrada en sede que no tiene asignada -> 403
        var reqUnassignedBranch = new RegisterInventoryEntryRequest(
                secondBranchA, productA, new BigDecimal("10.000"), null, null, null);
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(auth(clinicA.tenantId(), nonAdminUserA, clinicA.branchId(), "INVENTORY_ENTRY")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(reqUnassignedBranch)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
    }

    @Test
    void rejectsUnauthenticatedAndUnauthorizedRequests() throws Exception {
        Fixture clinic = fixture("entry-auth");
        UUID productId = insertProduct(clinic.tenantId(), "SKU-AUTH", "Prod Auth", false, true);

        var req = new RegisterInventoryEntryRequest(
                clinic.branchId(), productId, new BigDecimal("10.000"), null, null, null);

        // Sin autenticación -> 401
        mvc.perform(post("/api/v1/inventory/entries")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isUnauthorized());

        // Con permiso solo INVENTORY_READ (sin INVENTORY_ENTRY) -> 403
        mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(req)))
                .andExpect(status().isForbidden());
    }

    @Test
    void handlesConcurrentEntriesOnSameBatchCorrectly() throws Exception {
        Fixture clinic = fixture("entry-concurrent-batch");
        UUID productId = insertProduct(clinic.tenantId(), "SKU-CONC-B", "Amoxicilina Suspensión", true, true);
        LocalDate expiration = LocalDate.now().plusMonths(18);

        var auth = auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_ENTRY");

        var req1 = new RegisterInventoryEntryRequest(clinic.branchId(), productId, new BigDecimal("10.000"), "LOT-CONC-1", expiration, "Hilo 1");
        var req2 = new RegisterInventoryEntryRequest(clinic.branchId(), productId, new BigDecimal("15.000"), "LOT-CONC-1", expiration, "Hilo 2");

        ExecutorService executor = Executors.newFixedThreadPool(2);
        try {
            CompletableFuture<Integer> future1 = CompletableFuture.supplyAsync(() -> {
                try {
                    return mvc.perform(post("/api/v1/inventory/entries")
                                    .with(authentication(auth))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(objectMapper.writeValueAsString(req1)))
                            .andReturn().getResponse().getStatus();
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            }, executor);

            CompletableFuture<Integer> future2 = CompletableFuture.supplyAsync(() -> {
                try {
                    return mvc.perform(post("/api/v1/inventory/entries")
                                    .with(authentication(auth))
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(objectMapper.writeValueAsString(req2)))
                            .andReturn().getResponse().getStatus();
                } catch (Exception e) {
                    throw new RuntimeException(e);
                }
            }, executor);

            CompletableFuture.allOf(future1, future2).join();

            assertThat(future1.get()).isEqualTo(201);
            assertThat(future2.get()).isEqualTo(201);
        } finally {
            executor.shutdown();
        }

        // El saldo final debe ser exactamente la suma de ambas entradas: 25.000
        BigDecimal finalStock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(finalStock).isEqualByComparingTo("25.000");

        // Debe existir exactamente 1 lote con la cantidad acumulada: 25.000
        BigDecimal batchQty = jdbc.queryForObject(
                "SELECT available_quantity FROM product_batches WHERE tenant_id = ? AND branch_id = ? AND product_id = ? AND batch_number = 'LOT-CONC-1'",
                BigDecimal.class, clinic.tenantId(), clinic.branchId(), productId);
        assertThat(batchQty).isEqualByComparingTo("25.000");

        Integer totalMovements = jdbc.queryForObject(
                "SELECT count(*) FROM inventory_movements WHERE tenant_id = ? AND product_id = ?",
                Integer.class, clinic.tenantId(), productId);
        assertThat(totalMovements).isEqualTo(2);
    }

    @Test
    void rejectsMovementReferencingForeignBatchFromSameClinic() {
        Fixture clinic = fixture("entry-foreign-batch");
        UUID branch1 = clinic.branchId();
        UUID branch2 = UUID.randomUUID();
        jdbc.update("INSERT INTO branches (id, tenant_id, name, time_zone, active, created_at) VALUES (?, ?, 'Sede 2', 'America/Lima', true, now())",
                branch2, clinic.tenantId());

        UUID prod1 = insertProduct(clinic.tenantId(), "SKU-P1", "Prod 1", true, true);
        UUID prod2 = insertProduct(clinic.tenantId(), "SKU-P2", "Prod 2", true, true);

        // Crear lote en branch2 para prod1
        UUID batchBranch2 = UUID.randomUUID();
        jdbc.update("INSERT INTO branch_inventories (id, tenant_id, branch_id, product_id, current_stock, minimum_stock, version, created_at, updated_at) " +
                "VALUES (gen_random_uuid(), ?, ?, ?, 10.000, 0, 0, now(), now())",
                clinic.tenantId(), branch2, prod1);
        jdbc.update("INSERT INTO product_batches (id, tenant_id, branch_id, product_id, batch_number, entry_date, expiration_date, initial_quantity, available_quantity, status, created_at, updated_at) " +
                "VALUES (?, ?, ?, ?, 'LOT-BR2', CURRENT_DATE, CURRENT_DATE + 30, 10.000, 10.000, 'ACTIVO', now(), now())",
                batchBranch2, clinic.tenantId(), branch2, prod1);

        // Intentar registrar movimiento en branch1 con el lote de branch2 -> debe fallar por clave foránea compuesta
        UUID movementId1 = UUID.randomUUID();
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO inventory_movements (id, tenant_id, branch_id, product_id, batch_id, type, quantity, sign, occurred_at, user_id, created_at) " +
                "VALUES (?, ?, ?, ?, ?, 'ENTRADA', 5.000, 1, now(), ?, now())",
                movementId1, clinic.tenantId(), branch1, prod1, batchBranch2, clinic.adminUserId()))
                .hasMessageContaining("fk_inventory_movements_batch");

        // Crear lote en branch1 para prod2
        UUID batchProd2 = UUID.randomUUID();
        jdbc.update("INSERT INTO branch_inventories (id, tenant_id, branch_id, product_id, current_stock, minimum_stock, version, created_at, updated_at) " +
                "VALUES (gen_random_uuid(), ?, ?, ?, 10.000, 0, 0, now(), now())",
                clinic.tenantId(), branch1, prod2);
        jdbc.update("INSERT INTO product_batches (id, tenant_id, branch_id, product_id, batch_number, entry_date, expiration_date, initial_quantity, available_quantity, status, created_at, updated_at) " +
                "VALUES (?, ?, ?, ?, 'LOT-P2', CURRENT_DATE, CURRENT_DATE + 30, 10.000, 10.000, 'ACTIVO', now(), now())",
                batchProd2, clinic.tenantId(), branch1, prod2);

        // Intentar registrar movimiento para prod1 con el lote de prod2 -> debe fallar por clave foránea compuesta
        UUID movementId2 = UUID.randomUUID();
        assertThatThrownBy(() -> jdbc.update(
                "INSERT INTO inventory_movements (id, tenant_id, branch_id, product_id, batch_id, type, quantity, sign, occurred_at, user_id, created_at) " +
                "VALUES (?, ?, ?, ?, ?, 'ENTRADA', 5.000, 1, now(), ?, now())",
                movementId2, clinic.tenantId(), branch1, prod1, batchProd2, clinic.adminUserId()))
                .hasMessageContaining("fk_inventory_movements_batch");
    }

    @Test
    void inventoryMovementsAreAppendOnlyAndRejectUpdateDeleteAndTruncate() throws Exception {
        Fixture clinic = fixture("entry-append-only");
        UUID productId = insertProduct(clinic.tenantId(), "SKU-APP", "Prod App", false, true);

        var request = new RegisterInventoryEntryRequest(
                clinic.branchId(), productId, new BigDecimal("10.000"), null, null, "Para prueba append only");
        var adminAuth = auth(clinic.tenantId(), clinic.adminUserId(), clinic.branchId(), "INVENTORY_ENTRY");

        String res = mvc.perform(post("/api/v1/inventory/entries")
                        .with(authentication(adminAuth))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();

        UUID movementId = UUID.fromString(objectMapper.readTree(res).get("movementId").asText());

        // UPDATE debe ser rechazado por trigger
        assertThatThrownBy(() -> jdbc.update("UPDATE inventory_movements SET quantity = 999.000 WHERE id = ?", movementId))
                .hasMessageContaining("Inventory movements are append-only");

        // DELETE debe ser rechazado por trigger
        assertThatThrownBy(() -> jdbc.update("DELETE FROM inventory_movements WHERE id = ?", movementId))
                .hasMessageContaining("Inventory movements are append-only");

        // TRUNCATE debe ser rechazado por trigger
        assertThatThrownBy(() -> jdbc.execute("TRUNCATE TABLE inventory_movements CASCADE"))
                .hasMessageContaining("Inventory movements are append-only");
    }

    private UUID insertProduct(UUID tenantId, String sku, String name, boolean requiresBatch, boolean active) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO products (id, tenant_id, sku, name, category, type, unit_of_measure, requires_batch, requires_prescription, active, created_at, updated_at) " +
                "VALUES (?, ?, ?, ?, 'General', 'MEDICAMENTO', 'Unidad', ?, false, ?, now(), now())",
                id, tenantId, sku, name, requiresBatch, active);
        return id;
    }

    private UUID createStandardUser(UUID tenantId, UUID branchId) {
        UUID userId = UUID.randomUUID();
        jdbc.update("INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, status, created_at, updated_at, version) " +
                "VALUES (?, ?, 'Standard', 'User', ?, 'hash', 'ACTIVO', now(), now(), 0)",
                userId, tenantId, "user-" + userId + "@petcare.test");
        jdbc.update("INSERT INTO user_branches (tenant_id, user_id, branch_id, primary_branch, assigned_at) VALUES (?, ?, ?, true, now())",
                tenantId, userId, branchId);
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
