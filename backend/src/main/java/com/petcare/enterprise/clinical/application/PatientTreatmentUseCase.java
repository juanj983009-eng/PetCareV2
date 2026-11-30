package com.petcare.enterprise.clinical.application;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface PatientTreatmentUseCase {

    TreatmentPageResult listByPatient(UUID patientId, String status, String originType, int page, int size);

    TreatmentDetailResult getById(UUID patientId, UUID treatmentId);

    List<UpcomingControlSummary> listUpcomingControlsByPatient(UUID patientId);

    UpcomingControlPageResult listUpcomingControls(UUID branchId, LocalDate from, LocalDate to, int page, int size);

    TreatmentDetailResult register(UUID patientId, RegisterTreatmentCommand command);

    TreatmentDetailResult update(UUID patientId, UUID treatmentId, UpdateTreatmentCommand command);

    TreatmentDetailResult linkPrescriptions(UUID patientId, UUID treatmentId, LinkPrescriptionsCommand command);

    TreatmentDetailResult start(UUID patientId, UUID treatmentId, TransitionTreatmentCommand command);

    TreatmentDetailResult suspend(UUID patientId, UUID treatmentId, TransitionTreatmentCommand command);

    TreatmentDetailResult complete(UUID patientId, UUID treatmentId, CompleteTreatmentCommand command);

    TreatmentDetailResult cancel(UUID patientId, UUID treatmentId, TransitionTreatmentCommand command);

    TreatmentDetailResult addFollowUp(UUID patientId, UUID treatmentId, FollowUpCommand command);

    TreatmentDetailResult correct(UUID patientId, UUID treatmentId, CorrectionCommand command);

    record RegisterTreatmentCommand(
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
            String status,
            LocalDate startDate,
            LocalDate expectedEndDate,
            LocalDate actualEndDate,
            LocalDate nextFollowUpDate,
            List<UUID> prescriptionIds,
            List<UUID> diagnosisIds,
            String idempotencyKey) {
    }

    record UpdateTreatmentCommand(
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
            List<UUID> diagnosisIds,
            Integer expectedVersion) {
    }

    record LinkPrescriptionsCommand(
            List<UUID> prescriptionIds,
            String notes) {
    }

    record TransitionTreatmentCommand(
            String reason,
            LocalDate effectiveDate,
            Integer expectedVersion) {
    }

    record CompleteTreatmentCommand(
            LocalDate actualEndDate,
            String reason,
            Integer expectedVersion) {
    }

    record FollowUpCommand(
            UUID consultationId,
            UUID responsibleVeterinarianId,
            UUID nextControlAppointmentId,
            String evolutionStatus,
            String clinicalObservations,
            String ownerReportedNotes,
            String reportedCompliance,
            String adverseReactions,
            String indicatedChanges,
            LocalDate nextFollowUpDate,
            Instant followUpAt) {
    }

    record CorrectionCommand(
            String correctionReason,
            String treatmentName,
            String clinicalObjective,
            String description,
            LocalDate startDate,
            LocalDate expectedEndDate,
            LocalDate actualEndDate,
            LocalDate nextFollowUpDate) {
    }

    record TreatmentSummary(
            UUID id,
            UUID patientId,
            UUID branchId,
            String branchName,
            UUID consultationId,
            UUID procedureId,
            String procedureName,
            UUID nextControlAppointmentId,
            Instant nextControlAppointmentAt,
            UUID responsibleVeterinarianId,
            String responsibleVeterinarianName,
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
            int linkedPrescriptionsCount,
            int linkedDiagnosesCount,
            int followUpsCount,
            int version,
            Instant createdAt,
            Instant updatedAt) {
    }

    record TreatmentPageResult(
            List<TreatmentSummary> content,
            int page,
            int size,
            long totalElements,
            int totalPages,
            long plannedCount,
            long activeCount,
            long suspendedCount,
            long completedCount,
            long cancelledCount,
            long upcomingControlsCount) {
    }

    record LinkedPrescriptionResult(
            UUID linkId,
            UUID prescriptionId,
            UUID consultationId,
            String prescriptionStatus,
            Instant issuedAt,
            String prescribedByName,
            String generalInstructions,
            String linkNotes,
            Instant linkedAt,
            List<LinkedPrescriptionItemResult> items) {
    }

    record LinkedPrescriptionItemResult(
            UUID id,
            int itemOrder,
            String medicationName,
            String dosage,
            String frequency,
            String duration,
            String route,
            String instructions) {
    }

    record LinkedDiagnosisResult(
            UUID linkId,
            UUID diagnosisId,
            UUID consultationId,
            String code,
            String description,
            String diagnosisType,
            Instant linkedAt) {
    }

    record TreatmentFollowUpResult(
            UUID id,
            UUID consultationId,
            UUID responsibleVeterinarianId,
            String responsibleVeterinarianName,
            Instant followUpAt,
            String evolutionStatus,
            String clinicalObservations,
            String ownerReportedNotes,
            String reportedCompliance,
            String adverseReactions,
            String indicatedChanges,
            LocalDate nextFollowUpDate,
            UUID recordedBy,
            String recordedByName,
            Instant createdAt) {
    }

    record TreatmentCorrectionResult(
            UUID id,
            UUID correctedBy,
            String correctedByName,
            String correctionReason,
            String previousSnapshot,
            String newSnapshot,
            Instant createdAt) {
    }

    record TreatmentDetailResult(
            UUID id,
            UUID patientId,
            UUID branchId,
            String branchName,
            UUID consultationId,
            UUID procedureId,
            String procedureName,
            UUID nextControlAppointmentId,
            Instant nextControlAppointmentAt,
            UUID responsibleVeterinarianId,
            String responsibleVeterinarianName,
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
            Instant createdAt,
            Instant updatedAt,
            List<LinkedPrescriptionResult> prescriptions,
            List<LinkedDiagnosisResult> diagnoses,
            List<TreatmentFollowUpResult> followUps,
            List<TreatmentCorrectionResult> corrections) {
    }

    record UpcomingControlSummary(
            UUID treatmentId,
            UUID patientId,
            String patientName,
            UUID branchId,
            String branchName,
            String treatmentName,
            String status,
            LocalDate nextFollowUpDate,
            UUID nextControlAppointmentId,
            Instant nextControlAppointmentAt,
            UUID responsibleVeterinarianId,
            String responsibleVeterinarianName) {
    }

    record UpcomingControlPageResult(
            List<UpcomingControlSummary> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {
    }
}
