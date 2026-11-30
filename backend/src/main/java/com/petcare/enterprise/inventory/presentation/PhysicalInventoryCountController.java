package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.ConfirmPhysicalCountCommand;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.ConfirmPhysicalCountItem;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/api/v1/inventory/physical-counts")
public class PhysicalInventoryCountController {

    private final PhysicalInventoryCountUseCase useCase;

    public PhysicalInventoryCountController(PhysicalInventoryCountUseCase useCase) {
        this.useCase = useCase;
    }

    @GetMapping
    public PhysicalInventoryCountPageResponse listCounts(
            @RequestParam(required = false) UUID branchId,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size) {
        return PhysicalInventoryCountPageResponse.from(useCase.listCounts(branchId, page, size));
    }

    @GetMapping("/{countId}")
    public PhysicalInventoryCountResponse getCount(@PathVariable @NotNull UUID countId) {
        return PhysicalInventoryCountResponse.from(useCase.getCount(countId));
    }

    @PostMapping
    public ResponseEntity<PhysicalInventoryCountResponse> confirmCount(
            @Valid @RequestBody ConfirmPhysicalCountRequest request) {
        ConfirmPhysicalCountCommand command = new ConfirmPhysicalCountCommand(
                request.branchId(),
                request.clientRequestId(),
                request.reason(),
                request.items().stream()
                        .map(i -> new ConfirmPhysicalCountItem(
                                i.productId(),
                                i.batchId(),
                                i.expectedSystemQuantity(),
                                i.countedQuantity()))
                        .toList());
        PhysicalInventoryCountResponse response = PhysicalInventoryCountResponse.from(useCase.confirmCount(command));
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }
}
