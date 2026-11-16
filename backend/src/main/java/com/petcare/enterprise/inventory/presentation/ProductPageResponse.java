package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.ProductPage;
import java.util.List;

public record ProductPageResponse(
        List<ProductResponse> content,
        int page,
        int size,
        long totalElements,
        int totalPages) {

    public static ProductPageResponse from(ProductPage page) {
        return new ProductPageResponse(
                page.content().stream().map(ProductResponse::from).toList(),
                page.page(),
                page.size(),
                page.totalElements(),
                page.totalPages());
    }
}
