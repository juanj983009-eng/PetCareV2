package com.petcare.enterprise.notifications.infrastructure.scheduling;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.petcare.enterprise.identity.infrastructure.security.PetCarePrincipal;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase;
import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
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
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = {
        "petcare.notifications.scheduler-enabled=true",
        "petcare.notifications.sync-cron=0 */15 * * * *"
})
@AutoConfigureMockMvc
class PreventiveNotificationSchedulerEnabledIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired
    private PreventiveNotificationScheduler scheduler;

    @MockitoSpyBean
    private PreventiveNotificationUseCase notificationsSpy;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private MockMvc mvc;

    @Test
    void schedulerReconcilesActiveTenantsBranchesIsolatesFailuresCoordinatesConcurrencyAndPreservesAcknowledged() throws Exception {
        UUID tActive1 = UUID.randomUUID();
        UUID tActive2 = UUID.randomUUID();
        UUID tInactive = UUID.randomUUID();

        UUID br1Active = UUID.randomUUID();
        UUID br1Inactive = UUID.randomUUID();
        UUID br2Active = UUID.randomUUID();
        UUID brInactTenant = UUID.randomUUID();

        UUID u1 = UUID.randomUUID();
        UUID u2 = UUID.randomUUID();
        UUID uInact = UUID.randomUUID();

        insertTenant(tActive1, "sch1-" + tActive1.toString().substring(0, 6), "ACTIVO");
        insertTenant(tActive2, "sch2-" + tActive2.toString().substring(0, 6), "ACTIVO");
        insertTenant(tInactive, "schi-" + tInactive.toString().substring(0, 6), "SUSPENDIDO");

        insertBranch(br1Active, tActive1, "Sede Activa 1", "America/Lima", true);
        insertBranch(br1Inactive, tActive1, "Sede Inactiva 1", "America/Lima", false);
        insertBranch(br2Active, tActive2, "Sede Activa 2", "UTC", true);
        insertBranch(brInactTenant, tInactive, "Sede Clinica Inactiva", "UTC", true);

        insertUser(tActive1, u1, br1Active, "u1-" + u1.toString().substring(0, 6) + "@petcare.test");
        insertUser(tActive2, u2, br2Active, "u2-" + u2.toString().substring(0, 6) + "@petcare.test");
        insertUser(tInactive, uInact, brInactTenant, "ui-" + uInact.toString().substring(0, 6) + "@petcare.test");

        UUID p1 = insertPatient(tActive1, insertOwner(tActive1), "Luna");
        UUID p2 = insertPatient(tActive2, insertOwner(tActive2), "Milo");
        UUID pInact = insertPatient(tInactive, insertOwner(tInactive), "Rocky");

        LocalDate todayLima = LocalDate.now(ZoneId.of("America/Lima"));
        LocalDate todayUtc = LocalDate.now(ZoneId.of("UTC"));

        UUID trActive = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO patient_treatments(id,tenant_id,patient_id,branch_id,treatment_name,origin_type,next_follow_up_date,status,recorded_by,updated_by)
                VALUES(?,?,?,?,'Control activo','DIRECTA_CLINICA',?,'ACTIVO',?,?)
                """, trActive, tActive1, p1, br1Active, todayLima.plusDays(2), u1, u1);

        // Registro en sucursal inactiva (no debe procesarse)
        jdbc.update("""
                INSERT INTO patient_treatments(id,tenant_id,patient_id,branch_id,treatment_name,origin_type,next_follow_up_date,status,recorded_by,updated_by)
                VALUES(?,?,?,?,'Control sede inactiva','DIRECTA_CLINICA',?,'ACTIVO',?,?)
                """, UUID.randomUUID(), tActive1, p1, br1Inactive, todayLima.plusDays(2), u1, u1);

        // Registro en clínica 2 activa
        UUID vac2 = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO patient_vaccinations(id,tenant_id,patient_id,branch_id,recorded_by,updated_by,vaccine_name,administered_at,next_due_date,origin_type,status)
                VALUES(?,?,?,?,?,?,'Triple',now(),?,'DIRECTA_CLINICA','ADMINISTRADA')
                """, vac2, tActive2, p2, br2Active, u2, u2, todayUtc.plusDays(3));

        // Registro en clínica inactiva (no debe procesarse)
        jdbc.update("""
                INSERT INTO patient_vaccinations(id,tenant_id,patient_id,branch_id,recorded_by,updated_by,vaccine_name,administered_at,next_due_date,origin_type,status)
                VALUES(?,?,?,?,?,?,'Rabia',now(),?,'DIRECTA_CLINICA','ADMINISTRADA')
                """, UUID.randomUUID(), tInactive, pInact, brInactTenant, uInact, uInact, todayUtc.plusDays(1));

        // 1. Fallo en tActive1 no impide procesar tActive2
        doThrow(new RuntimeException("Fallo simulado en clínica 1"))
                .when(notificationsSpy).syncTenantFromScheduler(eq(tActive1));

        scheduler.runScheduledSync();

        Integer t1CountAfterError = jdbc.queryForObject(
                "SELECT count(*) FROM internal_reminder_jobs WHERE tenant_id = ?", Integer.class, tActive1);
        Integer t2CountAfterFirstRun = jdbc.queryForObject(
                "SELECT count(*) FROM internal_reminder_jobs WHERE tenant_id = ?", Integer.class, tActive2);
        Integer tInactCount = jdbc.queryForObject(
                "SELECT count(*) FROM internal_reminder_jobs WHERE tenant_id = ?", Integer.class, tInactive);

        assertThat(t1CountAfterError).isZero();
        assertThat(t2CountAfterFirstRun).isEqualTo(1);
        assertThat(tInactCount).isZero();

        // Verificar auditoría de sistema (actor_user_id IS NULL, trigger=SCHEDULER)
        Map<String, Object> auditRow = jdbc.queryForMap("""
                SELECT actor_user_id, new_data::text AS new_data_text
                FROM audit_entries
                WHERE tenant_id = ? AND action = 'INTERNAL_REMINDER_SYNC'
                ORDER BY occurred_at DESC LIMIT 1
                """, tActive2);
        assertThat(auditRow.get("actor_user_id")).isNull();
        assertThat(String.valueOf(auditRow.get("new_data_text"))).contains("SCHEDULER");

        // 2. Restaurar spy y probar concurrencia entre ejecución automática y manual sobre tActive1
        reset(notificationsSpy);
        var pool = Executors.newFixedThreadPool(2);
        Callable<Boolean> autoTask = () -> { scheduler.runScheduledSync(); return true; };
        Callable<Integer> manualTask = () -> mvc.perform(post("/api/v1/notifications/internal/sync")
                        .with(authentication(auth(tActive1, br1Active, u1, "NOTIFICATION_MANAGE"))))
                .andReturn().getResponse().getStatus();

        Future<Boolean> fAuto = pool.submit(autoTask);
        Future<Integer> fManual = pool.submit(manualTask);
        assertThat(fAuto.get()).isTrue();
        assertThat(fManual.get()).isEqualTo(200);
        pool.shutdown();

        Integer t1ActiveReminders = jdbc.queryForObject(
                "SELECT count(*) FROM internal_reminder_jobs WHERE tenant_id = ? AND status IN ('PENDIENTE', 'VENCIDO')",
                Integer.class, tActive1);
        assertThat(t1ActiveReminders).isEqualTo(1); // Solo sucursal activa, sin duplicados

        // 3. Aviso ATENDIDO no vuelve a quedar pendiente en el siguiente ciclo
        UUID remId = jdbc.queryForObject(
                "SELECT id FROM internal_reminder_jobs WHERE tenant_id = ? AND source_id = ?",
                UUID.class, tActive1, trActive);
        mvc.perform(post("/api/v1/notifications/internal/{id}/acknowledge", remId)
                        .with(authentication(auth(tActive1, br1Active, u1, "NOTIFICATION_MANAGE"))))
                .andExpect(status().isOk());

        scheduler.runScheduledSync();

        String ackStatus = jdbc.queryForObject(
                "SELECT status FROM internal_reminder_jobs WHERE tenant_id = ? AND id = ?",
                String.class, tActive1, remId);
        assertThat(ackStatus).isEqualTo("ATENDIDO");

        // 4. Reprogramación automática sin pulsar "Sincronizar" en tActive2
        jdbc.update("UPDATE patient_vaccinations SET next_due_date = ? WHERE tenant_id = ? AND id = ?",
                todayUtc.plusDays(9), tActive2, vac2);
        scheduler.runScheduledSync();

        String oldVacStatus = jdbc.queryForObject(
                "SELECT status FROM internal_reminder_jobs WHERE tenant_id = ? AND source_id = ? AND due_date = ?",
                String.class, tActive2, vac2, todayUtc.plusDays(3));
        String newVacStatus = jdbc.queryForObject(
                "SELECT status FROM internal_reminder_jobs WHERE tenant_id = ? AND source_id = ? AND due_date = ?",
                String.class, tActive2, vac2, todayUtc.plusDays(9));
        assertThat(oldVacStatus).isEqualTo("ANULADO");
        assertThat(newVacStatus).isEqualTo("PENDIENTE");
    }

    private void insertTenant(UUID id, String slug, String status) {
        jdbc.update("INSERT INTO tenants(id,name,slug,plan,status,created_at) VALUES(?,?,?,'STARTER',?,now())",
                id, "Clinica " + slug, slug, status);
    }

    private void insertBranch(UUID id, UUID tenantId, String name, String tz, boolean active) {
        jdbc.update("INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,?,?,now())",
                id, tenantId, name, tz, active);
    }

    private void insertUser(UUID t, UUID u, UUID br, String email) {
        jdbc.update("INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at) VALUES(?,?,?,?,?,?,'ACTIVO',now())",
                u, t, "Vet", "Sch", email, "$2a$10$dummyhashvalue12345678901234567890123456");
        jdbc.update("INSERT INTO user_branches(tenant_id,user_id,branch_id,primary_branch,assigned_at) VALUES(?,?,?,true,now())", t, u, br);
    }

    private UUID insertOwner(UUID t) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO owners(id,tenant_id,first_name,last_name,phone,notifications_accepted,created_at) VALUES(?,?,?,?,?,false,now())",
                id, t, "Tutor", "Sch", "+51999" + id.toString().substring(0, 6));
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
