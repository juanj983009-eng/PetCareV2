package com.petcare.enterprise.inventory.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.reset;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.identity.infrastructure.security.PetCarePrincipal;
import com.petcare.enterprise.inventory.application.ExpiredBatchProcessor;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase;
import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class BranchInventoryAlertsIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired private MockMvc mvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private ExpiredBatchProcessor expiredBatchProcessor;
    @Autowired private InventoryConsumptionUseCase consumptionUseCase;
    @MockitoSpyBean private AuditLogWriter auditWriter;
    @MockitoSpyBean private Clock clock;

    @AfterEach
    void resetSpies() {
        reset(auditWriter, clock);
    }

    @Test
    void getBranchAlertsSummaryReturnsCorrectCountsAndBreakdown() throws Exception {
        Fixture clinic = fixture("alerts-summary");
        UUID branchId = clinic.branchId();
        UUID tenantId = clinic.tenantId();
        LocalDate today = LocalDate.now();

        // 1. Producto con stock BAJO (igual a stock mínimo: 10.00 == 10.00)
        UUID prodBajo = insertProduct(tenantId, "SKU-BAJO", "Ibuprofeno Jarabe", false);
        insertBranchInventory(tenantId, branchId, prodBajo, 10.00, 10.00);

        // 2. Producto con stock CRITICO (2.00 <= 30% de 10.00)
        UUID prodCritico = insertProduct(tenantId, "SKU-CRIT", "Ceftriaxona Inyectable", false);
        insertBranchInventory(tenantId, branchId, prodCritico, 2.00, 10.00);

        // 3. Producto AGOTADO (saldo 0)
        UUID prodAgotado = insertProduct(tenantId, "SKU-AGOT", "Gasas Esterilizadas", false);
        insertBranchInventory(tenantId, branchId, prodAgotado, 0.00, 5.00);

        // 4. Producto NORMAL con lote por vencer (10 días)
        UUID prodNearExpiry = insertProduct(tenantId, "SKU-NEAR", "Vacuna Pentavalente", true);
        insertBranchInventory(tenantId, branchId, prodNearExpiry, 20.00, 10.00);
        insertBatch(tenantId, branchId, prodNearExpiry, "BATCH-NEAR", 10.00, today.plusDays(10), "ACTIVO");

        // 5. Producto NORMAL con lote vencido (-5 días)
        UUID prodExpired = insertProduct(tenantId, "SKU-EXP", "Antiparasitario Canino", true);
        insertBranchInventory(tenantId, branchId, prodExpired, 20.00, 10.00);
        insertBatch(tenantId, branchId, prodExpired, "BATCH-EXP", 5.00, today.minusDays(5), "ACTIVO");

        // 6. Producto Multi-Lote: tiene un lote vencido (-10 días) Y un lote por vencer (+20 días)
        UUID prodMultiBatch = insertProduct(tenantId, "SKU-MULTI", "Antibiótico Complejo", true);
        insertBranchInventory(tenantId, branchId, prodMultiBatch, 30.00, 10.00);
        insertBatch(tenantId, branchId, prodMultiBatch, "BATCH-M1-EXP", 8.00, today.minusDays(10), "ACTIVO");
        insertBatch(tenantId, branchId, prodMultiBatch, "BATCH-M2-NEAR", 12.00, today.plusDays(20), "ACTIVO");

        var adminAuth = auth(tenantId, clinic.adminUserId(), branchId, "INVENTORY_READ");

        // GET /api/v1/inventory/branches/{branchId}/alerts
        mvc.perform(get("/api/v1/inventory/branches/{branchId}/alerts", branchId)
                        .with(authentication(adminAuth)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.branchId").value(branchId.toString()))
                .andExpect(jsonPath("$.branchName").value("Sede Central"))
                .andExpect(jsonPath("$.lowStockProducts").value(1))
                .andExpect(jsonPath("$.criticalStockProducts").value(1))
                .andExpect(jsonPath("$.outOfStockProducts").value(1))
                .andExpect(jsonPath("$.totalStockAlerts").value(3))
                .andExpect(jsonPath("$.nearExpiryBatches").value(2)) // prodNearExpiry + prodMultiBatch
                .andExpect(jsonPath("$.expiredBatches").value(2))    // prodExpired + prodMultiBatch
                .andExpect(jsonPath("$.totalExpirationAlerts").value(4))
                .andExpect(jsonPath("$.totalAlerts").value(7));
    }

    @Test
    void productWithBothExpiredAndNearExpiryBatchesAppearsInBothFilters() throws Exception {
        Fixture clinic = fixture("multi-filter");
        UUID branchId = clinic.branchId();
        UUID tenantId = clinic.tenantId();
        LocalDate today = LocalDate.now();

        UUID prodMulti = insertProduct(tenantId, "SKU-DUAL", "Medicamento Dual", true);
        insertBranchInventory(tenantId, branchId, prodMulti, 25.00, 10.00);
        insertBatch(tenantId, branchId, prodMulti, "BATCH-DUAL-EXP", 5.00, today.minusDays(3), "ACTIVO");
        insertBatch(tenantId, branchId, prodMulti, "BATCH-DUAL-NEAR", 15.00, today.plusDays(15), "ACTIVO");

        var adminAuth = auth(tenantId, clinic.adminUserId(), branchId, "INVENTORY_READ");

        // 1. Filtrar por VENCIDO -> debe encontrar el producto dual
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "VENCIDO"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].productId").value(prodMulti.toString()))
                .andExpect(jsonPath("$.content[0].expiredBatchesCount").value(1))
                .andExpect(jsonPath("$.content[0].nearExpiryBatchesCount").value(1))
                .andExpect(jsonPath("$.content[0].hasExpiredBatch").value(true))
                .andExpect(jsonPath("$.content[0].hasNearExpiryBatch").value(true));

        // 2. Filtrar por PROXIMO_A_VENCER -> también debe encontrar el producto dual
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "PROXIMO_A_VENCER"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].productId").value(prodMulti.toString()))
                .andExpect(jsonPath("$.content[0].hasExpiredBatch").value(true))
                .andExpect(jsonPath("$.content[0].hasNearExpiryBatch").value(true));
    }

    @Test
    void scheduledTaskMarksExpiredBatchesAsVencidoWithAuditAndIdempotence() {
        Fixture clinic = fixture("sched-task");
        UUID branchId = clinic.branchId();
        UUID tenantId = clinic.tenantId();
        LocalDate today = LocalDate.now();

        UUID prod = insertProduct(tenantId, "SKU-SCHED", "Producto Prueba Tarea", true);
        insertBranchInventory(tenantId, branchId, prod, 50.00, 10.00);

        // Lote 1: ACTIVO y vencido -> debe marcarse VENCIDO
        UUID batch1 = insertBatch(tenantId, branchId, prod, "BATCH-1", 10.00, 10.00, today.minusDays(2), "ACTIVO");

        // Lote 2: RETIRADO y vencido -> NO debe alterarse
        UUID batch2 = insertBatch(tenantId, branchId, prod, "BATCH-2", 8.00, 8.00, today.minusDays(5), "RETIRADO");

        // Lote 3: AGOTADO y vencido -> NO debe alterarse (initial 10.00, available 0.00)
        UUID batch3 = insertBatch(tenantId, branchId, prod, "BATCH-3", 10.00, 0.00, today.minusDays(10), "AGOTADO");

        // Lote 4: ACTIVO y vigente -> NO debe alterarse
        UUID batch4 = insertBatch(tenantId, branchId, prod, "BATCH-4", 15.00, 15.00, today.plusDays(40), "ACTIVO");

        // Ejecutar proceso programado
        int updated = expiredBatchProcessor.processAllActiveBranches();
        assertThat(updated).isGreaterThanOrEqualTo(1);

        // Verificar estados en base de datos
        String status1 = jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batch1);
        BigDecimal qty1 = jdbc.queryForObject("SELECT available_quantity FROM product_batches WHERE id = ?", BigDecimal.class, batch1);
        assertThat(status1).isEqualTo("VENCIDO");
        assertThat(qty1).isEqualByComparingTo(new BigDecimal("10.00")); // Cantidad no modificada

        String status2 = jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batch2);
        assertThat(status2).isEqualTo("RETIRADO");

        String status3 = jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batch3);
        assertThat(status3).isEqualTo("AGOTADO");

        String status4 = jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batch4);
        assertThat(status4).isEqualTo("ACTIVO");

        // Verificar auditoría técnica (actor_user_id IS NULL)
        Integer auditCount = jdbc.queryForObject(
                "SELECT count(*) FROM audit_entries WHERE tenant_id = ? AND branch_id = ? AND entity_type = 'PRODUCT_BATCH' AND entity_id = ? AND action = 'PRODUCT_BATCH_EXPIRED' AND actor_user_id IS NULL",
                Integer.class, tenantId, branchId, batch1);
        assertThat(auditCount).isEqualTo(1);

        // Segunda ejecución debe ser completamente idempotente
        int secondRunUpdates = expiredBatchProcessor.processAllActiveBranches();
        // batch1 ya está VENCIDO, no debe volver a actualizarse
        Integer auditCountAfterSecondRun = jdbc.queryForObject(
                "SELECT count(*) FROM audit_entries WHERE tenant_id = ? AND branch_id = ? AND entity_type = 'PRODUCT_BATCH' AND entity_id = ? AND action = 'PRODUCT_BATCH_EXPIRED'",
                Integer.class, tenantId, branchId, batch1);
        assertThat(auditCountAfterSecondRun).isEqualTo(1);
    }

    @Test
    void batchesMarkedVencidoAreExcludedFromDispensation() throws Exception {
        Fixture clinic = fixture("disp-exclusion");
        UUID branchId = clinic.branchId();
        UUID tenantId = clinic.tenantId();
        LocalDate today = LocalDate.now();

        UUID prod = insertProduct(tenantId, "SKU-DISP-EXCL", "Producto Dispensación", true);
        insertBranchInventory(tenantId, branchId, prod, 30.00, 10.00);

        // Lote con status VENCIDO
        insertBatch(tenantId, branchId, prod, "BATCH-EXPIRED-ST", 10.00, today.minusDays(1), "VENCIDO");
        // Lote ACTIVO y vigente
        UUID activeBatch = insertBatch(tenantId, branchId, prod, "BATCH-VALID", 20.00, today.plusDays(90), "ACTIVO");

        var adminAuth = auth(tenantId, clinic.adminUserId(), branchId, "INVENTORY_READ");

        // GET /api/v1/inventory/branches/{branchId}/products/{productId}/batches debe excluir el lote VENCIDO
        mvc.perform(get("/api/v1/inventory/branches/{branchId}/products/{productId}/batches", branchId, prod)
                        .with(authentication(adminAuth)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(activeBatch.toString()))
                .andExpect(jsonPath("$[0].batchNumber").value("BATCH-VALID"));
    }

    @Test
    void securityAndTenantIsolationOnAlertsEndpoint() throws Exception {
        Fixture clinicA = fixture("iso-alerts-a");
        Fixture clinicB = fixture("iso-alerts-b");

        UUID secondBranchA = UUID.randomUUID();
        jdbc.update("INSERT INTO branches (id, tenant_id, name, time_zone, active, created_at) VALUES (?, ?, 'Sede Sur A', 'America/Lima', true, now())",
                secondBranchA, clinicA.tenantId());

        UUID nonAdminUserA = createStandardUser(clinicA.tenantId(), clinicA.branchId());

        // 1. Usuario de Clínica A consulta sede de Clínica B -> 404 (Aislamiento tenant)
        mvc.perform(get("/api/v1/inventory/branches/{branchId}/alerts", clinicB.branchId())
                        .with(authentication(auth(clinicA.tenantId(), clinicA.adminUserId(), clinicA.branchId(), "INVENTORY_READ"))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));

        // 2. Usuario no administrador de Clínica A consulta sede a la que no está asignado -> 403 (Regla de acceso por sucursal)
        mvc.perform(get("/api/v1/inventory/branches/{branchId}/alerts", secondBranchA)
                        .with(authentication(auth(clinicA.tenantId(), nonAdminUserA, clinicA.branchId(), "INVENTORY_READ"))))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));

        // 3. Usuario sin autoridad INVENTORY_READ -> 403
        mvc.perform(get("/api/v1/inventory/branches/{branchId}/alerts", clinicA.branchId())
                        .with(authentication(auth(clinicA.tenantId(), clinicA.adminUserId(), clinicA.branchId(), "APPOINTMENT_READ"))))
                .andExpect(status().isForbidden());

        // 4. Petición no autenticada -> 401
        mvc.perform(get("/api/v1/inventory/branches/{branchId}/alerts", clinicA.branchId()))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void filterAlertaStockReturnsAllLowCriticalAndOutOfStockProducts() throws Exception {
        Fixture clinic = fixture("alerta-stock-filter");
        UUID branchId = clinic.branchId();
        UUID tenantId = clinic.tenantId();

        // 1. Producto BAJO (10.00 <= 10.00)
        UUID prodBajo = insertProduct(tenantId, "SKU-F-BAJO", "Producto Bajo", false);
        insertBranchInventory(tenantId, branchId, prodBajo, 10.00, 10.00);

        // 2. Producto CRITICO (2.00 <= 30% de 10.00)
        UUID prodCrit = insertProduct(tenantId, "SKU-F-CRIT", "Producto Critico", false);
        insertBranchInventory(tenantId, branchId, prodCrit, 2.00, 10.00);

        // 3. Producto AGOTADO (0.00)
        UUID prodAgot = insertProduct(tenantId, "SKU-F-AGOT", "Producto Agotado", false);
        insertBranchInventory(tenantId, branchId, prodAgot, 0.00, 5.00);

        // 4. Producto NORMAL (20.00 > 10.00)
        UUID prodNorm = insertProduct(tenantId, "SKU-F-NORM", "Producto Normal", false);
        insertBranchInventory(tenantId, branchId, prodNorm, 20.00, 10.00);

        var adminAuth = auth(tenantId, clinic.adminUserId(), branchId, "INVENTORY_READ");

        // GET /api/v1/inventory/branches/{branchId}/alerts -> totalStockAlerts == 3
        mvc.perform(get("/api/v1/inventory/branches/{branchId}/alerts", branchId)
                        .with(authentication(adminAuth)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalStockAlerts").value(3))
                .andExpect(jsonPath("$.lowStockProducts").value(1))
                .andExpect(jsonPath("$.criticalStockProducts").value(1))
                .andExpect(jsonPath("$.outOfStockProducts").value(1));

        // GET /api/v1/inventory/stocks?branchId=...&status=ALERTA_STOCK -> totalElements == 3
        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "ALERTA_STOCK"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.content[?(@.productId == '" + prodBajo + "')].stockStatus").value("BAJO"))
                .andExpect(jsonPath("$.content[?(@.productId == '" + prodCrit + "')].stockStatus").value("CRITICO"))
                .andExpect(jsonPath("$.content[?(@.productId == '" + prodAgot + "')].stockStatus").value("AGOTADO"))
                .andExpect(jsonPath("$.content[?(@.productId == '" + prodNorm + "')]").doesNotExist());
    }

    @Test
    void fefoAndExpirationLocksExecuteInDeterministicOrderWithoutDeadlock() throws Exception {
        Fixture clinic = fixture("lock-order");
        UUID branchId = clinic.branchId();
        UUID tenantId = clinic.tenantId();
        LocalDate today = LocalDate.now();

        // Creamos dos productos con lote.
        // Los IDs determinan el nivel 1 de bloqueo (product_id ASC).
        UUID prodA = insertProduct(tenantId, "SKU-LOCK-A", "Producto Lock A", true);
        UUID prodB = insertProduct(tenantId, "SKU-LOCK-B", "Producto Lock B", true);
        insertBranchInventory(tenantId, branchId, prodA, 50.00, 10.00);
        insertBranchInventory(tenantId, branchId, prodB, 50.00, 10.00);

        // Para cada producto insertamos dos lotes con ID inversamente ordenado respecto a la fecha de vencimiento:
        // Lote 1: ID con prefijo 'ffff', vencido (-5 días) -> en orden por fecha es PRIMERO, en orden por ID es ÚLTIMO.
        // Lote 2: ID con prefijo '0000', vigente (+30 días) -> en orden por fecha es ÚLTIMO, en orden por ID es PRIMERO.
        UUID batchAExpired = insertBatchWithId(UUID.fromString("ffffffff-0000-0000-0000-000000000001"),
                tenantId, branchId, prodA, "BATCH-A-EXP", 10.00, 10.00, today.minusDays(5), "ACTIVO");
        UUID batchAActive = insertBatchWithId(UUID.fromString("00000000-0000-0000-0000-000000000001"),
                tenantId, branchId, prodA, "BATCH-A-ACT", 40.00, 40.00, today.plusDays(30), "ACTIVO");

        UUID batchBExpired = insertBatchWithId(UUID.fromString("ffffffff-0000-0000-0000-000000000002"),
                tenantId, branchId, prodB, "BATCH-B-EXP", 10.00, 10.00, today.minusDays(3), "ACTIVO");
        UUID batchBActive = insertBatchWithId(UUID.fromString("00000000-0000-0000-0000-000000000002"),
                tenantId, branchId, prodB, "BATCH-B-ACT", 40.00, 40.00, today.plusDays(30), "ACTIVO");

        // Ejecutar concurrentemente:
        // Hilo 1: Tarea de vencimiento de lotes (processAllActiveBranches)
        // Hilo 2: Consumo por prescripción FEFO (consumeForConsultation)
        UUID consultationId = UUID.randomUUID();
        UUID corrId = UUID.randomUUID();
        var items = List.of(
                new InventoryConsumptionUseCase.ItemToConsume(UUID.randomUUID(), prodA, new BigDecimal("5.00"), null),
                new InventoryConsumptionUseCase.ItemToConsume(UUID.randomUUID(), prodB, new BigDecimal("5.00"), null)
        );
        var consumeCmd = new InventoryConsumptionUseCase.ConsumeConsultationStockCommand(
                tenantId, branchId, consultationId, clinic.adminUserId(), corrId, items);

        ExecutorService executor = Executors.newFixedThreadPool(2);
        try {
            Future<Integer> taskFuture = executor.submit(() -> expiredBatchProcessor.processAllActiveBranches());
            Future<List<InventoryConsumptionUseCase.DispensationMovementResult>> consumeFuture =
                    executor.submit(() -> consumptionUseCase.consumeForConsultation(consumeCmd));

            Integer expiredUpdated = taskFuture.get(10, TimeUnit.SECONDS);
            List<InventoryConsumptionUseCase.DispensationMovementResult> dispResults = consumeFuture.get(10, TimeUnit.SECONDS);

            assertThat(expiredUpdated).isGreaterThanOrEqualTo(2);
            assertThat(dispResults).hasSize(2);

            // Verificar saldos y estados:
            String statusAExp = jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batchAExpired);
            String statusBExp = jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batchBExpired);
            assertThat(statusAExp).isEqualTo("VENCIDO");
            assertThat(statusBExp).isEqualTo("VENCIDO");

            // Lotes activos descontaron 5.00 cada uno (40.00 - 5.00 = 35.00)
            BigDecimal availA = jdbc.queryForObject("SELECT available_quantity FROM product_batches WHERE id = ?", BigDecimal.class, batchAActive);
            BigDecimal availB = jdbc.queryForObject("SELECT available_quantity FROM product_batches WHERE id = ?", BigDecimal.class, batchBActive);
            assertThat(availA).isEqualByComparingTo(new BigDecimal("35.00"));
            assertThat(availB).isEqualByComparingTo(new BigDecimal("35.00"));

            // Saldos en branch_inventories: 50.00 - 5.00 = 45.00
            BigDecimal stockA = jdbc.queryForObject("SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                    BigDecimal.class, tenantId, branchId, prodA);
            BigDecimal stockB = jdbc.queryForObject("SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                    BigDecimal.class, tenantId, branchId, prodB);
            assertThat(stockA).isEqualByComparingTo(new BigDecimal("45.00"));
            assertThat(stockB).isEqualByComparingTo(new BigDecimal("45.00"));
        } finally {
            executor.shutdownNow();
        }
    }

    @Test
    void auditFailureRollsBackMarkingForFailedBranchWithoutHaltingOtherBranches() {
        Fixture clinicA = fixture("aud-fail-a");
        Fixture clinicB = fixture("aud-fail-b");
        LocalDate today = LocalDate.now();

        UUID prodA = insertProduct(clinicA.tenantId(), "SKU-FAIL-A", "Prod Audit A", true);
        insertBranchInventory(clinicA.tenantId(), clinicA.branchId(), prodA, 20.00, 5.00);
        UUID batchA = insertBatch(clinicA.tenantId(), clinicA.branchId(), prodA, "B-FAIL-A", 10.00, today.minusDays(2), "ACTIVO");

        UUID prodB = insertProduct(clinicB.tenantId(), "SKU-FAIL-B", "Prod Audit B", true);
        insertBranchInventory(clinicB.tenantId(), clinicB.branchId(), prodB, 20.00, 5.00);
        UUID batchB = insertBatch(clinicB.tenantId(), clinicB.branchId(), prodB, "B-SUCC-B", 10.00, today.minusDays(2), "ACTIVO");

        // Simular fallo de auditoría únicamente para la sede clinicA
        doAnswer(invocation -> {
            AuditRecord record = invocation.getArgument(0);
            if (clinicA.branchId().equals(record.branchId())) {
                throw new RuntimeException("Simulated audit write failure for clinic A");
            }
            return invocation.callRealMethod();
        }).when(auditWriter).append(any(AuditRecord.class));

        // Ejecutar proceso programado
        int updated = expiredBatchProcessor.processAllActiveBranches();
        assertThat(updated).isGreaterThanOrEqualTo(1);

        // clinicA: transacción revertida por el fallo de auditoría -> status sigue ACTIVO
        String statusA = jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batchA);
        assertThat(statusA).isEqualTo("ACTIVO");

        // clinicB: procesada exitosamente a pesar del fallo en clinicA -> status marcado como VENCIDO
        String statusB = jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batchB);
        assertThat(statusB).isEqualTo("VENCIDO");

        // Auditoría registrada para clinicB, pero no para clinicA
        Integer auditA = jdbc.queryForObject("SELECT count(*) FROM audit_entries WHERE tenant_id = ? AND branch_id = ?",
                Integer.class, clinicA.tenantId(), clinicA.branchId());
        Integer auditB = jdbc.queryForObject("SELECT count(*) FROM audit_entries WHERE tenant_id = ? AND branch_id = ? AND entity_id = ?",
                Integer.class, clinicB.tenantId(), clinicB.branchId(), batchB);
        assertThat(auditA).isZero();
        assertThat(auditB).isEqualTo(1);
    }

    @Test
    void timeZonesAndControlledClockDifferentiateYesterdayTodayAndThreshold() throws Exception {
        Fixture clinic = fixture("tz-clock");
        UUID tenantId = clinic.tenantId();

        // Sede Lima (America/Lima, UTC-5) y Sede Tokyo (Asia/Tokyo, UTC+9)
        UUID branchLima = clinic.branchId();
        UUID branchTokyo = UUID.randomUUID();
        jdbc.update("INSERT INTO branches (id, tenant_id, name, time_zone, active, created_at) VALUES (?, ?, 'Sede Tokyo', 'Asia/Tokyo', true, now())",
                branchTokyo, tenantId);

        // Fijamos el reloj en 2026-11-20T02:00:00Z:
        // En Lima (UTC-5): 2026-11-19T21:00:00 -> 'today' es 2026-11-19
        // En Tokyo (UTC+9): 2026-11-20T11:00:00 -> 'today' es 2026-11-20
        Instant fixedInstant = Instant.parse("2026-11-20T02:00:00Z");
        doReturn(fixedInstant).when(clock).instant();

        UUID prodLima = insertProduct(tenantId, "SKU-TZ-LIMA", "Producto Lima", true);
        insertBranchInventory(tenantId, branchLima, prodLima, 40.00, 10.00);

        UUID prodTokyo = insertProduct(tenantId, "SKU-TZ-TKY", "Producto Tokyo", true);
        insertBranchInventory(tenantId, branchTokyo, prodTokyo, 10.00, 5.00);

        // Lotes en Lima (donde today = 2026-11-19):
        // L1: vence 2026-11-18 (ayer en Lima) -> VENCIDO
        UUID batchLimaAyer = insertBatch(tenantId, branchLima, prodLima, "BL-AYER", 10.00, LocalDate.of(2026, 11, 18), "ACTIVO");
        // L2: vence 2026-11-19 (hoy en Lima) -> NO vencido todavía (vigente hasta fin de hoy), PROXIMO_A_VENCER
        UUID batchLimaHoy = insertBatch(tenantId, branchLima, prodLima, "BL-HOY", 10.00, LocalDate.of(2026, 11, 19), "ACTIVO");
        // L3: vence hoy + 30 días = 2026-12-19 (umbral exacto 30 días) -> PROXIMO_A_VENCER
        UUID batchLimaUmbral30 = insertBatch(tenantId, branchLima, prodLima, "BL-U30", 10.00, LocalDate.of(2026, 12, 19), "ACTIVO");
        // L4: vence hoy + 31 días = 2026-12-20 (fuera de umbral) -> VIGENTE (no en alertas)
        UUID batchLimaFuera31 = insertBatch(tenantId, branchLima, prodLima, "BL-F31", 10.00, LocalDate.of(2026, 12, 20), "ACTIVO");

        // Lotes en Tokyo (donde today = 2026-11-20):
        // T1: vence 2026-11-19 (ayer en Tokyo) -> VENCIDO
        UUID batchTokyoExp = insertBatch(tenantId, branchTokyo, prodTokyo, "BT-EXP", 10.00, LocalDate.of(2026, 11, 19), "ACTIVO");

        var adminAuthLima = auth(tenantId, clinic.adminUserId(), branchLima, "INVENTORY_READ");
        var adminAuthTokyo = auth(tenantId, clinic.adminUserId(), branchTokyo, "INVENTORY_READ");

        // Verificar alertas en Lima:
        // expiredBatches = 1 (solo batchLimaAyer, batchLimaHoy no es vencido)
        // nearExpiryBatches = 2 (batchLimaHoy y batchLimaUmbral30; batchLimaFuera31 no cuenta)
        mvc.perform(get("/api/v1/inventory/branches/{branchId}/alerts", branchLima)
                        .with(authentication(adminAuthLima)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.expiredBatches").value(1))
                .andExpect(jsonPath("$.nearExpiryBatches").value(2));

        // Verificar alertas en Tokyo:
        // batchTokyoExp vence 2026-11-19, en Tokyo hoy es 2026-11-20 -> expiredBatches = 1
        mvc.perform(get("/api/v1/inventory/branches/{branchId}/alerts", branchTokyo)
                        .with(authentication(adminAuthTokyo)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.expiredBatches").value(1))
                .andExpect(jsonPath("$.nearExpiryBatches").value(0));

        // Ejecutar marcado de lotes vencidos con este reloj
        expiredBatchProcessor.processAllActiveBranches();

        // En Lima: batchLimaAyer se marca VENCIDO; batchLimaHoy permanece ACTIVO
        String statusLimaAyer = jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batchLimaAyer);
        String statusLimaHoy = jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batchLimaHoy);
        assertThat(statusLimaAyer).isEqualTo("VENCIDO");
        assertThat(statusLimaHoy).isEqualTo("ACTIVO");

        // En Tokyo: batchTokyoExp se marca VENCIDO
        String statusTokyoExp = jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batchTokyoExp);
        assertThat(statusTokyoExp).isEqualTo("VENCIDO");
    }

    @Test
    void getRequestsDoNotModifyStateOrGenerateAudit() throws Exception {
        Fixture clinic = fixture("readonly-get");
        UUID branchId = clinic.branchId();
        UUID tenantId = clinic.tenantId();
        LocalDate today = LocalDate.now();

        UUID prod = insertProduct(tenantId, "SKU-RO-1", "Prod ReadOnly", true);
        insertBranchInventory(tenantId, branchId, prod, 2.00, 10.00); // CRITICO
        UUID batchExp = insertBatch(tenantId, branchId, prod, "B-RO-EXP", 1.00, today.minusDays(5), "ACTIVO");
        UUID batchNear = insertBatch(tenantId, branchId, prod, "B-RO-NEAR", 1.00, today.plusDays(10), "ACTIVO");

        var adminAuth = auth(tenantId, clinic.adminUserId(), branchId, "INVENTORY_READ");

        var snapshotBefore = jdbc.queryForMap(
                "SELECT status, available_quantity, updated_at FROM product_batches WHERE id = ?", batchExp);
        Integer auditCountBefore = jdbc.queryForObject(
                "SELECT count(*) FROM audit_entries WHERE tenant_id = ?", Integer.class, tenantId);

        // Ejecutar varias consultas GET
        mvc.perform(get("/api/v1/inventory/branches/{branchId}/alerts", branchId)
                        .with(authentication(adminAuth)))
                .andExpect(status().isOk());

        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString()))
                .andExpect(status().isOk());

        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "ALERTA_STOCK"))
                .andExpect(status().isOk());

        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "VENCIDO"))
                .andExpect(status().isOk());

        mvc.perform(get("/api/v1/inventory/stocks")
                        .with(authentication(adminAuth))
                        .param("branchId", branchId.toString())
                        .param("status", "PROXIMO_A_VENCER"))
                .andExpect(status().isOk());

        // Verificar que el estado del lote sigue ACTIVO y updated_at no cambió
        var snapshotAfter = jdbc.queryForMap(
                "SELECT status, available_quantity, updated_at FROM product_batches WHERE id = ?", batchExp);
        assertThat(snapshotAfter.get("status")).isEqualTo("ACTIVO");
        assertThat(snapshotAfter.get("status")).isEqualTo(snapshotBefore.get("status"));
        assertThat(snapshotAfter.get("available_quantity")).isEqualTo(snapshotBefore.get("available_quantity"));
        assertThat(snapshotAfter.get("updated_at")).isEqualTo(snapshotBefore.get("updated_at"));

        // Verificar que no se generó ninguna entrada de auditoría
        Integer auditCountAfter = jdbc.queryForObject(
                "SELECT count(*) FROM audit_entries WHERE tenant_id = ?", Integer.class, tenantId);
        assertThat(auditCountAfter).isEqualTo(auditCountBefore);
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

    private UUID insertBatch(UUID tenantId, UUID branchId, UUID productId, String batchNumber, double quantity, LocalDate expDate, String status) {
        return insertBatch(tenantId, branchId, productId, batchNumber, quantity, quantity, expDate, status);
    }

    private UUID insertBatch(UUID tenantId, UUID branchId, UUID productId, String batchNumber, double initialQuantity, double availableQuantity, LocalDate expDate, String status) {
        return insertBatchWithId(UUID.randomUUID(), tenantId, branchId, productId, batchNumber, initialQuantity, availableQuantity, expDate, status);
    }

    private UUID insertBatchWithId(UUID id, UUID tenantId, UUID branchId, UUID productId, String batchNumber, double initialQuantity, double availableQuantity, LocalDate expDate, String status) {
        jdbc.update("INSERT INTO product_batches (id, tenant_id, branch_id, product_id, batch_number, entry_date, expiration_date, initial_quantity, available_quantity, status, created_at, updated_at) " +
                "VALUES (?, ?, ?, ?, ?, current_date, ?, ?, ?, ?, now(), now())",
                id, tenantId, branchId, productId, batchNumber, expDate, initialQuantity, availableQuantity, status);
        return id;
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
