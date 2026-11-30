package com.petcare.enterprise.clinical.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface PatientProcedureUseCase {

    PatientProcedurePage listByPatient(
            UUID patientId,
            String procedureType,
            String status,
            String followUpStatus,
            int page,
            int size);

    PatientProcedureDetail getById(UUID patientId, UUID procedureId);

    List<ProcedureMaterialSummary> listMaterials(UUID patientId, UUID procedureId);

    PatientProcedureDetail register(UUID patientId, RegisterProcedureCommand command);

    PatientProcedureDetail updateScheduled(UUID patientId, UUID procedureId, UpdateScheduledProcedureCommand command);

    PatientProcedureDetail startExecution(UUID patientId, UUID procedureId, StartProcedureCommand command);

    PatientProcedureDetail complete(UUID patientId, UUID procedureId, CompleteProcedureCommand command);

    PatientProcedureDetail cancel(UUID patientId, UUID procedureId, CancelProcedureCommand command);

    PatientProcedureDetail addFollowUp(UUID patientId, UUID procedureId, AddProcedureFollowUpCommand command);

    PatientProcedureDetail correct(UUID patientId, UUID procedureId, CorrectProcedureCommand command);

    record ProcedureMaterialCommand(
            UUID productId,
            UUID batchId,
            BigDecimal quantity,
            UUID prescriptionItemId,
            Boolean consumeInventory,
            String notes) {
    }

    record RegisterProcedureCommand(
            UUID branchId,
            UUID consultationId,
            UUID appointmentId,
            String procedureType,
            String procedureName,
            String description,
            String clinicalIndication,
            String originType,
            String externalSource,
            String status,
            Instant scheduledFor,
            Instant startedAt,
            Instant completedAt,
            String anesthesiaProtocol,
            String asaRiskClassification,
            String surgicalApproach,
            String preObservations,
            String findings,
            String results,
            String complications,
            String postOpInstructions,
            LocalDate nextFollowUpDate,
            String followUpStatus,
            List<ProcedureMaterialCommand> materials,
            String idempotencyKey) {
    }

    record UpdateScheduledProcedureCommand(
            String procedureType,
            String procedureName,
            String description,
            String clinicalIndication,
            Instant scheduledFor,
            String anesthesiaProtocol,
            String asaRiskClassification,
            String surgicalApproach,
            String preObservations,
            List<ProcedureMaterialCommand> materials) {
    }

    record StartProcedureCommand(
            Instant startedAt,
            String anesthesiaProtocol,
            String asaRiskClassification,
            String surgicalApproach,
            String preObservations) {
    }

    record CompleteProcedureCommand(
            Instant completedAt,
            String anesthesiaProtocol,
            String asaRiskClassification,
            String surgicalApproach,
            String findings,
            String results,
            String complications,
            String postOpInstructions,
            LocalDate nextFollowUpDate,
            String followUpStatus,
            List<ProcedureMaterialCommand> materials) {
    }

    record CancelProcedureCommand(
            String cancellationReason) {
    }

    record AddProcedureFollowUpCommand(
            String followUpStatus,
            String recoveryNotes,
            String complications,
            String postOpInstructions,
            LocalDate nextFollowUpDate) {
    }

    record CorrectProcedureCommand(
            String correctionReason,
            String procedureName,
            String description,
            String clinicalIndication,
            String anesthesiaProtocol,
            String asaRiskClassification,
            String surgicalApproach,
            String preObservations,
            String findings,
            String results,
            String complications,
            String postOpInstructions,
            LocalDate nextFollowUpDate) {
    }

    record ProcedureMaterialSummary(
            UUID id,
            UUID productId,
            String productSku,
            String productName,
            UUID batchId,
            String batchNumber,
            BigDecimal quantity,
            String unitOfMeasure,
            UUID prescriptionItemId,
            boolean consumeInventory,
            boolean inventoryConsumed,
            Instant inventoryConsumedAt,
            String notes) {
    }

    record ProcedureFollowUpSummary(
            UUID id,
            String followUpStatus,
            String recoveryNotes,
            String complications,
            String postOpInstructions,
            LocalDate nextFollowUpDate,
            UUID recordedBy,
            String recordedByName,
            Instant recordedAt) {
    }

    record ProcedureCorrectionSummary(
            UUID id,
            UUID correctedBy,
            String correctedByName,
            String correctionReason,
            Instant createdAt) {
    }

    record PatientProcedureSummary(
            UUID id,
            UUID patientId,
            UUID branchId,
            String branchName,
            UUID consultationId,
            UUID appointmentId,
            String procedureType,
            String procedureName,
            String status,
            String followUpStatus,
            String originType,
            String externalSource,
            UUID responsibleVeterinarianId,
            String responsibleVeterinarianName,
            Instant scheduledFor,
            Instant startedAt,
            Instant completedAt,
            Instant cancelledAt,
            LocalDate nextFollowUpDate,
            boolean inventoryConsumed,
            int materialsCount,
            int followUpsCount,
            int correctionsCount,
            Instant createdAt,
            Instant updatedAt) {
    }

    record PatientProcedureDetail(
            UUID id,
            UUID patientId,
            UUID branchId,
            String branchName,
            UUID consultationId,
            UUID appointmentId,
            String procedureType,
            String procedureName,
            String description,
            String clinicalIndication,
            String status,
            String followUpStatus,
            String originType,
            String externalSource,
            UUID responsibleVeterinarianId,
            String responsibleVeterinarianName,
            Instant scheduledFor,
            Instant startedAt,
            UUID startedBy,
            Instant completedAt,
            UUID completedBy,
            Instant cancelledAt,
            UUID cancelledBy,
            String cancellationReason,
            String anesthesiaProtocol,
            String asaRiskClassification,
            String surgicalApproach,
            String preObservations,
            String findings,
            String results,
            String complications,
            String postOpInstructions,
            LocalDate nextFollowUpDate,
            boolean inventoryConsumed,
            Instant inventoryConsumedAt,
            List<ProcedureMaterialSummary> materials,
            List<ProcedureFollowUpSummary> followUps,
            List<ProcedureCorrectionSummary> corrections,
            Instant createdAt,
            Instant updatedAt) {
    }

    record PatientProcedurePage(
            List<PatientProcedureSummary> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {
    }
}
