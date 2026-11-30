package com.petcare.enterprise.clinical.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.clinical.domain.ClinicalOriginType;
import com.petcare.enterprise.clinical.domain.PreventiveRecordStatus;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase.ClinicalDispensationMovementResult;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase.ConsumeClinicalStockCommand;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Component;

@Component
class PreventiveCareSupport {

    private final PreventiveCareLookupRepository lookup;
    private final InventoryConsumptionUseCase inventoryConsumption;
    private final AuditLogWriter auditWriter;

    PreventiveCareSupport(
            PreventiveCareLookupRepository lookup,
            InventoryConsumptionUseCase inventoryConsumption,
            AuditLogWriter auditWriter) {
        this.lookup = Objects.requireNonNull(lookup, "lookup is required");
        this.inventoryConsumption = Objects.requireNonNull(inventoryConsumption, "inventoryConsumption is required");
        this.auditWriter = Objects.requireNonNull(auditWriter, "auditWriter is required");
    }

    void requirePatientExists(UUID tenantId, UUID patientId) {
        if (!lookup.patientExists(tenantId, patientId)) {
            throw new PatientNotFoundException();
        }
    }

    UUID resolveBranchId(UUID tenantId, AuditMetadata metadata, UUID requestedBranchId) {
        UUID branchId = requestedBranchId != null ? requestedBranchId : metadata.branchId();
        if (branchId == null || !lookup.branchExists(tenantId, branchId)) {
            throw new PreventiveCareResourceNotFoundException("No se encontró la sucursal especificada en la clínica.");
        }
        requireBranchAccess(tenantId, metadata.actorUserId(), branchId);
        return branchId;
    }

    void requireBranchAccess(UUID tenantId, UUID actorUserId, UUID branchId) {
        if (!lookup.hasBranchAccess(tenantId, actorUserId, branchId)) {
            throw new PreventiveCareAccessDeniedException("No tienes acceso autorizado a la sucursal especificada.");
        }
    }

    ClinicalOriginType parseOrigin(String raw) {
        try {
            return ClinicalOriginType.fromRaw(raw);
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("originType", ex.getMessage());
        }
    }

    PreventiveRecordStatus resolveInitialStatus(ClinicalOriginType origin, String rawStatus) {
        if (origin == ClinicalOriginType.HISTORICO_EXTERNO) {
            if (rawStatus != null && !rawStatus.isBlank()
                    && PreventiveRecordStatus.fromRaw(rawStatus) != PreventiveRecordStatus.HISTORICA) {
                throw new InvalidPreventiveCareDataException(
                        "status", "Los registros históricos externos deben tener estado HISTORICA.");
            }
            return PreventiveRecordStatus.HISTORICA;
        }
        if (rawStatus == null || rawStatus.isBlank()) {
            return PreventiveRecordStatus.ADMINISTRADA;
        }
        PreventiveRecordStatus parsed;
        try {
            parsed = PreventiveRecordStatus.fromRaw(rawStatus);
        } catch (IllegalArgumentException ex) {
            throw new InvalidPreventiveCareDataException("status", ex.getMessage());
        }
        if (parsed != PreventiveRecordStatus.ADMINISTRADA && parsed != PreventiveRecordStatus.PROGRAMADA) {
            throw new InvalidPreventiveCareDataException(
                    "status", "Estado inicial inválido; solo se permite ADMINISTRADA o PROGRAMADA.");
        }
        return parsed;
    }

    void validateConsultationContext(
            UUID tenantId,
            UUID patientId,
            UUID branchId,
            ClinicalOriginType origin,
            UUID consultationId) {
        if (origin == ClinicalOriginType.CONSULTA_CLINICA) {
            if (consultationId == null) {
                throw new InvalidPreventiveCareDataException(
                        "consultationId", "La consulta clínica es obligatoria cuando el origen es CONSULTA_CLINICA.");
            }
            var ctx = lookup.findConsultationContext(tenantId, consultationId)
                    .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró la consulta solicitada."));
            if (!ctx.patientId().equals(patientId)) {
                throw new InvalidPreventiveCareDataException(
                        "consultationId", "La consulta seleccionada no pertenece al paciente indicado.");
            }
            if (!ctx.branchId().equals(branchId)) {
                throw new InvalidPreventiveCareDataException(
                        "branchId", "La sucursal no coincide con la sede de la consulta.");
            }
            if (!"BORRADOR".equals(ctx.status())) {
                throw new InvalidConsultationStatusException(
                        "No se pueden registrar nuevas intervenciones clínicas sobre una consulta " + ctx.status() + ".");
            }
        } else if (consultationId != null) {
            throw new InvalidPreventiveCareDataException(
                    "consultationId", "Solo el origen CONSULTA_CLINICA puede vincularse a una consulta.");
        }
    }

