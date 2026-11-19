package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.BranchAlertsSummary;
import java.util.UUID;

public record BranchAlertsSummaryResponse(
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

    public static BranchAlertsSummaryResponse from(BranchAlertsSummary s) {
        return new BranchAlertsSummaryResponse(
                s.branchId(),
                s.branchName(),
                s.lowStockProducts(),
                s.criticalStockProducts(),
                s.outOfStockProducts(),
                s.nearExpiryBatches(),
                s.expiredBatches(),
                s.totalStockAlerts(),
                s.totalExpirationAlerts(),
                s.totalAlerts());
    }
}
