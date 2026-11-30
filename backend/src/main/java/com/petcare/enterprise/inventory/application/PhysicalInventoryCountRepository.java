package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.PhysicalCountDetail;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.PhysicalCountPage;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PhysicalInventoryCountRepository {

    Optional<PhysicalCountDetail> findByClientRequestId(UUID tenantId, UUID clientRequestId);

    Optional<PhysicalCountDetail> findById(UUID tenantId, UUID userId, boolean isAdmin, UUID countId);

    PhysicalCountPage searchCounts(UUID tenantId, UUID userId, boolean isAdmin, UUID branchId, int page, int size);

    void insertCountHeader(NewPhysicalCountRecord record);

    void insertCountItems(List<NewPhysicalCountItemRecord> items);

    record NewPhysicalCountRecord(
            UUID id,
            UUID tenantId,
            UUID branchId,
            UUID userId,
            UUID clientRequestId,
            String reason,
            int totalItems,
            int itemsWithDifference,
            Instant occurredAt) {
    }

    record NewPhysicalCountItemRecord(
            UUID id,
            UUID tenantId,
            UUID physicalCountId,
            UUID branchId,
            UUID productId,
            UUID batchId,
            BigDecimal systemQuantity,
            BigDecimal countedQuantity,
            BigDecimal differenceQuantity,
            UUID movementId,
            Instant createdAt) {
    }
}