    void validatePrescriptionLink(
            UUID tenantId,
            UUID patientId,
            UUID consultationId,
            UUID productId,
            ClinicalOriginType origin,
            UUID prescriptionItemId,
            boolean consumeInventory) {
        if (prescriptionItemId == null) {
            return;
        }
        if (origin == ClinicalOriginType.HISTORICO_EXTERNO) {
            throw new InvalidPreventiveCareDataException(
                    "prescriptionItemId", "Un registro histórico externo no puede vincularse a una prescripción.");
        }
        if (consumeInventory) {
            throw new PreventiveCareConflictException(
                    "No se permite descontar inventario directamente cuando el acto clínico está vinculado a una prescripción.");
        }
        var item = lookup.findPrescriptionItemContext(tenantId, prescriptionItemId)
                .orElseThrow(() -> new PreventiveCareResourceNotFoundException("No se encontró el ítem de prescripción indicado."));
        if (!item.patientId().equals(patientId)) {
            throw new InvalidPreventiveCareDataException(
                    "prescriptionItemId", "La prescripción indicada no pertenece al paciente.");
        }
        if (consultationId != null && !item.consultationId().equals(consultationId)) {
            throw new InvalidPreventiveCareDataException(
                    "prescriptionItemId", "La prescripción indicada no pertenece a la consulta actual.");
        }
        if (productId != null && item.productId() != null && !item.productId().equals(productId)) {
            throw new InvalidPreventiveCareDataException(
                    "productId", "El producto no coincide con el producto de la línea de prescripción.");
        }
    }

    List<ClinicalDispensationMovementResult> consumeStockIfRequired(
            AuditMetadata metadata,
            UUID branchId,
            String sourceType,
            UUID sourceId,
            UUID productId,
            BigDecimal quantity,
            UUID specifiedBatchId,
            ClinicalOriginType origin,
            PreventiveRecordStatus status,
            boolean consumeInventory) {
        if (!consumeInventory) {
            return List.of();
        }
        if (origin == ClinicalOriginType.HISTORICO_EXTERNO) {
            throw new InvalidPreventiveCareDataException(
                    "consumeInventory", "Los registros históricos externos no pueden descontar inventario.");
        }
        if (status == PreventiveRecordStatus.PROGRAMADA) {
            throw new InvalidPreventiveCareDataException(
                    "consumeInventory", "Una intervención programada no puede descontar inventario hasta ser administrada.");
        }
        if (productId == null) {
            throw new InvalidPreventiveCareDataException(
                    "productId", "El producto del catálogo es obligatorio para descontar inventario.");
        }
        if (quantity == null || quantity.compareTo(BigDecimal.ZERO) <= 0) {
            throw new InvalidPreventiveCareDataException(
                    "inventoryQuantity", "La cantidad a descontar del inventario debe ser mayor a cero.");
        }

        List<ClinicalDispensationMovementResult> results = inventoryConsumption.consumeForClinicalAdministration(
                new ConsumeClinicalStockCommand(
                        metadata.tenantId(),
                        branchId,
                        sourceType,
                        sourceId,
                        productId,
                        quantity,
                        specifiedBatchId,
                        metadata.actorUserId(),
                        metadata.correlationId()));

        for (ClinicalDispensationMovementResult r : results) {
            lookup.insertClinicalDispensation(
                    r.dispensationId(),
                    metadata.tenantId(),
                    sourceType,
                    sourceId,
                    branchId,
                    r.productId(),
                    r.batchId(),
                    r.quantity(),
                    r.movementId(),
                    r.dispensedAt());
        }
        return results;
    }

    void writeAudit(
            AuditMetadata metadata,
            UUID branchId,
            String entityType,
            UUID entityId,
            String action,
            Instant timestamp,
            Map<String, Object> beforeState,
            Map<String, Object> afterState) {
        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                metadata.tenantId(),
                metadata.actorUserId(),
                branchId,
                entityType,
                entityId,
                action,
                timestamp,
                null,
                metadata.correlationId(),
                beforeState,
                afterState));
    }

    static String normalizeRequired(String raw, String field, String message, int maxLength) {
        if (raw == null || raw.isBlank()) {
            throw new InvalidPreventiveCareDataException(field, message);
        }
        String trimmed = raw.trim();
        if (trimmed.length() > maxLength) {
            throw new InvalidPreventiveCareDataException(field, "El campo excede los " + maxLength + " caracteres.");
        }
        return trimmed;
    }

    static String normalizeOptional(String raw, String field, int maxLength) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.length() > maxLength) {
            throw new InvalidPreventiveCareDataException(field, "El campo excede los " + maxLength + " caracteres.");
        }
        return trimmed;
    }
}
