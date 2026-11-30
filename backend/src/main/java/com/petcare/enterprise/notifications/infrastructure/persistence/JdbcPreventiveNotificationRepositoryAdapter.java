package com.petcare.enterprise.notifications.infrastructure.persistence;

import com.petcare.enterprise.notifications.application.PreventiveNotificationRepository;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.InternalReminderItem;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.InternalReminderPage;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.OwnerDraftResult;
import com.petcare.enterprise.notifications.domain.PreventiveNotificationDomain.InternalReminderStatus;
import com.petcare.enterprise.notifications.domain.PreventiveNotificationDomain.ReminderSourceType;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class JdbcPreventiveNotificationRepositoryAdapter implements PreventiveNotificationRepository {

    private static final String BRANCH_ACCESS_PREDICATE = """
            (
                EXISTS (
                    SELECT 1
                    FROM user_roles ur
                    JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                    WHERE ur.tenant_id = :tenantId
                      AND ur.user_id = :actorUserId
                      AND upper(r.name) = 'ADMINISTRADOR'
                )
                OR EXISTS (
                    SELECT 1
                    FROM user_branches ub
                    WHERE ub.tenant_id = :tenantId
                      AND ub.user_id = :actorUserId
                      AND ub.branch_id = %s
                )
            )
            """;

    private static final String ACTIVE_SOURCES_UNION = """
            SELECT
                'VACCINATION' AS source_type,
                v.id AS source_id,
                v.branch_id,
                b.name AS branch_name,
                b.time_zone AS branch_time_zone,
                v.patient_id,
                p.name AS patient_name,
                o.notifications_accepted AS owner_notifications_accepted,
                v.next_due_date AS due_date,
                v.appointment_id AS linked_appointment_id,
                a.status AS linked_appointment_status,
                v.vaccine_name AS label
            FROM patient_vaccinations v
            JOIN patients p ON p.tenant_id = v.tenant_id AND p.id = v.patient_id
            JOIN owners o ON o.tenant_id = p.tenant_id AND o.id = p.owner_id
            JOIN branches b ON b.tenant_id = v.tenant_id AND b.id = v.branch_id AND b.active = true
            LEFT JOIN appointments a ON a.tenant_id = v.tenant_id AND a.id = v.appointment_id
            WHERE v.tenant_id = :tenantId
              AND v.status = 'ADMINISTRADA'
              AND v.next_due_date IS NOT NULL

            UNION ALL

            SELECT
                'DEWORMING' AS source_type,
                d.id AS source_id,
                d.branch_id,
                b.name AS branch_name,
                b.time_zone AS branch_time_zone,
                d.patient_id,
                p.name AS patient_name,
                o.notifications_accepted AS owner_notifications_accepted,
                d.next_due_date AS due_date,
                CAST(NULL AS UUID) AS linked_appointment_id,
                CAST(NULL AS VARCHAR) AS linked_appointment_status,
                d.product_name AS label
            FROM patient_dewormings d
            JOIN patients p ON p.tenant_id = d.tenant_id AND p.id = d.patient_id
            JOIN owners o ON o.tenant_id = p.tenant_id AND o.id = p.owner_id
            JOIN branches b ON b.tenant_id = d.tenant_id AND b.id = d.branch_id AND b.active = true
            WHERE d.tenant_id = :tenantId
              AND d.status = 'ADMINISTRADA'
              AND d.next_due_date IS NOT NULL

            UNION ALL

            SELECT
                'TREATMENT_CONTROL' AS source_type,
                t.id AS source_id,
                t.branch_id,
                b.name AS branch_name,
                b.time_zone AS branch_time_zone,
                t.patient_id,
                p.name AS patient_name,
                o.notifications_accepted AS owner_notifications_accepted,
                t.next_follow_up_date AS due_date,
                t.next_control_appointment_id AS linked_appointment_id,
                a.status AS linked_appointment_status,
                t.treatment_name AS label
            FROM patient_treatments t
            JOIN patients p ON p.tenant_id = t.tenant_id AND p.id = t.patient_id
            JOIN owners o ON o.tenant_id = p.tenant_id AND o.id = p.owner_id
            JOIN branches b ON b.tenant_id = t.tenant_id AND b.id = t.branch_id AND b.active = true
            LEFT JOIN appointments a ON a.tenant_id = t.tenant_id AND a.id = t.next_control_appointment_id
            WHERE t.tenant_id = :tenantId
              AND t.status IN ('PLANIFICADO', 'ACTIVO', 'SUSPENDIDO')
              AND t.next_follow_up_date IS NOT NULL
            """;

    private final NamedParameterJdbcTemplate jdbc;

    public JdbcPreventiveNotificationRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = Objects.requireNonNull(jdbc, "jdbc is required");
    }

    @Override
    public List<UUID> findActiveTenantIds() {
        return jdbc.queryForList(
                "SELECT id FROM tenants WHERE status = 'ACTIVO' ORDER BY created_at ASC",
                new MapSqlParameterSource(),
                UUID.class);
    }

    @Override
    public void acquireTenantSyncLock(UUID tenantId) {
        jdbc.query(
                "SELECT pg_advisory_xact_lock(hashtext('petcare_notifications_sync_' || CAST(:tenantId AS TEXT)))",
                new MapSqlParameterSource().addValue("tenantId", tenantId, Types.OTHER),
                rs -> null);
    }

    @Override
    public boolean patientExistsInTenant(UUID tenantId, UUID patientId) {
        Integer count = jdbc.queryForObject(
                "SELECT count(*) FROM patients WHERE tenant_id = :tenantId AND id = :patientId",
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId, Types.OTHER)
                        .addValue("patientId", patientId, Types.OTHER),
                Integer.class);
        return count != null && count > 0;
    }

    @Override
    public boolean isAdministrator(UUID tenantId, UUID userId) {
        Integer count = jdbc.queryForObject(
                """
                SELECT count(*)
                FROM user_roles ur
                JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                WHERE ur.tenant_id = :tenantId
                  AND ur.user_id = :userId
                  AND upper(r.name) = 'ADMINISTRADOR'
                """,
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId, Types.OTHER)
                        .addValue("userId", userId, Types.OTHER),
                Integer.class);
        return count != null && count > 0;
    }

    @Override
    public boolean userHasBranchAccess(UUID tenantId, UUID userId, UUID branchId) {
        Integer count = jdbc.queryForObject(
                "SELECT count(*) FROM user_branches WHERE tenant_id = :tenantId AND user_id = :userId AND branch_id = :branchId",
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId, Types.OTHER)
                        .addValue("userId", userId, Types.OTHER)
                        .addValue("branchId", branchId, Types.OTHER),
                Integer.class);
        return count != null && count > 0;
    }

    @Override
    public List<ActiveControlSource> findActiveSourcesForPatient(UUID tenantId, UUID patientId, UUID actorUserId, boolean isAdmin) {
        String sql = "SELECT * FROM (" + ACTIVE_SOURCES_UNION + ") s WHERE s.patient_id = :patientId "
                + (isAdmin ? "" : " AND " + BRANCH_ACCESS_PREDICATE.formatted("s.branch_id"))
                + " ORDER BY s.due_date ASC";
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId, Types.OTHER)
                .addValue("patientId", patientId, Types.OTHER)
                .addValue("actorUserId", actorUserId, Types.OTHER);
        return jdbc.query(sql, params, this::mapActiveSource);
    }

    @Override
    public List<ActiveControlSource> findActiveSourcesForScope(UUID tenantId, UUID branchId, UUID actorUserId, boolean isAdmin) {
        String sql = "SELECT * FROM (" + ACTIVE_SOURCES_UNION + ") s WHERE (CAST(:branchId AS UUID) IS NULL OR s.branch_id = CAST(:branchId AS UUID)) "
                + (isAdmin ? "" : " AND " + BRANCH_ACCESS_PREDICATE.formatted("s.branch_id"))
                + " ORDER BY s.due_date ASC";
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId, Types.OTHER)
                .addValue("branchId", branchId, Types.OTHER)
                .addValue("actorUserId", actorUserId, Types.OTHER);
        return jdbc.query(sql, params, this::mapActiveSource);
    }

    @Override
    public List<ExistingReminderRow> findNonClosedRemindersForScope(UUID tenantId, UUID branchId, UUID actorUserId, boolean isAdmin) {
        String sql = """
                SELECT r.id, r.branch_id, r.source_type, r.source_id, r.due_date, r.status
                FROM internal_reminder_jobs r
                WHERE r.tenant_id = :tenantId
                  AND r.status IN ('PENDIENTE', 'VENCIDO')
                  AND (CAST(:branchId AS UUID) IS NULL OR r.branch_id = CAST(:branchId AS UUID))
                """
                + (isAdmin ? "" : " AND " + BRANCH_ACCESS_PREDICATE.formatted("r.branch_id"));
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId, Types.OTHER)
                .addValue("branchId", branchId, Types.OTHER)
                .addValue("actorUserId", actorUserId, Types.OTHER);
        return jdbc.query(sql, params, (rs, rowNum) -> new ExistingReminderRow(
                rs.getObject("id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                ReminderSourceType.valueOf(rs.getString("source_type")),
                rs.getObject("source_id", UUID.class),
                rs.getObject("due_date", LocalDate.class),
                rs.getString("status")));
    }

    @Override
    public boolean insertReminderIdempotent(
            UUID tenantId,
            UUID id,
            UUID branchId,
            UUID patientId,
            ReminderSourceType sourceType,
            UUID sourceId,
            LocalDate dueDate,
            String initialStatus,
            UUID linkedAppointmentId,
            String summaryTitle,
            boolean ownerNotificationsAccepted) {
        int rows = jdbc.update("""
                INSERT INTO internal_reminder_jobs (
                    id, tenant_id, branch_id, patient_id, source_type, source_id,
                    due_date, status, linked_appointment_id, summary_title,
                    owner_notifications_accepted, created_at, updated_at
                ) VALUES (
                    :id, :tenantId, :branchId, :patientId, :sourceType, :sourceId,
                    :dueDate, :status, :linkedAppointmentId, :summaryTitle,
                    :ownerNotificationsAccepted, now(), now()
                )
                ON CONFLICT (tenant_id, source_type, source_id, due_date) DO NOTHING
                """,
                new MapSqlParameterSource()
                        .addValue("id", id, Types.OTHER)
                        .addValue("tenantId", tenantId, Types.OTHER)
                        .addValue("branchId", branchId, Types.OTHER)
                        .addValue("patientId", patientId, Types.OTHER)
                        .addValue("sourceType", sourceType.name(), Types.VARCHAR)
                        .addValue("sourceId", sourceId, Types.OTHER)
                        .addValue("dueDate", Date.valueOf(dueDate), Types.DATE)
                        .addValue("status", initialStatus, Types.VARCHAR)
                        .addValue("linkedAppointmentId", linkedAppointmentId, Types.OTHER)
                        .addValue("summaryTitle", summaryTitle, Types.VARCHAR)
                        .addValue("ownerNotificationsAccepted", ownerNotificationsAccepted, Types.BOOLEAN));
        return rows > 0;
    }

    @Override
    public int invalidateReminder(UUID tenantId, UUID reminderId, String reason) {
        return jdbc.update("""
                UPDATE internal_reminder_jobs
                SET status = 'ANULADO',
                    invalidated_reason = :reason,
                    updated_at = now()
                WHERE tenant_id = :tenantId
                  AND id = :reminderId
                  AND status IN ('PENDIENTE', 'VENCIDO')
                """,
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId, Types.OTHER)
                        .addValue("reminderId", reminderId, Types.OTHER)
                        .addValue("reason", reason, Types.VARCHAR));
    }

    @Override
    public int markReminderOverdue(UUID tenantId, UUID reminderId) {
        return jdbc.update("""
                UPDATE internal_reminder_jobs
                SET status = 'VENCIDO',
                    updated_at = now()
                WHERE tenant_id = :tenantId
                  AND id = :reminderId
                  AND status = 'PENDIENTE'
                """,
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId, Types.OTHER)
                        .addValue("reminderId", reminderId, Types.OTHER));
    }

    @Override
    public InternalReminderPage findReminders(UUID tenantId, UUID branchId, String status, UUID actorUserId, boolean isAdmin, int page, int size) {
        String baseWhere = """
                FROM internal_reminder_jobs r
                JOIN branches b ON b.tenant_id = r.tenant_id AND b.id = r.branch_id
                JOIN patients p ON p.tenant_id = r.tenant_id AND p.id = r.patient_id
                WHERE r.tenant_id = :tenantId
                  AND (CAST(:branchId AS UUID) IS NULL OR r.branch_id = CAST(:branchId AS UUID))
                  AND (CAST(:status AS VARCHAR) IS NULL OR r.status = :status)
                """
                + (isAdmin ? "" : " AND " + BRANCH_ACCESS_PREDICATE.formatted("r.branch_id"));

        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId, Types.OTHER)
                .addValue("branchId", branchId, Types.OTHER)
                .addValue("status", status, Types.VARCHAR)
                .addValue("actorUserId", actorUserId, Types.OTHER)
                .addValue("limit", size, Types.INTEGER)
                .addValue("offset", page * size, Types.INTEGER);

        long[] counts = jdbc.queryForObject(
                """
                SELECT
                    count(*) AS total_elements,
                    count(*) FILTER (WHERE r.status = 'PENDIENTE') AS pending_count,
                    count(*) FILTER (WHERE r.status = 'VENCIDO') AS overdue_count
                """ + baseWhere,
                params,
                (rs, rowNum) -> new long[]{
                        rs.getLong("total_elements"),
                        rs.getLong("pending_count"),
                        rs.getLong("overdue_count")
                });
        long total = counts != null ? counts[0] : 0L;
        long pending = counts != null ? counts[1] : 0L;
        long overdue = counts != null ? counts[2] : 0L;

        List<InternalReminderItem> content = total == 0L
                ? List.of()
                : jdbc.query(
                        """
                        SELECT
                            r.id, r.branch_id, b.name AS branch_name, b.time_zone AS branch_time_zone,
                            r.patient_id, p.name AS patient_name,
                            r.source_type, r.source_id, r.due_date, r.status,
                            r.linked_appointment_id, r.summary_title, r.owner_notifications_accepted,
                            r.invalidated_reason, r.acknowledged_by, r.acknowledged_at,
                            r.created_at, r.updated_at
                        """ + baseWhere + " ORDER BY r.due_date ASC, r.created_at ASC LIMIT :limit OFFSET :offset",
                        params,
                        this::mapReminder);
        int totalPages = total == 0L ? 0 : (int) Math.ceil((double) total / size);
        return new InternalReminderPage(content, page, size, total, totalPages, pending, overdue);
    }

    @Override
    public Optional<InternalReminderItem> findReminderById(UUID tenantId, UUID reminderId) {
        List<InternalReminderItem> items = jdbc.query("""
                SELECT
                    r.id, r.branch_id, b.name AS branch_name, b.time_zone AS branch_time_zone,
                    r.patient_id, p.name AS patient_name,
                    r.source_type, r.source_id, r.due_date, r.status,
                    r.linked_appointment_id, r.summary_title, r.owner_notifications_accepted,
                    r.invalidated_reason, r.acknowledged_by, r.acknowledged_at,
                    r.created_at, r.updated_at
                FROM internal_reminder_jobs r
                JOIN branches b ON b.tenant_id = r.tenant_id AND b.id = r.branch_id
                JOIN patients p ON p.tenant_id = r.tenant_id AND p.id = r.patient_id
                WHERE r.tenant_id = :tenantId AND r.id = :reminderId
                """,
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId, Types.OTHER)
                        .addValue("reminderId", reminderId, Types.OTHER),
                this::mapReminder);
        return items.stream().findFirst();
    }

    @Override
    public int acknowledgeReminder(UUID tenantId, UUID reminderId, UUID actorUserId) {
        return jdbc.update("""
                UPDATE internal_reminder_jobs
                SET status = 'ATENDIDO',
                    acknowledged_by = :actorUserId,
                    acknowledged_at = now(),
                    updated_at = now()
                WHERE tenant_id = :tenantId
                  AND id = :reminderId
                  AND status IN ('PENDIENTE', 'VENCIDO')
                """,
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId, Types.OTHER)
                        .addValue("reminderId", reminderId, Types.OTHER)
                        .addValue("actorUserId", actorUserId, Types.OTHER));
    }

    @Override
    public Optional<OwnerConsentInfo> findOwnerConsentForReminder(UUID tenantId, UUID reminderId) {
        List<OwnerConsentInfo> rows = jdbc.query("""
                SELECT p.id AS patient_id, o.id AS owner_id, p.name AS patient_name, o.notifications_accepted
                FROM internal_reminder_jobs r
                JOIN patients p ON p.tenant_id = r.tenant_id AND p.id = r.patient_id
                JOIN owners o ON o.tenant_id = p.tenant_id AND o.id = p.owner_id
                WHERE r.tenant_id = :tenantId AND r.id = :reminderId
                """,
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId, Types.OTHER)
                        .addValue("reminderId", reminderId, Types.OTHER),
                (rs, rowNum) -> new OwnerConsentInfo(
                        rs.getObject("patient_id", UUID.class),
                        rs.getObject("owner_id", UUID.class),
                        rs.getString("patient_name"),
                        rs.getBoolean("notifications_accepted")));
        return rows.stream().findFirst();
    }

    @Override
    public OwnerDraftResult insertOrGetOwnerDraft(UUID tenantId, UUID draftId, UUID reminderId, UUID patientId, UUID ownerId, String preview, UUID preparedBy) {
        jdbc.update("""
                INSERT INTO owner_notification_drafts (
                    id, tenant_id, reminder_id, patient_id, owner_id,
                    status, channel_placeholder, message_preview, prepared_by, created_at
                ) VALUES (
                    :id, :tenantId, :reminderId, :patientId, :ownerId,
                    'PREPARADO_SIN_ENVIO', 'NONE', :preview, :preparedBy, now()
                )
                ON CONFLICT (tenant_id, reminder_id) DO NOTHING
                """,
                new MapSqlParameterSource()
                        .addValue("id", draftId, Types.OTHER)
                        .addValue("tenantId", tenantId, Types.OTHER)
                        .addValue("reminderId", reminderId, Types.OTHER)
                        .addValue("patientId", patientId, Types.OTHER)
                        .addValue("ownerId", ownerId, Types.OTHER)
                        .addValue("preview", preview, Types.VARCHAR)
                        .addValue("preparedBy", preparedBy, Types.OTHER));

        return jdbc.queryForObject("""
                SELECT id, reminder_id, patient_id, owner_id, status, channel_placeholder, message_preview, created_at
                FROM owner_notification_drafts
                WHERE tenant_id = :tenantId AND reminder_id = :reminderId
                """,
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId, Types.OTHER)
                        .addValue("reminderId", reminderId, Types.OTHER),
                (rs, rowNum) -> new OwnerDraftResult(
                        rs.getObject("id", UUID.class),
                        rs.getObject("reminder_id", UUID.class),
                        rs.getObject("patient_id", UUID.class),
                        rs.getObject("owner_id", UUID.class),
                        rs.getString("status"),
                        rs.getString("channel_placeholder"),
                        rs.getString("message_preview"),
                        toInstant(rs.getTimestamp("created_at"))));
    }

    private ActiveControlSource mapActiveSource(ResultSet rs, int rowNum) throws SQLException {
        return new ActiveControlSource(
                ReminderSourceType.valueOf(rs.getString("source_type")),
                rs.getObject("source_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getString("branch_name"),
                rs.getString("branch_time_zone"),
                rs.getObject("patient_id", UUID.class),
                rs.getString("patient_name"),
                rs.getBoolean("owner_notifications_accepted"),
                rs.getObject("due_date", LocalDate.class),
                rs.getObject("linked_appointment_id", UUID.class),
                rs.getString("linked_appointment_status"),
                rs.getString("label"));
    }

    private InternalReminderItem mapReminder(ResultSet rs, int rowNum) throws SQLException {
        return new InternalReminderItem(
                rs.getObject("id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getString("branch_name"),
                rs.getString("branch_time_zone"),
                rs.getObject("patient_id", UUID.class),
                rs.getString("patient_name"),
                ReminderSourceType.valueOf(rs.getString("source_type")),
                rs.getObject("source_id", UUID.class),
                rs.getObject("due_date", LocalDate.class),
                InternalReminderStatus.valueOf(rs.getString("status")),
                rs.getObject("linked_appointment_id", UUID.class),
                rs.getString("summary_title"),
                rs.getBoolean("owner_notifications_accepted"),
                rs.getString("invalidated_reason"),
                rs.getObject("acknowledged_by", UUID.class),
                toInstant(rs.getTimestamp("acknowledged_at")),
                toInstant(rs.getTimestamp("created_at")),
                toInstant(rs.getTimestamp("updated_at")));
    }

    private static Instant toInstant(Timestamp ts) {
        return ts != null ? ts.toInstant() : null;
    }
}
