package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.inventory.domain.Product;
import com.petcare.enterprise.inventory.domain.ProductType;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface ProductCatalogUseCase {

    Product register(NewProduct command);

    Product update(UUID productId, UpdateProduct command);

    Optional<Product> findById(UUID productId);

    ProductPage search(ProductSearch query);

    record NewProduct(
            String sku,
            String name,
            String category,
            ProductType type,
            String unitOfMeasure,
            boolean requiresBatch,
            boolean requiresPrescription,
            boolean active) {
    }

    record UpdateProduct(
            String sku,
            String name,
            String category,
            ProductType type,
            String unitOfMeasure,
            boolean requiresBatch,
            boolean requiresPrescription,
            boolean active) {
    }

    enum SortField {
        NAME,
        SKU,
        CATEGORY,
        CREATED_AT
    }

    enum SortDirection {
        ASC,
        DESC
    }

    record ProductSearch(
            int page,
            int size,
            String query,
            String category,
            ProductType type,
            Boolean active,
            SortField sortBy,
            SortDirection direction) {
    }

    record ProductPage(
            List<Product> content,
            int page,
            int size,
            long totalElements,
            int totalPages) {
    }
}
