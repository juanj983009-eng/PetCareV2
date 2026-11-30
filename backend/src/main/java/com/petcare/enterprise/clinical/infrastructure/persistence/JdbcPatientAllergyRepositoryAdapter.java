package com.petcare.enterprise.clinical.infrastructure.persistence;

import com.petcare.enterprise.clinical.application.PatientAllergyRepository;
import com.petcare.enterprise.clinical.application.PatientAllergyUseCase.PatientAllergySummary;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class JdbcPatientAllergyRepositoryAdapter implements PatientAllergyRepository {

    private final NamedParameterJdbcTemplate jdbc;

    JdbcPatientAllergyRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = Objects.requireNonNull(jdbc, "jdbc is required");
    }

    @Override
    public boolean patientExists(UUID tenantId, UUID patientId) {
        String sql = """
                SELECT 1 FROM patients
                WHERE tenant_id = :tenant_id AND id = :patient_id
                """;
        List<Integer> rows = jdbc.query(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenant_id", tenantId)
                        .addValue("patient_id", patientId),
                (rs, rowNum) -> 1);
        return !rows.isEmpty();
    }

    @Override
    public List<PatientAllergySummary> findByPatient(UUID tenantId, UUID patientId, String statusFilter) {
        StringBuilder sql = new StringBuilder("""
                SELECT
                    a.id,
                    a.patient_id,
                    a.allergy_type,
                    a.allergen,
                    a.reaction,
                    a.severity,
                    a.status,
                    a.notes,
                    a.recorded_by,
                    btrim(concat_ws(' ', rec.first_name, rec.last_name)) AS recorded_by_name,
                    a.recorded_at,
                    a.updated_by,
                    btrim(concat_ws(' ', upd.first_name, upd.last_name)) AS updated_by_name,
                    a.updated_at
                FROM patient_allergies a
                JOIN users rec ON rec.tenant_id = a.tenant_id AND rec.id = a.recorded_by
                JOIN users upd ON upd.tenant_id = a.tenant_id AND upd.id = a.updated_by
                WHERE a.tenant_id = :tenant_id
                  AND a.patient_id = :patient_id
                """);
        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenant_id", tenantId)
                .addValue("patient_id", patientId);
        if (statusFilter != null && !statusFilter.isBlank()) {
            sql.append(" AND a.status = :status");
            params.addValue("status", statusFilter);
        }
        sql.append(" ORDER BY CASE WHEN a.status = 'ACTIVA' THEN 0 ELSE 1 END, a.recorded_at DESC, a.id DESC");
        return jdbc.query(sql.toString(), params, this::mapRow);
    }

    @Override
    public Optional<PatientAllergySummary> findById(UUID tenantId, UUID patientId, UUID allergyId) {
        String sql = """
                SELECT
                    a.id,
                    a.patient_id,
                    a.allergy_type,
                    a.allergen,
                    a.reaction,
                    a.severity,
                    a.status,
                    a.notes,
                    a.recorded_by,
                    btrim(concat_ws(' ', rec.first_name, rec.last_name)) AS recorded_by_name,
                    a.recorded_at,
                    a.updated_by,
                    btrim(concat_ws(' ', upd.first_name, upd.last_name)) AS updated_by_name,
                    a.updated_at
                FROM patient_allergies a
                JOIN users rec ON rec.tenant_id = a.tenant_id AND rec.id = a.recorded_by
                JOIN users upd ON upd.tenant_id = a.tenant_id AND upd.id = a.updated_by
                WHERE a.tenant_id = :tenant_id
                  AND a.patient_id = :patient_id
                  AND a.id = :id
                """;
        List<PatientAllergySummary> rows = jdbc.query(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenant_id", tenantId)
                        .addValue("patient_id", patientId)
                        .addValue("id", allergyId),
                this::mapRow);
        return rows.stream().findFirst();
    }

    @Override
    public void insert(
            UUID id,
            UUID tenantId,
            UUID patientId,
            String allergyType,
            String allergen,
            String reaction,
            String severity,
            String status,
            String notes,
            UUID recordedBy,
            Instant timestamp) {
        String sql = """
                INSERT INTO patient_allergies (
                    id, tenant_id, patient_id, allergy_type, allergen, reaction,
                    severity, status, notes, recorded_by, recorded_at, updated_by, updated_at
                ) VALUES (
                    :id, :tenant_id, :patient_id, :allergy_type, :allergen, :reaction,
                    :severity, :status, :notes, :recorded_by, :recorded_at, :updated_by, :updated_at
                )
                """;
        Timestamp ts = Timestamp.from(timestamp);
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("id", id)
                .addValue("tenant_id", tenantId)
                .addValue("patient_id", patientId)
                .addValue("allergy_type", allergyType)
                .addValue("allergen", allergen)
                .addValue("reaction", reaction)
                .addValue("severity", severity)
                .addValue("status", status)
                .addValue("notes", notes)
                .addValue("recorded_by", recordedBy)
                .addValue("recorded_at", ts)
                .addValue("updated_by", recordedBy)
                .addValue("updated_at", ts));
    }

    @Override
    public void update(
            UUID tenantId,
            UUID patientId,
            UUID allergyId,
            String allergyType,
            String allergen,
            String reaction,
            String severity,
            String notes,
            UUID updatedBy,
            Instant updatedAt) {
        String sql = """
                UPDATE patient_allergies
                SET allergy_type = :allergy_type,
                    allergen = :allergen,
                    reaction = :reaction,
                    severity = :severity,
                    notes = :notes,
                    updated_by = :updated_by,
                    updated_at = :updated_at
                WHERE tenant_id = :tenant_id
                  AND patient_id = :patient_id
                  AND id = :id
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("tenant_id", tenantId)
                .addValue("patient_id", patientId)
                .addValue("id", allergyId)
                .addValue("allergy_type", allergyType)
                .addValue("allergen", allergen)
                .addValue("reaction", reaction)
                .addValue("severity", severity)
                .addValue("notes", notes)
                .addValue("updated_by", updatedBy)
                .addValue("updated_at", Timestamp.from(updatedAt)));
    }

    @Override
    public void updateStatus(
            UUID tenantId,
            UUID patientId,
            UUID allergyId,
            String status,
            String notes,
            UUID updatedBy,
            Instant updatedAt) {
        String sql = """
                UPDATE patient_allergies
                SET status = :status,
                    notes = :notes,
                    updated_by = :updated_by,
                    updated_at = :updated_at
                WHERE tenant_id = :tenant_id
                  AND patient_id = :patient_id
                  AND id = :id
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("tenant_id", tenantId)
                .addValue("patient_id", patientId)
                .addValue("id", allergyId)
                .addValue("status", status)
                .addValue("notes", notes)
                .addValue("updated_by", updatedBy)
                .addValue("updated_at", Timestamp.from(updatedAt)));
    }

    private PatientAllergySummary mapRow(ResultSet rs, int rowNum) throws SQLException {
        return new PatientAllergySummary(
                rs.getObject("id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getString("allergy_type"),
                rs.getString("allergen"),
                rs.getString("reaction"),
                rs.getString("severity"),
                rs.getString("status"),
                rs.getString("notes"),
                rs.getObject("recorded_by", UUID.class),
                rs.getString("recorded_by_name"),
                rs.getTimestamp("recorded_at").toInstant(),
                rs.getObject("updated_by", UUID.class),
                rs.getString("updated_by_name"),
                rs.getTimestamp("updated_at").toInstant());
    }
}
