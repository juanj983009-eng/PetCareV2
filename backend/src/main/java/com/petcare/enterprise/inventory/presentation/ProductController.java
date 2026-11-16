package com.petcare.enterprise.inventory.presentation;

import com.petcare.enterprise.inventory.application.ProductCatalogUseCase;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.ProductSearch;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.SortDirection;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.SortField;
import com.petcare.enterprise.inventory.application.ProductNotFoundException;
import com.petcare.enterprise.inventory.domain.Product;
import com.petcare.enterprise.inventory.domain.ProductType;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.net.URI;
import java.util.Locale;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@Validated
@RequestMapping("/api/v1/products")
public class ProductController {

    private final ProductCatalogUseCase catalog;

    public ProductController(ProductCatalogUseCase catalog) {
        this.catalog = catalog;
    }

    @GetMapping
    public ProductPageResponse search(
            @RequestParam(required = false) @Size(max = 100) String query,
            @RequestParam(required = false) @Size(max = 80) String category,
            @RequestParam(required = false) ProductType type,
            @RequestParam(required = false) Boolean active,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
            @RequestParam(defaultValue = "name") @Pattern(regexp = "name|sku|category|createdAt") String sortBy,
            @RequestParam(defaultValue = "asc") @Pattern(regexp = "asc|desc") String direction) {

        ProductSearch searchCommand = new ProductSearch(
                page,
                size,
                query,
                category,
                type,
                active,
                parseSortField(sortBy),
                parseSortDirection(direction));

        return ProductPageResponse.from(catalog.search(searchCommand));
    }

    @GetMapping("/{id}")
    public ProductResponse findById(@PathVariable UUID id) {
        return catalog.findById(id)
                .map(ProductResponse::from)
                .orElseThrow(ProductNotFoundException::new);
    }

    @PostMapping
    public ResponseEntity<ProductResponse> register(@Valid @RequestBody CreateProductRequest request) {
        Product created = catalog.register(request.toCommand());
        return ResponseEntity.created(URI.create("/api/v1/products/" + created.id()))
                .body(ProductResponse.from(created));
    }

    @PutMapping("/{id}")
    public ProductResponse update(
            @PathVariable UUID id,
            @Valid @RequestBody UpdateProductRequest request) {
        Product updated = catalog.update(id, request.toCommand());
        return ProductResponse.from(updated);
    }

    private static SortField parseSortField(String sortBy) {
        return switch (sortBy) {
            case "sku" -> SortField.SKU;
            case "category" -> SortField.CATEGORY;
            case "createdAt" -> SortField.CREATED_AT;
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
