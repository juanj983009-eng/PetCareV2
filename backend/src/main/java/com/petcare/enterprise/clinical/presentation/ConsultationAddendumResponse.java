package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.ConsultationUseCase.ConsultationAddendumSummary;
import java.time.Instant;
import java.util.UUID;

record ConsultationAddendumResponse(
        UUID id,
        UUID consultationId,
        UUID authorUserId,
        String authorFullName,
        String reason,
        String content,
        Instant createdAt) {

    static ConsultationAddendumResponse from(ConsultationAddendumSummary summary) {
        return new ConsultationAddendumResponse(
                summary.id(),
                summary.consultationId(),
                summary.authorUserId(),
                summary.authorFullName(),
                summary.reason(),
                summary.content(),
                summary.createdAt());
    }
}
