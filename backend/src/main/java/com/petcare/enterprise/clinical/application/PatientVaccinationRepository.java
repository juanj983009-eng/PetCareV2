package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.clinical.application.PatientVaccinationUseCase.PatientVaccinationSummary;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PatientVaccinationRepository {

    List<PatientVaccinationSummary> findByPatient(
            UUID tenantId,
            UUID patientId,
            String status,
            String originType,
            int limit,
            long offset,
            LocalDate today);

    long countByPatient(UUID tenantId, UUID patientId, String status, String originType);

    List<PatientVaccinationSummary> findCardEntries(UUID tenantId, UUID patientId, LocalDate today);

    Optional<PatientVaccinationSummary> findById(UUID tenantId, UUID patientId, UUID vaccinationId, LocalDate today);

    Optional<PatientVaccinationSummary> findByIdempotencyKey(UUID tenantId, String idempotencyKey, LocalDate today);

    void insert(NewVaccinationRecord record);

    void markInventoryConsumed(
            UUID tenantId,
            UUID vaccinationId,
            UUID batchId,
            String batchNumber,
            LocalDate expirationDate,
            Instant consumedAt);

    void markCorrected(UUID tenantId, UUID vaccinationId, UUID updatedBy, Instant updatedAt);

    record NewVaccinationRecord(
            UUID id,
            UUID tenantId,
            UUID patientId,
            UUID branchId,
            UUID consultationId,
            UUID appointmentId,
            UUID veterinarianId,
            UUID recordedBy,
            String vaccineName,
            String manufacturer,
            UUID productId,
            UUID batchId,
            String batchNumber,
            LocalDate expirationDate,
            BigDecimal doseQuantity,
            String doseUnit,
            String route,
            Instant administeredAt,
            LocalDate nextDueDate,
            String adverseReactions,
            String notes,
            String originType,
            String externalSource,
            String status,
            UUID prescriptionItemId,
            boolean consumeInventory,
            String idempotencyKey,
            UUID correctionOfId,
            String correctionReason,
            Instant timestamp) {
    }
}
