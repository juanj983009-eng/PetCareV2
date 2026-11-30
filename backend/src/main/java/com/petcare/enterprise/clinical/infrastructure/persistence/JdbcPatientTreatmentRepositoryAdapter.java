package com.petcare.enterprise.clinical.infrastructure.persistence;

import com.petcare.enterprise.clinical.application.PatientTreatmentRepository;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.LinkedDiagnosisResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.LinkedPrescriptionItemResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.LinkedPrescriptionResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentCorrectionResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentDetailResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentFollowUpResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentPageResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentSummary;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.UpcomingControlPageResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.UpcomingControlSummary;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.sql.Types;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class JdbcPatientTreatmentRepositoryAdapter implements PatientTreatmentRepository {

    private final NamedParameterJdbcTemplate jdbc;

    JdbcPatientTreatmentRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = Objects.requireNonNull(jdbc, "jdbc is required");
    }

    @Override
    public TreatmentPageResult findByPatient(
            UUID tenantId, UUID patientId, String status, String originType, int page, int size) {
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), 100);
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("patientId", patientId)
                .addValue("status", status, Types.VARCHAR)
                .addValue("originType", originType, Types.VARCHAR)
                .addValue("limit", safeSize)
                .addValue("offset", (long) safePage * safeSize);

        var counts = jdbc.queryForObject("""
                SELECT
                    COUNT(*) FILTER (WHERE (:status IS NULL OR status = :status)
                                       AND (:originType IS NULL OR origin_type = :originType)) AS filtered_total,
                    COUNT(*) FILTER (WHERE status = 'PLANIFICADO') AS planned_count,
                    COUNT(*) FILTER (WHERE status = 'ACTIVO') AS active_count,
                    COUNT(*) FILTER (WHERE status = 'SUSPENDIDO') AS suspended_count,
                    COUNT(*) FILTER (WHERE status = 'FINALIZADO') AS completed_count,
                    COUNT(*) FILTER (WHERE status = 'CANCELADO') AS cancelled_count,
                    COUNT(*) FILTER (WHERE next_follow_up_date IS NOT NULL
                                       AND status IN ('PLANIFICADO', 'ACTIVO', 'SUSPENDIDO')) AS upcoming_count
                FROM patient_treatments
                WHERE tenant_id = :tenantId AND patient_id = :patientId
                """, params, (rs, rowNum) -> new long[] {
                rs.getLong("filtered_total"),
                rs.getLong("planned_count"),
                rs.getLong("active_count"),
                rs.getLong("suspended_count"),
                rs.getLong("completed_count"),
                rs.getLong("cancelled_count"),
                rs.getLong("upcoming_count")
        });

        long total = counts != null ? counts[0] : 0L;
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / safeSize);

        List<TreatmentSummary> items = total == 0 ? List.of() : jdbc.query("""
                SELECT
                    t.id, t.patient_id, t.branch_id, b.name AS branch_name,
                    t.consultation_id, t.procedure_id, proc.procedure_name,
                    t.next_control_appointment_id, appt.starts_at AS next_control_appointment_at,
                    t.responsible_veterinarian_id,
                    NULLIF(btrim(CONCAT(COALESCE(vet.first_name, ''), ' ', COALESCE(vet.last_name, ''))), '') AS vet_name,
                    t.treatment_name, t.clinical_objective, t.description,
                    t.origin_type, t.external_source,
                    t.start_date, t.expected_end_date, t.actual_end_date, t.next_follow_up_date,
                    t.status, t.status_reason, t.version, t.created_at, t.updated_at,
                    (SELECT COUNT(*) FROM patient_treatment_prescriptions tp
                     WHERE tp.tenant_id = t.tenant_id AND tp.treatment_id = t.id) AS presc_count,
                    (SELECT COUNT(*) FROM patient_treatment_diagnoses td
                     WHERE td.tenant_id = t.tenant_id AND td.treatment_id = t.id) AS diag_count,
                    (SELECT COUNT(*) FROM patient_treatment_follow_ups tf
                     WHERE tf.tenant_id = t.tenant_id AND tf.treatment_id = t.id) AS follow_up_count
                FROM patient_treatments t
                JOIN branches b ON b.tenant_id = t.tenant_id AND b.id = t.branch_id
                LEFT JOIN patient_procedures proc ON proc.tenant_id = t.tenant_id AND proc.id = t.procedure_id
                LEFT JOIN appointments appt ON appt.tenant_id = t.tenant_id AND appt.id = t.next_control_appointment_id
                LEFT JOIN users vet ON vet.tenant_id = t.tenant_id AND vet.id = t.responsible_veterinarian_id
                WHERE t.tenant_id = :tenantId
                  AND t.patient_id = :patientId
                  AND (:status IS NULL OR t.status = :status)
                  AND (:originType IS NULL OR t.origin_type = :originType)
                ORDER BY COALESCE(t.start_date, (t.created_at AT TIME ZONE 'UTC')::date) DESC, t.created_at DESC, t.id ASC
                LIMIT :limit OFFSET :offset
                """, params, (rs, rowNum) -> mapSummary(rs));

        return new TreatmentPageResult(
                items,
                safePage,
                safeSize,
                total,
                totalPages,
                counts != null ? counts[1] : 0L,
                counts != null ? counts[2] : 0L,
                counts != null ? counts[3] : 0L,
                counts != null ? counts[4] : 0L,
                counts != null ? counts[5] : 0L,
                counts != null ? counts[6] : 0L);
    }

    @Override
    public Optional<TreatmentDetailResult> findDetailById(UUID tenantId, UUID patientId, UUID treatmentId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("patientId", patientId)
                .addValue("treatmentId", treatmentId);

        List<TreatmentDetailResult> rows = jdbc.query("""
                SELECT
                    t.id, t.patient_id, t.branch_id, b.name AS branch_name,
                    t.consultation_id, t.procedure_id, proc.procedure_name,
                    t.next_control_appointment_id, appt.starts_at AS next_control_appointment_at,
                    t.responsible_veterinarian_id,
                    NULLIF(btrim(CONCAT(COALESCE(vet.first_name, ''), ' ', COALESCE(vet.last_name, ''))), '') AS vet_name,
                    t.treatment_name, t.clinical_objective, t.description,
                    t.origin_type, t.external_source,
                    t.start_date, t.expected_end_date, t.actual_end_date, t.next_follow_up_date,
                    t.status, t.status_reason,
                    t.started_at, t.suspended_at, t.completed_at, t.cancelled_at,
                    t.version, t.created_at, t.updated_at
                FROM patient_treatments t
                JOIN branches b ON b.tenant_id = t.tenant_id AND b.id = t.branch_id
                LEFT JOIN patient_procedures proc ON proc.tenant_id = t.tenant_id AND proc.id = t.procedure_id
                LEFT JOIN appointments appt ON appt.tenant_id = t.tenant_id AND appt.id = t.next_control_appointment_id
                LEFT JOIN users vet ON vet.tenant_id = t.tenant_id AND vet.id = t.responsible_veterinarian_id
                WHERE t.tenant_id = :tenantId AND t.patient_id = :patientId AND t.id = :treatmentId
                """, params, (rs, rowNum) -> new TreatmentDetailResult(
                rs.getObject("id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getString("branch_name"),
                rs.getObject("consultation_id", UUID.class),
                rs.getObject("procedure_id", UUID.class),
                rs.getString("procedure_name"),
                rs.getObject("next_control_appointment_id", UUID.class),
                toInstant(rs.getTimestamp("next_control_appointment_at")),
                rs.getObject("responsible_veterinarian_id", UUID.class),
                rs.getString("vet_name"),
                rs.getString("treatment_name"),
                rs.getString("clinical_objective"),
                rs.getString("description"),
                rs.getString("origin_type"),
                rs.getString("external_source"),
                toLocalDate(rs.getDate("start_date")),
                toLocalDate(rs.getDate("expected_end_date")),
                toLocalDate(rs.getDate("actual_end_date")),
                toLocalDate(rs.getDate("next_follow_up_date")),
                rs.getString("status"),
                rs.getString("status_reason"),
                toInstant(rs.getTimestamp("started_at")),
                toInstant(rs.getTimestamp("suspended_at")),
                toInstant(rs.getTimestamp("completed_at")),
                toInstant(rs.getTimestamp("cancelled_at")),
                rs.getInt("version"),
                toInstant(rs.getTimestamp("created_at")),
                toInstant(rs.getTimestamp("updated_at")),
                List.of(),
                List.of(),
                List.of(),
                List.of()));

        if (rows.isEmpty()) {
            return Optional.empty();
        }
        var base = rows.get(0);
        return Optional.of(new TreatmentDetailResult(
                base.id(), base.patientId(), base.branchId(), base.branchName(),
                base.consultationId(), base.procedureId(), base.procedureName(),
                base.nextControlAppointmentId(), base.nextControlAppointmentAt(),
                base.responsibleVeterinarianId(), base.responsibleVeterinarianName(),
                base.treatmentName(), base.clinicalObjective(), base.description(),
                base.originType(), base.externalSource(),
                base.startDate(), base.expectedEndDate(), base.actualEndDate(), base.nextFollowUpDate(),
                base.status(), base.statusReason(),
                base.startedAt(), base.suspendedAt(), base.completedAt(), base.cancelledAt(),
                base.version(), base.createdAt(), base.updatedAt(),
                findLinkedPrescriptions(tenantId, treatmentId),
                findLinkedDiagnoses(tenantId, treatmentId),
                findFollowUps(tenantId, treatmentId),
                findCorrections(tenantId, treatmentId)));
    }

    @Override
    public Optional<TreatmentRecord> findByIdForUpdate(UUID tenantId, UUID patientId, UUID treatmentId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("patientId", patientId)
                .addValue("treatmentId", treatmentId);

        List<TreatmentRecord> rows = jdbc.query("""
                SELECT id, tenant_id, patient_id, branch_id, consultation_id, procedure_id,
                       next_control_appointment_id, responsible_veterinarian_id,
                       treatment_name, clinical_objective, description, origin_type, external_source,
                       start_date, expected_end_date, actual_end_date, next_follow_up_date,
                       status, status_reason, started_at, suspended_at, completed_at, cancelled_at,
                       version, idempotency_key
                FROM patient_treatments
                WHERE tenant_id = :tenantId AND patient_id = :patientId AND id = :treatmentId
                FOR UPDATE
                """, params, (rs, rowNum) -> new TreatmentRecord(
                rs.getObject("id", UUID.class),
                rs.getObject("tenant_id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getObject("consultation_id", UUID.class),
                rs.getObject("procedure_id", UUID.class),
                rs.getObject("next_control_appointment_id", UUID.class),
                rs.getObject("responsible_veterinarian_id", UUID.class),
                rs.getString("treatment_name"),
                rs.getString("clinical_objective"),
                rs.getString("description"),
                rs.getString("origin_type"),
                rs.getString("external_source"),
                toLocalDate(rs.getDate("start_date")),
                toLocalDate(rs.getDate("expected_end_date")),
                toLocalDate(rs.getDate("actual_end_date")),
                toLocalDate(rs.getDate("next_follow_up_date")),
                rs.getString("status"),
                rs.getString("status_reason"),
                toInstant(rs.getTimestamp("started_at")),
                toInstant(rs.getTimestamp("suspended_at")),
                toInstant(rs.getTimestamp("completed_at")),
                toInstant(rs.getTimestamp("cancelled_at")),
                rs.getInt("version"),
                rs.getString("idempotency_key")));
        return rows.stream().findFirst();
    }

    @Override
    public Optional<TreatmentDetailResult> findByIdempotencyKey(UUID tenantId, String idempotencyKey) {
        if (idempotencyKey == null || idempotencyKey.isBlank()) {
            return Optional.empty();
        }
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("idempotencyKey", idempotencyKey);
        List<Map<String, Object>> rows = jdbc.queryForList("""
                SELECT id, patient_id
                FROM patient_treatments
                WHERE tenant_id = :tenantId AND idempotency_key = :idempotencyKey
                """, params);
        if (rows.isEmpty()) {
            return Optional.empty();
        }
        UUID id = (UUID) rows.get(0).get("id");
        UUID patientId = (UUID) rows.get(0).get("patient_id");
        return findDetailById(tenantId, patientId, id);
    }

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
                      AND ub.branch_id = t.branch_id
                )
            )
            """;

    @Override
    public List<UpcomingControlSummary> findUpcomingControlsByPatient(UUID tenantId, UUID actorUserId, UUID patientId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("actorUserId", actorUserId)
                .addValue("patientId", patientId);
        return jdbc.query("""
                SELECT t.id AS treatment_id, t.patient_id, p.name AS patient_name,
                       t.branch_id, b.name AS branch_name, t.treatment_name, t.status,
                       t.next_follow_up_date, t.next_control_appointment_id,
                       appt.starts_at AS next_control_appointment_at,
                       t.responsible_veterinarian_id,
                       NULLIF(btrim(CONCAT(COALESCE(vet.first_name, ''), ' ', COALESCE(vet.last_name, ''))), '') AS vet_name
                FROM patient_treatments t
                JOIN patients p ON p.tenant_id = t.tenant_id AND p.id = t.patient_id
                JOIN branches b ON b.tenant_id = t.tenant_id AND b.id = t.branch_id
                LEFT JOIN appointments appt ON appt.tenant_id = t.tenant_id AND appt.id = t.next_control_appointment_id
                LEFT JOIN users vet ON vet.tenant_id = t.tenant_id AND vet.id = t.responsible_veterinarian_id
                WHERE t.tenant_id = :tenantId
                  AND t.patient_id = :patientId
                  AND t.next_follow_up_date IS NOT NULL
                  AND t.status IN ('PLANIFICADO', 'ACTIVO', 'SUSPENDIDO')
                  AND """ + BRANCH_ACCESS_PREDICATE + """
                ORDER BY t.next_follow_up_date ASC, t.created_at ASC
                """, params, (rs, rowNum) -> mapUpcomingControl(rs));
    }

    @Override
    public UpcomingControlPageResult findUpcomingControls(
            UUID tenantId, UUID actorUserId, UUID branchId, LocalDate from, LocalDate to, int page, int size) {
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), 100);
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("actorUserId", actorUserId)
                .addValue("branchId", branchId, Types.OTHER)
                .addValue("fromDate", from != null ? Date.valueOf(from) : null, Types.DATE)
                .addValue("toDate", to != null ? Date.valueOf(to) : null, Types.DATE)
                .addValue("limit", safeSize)
                .addValue("offset", (long) safePage * safeSize);

        Long totalObj = jdbc.queryForObject("""
                SELECT COUNT(*)
                FROM patient_treatments t
                WHERE t.tenant_id = :tenantId
                  AND t.next_follow_up_date IS NOT NULL
                  AND t.status IN ('PLANIFICADO', 'ACTIVO', 'SUSPENDIDO')
                  AND (CAST(:branchId AS uuid) IS NULL OR t.branch_id = CAST(:branchId AS uuid))
                  AND (CAST(:fromDate AS date) IS NULL OR t.next_follow_up_date >= CAST(:fromDate AS date))
                  AND (CAST(:toDate AS date) IS NULL OR t.next_follow_up_date <= CAST(:toDate AS date))
                  AND """ + BRANCH_ACCESS_PREDICATE, params, Long.class);
        long total = totalObj != null ? totalObj : 0L;
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / safeSize);

        List<UpcomingControlSummary> items = total == 0 ? List.of() : jdbc.query("""
                SELECT t.id AS treatment_id, t.patient_id, p.name AS patient_name,
                       t.branch_id, b.name AS branch_name, t.treatment_name, t.status,
                       t.next_follow_up_date, t.next_control_appointment_id,
                       appt.starts_at AS next_control_appointment_at,
                       t.responsible_veterinarian_id,
                       NULLIF(btrim(CONCAT(COALESCE(vet.first_name, ''), ' ', COALESCE(vet.last_name, ''))), '') AS vet_name
                FROM patient_treatments t
                JOIN patients p ON p.tenant_id = t.tenant_id AND p.id = t.patient_id
                JOIN branches b ON b.tenant_id = t.tenant_id AND b.id = t.branch_id
                LEFT JOIN appointments appt ON appt.tenant_id = t.tenant_id AND appt.id = t.next_control_appointment_id
                LEFT JOIN users vet ON vet.tenant_id = t.tenant_id AND vet.id = t.responsible_veterinarian_id
                WHERE t.tenant_id = :tenantId
                  AND t.next_follow_up_date IS NOT NULL
                  AND t.status IN ('PLANIFICADO', 'ACTIVO', 'SUSPENDIDO')
                  AND (CAST(:branchId AS uuid) IS NULL OR t.branch_id = CAST(:branchId AS uuid))
                  AND (CAST(:fromDate AS date) IS NULL OR t.next_follow_up_date >= CAST(:fromDate AS date))
                  AND (CAST(:toDate AS date) IS NULL OR t.next_follow_up_date <= CAST(:toDate AS date))
                  AND """ + BRANCH_ACCESS_PREDICATE + """
                ORDER BY t.next_follow_up_date ASC, t.created_at ASC
                LIMIT :limit OFFSET :offset
                """, params, (rs, rowNum) -> mapUpcomingControl(rs));

        return new UpcomingControlPageResult(items, safePage, safeSize, total, totalPages);
    }

    @Override
    public boolean insertTreatmentIdempotent(NewTreatmentRecord r) {
        var params = new MapSqlParameterSource()
                .addValue("id", r.id())
                .addValue("tenantId", r.tenantId())
                .addValue("patientId", r.patientId())
                .addValue("branchId", r.branchId())
                .addValue("consultationId", r.consultationId(), Types.OTHER)
                .addValue("procedureId", r.procedureId(), Types.OTHER)
                .addValue("nextControlAppointmentId", r.nextControlAppointmentId(), Types.OTHER)
                .addValue("responsibleVeterinarianId", r.responsibleVeterinarianId(), Types.OTHER)
                .addValue("treatmentName", r.treatmentName())
                .addValue("clinicalObjective", r.clinicalObjective(), Types.VARCHAR)
                .addValue("description", r.description(), Types.VARCHAR)
                .addValue("originType", r.originType())
                .addValue("externalSource", r.externalSource(), Types.VARCHAR)
                .addValue("startDate", r.startDate() != null ? Date.valueOf(r.startDate()) : null, Types.DATE)
                .addValue("expectedEndDate", r.expectedEndDate() != null ? Date.valueOf(r.expectedEndDate()) : null, Types.DATE)
                .addValue("actualEndDate", r.actualEndDate() != null ? Date.valueOf(r.actualEndDate()) : null, Types.DATE)
                .addValue("nextFollowUpDate", r.nextFollowUpDate() != null ? Date.valueOf(r.nextFollowUpDate()) : null, Types.DATE)
                .addValue("status", r.status())
                .addValue("startedAt", toTimestamp(r.startedAt()), Types.TIMESTAMP)
                .addValue("startedBy", r.startedBy(), Types.OTHER)
                .addValue("completedAt", toTimestamp(r.completedAt()), Types.TIMESTAMP)
                .addValue("completedBy", r.completedBy(), Types.OTHER)
                .addValue("recordedBy", r.recordedBy())
                .addValue("updatedBy", r.updatedBy())
                .addValue("idempotencyKey", r.idempotencyKey(), Types.VARCHAR)
                .addValue("now", Timestamp.from(r.now()));

        int rows = jdbc.update("""
                INSERT INTO patient_treatments (
                    id, tenant_id, patient_id, branch_id, consultation_id, procedure_id,
                    next_control_appointment_id, responsible_veterinarian_id,
                    treatment_name, clinical_objective, description, origin_type, external_source,
                    start_date, expected_end_date, actual_end_date, next_follow_up_date,
                    status, started_at, started_by, completed_at, completed_by,
                    recorded_by, updated_by, idempotency_key, version, created_at, updated_at
                ) VALUES (
                    :id, :tenantId, :patientId, :branchId, :consultationId, :procedureId,
                    :nextControlAppointmentId, :responsibleVeterinarianId,
                    :treatmentName, :clinicalObjective, :description, :originType, :externalSource,
                    :startDate, :expectedEndDate, :actualEndDate, :nextFollowUpDate,
                    :status, :startedAt, :startedBy, :completedAt, :completedBy,
                    :recordedBy, :updatedBy, :idempotencyKey, 0, :now, :now
                )
                ON CONFLICT (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
                """, params);
        return rows > 0;
    }

    @Override
    public boolean updateTreatment(UpdateTreatmentRecord r) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", r.tenantId())
                .addValue("treatmentId", r.treatmentId())
                .addValue("responsibleVeterinarianId", r.responsibleVeterinarianId(), Types.OTHER)
                .addValue("procedureId", r.procedureId(), Types.OTHER)
                .addValue("nextControlAppointmentId", r.nextControlAppointmentId(), Types.OTHER)
                .addValue("treatmentName", r.treatmentName())
                .addValue("clinicalObjective", r.clinicalObjective(), Types.VARCHAR)
                .addValue("description", r.description(), Types.VARCHAR)
                .addValue("externalSource", r.externalSource(), Types.VARCHAR)
                .addValue("startDate", r.startDate() != null ? Date.valueOf(r.startDate()) : null, Types.DATE)
                .addValue("expectedEndDate", r.expectedEndDate() != null ? Date.valueOf(r.expectedEndDate()) : null, Types.DATE)
                .addValue("nextFollowUpDate", r.nextFollowUpDate() != null ? Date.valueOf(r.nextFollowUpDate()) : null, Types.DATE)
                .addValue("updatedBy", r.updatedBy())
                .addValue("updatedAt", Timestamp.from(r.updatedAt()))
                .addValue("expectedVersion", r.expectedVersion(), Types.INTEGER);

        int updated = jdbc.update("""
                UPDATE patient_treatments
                SET responsible_veterinarian_id = :responsibleVeterinarianId,
                    procedure_id = :procedureId,
                    next_control_appointment_id = :nextControlAppointmentId,
                    treatment_name = :treatmentName,
                    clinical_objective = :clinicalObjective,
                    description = :description,
                    external_source = :externalSource,
                    start_date = :startDate,
                    expected_end_date = :expectedEndDate,
                    next_follow_up_date = :nextFollowUpDate,
                    updated_by = :updatedBy,
                    updated_at = :updatedAt,
                    version = version + 1
                WHERE tenant_id = :tenantId
                  AND id = :treatmentId
                  AND (:expectedVersion IS NULL OR version = :expectedVersion)
                """, params);
        return updated > 0;
    }

    @Override
    public void updateFollowUpDateAndAppointment(
            UUID tenantId,
            UUID treatmentId,
            LocalDate nextFollowUpDate,
            UUID nextControlAppointmentId,
            UUID updatedBy,
            Instant updatedAt) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("treatmentId", treatmentId)
                .addValue("nextFollowUpDate", nextFollowUpDate != null ? Date.valueOf(nextFollowUpDate) : null, Types.DATE)
                .addValue("nextControlAppointmentId", nextControlAppointmentId, Types.OTHER)
                .addValue("updatedBy", updatedBy)
                .addValue("updatedAt", Timestamp.from(updatedAt));
        jdbc.update("""
                UPDATE patient_treatments
                SET next_follow_up_date = :nextFollowUpDate,
                    next_control_appointment_id = :nextControlAppointmentId,
                    updated_by = :updatedBy,
                    updated_at = :updatedAt,
                    version = version + 1
                WHERE tenant_id = :tenantId AND id = :treatmentId
                """, params);
    }

    @Override
    public boolean transitionStatus(StatusTransitionRecord r) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", r.tenantId())
                .addValue("treatmentId", r.treatmentId())
                .addValue("newStatus", r.newStatus())
                .addValue("statusReason", r.statusReason(), Types.VARCHAR)
                .addValue("actualEndDate", r.actualEndDate() != null ? Date.valueOf(r.actualEndDate()) : null, Types.DATE)
                .addValue("startedAt", toTimestamp(r.startedAt()), Types.TIMESTAMP)
                .addValue("startedBy", r.startedBy(), Types.OTHER)
                .addValue("suspendedAt", toTimestamp(r.suspendedAt()), Types.TIMESTAMP)
                .addValue("suspendedBy", r.suspendedBy(), Types.OTHER)
                .addValue("completedAt", toTimestamp(r.completedAt()), Types.TIMESTAMP)
                .addValue("completedBy", r.completedBy(), Types.OTHER)
                .addValue("cancelledAt", toTimestamp(r.cancelledAt()), Types.TIMESTAMP)
                .addValue("cancelledBy", r.cancelledBy(), Types.OTHER)
                .addValue("updatedBy", r.updatedBy())
                .addValue("updatedAt", Timestamp.from(r.updatedAt()))
                .addValue("expectedVersion", r.expectedVersion(), Types.INTEGER);

        int updated = jdbc.update("""
                UPDATE patient_treatments
                SET status = :newStatus,
                    status_reason = :statusReason,
                    actual_end_date = :actualEndDate,
                    started_at = COALESCE(:startedAt, started_at),
                    started_by = COALESCE(:startedBy, started_by),
                    suspended_at = COALESCE(:suspendedAt, suspended_at),
                    suspended_by = COALESCE(:suspendedBy, suspended_by),
                    completed_at = COALESCE(:completedAt, completed_at),
                    completed_by = COALESCE(:completedBy, completed_by),
                    cancelled_at = COALESCE(:cancelledAt, cancelled_at),
                    cancelled_by = COALESCE(:cancelledBy, cancelled_by),
                    updated_by = :updatedBy,
                    updated_at = :updatedAt,
                    version = version + 1
                WHERE tenant_id = :tenantId
                  AND id = :treatmentId
                  AND (:expectedVersion IS NULL OR version = :expectedVersion)
                """, params);
        return updated > 0;
    }

    @Override
    public boolean applyCorrection(CorrectionUpdateRecord r) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", r.tenantId())
                .addValue("treatmentId", r.treatmentId())
                .addValue("treatmentName", r.treatmentName())
                .addValue("clinicalObjective", r.clinicalObjective(), Types.VARCHAR)
                .addValue("description", r.description(), Types.VARCHAR)
                .addValue("startDate", r.startDate() != null ? Date.valueOf(r.startDate()) : null, Types.DATE)
                .addValue("expectedEndDate", r.expectedEndDate() != null ? Date.valueOf(r.expectedEndDate()) : null, Types.DATE)
                .addValue("actualEndDate", r.actualEndDate() != null ? Date.valueOf(r.actualEndDate()) : null, Types.DATE)
                .addValue("nextFollowUpDate", r.nextFollowUpDate() != null ? Date.valueOf(r.nextFollowUpDate()) : null, Types.DATE)
                .addValue("updatedBy", r.updatedBy())
                .addValue("updatedAt", Timestamp.from(r.updatedAt()));

        int updated = jdbc.update("""
                UPDATE patient_treatments
                SET treatment_name = :treatmentName,
                    clinical_objective = :clinicalObjective,
                    description = :description,
                    start_date = :startDate,
                    expected_end_date = :expectedEndDate,
                    actual_end_date = :actualEndDate,
                    next_follow_up_date = :nextFollowUpDate,
                    updated_by = :updatedBy,
                    updated_at = :updatedAt,
                    version = version + 1
                WHERE tenant_id = :tenantId AND id = :treatmentId
                """, params);
        return updated > 0;
    }

    @Override
    public void linkPrescription(
            UUID id, UUID tenantId, UUID treatmentId, UUID prescriptionId, UUID linkedBy, String notes, Instant linkedAt) {
        var params = new MapSqlParameterSource()
                .addValue("id", id)
                .addValue("tenantId", tenantId)
                .addValue("treatmentId", treatmentId)
                .addValue("prescriptionId", prescriptionId)
                .addValue("linkedBy", linkedBy)
                .addValue("notes", notes, Types.VARCHAR)
                .addValue("linkedAt", Timestamp.from(linkedAt));
        jdbc.update("""
                INSERT INTO patient_treatment_prescriptions (
                    id, tenant_id, treatment_id, prescription_id, linked_by, linked_at, notes
                ) VALUES (
                    :id, :tenantId, :treatmentId, :prescriptionId, :linkedBy, :linkedAt, :notes
                )
                ON CONFLICT (tenant_id, treatment_id, prescription_id) DO NOTHING
                """, params);
    }

    @Override
    public void replaceDiagnoses(
            UUID tenantId, UUID treatmentId, List<UUID> diagnosisIds, UUID linkedBy, Instant linkedAt) {
        var delParams = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("treatmentId", treatmentId);
        jdbc.update("""
                DELETE FROM patient_treatment_diagnoses
                WHERE tenant_id = :tenantId AND treatment_id = :treatmentId
                """, delParams);
        for (UUID diagnosisId : diagnosisIds) {
            var insParams = new MapSqlParameterSource()
                    .addValue("id", UUID.randomUUID())
                    .addValue("tenantId", tenantId)
                    .addValue("treatmentId", treatmentId)
                    .addValue("diagnosisId", diagnosisId)
                    .addValue("linkedBy", linkedBy)
                    .addValue("linkedAt", Timestamp.from(linkedAt));
            jdbc.update("""
                    INSERT INTO patient_treatment_diagnoses (
                        id, tenant_id, treatment_id, diagnosis_id, linked_by, linked_at
                    ) VALUES (
                        :id, :tenantId, :treatmentId, :diagnosisId, :linkedBy, :linkedAt
                    )
                    ON CONFLICT (tenant_id, treatment_id, diagnosis_id) DO NOTHING
                    """, insParams);
        }
    }

    @Override
    public void insertFollowUp(NewFollowUpRecord r) {
        var params = new MapSqlParameterSource()
                .addValue("id", r.id())
                .addValue("tenantId", r.tenantId())
                .addValue("treatmentId", r.treatmentId())
                .addValue("consultationId", r.consultationId(), Types.OTHER)
                .addValue("responsibleVeterinarianId", r.responsibleVeterinarianId(), Types.OTHER)
                .addValue("followUpAt", Timestamp.from(r.followUpAt()))
                .addValue("evolutionStatus", r.evolutionStatus())
                .addValue("clinicalObservations", r.clinicalObservations())
                .addValue("ownerReportedNotes", r.ownerReportedNotes(), Types.VARCHAR)
                .addValue("reportedCompliance", r.reportedCompliance())
                .addValue("adverseReactions", r.adverseReactions(), Types.VARCHAR)
                .addValue("indicatedChanges", r.indicatedChanges(), Types.VARCHAR)
                .addValue("nextFollowUpDate", r.nextFollowUpDate() != null ? Date.valueOf(r.nextFollowUpDate()) : null, Types.DATE)
                .addValue("recordedBy", r.recordedBy())
                .addValue("createdAt", Timestamp.from(r.createdAt()));
        jdbc.update("""
                INSERT INTO patient_treatment_follow_ups (
                    id, tenant_id, treatment_id, consultation_id, responsible_veterinarian_id,
                    follow_up_at, evolution_status, clinical_observations, owner_reported_notes,
                    reported_compliance, adverse_reactions, indicated_changes, next_follow_up_date,
                    recorded_by, created_at
                ) VALUES (
                    :id, :tenantId, :treatmentId, :consultationId, :responsibleVeterinarianId,
                    :followUpAt, :evolutionStatus, :clinicalObservations, :ownerReportedNotes,
                    :reportedCompliance, :adverseReactions, :indicatedChanges, :nextFollowUpDate,
                    :recordedBy, :createdAt
                )
                """, params);
    }

    @Override
    public void insertCorrection(NewCorrectionRecord r) {
        var params = new MapSqlParameterSource()
                .addValue("id", r.id())
                .addValue("tenantId", r.tenantId())
                .addValue("treatmentId", r.treatmentId())
                .addValue("correctedBy", r.correctedBy())
                .addValue("correctionReason", r.correctionReason())
                .addValue("previousSnapshot", r.previousSnapshot())
                .addValue("newSnapshot", r.newSnapshot())
                .addValue("createdAt", Timestamp.from(r.createdAt()));
        jdbc.update("""
                INSERT INTO patient_treatment_corrections (
                    id, tenant_id, treatment_id, corrected_by, correction_reason,
                    previous_snapshot, new_snapshot, created_at
                ) VALUES (
                    :id, :tenantId, :treatmentId, :correctedBy, :correctionReason,
                    CAST(:previousSnapshot AS jsonb), CAST(:newSnapshot AS jsonb), :createdAt
                )
                """, params);
    }

    @Override
    public Optional<PrescriptionContext> findPrescriptionContext(UUID tenantId, UUID prescriptionId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("prescriptionId", prescriptionId);
        List<PrescriptionContext> rows = jdbc.query("""
                SELECT p.id, p.consultation_id, c.patient_id, c.branch_id, p.status
                FROM prescriptions p
                JOIN consultations c ON c.tenant_id = p.tenant_id AND c.id = p.consultation_id
                WHERE p.tenant_id = :tenantId AND p.id = :prescriptionId
                """, params, (rs, rowNum) -> new PrescriptionContext(
                rs.getObject("id", UUID.class),
                rs.getObject("consultation_id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getString("status")));
        return rows.stream().findFirst();
    }

    @Override
    public Optional<DiagnosisContext> findDiagnosisContext(UUID tenantId, UUID diagnosisId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("diagnosisId", diagnosisId);
        List<DiagnosisContext> rows = jdbc.query("""
                SELECT d.id, d.consultation_id, c.patient_id
                FROM diagnoses d
                JOIN consultations c ON c.tenant_id = d.tenant_id AND c.id = d.consultation_id
                WHERE d.tenant_id = :tenantId AND d.id = :diagnosisId
                """, params, (rs, rowNum) -> new DiagnosisContext(
                rs.getObject("id", UUID.class),
                rs.getObject("consultation_id", UUID.class),
                rs.getObject("patient_id", UUID.class)));
        return rows.stream().findFirst();
    }

    @Override
    public Optional<ProcedureContext> findProcedureContext(UUID tenantId, UUID procedureId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("procedureId", procedureId);
        List<ProcedureContext> rows = jdbc.query("""
                SELECT id, patient_id, branch_id, consultation_id, status
                FROM patient_procedures
                WHERE tenant_id = :tenantId AND id = :procedureId
                """, params, (rs, rowNum) -> new ProcedureContext(
                rs.getObject("id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getObject("consultation_id", UUID.class),
                rs.getString("status")));
        return rows.stream().findFirst();
    }

    @Override
    public boolean isVeterinarianInTenant(UUID tenantId, UUID userId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("userId", userId);
        Integer count = jdbc.queryForObject("""
                SELECT COUNT(*)
                FROM users
                WHERE tenant_id = :tenantId AND id = :userId
                """, params, Integer.class);
        return count != null && count > 0;
    }

    @Override
    public List<LinkedPrescriptionResult> findLinkedPrescriptions(UUID tenantId, UUID treatmentId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("treatmentId", treatmentId);

        record BasePresc(
                UUID linkId,
                UUID prescriptionId,
                UUID consultationId,
                String status,
                Instant issuedAt,
                String prescribedByName,
                String generalInstructions,
                String linkNotes,
                Instant linkedAt) {
        }

        List<BasePresc> baseList = jdbc.query("""
                SELECT tp.id AS link_id, tp.prescription_id, p.consultation_id, p.status,
                       p.issued_at, p.general_instructions, tp.notes AS link_notes, tp.linked_at,
                       NULLIF(btrim(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), '') AS prescribed_by_name
                FROM patient_treatment_prescriptions tp
                JOIN prescriptions p ON p.tenant_id = tp.tenant_id AND p.id = tp.prescription_id
                LEFT JOIN users u ON u.tenant_id = p.tenant_id AND u.id = p.prescribed_by
                WHERE tp.tenant_id = :tenantId AND tp.treatment_id = :treatmentId
                ORDER BY tp.linked_at ASC, tp.id ASC
                """, params, (rs, rowNum) -> new BasePresc(
                rs.getObject("link_id", UUID.class),
                rs.getObject("prescription_id", UUID.class),
                rs.getObject("consultation_id", UUID.class),
                rs.getString("status"),
                toInstant(rs.getTimestamp("issued_at")),
                rs.getString("prescribed_by_name"),
                rs.getString("general_instructions"),
                rs.getString("link_notes"),
                toInstant(rs.getTimestamp("linked_at"))));

        if (baseList.isEmpty()) {
            return List.of();
        }

        List<UUID> prescIds = baseList.stream().map(BasePresc::prescriptionId).toList();
        var itemParams = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("prescriptionIds", prescIds);
        Map<UUID, List<LinkedPrescriptionItemResult>> itemsByPresc = new LinkedHashMap<>();
        jdbc.query("""
                SELECT id, prescription_id, item_order, medication_name, dosage, frequency, duration, route, instructions
                FROM prescription_items
                WHERE tenant_id = :tenantId AND prescription_id IN (:prescriptionIds)
                ORDER BY item_order ASC, id ASC
                """, itemParams, rs -> {
            UUID prescId = rs.getObject("prescription_id", UUID.class);
            itemsByPresc.computeIfAbsent(prescId, k -> new ArrayList<>())
                    .add(new LinkedPrescriptionItemResult(
                            rs.getObject("id", UUID.class),
                            rs.getInt("item_order"),
                            rs.getString("medication_name"),
                            rs.getString("dosage"),
                            rs.getString("frequency"),
                            rs.getString("duration"),
                            rs.getString("route"),
                            rs.getString("instructions")));
        });

        return baseList.stream()
                .map(b -> new LinkedPrescriptionResult(
                        b.linkId(),
                        b.prescriptionId(),
                        b.consultationId(),
                        b.status(),
                        b.issuedAt(),
                        b.prescribedByName(),
                        b.generalInstructions(),
                        b.linkNotes(),
                        b.linkedAt(),
                        itemsByPresc.getOrDefault(b.prescriptionId(), List.of())))
                .toList();
    }

    @Override
    public List<LinkedDiagnosisResult> findLinkedDiagnoses(UUID tenantId, UUID treatmentId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("treatmentId", treatmentId);
        return jdbc.query("""
                SELECT td.id AS link_id, td.diagnosis_id, d.consultation_id,
                       d.code, d.description, d.diagnosis_type, td.linked_at
                FROM patient_treatment_diagnoses td
                JOIN diagnoses d ON d.tenant_id = td.tenant_id AND d.id = td.diagnosis_id
                WHERE td.tenant_id = :tenantId AND td.treatment_id = :treatmentId
                ORDER BY td.linked_at ASC, td.id ASC
                """, params, (rs, rowNum) -> new LinkedDiagnosisResult(
                rs.getObject("link_id", UUID.class),
                rs.getObject("diagnosis_id", UUID.class),
                rs.getObject("consultation_id", UUID.class),
                rs.getString("code"),
                rs.getString("description"),
                rs.getString("diagnosis_type"),
                toInstant(rs.getTimestamp("linked_at"))));
    }

    @Override
    public List<TreatmentFollowUpResult> findFollowUps(UUID tenantId, UUID treatmentId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("treatmentId", treatmentId);
        return jdbc.query("""
                SELECT f.id, f.consultation_id, f.responsible_veterinarian_id,
                       NULLIF(btrim(CONCAT(COALESCE(vet.first_name, ''), ' ', COALESCE(vet.last_name, ''))), '') AS vet_name,
                       f.follow_up_at, f.evolution_status, f.clinical_observations, f.owner_reported_notes,
                       f.reported_compliance, f.adverse_reactions, f.indicated_changes, f.next_follow_up_date,
                       f.recorded_by,
                       NULLIF(btrim(CONCAT(COALESCE(rec.first_name, ''), ' ', COALESCE(rec.last_name, ''))), '') AS rec_name,
                       f.created_at
                FROM patient_treatment_follow_ups f
                LEFT JOIN users vet ON vet.tenant_id = f.tenant_id AND vet.id = f.responsible_veterinarian_id
                LEFT JOIN users rec ON rec.tenant_id = f.tenant_id AND rec.id = f.recorded_by
                WHERE f.tenant_id = :tenantId AND f.treatment_id = :treatmentId
                ORDER BY f.follow_up_at DESC, f.created_at DESC, f.id DESC
                """, params, (rs, rowNum) -> new TreatmentFollowUpResult(
                rs.getObject("id", UUID.class),
                rs.getObject("consultation_id", UUID.class),
                rs.getObject("responsible_veterinarian_id", UUID.class),
                rs.getString("vet_name"),
                toInstant(rs.getTimestamp("follow_up_at")),
                rs.getString("evolution_status"),
                rs.getString("clinical_observations"),
                rs.getString("owner_reported_notes"),
                rs.getString("reported_compliance"),
                rs.getString("adverse_reactions"),
                rs.getString("indicated_changes"),
                toLocalDate(rs.getDate("next_follow_up_date")),
                rs.getObject("recorded_by", UUID.class),
                rs.getString("rec_name"),
                toInstant(rs.getTimestamp("created_at"))));
    }

    @Override
    public List<TreatmentCorrectionResult> findCorrections(UUID tenantId, UUID treatmentId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("treatmentId", treatmentId);
        return jdbc.query("""
                SELECT c.id, c.corrected_by,
                       NULLIF(btrim(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), '') AS corrected_by_name,
                       c.correction_reason, c.previous_snapshot::text AS previous_snapshot,
                       c.new_snapshot::text AS new_snapshot, c.created_at
                FROM patient_treatment_corrections c
                LEFT JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.corrected_by
                WHERE c.tenant_id = :tenantId AND c.treatment_id = :treatmentId
                ORDER BY c.created_at DESC, c.id DESC
                """, params, (rs, rowNum) -> new TreatmentCorrectionResult(
                rs.getObject("id", UUID.class),
                rs.getObject("corrected_by", UUID.class),
                rs.getString("corrected_by_name"),
                rs.getString("correction_reason"),
                rs.getString("previous_snapshot"),
                rs.getString("new_snapshot"),
                toInstant(rs.getTimestamp("created_at"))));
    }

    private static TreatmentSummary mapSummary(ResultSet rs) throws SQLException {
        return new TreatmentSummary(
                rs.getObject("id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getString("branch_name"),
                rs.getObject("consultation_id", UUID.class),
                rs.getObject("procedure_id", UUID.class),
                rs.getString("procedure_name"),
                rs.getObject("next_control_appointment_id", UUID.class),
                toInstant(rs.getTimestamp("next_control_appointment_at")),
                rs.getObject("responsible_veterinarian_id", UUID.class),
                rs.getString("vet_name"),
                rs.getString("treatment_name"),
                rs.getString("clinical_objective"),
                rs.getString("description"),
                rs.getString("origin_type"),
                rs.getString("external_source"),
                toLocalDate(rs.getDate("start_date")),
                toLocalDate(rs.getDate("expected_end_date")),
                toLocalDate(rs.getDate("actual_end_date")),
                toLocalDate(rs.getDate("next_follow_up_date")),
                rs.getString("status"),
                rs.getString("status_reason"),
                rs.getInt("presc_count"),
                rs.getInt("diag_count"),
                rs.getInt("follow_up_count"),
                rs.getInt("version"),
                toInstant(rs.getTimestamp("created_at")),
                toInstant(rs.getTimestamp("updated_at")));
    }

    private static UpcomingControlSummary mapUpcomingControl(ResultSet rs) throws SQLException {
        return new UpcomingControlSummary(
                rs.getObject("treatment_id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getString("patient_name"),
                rs.getObject("branch_id", UUID.class),
                rs.getString("branch_name"),
                rs.getString("treatment_name"),
                rs.getString("status"),
                toLocalDate(rs.getDate("next_follow_up_date")),
                rs.getObject("next_control_appointment_id", UUID.class),
                toInstant(rs.getTimestamp("next_control_appointment_at")),
                rs.getObject("responsible_veterinarian_id", UUID.class),
                rs.getString("vet_name"));
    }

    private static Instant toInstant(Timestamp ts) {
        return ts != null ? ts.toInstant() : null;
    }

    private static Timestamp toTimestamp(Instant instant) {
        return instant != null ? Timestamp.from(instant) : null;
    }

    private static LocalDate toLocalDate(Date date) {
        return date != null ? date.toLocalDate() : null;
    }
}
