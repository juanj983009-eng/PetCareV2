package com.petcare.enterprise.notifications.presentation;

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
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
class PreventiveNotificationIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired
    private MockMvc mvc;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void preventiveSummaryAndInternalRemindersEnforceDatesBranchScopeIdempotencyReprogramAndConsent() throws Exception {
        UUID tA = UUID.randomUUID();
        UUID tB = UUID.randomUUID();
        UUID brA1 = UUID.randomUUID();
        UUID brA2 = UUID.randomUUID();
        UUID brB = UUID.randomUUID();
        UUID userA1 = UUID.randomUUID();
        UUID userB = UUID.randomUUID();

        insertTenantAndBranch(tA, "cl-a-" + tA.toString().substring(0, 6), brA1, "Sede Norte", "America/Lima");
        jdbc.update("INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())", brA2, tA, "Sede Sur");
        insertUser(tA, userA1, brA1, "vet-a1-" + userA1.toString().substring(0, 6) + "@petcare.test");

        insertTenantAndBranch(tB, "cl-b-" + tB.toString().substring(0, 6), brB, "Sede B", "UTC");
        insertUser(tB, userB, brB, "vet-b-" + userB.toString().substring(0, 6) + "@petcare.test");

        UUID ownerNoConsent = insertOwner(tA, false);
        UUID ownerConsent = insertOwner(tA, true);
        UUID patient1 = insertPatient(tA, ownerNoConsent, "Luna");
        UUID patient2 = insertPatient(tA, ownerConsent, "Milo");
        UUID patientForeign = insertPatient(tB, insertOwner(tB, true), "Ajeno");

        LocalDate todayLima = LocalDate.now(ZoneId.of("America/Lima"));

        // Vacuna vencida en Sede Norte (brA1)
        UUID vacId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO patient_vaccinations(id,tenant_id,patient_id,branch_id,recorded_by,updated_by,vaccine_name,administered_at,next_due_date,origin_type,status)
                VALUES(?,?,?,?,?,?,'Rabia',now(),?,'DIRECTA_CLINICA','ADMINISTRADA')
                """, vacId, tA, patient1, brA1, userA1, userA1, todayLima.minusDays(2));

        // Desparasitación próxima en Sede Norte (brA1)
        UUID dewId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO patient_dewormings(id,tenant_id,patient_id,branch_id,recorded_by,updated_by,deworming_type,product_name,administered_at,next_due_date,origin_type,status)
                VALUES(?,?,?,?,?,?,'INTERNA','Drontal',now(),?,'DIRECTA_CLINICA','ADMINISTRADA')
                """, dewId, tA, patient1, brA1, userA1, userA1, todayLima.plusDays(5));

        // Tratamiento vinculado a cita confirmada en Sede Norte (brA1) y otro en Sede Sur (brA2) no autorizada para userA1
        UUID apptId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO appointments(id,tenant_id,branch_id,patient_id,veterinarian_id,starts_at,ends_at,appointment_type,status,created_by,created_at,updated_at)
                VALUES(?,?,?,?,?,?,?,'CONTROL','CONFIRMADA',?,now(),now())
                """, apptId, tA, brA1, patient1, userA1,
                java.sql.Timestamp.from(Instant.now().plusSeconds(86400)),
                java.sql.Timestamp.from(Instant.now().plusSeconds(88200)), userA1);

        UUID trId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO patient_treatments(id,tenant_id,patient_id,branch_id,next_control_appointment_id,treatment_name,origin_type,next_follow_up_date,status,recorded_by,updated_by)
                VALUES(?,?,?,?,?,'Control dermatológico','DIRECTA_CLINICA',?,'ACTIVO',?,?)
                """, trId, tA, patient1, brA1, apptId, todayLima.plusDays(3), userA1, userA1);

        UUID trOtherBranch = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO patient_treatments(id,tenant_id,patient_id,branch_id,treatment_name,origin_type,next_follow_up_date,status,recorded_by,updated_by)
                VALUES(?,?,?,?,'Control Sede Sur','DIRECTA_CLINICA',?,'ACTIVO',?,?)
                """, trOtherBranch, tA, patient1, brA2, todayLima.plusDays(1), userA1, userA1);

        // Vacuna para patient2 con consentimiento
        UUID vac2Id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO patient_vaccinations(id,tenant_id,patient_id,branch_id,recorded_by,updated_by,vaccine_name,administered_at,next_due_date,origin_type,status)
                VALUES(?,?,?,?,?,?,'Quintuple',now(),?,'DIRECTA_CLINICA','ADMINISTRADA')
                """, vac2Id, tA, patient2, brA1, userA1, userA1, todayLima.plusDays(4));

        // 1. Resumen preventivo: distingue vencido, próximo, cita vinculada y oculta Sede Sur para userA1
        mvc.perform(get("/api/v1/patients/{patientId}/preventive-summary", patient1)
                        .with(authentication(auth(tA, brA1, userA1, "PATIENT_READ", "NOTIFICATION_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.overdueCount").value(1))
                .andExpect(jsonPath("$.upcomingCount").value(2))
                .andExpect(jsonPath("$.linkedAppointmentCount").value(1))
                .andExpect(jsonPath("$.items.length()").value(3));

        // Cross-tenant patient -> 404
        mvc.perform(get("/api/v1/patients/{patientId}/preventive-summary", patientForeign)
                        .with(authentication(auth(tA, brA1, userA1, "PATIENT_READ", "NOTIFICATION_READ"))))
                .andExpect(status().isNotFound());

        // Permisos RBAC y sucursal no autorizada -> 403
        mvc.perform(get("/api/v1/notifications/internal")
                        .with(authentication(auth(tA, brA1, userA1, "PATIENT_READ"))))
                .andExpect(status().isForbidden());

        mvc.perform(get("/api/v1/notifications/internal")
                        .param("branchId", brA2.toString())
                        .with(authentication(auth(tA, brA1, userA1, "NOTIFICATION_READ"))))
                .andExpect(status().isForbidden());

        // 2. Sincronización concurrente idempotente: 2 hilos simultáneos -> 0 duplicados
        var pool = Executors.newFixedThreadPool(2);
        Callable<Integer> syncTask = () -> mvc.perform(post("/api/v1/notifications/internal/sync")
                        .with(authentication(auth(tA, brA1, userA1, "NOTIFICATION_MANAGE"))))
                .andReturn().getResponse().getStatus();
        List<Future<Integer>> results = pool.invokeAll(List.of(syncTask, syncTask));
        pool.shutdown();
        for (Future<Integer> f : results) {
            assertThat(f.get()).isEqualTo(200);
        }

        // Segunda sincronización secuencial -> 0 creados
        mvc.perform(post("/api/v1/notifications/internal/sync")
                        .with(authentication(auth(tA, brA1, userA1, "NOTIFICATION_MANAGE"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.createdCount").value(0));

        Integer totalActive = jdbc.queryForObject(
                "SELECT count(*) FROM internal_reminder_jobs WHERE tenant_id = ? AND status IN ('PENDIENTE', 'VENCIDO')",
                Integer.class, tA);
        assertThat(totalActive).isEqualTo(4); // 3 de patient1 en brA1 + 1 de patient2 en brA1 (nunca brA2 ni duplicados)

        // 3. Reprogramación: cambiar fecha de tratamiento -> invalida aviso previo (ANULADO) y crea nuevo aviso
        jdbc.update("UPDATE patient_treatments SET next_follow_up_date = ? WHERE tenant_id = ? AND id = ?",
                todayLima.plusDays(7), tA, trId);
        mvc.perform(post("/api/v1/notifications/internal/sync")
                        .with(authentication(auth(tA, brA1, userA1, "NOTIFICATION_MANAGE"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.invalidatedCount").value(1))
                .andExpect(jsonPath("$.createdCount").value(1));

        String oldStatus = jdbc.queryForObject(
                "SELECT status FROM internal_reminder_jobs WHERE tenant_id = ? AND source_id = ? AND due_date = ?",
                String.class, tA, trId, todayLima.plusDays(3));
        assertThat(oldStatus).isEqualTo("ANULADO");

        // 4. Consentimiento owners.notifications_accepted en prepare-owner-draft
        MvcResult listRes = mvc.perform(get("/api/v1/notifications/internal")
                        .with(authentication(auth(tA, brA1, userA1, "NOTIFICATION_READ"))))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode content = objectMapper.readTree(listRes.getResponse().getContentAsString()).get("content");
        String remNoConsent = null;
        String remConsent = null;
        for (JsonNode n : content) {
            if (patient1.toString().equals(n.get("patientId").asText()) && !"ANULADO".equals(n.get("status").asText())) {
                remNoConsent = n.get("id").asText();
            }
            if (patient2.toString().equals(n.get("patientId").asText())) {
                remConsent = n.get("id").asText();
            }
        }
        assertThat(remNoConsent).isNotNull();
        assertThat(remConsent).isNotNull();

        mvc.perform(post("/api/v1/notifications/internal/{id}/prepare-owner-draft", remNoConsent)
                        .with(authentication(auth(tA, brA1, userA1, "NOTIFICATION_MANAGE"))))
                .andExpect(status().isConflict());

        mvc.perform(post("/api/v1/notifications/internal/{id}/prepare-owner-draft", remConsent)
                        .with(authentication(auth(tA, brA1, userA1, "NOTIFICATION_MANAGE"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PREPARADO_SIN_ENVIO"))
                .andExpect(jsonPath("$.channelPlaceholder").value("NONE"));

        // 5. Atender aviso interno
        mvc.perform(post("/api/v1/notifications/internal/{id}/acknowledge", remConsent)
                        .with(authentication(auth(tA, brA1, userA1, "NOTIFICATION_MANAGE"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ATENDIDO"));
    }

    private void insertTenantAndBranch(UUID t, String slug, UUID br, String brName, String tz) {
        jdbc.update("INSERT INTO tenants(id,name,slug,plan,status,created_at) VALUES(?,?,?,'STARTER','ACTIVO',now())", t, "Clinica " + slug, slug);
        jdbc.update("INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,?,true,now())", br, t, brName, tz);
    }

    private void insertUser(UUID t, UUID u, UUID br, String email) {
        jdbc.update("INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at) VALUES(?,?,?,?,?,?,'ACTIVO',now())",
                u, t, "Vet", "Test", email, "$2a$10$dummyhashvalue12345678901234567890123456");
        jdbc.update("INSERT INTO user_branches(tenant_id,user_id,branch_id,primary_branch,assigned_at) VALUES(?,?,?,true,now())", t, u, br);
    }

    private UUID insertOwner(UUID t, boolean notificationsAccepted) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO owners(id,tenant_id,first_name,last_name,phone,notifications_accepted,created_at) VALUES(?,?,?,?,?,?,now())",
                id, t, "Tutor", "Demo", "+51999" + id.toString().substring(0, 6), notificationsAccepted);
        return id;
    }

    private UUID insertPatient(UUID t, UUID ownerId, String name) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO patients(id,tenant_id,owner_id,name,species,breed,sex,status,created_at) VALUES(?,?,?,?,'CANINO','Mestizo','HEMBRA','ACTIVO',now())",
                id, t, ownerId, name);
        return id;
    }

    private UsernamePasswordAuthenticationToken auth(UUID t, UUID br, UUID u, String... perms) {
        List<org.springframework.security.core.GrantedAuthority> auths = java.util.Arrays.stream(perms)
                .<org.springframework.security.core.GrantedAuthority>map(SimpleGrantedAuthority::new)
                .toList();
        return new UsernamePasswordAuthenticationToken(new PetCarePrincipal(u, t, br, auths), null, auths);
    }
}
