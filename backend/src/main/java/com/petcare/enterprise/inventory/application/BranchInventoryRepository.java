package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.inventory.application.BranchInventoryUseCase.BranchStockSearch;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface BranchInventoryRepository {

    List<InventoryBranchOption> findAccessibleBranches(UUID tenantId, UUID actorUserId, boolean isAdmin);

    Optional<InventoryBranchOption> findBranch(UUID tenantId, UUID branchId);

    boolean hasBranchAccess(UUID tenantId, UUID actorUserId, UUID branchId, boolean isAdmin);

    boolean isAdministrator(UUID tenantId, UUID actorUserId);

    BranchStockPage queryStocks(UUID tenantId, UUID branchId, BranchStockSearch search, LocalDate today);

    BranchAlertsSummary queryAlertsSummary(UUID tenantId, UUID branchId, String branchName, LocalDate today);

    List<BranchTenantInfo> findAllActiveBranches();

    List<ExpiredBatchCandidate> findExpiredActiveBatchesForUpdate(UUID tenantId, UUID branchId, LocalDate today);

    void markBatchesAsExpired(UUID tenantId, UUID branchId, List<UUID> batchIds);
}
