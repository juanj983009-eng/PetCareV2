package com.petcare.enterprise.clinical.presentation;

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
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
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
class PreventiveCareIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    ObjectMapper objectMapper;

    @Test
    void vaccinationConsumesFefoStockOnceSupportsExternalHistoryCorrectionAndBlocksDoubleDiscount() throws Exception {
        Fixture f = fixture("vac-flow");
        UUID patientId = insertPatient(f.tenant);
        UUID productId = insertProduct(f.tenant, "VAC-RABIA", true);
        insertBranchStock(f.tenant, f.branch, productId, new BigDecimal("2.000"));
        UUID expiredBatch = insertBatch(f.tenant, f.branch, productId, "LOTE-EXP", LocalDate.now().minusDays(2), new BigDecimal("5.000"));
        UUID validBatch = insertBatch(f.tenant, f.branch, productId, "LOTE-VIG", LocalDate.now().plusMonths(6), new BigDecimal("2.000"));

        // 1. Expired batch explicitly specified must fail and NOT decrement stock
        mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "vaccineName": "Antirrabica",
                                  "productId": "%s",
                                  "batchId": "%s",
                                  "originType": "DIRECTA_CLINICA",
                                  "consumeInventory": true,
                                  "inventoryQuantity": 1
                                }
                                """.formatted(f.branch, productId, expiredBatch)))
                .andExpect(status().isConflict());

        BigDecimal stockAfterExpired = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenant, f.branch, productId);
        assertThat(stockAfterExpired).isEqualByComparingTo("2.000");

        // 2. Direct vaccination with FEFO consumption + idempotency
        String idemKey = "vac-idem-1";
        MvcResult createdRes = mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_READ", "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "vaccineName": "Antirrabica Canina",
                                  "manufacturer": "Zoetis",
                                  "productId": "%s",
                                  "doseQuantity": 1,
                                  "doseUnit": "mL",
                                  "route": "SUBCUTANEA",
                                  "nextDueDate": "%s",
                                  "originType": "DIRECTA_CLINICA",
                                  "consumeInventory": true,
                                  "inventoryQuantity": 1,
                                  "idempotencyKey": "%s"
                                }
                                """.formatted(f.branch, productId, LocalDate.now().plusDays(10), idemKey)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("ADMINISTRADA"))
                .andExpect(jsonPath("$.controlStatus").value("PROXIMO"))
                .andExpect(jsonPath("$.batchId").value(validBatch.toString()))
                .andExpect(jsonPath("$.batchNumber").value("LOTE-VIG"))
                .andExpect(jsonPath("$.inventoryConsumed").value(true))
                .andReturn();

        JsonNode createdJson = objectMapper.readTree(createdRes.getResponse().getContentAsString());
        UUID vaccinationId = UUID.fromString(createdJson.get("id").asText());

        // Retry with same idempotencyKey returns existing and does NOT double-consume
        mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "vaccineName": "Antirrabica Canina",
                                  "productId": "%s",
                                  "originType": "DIRECTA_CLINICA",
                                  "consumeInventory": true,
                                  "inventoryQuantity": 1,
                                  "idempotencyKey": "%s"
                                }
                                """.formatted(f.branch, productId, idemKey)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(vaccinationId.toString()));

        BigDecimal stockAfterOne = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenant, f.branch, productId);
        assertThat(stockAfterOne).isEqualByComparingTo("1.000");

        // 3. External historical vaccination does NOT consume inventory and veterinarianId is null
        mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "vaccineName": "Quintuple",
                                  "administeredAt": "2025-05-10T10:00:00Z",
                                  "originType": "HISTORICO_EXTERNO",
                                  "externalSource": "Clinica Externa Norte",
                                  "consumeInventory": false
                                }
                                """.formatted(f.branch)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("HISTORICA"))
                .andExpect(jsonPath("$.veterinarianId").isEmpty())
                .andExpect(jsonPath("$.inventoryConsumed").value(false));

        // 4. Correction marks original CORREGIDA and creates new record without re-consuming inventory
        mvc.perform(post("/api/v1/patients/{patientId}/vaccinations/{vaccinationId}/corrections", patientId, vaccinationId)
                        .with(authentication(auth(f, "VACCINATION_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "correctionReason": "Correccion de fabricante",
                                  "vaccineName": "Antirrabica Canina",
                                  "manufacturer": "MSD",
                                  "doseQuantity": 1,
                                  "doseUnit": "mL",
                                  "route": "SUBCUTANEA"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.correctionOfId").value(vaccinationId.toString()))
                .andExpect(jsonPath("$.manufacturer").value("MSD"));

        BigDecimal stockAfterCorrection = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenant, f.branch, productId);
        assertThat(stockAfterCorrection).isEqualByComparingTo("1.000");

        // 5. Vaccination card endpoint works
        mvc.perform(get("/api/v1/patients/{patientId}/vaccinations/card", patientId)
                        .with(authentication(auth(f, "VACCINATION_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalAdministered").value(2));
    }

    @Test
    void preventsDoubleDiscountAcrossPrescriptionAndConcurrentDewormingsAndEnforcesSecurity() throws Exception {
        Fixture fA = fixture("dew-a");
        Fixture fB = fixture("dew-b");
        UUID patientA = insertPatient(fA.tenant);
        UUID patientB = insertPatient(fB.tenant);
        UUID productA = insertProduct(fA.tenant, "DEW-01", false);
        insertBranchStock(fA.tenant, fA.branch, productA, new BigDecimal("1.000"));
        UUID prescItemId = insertConsultationWithPrescriptionItem(fA, patientA, productA);

        // 1. Linking prescriptionItemId with consumeInventory=true must be rejected (409)
        mvc.perform(post("/api/v1/patients/{patientId}/dewormings", patientA)
                        .with(authentication(auth(fA, "DEWORMING_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "dewormingType": "INTERNA",
                                  "productName": "Drontal Plus",
                                  "productId": "%s",
                                  "prescriptionItemId": "%s",
                                  "originType": "DIRECTA_CLINICA",
                                  "consumeInventory": true,
                                  "inventoryQuantity": 1
                                }
                                """.formatted(fA.branch, productA, prescItemId)))
                .andExpect(status().isConflict());

        // 2. Linking prescriptionItemId with consumeInventory=false succeeds once, second attempt with DIFFERENT idempotencyKey fails (409)
        mvc.perform(post("/api/v1/patients/{patientId}/dewormings", patientA)
                        .with(authentication(auth(fA, "DEWORMING_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "dewormingType": "INTERNA",
                                  "productName": "Drontal Plus",
                                  "productId": "%s",
                                  "prescriptionItemId": "%s",
                                  "originType": "DIRECTA_CLINICA",
                                  "consumeInventory": false,
                                  "idempotencyKey": "k1"
                                }
                                """.formatted(fA.branch, productA, prescItemId)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.inventoryConsumed").value(false));

        mvc.perform(post("/api/v1/patients/{patientId}/dewormings", patientA)
                        .with(authentication(auth(fA, "DEWORMING_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "dewormingType": "INTERNA",
                                  "productName": "Drontal Plus",
                                  "productId": "%s",
                                  "prescriptionItemId": "%s",
                                  "originType": "DIRECTA_CLINICA",
                                  "consumeInventory": false,
                                  "idempotencyKey": "k2-different"
                                }
                                """.formatted(fA.branch, productA, prescItemId)))
                .andExpect(status().isConflict());

        // 3. Concurrent direct consumption when stock = 1.000: only 1 succeeds, never negative stock!
        var pool = Executors.newFixedThreadPool(2);
        try {
            var c1 = pool.submit(() -> mvc.perform(post("/api/v1/patients/{patientId}/dewormings", patientA)
                            .with(authentication(auth(fA, "DEWORMING_CREATE")))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {
                                      "branchId": "%s",
                                      "dewormingType": "EXTERNA",
                                      "productName": "Bravecto",
                                      "productId": "%s",
                                      "referenceWeightKg": 12.5,
                                      "originType": "DIRECTA_CLINICA",
                                      "consumeInventory": true,
                                      "inventoryQuantity": 1,
                                      "idempotencyKey": "conc-1"
                                    }
                                    """.formatted(fA.branch, productA)))
                    .andReturn().getResponse().getStatus());
            var c2 = pool.submit(() -> mvc.perform(post("/api/v1/patients/{patientId}/dewormings", patientA)
                            .with(authentication(auth(fA, "DEWORMING_CREATE")))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {
                                      "branchId": "%s",
                                      "dewormingType": "EXTERNA",
                                      "productName": "Bravecto",
                                      "productId": "%s",
                                      "referenceWeightKg": 12.5,
                                      "originType": "DIRECTA_CLINICA",
                                      "consumeInventory": true,
                                      "inventoryQuantity": 1,
                                      "idempotencyKey": "conc-2"
                                    }
                                    """.formatted(fA.branch, productA)))
                    .andReturn().getResponse().getStatus());
            int s1 = c1.get();
            int s2 = c2.get();
            assertThat(List.of(s1, s2)).contains(201);
            assertThat(s1 == 201 && s2 == 201).isFalse();
        } finally {
            pool.shutdown();
        }

        BigDecimal remaining = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, fA.tenant, fA.branch, productA);
        assertThat(remaining).isEqualByComparingTo("0.000");

        // 4. RBAC & Cross-tenant IDOR
        mvc.perform(post("/api/v1/patients/{patientId}/dewormings", patientA)
                        .with(authentication(auth(fA, "DEWORMING_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dewormingType\":\"INTERNA\",\"productName\":\"X\",\"originType\":\"HISTORICO_EXTERNO\"}"))
                .andExpect(status().isForbidden());

        mvc.perform(get("/api/v1/patients/{patientId}/dewormings", patientB)
                        .with(authentication(auth(fA, "DEWORMING_READ"))))
                .andExpect(status().isNotFound());
    }

    @Test
    void unauthorizedBranchAndInsufficientStockRollbackPreserveInventoryIntegrity() throws Exception {
        Fixture f = fixture("vac-rollback");
        UUID otherBranch = UUID.randomUUID();
        jdbc.update("INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())",
                otherBranch, f.tenant, "Sede No Autorizada");
        UUID patientId = insertPatient(f.tenant);
        UUID productId = insertProduct(f.tenant, "VAC-RB", false);
        insertBranchStock(f.tenant, f.branch, productId, new BigDecimal("1.000"));
        insertBranchStock(f.tenant, otherBranch, productId, new BigDecimal("3.000"));

        // 1. Unauthorized branch must return 403 and NOT decrement stock
        mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "vaccineName": "Antirrabica",
                                  "productId": "%s",
                                  "originType": "DIRECTA_CLINICA",
                                  "consumeInventory": true,
                                  "inventoryQuantity": 1
                                }
                                """.formatted(otherBranch, productId)))
                .andExpect(status().isForbidden());

        BigDecimal otherBranchStock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenant, otherBranch, productId);
        assertThat(otherBranchStock).isEqualByComparingTo("3.000");

        // 2. Insufficient stock must return 409 and rollback vaccination + movements
        mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "vaccineName": "Antirrabica",
                                  "productId": "%s",
                                  "originType": "DIRECTA_CLINICA",
                                  "consumeInventory": true,
                                  "inventoryQuantity": 5
                                }
                                """.formatted(f.branch, productId)))
                .andExpect(status().isConflict());

        Integer vacCount = jdbc.queryForObject(
                "SELECT count(*) FROM patient_vaccinations WHERE tenant_id = ? AND patient_id = ?",
                Integer.class, f.tenant, patientId);
        assertThat(vacCount).isZero();

        BigDecimal mainBranchStock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenant, f.branch, productId);
        assertThat(mainBranchStock).isEqualByComparingTo("1.000");
    }

    @Test
    void specificBatchMultiBatchFefoPrescriptionFinalizeAndGuardrailsWorkWithoutDoubleDiscount() throws Exception {
        Fixture f = fixture("vac-fefo-split");
        UUID patientId = insertPatient(f.tenant);
        UUID productFefo = insertProduct(f.tenant, "VAC-SPLIT", true);
        insertBranchStock(f.tenant, f.branch, productFefo, new BigDecimal("4.000"));
        UUID batchSoon = insertBatch(f.tenant, f.branch, productFefo, "LOTE-1", LocalDate.now().plusDays(15), new BigDecimal("1.000"));
        UUID batchLater = insertBatch(f.tenant, f.branch, productFefo, "LOTE-2", LocalDate.now().plusMonths(4), new BigDecimal("3.000"));

        // 1. Specific valid batch consumption targets LOTE-2 explicitly, leaving LOTE-1 untouched
        mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "vaccineName": "Polivalente",
                                  "productId": "%s",
                                  "batchId": "%s",
                                  "originType": "DIRECTA_CLINICA",
                                  "consumeInventory": true,
                                  "inventoryQuantity": 1
                                }
                                """.formatted(f.branch, productFefo, batchLater)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.batchId").value(batchLater.toString()))
                .andExpect(jsonPath("$.batchNumber").value("LOTE-2"));

        assertThat(jdbc.queryForObject("SELECT available_quantity FROM product_batches WHERE id = ?", BigDecimal.class, batchSoon))
                .isEqualByComparingTo("1.000");
        assertThat(jdbc.queryForObject("SELECT available_quantity FROM product_batches WHERE id = ?", BigDecimal.class, batchLater))
                .isEqualByComparingTo("2.000");

        // 2. Multi-batch FEFO split: consuming 2.000 takes 1.000 from LOTE-1 (AGOTADO) and 1.000 from LOTE-2
        MvcResult splitRes = mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "vaccineName": "Polivalente Refuerzo",
                                  "productId": "%s",
                                  "originType": "DIRECTA_CLINICA",
                                  "consumeInventory": true,
                                  "inventoryQuantity": 2
                                }
                                """.formatted(f.branch, productFefo)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.inventoryConsumed").value(true))
                .andReturn();
        UUID splitVacId = UUID.fromString(objectMapper.readTree(splitRes.getResponse().getContentAsString()).get("id").asText());

        assertThat(jdbc.queryForObject("SELECT available_quantity FROM product_batches WHERE id = ?", BigDecimal.class, batchSoon))
                .isEqualByComparingTo("0.000");
        assertThat(jdbc.queryForObject("SELECT status FROM product_batches WHERE id = ?", String.class, batchSoon))
                .isEqualTo("AGOTADO");
        assertThat(jdbc.queryForObject("SELECT available_quantity FROM product_batches WHERE id = ?", BigDecimal.class, batchLater))
                .isEqualByComparingTo("1.000");
        Integer splitDispensations = jdbc.queryForObject(
                "SELECT count(*) FROM clinical_inventory_dispensations WHERE tenant_id = ? AND source_type = 'VACCINATION' AND source_id = ?",
                Integer.class, f.tenant, splitVacId);
        assertThat(splitDispensations).isEqualTo(2);

        // 3. Guardrails: HISTORICO_EXTERNO and PROGRAMADA cannot consume inventory (400)
        mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "vaccineName": "Externa Invalida",
                                  "originType": "HISTORICO_EXTERNO",
                                  "externalSource": "Clinica X",
                                  "consumeInventory": true,
                                  "inventoryQuantity": 1
                                }
                                """.formatted(f.branch)))
                .andExpect(status().isBadRequest());

        mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "vaccineName": "Programada Invalida",
                                  "originType": "DIRECTA_CLINICA",
                                  "status": "PROGRAMADA",
                                  "productId": "%s",
                                  "consumeInventory": true,
                                  "inventoryQuantity": 1
                                }
                                """.formatted(f.branch, productFefo)))
                .andExpect(status().isBadRequest());

        // 4. End-to-end prescription link + finalizeConsultation deducts stock ONCE (remaining 1.000 -> 0.000)
        UUID prescItemId = insertConsultationWithPrescriptionItem(f, patientId, productFefo);
        UUID consId = jdbc.queryForObject(
                "SELECT c.id FROM consultations c JOIN prescriptions p ON p.consultation_id = c.id JOIN prescription_items pi ON pi.prescription_id = p.id WHERE pi.id = ?",
                UUID.class, prescItemId);
        jdbc.update("UPDATE consultations SET reason = 'Control preventivo' WHERE id = ?", consId);

        mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "consultationId": "%s",
                                  "vaccineName": "Refuerzo Prescrito",
                                  "productId": "%s",
                                  "prescriptionItemId": "%s",
                                  "originType": "CONSULTA_CLINICA",
                                  "consumeInventory": false
                                }
                                """.formatted(f.branch, consId, productFefo, prescItemId)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.inventoryConsumed").value(false));

        mvc.perform(post("/api/v1/consultations/{consultationId}/finalize", consId)
                        .with(authentication(auth(f, "CONSULTATION_FINALIZE", "CONSULTATION_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FINALIZADA"));

        BigDecimal finalStock = jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, f.tenant, f.branch, productFefo);
        assertThat(finalStock).isEqualByComparingTo("0.000");

        // Linking a new vaccination to an already FINALIZADA consultation must fail with 409
        mvc.perform(post("/api/v1/patients/{patientId}/vaccinations", patientId)
                        .with(authentication(auth(f, "VACCINATION_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "consultationId": "%s",
                                  "vaccineName": "Tardia",
                                  "originType": "CONSULTA_CLINICA",
                                  "consumeInventory": false
                                }
                                """.formatted(f.branch, consId)))
                .andExpect(status().isConflict());
    }

    private Fixture fixture(String slug) {
        UUID t = UUID.randomUUID();
        UUID br = UUID.randomUUID();
        UUID u = UUID.randomUUID();
        jdbc.update("INSERT INTO tenants(id,name,slug,plan,status,created_at) VALUES(?,?,?,'STARTER','ACTIVO',now())",
                t, "Clinica " + slug, slug + "-" + UUID.randomUUID().toString().substring(0, 6));
        jdbc.update("INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())",
                br, t, "Sede Principal");
        jdbc.update("""
                INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at)
                VALUES(?,?,?,?,?,?,'ACTIVO',now())
                """, u, t, "Dr.", "Vet", slug + "-" + u.toString().substring(0, 6) + "@petcare.test", "$2a$10$dummyhashvalue12345678901234567890123456");
        jdbc.update("INSERT INTO user_branches(tenant_id,user_id,branch_id,primary_branch,assigned_at) VALUES(?,?,?,true,now())", t, u, br);
        return new Fixture(t, br, u);
    }

    private UUID insertPatient(UUID tenantId) {
        UUID ownerId = UUID.randomUUID();
        UUID patientId = UUID.randomUUID();
        jdbc.update("INSERT INTO owners(id,tenant_id,first_name,last_name,phone,active) VALUES(?,?,'Ana','Ruiz','999111222',true)",
                ownerId, tenantId);
        jdbc.update("INSERT INTO patients(id,tenant_id,owner_id,name,species,sex,status) VALUES(?,?,?,'Max','CANINO','MACHO','ACTIVO')",
                patientId, tenantId, ownerId);
        jdbc.update("INSERT INTO medical_records(id,tenant_id,patient_id) VALUES(?,?,?)",
                UUID.randomUUID(), tenantId, patientId);
        return patientId;
    }

    private UUID insertProduct(UUID tenantId, String sku, boolean requiresBatch) {
        UUID productId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO products(id,tenant_id,sku,name,category,type,unit_of_measure,requires_batch,active)
                VALUES(?,?,?,?, 'VACUNAS', 'MEDICAMENTO', 'DOSIS', ?, true)
                """, productId, tenantId, sku, "Producto " + sku, requiresBatch);
        return productId;
    }

    private UUID insertBatch(UUID tenantId, UUID branchId, UUID productId, String number, LocalDate exp, BigDecimal qty) {
        UUID batchId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO product_batches(id,tenant_id,branch_id,product_id,batch_number,entry_date,expiration_date,initial_quantity,available_quantity,status)
                VALUES(?,?,?,?,?,CURRENT_DATE,?,?,?, 'ACTIVO')
                """, batchId, tenantId, branchId, productId, number, Date.valueOf(exp), qty, qty);
        return batchId;
    }

    private void insertBranchStock(UUID tenantId, UUID branchId, UUID productId, BigDecimal qty) {
        jdbc.update("""
                INSERT INTO branch_inventories(id,tenant_id,branch_id,product_id,current_stock,minimum_stock)
                VALUES(?,?,?,?,?,1.000)
                """, UUID.randomUUID(), tenantId, branchId, productId, qty);
    }

    private UUID insertConsultationWithPrescriptionItem(Fixture f, UUID patientId, UUID productId) {
        UUID recordId = jdbc.queryForObject("SELECT id FROM medical_records WHERE tenant_id = ? AND patient_id = ?", UUID.class, f.tenant, patientId);
        UUID apptId = UUID.randomUUID();
        UUID consId = UUID.randomUUID();
        UUID prescId = UUID.randomUUID();
        UUID itemId = UUID.randomUUID();
        Instant t0 = Instant.parse("2026-11-25T10:00:00Z");
        Instant t1 = t0.plusSeconds(1800);
        jdbc.update("INSERT INTO appointments(id,tenant_id,patient_id,branch_id,veterinarian_id,appointment_type,starts_at,ends_at,status,created_by) VALUES(?,?,?,?,?,'CONSULTA_GENERAL',?,?,'EN_ATENCION',?)",
                apptId, f.tenant, patientId, f.branch, f.user, Timestamp.from(t0), Timestamp.from(t1), f.user);
        jdbc.update("INSERT INTO consultations(id,tenant_id,appointment_id,patient_id,medical_record_id,branch_id,veterinarian_id,started_at,status,created_by) VALUES(?,?,?,?,?,?,?,?,'BORRADOR',?)",
                consId, f.tenant, apptId, patientId, recordId, f.branch, f.user, Timestamp.from(t0), f.user);
        jdbc.update("INSERT INTO prescriptions(id,tenant_id,consultation_id,prescribed_by,status) VALUES(?,?,?,?,'EMITIDA')",
                prescId, f.tenant, consId, f.user);
        jdbc.update("INSERT INTO prescription_items(id,tenant_id,prescription_id,item_order,medication_name,dosage,frequency,duration,product_id,dispense_quantity) VALUES(?,?,?,1,'Drontal','1 tab','Unica','1 dia',?,1.000)",
                itemId, f.tenant, prescId, productId);
        return itemId;
    }

    private UsernamePasswordAuthenticationToken auth(Fixture f, String... permissions) {
        var authorities = List.of(permissions).stream().map(SimpleGrantedAuthority::new).toList();
        return UsernamePasswordAuthenticationToken.authenticated(
                new PetCarePrincipal(f.user, f.tenant, f.branch, authorities),
                null,
                authorities);
    }

    private record Fixture(UUID tenant, UUID branch, UUID user) {}
}
