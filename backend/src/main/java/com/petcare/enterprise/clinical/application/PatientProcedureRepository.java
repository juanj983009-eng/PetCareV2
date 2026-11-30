package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.PatientProcedureDetail;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.PatientProcedureSummary;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.ProcedureMaterialSummary;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PatientProcedureRepository {

    Optional<PatientProcedureDetail> findByIdempotencyKey(UUID tenantId, String idempotencyKey);

    Optional<PatientProcedureDetail> findDetailById(UUID tenantId, UUID patientId, UUID procedureId);

    Optional<PatientProcedureDetail> lockAndFindDetailById(UUID tenantId, UUID patientId, UUID procedureId);

    long countByPatient(UUID tenantId, UUID patientId, String procedureType, String status, String followUpStatus);

    List<PatientProcedureSummary> findByPatient(
            UUID tenantId,
            UUID patientId,
            String procedureType,
            String status,
            String followUpStatus,
            int limit,
            long offset);

    List<ProcedureMaterialSummary> findMaterialsByProcedure(UUID tenantId, UUID procedureId);

    void insertProcedure(NewProcedureRecord record);

    boolean insertProcedureIfAbsent(NewProcedureRecord record);

    void replacePlannedMaterials(UUID tenantId, UUID procedureId, List<NewProcedureMaterialRecord> materials);

    void insertMaterial(NewProcedureMaterialRecord material);

    void updateScheduledProcedure(UpdateScheduledProcedureRecord record);

    void markStarted(UUID tenantId, UUID procedureId, UUID actorUserId, Instant startedAt,
                     String anesthesiaProtocol, String asaRiskClassification, String surgicalApproach,
                     String preObservations, Instant now);

    void markCompleted(CompleteProcedureRecord record);

    void markCancelled(UUID tenantId, UUID procedureId, UUID actorUserId, Instant cancelledAt,
                       String cancellationReason, Instant now);

    void insertFollowUpAndUpdateProcedure(NewFollowUpRecord record);

    void applyCorrectionAndRecordHistory(ApplyCorrectionRecord record);

    void markMaterialInventoryConsumed(UUID tenantId, UUID materialId, UUID batchId, String batchNumber, Instant consumedAt);

    void markProcedureInventoryConsumed(UUID tenantId, UUID procedureId, Instant consumedAt);

    record NewProcedureRecord(
            UUID id,
            UUID tenantId,
            UUID patientId,
            UUID branchId,
            UUID consultationId,
            UUID appointmentId,
            String procedureType,
            String procedureName,
            String description,
            String clinicalIndication,
            UUID responsibleVeterinarianId,
            UUID recordedBy,
            Instant scheduledFor,
            Instant startedAt,
            UUID startedBy,
            Instant completedAt,
            UUID completedBy,
            String status,
            String followUpStatus,
            String anesthesiaProtocol,
            String asaRiskClassification,
            String surgicalApproach,
            String preObservations,
            String findings,
            String results,
            String complications,
            String postOpInstructions,
            LocalDate nextFollowUpDate,
            String originType,
            String externalSource,
            boolean inventoryConsumed,
            Instant inventoryConsumedAt,
            String idempotencyKey,
            Instant now) {
    }

    record NewProcedureMaterialRecord(
            UUID id,
            UUID tenantId,
            UUID procedureId,
            UUID productId,
            UUID batchId,
            String batchNumber,
            BigDecimal quantity,
            String unitOfMeasure,
            UUID prescriptionItemId,
            boolean consumeInventory,
            boolean inventoryConsumed,
            Instant inventoryConsumedAt,
            String notes,
            UUID recordedBy,
            Instant now) {
    }

    record UpdateScheduledProcedureRecord(
            UUID tenantId,
            UUID procedureId,
            String procedureType,
            String procedureName,
            String description,
            String clinicalIndication,
            Instant scheduledFor,
            String anesthesiaProtocol,
            String asaRiskClassification,
            String surgicalApproach,
            String preObservations,
            UUID updatedBy,
            Instant now) {
    }

    record CompleteProcedureRecord(
            UUID tenantId,
            UUID procedureId,
            UUID completedBy,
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
            boolean inventoryConsumed,
            Instant inventoryConsumedAt,
            Instant now) {
    }

    record NewFollowUpRecord(
            UUID id,
            UUID tenantId,
            UUID procedureId,
            String followUpStatus,
            String recoveryNotes,
            String complications,
            String postOpInstructions,
            LocalDate nextFollowUpDate,
            UUID recordedBy,
            Instant now) {
    }

    record ApplyCorrectionRecord(
            UUID correctionId,
            UUID tenantId,
            UUID procedureId,
            UUID correctedBy,
            String correctionReason,
            String previousSnapshotJson,
            String newSnapshotJson,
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
            LocalDate nextFollowUpDate,
            Instant now) {
    }
}
