package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.domain.BranchStock;
import com.petcare.enterprise.inventory.domain.BranchStockStatus;
import com.petcare.enterprise.inventory.domain.InventoryExpirationStatus;
import com.petcare.enterprise.inventory.domain.InventoryStockStatus;
import com.petcare.enterprise.inventory.domain.ProductType;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

public record BranchStockResponse(
        UUID productId,
        String sku,
        String name,
        String category,
        ProductType type,
        String unitOfMeasure,
        boolean requiresBatch,
        boolean requiresPrescription,
        boolean productActive,
        boolean hasInventoryRecord,
        BigDecimal currentStock,
        BigDecimal minimumStock,
        BigDecimal maximumStock,
        LocalDate applicableExpirationDate,
        InventoryStockStatus stockStatus,
        InventoryExpirationStatus expirationStatus,
        BranchStockStatus status,
        long expiredBatchesCount,
        long nearExpiryBatchesCount,
        boolean hasExpiredBatch,
        boolean hasNearExpiryBatch,
        boolean hasStockAlert) {

    public static BranchStockResponse from(BranchStock stock) {
        return new BranchStockResponse(
                stock.productId(),
                stock.sku(),
                stock.name(),
                stock.category(),
                stock.type(),
                stock.unitOfMeasure(),
                stock.requiresBatch(),
                stock.requiresPrescription(),
                stock.productActive(),
                stock.hasInventoryRecord(),
                stock.currentStock(),
                stock.minimumStock(),
                stock.maximumStock(),
                stock.applicableExpirationDate(),
                stock.stockStatus(),
                stock.expirationStatus(),
                stock.status(),
                stock.expiredBatchesCount(),
                stock.nearExpiryBatchesCount(),
                stock.hasExpiredBatch(),
                stock.hasNearExpiryBatch(),
                stock.hasStockAlert());
    }
}
