package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.ProductPage;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.ProductSearch;
import com.petcare.enterprise.inventory.domain.Product;
import java.util.Optional;
import java.util.UUID;

public interface ProductRepository {

    Product save(Product product);

    Product update(Product product);

    Optional<Product> findById(UUID tenantId, UUID productId);

    boolean existsBySkuExcluding(UUID tenantId, String sku, UUID excludedProductId);

    ProductPage search(UUID tenantId, ProductSearch query);
}
