package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientDewormingUseCase.RegisterPatientDewormingCommand;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

record RegisterPatientDewormingRequest(
        UUID branchId,
        UUID consultationId,
        @NotBlank(message = "El tipo de desparasitación es obligatorio.")
        @Size(max = 20) String dewormingType,
        @NotBlank(message = "El nombre del producto es obligatorio.")
        @Size(max = 150) String productName,
        @Size(max = 150) String activeIngredient,
        UUID productId,
        UUID batchId,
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
        @NotBlank(message = "El origen del registro es obligatorio.")
        @Size(max = 30) String originType,
        @Size(max = 150) String externalSource,
        @Size(max = 20) String status,
        UUID prescriptionItemId,
        Boolean consumeInventory,
        @DecimalMin(value = "0.001") BigDecimal inventoryQuantity,
        @Size(max = 100) String idempotencyKey) {

    RegisterPatientDewormingCommand toCommand() {
        return new RegisterPatientDewormingCommand(
                branchId, consultationId, dewormingType, productName, activeIngredient,
                productId, batchId, batchNumber, expirationDate, doseQuantity, doseUnit, route,
                referenceWeightKg, administeredAt, nextDueDate, adverseReactions, notes,
                originType, externalSource, status, prescriptionItemId,
                Boolean.TRUE.equals(consumeInventory), inventoryQuantity, idempotencyKey);
    }
}
