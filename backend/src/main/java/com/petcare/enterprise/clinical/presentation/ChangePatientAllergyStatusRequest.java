package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientAllergyUseCase.ChangePatientAllergyStatusCommand;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

record ChangePatientAllergyStatusRequest(
        @NotBlank(message = "El nuevo estado es obligatorio.")
        @Size(max = 20, message = "El estado excede los 20 caracteres.")
        String status,
        @Size(max = 2000, message = "Las observaciones exceden los 2000 caracteres.")
        String notes) {

    ChangePatientAllergyStatusCommand toCommand() {
        return new ChangePatientAllergyStatusCommand(status, notes);
    }
}
