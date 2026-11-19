package com.petcare.enterprise.inventory.application;

public record InventorySummary(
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

    public InventorySummary(
            long totalProducts,
            long normalStock,
            long lowStock,
            long criticalStock,
            long outOfStock,
            long withoutInventory,
            long nearExpiryBatches,
            long expiredBatches) {
        this(
                totalProducts,
                normalStock,
                lowStock,
                criticalStock,
                outOfStock,
                withoutInventory,
                nearExpiryBatches,
                expiredBatches,
                nearExpiryBatches,
                expiredBatches,
                lowStock,
                criticalStock,
                outOfStock);
    }
}
