package com.petcare.enterprise.clinical.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.petcare.enterprise.identity.infrastructure.security.PetCarePrincipal;
import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataAccessException;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
class ConsultationAddendumIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    private final java.util.concurrent.atomic.AtomicInteger slotCounter = new java.util.concurrent.atomic.AtomicInteger(0);

    @Test
    void createsChronologicalAppendOnlyAddendumsOnFinalizedConsultationWithoutMutatingOriginalRecord() throws Exception {
        Fixture f = fixture("addendum-ok");
        UUID consultationId = insertConsultation(f, "FINALIZADA");

        String originalReason = jdbc.queryForObject(
                "SELECT reason FROM consultations WHERE tenant_id = ? AND id = ?",
                String.class, f.tenant, consultationId);
        Timestamp originalFinalizedAt = jdbc.queryForObject(
                "SELECT finalized_at FROM consultations WHERE tenant_id = ? AND id = ?",
                Timestamp.class, f.tenant, consultationId);

        mvc.perform(post("/api/v1/consultations/{consultationId}/addendums", consultationId)
                        .with(authentication(auth(f, "CONSULTATION_READ", "CLINICAL_ADDENDUM_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "reason": "Resultado de laboratorio diferido",
                                  "content": "Hemograma posterior confirma leucocitosis leve sin desviacion."
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", Matchers.containsString("/api/v1/consultations/" + consultationId + "/addendums/")))
                .andExpect(jsonPath("$.consultationId").value(consultationId.toString()))
                .andExpect(jsonPath("$.authorUserId").value(f.user.toString()))
                .andExpect(jsonPath("$.authorFullName").value("Dr. Mateo Salas"))
                .andExpect(jsonPath("$.reason").value("Resultado de laboratorio diferido"));

        mvc.perform(post("/api/v1/consultations/{consultationId}/addendums", consultationId)
                        .with(authentication(auth(f, "CLINICAL_ADDENDUM_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "reason": "Aclaracion de pauta ambulatoria",
                                  "content": "Se indica control en 72 horas con hidratacion oral."
                                }
                                """))
                .andExpect(status().isCreated());

        // List addendums & verify included in GET /consultations/{id}
        mvc.perform(get("/api/v1/consultations/{consultationId}/addendums", consultationId)
                        .with(authentication(auth(f, "CONSULTATION_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].reason").value("Resultado de laboratorio diferido"))
                .andExpect(jsonPath("$[1].reason").value("Aclaracion de pauta ambulatoria"));

        mvc.perform(get("/api/v1/consultations/{consultationId}", consultationId)
                        .with(authentication(auth(f, "CONSULTATION_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("FINALIZADA"))
                .andExpect(jsonPath("$.addendums.length()").value(2));

        // Original consultation, diagnosis, and prescription remain strictly unmodified
        String currentReason = jdbc.queryForObject(
                "SELECT reason FROM consultations WHERE tenant_id = ? AND id = ?",
                String.class, f.tenant, consultationId);
        Timestamp currentFinalizedAt = jdbc.queryForObject(
                "SELECT finalized_at FROM consultations WHERE tenant_id = ? AND id = ?",
                Timestamp.class, f.tenant, consultationId);
        assertThat(currentReason).isEqualTo(originalReason);
        assertThat(currentFinalizedAt).isEqualTo(originalFinalizedAt);
        Integer diagnosisCount = jdbc.queryForObject(
                "SELECT count(*) FROM diagnoses WHERE tenant_id = ? AND consultation_id = ? AND description = 'Diagnostico original'",
                Integer.class, f.tenant, consultationId);
        assertThat(diagnosisCount).isEqualTo(1);

        // Concurrent addendum creation from two threads succeeds append-only
        var pool = java.util.concurrent.Executors.newFixedThreadPool(2);
        try {
            var f1 = pool.submit(() -> mvc.perform(post("/api/v1/consultations/{consultationId}/addendums", consultationId)
                            .with(authentication(auth(f, "CLINICAL_ADDENDUM_CREATE")))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"reason\":\"Nota concurrente 1\",\"content\":\"Contenido 1\"}"))
                    .andReturn().getResponse().getStatus());
            var f2 = pool.submit(() -> mvc.perform(post("/api/v1/consultations/{consultationId}/addendums", consultationId)
                            .with(authentication(auth(f, "CLINICAL_ADDENDUM_CREATE")))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"reason\":\"Nota concurrente 2\",\"content\":\"Contenido 2\"}"))
                    .andReturn().getResponse().getStatus());
            assertThat(f1.get()).isEqualTo(201);
            assertThat(f2.get()).isEqualTo(201);
        } finally {
            pool.shutdown();
        }

        // No inventory movements generated
        Integer movements = jdbc.queryForObject(
                "SELECT count(*) FROM inventory_movements WHERE tenant_id = ?",
                Integer.class, f.tenant);
        assertThat(movements).isZero();

        // Audit entries recorded atomically (2 sequential + 2 concurrent)
        Integer auditCount = jdbc.queryForObject(
                "SELECT count(*) FROM audit_entries WHERE tenant_id = ? AND entity_type = 'CONSULTATION_ADDENDUM' AND action = 'CONSULTATION_ADDENDUM_CREATED'",
                Integer.class, f.tenant);
        assertThat(auditCount).isEqualTo(4);

        // DB trigger enforces append-only on consultation_addendums
        assertThatThrownBy(() -> jdbc.update("UPDATE consultation_addendums SET content = 'alterado' WHERE tenant_id = ?", f.tenant))
                .isInstanceOf(DataAccessException.class);
        assertThatThrownBy(() -> jdbc.update("DELETE FROM consultation_addendums WHERE tenant_id = ?", f.tenant))
                .isInstanceOf(DataAccessException.class);
    }

    @Test
    void rejectsDraftConsultationMissingReasonUnauthorizedAndCrossTenant() throws Exception {
        Fixture tenantA = fixture("addendum-a");
        Fixture tenantB = fixture("addendum-b");
        UUID draftConsultation = insertConsultation(tenantA, "BORRADOR");
        UUID finalizedConsultationB = insertConsultation(tenantB, "FINALIZADA");

        // BORRADOR consultation -> 409 Conflict
        mvc.perform(post("/api/v1/consultations/{consultationId}/addendums", draftConsultation)
                        .with(authentication(auth(tenantA, "CLINICAL_ADDENDUM_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Motivo\",\"content\":\"Contenido\"}"))
                .andExpect(status().isConflict());

        // Missing reason -> 400 Bad Request
        UUID finalizedA = insertConsultation(tenantA, "FINALIZADA");
        mvc.perform(post("/api/v1/consultations/{consultationId}/addendums", finalizedA)
                        .with(authentication(auth(tenantA, "CLINICAL_ADDENDUM_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"   \",\"content\":\"Contenido\"}"))
                .andExpect(status().isBadRequest());

        // Author spoofing attempt (unknown property) -> 400 Bad Request
        mvc.perform(post("/api/v1/consultations/{consultationId}/addendums", finalizedA)
                        .with(authentication(auth(tenantA, "CLINICAL_ADDENDUM_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"authorUserId\":\"" + tenantB.user + "\",\"reason\":\"Motivo\",\"content\":\"Contenido\"}"))
                .andExpect(status().isBadRequest());

        // Unauthorized role without CLINICAL_ADDENDUM_CREATE -> 403 Forbidden
        mvc.perform(post("/api/v1/consultations/{consultationId}/addendums", finalizedA)
                        .with(authentication(auth(tenantA, "CONSULTATION_READ", "CONSULTATION_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Motivo\",\"content\":\"Contenido\"}"))
                .andExpect(status().isForbidden());

        // Cross-tenant consultation -> 404 Not Found
        mvc.perform(post("/api/v1/consultations/{consultationId}/addendums", finalizedConsultationB)
                        .with(authentication(auth(tenantA, "CLINICAL_ADDENDUM_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Motivo\",\"content\":\"Contenido\"}"))
                .andExpect(status().isNotFound());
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
                """, u, t, "Dr. Mateo", "Salas", slug + "-" + u.toString().substring(0, 6) + "@petcare.test", "$2a$10$dummyhashvalue12345678901234567890123456");
        return new Fixture(t, br, u);
    }

    private UUID insertConsultation(Fixture f, String status) {
        UUID ownerId = UUID.randomUUID();
        UUID patientId = UUID.randomUUID();
        UUID recordId = UUID.randomUUID();
        UUID appointmentId = UUID.randomUUID();
        UUID consultationId = UUID.randomUUID();

        jdbc.update("INSERT INTO owners(id,tenant_id,first_name,last_name,phone,active) VALUES(?,?,'Luis','Vega','999333444',true)",
                ownerId, f.tenant);
        jdbc.update("INSERT INTO patients(id,tenant_id,owner_id,name,species,sex,status) VALUES(?,?,?,'Rocky','CANINO','MACHO','ACTIVO')",
                patientId, f.tenant, ownerId);
        jdbc.update("INSERT INTO medical_records(id,tenant_id,patient_id) VALUES(?,?,?)",
                recordId, f.tenant, patientId);

        int slot = slotCounter.getAndIncrement();
        Instant start = Instant.parse("2026-11-20T08:00:00Z").plusSeconds(slot * 3600L);
        Instant end = start.plusSeconds(1800L);
        String apptStatus = "FINALIZADA".equals(status) ? "FINALIZADA" : "EN_ATENCION";
        jdbc.update("""
                INSERT INTO appointments(
                    id, tenant_id, patient_id, branch_id, veterinarian_id,
                    appointment_type, starts_at, ends_at, status, created_by
                ) VALUES (?, ?, ?, ?, ?, 'CONSULTA_GENERAL', ?, ?, ?, ?)
                """, appointmentId, f.tenant, patientId, f.branch, f.user,
                Timestamp.from(start), Timestamp.from(end), apptStatus, f.user);

        Timestamp finalizedAt = "FINALIZADA".equals(status) ? Timestamp.from(end) : null;
        jdbc.update("""
                INSERT INTO consultations(
                    id, tenant_id, appointment_id, patient_id, medical_record_id,
                    branch_id, veterinarian_id, started_at, reason, status, created_by, finalized_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Control general original', ?, ?, ?)
                """, consultationId, f.tenant, appointmentId, patientId, recordId,
                f.branch, f.user, Timestamp.from(start), status, f.user, finalizedAt);

        jdbc.update("""
                INSERT INTO diagnoses(id, tenant_id, consultation_id, description, diagnosis_type)
                VALUES (?, ?, ?, 'Diagnostico original', 'DEFINITIVO')
                """, UUID.randomUUID(), f.tenant, consultationId);

        return consultationId;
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
