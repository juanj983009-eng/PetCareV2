package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.InventoryMovementUseCase;
import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.RegisterStockAdjustmentCommand;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/api/v1/inventory/adjustments")
public class InventoryAdjustmentController {

    private final InventoryMovementUseCase useCase;

    public InventoryAdjustmentController(InventoryMovementUseCase useCase) {
        this.useCase = useCase;
    }

    @PostMapping
    public ResponseEntity<InventoryAdjustmentResponse> adjustStock(
            @Valid @RequestBody RegisterStockAdjustmentRequest request) {
        RegisterStockAdjustmentCommand command = new RegisterStockAdjustmentCommand(
                request.branchId(),
                request.productId(),
                request.batchId(),
                request.direction(),
                request.quantity(),
                request.reason());
        InventoryAdjustmentResponse response = InventoryAdjustmentResponse.from(useCase.adjustStock(command));
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }
}
