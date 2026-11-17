package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.BranchStockPage;
import java.util.List;

public record BranchStockPageResponse(
        List<BranchStockResponse> content,
        int page,
        int size,
        long totalElements,
        int totalPages,
        InventorySummaryResponse summary) {

    public static BranchStockPageResponse from(BranchStockPage p) {
        return new BranchStockPageResponse(
                p.content().stream().map(BranchStockResponse::from).toList(),
                p.page(),
                p.size(),
                p.totalElements(),
                p.totalPages(),
                InventorySummaryResponse.from(p.summary()));
    }
}
