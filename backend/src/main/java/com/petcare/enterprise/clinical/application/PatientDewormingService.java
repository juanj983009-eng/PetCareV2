package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.clinical.application.PatientDewormingRepository.NewDewormingRecord;
import com.petcare.enterprise.clinical.domain.ClinicalOriginType;
import com.petcare.enterprise.clinical.domain.DewormingType;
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
public class PatientDewormingService implements PatientDewormingUseCase {

    private final TenantContext tenantContext;
    private final AuditMetadataProvider audit;
    private final PreventiveCareSupport support;
    private final PatientDewormingRepository repository;
    private final Clock clock;

    public PatientDewormingService(
            TenantContext tenantContext,
            AuditMetadataProvider audit,
            PreventiveCareSupport support,
            PatientDewormingRepository repository,
            Clock clock) {
        this.tenantContext = Objects.requireNonNull(tenantContext, "tenantContext is required");
        this.audit = Objects.requireNonNull(audit, "audit is required");
        this.support = Objects.requireNonNull(support, "support is required");
        this.repository = Objects.requireNonNull(repository, "repository is required");
        this.clock = Objects.requireNonNull(clock, "clock is required");
    }

    @Override
    @Transactional(readOnly = true)
    public PatientDewormingPage listByPatient(UUID patientId, String dewormingType, String status, int page, int size) {
        Objects.requireNonNull(patientId, "patientId is required");
        UUID tenantId = tenantContext.requireTenant().tenantId();
        support.requirePatientExists(tenantId, patientId);

        String normType = dewormingType != null && !dewormingType.isBlank() ? parseType(dewormingType).name() : null;
        String normStatus = status != null && !status.isBlank() ? PreventiveRecordStatus.fromRaw(status).name() : null;

        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        long total = repository.countByPatient(tenantId, patientId, normType, normStatus);
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / size);
        List<PatientDewormingSummary> content = repository.findByPatient(
                tenantId, patientId, normType, normStatus, size, (long) page * size, today);
        return new PatientDewormingPage(content, page, size, total, totalPages);
    }

    @Override
    @Transactional(readOnly = true)
    public PatientDewormingSummary getById(UUID patientId, UUID dewormingId) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(dewormingId, "dewormingId is required");
        UUID tenantId = tenantContext.requireTenant().tenantId();
        support.requirePatientExists(tenantId, patientId);
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        return repository.findById(tenantId, patientId, dewormingId, today)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la desparasitación solicitada."));
    }

    @Override
    @Transactional
    public PatientDewormingSummary register(UUID patientId, RegisterPatientDewormingCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        if (command == null) {
            throw new InvalidPreventiveCareDataException("deworming", "Los datos de desparasitación son obligatorios.");
        }
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID actorUserId = metadata.actorUserId();
        support.requirePatientExists(tenantId, patientId);

        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        String idempotencyKey = PreventiveCareSupport.normalizeOptional(command.idempotencyKey(), "idempotencyKey", 100);
        if (idempotencyKey != null) {
            Optional<PatientDewormingSummary> existing = repository.findByIdempotencyKey(tenantId, idempotencyKey, today);
            if (existing.isPresent()) {
                PatientDewormingSummary prev = existing.get();
                if (!prev.patientId().equals(patientId)
                        || !prev.productName().equalsIgnoreCase(command.productName() != null ? command.productName().trim() : "")) {
                    throw new PreventiveCareConflictException("La clave de idempotencia ya fue utilizada para otra desparasitación.");
                }
                return prev;
            }
        }

        UUID branchId = support.resolveBranchId(tenantId, metadata, command.branchId());
        DewormingType dewormingType = parseType(command.dewormingType());
        ClinicalOriginType origin = support.parseOrigin(command.originType());
        PreventiveRecordStatus status = support.resolveInitialStatus(origin, command.status());

        support.validateConsultationContext(tenantId, patientId, branchId, origin, command.consultationId());
        support.validatePrescriptionLink(
                tenantId,
                patientId,
                command.consultationId(),
                command.productId(),
                origin,
                command.prescriptionItemId(),
                command.consumeInventory());

        String productName = PreventiveCareSupport.normalizeRequired(
                command.productName(), "productName", "El nombre del producto antiparasitario es obligatorio.", 150);
        String activeIngredient = PreventiveCareSupport.normalizeOptional(command.activeIngredient(), "activeIngredient", 150);
        String batchNumber = PreventiveCareSupport.normalizeOptional(command.batchNumber(), "batchNumber", 100);
        String doseUnit = PreventiveCareSupport.normalizeOptional(command.doseUnit(), "doseUnit", 40);
        String route = PreventiveCareSupport.normalizeOptional(command.route(), "route", 50);
        String adverseReactions = PreventiveCareSupport.normalizeOptional(command.adverseReactions(), "adverseReactions", 2000);
        String notes = PreventiveCareSupport.normalizeOptional(command.notes(), "notes", 2000);
        String externalSource = PreventiveCareSupport.normalizeOptional(command.externalSource(), "externalSource", 150);

        if (command.doseQuantity() != null && command.doseQuantity().compareTo(BigDecimal.ZERO) <= 0) {
            throw new InvalidPreventiveCareDataException("doseQuantity", "La dosis administrada debe ser mayor a cero.");
        }
        if (command.referenceWeightKg() != null && command.referenceWeightKg().compareTo(BigDecimal.ZERO) <= 0) {
            throw new InvalidPreventiveCareDataException("referenceWeightKg", "El peso de referencia debe ser mayor a cero.");
        }

        Instant now = clock.instant();
        Instant administeredAt = command.administeredAt() != null ? command.administeredAt() : now;
        if (status != PreventiveRecordStatus.PROGRAMADA && administeredAt.isAfter(now.plusSeconds(60))) {
            throw new InvalidPreventiveCareDataException(
                    "administeredAt", "La fecha de administración no puede ser futura para una desparasitación aplicada.");
        }
        if (origin == ClinicalOriginType.HISTORICO_EXTERNO && command.consumeInventory()) {
            throw new InvalidPreventiveCareDataException(
                    "consumeInventory", "Los registros históricos externos no pueden descontar inventario.");
        }
        if (status == PreventiveRecordStatus.PROGRAMADA && command.consumeInventory()) {
            throw new InvalidPreventiveCareDataException(
                    "consumeInventory", "Una desparasitación programada no puede descontar inventario hasta ser aplicada.");
        }

        UUID veterinarianId = origin == ClinicalOriginType.HISTORICO_EXTERNO ? null : actorUserId;
        UUID dewormingId = UUID.randomUUID();

        try {
            repository.insert(new NewDewormingRecord(
                    dewormingId,
                    tenantId,
                    patientId,
                    branchId,
                    command.consultationId(),
                    veterinarianId,
                    actorUserId,
                    dewormingType.name(),
                    productName,
                    activeIngredient,
                    command.productId(),
                    command.batchId(),
                    batchNumber,
                    command.expirationDate(),
                    command.doseQuantity(),
                    doseUnit,
                    route,
                    command.referenceWeightKg(),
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
                    "Ya existe una desparasitación vinculada a esta línea de prescripción o clave de idempotencia.");
        }

        if (command.consumeInventory()) {
            BigDecimal qty = command.inventoryQuantity() != null ? command.inventoryQuantity() : BigDecimal.ONE;
            List<ClinicalDispensationMovementResult> movements = support.consumeStockIfRequired(
                    metadata,
                    branchId,
                    "DEWORMING",
                    dewormingId,
                    command.productId(),
                    qty,
                    command.batchId(),
                    origin,
                    status,
                    true);
            ClinicalDispensationMovementResult primary = movements.get(0);
            repository.markInventoryConsumed(
                    tenantId,
                    dewormingId,
                    primary.batchId(),
                    primary.batchNumber() != null ? primary.batchNumber() : batchNumber,
                    primary.expirationDate() != null ? primary.expirationDate() : command.expirationDate(),
                    now);
        }

        Map<String, Object> after = new LinkedHashMap<>();
        after.put("dewormingId", dewormingId.toString());
        after.put("patientId", patientId.toString());
        after.put("dewormingType", dewormingType.name());
        after.put("productName", productName);
        after.put("originType", origin.name());
        after.put("status", status.name());
        after.put("consumeInventory", command.consumeInventory());

        support.writeAudit(
                metadata,
                branchId,
                "PATIENT_DEWORMING",
                dewormingId,
                "PATIENT_DEWORMING_RECORDED",
                now,
                null,
                after);

        return repository.findById(tenantId, patientId, dewormingId, today)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la desparasitación registrada."));
    }

    @Override
    @Transactional
    public PatientDewormingSummary correct(UUID patientId, UUID dewormingId, CorrectPatientDewormingCommand command) {
        Objects.requireNonNull(patientId, "patientId is required");
        Objects.requireNonNull(dewormingId, "dewormingId is required");
        if (command == null) {
            throw new InvalidPreventiveCareDataException("correction", "Los datos de corrección son obligatorios.");
        }
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID actorUserId = metadata.actorUserId();
        support.requirePatientExists(tenantId, patientId);

        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        PatientDewormingSummary previous = repository.findById(tenantId, patientId, dewormingId, today)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la desparasitación solicitada."));

        if ("CORREGIDA".equals(previous.status()) || "ANULADA".equals(previous.status())) {
            throw new PreventiveCareConflictException("El registro de desparasitación ya fue " + previous.status().toLowerCase() + ".");
        }

        String reason = PreventiveCareSupport.normalizeRequired(
                command.correctionReason(), "correctionReason", "La justificación de la corrección es obligatoria.", 250);
        DewormingType dewormingType = parseType(command.dewormingType());
        String productName = PreventiveCareSupport.normalizeRequired(
                command.productName(), "productName", "El nombre del producto es obligatorio.", 150);

        Instant now = clock.instant();
        Instant administeredAt = command.administeredAt() != null ? command.administeredAt() : previous.administeredAt();
        if (administeredAt.isAfter(now.plusSeconds(60))) {
            throw new InvalidPreventiveCareDataException("administeredAt", "La fecha de administración no puede ser futura.");
        }

        repository.markCorrected(tenantId, dewormingId, actorUserId, now);

        String newStatus = ClinicalOriginType.HISTORICO_EXTERNO.name().equals(previous.originType())
                ? PreventiveRecordStatus.HISTORICA.name()
                : PreventiveRecordStatus.ADMINISTRADA.name();
        UUID correctedId = UUID.randomUUID();

        repository.insert(new NewDewormingRecord(
                correctedId,
                tenantId,
                patientId,
                previous.branchId(),
                previous.consultationId(),
                previous.veterinarianId(),
                actorUserId,
                dewormingType.name(),
                productName,
                PreventiveCareSupport.normalizeOptional(command.activeIngredient(), "activeIngredient", 150),
                previous.productId(),
                previous.batchId(),
                PreventiveCareSupport.normalizeOptional(command.batchNumber(), "batchNumber", 100),
                command.expirationDate(),
                command.doseQuantity(),
                PreventiveCareSupport.normalizeOptional(command.doseUnit(), "doseUnit", 40),
                PreventiveCareSupport.normalizeOptional(command.route(), "route", 50),
                command.referenceWeightKg(),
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
                dewormingId,
                reason,
                now));

        support.writeAudit(
                metadata,
                previous.branchId(),
                "PATIENT_DEWORMING",
                correctedId,
                "PATIENT_DEWORMING_CORRECTED",
                now,
                Map.of("previousDewormingId", dewormingId.toString(), "previousStatus", previous.status()),
                Map.of("correctedDewormingId", correctedId.toString(), "reason", reason));

        return repository.findById(tenantId, patientId, correctedId, today)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la desparasitación corregida."));
    }

    private static DewormingType parseType(String raw) {
        try {
            return DewormingType.fromRaw(raw);
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("dewormingType", ex.getMessage());
        }
    }
}
