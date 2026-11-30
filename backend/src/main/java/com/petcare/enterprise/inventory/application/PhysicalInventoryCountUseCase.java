package com.petcare.enterprise.inventory.application;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface PhysicalInventoryCountUseCase {

    PhysicalCountPage listCounts(UUID branchId, int page, int size);

    PhysicalCountDetail getCount(UUID countId);

    PhysicalCountDetail confirmCount(ConfirmPhysicalCountCommand command);

    record ConfirmPhysicalCountCommand(
            UUID branchId,
            UUID clientRequestId,
            String reason,
            List<ConfirmPhysicalCountItem> items) {
    }

    record ConfirmPhysicalCountItem(
            UUID productId,
            UUID batchId,
            BigDecimal expectedSystemQuantity,
            BigDecimal countedQuantity) {
    }

    record PhysicalCountSummary(
            UUID id,
            UUID branchId,
            String branchName,
            UUID userId,
            String userFullName,
            String reason,
            int totalItems,
            int itemsWithDifference,
            Instant occurredAt) {
    }

    record PhysicalCountPage(
            List<PhysicalCountSummary> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {
    }

    record PhysicalCountDetail(
            UUID id,
            UUID branchId,
            String branchName,
            UUID userId,
            String userFullName,
            String reason,
            int totalItems,
            int itemsWithDifference,
            Instant occurredAt,
            List<PhysicalCountItemDetail> items) {
    }

    record PhysicalCountItemDetail(
            UUID id,
            UUID productId,
            String productSku,
            String productName,
            String unitOfMeasure,
            UUID batchId,
            String batchNumber,
            LocalDate expirationDate,
            BigDecimal systemQuantity,
            BigDecimal countedQuantity,
            BigDecimal differenceQuantity,
            UUID movementId) {
    }
}
