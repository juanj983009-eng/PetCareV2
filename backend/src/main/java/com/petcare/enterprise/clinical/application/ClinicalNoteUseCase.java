package com.petcare.enterprise.clinical.application;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface ClinicalNoteUseCase {

    NotePageResult listByPatient(UUID patientId, String noteType, int page, int size);

    ClinicalNoteResult create(UUID patientId, CreateNoteCommand command);

    record CreateNoteCommand(
            UUID branchId,
            String noteType,
            String content) {
    }

    record ClinicalNoteResult(
            UUID id,
            UUID patientId,
            UUID branchId,
            String branchName,
            UUID authorUserId,
            String authorName,
            String noteType,
            String content,
            Instant createdAt) {
    }

    record NotePageResult(
            List<ClinicalNoteResult> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {
    }
}
