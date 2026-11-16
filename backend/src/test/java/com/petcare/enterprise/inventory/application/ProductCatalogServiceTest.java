package com.petcare.enterprise.inventory.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.NewProduct;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.ProductPage;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.ProductSearch;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.SortDirection;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.SortField;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.UpdateProduct;
import com.petcare.enterprise.inventory.domain.Product;
import com.petcare.enterprise.inventory.domain.ProductType;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class ProductCatalogServiceTest {

    private ProductRepository repository;
    private AuditMetadataProvider auditMetadataProvider;
    private AuditLogWriter auditLogWriter;
    private Clock clock;
    private ProductCatalogService service;

    private final UUID tenantId = UUID.randomUUID();
    private final UUID userId = UUID.randomUUID();
    private final UUID branchId = UUID.randomUUID();
    private final UUID correlationId = UUID.randomUUID();
    private final Instant now = Instant.parse("2026-11-15T12:00:00Z");

    @BeforeEach
    void setUp() {
        repository = mock(ProductRepository.class);
        auditMetadataProvider = mock(AuditMetadataProvider.class);
        auditLogWriter = mock(AuditLogWriter.class);
        clock = Clock.fixed(now, ZoneOffset.UTC);

        when(auditMetadataProvider.requireTenantMetadata())
                .thenReturn(new AuditMetadata(tenantId, userId, branchId, correlationId));

        service = new ProductCatalogService(repository, auditMetadataProvider, auditLogWriter, clock);
    }

    @Test
    void registerProductSuccessfullyAndAppendsAudit() {
        NewProduct command = new NewProduct(
                "MED-001",
                "Amoxicilina 500mg",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true);

        when(repository.existsBySkuExcluding(tenantId, "MED-001", null)).thenReturn(false);
        when(repository.save(any(Product.class))).thenAnswer(invocation -> invocation.getArgument(0));

        Product created = service.register(command);

        assertThat(created).isNotNull();
        assertThat(created.tenantId()).isEqualTo(tenantId);
        assertThat(created.sku()).isEqualTo("MED-001");
        assertThat(created.name()).isEqualTo("Amoxicilina 500mg");

        verify(repository).save(any(Product.class));

        ArgumentCaptor<AuditRecord> auditCaptor = ArgumentCaptor.forClass(AuditRecord.class);
        verify(auditLogWriter).append(auditCaptor.capture());
        AuditRecord record = auditCaptor.getValue();
        assertThat(record.tenantId()).isEqualTo(tenantId);
        assertThat(record.actorUserId()).isEqualTo(userId);
        assertThat(record.entityType()).isEqualTo("PRODUCT");
        assertThat(record.action()).isEqualTo("PRODUCT_CREATED");
        assertThat(record.newData()).containsEntry("sku", "MED-001");
    }

    @Test
    void registerProductThrowsExceptionWhenSkuAlreadyExistsInTenant() {
        NewProduct command = new NewProduct(
                "MED-001",
                "Amoxicilina 500mg",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true);

        when(repository.existsBySkuExcluding(tenantId, "MED-001", null)).thenReturn(true);

        assertThatThrownBy(() -> service.register(command))
                .isInstanceOf(ProductSkuAlreadyExistsException.class);
    }

    @Test
    void updateProductSuccessfullyAndAppendsAuditWithChangedFields() {
        UUID productId = UUID.randomUUID();
        Product existing = new Product(
                productId,
                tenantId,
                "MED-001",
                "Amoxicilina 250mg",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                false,
                false,
                true,
                now.minusSeconds(3600),
                now.minusSeconds(3600));

        UpdateProduct command = new UpdateProduct(
                "MED-001-MOD",
                "Amoxicilina 500mg",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true);

        when(repository.findById(tenantId, productId)).thenReturn(Optional.of(existing));
        when(repository.existsBySkuExcluding(tenantId, "MED-001-MOD", productId)).thenReturn(false);
        when(repository.update(any(Product.class))).thenAnswer(invocation -> invocation.getArgument(0));

        Product updated = service.update(productId, command);

        assertThat(updated.sku()).isEqualTo("MED-001-MOD");
        assertThat(updated.name()).isEqualTo("Amoxicilina 500mg");
        assertThat(updated.requiresBatch()).isTrue();
        assertThat(updated.requiresPrescription()).isTrue();

        ArgumentCaptor<AuditRecord> auditCaptor = ArgumentCaptor.forClass(AuditRecord.class);
        verify(auditLogWriter).append(auditCaptor.capture());
        AuditRecord record = auditCaptor.getValue();
        assertThat(record.entityType()).isEqualTo("PRODUCT");
        assertThat(record.action()).isEqualTo("PRODUCT_UPDATED");
        @SuppressWarnings("unchecked")
        List<String> changed = (List<String>) record.newData().get("changedFields");
        assertThat(changed).contains("sku", "name", "requiresBatch", "requiresPrescription");
    }

    @Test
    void updateProductThrowsNotFoundWhenProductDoesNotExist() {
        UUID productId = UUID.randomUUID();
        UpdateProduct command = new UpdateProduct(
                "MED-001", "Amox", "Cat", ProductType.MEDICAMENTO, "Unidad", false, false, true);

        when(repository.findById(tenantId, productId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.update(productId, command))
                .isInstanceOf(ProductNotFoundException.class);
    }

    @Test
    void updateProductThrowsExceptionWhenSkuConflictsWithAnotherProduct() {
        UUID productId = UUID.randomUUID();
        Product existing = new Product(
                productId,
                tenantId,
                "MED-001",
                "Amoxicilina",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                false,
                false,
                true,
                now,
                now);

        UpdateProduct command = new UpdateProduct(
                "MED-DUPLICATED", "Amoxicilina", "Antibióticos", ProductType.MEDICAMENTO, "Frasco", false, false, true);

        when(repository.findById(tenantId, productId)).thenReturn(Optional.of(existing));
        when(repository.existsBySkuExcluding(tenantId, "MED-DUPLICATED", productId)).thenReturn(true);

        assertThatThrownBy(() -> service.update(productId, command))
                .isInstanceOf(ProductSkuAlreadyExistsException.class);
    }

    @Test
    void searchDelegatesToRepositoryWithTenant() {
        ProductSearch query = new ProductSearch(0, 10, "amox", null, null, null, SortField.NAME, SortDirection.ASC);
        ProductPage expectedPage = new ProductPage(List.of(), 0, 10, 0, 0);

        when(repository.search(tenantId, query)).thenReturn(expectedPage);

        ProductPage result = service.search(query);

        assertThat(result).isSameAs(expectedPage);
        verify(repository).search(tenantId, query);
    }
}
