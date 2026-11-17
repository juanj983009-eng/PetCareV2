package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.inventory.domain.BranchStock;
import java.util.List;
import java.util.Objects;

public record BranchStockPage(
        List<BranchStock> content,
        int page,
        int size,
        long totalElements,
        int totalPages,
        InventorySummary summary) {

    public BranchStockPage {
        content = List.copyOf(Objects.requireNonNull(content, "content is required"));
        Objects.requireNonNull(summary, "summary is required");
    }
}
