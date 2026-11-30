package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.clinical.application.PatientVaccinationRepository.NewVaccinationRecord;
import com.petcare.enterprise.clinical.domain.ClinicalOriginType;
import com.petcare.enterprise.clinical.domain.PreventiveControlStatus;
import com.petcare.enterprise.clinical.domain.PreventiveRecordStatus;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase.ClinicalDispensationMovementResult;
import com.petcare.enterprise.tenancy.application.TenantContext;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PatientVaccinationService implements PatientVaccinationUseCase {

    private final TenantContext tenantContext;
    private final AuditMetadataProvider audit;
    private final PreventiveCareSupport support;
    private final PreventiveCareLookupRepository lookup;
    private final PatientVaccinationRepository repository;
    private final Clock clock;

    public PatientVaccinationService(
            TenantContext tenantContext,
            AuditMetadataProvider audit,
            PreventiveCareSupport support,
            PreventiveCareLookupRepository lookup,
            PatientVaccinationRepository repository,
            Clock clock) {
        this.tenantContext = Objects.requireNonNull(tenantContext, "tenantContext is required");
        this.audit = Objects.requireNonNull(audit, "audit is required");
        this.support = Objects.requireNonNull(support, "support is required");
        this.lookup = Objects.requireNonNull(lookup, "lookup is required");
        this.repository = Objects.requireNonNull(repository, "repository is required");
        this.clock = Objects.requireNonNull(clock, "clock is required");
    }

    @Override
    @Transactional(readOnly = true)
    public PatientVaccinationPage listByPatient(UUID patientId, String status, String originType, int page, int size) {
        Objects.requireNonNull(patientId, "patientId is required");
        UUID tenantId = tenantContext.requireTenant().tenantId();
        support.requirePatientExists(tenantId, patientId);

        String normStatus = status != null && !status.isBlank() ? PreventiveRecordStatus.fromRaw(status).name() : null;
        String normOrigin = originType != null && !originType.isBlank() ? ClinicalOriginType.fromRaw(originType).name() : null;

        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        long total = repository.countByPatient(tenantId, patientId, normStatus, normOrigin);
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / size);
        List<PatientVaccinationSummary> content = repository.findByPatient(
                tenantId, patientId, normStatus, normOrigin, size, (long) page * size, today);
        return new PatientVaccinationPage(content, page, size, total, totalPages);
    }

    @Override
    @Transactional(readOnly = true)
    public PatientVaccinationSummary getById(UUID patientId, UUID vaccinationId) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(vaccinationId, "vaccinationId is required");
        UUID tenantId = tenantContext.requireTenant().tenantId();
        support.requirePatientExists(tenantId, patientId);
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        return repository.findById(tenantId, patientId, vaccinationId, today)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la vacunación solicitada."));
    }

    @Override
    @Transactional(readOnly = true)
    public VaccinationCardSummary getCard(UUID patientId) {
        Objects.requireNonNull(patientId, "patientId is required");
        UUID tenantId = tenantContext.requireTenant().tenantId();
        support.requirePatientExists(tenantId, patientId);
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        List<PatientVaccinationSummary> entries = repository.findCardEntries(tenantId, patientId, today);
        long administered = entries.stream()
                .filter(e -> "ADMINISTRADA".equals(e.status()) || "HISTORICA".equals(e.status()))
                .count();
        long upcoming = entries.stream()
                .filter(e -> PreventiveControlStatus.PROXIMO.name().equals(e.controlStatus()))
                .count();
        long overdue = entries.stream()
                .filter(e -> PreventiveControlStatus.VENCIDO.name().equals(e.controlStatus()))
                .count();
        return new VaccinationCardSummary(patientId, today, administered, upcoming, overdue, entries);
    }

    @Override
    @Transactional
    public PatientVaccinationSummary register(UUID patientId, RegisterPatientVaccinationCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        if (command == null) {
            throw new InvalidPreventiveCareDataException("vaccination", "Los datos de vacunación son obligatorios.");
        }
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID actorUserId = metadata.actorUserId();
        support.requirePatientExists(tenantId, patientId);

        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        String idempotencyKey = PreventiveCareSupport.normalizeOptional(command.idempotencyKey(), "idempotencyKey", 100);
        if (idempotencyKey != null) {
            Optional<PatientVaccinationSummary> existing = repository.findByIdempotencyKey(tenantId, idempotencyKey, today);
            if (existing.isPresent()) {
                PatientVaccinationSummary prev = existing.get();
                if (!prev.patientId().equals(patientId)
                        || !prev.vaccineName().equalsIgnoreCase(command.vaccineName() != null ? command.vaccineName().trim() : "")) {
                    throw new PreventiveCareConflictException("La clave de idempotencia ya fue utilizada para otra vacunación.");
                }
                return prev;
            }
        }

        UUID branchId = support.resolveBranchId(tenantId, metadata, command.branchId());
        ClinicalOriginType origin = support.parseOrigin(command.originType());
        PreventiveRecordStatus status = support.resolveInitialStatus(origin, command.status());

        support.validateConsultationContext(tenantId, patientId, branchId, origin, command.consultationId());
        if (command.appointmentId() != null && !lookup.appointmentBelongsToPatient(tenantId, patientId, command.appointmentId())) {
            throw new InvalidPreventiveCareDataException("appointmentId", "La cita indicada no pertenece al paciente.");
        }
        support.validatePrescriptionLink(
                tenantId,
                patientId,
                command.consultationId(),
                command.productId(),
                origin,
                command.prescriptionItemId(),
                command.consumeInventory());

        String vaccineName = PreventiveCareSupport.normalizeRequired(
                command.vaccineName(), "vaccineName", "El nombre de la vacuna es obligatorio.", 150);
        String manufacturer = PreventiveCareSupport.normalizeOptional(command.manufacturer(), "manufacturer", 100);
        String batchNumber = PreventiveCareSupport.normalizeOptional(command.batchNumber(), "batchNumber", 100);
        String doseUnit = PreventiveCareSupport.normalizeOptional(command.doseUnit(), "doseUnit", 40);
        String route = PreventiveCareSupport.normalizeOptional(command.route(), "route", 50);
        String adverseReactions = PreventiveCareSupport.normalizeOptional(command.adverseReactions(), "adverseReactions", 2000);
        String notes = PreventiveCareSupport.normalizeOptional(command.notes(), "notes", 2000);
        String externalSource = PreventiveCareSupport.normalizeOptional(command.externalSource(), "externalSource", 150);

        if (command.doseQuantity() != null && command.doseQuantity().compareTo(BigDecimal.ZERO) <= 0) {
            throw new InvalidPreventiveCareDataException("doseQuantity", "La dosis administrada debe ser mayor a cero.");
        }

        Instant now = clock.instant();
        Instant administeredAt = command.administeredAt() != null ? command.administeredAt() : now;
        if (status != PreventiveRecordStatus.PROGRAMADA && administeredAt.isAfter(now.plusSeconds(60))) {
            throw new InvalidPreventiveCareDataException(
                    "administeredAt", "La fecha de administración no puede ser futura para una vacuna ya aplicada.");
        }
        if (origin == ClinicalOriginType.HISTORICO_EXTERNO && command.consumeInventory()) {
            throw new InvalidPreventiveCareDataException(
                    "consumeInventory", "Los registros históricos externos no pueden descontar inventario.");
        }
        if (status == PreventiveRecordStatus.PROGRAMADA && command.consumeInventory()) {
            throw new InvalidPreventiveCareDataException(
                    "consumeInventory", "Una vacunación programada no puede descontar inventario hasta ser administrada.");
        }

        UUID veterinarianId = origin == ClinicalOriginType.HISTORICO_EXTERNO ? null : actorUserId;
        UUID vaccinationId = UUID.randomUUID();

        try {
            repository.insert(new NewVaccinationRecord(
                    vaccinationId,
                    tenantId,
                    patientId,
                    branchId,
                    command.consultationId(),
                    command.appointmentId(),
                    veterinarianId,
                    actorUserId,
                    vaccineName,
                    manufacturer,
                    command.productId(),
                    command.batchId(),
                    batchNumber,
                    command.expirationDate(),
                    command.doseQuantity(),
                    doseUnit,
                    route,
                    administeredAt,
                    command.nextDueDate(),
                    adverseReactions,
                    notes,
                    origin.name(),
                    externalSource,
                    status.name(),
                    command.prescriptionItemId(),
                    command.consumeInventory(),
                    idempotencyKey,
                    null,
                    null,
                    now));
        } catch (DuplicateKeyException ex) {
            throw new PreventiveCareConflictException(
                    "Ya existe una vacunación vinculada a esta línea de prescripción o clave de idempotencia.");
        }

        if (command.consumeInventory()) {
            BigDecimal qty = command.inventoryQuantity() != null ? command.inventoryQuantity() : BigDecimal.ONE;
            List<ClinicalDispensationMovementResult> movements = support.consumeStockIfRequired(
                    metadata,
                    branchId,
                    "VACCINATION",
                    vaccinationId,
                    command.productId(),
                    qty,
                    command.batchId(),
                    origin,
                    status,
                    true);
            ClinicalDispensationMovementResult primary = movements.get(0);
            repository.markInventoryConsumed(
                    tenantId,
                    vaccinationId,
                    primary.batchId(),
                    primary.batchNumber() != null ? primary.batchNumber() : batchNumber,
                    primary.expirationDate() != null ? primary.expirationDate() : command.expirationDate(),
                    now);
        }

        Map<String, Object> after = new LinkedHashMap<>();
        after.put("vaccinationId", vaccinationId.toString());
        after.put("patientId", patientId.toString());
        after.put("vaccineName", vaccineName);
        after.put("originType", origin.name());
        after.put("status", status.name());
        after.put("consumeInventory", command.consumeInventory());

        support.writeAudit(
                metadata,
                branchId,
                "PATIENT_VACCINATION",
                vaccinationId,
                "PATIENT_VACCINATION_RECORDED",
                now,
                null,
                after);

        return repository.findById(tenantId, patientId, vaccinationId, today)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la vacunación registrada."));
    }

    @Override
    @Transactional
    public PatientVaccinationSummary correct(UUID patientId, UUID vaccinationId, CorrectPatientVaccinationCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(vaccinationId, "vaccinationId is required");
        if (command == null) {
            throw new InvalidPreventiveCareDataException("correction", "Los datos de corrección son obligatorios.");
        }
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID actorUserId = metadata.actorUserId();
        support.requirePatientExists(tenantId, patientId);

        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        PatientVaccinationSummary previous = repository.findById(tenantId, patientId, vaccinationId, today)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la vacunación solicitada."));

        if ("CORREGIDA".equals(previous.status()) || "ANULADA".equals(previous.status())) {
            throw new PreventiveCareConflictException("El registro de vacunación ya fue " + previous.status().toLowerCase() + ".");
        }

        String reason = PreventiveCareSupport.normalizeRequired(
                command.correctionReason(), "correctionReason", "La justificación de la corrección es obligatoria.", 250);
        String vaccineName = PreventiveCareSupport.normalizeRequired(
                command.vaccineName(), "vaccineName", "El nombre de la vacuna es obligatorio.", 150);

        Instant now = clock.instant();
        Instant administeredAt = command.administeredAt() != null ? command.administeredAt() : previous.administeredAt();
        if (administeredAt.isAfter(now.plusSeconds(60))) {
            throw new InvalidPreventiveCareDataException("administeredAt", "La fecha de administración no puede ser futura.");
        }

        repository.markCorrected(tenantId, vaccinationId, actorUserId, now);

        String newStatus = ClinicalOriginType.HISTORICO_EXTERNO.name().equals(previous.originType())
                ? PreventiveRecordStatus.HISTORICA.name()
                : PreventiveRecordStatus.ADMINISTRADA.name();
        UUID correctedId = UUID.randomUUID();

        repository.insert(new NewVaccinationRecord(
                correctedId,
                tenantId,
                patientId,
                previous.branchId(),
                previous.consultationId(),
                previous.appointmentId(),
                previous.veterinarianId(),
                actorUserId,
                vaccineName,
                PreventiveCareSupport.normalizeOptional(command.manufacturer(), "manufacturer", 100),
                previous.productId(),
                previous.batchId(),
                PreventiveCareSupport.normalizeOptional(command.batchNumber(), "batchNumber", 100),
                command.expirationDate(),
                command.doseQuantity(),
                PreventiveCareSupport.normalizeOptional(command.doseUnit(), "doseUnit", 40),
                PreventiveCareSupport.normalizeOptional(command.route(), "route", 50),
                administeredAt,
                command.nextDueDate(),
                PreventiveCareSupport.normalizeOptional(command.adverseReactions(), "adverseReactions", 2000),
                PreventiveCareSupport.normalizeOptional(command.notes(), "notes", 2000),
                previous.originType(),
                PreventiveCareSupport.normalizeOptional(command.externalSource(), "externalSource", 150),
                newStatus,
                null,
                false,
                null,
                vaccinationId,
                reason,
                now));

        support.writeAudit(
                metadata,
                previous.branchId(),
                "PATIENT_VACCINATION",
                correctedId,
                "PATIENT_VACCINATION_CORRECTED",
                now,
                Map.of("previousVaccinationId", vaccinationId.toString(), "previousStatus", previous.status()),
                Map.of("correctedVaccinationId", correctedId.toString(), "reason", reason));

        return repository.findById(tenantId, patientId, correctedId, today)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la vacunación corregida."));
    }
}
