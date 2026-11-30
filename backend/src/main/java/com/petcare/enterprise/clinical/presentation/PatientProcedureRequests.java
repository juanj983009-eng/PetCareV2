package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.AddProcedureFollowUpCommand;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.CancelProcedureCommand;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.CompleteProcedureCommand;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.CorrectProcedureCommand;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.ProcedureMaterialCommand;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.RegisterProcedureCommand;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.StartProcedureCommand;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.UpdateScheduledProcedureCommand;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

final class PatientProcedureRequests {

    private PatientProcedureRequests() {}

    record MaterialRequest(
            @NotNull UUID productId,
            UUID batchId,
            @NotNull @DecimalMin("0.001") BigDecimal quantity,
            UUID prescriptionItemId,
            Boolean consumeInventory,
            @Size(max = 500) String notes) {

        ProcedureMaterialCommand toCommand() {
            return new ProcedureMaterialCommand(productId, batchId, quantity, prescriptionItemId, consumeInventory, notes);
        }
    }

    record RegisterRequest(
            UUID branchId,
            UUID consultationId,
            UUID appointmentId,
            @NotBlank @Size(max = 40) String procedureType,
            @NotBlank @Size(max = 180) String procedureName,
            @Size(max = 2000) String description,
            @Size(max = 2000) String clinicalIndication,
            @NotBlank @Size(max = 30) String originType,
            @Size(max = 150) String externalSource,
            @Size(max = 20) String status,
            Instant scheduledFor,
            Instant startedAt,
            Instant completedAt,
            @Size(max = 1500) String anesthesiaProtocol,
            @Size(max = 30) String asaRiskClassification,
            @Size(max = 1500) String surgicalApproach,
            @Size(max = 2000) String preObservations,
            @Size(max = 2000) String findings,
            @Size(max = 2000) String results,
            @Size(max = 2000) String complications,
            @Size(max = 2000) String postOpInstructions,
            LocalDate nextFollowUpDate,
            @Size(max = 30) String followUpStatus,
            @Valid List<MaterialRequest> materials,
            @Size(max = 100) String idempotencyKey) {

        RegisterProcedureCommand toCommand() {
            List<ProcedureMaterialCommand> mats = materials == null
                    ? List.of()
                    : materials.stream().map(MaterialRequest::toCommand).toList();
            return new RegisterProcedureCommand(
                    branchId, consultationId, appointmentId, procedureType, procedureName,
                    description, clinicalIndication, originType, externalSource, status,
                    scheduledFor, startedAt, completedAt, anesthesiaProtocol, asaRiskClassification,
                    surgicalApproach, preObservations, findings, results, complications,
                    postOpInstructions, nextFollowUpDate, followUpStatus, mats, idempotencyKey);
        }
    }

    record UpdateScheduledRequest(
            @Size(max = 40) String procedureType,
            @NotBlank @Size(max = 180) String procedureName,
            @Size(max = 2000) String description,
            @Size(max = 2000) String clinicalIndication,
            Instant scheduledFor,
            @Size(max = 1500) String anesthesiaProtocol,
            @Size(max = 30) String asaRiskClassification,
            @Size(max = 1500) String surgicalApproach,
            @Size(max = 2000) String preObservations,
            @Valid List<MaterialRequest> materials) {

        UpdateScheduledProcedureCommand toCommand() {
            List<ProcedureMaterialCommand> mats = materials == null
                    ? null
                    : materials.stream().map(MaterialRequest::toCommand).toList();
            return new UpdateScheduledProcedureCommand(
                    procedureType, procedureName, description, clinicalIndication, scheduledFor,
                    anesthesiaProtocol, asaRiskClassification, surgicalApproach, preObservations, mats);
        }
    }

    record StartRequest(
            Instant startedAt,
            @Size(max = 1500) String anesthesiaProtocol,
            @Size(max = 30) String asaRiskClassification,
            @Size(max = 1500) String surgicalApproach,
            @Size(max = 2000) String preObservations) {

        StartProcedureCommand toCommand() {
            return new StartProcedureCommand(startedAt, anesthesiaProtocol, asaRiskClassification, surgicalApproach, preObservations);
        }
    }

    record CompleteRequest(
            Instant completedAt,
            @Size(max = 1500) String anesthesiaProtocol,
            @Size(max = 30) String asaRiskClassification,
            @Size(max = 1500) String surgicalApproach,
            @Size(max = 2000) String findings,
            @Size(max = 2000) String results,
            @Size(max = 2000) String complications,
            @Size(max = 2000) String postOpInstructions,
            LocalDate nextFollowUpDate,
            @Size(max = 30) String followUpStatus,
            @Valid List<MaterialRequest> materials) {

        CompleteProcedureCommand toCommand() {
            List<ProcedureMaterialCommand> mats = materials == null
                    ? List.of()
                    : materials.stream().map(MaterialRequest::toCommand).toList();
            return new CompleteProcedureCommand(
                    completedAt, anesthesiaProtocol, asaRiskClassification, surgicalApproach,
                    findings, results, complications, postOpInstructions, nextFollowUpDate, followUpStatus, mats);
        }
    }

    record CancelRequest(@NotBlank @Size(max = 250) String cancellationReason) {
        CancelProcedureCommand toCommand() {
            return new CancelProcedureCommand(cancellationReason);
        }
    }

    record FollowUpRequest(
            @NotBlank @Size(max = 30) String followUpStatus,
            @NotBlank @Size(max = 2000) String recoveryNotes,
            @Size(max = 2000) String complications,
            @Size(max = 2000) String postOpInstructions,
            LocalDate nextFollowUpDate) {

        AddProcedureFollowUpCommand toCommand() {
            return new AddProcedureFollowUpCommand(
                    followUpStatus, recoveryNotes, complications, postOpInstructions, nextFollowUpDate);
        }
    }

    record CorrectRequest(
            @NotBlank @Size(max = 250) String correctionReason,
            @Size(max = 180) String procedureName,
            @Size(max = 2000) String description,
            @Size(max = 2000) String clinicalIndication,
            @Size(max = 1500) String anesthesiaProtocol,
            @Size(max = 30) String asaRiskClassification,
            @Size(max = 1500) String surgicalApproach,
            @Size(max = 2000) String preObservations,
            @Size(max = 2000) String findings,
            @Size(max = 2000) String results,
            @Size(max = 2000) String complications,
            @Size(max = 2000) String postOpInstructions,
            LocalDate nextFollowUpDate) {

        CorrectProcedureCommand toCommand() {
            return new CorrectProcedureCommand(
                    correctionReason, procedureName, description, clinicalIndication,
                    anesthesiaProtocol, asaRiskClassification, surgicalApproach,
                    preObservations, findings, results, complications, postOpInstructions, nextFollowUpDate);
        }
    }
}
