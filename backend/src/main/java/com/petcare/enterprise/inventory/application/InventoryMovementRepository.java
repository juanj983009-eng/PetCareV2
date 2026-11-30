package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.InventoryMovementPage;
import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.InventoryMovementQuery;
import com.petcare.enterprise.inventory.domain.InventoryMovement;
import java.math.BigDecimal;
import java.util.UUID;

public interface InventoryMovementRepository {

    InventoryMovementPage searchMovements(UUID tenantId, UUID userId, boolean isAdmin, InventoryMovementQuery query);

    void adjustBatchQuantity(UUID batchId, BigDecimal signedDelta, boolean markExhaustedWhenZero);

    void adjustBranchStock(UUID tenantId, UUID branchId, UUID productId, BigDecimal signedDelta);

    void recordMovement(InventoryMovement movement);
}
