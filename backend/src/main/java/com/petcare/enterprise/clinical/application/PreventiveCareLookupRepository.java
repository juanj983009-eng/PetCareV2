package com.petcare.enterprise.clinical.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface PreventiveCareLookupRepository {

    boolean patientExists(UUID tenantId, UUID patientId);

    boolean branchExists(UUID tenantId, UUID branchId);

    boolean hasBranchAccess(UUID tenantId, UUID actorUserId, UUID branchId);

    Optional<ProductLookupInfo> findProductInfo(UUID tenantId, UUID productId);

    boolean batchBelongsToBranchProduct(UUID tenantId, UUID branchId, UUID productId, UUID batchId);

    Optional<ConsultationContext> findConsultationContext(UUID tenantId, UUID consultationId);

    boolean appointmentBelongsToPatient(UUID tenantId, UUID patientId, UUID appointmentId);

    Optional<AppointmentContext> findAppointmentContext(UUID tenantId, UUID appointmentId);

    Optional<PrescriptionItemContext> findPrescriptionItemContext(UUID tenantId, UUID prescriptionItemId);

    void insertClinicalDispensation(
            UUID id,
            UUID tenantId,
            String sourceType,
            UUID sourceId,
            UUID branchId,
            UUID productId,
            UUID batchId,
            BigDecimal quantity,
            UUID inventoryMovementId,
            Instant dispensedAt);

    record ConsultationContext(
            UUID id,
            UUID patientId,
            UUID branchId,
            String status,
            UUID appointmentId) {
    }

    record ProductLookupInfo(
            UUID id,
            String sku,
            String name,
            boolean active,
            boolean requiresBatch) {
    }

    record AppointmentContext(
            UUID id,
            UUID patientId,
            UUID branchId,
            String appointmentType,
            String status) {
    }

    record PrescriptionItemContext(
            UUID id,
            UUID consultationId,
            UUID patientId,
            UUID productId) {
    }
}
