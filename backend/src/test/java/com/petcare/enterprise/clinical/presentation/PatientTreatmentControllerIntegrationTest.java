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
class PatientTreatmentControllerIntegrationTest extends PostgreSqlIntegrationTest {

    private static final String[] VET_TREATMENT_PERMS = {
            "TREATMENT_READ", "TREATMENT_CREATE", "TREATMENT_UPDATE",
            "TREATMENT_FOLLOW_UP", "TREATMENT_STATUS_MANAGE", "TREATMENT_CORRECT",
            "CONSULTATION_READ", "CONSULTATION_FINALIZE"
    };

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    ObjectMapper objectMapper;

    @Test
    void treatmentLifecyclePrescriptionsFollowUpsSuspensionCompletionCorrectionAndInventoryConservation() throws Exception {
        Fixture f = fixture("treat-life");
        UUID patientId = insertPatient(f.tenant);
        UUID productId = insertProduct(f.tenant, "AMOX-500", false);
        insertBranchStock(f.tenant, f.branch, productId, new BigDecimal("10.000"));
        UUID batchId = insertBatch(f.tenant, f.branch, productId, "AMX-01", LocalDate.now().plusMonths(6), new BigDecimal("10.000"));

        UUID apptOriginId = insertAppointment(f, patientId, "CONSULTA_GENERAL", "EN_ATENCION");
        UUID openConsId = insertConsultation(f, patientId, apptOriginId, "BORRADOR");
        UUID diagnosisId = insertDiagnosis(f.tenant, openConsId, "Otitis externa bacteriana");
        UUID prescriptionId = insertPrescriptionWithItem(f.tenant, openConsId, f.user, productId, "Amoxicilina 500mg");

        // Finalize consultation first -> dispenses 1 unit via V23 prescription flow
        mvc.perform(post("/api/v1/consultations/{consultationId}/finalize", openConsId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS))))
                .andExpect(status().isOk());

        BigDecimal stockAfterConsFinalize = queryStock(f.tenant, f.branch, productId);
        assertThat(stockAfterConsFinalize).isEqualByComparingTo("9.000");
        Integer movementsBefore = countMovements(f.tenant);
        Integer dispensationsBefore = countDispensations(f.tenant);

        // 1. Register planned treatment from direct clinical context (cannot attach new treatment to FINALIZADA consultation)
        LocalDate start = LocalDate.now();
        LocalDate expectedEnd = start.plusDays(10);
        LocalDate nextControl = start.plusDays(3);

        MvcResult createRes = mvc.perform(post("/api/v1/patients/{patientId}/treatments", patientId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "treatmentName": "Terapia antibiótica ótica",
                                  "clinicalObjective": "Erradicar infección ótica bilateral",
                                  "description": "Control de otitis bacteriana con antibiótico oral",
                                  "originType": "DIRECTA_CLINICA",
                                  "status": "PLANIFICADO",
                                  "startDate": "%s",
                                  "expectedEndDate": "%s",
                                  "nextFollowUpDate": "%s",
                                  "prescriptionIds": ["%s"],
                                  "diagnosisIds": ["%s"],
                                  "idempotencyKey": "tr-life-1"
                                }
                                """.formatted(f.branch, start, expectedEnd, nextControl, prescriptionId, diagnosisId)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("PLANIFICADO"))
                .andExpect(jsonPath("$.prescriptions.length()").value(1))
                .andExpect(jsonPath("$.prescriptions[0].items[0].medicationName").value("Amoxicilina 500mg"))
                .andExpect(jsonPath("$.diagnoses.length()").value(1))
                .andReturn();

        JsonNode created = objectMapper.readTree(createRes.getResponse().getContentAsString());
        UUID treatmentId = UUID.fromString(created.get("id").asText());

        // Verify zero inventory impact from creating treatment + linking prescription
        assertThat(queryStock(f.tenant, f.branch, productId)).isEqualByComparingTo("9.000");
        assertThat(countMovements(f.tenant)).isEqualTo(movementsBefore);
        assertThat(countDispensations(f.tenant)).isEqualTo(dispensationsBefore);

        // 2. Follow-up rejected while PLANIFICADO
        mvc.perform(post("/api/v1/patients/{patientId}/treatments/{treatmentId}/follow-ups", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "evolutionStatus": "ESTABLE",
                                  "clinicalObservations": "No debería permitirse en PLANIFICADO"
                                }
                                """))
                .andExpect(status().isConflict());

        // 3. Start treatment (PLANIFICADO -> ACTIVO)
        mvc.perform(post("/api/v1/patients/{patientId}/treatments/{treatmentId}/start", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVO"))
                .andExpect(jsonPath("$.startedAt").isNotEmpty());

        // 4. Register follow-up with vet-verified vs owner-reported notes + follow-up consultation + next control appointment
        UUID followUpAppt = insertAppointment(f, patientId, "CONTROL", "PROGRAMADA");
        UUID followUpCons = insertConsultation(f, patientId, followUpAppt, "BORRADOR");
        LocalDate nextFollowUp = start.plusDays(6);

        mvc.perform(post("/api/v1/patients/{patientId}/treatments/{treatmentId}/follow-ups", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "consultationId": "%s",
                                  "nextControlAppointmentId": "%s",
                                  "evolutionStatus": "MEJORIA",
                                  "clinicalObservations": "Disminución evidente de eritema y secreción en conducto auditivo.",
                                  "ownerReportedNotes": "El propietario reporta que el paciente dejó de rascarse desde el día 2.",
                                  "reportedCompliance": "COMPLETO",
                                  "adverseReactions": "Ninguna",
                                  "indicatedChanges": "Continuar esquema actual hasta completar 10 días.",
                                  "nextFollowUpDate": "%s"
                                }
                                """.formatted(followUpCons, followUpAppt, nextFollowUp)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.followUps.length()").value(1))
                .andExpect(jsonPath("$.followUps[0].clinicalObservations").value("Disminución evidente de eritema y secreción en conducto auditivo."))
                .andExpect(jsonPath("$.followUps[0].ownerReportedNotes").value("El propietario reporta que el paciente dejó de rascarse desde el día 2."))
                .andExpect(jsonPath("$.nextControlAppointmentId").value(followUpAppt.toString()))
                .andExpect(jsonPath("$.nextFollowUpDate").value(nextFollowUp.toString()));

        // 5. Suspend requires reason
        mvc.perform(post("/api/v1/patients/{patientId}/treatments/{treatmentId}/suspend", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "reason": "   " }
                                """))
                .andExpect(status().isBadRequest());

        mvc.perform(post("/api/v1/patients/{patientId}/treatments/{treatmentId}/suspend", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "reason": "Pausa temporal por gastritis leve" }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("SUSPENDIDO"))
                .andExpect(jsonPath("$.statusReason").value("Pausa temporal por gastritis leve"));

        // Verify inventory NOT returned or altered on suspension
        assertThat(queryStock(f.tenant, f.branch, productId)).isEqualByComparingTo("9.000");
        assertThat(countMovements(f.tenant)).isEqualTo(movementsBefore);

        // 6. Resume (SUSPENDIDO -> ACTIVO) and early finalize requires reason
        mvc.perform(post("/api/v1/patients/{patientId}/treatments/{treatmentId}/start", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVO"));

        mvc.perform(post("/api/v1/patients/{patientId}/treatments/{treatmentId}/complete", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "actualEndDate": "%s" }
                                """.formatted(start.plusDays(5))))
                .andExpect(status().isBadRequest());

        mvc.perform(post("/api/v1/patients/{patientId}/treatments/{treatmentId}/complete", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "actualEndDate": "%s",
                                  "reason": "Resolución clínica completa antes de fecha prevista"
                                }
                                """.formatted(start.plusDays(5))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FINALIZADO"));

        // 7. Finalized treatment cannot be arbitrarily updated or transitioned
        mvc.perform(put("/api/v1/patients/{patientId}/treatments/{treatmentId}", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "treatmentName": "Intento de edición directa" }
                                """))
                .andExpect(status().isConflict());

        mvc.perform(post("/api/v1/patients/{patientId}/treatments/{treatmentId}/suspend", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "reason": "Intento inválido" }
                                """))
                .andExpect(status().isConflict());

        // 8. Traceable correction works and creates append-only snapshot
        mvc.perform(post("/api/v1/patients/{patientId}/treatments/{treatmentId}/corrections", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "correctionReason": "Aclarar lateralidad de otitis en objetivo clínico",
                                  "clinicalObjective": "Erradicar infección ótica izquierda confirmada"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.corrections.length()").value(1))
                .andExpect(jsonPath("$.clinicalObjective").value("Erradicar infección ótica izquierda confirmada"));

        // 9. Upcoming controls & audit verification
        mvc.perform(get("/api/v1/patients/{patientId}/treatments", patientId)
                        .with(authentication(auth(f, "TREATMENT_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.completedCount").value(1))
                .andExpect(jsonPath("$.content[0].followUpsCount").value(1));

        Integer auditCount = jdbc.queryForObject(
                "SELECT COUNT(*) FROM audit_entries WHERE tenant_id = ? AND entity_type = 'PATIENT_TREATMENT' AND entity_id = ?",
                Integer.class, f.tenant, treatmentId);
        assertThat(auditCount).isEqualTo(7); // create, start, followUp, suspend, resume, complete, correct
        assertThat(queryStock(f.tenant, f.branch, productId)).isEqualByComparingTo("9.000");
        assertThat(countMovements(f.tenant)).isEqualTo(movementsBefore);
    }

    @Test
    void enforcesRbacMultiTenantIdorBranchAccessAndImmutability() throws Exception {
        Fixture tenantA = fixture("treat-sec-a");
        Fixture tenantB = fixture("treat-sec-b");
        UUID patientA = insertPatient(tenantA.tenant);
        UUID patientA2 = insertPatient(tenantA.tenant);
        UUID patientB = insertPatient(tenantB.tenant);

        UUID apptA = insertAppointment(tenantA, patientA, "CONSULTA_GENERAL", "PROGRAMADA");
        UUID finalizedConsA = insertConsultation(tenantA, patientA, apptA, "FINALIZADA");

        UUID apptA2 = insertAppointment(tenantA, patientA2, "CONSULTA_GENERAL", "PROGRAMADA");
        UUID consA2 = insertConsultation(tenantA, patientA2, apptA2, "BORRADOR");
        UUID prescA2 = insertPrescriptionWithItem(tenantA.tenant, consA2, tenantA.user, null, "Meloxicam");

        UUID apptB = insertAppointment(tenantB, patientB, "CONSULTA_GENERAL", "PROGRAMADA");
        UUID consB = insertConsultation(tenantB, patientB, apptB, "BORRADOR");
        UUID prescB = insertPrescriptionWithItem(tenantB.tenant, consB, tenantB.user, null, "Prednisolona");

        // 1. RBAC: RECEPCIONISTA (only PATIENT_READ) -> 403 on GET & POST
        mvc.perform(get("/api/v1/patients/{patientId}/treatments", patientA)
                        .with(authentication(auth(tenantA, "PATIENT_READ"))))
                .andExpect(status().isForbidden());

        // ADMINISTRADOR (only TREATMENT_READ) -> 200 on GET, 403 on POST
        mvc.perform(get("/api/v1/patients/{patientId}/treatments", patientA)
                        .with(authentication(auth(tenantA, "TREATMENT_READ"))))
                .andExpect(status().isOk());

        mvc.perform(post("/api/v1/patients/{patientId}/treatments", patientA)
                        .with(authentication(auth(tenantA, "TREATMENT_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "treatmentName": "No autorizado", "originType": "DIRECTA_CLINICA" }
                                """))
                .andExpect(status().isForbidden());

        // 2. Reject unknown property tenantId (400)
        mvc.perform(post("/api/v1/patients/{patientId}/treatments", patientA)
                        .with(authentication(auth(tenantA, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "tenantId": "%s",
                                  "treatmentName": "Manipulación tenant",
                                  "originType": "DIRECTA_CLINICA"
                                }
                                """.formatted(tenantB.tenant)))
                .andExpect(status().isBadRequest());

        // 3. Reject cross-tenant patient (404) & nonexistent patient (404)
        mvc.perform(get("/api/v1/patients/{patientId}/treatments", patientB)
                        .with(authentication(auth(tenantA, "TREATMENT_READ"))))
                .andExpect(status().isNotFound());

        mvc.perform(get("/api/v1/patients/{patientId}/treatments", UUID.randomUUID())
                        .with(authentication(auth(tenantA, "TREATMENT_READ"))))
                .andExpect(status().isNotFound());

        // 4. Reject prescription from another patient (400) & another tenant (404)
        mvc.perform(post("/api/v1/patients/{patientId}/treatments", patientA)
                        .with(authentication(auth(tenantA, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "treatmentName": "Prescripción ajena",
                                  "originType": "DIRECTA_CLINICA",
                                  "prescriptionIds": ["%s"]
                                }
                                """.formatted(tenantA.branch, prescA2)))
                .andExpect(status().isBadRequest());

        mvc.perform(post("/api/v1/patients/{patientId}/treatments", patientA)
                        .with(authentication(auth(tenantA, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "treatmentName": "Prescripción otro tenant",
                                  "originType": "DIRECTA_CLINICA",
                                  "prescriptionIds": ["%s"]
                                }
                                """.formatted(tenantA.branch, prescB)))
                .andExpect(status().isNotFound());

        // 5. Reject responsibleVeterinarianId from another tenant (400)
        mvc.perform(post("/api/v1/patients/{patientId}/treatments", patientA)
                        .with(authentication(auth(tenantA, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "responsibleVeterinarianId": "%s",
                                  "treatmentName": "Vet otro tenant",
                                  "originType": "DIRECTA_CLINICA"
                                }
                                """.formatted(tenantA.branch, tenantB.user)))
                .andExpect(status().isBadRequest());

        // 6. Reject attaching new treatment to FINALIZADA consultation (409)
        mvc.perform(post("/api/v1/patients/{patientId}/treatments", patientA)
                        .with(authentication(auth(tenantA, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "consultationId": "%s",
                                  "treatmentName": "Sobre consulta finalizada",
                                  "originType": "CONSULTA_CLINICA"
                                }
                                """.formatted(tenantA.branch, finalizedConsA)))
                .andExpect(status().isConflict());

        // 7. Reject cross-branch access (403)
        UUID otherBranch = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())",
                otherBranch, tenantA.tenant, "Sucursal Norte");
        mvc.perform(post("/api/v1/patients/{patientId}/treatments", patientA)
                        .with(authentication(auth(tenantA, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "treatmentName": "Sucursal no asignada",
                                  "originType": "DIRECTA_CLINICA"
                                }
                                """.formatted(otherBranch)))
                .andExpect(status().isForbidden());
    }

    @Test
    void concurrentIdempotentRegisterAndOptimisticVersionConflict() throws Exception {
        Fixture f = fixture("treat-conc");
        UUID patientId = insertPatient(f.tenant);

        String payload = """
                {
                  "branchId": "%s",
                  "treatmentName": "Fisioterapia articular",
                  "originType": "DIRECTA_CLINICA",
                  "status": "ACTIVO",
                  "idempotencyKey": "conc-tr-1"
                }
                """.formatted(f.branch);

        var pool = Executors.newFixedThreadPool(2);
        try {
            var c1 = pool.submit(() -> mvc.perform(post("/api/v1/patients/{patientId}/treatments", patientId)
                            .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(payload))
                    .andReturn());
            var c2 = pool.submit(() -> mvc.perform(post("/api/v1/patients/{patientId}/treatments", patientId)
                            .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(payload))
                    .andReturn());
            MvcResult r1 = c1.get();
            MvcResult r2 = c2.get();
            assertThat(r1.getResponse().getStatus()).isEqualTo(201);
            assertThat(r2.getResponse().getStatus()).isEqualTo(201);
            String id1 = objectMapper.readTree(r1.getResponse().getContentAsString()).get("id").asText();
            String id2 = objectMapper.readTree(r2.getResponse().getContentAsString()).get("id").asText();
            assertThat(id1).isEqualTo(id2);
        } finally {
            pool.shutdownNow();
        }

        Integer count = jdbc.queryForObject(
                "SELECT COUNT(*) FROM patient_treatments WHERE tenant_id = ? AND patient_id = ?",
                Integer.class, f.tenant, patientId);
        assertThat(count).isEqualTo(1);

        UUID treatmentId = jdbc.queryForObject(
                "SELECT id FROM patient_treatments WHERE tenant_id = ? AND patient_id = ?",
                UUID.class, f.tenant, patientId);

        // Stale expectedVersion -> 409 Conflict
        mvc.perform(put("/api/v1/patients/{patientId}/treatments/{treatmentId}", patientId, treatmentId)
                        .with(authentication(auth(f, VET_TREATMENT_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "treatmentName": "Fisioterapia actualizada",
                                  "expectedVersion": 99
                                }
                                """))
                .andExpect(status().isConflict());
    }

    @Test
    void upcomingControlsEnforceBranchScopeForNonAdminAndAllowAllTenantBranchesForAdmin() throws Exception {
        Fixture tenantA = fixture("treat-up-a");
        Fixture tenantB = fixture("treat-up-b");
        UUID branchA = tenantA.branch;
        UUID branchB = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())",
                branchB, tenantA.tenant, "Sucursal B");

        UUID adminA = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at) VALUES(?,?,?,?,?,?,'ACTIVO',now())",
                adminA, tenantA.tenant, "Admin", "Uno", "admin-up@petcare.test", "$2a$10$dummyhashvalue12345678901234567890123456");
        UUID adminRoleId = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO roles(id,tenant_id,name,description,system,created_at) VALUES(?,?,'ADMINISTRADOR','Admin',true,now())",
                adminRoleId, tenantA.tenant);
        jdbc.update(
                "INSERT INTO user_roles(tenant_id,user_id,role_id,assigned_at) VALUES(?,?,?,now())",
                tenantA.tenant, adminA, adminRoleId);

        UUID patientA = insertPatient(tenantA.tenant);
        UUID patientB = insertPatient(tenantB.tenant);

        LocalDate ctrl1 = LocalDate.now().plusDays(2);
        LocalDate ctrl2 = LocalDate.now().plusDays(4);
        LocalDate ctrl3 = LocalDate.now().plusDays(6);
        LocalDate ctrl4 = LocalDate.now().plusDays(8);

        UUID trA1 = insertTreatmentWithControl(tenantA.tenant, patientA, branchA, tenantA.user, "Control Sede A 1", ctrl1);
        UUID trA2 = insertTreatmentWithControl(tenantA.tenant, patientA, branchA, tenantA.user, "Control Sede A 2", ctrl2);
        UUID trB1 = insertTreatmentWithControl(tenantA.tenant, patientA, branchB, tenantA.user, "Control Sede B 1", ctrl3);
        UUID trB2 = insertTreatmentWithControl(tenantA.tenant, patientA, branchB, tenantA.user, "Control Sede B 2", ctrl4);
        insertTreatmentWithControl(tenantB.tenant, patientB, tenantB.branch, tenantB.user, "Control Tenant B", ctrl1);

        // 1. Non-admin vet (authorized only for branchA): global without branchId -> only 2 branchA controls + accurate pagination totals
        mvc.perform(get("/api/v1/treatments/upcoming-controls?page=0&size=1")
                        .with(authentication(auth(tenantA, "TREATMENT_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.content.length()").value(1))
                .andExpect(jsonPath("$.content[0].treatmentId").value(trA1.toString()))
                .andExpect(jsonPath("$.content[0].branchId").value(branchA.toString()));

        mvc.perform(get("/api/v1/treatments/upcoming-controls?page=0&size=10")
                        .with(authentication(auth(tenantA, "TREATMENT_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2))
                .andExpect(jsonPath("$.content.length()").value(2))
                .andExpect(jsonPath("$.content[0].treatmentId").value(trA1.toString()))
                .andExpect(jsonPath("$.content[1].treatmentId").value(trA2.toString()));

        // 2. Global with allowed branchA -> 200 OK
        mvc.perform(get("/api/v1/treatments/upcoming-controls?branchId={b}&page=0&size=10", branchA)
                        .with(authentication(auth(tenantA, "TREATMENT_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2));

        // 3. Global with unauthorized branchB -> 403 Forbidden
        mvc.perform(get("/api/v1/treatments/upcoming-controls?branchId={b}&page=0&size=10", branchB)
                        .with(authentication(auth(tenantA, "TREATMENT_READ"))))
                .andExpect(status().isForbidden());

        // 4. Global with cross-tenant branch -> 404 Not Found
        mvc.perform(get("/api/v1/treatments/upcoming-controls?branchId={b}&page=0&size=10", tenantB.branch)
                        .with(authentication(auth(tenantA, "TREATMENT_READ"))))
                .andExpect(status().isNotFound());

        // 5. Patient-scoped controls for non-admin vet -> only branchA controls (filters out branchB)
        mvc.perform(get("/api/v1/patients/{patientId}/treatments/upcoming-controls", patientA)
                        .with(authentication(auth(tenantA, "TREATMENT_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].treatmentId").value(trA1.toString()))
                .andExpect(jsonPath("$[1].treatmentId").value(trA2.toString()));

        // 6. Cross-tenant patient -> 404 Not Found
        mvc.perform(get("/api/v1/patients/{patientId}/treatments/upcoming-controls", patientB)
                        .with(authentication(auth(tenantA, "TREATMENT_READ"))))
                .andExpect(status().isNotFound());

        // 7. ADMINISTRADOR in tenantA -> sees all 4 controls across branchA and branchB, isolated from tenantB
        var adminAuth = auth(new Fixture(tenantA.tenant, branchA, adminA), "TREATMENT_READ");
        mvc.perform(get("/api/v1/treatments/upcoming-controls?page=0&size=10")
                        .with(authentication(adminAuth)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(4))
                .andExpect(jsonPath("$.content.length()").value(4))
                .andExpect(jsonPath("$.content[2].treatmentId").value(trB1.toString()))
                .andExpect(jsonPath("$.content[3].treatmentId").value(trB2.toString()));

        mvc.perform(get("/api/v1/patients/{patientId}/treatments/upcoming-controls", patientA)
                        .with(authentication(adminAuth)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(4));
    }

    private UUID insertTreatmentWithControl(
            UUID tenantId, UUID patientId, UUID branchId, UUID userId, String name, LocalDate nextFollowUp) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO patient_treatments(
                    id,tenant_id,patient_id,branch_id,responsible_veterinarian_id,
                    treatment_name,origin_type,status,next_follow_up_date,recorded_by,updated_by
                ) VALUES(?,?,?,?,?,?,'DIRECTA_CLINICA','ACTIVO',?,?,?)
                """, id, tenantId, patientId, branchId, userId, name, Date.valueOf(nextFollowUp), userId, userId);
        return id;
    }

    private Fixture fixture(String slug) {
        UUID tenant = UUID.randomUUID();
        UUID branch = UUID.randomUUID();
        UUID user = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO tenants(id,name,slug,plan,status,created_at) VALUES(?,?,?,'STARTER','ACTIVO',now())",
                tenant, "Clinica " + slug, slug + "-" + tenant.toString().substring(0, 6));
        jdbc.update(
                "INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())",
                branch, tenant, "Sede Principal");
        jdbc.update(
                "INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at) VALUES(?,?,?,?,?,?,'ACTIVO',now())",
                user, tenant, "Dra.", "Elena", slug + "@petcare.test", "$2a$10$dummyhashvalue12345678901234567890123456");
        jdbc.update(
                "INSERT INTO user_branches(tenant_id,user_id,branch_id,primary_branch,assigned_at) VALUES(?,?,?,true,now())",
                tenant, user, branch);
        return new Fixture(tenant, branch, user);
    }

    private UsernamePasswordAuthenticationToken auth(Fixture f, String... permissions) {
        var authorities = List.of(permissions).stream().map(SimpleGrantedAuthority::new).toList();
        var principal = new PetCarePrincipal(f.user, f.tenant, f.branch, authorities);
        return new UsernamePasswordAuthenticationToken(principal, "n/a", authorities);
    }

    private UUID insertPatient(UUID tenant) {
        UUID owner = UUID.randomUUID();
        UUID patient = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO owners(id,tenant_id,first_name,last_name,phone,active) VALUES(?,?,'Carlos','Vega','999000111',true)",
                owner, tenant);
        jdbc.update(
                "INSERT INTO patients(id,tenant_id,owner_id,name,species,sex,sterilized,status,created_at) VALUES(?,?,?,'Max','CANINO','MACHO',false,'ACTIVO',now())",
                patient, tenant, owner);
        jdbc.update(
                "INSERT INTO medical_records(id,tenant_id,patient_id) VALUES(?,?,?)",
                UUID.randomUUID(), tenant, patient);
        return patient;
    }

    private UUID insertProduct(UUID tenant, String sku, boolean requiresBatch) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO products(id,tenant_id,sku,name,category,type,unit_of_measure,requires_batch,active) VALUES(?,?,?,?,'INSUMOS','INSUMO','UNIDAD',?,true)",
                id, tenant, sku, "Producto " + sku, requiresBatch);
        return id;
    }

    private void insertBranchStock(UUID tenant, UUID branch, UUID product, BigDecimal qty) {
        jdbc.update(
                "INSERT INTO branch_inventories(id,tenant_id,branch_id,product_id,current_stock,minimum_stock) VALUES(?,?,?,?,?,1.000)",
                UUID.randomUUID(), tenant, branch, product, qty);
    }

    private UUID insertBatch(UUID tenant, UUID branch, UUID product, String num, LocalDate exp, BigDecimal qty) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO product_batches(id,tenant_id,branch_id,product_id,batch_number,entry_date,expiration_date,initial_quantity,available_quantity,status) VALUES(?,?,?,?,?,CURRENT_DATE,?,?,?,'ACTIVO')",
                id, tenant, branch, product, num, Date.valueOf(exp), qty, qty);
        return id;
    }

    private final java.util.concurrent.atomic.AtomicInteger apptSlotCounter = new java.util.concurrent.atomic.AtomicInteger(1);

    private UUID insertAppointment(Fixture f, UUID patient, String type, String status) {
        UUID id = UUID.randomUUID();
        Instant start = Instant.now().plusSeconds(3600L * apptSlotCounter.getAndIncrement());
        jdbc.update(
                "INSERT INTO appointments(id,tenant_id,branch_id,patient_id,veterinarian_id,appointment_type,status,starts_at,ends_at,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)",
                id, f.tenant, f.branch, patient, f.user, type, status, Timestamp.from(start), Timestamp.from(start.plusSeconds(1800)), f.user);
        return id;
    }

    private UUID insertConsultation(Fixture f, UUID patient, UUID appointmentId, String status) {
        UUID recordId = jdbc.queryForObject(
                "SELECT id FROM medical_records WHERE tenant_id = ? AND patient_id = ?", UUID.class, f.tenant, patient);
        UUID id = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO consultations(id,tenant_id,appointment_id,patient_id,medical_record_id,branch_id,veterinarian_id,reason,started_at,status,created_by) VALUES(?,?,?,?,?,?,?,'Evaluación clínica',now(),?,?)",
                id, f.tenant, appointmentId, patient, recordId, f.branch, f.user, status, f.user);
        return id;
    }

    private UUID insertDiagnosis(UUID tenant, UUID consultationId, String desc) {
        UUID id = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO diagnoses(id,tenant_id,consultation_id,code,description,diagnosis_type,created_at,updated_at) VALUES(?,?,?,'OT-01',?,'DEFINITIVO',now(),now())",
                id, tenant, consultationId, desc);
        return id;
    }

    private UUID insertPrescriptionWithItem(UUID tenant, UUID consultationId, UUID userId, UUID productId, String medName) {
        UUID prescId = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO prescriptions(id,tenant_id,consultation_id,prescribed_by,status,issued_at,created_at,updated_at) VALUES(?,?,?,?,'EMITIDA',now(),now(),now())",
                prescId, tenant, consultationId, userId);
        jdbc.update(
                "INSERT INTO prescription_items(id,tenant_id,prescription_id,item_order,medication_name,dosage,frequency,duration,product_id,dispense_quantity,created_at) VALUES(?,?,?,1,?,'1 tab','Cada 12h','10 días',?,?,now())",
                UUID.randomUUID(), tenant, prescId, medName, productId, productId != null ? new BigDecimal("1.000") : null);
        return prescId;
    }

    private BigDecimal queryStock(UUID tenant, UUID branch, UUID product) {
        return jdbc.queryForObject(
                "SELECT current_stock FROM branch_inventories WHERE tenant_id = ? AND branch_id = ? AND product_id = ?",
                BigDecimal.class, tenant, branch, product);
    }

    private Integer countMovements(UUID tenant) {
        return jdbc.queryForObject(
                "SELECT COUNT(*) FROM inventory_movements WHERE tenant_id = ?",
                Integer.class, tenant);
    }

    private Integer countDispensations(UUID tenant) {
        return jdbc.queryForObject(
                "SELECT COUNT(*) FROM prescription_item_dispensations WHERE tenant_id = ?",
                Integer.class, tenant);
    }

    private record Fixture(UUID tenant, UUID branch, UUID user) {
    }
}
