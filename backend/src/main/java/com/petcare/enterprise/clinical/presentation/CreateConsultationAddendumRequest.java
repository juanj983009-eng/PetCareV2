package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.ConsultationUseCase.CreateAddendumCommand;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

record CreateConsultationAddendumRequest(
        @NotBlank(message = "La justificación de la adenda es obligatoria.")
        @Size(max = 250, message = "La justificación excede los 250 caracteres.")
        String reason,
        @NotBlank(message = "El contenido de la adenda es obligatorio.")
        @Size(max = 4000, message = "El contenido de la adenda excede los 4000 caracteres.")
        String content) {

    CreateAddendumCommand toCommand() {
        return new CreateAddendumCommand(reason, content);
    }
}
