package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase.StockAvailabilitySummary;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

public record ProductAvailabilityResponse(
        UUID productId,
        UUID branchId,
        String sku,
        String name,
        BigDecimal currentStock,
        boolean requiresBatch,
        List<AvailableBatchResponse> availableBatches) {

    public static ProductAvailabilityResponse from(StockAvailabilitySummary summary) {
        return new ProductAvailabilityResponse(
                summary.productId(),
                summary.branchId(),
                summary.sku(),
                summary.name(),
                summary.currentStock(),
                summary.requiresBatch(),
                summary.availableBatches().stream().map(AvailableBatchResponse::from).toList());
    }
}
