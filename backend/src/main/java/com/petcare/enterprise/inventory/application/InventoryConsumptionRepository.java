package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.inventory.domain.InventoryMovement;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface InventoryConsumptionRepository {

    Optional<InventoryEntryRepository.ProductStockInfo> findProduct(UUID tenantId, UUID productId);

    record StockBalanceInfo(
            UUID id,
            UUID tenantId,
            UUID branchId,
            UUID productId,
            BigDecimal currentStock,
            long version) {
    }

    Optional<StockBalanceInfo> lockStockForUpdate(UUID tenantId, UUID branchId, UUID productId);

    void decrementStock(UUID tenantId, UUID branchId, UUID productId, BigDecimal quantity);

    Optional<InventoryEntryRepository.BatchStockInfo> lockBatchForUpdate(
            UUID tenantId, UUID branchId, UUID productId, UUID batchId);

    List<InventoryEntryRepository.BatchStockInfo> lockAvailableBatchesForUpdate(
            UUID tenantId, UUID branchId, UUID productId);

    void decrementBatchQuantity(UUID batchId, BigDecimal quantity, String newStatus);

    void recordMovement(InventoryMovement movement);

    Optional<BigDecimal> findCurrentStock(UUID tenantId, UUID branchId, UUID productId);

    Optional<InventoryEntryRepository.BatchStockInfo> findBatch(
            UUID tenantId, UUID branchId, UUID productId, UUID batchId);

    List<InventoryConsumptionUseCase.AvailableBatchSummary> findAvailableBatches(
            UUID tenantId, UUID branchId, UUID productId, LocalDate today);
}
