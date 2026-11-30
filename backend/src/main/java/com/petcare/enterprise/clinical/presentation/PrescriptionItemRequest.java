package com.petcare.enterprise.clinical.presentation;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.petcare.enterprise.clinical.application.ConsultationUseCase.PrescriptionItemCommand;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.UUID;

public record PrescriptionItemRequest(
        @NotBlank(message = "El nombre del medicamento es obligatorio.")
        @Size(max = 200, message = "El nombre del medicamento no debe exceder los 200 caracteres.")
        String medicationName,
        @NotBlank(message = "La dosis del medicamento es obligatoria.")
        @Size(max = 100, message = "La dosis no debe exceder los 100 caracteres.")
        String dosage,
        @NotBlank(message = "La frecuencia del medicamento es obligatoria.")
        @Size(max = 100, message = "La frecuencia no debe exceder los 100 caracteres.")
        String frequency,
        @NotBlank(message = "La duración del tratamiento es obligatoria.")
        @Size(max = 100, message = "La duración no debe exceder los 100 caracteres.")
        String duration,
        @Size(max = 50, message = "La vía de administración no debe exceder los 50 caracteres.")
        String route,
        @JsonAlias("specificInstructions")
        @Size(max = 2000, message = "Las indicaciones del medicamento no deben exceder los 2000 caracteres.")
        String instructions,
        Boolean deductStock,
        UUID productId,
        @JsonAlias("dispenseQuantity")
        BigDecimal quantity,
        @JsonAlias("specifiedBatchId")
        UUID batchId) {

    public PrescriptionItemRequest(
            String medicationName,
            String dosage,
            String frequency,
            String duration,
            String route,
            String instructions,
            Boolean deductStock,
            UUID productId) {
        this(medicationName, dosage, frequency, duration, route, instructions, deductStock, productId, null, null);
    }

    PrescriptionItemCommand toCommand() {
        return new PrescriptionItemCommand(
                medicationName,
                dosage,
                frequency,
                duration,
                route,
                instructions,
                deductStock,
                productId,
                quantity,
                batchId);
    }
}
