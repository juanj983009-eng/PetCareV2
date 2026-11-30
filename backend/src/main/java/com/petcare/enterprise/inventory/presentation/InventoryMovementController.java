package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.InventoryMovementUseCase;
import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.InventoryMovementQuery;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/api/v1/inventory/movements")
public class InventoryMovementController {

    private final InventoryMovementUseCase useCase;

    public InventoryMovementController(InventoryMovementUseCase useCase) {
        this.useCase = useCase;
    }

    @GetMapping
    public InventoryMovementPageResponse listMovements(
            @RequestParam(required = false) UUID branchId,
            @RequestParam(required = false) UUID productId,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate startDate,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate endDate,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "25") @Min(1) @Max(100) int size) {

        InventoryMovementQuery query = new InventoryMovementQuery(
                branchId,
                productId,
                startDate,
                endDate,
                page,
                size);
        return InventoryMovementPageResponse.from(useCase.listMovements(query));
    }
}
