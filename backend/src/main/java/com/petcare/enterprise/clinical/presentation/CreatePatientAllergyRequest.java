package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientAllergyUseCase.RegisterPatientAllergyCommand;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

record CreatePatientAllergyRequest(
        @NotBlank(message = "El tipo de alergia es obligatorio.")
        @Size(max = 30, message = "El tipo de alergia excede los 30 caracteres.")
        String allergyType,
        @NotBlank(message = "La sustancia o elemento es obligatorio.")
        @Size(max = 150, message = "La sustancia o elemento excede los 150 caracteres.")
        String allergen,
        @Size(max = 250, message = "La reacción excede los 250 caracteres.")
        String reaction,
        @NotBlank(message = "La gravedad clínica es obligatoria.")
        @Size(max = 20, message = "La gravedad clínica excede los 20 caracteres.")
        String severity,
        @Size(max = 2000, message = "Las observaciones exceden los 2000 caracteres.")
        String notes) {

    RegisterPatientAllergyCommand toCommand() {
        return new RegisterPatientAllergyCommand(allergyType, allergen, reaction, severity, notes);
    }
}
