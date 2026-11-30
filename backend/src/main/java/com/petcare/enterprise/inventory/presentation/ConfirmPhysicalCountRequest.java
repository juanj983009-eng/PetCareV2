package com.petcare.enterprise.inventory.presentation;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

public record ConfirmPhysicalCountRequest(
        @NotNull(message = "La sucursal es obligatoria.")
        UUID branchId,

        UUID clientRequestId,

        @Size(max = 500, message = "El motivo no puede superar 500 caracteres.")
        String reason,

        @NotEmpty(message = "Debe incluir al menos un producto en el conteo.")
        @Valid
        List<Item> items) {

    public record Item(
            @NotNull(message = "El producto es obligatorio.")
            UUID productId,

            UUID batchId,

            @NotNull(message = "El saldo en sistema de referencia es obligatorio.")
            @DecimalMin(value = "0.000", message = "El saldo en sistema no puede ser negativo.")
            @Digits(integer = 9, fraction = 3, message = "El saldo admite hasta 9 enteros y 3 decimales.")
            BigDecimal expectedSystemQuantity,

            @NotNull(message = "La cantidad contada es obligatoria.")
            @DecimalMin(value = "0.000", message = "La cantidad contada no puede ser negativa.")
            @Digits(integer = 9, fraction = 3, message = "La cantidad contada admite hasta 9 enteros y 3 decimales.")
            BigDecimal countedQuantity) {
    }
}
