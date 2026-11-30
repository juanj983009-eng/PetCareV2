package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientVaccinationUseCase.PatientVaccinationPage;
import com.petcare.enterprise.clinical.application.PatientVaccinationUseCase.PatientVaccinationSummary;
import com.petcare.enterprise.clinical.application.PatientVaccinationUseCase.VaccinationCardSummary;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

record PatientVaccinationResponse(
        UUID id,
        UUID patientId,
        UUID branchId,
        String branchName,
        UUID consultationId,
        UUID appointmentId,
        UUID veterinarianId,
        String veterinarianFullName,
        UUID recordedBy,
        String recordedByFullName,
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

    static PatientVaccinationResponse from(PatientVaccinationSummary s) {
        return new PatientVaccinationResponse(
                s.id(), s.patientId(), s.branchId(), s.branchName(), s.consultationId(), s.appointmentId(),
                s.veterinarianId(), s.veterinarianFullName(), s.recordedBy(), s.recordedByFullName(),
                s.vaccineName(), s.manufacturer(), s.productId(), s.batchId(), s.batchNumber(),
                s.expirationDate(), s.doseQuantity(), s.doseUnit(), s.route(),
                s.administeredAt(), s.nextDueDate(), s.controlStatus(), s.adverseReactions(), s.notes(),
                s.originType(), s.externalSource(), s.status(), s.prescriptionItemId(),
                s.consumeInventory(), s.inventoryConsumed(), s.inventoryConsumedAt(),
                s.correctionOfId(), s.correctionReason(), s.createdAt(), s.updatedAt());
    }

    record PageResponse(
            List<PatientVaccinationResponse> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {

        static PageResponse from(PatientVaccinationPage p) {
            return new PageResponse(
                    p.content().stream().map(PatientVaccinationResponse::from).toList(),
                    p.page(), p.size(), p.totalElements(), p.totalPages());
        }
    }

    record CardResponse(
            UUID patientId,
            LocalDate generatedOn,
            long totalAdministered,
            long upcomingControls,
            long overdueControls,
            List<PatientVaccinationResponse> entries) {

        static CardResponse from(VaccinationCardSummary c) {
            return new CardResponse(
                    c.patientId(), c.generatedOn(), c.totalAdministered(),
                    c.upcomingControls(), c.overdueControls(),
                    c.entries().stream().map(PatientVaccinationResponse::from).toList());
        }
    }
}
