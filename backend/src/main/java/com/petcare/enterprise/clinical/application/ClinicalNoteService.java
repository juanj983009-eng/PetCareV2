package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.clinical.application.ClinicalNoteRepository.NewNoteRecord;
import com.petcare.enterprise.clinical.domain.ClinicalNoteType;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ClinicalNoteService implements ClinicalNoteUseCase {

    private final ClinicalNoteRepository repository;
    private final PreventiveCareSupport support;
    private final AuditMetadataProvider auditMetadataProvider;
    private final AuditLogWriter auditWriter;

    public ClinicalNoteService(
            ClinicalNoteRepository repository,
            PreventiveCareSupport support,
            AuditMetadataProvider auditMetadataProvider,
            AuditLogWriter auditWriter) {
        this.repository = Objects.requireNonNull(repository, "repository is required");
        this.support = Objects.requireNonNull(support, "support is required");
        this.auditMetadataProvider = Objects.requireNonNull(auditMetadataProvider, "auditMetadataProvider is required");
        this.auditWriter = Objects.requireNonNull(auditWriter, "auditWriter is required");
    }

    @Override
    @Transactional(readOnly = true)
    public NotePageResult listByPatient(UUID patientId, String noteType, int page, int size) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        String normalizedType = null;
        if (noteType != null && !noteType.isBlank()) {
            try {
                normalizedType = ClinicalNoteType.fromRaw(noteType).name();
            } catch (IllegalArgumentException ex) {
                throw new InvalidPreventiveCareDataException("noteType", ex.getMessage());
            }
        }
        return repository.findByPatient(tenantId, metadata.actorUserId(), patientId, normalizedType, page, size);
    }

    @Override
    @Transactional
    public ClinicalNoteResult create(UUID patientId, CreateNoteCommand command) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);
        UUID branchId = support.resolveBranchId(tenantId, metadata, command.branchId());

        ClinicalNoteType type;
        try {
            type = ClinicalNoteType.fromRaw(command.noteType());
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("noteType", ex.getMessage());
        }

        if (command.content() == null || command.content().isBlank()) {
            throw new InvalidPreventiveCareDataException("content", "El contenido de la nota clínica es obligatorio.");
        }
        String trimmedContent = command.content().trim();
        if (trimmedContent.length() > 4000) {
            throw new InvalidPreventiveCareDataException("content", "La nota clínica no debe superar 4000 caracteres.");
        }

        Instant now = Instant.now();
        UUID noteId = UUID.randomUUID();
        ClinicalNoteResult created = repository.insert(new NewNoteRecord(
                noteId,
                tenantId,
                patientId,
                branchId,
                metadata.actorUserId(),
                type.name(),
                trimmedContent,
                now));

        // Audit metadata only: never log clinical note content
        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                metadata.actorUserId(),
                branchId,
                "PATIENT_CLINICAL_NOTE",
                noteId,
                "CREATE_CLINICAL_NOTE",
                now,
                null,
                metadata.correlationId(),
                null,
                Map.of(
                        "patientId", patientId.toString(),
                        "noteType", type.name(),
                        "contentLength", trimmedContent.length())));

        return created;
    }
}
