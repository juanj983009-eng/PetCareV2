package com.petcare.enterprise.clinical.application;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface ClinicalDocumentUseCase {

    DocumentPageResult listByPatient(UUID patientId, String documentType, int page, int size);

    ClinicalDocumentResult upload(UUID patientId, UploadDocumentCommand command);

    DownloadedDocument download(UUID patientId, UUID documentId);

    record UploadDocumentCommand(
            UUID branchId,
            UUID consultationId,
            String documentType,
            String title,
            String originalFilename,
            String clientContentType,
            byte[] content) {
    }

    record ClinicalDocumentResult(
            UUID id,
            UUID patientId,
            UUID branchId,
            String branchName,
            UUID consultationId,
            UUID uploadedBy,
            String uploadedByName,
            String documentType,
            String title,
            String originalFilename,
            String contentType,
            long sizeBytes,
            String sha256Checksum,
            Instant createdAt) {
    }

    record DocumentPageResult(
            List<ClinicalDocumentResult> content,
            int page,
            int size,
            long totalElements,
            int totalPages,
            boolean uploadEnabled,
            long maxSizeBytes) {
    }

    record DownloadedDocument(
            String sanitizedFilename,
            String contentType,
            long sizeBytes,
            String sha256Checksum,
            byte[] content) {
    }
}
