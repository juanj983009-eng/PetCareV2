package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.clinical.application.ClinicalDocumentExceptions.RateLimitExceededException;
import com.petcare.enterprise.clinical.application.ClinicalDocumentExceptions.UnsupportedMediaException;
import com.petcare.enterprise.clinical.application.ClinicalDocumentExceptions.UploadDisabledException;
import com.petcare.enterprise.clinical.application.ClinicalDocumentRepository.NewDocumentRecord;
import com.petcare.enterprise.clinical.application.ClinicalDocumentRepository.StoredDocumentRecord;
import com.petcare.enterprise.clinical.domain.ClinicalDocumentType;
import com.petcare.enterprise.clinical.domain.ClinicalDocumentValidator;
import com.petcare.enterprise.clinical.domain.ClinicalDocumentValidator.InvalidDocumentException;
import com.petcare.enterprise.clinical.domain.ClinicalDocumentValidator.ValidatedDocument;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

@Service
public class ClinicalDocumentService implements ClinicalDocumentUseCase {

    private final ClinicalDocumentRepository repository;
    private final ClinicalDocumentStorage storage;
    private final ClinicalDocumentUploadRateLimiter rateLimiter;
    private final ClinicalDocumentSettings settings;
    private final PreventiveCareLookupRepository lookup;
    private final PreventiveCareSupport support;
    private final AuditMetadataProvider auditMetadataProvider;
    private final AuditLogWriter auditWriter;
    private final TransactionTemplate transactionTemplate;

    public ClinicalDocumentService(
            ClinicalDocumentRepository repository,
            ClinicalDocumentStorage storage,
            ClinicalDocumentUploadRateLimiter rateLimiter,
            ClinicalDocumentSettings settings,
            PreventiveCareLookupRepository lookup,
            PreventiveCareSupport support,
            AuditMetadataProvider auditMetadataProvider,
            AuditLogWriter auditWriter,
            TransactionTemplate transactionTemplate) {
        this.repository = Objects.requireNonNull(repository, "repository is required");
        this.storage = Objects.requireNonNull(storage, "storage is required");
        this.rateLimiter = Objects.requireNonNull(rateLimiter, "rateLimiter is required");
        this.settings = Objects.requireNonNull(settings, "settings is required");
        this.lookup = Objects.requireNonNull(lookup, "lookup is required");
        this.support = Objects.requireNonNull(support, "support is required");
        this.auditMetadataProvider = Objects.requireNonNull(auditMetadataProvider, "auditMetadataProvider is required");
        this.auditWriter = Objects.requireNonNull(auditWriter, "auditWriter is required");
        this.transactionTemplate = Objects.requireNonNull(transactionTemplate, "transactionTemplate is required");
    }

