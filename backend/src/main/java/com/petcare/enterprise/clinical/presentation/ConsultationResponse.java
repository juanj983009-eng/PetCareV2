package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.ConsultationUseCase.ConsultationSummary;
import com.petcare.enterprise.clinical.domain.ClinicalDetails;
import com.petcare.enterprise.clinical.domain.VitalSigns;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

record ConsultationResponse(
        UUID id,
        UUID appointmentId,
        String appointmentStatus,
        UUID patientId,
        String patientName,
        UUID medicalRecordId,
        UUID branchId,
        String branchName,
        UUID veterinarianId,
        String veterinarianFullName,
        String status,
        Instant startedAt,
        String reason,
        String anamnesis,
        String physicalExam,
        VitalSigns vitalSigns,
        ClinicalDetails clinicalDetails,
        List<DiagnosisResponse> diagnoses,
        List<PrescriptionResponse> prescriptions,
        List<ConsultationAddendumResponse> addendums,
        Instant createdAt,
        Instant updatedAt,
        Instant finalizedAt) {

    static ConsultationResponse from(ConsultationSummary summary) {
        return from(summary, List.of(), List.of(), List.of());
    }

    static ConsultationResponse from(ConsultationSummary summary, List<DiagnosisResponse> diagnoses) {
        return from(summary, diagnoses, List.of(), List.of());
    }

    static ConsultationResponse from(
            ConsultationSummary summary,
            List<DiagnosisResponse> diagnoses,
            List<PrescriptionResponse> prescriptions) {
        return from(summary, diagnoses, prescriptions, List.of());
    }

    static ConsultationResponse from(
            ConsultationSummary summary,
            List<DiagnosisResponse> diagnoses,
            List<PrescriptionResponse> prescriptions,
            List<ConsultationAddendumResponse> addendums) {
        return new ConsultationResponse(
                summary.id(),
                summary.appointmentId(),
                summary.appointmentStatus(),
                summary.patientId(),
                summary.patientName(),
                summary.medicalRecordId(),
                summary.branchId(),
                summary.branchName(),
                summary.veterinarianId(),
                summary.veterinarianFullName(),
                summary.status(),
                summary.startedAt(),
                summary.reason(),
                summary.anamnesis(),
                summary.physicalExam(),
                summary.vitalSigns(),
                summary.clinicalDetails(),
                diagnoses != null ? diagnoses : List.of(),
                prescriptions != null ? prescriptions : List.of(),
                addendums != null ? addendums : List.of(),
                summary.createdAt(),
                summary.updatedAt(),
                summary.finalizedAt());
    }
}
