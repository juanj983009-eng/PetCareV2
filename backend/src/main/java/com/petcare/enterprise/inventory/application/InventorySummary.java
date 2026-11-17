package com.petcare.enterprise.inventory.application;

public record InventorySummary(
        long totalProducts,
        long normalStock,
        long lowStock,
        long criticalStock,
        long outOfStock,
        long withoutInventory,
        long nearExpiry,
        long expired) {
}
