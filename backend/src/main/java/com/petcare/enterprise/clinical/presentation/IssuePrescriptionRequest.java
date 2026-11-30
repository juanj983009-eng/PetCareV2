package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.ConsultationUseCase.IssuePrescriptionCommand;
import com.petcare.enterprise.clinical.application.ConsultationUseCase.PrescriptionItemCommand;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;

public record IssuePrescriptionRequest(
        @Size(max = 2000, message = "Las indicaciones generales no deben exceder los 2000 caracteres.")
        String generalInstructions,
        @NotEmpty(message = "La prescripción debe incluir al menos un medicamento.")
        List<@NotNull(message = "La línea de prescripción es obligatoria.") @Valid PrescriptionItemRequest> items,
        String idempotencyKey,
        Boolean deductStock,
        UUID productId) {

    IssuePrescriptionCommand toCommand() {
        List<PrescriptionItemCommand> itemCommands = items != null
                ? items.stream().map(it -> it != null ? it.toCommand() : null).toList()
                : List.of();
        return new IssuePrescriptionCommand(
                generalInstructions,
                itemCommands,
                idempotencyKey,
                deductStock,
                productId);
    }
}
