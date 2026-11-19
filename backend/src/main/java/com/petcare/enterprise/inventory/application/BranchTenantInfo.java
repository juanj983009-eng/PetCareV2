package com.petcare.enterprise.inventory.application;

import java.util.UUID;

public record BranchTenantInfo(
        UUID tenantId,
        UUID branchId,
        String timeZone) {
}
