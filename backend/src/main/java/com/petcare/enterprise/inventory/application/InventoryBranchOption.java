package com.petcare.enterprise.inventory.application;

import java.util.Objects;
import java.util.UUID;

public record InventoryBranchOption(UUID id, String name, String timeZone, boolean active) {

    public InventoryBranchOption {
        Objects.requireNonNull(id, "Branch id is required");
        Objects.requireNonNull(name, "Branch name is required");
        Objects.requireNonNull(timeZone, "Branch time zone is required");
    }
}
