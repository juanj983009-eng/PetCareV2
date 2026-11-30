package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.CompleteTreatmentCommand;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.CorrectionCommand;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.FollowUpCommand;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.LinkPrescriptionsCommand;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.RegisterTreatmentCommand;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TransitionTreatmentCommand;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.UpdateTreatmentCommand;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

final class PatientTreatmentRequests {

    private PatientTreatmentRequests() {
    }

    record RegisterRequest(
            UUID branchId,
            UUID consultationId,
            UUID procedureId,
            UUID nextControlAppointmentId,
            UUID responsibleVeterinarianId,
            @NotBlank(message = "El nombre del tratamiento es obligatorio.")
            @Size(max = 180, message = "El nombre del tratamiento no debe superar 180 caracteres.")
            String treatmentName,
            @Size(max = 300, message = "El objetivo clínico no debe superar 300 caracteres.")
            String clinicalObjective,
            @Size(max = 4000, message = "La descripción no debe superar 4000 caracteres.")
            String description,
            @NotBlank(message = "El origen del registro es obligatorio.")
            String originType,
            @Size(max = 150, message = "La fuente externa no debe superar 150 caracteres.")
            String externalSource,
            String status,
            LocalDate startDate,
            LocalDate expectedEndDate,
            LocalDate actualEndDate,
            LocalDate nextFollowUpDate,
            List<UUID> prescriptionIds,
            List<UUID> diagnosisIds,
            @Size(max = 100, message = "La clave de idempotencia no debe superar 100 caracteres.")
            String idempotencyKey) {

        RegisterTreatmentCommand toCommand() {
            return new RegisterTreatmentCommand(
                    branchId,
                    consultationId,
                    procedureId,
                    nextControlAppointmentId,
                    responsibleVeterinarianId,
                    treatmentName,
                    clinicalObjective,
                    description,
                    originType,
                    externalSource,
                    status,
                    startDate,
                    expectedEndDate,
                    actualEndDate,
                    nextFollowUpDate,
                    prescriptionIds,
                    diagnosisIds,
                    idempotencyKey);
        }
    }

    record UpdateRequest(
            UUID responsibleVeterinarianId,
            UUID procedureId,
            UUID nextControlAppointmentId,
            @NotBlank(message = "El nombre del tratamiento es obligatorio.")
            @Size(max = 180, message = "El nombre del tratamiento no debe superar 180 caracteres.")
            String treatmentName,
            @Size(max = 300, message = "El objetivo clínico no debe superar 300 caracteres.")
            String clinicalObjective,
            @Size(max = 4000, message = "La descripción no debe superar 4000 caracteres.")
            String description,
            @Size(max = 150, message = "La fuente externa no debe superar 150 caracteres.")
            String externalSource,
            LocalDate startDate,
            LocalDate expectedEndDate,
            LocalDate nextFollowUpDate,
            List<UUID> diagnosisIds,
            Integer expectedVersion) {

        UpdateTreatmentCommand toCommand() {
            return new UpdateTreatmentCommand(
                    responsibleVeterinarianId,
                    procedureId,
                    nextControlAppointmentId,
                    treatmentName,
                    clinicalObjective,
                    description,
                    externalSource,
                    startDate,
                    expectedEndDate,
                    nextFollowUpDate,
                    diagnosisIds,
                    expectedVersion);
        }
    }

    record LinkPrescriptionsRequest(
            @NotEmpty(message = "Debes seleccionar al menos una prescripción.")
            List<UUID> prescriptionIds,
            @Size(max = 250, message = "Las notas no deben superar 250 caracteres.")
            String notes) {

        LinkPrescriptionsCommand toCommand() {
            return new LinkPrescriptionsCommand(prescriptionIds, notes);
        }
    }

    record TransitionRequest(
            @Size(max = 250, message = "El motivo no debe superar 250 caracteres.")
            String reason,
            LocalDate effectiveDate,
            Integer expectedVersion) {

        TransitionTreatmentCommand toCommand() {
            return new TransitionTreatmentCommand(reason, effectiveDate, expectedVersion);
        }
    }

    record CompleteRequest(
            LocalDate actualEndDate,
            @Size(max = 250, message = "El motivo no debe superar 250 caracteres.")
            String reason,
            Integer expectedVersion) {

        CompleteTreatmentCommand toCommand() {
            return new CompleteTreatmentCommand(actualEndDate, reason, expectedVersion);
        }
    }

    record FollowUpRequest(
            UUID consultationId,
            UUID responsibleVeterinarianId,
            UUID nextControlAppointmentId,
            @NotBlank(message = "La evolución clínica es obligatoria.")
            String evolutionStatus,
            @NotBlank(message = "Las observaciones clínicas verificadas son obligatorias.")
            @Size(max = 4000, message = "Las observaciones clínicas no deben superar 4000 caracteres.")
            String clinicalObservations,
            @Size(max = 2000, message = "La información reportada por el propietario no debe superar 2000 caracteres.")
            String ownerReportedNotes,
            String reportedCompliance,
            @Size(max = 2000, message = "Las reacciones adversas no deben superar 2000 caracteres.")
            String adverseReactions,
            @Size(max = 2000, message = "Los cambios indicados no deben superar 2000 caracteres.")
            String indicatedChanges,
            LocalDate nextFollowUpDate,
            Instant followUpAt) {

        FollowUpCommand toCommand() {
            return new FollowUpCommand(
                    consultationId,
                    responsibleVeterinarianId,
                    nextControlAppointmentId,
                    evolutionStatus,
                    clinicalObservations,
                    ownerReportedNotes,
                    reportedCompliance,
                    adverseReactions,
                    indicatedChanges,
                    nextFollowUpDate,
                    followUpAt);
        }
    }

    record CorrectionRequest(
            @NotBlank(message = "El motivo de corrección es obligatorio.")
            @Size(max = 250, message = "El motivo de corrección no debe superar 250 caracteres.")
            String correctionReason,
            @Size(max = 180, message = "El nombre del tratamiento no debe superar 180 caracteres.")
            String treatmentName,
            @Size(max = 300, message = "El objetivo clínico no debe superar 300 caracteres.")
            String clinicalObjective,
            @Size(max = 4000, message = "La descripción no debe superar 4000 caracteres.")
            String description,
            LocalDate startDate,
            LocalDate expectedEndDate,
            LocalDate actualEndDate,
            LocalDate nextFollowUpDate) {

        CorrectionCommand toCommand() {
            return new CorrectionCommand(
                    correctionReason,
                    treatmentName,
                    clinicalObjective,
                    description,
                    startDate,
                    expectedEndDate,
                    actualEndDate,
                    nextFollowUpDate);
        }
    }
}