    @Override
    @Transactional(readOnly = true)
    public DocumentPageResult listByPatient(UUID patientId, String documentType, int page, int size) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        String normalizedType = null;
        if (documentType != null && !documentType.isBlank()) {
            try {
                normalizedType = ClinicalDocumentType.fromRaw(documentType).name();
            } catch (IllegalArgumentException ex) {
                throw new InvalidPreventiveCareDataException("documentType", ex.getMessage());
            }
        }
        return repository.findByPatient(
                tenantId,
                metadata.actorUserId(),
                patientId,
                normalizedType,
                page,
                size,
                settings.uploadEnabled(),
                settings.maxSizeBytes());
    }

    @Override
    public ClinicalDocumentResult upload(UUID patientId, UploadDocumentCommand command) {
        if (!settings.uploadEnabled()) {
            throw new UploadDisabledException(
                    "La carga de documentos clínicos está deshabilitada hasta completar su habilitación operativa.");
        }
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID actorUserId = metadata.actorUserId();

        if (!rateLimiter.tryAcquire(tenantId, actorUserId, settings.uploadRateLimitPerMinute())) {
            throw new RateLimitExceededException(
                    "Se superó el límite temporal de carga de documentos. Intenta nuevamente en un minuto.");
        }

        support.requirePatientExists(tenantId, patientId);
        UUID branchId = support.resolveBranchId(tenantId, metadata, command.branchId());

        if (command.consultationId() != null) {
            var ctx = lookup.findConsultationContext(tenantId, command.consultationId())
                    .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la consulta indicada."));
            if (!ctx.patientId().equals(patientId)) {
                throw new InvalidPreventiveCareDataException(
                        "consultationId", "La consulta indicada no pertenece al paciente.");
            }
            if (!ctx.branchId().equals(branchId)) {
                throw new InvalidPreventiveCareDataException(
                        "branchId", "La sucursal no coincide con la sede de la consulta.");
            }
        }

        ClinicalDocumentType docType;
        try {
            docType = ClinicalDocumentType.fromRaw(command.documentType());
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("documentType", ex.getMessage());
        }

        if (command.title() == null || command.title().isBlank()) {
            throw new InvalidPreventiveCareDataException("title", "El título del documento es obligatorio.");
        }
        String title = command.title().trim();
        if (title.length() > 180) {
            throw new InvalidPreventiveCareDataException("title", "El título no debe superar 180 caracteres.");
        }

        ValidatedDocument validated;
        try {
            validated = ClinicalDocumentValidator.validate(
                    command.originalFilename(),
                    command.clientContentType(),
                    command.content(),
                    settings.maxSizeBytes());
        } catch (InvalidDocumentException ex) {
            if (ex.isUnsupportedMediaType()) {
                throw new UnsupportedMediaException(ex.getMessage());
            }
            throw new InvalidPreventiveCareDataException("file", ex.getMessage());
        }

        UUID documentId = UUID.randomUUID();
        String storageKey = tenantId + "/" + patientId + "/" + documentId + "." + validated.extension();
        Instant now = Instant.now();

        storage.store(storageKey, command.content());
        try {
            return transactionTemplate.execute(status -> {
                ClinicalDocumentResult created = repository.insert(new NewDocumentRecord(
                        documentId,
                        tenantId,
                        patientId,
                        branchId,
                        command.consultationId(),
                        actorUserId,
                        docType.name(),
                        title,
                        validated.sanitizedFilename(),
                        validated.contentType(),
                        validated.sizeBytes(),
                        storageKey,
                        validated.sha256Checksum(),
                        now));

                Map<String, Object> auditDetails = new LinkedHashMap<>();
                auditDetails.put("patientId", patientId.toString());
                auditDetails.put("documentType", docType.name());
                auditDetails.put("contentType", validated.contentType());
                auditDetails.put("sizeBytes", validated.sizeBytes());
                auditDetails.put("sha256Checksum", validated.sha256Checksum());
                if (command.consultationId() != null) {
                    auditDetails.put("consultationId", command.consultationId().toString());
                }

                auditWriter.append(new AuditRecord(
                        UUID.randomUUID(),
                        tenantId,
                        actorUserId,
                        branchId,
                        "PATIENT_CLINICAL_DOCUMENT",
                        documentId,
                        "UPLOAD_CLINICAL_DOCUMENT",
                        now,
                        null,
                        metadata.correlationId(),
                        null,
                        auditDetails));
                return created;
            });
        } catch (RuntimeException ex) {
            // Compensating cleanup: never leave orphan files if DB or audit fails
            storage.deleteQuietly(storageKey);
            throw ex;
        }
    }

    @Override
    @Transactional
    public DownloadedDocument download(UUID patientId, UUID documentId) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID actorUserId = metadata.actorUserId();

        support.requirePatientExists(tenantId, patientId);
        StoredDocumentRecord doc = repository.findById(tenantId, patientId, documentId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException(
                        "No se encontró el documento clínico solicitado."));
        support.requireBranchAccess(tenantId, actorUserId, doc.branchId());

        byte[] content = storage.load(doc.storageKey())
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException(
                        "El archivo del documento clínico no está disponible en almacenamiento."));

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                actorUserId,
                doc.branchId(),
                "PATIENT_CLINICAL_DOCUMENT",
                documentId,
                "DOWNLOAD_CLINICAL_DOCUMENT",
                Instant.now(),
                null,
                metadata.correlationId(),
                null,
                Map.of(
                        "patientId", patientId.toString(),
                        "contentType", doc.contentType(),
                        "sizeBytes", doc.sizeBytes())));

        return new DownloadedDocument(
                doc.originalFilename(),
                doc.contentType(),
                doc.sizeBytes(),
                doc.sha256Checksum(),
                content);
    }
}
