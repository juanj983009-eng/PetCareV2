package com.petcare.enterprise.inventory.application;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

public class StalePhysicalCountException extends RuntimeException {

    private final List<ChangedBalanceItem> changedItems;

    public StalePhysicalCountException(List<ChangedBalanceItem> changedItems) {
        super("El stock en sistema cambió desde que se cargaron los saldos. Revisa las filas afectadas antes de confirmar.");
        this.changedItems = changedItems != null ? List.copyOf(changedItems) : List.of();
    }

    public List<ChangedBalanceItem> getChangedItems() {
        return changedItems;
    }

    public record ChangedBalanceItem(
            UUID productId,
            UUID batchId,
            String productName,
            String batchNumber,
            BigDecimal expectedSystemQuantity,
            BigDecimal actualSystemQuantity) {
    }
}
