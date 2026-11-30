package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.AdjustmentDirection;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.util.UUID;

public record RegisterStockAdjustmentRequest(
        @NotNull(message = "La sucursal es obligatoria.")
        UUID branchId,

        @NotNull(message = "El producto es obligatorio.")
        UUID productId,

        UUID batchId,

        @NotNull(message = "El tipo de ajuste es obligatorio.")
        AdjustmentDirection direction,

        @NotNull(message = "La cantidad es obligatoria.")
        @DecimalMin(value = "0.001", message = "La cantidad debe ser mayor a cero.")
        @Digits(integer = 9, fraction = 3, message = "La cantidad admite hasta 9 enteros y 3 decimales.")
        BigDecimal quantity,

        @NotBlank(message = "El motivo del ajuste es obligatorio.")
        @Size(max = 500, message = "El motivo no puede superar 500 caracteres.")
        String reason) {
}
