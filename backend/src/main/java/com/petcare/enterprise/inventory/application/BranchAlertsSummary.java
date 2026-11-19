package com.petcare.enterprise.inventory.application;

import java.util.UUID;

public record BranchAlertsSummary(
        UUID branchId,
        String branchName,
        long lowStockProducts,
        long criticalStockProducts,
        long outOfStockProducts,
        long nearExpiryBatches,
        long expiredBatches,
        long totalStockAlerts,
        long totalExpirationAlerts,
        long totalAlerts) {
}
