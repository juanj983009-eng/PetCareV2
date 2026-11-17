package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.InventoryBranchOption;
import java.util.UUID;

public record InventoryBranchResponse(UUID id, String name, String timeZone, boolean active) {

    public static InventoryBranchResponse from(InventoryBranchOption o) {
        return new InventoryBranchResponse(o.id(), o.name(), o.timeZone(), o.active());
    }
}
