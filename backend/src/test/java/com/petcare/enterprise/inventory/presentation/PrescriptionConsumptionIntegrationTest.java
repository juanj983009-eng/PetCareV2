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
class PrescriptionConsumptionIntegrationTest extends PostgreSqlIntegrationTest {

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
    void happyPathDispensationOnConsultationFinalize() throws Exception {
        Fixture f = setupFixture("dispense-happy");
        UUID productId = insertProduct(f.tenantId, "SKU-AMOX", "Amoxicilina 500mg", true, true);
        insertBranchInventory(f.tenantId, f.branchId, productId, new BigDecimal("20.000"));
        UUID batchId = insertProductBatch(
                f.tenantId, f.branchId, productId, "LOTE-H1",
                LocalDate.now().plusMonths(6), new BigDecimal("20.000"), "ACTIVO");

        UUID consultationId = createAndStartConsultation(f, "Control y medicación");

        // Emitir prescripción vinculada a producto del catálogo con cantidad explícita
        String issuePayload = """
                {
                    "generalInstructions": "Tomar con abundante agua",
                    "items": [
                        {
                            "medicationName": "Amoxicilina 500mg",
                            "dosage": "1 comprimido",
                            "frequency": "Cada 12 horas",
                            "duration": "7 días",
                            "route": "Oral",
                            "instructions": "Con comida",
                            "productId": "%s",
                            "quantity": 5.000
                        }
                    ]
                }
                """.formatted(productId);

        MvcResult emitRes = mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(issuePayload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.items[0].productId").value(productId.toString()))
                .andExpect(jsonPath("$.items[0].dispenseQuantity").value(5.0))
                .andExpect(jsonPath("$.items[0].dispensed").value(false))
                .andReturn();

        JsonNode emitNode = objectMapper.readTree(emitRes.getResponse().getContentAsString());
        UUID prescriptionId = UUID.fromString(emitNode.get("id").asText());
        UUID itemId = UUID.fromString(emitNode.get("items").get(0).get("id").asText());

        // Stock previo a la finalización
        BigDecimal stockBefore = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenantId, f.branchId, productId);
        assertThat(stockBefore).isEqualByComparingTo("20.000");

        // Finalizar consulta
        mvc.perform(post("/api/v1/consultations/" + consultationId + "/finalize")
                        .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FINALIZADA"));

        // Verificaciones de descuento y consistencia
        BigDecimal stockAfter = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenantId, f.branchId, productId);
        assertThat(stockAfter).isEqualByComparingTo("15.000");

        BigDecimal batchQtyAfter = jdbc.queryForObject(
                "SELECT available_quantity FROM product_batches WHERE id = ?",
                BigDecimal.class, batchId);
        assertThat(batchQtyAfter).isEqualByComparingTo("15.000");

        // Movimiento inmutable de salida
        List<UUID> movementIds = jdbc.query(
                "SELECT id FROM inventory_movements WHERE tenant_id = ? AND product_id = ? AND type = 'CONSUMO_PRESCRIPCION' AND sign = -1",
                (rs, r) -> rs.getObject("id", UUID.class),
                f.tenantId, productId);
        assertThat(movementIds).hasSize(1);
        UUID movementId = movementIds.get(0);

        // Registro en prescription_item_dispensations
        Integer dispCount = jdbc.queryForObject(
                "SELECT count(*) FROM prescription_item_dispensations WHERE tenant_id = ? AND prescription_item_id = ? AND inventory_movement_id = ?",
                Integer.class, f.tenantId, itemId, movementId);
        assertThat(dispCount).isEqualTo(1);

        // Ítem de prescripción marcado como dispensado
        Boolean isDispensed = jdbc.queryForObject(
                "SELECT dispensed FROM prescription_items WHERE id = ?",
                Boolean.class, itemId);
        assertThat(isDispensed).isTrue();

        // Auditoría registrada
        Integer auditCount = jdbc.queryForObject(
                "SELECT count(*) FROM audit_entries WHERE tenant_id = ? AND entity_type = 'INVENTORY_MOVEMENT' AND action = 'INVENTORY_CONSUMPTION_CONFIRMED' AND entity_id = ?",
                Integer.class, f.tenantId, movementId);
        assertThat(auditCount).isEqualTo(1);
    }

    @Test
    void fefoSplitsAcrossMultipleBatches() throws Exception {
        Fixture f = setupFixture("dispense-fefo-split");
        UUID productId = insertProduct(f.tenantId, "SKU-AMOX-FEFO", "Amoxicilina FEFO", true, true);
        insertBranchInventory(f.tenantId, f.branchId, productId, new BigDecimal("20.000"));

        // Lote 1 vence en 1 mes (disponible 10)
        UUID batch1 = insertProductBatch(
                f.tenantId, f.branchId, productId, "LOTE-EXP1",
                LocalDate.now().plusMonths(1), new BigDecimal("10.000"), "ACTIVO");
        // Lote 2 vence en 3 meses (disponible 10)
        UUID batch2 = insertProductBatch(
                f.tenantId, f.branchId, productId, "LOTE-EXP2",
                LocalDate.now().plusMonths(3), new BigDecimal("10.000"), "ACTIVO");

        UUID consultationId = createAndStartConsultation(f, "Infección bacteriana");

        // Prescripción que requiere 15 unidades (ningún lote por sí solo alcanza, pero el total vigente sí)
        String issuePayload = """
                {
                    "items": [
                        {
                            "medicationName": "Amoxicilina FEFO",
                            "dosage": "1 comprimido",
                            "frequency": "Cada 8 horas",
                            "duration": "5 días",
                            "productId": "%s",
                            "quantity": 15.000
                        }
                    ]
                }
                """.formatted(productId);

        mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(issuePayload))
                .andExpect(status().isCreated());

