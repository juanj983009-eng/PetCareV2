package com.petcare.enterprise.inventory.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

public record InventoryEntryResult(
        UUID movementId,
        UUID tenantId,
        UUID branchId,
        UUID productId,
        String productSku,
        String productName,
        UUID batchId,
        String batchNumber,
        LocalDate expirationDate,
        BigDecimal quantity,
        BigDecimal previousStock,
        BigDecimal newCurrentStock,
        Instant occurredAt,
        String notes) {
}
