package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.PatientProcedureDetail;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.PatientProcedurePage;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.PatientProcedureSummary;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.ProcedureCorrectionSummary;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.ProcedureFollowUpSummary;
import com.petcare.enterprise.clinical.application.PatientProcedureUseCase.ProcedureMaterialSummary;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

record PatientProcedureResponse(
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
        List<MaterialResponse> materials,
        List<FollowUpResponse> followUps,
        List<CorrectionResponse> corrections,
        Instant createdAt,
        Instant updatedAt) {

    static PatientProcedureResponse from(PatientProcedureDetail d) {
        return new PatientProcedureResponse(
                d.id(), d.patientId(), d.branchId(), d.branchName(),
                d.consultationId(), d.appointmentId(),
                d.procedureType(), d.procedureName(), d.description(), d.clinicalIndication(),
                d.status(), d.followUpStatus(), d.originType(), d.externalSource(),
                d.responsibleVeterinarianId(), d.responsibleVeterinarianName(),
                d.scheduledFor(), d.startedAt(), d.startedBy(), d.completedAt(), d.completedBy(),
                d.cancelledAt(), d.cancelledBy(), d.cancellationReason(),
                d.anesthesiaProtocol(), d.asaRiskClassification(), d.surgicalApproach(),
                d.preObservations(), d.findings(), d.results(), d.complications(),
                d.postOpInstructions(), d.nextFollowUpDate(),
                d.inventoryConsumed(), d.inventoryConsumedAt(),
                d.materials().stream().map(MaterialResponse::from).toList(),
                d.followUps().stream().map(FollowUpResponse::from).toList(),
                d.corrections().stream().map(CorrectionResponse::from).toList(),
                d.createdAt(), d.updatedAt());
    }

    record SummaryResponse(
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

        static SummaryResponse from(PatientProcedureSummary s) {
            return new SummaryResponse(
                    s.id(), s.patientId(), s.branchId(), s.branchName(),
                    s.consultationId(), s.appointmentId(),
                    s.procedureType(), s.procedureName(), s.status(), s.followUpStatus(),
                    s.originType(), s.externalSource(),
                    s.responsibleVeterinarianId(), s.responsibleVeterinarianName(),
                    s.scheduledFor(), s.startedAt(), s.completedAt(), s.cancelledAt(),
                    s.nextFollowUpDate(), s.inventoryConsumed(),
                    s.materialsCount(), s.followUpsCount(), s.correctionsCount(),
                    s.createdAt(), s.updatedAt());
        }
    }

    record PageResponse(
            List<SummaryResponse> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {

        static PageResponse from(PatientProcedurePage p) {
            return new PageResponse(
                    p.content().stream().map(SummaryResponse::from).toList(),
                    p.page(), p.size(), p.totalElements(), p.totalPages());
        }
    }

    record MaterialResponse(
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

        static MaterialResponse from(ProcedureMaterialSummary m) {
            return new MaterialResponse(
                    m.id(), m.productId(), m.productSku(), m.productName(),
                    m.batchId(), m.batchNumber(), m.quantity(), m.unitOfMeasure(),
                    m.prescriptionItemId(), m.consumeInventory(), m.inventoryConsumed(),
                    m.inventoryConsumedAt(), m.notes());
        }
    }

    record FollowUpResponse(
            UUID id,
            String followUpStatus,
            String recoveryNotes,
            String complications,
            String postOpInstructions,
            LocalDate nextFollowUpDate,
            UUID recordedBy,
            String recordedByName,
            Instant recordedAt) {

        static FollowUpResponse from(ProcedureFollowUpSummary f) {
            return new FollowUpResponse(
                    f.id(), f.followUpStatus(), f.recoveryNotes(), f.complications(),
                    f.postOpInstructions(), f.nextFollowUpDate(), f.recordedBy(),
                    f.recordedByName(), f.recordedAt());
        }
    }

    record CorrectionResponse(
            UUID id,
            UUID correctedBy,
            String correctedByName,
            String correctionReason,
            Instant createdAt) {

        static CorrectionResponse from(ProcedureCorrectionSummary c) {
            return new CorrectionResponse(
                    c.id(), c.correctedBy(), c.correctedByName(),
                    c.correctionReason(), c.createdAt());
        }
    }
}
