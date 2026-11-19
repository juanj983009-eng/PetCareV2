package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.BranchInventoryUseCase;
import com.petcare.enterprise.inventory.application.BranchInventoryUseCase.BranchStockSearch;
import com.petcare.enterprise.inventory.application.BranchInventoryUseCase.SortDirection;
import com.petcare.enterprise.inventory.application.BranchInventoryUseCase.SortField;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase;
import com.petcare.enterprise.inventory.domain.BranchStockStatus;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/api/v1/inventory")
public class BranchInventoryController {

    private final BranchInventoryUseCase useCase;
    private final InventoryConsumptionUseCase consumptionUseCase;

    public BranchInventoryController(
            BranchInventoryUseCase useCase,
            InventoryConsumptionUseCase consumptionUseCase) {
        this.useCase = useCase;
        this.consumptionUseCase = consumptionUseCase;
    }

    @GetMapping("/branches")
    public List<InventoryBranchResponse> listBranches() {
        return useCase.listAccessibleBranches().stream()
                .map(InventoryBranchResponse::from)
                .toList();
    }

    @GetMapping("/branches/{branchId}/alerts")
    public BranchAlertsSummaryResponse getBranchAlertsSummary(@PathVariable @NotNull UUID branchId) {
        return BranchAlertsSummaryResponse.from(useCase.getBranchAlertsSummary(branchId));
    }

    @GetMapping("/branches/{branchId}/products/{productId}/availability")
    public ProductAvailabilityResponse checkProductAvailability(
            @PathVariable @NotNull UUID branchId,
            @PathVariable @NotNull UUID productId) {
        return ProductAvailabilityResponse.from(consumptionUseCase.checkAvailability(branchId, productId));
    }

    @GetMapping("/branches/{branchId}/products/{productId}/batches")
    public List<AvailableBatchResponse> listAvailableBatches(
            @PathVariable @NotNull UUID branchId,
            @PathVariable @NotNull UUID productId) {
        return consumptionUseCase.findAvailableBatches(branchId, productId).stream()
                .map(AvailableBatchResponse::from)
                .toList();
    }

    @GetMapping("/stocks")
    public BranchStockPageResponse searchStocks(
            @RequestParam @NotNull UUID branchId,
            @RequestParam(required = false) @Size(max = 100) String query,
            @RequestParam(required = false) BranchStockStatus status,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(defaultValue = "name") @Pattern(regexp = "name|sku|category|currentStock|minimumStock|expirationDate|status") String sortBy,
            @RequestParam(defaultValue = "asc") @Pattern(regexp = "asc|desc") String direction) {

        BranchStockSearch search = new BranchStockSearch(
                branchId,
                query,
                status,
                page,
                size,
                parseSortField(sortBy),
                parseSortDirection(direction));

        return BranchStockPageResponse.from(useCase.searchStocks(search));
    }

    private static SortField parseSortField(String sortBy) {
        return switch (sortBy) {
            case "sku" -> SortField.SKU;
            case "category" -> SortField.CATEGORY;
            case "currentStock" -> SortField.CURRENT_STOCK;
            case "minimumStock" -> SortField.MINIMUM_STOCK;
            case "expirationDate" -> SortField.EXPIRATION_DATE;
            case "status" -> SortField.STATUS;
            default -> SortField.NAME;
        };
    }

    private static SortDirection parseSortDirection(String direction) {
        return switch (direction.toLowerCase(Locale.ROOT)) {
            case "desc" -> SortDirection.DESC;
            default -> SortDirection.ASC;
        };
    }
}
