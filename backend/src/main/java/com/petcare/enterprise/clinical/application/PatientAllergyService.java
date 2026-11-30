package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.clinical.domain.AllergySeverity;
import com.petcare.enterprise.clinical.domain.AllergyStatus;
import com.petcare.enterprise.clinical.domain.AllergyType;
import com.petcare.enterprise.tenancy.application.TenantContext;
import java.time.Clock;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PatientAllergyService implements PatientAllergyUseCase {

    private static final int MAX_ALLERGEN_LENGTH = 150;
    private static final int MAX_REACTION_LENGTH = 250;
    private static final int MAX_NOTES_LENGTH = 2000;

    private final TenantContext tenantContext;
    private final AuditMetadataProvider audit;
    private final AuditLogWriter auditWriter;
    private final PatientAllergyRepository repository;
    private final Clock clock;

    public PatientAllergyService(
            TenantContext tenantContext,
            AuditMetadataProvider audit,
            AuditLogWriter auditWriter,
            PatientAllergyRepository repository,
            Clock clock) {
        this.tenantContext = Objects.requireNonNull(tenantContext, "tenantContext is required");
        this.audit = Objects.requireNonNull(audit, "audit is required");
        this.auditWriter = Objects.requireNonNull(auditWriter, "auditWriter is required");
        this.repository = Objects.requireNonNull(repository, "repository is required");
        this.clock = Objects.requireNonNull(clock, "clock is required");
    }

    @Override
    @Transactional(readOnly = true)
    public List<PatientAllergySummary> listByPatient(UUID patientId, String statusFilter) {
        Objects.requireNonNull(patientId, "patientId is required");
        UUID tenantId = tenantContext.requireTenant().tenantId();
        requirePatientExists(tenantId, patientId);
        String normalizedStatus = null;
        if (statusFilter != null && !statusFilter.isBlank()) {
            try {
                normalizedStatus = AllergyStatus.fromRaw(statusFilter).name();
            } catch (IllegalArgumentException ex) {
                throw new InvalidPatientAllergyDataException("status", ex.getMessage());
            }
        }
        return repository.findByPatient(tenantId, patientId, normalizedStatus);
    }

    @Override
    @Transactional(readOnly = true)
    public PatientAllergySummary getById(UUID patientId, UUID allergyId) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(allergyId, "allergyId is required");
        UUID tenantId = tenantContext.requireTenant().tenantId();
        requirePatientExists(tenantId, patientId);
        return repository.findById(tenantId, patientId, allergyId)
                .orElseThrow(PatientAllergyNotFoundException::new);
    }

    @Override
    @Transactional
    public PatientAllergySummary register(UUID patientId, RegisterPatientAllergyCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        if (command == null) {
            throw new InvalidPatientAllergyDataException("allergy", "Los datos de la alergia son obligatorios.");
        }
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID actorUserId = metadata.actorUserId();
        requirePatientExists(tenantId, patientId);

        AllergyType allergyType = parseType(command.allergyType());
        String allergen = normalizeRequired(command.allergen(), "allergen", "La sustancia o elemento es obligatorio.", MAX_ALLERGEN_LENGTH);
        String reaction = normalizeOptional(command.reaction(), "reaction", MAX_REACTION_LENGTH);
        AllergySeverity severity = parseSeverity(command.severity());
        String notes = normalizeOptional(command.notes(), "notes", MAX_NOTES_LENGTH);

        Instant now = clock.instant();
        UUID allergyId = UUID.randomUUID();
        repository.insert(
                allergyId,
                tenantId,
                patientId,
                allergyType.name(),
                allergen,
                reaction,
                severity.name(),
                AllergyStatus.ACTIVA.name(),
                notes,
                actorUserId,
                now);

        Map<String, Object> afterState = new LinkedHashMap<>();
        afterState.put("allergyId", allergyId.toString());
        afterState.put("patientId", patientId.toString());
        afterState.put("allergyType", allergyType.name());
        afterState.put("allergen", allergen);
        afterState.put("severity", severity.name());
        afterState.put("status", AllergyStatus.ACTIVA.name());

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                actorUserId,
                metadata.branchId(),
                "PATIENT_ALLERGY",
                allergyId,
                "PATIENT_ALLERGY_RECORDED",
                now,
                null,
                metadata.correlationId(),
                null,
                afterState));

        return repository.findById(tenantId, patientId, allergyId)
                .orElseThrow(PatientAllergyNotFoundException::new);
    }

    @Override
    @Transactional
    public PatientAllergySummary update(UUID patientId, UUID allergyId, UpdatePatientAllergyCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(allergyId, "allergyId is required");
        if (command == null) {
            throw new InvalidPatientAllergyDataException("allergy", "Los datos de la alergia son obligatorios.");
        }
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID actorUserId = metadata.actorUserId();
        requirePatientExists(tenantId, patientId);

        PatientAllergySummary existing = repository.findById(tenantId, patientId, allergyId)
                .orElseThrow(PatientAllergyNotFoundException::new);

        AllergyType allergyType = parseType(command.allergyType());
        String allergen = normalizeRequired(command.allergen(), "allergen", "La sustancia o elemento es obligatorio.", MAX_ALLERGEN_LENGTH);
        String reaction = normalizeOptional(command.reaction(), "reaction", MAX_REACTION_LENGTH);
        AllergySeverity severity = parseSeverity(command.severity());
        String notes = normalizeOptional(command.notes(), "notes", MAX_NOTES_LENGTH);

        Instant now = clock.instant();
        repository.update(
                tenantId,
                patientId,
                allergyId,
                allergyType.name(),
                allergen,
                reaction,
                severity.name(),
                notes,
                actorUserId,
                now);

        Map<String, Object> beforeState = Map.of(
                "allergyType", existing.allergyType(),
                "allergen", existing.allergen(),
                "severity", existing.severity(),
                "status", existing.status());
        Map<String, Object> afterState = Map.of(
                "allergyType", allergyType.name(),
                "allergen", allergen,
                "severity", severity.name(),
                "status", existing.status());

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                actorUserId,
                metadata.branchId(),
                "PATIENT_ALLERGY",
                allergyId,
                "PATIENT_ALLERGY_UPDATED",
                now,
                null,
                metadata.correlationId(),
                beforeState,
                afterState));

        return repository.findById(tenantId, patientId, allergyId)
                .orElseThrow(PatientAllergyNotFoundException::new);
    }

    @Override
    @Transactional
    public PatientAllergySummary changeStatus(UUID patientId, UUID allergyId, ChangePatientAllergyStatusCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(allergyId, "allergyId is required");
        if (command == null) {
            throw new InvalidPatientAllergyDataException("status", "El nuevo estado es obligatorio.");
        }
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID actorUserId = metadata.actorUserId();
        requirePatientExists(tenantId, patientId);

        PatientAllergySummary existing = repository.findById(tenantId, patientId, allergyId)
                .orElseThrow(PatientAllergyNotFoundException::new);

        AllergyStatus currentStatus = AllergyStatus.fromRaw(existing.status());
        AllergyStatus targetStatus;
        try {
            targetStatus = AllergyStatus.fromRaw(command.status());
        } catch (IllegalArgumentException ex) {
            throw new InvalidPatientAllergyDataException("status", ex.getMessage());
        }
        if (!currentStatus.canTransitionTo(targetStatus)) {
            throw new InvalidPatientAllergyDataException(
                    "status",
                    "Transición de estado de alergia no válida: " + currentStatus.name() + " -> " + targetStatus.name());
        }
        String notes = command.notes() != null
                ? normalizeOptional(command.notes(), "notes", MAX_NOTES_LENGTH)
                : existing.notes();

        Instant now = clock.instant();
        repository.updateStatus(tenantId, patientId, allergyId, targetStatus.name(), notes, actorUserId, now);

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                actorUserId,
                metadata.branchId(),
                "PATIENT_ALLERGY",
                allergyId,
                "PATIENT_ALLERGY_STATUS_CHANGED",
                now,
                null,
                metadata.correlationId(),
                Map.of("status", currentStatus.name()),
                Map.of("status", targetStatus.name(), "patientId", patientId.toString())));

        return repository.findById(tenantId, patientId, allergyId)
                .orElseThrow(PatientAllergyNotFoundException::new);
    }

    private void requirePatientExists(UUID tenantId, UUID patientId) {
        if (!repository.patientExists(tenantId, patientId)) {
            throw new PatientNotFoundException();
        }
    }

    private static AllergyType parseType(String raw) {
        try {
            return AllergyType.fromRaw(raw);
        } catch (IllegalArgumentException ex) {
            throw new InvalidPatientAllergyDataException("allergyType", ex.getMessage());
        }
    }

    private static AllergySeverity parseSeverity(String raw) {
        try {
            return AllergySeverity.fromRaw(raw);
        } catch (IllegalArgumentException ex) {
            throw new InvalidPatientAllergyDataException("severity", ex.getMessage());
        }
    }

    private static String normalizeRequired(String raw, String field, String requiredMessage, int maxLength) {
        if (raw == null || raw.isBlank()) {
            throw new InvalidPatientAllergyDataException(field, requiredMessage);
        }
        String trimmed = raw.trim();
        if (trimmed.length() > maxLength) {
            throw new InvalidPatientAllergyDataException(field, "El campo excede los " + maxLength + " caracteres.");
        }
        return trimmed;
    }

    private static String normalizeOptional(String raw, String field, int maxLength) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.length() > maxLength) {
            throw new InvalidPatientAllergyDataException(field, "El campo excede los " + maxLength + " caracteres.");
        }
        return trimmed;
    }
}
