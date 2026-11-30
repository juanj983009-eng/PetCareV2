package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.LinkedDiagnosisResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.LinkedPrescriptionItemResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.LinkedPrescriptionResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentCorrectionResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentDetailResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentFollowUpResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentPageResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.TreatmentSummary;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.UpcomingControlPageResult;
import com.petcare.enterprise.clinical.application.PatientTreatmentUseCase.UpcomingControlSummary;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

record PatientTreatmentResponse(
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
        List<LinkedPrescriptionResponse> prescriptions,
        List<LinkedDiagnosisResponse> diagnoses,
        List<FollowUpResponse> followUps,
        List<CorrectionResponse> corrections) {

    static PatientTreatmentResponse from(TreatmentDetailResult d) {
        return new PatientTreatmentResponse(
                d.id(), d.patientId(), d.branchId(), d.branchName(),
                d.consultationId(), d.procedureId(), d.procedureName(),
                d.nextControlAppointmentId(), d.nextControlAppointmentAt(),
                d.responsibleVeterinarianId(), d.responsibleVeterinarianName(),
                d.treatmentName(), d.clinicalObjective(), d.description(),
                d.originType(), d.externalSource(),
                d.startDate(), d.expectedEndDate(), d.actualEndDate(), d.nextFollowUpDate(),
                d.status(), d.statusReason(),
                d.startedAt(), d.suspendedAt(), d.completedAt(), d.cancelledAt(),
                d.version(), d.createdAt(), d.updatedAt(),
                d.prescriptions().stream().map(LinkedPrescriptionResponse::from).toList(),
                d.diagnoses().stream().map(LinkedDiagnosisResponse::from).toList(),
                d.followUps().stream().map(FollowUpResponse::from).toList(),
                d.corrections().stream().map(CorrectionResponse::from).toList());
    }

    record SummaryResponse(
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

        static SummaryResponse from(TreatmentSummary s) {
            return new SummaryResponse(
                    s.id(), s.patientId(), s.branchId(), s.branchName(),
                    s.consultationId(), s.procedureId(), s.procedureName(),
                    s.nextControlAppointmentId(), s.nextControlAppointmentAt(),
                    s.responsibleVeterinarianId(), s.responsibleVeterinarianName(),
                    s.treatmentName(), s.clinicalObjective(), s.description(),
                    s.originType(), s.externalSource(),
                    s.startDate(), s.expectedEndDate(), s.actualEndDate(), s.nextFollowUpDate(),
                    s.status(), s.statusReason(),
                    s.linkedPrescriptionsCount(), s.linkedDiagnosesCount(), s.followUpsCount(),
                    s.version(), s.createdAt(), s.updatedAt());
        }
    }

    record PageResponse(
            List<SummaryResponse> content,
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

        static PageResponse from(TreatmentPageResult p) {
            return new PageResponse(
                    p.content().stream().map(SummaryResponse::from).toList(),
                    p.page(), p.size(), p.totalElements(), p.totalPages(),
                    p.plannedCount(), p.activeCount(), p.suspendedCount(),
                    p.completedCount(), p.cancelledCount(), p.upcomingControlsCount());
        }
    }

    record LinkedPrescriptionResponse(
            UUID linkId,
            UUID prescriptionId,
            UUID consultationId,
            String prescriptionStatus,
            Instant issuedAt,
            String prescribedByName,
            String generalInstructions,
            String linkNotes,
            Instant linkedAt,
            List<LinkedPrescriptionItemResponse> items) {

        static LinkedPrescriptionResponse from(LinkedPrescriptionResult r) {
            return new LinkedPrescriptionResponse(
                    r.linkId(), r.prescriptionId(), r.consultationId(), r.prescriptionStatus(),
                    r.issuedAt(), r.prescribedByName(), r.generalInstructions(),
                    r.linkNotes(), r.linkedAt(),
                    r.items().stream().map(LinkedPrescriptionItemResponse::from).toList());
        }
    }

    record LinkedPrescriptionItemResponse(
            UUID id,
            int itemOrder,
            String medicationName,
            String dosage,
            String frequency,
            String duration,
            String route,
            String instructions) {

        static LinkedPrescriptionItemResponse from(LinkedPrescriptionItemResult r) {
            return new LinkedPrescriptionItemResponse(
                    r.id(), r.itemOrder(), r.medicationName(), r.dosage(),
                    r.frequency(), r.duration(), r.route(), r.instructions());
        }
    }

    record LinkedDiagnosisResponse(
            UUID linkId,
            UUID diagnosisId,
            UUID consultationId,
            String code,
            String description,
            String diagnosisType,
            Instant linkedAt) {

        static LinkedDiagnosisResponse from(LinkedDiagnosisResult r) {
            return new LinkedDiagnosisResponse(
                    r.linkId(), r.diagnosisId(), r.consultationId(),
                    r.code(), r.description(), r.diagnosisType(), r.linkedAt());
        }
    }

    record FollowUpResponse(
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

        static FollowUpResponse from(TreatmentFollowUpResult f) {
            return new FollowUpResponse(
                    f.id(), f.consultationId(), f.responsibleVeterinarianId(),
                    f.responsibleVeterinarianName(), f.followUpAt(), f.evolutionStatus(),
                    f.clinicalObservations(), f.ownerReportedNotes(), f.reportedCompliance(),
                    f.adverseReactions(), f.indicatedChanges(), f.nextFollowUpDate(),
                    f.recordedBy(), f.recordedByName(), f.createdAt());
        }
    }

    record CorrectionResponse(
            UUID id,
            UUID correctedBy,
            String correctedByName,
            String correctionReason,
            String previousSnapshot,
            String newSnapshot,
            Instant createdAt) {

        static CorrectionResponse from(TreatmentCorrectionResult c) {
            return new CorrectionResponse(
                    c.id(), c.correctedBy(), c.correctedByName(), c.correctionReason(),
                    c.previousSnapshot(), c.newSnapshot(), c.createdAt());
        }
    }

    record UpcomingControlResponse(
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

        static UpcomingControlResponse from(UpcomingControlSummary s) {
            return new UpcomingControlResponse(
                    s.treatmentId(), s.patientId(), s.patientName(),
                    s.branchId(), s.branchName(), s.treatmentName(), s.status(),
                    s.nextFollowUpDate(), s.nextControlAppointmentId(), s.nextControlAppointmentAt(),
                    s.responsibleVeterinarianId(), s.responsibleVeterinarianName());
        }
    }

    record UpcomingControlPageResponse(
            List<UpcomingControlResponse> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {

        static UpcomingControlPageResponse from(UpcomingControlPageResult p) {
            return new UpcomingControlPageResponse(
                    p.content().stream().map(UpcomingControlResponse::from).toList(),
                    p.page(), p.size(), p.totalElements(), p.totalPages());
        }
    }
}
