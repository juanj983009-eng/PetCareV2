package com.petcare.enterprise.inventory.application;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

public record RegisterInventoryEntryCommand(
        UUID branchId,
        UUID productId,
        BigDecimal quantity,
        String batchNumber,
        LocalDate expirationDate,
        String notes) {
}
