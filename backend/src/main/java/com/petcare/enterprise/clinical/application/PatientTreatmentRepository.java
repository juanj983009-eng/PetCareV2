package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.LinkedDiagnosisResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.LinkedPrescriptionResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentCorrectionResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentDetailResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentFollowUpResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentPageResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.UpcomingControlPageResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.UpcomingControlSummary;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PatientTreatmentRepository {

    TreatmentPageResult findByPatient(UUID tenantId, UUID patientId, String status, String originType, int page, int size);

    Optional<TreatmentDetailResult> findDetailById(UUID tenantId, UUID patientId, UUID treatmentId);

    Optional<TreatmentRecord> findByIdForUpdate(UUID tenantId, UUID patientId, UUID treatmentId);

    Optional<TreatmentDetailResult> findByIdempotencyKey(UUID tenantId, String idempotencyKey);

    List<UpcomingControlSummary> findUpcomingControlsByPatient(UUID tenantId, UUID actorUserId, UUID patientId);

    UpcomingControlPageResult findUpcomingControls(UUID tenantId, UUID actorUserId, UUID branchId, LocalDate from, LocalDate to, int page, int size);

    boolean insertTreatmentIdempotent(NewTreatmentRecord record);

    boolean updateTreatment(UpdateTreatmentRecord record);

    void updateFollowUpDateAndAppointment(
            UUID tenantId,
            UUID treatmentId,
            LocalDate nextFollowUpDate,
            UUID nextControlAppointmentId,
            UUID updatedBy,
            Instant updatedAt);

    boolean transitionStatus(StatusTransitionRecord record);

    boolean applyCorrection(CorrectionUpdateRecord record);

    void linkPrescription(UUID id, UUID tenantId, UUID treatmentId, UUID prescriptionId, UUID linkedBy, String notes, Instant linkedAt);

    void replaceDiagnoses(UUID tenantId, UUID treatmentId, List<UUID> diagnosisIds, UUID linkedBy, Instant linkedAt);

    void insertFollowUp(NewFollowUpRecord record);

    void insertCorrection(NewCorrectionRecord record);

    Optional<PrescriptionContext> findPrescriptionContext(UUID tenantId, UUID prescriptionId);

    Optional<DiagnosisContext> findDiagnosisContext(UUID tenantId, UUID diagnosisId);

    Optional<ProcedureContext> findProcedureContext(UUID tenantId, UUID procedureId);

    boolean isVeterinarianInTenant(UUID tenantId, UUID userId);

    List<LinkedPrescriptionResult> findLinkedPrescriptions(UUID tenantId, UUID treatmentId);

    List<LinkedDiagnosisResult> findLinkedDiagnoses(UUID tenantId, UUID treatmentId);

    List<TreatmentFollowUpResult> findFollowUps(UUID tenantId, UUID treatmentId);

    List<TreatmentCorrectionResult> findCorrections(UUID tenantId, UUID treatmentId);

    record TreatmentRecord(
            UUID id,
            UUID tenantId,
            UUID patientId,
            UUID branchId,
            UUID consultationId,
            UUID procedureId,
            UUID nextControlAppointmentId,
            UUID responsibleVeterinarianId,
            String treatmentName,
            String clinicalObjective,
            String description,
            String originType,
            String externalSource,
            LocalDate startDate,
            LocalDate expectedEndDate,
            LocalDate actualEndDate,
            LocalDate nextFollowUpDate,
            String status,
            String statusReason,
            Instant startedAt,
            Instant suspendedAt,
            Instant completedAt,
            Instant cancelledAt,
            int version,
            String idempotencyKey) {
    }

    record NewTreatmentRecord(
            UUID id,
            UUID tenantId,
            UUID patientId,
            UUID branchId,
            UUID consultationId,
            UUID procedureId,
            UUID nextControlAppointmentId,
            UUID responsibleVeterinarianId,
            String treatmentName,
            String clinicalObjective,
            String description,
            String originType,
            String externalSource,
            LocalDate startDate,
            LocalDate expectedEndDate,
            LocalDate actualEndDate,
            LocalDate nextFollowUpDate,
            String status,
            Instant startedAt,
            UUID startedBy,
            Instant completedAt,
            UUID completedBy,
            UUID recordedBy,
            UUID updatedBy,
            String idempotencyKey,
            Instant now) {
    }

    record UpdateTreatmentRecord(
            UUID tenantId,
            UUID treatmentId,
            UUID responsibleVeterinarianId,
            UUID procedureId,
            UUID nextControlAppointmentId,
            String treatmentName,
            String clinicalObjective,
            String description,
            String externalSource,
            LocalDate startDate,
            LocalDate expectedEndDate,
            LocalDate nextFollowUpDate,
            UUID updatedBy,
            Instant updatedAt,
            Integer expectedVersion) {
    }

    record StatusTransitionRecord(
            UUID tenantId,
            UUID treatmentId,
            String newStatus,
            String statusReason,
            LocalDate actualEndDate,
            Instant startedAt,
            UUID startedBy,
            Instant suspendedAt,
            UUID suspendedBy,
            Instant completedAt,
            UUID completedBy,
            Instant cancelledAt,
            UUID cancelledBy,
            UUID updatedBy,
            Instant updatedAt,
            Integer expectedVersion) {
    }

    record CorrectionUpdateRecord(
            UUID tenantId,
            UUID treatmentId,
            String treatmentName,
            String clinicalObjective,
            String description,
            LocalDate startDate,
            LocalDate expectedEndDate,
            LocalDate actualEndDate,
            LocalDate nextFollowUpDate,
            UUID updatedBy,
            Instant updatedAt) {
    }

    record NewFollowUpRecord(
            UUID id,
            UUID tenantId,
            UUID treatmentId,
            UUID consultationId,
            UUID responsibleVeterinarianId,
            Instant followUpAt,
            String evolutionStatus,
            String clinicalObservations,
            String ownerReportedNotes,
            String reportedCompliance,
            String adverseReactions,
            String indicatedChanges,
            LocalDate nextFollowUpDate,
            UUID recordedBy,
            Instant createdAt) {
    }

    record NewCorrectionRecord(
            UUID id,
            UUID tenantId,
            UUID treatmentId,
            UUID correctedBy,
            String correctionReason,
            String previousSnapshot,
            String newSnapshot,
            Instant createdAt) {
    }

    record PrescriptionContext(
            UUID id,
            UUID consultationId,
            UUID patientId,
            UUID branchId,
            String status) {
    }

    record DiagnosisContext(
            UUID id,
            UUID consultationId,
            UUID patientId) {
    }

    record ProcedureContext(
            UUID id,
            UUID patientId,
            UUID branchId,
            UUID consultationId,
            String status) {
    }
}
