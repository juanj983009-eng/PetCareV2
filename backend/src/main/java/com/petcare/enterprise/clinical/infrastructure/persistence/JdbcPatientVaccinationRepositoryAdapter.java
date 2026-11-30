package com.petcare.enterprise.clinical.infrastructure.persistence;

import com.petcare.enterprise.clinical.application.PatientVaccinationRepository;
import com.petcare.enterprise.clinical.application.PatientVaccinationUseCase.PatientVaccinationSummary;
import com.petcare.enterprise.clinical.domain.PreventiveControlStatus;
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
class JdbcPatientVaccinationRepositoryAdapter implements PatientVaccinationRepository {

    private static final String BASE_SELECT = """
            SELECT
                v.id, v.patient_id, v.branch_id, b.name AS branch_name,
                v.consultation_id, v.appointment_id,
                v.veterinarian_id, btrim(concat_ws(' ', vet.first_name, vet.last_name)) AS veterinarian_name,
                v.recorded_by, btrim(concat_ws(' ', rec.first_name, rec.last_name)) AS recorded_by_name,
                v.vaccine_name, v.manufacturer, v.product_id, v.batch_id, v.batch_number,
                v.expiration_date, v.dose_quantity, v.dose_unit, v.route,
                v.administered_at, v.next_due_date, v.adverse_reactions, v.notes,
                v.origin_type, v.external_source, v.status, v.prescription_item_id,
                v.consume_inventory, v.inventory_consumed, v.inventory_consumed_at,
                v.correction_of_id, v.correction_reason, v.created_at, v.updated_at
            FROM patient_vaccinations v
            JOIN branches b ON b.tenant_id = v.tenant_id AND b.id = v.branch_id
            LEFT JOIN users vet ON vet.tenant_id = v.tenant_id AND vet.id = v.veterinarian_id
            JOIN users rec ON rec.tenant_id = v.tenant_id AND rec.id = v.recorded_by
            """;

    private final NamedParameterJdbcTemplate jdbc;

    JdbcPatientVaccinationRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = Objects.requireNonNull(jdbc, "jdbc is required");
    }

    @Override
    public List<PatientVaccinationSummary> findByPatient(
            UUID tenantId, UUID patientId, String status, String originType, int limit, long offset, LocalDate today) {
        StringBuilder sql = new StringBuilder(BASE_SELECT)
                .append(" WHERE v.tenant_id = :tenant_id AND v.patient_id = :patient_id");
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenant_id", tenantId)
                .addValue("patient_id", patientId)
                .addValue("limit", limit)
                .addValue("offset", offset);
        if (status != null) {
            sql.append(" AND v.status = :status");
            params.addValue("status", status);
        }
        if (originType != null) {
            sql.append(" AND v.origin_type = :origin_type");
            params.addValue("origin_type", originType);
        }
        sql.append(" ORDER BY v.administered_at DESC, v.id DESC LIMIT :limit OFFSET :offset");
        return jdbc.query(sql.toString(), params, (rs, rowNum) -> mapRow(rs, today));
    }

    @Override
    public long countByPatient(UUID tenantId, UUID patientId, String status, String originType) {
        StringBuilder sql = new StringBuilder(
                "SELECT count(*) FROM patient_vaccinations v WHERE v.tenant_id = :tenant_id AND v.patient_id = :patient_id");
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenant_id", tenantId)
                .addValue("patient_id", patientId);
        if (status != null) {
            sql.append(" AND v.status = :status");
            params.addValue("status", status);
        }
        if (originType != null) {
            sql.append(" AND v.origin_type = :origin_type");
            params.addValue("origin_type", originType);
        }
        Long count = jdbc.queryForObject(sql.toString(), params, Long.class);
        return count != null ? count : 0L;
    }

    @Override
    public List<PatientVaccinationSummary> findCardEntries(UUID tenantId, UUID patientId, LocalDate today) {
        String sql = BASE_SELECT + """
                WHERE v.tenant_id = :tenant_id
                  AND v.patient_id = :patient_id
                  AND v.status IN ('ADMINISTRADA', 'HISTORICA', 'PROGRAMADA')
                ORDER BY v.administered_at DESC, v.id DESC
                """;
        return jdbc.query(
                sql,
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("patient_id", patientId),
                (rs, rowNum) -> mapRow(rs, today));
    }

    @Override
    public Optional<PatientVaccinationSummary> findById(UUID tenantId, UUID patientId, UUID vaccinationId, LocalDate today) {
        String sql = BASE_SELECT + " WHERE v.tenant_id = :tenant_id AND v.patient_id = :patient_id AND v.id = :id";
        List<PatientVaccinationSummary> rows = jdbc.query(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenant_id", tenantId)
                        .addValue("patient_id", patientId)
                        .addValue("id", vaccinationId),
                (rs, rowNum) -> mapRow(rs, today));
        return rows.stream().findFirst();
    }

    @Override
    public Optional<PatientVaccinationSummary> findByIdempotencyKey(UUID tenantId, String idempotencyKey, LocalDate today) {
        String sql = BASE_SELECT + " WHERE v.tenant_id = :tenant_id AND v.idempotency_key = :idempotency_key";
        List<PatientVaccinationSummary> rows = jdbc.query(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenant_id", tenantId)
                        .addValue("idempotency_key", idempotencyKey),
                (rs, rowNum) -> mapRow(rs, today));
        return rows.stream().findFirst();
    }

    @Override
    public void insert(NewVaccinationRecord r) {
        String sql = """
                INSERT INTO patient_vaccinations (
                    id, tenant_id, patient_id, branch_id, consultation_id, appointment_id,
                    veterinarian_id, recorded_by, updated_by, vaccine_name, manufacturer,
                    product_id, batch_id, batch_number, expiration_date,
                    dose_quantity, dose_unit, route, administered_at, next_due_date,
                    adverse_reactions, notes, origin_type, external_source, status,
                    prescription_item_id, consume_inventory, idempotency_key,
                    correction_of_id, correction_reason, created_at, updated_at
                ) VALUES (
                    :id, :tenant_id, :patient_id, :branch_id, :consultation_id, :appointment_id,
                    :veterinarian_id, :recorded_by, :updated_by, :vaccine_name, :manufacturer,
                    :product_id, :batch_id, :batch_number, :expiration_date,
                    :dose_quantity, :dose_unit, :route, :administered_at, :next_due_date,
                    :adverse_reactions, :notes, :origin_type, :external_source, :status,
                    :prescription_item_id, :consume_inventory, :idempotency_key,
                    :correction_of_id, :correction_reason, :created_at, :updated_at
                )
                """;
        Timestamp ts = Timestamp.from(r.timestamp());
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("id", r.id())
                .addValue("tenant_id", r.tenantId())
                .addValue("patient_id", r.patientId())
                .addValue("branch_id", r.branchId())
                .addValue("consultation_id", r.consultationId())
                .addValue("appointment_id", r.appointmentId())
                .addValue("veterinarian_id", r.veterinarianId())
                .addValue("recorded_by", r.recordedBy())
                .addValue("updated_by", r.recordedBy())
                .addValue("vaccine_name", r.vaccineName())
                .addValue("manufacturer", r.manufacturer())
                .addValue("product_id", r.productId())
                .addValue("batch_id", r.batchId())
                .addValue("batch_number", r.batchNumber())
                .addValue("expiration_date", r.expirationDate() != null ? Date.valueOf(r.expirationDate()) : null)
                .addValue("dose_quantity", r.doseQuantity())
                .addValue("dose_unit", r.doseUnit())
                .addValue("route", r.route())
                .addValue("administered_at", Timestamp.from(r.administeredAt()))
                .addValue("next_due_date", r.nextDueDate() != null ? Date.valueOf(r.nextDueDate()) : null)
                .addValue("adverse_reactions", r.adverseReactions())
                .addValue("notes", r.notes())
                .addValue("origin_type", r.originType())
                .addValue("external_source", r.externalSource())
                .addValue("status", r.status())
                .addValue("prescription_item_id", r.prescriptionItemId())
                .addValue("consume_inventory", r.consumeInventory())
                .addValue("idempotency_key", r.idempotencyKey())
                .addValue("correction_of_id", r.correctionOfId())
                .addValue("correction_reason", r.correctionReason())
                .addValue("created_at", ts)
                .addValue("updated_at", ts));
    }

    @Override
    public void markInventoryConsumed(
            UUID tenantId, UUID vaccinationId, UUID batchId, String batchNumber, LocalDate expirationDate, Instant consumedAt) {
        String sql = """
                UPDATE patient_vaccinations
                SET batch_id = COALESCE(:batch_id, batch_id),
                    batch_number = COALESCE(:batch_number, batch_number),
                    expiration_date = COALESCE(:expiration_date, expiration_date),
                    inventory_consumed = true,
                    inventory_consumed_at = :consumed_at,
                    updated_at = :consumed_at
                WHERE tenant_id = :tenant_id AND id = :id
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("tenant_id", tenantId)
                .addValue("id", vaccinationId)
                .addValue("batch_id", batchId)
                .addValue("batch_number", batchNumber)
                .addValue("expiration_date", expirationDate != null ? Date.valueOf(expirationDate) : null)
                .addValue("consumed_at", Timestamp.from(consumedAt)));
    }

    @Override
    public void markCorrected(UUID tenantId, UUID vaccinationId, UUID updatedBy, Instant updatedAt) {
        String sql = """
                UPDATE patient_vaccinations
                SET status = 'CORREGIDA',
                    updated_by = :updated_by,
                    updated_at = :updated_at
                WHERE tenant_id = :tenant_id AND id = :id
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("tenant_id", tenantId)
                .addValue("id", vaccinationId)
                .addValue("updated_by", updatedBy)
                .addValue("updated_at", Timestamp.from(updatedAt)));
    }

    private PatientVaccinationSummary mapRow(ResultSet rs, LocalDate today) throws SQLException {
        Date exp = rs.getDate("expiration_date");
        Date nextDue = rs.getDate("next_due_date");
        LocalDate nextDueDate = nextDue != null ? nextDue.toLocalDate() : null;
        String status = rs.getString("status");
        String controlStatus = ("CORREGIDA".equals(status) || "ANULADA".equals(status))
                ? PreventiveControlStatus.SIN_FECHA.name()
                : PreventiveControlStatus.evaluate(nextDueDate, today).name();
        Timestamp invConsumedAt = rs.getTimestamp("inventory_consumed_at");
        String vetName = rs.getString("veterinarian_name");
        return new PatientVaccinationSummary(
                rs.getObject("id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getString("branch_name"),
                rs.getObject("consultation_id", UUID.class),
                rs.getObject("appointment_id", UUID.class),
                rs.getObject("veterinarian_id", UUID.class),
                vetName != null && !vetName.isBlank() ? vetName : null,
                rs.getObject("recorded_by", UUID.class),
                rs.getString("recorded_by_name"),
                rs.getString("vaccine_name"),
                rs.getString("manufacturer"),
                rs.getObject("product_id", UUID.class),
                rs.getObject("batch_id", UUID.class),
                rs.getString("batch_number"),
                exp != null ? exp.toLocalDate() : null,
                rs.getBigDecimal("dose_quantity"),
                rs.getString("dose_unit"),
                rs.getString("route"),
                rs.getTimestamp("administered_at").toInstant(),
                nextDueDate,
                controlStatus,
                rs.getString("adverse_reactions"),
                rs.getString("notes"),
                rs.getString("origin_type"),
                rs.getString("external_source"),
                status,
                rs.getObject("prescription_item_id", UUID.class),
                rs.getBoolean("consume_inventory"),
                rs.getBoolean("inventory_consumed"),
                invConsumedAt != null ? invConsumedAt.toInstant() : null,
                rs.getObject("correction_of_id", UUID.class),
                rs.getString("correction_reason"),
                rs.getTimestamp("created_at").toInstant(),
                rs.getTimestamp("updated_at").toInstant());
    }
}
