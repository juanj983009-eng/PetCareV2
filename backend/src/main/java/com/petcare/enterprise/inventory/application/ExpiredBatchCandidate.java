package com.petcare.enterprise.inventory.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

public record ExpiredBatchCandidate(
        UUID id,
        UUID tenantId,
        UUID branchId,
        UUID productId,
        String batchNumber,
        LocalDate expirationDate,
        BigDecimal availableQuantity) {
}
