package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.domain.Product;
import com.petcare.enterprise.inventory.domain.ProductType;
import java.time.Instant;
import java.util.UUID;

public record ProductResponse(
        UUID id,
        UUID tenantId,
        String sku,
        String name,
        String category,
        ProductType type,
        String unitOfMeasure,
        boolean requiresBatch,
        boolean requiresPrescription,
        boolean active,
        Instant createdAt,
        Instant updatedAt) {

    public static ProductResponse from(Product product) {
        return new ProductResponse(
                product.id(),
                product.tenantId(),
                product.sku(),
                product.name(),
                product.category(),
                product.type(),
                product.unitOfMeasure(),
                product.requiresBatch(),
                product.requiresPrescription(),
                product.active(),
                product.createdAt(),
                product.updatedAt());
    }
}
