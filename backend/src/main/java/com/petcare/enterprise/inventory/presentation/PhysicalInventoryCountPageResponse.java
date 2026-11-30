package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.PhysicalCountPage;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.PhysicalCountSummary;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public record PhysicalInventoryCountPageResponse(
        List<Summary> content,
        int page,
        int size,
        long totalElements,
        int totalPages) {

    public static PhysicalInventoryCountPageResponse from(PhysicalCountPage page) {
        return new PhysicalInventoryCountPageResponse(
                page.content().stream().map(Summary::from).toList(),
                page.page(),
                page.size(),
                page.totalElements(),
                page.totalPages());
    }

    public record Summary(
            UUID id,
            UUID branchId,
            String branchName,
            UUID userId,
            String userFullName,
            String reason,
            int totalItems,
            int itemsWithDifference,
            Instant occurredAt) {

        static Summary from(PhysicalCountSummary s) {
            return new Summary(
                    s.id(),
                    s.branchId(),
                    s.branchName(),
                    s.userId(),
                    s.userFullName(),
                    s.reason(),
                    s.totalItems(),
                    s.itemsWithDifference(),
                    s.occurredAt());
        }
    }
}
