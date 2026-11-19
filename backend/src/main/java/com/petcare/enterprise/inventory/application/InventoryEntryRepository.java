package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.inventory.domain.InventoryMovement;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Optional;
import java.util.UUID;

public interface InventoryEntryRepository {

    Optional<ProductStockInfo> findProduct(UUID tenantId, UUID productId);

    Optional<BatchStockInfo> findBatchForUpdate(UUID tenantId, UUID branchId, UUID productId, String batchNumber);

    UUID createBatch(
            UUID tenantId,
            UUID branchId,
            UUID productId,
            String batchNumber,
            LocalDate entryDate,
            LocalDate expirationDate,
            BigDecimal quantity);

    void updateBatchQuantity(UUID batchId, BigDecimal addedQuantity);

    StockUpsertResult upsertStock(UUID tenantId, UUID branchId, UUID productId, BigDecimal quantity);

    void recordMovement(InventoryMovement movement);

    record ProductStockInfo(
            UUID id,
            UUID tenantId,
            String sku,
            String name,
            boolean active,
            boolean requiresBatch,
            String unitOfMeasure) {
    }

    record BatchStockInfo(
            UUID id,
            UUID tenantId,
            UUID branchId,
            UUID productId,
            String batchNumber,
            LocalDate expirationDate,
            BigDecimal initialQuantity,
            BigDecimal availableQuantity,
            String status) {
    }

    record StockUpsertResult(
            UUID id,
            BigDecimal previousStock,
            BigDecimal newStock) {
    }
}
