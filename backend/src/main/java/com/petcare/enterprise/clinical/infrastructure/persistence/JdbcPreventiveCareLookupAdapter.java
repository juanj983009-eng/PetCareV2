package com.petcare.enterprise.clinical.infrastructure.persistence;

import com.petcare.enterprise.clinical.application.PreventiveCareLookupRepository;
import java.math.BigDecimal;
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
class JdbcPreventiveCareLookupAdapter implements PreventiveCareLookupRepository {

    private final NamedParameterJdbcTemplate jdbc;

    JdbcPreventiveCareLookupAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = Objects.requireNonNull(jdbc, "jdbc is required");
    }

    @Override
    public boolean patientExists(UUID tenantId, UUID patientId) {
        List<Integer> rows = jdbc.query(
                "SELECT 1 FROM patients WHERE tenant_id = :tenant_id AND id = :patient_id",
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("patient_id", patientId),
                (rs, rowNum) -> 1);
        return !rows.isEmpty();
    }

    @Override
    public boolean branchExists(UUID tenantId, UUID branchId) {
        List<Integer> rows = jdbc.query(
                "SELECT 1 FROM branches WHERE tenant_id = :tenant_id AND id = :branch_id AND active = true",
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("branch_id", branchId),
                (rs, rowNum) -> 1);
        return !rows.isEmpty();
    }

    @Override
    public boolean hasBranchAccess(UUID tenantId, UUID actorUserId, UUID branchId) {
        Integer adminCount = jdbc.queryForObject("""
                SELECT count(*)
                FROM user_roles ur
                JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                WHERE ur.tenant_id = :tenant_id AND ur.user_id = :user_id AND upper(r.name) = 'ADMINISTRADOR'
                """,
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("user_id", actorUserId),
                Integer.class);
        if (adminCount != null && adminCount > 0) {
            return true;
        }
        Integer assignedCount = jdbc.queryForObject("""
                SELECT count(*)
                FROM user_branches
                WHERE tenant_id = :tenant_id AND user_id = :user_id AND branch_id = :branch_id
                """,
                new MapSqlParameterSource()
                        .addValue("tenant_id", tenantId)
                        .addValue("user_id", actorUserId)
                        .addValue("branch_id", branchId),
                Integer.class);
        return assignedCount != null && assignedCount > 0;
    }

    @Override
    public Optional<ProductLookupInfo> findProductInfo(UUID tenantId, UUID productId) {
        String sql = """
                SELECT id, sku, name, active, requires_batch
                FROM products
                WHERE tenant_id = :tenant_id AND id = :product_id
                """;
        List<ProductLookupInfo> rows = jdbc.query(
                sql,
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("product_id", productId),
                (rs, rowNum) -> new ProductLookupInfo(
                        rs.getObject("id", UUID.class),
                        rs.getString("sku"),
                        rs.getString("name"),
                        rs.getBoolean("active"),
                        rs.getBoolean("requires_batch")));
        return rows.stream().findFirst();
    }

    @Override
    public boolean batchBelongsToBranchProduct(UUID tenantId, UUID branchId, UUID productId, UUID batchId) {
        String sql = """
                SELECT 1
                FROM product_batches
                WHERE tenant_id = :tenant_id
                  AND branch_id = :branch_id
                  AND product_id = :product_id
                  AND id = :batch_id
                """;
        List<Integer> rows = jdbc.query(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenant_id", tenantId)
                        .addValue("branch_id", branchId)
                        .addValue("product_id", productId)
                        .addValue("batch_id", batchId),
                (rs, rowNum) -> 1);
        return !rows.isEmpty();
    }

    @Override
    public Optional<ConsultationContext> findConsultationContext(UUID tenantId, UUID consultationId) {
        String sql = """
                SELECT id, patient_id, branch_id, status, appointment_id
                FROM consultations
                WHERE tenant_id = :tenant_id AND id = :id
                """;
        List<ConsultationContext> rows = jdbc.query(
                sql,
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("id", consultationId),
                (rs, rowNum) -> new ConsultationContext(
                        rs.getObject("id", UUID.class),
                        rs.getObject("patient_id", UUID.class),
                        rs.getObject("branch_id", UUID.class),
                        rs.getString("status"),
                        rs.getObject("appointment_id", UUID.class)));
        return rows.stream().findFirst();
    }

    @Override
    public boolean appointmentBelongsToPatient(UUID tenantId, UUID patientId, UUID appointmentId) {
        String sql = """
                SELECT 1 FROM appointments
                WHERE tenant_id = :tenant_id AND patient_id = :patient_id AND id = :id
                """;
        List<Integer> rows = jdbc.query(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenant_id", tenantId)
                        .addValue("patient_id", patientId)
                        .addValue("id", appointmentId),
                (rs, rowNum) -> 1);
        return !rows.isEmpty();
    }

    @Override
    public Optional<AppointmentContext> findAppointmentContext(UUID tenantId, UUID appointmentId) {
        String sql = """
                SELECT id, patient_id, branch_id, appointment_type, status
                FROM appointments
                WHERE tenant_id = :tenant_id AND id = :id
                """;
        List<AppointmentContext> rows = jdbc.query(
                sql,
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("id", appointmentId),
                (rs, rowNum) -> new AppointmentContext(
                        rs.getObject("id", UUID.class),
                        rs.getObject("patient_id", UUID.class),
                        rs.getObject("branch_id", UUID.class),
                        rs.getString("appointment_type"),
                        rs.getString("status")));
        return rows.stream().findFirst();
    }

    @Override
    public Optional<PrescriptionItemContext> findPrescriptionItemContext(UUID tenantId, UUID prescriptionItemId) {
        String sql = """
                SELECT pi.id, p.consultation_id, c.patient_id, pi.product_id
                FROM prescription_items pi
                JOIN prescriptions p ON p.tenant_id = pi.tenant_id AND p.id = pi.prescription_id
                JOIN consultations c ON c.tenant_id = p.tenant_id AND c.id = p.consultation_id
                WHERE pi.tenant_id = :tenant_id AND pi.id = :id
                """;
        List<PrescriptionItemContext> rows = jdbc.query(
                sql,
                new MapSqlParameterSource().addValue("tenant_id", tenantId).addValue("id", prescriptionItemId),
                (rs, rowNum) -> new PrescriptionItemContext(
                        rs.getObject("id", UUID.class),
                        rs.getObject("consultation_id", UUID.class),
                        rs.getObject("patient_id", UUID.class),
                        rs.getObject("product_id", UUID.class)));
        return rows.stream().findFirst();
    }

    @Override
    public void insertClinicalDispensation(
            UUID id,
            UUID tenantId,
            String sourceType,
            UUID sourceId,
            UUID branchId,
            UUID productId,
            UUID batchId,
            BigDecimal quantity,
            UUID inventoryMovementId,
            Instant dispensedAt) {
        String sql = """
                INSERT INTO clinical_inventory_dispensations (
                    id, tenant_id, source_type, source_id, branch_id, product_id,
                    batch_id, quantity, inventory_movement_id, dispensed_at, created_at
                ) VALUES (
                    :id, :tenant_id, :source_type, :source_id, :branch_id, :product_id,
                    :batch_id, :quantity, :inventory_movement_id, :dispensed_at, :created_at
                )
                """;
        Timestamp ts = Timestamp.from(dispensedAt);
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("id", id)
                .addValue("tenant_id", tenantId)
                .addValue("source_type", sourceType)
                .addValue("source_id", sourceId)
                .addValue("branch_id", branchId)
                .addValue("product_id", productId)
                .addValue("batch_id", batchId)
                .addValue("quantity", quantity)
                .addValue("inventory_movement_id", inventoryMovementId)
                .addValue("dispensed_at", ts)
                .addValue("created_at", ts));
    }
}
