package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.ConsultationUseCase.UpdateDiagnosisCommand;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

record UpdateDiagnosisRequest(
        @NotBlank(message = "La descripción del diagnóstico es obligatoria.")
        @Size(max = 300, message = "La descripción no debe exceder los 300 caracteres.")
        String description,
        @NotBlank(message = "El tipo de diagnóstico es obligatorio.")
        String diagnosisType,
        @Size(max = 50, message = "El código del diagnóstico no debe exceder los 50 caracteres.")
        String code,
        @Size(max = 2000, message = "Las notas del diagnóstico no deben exceder los 2000 caracteres.")
        String notes) {

    UpdateDiagnosisCommand toCommand() {
        return new UpdateDiagnosisCommand(description, diagnosisType, code, notes);
    }
}
