package com.petcare.enterprise.inventory.domain;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

public record InventoryMovement(
        UUID id,
        UUID tenantId,
        UUID branchId,
        UUID productId,
        UUID batchId,
        InventoryMovementType type,
        BigDecimal quantity,
        int sign,
        Instant occurredAt,
        String referenceType,
        UUID referenceId,
        UUID userId,
        String notes,
        Instant createdAt) {

    public static final BigDecimal MAX_QUANTITY = new BigDecimal("999999999.999");

    public InventoryMovement {
        Objects.requireNonNull(id, "id is required");
        Objects.requireNonNull(tenantId, "tenantId is required");
        Objects.requireNonNull(branchId, "branchId is required");
        Objects.requireNonNull(productId, "productId is required");
        Objects.requireNonNull(type, "type is required");
        Objects.requireNonNull(occurredAt, "occurredAt is required");
        Objects.requireNonNull(userId, "userId is required");
        validateQuantity(quantity);
        if (sign != 1 && sign != -1) {
            throw new IllegalArgumentException("sign must be 1 or -1");
        }
    }

    public static void validateQuantity(BigDecimal quantity) {
        if (quantity == null) {
            throw new InvalidInventoryQuantityException("La cantidad es requerida.");
        }
        if (quantity.compareTo(BigDecimal.ZERO) <= 0) {
            throw new InvalidInventoryQuantityException("La cantidad debe ser mayor a cero.");
        }
        if (quantity.compareTo(MAX_QUANTITY) > 0) {
            throw new InvalidInventoryQuantityException("La cantidad excede el valor máximo permitido (999999999.999).");
        }
        if (quantity.scale() > 3) {
            throw new InvalidInventoryQuantityException("La cantidad no puede tener más de 3 decimales.");
        }
    }

    public static InventoryMovement createEntry(
            UUID tenantId,
            UUID branchId,
            UUID productId,
            UUID batchId,
            BigDecimal quantity,
            UUID userId,
            String notes,
            Instant timestamp) {
        return new InventoryMovement(
                UUID.randomUUID(),
                tenantId,
                branchId,
                productId,
                batchId,
                InventoryMovementType.ENTRADA,
                quantity,
                1,
                timestamp,
                "COMPRA",
                null,
                userId,
                notes != null && !notes.isBlank() ? notes.trim() : null,
                timestamp);
    }

    public static InventoryMovement createPrescriptionConsumption(
            UUID tenantId,
            UUID branchId,
            UUID productId,
            UUID batchId,
            BigDecimal quantity,
            UUID userId,
            UUID prescriptionId,
            String notes,
            Instant timestamp) {
        return new InventoryMovement(
                UUID.randomUUID(),
                tenantId,
                branchId,
                productId,
                batchId,
                InventoryMovementType.CONSUMO_PRESCRIPCION,
                quantity,
                -1,
                timestamp,
                "PRESCRIPTION",
                prescriptionId,
                userId,
                notes != null && !notes.isBlank() ? notes.trim() : null,
                timestamp);
    }

    public static InventoryMovement createClinicalConsumption(
            UUID tenantId,
            UUID branchId,
            UUID productId,
            UUID batchId,
            InventoryMovementType type,
            BigDecimal quantity,
            UUID userId,
            String referenceType,
            UUID referenceId,
            String notes,
            Instant timestamp) {
        if (type == null || type == InventoryMovementType.ENTRADA) {
            throw new IllegalArgumentException("type must be a consumption movement type");
        }
        return new InventoryMovement(
                UUID.randomUUID(),
                tenantId,
                branchId,
                productId,
                batchId,
                type,
                quantity,
                -1,
                timestamp,
                referenceType,
                referenceId,
                userId,
                notes != null && !notes.isBlank() ? notes.trim() : null,
                timestamp);
    }

    public static InventoryMovement createAdjustment(
            UUID tenantId,
            UUID branchId,
            UUID productId,
            UUID batchId,
            int sign,
            BigDecimal quantity,
            UUID userId,
            String reason,
            Instant timestamp) {
        return createAdjustmentWithReference(
                tenantId,
                branchId,
                productId,
                batchId,
                sign,
                quantity,
                userId,
                "AJUSTE_MANUAL",
                null,
                reason,
                timestamp);
    }

    public static InventoryMovement createPhysicalCountAdjustment(
            UUID tenantId,
            UUID branchId,
            UUID productId,
            UUID batchId,
            int sign,
            BigDecimal quantity,
            UUID userId,
            UUID physicalCountId,
            String reason,
            Instant timestamp) {
        return createAdjustmentWithReference(
                tenantId,
                branchId,
                productId,
                batchId,
                sign,
                quantity,
                userId,
                "CONTEO_FISICO",
                physicalCountId,
                reason,
                timestamp);
    }

    private static InventoryMovement createAdjustmentWithReference(
            UUID tenantId,
            UUID branchId,
            UUID productId,
            UUID batchId,
            int sign,
            BigDecimal quantity,
            UUID userId,
            String referenceType,
            UUID referenceId,
            String reason,
            Instant timestamp) {
        if (sign != 1 && sign != -1) {
            throw new IllegalArgumentException("sign must be 1 or -1");
        }
        return new InventoryMovement(
                UUID.randomUUID(),
                tenantId,
                branchId,
                productId,
                batchId,
                sign == 1 ? InventoryMovementType.AJUSTE_POSITIVO : InventoryMovementType.AJUSTE_NEGATIVO,
                quantity,
                sign,
                timestamp,
                referenceType,
                referenceId,
                userId,
                reason != null && !reason.isBlank() ? reason.trim() : null,
                timestamp);
    }
}
