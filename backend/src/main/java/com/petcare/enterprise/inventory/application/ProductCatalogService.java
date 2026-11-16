package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.inventory.domain.Product;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ProductCatalogService implements ProductCatalogUseCase {

    private final ProductRepository repository;
    private final AuditMetadataProvider audit;
    private final AuditLogWriter writer;
    private final Clock clock;

    public ProductCatalogService(
            ProductRepository repository,
            AuditMetadataProvider audit,
            AuditLogWriter writer,
            Clock clock) {
        this.repository = repository;
        this.audit = audit;
        this.writer = writer;
        this.clock = clock;
    }

    @Override
    @Transactional
    public Product register(NewProduct command) {
        Objects.requireNonNull(command, "command must not be null");
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();

        String sku = command.sku() == null ? "" : command.sku().trim();
        if (repository.existsBySkuExcluding(tenantId, sku, null)) {
            throw new ProductSkuAlreadyExistsException();
        }

        Instant timestamp = clock.instant();
        Product product = new Product(
                UUID.randomUUID(),
                tenantId,
                sku,
                command.name(),
                command.category(),
                command.type(),
                command.unitOfMeasure(),
                command.requiresBatch(),
                command.requiresPrescription(),
                command.active(),
                timestamp,
                timestamp);

        Product saved;
        try {
            saved = repository.save(product);
        } catch (DataIntegrityViolationException ex) {
            throw new ProductSkuAlreadyExistsException();
        }

        writer.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                metadata.actorUserId(),
                metadata.branchId(),
                "PRODUCT",
                saved.id(),
                "PRODUCT_CREATED",
                timestamp,
                null,
                metadata.correlationId(),
                null,
                Map.of(
                        "sku", saved.sku(),
                        "name", saved.name(),
                        "category", saved.category(),
                        "type", saved.type().name(),
                        "unitOfMeasure", saved.unitOfMeasure(),
                        "requiresBatch", saved.requiresBatch(),
                        "requiresPrescription", saved.requiresPrescription(),
                        "active", saved.active())));

        return saved;
    }

    @Override
    @Transactional
    public Product update(UUID productId, UpdateProduct command) {
        Objects.requireNonNull(productId, "productId must not be null");
        Objects.requireNonNull(command, "command must not be null");
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();

        Product existing = repository.findById(tenantId, productId)
                .orElseThrow(ProductNotFoundException::new);

        String sku = command.sku() == null ? "" : command.sku().trim();
        if (repository.existsBySkuExcluding(tenantId, sku, productId)) {
            throw new ProductSkuAlreadyExistsException();
        }

        Instant timestamp = clock.instant();
        Product updatedProduct = new Product(
                existing.id(),
                existing.tenantId(),
                sku,
                command.name(),
                command.category(),
                command.type(),
                command.unitOfMeasure(),
                command.requiresBatch(),
                command.requiresPrescription(),
                command.active(),
                existing.createdAt(),
                timestamp);

        Product saved;
        try {
            saved = repository.update(updatedProduct);
        } catch (DataIntegrityViolationException ex) {
            throw new ProductSkuAlreadyExistsException();
        }

        List<String> changed = changedFields(existing, saved);
        writer.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                metadata.actorUserId(),
                metadata.branchId(),
                "PRODUCT",
                saved.id(),
                "PRODUCT_UPDATED",
                timestamp,
                null,
                metadata.correlationId(),
                null,
                Map.of(
                        "changedFields", changed,
                        "sku", saved.sku(),
                        "name", saved.name(),
                        "category", saved.category(),
                        "type", saved.type().name(),
                        "unitOfMeasure", saved.unitOfMeasure(),
                        "requiresBatch", saved.requiresBatch(),
                        "requiresPrescription", saved.requiresPrescription(),
                        "active", saved.active())));

        return saved;
    }

    @Override
    @Transactional(readOnly = true)
    public Optional<Product> findById(UUID productId) {
        Objects.requireNonNull(productId, "productId must not be null");
        AuditMetadata metadata = audit.requireTenantMetadata();
        return repository.findById(metadata.tenantId(), productId);
    }

    @Override
    @Transactional(readOnly = true)
    public ProductPage search(ProductSearch query) {
        Objects.requireNonNull(query, "query must not be null");
        AuditMetadata metadata = audit.requireTenantMetadata();
        return repository.search(metadata.tenantId(), query);
    }

    private static List<String> changedFields(Product before, Product after) {
        List<String> changed = new ArrayList<>();
        if (!Objects.equals(before.sku(), after.sku())) changed.add("sku");
        if (!Objects.equals(before.name(), after.name())) changed.add("name");
        if (!Objects.equals(before.category(), after.category())) changed.add("category");
        if (!Objects.equals(before.type(), after.type())) changed.add("type");
        if (!Objects.equals(before.unitOfMeasure(), after.unitOfMeasure())) changed.add("unitOfMeasure");
        if (before.requiresBatch() != after.requiresBatch()) changed.add("requiresBatch");
        if (before.requiresPrescription() != after.requiresPrescription()) changed.add("requiresPrescription");
        if (before.active() != after.active()) changed.add("active");
        return List.copyOf(changed);
    }
}
