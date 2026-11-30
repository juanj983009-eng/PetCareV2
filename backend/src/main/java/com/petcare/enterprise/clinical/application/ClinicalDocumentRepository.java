package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.clinical.application.ClinicalDocumentUseCase.ClinicalDocumentResult;
import com.petcare.enterprise.clinical.application.ClinicalDocumentUseCase.DocumentPageResult;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

public interface ClinicalDocumentRepository {

    DocumentPageResult findByPatient(
            UUID tenantId,
            UUID actorUserId,
            UUID patientId,
            String documentType,
            int page,
            int size,
            boolean uploadEnabled,
            long maxSizeBytes);

    Optional<StoredDocumentRecord> findById(UUID tenantId, UUID patientId, UUID documentId);

    ClinicalDocumentResult insert(NewDocumentRecord record);

    record NewDocumentRecord(
            UUID id,
            UUID tenantId,
            UUID patientId,
            UUID branchId,
            UUID consultationId,
            UUID uploadedBy,
            String documentType,
            String title,
            String originalFilename,
            String contentType,
            long sizeBytes,
            String storageKey,
            String sha256Checksum,
            Instant createdAt) {
    }

    record StoredDocumentRecord(
            UUID id,
            UUID tenantId,
            UUID patientId,
            UUID branchId,
            String originalFilename,
            String contentType,
            long sizeBytes,
            String storageKey,
            String sha256Checksum) {
    }
}
