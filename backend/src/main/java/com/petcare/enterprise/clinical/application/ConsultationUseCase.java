package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.clinical.domain.ClinicalDetails;
import com.petcare.enterprise.clinical.domain.VitalSigns;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public interface ConsultationUseCase {

    StartConsultationResult startFromAppointment(UUID appointmentId);

    ConsultationSummary getById(UUID consultationId);

    ConsultationSummary getByAppointmentId(UUID appointmentId);

    ConsultationSummary saveEvaluation(UUID consultationId, SaveEvaluationCommand command);

    ConsultationSummary finalizeConsultation(UUID consultationId);

    List<DiagnosisSummary> listDiagnoses(UUID consultationId);

    DiagnosisSummary addDiagnosis(UUID consultationId, AddDiagnosisCommand command);

    DiagnosisSummary updateDiagnosis(UUID consultationId, UUID diagnosisId, UpdateDiagnosisCommand command);

    List<PatientDiagnosisSummary> listPatientDiagnoses(UUID patientId);

    PatientConsultationPage listPatientConsultations(UUID patientId, int page, int size);

    List<PrescriptionSummary> listPrescriptions(UUID consultationId);

    PrescriptionSummary issuePrescription(UUID consultationId, IssuePrescriptionCommand command);

    List<ConsultationAddendumSummary> listAddendums(UUID consultationId);

    ConsultationAddendumSummary getAddendum(UUID consultationId, UUID addendumId);

    ConsultationAddendumSummary addAddendum(UUID consultationId, CreateAddendumCommand command);

    record CreateAddendumCommand(
            String reason,
            String content) {
    }

    record ConsultationAddendumSummary(
            UUID id,
            UUID consultationId,
            UUID authorUserId,
            String authorFullName,
            String reason,
            String content,
            Instant createdAt) {
    }

    record StartConsultationResult(
            ConsultationSummary consultation,
            boolean created) {
    }

    record SaveEvaluationCommand(
            String reason,
            String anamnesis,
            String physicalExam,
            VitalSigns vitalSigns,
            String observations,
            Map<String, String> variableDetails) {
    }

    record AddDiagnosisCommand(
            String description,
            String diagnosisType,
            String code,
            String notes) {
    }

    record UpdateDiagnosisCommand(
            String description,
            String diagnosisType,
            String code,
            String notes) {
    }

    record DiagnosisSummary(
            UUID id,
            UUID consultationId,
            String code,
            String description,
            String diagnosisType,
            String notes,
            Instant createdAt,
            Instant updatedAt) {
    }

    record PatientDiagnosisSummary(
            UUID id,
            UUID consultationId,
            Instant consultationStartedAt,
            String consultationReason,
            String code,
            String description,
            String diagnosisType,
            String notes,
            Instant createdAt) {
    }

    record PatientConsultationPage(
            List<PatientConsultationItemSummary> items,
            int page,
            int size,
            long totalElements,
            int totalPages) {
    }

    record PatientConsultationItemSummary(
            UUID id,
            UUID appointmentId,
            Instant startedAt,
            String status,
            String reason,
            UUID veterinarianId,
            String veterinarianFullName,
            UUID branchId,
            String branchName,
            List<PatientConsultationDiagnosisSummary> diagnoses,
            List<PatientConsultationPrescriptionSummary> prescriptions) {
    }

    record PatientConsultationDiagnosisSummary(
            UUID id,
            String code,
            String description,
            String diagnosisType) {
    }

    record PatientConsultationPrescriptionSummary(
            UUID id,
            String status,
            Instant issuedAt,
            List<PatientConsultationPrescriptionItemSummary> items) {
    }

    record PatientConsultationPrescriptionItemSummary(
            UUID id,
            String medicationName,
            String dosage,
            String frequency,
            String duration,
            String route) {
    }

    record IssuePrescriptionCommand(
            String generalInstructions,
            List<PrescriptionItemCommand> items,
            String idempotencyKey,
            Boolean deductStock,
            UUID productId) {
    }

    record PrescriptionItemCommand(
            String medicationName,
            String dosage,
            String frequency,
            String duration,
            String route,
            String instructions,
            Boolean deductStock,
            UUID productId,
            BigDecimal quantity,
            UUID batchId) {

        public PrescriptionItemCommand(
                String medicationName,
                String dosage,
                String frequency,
                String duration,
                String route,
                String instructions,
                Boolean deductStock,
                UUID productId) {
            this(medicationName, dosage, frequency, duration, route, instructions, deductStock, productId, null, null);
        }
    }

    record PrescriptionSummary(
            UUID id,
            UUID consultationId,
            UUID prescribedBy,
            String veterinarianFullName,
            Instant issuedAt,
            String generalInstructions,
            String status,
            List<PrescriptionItemSummary> items,
            Instant createdAt) {
    }

    record PrescriptionItemSummary(
            UUID id,
            UUID prescriptionId,
            int itemOrder,
            String medicationName,
            String dosage,
            String frequency,
            String duration,
            String route,
            String instructions,
            UUID productId,
            BigDecimal dispenseQuantity,
            UUID specifiedBatchId,
            boolean dispensed,
            Instant dispensedAt,
            Instant createdAt) {

        public PrescriptionItemSummary(
                UUID id,
                UUID prescriptionId,
                int itemOrder,
                String medicationName,
                String dosage,
                String frequency,
                String duration,
                String route,
                String instructions,
                Instant createdAt) {
            this(id, prescriptionId, itemOrder, medicationName, dosage, frequency, duration, route, instructions, null, null, null, false, null, createdAt);
        }
    }

    record ConsultationSummary(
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
            Instant createdAt,
            Instant updatedAt,
            Instant finalizedAt) {
    }
}
