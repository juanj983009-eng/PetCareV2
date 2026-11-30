package com.petcare.enterprise.clinical.presentation;

import com.petcare.enterprise.clinical.application.ClinicalDocumentUseCase;
import com.petcare.enterprise.clinical.application.ClinicalDocumentUseCase.ClinicalDocumentResult;
import com.petcare.enterprise.clinical.application.ClinicalDocumentUseCase.DocumentPageResult;
import com.petcare.enterprise.clinical.application.ClinicalDocumentUseCase.DownloadedDocument;
import com.petcare.enterprise.clinical.application.ClinicalDocumentUseCase.UploadDocumentCommand;
import com.petcare.enterprise.clinical.application.InvalidPreventiveCareDataException;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@Validated
@RequestMapping("/api/v1/patients/{patientId}/documents")
class ClinicalDocumentController {

    private final ClinicalDocumentUseCase documents;

    ClinicalDocumentController(ClinicalDocumentUseCase documents) {
        this.documents = Objects.requireNonNull(documents, "documents is required");
    }

    @GetMapping
    ResponseEntity<DocumentPageResponse> list(
            @PathVariable("patientId") UUID patientId,
            @RequestParam(name = "documentType", required = false) String documentType,
            @RequestParam(name = "page", defaultValue = "0") @Min(0) int page,
            @RequestParam(name = "size", defaultValue = "20") @Min(1) @Max(100) int size) {
        return ResponseEntity.ok(DocumentPageResponse.from(
                documents.listByPatient(patientId, documentType, page, size)));
    }

    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<ClinicalDocumentResponse> upload(
            @PathVariable("patientId") UUID patientId,
            @RequestParam("file") MultipartFile file,
            @RequestParam("documentType") String documentType,
            @RequestParam("title") String title,
            @RequestParam(name = "branchId", required = false) UUID branchId,
            @RequestParam(name = "consultationId", required = false) UUID consultationId) {
        if (file == null) {
            throw new InvalidPreventiveCareDataException("file", "El archivo es obligatorio.");
        }
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException ex) {
            throw new UncheckedIOException("No se pudo leer el archivo cargado.", ex);
        }
        ClinicalDocumentResult created = documents.upload(patientId, new UploadDocumentCommand(
                branchId,
                consultationId,
                documentType,
                title,
                file.getOriginalFilename(),
                file.getContentType(),
                bytes));
        URI location = URI.create("/api/v1/patients/" + patientId + "/documents/" + created.id() + "/download");
        return ResponseEntity.created(location).body(ClinicalDocumentResponse.from(created));
    }

    @GetMapping("/{documentId}/download")
    ResponseEntity<byte[]> download(
            @PathVariable("patientId") UUID patientId,
            @PathVariable("documentId") UUID documentId) {
        DownloadedDocument downloaded = documents.download(patientId, documentId);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType(downloaded.contentType()));
        headers.setContentDisposition(ContentDisposition.attachment()
                .filename(downloaded.sanitizedFilename(), StandardCharsets.UTF_8)
                .build());
        headers.set("X-Content-Type-Options", "nosniff");
        headers.setCacheControl("no-store");
        headers.setContentLength(downloaded.sizeBytes());
        return ResponseEntity.ok().headers(headers).body(downloaded.content());
    }

    record ClinicalDocumentResponse(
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

        static ClinicalDocumentResponse from(ClinicalDocumentResult r) {
            return new ClinicalDocumentResponse(
                    r.id(), r.patientId(), r.branchId(), r.branchName(),
                    r.consultationId(), r.uploadedBy(), r.uploadedByName(),
                    r.documentType(), r.title(), r.originalFilename(), r.contentType(),
                    r.sizeBytes(), r.sha256Checksum(), r.createdAt());
        }
    }

    record DocumentPageResponse(
            List<ClinicalDocumentResponse> content,
            int page,
            int size,
            long totalElements,
            int totalPages,
            boolean uploadEnabled,
            long maxSizeBytes) {

        static DocumentPageResponse from(DocumentPageResult p) {
            return new DocumentPageResponse(
                    p.content().stream().map(ClinicalDocumentResponse::from).toList(),
                    p.page(), p.size(), p.totalElements(), p.totalPages(),
                    p.uploadEnabled(), p.maxSizeBytes());
        }
    }
}
