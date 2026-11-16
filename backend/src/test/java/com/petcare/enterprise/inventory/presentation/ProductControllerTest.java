package com.petcare.enterprise.inventory.presentation;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.petcare.enterprise.audit.application.CorrelationIdProvider;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.NewProduct;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.ProductPage;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.ProductSearch;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.UpdateProduct;
import com.petcare.enterprise.inventory.application.ProductNotFoundException;
import com.petcare.enterprise.inventory.application.ProductSkuAlreadyExistsException;
import com.petcare.enterprise.inventory.domain.Product;
import com.petcare.enterprise.inventory.domain.ProductType;
import com.petcare.enterprise.shared.infrastructure.web.error.ApiErrorResponseFactory;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class ProductControllerTest {

    private MockMvc mockMvc;
    private ProductCatalogUseCase catalog;
    private ObjectMapper objectMapper;

    private final UUID tenantId = UUID.randomUUID();
    private final UUID productId = UUID.randomUUID();
    private final Instant now = Instant.parse("2026-11-15T10:00:00Z");

    @BeforeEach
    void setUp() {
        catalog = mock(ProductCatalogUseCase.class);
        objectMapper = new ObjectMapper();
        CorrelationIdProvider correlationIdProvider = () -> UUID.randomUUID();
        ApiErrorResponseFactory errorFactory = new ApiErrorResponseFactory(correlationIdProvider);
        ProductExceptionHandler exceptionHandler = new ProductExceptionHandler(errorFactory);

        ProductController controller = new ProductController(catalog);
        mockMvc = MockMvcBuilders.standaloneSetup(controller)
                .setControllerAdvice(exceptionHandler)
                .build();
    }

    @Test
    void searchReturnsPageResponse() throws Exception {
        Product product = new Product(
                productId,
                tenantId,
                "MED-001",
                "Amoxicilina 500mg",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true,
                now,
                now);

        ProductPage page = new ProductPage(List.of(product), 0, 20, 1, 1);
        when(catalog.search(any(ProductSearch.class))).thenReturn(page);

        mockMvc.perform(get("/api/v1/products")
                        .param("query", "Amox")
                        .param("page", "0")
                        .param("size", "20"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].id").value(productId.toString()))
                .andExpect(jsonPath("$.content[0].sku").value("MED-001"))
                .andExpect(jsonPath("$.content[0].name").value("Amoxicilina 500mg"))
                .andExpect(jsonPath("$.content[0].type").value("MEDICAMENTO"))
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.totalPages").value(1));
    }

    @Test
    void findByIdReturnsProduct() throws Exception {
        Product product = new Product(
                productId,
                tenantId,
                "MED-001",
                "Amoxicilina 500mg",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true,
                now,
                now);

        when(catalog.findById(productId)).thenReturn(Optional.of(product));

        mockMvc.perform(get("/api/v1/products/" + productId))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(productId.toString()))
                .andExpect(jsonPath("$.sku").value("MED-001"))
                .andExpect(jsonPath("$.requiresBatch").value(true));
    }

    @Test
    void findByIdReturnsNotFound() throws Exception {
        when(catalog.findById(productId)).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/v1/products/" + productId))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    void registerProductCreatesAndReturns201() throws Exception {
        CreateProductRequest request = new CreateProductRequest(
                "MED-001",
                "Amoxicilina 500mg",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true);

        Product created = new Product(
                productId,
                tenantId,
                "MED-001",
                "Amoxicilina 500mg",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true,
                now,
                now);

        when(catalog.register(any(NewProduct.class))).thenReturn(created);

        mockMvc.perform(post("/api/v1/products")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", "/api/v1/products/" + productId))
                .andExpect(jsonPath("$.id").value(productId.toString()))
                .andExpect(jsonPath("$.sku").value("MED-001"));
    }

    @Test
    void registerProductReturnsConflictWhenSkuExists() throws Exception {
        CreateProductRequest request = new CreateProductRequest(
                "MED-DUPLICATED",
                "Amoxicilina 500mg",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true);

        when(catalog.register(any(NewProduct.class)))
                .thenThrow(new ProductSkuAlreadyExistsException("Ya existe un producto con ese SKU en la clínica."));

        mockMvc.perform(post("/api/v1/products")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"));
    }

    @Test
    void updateProductReturnsOk() throws Exception {
        UpdateProductRequest request = new UpdateProductRequest(
                "MED-001-MOD",
                "Amoxicilina 1g",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true);

        Product updated = new Product(
                productId,
                tenantId,
                "MED-001-MOD",
                "Amoxicilina 1g",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true,
                now,
                now);

        when(catalog.update(eq(productId), any(UpdateProduct.class))).thenReturn(updated);

        mockMvc.perform(put("/api/v1/products/" + productId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sku").value("MED-001-MOD"))
                .andExpect(jsonPath("$.name").value("Amoxicilina 1g"));
    }

    @Test
    void updateProductReturnsNotFoundWhenMissing() throws Exception {
        UpdateProductRequest request = new UpdateProductRequest(
                "MED-001",
                "Amoxicilina 1g",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true);

        when(catalog.update(eq(productId), any(UpdateProduct.class)))
                .thenThrow(new ProductNotFoundException());

        mockMvc.perform(put("/api/v1/products/" + productId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("RESOURCE_NOT_FOUND"));
    }

    @Test
    void updateProductReturnsConflictWhenSkuDuplicated() throws Exception {
        UpdateProductRequest request = new UpdateProductRequest(
                "MED-DUPLICATED",
                "Amoxicilina 1g",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true);

        when(catalog.update(eq(productId), any(UpdateProduct.class)))
                .thenThrow(new ProductSkuAlreadyExistsException());

        mockMvc.perform(put("/api/v1/products/" + productId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(request)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"));
    }
}
