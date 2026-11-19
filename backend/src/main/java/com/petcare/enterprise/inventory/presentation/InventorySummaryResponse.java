package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.InventorySummary;

public record InventorySummaryResponse(
        long totalProducts,
        long normalStock,
        long lowStock,
        long criticalStock,
        long outOfStock,
        long withoutInventory,
        long nearExpiry,
        long expired,
        long nearExpiryBatches,
        long expiredBatches,
        long lowStockProducts,
        long criticalStockProducts,
        long outOfStockProducts) {

    public static InventorySummaryResponse from(InventorySummary s) {
        return new InventorySummaryResponse(
                s.totalProducts(),
                s.normalStock(),
                s.lowStock(),
                s.criticalStock(),
                s.outOfStock(),
                s.withoutInventory(),
                s.nearExpiry(),
                s.expired(),
                s.nearExpiryBatches(),
                s.expiredBatches(),
                s.lowStockProducts(),
                s.criticalStockProducts(),
                s.outOfStockProducts());
    }
}
