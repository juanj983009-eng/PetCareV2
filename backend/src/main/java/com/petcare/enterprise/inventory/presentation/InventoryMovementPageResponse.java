package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.InventoryMovementItem;
import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.InventoryMovementPage;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record InventoryMovementPageResponse(
        List<Item> content,
        int page,
        int size,
        long totalElements,
        int totalPages) {

    public static InventoryMovementPageResponse from(InventoryMovementPage page) {
        return new InventoryMovementPageResponse(
                page.content().stream().map(Item::from).toList(),
                page.page(),
                page.size(),
                page.totalElements(),
                page.totalPages());
    }

    public record Item(
            UUID id,
            UUID branchId,
            String branchName,
            UUID productId,
            String productSku,
            String productName,
            String unitOfMeasure,
            UUID batchId,
            String batchNumber,
            LocalDate expirationDate,
            String type,
            BigDecimal quantity,
            int sign,
            Instant occurredAt,
            String referenceType,
            UUID referenceId,
            UUID userId,
            String userFullName,
            String notes) {

        static Item from(InventoryMovementItem item) {
            return new Item(
                    item.id(),
                    item.branchId(),
                    item.branchName(),
                    item.productId(),
                    item.productSku(),
                    item.productName(),
                    item.unitOfMeasure(),
                    item.batchId(),
                    item.batchNumber(),
                    item.expirationDate(),
                    item.type(),
                    item.quantity(),
                    item.sign(),
                    item.occurredAt(),
                    item.referenceType(),
                    item.referenceId(),
                    item.userId(),
                    item.userFullName(),
                    item.notes());
        }
    }
}
