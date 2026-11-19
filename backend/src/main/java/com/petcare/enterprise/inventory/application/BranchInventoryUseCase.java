package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.inventory.domain.BranchStockStatus;
import java.util.List;
import java.util.UUID;

public interface BranchInventoryUseCase {

    BranchStockPage searchStocks(BranchStockSearch search);

    List<InventoryBranchOption> listAccessibleBranches();

    BranchAlertsSummary getBranchAlertsSummary(UUID branchId);

    record BranchStockSearch(
            UUID branchId,
            String query,
            BranchStockStatus status,
            int page,
            int size,
            SortField sortBy,
            SortDirection direction) {

        public BranchStockSearch {
            if (page < 0) page = 0;
            if (size <= 0) size = 20;
            if (sortBy == null) sortBy = SortField.NAME;
            if (direction == null) direction = SortDirection.ASC;
        }

        public BranchStockSearch(UUID branchId, String query, BranchStockStatus status, int page, int size) {
            this(branchId, query, status, page, size, SortField.NAME, SortDirection.ASC);
        }
    }

    enum SortField {
        NAME,
        SKU,
        CATEGORY,
        CURRENT_STOCK,
        MINIMUM_STOCK,
        EXPIRATION_DATE,
        STATUS
    }

    enum SortDirection {
        ASC,
        DESC
    }
}