        // Finalizar consulta
        mvc.perform(post("/api/v1/consultations/" + consultationId + "/finalize")
                        .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                .andExpect(status().isOk());

        // Lote 1 debe agotarse completamente (10 consumidos -> disponible 0, AGOTADO)
        BigDecimal b1Available = jdbc.queryForObject(
                "SELECT available_quantity FROM product_batches WHERE id = ?", BigDecimal.class, batch1);
        String b1Status = jdbc.queryForObject(
                "SELECT status FROM product_batches WHERE id = ?", String.class, batch1);
        assertThat(b1Available).isEqualByComparingTo("0.000");
        assertThat(b1Status).isEqualTo("AGOTADO");

        // Lote 2 debe descontar 5 unidades (10 - 5 = 5 disponible, ACTIVO)
        BigDecimal b2Available = jdbc.queryForObject(
                "SELECT available_quantity FROM product_batches WHERE id = ?", BigDecimal.class, batch2);
        String b2Status = jdbc.queryForObject(
                "SELECT status FROM product_batches WHERE id = ?", String.class, batch2);
        assertThat(b2Available).isEqualByComparingTo("5.000");
        assertThat(b2Status).isEqualTo("ACTIVO");

        // Saldo total en inventario sucursal = 5.000
        BigDecimal stockAfter = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenantId, f.branchId, productId);
        assertThat(stockAfter).isEqualByComparingTo("5.000");

        // Debe registrar 2 movimientos (uno por lote utilizado)
        List<BigDecimal> movementQtys = jdbc.query(
                "SELECT quantity FROM inventory_movements WHERE tenant_id = ? AND product_id = ? AND type = 'CONSUMO_PRESCRIPCION' ORDER BY quantity DESC",
                (rs, r) -> rs.getBigDecimal("quantity"),
                f.tenantId, productId);
        assertThat(movementQtys).hasSize(2);
        assertThat(movementQtys.get(0)).isEqualByComparingTo("10.000");
        assertThat(movementQtys.get(1)).isEqualByComparingTo("5.000");

