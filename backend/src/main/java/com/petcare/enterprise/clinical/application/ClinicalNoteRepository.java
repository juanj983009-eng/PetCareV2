package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.clinical.application.ClinicalNoteUseCase.ClinicalNoteResult;
import com.petcare.enterprise.clinical.application.ClinicalNoteUseCase.NotePageResult;
import java.time.Instant;
import java.util.UUID;

public interface ClinicalNoteRepository {

    NotePageResult findByPatient(UUID tenantId, UUID actorUserId, UUID patientId, String noteType, int page, int size);

    ClinicalNoteResult insert(NewNoteRecord record);

    record NewNoteRecord(
            UUID id,
            UUID tenantId,
            UUID patientId,
            UUID branchId,
            UUID authorUserId,
            String noteType,
            String content,
            Instant createdAt) {
    }
}
