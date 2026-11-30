package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.PhysicalCountDetail;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.PhysicalCountItemDetail;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record PhysicalInventoryCountResponse(
        UUID id,
        UUID branchId,
        String branchName,
        UUID userId,
        String userFullName,
        String reason,
        int totalItems,
        int itemsWithDifference,
        Instant occurredAt,
        List<Item> items) {

    public static PhysicalInventoryCountResponse from(PhysicalCountDetail detail) {
        return new PhysicalInventoryCountResponse(
                detail.id(),
                detail.branchId(),
                detail.branchName(),
                detail.userId(),
                detail.userFullName(),
                detail.reason(),
                detail.totalItems(),
                detail.itemsWithDifference(),
                detail.occurredAt(),
                detail.items().stream().map(Item::from).toList());
    }

    public record Item(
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

        static Item from(PhysicalCountItemDetail item) {
            return new Item(
                    item.id(),
                    item.productId(),
                    item.productSku(),
                    item.productName(),
                    item.unitOfMeasure(),
                    item.batchId(),
                    item.batchNumber(),
                    item.expirationDate(),
                    item.systemQuantity(),
                    item.countedQuantity(),
                    item.differenceQuantity(),
                    item.movementId());
        }
    }
}
