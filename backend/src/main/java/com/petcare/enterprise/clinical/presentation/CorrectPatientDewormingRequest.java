package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientDewormingUseCase.CorrectPatientDewormingCommand;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

record CorrectPatientDewormingRequest(
        @NotBlank(message = "La justificación de la corrección es obligatoria.")
        @Size(max = 250) String correctionReason,
        @NotBlank(message = "El tipo de desparasitación es obligatorio.")
        @Size(max = 20) String dewormingType,
        @NotBlank(message = "El nombre del producto es obligatorio.")
        @Size(max = 150) String productName,
        @Size(max = 150) String activeIngredient,
        @Size(max = 100) String batchNumber,
        LocalDate expirationDate,
        @DecimalMin(value = "0.001") BigDecimal doseQuantity,
        @Size(max = 40) String doseUnit,
        @Size(max = 50) String route,
        @DecimalMin(value = "0.01") BigDecimal referenceWeightKg,
        Instant administeredAt,
        LocalDate nextDueDate,
        @Size(max = 2000) String adverseReactions,
        @Size(max = 2000) String notes,
        @Size(max = 150) String externalSource) {

    CorrectPatientDewormingCommand toCommand() {
        return new CorrectPatientDewormingCommand(
                correctionReason, dewormingType, productName, activeIngredient, batchNumber, expirationDate,
                doseQuantity, doseUnit, route, referenceWeightKg, administeredAt, nextDueDate,
                adverseReactions, notes, externalSource);
    }
}
