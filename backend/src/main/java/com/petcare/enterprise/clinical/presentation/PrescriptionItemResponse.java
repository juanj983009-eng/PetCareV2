package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.ConsultationUseCase.PrescriptionItemSummary;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

public record PrescriptionItemResponse(
        UUID id,
        UUID prescriptionId,
        int itemOrder,
        String medicationName,
        String dosage,
        String frequency,
        String duration,
        String route,
        String instructions,
        UUID productId,
        BigDecimal dispenseQuantity,
        UUID specifiedBatchId,
        boolean dispensed,
        Instant dispensedAt,
        Instant createdAt) {

    public PrescriptionItemResponse(
            UUID id,
            UUID prescriptionId,
            int itemOrder,
            String medicationName,
            String dosage,
            String frequency,
            String duration,
            String route,
            String instructions,
            Instant createdAt) {
        this(id, prescriptionId, itemOrder, medicationName, dosage, frequency, duration, route, instructions, null, null, null, false, null, createdAt);
    }

    public static PrescriptionItemResponse from(PrescriptionItemSummary summary) {
        return new PrescriptionItemResponse(
                summary.id(),
                summary.prescriptionId(),
                summary.itemOrder(),
                summary.medicationName(),
                summary.dosage(),
                summary.frequency(),
                summary.duration(),
                summary.route(),
                summary.instructions(),
                summary.productId(),
                summary.dispenseQuantity(),
                summary.specifiedBatchId(),
                summary.dispensed(),
                summary.dispensedAt(),
                summary.createdAt());
    }
}
