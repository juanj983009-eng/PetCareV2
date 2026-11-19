package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.InventoryEntryUseCase;
import com.petcare.enterprise.inventory.application.RegisterInventoryEntryCommand;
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
@RequestMapping("/api/v1/inventory/entries")
public class InventoryEntryController {

    private final InventoryEntryUseCase useCase;

    public InventoryEntryController(InventoryEntryUseCase useCase) {
        this.useCase = useCase;
    }

    @PostMapping
    public ResponseEntity<InventoryEntryResponse> registerEntry(@Valid @RequestBody RegisterInventoryEntryRequest request) {
        RegisterInventoryEntryCommand command = new RegisterInventoryEntryCommand(
                request.branchId(),
                request.productId(),
                request.quantity(),
                request.batchNumber(),
                request.expirationDate(),
                request.notes());

        InventoryEntryResponse response = InventoryEntryResponse.from(useCase.registerEntry(command));
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }
}
