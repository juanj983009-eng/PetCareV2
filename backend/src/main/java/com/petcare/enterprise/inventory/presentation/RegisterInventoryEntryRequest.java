package com.petcare.enterprise.inventory.presentation;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;

public record RegisterInventoryEntryRequest(
        @NotNull(message = "La sucursal es obligatoria.")
        UUID branchId,

        @NotNull(message = "El producto es obligatorio.")
        UUID productId,

        @NotNull(message = "La cantidad es obligatoria.")
        @DecimalMin(value = "0.001", message = "La cantidad debe ser mayor a 0.")
        @DecimalMax(value = "999999999.999", message = "La cantidad no debe superar 999,999,999.999.")
        @Digits(integer = 9, fraction = 3, message = "La cantidad admite hasta 9 enteros y 3 decimales.")
        BigDecimal quantity,

        @Size(max = 100, message = "El número de lote no debe exceder 100 caracteres.")
        String batchNumber,

        LocalDate expirationDate,

        @Size(max = 1000, message = "Las observaciones no deben exceder 1000 caracteres.")
        String notes) {
}