        // Debe haber 2 filas en prescription_item_dispensations
        Integer dispRows = jdbc.queryForObject(
                "SELECT count(*) FROM prescription_item_dispensations WHERE tenant_id = ? AND product_id = ?",
                Integer.class, f.tenantId, productId);
        assertThat(dispRows).isEqualTo(2);
    }

    @Test
    void specificBatchDispensationHonorsVeterinarianSelection() throws Exception {
        Fixture f = setupFixture("dispense-specific-batch");
        UUID productId = insertProduct(f.tenantId, "SKU-SPEC", "Medicamento Específico", true, true);
        insertBranchInventory(f.tenantId, f.branchId, productId, new BigDecimal("20.000"));

        // Lote A vence antes (en 1 mes)
        UUID batchA = insertProductBatch(
                f.tenantId, f.branchId, productId, "LOTE-EARLY",
                LocalDate.now().plusMonths(1), new BigDecimal("10.000"), "ACTIVO");
        // Lote B vence después (en 6 meses)
        UUID batchB = insertProductBatch(
                f.tenantId, f.branchId, productId, "LOTE-LATER",
                LocalDate.now().plusMonths(6), new BigDecimal("10.000"), "ACTIVO");

        UUID consultationId = createAndStartConsultation(f, "Caso específico");

        // El veterinario elige explícitamente Lote B
        String issuePayload = """
                {
                    "items": [
                        {
                            "medicationName": "Medicamento Específico",
                            "dosage": "1 unidad",
                            "frequency": "Cada 24 horas",
                            "duration": "3 días",
                            "productId": "%s",
                            "quantity": 3.000,
                            "specifiedBatchId": "%s"
                        }
                    ]
                }
                """.formatted(productId, batchB);

        mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(issuePayload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.items[0].specifiedBatchId").value(batchB.toString()));

        // Finalizar consulta
        mvc.perform(post("/api/v1/consultations/" + consultationId + "/finalize")
                        .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                .andExpect(status().isOk());

        // Lote A debe mantenerse intacto en 10.000
        BigDecimal aAvailable = jdbc.queryForObject(
                "SELECT available_quantity FROM product_batches WHERE id = ?", BigDecimal.class, batchA);
        assertThat(aAvailable).isEqualByComparingTo("10.000");

        // Lote B debe descontar 3 unidades (10 - 3 = 7)
        BigDecimal bAvailable = jdbc.queryForObject(
                "SELECT available_quantity FROM product_batches WHERE id = ?", BigDecimal.class, batchB);
        assertThat(bAvailable).isEqualByComparingTo("7.000");

        // Movimiento debe apuntar a Lote B
        UUID batchInMovement = jdbc.queryForObject(
                "SELECT batch_id FROM inventory_movements WHERE tenant_id = ? AND product_id = ?",
                UUID.class, f.tenantId, productId);
        assertThat(batchInMovement).isEqualTo(batchB);
    }

    @Test
    void insufficientStockRollsBackEntireFinalization() throws Exception {
        Fixture f = setupFixture("dispense-rollback");
        UUID productId = insertProduct(f.tenantId, "SKU-POOR", "Medicamento Escaso", true, true);
        insertBranchInventory(f.tenantId, f.branchId, productId, new BigDecimal("10.000"));
        UUID batch = insertProductBatch(
                f.tenantId, f.branchId, productId, "LOTE-ESC1",
                LocalDate.now().plusMonths(6), new BigDecimal("10.000"), "ACTIVO");

        UUID consultationId = createAndStartConsultation(f, "Atención urgente");

        // Prescripción que pide 10 unidades cuando hay 10 (emisión válida)
        String issuePayload = """
                {
                    "items": [
                        {
                            "medicationName": "Medicamento Escaso",
                            "dosage": "1 unidad",
                            "frequency": "Cada 12 horas",
                            "duration": "10 días",
                            "productId": "%s",
                            "quantity": 10.000
                        }
                    ]
                }
                """.formatted(productId);

        mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(issuePayload))
                .andExpect(status().isCreated());

        // Stock se agota entre emisión y finalización (e.g. otra consulta o ajuste consumió el stock)
        jdbc.update("UPDATE branch_inventories SET current_stock = 0 WHERE tenant_id = ? AND product_id = ?",
                f.tenantId, productId);
        jdbc.update("UPDATE product_batches SET available_quantity = 0 WHERE tenant_id = ? AND product_id = ?",
                f.tenantId, productId);

        // Intentar finalizar consulta: DEBE fallar por stock insuficiente
        mvc.perform(post("/api/v1/consultations/" + consultationId + "/finalize")
                        .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"));

        // ROLLBACK COMPLETO:
        // 1. La consulta debe seguir en BORRADOR
        String cStatus = jdbc.queryForObject(
                "SELECT status FROM consultations WHERE id = ?", String.class, consultationId);
        assertThat(cStatus).isEqualTo("BORRADOR");

        // 2. La cita debe seguir en EN_ATENCION
        String apptStatus = jdbc.queryForObject("""
                SELECT a.status FROM appointments a
                JOIN consultations c ON c.appointment_id = a.id
                WHERE c.id = ?
                """, String.class, consultationId);
        assertThat(apptStatus).isEqualTo("EN_ATENCION");

        // 3. El stock de sucursal permanece intacto (0.000)
        BigDecimal stock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenantId, f.branchId, productId);
        assertThat(stock).isEqualByComparingTo("0.000");

        // 4. Cero movimientos de inventario registrados
        Integer mCount = jdbc.queryForObject(
                "SELECT count(*) FROM inventory_movements WHERE tenant_id = ? AND product_id = ?",
                Integer.class, f.tenantId, productId);
        assertThat(mCount).isEqualTo(0);

        // 5. Cero filas en dispensaciones
        Integer dCount = jdbc.queryForObject(
                "SELECT count(*) FROM prescription_item_dispensations WHERE tenant_id = ?",
                Integer.class, f.tenantId);
        assertThat(dCount).isEqualTo(0);
    }

    @Test
    void idempotentFinalizationDoesNotDuplicateMovements() throws Exception {
        Fixture f = setupFixture("dispense-idempotent");
        UUID productId = insertProduct(f.tenantId, "SKU-IDEM", "Medicamento Idem", true, true);
        insertBranchInventory(f.tenantId, f.branchId, productId, new BigDecimal("10.000"));
        insertProductBatch(
                f.tenantId, f.branchId, productId, "LOTE-IDEM1",
                LocalDate.now().plusMonths(6), new BigDecimal("10.000"), "ACTIVO");

        UUID consultationId = createAndStartConsultation(f, "Consulta única");

        String issuePayload = """
                {
                    "items": [
                        {
                            "medicationName": "Medicamento Idem",
                            "dosage": "1 unidad",
                            "frequency": "Cada 12 horas",
                            "duration": "2 días",
                            "productId": "%s",
                            "quantity": 2.000
                        }
                    ]
                }
                """.formatted(productId);

        mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(issuePayload))
                .andExpect(status().isCreated());

        // Primera finalización: exitosa
        mvc.perform(post("/api/v1/consultations/" + consultationId + "/finalize")
                        .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FINALIZADA"));

        // Segunda llamada a finalización: debe responder idempotentemente
        mvc.perform(post("/api/v1/consultations/" + consultationId + "/finalize")
                        .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FINALIZADA"));

        // Verificar que NO se duplicaron movimientos (exactamente 1)
        Integer mCount = jdbc.queryForObject(
                "SELECT count(*) FROM inventory_movements WHERE tenant_id = ? AND product_id = ?",
                Integer.class, f.tenantId, productId);
        assertThat(mCount).isEqualTo(1);

        // Stock final: exactamente 8.000 (10 - 2, no 10 - 4)
        BigDecimal stock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenantId, f.branchId, productId);
        assertThat(stock).isEqualByComparingTo("8.000");
    }

    @Test
    void externalPrescriptionPreservesNoStockDeduction() throws Exception {
        Fixture f = setupFixture("dispense-external");
        UUID consultationId = createAndStartConsultation(f, "Atención externa");

        String issuePayload = """
                {
                    "generalInstructions": "Comprar en farmacia humana",
                    "items": [
                        {
                            "medicationName": "Paracetamol Gotas",
                            "dosage": "5 gotas",
                            "frequency": "Cada 8 horas",
                            "duration": "3 días",
                            "route": "Oral"
                        }
                    ]
                }
                """;

        mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(issuePayload))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.items[0].productId").doesNotExist())
                .andExpect(jsonPath("$.items[0].dispensed").value(false));

        // Finalizar consulta
        mvc.perform(post("/api/v1/consultations/" + consultationId + "/finalize")
                        .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FINALIZADA"));

        // Cero movimientos de inventario
        Integer mCount = jdbc.queryForObject(
                "SELECT count(*) FROM inventory_movements WHERE tenant_id = ?",
                Integer.class, f.tenantId);
        assertThat(mCount).isEqualTo(0);
    }

    @Test
    void productAvailabilityAndBatchesEndpoints() throws Exception {
        Fixture f = setupFixture("dispense-avail-endpoint");
        UUID productId = insertProduct(f.tenantId, "SKU-AVAIL", "Producto Disponible", true, true);
        insertBranchInventory(f.tenantId, f.branchId, productId, new BigDecimal("12.500"));
        UUID batchId = insertProductBatch(
                f.tenantId, f.branchId, productId, "LOTE-V1",
                LocalDate.now().plusMonths(4), new BigDecimal("12.500"), "ACTIVO");

        // Consultar disponibilidad general de producto en sucursal
        mvc.perform(get("/api/v1/inventory/branches/" + f.branchId + "/products/" + productId + "/availability")
                        .with(authentication(auth(f, "INVENTORY_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.productId").value(productId.toString()))
                .andExpect(jsonPath("$.currentStock").value(12.5))
                .andExpect(jsonPath("$.requiresBatch").value(true))
                .andExpect(jsonPath("$.availableBatches[0].batchNumber").value("LOTE-V1"))
                .andExpect(jsonPath("$.availableBatches[0].availableQuantity").value(12.5));

        // Consultar lotes vigentes directamente
        mvc.perform(get("/api/v1/inventory/branches/" + f.branchId + "/products/" + productId + "/batches")
                        .with(authentication(auth(f, "INVENTORY_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(batchId.toString()))
                .andExpect(jsonPath("$[0].batchNumber").value("LOTE-V1"));
    }

    @Test
    void branchAuthorizationEnforcedOnAvailabilityAndBatchesEndpoints() throws Exception {
        Fixture f = setupFixture("branch-auth-test");
        UUID productId = insertProduct(f.tenantId, "SKU-BAUTH", "Producto Autorizacion", true, true);
        insertBranchInventory(f.tenantId, f.branchId, productId, new BigDecimal("10.000"));
        insertProductBatch(f.tenantId, f.branchId, productId, "LOTE-BA1", LocalDate.now().plusMonths(3), new BigDecimal("10.000"), "ACTIVO");

        // 1. Acceso autorizado: usuario asignado a la sucursal -> 200 OK
        mvc.perform(get("/api/v1/inventory/branches/" + f.branchId + "/products/" + productId + "/availability")
                        .with(authentication(auth(f, "INVENTORY_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.productId").value(productId.toString()));

        mvc.perform(get("/api/v1/inventory/branches/" + f.branchId + "/products/" + productId + "/batches")
                        .with(authentication(auth(f, "INVENTORY_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].batchNumber").value("LOTE-BA1"));

        // 2. Acceso denegado: usuario no asignado a la sucursal (otra sucursal, no admin) -> 403 FORBIDDEN
        UUID branch2 = insertBranch(f.tenantId, "sede-otra");
        UUID otherVetId = insertUser(f.tenantId, branch2, "vet-other@test.com", "VETERINARIO");
        var otherVetAuth = UsernamePasswordAuthenticationToken.authenticated(
                new PetCarePrincipal(otherVetId, f.tenantId, branch2, List.of(new SimpleGrantedAuthority("INVENTORY_READ"))),
                null, List.of(new SimpleGrantedAuthority("INVENTORY_READ")));

        mvc.perform(get("/api/v1/inventory/branches/" + f.branchId + "/products/" + productId + "/availability")
                        .with(authentication(otherVetAuth)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));

        mvc.perform(get("/api/v1/inventory/branches/" + f.branchId + "/products/" + productId + "/batches")
                        .with(authentication(otherVetAuth)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ACCESS_DENIED"));

        // 3. Sucursal de otro tenant -> 404 NOT_FOUND
        Fixture fOtherTenant = setupFixture("other-tenant");
        mvc.perform(get("/api/v1/inventory/branches/" + fOtherTenant.branchId + "/products/" + productId + "/availability")
                        .with(authentication(auth(f, "INVENTORY_READ"))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));

        mvc.perform(get("/api/v1/inventory/branches/" + fOtherTenant.branchId + "/products/" + productId + "/batches")
                        .with(authentication(auth(f, "INVENTORY_READ"))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    void emissionRejectsExpiredRetiredOrMismatchedBatch() throws Exception {
        Fixture f = setupFixture("batch-rejections");
        UUID productId = insertProduct(f.tenantId, "SKU-REJECT", "Producto Validacion", true, true);
        insertBranchInventory(f.tenantId, f.branchId, productId, new BigDecimal("10.000"));

        // Lote vencido
        UUID expiredBatch = insertProductBatch(
                f.tenantId, f.branchId, productId, "LOTE-EXP",
                LocalDate.now().minusDays(1), new BigDecimal("10.000"), "ACTIVO");
        // Lote retirado / inactivo
        UUID retiredBatch = insertProductBatch(
                f.tenantId, f.branchId, productId, "LOTE-RET",
                LocalDate.now().plusMonths(6), new BigDecimal("10.000"), "RETIRADO");
        // Lote de otro producto
        UUID otherProduct = insertProduct(f.tenantId, "SKU-OTHER", "Otro Producto", true, true);
        insertBranchInventory(f.tenantId, f.branchId, otherProduct, new BigDecimal("5.000"));
        UUID otherProductBatch = insertProductBatch(
                f.tenantId, f.branchId, otherProduct, "LOTE-OTHER",
                LocalDate.now().plusMonths(6), new BigDecimal("5.000"), "ACTIVO");

        UUID consultationId = createAndStartConsultation(f, "Control");

        // Rechazo 1: Lote vencido
        String payloadExpired = """
                {"items": [{"medicationName": "P", "dosage": "1", "frequency": "1", "duration": "1", "productId": "%s", "quantity": 1.0, "batchId": "%s"}]}
                """.formatted(productId, expiredBatch);
        mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payloadExpired))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"));

        // Rechazo 2: Lote no activo (RETIRADO)
        String payloadRetired = """
                {"items": [{"medicationName": "P", "dosage": "1", "frequency": "1", "duration": "1", "productId": "%s", "quantity": 1.0, "batchId": "%s"}]}
                """.formatted(productId, retiredBatch);
        mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payloadRetired))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"));

        // Rechazo 3: Lote de otro producto
        String payloadMismatched = """
                {"items": [{"medicationName": "P", "dosage": "1", "frequency": "1", "duration": "1", "productId": "%s", "quantity": 1.0, "batchId": "%s"}]}
                """.formatted(productId, otherProductBatch);
        mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payloadMismatched))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    void idempotentEmissionPreservedEvenIfStockDepletedAfterwards() throws Exception {
        Fixture f = setupFixture("idempotent-depleted");
        UUID productId = insertProduct(f.tenantId, "SKU-IDEM-DEP", "Producto Idem Dep", true, true);
        insertBranchInventory(f.tenantId, f.branchId, productId, new BigDecimal("5.000"));
        UUID batchId = insertProductBatch(
                f.tenantId, f.branchId, productId, "LOTE-IDEP1",
                LocalDate.now().plusMonths(6), new BigDecimal("5.000"), "ACTIVO");

        UUID consultationId = createAndStartConsultation(f, "Control regular");

        String payload = """
                {
                    "idempotencyKey": "KEY-IDEM-PRE-1",
                    "items": [
                        {
                            "medicationName": "Producto Idem Dep",
                            "dosage": "1 comp",
                            "frequency": "c/12h",
                            "duration": "5d",
                            "productId": "%s",
                            "quantity": 5.000,
                            "batchId": "%s"
                        }
                    ]
                }
                """.formatted(productId, batchId);

        // 1. Primera emisión: exitosa
        MvcResult res1 = mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isCreated())
                .andReturn();
        String presId1 = objectMapper.readTree(res1.getResponse().getContentAsString()).get("id").asText();

        // 2. Posteriormente el stock se agota a 0
        jdbc.update("UPDATE branch_inventories SET current_stock = 0 WHERE tenant_id = ? AND product_id = ?",
                f.tenantId, productId);
        jdbc.update("UPDATE product_batches SET available_quantity = 0 WHERE id = ?", batchId);

        // 3. Reintento idempotente con misma clave y contenido: debe devolver la misma receta sin fallar por falta de stock
        MvcResult res2 = mvc.perform(post("/api/v1/consultations/" + consultationId + "/prescriptions")
                        .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isCreated())
                .andReturn();
        String presId2 = objectMapper.readTree(res2.getResponse().getContentAsString()).get("id").asText();
        assertThat(presId2).isEqualTo(presId1);
    }

    @Test
    void concurrentFinalizationsWithMultiplePrescriptionsInReverseOrder() throws Exception {
        Fixture f = setupFixture("deadlock-prevention");
        UUID prodA = insertProduct(f.tenantId, "SKU-A", "Prod A", false, true);
        UUID prodB = insertProduct(f.tenantId, "SKU-B", "Prod B", false, true);

        insertBranchInventory(f.tenantId, f.branchId, prodA, new BigDecimal("100.000"));
        insertBranchInventory(f.tenantId, f.branchId, prodB, new BigDecimal("100.000"));

        // Dos veterinarios diferentes en la misma sucursal
        UUID vet2 = insertUser(f.tenantId, f.branchId, "vet2-deadlock@test.com", "VETERINARIO");
        Fixture f2 = new Fixture(f.tenantId, f.branchId, vet2);

        // Dos consultas separadas
        UUID c1 = createAndStartConsultation(f, "Caso 1");
        UUID c2 = createAndStartConsultation(f2, "Caso 2");

        // C1 tiene Prescripción 1 (Prod A) y Prescripción 2 (Prod B)
        mvc.perform(post("/api/v1/consultations/" + c1 + "/prescriptions")
                .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"items": [{"medicationName": "Prod A", "dosage": "1", "frequency": "1", "duration": "1", "productId": "%s", "quantity": 2.0}]}
                        """.formatted(prodA))).andExpect(status().isCreated());
        mvc.perform(post("/api/v1/consultations/" + c1 + "/prescriptions")
                .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"items": [{"medicationName": "Prod B", "dosage": "1", "frequency": "1", "duration": "1", "productId": "%s", "quantity": 3.0}]}
                        """.formatted(prodB))).andExpect(status().isCreated());

        // C2 tiene Prescripción 1 (Prod B) y Prescripción 2 (Prod A) -> ORDEN INVERSO
        mvc.perform(post("/api/v1/consultations/" + c2 + "/prescriptions")
                .with(authentication(auth(f2, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"items": [{"medicationName": "Prod B", "dosage": "1", "frequency": "1", "duration": "1", "productId": "%s", "quantity": 4.0}]}
                        """.formatted(prodB))).andExpect(status().isCreated());
        mvc.perform(post("/api/v1/consultations/" + c2 + "/prescriptions")
                .with(authentication(auth(f2, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"items": [{"medicationName": "Prod A", "dosage": "1", "frequency": "1", "duration": "1", "productId": "%s", "quantity": 5.0}]}
                        """.formatted(prodA))).andExpect(status().isCreated());

        // Finalizar ambas consultas concurrentemente
        ExecutorService executor = Executors.newFixedThreadPool(2);
        CompletableFuture<Integer> fut1 = CompletableFuture.supplyAsync(() -> {
            try {
                return mvc.perform(post("/api/v1/consultations/" + c1 + "/finalize")
                                .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                        .andReturn().getResponse().getStatus();
            } catch (Exception ex) {
                throw new RuntimeException(ex);
            }
        }, executor);

        CompletableFuture<Integer> fut2 = CompletableFuture.supplyAsync(() -> {
            try {
                return mvc.perform(post("/api/v1/consultations/" + c2 + "/finalize")
                                .with(authentication(auth(f2, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                        .andReturn().getResponse().getStatus();
            } catch (Exception ex) {
                throw new RuntimeException(ex);
            }
        }, executor);

        CompletableFuture.allOf(fut1, fut2).join();
        executor.shutdown();

        assertThat(fut1.get()).isEqualTo(200);
        assertThat(fut2.get()).isEqualTo(200);

        // Verificar descuento total: Prod A consumió 2 + 5 = 7 (100 - 7 = 93)
        BigDecimal stockA = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenantId, f.branchId, prodA);
        assertThat(stockA).isEqualByComparingTo("93.000");

        // Prod B consumió 3 + 4 = 7 (100 - 7 = 93)
        BigDecimal stockB = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenantId, f.branchId, prodB);
        assertThat(stockB).isEqualByComparingTo("93.000");
    }

    @Test
    void simultaneousRepeatedFinalizationAndMultipleItemsSameProduct() throws Exception {
        Fixture f = setupFixture("repeat-finalize");
        UUID prod = insertProduct(f.tenantId, "SKU-MULTI", "Prod Multi Items", false, true);
        insertBranchInventory(f.tenantId, f.branchId, prod, new BigDecimal("50.000"));

        UUID c = createAndStartConsultation(f, "Multi items");

        // Receta con varios ítems del MISMO producto (ej: dosis de inicio y dosis de mantenimiento)
        String payload = """
                {
                    "items": [
                        {
                            "medicationName": "Prod Multi Items - Inicio",
                            "dosage": "2 comp",
                            "frequency": "c/12h",
                            "duration": "1d",
                            "productId": "%s",
                            "quantity": 3.000
                        },
                        {
                            "medicationName": "Prod Multi Items - Continuacion",
                            "dosage": "1 comp",
                            "frequency": "c/24h",
                            "duration": "4d",
                            "productId": "%s",
                            "quantity": 2.000
                        }
                    ]
                }
                """.formatted(prod, prod);

        mvc.perform(post("/api/v1/consultations/" + c + "/prescriptions")
                .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload)).andExpect(status().isCreated());

        // Dos peticiones de finalización concurrentes para la MISMA consulta
        ExecutorService executor = Executors.newFixedThreadPool(2);
        CompletableFuture<Integer> fut1 = CompletableFuture.supplyAsync(() -> {
            try {
                return mvc.perform(post("/api/v1/consultations/" + c + "/finalize")
                                .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                        .andReturn().getResponse().getStatus();
            } catch (Exception ex) {
                throw new RuntimeException(ex);
            }
        }, executor);

        CompletableFuture<Integer> fut2 = CompletableFuture.supplyAsync(() -> {
            try {
                return mvc.perform(post("/api/v1/consultations/" + c + "/finalize")
                                .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                        .andReturn().getResponse().getStatus();
            } catch (Exception ex) {
                throw new RuntimeException(ex);
            }
        }, executor);

        CompletableFuture.allOf(fut1, fut2).join();
        executor.shutdown();

        assertThat(fut1.get()).isEqualTo(200);
        assertThat(fut2.get()).isEqualTo(200);

        // Descuento exacto: 3 + 2 = 5 (50 - 5 = 45), NO se descuenta dos veces
        BigDecimal stock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenantId, f.branchId, prod);
        assertThat(stock).isEqualByComparingTo("45.000");

        // Exactamente 2 movimientos generados (uno por cada ítem de la receta)
        Integer movementsCount = jdbc.queryForObject(
                "SELECT count(*) FROM inventory_movements WHERE tenant_id = ? AND product_id = ?",
                Integer.class, f.tenantId, prod);
        assertThat(movementsCount).isEqualTo(2);

        // Exactamente 2 filas de dispensación
        Integer dispCount = jdbc.queryForObject(
                "SELECT count(*) FROM prescription_item_dispensations WHERE tenant_id = ? AND product_id = ?",
                Integer.class, f.tenantId, prod);
        assertThat(dispCount).isEqualTo(2);
    }

    @Test
    void movementOrAuditFailureRollsBackEntireFinalization() throws Exception {
        Fixture f = setupFixture("fail-tx");
        UUID prod = insertProduct(f.tenantId, "SKU-FAILTX", "Prod Fail Tx", false, true);
        insertBranchInventory(f.tenantId, f.branchId, prod, new BigDecimal("10.000"));

        UUID c = createAndStartConsultation(f, "FORCE_FAIL_TEST");

        mvc.perform(post("/api/v1/consultations/" + c + "/prescriptions")
                .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"items": [{"medicationName": "Prod Fail Tx", "dosage": "1", "frequency": "1", "duration": "1", "productId": "%s", "quantity": 1.0}]}
                        """.formatted(prod))).andExpect(status().isCreated());

        // Crear trigger temporal que fuerce fallo durante la inserción en inventory_movements para este tenant
        jdbc.execute("""
                CREATE OR REPLACE FUNCTION fail_test_movement() RETURNS trigger AS $$
                BEGIN
                    IF NEW.tenant_id = '""" + f.tenantId + """
                    ' THEN
                        RAISE EXCEPTION 'Simulated inventory movement failure';
                    END IF;
                    RETURN NEW;
                END;
                $$ LANGUAGE plpgsql;
                """);
        jdbc.execute("CREATE TRIGGER trg_simulated_fail BEFORE INSERT ON inventory_movements FOR EACH ROW EXECUTE FUNCTION fail_test_movement();");

        try {
            mvc.perform(post("/api/v1/consultations/" + c + "/finalize")
                            .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.code").value("CONFLICT"));

            // Verificar ROLLBACK TOTAL:
            // 1. La consulta sigue en BORRADOR
            String cStatus = jdbc.queryForObject("SELECT status FROM consultations WHERE id = ?", String.class, c);
            assertThat(cStatus).isEqualTo("BORRADOR");

            // 2. La cita sigue en EN_ATENCION
            String apptStatus = jdbc.queryForObject("""
                    SELECT a.status FROM appointments a
                    JOIN consultations c ON c.appointment_id = a.id
                    WHERE c.id = ?
                    """, String.class, c);
            assertThat(apptStatus).isEqualTo("EN_ATENCION");

            // 3. Stock intacto (10.000)
            BigDecimal stock = jdbc.queryForObject(
                    "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                    BigDecimal.class, f.tenantId, f.branchId, prod);
            assertThat(stock).isEqualByComparingTo("10.000");

            // 4. Cero movimientos
            Integer movementsCount = jdbc.queryForObject(
                    "SELECT count(*) FROM inventory_movements WHERE tenant_id = ?",
                    Integer.class, f.tenantId);
            assertThat(movementsCount).isEqualTo(0);

            // 5. Cero dispensaciones
            Integer dispCount = jdbc.queryForObject(
                    "SELECT count(*) FROM prescription_item_dispensations WHERE tenant_id = ?",
                    Integer.class, f.tenantId);
            assertThat(dispCount).isEqualTo(0);
        } finally {
            jdbc.execute("DROP TRIGGER IF EXISTS trg_simulated_fail ON inventory_movements");
            jdbc.execute("DROP FUNCTION IF EXISTS fail_test_movement");
        }
    }

    @Test
    void auditFailureRollsBackEntireFinalizationAfterInventoryMutations() throws Exception {
        Fixture f = setupFixture("fail-audit-tx");
        // Producto con lote obligatorio
        UUID prod = insertProduct(f.tenantId, "SKU-AUDIT-LOTE", "Prod Con Lote Auditoria", true, true);
        insertBranchInventory(f.tenantId, f.branchId, prod, new BigDecimal("10.000"));
        UUID batchId = insertProductBatch(
                f.tenantId, f.branchId, prod, "LOTE-AUD-01",
                LocalDate.now().plusMonths(6), new BigDecimal("10.000"), "ACTIVO");

        UUID c = createAndStartConsultation(f, "AUDIT_FAILURE_TEST");

        // Emitir prescripción por 10.000 (consumo total del lote, lo cual pasaría su estado a AGOTADO si no hubiera rollback)
        String payload = """
                {
                    "items": [
                        {
                            "medicationName": "Prod Con Lote Auditoria",
                            "dosage": "1 comp",
                            "frequency": "c/12h",
                            "duration": "5d",
                            "productId": "%s",
                            "quantity": 10.000,
                            "batchId": "%s"
                        }
                    ]
                }
                """.formatted(prod, batchId);

        mvc.perform(post("/api/v1/consultations/" + c + "/prescriptions")
                .with(authentication(auth(f, "CONSULTATION_UPDATE", "CONSULTATION_READ", "INVENTORY_READ")))
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload)).andExpect(status().isCreated());

        // Crear trigger en audit_entries que falle al registrar la confirmación del consumo de inventario
        // (lo cual ocurre DESPUÉS de las mutaciones de saldo, cantidad y estado del lote y creación de movimientos)
        jdbc.execute("""
                CREATE OR REPLACE FUNCTION fail_audit_consumption() RETURNS trigger AS $$
                BEGIN
                    IF NEW.tenant_id = '""" + f.tenantId + """
                    '::uuid AND NEW.action = 'INVENTORY_CONSUMPTION_CONFIRMED' THEN
                        RAISE EXCEPTION 'Simulated audit entry failure after inventory mutations';
                    END IF;
                    RETURN NEW;
                END;
                $$ LANGUAGE plpgsql;
                """);
        jdbc.execute("CREATE TRIGGER trg_fail_audit_consumption BEFORE INSERT ON audit_entries FOR EACH ROW EXECUTE FUNCTION fail_audit_consumption();");

        try {
            mvc.perform(post("/api/v1/consultations/" + c + "/finalize")
                            .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.code").value("CONFLICT"));

            // Verificar ROLLBACK COMPLETO:
            // 1. Saldo de sucursal restaurado intacto (10.000)
            BigDecimal stock = jdbc.queryForObject(
                    "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                    BigDecimal.class, f.tenantId, f.branchId, prod);
            assertThat(stock).isEqualByComparingTo("10.000");

            // 2. Cantidad disponible del lote restaurada intacta (10.000)
            BigDecimal batchQty = jdbc.queryForObject(
                    "SELECT available_quantity FROM product_batches WHERE id = ?",
                    BigDecimal.class, batchId);
            assertThat(batchQty).isEqualByComparingTo("10.000");

            // 3. Estado del lote sigue en ACTIVO (no AGOTADO)
            String batchStatus = jdbc.queryForObject(
                    "SELECT status FROM product_batches WHERE id = ?",
                    String.class, batchId);
            assertThat(batchStatus).isEqualTo("ACTIVO");

            // 4. Movimientos de inventario: cero
            Integer movementsCount = jdbc.queryForObject(
                    "SELECT count(*) FROM inventory_movements WHERE tenant_id = ?",
                    Integer.class, f.tenantId);
            assertThat(movementsCount).isEqualTo(0);

            // 5. Dispensaciones: cero
            Integer dispCount = jdbc.queryForObject(
                    "SELECT count(*) FROM prescription_item_dispensations WHERE tenant_id = ?",
                    Integer.class, f.tenantId);
            assertThat(dispCount).isEqualTo(0);

            // 6. Marcas dispensed / dispensed_at en prescription_items
            Boolean dispensed = jdbc.queryForObject(
                    "SELECT dispensed FROM prescription_items WHERE tenant_id = ?",
                    Boolean.class, f.tenantId);
            assertThat(dispensed).isFalse();

            Timestamp dispensedAt = jdbc.queryForObject(
                    "SELECT dispensed_at FROM prescription_items WHERE tenant_id = ?",
                    Timestamp.class, f.tenantId);
            assertThat(dispensedAt).isNull();

            // 7. Consulta sigue en estado BORRADOR
            String cStatus = jdbc.queryForObject("SELECT status FROM consultations WHERE id = ?", String.class, c);
            assertThat(cStatus).isEqualTo("BORRADOR");

            // 8. Cita sigue en estado EN_ATENCION
            String apptStatus = jdbc.queryForObject("""
                    SELECT a.status FROM appointments a
                    JOIN consultations c ON c.appointment_id = a.id
                    WHERE c.id = ?
                    """, String.class, c);
            assertThat(apptStatus).isEqualTo("EN_ATENCION");
        } finally {
            jdbc.execute("DROP TRIGGER IF EXISTS trg_fail_audit_consumption ON audit_entries");
            jdbc.execute("DROP FUNCTION IF EXISTS fail_audit_consumption");
        }
    }

    // -------------------------------------------------------------
    // Helper fixtures & data setup
    // -------------------------------------------------------------

    private Fixture setupFixture(String prefix) {
        UUID tenantId = insertTenant(prefix + "-t");
        createdTenantIds.add(tenantId);
        UUID branchId = insertBranch(tenantId, prefix + "-b");
        UUID vetId = insertUser(tenantId, branchId, prefix + "-vet@test.com", "VETERINARIO");
        return new Fixture(tenantId, branchId, vetId);
    }

    private UUID createAndStartConsultation(Fixture f, String reason) throws Exception {
        String docNumber = String.format("%08d", Math.abs(UUID.randomUUID().hashCode()) % 90000000 + 10000000);
        UUID ownerId = insertOwner(f.tenantId, "Ana", "López", docNumber);
        UUID patientId = insertPatient(f.tenantId, ownerId, "Firulais");
        UUID medRecordId = insertMedicalRecord(f.tenantId, patientId);
        UUID apptId = insertAppointment(f.tenantId, f.branchId, patientId, f.userId, reason);

        // Iniciar consulta desde cita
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
                """,
                id, tenantId, "Sede " + code);
        return id;
    }

    private UUID insertUser(UUID tenantId, UUID branchId, String email, String roleName) {
        UUID userId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, status, created_at, updated_at)
                VALUES (?, ?, 'Vet', 'User', ?, '$2a$10$abcdefghijklmnopqrstuv', 'ACTIVO', now(), now())
                """,
                userId, tenantId, email);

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
        jdbc.update("INSERT INTO patients (id, tenant_id, owner_id, name, species, breed, sex, status) VALUES (?, ?, ?, ?, 'CANINO', 'Beagle', 'MACHO', 'ACTIVO')",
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
                """,
                id, tenantId, branchId, patientId, vetId,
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
                """,
                id, tenantId, sku, name, requiresBatch, active);
        return id;
    }

    private void insertBranchInventory(UUID tenantId, UUID branchId, UUID productId, BigDecimal currentStock) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO branch_inventories (
                    id, tenant_id, branch_id, product_id, current_stock, minimum_stock
                ) VALUES (?, ?, ?, ?, ?, 1.000)
                """,
                id, tenantId, branchId, productId, currentStock);
    }

    private UUID insertProductBatch(
            UUID tenantId, UUID branchId, UUID productId, String batchNumber,
            LocalDate expirationDate, BigDecimal availableQuantity, String status) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO product_batches (
                    id, tenant_id, branch_id, product_id, batch_number, entry_date, expiration_date,
                    initial_quantity, available_quantity, status
                ) VALUES (?, ?, ?, ?, ?, current_date, ?, ?, ?, ?)
                """,
                id, tenantId, branchId, productId, batchNumber,
                Date.valueOf(expirationDate), availableQuantity, availableQuantity, status);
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
