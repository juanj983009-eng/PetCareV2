package com.petcare.enterprise.clinical.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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
class PatientProcedureControllerIntegrationTest extends PostgreSqlIntegrationTest {

    private static final String[] VET_PROCS_PERMS = {
            "PROCEDURE_READ", "PROCEDURE_CREATE", "PROCEDURE_UPDATE",
            "PROCEDURE_EXECUTE", "PROCEDURE_COMPLETE", "PROCEDURE_FOLLOW_UP", "PROCEDURE_CORRECT",
            "CONSULTATION_READ", "CONSULTATION_FINALIZE"
    };

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    ObjectMapper objectMapper;

    @Test
    void surgeryLifecycleMaterialsConsumptionFollowUpAndTraceableCorrection() throws Exception {
        Fixture f = fixture("proc-surg");
        UUID patientId = insertPatient(f.tenant);
        UUID sutureId = insertProduct(f.tenant, "SUT-ABS", true);
        UUID gauzeId = insertProduct(f.tenant, "GAS-EST", false);
        insertBranchStock(f.tenant, f.branch, sutureId, new BigDecimal("5.000"));
        insertBranchStock(f.tenant, f.branch, gauzeId, new BigDecimal("10.000"));
        UUID expiredBatch = insertBatch(f.tenant, f.branch, sutureId, "SUT-EXP", LocalDate.now().minusDays(3), new BigDecimal("4.000"));
        UUID validBatch = insertBatch(f.tenant, f.branch, sutureId, "SUT-VIG", LocalDate.now().plusMonths(8), new BigDecimal("5.000"));

        UUID apptId = insertAppointment(f, patientId, "CIRUGIA", "PROGRAMADA");
        UUID openConsId = insertConsultation(f, patientId, apptId, "BORRADOR");

        // 1. Schedule surgery (PROGRAMADO) with planned material -> MUST NOT deduct stock yet!
        String scheduleTime = Instant.now().plusSeconds(3600).toString();
        MvcResult scheduledRes = mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "consultationId": "%s",
                                  "appointmentId": "%s",
                                  "procedureType": "CIRUGIA",
                                  "procedureName": "Ovariohisterectomía electiva",
                                  "description": "Esterilización quirúrgica programada",
                                  "clinicalIndication": "Control reproductivo",
                                  "originType": "CONSULTA_CLINICA",
                                  "status": "PROGRAMADO",
                                  "scheduledFor": "%s",
                                  "preObservations": "Ayuno de 8 horas confirmado",
                                  "materials": [
                                    { "productId": "%s", "batchId": "%s", "quantity": 1, "consumeInventory": true, "notes": "Sutura planeada" }
                                  ],
                                  "idempotencyKey": "surg-1"
                                }
                                """.formatted(f.branch, openConsId, apptId, scheduleTime, sutureId, validBatch)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PROGRAMADO"))
                .andExpect(jsonPath("$.followUpStatus").value("SIN_SEGUIMIENTO"))
                .andExpect(jsonPath("$.inventoryConsumed").value(false))
                .andExpect(jsonPath("$.materials[0].inventoryConsumed").value(false))
                .andReturn();

        UUID procId = UUID.fromString(objectMapper.readTree(scheduledRes.getResponse().getContentAsString()).get("id").asText());

        // Stock untouched while PROGRAMADO
        assertThat(stockOf(f.tenant, f.branch, sutureId)).isEqualByComparingTo("5.000");

        // Idempotent retry returns same procedure and does not duplicate
        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "procedureType": "CIRUGIA",
                                  "procedureName": "Ovariohisterectomía electiva",
                                  "originType": "DIRECTA_CLINICA",
                                  "status": "PROGRAMADO",
                                  "scheduledFor": "%s",
                                  "idempotencyKey": "surg-1"
                                }
                                """.formatted(f.branch, scheduleTime)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(procId.toString()));

        // Update scheduled procedure
        mvc.perform(put("/api/v1/patients/{patientId}/procedures/{procId}", patientId, procId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "procedureType": "ESTERILIZACION",
                                  "procedureName": "Ovariohisterectomía lateral",
                                  "asaRiskClassification": "ASA I",
                                  "preObservations": "Ayuno verificado y vía permeable"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.procedureType").value("ESTERILIZACION"))
                .andExpect(jsonPath("$.asaRiskClassification").value("ASA I"));

        // 2. Start execution (PROGRAMADO -> EN_EJECUCION) consumes planned material once
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/start", patientId, procId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "anesthesiaProtocol": "Isoflurano + Propofol inducción",
                                  "surgicalApproach": "Línea media ventral"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("EN_EJECUCION"))
                .andExpect(jsonPath("$.startedBy").value(f.user.toString()))
                .andExpect(jsonPath("$.inventoryConsumed").value(true))
                .andExpect(jsonPath("$.materials[0].inventoryConsumed").value(true));

        assertThat(stockOf(f.tenant, f.branch, sutureId)).isEqualByComparingTo("4.000");

        // 3. Completing surgery WITHOUT findings/results must fail (400)
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/complete", patientId, procId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "postOpInstructions": "Collar isabelino 10 días"
                                }
                                """))
                .andExpect(status().isBadRequest());

        // 4. Complete surgery (EN_EJECUCION -> REALIZADO) with additional multi-product material (no double consume on planned!)
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/complete", patientId, procId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "findings": "Órganos reproductivos sin anomalías macroscópicas",
                                  "results": "Cirugía completada sin sangrado activo",
                                  "postOpInstructions": "Meloxicam cada 24h por 3 días y control de herida",
                                  "nextFollowUpDate": "%s",
                                  "followUpStatus": "EN_SEGUIMIENTO",
                                  "materials": [
                                    { "productId": "%s", "quantity": 2, "consumeInventory": true, "notes": "Gasas quirúrgicas" }
                                  ]
                                }
                                """.formatted(LocalDate.now().plusDays(7), gauzeId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REALIZADO"))
                .andExpect(jsonPath("$.followUpStatus").value("EN_SEGUIMIENTO"))
                .andExpect(jsonPath("$.completedBy").value(f.user.toString()))
                .andExpect(jsonPath("$.inventoryConsumed").value(true))
                .andExpect(jsonPath("$.materials.length()").value(2));

        assertThat(stockOf(f.tenant, f.branch, sutureId)).isEqualByComparingTo("4.000");
        assertThat(stockOf(f.tenant, f.branch, gauzeId)).isEqualByComparingTo("8.000");

        // Invalid transition REALIZADO -> EN_EJECUCION returns 409
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/start", patientId, procId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isConflict());

        // 5. Post-op follow-up appends history and updates followUpStatus independently
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/follow-ups", patientId, procId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "followUpStatus": "ALTA_CLINICA",
                                  "recoveryNotes": "Herida cicatrizada, retiro de puntos sin complicaciones",
                                  "postOpInstructions": "Alta definitiva"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.followUpStatus").value("ALTA_CLINICA"))
                .andExpect(jsonPath("$.followUps.length()").value(1));

        // 6. Traceable correction requires correctionReason, does NOT touch stock, and preserves surgical invariants
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/corrections", patientId, procId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "correctionReason": "Aclarar calibre de sutura en hallazgos",
                                  "findings": "Órganos sin anomalías; cierre con sutura absorbible 3-0"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.corrections.length()").value(1))
                .andExpect(jsonPath("$.findings").value("Órganos sin anomalías; cierre con sutura absorbible 3-0"));

        assertThat(stockOf(f.tenant, f.branch, sutureId)).isEqualByComparingTo("4.000");
        assertThat(stockOf(f.tenant, f.branch, gauzeId)).isEqualByComparingTo("8.000");

        // Expired batch explicitly passed on a new procedure rolls back and returns 409
        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "procedureType": "SUTURA",
                                  "procedureName": "Sutura superficial",
                                  "originType": "DIRECTA_CLINICA",
                                  "status": "REALIZADO",
                                  "results": "Sutura aplicada",
                                  "materials": [
                                    { "productId": "%s", "batchId": "%s", "quantity": 1, "consumeInventory": true }
                                  ]
                                }
                                """.formatted(f.branch, sutureId, expiredBatch)))
                .andExpect(status().isConflict());

        assertThat(stockOf(f.tenant, f.branch, sutureId)).isEqualByComparingTo("4.000");

        // Audit entries recorded for all key transitions
        Integer auditCount = jdbc.queryForObject(
                "SELECT count(*) FROM audit_entries WHERE tenant_id = ? AND entity_type = 'PATIENT_PROCEDURE' AND entity_id = ?",
                Integer.class, f.tenant, procId);
        assertThat(auditCount).isEqualTo(6);
    }

    @Test
    void simpleProceduresExternalHistoryPrescriptionLinkRollbackConcurrencyAndCancellation() throws Exception {
        Fixture f = fixture("proc-simple");
        UUID patientId = insertPatient(f.tenant);
        UUID antisepticId = insertProduct(f.tenant, "ANT-01", false);
        insertBranchStock(f.tenant, f.branch, antisepticId, new BigDecimal("2.000"));

        // 1. Simple procedure (CURACION) does NOT require anesthesiaProtocol or surgical fields
        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "procedureType": "CURACION",
                                  "procedureName": "Limpieza y curación de herida plantar",
                                  "originType": "DIRECTA_CLINICA",
                                  "status": "REALIZADO",
                                  "results": "Herida limpia y vendada",
                                  "materials": [
                                    { "productId": "%s", "quantity": 1, "consumeInventory": true }
                                  ]
                                }
                                """.formatted(f.branch, antisepticId)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.procedureType").value("CURACION"))
                .andExpect(jsonPath("$.anesthesiaProtocol").isEmpty())
                .andExpect(jsonPath("$.inventoryConsumed").value(true));

        assertThat(stockOf(f.tenant, f.branch, antisepticId)).isEqualByComparingTo("1.000");

        // 2. External historical procedure: no inventory consumption, vetId null, cannot link consultation/appointment
        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "procedureType": "ODONTOLOGIA",
                                  "procedureName": "Profilaxis dental previa",
                                  "originType": "HISTORICO_EXTERNO",
                                  "externalSource": "Hospital Veterinario Sur",
                                  "completedAt": "2025-09-01T14:00:00Z",
                                  "results": "Limpieza ultrasónica sin extracciones"
                                }
                                """.formatted(f.branch)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("REALIZADO"))
                .andExpect(jsonPath("$.responsibleVeterinarianId").isEmpty())
                .andExpect(jsonPath("$.inventoryConsumed").value(false));

        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "procedureType": "OTRO",
                                  "procedureName": "Externo con inventario",
                                  "originType": "HISTORICO_EXTERNO",
                                  "externalSource": "Clinica Z",
                                  "materials": [
                                    { "productId": "%s", "quantity": 1, "consumeInventory": true }
                                  ]
                                }
                                """.formatted(f.branch, antisepticId)))
                .andExpect(status().isBadRequest());

        // 3. Insufficient stock rolls back procedure AND materials atomically
        long countBeforeFail = jdbc.queryForObject(
                "SELECT count(*) FROM patient_procedures WHERE tenant_id = ? AND patient_id = ?",
                Long.class, f.tenant, patientId);

        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "procedureType": "PROCEDIMIENTO_DIAGNOSTICO",
                                  "procedureName": "Biopsia fallida por stock",
                                  "originType": "DIRECTA_CLINICA",
                                  "status": "REALIZADO",
                                  "results": "Muestra tomada",
                                  "materials": [
                                    { "productId": "%s", "quantity": 10, "consumeInventory": true }
                                  ]
                                }
                                """.formatted(f.branch, antisepticId)))
                .andExpect(status().isConflict());

        long countAfterFail = jdbc.queryForObject(
                "SELECT count(*) FROM patient_procedures WHERE tenant_id = ? AND patient_id = ?",
                Long.class, f.tenant, patientId);
        assertThat(countAfterFail).isEqualTo(countBeforeFail);
        assertThat(stockOf(f.tenant, f.branch, antisepticId)).isEqualByComparingTo("1.000");

        // 4. Prescription link prevents double consumption; concurrent stock consumption permits only 1 winner
        UUID openConsId = insertConsultation(f, patientId, insertAppointment(f, patientId, "CONSULTA_GENERAL", "EN_ATENCION"), "BORRADOR");
        UUID prescItemId = insertPrescriptionItem(f, openConsId, antisepticId);

        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "consultationId": "%s",
                                  "procedureType": "CURACION",
                                  "procedureName": "Curación con ítem prescrito",
                                  "originType": "CONSULTA_CLINICA",
                                  "status": "REALIZADO",
                                  "results": "Ok",
                                  "materials": [
                                    { "productId": "%s", "prescriptionItemId": "%s", "quantity": 1, "consumeInventory": true }
                                  ]
                                }
                                """.formatted(f.branch, openConsId, antisepticId, prescItemId)))
                .andExpect(status().isConflict());

        // Concurrent direct consumption on remaining stock = 1.000
        var pool = Executors.newFixedThreadPool(2);
        try {
            var c1 = pool.submit(() -> mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                            .with(authentication(auth(f, VET_PROCS_PERMS)))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {
                                      "branchId": "%s",
                                      "procedureType": "SUTURA",
                                      "procedureName": "Sutura concurrente A",
                                      "originType": "DIRECTA_CLINICA",
                                      "status": "REALIZADO",
                                      "results": "Ok",
                                      "materials": [
                                        { "productId": "%s", "quantity": 1, "consumeInventory": true }
                                      ],
                                      "idempotencyKey": "p-conc-1"
                                    }
                                    """.formatted(f.branch, antisepticId)))
                    .andReturn().getResponse().getStatus());
            var c2 = pool.submit(() -> mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                            .with(authentication(auth(f, VET_PROCS_PERMS)))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {
                                      "branchId": "%s",
                                      "procedureType": "SUTURA",
                                      "procedureName": "Sutura concurrente B",
                                      "originType": "DIRECTA_CLINICA",
                                      "status": "REALIZADO",
                                      "results": "Ok",
                                      "materials": [
                                        { "productId": "%s", "quantity": 1, "consumeInventory": true }
                                      ],
                                      "idempotencyKey": "p-conc-2"
                                    }
                                    """.formatted(f.branch, antisepticId)))
                    .andReturn().getResponse().getStatus());
            int s1 = c1.get();
            int s2 = c2.get();
            assertThat(List.of(s1, s2)).contains(201);
            assertThat(s1 == 201 && s2 == 201).isFalse();
        } finally {
            pool.shutdown();
        }
        assertThat(stockOf(f.tenant, f.branch, antisepticId)).isEqualByComparingTo("0.000");

        // 5. Cancel EN_EJECUCION procedure without auto-returning already consumed stock
        jdbc.update("UPDATE branch_inventories SET current_stock = 2.000 WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                f.tenant, f.branch, antisepticId);
        MvcResult execRes = mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "procedureType": "CURACION",
                                  "procedureName": "Curación interrumpida",
                                  "originType": "DIRECTA_CLINICA",
                                  "status": "EN_EJECUCION",
                                  "materials": [
                                    { "productId": "%s", "quantity": 1, "consumeInventory": true }
                                  ]
                                }
                                """.formatted(f.branch, antisepticId)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.inventoryConsumed").value(true))
                .andReturn();
        UUID execProcId = UUID.fromString(objectMapper.readTree(execRes.getResponse().getContentAsString()).get("id").asText());
        assertThat(stockOf(f.tenant, f.branch, antisepticId)).isEqualByComparingTo("1.000");

        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/cancel", patientId, execProcId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"cancellationReason\":\"Paciente inestable\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CANCELADO"));

        // Stock NOT automatically returned on cancel!
        assertThat(stockOf(f.tenant, f.branch, antisepticId)).isEqualByComparingTo("1.000");

        // 6. Finalizing consultation leaves consultation immutable; new procedure cannot attach to FINALIZADA consultation
        mvc.perform(post("/api/v1/consultations/{consultationId}/finalize", openConsId)
                        .with(authentication(auth(f, VET_PROCS_PERMS))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FINALIZADA"));

        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientId)
                        .with(authentication(auth(f, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "consultationId": "%s",
                                  "procedureType": "CURACION",
                                  "procedureName": "Sobre consulta cerrada",
                                  "originType": "CONSULTA_CLINICA",
                                  "status": "REALIZADO",
                                  "results": "Ok"
                                }
                                """.formatted(f.branch, openConsId)))
                .andExpect(status().isConflict());
    }

    @Test
    void enforcesRbacMultiTenantIdorBranchIsolationAndConsultationAppointmentValidation() throws Exception {
        Fixture fA = fixture("proc-sec-a");
        Fixture fB = fixture("proc-sec-b");
        UUID otherBranchA = UUID.randomUUID();
        jdbc.update("INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())",
                otherBranchA, fA.tenant, "Sucursal Ajena A");

        UUID patientA = insertPatient(fA.tenant);
        UUID patientB = insertPatient(fB.tenant);

        // Register a procedure for patientA
        MvcResult created = mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientA)
                        .with(authentication(auth(fA, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "procedureType": "CIRUGIA",
                                  "procedureName": "Laparotomía exploratoria",
                                  "originType": "DIRECTA_CLINICA",
                                  "status": "PROGRAMADO",
                                  "scheduledFor": "%s"
                                }
                                """.formatted(fA.branch, Instant.now().plusSeconds(7200).toString())))
                .andExpect(status().isCreated())
                .andReturn();
        UUID procA = UUID.fromString(objectMapper.readTree(created.getResponse().getContentAsString()).get("id").asText());

        // 1. RBAC: missing specific permissions returns 403
        mvc.perform(get("/api/v1/patients/{patientId}/procedures", patientA)
                        .with(authentication(auth(fA, "PATIENT_READ"))))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientA)
                        .with(authentication(auth(fA, "PROCEDURE_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"procedureType\":\"CURACION\",\"procedureName\":\"X\",\"originType\":\"DIRECTA_CLINICA\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/start", patientA, procA)
                        .with(authentication(auth(fA, "PROCEDURE_CREATE", "PROCEDURE_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/complete", patientA, procA)
                        .with(authentication(auth(fA, "PROCEDURE_EXECUTE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"results\":\"Ok\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/cancel", patientA, procA)
                        .with(authentication(auth(fA, "PROCEDURE_EXECUTE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"cancellationReason\":\"Motivo\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/follow-ups", patientA, procA)
                        .with(authentication(auth(fA, "PROCEDURE_COMPLETE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"followUpStatus\":\"EN_SEGUIMIENTO\",\"recoveryNotes\":\"Bien\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/corrections", patientA, procA)
                        .with(authentication(auth(fA, "PROCEDURE_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"correctionReason\":\"Cambio\"}"))
                .andExpect(status().isForbidden());

        // 2. Cross-tenant IDOR returns 404
        mvc.perform(get("/api/v1/patients/{patientId}/procedures/{procId}", patientA, procA)
                        .with(authentication(auth(fB, VET_PROCS_PERMS))))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/patients/{patientId}/procedures/{procId}/materials", patientA, procA)
                        .with(authentication(auth(fB, VET_PROCS_PERMS))))
                .andExpect(status().isNotFound());
        mvc.perform(post("/api/v1/patients/{patientId}/procedures/{procId}/start", patientA, procA)
                        .with(authentication(auth(fB, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/patients/{patientId}/procedures", patientB)
                        .with(authentication(auth(fA, VET_PROCS_PERMS))))
                .andExpect(status().isNotFound());

        // 3. Unauthorized branch within same tenant returns 403
        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientA)
                        .with(authentication(auth(fA, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "procedureType": "CURACION",
                                  "procedureName": "En otra sede",
                                  "originType": "DIRECTA_CLINICA",
                                  "status": "REALIZADO",
                                  "results": "Ok"
                                }
                                """.formatted(otherBranchA)))
                .andExpect(status().isForbidden());

        // 4. Unknown/tampered fields (e.g., tenantId) rejected by Jackson fail-on-unknown-properties (400)
        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientA)
                        .with(authentication(auth(fA, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "tenantId": "%s",
                                  "procedureType": "CURACION",
                                  "procedureName": "Intento manipulacion",
                                  "originType": "DIRECTA_CLINICA",
                                  "status": "REALIZADO",
                                  "results": "Ok"
                                }
                                """.formatted(fB.tenant)))
                .andExpect(status().isBadRequest());

        // 5. Cancelled appointment rejected (409) & mismatched patient appointment rejected (400)
        UUID cancelledAppt = insertAppointment(fA, patientA, "CIRUGIA", "CANCELADA");
        mvc.perform(post("/api/v1/patients/{patientId}/procedures", patientA)
                        .with(authentication(auth(fA, VET_PROCS_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "appointmentId": "%s",
                                  "procedureType": "CIRUGIA",
                                  "procedureName": "Cita cancelada",
                                  "originType": "DIRECTA_CLINICA",
                                  "status": "PROGRAMADO",
                                  "scheduledFor": "%s"
                                }
                                """.formatted(fA.branch, cancelledAppt, Instant.now().plusSeconds(3600).toString())))
                .andExpect(status().isConflict());

        // Pagination & filtering work
        mvc.perform(get("/api/v1/patients/{patientId}/procedures?procedureType=CIRUGIA&status=PROGRAMADO&page=0&size=10", patientA)
                        .with(authentication(auth(fA, "PROCEDURE_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].id").value(procA.toString()));
    }

    private BigDecimal stockOf(UUID tenantId, UUID branchId, UUID productId) {
        return jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, tenantId, branchId, productId);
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
                """, u, t, "Dra.", "Cirujana", slug + "-" + u.toString().substring(0, 6) + "@petcare.test", "$2a$10$dummyhashvalue12345678901234567890123456");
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
                VALUES(?,?,?,?, 'INSUMOS', 'INSUMO', 'UNIDAD', ?, true)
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

    private UUID insertAppointment(Fixture f, UUID patientId, String type, String status) {
        UUID apptId = UUID.randomUUID();
        Instant t0 = Instant.now().plusSeconds(1800);
        Instant t1 = t0.plusSeconds(1800);
        if ("CANCELADA".equals(status)) {
            jdbc.update("""
                    INSERT INTO appointments(id,tenant_id,patient_id,branch_id,veterinarian_id,appointment_type,starts_at,ends_at,status,created_by,cancellation_reason,cancelled_at,cancelled_by)
                    VALUES(?,?,?,?,?,?,?,?,?,?,'Cancelada por propietario',now(),?)
                    """, apptId, f.tenant, patientId, f.branch, f.user, type, Timestamp.from(t0), Timestamp.from(t1), status, f.user, f.user);
        } else {
            jdbc.update("INSERT INTO appointments(id,tenant_id,patient_id,branch_id,veterinarian_id,appointment_type,starts_at,ends_at,status,created_by) VALUES(?,?,?,?,?,?,?, ?,?,?)",
                    apptId, f.tenant, patientId, f.branch, f.user, type, Timestamp.from(t0), Timestamp.from(t1), status, f.user);
        }
        return apptId;
    }

    private UUID insertConsultation(Fixture f, UUID patientId, UUID apptId, String status) {
        UUID recordId = jdbc.queryForObject("SELECT id FROM medical_records WHERE tenant_id = ? AND patient_id = ?", UUID.class, f.tenant, patientId);
        UUID consId = UUID.randomUUID();
        jdbc.update("INSERT INTO consultations(id,tenant_id,appointment_id,patient_id,medical_record_id,branch_id,veterinarian_id,reason,started_at,status,created_by) VALUES(?,?,?,?,?,?,?,'Evaluación pre-quirúrgica',now(),?,?)",
                consId, f.tenant, apptId, patientId, recordId, f.branch, f.user, status, f.user);
        return consId;
    }

    private UUID insertPrescriptionItem(Fixture f, UUID consId, UUID productId) {
        UUID prescId = UUID.randomUUID();
        UUID itemId = UUID.randomUUID();
        jdbc.update("INSERT INTO prescriptions(id,tenant_id,consultation_id,prescribed_by,status) VALUES(?,?,?,?,'EMITIDA')",
                prescId, f.tenant, consId, f.user);
        jdbc.update("INSERT INTO prescription_items(id,tenant_id,prescription_id,item_order,medication_name,dosage,frequency,duration,product_id,dispense_quantity) VALUES(?,?,?,1,'Antiséptico','1 aplic','Unica','1 dia',?,1.000)",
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
