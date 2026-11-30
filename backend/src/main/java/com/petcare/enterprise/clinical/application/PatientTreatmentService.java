package com.petcare.enterprise.clinical.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.clinical.application.PatientTreatmentRepository.CorrectionUpdateRecord;
import com.petcare.enterprise.clinical.application.PatientTreatmentRepository.NewCorrectionRecord;
import com.petcare.enterprise.clinical.application.PatientTreatmentRepository.NewFollowUpRecord;
import com.petcare.enterprise.clinical.application.PatientTreatmentRepository.NewTreatmentRecord;
import com.petcare.enterprise.clinical.application.PatientTreatmentRepository.StatusTransitionRecord;
import com.petcare.enterprise.clinical.application.PatientTreatmentRepository.TreatmentRecord;
import com.petcare.enterprise.clinical.application.PatientTreatmentRepository.UpdateTreatmentRecord;
import com.petcare.enterprise.clinical.domain.ClinicalOriginType;
import com.petcare.enterprise.clinical.domain.TreatmentComplianceLevel;
import com.petcare.enterprise.clinical.domain.TreatmentEvolutionStatus;
import com.petcare.enterprise.clinical.domain.TreatmentLifecycleRules;
import com.petcare.enterprise.clinical.domain.TreatmentStatus;
import java.time.Instant;
import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PatientTreatmentService implements PatientTreatmentUseCase {

    private final PatientTreatmentRepository repository;
    private final PreventiveCareLookupRepository lookup;
    private final PreventiveCareSupport support;
    private final AuditMetadataProvider auditMetadataProvider;
    private final AuditLogWriter auditWriter;
    private final ObjectMapper objectMapper;

    public PatientTreatmentService(
            PatientTreatmentRepository repository,
            PreventiveCareLookupRepository lookup,
            PreventiveCareSupport support,
            AuditMetadataProvider auditMetadataProvider,
            AuditLogWriter auditWriter,
            ObjectMapper objectMapper) {
        this.repository = Objects.requireNonNull(repository, "repository is required");
        this.lookup = Objects.requireNonNull(lookup, "lookup is required");
        this.support = Objects.requireNonNull(support, "support is required");
        this.auditMetadataProvider = Objects.requireNonNull(auditMetadataProvider, "auditMetadataProvider is required");
        this.auditWriter = Objects.requireNonNull(auditWriter, "auditWriter is required");
        this.objectMapper = Objects.requireNonNull(objectMapper, "objectMapper is required");
    }

    @Override
    @Transactional(readOnly = true)
    public TreatmentPageResult listByPatient(UUID patientId, String status, String originType, int page, int size) {
        UUID tenantId = auditMetadataProvider.requireTenantMetadata().tenantId();
        support.requirePatientExists(tenantId, patientId);
        String normalizedStatus = null;
        if (status != null && !status.isBlank()) {
            try {
                normalizedStatus = TreatmentStatus.fromRaw(status).name();
            } catch (IllegalArgumentException ex) {
                throw new InvalidPreventiveCareDataException("status", ex.getMessage());
            }
        }
        String normalizedOrigin = null;
        if (originType != null && !originType.isBlank()) {
            normalizedOrigin = support.parseOrigin(originType).name();
        }
        return repository.findByPatient(tenantId, patientId, normalizedStatus, normalizedOrigin, page, size);
    }

    @Override
    @Transactional(readOnly = true)
    public TreatmentDetailResult getById(UUID patientId, UUID treatmentId) {
        UUID tenantId = auditMetadataProvider.requireTenantMetadata().tenantId();
        support.requirePatientExists(tenantId, patientId);
        return repository.findDetailById(tenantId, patientId, treatmentId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException(
                        "No se encontró el tratamiento clínico solicitado."));
    }

    @Override
    @Transactional(readOnly = true)
    public List<UpcomingControlSummary> listUpcomingControlsByPatient(UUID patientId) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);
        return repository.findUpcomingControlsByPatient(tenantId, metadata.actorUserId(), patientId);
    }

    @Override
    @Transactional(readOnly = true)
    public UpcomingControlPageResult listUpcomingControls(
            UUID branchId, LocalDate from, LocalDate to, int page, int size) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        if (branchId != null) {
            if (!lookup.branchExists(tenantId, branchId)) {
                throw new PreventiveCareResourceNotFoundException("No se encontró la sucursal especificada en la clínica.");
            }
            support.requireBranchAccess(tenantId, metadata.actorUserId(), branchId);
        }
        if (from != null && to != null && to.isBefore(from)) {
            throw new InvalidPreventiveCareDataException("to", "La fecha final no puede ser anterior a la fecha inicial.");
        }
        return repository.findUpcomingControls(tenantId, metadata.actorUserId(), branchId, from, to, page, size);
    }

    @Override
    @Transactional
    public TreatmentDetailResult register(UUID patientId, RegisterTreatmentCommand command) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);
        UUID branchId = support.resolveBranchId(tenantId, metadata, command.branchId());

        String idempotencyKey = trimToNull(command.idempotencyKey());
        String treatmentName = requireNonBlank(command.treatmentName(), "treatmentName", "El nombre del tratamiento es obligatorio.");
        ClinicalOriginType origin = support.parseOrigin(command.originType());
        TreatmentStatus initialStatus;
        try {
            initialStatus = TreatmentLifecycleRules.resolveInitialStatus(origin, command.status());
            TreatmentLifecycleRules.validateDates(
                    command.startDate(), command.expectedEndDate(), command.actualEndDate(), command.nextFollowUpDate());
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("status", ex.getMessage());
        }

        support.validateConsultationContext(tenantId, patientId, branchId, origin, command.consultationId());
        validateProcedureLink(tenantId, patientId, branchId, command.consultationId(), command.procedureId());
        validateAppointmentLink(tenantId, patientId, branchId, command.nextControlAppointmentId());

        UUID responsibleVetId = resolveResponsibleVet(tenantId, metadata.actorUserId(), origin, command.responsibleVeterinarianId());

        List<UUID> prescriptionIds = deduplicateIds(command.prescriptionIds());
        if (origin == ClinicalOriginType.HISTORICO_EXTERNO && !prescriptionIds.isEmpty()) {
            throw new InvalidPreventiveCareDataException(
                    "prescriptionIds", "Un tratamiento histórico externo no puede vincular prescripciones internas.");
        }
        validatePrescriptionLinks(tenantId, metadata.actorUserId(), patientId, prescriptionIds);

        List<UUID> diagnosisIds = deduplicateIds(command.diagnosisIds());
        validateDiagnosisLinks(tenantId, patientId, diagnosisIds);

        if (idempotencyKey != null) {
            var existing = repository.findByIdempotencyKey(tenantId, idempotencyKey);
            if (existing.isPresent()) {
                var found = existing.get();
                if (!found.patientId().equals(patientId) || !found.treatmentName().equalsIgnoreCase(treatmentName)) {
                    throw new PreventiveCareConflictException(
                            "La clave de idempotencia ya fue utilizada para otro tratamiento diferente.");
                }
                return found;
            }
        }

        Instant now = Instant.now();
        UUID treatmentId = UUID.randomUUID();
        LocalDate effectiveStart = command.startDate() != null
                ? command.startDate()
                : (initialStatus == TreatmentStatus.ACTIVO ? LocalDate.now() : null);
        LocalDate effectiveActualEnd = initialStatus == TreatmentStatus.FINALIZADO
                ? (command.actualEndDate() != null ? command.actualEndDate() : LocalDate.now())
                : null;

        boolean inserted = repository.insertTreatmentIdempotent(new NewTreatmentRecord(
                treatmentId,
                tenantId,
                patientId,
                branchId,
                command.consultationId(),
                command.procedureId(),
                command.nextControlAppointmentId(),
                responsibleVetId,
                treatmentName,
                trimToNull(command.clinicalObjective()),
                trimToNull(command.description()),
                origin.name(),
                trimToNull(command.externalSource()),
                effectiveStart,
                command.expectedEndDate(),
                effectiveActualEnd,
                command.nextFollowUpDate(),
                initialStatus.name(),
                initialStatus == TreatmentStatus.ACTIVO ? now : null,
                initialStatus == TreatmentStatus.ACTIVO ? metadata.actorUserId() : null,
                initialStatus == TreatmentStatus.FINALIZADO ? now : null,
                initialStatus == TreatmentStatus.FINALIZADO ? metadata.actorUserId() : null,
                metadata.actorUserId(),
                metadata.actorUserId(),
                idempotencyKey,
                now));

        if (!inserted && idempotencyKey != null) {
            var existing = repository.findByIdempotencyKey(tenantId, idempotencyKey)
                    .orElseThrow(() -> new PreventiveCareConflictException("Conflicto de idempotencia al registrar tratamiento."));
            if (!existing.patientId().equals(patientId) || !existing.treatmentName().equalsIgnoreCase(treatmentName)) {
                throw new PreventiveCareConflictException("La clave de idempotencia ya fue utilizada para otro tratamiento.");
            }
            return existing;
        }

        for (UUID prescriptionId : prescriptionIds) {
            repository.linkPrescription(UUID.randomUUID(), tenantId, treatmentId, prescriptionId, metadata.actorUserId(), null, now);
        }
        if (!diagnosisIds.isEmpty()) {
            repository.replaceDiagnoses(tenantId, treatmentId, diagnosisIds, metadata.actorUserId(), now);
        }

        writeAudit(metadata, branchId, "CREATE_PATIENT_TREATMENT", treatmentId, Map.of(
                "patientId", patientId.toString(),
                "treatmentName", treatmentName,
                "originType", origin.name(),
                "status", initialStatus.name(),
                "linkedPrescriptions", prescriptionIds.size(),
                "linkedDiagnoses", diagnosisIds.size()));

        return getById(patientId, treatmentId);
    }

    @Override
    @Transactional
    public TreatmentDetailResult update(UUID patientId, UUID treatmentId, UpdateTreatmentCommand command) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        TreatmentRecord existing = loadForUpdate(tenantId, patientId, treatmentId);
        support.requireBranchAccess(tenantId, metadata.actorUserId(), existing.branchId());

        TreatmentStatus currentStatus = TreatmentStatus.fromRaw(existing.status());
        if (!currentStatus.allowsEditableUpdate()) {
            throw new PreventiveCareConflictException(
                    "Un tratamiento en estado " + currentStatus.name() + " es inmutable. Usa correcciones trazables.");
        }

        String treatmentName = requireNonBlank(command.treatmentName(), "treatmentName", "El nombre del tratamiento es obligatorio.");
        try {
            TreatmentLifecycleRules.validateDates(
                    command.startDate(), command.expectedEndDate(), existing.actualEndDate(), command.nextFollowUpDate());
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("startDate", ex.getMessage());
        }

        validateProcedureLink(tenantId, patientId, existing.branchId(), existing.consultationId(), command.procedureId());
        validateAppointmentLink(tenantId, patientId, existing.branchId(), command.nextControlAppointmentId());
        UUID vetId = resolveResponsibleVet(
                tenantId, metadata.actorUserId(), ClinicalOriginType.fromRaw(existing.originType()), command.responsibleVeterinarianId());

        List<UUID> diagnosisIds = command.diagnosisIds() != null ? deduplicateIds(command.diagnosisIds()) : null;
        if (diagnosisIds != null) {
            validateDiagnosisLinks(tenantId, patientId, diagnosisIds);
        }

        Instant now = Instant.now();
        boolean updated = repository.updateTreatment(new UpdateTreatmentRecord(
                tenantId,
                treatmentId,
                vetId,
                command.procedureId(),
                command.nextControlAppointmentId(),
                treatmentName,
                trimToNull(command.clinicalObjective()),
                trimToNull(command.description()),
                trimToNull(command.externalSource()),
                command.startDate(),
                command.expectedEndDate(),
                command.nextFollowUpDate(),
                metadata.actorUserId(),
                now,
                command.expectedVersion()));

        if (!updated) {
            throw new PreventiveCareConflictException(
                    "El tratamiento fue modificado concurrentemente. Recarga el detalle e intenta nuevamente.");
        }

        if (diagnosisIds != null) {
            repository.replaceDiagnoses(tenantId, treatmentId, diagnosisIds, metadata.actorUserId(), now);
        }

        writeAudit(metadata, existing.branchId(), "UPDATE_PATIENT_TREATMENT", treatmentId, Map.of(
                "patientId", patientId.toString(),
                "treatmentName", treatmentName,
                "status", currentStatus.name()));

        return getById(patientId, treatmentId);
    }

    @Override
    @Transactional
    public TreatmentDetailResult linkPrescriptions(UUID patientId, UUID treatmentId, LinkPrescriptionsCommand command) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        TreatmentRecord existing = loadForUpdate(tenantId, patientId, treatmentId);
        support.requireBranchAccess(tenantId, metadata.actorUserId(), existing.branchId());

        TreatmentStatus currentStatus = TreatmentStatus.fromRaw(existing.status());
        if (currentStatus.isTerminal()) {
            throw new PreventiveCareConflictException(
                    "No se pueden vincular nuevas prescripciones a un tratamiento en estado " + currentStatus.name() + ".");
        }
        if (ClinicalOriginType.HISTORICO_EXTERNO.name().equals(existing.originType())) {
            throw new InvalidPreventiveCareDataException(
                    "prescriptionIds", "Un tratamiento histórico externo no puede vincular prescripciones internas.");
        }

        List<UUID> prescriptionIds = deduplicateIds(command.prescriptionIds());
        if (prescriptionIds.isEmpty()) {
            throw new InvalidPreventiveCareDataException("prescriptionIds", "Debes seleccionar al menos una prescripción.");
        }
        validatePrescriptionLinks(tenantId, metadata.actorUserId(), patientId, prescriptionIds);

        Instant now = Instant.now();
        String notes = trimToNull(command.notes());
        for (UUID prescriptionId : prescriptionIds) {
            repository.linkPrescription(
                    UUID.randomUUID(), tenantId, treatmentId, prescriptionId, metadata.actorUserId(), notes, now);
        }

        writeAudit(metadata, existing.branchId(), "LINK_TREATMENT_PRESCRIPTIONS", treatmentId, Map.of(
                "patientId", patientId.toString(),
                "linkedCount", prescriptionIds.size()));

        return getById(patientId, treatmentId);
    }

    @Override
    @Transactional
    public TreatmentDetailResult start(UUID patientId, UUID treatmentId, TransitionTreatmentCommand command) {
        return transition(patientId, treatmentId, TreatmentStatus.ACTIVO, command, null, "START_PATIENT_TREATMENT");
    }

    @Override
    @Transactional
    public TreatmentDetailResult suspend(UUID patientId, UUID treatmentId, TransitionTreatmentCommand command) {
        return transition(patientId, treatmentId, TreatmentStatus.SUSPENDIDO, command, null, "SUSPEND_PATIENT_TREATMENT");
    }

    @Override
    @Transactional
    public TreatmentDetailResult complete(UUID patientId, UUID treatmentId, CompleteTreatmentCommand command) {
        LocalDate actualEnd = command != null && command.actualEndDate() != null ? command.actualEndDate() : LocalDate.now();
        TransitionTreatmentCommand transitionCmd = new TransitionTreatmentCommand(
                command != null ? command.reason() : null,
                actualEnd,
                command != null ? command.expectedVersion() : null);
        return transition(patientId, treatmentId, TreatmentStatus.FINALIZADO, transitionCmd, actualEnd, "COMPLETE_PATIENT_TREATMENT");
    }

    @Override
    @Transactional
    public TreatmentDetailResult cancel(UUID patientId, UUID treatmentId, TransitionTreatmentCommand command) {
        return transition(patientId, treatmentId, TreatmentStatus.CANCELADO, command, null, "CANCEL_PATIENT_TREATMENT");
    }

    @Override
    @Transactional
    public TreatmentDetailResult addFollowUp(UUID patientId, UUID treatmentId, FollowUpCommand command) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        TreatmentRecord existing = loadForUpdate(tenantId, patientId, treatmentId);
        support.requireBranchAccess(tenantId, metadata.actorUserId(), existing.branchId());

        TreatmentStatus currentStatus = TreatmentStatus.fromRaw(existing.status());
        if (!currentStatus.allowsFollowUp()) {
            throw new PreventiveCareConflictException(
                    "Solo se pueden registrar seguimientos en tratamientos en estado ACTIVO o SUSPENDIDO.");
        }

        String clinicalObservations = requireNonBlank(
                command.clinicalObservations(), "clinicalObservations", "Las observaciones clínicas verificadas son obligatorias.");

        TreatmentEvolutionStatus evolutionStatus;
        TreatmentComplianceLevel complianceLevel;
        try {
            evolutionStatus = TreatmentEvolutionStatus.fromRaw(command.evolutionStatus());
            complianceLevel = TreatmentComplianceLevel.fromRaw(command.reportedCompliance());
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("evolutionStatus", ex.getMessage());
        }

        if (existing.startDate() != null && command.nextFollowUpDate() != null
                && command.nextFollowUpDate().isBefore(existing.startDate())) {
            throw new InvalidPreventiveCareDataException(
                    "nextFollowUpDate", "La fecha de próximo control no puede ser anterior al inicio del tratamiento.");
        }

        if (command.consultationId() != null) {
            var ctx = lookup.findConsultationContext(tenantId, command.consultationId())
                    .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la consulta de seguimiento."));
            if (!ctx.patientId().equals(patientId)) {
                throw new InvalidPreventiveCareDataException(
                        "consultationId", "La consulta de seguimiento no pertenece al paciente.");
            }
            support.requireBranchAccess(tenantId, metadata.actorUserId(), ctx.branchId());
        }

        validateAppointmentLink(tenantId, patientId, existing.branchId(), command.nextControlAppointmentId());
        UUID vetId = resolveResponsibleVet(
                tenantId, metadata.actorUserId(), ClinicalOriginType.fromRaw(existing.originType()), command.responsibleVeterinarianId());

        Instant now = Instant.now();
        Instant followUpAt = command.followUpAt() != null ? command.followUpAt() : now;
        UUID followUpId = UUID.randomUUID();

        repository.insertFollowUp(new NewFollowUpRecord(
                followUpId,
                tenantId,
                treatmentId,
                command.consultationId(),
                vetId,
                followUpAt,
                evolutionStatus.name(),
                clinicalObservations,
                trimToNull(command.ownerReportedNotes()),
                complianceLevel.name(),
                trimToNull(command.adverseReactions()),
                trimToNull(command.indicatedChanges()),
                command.nextFollowUpDate(),
                metadata.actorUserId(),
                now));

        if (command.nextFollowUpDate() != null || command.nextControlAppointmentId() != null) {
            repository.updateFollowUpDateAndAppointment(
                    tenantId,
                    treatmentId,
                    command.nextFollowUpDate() != null ? command.nextFollowUpDate() : existing.nextFollowUpDate(),
                    command.nextControlAppointmentId() != null ? command.nextControlAppointmentId() : existing.nextControlAppointmentId(),
                    metadata.actorUserId(),
                    now);
        }

        writeAudit(metadata, existing.branchId(), "ADD_PATIENT_TREATMENT_FOLLOW_UP", treatmentId, Map.of(
                "patientId", patientId.toString(),
                "followUpId", followUpId.toString(),
                "evolutionStatus", evolutionStatus.name(),
                "reportedCompliance", complianceLevel.name()));

        return getById(patientId, treatmentId);
    }

    @Override
    @Transactional
    public TreatmentDetailResult correct(UUID patientId, UUID treatmentId, CorrectionCommand command) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        TreatmentRecord existing = loadForUpdate(tenantId, patientId, treatmentId);
        support.requireBranchAccess(tenantId, metadata.actorUserId(), existing.branchId());

        if (TreatmentStatus.CANCELADO.name().equals(existing.status())) {
            throw new PreventiveCareConflictException("No se pueden registrar correcciones sobre un tratamiento CANCELADO.");
        }

        String correctionReason = requireNonBlank(
                command.correctionReason(), "correctionReason", "El motivo de corrección es obligatorio.");
        String newName = command.treatmentName() != null && !command.treatmentName().isBlank()
                ? command.treatmentName().trim()
                : existing.treatmentName();
        String newObjective = command.clinicalObjective() != null
                ? trimToNull(command.clinicalObjective())
                : existing.clinicalObjective();
        String newDescription = command.description() != null
                ? trimToNull(command.description())
                : existing.description();
        LocalDate newStart = command.startDate() != null ? command.startDate() : existing.startDate();
        LocalDate newExpectedEnd = command.expectedEndDate() != null ? command.expectedEndDate() : existing.expectedEndDate();
        LocalDate newActualEnd = command.actualEndDate() != null ? command.actualEndDate() : existing.actualEndDate();
        LocalDate newNextFollowUp = command.nextFollowUpDate() != null ? command.nextFollowUpDate() : existing.nextFollowUpDate();

        try {
            TreatmentLifecycleRules.validateDates(newStart, newExpectedEnd, newActualEnd, newNextFollowUp);
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("startDate", ex.getMessage());
        }

        String previousJson = toJson(snapshotMap(
                existing.treatmentName(), existing.clinicalObjective(), existing.description(),
                existing.startDate(), existing.expectedEndDate(), existing.actualEndDate(), existing.nextFollowUpDate()));
        String newJson = toJson(snapshotMap(
                newName, newObjective, newDescription, newStart, newExpectedEnd, newActualEnd, newNextFollowUp));

        Instant now = Instant.now();
        UUID correctionId = UUID.randomUUID();
        repository.insertCorrection(new NewCorrectionRecord(
                correctionId, tenantId, treatmentId, metadata.actorUserId(), correctionReason, previousJson, newJson, now));
        repository.applyCorrection(new CorrectionUpdateRecord(
                tenantId, treatmentId, newName, newObjective, newDescription,
                newStart, newExpectedEnd, newActualEnd, newNextFollowUp, metadata.actorUserId(), now));

        writeAudit(metadata, existing.branchId(), "CORRECT_PATIENT_TREATMENT", treatmentId, Map.of(
                "patientId", patientId.toString(),
                "correctionId", correctionId.toString(),
                "correctionReason", correctionReason));

        return getById(patientId, treatmentId);
    }

    private TreatmentDetailResult transition(
            UUID patientId,
            UUID treatmentId,
            TreatmentStatus target,
            TransitionTreatmentCommand command,
            LocalDate actualEndDate,
            String auditAction) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        TreatmentRecord existing = loadForUpdate(tenantId, patientId, treatmentId);
        support.requireBranchAccess(tenantId, metadata.actorUserId(), existing.branchId());

        TreatmentStatus current = TreatmentStatus.fromRaw(existing.status());
        String reason = command != null ? trimToNull(command.reason()) : null;

        try {
            TreatmentLifecycleRules.validateTransition(current, target, existing.expectedEndDate(), actualEndDate, reason);
            if (target == TreatmentStatus.FINALIZADO && existing.startDate() != null && actualEndDate != null
                    && actualEndDate.isBefore(existing.startDate())) {
                throw new IllegalArgumentException("La fecha real de finalización no puede ser anterior al inicio.");
            }
        } catch (IllegalStateException ex) {
            throw new PreventiveCareConflictException(ex.getMessage());
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("reason", ex.getMessage());
        }

        Instant now = Instant.now();
        boolean updated = repository.transitionStatus(new StatusTransitionRecord(
                tenantId,
                treatmentId,
                target.name(),
                reason,
                target == TreatmentStatus.FINALIZADO ? actualEndDate : existing.actualEndDate(),
                target == TreatmentStatus.ACTIVO ? (existing.startedAt() != null ? existing.startedAt() : now) : existing.startedAt(),
                target == TreatmentStatus.ACTIVO ? metadata.actorUserId() : null,
                target == TreatmentStatus.SUSPENDIDO ? now : existing.suspendedAt(),
                target == TreatmentStatus.SUSPENDIDO ? metadata.actorUserId() : null,
                target == TreatmentStatus.FINALIZADO ? now : existing.completedAt(),
                target == TreatmentStatus.FINALIZADO ? metadata.actorUserId() : null,
                target == TreatmentStatus.CANCELADO ? now : existing.cancelledAt(),
                target == TreatmentStatus.CANCELADO ? metadata.actorUserId() : null,
                metadata.actorUserId(),
                now,
                command != null ? command.expectedVersion() : null));

        if (!updated) {
            throw new PreventiveCareConflictException(
                    "El tratamiento fue modificado concurrentemente. Recarga el detalle e intenta nuevamente.");
        }

        Map<String, Object> auditDetails = new LinkedHashMap<>();
        auditDetails.put("patientId", patientId.toString());
        auditDetails.put("previousStatus", current.name());
        auditDetails.put("newStatus", target.name());
        if (reason != null) {
            auditDetails.put("reason", reason);
        }
        writeAudit(metadata, existing.branchId(), auditAction, treatmentId, auditDetails);

        return getById(patientId, treatmentId);
    }

    private TreatmentRecord loadForUpdate(UUID tenantId, UUID patientId, UUID treatmentId) {
        return repository.findByIdForUpdate(tenantId, patientId, treatmentId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException(
                        "No se encontró el tratamiento clínico solicitado."));
    }

    private void validateProcedureLink(
            UUID tenantId, UUID patientId, UUID branchId, UUID consultationId, UUID procedureId) {
        if (procedureId == null) {
            return;
        }
        var proc = repository.findProcedureContext(tenantId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento clínico indicado."));
        if (!proc.patientId().equals(patientId)) {
            throw new InvalidPreventiveCareDataException("procedureId", "El procedimiento indicado no pertenece al paciente.");
        }
        if (!proc.branchId().equals(branchId)) {
            throw new InvalidPreventiveCareDataException("procedureId", "El procedimiento pertenece a otra sucursal.");
        }
        if ("CANCELADO".equals(proc.status())) {
            throw new PreventiveCareConflictException("No se puede vincular un tratamiento a un procedimiento CANCELADO.");
        }
        if (consultationId != null && proc.consultationId() != null && !proc.consultationId().equals(consultationId)) {
            throw new InvalidPreventiveCareDataException(
                    "procedureId", "El procedimiento pertenece a una consulta distinta a la seleccionada.");
        }
    }

    private void validateAppointmentLink(UUID tenantId, UUID patientId, UUID branchId, UUID appointmentId) {
        if (appointmentId == null) {
            return;
        }
        var appt = lookup.findAppointmentContext(tenantId, appointmentId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la cita de control indicada."));
        if (!appt.patientId().equals(patientId)) {
            throw new InvalidPreventiveCareDataException("nextControlAppointmentId", "La cita indicada no pertenece al paciente.");
        }
        if (!appt.branchId().equals(branchId)) {
            throw new InvalidPreventiveCareDataException("nextControlAppointmentId", "La cita pertenece a otra sucursal.");
        }
        if ("CANCELADA".equals(appt.status())) {
            throw new PreventiveCareConflictException("No se puede vincular una cita CANCELADA como próximo control.");
        }
    }

    private UUID resolveResponsibleVet(
            UUID tenantId, UUID actorUserId, ClinicalOriginType origin, UUID requestedVetId) {
        if (requestedVetId == null) {
            return origin == ClinicalOriginType.HISTORICO_EXTERNO ? null : actorUserId;
        }
        if (!repository.isVeterinarianInTenant(tenantId, requestedVetId)) {
            throw new InvalidPreventiveCareDataException(
                    "responsibleVeterinarianId", "El profesional responsable no pertenece a la clínica.");
        }
        return requestedVetId;
    }

    private void validatePrescriptionLinks(UUID tenantId, UUID actorUserId, UUID patientId, List<UUID> prescriptionIds) {
        for (UUID prescriptionId : prescriptionIds) {
            var presc = repository.findPrescriptionContext(tenantId, prescriptionId)
                    .orElseThrow(() -> new PreventiveCareResourceNotFoundException(
                            "No se encontró la prescripción indicada."));
            if (!presc.patientId().equals(patientId)) {
                throw new InvalidPreventiveCareDataException(
                        "prescriptionIds", "La prescripción seleccionada no pertenece al paciente.");
            }
            support.requireBranchAccess(tenantId, actorUserId, presc.branchId());
            if ("ANULADA".equals(presc.status())) {
                throw new PreventiveCareConflictException("No se puede vincular una prescripción ANULADA.");
            }
        }
    }

    private void validateDiagnosisLinks(UUID tenantId, UUID patientId, List<UUID> diagnosisIds) {
        for (UUID diagnosisId : diagnosisIds) {
            var diag = repository.findDiagnosisContext(tenantId, diagnosisId)
                    .orElseThrow(() -> new PreventiveCareResourceNotFoundException(
                            "No se encontró el diagnóstico indicado."));
            if (!diag.patientId().equals(patientId)) {
                throw new InvalidPreventiveCareDataException(
                        "diagnosisIds", "El diagnóstico seleccionado no pertenece al paciente.");
            }
        }
    }

    private void writeAudit(AuditMetadata metadata, UUID branchId, String action, UUID treatmentId, Map<String, Object> details) {
        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                metadata.tenantId(),
                metadata.actorUserId(),
                branchId,
                "PATIENT_TREATMENT",
                treatmentId,
                action,
                Instant.now(),
                null,
                metadata.correlationId(),
                null,
                details));
    }

    private Map<String, Object> snapshotMap(
            String name,
            String objective,
            String description,
            LocalDate startDate,
            LocalDate expectedEndDate,
            LocalDate actualEndDate,
            LocalDate nextFollowUpDate) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("treatmentName", name);
        map.put("clinicalObjective", objective);
        map.put("description", description);
        map.put("startDate", startDate != null ? startDate.toString() : null);
        map.put("expectedEndDate", expectedEndDate != null ? expectedEndDate.toString() : null);
        map.put("actualEndDate", actualEndDate != null ? actualEndDate.toString() : null);
        map.put("nextFollowUpDate", nextFollowUpDate != null ? nextFollowUpDate.toString() : null);
        return map;
    }

    private String toJson(Map<String, Object> payload) {
        try {
            return objectMapper.writeValueAsString(payload);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("No se pudo serializar el snapshot de corrección.", ex);
        }
    }

    private static List<UUID> deduplicateIds(List<UUID> ids) {
        if (ids == null || ids.isEmpty()) {
            return List.of();
        }
        return List.copyOf(new LinkedHashSet<>(ids.stream().filter(Objects::nonNull).toList()));
    }

    private static String requireNonBlank(String value, String field, String message) {
        if (value == null || value.isBlank()) {
            throw new InvalidPreventiveCareDataException(field, message);
        }
        return value.trim();
    }

    private static String trimToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
