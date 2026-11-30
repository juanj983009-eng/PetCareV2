package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientDewormingUseCase.PatientDewormingPage;
import com.petcare.enterprise.clinical.application.PatientDewormingUseCase.PatientDewormingSummary;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

record PatientDewormingResponse(
        UUID id,
        UUID patientId,
        UUID branchId,
        String branchName,
        UUID consultationId,
        UUID veterinarianId,
        String veterinarianFullName,
        UUID recordedBy,
        String recordedByFullName,
        String dewormingType,
        String productName,
        String activeIngredient,
        UUID productId,
        UUID batchId,
        String batchNumber,
        LocalDate expirationDate,
        BigDecimal doseQuantity,
        String doseUnit,
        String route,
        BigDecimal referenceWeightKg,
        Instant administeredAt,
        LocalDate nextDueDate,
        String controlStatus,
        String adverseReactions,
        String notes,
        String originType,
        String externalSource,
        String status,
        UUID prescriptionItemId,
        boolean consumeInventory,
        boolean inventoryConsumed,
        Instant inventoryConsumedAt,
        UUID correctionOfId,
        String correctionReason,
        Instant createdAt,
        Instant updatedAt) {

    static PatientDewormingResponse from(PatientDewormingSummary s) {
        return new PatientDewormingResponse(
                s.id(), s.patientId(), s.branchId(), s.branchName(), s.consultationId(),
                s.veterinarianId(), s.veterinarianFullName(), s.recordedBy(), s.recordedByFullName(),
                s.dewormingType(), s.productName(), s.activeIngredient(), s.productId(), s.batchId(), s.batchNumber(),
                s.expirationDate(), s.doseQuantity(), s.doseUnit(), s.route(), s.referenceWeightKg(),
                s.administeredAt(), s.nextDueDate(), s.controlStatus(), s.adverseReactions(), s.notes(),
                s.originType(), s.externalSource(), s.status(), s.prescriptionItemId(),
                s.consumeInventory(), s.inventoryConsumed(), s.inventoryConsumedAt(),
                s.correctionOfId(), s.correctionReason(), s.createdAt(), s.updatedAt());
    }

    record PageResponse(
            List<PatientDewormingResponse> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {

        static PageResponse from(PatientDewormingPage p) {
            return new PageResponse(
                    p.content().stream().map(PatientDewormingResponse::from).toList(),
                    p.page(), p.size(), p.totalElements(), p.totalPages());
        }
    }
}
