package com.petcare.enterprise.clinical.application;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.clinical.application.PatientProcedureRepository.ApplyCorrectionRecord;
import com.petcare.enterprise.clinical.application.PatientProcedureRepository.CompleteProcedureRecord;
import com.petcare.enterprise.clinical.application.PatientProcedureRepository.NewFollowUpRecord;
import com.petcare.enterprise.clinical.application.PatientProcedureRepository.NewProcedureMaterialRecord;
import com.petcare.enterprise.clinical.application.PatientProcedureRepository.NewProcedureRecord;
import com.petcare.enterprise.clinical.application.PatientProcedureRepository.UpdateScheduledProcedureRecord;
import com.petcare.enterprise.clinical.domain.ClinicalOriginType;
import com.petcare.enterprise.clinical.domain.ProcedureFollowUpStatus;
import com.petcare.enterprise.clinical.domain.ProcedureStatus;
import com.petcare.enterprise.clinical.domain.ProcedureType;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase.ClinicalDispensationMovementResult;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase.ClinicalMaterialRequest;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase.ConsumeClinicalBatchCommand;
import com.petcare.enterprise.tenancy.application.TenantContext;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PatientProcedureService implements PatientProcedureUseCase {

    private static final String ENTITY_TYPE = "PATIENT_PROCEDURE";
    private static final String SOURCE_TYPE = "PROCEDURE";

    private final TenantContext tenantContext;
    private final AuditMetadataProvider audit;
    private final PreventiveCareSupport support;
    private final PreventiveCareLookupRepository lookup;
    private final PatientProcedureRepository repository;
    private final InventoryConsumptionUseCase inventoryConsumption;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    public PatientProcedureService(
            TenantContext tenantContext,
            AuditMetadataProvider audit,
            PreventiveCareSupport support,
            PreventiveCareLookupRepository lookup,
            PatientProcedureRepository repository,
            InventoryConsumptionUseCase inventoryConsumption,
            ObjectMapper objectMapper,
            Clock clock) {
        this.tenantContext = Objects.requireNonNull(tenantContext, "tenantContext is required");
        this.audit = Objects.requireNonNull(audit, "audit is required");
        this.support = Objects.requireNonNull(support, "support is required");
        this.lookup = Objects.requireNonNull(lookup, "lookup is required");
        this.repository = Objects.requireNonNull(repository, "repository is required");
        this.inventoryConsumption = Objects.requireNonNull(inventoryConsumption, "inventoryConsumption is required");
        this.objectMapper = Objects.requireNonNull(objectMapper, "objectMapper is required");
        this.clock = Objects.requireNonNull(clock, "clock is required");
    }

    @Override
    @Transactional(readOnly = true)
    public PatientProcedurePage listByPatient(
            UUID patientId,
            String procedureType,
            String status,
            String followUpStatus,
            int page,
            int size) {
        Objects.requireNonNull(patientId, "patientId is required");
        UUID tenantId = tenantContext.requireTenant().tenantId();
        support.requirePatientExists(tenantId, patientId);

        String normType = procedureType != null && !procedureType.isBlank() ? parseProcedureType(procedureType).name() : null;
        String normStatus = status != null && !status.isBlank() ? parseStatus(status).name() : null;
        String normFollowUp = followUpStatus != null && !followUpStatus.isBlank() ? parseFollowUpStatus(followUpStatus).name() : null;

        long total = repository.countByPatient(tenantId, patientId, normType, normStatus, normFollowUp);
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / size);
        List<PatientProcedureSummary> content = repository.findByPatient(
                tenantId, patientId, normType, normStatus, normFollowUp, size, (long) page * size);
        return new PatientProcedurePage(content, page, size, total, totalPages);
    }

    @Override
    @Transactional(readOnly = true)
    public PatientProcedureDetail getById(UUID patientId, UUID procedureId) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(procedureId, "procedureId is required");
        UUID tenantId = tenantContext.requireTenant().tenantId();
        support.requirePatientExists(tenantId, patientId);
        return repository.findDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento clínico solicitado."));
    }

    @Override
    @Transactional(readOnly = true)
    public List<ProcedureMaterialSummary> listMaterials(UUID patientId, UUID procedureId) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(procedureId, "procedureId is required");
        UUID tenantId = tenantContext.requireTenant().tenantId();
        support.requirePatientExists(tenantId, patientId);
        repository.findDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento clínico solicitado."));
        return repository.findMaterialsByProcedure(tenantId, procedureId);
    }

    @Override
    @Transactional
    public PatientProcedureDetail register(UUID patientId, RegisterProcedureCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(command, "command is required");

        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        UUID branchId = support.resolveBranchId(tenantId, metadata, command.branchId());
        ClinicalOriginType origin = support.parseOrigin(command.originType());
        ProcedureType procedureType = parseProcedureType(command.procedureType());
        ProcedureStatus initialStatus = resolveInitialStatus(origin, command.status());
        ProcedureFollowUpStatus followUpStatus = resolveFollowUpStatusForState(initialStatus, command.followUpStatus());

        String procedureName = PreventiveCareSupport.normalizeRequired(
                command.procedureName(), "procedureName", "El nombre del procedimiento es obligatorio.", 180);

        String idempotencyKey = PreventiveCareSupport.normalizeOptional(command.idempotencyKey(), "idempotencyKey", 100);
        if (idempotencyKey != null) {
            Optional<PatientProcedureDetail> existing = repository.findByIdempotencyKey(tenantId, idempotencyKey);
            if (existing.isPresent()) {
                PatientProcedureDetail prev = existing.get();
                if (!prev.patientId().equals(patientId)
                        || !prev.procedureType().equals(procedureType.name())
                        || !prev.procedureName().equalsIgnoreCase(procedureName)) {
                    throw new PreventiveCareConflictException(
                            "La clave de idempotencia ya fue utilizada para otro procedimiento clínico.");
                }
                return prev;
            }
        }

        String description = PreventiveCareSupport.normalizeOptional(command.description(), "description", 2000);
        String clinicalIndication = PreventiveCareSupport.normalizeOptional(command.clinicalIndication(), "clinicalIndication", 2000);
        String externalSource = PreventiveCareSupport.normalizeOptional(command.externalSource(), "externalSource", 150);

        if (origin == ClinicalOriginType.HISTORICO_EXTERNO && externalSource == null) {
            throw new InvalidPreventiveCareDataException(
                    "externalSource", "El origen o clínica externa es obligatorio para registros históricos.");
        }

        support.validateConsultationContext(tenantId, patientId, branchId, origin, command.consultationId());
        validateAppointmentContext(tenantId, patientId, branchId, origin, command.appointmentId(), command.consultationId());

        Instant now = clock.instant();
        Instant scheduledFor = command.scheduledFor();
        Instant startedAt = null;
        UUID startedBy = null;
        Instant completedAt = null;
        UUID completedBy = null;

        if (initialStatus == ProcedureStatus.PROGRAMADO) {
            if (scheduledFor == null) {
                throw new InvalidPreventiveCareDataException(
                        "scheduledFor", "La fecha programada es obligatoria cuando el procedimiento se registra como PROGRAMADO.");
            }
        } else if (initialStatus == ProcedureStatus.EN_EJECUCION) {
            startedAt = command.startedAt() != null ? command.startedAt() : now;
            if (startedAt.isAfter(now.plusSeconds(300))) {
                throw new InvalidPreventiveCareDataException("startedAt", "La fecha de inicio no puede estar en el futuro.");
            }
            startedBy = metadata.actorUserId();
        } else if (initialStatus == ProcedureStatus.REALIZADO) {
            completedAt = command.completedAt() != null ? command.completedAt() : now;
            if (completedAt.isAfter(now.plusSeconds(300))) {
                throw new InvalidPreventiveCareDataException("completedAt", "La fecha de realización no puede estar en el futuro.");
            }
            startedAt = command.startedAt() != null ? command.startedAt() : completedAt;
            if (origin != ClinicalOriginType.HISTORICO_EXTERNO) {
                startedBy = metadata.actorUserId();
                completedBy = metadata.actorUserId();
            }
        }

        String anesthesiaProtocol = PreventiveCareSupport.normalizeOptional(command.anesthesiaProtocol(), "anesthesiaProtocol", 1500);
        String asaRisk = PreventiveCareSupport.normalizeOptional(command.asaRiskClassification(), "asaRiskClassification", 30);
        String surgicalApproach = PreventiveCareSupport.normalizeOptional(command.surgicalApproach(), "surgicalApproach", 1500);
        String preObservations = PreventiveCareSupport.normalizeOptional(command.preObservations(), "preObservations", 2000);
        String findings = PreventiveCareSupport.normalizeOptional(command.findings(), "findings", 2000);
        String results = PreventiveCareSupport.normalizeOptional(command.results(), "results", 2000);
        String complications = PreventiveCareSupport.normalizeOptional(command.complications(), "complications", 2000);
        String postOpInstructions = PreventiveCareSupport.normalizeOptional(command.postOpInstructions(), "postOpInstructions", 2000);

        validateSurgicalRequirements(procedureType, initialStatus, origin, anesthesiaProtocol, findings, results);

        if (command.nextFollowUpDate() != null && initialStatus != ProcedureStatus.REALIZADO && origin != ClinicalOriginType.HISTORICO_EXTERNO) {
            throw new InvalidPreventiveCareDataException(
                    "nextFollowUpDate", "La fecha de próximo control solo aplica a procedimientos realizados.");
        }

        List<ValidatedMaterialInput> validatedMaterials = validateMaterialsInput(
                tenantId, patientId, branchId, command.consultationId(), origin, command.materials());

        UUID procedureId = UUID.randomUUID();
        UUID responsibleVetId = origin == ClinicalOriginType.HISTORICO_EXTERNO ? null : metadata.actorUserId();

        NewProcedureRecord newRecord = new NewProcedureRecord(
                procedureId,
                tenantId,
                patientId,
                branchId,
                command.consultationId(),
                command.appointmentId(),
                procedureType.name(),
                procedureName,
                description,
                clinicalIndication,
                responsibleVetId,
                metadata.actorUserId(),
                scheduledFor,
                startedAt,
                startedBy,
                completedAt,
                completedBy,
                initialStatus.name(),
                followUpStatus.name(),
                anesthesiaProtocol,
                asaRisk,
                surgicalApproach,
                preObservations,
                findings,
                results,
                complications,
                postOpInstructions,
                command.nextFollowUpDate(),
                origin.name(),
                externalSource,
                false,
                null,
                idempotencyKey,
                now);

        if (idempotencyKey != null) {
            boolean inserted = repository.insertProcedureIfAbsent(newRecord);
            if (!inserted) {
                PatientProcedureDetail existing = repository.findByIdempotencyKey(tenantId, idempotencyKey)
                        .orElseThrow(() -> new PreventiveCareConflictException(
                                "Conflicto de idempotencia al registrar procedimiento."));
                if (!existing.patientId().equals(patientId)
                        || !existing.procedureType().equals(procedureType.name())
                        || !existing.procedureName().equalsIgnoreCase(procedureName)) {
                    throw new PreventiveCareConflictException(
                            "La clave de idempotencia ya fue utilizada para otro procedimiento clínico.");
                }
                return existing;
            }
        } else {
            try {
                repository.insertProcedure(newRecord);
            } catch (DuplicateKeyException ex) {
                throw new PreventiveCareConflictException("Ya existe un procedimiento registrado con la misma referencia.");
            }
        }

        boolean consumeNow = initialStatus == ProcedureStatus.EN_EJECUCION || initialStatus == ProcedureStatus.REALIZADO;
        persistAndConsumeMaterials(
                metadata,
                branchId,
                procedureId,
                origin,
                validatedMaterials,
                consumeNow,
                now);

        support.writeAudit(
                metadata,
                branchId,
                ENTITY_TYPE,
                procedureId,
                "PROCEDURE_REGISTERED",
                now,
                null,
                buildProcedureAuditMap(procedureId, procedureType.name(), procedureName, initialStatus.name(), origin.name()));

        return repository.findDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento registrado."));
    }

    @Override
    @Transactional
    public PatientProcedureDetail updateScheduled(UUID patientId, UUID procedureId, UpdateScheduledProcedureCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(procedureId, "procedureId is required");
        Objects.requireNonNull(command, "command is required");

        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        PatientProcedureDetail current = repository.lockAndFindDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento clínico solicitado."));
        support.requireBranchAccess(tenantId, metadata.actorUserId(), current.branchId());

        if (!ProcedureStatus.PROGRAMADO.name().equals(current.status())) {
            throw new PreventiveCareConflictException(
                    "Solo se pueden editar directamente los procedimientos en estado PROGRAMADO. Para procedimientos realizados utilice una corrección trazable.");
        }

        ProcedureType procedureType = command.procedureType() != null && !command.procedureType().isBlank()
                ? parseProcedureType(command.procedureType())
                : ProcedureType.fromRaw(current.procedureType());
        String procedureName = PreventiveCareSupport.normalizeRequired(
                command.procedureName(), "procedureName", "El nombre del procedimiento es obligatorio.", 180);
        String description = PreventiveCareSupport.normalizeOptional(command.description(), "description", 2000);
        String clinicalIndication = PreventiveCareSupport.normalizeOptional(command.clinicalIndication(), "clinicalIndication", 2000);
        Instant scheduledFor = command.scheduledFor() != null ? command.scheduledFor() : current.scheduledFor();
        if (scheduledFor == null) {
            throw new InvalidPreventiveCareDataException("scheduledFor", "La fecha programada es obligatoria.");
        }

        Instant now = clock.instant();
        repository.updateScheduledProcedure(new UpdateScheduledProcedureRecord(
                tenantId,
                procedureId,
                procedureType.name(),
                procedureName,
                description,
                clinicalIndication,
                scheduledFor,
                PreventiveCareSupport.normalizeOptional(command.anesthesiaProtocol(), "anesthesiaProtocol", 1500),
                PreventiveCareSupport.normalizeOptional(command.asaRiskClassification(), "asaRiskClassification", 30),
                PreventiveCareSupport.normalizeOptional(command.surgicalApproach(), "surgicalApproach", 1500),
                PreventiveCareSupport.normalizeOptional(command.preObservations(), "preObservations", 2000),
                metadata.actorUserId(),
                now));

        if (command.materials() != null) {
            ClinicalOriginType origin = ClinicalOriginType.fromRaw(current.originType());
            List<ValidatedMaterialInput> validated = validateMaterialsInput(
                    tenantId, patientId, current.branchId(), current.consultationId(), origin, command.materials());
            List<NewProcedureMaterialRecord> planned = validated.stream()
                    .map(v -> new NewProcedureMaterialRecord(
                            UUID.randomUUID(), tenantId, procedureId, v.productId(), v.batchId(), null,
                            v.quantity(), null, v.prescriptionItemId(), v.consumeInventory(), false, null,
                            v.notes(), metadata.actorUserId(), now))
                    .toList();
            repository.replacePlannedMaterials(tenantId, procedureId, planned);
        }

        support.writeAudit(
                metadata,
                current.branchId(),
                ENTITY_TYPE,
                procedureId,
                "PROCEDURE_UPDATED",
                now,
                buildProcedureAuditMap(procedureId, current.procedureType(), current.procedureName(), current.status(), current.originType()),
                buildProcedureAuditMap(procedureId, procedureType.name(), procedureName, current.status(), current.originType()));

        return repository.findDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento actualizado."));
    }

    @Override
    @Transactional
    public PatientProcedureDetail startExecution(UUID patientId, UUID procedureId, StartProcedureCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(procedureId, "procedureId is required");
        Objects.requireNonNull(command, "command is required");

        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        PatientProcedureDetail current = repository.lockAndFindDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento clínico solicitado."));
        support.requireBranchAccess(tenantId, metadata.actorUserId(), current.branchId());

        ProcedureStatus currentStatus = ProcedureStatus.fromRaw(current.status());
        if (!currentStatus.canTransitionTo(ProcedureStatus.EN_EJECUCION)) {
            throw new PreventiveCareConflictException(
                    "No es posible iniciar la ejecución desde el estado " + current.status() + ".");
        }

        Instant now = clock.instant();
        Instant startedAt = command.startedAt() != null ? command.startedAt() : now;
        if (startedAt.isAfter(now.plusSeconds(300))) {
            throw new InvalidPreventiveCareDataException("startedAt", "La fecha de inicio no puede estar en el futuro.");
        }

        String anesthesiaProtocol = command.anesthesiaProtocol() != null
                ? PreventiveCareSupport.normalizeOptional(command.anesthesiaProtocol(), "anesthesiaProtocol", 1500)
                : current.anesthesiaProtocol();
        String asaRisk = command.asaRiskClassification() != null
                ? PreventiveCareSupport.normalizeOptional(command.asaRiskClassification(), "asaRiskClassification", 30)
                : current.asaRiskClassification();
        String surgicalApproach = command.surgicalApproach() != null
                ? PreventiveCareSupport.normalizeOptional(command.surgicalApproach(), "surgicalApproach", 1500)
                : current.surgicalApproach();
        String preObservations = command.preObservations() != null
                ? PreventiveCareSupport.normalizeOptional(command.preObservations(), "preObservations", 2000)
                : current.preObservations();

        repository.markStarted(
                tenantId,
                procedureId,
                metadata.actorUserId(),
                startedAt,
                anesthesiaProtocol,
                asaRisk,
                surgicalApproach,
                preObservations,
                now);

        consumePendingMaterials(metadata, current, now);

        support.writeAudit(
                metadata,
                current.branchId(),
                ENTITY_TYPE,
                procedureId,
                "PROCEDURE_STARTED",
                now,
                Map.of("status", current.status()),
                Map.of("status", ProcedureStatus.EN_EJECUCION.name(), "startedAt", startedAt.toString()));

        return repository.findDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento iniciado."));
    }

    @Override
    @Transactional
    public PatientProcedureDetail complete(UUID patientId, UUID procedureId, CompleteProcedureCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(procedureId, "procedureId is required");
        Objects.requireNonNull(command, "command is required");

        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        PatientProcedureDetail current = repository.lockAndFindDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento clínico solicitado."));
        support.requireBranchAccess(tenantId, metadata.actorUserId(), current.branchId());

        ProcedureStatus currentStatus = ProcedureStatus.fromRaw(current.status());
        if (!currentStatus.canTransitionTo(ProcedureStatus.REALIZADO)) {
            throw new PreventiveCareConflictException(
                    "No es posible finalizar el procedimiento desde el estado " + current.status() + ".");
        }

        Instant now = clock.instant();
        Instant completedAt = command.completedAt() != null ? command.completedAt() : now;
        if (completedAt.isAfter(now.plusSeconds(300))) {
            throw new InvalidPreventiveCareDataException("completedAt", "La fecha de finalización no puede estar en el futuro.");
        }

        ProcedureType procedureType = ProcedureType.fromRaw(current.procedureType());
        ClinicalOriginType origin = ClinicalOriginType.fromRaw(current.originType());
        String anesthesiaProtocol = command.anesthesiaProtocol() != null
                ? PreventiveCareSupport.normalizeOptional(command.anesthesiaProtocol(), "anesthesiaProtocol", 1500)
                : current.anesthesiaProtocol();
        String asaRisk = command.asaRiskClassification() != null
                ? PreventiveCareSupport.normalizeOptional(command.asaRiskClassification(), "asaRiskClassification", 30)
                : current.asaRiskClassification();
        String surgicalApproach = command.surgicalApproach() != null
                ? PreventiveCareSupport.normalizeOptional(command.surgicalApproach(), "surgicalApproach", 1500)
                : current.surgicalApproach();
        String findings = PreventiveCareSupport.normalizeOptional(command.findings(), "findings", 2000);
        String results = PreventiveCareSupport.normalizeOptional(command.results(), "results", 2000);
        String complications = PreventiveCareSupport.normalizeOptional(command.complications(), "complications", 2000);
        String postOpInstructions = PreventiveCareSupport.normalizeOptional(command.postOpInstructions(), "postOpInstructions", 2000);

        validateSurgicalRequirements(procedureType, ProcedureStatus.REALIZADO, origin, anesthesiaProtocol, findings, results);

        ProcedureFollowUpStatus followUpStatus = resolveFollowUpStatusForState(
                ProcedureStatus.REALIZADO,
                command.followUpStatus() != null ? command.followUpStatus() : current.followUpStatus());

        boolean consumedNew = false;
        if (command.materials() != null && !command.materials().isEmpty()) {
            List<ValidatedMaterialInput> newMaterials = validateMaterialsInput(
                    tenantId, patientId, current.branchId(), current.consultationId(), origin, command.materials());
            consumedNew = persistAndConsumeMaterials(metadata, current.branchId(), procedureId, origin, newMaterials, true, now);
        }

        // Consume any planned materials that were not yet consumed during EN_EJECUCION
        boolean consumedPending = consumePendingMaterials(metadata, current, now);
        boolean consumedAny = current.inventoryConsumed() || consumedNew || consumedPending;
        Instant consumedAt = current.inventoryConsumedAt() != null
                ? current.inventoryConsumedAt()
                : (consumedAny ? now : null);

        repository.markCompleted(new CompleteProcedureRecord(
                tenantId,
                procedureId,
                metadata.actorUserId(),
                completedAt,
                anesthesiaProtocol,
                asaRisk,
                surgicalApproach,
                findings,
                results,
                complications,
                postOpInstructions,
                command.nextFollowUpDate(),
                followUpStatus.name(),
                consumedAny,
                consumedAt,
                now));

        support.writeAudit(
                metadata,
                current.branchId(),
                ENTITY_TYPE,
                procedureId,
                "PROCEDURE_COMPLETED",
                now,
                Map.of("status", current.status()),
                Map.of("status", ProcedureStatus.REALIZADO.name(), "completedAt", completedAt.toString()));

        return repository.findDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento finalizado."));
    }

    @Override
    @Transactional
    public PatientProcedureDetail cancel(UUID patientId, UUID procedureId, CancelProcedureCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(procedureId, "procedureId is required");
        Objects.requireNonNull(command, "command is required");

        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        PatientProcedureDetail current = repository.lockAndFindDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento clínico solicitado."));
        support.requireBranchAccess(tenantId, metadata.actorUserId(), current.branchId());

        ProcedureStatus currentStatus = ProcedureStatus.fromRaw(current.status());
        if (!currentStatus.canTransitionTo(ProcedureStatus.CANCELADO)) {
            throw new PreventiveCareConflictException(
                    "No se puede cancelar un procedimiento en estado " + current.status() + ".");
        }

        String reason = PreventiveCareSupport.normalizeRequired(
                command.cancellationReason(), "cancellationReason", "El motivo de cancelación es obligatorio.", 250);
        Instant now = clock.instant();

        repository.markCancelled(tenantId, procedureId, metadata.actorUserId(), now, reason, now);

        support.writeAudit(
                metadata,
                current.branchId(),
                ENTITY_TYPE,
                procedureId,
                "PROCEDURE_CANCELLED",
                now,
                Map.of("status", current.status()),
                Map.of("status", ProcedureStatus.CANCELADO.name(), "cancellationReason", reason));

        return repository.findDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento cancelado."));
    }

    @Override
    @Transactional
    public PatientProcedureDetail addFollowUp(UUID patientId, UUID procedureId, AddProcedureFollowUpCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(procedureId, "procedureId is required");
        Objects.requireNonNull(command, "command is required");

        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        PatientProcedureDetail current = repository.lockAndFindDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento clínico solicitado."));
        support.requireBranchAccess(tenantId, metadata.actorUserId(), current.branchId());

        if (!ProcedureStatus.REALIZADO.name().equals(current.status())) {
            throw new PreventiveCareConflictException(
                    "Solo se puede registrar seguimiento clínico sobre procedimientos en estado REALIZADO.");
        }

        ProcedureFollowUpStatus followUpStatus = parseFollowUpStatus(command.followUpStatus());
        String recoveryNotes = PreventiveCareSupport.normalizeRequired(
                command.recoveryNotes(), "recoveryNotes", "Las observaciones de recuperación son obligatorias.", 2000);
        String complications = PreventiveCareSupport.normalizeOptional(command.complications(), "complications", 2000);
        String postOp = PreventiveCareSupport.normalizeOptional(command.postOpInstructions(), "postOpInstructions", 2000);
        Instant now = clock.instant();
        UUID followUpId = UUID.randomUUID();

        repository.insertFollowUpAndUpdateProcedure(new NewFollowUpRecord(
                followUpId,
                tenantId,
                procedureId,
                followUpStatus.name(),
                recoveryNotes,
                complications,
                postOp,
                command.nextFollowUpDate(),
                metadata.actorUserId(),
                now));

        support.writeAudit(
                metadata,
                current.branchId(),
                ENTITY_TYPE,
                procedureId,
                "PROCEDURE_FOLLOW_UP_RECORDED",
                now,
                Map.of("followUpStatus", current.followUpStatus()),
                Map.of("followUpId", followUpId.toString(), "followUpStatus", followUpStatus.name()));

        return repository.findDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento actualizado."));
    }

    @Override
    @Transactional
    public PatientProcedureDetail correct(UUID patientId, UUID procedureId, CorrectProcedureCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(procedureId, "procedureId is required");
        Objects.requireNonNull(command, "command is required");

        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        support.requirePatientExists(tenantId, patientId);

        PatientProcedureDetail current = repository.lockAndFindDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento clínico solicitado."));
        support.requireBranchAccess(tenantId, metadata.actorUserId(), current.branchId());

        if (!ProcedureStatus.REALIZADO.name().equals(current.status())) {
            throw new PreventiveCareConflictException(
                    "Las correcciones trazables solo aplican a procedimientos en estado REALIZADO.");
        }

        String reason = PreventiveCareSupport.normalizeRequired(
                command.correctionReason(), "correctionReason", "El motivo de corrección es obligatorio.", 250);
        String newName = command.procedureName() != null && !command.procedureName().isBlank()
                ? PreventiveCareSupport.normalizeRequired(command.procedureName(), "procedureName", "El nombre del procedimiento es obligatorio.", 180)
                : current.procedureName();
        String newDesc = command.description() != null
                ? PreventiveCareSupport.normalizeOptional(command.description(), "description", 2000)
                : current.description();
        String newIndication = command.clinicalIndication() != null
                ? PreventiveCareSupport.normalizeOptional(command.clinicalIndication(), "clinicalIndication", 2000)
                : current.clinicalIndication();
        String newAnesthesia = command.anesthesiaProtocol() != null
                ? PreventiveCareSupport.normalizeOptional(command.anesthesiaProtocol(), "anesthesiaProtocol", 1500)
                : current.anesthesiaProtocol();
        String newAsa = command.asaRiskClassification() != null
                ? PreventiveCareSupport.normalizeOptional(command.asaRiskClassification(), "asaRiskClassification", 30)
                : current.asaRiskClassification();
        String newApproach = command.surgicalApproach() != null
                ? PreventiveCareSupport.normalizeOptional(command.surgicalApproach(), "surgicalApproach", 1500)
                : current.surgicalApproach();
        String newPreObs = command.preObservations() != null
                ? PreventiveCareSupport.normalizeOptional(command.preObservations(), "preObservations", 2000)
                : current.preObservations();
        String newFindings = command.findings() != null
                ? PreventiveCareSupport.normalizeOptional(command.findings(), "findings", 2000)
                : current.findings();
        String newResults = command.results() != null
                ? PreventiveCareSupport.normalizeOptional(command.results(), "results", 2000)
                : current.results();
        String newComplications = command.complications() != null
                ? PreventiveCareSupport.normalizeOptional(command.complications(), "complications", 2000)
                : current.complications();
        String newPostOp = command.postOpInstructions() != null
                ? PreventiveCareSupport.normalizeOptional(command.postOpInstructions(), "postOpInstructions", 2000)
                : current.postOpInstructions();

        validateSurgicalRequirements(
                ProcedureType.fromRaw(current.procedureType()),
                ProcedureStatus.REALIZADO,
                ClinicalOriginType.fromRaw(current.originType()),
                newAnesthesia,
                newFindings,
                newResults);

        Instant now = clock.instant();
        UUID correctionId = UUID.randomUUID();
        String prevJson = toJson(snapshotMap(
                current.procedureName(), current.description(), current.clinicalIndication(),
                current.anesthesiaProtocol(), current.asaRiskClassification(), current.surgicalApproach(),
                current.preObservations(), current.findings(), current.results(),
                current.complications(), current.postOpInstructions(), current.nextFollowUpDate()));
        String nextJson = toJson(snapshotMap(
                newName, newDesc, newIndication, newAnesthesia, newAsa, newApproach,
                newPreObs, newFindings, newResults, newComplications, newPostOp,
                command.nextFollowUpDate() != null ? command.nextFollowUpDate() : current.nextFollowUpDate()));

        repository.applyCorrectionAndRecordHistory(new ApplyCorrectionRecord(
                correctionId,
                tenantId,
                procedureId,
                metadata.actorUserId(),
                reason,
                prevJson,
                nextJson,
                newName,
                newDesc,
                newIndication,
                newAnesthesia,
                newAsa,
                newApproach,
                newPreObs,
                newFindings,
                newResults,
                newComplications,
                newPostOp,
                command.nextFollowUpDate() != null ? command.nextFollowUpDate() : current.nextFollowUpDate(),
                now));

        support.writeAudit(
                metadata,
                current.branchId(),
                ENTITY_TYPE,
                procedureId,
                "PROCEDURE_CORRECTED",
                now,
                Map.of("procedureName", current.procedureName()),
                Map.of("correctionId", correctionId.toString(), "correctionReason", reason, "procedureName", newName));

        return repository.findDetailById(tenantId, patientId, procedureId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el procedimiento corregido."));
    }

    private void validateAppointmentContext(
            UUID tenantId,
            UUID patientId,
            UUID branchId,
            ClinicalOriginType origin,
            UUID appointmentId,
            UUID consultationId) {
        if (appointmentId == null) {
            return;
        }
        if (origin == ClinicalOriginType.HISTORICO_EXTERNO) {
            throw new InvalidPreventiveCareDataException(
                    "appointmentId", "Un registro histórico externo no puede vincularse a una cita de la clínica.");
        }
        var appt = lookup.findAppointmentContext(tenantId, appointmentId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la cita seleccionada."));
        if (!appt.patientId().equals(patientId)) {
            throw new InvalidPreventiveCareDataException("appointmentId", "La cita seleccionada no pertenece al paciente.");
        }
        if (!appt.branchId().equals(branchId)) {
            throw new InvalidPreventiveCareDataException("appointmentId", "La cita seleccionada pertenece a otra sucursal.");
        }
        if ("CANCELADA".equals(appt.status()) || "NO_ASISTIO".equals(appt.status())) {
            throw new PreventiveCareConflictException("No se puede vincular un procedimiento a una cita en estado " + appt.status() + ".");
        }
        if (consultationId != null) {
            var consultation = lookup.findConsultationContext(tenantId, consultationId)
                    .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la consulta solicitada."));
            if (consultation.appointmentId() != null && !consultation.appointmentId().equals(appointmentId)) {
                throw new InvalidPreventiveCareDataException(
                        "appointmentId", "La cita seleccionada no corresponde con la consulta clínica vinculada.");
            }
        }
    }

    private ProcedureStatus resolveInitialStatus(ClinicalOriginType origin, String rawStatus) {
        if (origin == ClinicalOriginType.HISTORICO_EXTERNO) {
            if (rawStatus != null && !rawStatus.isBlank() && parseStatus(rawStatus) != ProcedureStatus.REALIZADO) {
                throw new InvalidPreventiveCareDataException(
                        "status", "Los procedimientos históricos externos deben registrarse en estado REALIZADO.");
            }
            return ProcedureStatus.REALIZADO;
        }
        if (rawStatus == null || rawStatus.isBlank()) {
            return ProcedureStatus.PROGRAMADO;
        }
        ProcedureStatus parsed = parseStatus(rawStatus);
        if (parsed == ProcedureStatus.CANCELADO) {
            throw new InvalidPreventiveCareDataException("status", "Un procedimiento nuevo no puede crearse como CANCELADO.");
        }
        return parsed;
    }

    private ProcedureFollowUpStatus resolveFollowUpStatusForState(ProcedureStatus status, String rawFollowUp) {
        ProcedureFollowUpStatus parsed = parseFollowUpStatus(rawFollowUp);
        if (status != ProcedureStatus.REALIZADO && parsed != ProcedureFollowUpStatus.SIN_SEGUIMIENTO) {
            throw new InvalidPreventiveCareDataException(
                    "followUpStatus", "El seguimiento clínico solo aplica cuando el procedimiento ha sido REALIZADO.");
        }
        return parsed;
    }

    private void validateSurgicalRequirements(
            ProcedureType type,
            ProcedureStatus status,
            ClinicalOriginType origin,
            String anesthesiaProtocol,
            String findings,
            String results) {
        if (origin == ClinicalOriginType.HISTORICO_EXTERNO) {
            return;
        }
        if (status == ProcedureStatus.REALIZADO) {
            if (type.isSurgical() && anesthesiaProtocol == null) {
                throw new InvalidPreventiveCareDataException(
                        "anesthesiaProtocol", "El protocolo anestésico es obligatorio para finalizar una cirugía o esterilización.");
            }
            if (findings == null && results == null) {
                throw new InvalidPreventiveCareDataException(
                        "results", "Debe registrar al menos hallazgos o resultados clínicos al finalizar el procedimiento.");
            }
        }
    }

    private List<ValidatedMaterialInput> validateMaterialsInput(
            UUID tenantId,
            UUID patientId,
            UUID branchId,
            UUID consultationId,
            ClinicalOriginType origin,
            List<ProcedureMaterialCommand> materials) {
        if (materials == null || materials.isEmpty()) {
            return List.of();
        }
        List<ValidatedMaterialInput> list = new ArrayList<>();
        for (ProcedureMaterialCommand mat : materials) {
            if (mat.productId() == null) {
                throw new InvalidPreventiveCareDataException("materials", "Cada material debe especificar un producto del catálogo.");
            }
            if (mat.quantity() == null || mat.quantity().compareTo(BigDecimal.ZERO) <= 0) {
                throw new InvalidPreventiveCareDataException("materials", "La cantidad de cada material debe ser mayor a cero.");
            }
            boolean consume = Boolean.TRUE.equals(mat.consumeInventory());
            if (origin == ClinicalOriginType.HISTORICO_EXTERNO && consume) {
                throw new InvalidPreventiveCareDataException(
                        "materials", "Los procedimientos históricos externos no pueden descontar inventario.");
            }
            var product = lookup.findProductInfo(tenantId, mat.productId())
                    .orElseThrow(() -> new PreventiveCareResourceNotFoundException(
                            "Uno de los productos seleccionados no existe en el catálogo de la clínica."));
            if (consume && !product.active()) {
                throw new PreventiveCareConflictException(
                        "El producto " + product.sku() + " se encuentra inactivo.");
            }
            if (mat.batchId() != null) {
                if (!product.requiresBatch()) {
                    throw new InvalidPreventiveCareDataException(
                            "materials", "El producto " + product.sku() + " no maneja lotes; no se debe especificar un lote.");
                }
                if (!lookup.batchBelongsToBranchProduct(tenantId, branchId, mat.productId(), mat.batchId())) {
                    throw new PreventiveCareResourceNotFoundException(
                            "El lote especificado no corresponde a la sucursal y producto indicados.");
                }
            }
            if (mat.prescriptionItemId() != null) {
                support.validatePrescriptionLink(
                        tenantId, patientId, consultationId, mat.productId(), origin, mat.prescriptionItemId(), consume);
            }
            list.add(new ValidatedMaterialInput(
                    mat.productId(),
                    mat.batchId(),
                    mat.quantity(),
                    mat.prescriptionItemId(),
                    consume,
                    PreventiveCareSupport.normalizeOptional(mat.notes(), "notes", 500)));
        }
        return list;
    }

    private boolean persistAndConsumeMaterials(
            AuditMetadata metadata,
            UUID branchId,
            UUID procedureId,
            ClinicalOriginType origin,
            List<ValidatedMaterialInput> materials,
            boolean consumeNow,
            Instant now) {
        if (materials.isEmpty()) {
            return false;
        }
        List<NewProcedureMaterialRecord> inserted = new ArrayList<>();
        List<ClinicalMaterialRequest> toConsume = new ArrayList<>();

        for (ValidatedMaterialInput mat : materials) {
            UUID matId = UUID.randomUUID();
            boolean shouldConsume = consumeNow && mat.consumeInventory() && origin != ClinicalOriginType.HISTORICO_EXTERNO;
            NewProcedureMaterialRecord rec = new NewProcedureMaterialRecord(
                    matId, metadata.tenantId(), procedureId, mat.productId(), mat.batchId(), null,
                    mat.quantity(), null, mat.prescriptionItemId(), mat.consumeInventory(), false, null,
                    mat.notes(), metadata.actorUserId(), now);
            try {
                repository.insertMaterial(rec);
            } catch (DuplicateKeyException ex) {
                throw new PreventiveCareConflictException(
                        "Una de las líneas de prescripción ya fue asociada a otro material o intervención.");
            }
            inserted.add(rec);
            if (shouldConsume) {
                toConsume.add(new ClinicalMaterialRequest(mat.productId(), mat.quantity(), mat.batchId()));
            }
        }

        if (!toConsume.isEmpty()) {
            List<ClinicalDispensationMovementResult> dispensations =
                    inventoryConsumption.consumeForClinicalAdministrationBatch(new ConsumeClinicalBatchCommand(
                            metadata.tenantId(),
                            branchId,
                            SOURCE_TYPE,
                            procedureId,
                            toConsume,
                            metadata.actorUserId(),
                            metadata.correlationId()));

            for (ClinicalDispensationMovementResult r : dispensations) {
                lookup.insertClinicalDispensation(
                        r.dispensationId(), metadata.tenantId(), SOURCE_TYPE, procedureId, branchId,
                        r.productId(), r.batchId(), r.quantity(), r.movementId(), r.dispensedAt());
            }

            Set<UUID> matchedDispensationIds = new HashSet<>();
            for (NewProcedureMaterialRecord mat : inserted) {
                if (mat.consumeInventory()) {
                    ClinicalDispensationMovementResult matched = matchDispensation(
                            dispensations, matchedDispensationIds, mat.productId(), mat.batchId());
                    repository.markMaterialInventoryConsumed(
                            metadata.tenantId(),
                            mat.id(),
                            matched != null ? matched.batchId() : mat.batchId(),
                            matched != null ? matched.batchNumber() : null,
                            now);
                }
            }
            repository.markProcedureInventoryConsumed(metadata.tenantId(), procedureId, now);
            return true;
        }
        return false;
    }

    private boolean consumePendingMaterials(AuditMetadata metadata, PatientProcedureDetail current, Instant now) {
        if (ClinicalOriginType.HISTORICO_EXTERNO.name().equals(current.originType())) {
            return false;
        }
        List<ProcedureMaterialSummary> pending = current.materials().stream()
                .filter(m -> m.consumeInventory() && !m.inventoryConsumed() && m.prescriptionItemId() == null)
                .toList();
        if (pending.isEmpty()) {
            return false;
        }
        List<ClinicalMaterialRequest> items = pending.stream()
                .map(m -> new ClinicalMaterialRequest(m.productId(), m.quantity(), m.batchId()))
                .toList();

        List<ClinicalDispensationMovementResult> dispensations =
                inventoryConsumption.consumeForClinicalAdministrationBatch(new ConsumeClinicalBatchCommand(
                        metadata.tenantId(),
                        current.branchId(),
                        SOURCE_TYPE,
                        current.id(),
                        items,
                        metadata.actorUserId(),
                        metadata.correlationId()));

        for (ClinicalDispensationMovementResult r : dispensations) {
            lookup.insertClinicalDispensation(
                    r.dispensationId(), metadata.tenantId(), SOURCE_TYPE, current.id(), current.branchId(),
                    r.productId(), r.batchId(), r.quantity(), r.movementId(), r.dispensedAt());
        }
        Set<UUID> matchedDispensationIds = new HashSet<>();
        for (ProcedureMaterialSummary mat : pending) {
            ClinicalDispensationMovementResult matched = matchDispensation(
                    dispensations, matchedDispensationIds, mat.productId(), mat.batchId());
            repository.markMaterialInventoryConsumed(
                    metadata.tenantId(),
                    mat.id(),
                    matched != null ? matched.batchId() : mat.batchId(),
                    matched != null ? matched.batchNumber() : null,
                    now);
        }
        repository.markProcedureInventoryConsumed(metadata.tenantId(), current.id(), now);
        return true;
    }

    private static ClinicalDispensationMovementResult matchDispensation(
            List<ClinicalDispensationMovementResult> dispensations,
            Set<UUID> matchedDispensationIds,
            UUID productId,
            UUID specifiedBatchId) {
        ClinicalDispensationMovementResult matched = dispensations.stream()
                .filter(d -> d.productId().equals(productId)
                        && (specifiedBatchId == null || specifiedBatchId.equals(d.batchId()))
                        && !matchedDispensationIds.contains(d.dispensationId()))
                .findFirst()
                .orElseGet(() -> dispensations.stream()
                        .filter(d -> d.productId().equals(productId)
                                && (specifiedBatchId == null || specifiedBatchId.equals(d.batchId())))
                        .findFirst()
                        .orElse(null));
        if (matched != null) {
            matchedDispensationIds.add(matched.dispensationId());
        }
        return matched;
    }

    private ProcedureType parseProcedureType(String raw) {
        try {
            return ProcedureType.fromRaw(raw);
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("procedureType", ex.getMessage());
        }
    }

    private ProcedureStatus parseStatus(String raw) {
        try {
            return ProcedureStatus.fromRaw(raw);
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("status", ex.getMessage());
        }
    }

    private ProcedureFollowUpStatus parseFollowUpStatus(String raw) {
        try {
            return ProcedureFollowUpStatus.fromRaw(raw);
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("followUpStatus", ex.getMessage());
        }
    }

    private Map<String, Object> buildProcedureAuditMap(UUID id, String type, String name, String status, String origin) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("procedureId", id.toString());
        map.put("procedureType", type);
        map.put("procedureName", name);
        map.put("status", status);
        map.put("originType", origin);
        return map;
    }

    private Map<String, Object> snapshotMap(
            String name, String desc, String indication, String anesthesia, String asa, String approach,
            String preObs, String findings, String results, String complications, String postOp, Object nextFollowUp) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("procedureName", name);
        map.put("description", desc);
        map.put("clinicalIndication", indication);
        map.put("anesthesiaProtocol", anesthesia);
        map.put("asaRiskClassification", asa);
        map.put("surgicalApproach", approach);
        map.put("preObservations", preObs);
        map.put("findings", findings);
        map.put("results", results);
        map.put("complications", complications);
        map.put("postOpInstructions", postOp);
        map.put("nextFollowUpDate", nextFollowUp != null ? nextFollowUp.toString() : null);
        return map;
    }

    private String toJson(Map<String, Object> map) {
        try {
            return objectMapper.writeValueAsString(map);
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException("Error serializando snapshot clínico.", ex);
        }
    }

    private record ValidatedMaterialInput(
            UUID productId,
            UUID batchId,
            BigDecimal quantity,
            UUID prescriptionItemId,
            boolean consumeInventory,
            String notes) {
    }
}
