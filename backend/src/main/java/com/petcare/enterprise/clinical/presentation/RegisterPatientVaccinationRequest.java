package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientVaccinationUseCase.RegisterPatientVaccinationCommand;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

record RegisterPatientVaccinationRequest(
        UUID branchId,
        UUID consultationId,
        UUID appointmentId,
        @NotBlank(message = "El nombre de la vacuna es obligatorio.")
        @Size(max = 150, message = "El nombre de la vacuna excede los 150 caracteres.")
        String vaccineName,
        @Size(max = 100) String manufacturer,
        UUID productId,
        UUID batchId,
        @Size(max = 100) String batchNumber,
        LocalDate expirationDate,
        @DecimalMin(value = "0.001", message = "La dosis debe ser mayor a cero.") BigDecimal doseQuantity,
        @Size(max = 40) String doseUnit,
        @Size(max = 50) String route,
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
        @DecimalMin(value = "0.001", message = "La cantidad de inventario debe ser mayor a cero.") BigDecimal inventoryQuantity,
        @Size(max = 100) String idempotencyKey) {

    RegisterPatientVaccinationCommand toCommand() {
        return new RegisterPatientVaccinationCommand(
                branchId, consultationId, appointmentId, vaccineName, manufacturer,
                productId, batchId, batchNumber, expirationDate, doseQuantity, doseUnit, route,
                administeredAt, nextDueDate, adverseReactions, notes, originType, externalSource,
                status, prescriptionItemId, Boolean.TRUE.equals(consumeInventory), inventoryQuantity, idempotencyKey);
    }
}
