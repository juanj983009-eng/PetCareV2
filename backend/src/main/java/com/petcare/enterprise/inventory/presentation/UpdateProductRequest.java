package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.UpdateProduct;
import com.petcare.enterprise.inventory.domain.ProductType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record UpdateProductRequest(
        @NotBlank(message = "El SKU es obligatorio.")
        @Size(max = 80, message = "El SKU no puede superar los 80 caracteres.")
        String sku,

        @NotBlank(message = "El nombre es obligatorio.")
        @Size(max = 180, message = "El nombre no puede superar los 180 caracteres.")
        String name,

        @NotBlank(message = "La categoría es obligatoria.")
        @Size(max = 80, message = "La categoría no puede superar los 80 caracteres.")
        String category,

        @NotNull(message = "El tipo de producto es obligatorio.")
        ProductType type,

        @NotBlank(message = "La unidad de medida es obligatoria.")
        @Size(max = 30, message = "La unidad de medida no puede superar los 30 caracteres.")
        String unitOfMeasure,

        Boolean requiresBatch,
        Boolean requiresPrescription,
        Boolean active) {

    public UpdateProduct toCommand() {
        return new UpdateProduct(
                sku,
                name,
                category,
                type,
                unitOfMeasure,
                Boolean.TRUE.equals(requiresBatch),
                Boolean.TRUE.equals(requiresPrescription),
                active == null || active);
    }
}
