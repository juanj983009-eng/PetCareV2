package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientVaccinationUseCase.CorrectPatientVaccinationCommand;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

record CorrectPatientVaccinationRequest(
        @NotBlank(message = "La justificación de la corrección es obligatoria.")
        @Size(max = 250) String correctionReason,
        @NotBlank(message = "El nombre de la vacuna es obligatorio.")
        @Size(max = 150) String vaccineName,
        @Size(max = 100) String manufacturer,
        @Size(max = 100) String batchNumber,
        LocalDate expirationDate,
        @DecimalMin(value = "0.001") BigDecimal doseQuantity,
        @Size(max = 40) String doseUnit,
        @Size(max = 50) String route,
        Instant administeredAt,
        LocalDate nextDueDate,
        @Size(max = 2000) String adverseReactions,
        @Size(max = 2000) String notes,
        @Size(max = 150) String externalSource) {

    CorrectPatientVaccinationCommand toCommand() {
        return new CorrectPatientVaccinationCommand(
                correctionReason, vaccineName, manufacturer, batchNumber, expirationDate,
                doseQuantity, doseUnit, route, administeredAt, nextDueDate,
                adverseReactions, notes, externalSource);
    }
}
