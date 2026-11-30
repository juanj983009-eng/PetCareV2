package com.petcare.enterprise.clinical.infrastructure.persistence;

import com.petcare.enterprise.clinical.application.PatientProcedureRepository;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.PatientProcedureDetail;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.PatientProcedureSummary;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.ProcedureCorrectionSummary;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.ProcedureFollowUpSummary;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.ProcedureMaterialSummary;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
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
class JdbcPatientProcedureRepositoryAdapter implements PatientProcedureRepository {

    private final NamedParameterJdbcTemplate jdbc;

    JdbcPatientProcedureRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = Objects.requireNonNull(jdbc, "jdbc is required");
    }

    @Override
    public Optional<PatientProcedureDetail> findByIdempotencyKey(UUID tenantId, String idempotencyKey) {
        List<UUID> ids = jdbc.query(
                "SELECT id, patient_id FROM patient_procedures WHERE tenant_id = :tenant_id AND idempotency_key = :key",
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("key", idempotencyKey),
                (rs, rowNum) -> rs.getObject("id", UUID.class));
        if (ids.isEmpty()) {
            return Optional.empty();
        }
        return findDetailByProcedureId(tenantId, ids.get(0), false);
    }

    @Override
    public Optional<PatientProcedureDetail> findDetailById(UUID tenantId, UUID patientId, UUID procedureId) {
        return findDetailByIdInternal(tenantId, patientId, procedureId, false);
    }

    @Override
    public Optional<PatientProcedureDetail> lockAndFindDetailById(UUID tenantId, UUID patientId, UUID procedureId) {
        return findDetailByIdInternal(tenantId, patientId, procedureId, true);
    }

    private Optional<PatientProcedureDetail> findDetailByIdInternal(
            UUID tenantId, UUID patientId, UUID procedureId, boolean forUpdate) {
        String sql = """
                SELECT pp.*, b.name AS branch_name,
                       CONCAT(u.first_name, ' ', u.last_name) AS vet_name
                FROM patient_procedures pp
                JOIN branches b ON b.tenant_id = pp.tenant_id AND b.id = pp.branch_id
                LEFT JOIN users u ON u.tenant_id = pp.tenant_id AND u.id = pp.responsible_veterinarian_id
                WHERE pp.tenant_id = :tenant_id AND pp.patient_id = :patient_id AND pp.id = :id
                """ + (forUpdate ? " FOR UPDATE OF pp" : "");
        List<PatientProcedureDetail> rows = jdbc.query(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenant_id", tenantId)
                        .addValue("patient_id", patientId)
                        .addValue("id", procedureId),
                (rs, rowNum) -> mapDetail(rs, tenantId));
        return rows.stream().findFirst();
    }

    private Optional<PatientProcedureDetail> findDetailByProcedureId(UUID tenantId, UUID procedureId, boolean forUpdate) {
        String sql = """
                SELECT pp.*, b.name AS branch_name,
                       CONCAT(u.first_name, ' ', u.last_name) AS vet_name
                FROM patient_procedures pp
                JOIN branches b ON b.tenant_id = pp.tenant_id AND b.id = pp.branch_id
                LEFT JOIN users u ON u.tenant_id = pp.tenant_id AND u.id = pp.responsible_veterinarian_id
                WHERE pp.tenant_id = :tenant_id AND pp.id = :id
                """ + (forUpdate ? " FOR UPDATE OF pp" : "");
        List<PatientProcedureDetail> rows = jdbc.query(
                sql,
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("id", procedureId),
                (rs, rowNum) -> mapDetail(rs, tenantId));
        return rows.stream().findFirst();
    }

    @Override
    public long countByPatient(UUID tenantId, UUID patientId, String procedureType, String status, String followUpStatus) {
        StringBuilder sql = new StringBuilder("""
                SELECT count(*) FROM patient_procedures
                WHERE tenant_id = :tenant_id AND patient_id = :patient_id
                """);
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenant_id", tenantId)
                .addValue("patient_id", patientId);
        if (procedureType != null) {
            sql.append(" AND procedure_type = :procedure_type");
            params.addValue("procedure_type", procedureType);
        }
        if (status != null) {
            sql.append(" AND status = :status");
            params.addValue("status", status);
        }
        if (followUpStatus != null) {
            sql.append(" AND follow_up_status = :follow_up_status");
            params.addValue("follow_up_status", followUpStatus);
        }
        Long count = jdbc.queryForObject(sql.toString(), params, Long.class);
        return count != null ? count : 0L;
    }

    @Override
    public List<PatientProcedureSummary> findByPatient(
            UUID tenantId, UUID patientId, String procedureType, String status, String followUpStatus, int limit, long offset) {
        StringBuilder sql = new StringBuilder("""
                SELECT pp.id, pp.patient_id, pp.branch_id, b.name AS branch_name,
                       pp.consultation_id, pp.appointment_id, pp.procedure_type, pp.procedure_name,
                       pp.status, pp.follow_up_status, pp.origin_type, pp.external_source,
                       pp.responsible_veterinarian_id,
                       CONCAT(u.first_name, ' ', u.last_name) AS vet_name,
                       pp.scheduled_for, pp.started_at, pp.completed_at, pp.cancelled_at,
                       pp.next_follow_up_date, pp.inventory_consumed,
                       pp.created_at, pp.updated_at,
                       (SELECT count(*) FROM patient_procedure_materials m WHERE m.tenant_id = pp.tenant_id AND m.procedure_id = pp.id) AS materials_count,
                       (SELECT count(*) FROM patient_procedure_follow_ups f WHERE f.tenant_id = pp.tenant_id AND f.procedure_id = pp.id) AS follow_ups_count,
                       (SELECT count(*) FROM patient_procedure_corrections c WHERE c.tenant_id = pp.tenant_id AND c.procedure_id = pp.id) AS corrections_count
                FROM patient_procedures pp
                JOIN branches b ON b.tenant_id = pp.tenant_id AND b.id = pp.branch_id
                LEFT JOIN users u ON u.tenant_id = pp.tenant_id AND u.id = pp.responsible_veterinarian_id
                WHERE pp.tenant_id = :tenant_id AND pp.patient_id = :patient_id
                """);
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenant_id", tenantId)
                .addValue("patient_id", patientId)
                .addValue("limit", limit)
                .addValue("offset", offset);
        if (procedureType != null) {
            sql.append(" AND pp.procedure_type = :procedure_type");
            params.addValue("procedure_type", procedureType);
        }
        if (status != null) {
            sql.append(" AND pp.status = :status");
            params.addValue("status", status);
        }
        if (followUpStatus != null) {
            sql.append(" AND pp.follow_up_status = :follow_up_status");
            params.addValue("follow_up_status", followUpStatus);
        }
        sql.append(" ORDER BY COALESCE(pp.completed_at, pp.scheduled_for, pp.created_at) DESC, pp.id LIMIT :limit OFFSET :offset");
        return jdbc.query(sql.toString(), params, (rs, rowNum) -> new PatientProcedureSummary(
                rs.getObject("id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getString("branch_name"),
                rs.getObject("consultation_id", UUID.class),
                rs.getObject("appointment_id", UUID.class),
                rs.getString("procedure_type"),
                rs.getString("procedure_name"),
                rs.getString("status"),
                rs.getString("follow_up_status"),
                rs.getString("origin_type"),
                rs.getString("external_source"),
                rs.getObject("responsible_veterinarian_id", UUID.class),
                blankToNull(rs.getString("vet_name")),
                toInstant(rs.getTimestamp("scheduled_for")),
                toInstant(rs.getTimestamp("started_at")),
                toInstant(rs.getTimestamp("completed_at")),
                toInstant(rs.getTimestamp("cancelled_at")),
                toLocalDate(rs.getDate("next_follow_up_date")),
                rs.getBoolean("inventory_consumed"),
                rs.getInt("materials_count"),
                rs.getInt("follow_ups_count"),
                rs.getInt("corrections_count"),
                toInstant(rs.getTimestamp("created_at")),
                toInstant(rs.getTimestamp("updated_at"))));
    }

    @Override
    public List<ProcedureMaterialSummary> findMaterialsByProcedure(UUID tenantId, UUID procedureId) {
        String sql = """
                SELECT m.*, p.sku AS product_sku, p.name AS product_name,
                       COALESCE(m.unit_of_measure, p.unit_of_measure) AS resolved_unit
                FROM patient_procedure_materials m
                JOIN products p ON p.tenant_id = m.tenant_id AND p.id = m.product_id
                WHERE m.tenant_id = :tenant_id AND m.procedure_id = :procedure_id
                ORDER BY m.created_at ASC, m.id
                """;
        return jdbc.query(
                sql,
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("procedure_id", procedureId),
                (rs, rowNum) -> new ProcedureMaterialSummary(
                        rs.getObject("id", UUID.class),
                        rs.getObject("product_id", UUID.class),
                        rs.getString("product_sku"),
                        rs.getString("product_name"),
                        rs.getObject("batch_id", UUID.class),
                        rs.getString("batch_number"),
                        rs.getBigDecimal("quantity"),
                        rs.getString("resolved_unit"),
                        rs.getObject("prescription_item_id", UUID.class),
                        rs.getBoolean("consume_inventory"),
                        rs.getBoolean("inventory_consumed"),
                        toInstant(rs.getTimestamp("inventory_consumed_at")),
                        rs.getString("notes")));
    }

    private List<ProcedureFollowUpSummary> findFollowUpsByProcedure(UUID tenantId, UUID procedureId) {
        String sql = """
                SELECT f.*, CONCAT(u.first_name, ' ', u.last_name) AS recorded_by_name
                FROM patient_procedure_follow_ups f
                JOIN users u ON u.tenant_id = f.tenant_id AND u.id = f.recorded_by
                WHERE f.tenant_id = :tenant_id AND f.procedure_id = :procedure_id
                ORDER BY f.recorded_at DESC, f.id
                """;
        return jdbc.query(
                sql,
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("procedure_id", procedureId),
                (rs, rowNum) -> new ProcedureFollowUpSummary(
                        rs.getObject("id", UUID.class),
                        rs.getString("follow_up_status"),
                        rs.getString("recovery_notes"),
                        rs.getString("complications"),
                        rs.getString("post_op_instructions"),
                        toLocalDate(rs.getDate("next_follow_up_date")),
                        rs.getObject("recorded_by", UUID.class),
                        blankToNull(rs.getString("recorded_by_name")),
                        toInstant(rs.getTimestamp("recorded_at"))));
    }

    private List<ProcedureCorrectionSummary> findCorrectionsByProcedure(UUID tenantId, UUID procedureId) {
        String sql = """
                SELECT c.id, c.corrected_by, c.correction_reason, c.created_at,
                       CONCAT(u.first_name, ' ', u.last_name) AS corrected_by_name
                FROM patient_procedure_corrections c
                JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.corrected_by
                WHERE c.tenant_id = :tenant_id AND c.procedure_id = :procedure_id
                ORDER BY c.created_at DESC, c.id
                """;
        return jdbc.query(
                sql,
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("procedure_id", procedureId),
                (rs, rowNum) -> new ProcedureCorrectionSummary(
                        rs.getObject("id", UUID.class),
                        rs.getObject("corrected_by", UUID.class),
                        blankToNull(rs.getString("corrected_by_name")),
                        rs.getString("correction_reason"),
                        toInstant(rs.getTimestamp("created_at"))));
    }

    @Override
    public void insertProcedure(NewProcedureRecord r) {
        insertProcedureInternal(r, false);
    }

    @Override
    public boolean insertProcedureIfAbsent(NewProcedureRecord r) {
        return insertProcedureInternal(r, true) > 0;
    }

    private int insertProcedureInternal(NewProcedureRecord r, boolean onConflictDoNothing) {
        String sql = """
                INSERT INTO patient_procedures (
                    id, tenant_id, patient_id, branch_id, consultation_id, appointment_id,
                    procedure_type, procedure_name, description, clinical_indication,
                    responsible_veterinarian_id, recorded_by, updated_by,
                    scheduled_for, started_at, started_by, completed_at, completed_by,
                    status, follow_up_status,
                    anesthesia_protocol, asa_risk_classification, surgical_approach,
                    pre_observations, findings, results, complications, post_op_instructions, next_follow_up_date,
                    origin_type, external_source, inventory_consumed, inventory_consumed_at, idempotency_key,
                    created_at, updated_at
                ) VALUES (
                    :id, :tenant_id, :patient_id, :branch_id, :consultation_id, :appointment_id,
                    :procedure_type, :procedure_name, :description, :clinical_indication,
                    :responsible_veterinarian_id, :recorded_by, :recorded_by,
                    :scheduled_for, :started_at, :started_by, :completed_at, :completed_by,
                    :status, :follow_up_status,
                    :anesthesia_protocol, :asa_risk_classification, :surgical_approach,
                    :pre_observations, :findings, :results, :complications, :post_op_instructions, :next_follow_up_date,
                    :origin_type, :external_source, :inventory_consumed, :inventory_consumed_at, :idempotency_key,
                    :now, :now
                )
                """ + (onConflictDoNothing ? " ON CONFLICT (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING" : "");
        return jdbc.update(sql, new MapSqlParameterSource()
                .addValue("id", r.id())
                .addValue("tenant_id", r.tenantId())
                .addValue("patient_id", r.patientId())
                .addValue("branch_id", r.branchId())
                .addValue("consultation_id", r.consultationId())
                .addValue("appointment_id", r.appointmentId())
                .addValue("procedure_type", r.procedureType())
                .addValue("procedure_name", r.procedureName())
                .addValue("description", r.description())
                .addValue("clinical_indication", r.clinicalIndication())
                .addValue("responsible_veterinarian_id", r.responsibleVeterinarianId())
                .addValue("recorded_by", r.recordedBy())
                .addValue("scheduled_for", toTimestamp(r.scheduledFor()))
                .addValue("started_at", toTimestamp(r.startedAt()))
                .addValue("started_by", r.startedBy())
                .addValue("completed_at", toTimestamp(r.completedAt()))
                .addValue("completed_by", r.completedBy())
                .addValue("status", r.status())
                .addValue("follow_up_status", r.followUpStatus())
                .addValue("anesthesia_protocol", r.anesthesiaProtocol())
                .addValue("asa_risk_classification", r.asaRiskClassification())
                .addValue("surgical_approach", r.surgicalApproach())
                .addValue("pre_observations", r.preObservations())
                .addValue("findings", r.findings())
                .addValue("results", r.results())
                .addValue("complications", r.complications())
                .addValue("post_op_instructions", r.postOpInstructions())
                .addValue("next_follow_up_date", toSqlDate(r.nextFollowUpDate()))
                .addValue("origin_type", r.originType())
                .addValue("external_source", r.externalSource())
                .addValue("inventory_consumed", r.inventoryConsumed())
                .addValue("inventory_consumed_at", toTimestamp(r.inventoryConsumedAt()))
                .addValue("idempotency_key", r.idempotencyKey())
                .addValue("now", Timestamp.from(r.now())));
    }

    @Override
    public void replacePlannedMaterials(UUID tenantId, UUID procedureId, List<NewProcedureMaterialRecord> materials) {
        jdbc.update(
                "DELETE FROM patient_procedure_materials WHERE tenant_id = :tenant_id AND procedure_id = :procedure_id AND inventory_consumed = false",
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("procedure_id", procedureId));
        for (NewProcedureMaterialRecord m : materials) {
            insertMaterial(m);
        }
    }

    @Override
    public void insertMaterial(NewProcedureMaterialRecord m) {
        String sql = """
                INSERT INTO patient_procedure_materials (
                    id, tenant_id, procedure_id, product_id, batch_id, batch_number,
                    quantity, unit_of_measure, prescription_item_id,
                    consume_inventory, inventory_consumed, inventory_consumed_at,
                    notes, recorded_by, created_at
                ) VALUES (
                    :id, :tenant_id, :procedure_id, :product_id, :batch_id, :batch_number,
                    :quantity, :unit_of_measure, :prescription_item_id,
                    :consume_inventory, :inventory_consumed, :inventory_consumed_at,
                    :notes, :recorded_by, :now
                )
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("id", m.id())
                .addValue("tenant_id", m.tenantId())
                .addValue("procedure_id", m.procedureId())
                .addValue("product_id", m.productId())
                .addValue("batch_id", m.batchId())
                .addValue("batch_number", m.batchNumber())
                .addValue("quantity", m.quantity())
                .addValue("unit_of_measure", m.unitOfMeasure())
                .addValue("prescription_item_id", m.prescriptionItemId())
                .addValue("consume_inventory", m.consumeInventory())
                .addValue("inventory_consumed", m.inventoryConsumed())
                .addValue("inventory_consumed_at", toTimestamp(m.inventoryConsumedAt()))
                .addValue("notes", m.notes())
                .addValue("recorded_by", m.recordedBy())
                .addValue("now", Timestamp.from(m.now())));
    }

    @Override
    public void updateScheduledProcedure(UpdateScheduledProcedureRecord r) {
        String sql = """
                UPDATE patient_procedures
                SET procedure_type = :procedure_type,
                    procedure_name = :procedure_name,
                    description = :description,
                    clinical_indication = :clinical_indication,
                    scheduled_for = :scheduled_for,
                    anesthesia_protocol = :anesthesia_protocol,
                    asa_risk_classification = :asa_risk_classification,
                    surgical_approach = :surgical_approach,
                    pre_observations = :pre_observations,
                    updated_by = :updated_by,
                    updated_at = :now
                WHERE tenant_id = :tenant_id AND id = :id
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("procedure_type", r.procedureType())
                .addValue("procedure_name", r.procedureName())
                .addValue("description", r.description())
                .addValue("clinical_indication", r.clinicalIndication())
                .addValue("scheduled_for", toTimestamp(r.scheduledFor()))
                .addValue("anesthesia_protocol", r.anesthesiaProtocol())
                .addValue("asa_risk_classification", r.asaRiskClassification())
                .addValue("surgical_approach", r.surgicalApproach())
                .addValue("pre_observations", r.preObservations())
                .addValue("updated_by", r.updatedBy())
                .addValue("now", Timestamp.from(r.now()))
                .addValue("tenant_id", r.tenantId())
                .addValue("id", r.procedureId()));
    }

    @Override
    public void markStarted(UUID tenantId, UUID procedureId, UUID actorUserId, Instant startedAt,
                            String anesthesiaProtocol, String asaRiskClassification, String surgicalApproach,
                            String preObservations, Instant now) {
        String sql = """
                UPDATE patient_procedures
                SET status = 'EN_EJECUCION',
                    started_at = :started_at,
                    started_by = :actor_id,
                    anesthesia_protocol = :anesthesia_protocol,
                    asa_risk_classification = :asa_risk,
                    surgical_approach = :surgical_approach,
                    pre_observations = :pre_observations,
                    updated_by = :actor_id,
                    updated_at = :now
                WHERE tenant_id = :tenant_id AND id = :id
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("started_at", Timestamp.from(startedAt))
                .addValue("actor_id", actorUserId)
                .addValue("anesthesia_protocol", anesthesiaProtocol)
                .addValue("asa_risk", asaRiskClassification)
                .addValue("surgical_approach", surgicalApproach)
                .addValue("pre_observations", preObservations)
                .addValue("now", Timestamp.from(now))
                .addValue("tenant_id", tenantId)
                .addValue("id", procedureId));
    }

    @Override
    public void markCompleted(CompleteProcedureRecord r) {
        String sql = """
                UPDATE patient_procedures
                SET status = 'REALIZADO',
                    completed_at = :completed_at,
                    completed_by = :completed_by,
                    started_at = COALESCE(started_at, :completed_at),
                    started_by = COALESCE(started_by, :completed_by),
                    anesthesia_protocol = :anesthesia_protocol,
                    asa_risk_classification = :asa_risk,
                    surgical_approach = :surgical_approach,
                    findings = :findings,
                    results = :results,
                    complications = :complications,
                    post_op_instructions = :post_op_instructions,
                    next_follow_up_date = :next_follow_up_date,
                    follow_up_status = :follow_up_status,
                    inventory_consumed = :inventory_consumed,
                    inventory_consumed_at = :inventory_consumed_at,
                    updated_by = :completed_by,
                    updated_at = :now
                WHERE tenant_id = :tenant_id AND id = :id
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("completed_at", Timestamp.from(r.completedAt()))
                .addValue("completed_by", r.completedBy())
                .addValue("anesthesia_protocol", r.anesthesiaProtocol())
                .addValue("asa_risk", r.asaRiskClassification())
                .addValue("surgical_approach", r.surgicalApproach())
                .addValue("findings", r.findings())
                .addValue("results", r.results())
                .addValue("complications", r.complications())
                .addValue("post_op_instructions", r.postOpInstructions())
                .addValue("next_follow_up_date", toSqlDate(r.nextFollowUpDate()))
                .addValue("follow_up_status", r.followUpStatus())
                .addValue("inventory_consumed", r.inventoryConsumed())
                .addValue("inventory_consumed_at", toTimestamp(r.inventoryConsumedAt()))
                .addValue("now", Timestamp.from(r.now()))
                .addValue("tenant_id", r.tenantId())
                .addValue("id", r.procedureId()));
    }

    @Override
    public void markCancelled(UUID tenantId, UUID procedureId, UUID actorUserId, Instant cancelledAt,
                              String cancellationReason, Instant now) {
        String sql = """
                UPDATE patient_procedures
                SET status = 'CANCELADO',
                    cancelled_at = :cancelled_at,
                    cancelled_by = :actor_id,
                    cancellation_reason = :reason,
                    updated_by = :actor_id,
                    updated_at = :now
                WHERE tenant_id = :tenant_id AND id = :id
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("cancelled_at", Timestamp.from(cancelledAt))
                .addValue("actor_id", actorUserId)
                .addValue("reason", cancellationReason)
                .addValue("now", Timestamp.from(now))
                .addValue("tenant_id", tenantId)
                .addValue("id", procedureId));
    }

    @Override
    public void insertFollowUpAndUpdateProcedure(NewFollowUpRecord r) {
        jdbc.update("""
                INSERT INTO patient_procedure_follow_ups (
                    id, tenant_id, procedure_id, follow_up_status, recovery_notes,
                    complications, post_op_instructions, next_follow_up_date, recorded_by, recorded_at
                ) VALUES (
                    :id, :tenant_id, :procedure_id, :follow_up_status, :recovery_notes,
                    :complications, :post_op_instructions, :next_follow_up_date, :recorded_by, :now
                )
                """, new MapSqlParameterSource()
                .addValue("id", r.id())
                .addValue("tenant_id", r.tenantId())
                .addValue("procedure_id", r.procedureId())
                .addValue("follow_up_status", r.followUpStatus())
                .addValue("recovery_notes", r.recoveryNotes())
                .addValue("complications", r.complications())
                .addValue("post_op_instructions", r.postOpInstructions())
                .addValue("next_follow_up_date", toSqlDate(r.nextFollowUpDate()))
                .addValue("recorded_by", r.recordedBy())
                .addValue("now", Timestamp.from(r.now())));

        jdbc.update("""
                UPDATE patient_procedures
                SET follow_up_status = :follow_up_status,
                    complications = COALESCE(:complications, complications),
                    post_op_instructions = COALESCE(:post_op_instructions, post_op_instructions),
                    next_follow_up_date = COALESCE(:next_follow_up_date, next_follow_up_date),
                    updated_by = :recorded_by,
                    updated_at = :now
                WHERE tenant_id = :tenant_id AND id = :procedure_id
                """, new MapSqlParameterSource()
                .addValue("follow_up_status", r.followUpStatus())
                .addValue("complications", r.complications())
                .addValue("post_op_instructions", r.postOpInstructions())
                .addValue("next_follow_up_date", toSqlDate(r.nextFollowUpDate()))
                .addValue("recorded_by", r.recordedBy())
                .addValue("now", Timestamp.from(r.now()))
                .addValue("tenant_id", r.tenantId())
                .addValue("procedure_id", r.procedureId()));
    }

    @Override
    public void applyCorrectionAndRecordHistory(ApplyCorrectionRecord r) {
        jdbc.update("""
                INSERT INTO patient_procedure_corrections (
                    id, tenant_id, procedure_id, corrected_by, correction_reason,
                    previous_snapshot, new_snapshot, created_at
                ) VALUES (
                    :id, :tenant_id, :procedure_id, :corrected_by, :reason,
                    CAST(:prev AS jsonb), CAST(:next AS jsonb), :now
                )
                """, new MapSqlParameterSource()
                .addValue("id", r.correctionId())
                .addValue("tenant_id", r.tenantId())
                .addValue("procedure_id", r.procedureId())
                .addValue("corrected_by", r.correctedBy())
                .addValue("reason", r.correctionReason())
                .addValue("prev", r.previousSnapshotJson())
                .addValue("next", r.newSnapshotJson())
                .addValue("now", Timestamp.from(r.now())));

        jdbc.update("""
                UPDATE patient_procedures
                SET procedure_name = :procedure_name,
                    description = :description,
                    clinical_indication = :clinical_indication,
                    anesthesia_protocol = :anesthesia_protocol,
                    asa_risk_classification = :asa_risk,
                    surgical_approach = :surgical_approach,
                    pre_observations = :pre_observations,
                    findings = :findings,
                    results = :results,
                    complications = :complications,
                    post_op_instructions = :post_op_instructions,
                    next_follow_up_date = :next_follow_up_date,
                    updated_by = :corrected_by,
                    updated_at = :now
                WHERE tenant_id = :tenant_id AND id = :procedure_id
                """, new MapSqlParameterSource()
                .addValue("procedure_name", r.procedureName())
                .addValue("description", r.description())
                .addValue("clinical_indication", r.clinicalIndication())
                .addValue("anesthesia_protocol", r.anesthesiaProtocol())
                .addValue("asa_risk", r.asaRiskClassification())
                .addValue("surgical_approach", r.surgicalApproach())
                .addValue("pre_observations", r.preObservations())
                .addValue("findings", r.findings())
                .addValue("results", r.results())
                .addValue("complications", r.complications())
                .addValue("post_op_instructions", r.postOpInstructions())
                .addValue("next_follow_up_date", toSqlDate(r.nextFollowUpDate()))
                .addValue("corrected_by", r.correctedBy())
                .addValue("now", Timestamp.from(r.now()))
                .addValue("tenant_id", r.tenantId())
                .addValue("procedure_id", r.procedureId()));
    }

    @Override
    public void markMaterialInventoryConsumed(UUID tenantId, UUID materialId, UUID batchId, String batchNumber, Instant consumedAt) {
        jdbc.update("""
                UPDATE patient_procedure_materials
                SET inventory_consumed = true,
                    inventory_consumed_at = :consumed_at,
                    batch_id = COALESCE(:batch_id, batch_id),
                    batch_number = COALESCE(:batch_number, batch_number)
                WHERE tenant_id = :tenant_id AND id = :id
                """, new MapSqlParameterSource()
                .addValue("consumed_at", Timestamp.from(consumedAt))
                .addValue("batch_id", batchId)
                .addValue("batch_number", batchNumber)
                .addValue("tenant_id", tenantId)
                .addValue("id", materialId));
    }

    @Override
    public void markProcedureInventoryConsumed(UUID tenantId, UUID procedureId, Instant consumedAt) {
        jdbc.update("""
                UPDATE patient_procedures
                SET inventory_consumed = true,
                    inventory_consumed_at = :consumed_at
                WHERE tenant_id = :tenant_id AND id = :id
                """, new MapSqlParameterSource()
                .addValue("consumed_at", Timestamp.from(consumedAt))
                .addValue("tenant_id", tenantId)
                .addValue("id", procedureId));
    }

    private PatientProcedureDetail mapDetail(ResultSet rs, UUID tenantId) throws SQLException {
        UUID procedureId = rs.getObject("id", UUID.class);
        return new PatientProcedureDetail(
                procedureId,
                rs.getObject("patient_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getString("branch_name"),
                rs.getObject("consultation_id", UUID.class),
                rs.getObject("appointment_id", UUID.class),
                rs.getString("procedure_type"),
                rs.getString("procedure_name"),
                rs.getString("description"),
                rs.getString("clinical_indication"),
                rs.getString("status"),
                rs.getString("follow_up_status"),
                rs.getString("origin_type"),
                rs.getString("external_source"),
                rs.getObject("responsible_veterinarian_id", UUID.class),
                blankToNull(rs.getString("vet_name")),
                toInstant(rs.getTimestamp("scheduled_for")),
                toInstant(rs.getTimestamp("started_at")),
                rs.getObject("started_by", UUID.class),
                toInstant(rs.getTimestamp("completed_at")),
                rs.getObject("completed_by", UUID.class),
                toInstant(rs.getTimestamp("cancelled_at")),
                rs.getObject("cancelled_by", UUID.class),
                rs.getString("cancellation_reason"),
                rs.getString("anesthesia_protocol"),
                rs.getString("asa_risk_classification"),
                rs.getString("surgical_approach"),
                rs.getString("pre_observations"),
                rs.getString("findings"),
                rs.getString("results"),
                rs.getString("complications"),
                rs.getString("post_op_instructions"),
                toLocalDate(rs.getDate("next_follow_up_date")),
                rs.getBoolean("inventory_consumed"),
                toInstant(rs.getTimestamp("inventory_consumed_at")),
                findMaterialsByProcedure(tenantId, procedureId),
                findFollowUpsByProcedure(tenantId, procedureId),
                findCorrectionsByProcedure(tenantId, procedureId),
                toInstant(rs.getTimestamp("created_at")),
                toInstant(rs.getTimestamp("updated_at")));
    }

    private static Instant toInstant(Timestamp ts) {
        return ts != null ? ts.toInstant() : null;
    }

    private static LocalDate toLocalDate(Date d) {
        return d != null ? d.toLocalDate() : null;
    }

    private static Timestamp toTimestamp(Instant i) {
        return i != null ? Timestamp.from(i) : null;
    }

    private static Date toSqlDate(LocalDate d) {
        return d != null ? Date.valueOf(d) : null;
    }

    private static String blankToNull(String value) {
        return value != null && !value.isBlank() ? value.trim() : null;
    }
}
