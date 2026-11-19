package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase.AvailableBatchSummary;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

public record AvailableBatchResponse(
        UUID id,
        String batchNumber,
        LocalDate expirationDate,
        BigDecimal availableQuantity,
        String status) {

    public static AvailableBatchResponse from(AvailableBatchSummary summary) {
        return new AvailableBatchResponse(
                summary.id(),
                summary.batchNumber(),
                summary.expirationDate(),
                summary.availableQuantity(),
                summary.status());
    }
}
